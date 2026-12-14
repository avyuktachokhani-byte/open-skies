/**
 * Lofted fuselage: a stack of superellipse cross-sections along the longitudinal (Z) axis.
 *
 * A cross-section is described by its crown height, keel height, half-width, the height of
 * its widest point and two superellipse exponents (2 = ellipse, larger = boxier), all as
 * functions of the station z. The angle `theta` runs around the section: 0 at the widest
 * point on the LEFT side (+X), +90 deg at the crown, 180 deg on the right, -90 deg at the keel.
 */

import { Soup } from '../../lib/soup';
import { add, cross, normalize, scale, sub, type V3 } from '../../lib/vec';

export interface FuselageShape {
  top: (z: number) => number;
  bottom: (z: number) => number;
  halfWidth: (z: number) => number;
  /** Height of the widest point as a fraction from keel (0) to crown (1). Default 0.5. */
  widest?: (z: number) => number;
  /** Superellipse exponent of the upper half (default 2). */
  nTop?: (z: number) => number;
  /** Superellipse exponent of the lower half (default 2). */
  nBottom?: (z: number) => number;
}

function spow(v: number, e: number): number {
  return Math.sign(v) * Math.pow(Math.abs(v), e);
}

/** Point on the fuselage skin. */
export function fuselagePoint(shape: FuselageShape, z: number, theta: number): V3 {
  const top = shape.top(z);
  const bottom = shape.bottom(z);
  const mid = bottom + (top - bottom) * (shape.widest ? shape.widest(z) : 0.5);
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  const n = s >= 0 ? (shape.nTop ? shape.nTop(z) : 2) : shape.nBottom ? shape.nBottom(z) : 2;
  const x = shape.halfWidth(z) * spow(c, 2 / n);
  const y = mid + (s >= 0 ? top - mid : mid - bottom) * spow(s, 2 / n);
  return [x, y, z];
}

/** Outward unit normal of the skin (finite differences). */
export function fuselageNormal(shape: FuselageShape, z: number, theta: number): V3 {
  const e = 1e-3;
  const dTheta = sub(fuselagePoint(shape, z, theta + e), fuselagePoint(shape, z, theta - e));
  const dz = sub(fuselagePoint(shape, z + e, theta), fuselagePoint(shape, z - e, theta));
  return normalize(cross(dTheta, dz));
}

/** Angle on the LEFT side (-90..90 deg) at which the skin is at height `y` (bisection). */
export function thetaAtHeight(shape: FuselageShape, z: number, y: number): number {
  let lo = -Math.PI / 2;
  let hi = Math.PI / 2;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (fuselagePoint(shape, z, mid)[1] < y) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/**
 * Build the skin. `stations` run from the nose to the tail (decreasing z); a station where
 * the section collapses to a point closes the body. `classify` names the material of every
 * skin quad from its mid station and mid angle (and mid point), so paint boundaries follow
 * the grid: put stations / ring divisions where a boundary must be crisp.
 */
export function buildFuselage(
  shape: FuselageShape,
  stations: readonly number[],
  segments: number,
  classify: (z: number, theta: number, p: V3) => string,
  /** Materials of flat discs closing an open first (nose) and / or last (tail) station. */
  caps: { nose?: string; tail?: string } = {},
): Map<string, Soup> {
  const thetas: number[] = [];
  for (let j = 0; j <= segments; j++) thetas.push(-Math.PI / 2 + (j / segments) * Math.PI * 2);
  const rings = stations.map((z) => thetas.map((t) => fuselagePoint(shape, z, t)));
  const out = new Map<string, Soup>();
  for (let i = 0; i + 1 < stations.length; i++) {
    for (let j = 0; j < segments; j++) {
      const zm = (stations[i] + stations[i + 1]) / 2;
      const tm = (thetas[j] + thetas[j + 1]) / 2;
      const key = classify(zm, tm, fuselagePoint(shape, zm, tm));
      let s = out.get(key);
      if (!s) {
        s = new Soup();
        out.set(key, s);
      }
      // Rows run aft (-Z), columns run with theta: (-Z) x (d/dtheta) points outward.
      s.quad(rings[i][j], rings[i + 1][j], rings[i + 1][j + 1], rings[i][j + 1]);
    }
  }
  const cap = (ring: readonly V3[], material: string, facingAft: boolean): void => {
    let c: V3 = [0, 0, 0];
    for (let j = 0; j < segments; j++) c = add(c, ring[j]);
    c = scale(c, 1 / segments);
    let s = out.get(material);
    if (!s) {
      s = new Soup();
      out.set(material, s);
    }
    // Seen from the front (+Z) the ring runs counter-clockwise.
    s.fan(c, facingAft ? ring.slice(0, segments).reverse() : ring.slice(0, segments));
  };
  if (caps.nose) cap(rings[0], caps.nose, false);
  if (caps.tail) cap(rings[rings.length - 1], caps.tail, true);
  return out;
}

/**
 * A patch lying on the skin (window, anti-glare panel, paint mask), raised `offset` metres
 * off the surface so it never z-fights. `corners` are [z, theta] pairs in the order
 * forward-lower, forward-upper, aft-upper, aft-lower (any quadrilateral in parameter space).
 */
export function fuselagePatch(
  shape: FuselageShape,
  corners: readonly [readonly [number, number], readonly [number, number], readonly [number, number], readonly [number, number]],
  nu: number,
  nv: number,
  offset: number,
): Soup {
  const [a, b, c, d] = corners;
  const rows: V3[][] = [];
  for (let i = 0; i <= nu; i++) {
    const u = i / nu;
    const row: V3[] = [];
    for (let j = 0; j <= nv; j++) {
      const v = j / nv;
      const z = (1 - u) * ((1 - v) * a[0] + v * b[0]) + u * ((1 - v) * d[0] + v * c[0]);
      const t = (1 - u) * ((1 - v) * a[1] + v * b[1]) + u * ((1 - v) * d[1] + v * c[1]);
      row.push(add(fuselagePoint(shape, z, t), scale(fuselageNormal(shape, z, t), offset)));
    }
    rows.push(row);
  }
  const zc = (a[0] + b[0] + c[0] + d[0]) / 4;
  const tc = (a[1] + b[1] + c[1] + d[1]) / 4;
  return new Soup().grid(rows).orientToward(fuselageNormal(shape, zc, tc));
}

/**
 * Convenience: a window given by its fore / aft stations and lower / upper heights (left
 * side). It is subdivided finely enough (about every 0.12 m) to hug a curved canopy.
 */
export function fuselageWindow(
  shape: FuselageShape,
  zFore: number,
  zAft: number,
  yLow: number,
  yHigh: number,
  offset: number,
): Soup {
  const nu = Math.max(1, Math.ceil(Math.abs(zFore - zAft) / 0.12));
  const nv = Math.max(2, Math.ceil((yHigh - yLow) / 0.12));
  const rows: V3[][] = [];
  for (let i = 0; i <= nu; i++) {
    const z = zFore + ((zAft - zFore) * i) / nu;
    const t0 = thetaAtHeight(shape, z, yLow);
    const t1 = thetaAtHeight(shape, z, yHigh);
    const row: V3[] = [];
    for (let j = 0; j <= nv; j++) {
      const t = t0 + ((t1 - t0) * j) / nv;
      row.push(add(fuselagePoint(shape, z, t), scale(fuselageNormal(shape, z, t), offset)));
    }
    rows.push(row);
  }
  const zc = (zFore + zAft) / 2;
  return new Soup().grid(rows).orientToward(fuselageNormal(shape, zc, thetaAtHeight(shape, zc, (yLow + yHigh) / 2)));
}

/** Merge soups keyed by material into `into`. */
export function mergeParts(into: Map<string, Soup>, from: Map<string, Soup> | Record<string, Soup>): Map<string, Soup> {
  const entries = from instanceof Map ? [...from.entries()] : Object.entries(from);
  for (const [k, s] of entries) {
    const t = into.get(k);
    if (t) t.append(s);
    else into.set(k, s.clone());
  }
  return into;
}

/** Mirror every soup across the plane of symmetry (x -> -x). */
export function mirrorParts(parts: Map<string, Soup>): Map<string, Soup> {
  const out = new Map<string, Soup>();
  for (const [k, s] of parts) out.set(k, s.mirrored());
  return out;
}
