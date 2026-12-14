import { describe, expect, it } from 'vitest';
import {
  DEG_TO_RAD,
  bodyToEcefQuat,
  ecefToNedMatrix,
  eulerFromBodyToEcefQuat,
  eulerFromQuat,
  mat3MulVec,
  nedToEcefQuat,
  nedVectorToEcef,
  quatConjugate,
  quatFromEuler,
  quatMultiply,
  quatNormalize,
  quatRotate,
  quatRotateInverse,
  quatToMatrix,
  wrapPi,
  type EulerAngles,
  type Mat3,
  type Quat,
  type Vec3,
} from '@/lib/geo';

function expectVec(actual: Vec3, expected: Vec3, digits = 12): void {
  for (let i = 0; i < 3; i++) expect(actual[i]).toBeCloseTo(expected[i], digits);
}

describe('quaternion basics', () => {
  it('rotates by 90 degrees about z', () => {
    const q: Quat = [0, 0, Math.SQRT1_2, Math.SQRT1_2];
    const out: Vec3 = [0, 0, 0];
    expectVec(quatRotate(q, [1, 0, 0], out), [0, 1, 0]);
    expectVec(quatRotateInverse(q, [0, 1, 0], out), [1, 0, 0]);
  });

  it('composes: (a * b) applies b first', () => {
    const a = quatFromEuler(0.7, 0, 0, [0, 0, 0, 1]);
    const b = quatFromEuler(0, 0.3, 0, [0, 0, 0, 1]);
    const ab = quatMultiply(a, b, [0, 0, 0, 1]);
    const v: Vec3 = [0.3, -1.2, 2.5];
    const step: Vec3 = [0, 0, 0];
    const direct: Vec3 = [0, 0, 0];
    quatRotate(a, quatRotate(b, v, step), step);
    quatRotate(ab, v, direct);
    expectVec(direct, step);
  });

  it('matrix form agrees with quatRotate and conjugate inverts', () => {
    const q = quatNormalize([0.2, -0.5, 0.1, 0.8]);
    const m: Mat3 = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    quatToMatrix(q, m);
    const v: Vec3 = [4, -2, 9];
    const a: Vec3 = [0, 0, 0];
    const b: Vec3 = [0, 0, 0];
    quatRotate(q, v, a);
    mat3MulVec(m, v, b);
    expectVec(a, b);
    const inv = quatConjugate(q, [0, 0, 0, 1]);
    expectVec(quatRotate(inv, a, b), v);
    const ident = quatMultiply(q, inv, [0, 0, 0, 1]);
    expect(ident[3]).toBeCloseTo(1, 12);
    expect(Math.hypot(ident[0], ident[1], ident[2])).toBeLessThan(1e-12);
  });

  it('normalises, and maps the zero quaternion to identity', () => {
    const q = quatNormalize([0, 3, 0, 4]);
    expect(q[0]).toBe(0);
    expect(q[1]).toBeCloseTo(0.6, 15);
    expect(q[2]).toBe(0);
    expect(q[3]).toBeCloseTo(0.8, 15);
    expect(quatNormalize([0, 0, 0, 0])).toEqual([0, 0, 0, 1]);
  });
});

describe('Euler angles (3-2-1, body -> NED)', () => {
  it('heading turns the nose from north towards east', () => {
    const q = quatFromEuler(90 * DEG_TO_RAD, 0, 0, [0, 0, 0, 1]);
    const out: Vec3 = [0, 0, 0];
    expectVec(quatRotate(q, [1, 0, 0], out), [0, 1, 0]);
  });

  it('positive pitch raises the nose (negative down component)', () => {
    const q = quatFromEuler(0, 30 * DEG_TO_RAD, 0, [0, 0, 0, 1]);
    const out: Vec3 = [0, 0, 0];
    quatRotate(q, [1, 0, 0], out);
    expect(out[2]).toBeCloseTo(-0.5, 12);
    expect(out[0]).toBeCloseTo(Math.cos(30 * DEG_TO_RAD), 12);
  });

  it('positive roll lowers the right wing (positive down component)', () => {
    const q = quatFromEuler(0, 0, 30 * DEG_TO_RAD, [0, 0, 0, 1]);
    const out: Vec3 = [0, 0, 0];
    quatRotate(q, [0, 1, 0], out);
    expect(out[2]).toBeCloseTo(0.5, 12);
  });

  it('round-trips through eulerFromQuat', () => {
    const e: EulerAngles = { heading: 0, pitch: 0, roll: 0 };
    const q: Quat = [0, 0, 0, 1];
    for (const [h, p, r] of [
      [0, 0, 0],
      [10, 5, -20],
      [359, -60, 170],
      [181.5, 89, 0],
      [270, -35, -95],
    ]) {
      quatFromEuler(h * DEG_TO_RAD, p * DEG_TO_RAD, r * DEG_TO_RAD, q);
      eulerFromQuat(q, e);
      expect(e.heading / DEG_TO_RAD).toBeCloseTo(h, 6);
      expect(e.pitch / DEG_TO_RAD).toBeCloseTo(p, 6);
      expect(e.roll / DEG_TO_RAD).toBeCloseTo(r, 6);
    }
  });
});

describe('body -> ECEF attitude', () => {
  it('nedToEcefQuat reproduces the NED basis vectors', () => {
    const q: Quat = [0, 0, 0, 1];
    const a: Vec3 = [0, 0, 0];
    const b: Vec3 = [0, 0, 0];
    for (const [latDeg, lonDeg] of [
      [0, 0],
      [48.86, 2.29],
      [-33.86, 151.21],
      [89.5, -120],
      [-89.5, 179.9],
    ]) {
      const lat = latDeg * DEG_TO_RAD;
      const lon = lonDeg * DEG_TO_RAD;
      nedToEcefQuat(lat, lon, q);
      for (const axis of [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ] as Vec3[]) {
        quatRotate(q, axis, a);
        nedVectorToEcef(axis, lat, lon, b);
        expectVec(a, b);
      }
    }
  });

  it('level, heading north at (0, 0): nose along +z, right wing along +y, belly towards -x', () => {
    const q = bodyToEcefQuat(0, 0, 0, 0, 0, [0, 0, 0, 1]);
    const out: Vec3 = [0, 0, 0];
    expectVec(quatRotate(q, [1, 0, 0], out), [0, 0, 1]);
    expectVec(quatRotate(q, [0, 1, 0], out), [0, 1, 0]);
    expectVec(quatRotate(q, [0, 0, 1], out), [-1, 0, 0]);
  });

  it('nose direction expressed in local NED matches heading and pitch', () => {
    const lat = 51.47 * DEG_TO_RAD;
    const lon = -0.45 * DEG_TO_RAD;
    const heading = 271 * DEG_TO_RAD;
    const pitch = 12 * DEG_TO_RAD;
    const q = bodyToEcefQuat(lat, lon, heading, pitch, 25 * DEG_TO_RAD, [0, 0, 0, 1]);
    const noseEcef = quatRotate(q, [1, 0, 0], [0, 0, 0]);
    const m: Mat3 = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    const noseNed = mat3MulVec(ecefToNedMatrix(lat, lon, m), noseEcef, [0, 0, 0]);
    expect(noseNed[0]).toBeCloseTo(Math.cos(pitch) * Math.cos(heading), 12);
    expect(noseNed[1]).toBeCloseTo(Math.cos(pitch) * Math.sin(heading), 12);
    expect(noseNed[2]).toBeCloseTo(-Math.sin(pitch), 12);
  });

  it('round-trips heading / pitch / roll anywhere on Earth', () => {
    const q: Quat = [0, 0, 0, 1];
    const e: EulerAngles = { heading: 0, pitch: 0, roll: 0 };
    for (const [latDeg, lonDeg] of [
      [0, 0],
      [48.86, 2.29],
      [-22.95, -43.21],
      [89.99, 45],
      [-89.99, -179.5],
      [35.68, 179.99],
    ]) {
      for (const [h, p, r] of [
        [0, 0, 0],
        [45, 10, -30],
        [200, -25, 60],
        [359.5, 80, 179],
      ]) {
        bodyToEcefQuat(latDeg * DEG_TO_RAD, lonDeg * DEG_TO_RAD, h * DEG_TO_RAD, p * DEG_TO_RAD, r * DEG_TO_RAD, q);
        expect(Math.hypot(q[0], q[1], q[2], q[3])).toBeCloseTo(1, 14);
        eulerFromBodyToEcefQuat(q, latDeg * DEG_TO_RAD, lonDeg * DEG_TO_RAD, e);
        // Compare headings on the circle: 0 may come back as 360 - epsilon.
        expect(Math.abs(wrapPi(e.heading - h * DEG_TO_RAD))).toBeLessThan(1e-8);
        expect(e.heading).toBeGreaterThanOrEqual(0);
        expect(e.heading).toBeLessThan(2 * Math.PI);
        expect(e.pitch / DEG_TO_RAD).toBeCloseTo(p, 6);
        expect(e.roll / DEG_TO_RAD).toBeCloseTo(r, 6);
      }
    }
  });
});
