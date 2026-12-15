/**
 * Building blocks for masonry landmarks (palaces, churches, amphitheatres, temples): local
 * frames for buildings that stand at an angle to the model axes, roofs, columns, arched walls,
 * spires, Gothic facade dressing, and the matching collision boxes. Model frame as in types.ts
 * (+Y up, +Z along the heading, +X to the LEFT); every solid faces outward.
 */
import { box, extrude, tube } from '../lib/primitives';
import { Soup } from '../lib/soup';
import { add, normalize, scale, sub, type V3 } from '../lib/vec';
import type { BoxShape } from '../../../src/engine/world/landmarks/shapes';

export type XZ = readonly [number, number];

/**
 * A building's own frame: origin (x, z) in the model frame and the bearing of its local +Z
 * relative to the model +Z (degrees, clockwise seen from above, like a compass). Local +X is
 * to the left of local +Z, as in the model frame.
 */
export class Frame {
  readonly cos: number;
  readonly sin: number;

  constructor(
    readonly x: number,
    readonly z: number,
    readonly bearingDeg = 0,
  ) {
    this.cos = Math.cos((bearingDeg * Math.PI) / 180);
    this.sin = Math.sin((bearingDeg * Math.PI) / 180);
  }

  /** Local point -> model frame. */
  p(lx: number, ly: number, lz: number): V3 {
    return [this.x + lx * this.cos - lz * this.sin, ly, this.z + lx * this.sin + lz * this.cos];
  }

  /** Local (x, z) -> model (x, z). */
  xz(lx: number, lz: number): [number, number] {
    const q = this.p(lx, 0, lz);
    return [q[0], q[2]];
  }

  /** Local direction -> model frame. */
  dir(d: V3): V3 {
    return [d[0] * this.cos - d[2] * this.sin, d[1], d[0] * this.sin + d[2] * this.cos];
  }

  /** Map a soup built in local coordinates into the model frame (in place; a rotation keeps the winding). */
  place(s: Soup): Soup {
    return s.map(([x, y, z]) => this.p(x, y, z));
  }

  /** A child frame at local (lx, lz), turned by a further `bearingDeg`. */
  child(lx: number, lz: number, bearingDeg = 0): Frame {
    const [x, z] = this.xz(lx, lz);
    return new Frame(x, z, this.bearingDeg + bearingDeg);
  }

  /** Collision box between two local corners (axes follow the frame). */
  box(min: V3, max: V3, part?: string): BoxShape {
    const c = this.p((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
    const shape: BoxShape = {
      kind: 'box',
      centre: c,
      size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]],
      axes: [this.dir([1, 0, 0]), [0, 1, 0], this.dir([0, 0, 1])],
    };
    return part === undefined ? shape : { ...shape, part };
  }
}

/** Shoelace area of an (x, z) ring. */
export function ringArea(ring: readonly XZ[]): number {
  let a = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i];
    const q = ring[(i + 1) % ring.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}

/**
 * The ring moved outward (d > 0) or inward (d < 0) by d metres: every edge shifted along its
 * normal, the corners mitred (a mitre longer than 3 d is clipped to that length).
 */
export function offsetRing(ring: readonly XZ[], d: number): [number, number][] {
  const sign = ringArea(ring) > 0 ? 1 : -1;
  const n = ring.length;
  const normal = (i: number): XZ => {
    const p = ring[i];
    const q = ring[(i + 1) % n];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    // Interior on the left of travel for a positive area: the outward normal is on the right.
    return [(sign * (q[1] - p[1])) / len, (-sign * (q[0] - p[0])) / len];
  };
  return ring.map((p, i) => {
    const a = normal((i + n - 1) % n);
    const b = normal(i);
    const m: XZ = [a[0] + b[0], a[1] + b[1]];
    const ml = Math.hypot(m[0], m[1]);
    if (ml < 1e-9) return [p[0] + a[0] * d, p[1] + a[1] * d];
    const k = Math.min(3, 1 / Math.max(1e-6, (a[0] * m[0] + a[1] * m[1]) / ml));
    return [p[0] + (m[0] / ml) * d * k, p[1] + (m[1] / ml) * d * k];
  });
}

/** Regular polygon in the (x, z) plane, first vertex at angle `startDeg` from +X. */
export function regularPolygon(cx: number, cz: number, r: number, sides: number, startDeg = 0): [number, number][] {
  return Array.from({ length: sides }, (_, i) => {
    const t = ((startDeg + (360 * i) / sides) * Math.PI) / 180;
    return [cx + r * Math.cos(t), cz + r * Math.sin(t)];
  });
}

/** Ellipse ring in the (x, z) plane (semi-axes a along x, b along z), `n` points. */
export function ellipseRing(cx: number, cz: number, a: number, b: number, n: number, startDeg = 0): [number, number][] {
  return Array.from({ length: n }, (_, i) => {
    const t = ((startDeg + (360 * i) / n) * Math.PI) / 180;
    return [cx + a * Math.cos(t), cz + b * Math.sin(t)];
  });
}

/**
 * A pitched (gable) roof over the local rectangle [x0, x1] x [z0, z1], eaves at y0, ridge at
 * yRidge, the ridge running along local z (`along: 'z'`) or x. A closed solid; `overhang`
 * widens it at the eaves.
 */
export function gableRoof(x0: number, x1: number, z0: number, z1: number, y0: number, yRidge: number, along: 'x' | 'z' = 'z', overhang = 0): Soup {
  const s = new Soup();
  if (along === 'z') {
    const a = x0 - overhang;
    const b = x1 + overhang;
    const m = (x0 + x1) / 2;
    const end = (z: number): V3[] => [
      [a, y0, z],
      [b, y0, z],
      [m, yRidge, z],
    ];
    const e0 = end(z0);
    const e1 = end(z1);
    s.tri(e0[0], e0[2], e0[1]);
    s.tri(e1[0], e1[1], e1[2]);
    s.quad(e0[0], e0[1], e1[1], e1[0]);
    s.quad(e0[1], e0[2], e1[2], e1[1]);
    s.quad(e0[2], e0[0], e1[0], e1[2]);
  } else {
    const a = z0 - overhang;
    const b = z1 + overhang;
    const m = (z0 + z1) / 2;
    const end = (x: number): V3[] => [
      [x, y0, a],
      [x, y0, b],
      [x, yRidge, m],
    ];
    const e0 = end(x0);
    const e1 = end(x1);
    s.tri(e0[0], e0[2], e0[1]);
    s.tri(e1[0], e1[1], e1[2]);
    s.quad(e0[0], e0[1], e1[1], e1[0]);
    s.quad(e0[1], e0[2], e1[2], e1[1]);
    s.quad(e0[2], e0[0], e1[0], e1[2]);
  }
  return s.orientOutward();
}

/**
 * A hipped roof over [x0, x1] x [z0, z1]: four slopes rising from the eaves at y0 to a ridge
 * at yRidge along the longer side (a pyramid when square).
 */
export function hippedRoof(x0: number, x1: number, z0: number, z1: number, y0: number, yRidge: number): Soup {
  const w = x1 - x0;
  const d = z1 - z0;
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  const half = Math.abs(w - d) / 2;
  const r0: V3 = w >= d ? [cx - half, yRidge, cz] : [cx, yRidge, cz - half];
  const r1: V3 = w >= d ? [cx + half, yRidge, cz] : [cx, yRidge, cz + half];
  const a: V3 = [x0, y0, z0];
  const b: V3 = [x1, y0, z0];
  const c: V3 = [x1, y0, z1];
  const e: V3 = [x0, y0, z1];
  const s = new Soup();
  if (w >= d) {
    s.quad(a, r0, r1, b);
    s.quad(c, r1, r0, e);
    s.tri(e, r0, a);
    s.tri(b, r1, c);
  } else {
    s.quad(b, r0, r1, c);
    s.quad(e, r1, r0, a);
    s.tri(a, r0, b);
    s.tri(c, r1, e);
  }
  s.quad(a, b, c, e);
  return s.orientOutward();
}

/** A pyramid (spire, pinnacle) on a regular polygon: `sides` sides, base radius r at y0, apex at y1. */
export function spire(cx: number, cz: number, r: number, y0: number, y1: number, sides = 4, startDeg = 45): Soup {
  return extrude(regularPolygon(cx, cz, r, sides, startDeg), y0, y1, [], 0, [cx, cz]);
}

/** A prism on a regular polygon from y0 to y1 (octagonal turret, square pier...), optionally tapered. */
export function prism(cx: number, cz: number, r: number, y0: number, y1: number, sides = 8, startDeg = 22.5, topScale = 1): Soup {
  return extrude(regularPolygon(cx, cz, r, sides, startDeg), y0, y1, [], topScale, [cx, cz]);
}

/**
 * A column standing on `base`: shaft radius r (tapering to 0.86 r), square plinth and abacus,
 * height h overall. `sides` facets on the shaft.
 */
export function column(base: V3, r: number, h: number, sides = 10, capitals = true): Soup {
  const [x, y, z] = base;
  const s = new Soup();
  if (!capitals) return s.append(tube([x, y, z], [x, y + h, z], r, r * 0.86, { segments: sides, capStart: true, capEnd: true }));
  const plinth = Math.min(0.12 * h, 1.4 * r);
  const cap = Math.min(0.1 * h, 1.3 * r);
  s.append(box([x - 1.3 * r, y, z - 1.3 * r], [x + 1.3 * r, y + plinth * 0.6, z + 1.3 * r]));
  s.append(tube([x, y + plinth * 0.6, z], [x, y + h - cap, z], r, r * 0.86, { segments: sides, capStart: false, capEnd: false }));
  s.append(tube([x, y + h - cap, z], [x, y + h - cap * 0.4, z], r * 0.9, r * 1.25, { segments: sides, capStart: true, capEnd: false }));
  s.append(box([x - 1.35 * r, y + h - cap * 0.4, z - 1.35 * r], [x + 1.35 * r, y + h, z + 1.35 * r]));
  return s;
}

/**
 * A wall pierced by round-headed arches, built in a local frame: it runs along local x from
 * x0 to x1, is `thickness` thick about local z = zc, and spans y0..yTop. It has `bays` equal
 * bays, each an opening `openFrac` of the bay wide, springing at `springY` with a semicircular
 * (or, with `pointed`, an equilateral Gothic) head. Returns a closed solid per bay.
 */
export function arcadeWall(
  x0: number,
  x1: number,
  zc: number,
  thickness: number,
  y0: number,
  yTop: number,
  bays: number,
  openFrac: number,
  springY: number,
  options: { segments?: number; pointed?: boolean } = {},
): Soup {
  const segments = options.segments ?? 8;
  const s = new Soup();
  const bay = (x1 - x0) / bays;
  for (let i = 0; i < bays; i++) {
    const a = x0 + i * bay;
    const b = a + bay;
    const half = (bay * openFrac) / 2;
    const m = (a + b) / 2;
    const outline: [number, number][] = [
      [a, y0],
      [m - half, y0],
      [m - half, springY],
    ];
    for (let k = 1; k < segments; k++) {
      if (options.pointed) {
        // Equilateral (two-centred) Gothic arch: each half an arc of radius 2*half centred on
        // the opposite springing point; the apex is sqrt(3)*half above the springing line.
        const u = k / segments;
        const left = u <= 0.5;
        const th = left ? Math.PI - (Math.PI / 3) * (u / 0.5) : (Math.PI / 3) * ((1 - u) / 0.5);
        const cx = left ? m + half : m - half;
        outline.push([cx + 2 * half * Math.cos(th), springY + 2 * half * Math.sin(th)]);
      } else {
        const t = Math.PI - (Math.PI * k) / segments;
        outline.push([m + half * Math.cos(t), springY + half * Math.sin(t)]);
      }
    }
    outline.push([m + half, springY], [m + half, y0], [b, y0], [b, yTop], [a, yTop]);
    s.append(slabXY(outline, zc - thickness / 2, zc + thickness / 2));
  }
  return s;
}

/**
 * A slab: a polygon in the vertical (x, y) plane (a gable, a facade with an arch cut out)
 * extruded along z from z0 to z1. A closed solid facing outward.
 */
export function slabXY(outline: readonly XZ[], z0: number, z1: number, holes: readonly (readonly XZ[])[] = []): Soup {
  // extrude() works in (x, z) with the height along y: build it there and swap y and z,
  // which mirrors it, then re-orient.
  return extrude(outline, z0, z1, holes)
    .map(([px, py, pz]) => [px, pz, py])
    .orientOutward();
}

/**
 * Split a soup into the triangles that face up (normal y > `minUp`: roofs, terraces) and the
 * rest (walls), so they can take different materials.
 */
export function splitUp(soup: Soup, minUp = 0.6): { up: Soup; side: Soup } {
  const up = new Soup();
  const side = new Soup();
  const d = soup.data;
  for (let i = 0; i < d.length; i += 9) {
    const a: V3 = [d[i], d[i + 1], d[i + 2]];
    const b: V3 = [d[i + 3], d[i + 4], d[i + 5]];
    const c: V3 = [d[i + 6], d[i + 7], d[i + 8]];
    const ab = sub(b, a);
    const ac = sub(c, a);
    const n = normalize([ab[1] * ac[2] - ab[2] * ac[1], ab[2] * ac[0] - ab[0] * ac[2], ab[0] * ac[1] - ab[1] * ac[0]]);
    (n[1] > minUp ? up : side).tri(a, b, c);
  }
  return { up, side };
}

export interface FacadeOptions {
  /** Height of the wall top (parapet) above y = 0. */
  top: number;
  /** Ground level of the wall (usually below 0 so a lower terrain shows no gap). */
  base?: number;
  /** Spacing of the buttresses / bays along the wall, metres. */
  bay: number;
  /** Buttress strip: width, projection, and how far its pinnacle rises above `top` (0: none). */
  buttressWidth?: number;
  buttressDepth?: number;
  pinnacle?: number;
  /** Window rows: [bottom, top] heights; one window per bay per row. */
  windows?: readonly (readonly [number, number])[];
  /** Window width as a fraction of the bay. */
  windowFrac?: number;
  /** Edges shorter than this get no dressing. */
  minEdge?: number;
  /**
   * false: `outline` is an open polyline whose outward side is on the right of the direction
   * of travel (as for the edges of a counter-clockwise ring). Default true (a closed ring).
   */
  closed?: boolean;
  /** Edges for which this returns false are left bare (walls dressed some other way). */
  edges?: (p: XZ, q: XZ) => boolean;
}

/**
 * Gothic dressing for the outer walls of a building given by its outline (x, z ring of the
 * wall faces, either winding): vertical buttress strips with pinnacles on every bay line and
 * dark window panes between them. Returns the stone (buttresses, pinnacles) and the glass.
 */
export function dressFacade(outline: readonly XZ[], o: FacadeOptions): { stone: Soup; glass: Soup } {
  const stone = new Soup();
  const glass = new Soup();
  const closed = o.closed ?? true;
  const ccw = !closed || ringArea(outline) > 0;
  const base = o.base ?? 0;
  const bw = o.buttressWidth ?? 0.9;
  const bd = o.buttressDepth ?? 0.6;
  const pin = o.pinnacle ?? 0;
  const wf = o.windowFrac ?? 0.45;
  for (let i = 0; i < (closed ? outline.length : outline.length - 1); i++) {
    const p = outline[i];
    const q = outline[(i + 1) % outline.length];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < (o.minEdge ?? 6) || (o.edges !== undefined && !o.edges(p, q))) continue;
    const u: V3 = [(q[0] - p[0]) / len, 0, (q[1] - p[1]) / len];
    // Outward normal: a ring with a positive shoelace area runs counter-clockwise in the (x, z)
    // plane, so its interior is on the left of the direction of travel.
    const n: V3 = ccw ? [u[2], 0, -u[0]] : [-u[2], 0, u[0]];
    const bays = Math.max(1, Math.round(len / o.bay));
    const step = len / bays;
    const at = (t: number, y: number, out: number): V3 => add(add([p[0], y, p[1]], scale(u, t)), scale(n, out));
    for (let k = 0; k <= bays; k++) {
      const t = Math.min(len - bw / 2, Math.max(bw / 2, k * step));
      const c0 = at(t - bw / 2, base, -0.2);
      const c1 = at(t + bw / 2, base, bd);
      const lo: V3 = [Math.min(c0[0], c1[0]), base, Math.min(c0[2], c1[2])];
      const hi: V3 = [Math.max(c0[0], c1[0]), o.top + 0.4, Math.max(c0[2], c1[2])];
      // Axis-aligned only when the wall is; otherwise build the strip as an oriented beam.
      const bottom = at(t, base, bd / 2 - 0.1);
      const topP = at(t, o.top + 0.4, bd / 2 - 0.1);
      if (Math.abs(u[0]) < 1e-6 || Math.abs(u[2]) < 1e-6) stone.append(box(lo, hi));
      else stone.append(beamAlong(bottom, topP, u, bw, bd + 0.2));
      if (pin > 0) {
        const c = at(t, 0, bd / 2 - 0.1);
        stone.append(spire(c[0], c[2], bw * 0.62, o.top + 0.4, o.top + 0.4 + pin, 4, 45 + (Math.atan2(u[2], u[0]) * 180) / Math.PI));
      }
    }
    for (const [y0, y1] of o.windows ?? []) {
      for (let k = 0; k < bays; k++) {
        const m = (k + 0.5) * step;
        const w = step * wf;
        const a = at(m - w / 2, y0, 0.06);
        const b = at(m + w / 2, y0, 0.06);
        const c = at(m + w / 2, y1, 0.06);
        const d = at(m - w / 2, y1, 0.06);
        glass.append(new Soup().quad(a, b, c, d).orientToward(n));
      }
    }
  }
  return { stone, glass };
}

/** A box-section member from `a` to `b` whose width runs along the horizontal unit vector `u`. */
function beamAlong(a: V3, b: V3, u: V3, width: number, depth: number): Soup {
  const along = sub(b, a);
  const v = normalize([u[1] * along[2] - u[2] * along[1], u[2] * along[0] - u[0] * along[2], u[0] * along[1] - u[1] * along[0]]);
  const hu = scale(u, width / 2);
  const hv = scale(v, depth / 2);
  const corners = (p: V3): V3[] => [sub(sub(p, hu), hv), sub(add(p, hu), hv), add(add(p, hu), hv), add(sub(p, hu), hv)];
  const r0 = corners(a);
  const r1 = corners(b);
  const s = new Soup();
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    s.quad(r0[i], r0[j], r1[j], r1[i]);
  }
  s.quad(r0[3], r0[2], r0[1], r0[0]);
  s.quad(r1[0], r1[1], r1[2], r1[3]);
  return s.orientOutward();
}
