/**
 * Geometry shared by the cockpit overlay and its tests. Pure: no DOM, no three.js, no Cesium.
 *
 * The COCKPIT FRAME ("C") is the frame every cockpit layout is written in and the three.js
 * scene is drawn in:
 *   origin  on the aircraft centreline, at the station and height of the pilot's eye point
 *           (AircraftSpec.geometry.eye; left seat for side-by-side cockpits),
 *   x       to the right (starboard),
 *   y       up (body -z),
 *   z       aft (body -x), i.e. the pilot looks along -z, as a three.js camera does.
 * Because the whole cockpit is rigid with the airframe, the three.js camera only needs the
 * pilot's eye point and head direction in this frame; the world behind the windows is drawn by
 * Cesium from the same eye point and direction (CameraRig), so the two pictures line up.
 *
 * Body frame: x forward, y right, z down, origin at the nominal CG (src/sim/types.ts).
 */
import type { Vec3 } from '@/sim/types';
import { lookBasisBody, type LookState } from '../cameraMath';

/** Converts a body-frame point to the cockpit frame of an aircraft whose eye point is `eyeBody`. */
export function bodyPointToCockpit(eyeBody: Readonly<Vec3>, point: Readonly<Vec3>, out: Vec3): Vec3 {
  const x = point[1];
  const y = eyeBody[2] - point[2];
  const z = eyeBody[0] - point[0];
  out[0] = x;
  out[1] = y;
  out[2] = z;
  return out;
}

/** Converts a body-frame direction to the cockpit frame (rotation only). */
export function bodyVectorToCockpit(vector: Readonly<Vec3>, out: Vec3): Vec3 {
  const x = vector[1];
  const y = -vector[2];
  const z = -vector[0];
  out[0] = x;
  out[1] = y;
  out[2] = z;
  return out;
}

/** The pilot's eye point in the cockpit frame: on the eye station and height, `eye.y` off the centreline. */
export function cockpitEyePoint(eyeBody: Readonly<Vec3>, out: Vec3 = [0, 0, 0]): Vec3 {
  out[0] = eyeBody[1];
  out[1] = 0;
  out[2] = 0;
  return out;
}

/**
 * The head direction and "up" in the cockpit frame for a look state, using exactly the maths
 * CameraRig uses for Cesium's camera (lookBasisBody), so both pictures turn together.
 */
export function cockpitLookBasis(look: Readonly<LookState>, outForward: Vec3, outUp: Vec3): void {
  lookBasisBody(look, outForward, outUp);
  bodyVectorToCockpit(outForward, outForward);
  bodyVectorToCockpit(outUp, outUp);
}

/**
 * Vertical field of view of Cesium's PerspectiveFrustum: its `fov` is the angle across the
 * LARGER side of the picture (horizontal in landscape, vertical in portrait).
 * @param aspect width / height of the picture.
 */
export function verticalFovFromCesium(fov: number, aspect: number): number {
  if (!(aspect > 1)) {
    return fov;
  }
  return 2 * Math.atan(Math.tan(fov / 2) / aspect);
}

/** Light levels for the cockpit interior (linear multipliers, 0..~1.2). */
export interface CockpitLighting {
  /** Overall sky light reaching the cockpit (hemisphere light). */
  ambient: number;
  /** Direct sunlight. */
  sun: number;
  /** Panel flood / instrument lighting the crew switches on at night (0..1). */
  panelLights: number;
  /** Brightness of the self-lit displays (dimmed at night as crews do). */
  displays: number;
}

const DEG = Math.PI / 180;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(Math.max((x - edge0) / (edge1 - edge0), 0), 1);
  return t * t * (3 - 2 * t);
}

/**
 * Cockpit light levels for a sun elevation above the local horizon (radians): full daylight from
 * about 10 degrees, civil twilight down to -6 degrees, night below about -12 degrees.
 */
export function cockpitLighting(sunElevationRad: number): CockpitLighting {
  const elevation = Number.isFinite(sunElevationRad) ? sunElevationRad : 0;
  const day = smoothstep(-12 * DEG, 10 * DEG, elevation);
  const sunUp = smoothstep(-1 * DEG, 8 * DEG, elevation);
  return {
    ambient: 0.06 + 0.94 * day,
    sun: sunUp,
    panelLights: 1 - smoothstep(-8 * DEG, 4 * DEG, elevation),
    displays: 0.72 + 0.28 * day,
  };
}
