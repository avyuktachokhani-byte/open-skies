/**
 * High-speed collision (design.md 6.3): the collision sweep of `src/engine/flight/sweep.ts`
 * driven with real hulls through a fake world probe over a local east-north-up frame (the
 * fixture origin), so every crossing is exact and analytic. Checks run every 1/60 s as in the
 * flight system. The last part measures the wall-clock cost of a check with the real
 * `GroundProbe` over a dense city tile of buildings.
 */

import { describe, expect, it } from 'vitest';
import { bodyToEcefQuat } from '@/lib/geo/attitude';
import { geodeticToEcef } from '@/lib/geo/ecef';
import { AIRCRAFT, CIVIL_AIRCRAFT_IDS, type AircraftId, type Quat, type Vec3 } from '@/sim';
import { CollisionSweeper, type SweepOptions, type SweepProbe } from '@/engine/flight/sweep';
import { buildTile } from '@/engine/world/buildings/build';
import { BuildingsCollisionSource, TileCollision } from '@/engine/world/buildings/collisionIndex';
import { buildingTileKey } from '@/engine/world/buildings/tiles';
import { BoxCollisionSource, type CollisionBox } from '@/engine/world/collision';
import { FIXTURE, fixturePoint, fixtureTerrainHeight } from '@/engine/world/fixture';
import { GroundProbe } from '@/engine/world/ground';
import { TILE, building, decoded, frameOf, rect, unitToLatLon } from '../engine/buildings/helpers';

const CHECK_S = 1 / 60;
const LEGACY: SweepOptions = { stepM: Number.POSITIVE_INFINITY, boneSamples: false };
const ORIGIN = fixturePoint(0, 0);
const RAD_PER_M_EAST = fixturePoint(1, 0).lonRad - ORIGIN.lonRad;
const RAD_PER_M_NORTH = fixturePoint(0, 1).latRad - ORIGIN.latRad;

function eastOf(lonRad: number): number {
  return (lonRad - ORIGIN.lonRad) / RAD_PER_M_EAST;
}

/**
 * A world probe: terrain from a function of east (m), solids from boxes (fixture frame), with
 * the broadphase `solidsNear` as GroundProbe has it unless `broadphase` is false.
 */
function probe(terrain: (eastM: number, latRad: number, lonRad: number) => number, boxes: CollisionBox[] = [], broadphase = true): SweepProbe & { samples: number; rays: number } {
  const solids = new BoxCollisionSource('test', boxes);
  const unit: Vec3 = [0, 0, 0];
  const world = {
    samples: 0,
    rays: 0,
    solidsNear: broadphase ? (centre: Vec3, radiusM: number) => solids.mayHitSphere(centre, radiusM) : undefined,
    sampleHeight(latRad: number, lonRad: number): number | undefined {
      world.samples += 1;
      return terrain(eastOf(lonRad), latRad, lonRad);
    },
    raycast(originEcef: Vec3, dirEcef: Vec3, maxDistM: number) {
      // As GroundProbe does: the sources take a unit direction.
      world.rays += 1;
      const length = Math.hypot(dirEcef[0], dirEcef[1], dirEcef[2]);
      unit[0] = dirEcef[0] / length;
      unit[1] = dirEcef[1] / length;
      unit[2] = dirEcef[2] / length;
      return solids.raycast(originEcef, unit, maxDistM);
    },
  };
  return world;
}

function box(eastM: number, northM: number, sizeEastM: number, sizeNorthM: number, topM: number): CollisionBox {
  return { ...fixturePoint(eastM, northM), sizeXM: sizeEastM, sizeYM: sizeNorthM, bottomM: 0, topM };
}

/** Body-frame extremes of a hull: the lowest point (largest z, body z is down) and the nose. */
function hullOf(id: AircraftId) {
  const hull = AIRCRAFT[id].geometry.hull;
  let lowest = hull[0];
  for (const point of hull) if (point.pos[2] > lowest.pos[2]) lowest = point;
  const find = (name: string) => {
    const point = hull.find((p) => p.id === name);
    if (point === undefined) throw new Error(`${id}: no hull point ${name}`);
    return point;
  };
  return { hull, lowest, find };
}

/** A pose in level flight, heading `headingDeg`, centre of gravity at (east, north, height). */
function pose(eastM: number, northM: number, heightM: number, headingDeg: number, pos: Vec3, quat: Quat): void {
  const { latRad, lonRad } = fixturePoint(eastM, northM);
  geodeticToEcef(latRad, lonRad, heightM, pos);
  bodyToEcefQuat(latRad, lonRad, (headingDeg * Math.PI) / 180, 0, 0, quat);
}

/**
 * Flies level and east at `speedMs` from `startEastM` (centre of gravity), checking every 1/60 s,
 * until a hit or `endEastM`. Returns the check index and the CG east of the hit, or null.
 */
function flyEast(sweeper: CollisionSweeper, world: SweepProbe, startEastM: number, endEastM: number, northM: number, heightM: number, speedMs: number) {
  const pos: Vec3 = [0, 0, 0];
  const quat: Quat = [0, 0, 0, 1];
  sweeper.reset();
  for (let k = 0; ; k += 1) {
    const east = startEastM + k * speedMs * CHECK_S;
    if (east > endEastM) return null;
    pose(east, northM, heightM, 90, pos, quat);
    const hit = sweeper.check(world, pos, quat, false);
    if (hit !== null) return { hit, k, east };
  }
}

/**
 * The hulls flown through the ridge, the wall and the mast: the fighters at 700 m/s, an airliner
 * at 260 m/s (about its maximum true airspeed). That the per-check test of before misses the
 * ridge and the mast (so that these tests can fail) is shown with the f16c hull.
 */
const HIGH_SPEED_CASES: { id: AircraftId; speed: number; provesLegacyMiss: boolean }[] = [
  { id: 'f16c', speed: 700, provesLegacyMiss: true },
  { id: 'su27', speed: 700, provesLegacyMiss: false },
  { id: 'fa18e', speed: 700, provesLegacyMiss: false },
  { id: 'a359', speed: 260, provesLegacyMiss: false },
];

describe.each(HIGH_SPEED_CASES)('high-speed collision sweep ($id hull, $speed m/s, checks at 60 Hz)', ({ id, speed: SPEED, provesLegacyMiss }) => {
  const STEP = SPEED * CHECK_S;
  const OFFSETS = Array.from({ length: 200 }, (_, i) => (i * STEP) / 200);
  const { hull, lowest, find } = hullOf(id);
  const nose = find('nose');

  it('does not tunnel through a 20 m ridge whose top 3 m lie above the flight path', () => {
    // Ridge across the path at east 1000 m: triangular, base 990-1010 m, apex 100 m. The lowest
    // hull point flies at 85 m, so the part above it is 3 m wide, a quarter of one check (11.7 m).
    // (design.md 6.3 has 70 m and 6 m; with the real hull's eleven points at their different
    // stations the per-check sampling already caught a 6 m ridge at every phase, so the test
    // could not fail there; at 3 m it misses 21 of the 200 phases.)
    const ridge = (east: number) => (Math.abs(east - 1000) < 10 ? 100 * (1 - Math.abs(east - 1000) / 10) : 0);
    const heightM = 85 + lowest.pos[2];
    const lowestEast = (cgEast: number) => cgEast + lowest.pos[0];
    let missedBefore = 0;
    for (const offset of OFFSETS) {
      const start = 880 + offset;
      const result = flyEast(new CollisionSweeper(hull), probe(ridge), start, 1100, 0, heightM, SPEED);
      expect(result?.hit).toBe('terrain');
      // No later than the first check after the lowest point has passed the part above it.
      const deadline = Math.ceil((1001.5 - lowestEast(start)) / STEP);
      expect(result?.k).toBeLessThanOrEqual(deadline);
      if (flyEast(new CollisionSweeper(hull, LEGACY), probe(ridge), start, 1100, 0, heightM, SPEED) === null) missedBefore += 1;
    }
    // The test can fail: the per-check sampling the flight system used before misses the ridge.
    if (provesLegacyMiss) expect(missedBefore).toBeGreaterThan(0);
  });

  it('stops at a 10 m thick wall (as before)', () => {
    const wall = [box(1005, 0, 10, 400, 300)];
    for (const offset of OFFSETS) {
      const start = 880 + offset;
      const result = flyEast(new CollisionSweeper(hull), probe(() => 0, wall), start, 1100, 0, 100, SPEED);
      expect(result?.hit).toBe('obstacle');
      // At the first check at which the nose is past the wall's west face.
      const first = Math.ceil((1000 - (start + nose.pos[0])) / STEP);
      expect(result?.k).toBe(first);
    }
  });

  it('hits a 1 m mast that stands between the paths of the tailplane tip and the wingtip', () => {
    // Heading east the right (body +y) side is south. The mast's centre line lies halfway between
    // the right tailplane tip's path and the right wingtip's path.
    const tailY = find('tailplaneTipR').pos[1];
    const wingY = find('wingtipR').pos[1];
    const wingX = Math.min(0, find('wingtipR').pos[0]);
    expect(wingY - tailY).toBeGreaterThan(1.5);
    const mast = [box(1000, -(tailY + wingY) / 2, 1, 1, 300)];
    let missedBefore = 0;
    for (const offset of OFFSETS) {
      const start = 880 + offset;
      const result = flyEast(new CollisionSweeper(hull), probe(() => 0, mast), start, 1100, 0, 100, SPEED);
      expect(result?.hit).toBe('obstacle');
      // Detected by the check that follows the wing's passage (its aft end, the tip or the root
      // at the centre of gravity, clears the mast's east face last).
      expect(result?.east).toBeLessThan(1000.5 + STEP - wingX);
      if (flyEast(new CollisionSweeper(hull, LEGACY), probe(() => 0, mast), start, 1100, 0, 100, SPEED) === null) missedBefore += 1;
    }
    if (provesLegacyMiss) expect(missedBefore).toBeGreaterThan(0);
  });

  it('gives the same result with and without the broadphase, and casts no ray away from solids', () => {
    const tailY = find('tailplaneTipR').pos[1];
    const wingY = find('wingtipR').pos[1];
    const worlds: CollisionBox[][] = [[box(1005, 0, 10, 400, 300)], [box(1000, -(tailY + wingY) / 2, 1, 1, 300)]];
    for (const boxes of worlds) {
      for (const offset of OFFSETS.filter((_, i) => i % 10 === 0)) {
        const start = 880 + offset;
        const quick = flyEast(new CollisionSweeper(hull), probe(() => 0, boxes), start, 1100, 0, 100, SPEED);
        const full = flyEast(new CollisionSweeper(hull), probe(() => 0, boxes, false), start, 1100, 0, 100, SPEED);
        expect(quick).toEqual(full);
      }
    }
    // Far from the wall (2 km west of it) the check is terrain samples only.
    const world = probe(() => 0, worlds[0]);
    const sweeper = new CollisionSweeper(hull);
    const pos: Vec3 = [0, 0, 0];
    const quat: Quat = [0, 0, 0, 1];
    for (let k = 0; k < 20; k++) {
      pose(-1000 + k * STEP, 0, 100, 90, pos, quat);
      expect(sweeper.check(world, pos, quat, false)).toBeNull();
    }
    expect(world.samples).toBeGreaterThan(0);
    expect(world.rays).toBe(0);
  });
});

describe('collision sweep probe-call budget (f16c hull, 700 m/s, checks at 60 Hz)', () => {
  const { hull } = hullOf('f16c');
  const STEP = 700 * CHECK_S;

  it('stays within its budget of probe calls and allocates nothing of its own per check', () => {
    const sweeper = new CollisionSweeper(hull);
    const world = probe(() => 0);
    const pos: Vec3 = [0, 0, 0];
    const quat: Quat = [0, 0, 0, 1];
    const extra = sweeper.pointCount - sweeper.hullCount;
    let east = 0;
    const checkOnce = () => {
      east += STEP;
      pose(east % 5000, 0, 3000, 90, pos, quat);
      return sweeper.check(world, pos, quat, false);
    };
    checkOnce();
    for (let i = 0; i < 50; i++) {
      world.samples = 0;
      world.rays = 0;
      expect(checkOnce()).toBeNull();
      expect(world.samples).toBeLessThanOrEqual(sweeper.hullCount * 6 + extra * 6);
      expect(world.rays).toBeLessThanOrEqual(sweeper.pointCount + sweeper.boneCount + sweeper.diagonalCount);
    }
    // Heap growth per check: no objects of its own; what remains is V8 boxing the doubles that
    // cross non-inlined calls (the probe's arguments and results), well under 64 B per probe call.
    const calls = world.samples + world.rays;
    let largest = -Infinity;
    for (let block = 0; block < 8; block++) {
      const before = process.memoryUsage().heapUsed;
      for (let i = 0; i < 2000; i++) checkOnce();
      largest = Math.max(largest, process.memoryUsage().heapUsed - before);
    }
    expect(largest / 2000).toBeLessThan(64 * calls);
  });
});

describe('collision sweep at low speed: the same results as the per-check test it replaces', () => {
  const ids: AircraftId[] = [...CIVIL_AIRCRAFT_IDS, 'f16c'];
  it.each(ids)('%s grazing the fixture hill at 60 m/s', (id) => {
    const { hull, lowest } = hullOf(id);
    const { hill } = FIXTURE;
    const terrain = (_east: number, latRad: number, lonRad: number) => fixtureTerrainHeight(latRad, lonRad);
    // Level, heading east, along the hill's centre line, the lowest point 3 m below the summit.
    const heightM = FIXTURE.groundHeightM + hill.heightM - 3 + lowest.pos[2];
    const run = (options?: SweepOptions) => {
      const sweeper = new CollisionSweeper(hull, options);
      const world = probe(terrain);
      const results: (string | null)[] = [];
      const pos: Vec3 = [0, 0, 0];
      const quat: Quat = [0, 0, 0, 1];
      for (let k = 0; k * 60 * CHECK_S < 400; k++) {
        pose(hill.eastM - 300 + k * 60 * CHECK_S, hill.northM, heightM, 90, pos, quat);
        const hit = sweeper.check(world, pos, quat, false);
        results.push(hit);
        if (hit !== null) break;
      }
      return results;
    };
    const now = run();
    expect(now[now.length - 1]).toBe('terrain');
    expect(now).toEqual(run(LEGACY));
  });
});

describe('collision check cost over a dense city tile (wall clock, real GroundProbe and buildings source)', () => {
  // A z14 tile (Midtown Manhattan) filled with 1 600 blocks of 36 x 36 m and 100 m, 24 m apart.
  const GROUND = 10;
  const ROOF = 100;
  const blocks = [];
  for (let i = 0; i < 40; i++) {
    for (let j = 0; j < 40; j++) blocks.push(building([rect(48 + i * 100, 48 + j * 100, 108 + i * 100, 108 + j * 100)], ROOF));
  }
  const tile = buildTile({ ...TILE, decoded: decoded(blocks), ground: { kind: 'constant', heightM: GROUND }, exclusions: [] });
  const world = new GroundProbe({ name: 'terrain', heightAt: () => GROUND, raycast: () => null });
  world.addSource(new BuildingsCollisionSource(new Map([[buildingTileKey(TILE.z, TILE.x, TILE.y), new TileCollision(frameOf(), tile.collision)]])));

  /** Mean wall-clock time of one check, microseconds, flying east over the blocks `clearM` above the roofs at 250 m/s. */
  function microsecondsPerCheck(id: AircraftId, clearM: number): number {
    const { hull, lowest } = hullOf(id);
    const sweeper = new CollisionSweeper(hull);
    const pos: Vec3 = [0, 0, 0];
    const quat: Quat = [0, 0, 0, 1];
    const heightM = GROUND + ROOF + clearM + lowest.pos[2];
    // Tile units are about 0.6 m here.
    let u = 200;
    const checkOnce = () => {
      u += 250 * CHECK_S / 0.6;
      if (u > 3800) {
        u = 200;
        sweeper.reset();
      }
      const { latRad, lonRad } = unitToLatLon(u, 2000);
      geodeticToEcef(latRad, lonRad, heightM, pos);
      bodyToEcefQuat(latRad, lonRad, Math.PI / 2, 0, 0, quat);
      expect(sweeper.check(world, pos, quat, false)).toBeNull();
    };
    for (let i = 0; i < 200; i++) checkOnce();
    const checks = 1500;
    const started = performance.now();
    for (let i = 0; i < checks; i++) checkOnce();
    return ((performance.now() - started) / checks) * 1000;
  }

  // Budget: half a millisecond per check (3 % of a 60 Hz frame) skimming 3 m over the roofs,
  // where every ray is cast; a quarter of that 300 m up, where the broadphase skips them. About
  // 85 / 40 us (A350) and 23 / 12 us (F-16) on the development machine.
  it.each(['a359', 'f16c'] as AircraftId[])('%s: a check stays within its time budget skimming the roofs and above them', (id) => {
    expect(microsecondsPerCheck(id, 3)).toBeLessThan(500);
    expect(microsecondsPerCheck(id, 300)).toBeLessThan(125);
  });
});

// Keep the north conversion honest (the mast offset above is in metres north).
describe('fixture frame used by these tests', () => {
  it('converts metres north and east consistently with the fixture', () => {
    expect(fixturePoint(0, 1000).latRad - ORIGIN.latRad).toBeCloseTo(1000 * RAD_PER_M_NORTH, 12);
    expect(eastOf(fixturePoint(1234, 0).lonRad)).toBeCloseTo(1234, 6);
  });
});
