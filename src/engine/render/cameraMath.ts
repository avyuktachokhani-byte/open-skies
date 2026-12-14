/**
 * Camera geometry that does not need Cesium: orbit state, zoom limits, offsets, smoothing and
 * field of view. Pure, unit-tested (tests/unit/engine/cameraMath.test.ts).
 *
 * Angles are radians. "NED" vectors are local north / east / down components at the aircraft.
 */
import type { Vec3 } from '@/sim/types';

const DEG = Math.PI / 180;

export interface DistanceLimits {
  minM: number;
  maxM: number;
  defaultM: number;
}

/** How close and how far the chase camera may be for an aircraft of a given bounding radius. */
export function chaseDistanceLimits(boundingRadiusM: number): DistanceLimits {
  const radius = Math.max(boundingRadiusM, 1);
  return { minM: 1.5 * radius, maxM: 14 * radius, defaultM: 3.2 * radius };
}

/** The chase camera's place relative to the aircraft. */
export interface OrbitState {
  /**
   * Rotation around the aircraft, 0 = straight behind. Positive turns the view to the right,
   * i.e. the camera swings round to the aircraft's LEFT side.
   */
  yaw: number;
  /** Elevation above the aircraft's level, positive = looking down on it. */
  pitch: number;
  distanceM: number;
}

export const ORBIT_DEFAULT_PITCH = 11 * DEG;
export const ORBIT_MIN_PITCH = -30 * DEG;
export const ORBIT_MAX_PITCH = 85 * DEG;
/** A drag across the full shorter side of the canvas turns the camera this far. */
const DRAG_TURN_PER_VIEWPORT = 200 * DEG;

export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/** Wraps an angle to (-pi, pi]. */
export function wrapAngle(angle: number): number {
  const wrapped = angle % (2 * Math.PI);
  if (wrapped > Math.PI) {
    return wrapped - 2 * Math.PI;
  }
  if (wrapped <= -Math.PI) {
    return wrapped + 2 * Math.PI;
  }
  return wrapped;
}

/**
 * Applies a pointer drag to an orbit: dragging right swings the camera round to the aircraft's
 * right side (the view turns left, so the scene follows the finger); dragging down raises the
 * camera.
 * @param viewportPx the shorter side of the canvas in CSS pixels.
 */
export function applyOrbitDrag(orbit: OrbitState, dxPx: number, dyPx: number, viewportPx: number): void {
  const perPixel = DRAG_TURN_PER_VIEWPORT / Math.max(viewportPx, 100);
  orbit.yaw = wrapAngle(orbit.yaw - dxPx * perPixel);
  orbit.pitch = clamp(orbit.pitch + dyPx * perPixel, ORBIT_MIN_PITCH, ORBIT_MAX_PITCH);
}

/** Multiplies the distance by `factor` (below 1 zooms in) and keeps it within the limits. */
export function applyZoom(distanceM: number, factor: number, limits: DistanceLimits): number {
  const safe = Number.isFinite(factor) && factor > 0 ? factor : 1;
  return clamp(distanceM * safe, limits.minM, limits.maxM);
}

/** Zoom factor for a mouse-wheel movement of `deltaY` pixels (positive = towards the user = zoom out). */
export function wheelZoomFactor(deltaY: number): number {
  return Math.exp(clamp(deltaY, -600, 600) * 0.0012);
}

/**
 * Vector from the look-at point to the camera, in NED.
 * @param headingRad the direction the camera follows (the aircraft's smoothed true heading).
 */
export function chaseOffsetNed(headingRad: number, orbit: OrbitState, out: Vec3): Vec3 {
  const bearing = headingRad + orbit.yaw;
  const horizontal = Math.cos(orbit.pitch) * orbit.distanceM;
  out[0] = -Math.cos(bearing) * horizontal;
  out[1] = -Math.sin(bearing) * horizontal;
  out[2] = -Math.sin(orbit.pitch) * orbit.distanceM;
  return out;
}

/**
 * How far above the aircraft the camera aims, metres: enough to put the aircraft in the lower
 * middle of the picture and the horizon in the upper third.
 */
export function chaseAimHeightM(distanceM: number): number {
  return 0.13 * distanceM;
}

/** Fraction of the remaining error an exponential filter with time constant `tauS` removes in `dt` seconds. */
export function smoothingFactor(dt: number, tauS: number): number {
  if (!(dt > 0)) {
    return 0;
  }
  if (!(tauS > 0)) {
    return 1;
  }
  return 1 - Math.exp(-dt / tauS);
}

/** Moves `current` towards `target` along the shorter way round by `factor` (0..1). */
export function approachAngle(current: number, target: number, factor: number): number {
  return wrapAngle(current + wrapAngle(target - current) * clamp(factor, 0, 1));
}

/**
 * Height the camera must have so that it does not dip below the surface.
 * @param surfaceHeightM surface under the camera; undefined when unknown (the camera is left alone).
 * @param clearanceM metres to keep above the surface.
 */
export function heightAboveSurface(cameraHeightM: number, surfaceHeightM: number | undefined, clearanceM: number): number {
  if (surfaceHeightM === undefined) {
    return cameraHeightM;
  }
  return Math.max(cameraHeightM, surfaceHeightM + clearanceM);
}

/** Clearance the chase camera keeps above the surface: more when it is far away (and moving fast). */
export function chaseGroundClearanceM(distanceM: number): number {
  return 1.2 + 0.015 * distanceM;
}

export const CHASE_VERTICAL_FOV = 50 * DEG;
export const COCKPIT_VERTICAL_FOV = 58 * DEG;
export const MIN_COCKPIT_VERTICAL_FOV = 25 * DEG;
export const MAX_VERTICAL_FOV = 88 * DEG;
/** On a portrait screen the picture is widened until it shows at least this much side to side. */
const MIN_HORIZONTAL_FOV = 44 * DEG;

/**
 * Vertical field of view for a screen shape: the base value, opened up on narrow (portrait)
 * screens so the horizontal view does not become a keyhole.
 * @param aspect width / height.
 */
export function verticalFovFor(baseVerticalFov: number, aspect: number): number {
  const safeAspect = aspect > 0 && Number.isFinite(aspect) ? aspect : 1;
  const forWidth = 2 * Math.atan(Math.tan(MIN_HORIZONTAL_FOV / 2) / safeAspect);
  return clamp(Math.max(baseVerticalFov, forWidth), 1 * DEG, MAX_VERTICAL_FOV);
}

/**
 * The value Cesium's PerspectiveFrustum.fov expects: the angle across the LARGER side of the
 * screen (horizontal in landscape, vertical in portrait).
 */
export function cesiumFov(verticalFov: number, aspect: number): number {
  if (!(aspect > 1)) {
    return verticalFov;
  }
  return 2 * Math.atan(Math.tan(verticalFov / 2) * aspect);
}

/** First-person look direction relative to the airframe. */
export interface LookState {
  /** Positive = looking right. */
  yaw: number;
  /** Positive = looking up. */
  pitch: number;
}

export const LOOK_MAX_YAW = 150 * DEG;
export const LOOK_MIN_PITCH = -60 * DEG;
export const LOOK_MAX_PITCH = 75 * DEG;
const LOOK_TURN_PER_VIEWPORT = 110 * DEG;

/** Applies a pointer drag to the pilot's head: the view follows the drag (drag left = look right). */
export function applyLookDrag(look: LookState, dxPx: number, dyPx: number, viewportPx: number): void {
  const perPixel = LOOK_TURN_PER_VIEWPORT / Math.max(viewportPx, 100);
  look.yaw = clamp(look.yaw - dxPx * perPixel, -LOOK_MAX_YAW, LOOK_MAX_YAW);
  look.pitch = clamp(look.pitch + dyPx * perPixel, LOOK_MIN_PITCH, LOOK_MAX_PITCH);
}

/**
 * The pilot's view direction and "up" in BODY axes (x forward, y right, z down) for a head
 * turned by `look`. The two vectors are unit length and perpendicular.
 */
export function lookBasisBody(look: LookState, outDirection: Vec3, outUp: Vec3): void {
  const cy = Math.cos(look.yaw);
  const sy = Math.sin(look.yaw);
  const cp = Math.cos(look.pitch);
  const sp = Math.sin(look.pitch);
  outDirection[0] = cp * cy;
  outDirection[1] = cp * sy;
  outDirection[2] = -sp;
  outUp[0] = -sp * cy;
  outUp[1] = -sp * sy;
  outUp[2] = -cp;
}

/** A press-and-release counts as a tap when it was this short and moved this little. */
export const TAP_MAX_MS = 300;
export const TAP_MAX_MOVE_PX = 8;
/** Two taps this close in time and place are a double tap. */
export const DOUBLE_TAP_MAX_MS = 380;
export const DOUBLE_TAP_MAX_DISTANCE_PX = 36;

export interface Tap {
  timeMs: number;
  x: number;
  y: number;
}

/** True when `tap` completes a double tap / double click begun by `previous`. */
export function isDoubleTap(previous: Tap | null, tap: Tap): boolean {
  return (
    previous !== null &&
    tap.timeMs - previous.timeMs <= DOUBLE_TAP_MAX_MS &&
    Math.hypot(tap.x - previous.x, tap.y - previous.y) <= DOUBLE_TAP_MAX_DISTANCE_PX
  );
}
