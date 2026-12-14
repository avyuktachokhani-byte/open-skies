/**
 * Minimal 3-vector helpers for the model generator.
 *
 * All geometry is built directly in the glTF model frame:
 *   +X toward the LEFT wing, +Y up, +Z toward the nose (right-handed), metres,
 *   origin at the nominal CG.
 * Relation to the simulation body frame (x forward, y right, z down):
 *   model = (-body.y, -body.z, body.x)      body = (model.z, -model.x, -model.y)
 */

export type V3 = [number, number, number];

export const DEG = Math.PI / 180;

export function add(a: V3, b: V3): V3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

export function sub(a: V3, b: V3): V3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

export function scale(a: V3, k: number): V3 {
  return [a[0] * k, a[1] * k, a[2] * k];
}

export function dot(a: V3, b: V3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function cross(a: V3, b: V3): V3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

export function length(a: V3): number {
  return Math.hypot(a[0], a[1], a[2]);
}

export function normalize(a: V3): V3 {
  const l = length(a);
  return l > 1e-12 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0];
}

export function lerp(a: V3, b: V3, t: number): V3 {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

export function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Rotate `v` about the unit `axis` by `angle` radians (right-hand rule). */
export function rotateAbout(v: V3, axis: V3, angle: number): V3 {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const k = dot(axis, v) * (1 - c);
  const x = cross(axis, v);
  return [v[0] * c + x[0] * s + axis[0] * k, v[1] * c + x[1] * s + axis[1] * k, v[2] * c + x[2] * s + axis[2] * k];
}

/** Model-frame point from simulation body-frame coordinates (x forward, y right, z down). */
export function fromBody(p: readonly [number, number, number]): V3 {
  return [-p[1], -p[2], p[0]];
}
