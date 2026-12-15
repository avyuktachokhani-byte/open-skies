/**
 * Building blocks for domed and towered landmarks (Russian churches and the Kremlin, Byzantine
 * and Ottoman domes, castles): painted surfaces of revolution (onion domes with spiral, zigzag
 * or scale patterns, tents, drums), regular prisms, arch plates (kokoshniks, arcades), swallow-
 * tail merlons, a five-pointed star, and simple offsets of outlines. Model frame as in types.ts
 * (+Y up, +Z along the heading, +X to the LEFT); every closed solid faces outward.
 */
import { extrude } from '../lib/primitives';
import { Soup } from '../lib/soup';
import type { V3 } from '../lib/vec';

export type XZ = readonly [number, number];

/** A material key for each quad of a revolved surface: row (profile segment) and column (around). */
export type Paint = (row: number, col: number) => string;

/** Point at angle `deg` (clockwise from +Z seen from above) and radius r about (cx, cz). */
export function around(cx: number, cz: number, r: number, deg: number): [number, number] {
  const a = (deg * Math.PI) / 180;
  return [cx - Math.sin(a) * r, cz + Math.cos(a) * r];
}

/**
 * Surface of revolution about the vertical axis through (cx, cz): `profile` is [y, radius] from
 * the bottom up (absolute y). The quad between profile points i, i+1 and columns j, j+1 goes to
 * the material `paint(i, j)`. Open at both ends unless a radius is 0 (a pole).
 */
export function paintedRevolve(
  cx: number,
  cz: number,
  profile: readonly (readonly [number, number])[],
  segments: number,
  paint: Paint,
  startDeg = 0,
): Map<string, Soup> {
  const out = new Map<string, Soup>();
  const ring = (y: number, r: number): V3[] =>
    Array.from({ length: segments }, (_, j) => {
      const [x, z] = around(cx, cz, r, startDeg + (j * 360) / segments);
      return [x, y, z] as V3;
    });
  const rings = profile.map(([y, r]) => ring(y, r));
  for (let i = 0; i + 1 < rings.length; i++) {
    for (let j = 0; j < segments; j++) {
      const k = (j + 1) % segments;
      const key = paint(i, j);
      let s = out.get(key);
      if (!s) {
        s = new Soup();
        out.set(key, s);
      }
      // Columns run clockwise seen from above (toward +X from +Z), rows upward: this order faces out.
      s.quad(rings[i][k], rings[i][j], rings[i + 1][j], rings[i + 1][k]);
    }
  }
  return out;
}

/** Merges material maps (appending soups of the same key). */
export function mergeInto(into: Map<string, Soup>, from: Map<string, Soup> | Record<string, Soup>): Map<string, Soup> {
  const entries = from instanceof Map ? [...from.entries()] : Object.entries(from);
  for (const [k, s] of entries) {
    const t = into.get(k);
    if (t) t.append(s);
    else into.set(k, new Soup().append(s));
  }
  return into;
}

/** Adds one soup under a material key. */
export function addTo(into: Map<string, Soup>, key: string, s: Soup): void {
  const t = into.get(key);
  if (t) t.append(s);
  else into.set(key, new Soup().append(s));
}

/**
 * Onion dome profile from y0 on a neck of radius r0: swells to rMax at about a third of its
 * height h and draws in to a slender tip (the tip radius is 0: closed).
 */
export function onionProfile(y0: number, r0: number, rMax: number, h: number): [number, number][] {
  const rows: [number, number][] = [
    [0, r0],
    [0.05, r0 + (rMax - r0) * 0.55],
    [0.13, r0 + (rMax - r0) * 0.9],
    [0.24, rMax],
    [0.35, rMax * 0.97],
    [0.46, rMax * 0.86],
    [0.57, rMax * 0.66],
    [0.67, rMax * 0.44],
    [0.76, rMax * 0.25],
    [0.84, rMax * 0.12],
    [0.91, rMax * 0.06],
    [1, 0],
  ];
  return rows.map(([t, r]) => [y0 + t * h, r]);
}

/** Hemispherical / shallow dome profile (r at the springing y0, rising h). */
export function domeProfile(y0: number, r: number, h: number, rows = 6): [number, number][] {
  return Array.from({ length: rows + 1 }, (_, i) => {
    const t = (i / rows) * (Math.PI / 2);
    return [y0 + Math.sin(t) * h, Math.cos(t) * r] as [number, number];
  });
}

/** Spiral stripes: `count` stripe pairs around, twisting `twist` columns per row. */
export function spiral(a: string, b: string, segments: number, count: number, twist: number): Paint {
  const w = segments / (2 * count);
  return (row, col) => (Math.floor((col + row * twist) / w) % 2 === 0 ? a : b);
}

/** Zigzag (chevron) bands: rows of V shapes, `count` teeth around. */
export function zigzag(a: string, b: string, segments: number, count: number, rowsPerBand = 2): Paint {
  const w = segments / count;
  return (row, col) => {
    const p = col % w;
    const tooth = Math.abs(p - w / 2) / (w / 2);
    return Math.floor(row / rowsPerBand + tooth) % 2 === 0 ? a : b;
  };
}

/** Scales / diamonds: a staggered checkerboard. */
export function checker(a: string, b: string, colsPerCell = 1): Paint {
  return (row, col) => ((Math.floor(col / colsPerCell) + row) % 2 === 0 ? a : b);
}

/** One material everywhere. */
export function plain(a: string): Paint {
  return () => a;
}

/** Vertical gores (alternating every `cols` columns). */
export function gores(a: string, b: string, cols = 1): Paint {
  return (_row, col) => (Math.floor(col / cols) % 2 === 0 ? a : b);
}

/** Regular polygon about (cx, cz), circumradius r, the first vertex at `startDeg`. */
export function ngon(cx: number, cz: number, r: number, sides: number, startDeg = 0): [number, number][] {
  return Array.from({ length: sides }, (_, k) => around(cx, cz, r, startDeg + (k * 360) / sides));
}

/** Regular prism (optionally tapered about its axis). */
export function ngonPrism(cx: number, cz: number, r: number, sides: number, y0: number, y1: number, startDeg = 0, topScale = 1): Soup {
  return extrude(ngon(cx, cz, r, sides, startDeg), y0, y1, [], topScale, [cx, cz]);
}

/** Splits a soup into upward-facing faces (normal y > minUp) and the rest. */
export function splitUp(s: Soup, minUp = 0.6): { up: Soup; side: Soup } {
  const up = new Soup();
  const side = new Soup();
  const d = s.data;
  for (let t = 0; t < d.length; t += 9) {
    const a: V3 = [d[t], d[t + 1], d[t + 2]];
    const b: V3 = [d[t + 3], d[t + 4], d[t + 5]];
    const c: V3 = [d[t + 6], d[t + 7], d[t + 8]];
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vy = c[1] - a[1];
    const vz = c[2] - a[2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    (len > 0 && ny / len > minUp ? up : side).tri(a, b, c);
  }
  return { up, side };
}

/**
 * A flat slab standing in the vertical plane through `p` with outward normal (nx, nz): its
 * outline is given in (u along the plane, v up) coordinates, u to the right seen from outside;
 * it is `thick` deep, from the plane outward. Closed and outward facing.
 */
export function wallSlab(p: XZ, y: number, nx: number, nz: number, outline: readonly XZ[], thick: number, back = 0): Soup {
  // Right, seen from outside looking in: the normal turned clockwise seen from above.
  const rx = nz;
  const rz = -nx;
  const s = extrude(outline, -back, thick);
  // extrude: outline in (x, z), depth along y. Map x -> u (right), z -> v (up), y -> outward.
  return s
    .map(([u, t, v]) => [p[0] + rx * u + nx * t, y + v, p[1] + rz * u + nz * t] as V3)
    .orientOutward();
}

/** Outline of a round-headed (or pointed when `pointed` > 0) arch plate: width w, total height h. */
export function archOutline(w: number, h: number, pointed = 0, steps = 6): [number, number][] {
  const r = w / 2;
  const spring = Math.max(0, h - r * (1 + pointed));
  const pts: [number, number][] = [
    [-r, 0],
    [r, 0],
  ];
  for (let k = 0; k <= steps; k++) {
    const t = (k / steps) * Math.PI;
    const x = r * Math.cos(t);
    const lift = Math.sin(t) * r + pointed * r * (1 - Math.abs(Math.cos(t)));
    pts.push([x, spring + lift]);
  }
  // Remove the duplicate of the right corner at the springing when spring is 0.
  return dedupe(pts);
}

/** Ogee (keel) kokoshnik outline: width w, height h. */
export function keelOutline(w: number, h: number): [number, number][] {
  const r = w / 2;
  return [
    [-r, 0],
    [r, 0],
    [r, h * 0.25],
    [r * 0.8, h * 0.55],
    [r * 0.45, h * 0.75],
    [r * 0.12, h * 0.9],
    [0, h],
    [-r * 0.12, h * 0.9],
    [-r * 0.45, h * 0.75],
    [-r * 0.8, h * 0.55],
    [-r, h * 0.25],
  ];
}

function dedupe(pts: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  for (const p of pts) {
    const q = out[out.length - 1];
    if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-6) out.push(p);
  }
  const f = out[0];
  const l = out[out.length - 1];
  if (out.length > 2 && Math.hypot(f[0] - l[0], f[1] - l[1]) < 1e-6) out.pop();
  return out;
}

/**
 * A ring of `count` plates (kokoshniks, gables) around (cx, cz) at distance `dist` (to the
 * plate's back), each with `outline`, standing at y, facing out; the first at `startDeg`.
 */
export function plateRing(cx: number, cz: number, dist: number, count: number, startDeg: number, y: number, outline: readonly XZ[], thick: number): Soup {
  const s = new Soup();
  for (let k = 0; k < count; k++) {
    const deg = startDeg + (k * 360) / count;
    const [x, z] = around(cx, cz, dist, deg);
    const [ox, oz] = around(0, 0, 1, deg);
    s.append(wallSlab([x, z], y, ox, oz, outline, thick, 0.3));
  }
  return s;
}

/** Swallowtail (Kremlin) merlon outline: width w, height h, notch depth d. */
export function swallowtail(w: number, h: number, d: number): [number, number][] {
  const r = w / 2;
  return [
    [-r, 0],
    [r, 0],
    [r * 1.08, h],
    [0, h - d],
    [-r * 1.08, h],
  ];
}

/** Five-pointed star outline (outer radius R, inner r), one point up (+v). */
export function starOutline(R: number, r: number): [number, number][] {
  return Array.from({ length: 10 }, (_, k) => {
    const a = (k * Math.PI) / 5;
    const rad = k % 2 === 0 ? R : r;
    return [Math.sin(a) * rad, Math.cos(a) * rad] as [number, number];
  });
}

/**
 * Offsets a simple polygon by d (positive: outward for either winding) with mitred corners
 * (clamped to 3d). Good for trims and plinths on mildly concave outlines.
 */
export function offsetRing(ring: readonly XZ[], d: number): [number, number][] {
  let area = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i];
    const q = ring[(i + 1) % ring.length];
    area += p[0] * q[1] - q[0] * p[1];
  }
  const sign = area > 0 ? -1 : 1;
  const n = ring.length;
  const out: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = ring[(i - 1 + n) % n];
    const b = ring[i];
    const c = ring[(i + 1) % n];
    const e1 = norm([b[0] - a[0], b[1] - a[1]]);
    const e2 = norm([c[0] - b[0], c[1] - b[1]]);
    // Outward normals of the two edges (for a counter-clockwise ring in x-right z-up terms).
    const n1: [number, number] = [e1[1] * sign, -e1[0] * sign];
    const n2: [number, number] = [e2[1] * sign, -e2[0] * sign];
    const m = norm([n1[0] + n2[0], n1[1] + n2[1]]);
    const cos = m[0] * n1[0] + m[1] * n1[1];
    const len = Math.min(3 * Math.abs(d), Math.abs(d) / Math.max(0.2, cos)) * Math.sign(d);
    out.push([b[0] + m[0] * len, b[1] + m[1] * len]);
  }
  return out;
}

function norm(v: [number, number]): [number, number] {
  const l = Math.hypot(v[0], v[1]) || 1;
  return [v[0] / l, v[1] / l];
}

/** Points along a polyline every `step` metres (including both ends), with the unit direction there. */
export function along(path: readonly XZ[], step: number, offset = 0): { p: [number, number]; d: [number, number]; s: number }[] {
  const out: { p: [number, number]; d: [number, number]; s: number }[] = [];
  let s0 = 0;
  let next = offset;
  for (let i = 0; i + 1 < path.length; i++) {
    const a = path[i];
    const b = path[i + 1];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const d: [number, number] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    while (next <= s0 + len + 1e-9) {
      const t = next - s0;
      out.push({ p: [a[0] + d[0] * t, a[1] + d[1] * t], d, s: next });
      next += step;
    }
    s0 += len;
  }
  return out;
}

/** Convex hull of points (collision prisms of slightly concave outlines). */
export function convexHull(points: readonly XZ[]): [number, number][] {
  const pts = points.map((p) => [p[0], p[1]] as [number, number]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const turn = (o: XZ, a: XZ, b: XZ): number => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: [number, number][]): [number, number][] => {
    const out: [number, number][] = [];
    for (const p of list) {
      while (out.length >= 2 && turn(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop();
      out.push(p);
    }
    return out.slice(0, -1);
  };
  return half(pts).concat(half([...pts].reverse()));
}
