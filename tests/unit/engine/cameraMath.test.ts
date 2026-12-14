import { describe, expect, it } from 'vitest';
import {
  CHASE_VERTICAL_FOV,
  DOUBLE_TAP_MAX_MS,
  LOOK_MAX_PITCH,
  LOOK_MAX_YAW,
  ORBIT_DEFAULT_PITCH,
  ORBIT_MAX_PITCH,
  ORBIT_MIN_PITCH,
  applyLookDrag,
  applyOrbitDrag,
  applyZoom,
  approachAngle,
  cesiumFov,
  chaseAimHeightM,
  chaseDistanceLimits,
  chaseGroundClearanceM,
  chaseOffsetNed,
  heightAboveSurface,
  isDoubleTap,
  lookBasisBody,
  smoothingFactor,
  verticalFovFor,
  wheelZoomFactor,
  wrapAngle,
  type LookState,
  type OrbitState,
} from '@/engine/render/cameraMath';
import type { Vec3 } from '@/sim/types';

const DEG = Math.PI / 180;

function orbit(partial: Partial<OrbitState> = {}): OrbitState {
  return { yaw: 0, pitch: ORBIT_DEFAULT_PITCH, distanceM: 20, ...partial };
}

describe('chase camera geometry', () => {
  it('scales zoom limits with the aircraft', () => {
    const small = chaseDistanceLimits(6.19);
    const big = chaseDistanceLimits(46);
    expect(small.minM).toBeLessThan(small.defaultM);
    expect(small.defaultM).toBeLessThan(small.maxM);
    // The camera never starts inside the aircraft's bounding sphere.
    expect(small.minM).toBeGreaterThan(6.19);
    expect(big.defaultM / small.defaultM).toBeCloseTo(46 / 6.19, 5);
  });

  it('clamps zoom to the limits', () => {
    const limits = chaseDistanceLimits(10);
    expect(applyZoom(limits.defaultM, 0.0001, limits)).toBe(limits.minM);
    expect(applyZoom(limits.defaultM, 1000, limits)).toBe(limits.maxM);
    expect(applyZoom(limits.defaultM, Number.NaN, limits)).toBe(limits.defaultM);
    expect(wheelZoomFactor(100)).toBeGreaterThan(1);
    expect(wheelZoomFactor(-100)).toBeLessThan(1);
    expect(wheelZoomFactor(100) * wheelZoomFactor(-100)).toBeCloseTo(1, 10);
  });

  it('puts the camera behind and above the aircraft, on its heading', () => {
    const out: Vec3 = [0, 0, 0];
    // Heading north: behind is south (negative north), above is negative down.
    chaseOffsetNed(0, orbit({ distanceM: 20 }), out);
    expect(out[0]).toBeLessThan(-19);
    expect(Math.abs(out[1])).toBeLessThan(1e-9);
    expect(out[2]).toBeLessThan(0);
    expect(Math.hypot(...out)).toBeCloseTo(20, 9);
    // Heading east: behind is west.
    chaseOffsetNed(90 * DEG, orbit({ distanceM: 20 }), out);
    expect(out[1]).toBeLessThan(-19);
    // Orbit yaw +90 deg turns the view right: the camera sits on the left (west) side of a
    // north-bound aircraft, looking east at it.
    chaseOffsetNed(0, orbit({ yaw: 90 * DEG, pitch: 0 }), out);
    expect(out[1]).toBeCloseTo(-20, 9);
    // A drag to the right swings the camera to the aircraft's right (east) side.
    const dragged = orbit({ pitch: 0 });
    applyOrbitDrag(dragged, 200, 0, 800);
    chaseOffsetNed(0, dragged, out);
    expect(out[1]).toBeGreaterThan(0);
  });

  it('turns the orbit with drags and keeps the elevation in range', () => {
    const state = orbit();
    applyOrbitDrag(state, 100, 0, 800);
    expect(state.yaw).toBeLessThan(0);
    applyOrbitDrag(state, 0, 10_000, 800);
    expect(state.pitch).toBe(ORBIT_MAX_PITCH);
    applyOrbitDrag(state, 0, -100_000, 800);
    expect(state.pitch).toBe(ORBIT_MIN_PITCH);
    applyOrbitDrag(state, 1e6, 0, 800);
    expect(state.yaw).toBeGreaterThan(-Math.PI - 1e-9);
    expect(state.yaw).toBeLessThanOrEqual(Math.PI);
  });

  it('aims above the aircraft so the horizon sits in the upper part of the picture', () => {
    expect(chaseAimHeightM(20)).toBeGreaterThan(0);
    expect(chaseAimHeightM(20)).toBeLessThan(20 * Math.tan(CHASE_VERTICAL_FOV / 2));
  });

  it('never lets the camera below the surface', () => {
    expect(heightAboveSurface(100, 120, 2)).toBe(122);
    expect(heightAboveSurface(130, 120, 2)).toBe(130);
    expect(heightAboveSurface(100, undefined, 2)).toBe(100);
    expect(chaseGroundClearanceM(200)).toBeGreaterThan(chaseGroundClearanceM(20));
  });
});

describe('smoothing and angles', () => {
  it('wraps angles to (-pi, pi]', () => {
    expect(wrapAngle(3 * Math.PI)).toBeCloseTo(Math.PI, 12);
    expect(wrapAngle(-Math.PI)).toBeCloseTo(Math.PI, 12);
    expect(wrapAngle(0.5)).toBe(0.5);
  });

  it('approaches an angle along the shorter way round', () => {
    const next = approachAngle(170 * DEG, -170 * DEG, 0.5);
    expect(Math.abs(wrapAngle(next - 180 * DEG))).toBeLessThan(1e-9);
  });

  it('is frame-rate independent', () => {
    const tau = 0.5;
    let fast = 0;
    for (let i = 0; i < 60; i += 1) {
      fast += (1 - fast) * smoothingFactor(1 / 60, tau);
    }
    let slow = 0;
    for (let i = 0; i < 10; i += 1) {
      slow += (1 - slow) * smoothingFactor(1 / 10, tau);
    }
    expect(fast).toBeCloseTo(slow, 10);
    expect(smoothingFactor(0, tau)).toBe(0);
    expect(smoothingFactor(1, 0)).toBe(1);
  });
});

describe('field of view', () => {
  it('keeps the base vertical field of view on landscape screens', () => {
    expect(verticalFovFor(CHASE_VERTICAL_FOV, 16 / 9)).toBeCloseTo(CHASE_VERTICAL_FOV, 12);
  });

  it('opens the vertical field of view on a portrait phone so the sides are not cut off', () => {
    const portrait = verticalFovFor(CHASE_VERTICAL_FOV, 390 / 844);
    expect(portrait).toBeGreaterThan(CHASE_VERTICAL_FOV);
    const horizontal = 2 * Math.atan(Math.tan(portrait / 2) * (390 / 844));
    expect(horizontal).toBeGreaterThanOrEqual(44 * DEG - 1e-9);
  });

  it("converts to Cesium's convention (the angle across the larger side)", () => {
    expect(cesiumFov(50 * DEG, 0.5)).toBe(50 * DEG);
    const wide = cesiumFov(50 * DEG, 16 / 9);
    expect(Math.tan(wide / 2)).toBeCloseTo(Math.tan(25 * DEG) * (16 / 9), 12);
  });
});

describe('first-person look', () => {
  it('looks straight ahead along the nose with the head upright by default', () => {
    const direction: Vec3 = [0, 0, 0];
    const up: Vec3 = [0, 0, 0];
    lookBasisBody({ yaw: 0, pitch: 0 }, direction, up);
    expect(direction).toEqual([1, 0, -0]);
    expect(up[2]).toBe(-1);
  });

  it('turns right and up as asked, with an orthonormal basis', () => {
    const direction: Vec3 = [0, 0, 0];
    const up: Vec3 = [0, 0, 0];
    lookBasisBody({ yaw: 90 * DEG, pitch: 30 * DEG }, direction, up);
    expect(direction[1]).toBeGreaterThan(0.8);
    expect(direction[2]).toBeLessThan(0);
    expect(Math.hypot(...direction)).toBeCloseTo(1, 12);
    expect(Math.hypot(...up)).toBeCloseTo(1, 12);
    expect(direction[0] * up[0] + direction[1] * up[1] + direction[2] * up[2]).toBeCloseTo(0, 12);
  });

  it('limits how far the head turns', () => {
    const look: LookState = { yaw: 0, pitch: 0 };
    applyLookDrag(look, -1e6, -1e6, 800);
    expect(look.yaw).toBe(LOOK_MAX_YAW);
    expect(look.pitch).toBeGreaterThanOrEqual(-90 * DEG);
    applyLookDrag(look, 0, 1e6, 800);
    expect(look.pitch).toBe(LOOK_MAX_PITCH);
  });
});

describe('double tap', () => {
  it('needs two taps close together in time and place', () => {
    const first = { timeMs: 1000, x: 100, y: 100 };
    expect(isDoubleTap(null, first)).toBe(false);
    expect(isDoubleTap(first, { timeMs: 1200, x: 110, y: 105 })).toBe(true);
    expect(isDoubleTap(first, { timeMs: 1000 + DOUBLE_TAP_MAX_MS + 1, x: 100, y: 100 })).toBe(false);
    expect(isDoubleTap(first, { timeMs: 1100, x: 300, y: 100 })).toBe(false);
  });
});
