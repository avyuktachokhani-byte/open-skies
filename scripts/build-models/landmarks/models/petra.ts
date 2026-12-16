/**
 * Petra, Jordan: the two great rock-cut facades of the Nabataean city, each set in its own
 * sandstone cliff.
 *
 *   Al-Khazneh (the Treasury, 1st century AD) at the end of the Siq, 25.3 m wide and 39.1 m
 *   high: the lower order of six columns with the pediment over the middle four, the vestibule
 *   and its door, the Dioscuri reliefs in the side bays; the upper order with the two
 *   half-pediment pavilions and the round tholos between them, its conical roof carrying the
 *   urn. Around it the cliff it is cut from, the opposite walls of the Outer Siq and the last
 *   230 m of the Siq, the gorge that leads to it.
 *
 *   Ad Deir (the Monastery), on the mountain north-west of the city, 48 m wide and 47 m high:
 *   eight engaged columns, the 8 m door and two niches below, the Doric frieze with roundels;
 *   above, the square corner towers, the broken pediment and the tholos with its urn; the rock
 *   dome it is carved from.
 *
 * Model frame: origin at the middle of the Treasury's column front, on its forecourt (the list
 * coordinate is the Treasury, 4 m away), +Z along 69 degrees (the facade faces that way, out of
 * the cliff toward the end of the Siq), +X 90 degrees to the left (339 degrees). The Monastery
 * stands 2.67 km north-west of the origin; each facade is placed on its own ground (the Monastery
 * is a separate part), on a forecourt levelled by a terrain zone because the elevation data
 * smooths the canyons away.
 */
import { Model } from '../../lib/model';
import { box, ellipsoid, extrude, tube } from '../../lib/primitives';
import { Soup } from '../../lib/soup';
import { addTo, convexHull, type XZ } from '../domes';
import type { CollisionShape, LandmarkDefinition, LandmarkTerrainZone, PublishedDimension } from '../types';

const PALETTE = {
  rose: { color: '#d39a7f', metallic: 0, roughness: 0.85 },
  roseShade: { color: '#b27c64', metallic: 0, roughness: 0.9 },
  ochre: { color: '#c79a73', metallic: 0, roughness: 0.85 },
  ochreShade: { color: '#a78060', metallic: 0, roughness: 0.9 },
  rock: { color: '#d9946f', metallic: 0, roughness: 0.95 },
  rockBand: { color: '#c9845f', metallic: 0, roughness: 0.95 },
  dark: { color: '#24170f', metallic: 0, roughness: 0.9 },
};
type Mat = keyof typeof PALETTE;
type Soups = Map<string, Soup>;

const WIKI_KHAZNEH = 'https://en.wikipedia.org/wiki/Al-Khazneh';
const WIKI_DEIR = 'https://en.wikipedia.org/wiki/Ad_Deir';
const WIKI_PETRA = 'https://en.wikipedia.org/wiki/Petra';
const OSM_KHAZNEH = 'https://www.openstreetmap.org/#map=19/30.32208/35.45152';
const OSM_DEIR = 'https://www.openstreetmap.org/#map=19/30.33821/35.43098';

const HEADING = 69;
/** Treasury: middle of the column front (the front edge of the OpenStreetMap building), the model origin. */
const KHAZNEH: XZ = [0, 0];
/**
 * Monastery: middle of the facade front (west edge of the OpenStreetMap building), model frame:
 * 30.3381718, 35.4309175, 2.67 km from the origin.
 */
const DEIR: XZ = [2376.58, -1213.65];
/**
 * The Monastery's ground sits this much below the model's y = 0 plane there (the plane is
 * tangent to the Earth at the origin: d^2 / 2R at 2.67 km), so its part is lowered by as much.
 */
const DEIR_CURVATURE_M = 0.56;
/** The Monastery faces 237.7 degrees: 168.7 degrees clockwise from +Z. */
const DEIR_TURN = 168.7;
/** Forecourt levels (m above sea level): the elevation data at the facades, cut down to the court. */
const KHAZNEH_MSL = 1005;
const DEIR_MSL = 1058;

/** A local frame: x to the left of the facade, z out of it, origin on its front line. */
interface Frame {
  ox: number;
  oz: number;
  c: number;
  s: number;
}

function frame(o: XZ, turnDeg: number): Frame {
  const a = (turnDeg * Math.PI) / 180;
  return { ox: o[0], oz: o[1], c: Math.cos(a), s: Math.sin(a) };
}

const KF = frame(KHAZNEH, 0);
const DF = frame(DEIR, DEIR_TURN);

function at(f: Frame, p: XZ): [number, number] {
  return [round(f.ox + p[0] * f.c - p[1] * f.s), round(f.oz + p[0] * f.s + p[1] * f.c)];
}

function round(v: number): number {
  return Math.round(v * 1000) / 1000;
}

function placed(f: Frame, m: Soups): Soups {
  const out: Soups = new Map();
  for (const [k, s] of m) out.set(k, s.map(([x, y, z]) => [f.ox + x * f.c - z * f.s, y, f.oz + x * f.s + z * f.c]));
  return out;
}

function placedShape(f: Frame, shape: CollisionShape, part?: string): CollisionShape {
  const extra = part ? { part } : {};
  const p3 = (v: readonly [number, number, number]): [number, number, number] => {
    const [x, z] = at(f, [v[0], v[2]]);
    return [x, v[1], z];
  };
  switch (shape.kind) {
    case 'box':
      return {
        kind: 'box',
        centre: p3(shape.centre),
        size: shape.size,
        axes: [
          [f.c, 0, f.s],
          [0, 1, 0],
          [-f.s, 0, f.c],
        ],
        ...extra,
      };
    case 'cylinder':
      return { ...shape, base: p3(shape.base), ...extra };
    case 'frustum':
      return { ...shape, base: p3(shape.base), ...extra };
    case 'prism':
      return {
        ...shape,
        outline: shape.outline.map((p) => at(f, p)),
        ...(shape.taperCentre ? { taperCentre: at(f, shape.taperCentre) } : {}),
        ...extra,
      };
    default:
      return shape;
  }
}

function put(m: Soups, key: Mat, s: Soup): void {
  addTo(m, key, s);
}

function rect(x0: number, x1: number, z0: number, z1: number): [number, number][] {
  return [
    [x0, z0],
    [x1, z0],
    [x1, z1],
    [x0, z1],
  ];
}

/** A prism whose outline lies in the (x, y) plane, from z0 to z1 (pediments). */
function prismXY(outline: readonly XZ[], z0: number, z1: number): Soup {
  return extrude(outline, z0, z1)
    .map(([x, y, z]) => [x, z, y])
    .flip();
}

/** Column with base, slightly tapering shaft, flared (Nabataean / Corinthian) capital and abacus. */
function column(m: Soups, mat: Mat, x: number, z: number, y0: number, y1: number, r: number, capH: number): void {
  put(m, mat, tube([x, y0, z], [x, y0 + 0.45, z], r * 1.3, r * 1.2, { segments: 12 }));
  put(m, mat, tube([x, y0 + 0.45, z], [x, y1, z], r, r * 0.9, { segments: 12 }));
  put(m, mat, tube([x, y1, z], [x, y1 + capH, z], r * 0.92, r * 1.45, { segments: 12 }));
  const a = r * 1.55;
  put(m, mat, box([x - a, y1 + capH, z - a], [x + a, y1 + capH + 0.2, z + a]));
}

/** Both halves of a symmetric facade: f(+1) and f(-1). */
function mirrored(fn: (side: number) => void): void {
  fn(1);
  fn(-1);
}

/** Deterministic noise in [0, 1). */
function hash(a: number, b: number): number {
  const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return v - Math.floor(v);
}

/** Outline with its edges cut every <= step metres and the new points pushed sideways by up to amp (weathered rock). */
function rough(outline: readonly XZ[], seed: number, amp: number, step = 7): [number, number][] {
  const out: [number, number][] = [];
  outline.forEach((a, i) => {
    const b = outline[(i + 1) % outline.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(1, Math.ceil(len / step));
    const nx = -(b[1] - a[1]) / len;
    const nz = (b[0] - a[0]) / len;
    for (let k = 0; k < n; k++) {
      const t = k / n;
      const d = k === 0 ? 0 : (hash(seed + i, k) * 2 - 1) * amp;
      out.push([round(a[0] + (b[0] - a[0]) * t + nx * d), round(a[1] + (b[1] - a[1]) * t + nz * d)]);
    }
  });
  return out;
}

function scaled(outline: readonly XZ[], k: number, toward?: XZ): [number, number][] {
  const cx = toward ? toward[0] : outline.reduce((acc, p) => acc + p[0], 0) / outline.length;
  const cz = toward ? toward[1] : outline.reduce((acc, p) => acc + p[1], 0) / outline.length;
  return outline.map((p) => [round(cx + (p[0] - cx) * k), round(cz + (p[1] - cz) * k)]);
}

interface Massif {
  /** Lowest tier: outline (exact, e.g. with the cut face and the niche of a facade), from y0 to y1. */
  base: readonly XZ[];
  y0: number;
  y1: number;
  /** Convex pieces of the base for collision (default: its hull). */
  pieces?: readonly (readonly XZ[])[];
  /** Roughen the base outline (free-standing walls) by this much. */
  baseRough?: number;
  /** Outline of the first tier above the base; the tiers above shrink toward its centre. */
  crown: readonly XZ[];
  top: number;
  tiers: number;
  seed: number;
  /** The tiers shrink toward this point (the high corner of the massif; default: the crown's centre). */
  toward?: XZ;
  /** How much smaller the top tier is than the first (default 0.6: a rounded dome; small for sheer walls). */
  shrink?: number;
}

/** A sandstone massif: a cliff-faced base and banded tiers rounding off toward the top. */
function massif(m: Soups, shapes: CollisionShape[], r: Massif): void {
  const base = r.baseRough ? rough(r.base, r.seed, r.baseRough) : r.base;
  put(m, 'rock', extrude(base, r.y0, r.y1));
  for (const piece of r.pieces ?? [base]) shapes.push({ kind: 'prism', outline: convexHull(piece), bottom: r.y0, top: r.y1 });
  const rise = (r.top - r.y1) / r.tiers;
  for (let k = 0; k < r.tiers; k++) {
    const outline = rough(scaled(r.crown, 1 - ((r.shrink ?? 0.6) * k) / Math.max(1, r.tiers - 1), r.toward), r.seed + 17 * (k + 1), 1.6, 6);
    const y0 = r.y1 + rise * k;
    const y1 = k === r.tiers - 1 ? r.top : y0 + rise;
    put(m, k % 2 === 0 ? 'rockBand' : 'rock', extrude(outline, y0, y1, [], 0.95));
    shapes.push({ kind: 'prism', outline: convexHull(outline), bottom: y0, top: y1 });
  }
}

// ---------------------------------------------------------------- Al-Khazneh (local frame KF)

const KW = 12.65; // half width (25.3 m)
const K_LOWER_COLS = [2.6, 7.4, 11.75];

function khaznehFacade(m: Soups, shapes: CollisionShape[]): void {
  // Base: stylobate and a step onto the forecourt.
  put(m, 'rose', box([-KW, -3, -7], [KW, 1.0, 0.9]));
  put(m, 'rose', box([-KW, -3, 0.9], [KW, 0.5, 1.8]));
  // Vestibule back wall with the door, side bays with the Dioscuri reliefs.
  put(m, 'rose', box([-8.3, 1.0, -7], [8.3, 14.2, -4.5]));
  put(m, 'dark', box([-1.6, 1.2, -4.6], [1.6, 8.8, -4.45]));
  put(m, 'roseShade', box([-2.1, 8.8, -4.6], [2.1, 9.5, -4.3]));
  mirrored((sd) => {
    put(m, 'rose', box(sd > 0 ? [8.3, 1.0, -7] : [-KW, 1.0, -7], sd > 0 ? [KW, 14.2, -1.6] : [-8.3, 14.2, -1.6]));
    // Rider and horse relief (a raised panel) in each side bay.
    put(m, 'roseShade', box([sd * 10.0 - 1.1, 3.0, -1.6], [sd * 10.0 + 1.1, 8.5, -1.3]));
    put(m, 'roseShade', box([sd * 10.0 - 1.5, 3.0, -1.6], [sd * 10.0 + 1.5, 5.4, -1.2]));
  });
  for (const x of K_LOWER_COLS) mirrored((sd) => column(m, 'rose', sd * x, -0.6, 1.0, 13.1, 0.58, 1.0));
  // Lower entablature: architrave, frieze (vine scroll), projecting cornice.
  put(m, 'rose', box([-KW, 14.2, -4.5], [KW, 15.3, 0.1]));
  put(m, 'roseShade', box([-KW + 0.2, 15.3, -4.5], [KW - 0.2, 16.6, -0.1]));
  put(m, 'rose', box([-KW, 16.6, -4.5], [KW, 17.2, 0.6]));
  // Pediment over the middle four columns, with its acroteria.
  put(m, 'rose', prismXY([[-8.6, 17.2], [8.6, 17.2], [0, 20.2]], -1.5, 0.5));
  put(m, 'roseShade', prismXY([[-7.4, 17.45], [7.4, 17.45], [0, 19.6]], -1.5, 0.62));
  put(m, 'rose', box([-0.45, 20.0, -1.2], [0.45, 21.0, 0.2]));
  mirrored((sd) => put(m, 'rose', box([sd * 8.6 - 0.45, 17.2, -1.2], [sd * 8.6 + 0.45, 18.3, 0.2])));
  shapes.push({ kind: 'box', centre: [0, 7.8, -3.05], size: [2 * KW, 21.6, 7.9] });

  // Upper order: podium band, back plane behind the tholos.
  put(m, 'rose', box([-KW, 17.2, -6], [KW, 19.6, -0.7]));
  put(m, 'rose', box([-6.6, 19.6, -7], [6.6, 31.0, -5.8]));
  mirrored((sd) => {
    const xi = 6.4;
    const lo = Math.min(sd * xi, sd * KW);
    const hi = Math.max(sd * xi, sd * KW);
    // Pavilion: back wall, figure reliefs, two columns, entablature, half pediment.
    put(m, 'rose', box([lo + (sd > 0 ? 0.2 : 0), 19.6, -6], [hi - (sd < 0 ? 0.2 : 0), 29.3, -2.6]));
    put(m, 'roseShade', box([sd * 9.6 - 0.9, 21.0, -2.6], [sd * 9.6 + 0.9, 27.0, -2.3]));
    column(m, 'rose', sd * 7.2, -1.2, 19.6, 28.3, 0.48, 1.0);
    column(m, 'rose', sd * 11.85, -1.2, 19.6, 28.3, 0.48, 1.0);
    put(m, 'rose', box([lo, 29.3, -3.6], [hi, 30.5, -0.4]));
    put(m, 'rose', box([lo, 30.5, -3.6], [hi, 31.0, -0.1]));
    put(m, 'rose', prismXY(sd > 0 ? [[xi, 31.0], [KW, 31.0], [xi, 33.7]] : [[-KW, 31.0], [-xi, 31.0], [-xi, 33.7]], -3.0, -0.3));
    put(m, 'rose', box([sd * 12.2 - 0.4, 31.0, -1.6], [sd * 12.2 + 0.4, 32.2, -0.5]));
    shapes.push({ kind: 'box', centre: [sd * 9.525, 26.65, -3.2], size: [6.25, 14.1, 5.8] });
    shapes.push({ kind: 'box', centre: [sd * 7.6, 33.0, -1.65], size: [2.4, 1.4, 2.7] });
  });
  // Tholos: drum, columns, entablature ring, tent roof, capital and the urn (39.1 m).
  const tz = -3.4;
  put(m, 'rose', tube([0, 19.6, tz], [0, 29.3, tz], 2.7, 2.7, { segments: 20 }));
  for (let k = 0; k < 8; k++) {
    const a = ((k + 0.5) / 8) * Math.PI * 2;
    column(m, 'rose', Math.sin(a) * 3.25, tz + Math.cos(a) * 3.25, 19.6, 28.4, 0.42, 0.9);
  }
  put(m, 'rose', tube([0, 29.3, tz], [0, 30.5, tz], 3.7, 3.7, { segments: 24 }));
  put(m, 'roseShade', tube([0, 30.5, tz], [0, 31.0, tz], 3.85, 3.85, { segments: 24 }));
  put(m, 'rose', tube([0, 31.0, tz], [0, 34.4, tz], 3.4, 0.7, { segments: 20 }));
  put(m, 'rose', tube([0, 34.4, tz], [0, 35.4, tz], 0.55, 1.0, { segments: 12 }));
  put(m, 'rose', tube([0, 35.4, tz], [0, 35.9, tz], 0.7, 0.8, { segments: 12 }));
  put(m, 'rose', ellipsoid([0, 37.3, tz], [1.15, 1.5, 1.15], 14, 8));
  put(m, 'rose', tube([0, 38.6, tz], [0, 39.1, tz], 0.35, 0.12, { segments: 8 }));
  shapes.push({ kind: 'cylinder', base: [0, 17.2, tz], radius: 3.85, height: 17.2 });
  shapes.push({ kind: 'cylinder', base: [0, 34.4, tz], radius: 1.15, height: 4.7 });
}

/** The cliff the Treasury is cut from (niche 26.4 m wide, 40.5 m high). */
function khaznehCliff(m: Soups, shapes: CollisionShape[]): void {
  const n = 13.2;
  massif(m, shapes, {
    base: [
      [-60, 1],
      [-n, 1],
      [-n, -7],
      [n, -7],
      [n, 1],
      [28, 1],
      [40, -5],
      [54, -18],
      [64, -34],
      [58, -52],
      [36, -62],
      [8, -66],
      [-22, -64],
      [-48, -56],
      [-64, -36],
      [-66, -14],
    ],
    y0: -35,
    y1: 40.5,
    pieces: [
      [
        [-60, 1],
        [-n, 1],
        [-n, -64],
        [-22, -64],
        [-48, -56],
        [-64, -36],
        [-66, -14],
      ],
      [
        [n, 1],
        [28, 1],
        [40, -5],
        [54, -18],
        [64, -34],
        [58, -52],
        [36, -62],
        [n, -65],
      ],
      rect(-n, n, -65, -7),
    ],
    crown: [
      [-54, -1.5],
      [24, -1.5],
      [36, -8],
      [48, -20],
      [56, -34],
      [50, -48],
      [30, -56],
      [6, -60],
      [-20, -58],
      [-42, -50],
      [-56, -34],
      [-60, -14],
    ],
    top: 61,
    tiers: 5,
    seed: 11,
  });
}

/**
 * The walls of the Siq opposite the Treasury, either side of the Siq mouth (the Outer Siq runs off
 * to the left), and the last 230 m of the Siq: a gorge 12-14 m wide along the As-Siq track
 * (OpenStreetMap), straight out from the facade for 100 m, then bending left. Each wall is cut in
 * convex pieces (collision prisms are their hulls); its tiers shrink only a little, toward the
 * gorge, so the gorge faces are sheer.
 */
function siqWalls(m: Soups, shapes: CollisionShape[]): void {
  massif(m, shapes, {
    base: [
      [-9, 46],
      [-20, 40],
      [-40, 42],
      [-60, 50],
      [-66, 70],
      [-58, 90],
      [-34, 98],
      [-14, 92],
      [-6, 74],
      [-5, 58],
    ],
    y0: -20,
    y1: 14,
    baseRough: 1.5,
    crown: [
      [-12, 50],
      [-38, 47],
      [-57, 55],
      [-61, 72],
      [-53, 87],
      [-32, 93],
      [-15, 87],
      [-9, 70],
    ],
    top: 52,
    tiers: 6,
    seed: 31,
    toward: [-9, 46],
    shrink: 0.3,
  });
  massif(m, shapes, {
    base: [
      [14, 44],
      [18, 34],
      [30, 30],
      [44, 24],
      [58, 12],
      [70, 8],
      [80, 26],
      [76, 56],
      [60, 82],
      [36, 94],
      [17, 90],
      [12, 68],
    ],
    y0: -42,
    y1: -4,
    baseRough: 1.5,
    crown: [
      [18, 48],
      [30, 37],
      [48, 29],
      [66, 17],
      [75, 30],
      [71, 55],
      [57, 77],
      [36, 87],
      [21, 83],
      [16, 66],
    ],
    top: 50,
    tiers: 7,
    seed: 53,
    toward: [16, 40],
    shrink: 0.3,
  });
  const gorge: { base: XZ[]; crown: XZ[]; y0: number; top: number; toward: XZ }[] = [
    {
      base: [[8, 92], [27, 148], [60, 148], [48, 105], [36, 92]],
      crown: [[10, 95], [28, 145], [57, 145], [46, 107], [35, 95]],
      y0: -45,
      top: 48,
      toward: [18, 120],
    },
    {
      base: [[27, 146], [30, 225], [62, 225], [64, 185], [60, 146]],
      crown: [[29, 149], [32, 222], [60, 222], [61, 185], [58, 149]],
      y0: -40,
      top: 46,
      toward: [30, 185],
    },
    {
      base: [[-4, 100], [15, 152], [-22, 152], [-30, 120], [-20, 98]],
      crown: [[-6, 102], [13, 149], [-20, 149], [-27, 121], [-18, 101]],
      y0: -45,
      top: 50,
      toward: [5, 125],
    },
    {
      base: [[15, 150], [18, 225], [-15, 225], [-20, 185], [-22, 150]],
      crown: [[13, 153], [16, 222], [-13, 222], [-18, 185], [-20, 153]],
      y0: -40,
      top: 48,
      toward: [15, 185],
    },
  ];
  gorge.forEach((g, i) => massif(m, shapes, { ...g, y1: 8, baseRough: 1.2, tiers: 6, seed: 71 + 13 * i, shrink: 0.25 }));
}

// ---------------------------------------------------------------- Ad Deir (local frame DF)

const DW = 24.0; // half width (48 m)

function deirFacade(m: Soups, door: Soups, cornerS: Soups, cornerN: Soups, shapes: CollisionShape[]): void {
  put(m, 'ochre', box([-DW, -3, -9], [DW, 1.5, 1.2]));
  put(m, 'ochre', box([-DW, -3, 1.2], [DW, 0.75, 2.4]));
  // Lower order: wall, eight engaged columns, corner pilasters, door, niches.
  put(m, 'ochre', box([-23.0, 1.5, -9], [23.0, 19.2, -0.9]));
  for (const x of [4.6, 10.6, 16.4, 21.2]) mirrored((sd) => column(m, 'ochre', sd * x, -0.9, 1.5, 17.9, 0.85, 1.1));
  put(cornerS, 'ochre', box([23.0, 1.5, -9], [DW, 19.2, -0.2]));
  put(cornerN, 'ochre', box([-DW, 1.5, -9], [-23.0, 19.2, -0.2]));
  put(door, 'dark', box([-2.0, 1.5, -0.98], [2.0, 9.5, -0.82]));
  mirrored((sd) => {
    put(m, 'ochreShade', box([sd * 2.35 - 0.35, 1.5, -1.0], [sd * 2.35 + 0.35, 10.2, -0.5]));
    // Niche between the second and third columns, with its lintel.
    put(m, 'ochreShade', box([sd * 13.5 - 1.5, 6.5, -1.0], [sd * 13.5 + 1.5, 14.5, -0.85]));
    put(m, 'ochre', box([sd * 13.5 - 1.9, 14.5, -1.1], [sd * 13.5 + 1.9, 15.2, -0.5]));
  });
  put(m, 'ochreShade', box([-2.9, 9.5, -1.1], [2.9, 10.4, -0.4]));
  // Entablature: architrave, Doric frieze with roundels, cornice.
  put(m, 'ochre', box([-DW, 19.2, -2.0], [DW, 20.5, 0.2]));
  put(m, 'ochreShade', box([-DW, 20.5, -2.0], [DW, 22.0, 0.0]));
  for (let x = -22.4; x <= 22.5; x += 2.8) {
    put(m, 'ochre', box([x - 0.45, 20.5, -0.1], [x + 0.45, 22.0, 0.25]));
    put(m, 'ochre', tube([x + 1.4, 21.25, 0], [x + 1.4, 21.25, 0.3], 0.55, 0.55, { segments: 10 }));
  }
  put(m, 'ochre', box([-DW, 22.0, -2.0], [DW, 22.7, 0.8]));
  shapes.push({ kind: 'box', centre: [0, 9.85, -3.9], size: [2 * DW, 25.7, 10.2] });

  // Upper order: attic band, corner towers, pediment pavilions, tholos.
  put(m, 'ochre', box([-DW, 22.7, -8], [DW, 25.2, -1.4]));
  put(m, 'ochre', box([-5.8, 22.7, -9], [5.8, 41.0, -7.4]));
  mirrored((sd) => {
    const span = (a: number, b: number): [number, number] => [Math.min(sd * a, sd * b), Math.max(sd * a, sd * b)];
    const [t0, t1] = span(17.2, DW);
    put(m, 'ochre', box([t0, 25.2, -8], [t1, 39.6, -1.6]));
    column(m, 'ochre', sd * 18.2, -1.6, 25.2, 38.5, 0.75, 1.1);
    column(m, 'ochre', sd * 23.0, -1.6, 25.2, 38.5, 0.75, 1.1);
    put(m, 'ochre', box([t0, 39.6, -3.0], [t1, 41.0, -0.9]));
    put(m, 'ochre', box([t0 + 0.4, 41.0, -3.0], [t1 - 0.4, 42.0, -1.4]));
    const [p0, p1] = span(5.6, 17.2);
    put(m, 'ochre', box([p0, 25.2, -8], [p1, 39.6, -2.2]));
    column(m, 'ochre', sd * 6.6, -2.2, 25.2, 38.5, 0.7, 1.1);
    column(m, 'ochre', sd * 16.2, -2.2, 25.2, 38.5, 0.7, 1.1);
    put(m, 'ochreShade', box([sd * 11.4 - 1.6, 27.5, -2.25], [sd * 11.4 + 1.6, 36.0, -2.1]));
    put(m, 'ochre', box([p0, 39.6, -3.2], [p1, 41.0, -1.2]));
    put(m, 'ochre', prismXY(sd > 0 ? [[5.6, 41.0], [17.2, 41.0], [5.6, 44.6]] : [[-17.2, 41.0], [-5.6, 41.0], [-5.6, 44.6]], -2.8, -1.0));
    shapes.push({ kind: 'box', centre: [sd * 14.8, 33.6, -4.6], size: [18.4, 16.8, 7.2] });
    shapes.push({ kind: 'box', centre: [sd * 8.5, 43.0, -1.9], size: [5.8, 2.0, 1.8] });
  });
  const tz = -5.0;
  put(m, 'ochre', tube([0, 25.2, tz], [0, 39.6, tz], 3.9, 3.9, { segments: 20 }));
  for (let k = 0; k < 8; k++) {
    const a = ((k + 0.5) / 8) * Math.PI * 2;
    column(m, 'ochre', Math.sin(a) * 4.6, tz + Math.cos(a) * 4.6, 25.2, 38.5, 0.6, 1.1);
  }
  put(m, 'ochre', tube([0, 39.6, tz], [0, 41.0, tz], 5.1, 5.1, { segments: 24 }));
  put(m, 'ochre', tube([0, 41.0, tz], [0, 42.8, tz], 4.8, 1.0, { segments: 20 }));
  put(m, 'ochre', tube([0, 42.8, tz], [0, 43.8, tz], 0.8, 1.4, { segments: 12 }));
  put(m, 'ochre', tube([0, 43.8, tz], [0, 44.2, tz], 1.0, 1.1, { segments: 12 }));
  put(m, 'ochre', ellipsoid([0, 45.4, tz], [1.4, 1.5, 1.4], 14, 8));
  put(m, 'ochre', tube([0, 46.7, tz], [0, 47.0, tz], 0.4, 0.15, { segments: 8 }));
  shapes.push({ kind: 'cylinder', base: [0, 25.2, tz], radius: 5.1, height: 17.6 });
  shapes.push({ kind: 'cylinder', base: [0, 42.8, tz], radius: 1.4, height: 4.2 });
}

/** The rock the Monastery is carved from (niche 49.6 m wide, 48.5 m high), stepping down into the hill behind. */
function deirRock(m: Soups, shapes: CollisionShape[]): void {
  const n = 24.8;
  massif(m, shapes, {
    base: [
      [-36, 1],
      [-n, 1],
      [-n, -9],
      [n, -9],
      [n, 1],
      [34, 1],
      [38, -12],
      [30, -19],
      [-30, -19],
      [-40, -12],
    ],
    y0: -16,
    y1: 48.5,
    pieces: [
      [
        [-36, 1],
        [-n, 1],
        [-n, -19],
        [-30, -19],
        [-40, -12],
      ],
      [
        [n, 1],
        [34, 1],
        [38, -12],
        [30, -19],
        [n, -19],
      ],
      rect(-n, n, -19, -9),
    ],
    crown: [
      [-30, -2],
      [28, -2],
      [33, -12],
      [26, -17],
      [-26, -17],
      [-34, -12],
    ],
    top: 55,
    tiers: 2,
    seed: 71,
    toward: [0, -4],
  });
  massif(m, shapes, {
    base: [
      [-40, -12],
      [38, -12],
      [40, -26],
      [28, -42],
      [0, -50],
      [-26, -46],
      [-42, -30],
    ],
    y0: -16,
    y1: 30,
    crown: [
      [-37, -16],
      [35, -16],
      [36, -27],
      [25, -39],
      [0, -46],
      [-24, -42],
      [-38, -29],
    ],
    top: 46,
    tiers: 4,
    seed: 83,
    toward: [0, -14],
  });
}

// ---------------------------------------------------------------- assembly

let generated: { model: Model; shapes: CollisionShape[] } | null = null;

function generate(): { model: Model; shapes: CollisionShape[] } {
  const model = new Model('petra', PALETTE);
  const shapes: CollisionShape[] = [];
  const kPivot: [number, number, number] = [KHAZNEH[0], 0, KHAZNEH[1]];
  const dPivot: [number, number, number] = [DEIR[0], 0, DEIR[1]];
  model.node('khazneh', kPivot);
  model.node('ad-deir', dPivot);

  const local = (fn: (m: Soups, s: CollisionShape[]) => void, f: Frame, nodeName: string, parent: string, pivot: [number, number, number], part?: string): void => {
    const m: Soups = new Map();
    const s: CollisionShape[] = [];
    fn(m, s);
    model.node(nodeName, pivot, parent);
    model.add(nodeName, placed(f, m), 35);
    for (const shape of s) shapes.push(placedShape(f, shape, part));
  };

  local(khaznehFacade, KF, 'khazneh-facade', 'khazneh', kPivot);
  local(khaznehCliff, KF, 'khazneh-cliff', 'khazneh', kPivot);
  local(siqWalls, KF, 'siq-walls', 'khazneh', kPivot);

  const facade: Soups = new Map();
  const door: Soups = new Map();
  const cornerS: Soups = new Map();
  const cornerN: Soups = new Map();
  const deirShapes: CollisionShape[] = [];
  deirFacade(facade, door, cornerS, cornerN, deirShapes);
  model.node('ad-deir-facade', dPivot, 'ad-deir');
  model.add('ad-deir-facade', placed(DF, facade), 35);
  for (const [name, m] of [
    ['ad-deir-door', door],
    ['ad-deir-corner-s', cornerS],
    ['ad-deir-corner-n', cornerN],
  ] as const) {
    model.node(name, dPivot, 'ad-deir-facade');
    model.add(name, placed(DF, m), 35);
  }
  for (const shape of deirShapes) shapes.push(placedShape(DF, shape, 'ad-deir'));
  local(deirRock, DF, 'ad-deir-rock', 'ad-deir', dPivot, 'ad-deir');
  return { model, shapes };
}

function once(): { model: Model; shapes: CollisionShape[] } {
  generated ??= generate();
  return generated;
}

const terrain: LandmarkTerrainZone[] = [
  { shape: { kind: 'polygon', points: rect(-25, 25, -8, 22).map((p) => at(KF, p)) }, mode: 'flatten', heightMslM: KHAZNEH_MSL, blendM: 10 },
  { shape: { kind: 'polygon', points: rect(-36, 36, -10, 40).map((p) => at(DF, p)) }, mode: 'flatten', heightMslM: DEIR_MSL, blendM: 12 },
];

const dimensions: PublishedDimension[] = [
  { what: 'Al-Khazneh facade height 39.1 m (forecourt to the top of the urn)', valueM: 39.1, toleranceM: 0.3, measure: { kind: 'max', axis: 'y', node: 'khazneh-facade' }, source: WIKI_KHAZNEH },
  { what: 'Al-Khazneh facade width 25.3 m (the facade is square to the model axes)', valueM: 25.3, toleranceM: 0.3, measure: { kind: 'extent', axis: 'x', node: 'khazneh-facade' }, source: WIKI_KHAZNEH },
  { what: 'Ad Deir facade height 47 m (forecourt to the top of the urn)', valueM: 47, toleranceM: 0.3, measure: { kind: 'max', axis: 'y', node: 'ad-deir-facade' }, source: WIKI_DEIR },
  {
    what: 'Ad Deir facade width 48 m, measured between the centres of the 1 m corner pilasters (47 m apart; the facade is turned 168.7 degrees, so its width is not on a model axis)',
    valueM: 48,
    toleranceM: 1.1,
    measure: { kind: 'distance', nodes: ['ad-deir-corner-n', 'ad-deir-corner-s'] },
    source: WIKI_DEIR,
  },
  { what: 'Ad Deir door height 8 m', valueM: 8, toleranceM: 0.1, measure: { kind: 'extent', axis: 'y', node: 'ad-deir-door' }, source: WIKI_DEIR },
];

function samplesAround(f: Frame, pts: readonly XZ[]): [number, number][] {
  return pts.map((p) => at(f, p));
}

const definition: LandmarkDefinition = {
  id: 'petra',
  anchor: { latDeg: 30.3220853, lonDeg: 35.4515545 },
  anchorNote:
    'The middle of the Treasury\'s column front (the front edge of its OpenStreetMap outline), 4 m from the list coordinate, which ' +
    'is the Treasury (Al-Khazneh: the OpenStreetMap point and the Nominatim and Photon answers, 30.32208, 35.45152; the owner\'s ' +
    'point in the city centre, 989 m north-west, was moved there, see src/data/landmarkVerification.ts). The Monastery (Ad Deir, ' +
    '30.33821, 35.43092) is modelled where it is, 2.67 km north-west, as a separately placed part.',
  headingDeg: HEADING,
  headingNote:
    'The OpenStreetMap outline of the Treasury and the cliff edge beside it run at 159 degrees, so its facade faces 69 degrees (toward the ' +
    'Siq mouth): +Z. The Monastery outline runs at 328 degrees and faces 237.7 degrees, across its forecourt (turned 168.7 degrees in the model).',
  build: () => once().model,
  get collision() {
    return once().shapes;
  },
  exclusion: [
    { kind: 'circle', centre: at(KF, [0, -3]), radiusM: 12 },
    { kind: 'polygon', points: rect(-DW - 1, DW + 1, -16, 3).map((p) => at(DF, p)) },
  ],
  terrain,
  placement: {
    samples: samplesAround(KF, [
      [-8, 9],
      [0, 9],
      [8, 9],
      [-12, 16],
      [0, 16],
      [12, 16],
    ]),
    rule: 'median',
    baseY: 0,
    parts: [
      {
        node: 'ad-deir',
        samples: samplesAround(DF, [
          [-15, 12],
          [0, 12],
          [15, 12],
          [-20, 28],
          [0, 28],
          [20, 28],
        ]),
        rule: 'median',
        baseY: DEIR_CURVATURE_M,
      },
    ],
  },
  sources: [
    { label: 'Al-Khazneh (Wikipedia): 25.3 m wide, 39.1 m high; hexastyle portico, tholos and urn', url: WIKI_KHAZNEH },
    { label: 'Ad Deir (Wikipedia): facade 47 m high and 48 m wide, the 8 m door, Doric frieze with roundels, corner towers', url: WIKI_DEIR },
    { label: 'Petra (Wikipedia): the Siq, the Outer Siq, the city', url: WIKI_PETRA },
    { label: 'OpenStreetMap (via OpenFreeMap tiles): Treasury outline, the As-Siq track and Outer Siq, cliff edges (bare rock)', url: OSM_KHAZNEH },
    { label: 'OpenStreetMap (via OpenFreeMap tiles): Monastery outline and forecourt', url: OSM_DEIR },
  ],
  dimensions,
};

export default definition;
