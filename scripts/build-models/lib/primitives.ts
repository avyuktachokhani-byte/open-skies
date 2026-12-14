/**
 * Generic solid builders. Every function returns a `Soup` whose triangles face OUTWARD.
 * Coordinates are whatever frame the caller works in (the model generator uses the glTF model
 * frame: +X left / east, +Y up, +Z nose / north, metres).
 */

import earcut from 'earcut';
import { Soup } from './soup';
import { add, cross, dot, normalize, scale, sub, type V3 } from './vec';

/** Two unit vectors perpendicular to `axis` (and to each other); u x v = axis. */
export function perpendicularFrame(axis: V3): { u: V3; v: V3 } {
  const a = normalize(axis);
  const helper: V3 = Math.abs(a[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const u = normalize(cross(helper, a));
  const v = cross(a, u);
  return { u, v };
}

/** Axis-aligned box between two corners. */
export function box(min: V3, max: V3): Soup {
  const [x0, y0, z0] = min;
  const [x1, y1, z1] = max;
  const s = new Soup();
  s.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]); // +Z
  s.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]); // -Z
  s.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]); // +X
  s.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]); // -X
  s.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]); // +Y
  s.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]); // -Y
  return s;
}

/** Box given by its centre and full size. */
export function boxAt(centre: V3, size: V3): Soup {
  const h = scale(size, 0.5);
  return box(sub(centre, h), add(centre, h));
}

export interface TubeOptions {
  /** Number of sides (default 16). */
  segments?: number;
  capStart?: boolean;
  capEnd?: boolean;
  /** Squash factor of the cross-section along the frame's second axis (1 = round). */
  flatten?: number;
  /** Reference "up" for the cross-section frame (only matters with `flatten`). */
  up?: V3;
}

/**
 * Cylinder / cone / frustum between two points: radius `ra` at `a`, `rb` at `b`.
 * A zero radius gives a pointed end.
 */
export function tube(a: V3, b: V3, ra: number, rb: number, options: TubeOptions = {}): Soup {
  const segments = options.segments ?? 16;
  const axis = normalize(sub(b, a));
  let { u, v } = perpendicularFrame(axis);
  if (options.up) {
    v = normalize(sub(options.up, scale(axis, dot(options.up, axis))));
    u = cross(v, axis);
  }
  const f = options.flatten ?? 1;
  const ringAt = (c: V3, r: number): V3[] => {
    const ring: V3[] = [];
    for (let j = 0; j < segments; j++) {
      const phi = (j / segments) * Math.PI * 2;
      ring.push(add(c, add(scale(u, Math.cos(phi) * r), scale(v, Math.sin(phi) * r * f))));
    }
    return ring;
  };
  const r0 = ringAt(a, ra);
  const r1 = ringAt(b, rb);
  const s = new Soup();
  // u x v = axis, so the ring runs counter-clockwise seen from +axis; (a->b) x (ring) points inward.
  s.grid([r1, r0], true);
  if (options.capStart ?? true) s.fan(a, [...r0].reverse());
  if (options.capEnd ?? true) s.fan(b, r1);
  return s;
}

/** Cylinder of constant radius between two points. */
export function cylinder(a: V3, b: V3, radius: number, options: TubeOptions = {}): Soup {
  return tube(a, b, radius, radius, options);
}

/** Cone with its base (radius) at `base` and its tip at `tip`. */
export function cone(base: V3, tip: V3, radius: number, options: TubeOptions = {}): Soup {
  return tube(base, tip, radius, 0, options);
}

/**
 * Surface of revolution. `profile` is a polyline of [distance along the axis, radius] pairs.
 * The visible side is on the LEFT of the profile's direction of travel when the axis points
 * right and radius points up: travelling along +axis gives an outward-facing skin, travelling
 * back gives an inward-facing duct, travelling outward (+radius) gives a disc facing -axis.
 * `sweep` < 2*pi revolves only part of the way (the ends are left open).
 */
export function revolve(
  profile: readonly (readonly [number, number])[],
  origin: V3,
  axis: V3,
  segments = 24,
  sweep = Math.PI * 2,
  startAngle = 0,
  frameUp?: V3,
): Soup {
  const a = normalize(axis);
  let { u, v } = perpendicularFrame(a);
  if (frameUp) {
    u = normalize(sub(frameUp, scale(a, dot(frameUp, a))));
    v = cross(a, u);
  }
  const full = Math.abs(sweep - Math.PI * 2) < 1e-9;
  const cols = full ? segments : segments + 1;
  const rows: V3[][] = profile.map(([along, radius]) => {
    const ring: V3[] = [];
    const c = add(origin, scale(a, along));
    for (let j = 0; j < cols; j++) {
      const phi = startAngle + (j / segments) * sweep;
      ring.push(add(c, add(scale(u, Math.cos(phi) * radius), scale(v, Math.sin(phi) * radius))));
    }
    return ring;
  });
  return new Soup().grid(rows, full).flip();
}

/** Ellipsoid (sphere when the radii are equal). */
export function ellipsoid(centre: V3, radii: V3, segments = 16, rings = 8): Soup {
  const profile: [number, number][] = [];
  for (let i = 0; i <= rings; i++) {
    const t = -Math.PI / 2 + (i / rings) * Math.PI;
    profile.push([Math.sin(t), Math.cos(t)]);
  }
  return revolve(profile, [0, 0, 0], [0, 1, 0], segments).map((p) => [
    centre[0] + p[0] * radii[0],
    centre[1] + p[1] * radii[1],
    centre[2] + p[2] * radii[2],
  ]);
}

export interface LoftOptions {
  /** Rings are closed loops (default true). */
  closed?: boolean;
  capStart?: boolean;
  capEnd?: boolean;
}

/**
 * Skin through a sequence of rings with the same number of points (a general loft). The
 * result is oriented outward by its signed volume when both ends are capped or pointed;
 * otherwise the caller should use `orientToward`.
 */
export function loft(rings: readonly (readonly V3[])[], options: LoftOptions = {}): Soup {
  const closed = options.closed ?? true;
  const s = new Soup().grid(rings, closed);
  const capWith = (ring: readonly V3[], reverse: boolean): void => {
    let c: V3 = [0, 0, 0];
    for (const p of ring) c = add(c, p);
    c = scale(c, 1 / ring.length);
    s.fan(c, reverse ? [...ring].reverse() : [...ring]);
  };
  // grid() faces (row direction) x (column direction); caps follow the same handedness.
  if (options.capStart) capWith(rings[0], false);
  if (options.capEnd) capWith(rings[rings.length - 1], true);
  if (closed && options.capStart && options.capEnd) s.orientOutward();
  return s;
}

/**
 * Prism: a polygon (with optional holes) in the horizontal plane, given as [x, z] pairs,
 * extruded from height `y0` up to `y1`. `topScale` < 1 tapers the top about `taperCentre`
 * (use 0 for a pyramid / spire).
 */
export function extrude(
  outline: readonly (readonly [number, number])[],
  y0: number,
  y1: number,
  holes: readonly (readonly (readonly [number, number])[])[] = [],
  topScale = 1,
  taperCentre?: readonly [number, number],
): Soup {
  const s = new Soup();
  const area = (ring: readonly (readonly [number, number])[]): number => {
    let acc = 0;
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i];
      const q = ring[(i + 1) % ring.length];
      acc += p[0] * q[1] - q[0] * p[1];
    }
    return acc / 2;
  };
  let cx = 0;
  let cz = 0;
  if (taperCentre) {
    [cx, cz] = taperCentre;
  } else {
    for (const p of outline) {
      cx += p[0] / outline.length;
      cz += p[1] / outline.length;
    }
  }
  const top = (p: readonly [number, number]): V3 => [cx + (p[0] - cx) * topScale, y1, cz + (p[1] - cz) * topScale];
  const bottom = (p: readonly [number, number]): V3 => [p[0], y0, p[1]];
  const wall = (ring: readonly (readonly [number, number])[], isHole: boolean): void => {
    // In the (x, z) plane seen from above (+Y toward the viewer, x right, z DOWN the page),
    // a positive shoelace area means clockwise from above.
    const clockwiseFromAbove = area(ring) > 0;
    const forward = clockwiseFromAbove === isHole;
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i];
      const q = ring[(i + 1) % ring.length];
      if (forward) s.quad(bottom(p), bottom(q), top(q), top(p));
      else s.quad(bottom(q), bottom(p), top(p), top(q));
    }
  };
  wall(outline, false);
  for (const h of holes) wall(h, true);

  const flat: number[] = [];
  const holeIndices: number[] = [];
  const all: (readonly [number, number])[] = [];
  for (const p of outline) all.push(p);
  for (const h of holes) {
    holeIndices.push(all.length);
    for (const p of h) all.push(p);
  }
  for (const p of all) flat.push(p[0], p[1]);
  const tris = earcut(flat, holeIndices, 2);
  for (let i = 0; i < tris.length; i += 3) {
    const a = all[tris[i]];
    const b = all[tris[i + 1]];
    const c = all[tris[i + 2]];
    const up = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]) < 0;
    // Top faces +Y, bottom faces -Y.
    if (topScale > 1e-9) {
      if (up) s.tri(top(a), top(b), top(c));
      else s.tri(top(a), top(c), top(b));
    }
    if (up) s.tri(bottom(a), bottom(c), bottom(b));
    else s.tri(bottom(a), bottom(b), bottom(c));
  }
  return s.orientOutward();
}

/**
 * Flat polygon (convex or concave, no holes) through 3D points that lie in one plane; it
 * faces `facing`.
 */
export function polygon(points: readonly V3[], facing: V3): Soup {
  const n = normalize(facing);
  const { u, v } = perpendicularFrame(n);
  const flat: number[] = [];
  for (const p of points) flat.push(dot(p, u), dot(p, v));
  const tris = earcut(flat, [], 2);
  const s = new Soup();
  for (let i = 0; i < tris.length; i += 3) s.tri(points[tris[i]], points[tris[i + 1]], points[tris[i + 2]]);
  return s.orientToward(n);
}
