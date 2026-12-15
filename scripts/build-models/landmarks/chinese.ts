/**
 * Chinese imperial timber architecture of the Ming and Qing (the Forbidden City and the like):
 * glazed-tile roofs with concave slopes and upturned corners, as a hip roof (wudian), a
 * hip-and-gable roof (xieshan) or a pyramidal roof (zanjian), single or with a lower eave (double
 * eaves); red columns and walls under a painted bracket band (dougong), on a stone floor.
 *
 * A hall is built centred on the origin with its ridge along x, then placed at (x, z), turned a
 * quarter turn when `alongZ` (ridge along z). Sizes are half-sizes: `hw` along the ridge, `hd`
 * across it.
 */
import { box, tube } from '../lib/primitives';
import { Soup } from '../lib/soup';
import type { V3 } from '../lib/vec';
import { beam } from './parts';
import type { CollisionShape } from './types';

export type RoofKind = 'hip' | 'hipGable' | 'pyramid';

export interface Rect {
  hw: number;
  hd: number;
}

export interface EaveRect extends Rect {
  /** Height of the eave edge at the middle of a side (the corners turn up above it). */
  y: number;
}

export interface RoofSpec {
  kind: RoofKind;
  eave: EaveRect;
  /** Height of the ridge line (hip, hip-and-gable) or the apex (pyramid), on the tiles. */
  top: number;
  /** Half-length of the main ridge (hip); default: as for 45-degree hips, lengthened a little. */
  ridgeHalf?: number;
  /** Hip-and-gable: the fraction of the rise at which the gables start. */
  gableAt?: number;
  /** Corner lift of the eaves, metres. */
  upturn?: number;
}

export interface HallSpec {
  x: number;
  z: number;
  alongZ?: boolean;
  /** Floor level (top of the terrace or platform it stands on). */
  base: number;
  /** Column line and the height of the column heads (top of the bracket band). */
  walls: Rect & { top: number };
  /** Bays along the front (columns drawn on the front and back); 0 for none. */
  bays?: number;
  /** Double eaves: the lower eave and the upper storey above it. */
  lower?: { eave: EaveRect; storey: Rect & { top: number } };
  roof: RoofSpec;
  /** Ridge beams on the hips and ornaments at the ridge ends (large halls). */
  ridges?: boolean;
}

export interface HallParts {
  red: Soup;
  band: Soup;
  tile: Soup;
  ridge: Soup;
  gold: Soup;
}

export function hallParts(): HallParts {
  return { red: new Soup(), band: new Soup(), tile: new Soup(), ridge: new Soup(), gold: new Soup() };
}

export function appendHall(into: HallParts, from: HallParts): void {
  into.red.append(from.red);
  into.band.append(from.band);
  into.tile.append(from.tile);
  into.ridge.append(from.ridge);
  into.gold.append(from.gold);
}

/** Positions along each side of a ring, from one corner toward the next. */
const EDGE_T = [0, 0.22, 0.5, 0.78];

/** Points of a rectangle ring, corners (hw, hd) -> (-hw, hd) -> (-hw, -hd) -> (hw, -hd); `lift` at the corners. */
function ring(hw: number, hd: number, y: number, lift: number): V3[] {
  const corners: [number, number][] = [
    [hw, hd],
    [-hw, hd],
    [-hw, -hd],
    [hw, -hd],
  ];
  const pts: V3[] = [];
  for (let e = 0; e < 4; e++) {
    const [ax, az] = corners[e];
    const [bx, bz] = corners[(e + 1) % 4];
    for (const t of EDGE_T) {
      const c = Math.abs(2 * t - 1) ** 3;
      pts.push([ax + (bx - ax) * t, y + lift * c, az + (bz - az) * t]);
    }
  }
  return pts;
}

const PER_RING = 4 * EDGE_T.length;

/** Quads between two rings, outward (up) for rings going from the eave toward the ridge. */
function skin(s: Soup, lower: readonly V3[], upper: readonly V3[], pick: (j: number) => boolean = () => true): void {
  for (let j = 0; j < PER_RING; j++) {
    if (!pick(j)) continue;
    const k = (j + 1) % PER_RING;
    s.quad(lower[j], upper[j], upper[k], lower[k]);
  }
}

function defaultUpturn(r: Rect): number {
  return Math.min(1.6, 0.09 * Math.min(r.hw, r.hd) + 0.25);
}

/** The underside of an eave: the wall head, out to the eave edge, up its fascia. */
function soffit(s: Soup, eaveRing: readonly V3[], head: Rect & { y: number }, fascia: number): void {
  const lowered = eaveRing.map((p): V3 => [p[0], p[1] - fascia, p[2]]);
  const inner = ring(head.hw, head.hd, head.y, 0);
  skin(s, inner, lowered);
  skin(s, lowered, eaveRing);
}

function ridgeSize(r: Rect): number {
  return Math.max(0.35, Math.min(1, r.hd / 16));
}

/**
 * A roof from its eave up: tiles (gable faces of a hip-and-gable roof in `red`), the soffit down
 * to the wall head `head`, the ridges, and a gilt finial on a pyramid.
 */
export function roof(p: HallParts, spec: RoofSpec, head: Rect & { y: number }, ridges: boolean): void {
  const { eave, top, kind } = spec;
  const g = spec.gableAt ?? 0.42;
  const rh = kind === 'pyramid' ? 0 : (spec.ridgeHalf ?? Math.max(0, eave.hw - eave.hd) + 0.12 * eave.hd);
  const ag = Math.max(0.5, eave.hw - eave.hd * g);
  const up = spec.upturn ?? defaultUpturn(eave);
  const steps = kind === 'hipGable' ? [0, g / 2, g, g + (1 - g) / 2, 1] : [0, 0.22, 0.46, 0.72, 1];
  const rise = (s: number) => eave.y + (top - eave.y) * (0.3 * s + 0.7 * s * s);
  // Where the tiles pass over the wall head, across the ridge and toward its ends.
  const sAcross = (eave.hd - head.hd) / eave.hd;
  const sAlong =
    kind === 'pyramid' ? (eave.hw - head.hw) / eave.hw : kind === 'hip' ? (eave.hw - head.hw) / (eave.hw - rh) : (g * (eave.hw - head.hw)) / (eave.hw - ag);
  const sHead = Math.max(0, Math.min(sAcross, sAlong));
  if (rise(sHead) < head.y + 0.05) throw new Error(`roof: the tiles pass under the wall head (${rise(sHead).toFixed(2)} < ${head.y})`);
  const rings = steps.map((s) => {
    const b = eave.hd * (1 - s);
    let a: number;
    if (kind === 'pyramid') a = eave.hw * (1 - s);
    else if (kind === 'hip') a = rh + (eave.hw - rh) * (1 - s);
    else a = s <= g ? ag + (eave.hw - ag) * (1 - s / g) : ag;
    return ring(a, Math.max(b, 0.02), rise(s), up * (1 - s) ** 2);
  });
  const gableEdge = (j: number) => {
    const e = Math.floor(j / EDGE_T.length);
    return e === 1 || e === 3;
  };
  for (let i = 0; i + 1 < rings.length; i++) {
    const inGable = kind === 'hipGable' && steps[i] >= g - 1e-9;
    if (inGable) {
      skin(p.tile, rings[i], rings[i + 1], (j) => !gableEdge(j));
      skin(p.red, rings[i], rings[i + 1], gableEdge);
    } else {
      skin(p.tile, rings[i], rings[i + 1]);
    }
  }
  soffit(p.band, rings[0], head, Math.max(0.35, Math.min(0.9, eave.hd * 0.05)));
  const k = ridgeSize(eave);
  if (kind === 'pyramid') {
    p.gold.append(tube([0, top - 0.2, 0], [0, top + 1.4 * k, 0], 0.55 * k, 0.12 * k, { segments: 6, capStart: false }));
    return;
  }
  const rTop = top + 1.1 * k;
  p.ridge.append(box([-rh - 0.3 * k, top - 0.25, -0.45 * k], [rh + 0.3 * k, rTop, 0.45 * k]));
  if (!ridges) return;
  // Ridge-end ornaments (chiwen) and the hip (or gable-rake) ridges along the ring corners.
  for (const sx of [-1, 1]) {
    const x0 = sx * (rh + 0.3 * k);
    p.ridge.append(box([Math.min(x0, x0 - sx * 1.2 * k), top - 0.2, -0.35 * k], [Math.max(x0, x0 - sx * 1.2 * k), top + 2.2 * k + 0.6, 0.35 * k]));
  }
  const corner = [0, EDGE_T.length, 2 * EDGE_T.length, 3 * EDGE_T.length];
  for (const c of corner) {
    for (let i = 0; i + 1 < rings.length; i++) {
      const a = rings[i][c];
      const b = rings[i + 1][c];
      p.ridge.append(beam([a[0], a[1] + 0.25 * k, a[2]], [b[0], b[1] + 0.25 * k, b[2]], 0.6 * k, 0.6 * k, false));
    }
  }
}

/** The lower eave of a double-eaved building: a sloping skirt from its eave up to the upper storey. */
function skirt(p: HallParts, eave: EaveRect, storey: Rect, joinY: number, head: Rect & { y: number }): void {
  const up = defaultUpturn(eave);
  const r0 = ring(eave.hw, eave.hd, eave.y, up);
  const r1 = ring((eave.hw + storey.hw) / 2, (eave.hd + storey.hd) / 2, eave.y + (joinY - eave.y) * 0.4, up * 0.25);
  const r2 = ring(storey.hw, storey.hd, joinY, 0);
  skin(p.tile, r0, r1);
  skin(p.tile, r1, r2);
  soffit(p.band, r0, head, Math.max(0.3, Math.min(0.7, eave.hd * 0.04)));
}

/** Walls and columns of one storey, the bracket band at their head. */
function storey(p: HallParts, r: Rect, y0: number, y1: number, bays: number): void {
  const band = Math.min(1.6, Math.max(0.6, (y1 - y0) * 0.14));
  const inset = Math.min(0.6, r.hd * 0.06);
  p.red.append(box([-r.hw + inset, y0, -r.hd + inset], [r.hw - inset, y1 - band, r.hd - inset]));
  p.band.append(box([-r.hw - 0.15, y1 - band, -r.hd - 0.15], [r.hw + 0.15, y1, r.hd + 0.15]));
  if (bays <= 0) return;
  const radius = Math.max(0.22, Math.min(0.45, r.hd * 0.035));
  for (const z of [-r.hd + radius, r.hd - radius]) {
    for (let i = 0; i <= bays; i++) {
      const x = -r.hw + radius + ((2 * r.hw - 2 * radius) * i) / bays;
      p.red.append(tube([x, y0, z], [x, y1 - band, z], radius * 1.4, radius * 1.4, { segments: 4, capStart: false, capEnd: false }));
    }
  }
}

function placePoint(spec: { x: number; z: number; alongZ?: boolean }, lx: number, lz: number): [number, number] {
  return spec.alongZ ? [spec.x + lz, spec.z - lx] : [spec.x + lx, spec.z + lz];
}

function place(parts: HallParts, spec: { x: number; z: number; alongZ?: boolean }): HallParts {
  const f = (pt: V3): V3 => {
    const [x, z] = placePoint(spec, pt[0], pt[2]);
    return [x, pt[1], z];
  };
  for (const s of Object.values(parts) as Soup[]) s.map(f);
  return parts;
}

/** Rectangle in the hall's frame as a model-frame outline. */
export function placedRect(spec: { x: number; z: number; alongZ?: boolean }, r: Rect): [number, number][] {
  return [
    placePoint(spec, -r.hw, -r.hd),
    placePoint(spec, r.hw, -r.hd),
    placePoint(spec, r.hw, r.hd),
    placePoint(spec, -r.hw, r.hd),
  ];
}

/** A hall: storeys, eaves and roof, placed; its collision (walls and roof) appended to `shapes`. */
export function hall(spec: HallSpec, shapes: CollisionShape[], part?: string): HallParts {
  const p = hallParts();
  const bays = spec.bays ?? 0;
  storey(p, spec.walls, spec.base, spec.walls.top, bays);
  let head: Rect & { y: number } = { hw: spec.walls.hw, hd: spec.walls.hd, y: spec.walls.top };
  let wallTop = spec.walls.top;
  let skirtShape: CollisionShape | null = null;
  if (spec.lower) {
    const { eave, storey: upper } = spec.lower;
    // The skirt rises from the lower eave to the upper storey; it must clear the lower wall head.
    const lift = (f: number) => (f < 0.5 ? 0.8 * f : 0.4 + 1.2 * (f - 0.5));
    const h = Math.min(lift((eave.hd - spec.walls.hd) / (eave.hd - upper.hd)), lift((eave.hw - spec.walls.hw) / (eave.hw - upper.hw)));
    const join = eave.y + (spec.walls.top + 0.3 - eave.y) / h;
    if (join > upper.top - 0.8) throw new Error(`hall: the lower eave meets the upper storey at ${join.toFixed(2)}, above its head ${upper.top}`);
    skirt(p, eave, upper, join, head);
    storey(p, upper, spec.walls.top - 0.5, upper.top, 0);
    skirtShape = {
      kind: 'prism',
      outline: placedRect(spec, eave),
      bottom: eave.y - 0.3,
      top: join,
      topScale: upper.hd / eave.hd,
      taperCentre: placePoint(spec, 0, 0),
    };
    head = { hw: spec.lower.storey.hw, hd: spec.lower.storey.hd, y: spec.lower.storey.top };
    wallTop = spec.lower.storey.top;
  }
  roof(p, spec.roof, head, spec.ridges ?? false);
  place(p, spec);
  const k = ridgeSize(spec.roof.eave);
  const roofTop = spec.roof.kind === 'pyramid' ? spec.roof.top + 1.4 * k : spec.roof.top + (spec.ridges ? 2.2 * k + 0.6 : 1.1 * k);
  const withPart = <T extends CollisionShape>(s: T): T => (part ? { ...s, part } : s);
  shapes.push(withPart({ kind: 'prism', outline: placedRect(spec, spec.walls), bottom: spec.base, top: wallTop }));
  if (skirtShape) shapes.push(withPart(skirtShape));
  const eaveOutline = placedRect(spec, spec.roof.eave);
  const [cx, cz] = placePoint(spec, 0, 0);
  shapes.push(
    withPart({
      kind: 'prism',
      outline: eaveOutline,
      bottom: spec.roof.eave.y - 0.5,
      top: roofTop,
      topScale: spec.roof.kind === 'pyramid' ? 0.04 : 0.3,
      taperCentre: [cx, cz],
    }),
  );
  return p;
}

/** A hall described by its overall height instead of the height of its ridge line. */
export type HallDraft = Omit<HallSpec, 'roof'> & { roof: Omit<RoofSpec, 'top'> };

/** The hall whose highest point (ridge ornament or finial) is at `overall`. */
export function finishHall(draft: HallDraft, overall: number): HallSpec {
  const k = ridgeSize(draft.roof.eave);
  const above = draft.roof.kind === 'pyramid' ? 1.4 * k : draft.ridges ? 2.2 * k + 0.6 : 1.1 * k;
  return { ...draft, roof: { ...draft.roof, top: overall - above } };
}
