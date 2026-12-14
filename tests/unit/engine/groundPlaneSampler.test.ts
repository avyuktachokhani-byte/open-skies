import { describe, expect, it } from 'vitest';
import { GroundPlaneSampler } from '@/engine/world/groundPlaneSampler';

const WGS84_A = 6378137;
const WGS84_E2 = 6.69437999014e-3;

/** Metres per radian of latitude and of longitude at a latitude (WGS84). */
function metresPerRadian(latRad: number): { north: number; east: number } {
  const w = Math.sqrt(1 - WGS84_E2 * Math.sin(latRad) ** 2);
  return { north: (WGS84_A * (1 - WGS84_E2)) / w ** 3, east: (WGS84_A / w) * Math.cos(latRad) };
}

const LAT0 = (40.7484 * Math.PI) / 180;
const LON0 = (-73.9857 * Math.PI) / 180;
const SCALE = metresPerRadian(LAT0);

function fixedClock(): { now: () => number; advance: (seconds: number) => void } {
  let t = 100;
  return {
    now: () => t,
    advance: (seconds) => {
      t += seconds;
    },
  };
}

/** A plane: `base` metres at (LAT0, LON0), rising `north` m/m northwards and `east` m/m eastwards. */
function planarGround(base: number, north: number, east: number) {
  return (latRad: number, lonRad: number) =>
    base + (latRad - LAT0) * SCALE.north * north + (lonRad - LON0) * SCALE.east * east;
}

describe('GroundPlaneSampler', () => {
  it('returns level ground exactly', () => {
    const sampler = new GroundPlaneSampler(() => 42, fixedClock().now);
    const plane = sampler.plane(LAT0, LON0, 10);
    expect(plane).toEqual({ lat: LAT0, lon: LON0, height: 42, slopeEast: 0, slopeNorth: 0 });
  });

  it('recovers height and both slopes of a tilted plane', () => {
    const sampler = new GroundPlaneSampler(planarGround(120, 0.08, -0.03), fixedClock().now);
    for (const [dNorth, dEast] of [
      [0, 0],
      [3.3, -7.1],
      [-48, 12.5],
      [250, 400],
    ]) {
      const lat = LAT0 + dNorth / SCALE.north;
      const lon = LON0 + dEast / SCALE.east;
      const plane = sampler.plane(lat, lon, 10);
      expect(plane).not.toBeNull();
      expect(plane?.height).toBeCloseTo(120 + dNorth * 0.08 + dEast * -0.03, 6);
      // Slopes are per metre at the query latitude; the plane was defined per metre at LAT0.
      expect(plane?.slopeNorth).toBeCloseTo(0.08, 4);
      expect(plane?.slopeEast).toBeCloseTo(-0.03, 4);
      expect(plane?.lat).toBe(lat);
      expect(plane?.lon).toBe(lon);
    }
  });

  it('works in the southern and eastern hemispheres and near the poles', () => {
    for (const [latDeg, lonDeg] of [
      [-33.9, 151.2],
      [0, 0],
      [78.2, 15.6],
      [-89.9, -170],
    ]) {
      const lat = (latDeg * Math.PI) / 180;
      const lon = (lonDeg * Math.PI) / 180;
      const scale = metresPerRadian(lat);
      const sampler = new GroundPlaneSampler(
        (nodeLat, nodeLon) => 10 + (nodeLat - lat) * scale.north * 0.05 + (nodeLon - lon) * scale.east * 0.02,
        fixedClock().now,
      );
      const plane = sampler.plane(lat, lon, 8);
      expect(plane?.height).toBeCloseTo(10, 6);
      expect(plane?.slopeNorth).toBeCloseTo(0.05, 6);
      expect(plane?.slopeEast).toBeCloseTo(0.02, 6);
    }
  });

  it('costs four samples for a point and nothing for repeat queries', () => {
    const sampler = new GroundPlaneSampler(() => 5, fixedClock().now);
    sampler.plane(LAT0, LON0, 10);
    expect(sampler.sampleCount).toBe(4);
    for (let i = 0; i < 1000; i += 1) {
      sampler.plane(LAT0, LON0, 10);
    }
    expect(sampler.sampleCount).toBe(4);
  });

  it('samples only new lattice nodes as the point moves: about two per cell crossed', () => {
    const sampler = new GroundPlaneSampler(() => 5, fixedClock().now);
    // 200 m east in 0.25 m steps with a 10 m lattice: 20 cells, 800 queries.
    for (let east = 0; east <= 200; east += 0.25) {
      sampler.plane(LAT0, LON0 + east / SCALE.east, 10);
    }
    expect(sampler.sampleCount).toBeGreaterThanOrEqual(4 + 2 * 19);
    expect(sampler.sampleCount).toBeLessThanOrEqual(4 + 2 * 21);
  });

  it('is continuous across cell borders on curved ground', () => {
    // Rolling terrain: 50 m amplitude, 100 m length scale, so the true gradient is at most 0.5 per axis.
    const ground = (latRad: number, lonRad: number) =>
      50 * Math.sin(((latRad - LAT0) * SCALE.north) / 100) + 50 * Math.cos(((lonRad - LON0) * SCALE.east) / 100);
    const sampler = new GroundPlaneSampler(ground, fixedClock().now);

    let previous: number | null = null;
    let largestStep = 0;
    let largestError = 0;
    // Walk 300 m diagonally in 0.1 m increments per axis, crossing ~30 borders each way.
    for (let i = 0; i <= 3000; i += 1) {
      const lat = LAT0 + (i * 0.1) / SCALE.north;
      const lon = LON0 + (i * 0.1) / SCALE.east;
      const plane = sampler.plane(lat, lon, 10);
      expect(plane).not.toBeNull();
      const height = plane?.height ?? Number.NaN;
      if (previous !== null) {
        largestStep = Math.max(largestStep, Math.abs(height - previous));
      }
      largestError = Math.max(largestError, Math.abs(height - ground(lat, lon)));
      previous = height;
    }
    // A discontinuity at a border would show as a jump of the order of the interpolation error
    // (tenths of a metre here); continuous interpolation moves at most gradient x distance.
    expect(largestStep).toBeLessThan(0.11);
    // Bilinear interpolation error bound for this curvature: (h^2 / 8) * |f''| per axis = 0.0625 m each.
    expect(largestError).toBeLessThan(0.13);
  });

  it('reports the local slope of curved ground', () => {
    const ground = (latRad: number) => 50 * Math.sin(((latRad - LAT0) * SCALE.north) / 100);
    const sampler = new GroundPlaneSampler(ground, fixedClock().now);
    const plane = sampler.plane(LAT0, LON0, 5);
    // d/dnorth of 50 sin(n / 100) at n = 0 is 0.5.
    expect(plane?.slopeNorth).toBeCloseTo(0.5, 2);
    expect(plane?.slopeEast).toBeCloseTo(0, 9);
  });

  it('trusts a sample for a while, then refreshes it', () => {
    const clock = fixedClock();
    let ground = 10;
    const sampler = new GroundPlaneSampler(() => ground, clock.now);
    expect(sampler.plane(LAT0, LON0, 10)?.height).toBe(10);

    // The scenery refines (a more detailed tile arrives): not seen straight away...
    ground = 12;
    clock.advance(0.7);
    expect(sampler.plane(LAT0, LON0, 10)?.height).toBe(10);
    expect(sampler.sampleCount).toBe(4);

    // ...but picked up once every node has expired (0.75 s to 1.25 s).
    clock.advance(0.6);
    expect(sampler.plane(LAT0, LON0, 10)?.height).toBe(12);
    expect(sampler.sampleCount).toBe(8);
  });

  it('returns null where nothing is known, and retries soon', () => {
    const clock = fixedClock();
    let loaded = false;
    const sampler = new GroundPlaneSampler(() => (loaded ? 7 : undefined), clock.now);
    expect(sampler.plane(LAT0, LON0, 10)).toBeNull();
    expect(sampler.sampleCount).toBe(4);

    // Not hammered every frame while tiles are loading...
    clock.advance(0.1);
    expect(sampler.plane(LAT0, LON0, 10)).toBeNull();
    expect(sampler.sampleCount).toBe(4);

    // ...but asked again within a fifth of a second.
    loaded = true;
    clock.advance(0.1);
    expect(sampler.plane(LAT0, LON0, 10)?.height).toBe(7);
    expect(sampler.sampleCount).toBe(8);
  });

  it('treats NaN and infinite heights as unknown', () => {
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      const sampler = new GroundPlaneSampler(() => bad, fixedClock().now);
      expect(sampler.plane(LAT0, LON0, 10)).toBeNull();
    }
  });

  it('with three known corners, uses the exact plane through them', () => {
    const ground = planarGround(30, 0.1, 0.2);
    // The north-east corner of the cell has no geometry.
    const sampler = new GroundPlaneSampler(
      (lat, lon) => (lat > LAT0 && lon > LON0 ? undefined : ground(lat, lon)),
      fixedClock().now,
    );
    const plane = sampler.plane(LAT0, LON0, 10);
    expect(plane?.height).toBeCloseTo(30, 6);
    expect(plane?.slopeNorth).toBeCloseTo(0.1, 4);
    expect(plane?.slopeEast).toBeCloseTo(0.2, 4);
  });

  it('with one or two known corners, falls back to level ground at their mean height', () => {
    const ground = planarGround(30, 0.1, 0);
    const heights: number[] = [];
    // Both northern corners are missing.
    const twoKnown = new GroundPlaneSampler((lat, lon) => {
      if (lat > LAT0) {
        return undefined;
      }
      const height = ground(lat, lon);
      heights.push(height);
      return height;
    }, fixedClock().now);
    const plane = twoKnown.plane(LAT0, LON0, 10);
    expect(heights).toHaveLength(2);
    expect(plane?.height).toBeCloseTo((heights[0] + heights[1]) / 2, 9);
    expect(plane?.slopeNorth).toBe(0);
    expect(plane?.slopeEast).toBe(0);

    // Only the south-west corner is known.
    const oneKnown = new GroundPlaneSampler((lat, lon) => (lat > LAT0 || lon > LON0 ? undefined : 55), fixedClock().now);
    expect(oneKnown.plane(LAT0, LON0, 10)).toEqual({ lat: LAT0, lon: LON0, height: 55, slopeEast: 0, slopeNorth: 0 });
  });

  it('invalidate forgets everything', () => {
    let ground = 1;
    const sampler = new GroundPlaneSampler(() => ground, fixedClock().now);
    sampler.plane(LAT0, LON0, 10);
    ground = 2;
    sampler.invalidate();
    expect(sampler.plane(LAT0, LON0, 10)?.height).toBe(2);
    expect(sampler.sampleCount).toBe(8);
  });

  it('keeps lattices of different cell sizes apart', () => {
    const sampler = new GroundPlaneSampler(planarGround(0, 0.3, 0.1), fixedClock().now);
    const fine = sampler.plane(LAT0, LON0, 4);
    const coarse = sampler.plane(LAT0, LON0, 16);
    expect(sampler.sampleCount).toBe(8);
    expect(fine?.height).toBeCloseTo(0, 6);
    expect(coarse?.height).toBeCloseTo(0, 6);
  });

  it('stays correct when far more nodes are visited than the cache holds', () => {
    const ground = planarGround(200, 0.02, -0.04);
    const sampler = new GroundPlaneSampler(ground, fixedClock().now);
    // 6 km east on a 1 m lattice: ~12 000 distinct nodes against a 4096-node cache.
    for (let east = 0; east <= 6000; east += 1) {
      const lon = LON0 + east / SCALE.east;
      const plane = sampler.plane(LAT0, lon, 1);
      if (east % 500 === 0) {
        expect(plane?.height).toBeCloseTo(200 + east * -0.04, 5);
      }
    }
    // Bounded work: two new nodes per metre plus at most a handful re-sampled after each cache reset.
    expect(sampler.sampleCount).toBeLessThanOrEqual(2 * 6001 + 4 + 2 * 4);
  });

  it('clamps a nonsensical cell size instead of dividing by zero', () => {
    const sampler = new GroundPlaneSampler(() => 3, fixedClock().now);
    for (const size of [0, -5]) {
      const plane = sampler.plane(LAT0, LON0, size);
      expect(plane?.height).toBe(3);
      expect(Number.isFinite(plane?.slopeEast)).toBe(true);
    }
  });
});
