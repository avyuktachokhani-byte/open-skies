/**
 * WGS84 reference ellipsoid (NIMA TR8350.2) and the linear-algebra tuple types used by the
 * geodesy helpers. `Vec3` and `Quat` are structurally identical to the ones in src/sim/types.ts.
 */

export type Vec3 = [number, number, number];
/** [x, y, z, w] */
export type Quat = [number, number, number, number];
/** Row-major 3x3 matrix. */
export type Mat3 = [number, number, number, number, number, number, number, number, number];

/** Semi-major axis (equatorial radius), metres. */
export const WGS84_A = 6378137.0;
/** Flattening. */
export const WGS84_F = 1 / 298.257223563;
/** Semi-minor axis (polar radius), metres. */
export const WGS84_B = WGS84_A * (1 - WGS84_F);
/** First eccentricity squared. */
export const WGS84_E2 = WGS84_F * (2 - WGS84_F);
/** Second eccentricity squared. */
export const WGS84_EP2 = WGS84_E2 / (1 - WGS84_E2);
/** Mean radius (2a + b) / 3, metres: the sphere used for great-circle formulas. */
export const EARTH_MEAN_RADIUS_M = (2 * WGS84_A + WGS84_B) / 3;

export const DEG_TO_RAD = Math.PI / 180;
export const RAD_TO_DEG = 180 / Math.PI;

/** Radius of curvature in the meridian (north-south), metres, at geodetic latitude `lat` (rad). */
export function meridianRadius(lat: number): number {
  const s = Math.sin(lat);
  const w2 = 1 - WGS84_E2 * s * s;
  return (WGS84_A * (1 - WGS84_E2)) / (w2 * Math.sqrt(w2));
}

/** Radius of curvature in the prime vertical (east-west), metres, at geodetic latitude `lat` (rad). */
export function primeVerticalRadius(lat: number): number {
  const s = Math.sin(lat);
  return WGS84_A / Math.sqrt(1 - WGS84_E2 * s * s);
}

/** Wrap an angle in degrees to [-180, 180). */
export function wrapLonDeg(lonDeg: number): number {
  const w = ((((lonDeg + 180) % 360) + 360) % 360) - 180;
  return w;
}

/** Wrap an angle in degrees to [0, 360). */
export function wrap360(deg: number): number {
  const w = ((deg % 360) + 360) % 360;
  return w === 360 ? 0 : w;
}

/** Wrap an angle in radians to (-pi, pi]. */
export function wrapPi(rad: number): number {
  let w = rad % (2 * Math.PI);
  if (w > Math.PI) w -= 2 * Math.PI;
  else if (w <= -Math.PI) w += 2 * Math.PI;
  return w;
}
