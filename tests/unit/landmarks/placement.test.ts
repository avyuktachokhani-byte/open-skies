import { Axis, Cartesian3, Matrix4 } from 'cesium';
import { describe, expect, it } from 'vitest';
import { ecefToGeodetic, geodeticToEcef } from '@/lib/geo/ecef';
import { ecefToEnuMatrix } from '@/lib/geo/frames';
import type { Vec3 } from '@/lib/geo/wgs84';
import {
  anchorFrame,
  cesiumModelMatrix,
  combineGround,
  distanceFromAnchor,
  ecefDirectionToModel,
  ecefToModel,
  exclusionZones,
  groundSamplePoints,
  modelPointToGeodetic,
  modelToEcef,
  placeOnGround,
} from '@/engine/world/landmarks/placement';
import type { LandmarkPlacement } from '@/engine/world/landmarks/types';

const DEG = Math.PI / 180;

function enu(latRad: number, lonRad: number): { east: Vec3; north: Vec3; up: Vec3 } {
  const m = ecefToEnuMatrix(latRad, lonRad, [0, 0, 0, 0, 0, 0, 0, 0, 0]);
  return { east: [m[0], m[1], m[2]], north: [m[3], m[4], m[5]], up: [m[6], m[7], m[8]] };
}

const dot = (a: readonly number[], b: readonly number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

describe('anchor frame', () => {
  it('points +Z along the heading, +X to its left and +Y up', () => {
    const lat = 37.8 * DEG;
    const lon = -122.5 * DEG;
    const { east, north, up } = enu(lat, lon);
    const f0 = anchorFrame(lat, lon, 10, 0);
    expect(dot(f0.forward, north)).toBeCloseTo(1, 12);
    expect(dot(f0.left, east)).toBeCloseTo(-1, 12);
    expect(dot(f0.up, up)).toBeCloseTo(1, 12);
    const f90 = anchorFrame(lat, lon, 10, 90);
    expect(dot(f90.forward, east)).toBeCloseTo(1, 12);
    expect(dot(f90.left, north)).toBeCloseTo(1, 12);
    const f354 = anchorFrame(lat, lon, 10, 354.7);
    // Right-handed: left x up = forward.
    const [l, u, f] = [f354.left, f354.up, f354.forward];
    const cross: Vec3 = [l[1] * u[2] - l[2] * u[1], l[2] * u[0] - l[0] * u[2], l[0] * u[1] - l[1] * u[0]];
    expect(dot(cross, f)).toBeCloseTo(1, 12);
    expect(dot(f, east)).toBeCloseTo(Math.sin(354.7 * DEG), 12);
  });

  it('round-trips points and directions between the model frame and ECEF', () => {
    const frame = anchorFrame(29.9791675 * DEG, 31.1342135 * DEG, 76.2, 0);
    const p: Vec3 = [335.8, 136.4, -352.3];
    const ecef = modelToEcef(frame, p, [0, 0, 0]);
    const back = ecefToModel(frame, ecef, [0, 0, 0]);
    back.forEach((v, i) => expect(v).toBeCloseTo(p[i], 6));
    const dir = ecefDirectionToModel(frame, frame.up, [0, 0, 0]);
    expect(dir[1]).toBeCloseTo(1, 12);
    // The origin is at the anchor and the given height.
    const g = { lat: 0, lon: 0, height: 0 };
    ecefToGeodetic(frame.origin[0], frame.origin[1], frame.origin[2], g);
    expect(g.lat / DEG).toBeCloseTo(29.9791675, 9);
    expect(g.height).toBeCloseTo(76.2, 6);
  });

  it('gives Cesium the matrix that puts each glTF vertex where the model frame says', () => {
    // Cesium's own axis correction for a glTF (up +Y, forward +Z), applied before modelMatrix.
    // The constants exist at runtime but Cesium's typings leave them out.
    const axis = Axis as unknown as { Y_UP_TO_Z_UP: Matrix4; Z_UP_TO_X_UP: Matrix4 };
    const correction = Matrix4.multiply(axis.Y_UP_TO_Z_UP, axis.Z_UP_TO_X_UP, new Matrix4());
    for (const heading of [0, 90, 314.2, 354.7]) {
      const frame = anchorFrame(48.8582606 * DEG, 2.2944984 * DEG, 85, heading);
      const matrix = Matrix4.unpack(cesiumModelMatrix(frame), 0, new Matrix4());
      const full = Matrix4.multiply(matrix, correction, new Matrix4());
      for (const p of [
        [0, 0, 0],
        [10, 0, 0],
        [0, 330, 0],
        [-62.45, 0, 62.45],
      ] as Vec3[]) {
        const viaCesium = Matrix4.multiplyByPoint(full, new Cartesian3(p[0], p[1], p[2]), new Cartesian3());
        const expected = modelToEcef(frame, p, [0, 0, 0]);
        expect(Cartesian3.distance(viaCesium, new Cartesian3(...expected))).toBeLessThan(1e-6);
      }
    }
  });

  it('measures ground distances and model-frame ground points', () => {
    const frame = anchorFrame(10 * DEG, -30 * DEG, 0, 90);
    const p = modelPointToGeodetic(frame, [0, 1000]);
    // 1 km toward the heading (east): same latitude to the centimetre, 1 km on the ground.
    expect(Math.abs(p.latRad - 10 * DEG) * frame.metresPerLat).toBeLessThan(0.1);
    expect(distanceFromAnchor(frame, p.latRad, p.lonRad)).toBeCloseTo(1000, 0);
    const q = modelPointToGeodetic(frame, [500, 0]);
    // +X is left of east: north.
    expect((q.latRad - 10 * DEG) * frame.metresPerLat).toBeCloseTo(500, 0);
    const ecef = geodeticToEcef(q.latRad, q.lonRad, 0, [0, 0, 0]);
    const local = ecefToModel(frame, ecef, [0, 0, 0]);
    expect(local[0]).toBeCloseTo(500, 1);
    // The ellipsoid falls below the tangent plane by about d^2 / 2R.
    expect(local[1]).toBeCloseTo(-(500 ** 2) / (2 * 6_378_000), 2);
  });
});

describe('ground placement', () => {
  it('combines samples by rule', () => {
    expect(combineGround([3, 1, 2], 'min')).toBe(1);
    expect(combineGround([3, 1, 2, 10], 'median')).toBe(2.5);
    expect(combineGround([3, 1, 2], 'median')).toBe(2);
    expect(combineGround([3, 1, 2], 'mean')).toBe(2);
    expect(() => combineGround([], 'mean')).toThrow();
  });

  const placement: LandmarkPlacement = {
    samples: [
      [100, 0],
      [-100, 0],
      [0, 100],
    ],
    rule: 'median',
    baseY: 2,
    parts: [{ node: 'annex', samples: [[400, 0]], rule: 'min', baseY: 0 }],
  };
  const entry = { anchor: { latDeg: 30, lonDeg: 31 }, headingDeg: 0, placement };

  it('puts baseY on the main ground and every part on its own ground', () => {
    const placed = placeOnGround(entry, [60, 58, 61], [[71]]);
    expect(placed.groundM).toBe(60);
    expect(placed.frame.heightM).toBe(58);
    // The annex's base (y 0) must end up on 71 m: 58 + offset = 71.
    expect(placed.partOffsets.get('annex')).toBe(13);
  });

  it('lists the sample points at their model-frame positions', () => {
    const points = groundSamplePoints(entry);
    expect(points.main).toHaveLength(3);
    expect(points.parts[0]).toHaveLength(1);
    expect(points.radiusM).toBe(400);
    const frame = anchorFrame(30 * DEG, 31 * DEG, 0, 0);
    // Heading 0: +X is west.
    expect((points.main[0].lonRad - 31 * DEG) * frame.metresPerLon).toBeCloseTo(-100, 1);
    expect((points.main[2].latRad - 30 * DEG) * frame.metresPerLat).toBeCloseTo(100, 1);
  });

  it('turns model-frame exclusions into geodetic zones', () => {
    const frame = anchorFrame(48.8582606 * DEG, 2.2944984 * DEG, 0, 314.2);
    const zones = exclusionZones(frame, [
      { kind: 'circle', centre: [0, 0], radiusM: 80 },
      { kind: 'polygon', points: [[-66, -66], [66, -66], [66, 66], [-66, 66]] },
    ]);
    expect(zones[0]).toMatchObject({ kind: 'circle', radiusM: 80 });
    if (zones[1].kind !== 'polygon') {
      throw new Error('expected a polygon');
    }
    for (const v of zones[1].vertices) {
      expect(distanceFromAnchor(frame, v.latRad, v.lonRad)).toBeCloseTo(66 * Math.SQRT2, 0);
    }
  });
});
