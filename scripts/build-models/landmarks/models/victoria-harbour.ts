/**
 * Victoria Harbour, Hong Kong: the two towers of the Central skyline that OpenStreetMap does not
 * give the right shape, seen across the harbour from Kowloon.
 *
 *  - Bank of China Tower (I. M. Pei, 1990): a 52 m square split along its diagonals into four
 *    triangular shafts that end at different heights, each under a sloping glass roof that
 *    rises from its outer face to the tower's centre; white X-bracing on the faces; two masts
 *    to 367.4 m. OpenStreetMap has the four triangles as flat-topped blocks (110, 160, 210 and
 *    310 m) and the masts as thin 368 m buildings.
 *  - Two International Finance Centre (Cesar Pelli, 2003): 412 m, its square plan with notched
 *    corners stepping in near the top under a crown of fins. OpenStreetMap has one 416 m prism.
 *
 * The rest of the skyline (the International Commerce Centre at 484 m across the harbour, The
 * Center, Central Plaza, the IFC podium) has the right heights in OpenStreetMap and is left to it.
 *
 * Model frame: heading 0 (+Z north, +X west); origin at the list coordinate in the harbour. Each
 * tower is a separately placed part on its own ground.
 */
import { Model } from '../../lib/model';
import { extrude } from '../../lib/primitives';
import { Soup } from '../../lib/soup';
import { add, lerp, normalize, scale, type V3 } from '../../lib/vec';
import { beam } from '../parts';
import type { CollisionShape, LandmarkDefinition, LandmarkPart, PublishedDimension } from '../types';

const PALETTE = {
  bocGlass: { color: '#55739a', metallic: 0.2, roughness: 0.15 },
  bocWhite: { color: '#eef0f0', metallic: 0.05, roughness: 0.45 },
  granite: { color: '#aaa49c', metallic: 0, roughness: 0.75 },
  ifcGlass: { color: '#b8c8d6', metallic: 0.1, roughness: 0.25 },
  ifcWhite: { color: '#dde1e4', metallic: 0.05, roughness: 0.4 },
};
type Mat = keyof typeof PALETTE;
type Parts = Partial<Record<Mat, Soup>>;

const WIKI_BOC = 'https://en.wikipedia.org/wiki/Bank_of_China_Tower_(Hong_Kong)';
const PCF_BOC = 'https://pcfarchitects.com/projects/bank-of-china-tower/';
const WIKI_IFC = 'https://en.wikipedia.org/wiki/Two_International_Finance_Centre';
const OSM = 'https://www.openstreetmap.org/#map=17/22.2820/114.1600';

type XZ = [number, number];

/** Model (x, z) of the point `r` metres from `c` on true bearing `deg` (heading 0: +X west, +Z north). */
function at(c: XZ, deg: number, r: number): XZ {
  const b = (deg * Math.PI) / 180;
  return [c[0] - Math.sin(b) * r, c[1] + Math.cos(b) * r];
}

function put(parts: Parts, m: Mat, soup: Soup): void {
  const s = parts[m];
  if (s) s.append(soup);
  else parts[m] = soup;
}

const v3 = (p: XZ, y: number): V3 => [p[0], y, p[1]];

// ---------------------------------------------------------------- Bank of China Tower

/** Centre of the square (the meeting point of OpenStreetMap's four triangles). */
const BOC: XZ = [806.9, -1564.9];
/** 52 m square (PCF: 'a 52-meter cube'); its corners lie on these bearings (OpenStreetMap). */
const BOC_SIDE = 52;
const BOC_HALF_DIAGONAL = BOC_SIDE / Math.SQRT2;
const BOC_CORNER_BEARING = 61.1;
const BOC_CORNERS = [0, 1, 2, 3].map((k) => BOC_CORNER_BEARING + 90 * k);
/** Height of the granite-clad base; the bracing modules (52 m, a 45 degree X on a 52 m face) start on it. */
const BOC_BASE_TOP = 30;
const BOC_MODULE = 52;
/** Each sloping roof rises this much from its outer edge to the tower's centre. */
const BOC_ROOF_RISE = 25;
const BOC_ROOF = 315;
const BOC_TIP = 367.4;

interface Quadrant {
  name: string;
  /** Outer corners, walking clockwise seen from above (true bearings of the square's corners). */
  cornerA: number;
  cornerB: number;
  /** Modules of bracing below the eave. */
  modules: number;
}
/**
 * The four shafts in the order they end (OpenStreetMap's heights for its flat-topped triangles,
 * 110, 160, 210 and 310 m, fall at the middle and top of these roofs).
 */
const QUADRANTS: Quadrant[] = [
  { name: 'north', cornerA: 331.1, cornerB: 61.1, modules: 1 },
  { name: 'west', cornerA: 241.1, cornerB: 331.1, modules: 2 },
  { name: 'east', cornerA: 61.1, cornerB: 151.1, modules: 3 },
  { name: 'south', cornerA: 151.1, cornerB: 241.1, modules: 5 },
];
const eaveOf = (q: Quadrant): number => BOC_BASE_TOP + BOC_MODULE * q.modules;
const apexOf = (q: Quadrant): number => eaveOf(q) + BOC_ROOF_RISE;
const corner = (deg: number): XZ => at(BOC, deg, BOC_HALF_DIAGONAL);

/** Outward horizontal normal of the vertical plane through p and q, on the side away from `inside`. */
function faceNormal(p: XZ, q: XZ, inside: XZ): V3 {
  const n = normalize([-(q[1] - p[1]), 0, q[0] - p[0]]);
  const mid: XZ = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  const toward = (inside[0] - mid[0]) * n[0] + (inside[1] - mid[1]) * n[2];
  return toward > 0 ? scale(n, -1) : n;
}

const MEMBER_W = 1.6;
const MEMBER_D = 0.8;
/** A bracing member on a face: its back sinks 0.15 m into the glass. */
function faceMember(a: V3, b: V3, n: V3, w = MEMBER_W, d = MEMBER_D): Soup {
  const off = scale(n, d / 2 - 0.15);
  return beam(add(a, off), add(b, off), w, d, true, n);
}

/** X-bracing on the vertical face p-q from y0 in `count` modules, with a horizontal at each module line. */
function faceBracing(p: XZ, q: XZ, n: V3, y0: number, count: number): Soup {
  const s = new Soup();
  for (let i = 0; i < count; i++) {
    const a = y0 + i * BOC_MODULE;
    const b = a + BOC_MODULE;
    s.append(faceMember(v3(p, a), v3(q, b), n));
    s.append(faceMember(v3(q, a), v3(p, b), n));
    s.append(faceMember(v3(p, b), v3(q, b), n));
  }
  return s;
}

/** One shaft: the triangle centre-A-B from the base to its roof plane (A, B at the eave, the centre at the apex). */
function shaft(q: Quadrant): Soup {
  const a = corner(q.cornerA);
  const b = corner(q.cornerB);
  const e = eaveOf(q);
  const top = apexOf(q);
  const y0 = BOC_BASE_TOP;
  const s = new Soup();
  s.quad(v3(a, y0), v3(b, y0), v3(b, e), v3(a, e));
  s.quad(v3(b, y0), v3(BOC, y0), v3(BOC, top), v3(b, e));
  s.quad(v3(BOC, y0), v3(a, y0), v3(a, e), v3(BOC, top));
  s.tri(v3(a, e), v3(b, e), v3(BOC, top));
  s.tri(v3(a, y0), v3(BOC, y0), v3(b, y0));
  return s.orientOutward();
}

function bankOfChina(): { tower: Parts; masts: Parts; shapes: CollisionShape[] } {
  const tower: Parts = {};
  const shapes: CollisionShape[] = [];
  const square = BOC_CORNERS.map((d) => corner(d));

  // Granite base, a little proud of the glass above, with three bands of windows on each face.
  const baseOutline = BOC_CORNERS.map((d) => at(BOC, d, BOC_HALF_DIAGONAL + 0.6));
  put(tower, 'granite', extrude(baseOutline, -6, BOC_BASE_TOP));
  for (let i = 0; i < 4; i++) {
    const p = baseOutline[i];
    const q = baseOutline[(i + 1) % 4];
    const n = faceNormal(p, q, BOC);
    for (const y of [9, 16, 23]) {
      const a = lerp(v3(p, y), v3(q, y), 0.08);
      const b = lerp(v3(p, y), v3(q, y), 0.92);
      put(tower, 'bocGlass', beam(add(a, scale(n, 0.1)), add(b, scale(n, 0.1)), 3, 0.4, true, n));
    }
  }
  shapes.push({ kind: 'prism', outline: baseOutline, bottom: -6, top: BOC_BASE_TOP, part: 'boc' });

  for (const q of QUADRANTS) {
    put(tower, 'bocGlass', shaft(q));
    const a = corner(q.cornerA);
    const b = corner(q.cornerB);
    const e = eaveOf(q);
    const top = apexOf(q);
    const outward = faceNormal(a, b, BOC);
    // The X-bracing on the outer face, the eave and the two sloping edges of the roof.
    put(tower, 'bocWhite', faceBracing(a, b, outward, BOC_BASE_TOP, q.modules));
    put(tower, 'bocWhite', faceMember(v3(a, BOC_BASE_TOP), v3(b, BOC_BASE_TOP), outward));
    put(tower, 'bocWhite', faceMember(v3(a, e), v3(BOC, top), faceNormal(BOC, a, b)));
    put(tower, 'bocWhite', faceMember(v3(b, e), v3(BOC, top), faceNormal(BOC, b, a)));
    shapes.push({ kind: 'prism', outline: [a, b, BOC], bottom: BOC_BASE_TOP, top: e, part: 'boc' });
    shapes.push({ kind: 'prism', outline: [a, b, BOC], bottom: e, top, topScale: 0, taperCentre: BOC, part: 'boc' });
  }

  // Inner faces left open above a lower neighbour: the shaft, the corner it shares, the neighbour.
  const inner: [Quadrant, number, Quadrant][] = [
    [QUADRANTS[2], 61.1, QUADRANTS[0]],
    [QUADRANTS[1], 331.1, QUADRANTS[0]],
    [QUADRANTS[3], 241.1, QUADRANTS[1]],
    [QUADRANTS[3], 151.1, QUADRANTS[2]],
  ];
  for (const [q, cornerDeg, lower] of inner) {
    const c = corner(cornerDeg);
    const n = faceNormal(BOC, c, at(BOC, (q.cornerA + q.cornerB) / 2 + (q.cornerB < q.cornerA ? 180 : 0), 10));
    put(tower, 'bocWhite', faceBracing(c, BOC, n, eaveOf(lower), q.modules - lower.modules));
  }

  // Corner columns up to the higher of the two shafts that meet there, and the centre edge.
  for (let i = 0; i < 4; i++) {
    const deg = BOC_CORNERS[i];
    const meeting = QUADRANTS.filter((q) => q.cornerA === deg || q.cornerB === deg);
    const height = Math.max(...meeting.map(eaveOf));
    const out = normalize([square[i][0] - BOC[0], 0, square[i][1] - BOC[1]]);
    const p = add(v3(square[i], 0), scale(out, 0.5));
    put(tower, 'bocWhite', beam([p[0], BOC_BASE_TOP, p[2]], [p[0], height + 0.6, p[2]], 2.4, 2.4, true, out));
  }
  const north = normalize([-Math.sin((16.1 * Math.PI) / 180), 0, Math.cos((16.1 * Math.PI) / 180)]);
  const edge = add(v3(BOC, 0), scale(north, 0.4));
  put(tower, 'bocWhite', beam([edge[0], apexOf(QUADRANTS[0]), edge[2]], [edge[0], BOC_ROOF, edge[2]], 1.8, 1.8, true, north));

  // Two masts on the highest roof, 14.3 m from the centre and 10.8 m apart (OpenStreetMap), joined by a frame.
  const masts: Parts = {};
  const roofAt = (p: XZ): number => {
    const s = QUADRANTS[3];
    const a = corner(s.cornerA);
    const b = corner(s.cornerB);
    const n = faceNormal(a, b, BOC);
    const d = Math.abs((p[0] - a[0]) * n[0] + (p[1] - a[1]) * n[2]);
    return eaveOf(s) + (BOC_ROOF_RISE * d) / (BOC_SIDE / 2);
  };
  const axis = at(BOC, 196.1, 14.3);
  const feet = [at(axis, 106.1, 5.4), at(axis, 286.1, 5.4)];
  const frameY = 318;
  for (const f of feet) {
    const y0 = roofAt(f) - 1;
    put(masts, 'bocWhite', beam([f[0], y0, f[1]], [f[0], BOC_TIP, f[1]], 1.6, 1.6, true, [1, 0, 0]));
    shapes.push({ kind: 'cylinder', base: [f[0], y0, f[1]], radius: 0.8, height: BOC_TIP - y0, part: 'boc-masts' });
  }
  const [f0, f1] = feet;
  put(masts, 'bocWhite', beam([f0[0], frameY, f0[1]], [f1[0], frameY, f1[1]], 1.0, 1.0));
  put(masts, 'bocWhite', beam([f0[0], roofAt(f0), f0[1]], [f1[0], frameY, f1[1]], 0.7, 0.7));
  put(masts, 'bocWhite', beam([f1[0], roofAt(f1), f1[1]], [f0[0], frameY, f0[1]], 0.7, 0.7));
  return { tower, masts, shapes };
}

// ---------------------------------------------------------------- Two IFC

/** Centre of the tower (the middle of OpenStreetMap's outline). */
const IFC: XZ = [1043.25, -896.9];
/** OpenStreetMap's outline about the centre: a square plan with notched corners (corners to the N, E, S, W). */
const IFC_OUTLINE: XZ[] = [
  [-7.5, -34.2], [2.5, -30.4], [3.5, -30.9], [15.2, -24.9], [26.2, -17.2], [25.8, -15.5],
  [33.5, -7.8], [29.5, 2.1], [30.7, 3.2], [24.5, 14.7], [16.2, 25.7], [15.2, 25.7],
  [7.5, 33.9], [-2.0, 29.0], [-3.5, 30.7], [-15.8, 24.0], [-26.9, 16.9], [-26.2, 14.7],
  [-33.5, 8.1], [-29.5, -1.8], [-31.2, -3.4], [-24.6, -15.5], [-16.8, -27.1], [-15.2, -26.5],
];
/** The four corner tips of the outline (they carry the tallest fins of the crown). */
const IFC_TIPS = new Set([0, 6, 12, 18]);
/**
 * Sections [bottom, top, scale of the outline]: the setbacks near the top, measured on a photograph
 * from the harbour against the 412 m height; roof 407 m and top floor 387.6 m (Wikipedia).
 */
const IFC_SECTIONS: [number, number, number][] = [
  [-6, 200, 1],
  [200, 290, 0.975],
  [290, 340, 0.93],
  [340, 372, 0.87],
  [372, 392, 0.81],
  [392, 407, 0.75],
];
const IFC_ROOF = 407;
const IFC_TIP = 412;

const scaled = (k: number, grow = 0): XZ[] =>
  IFC_OUTLINE.map(([x, z]) => {
    const r = Math.hypot(x, z);
    const f = (k * r + grow) / r;
    return [IFC[0] + x * f, IFC[1] + z * f];
  });

/** Convex hull (monotone chain) for the collision prisms. */
function hull(points: readonly XZ[]): XZ[] {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const crossZ = (o: XZ, a: XZ, b: XZ): number => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: XZ[] = [];
  for (const q of p) {
    while (lower.length >= 2 && crossZ(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper: XZ[] = [];
  for (const q of [...p].reverse()) {
    while (upper.length >= 2 && crossZ(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

function ifcTwo(): { tower: Parts; crown: Parts; shapes: CollisionShape[] } {
  const tower: Parts = {};
  const crown: Parts = {};
  const shapes: CollisionShape[] = [];
  for (const [y0, y1, k] of IFC_SECTIONS) {
    const ring = scaled(k);
    put(tower, 'ifcGlass', extrude(ring, y0, y1));
    // Pilasters at every corner of the outline, and a band at the top of each section.
    for (const p of ring) {
      const out = normalize([p[0] - IFC[0], 0, p[1] - IFC[1]]);
      const q = add(v3(p, 0), scale(out, 0.35));
      put(tower, 'ifcWhite', beam([q[0], Math.max(y0, 0), q[2]], [q[0], y1, q[2]], 1.1, 1.1, true, out));
    }
    if (y1 < IFC_ROOF) put(tower, 'ifcWhite', extrude(scaled(k, 0.45), y1 - 1.4, y1 + 0.3));
    shapes.push({ kind: 'prism', outline: hull(ring), bottom: y0, top: y1, part: 'ifc2' });
  }
  // The crown: radial fins round the roof, tallest at the four corners.
  const [, , kTop] = IFC_SECTIONS[IFC_SECTIONS.length - 1];
  const ring = scaled(kTop);
  ring.forEach((p, i) => {
    const out = normalize([p[0] - IFC[0], 0, p[1] - IFC[1]]);
    const c = add(v3(p, 0), scale(out, 0.6));
    const top = IFC_TIPS.has(i) ? IFC_TIP : IFC_TIP - 2.5;
    put(crown, 'ifcWhite', beam([c[0], IFC_ROOF - 9, c[2]], [c[0], top, c[2]], 0.6, 2.4, true, out));
  });
  shapes.push({ kind: 'prism', outline: hull(ring), bottom: IFC_ROOF, top: IFC_TIP, part: 'ifc2-crown' });
  return { tower, crown, shapes };
}

// ---------------------------------------------------------------- model

function generate(): { model: Model; shapes: CollisionShape[] } {
  const model = new Model('victoria-harbour', PALETTE);
  const boc = bankOfChina();
  model.add(model.node('boc', v3(BOC, 0)), boc.tower as Record<string, Soup>, 30);
  model.add(model.node('boc-masts', v3(BOC, 0)), boc.masts as Record<string, Soup>, 30);
  const ifc = ifcTwo();
  model.add(model.node('ifc2', v3(IFC, 0)), ifc.tower as Record<string, Soup>, 30);
  model.add(model.node('ifc2-crown', v3(IFC, 0)), ifc.crown as Record<string, Soup>, 30);
  return { model, shapes: [...boc.shapes, ...ifc.shapes] };
}

let generated: { model: Model; shapes: CollisionShape[] } | null = null;
function once(): { model: Model; shapes: CollisionShape[] } {
  generated ??= generate();
  return generated;
}

/** Ground samples: the corners and middle of a tower's footprint; 'min' so no side floats. */
function footprintSamples(ring: readonly XZ[], centre: XZ): XZ[] {
  return [...ring.map((p) => lerp(v3(centre, 0), v3(p, 0), 0.95)).map((p): XZ => [p[0], p[2]]), centre];
}
const BOC_SAMPLES = footprintSamples(BOC_CORNERS.map((d) => corner(d)), BOC);
const IFC_SAMPLES = footprintSamples([0, 6, 12, 18].map((i) => scaled(1)[i]), IFC);
const parts: LandmarkPart[] = [
  { node: 'boc', samples: BOC_SAMPLES, rule: 'min', baseY: 0 },
  { node: 'boc-masts', samples: BOC_SAMPLES, rule: 'min', baseY: 0 },
  { node: 'ifc2', samples: IFC_SAMPLES, rule: 'min', baseY: 0 },
  { node: 'ifc2-crown', samples: IFC_SAMPLES, rule: 'min', baseY: 0 },
];

const dimensions: PublishedDimension[] = [
  { what: 'Bank of China Tower, height to the tips of its masts (367.4 m)', valueM: BOC_TIP, toleranceM: 0.5, measure: { kind: 'max', axis: 'y', node: 'boc-masts' }, source: WIKI_BOC },
  { what: 'Bank of China Tower, roof (315 m)', valueM: BOC_ROOF, toleranceM: 1, measure: { kind: 'max', axis: 'y', node: 'boc' }, source: WIKI_BOC },
  { what: 'Two IFC, height to the top of its crown (412 m)', valueM: IFC_TIP, toleranceM: 0.5, measure: { kind: 'max', axis: 'y', node: 'ifc2-crown' }, source: WIKI_IFC },
  { what: 'Two IFC, roof (407 m)', valueM: IFC_ROOF, toleranceM: 0.5, measure: { kind: 'max', axis: 'y', node: 'ifc2' }, source: WIKI_IFC },
];

const definition: LandmarkDefinition = {
  id: 'victoria-harbour',
  anchor: { latDeg: 22.2934, lonDeg: 114.1694 },
  anchorNote:
    'The list coordinate, in the harbour. The model holds the two towers of the Central skyline that OpenStreetMap gets wrong, 1.0-1.8 km to the south-west, each placed on its own ground.',
  headingDeg: 0,
  headingNote: 'Footprints and orientations are OpenStreetMap\'s (the Bank of China square has its corners on bearings 61, 151, 241 and 331 degrees); +Z is north.',
  build: () => once().model,
  get collision() {
    return once().shapes;
  },
  exclusion: [
    { kind: 'circle', centre: BOC, radiusM: 30 },
    { kind: 'circle', centre: IFC, radiusM: 25 },
  ],
  placement: { samples: [[0, 0]], rule: 'min', baseY: 0, parts },
  sources: [
    { label: 'Bank of China Tower (Wikipedia): roof 315 m, masts to 367.4 m, 72 floors, four corner columns and triangular frameworks', url: WIKI_BOC },
    { label: 'Pei Cobb Freed & Partners: a 52-meter cube divided into four triangular shafts that end quadrant by quadrant', url: PCF_BOC },
    { label: 'Two International Finance Centre (Wikipedia): 412 m, roof 407 m, top floor 387.6 m, 88 floors', url: WIKI_IFC },
    { label: 'OpenStreetMap (via OpenFreeMap tiles): footprints of both towers, the Bank of China\'s four triangles and its two masts, the heights of the rest of the skyline', url: OSM },
  ],
  dimensions,
};

export default definition;
