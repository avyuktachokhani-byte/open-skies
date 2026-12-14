/**
 * Quaternion and Euler-angle helpers.
 *
 * Quaternions are [x, y, z, w]. An attitude quaternion rotates BODY vectors (x forward,
 * y right, z down) into ECEF. Euler angles are the aerospace 3-2-1 sequence relative to the
 * local NED frame: heading psi about down, pitch theta about the intermediate y, roll phi about x.
 */

import type { Mat3, Quat, Vec3 } from './wgs84';

/** Heading, pitch and roll in radians. */
export interface EulerAngles {
  heading: number;
  pitch: number;
  roll: number;
}

/** out = a * b (Hamilton product: apply b first, then a). `out` may alias a or b. */
export function quatMultiply(a: Quat, b: Quat, out: Quat): Quat {
  const ax = a[0];
  const ay = a[1];
  const az = a[2];
  const aw = a[3];
  const bx = b[0];
  const by = b[1];
  const bz = b[2];
  const bw = b[3];
  out[0] = aw * bx + ax * bw + ay * bz - az * by;
  out[1] = aw * by - ax * bz + ay * bw + az * bx;
  out[2] = aw * bz + ax * by - ay * bx + az * bw;
  out[3] = aw * bw - ax * bx - ay * by - az * bz;
  return out;
}

export function quatConjugate(q: Quat, out: Quat): Quat {
  out[0] = -q[0];
  out[1] = -q[1];
  out[2] = -q[2];
  out[3] = q[3];
  return out;
}

/** Normalise in place; a zero quaternion becomes the identity. */
export function quatNormalize(q: Quat): Quat {
  const n = Math.hypot(q[0], q[1], q[2], q[3]);
  if (n > 0) {
    const k = 1 / n;
    q[0] *= k;
    q[1] *= k;
    q[2] *= k;
    q[3] *= k;
  } else {
    q[0] = 0;
    q[1] = 0;
    q[2] = 0;
    q[3] = 1;
  }
  return q;
}

/** Rotate vector v by unit quaternion q. `out` may alias v. */
export function quatRotate(q: Quat, v: Vec3, out: Vec3): Vec3 {
  const x = q[0];
  const y = q[1];
  const z = q[2];
  const w = q[3];
  const vx = v[0];
  const vy = v[1];
  const vz = v[2];
  // t = 2 q_vec x v
  const tx = 2 * (y * vz - z * vy);
  const ty = 2 * (z * vx - x * vz);
  const tz = 2 * (x * vy - y * vx);
  out[0] = vx + w * tx + (y * tz - z * ty);
  out[1] = vy + w * ty + (z * tx - x * tz);
  out[2] = vz + w * tz + (x * ty - y * tx);
  return out;
}

/** Rotate vector v by the inverse of unit quaternion q. `out` may alias v. */
export function quatRotateInverse(q: Quat, v: Vec3, out: Vec3): Vec3 {
  const x = -q[0];
  const y = -q[1];
  const z = -q[2];
  const w = q[3];
  const vx = v[0];
  const vy = v[1];
  const vz = v[2];
  const tx = 2 * (y * vz - z * vy);
  const ty = 2 * (z * vx - x * vz);
  const tz = 2 * (x * vy - y * vx);
  out[0] = vx + w * tx + (y * tz - z * ty);
  out[1] = vy + w * ty + (z * tx - x * tz);
  out[2] = vz + w * tz + (x * ty - y * tx);
  return out;
}

/** Rotation matrix (row-major) equivalent to unit quaternion q: v' = M v. */
export function quatToMatrix(q: Quat, out: Mat3): Mat3 {
  const x = q[0];
  const y = q[1];
  const z = q[2];
  const w = q[3];
  const xx = x * x;
  const yy = y * y;
  const zz = z * z;
  const xy = x * y;
  const xz = x * z;
  const yz = y * z;
  const wx = w * x;
  const wy = w * y;
  const wz = w * z;
  out[0] = 1 - 2 * (yy + zz);
  out[1] = 2 * (xy - wz);
  out[2] = 2 * (xz + wy);
  out[3] = 2 * (xy + wz);
  out[4] = 1 - 2 * (xx + zz);
  out[5] = 2 * (yz - wx);
  out[6] = 2 * (xz - wy);
  out[7] = 2 * (yz + wx);
  out[8] = 1 - 2 * (xx + yy);
  return out;
}

/** Body -> NED quaternion from 3-2-1 Euler angles (radians). */
export function quatFromEuler(heading: number, pitch: number, roll: number, out: Quat): Quat {
  const ch = Math.cos(heading / 2);
  const sh = Math.sin(heading / 2);
  const cp = Math.cos(pitch / 2);
  const sp = Math.sin(pitch / 2);
  const cr = Math.cos(roll / 2);
  const sr = Math.sin(roll / 2);
  out[0] = ch * cp * sr - sh * sp * cr;
  out[1] = ch * sp * cr + sh * cp * sr;
  out[2] = sh * cp * cr - ch * sp * sr;
  out[3] = ch * cp * cr + sh * sp * sr;
  return out;
}

/** 3-2-1 Euler angles of a body -> NED quaternion. Heading is returned in [0, 2 pi). */
export function eulerFromQuat(q: Quat, out: EulerAngles): EulerAngles {
  const x = q[0];
  const y = q[1];
  const z = q[2];
  const w = q[3];
  const sinPitch = 2 * (w * y - x * z);
  out.pitch = Math.asin(sinPitch > 1 ? 1 : sinPitch < -1 ? -1 : sinPitch);
  out.roll = Math.atan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y));
  const heading = Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z));
  // A tiny negative angle plus 2 pi rounds to exactly 2 pi: keep the result in [0, 2 pi).
  const wrapped = heading < 0 ? heading + 2 * Math.PI : heading;
  out.heading = wrapped >= 2 * Math.PI ? 0 : wrapped;
  return out;
}

/**
 * NED -> ECEF quaternion at geodetic (lat, lon) in radians: a rotation of `lon` about the
 * ECEF z axis followed (in the rotated frame) by -(90 deg + lat) about y.
 */
export function nedToEcefQuat(lat: number, lon: number, out: Quat): Quat {
  const half = -(Math.PI / 2 + lat) / 2;
  const sy = Math.sin(half);
  const cy = Math.cos(half);
  const sz = Math.sin(lon / 2);
  const cz = Math.cos(lon / 2);
  // qz(lon) * qy(-(pi/2 + lat))
  out[0] = -sz * sy;
  out[1] = cz * sy;
  out[2] = sz * cy;
  out[3] = cz * cy;
  return out;
}

const scratchNedToEcef: Quat = [0, 0, 0, 1];
const scratchBodyToNed: Quat = [0, 0, 0, 1];

/**
 * Body -> ECEF attitude quaternion for an aircraft at geodetic (lat, lon) with the given
 * true heading, pitch and roll. All angles in radians.
 */
export function bodyToEcefQuat(
  lat: number,
  lon: number,
  heading: number,
  pitch: number,
  roll: number,
  out: Quat,
): Quat {
  nedToEcefQuat(lat, lon, scratchNedToEcef);
  quatFromEuler(heading, pitch, roll, scratchBodyToNed);
  return quatNormalize(quatMultiply(scratchNedToEcef, scratchBodyToNed, out));
}

/** Heading, pitch and roll (radians) of a body -> ECEF attitude at geodetic (lat, lon). */
export function eulerFromBodyToEcefQuat(q: Quat, lat: number, lon: number, out: EulerAngles): EulerAngles {
  nedToEcefQuat(lat, lon, scratchNedToEcef);
  quatConjugate(scratchNedToEcef, scratchNedToEcef);
  quatMultiply(scratchNedToEcef, q, scratchBodyToNed);
  return eulerFromQuat(scratchBodyToNed, out);
}
