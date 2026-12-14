/**
 * Geodetic <-> ECEF conversion on WGS84.
 *
 * `ecefToGeodetic` is the closed-form solution of Heikkinen (1982) as restated by Zhu (1994,
 * "Conversion of Earth-centered Earth-fixed coordinates to geodetic coordinates", IEEE Trans.
 * AES 30-3): no iteration, valid from about 43 km above the Earth's centre outwards, and
 * accurate to well below a micrometre for any terrestrial or orbital height (see the tests).
 */

import { WGS84_A, WGS84_B, WGS84_E2, WGS84_EP2, type Vec3 } from './wgs84';

/** Geodetic coordinates: latitude and longitude in radians, ellipsoidal height in metres. */
export interface Geodetic {
  lat: number;
  lon: number;
  height: number;
}

const E4 = WGS84_E2 * WGS84_E2;
const A2 = WGS84_A * WGS84_A;
const B2 = WGS84_B * WGS84_B;
/** a^2 - b^2 */
const LINEAR_ECC2 = A2 - B2;

/** Geodetic (radians, metres) to ECEF metres. Writes into and returns `out`. */
export function geodeticToEcef(lat: number, lon: number, height: number, out: Vec3): Vec3 {
  const sLat = Math.sin(lat);
  const cLat = Math.cos(lat);
  const n = WGS84_A / Math.sqrt(1 - WGS84_E2 * sLat * sLat);
  const r = (n + height) * cLat;
  out[0] = r * Math.cos(lon);
  out[1] = r * Math.sin(lon);
  out[2] = (n * (1 - WGS84_E2) + height) * sLat;
  return out;
}

/** ECEF metres to geodetic (radians, metres). Writes into and returns `out`. Allocation-free. */
export function ecefToGeodetic(x: number, y: number, z: number, out: Geodetic): Geodetic {
  const r2 = x * x + y * y;
  const r = Math.sqrt(r2);
  const z2 = z * z;
  const f = 54 * B2 * z2;
  const g = r2 + (1 - WGS84_E2) * z2 - WGS84_E2 * LINEAR_ECC2;
  const c = (E4 * f * r2) / (g * g * g);
  const s = Math.cbrt(1 + c + Math.sqrt(c * c + 2 * c));
  const k = s + 1 / s + 1;
  const p = f / (3 * k * k * g * g);
  const q = Math.sqrt(1 + 2 * E4 * p);
  const r0Sq = 0.5 * A2 * (1 + 1 / q) - (p * (1 - WGS84_E2) * z2) / (q * (1 + q)) - 0.5 * p * r2;
  const r0 = (-p * WGS84_E2 * r) / (1 + q) + Math.sqrt(r0Sq > 0 ? r0Sq : 0);
  const d = r - WGS84_E2 * r0;
  const u = Math.sqrt(d * d + z2);
  const v = Math.sqrt(d * d + (1 - WGS84_E2) * z2);
  const z0 = (B2 * z) / (WGS84_A * v);
  out.height = u * (1 - B2 / (WGS84_A * v));
  out.lat = Math.atan2(z + WGS84_EP2 * z0, r);
  out.lon = Math.atan2(y, x);
  return out;
}
