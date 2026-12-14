/**
 * Pure helpers of the aircraft renderer (no Cesium): how the simulation's body frame maps onto
 * the glTF model, and how moving parts are driven. Unit-tested in
 * tests/unit/engine/aircraftPose.test.ts.
 *
 * Frames: the glTF frame is +Y up, +Z to the nose, +X to the left wing
 * (src/data/modelManifest.ts). Cesium converts a glTF to its own model frame on load (up axis
 * Y -> Z, then forward axis Z -> X: ModelUtility.getAxisCorrectionMatrix), which makes the
 * model frame  X = nose, Y = left wing, Z = up.  The simulation's body frame is x = nose,
 * y = right wing, z = down, so  model = (body.x, -body.y, -body.z)  and
 *     modelMatrix = translate(position) * R(body -> ECEF) * diag(1, -1, -1).
 */
import type { Mat3 } from '@/lib/geo/wgs84';
import type { AircraftSpec, Vec3 } from '@/sim/types';

/**
 * Propellers turn 20 to 45 times a second, far faster than the display refreshes; drawn
 * honestly they strobe, stand still or run backwards. The drawn blade therefore never
 * advances more than this per frame, and less at low power, so it always reads as turning
 * forwards and faster with more power.
 */
export const PROP_MAX_STEP_RAD = 0.62;
const PROP_IDLE_STEP_FRACTION = 0.4;

/**
 * Fills `out` (16 numbers, column-major, Cesium's Matrix4 layout) with the model matrix for an
 * aircraft at ECEF `position` whose body -> ECEF rotation is the row-major matrix `r`.
 * Columns: the model's X (nose = body x), Y (left wing = -body y) and Z (up = -body z) axes in
 * ECEF, then the translation.
 */
export function modelMatrixColumns(r: Mat3, position: Vec3, out: number[]): number[] {
  out[0] = r[0];
  out[1] = r[3];
  out[2] = r[6];
  out[3] = 0;
  out[4] = -r[1];
  out[5] = -r[4];
  out[6] = -r[7];
  out[7] = 0;
  out[8] = -r[2];
  out[9] = -r[5];
  out[10] = -r[8];
  out[11] = 0;
  out[12] = position[0];
  out[13] = position[1];
  out[14] = position[2];
  out[15] = 1;
  return out;
}

/**
 * Flap deflection in degrees for an actual flap position (0..1), interpolated between the
 * type's detents (the detents are not evenly spaced, and on the airliners the first one moves
 * the slats only).
 */
export function flapDegrees(spec: AircraftSpec, flapPos: number): number {
  const detents = spec.flaps;
  if (detents.length === 0) {
    return 0;
  }
  if (flapPos <= detents[0].position) {
    return detents[0].deg;
  }
  for (let i = 1; i < detents.length; i += 1) {
    const low = detents[i - 1];
    const high = detents[i];
    if (flapPos <= high.position) {
      const span = high.position - low.position;
      const t = span > 0 ? (flapPos - low.position) / span : 1;
      return low.deg + (high.deg - low.deg) * t;
    }
  }
  return detents[detents.length - 1].deg;
}

/**
 * How far to turn the drawn propeller this frame, radians.
 * @param rpm real propeller speed.
 * @param maxRpm the type's rated propeller speed.
 */
export function propVisualStep(rpm: number, maxRpm: number, dtSeconds: number): number {
  if (!(rpm > 0) || !(dtSeconds > 0)) {
    return 0;
  }
  const real = (rpm / 60) * 2 * Math.PI * dtSeconds;
  const fraction = Math.min(Math.max(rpm / Math.max(maxRpm, 1), 0), 1);
  const cap = PROP_MAX_STEP_RAD * (PROP_IDLE_STEP_FRACTION + (1 - PROP_IDLE_STEP_FRACTION) * fraction);
  return Math.min(real, cap);
}
