/**
 * Local tangent frames at a geodetic point and rotations between them and ECEF.
 *
 * NED: x north, y east, z down (the simulation's navigation frame).
 * ENU: x east, y north, z up (the frame Cesium uses for local transforms).
 * All functions write into caller-provided storage and allocate nothing.
 */

import type { Mat3, Vec3 } from './wgs84';

/**
 * Rotation matrix taking ECEF vectors to NED components at (lat, lon) in radians.
 * Its rows are the north, east and down unit vectors expressed in ECEF.
 */
export function ecefToNedMatrix(lat: number, lon: number, out: Mat3): Mat3 {
  const sLat = Math.sin(lat);
  const cLat = Math.cos(lat);
  const sLon = Math.sin(lon);
  const cLon = Math.cos(lon);
  out[0] = -sLat * cLon;
  out[1] = -sLat * sLon;
  out[2] = cLat;
  out[3] = -sLon;
  out[4] = cLon;
  out[5] = 0;
  out[6] = -cLat * cLon;
  out[7] = -cLat * sLon;
  out[8] = -sLat;
  return out;
}

/** Rotation matrix taking ECEF vectors to ENU components; rows are east, north, up in ECEF. */
export function ecefToEnuMatrix(lat: number, lon: number, out: Mat3): Mat3 {
  const sLat = Math.sin(lat);
  const cLat = Math.cos(lat);
  const sLon = Math.sin(lon);
  const cLon = Math.cos(lon);
  out[0] = -sLon;
  out[1] = cLon;
  out[2] = 0;
  out[3] = -sLat * cLon;
  out[4] = -sLat * sLon;
  out[5] = cLat;
  out[6] = cLat * cLon;
  out[7] = cLat * sLon;
  out[8] = sLat;
  return out;
}

/** Unit vector along the outward ellipsoid normal ("up") at (lat, lon), in ECEF. */
export function ellipsoidNormal(lat: number, lon: number, out: Vec3): Vec3 {
  const cLat = Math.cos(lat);
  out[0] = cLat * Math.cos(lon);
  out[1] = cLat * Math.sin(lon);
  out[2] = Math.sin(lat);
  return out;
}

/** out = m * v. `out` may be the same array as `v`. */
export function mat3MulVec(m: Mat3, v: Vec3, out: Vec3): Vec3 {
  const x = v[0];
  const y = v[1];
  const z = v[2];
  out[0] = m[0] * x + m[1] * y + m[2] * z;
  out[1] = m[3] * x + m[4] * y + m[5] * z;
  out[2] = m[6] * x + m[7] * y + m[8] * z;
  return out;
}

/** out = transpose(m) * v. `out` may be the same array as `v`. */
export function mat3TransposeMulVec(m: Mat3, v: Vec3, out: Vec3): Vec3 {
  const x = v[0];
  const y = v[1];
  const z = v[2];
  out[0] = m[0] * x + m[3] * y + m[6] * z;
  out[1] = m[1] * x + m[4] * y + m[7] * z;
  out[2] = m[2] * x + m[5] * y + m[8] * z;
  return out;
}

/** Rotate an ECEF vector into NED components at (lat, lon) in radians. */
export function ecefVectorToNed(v: Vec3, lat: number, lon: number, out: Vec3): Vec3 {
  const sLat = Math.sin(lat);
  const cLat = Math.cos(lat);
  const sLon = Math.sin(lon);
  const cLon = Math.cos(lon);
  const x = v[0];
  const y = v[1];
  const z = v[2];
  const h = cLon * x + sLon * y;
  out[0] = -sLat * h + cLat * z;
  out[1] = -sLon * x + cLon * y;
  out[2] = -cLat * h - sLat * z;
  return out;
}

/** Rotate a NED vector at (lat, lon) in radians into ECEF components. */
export function nedVectorToEcef(v: Vec3, lat: number, lon: number, out: Vec3): Vec3 {
  const sLat = Math.sin(lat);
  const cLat = Math.cos(lat);
  const sLon = Math.sin(lon);
  const cLon = Math.cos(lon);
  const n = v[0];
  const e = v[1];
  const d = v[2];
  const h = -sLat * n - cLat * d;
  out[0] = cLon * h - sLon * e;
  out[1] = sLon * h + cLon * e;
  out[2] = cLat * n - sLat * d;
  return out;
}

/** Rotate an ECEF vector into ENU components at (lat, lon) in radians. */
export function ecefVectorToEnu(v: Vec3, lat: number, lon: number, out: Vec3): Vec3 {
  ecefVectorToNed(v, lat, lon, out);
  const n = out[0];
  out[0] = out[1];
  out[1] = n;
  out[2] = -out[2];
  return out;
}

/** Rotate an ENU vector at (lat, lon) in radians into ECEF components. */
export function enuVectorToEcef(v: Vec3, lat: number, lon: number, out: Vec3): Vec3 {
  const e = v[0];
  const n = v[1];
  const u = v[2];
  out[0] = n;
  out[1] = e;
  out[2] = -u;
  return nedVectorToEcef(out, lat, lon, out);
}
