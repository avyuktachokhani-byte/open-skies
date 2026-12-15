/**
 * Hagia Sophia, Istanbul (537; mosque since 1453 and again since 2020): the great central dome on
 * its ring of 40 windows and buttresses, the square base with the north and south tympanum walls
 * and the four great buttresses, the east and west semi-domes with their four exedrae, the apse,
 * the inner and outer narthex, the low Ottoman annexes round it, and the four minarets: the red
 * brick one of Mehmed II (south-east), the slender one of Bayezid II (north-east) and the two
 * thick western ones of Selim II and Murad III (Sinan).
 *
 * Plan and heights are the OpenStreetMap building parts (dome 40-56 m, semi-domes 23-39 m, dome
 * base 24-41 m, buttresses to 36 m, main block to 25 m, narthex, exonarthex to 9 m); the dome
 * crown is the published 55.6 m above the floor and its diameter the pendentive diameter
 * (32.7-33.5 m published, 32.7 m in OpenStreetMap). The minarets are published only as "more
 * than 60 m"; OpenStreetMap gives 72 m for all four. The western pair is modelled at 63 m and the
 * eastern two lower, from photographs (see the report).
 *
 * Model frame: origin at the centre of the dome on the floor level, +Z along the axis toward the
 * apse (true bearing 123.3 degrees, the OpenStreetMap walls), +X to the north-north-east.
 */
import { Model } from '../../lib/model';
import { extrude } from '../../lib/primitives';
import { Soup } from '../../lib/soup';
import type { V3 } from '../../lib/vec';
import { addTo, along, archOutline, around, domeProfile, mergeInto, ngon, ngonPrism, offsetRing, onionProfile, paintedRevolve, plain, wallSlab, type XZ } from '../domes';
import type { CollisionShape, LandmarkDefinition, PublishedDimension } from '../types';

const PALETTE = {
  plaster: { color: '#d39b76', metallic: 0, roughness: 0.85 },
  trim: { color: '#e6c3a3', metallic: 0, roughness: 0.8 },
  lead: { color: '#a3abb0', metallic: 0.25, roughness: 0.5 },
  window: { color: '#2c2a2b', metallic: 0, roughness: 0.6 },
  stone: { color: '#ddd5c6', metallic: 0, roughness: 0.75 },
  brick: { color: '#a0594a', metallic: 0, roughness: 0.85 },
  gold: { color: '#d8ad48', metallic: 0.7, roughness: 0.3 },
};
type Mat = keyof typeof PALETTE;
type Soups = Map<string, Soup>;

const WIKI = 'https://en.wikipedia.org/wiki/Hagia_Sophia';
const LIVESCIENCE = 'https://www.livescience.com/27574-hagia-sophia.html';
const OSM = 'https://www.openstreetmap.org/#map=19/41.00853/28.98005';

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

/** Half of a dome: radius r at y0, rising `rise`, open toward `facingDeg` (bearing in the model frame) — the side away from it is cut. */
function halfDome(cx: number, cz: number, r: number, y0: number, rise: number, facingDeg: number, rows = 6, cols = 12): Soup {
  const pts: V3[][] = [];
  for (let i = 0; i <= rows; i++) {
    const t = (i / rows) * (Math.PI / 2);
    const rr = Math.max(1e-3, r * Math.cos(t));
    const row: V3[] = [];
    for (let j = 0; j <= cols; j++) {
      const [x, z] = around(cx, cz, rr, facingDeg - 90 + (j * 180) / cols);
      row.push([x, y0 + rise * Math.sin(t), z]);
    }
    pts.push(row);
  }
  const s = new Soup();
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) s.quad(pts[i][j], pts[i][j + 1], pts[i + 1][j + 1], pts[i + 1][j]);
  }
  const [fx, fz] = around(0, 0, 1, facingDeg);
  return s.orientToward([fx, 0.8, fz]);
}

/** Half cylinder wall (the drum under a semi-dome), radius r, toward `facingDeg`. */
function halfDrum(cx: number, cz: number, r: number, y0: number, y1: number, facingDeg: number, cols = 12): Soup {
  const s = new Soup();
  for (let j = 0; j < cols; j++) {
    const [ax, az] = around(cx, cz, r, facingDeg - 90 + (j * 180) / cols);
    const [bx, bz] = around(cx, cz, r, facingDeg - 90 + ((j + 1) * 180) / cols);
    s.quad([ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az]);
  }
  const [fx, fz] = around(0, 0, 1, facingDeg);
  return s.orientToward([fx, 0, fz]);
}

function inside(poly: readonly XZ[], p: XZ): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}

/** Rows of dark windows round an outline, standing at the given heights. */
function windows(outline: readonly XZ[], step: number, rows: readonly [number, number, number][]): Soup {
  const s = new Soup();
  for (const { p, d } of along([...outline, outline[0]], step, step / 2)) {
    let n: XZ = [d[1], -d[0]];
    if (inside(outline, [p[0] + n[0] * 0.3, p[1] + n[1] * 0.3])) n = [-n[0], -n[1]];
    for (const [y, w, h] of rows) s.append(wallSlab(p, y, n[0], n[1], archOutline(w, h), 0.08, 0.05));
  }
  return s;
}

// OpenStreetMap parts in the model frame.
/** Main block (0-25 m): nave, aisles and galleries. */
const MAIN: readonly XZ[] = [
  [37.3, -39.0],
  [38.0, 38.3],
  [-35.9, 38.8],
  [-37.1, 19.0],
  [-36.6, -38.5],
];
/** Inner narthex (0-25 m). */
const NARTHEX = rect(-36.6, 37.6, -50.0, -38.6);
/** Outer narthex (0-9 m) and its six buttress walls (0-12 m). */
const EXONARTHEX = rect(-29.6, 35.3, -57.6, -49.7);
const EXO_BUTTRESSES: readonly number[] = [-23.4, -9.5, -2.5, 4.8, 12.1, 26.9];
/** Dome base square (24-41 m). */
const SQUARE = rect(-22.5, 22.7, -20.2, 19.4);
/** The four great buttresses (to 36 m) north and south of the square. */
const BUTTRESSES: readonly (readonly XZ[])[] = [rect(22.7, 37.5, 11.2, 18.3), rect(22.7, 37.4, -19.1, -11.8), rect(-36.0, -22.5, 11.2, 18.3), rect(-36.2, -22.5, -18.9, -11.7)];
/** The low Ottoman annexes and the whole precinct building (OpenStreetMap, 5 m). */
const COMPLEX: readonly XZ[] = [
  [38.3, 32.2], [41.9, 32.0], [42.1, 48.6], [43.7, 48.6], [43.8, 56.1], [36.4, 55.6], [36.1, 63.3], [14.9, 62.1], [15.3, 52.1], [-38.6, 50.3],
  [-38.8, 46.7], [-61.0, 45.6], [-60.5, 30.1], [-47.2, 30.6], [-47.3, 26.3], [-37.2, 26.2], [-37.1, 19.0], [-47.2, 19.2], [-47.7, 9.3], [-37.0, 9.3],
  [-36.5, 1.9], [-48.2, 2.1], [-48.2, -6.1], [-36.4, -6.2], [-36.5, -8.8], [-54.8, -8.7], [-54.6, -17.5], [-62.3, -17.8], [-62.5, -34.4], [-74.5, -34.7],
  [-74.1, -41.4], [-52.7, -40.9], [-52.7, -47.4], [-55.0, -47.5], [-54.6, -58.5], [-43.9, -58.5], [-43.7, -68.9], [-30.7, -68.8], [-30.9, -71.4], [-21.4, -71.7],
  [-21.7, -57.5], [-11.0, -57.5], [-11.1, -61.7], [-7.8, -61.7], [-8.1, -57.2], [-3.8, -57.3], [-3.6, -61.8], [-1.3, -61.7], [-1.2, -57.4], [3.6, -57.4],
  [3.5, -61.6], [5.8, -61.5], [6.3, -57.5], [10.8, -57.2], [11.0, -61.7], [13.3, -61.5], [13.4, -57.3], [25.7, -57.3], [25.6, -70.7], [40.9, -71.1],
  [40.9, -64.6], [35.4, -64.7], [35.2, -57.6], [42.7, -57.7], [42.9, -50.8], [54.3, -50.7], [54.3, -28.6], [37.7, -28.5], [37.7, -21.9], [50.0, -22.0],
  [49.3, -7.5], [37.7, -8.0], [38.0, -4.3], [47.3, -4.0], [47.3, 0.9], [57.3, 1.3], [54.9, 20.7], [37.8, 20.1],
];
/** Apse (0-31 m). */
const APSE: readonly XZ[] = [
  [3.3, 44.4],
  [-2.6, 44.5],
  [-6.6, 40.0],
  [-6.4, 34.6],
  [-2.7, 30.5],
  [3.2, 30.4],
  [7.2, 34.8],
  [7.0, 40.3],
];

/** Floor level is below the ground on the east (the site rises 11 m from the north-west to the north-east). */
const FOOT = -9;

const DOME = { r: 16.35, spring: 44.6, crown: 55.6, drumR: 16.8, drumTop: 44.8 };

function building(m: Soups, shapes: CollisionShape[]): void {
  // Main block, narthex, roofs.
  put(m, 'plaster', extrude(MAIN, FOOT, 24.4));
  put(m, 'trim', extrude(offsetRing(MAIN, 0.25), 24.0, 24.6));
  put(m, 'lead', extrude(offsetRing(MAIN, -0.4), 24.6, 25.0));
  put(m, 'plaster', extrude(NARTHEX, FOOT, 22.4));
  put(m, 'trim', extrude(offsetRing(NARTHEX, 0.25), 22.0, 22.6));
  put(m, 'lead', extrude(offsetRing(NARTHEX, -0.3), 22.6, 24.0, [], 0.97));
  put(m, 'plaster', extrude(EXONARTHEX, FOOT, 8.6));
  put(m, 'lead', extrude(offsetRing(EXONARTHEX, 0.2), 8.6, 9.2));
  for (const x of EXO_BUTTRESSES) {
    const b = rect(x - 1.25, x + 1.25, -61.7, -49.7);
    put(m, 'plaster', extrude(b, FOOT, 11.2));
    put(m, 'plaster', extrude(b, 11.2, 12.0, [], 0.6));
    shapes.push({ kind: 'prism', outline: b, bottom: FOOT, top: 12.0 });
  }
  put(m, 'window', windows(MAIN, 4.2, [
    [6, 1.6, 3.2],
    [15, 1.8, 3.6],
  ]));
  put(m, 'window', windows(EXONARTHEX, 3.5, [[2.5, 1.4, 3.6]]));
  // The nave roof between the semi-domes.
  put(m, 'lead', extrude(rect(-22.3, 22.5, -38.7, 38.4), 24.5, 31.0, [], 0.92, [0.1, -0.1]));
  // The four great buttresses.
  for (const b of BUTTRESSES) {
    put(m, 'plaster', extrude(b, 20, 35.4));
    put(m, 'lead', extrude(offsetRing(b, 0.2), 35.4, 36.0, [], 0.9));
    shapes.push({ kind: 'prism', outline: b, bottom: FOOT, top: 36.0 });
  }
  // The dome base square with the tympanum windows on the north and south faces.
  put(m, 'plaster', extrude(SQUARE, 24, 40.4));
  put(m, 'trim', extrude(offsetRing(SQUARE, 0.3), 40.0, 40.6));
  put(m, 'lead', extrude(offsetRing(SQUARE, -0.3), 40.6, 41.0));
  for (const x of [22.7, -22.5]) {
    const nx = x > 0 ? 1 : -1;
    for (let k = 0; k < 7; k++) {
      const z = -15 + k * 5;
      put(m, 'window', wallSlab([x, z], 27, nx, 0, archOutline(2.2, 4.2), 0.08, 0.05));
      put(m, 'window', wallSlab([x, z], 33, nx, 0, archOutline(2.0, 3.8), 0.08, 0.05));
    }
  }
  // The semi-domes east and west with the windows of their bases, and the four exedrae.
  for (const [cz, facing] of [
    [19.4, 0],
    [-20.2, 180],
  ] as const) {
    put(m, 'plaster', halfDrum(0, cz, 16.3, 28, 31.4, facing));
    put(m, 'lead', halfDome(0, cz, 16.5, 31.2, 7.8, facing, 6, 16));
    for (let k = 0; k < 5; k++) {
      const deg = facing - 60 + k * 30;
      const [x, z] = around(0, cz, 16.3, deg);
      const [nx, nz] = around(0, 0, 1, deg);
      put(m, 'window', wallSlab([x, z], 28.6, nx, nz, archOutline(1.6, 2.4), 0.08, 0.05));
    }
    shapes.push({ kind: 'prism', outline: halfDisc(0, cz, 16.5, facing), bottom: 24, top: 39, topScale: 0.35, taperCentre: [0, cz] });
  }
  for (const [x, z, cz] of [
    [-15.0, 26.5, 19.4],
    [13.2, 26.5, 19.4],
    [14.0, -25.0, -20.2],
    [-14.6, -25.1, -20.2],
  ] as const) {
    const facing = (Math.atan2(-x, z - cz) * 180) / Math.PI;
    put(m, 'lead', halfDome(x, z, 6.4, 25.0, 5.0, facing, 4, 8));
  }
  // The apse and its half-dome.
  put(m, 'plaster', extrude(APSE, FOOT, 26.6));
  put(m, 'trim', extrude(offsetRing(APSE, 0.2), 26.2, 26.8));
  put(m, 'lead', halfDome(0.3, 37.4, 6.6, 26.8, 4.2, 0, 4, 8));
  put(m, 'window', windows(APSE, 2.8, [
    [10, 1.3, 3.0],
    [18, 1.3, 3.0],
  ]));
  shapes.push({ kind: 'prism', outline: APSE, bottom: FOOT, top: 31 });
  // Two small domed turrets over the west end.
  for (const x of [-10.4, 10.2]) {
    put(m, 'plaster', ngonPrism(x, -35.3, 1.9, 12, 24, 31.6));
    mergeInto(m, paintedRevolve(x, -35.3, domeProfile(31.6, 2.0, 2.2, 4), 12, plain('lead')));
    shapes.push({ kind: 'cylinder', base: [x, 24, -35.3], radius: 2.0, height: 9.8 });
  }
  shapes.push({ kind: 'prism', outline: [...MAIN], bottom: FOOT, top: 25 });
  shapes.push({ kind: 'prism', outline: NARTHEX, bottom: FOOT, top: 24 });
  shapes.push({ kind: 'prism', outline: EXONARTHEX, bottom: FOOT, top: 9.2 });
  shapes.push({ kind: 'prism', outline: rect(-22.3, 22.5, -38.7, 38.4), bottom: 25, top: 31 });
  shapes.push({ kind: 'prism', outline: SQUARE, bottom: 24, top: 41 });
}

function halfDisc(cx: number, cz: number, r: number, facingDeg: number): [number, number][] {
  return Array.from({ length: 9 }, (_, k) => around(cx, cz, r, facingDeg - 90 + k * 22.5));
}

/** The ring of 40 windows and 40 buttresses round the foot of the dome. */
function drum(m: Soups, shapes: CollisionShape[]): void {
  put(m, 'plaster', ngonPrism(0, 0, DOME.drumR, 40, 40.6, DOME.drumTop, 4.5));
  for (let k = 0; k < 40; k++) {
    const deg = k * 9;
    const [x, z] = around(0, 0, DOME.drumR - 0.1, deg);
    const [nx, nz] = around(0, 0, 1, deg);
    put(m, 'plaster', wallSlab([x, z], 40.6, nx, nz, rect(-0.6, 0.6, 0, 4.4), 1.4, 0));
    const [wx, wz] = around(0, 0, DOME.drumR * Math.cos(Math.PI / 40) - 0.02, deg + 4.5);
    const [wnx, wnz] = around(0, 0, 1, deg + 4.5);
    put(m, 'window', wallSlab([wx, wz], 41.2, wnx, wnz, archOutline(1.3, 2.6), 0.06, 0.04));
  }
  shapes.push({ kind: 'cylinder', base: [0, 40.6, 0], radius: DOME.drumR + 1.2, height: DOME.drumTop - 40.6 });
}

function dome(m: Soups, shapes: CollisionShape[]): void {
  mergeInto(m, paintedRevolve(0, 0, domeProfile(DOME.spring, DOME.r, DOME.crown - DOME.spring, 9), 48, plain('lead')));
  shapes.push({ kind: 'frustum', base: [0, DOME.spring, 0], height: 6.5, radiusBottom: DOME.r, radiusTop: 12.5 });
  shapes.push({ kind: 'frustum', base: [0, DOME.spring + 6.5, 0], height: DOME.crown - DOME.spring - 6.5, radiusBottom: 12.5, radiusTop: 4 });
}

/** The gilded finial with its crescent on the crown of the dome. */
function alem(m: Soups, x: number, y: number, z: number, h: number): void {
  put(m, 'gold', ngonPrism(x, z, h * 0.04, 6, y, y + h * 0.7));
  mergeInto(m, paintedRevolve(x, z, onionProfile(y + h * 0.15, 0.01, h * 0.11, h * 0.25), 8, plain('gold')));
  const crescent: [number, number][] = [];
  for (let k = 0; k <= 8; k++) {
    const a = Math.PI * 0.15 + (k / 8) * Math.PI * 1.7;
    crescent.push([Math.sin(a) * h * 0.16, h * 0.82 + Math.cos(a) * h * 0.16]);
  }
  for (let k = 8; k >= 0; k--) {
    const a = Math.PI * 0.3 + (k / 8) * Math.PI * 1.4;
    crescent.push([Math.sin(a) * h * 0.11, h * 0.86 + Math.cos(a) * h * 0.11]);
  }
  put(m, 'gold', wallSlab([x, z], y, 1, 0, crescent, 0.05, 0.05));
}

interface MinaretSpec {
  name: string;
  at: XZ;
  mat: Mat;
  /** Square base side and top. */
  base: [number, number];
  shaft: number;
  balconies: readonly number[];
  shaftTop: number;
  capTop: number;
  top: number;
}

const MINARETS: readonly MinaretSpec[] = [
  { name: 'minaret-sw', at: [-32.9, -53.4], mat: 'stone', base: [7.4, 12], shaft: 2.4, balconies: [37, 49.5], shaftTop: 52.5, capTop: 61.4, top: 63 },
  { name: 'minaret-nw', at: [39.2, -53.7], mat: 'stone', base: [7.4, 12], shaft: 2.4, balconies: [37, 49.5], shaftTop: 52.5, capTop: 61.4, top: 63 },
  { name: 'minaret-ne', at: [39.6, 52.7], mat: 'stone', base: [5.0, 9], shaft: 1.7, balconies: [45], shaftTop: 48.5, capTop: 56.6, top: 58 },
  { name: 'minaret-se', at: [-32.8, 43.3], mat: 'brick', base: [6.0, 21], shaft: 2.0, balconies: [44], shaftTop: 47.5, capTop: 55.0, top: 56.4 },
];

function minaret(spec: MinaretSpec, m: Soups, shapes: CollisionShape[]): void {
  const [x, z] = spec.at;
  const [side, baseTop] = spec.base;
  const r = spec.shaft;
  put(m, spec.mat, ngonPrism(x, z, (side / 2) * Math.SQRT2, 4, FOOT, baseTop, 45));
  put(m, spec.mat, ngonPrism(x, z, (side / 2) * Math.SQRT2, 4, baseTop, baseTop + 2.0, 45, (r * 1.15) / ((side / 2) * Math.SQRT2)));
  put(m, spec.mat, ngonPrism(x, z, r, 16, baseTop + 2.0, spec.shaftTop));
  for (const y of spec.balconies) {
    // The serefe: a corbelled ring and its parapet.
    put(m, spec.mat, ngonPrism(x, z, r + 1.3, 16, y - 0.4, y, 0, (r + 0.1) / (r + 1.3)).flip().orientOutward());
    put(m, spec.mat, ngonPrism(x, z, r + 1.3, 16, y, y + 1.1));
    put(m, 'window', ngonPrism(x, z, r + 1.32, 16, y + 0.95, y + 1.0));
  }
  put(m, 'lead', ngonPrism(x, z, r + 0.15, 16, spec.shaftTop, spec.capTop, 0, 0.02));
  alem(m, x, spec.capTop - 0.2, z, spec.top - spec.capTop + 0.2);
  shapes.push({ kind: 'prism', outline: ngon(x, z, (side / 2) * Math.SQRT2, 4, 45), bottom: FOOT, top: baseTop });
  shapes.push({ kind: 'cylinder', base: [x, baseTop, z], radius: r + 0.4, height: spec.shaftTop - baseTop });
  for (const y of spec.balconies) shapes.push({ kind: 'cylinder', base: [x, y - 0.4, z], radius: r + 1.3, height: 1.5 });
  shapes.push({ kind: 'frustum', base: [x, spec.shaftTop, z], height: spec.top - spec.shaftTop, radiusBottom: r + 0.15, radiusTop: 0.1 });
}

function generate(): { model: Model; shapes: CollisionShape[] } {
  const model = new Model('hagia-sophia', PALETTE);
  const shapes: CollisionShape[] = [];
  const main: Soups = new Map();
  building(main, shapes);
  alem(main, 0, DOME.crown - 0.15, 0, 3.2);
  model.add(model.node('mosque', [0, 0, 0]), main, 35);
  const ring: Soups = new Map();
  drum(ring, shapes);
  model.add(model.node('drum', [0, 40.6, 0]), ring, 35);
  const shell: Soups = new Map();
  dome(shell, shapes);
  model.add(model.node('dome', [0, DOME.spring, 0]), shell, 60);
  const annex: Soups = new Map();
  put(annex, 'plaster', extrude(COMPLEX, FOOT, 5.0));
  put(annex, 'lead', extrude(offsetRing(COMPLEX, -0.2), 5.0, 5.4));
  shapes.push({ kind: 'prism', outline: rect(-62.5, -36.4, -34.4, -8.7), bottom: FOOT, top: 5.4 });
  shapes.push({ kind: 'prism', outline: rect(-61.0, -37.0, 26.2, 45.6), bottom: FOOT, top: 5.4 });
  shapes.push({ kind: 'prism', outline: rect(37.7, 54.3, -50.7, -22.0), bottom: FOOT, top: 5.4 });
  shapes.push({ kind: 'prism', outline: rect(38.0, 54.9, -4.3, 20.1), bottom: FOOT, top: 5.4 });
  model.add(model.node('annexes', [0, 0, 0]), annex, 35);
  for (const spec of MINARETS) {
    const m: Soups = new Map();
    minaret(spec, m, shapes);
    model.add(model.node(spec.name, [spec.at[0], 0, spec.at[1]]), m, 35);
  }
  return { model, shapes };
}

let generated: { model: Model; shapes: CollisionShape[] } | null = null;
function once(): { model: Model; shapes: CollisionShape[] } {
  generated ??= generate();
  return generated;
}

const dimensions: PublishedDimension[] = [
  { what: 'crown of the dome above the floor (55.6 m)', valueM: 55.6, toleranceM: 0.3, measure: { kind: 'max', axis: 'y', node: 'dome' }, source: WIKI },
  {
    what: 'diameter of the dome at its springing (pendentive diameter 32.7-33.5 m; OpenStreetMap dome 32.7 m)',
    valueM: 32.7,
    toleranceM: 0.5,
    measure: { kind: 'extent', axis: 'z', node: 'dome' },
    source: WIKI,
  },
  { what: 'width of the building (73 m; the OpenStreetMap walls give 75 m, the model adds the cornice)', valueM: 73, toleranceM: 3.2, measure: { kind: 'extent', axis: 'x', node: 'mosque' }, source: WIKI },
  {
    what: 'western minarets, "more than 200 feet (60 m)" (Kleiner via Live Science): 61-64 m accepted',
    valueM: 62.5,
    toleranceM: 1.5,
    measure: { kind: 'max', axis: 'y', node: 'minaret-sw' },
    source: LIVESCIENCE,
  },
];

const definition: LandmarkDefinition = {
  id: 'hagia-sophia',
  anchor: { latDeg: 41.0085246, lonDeg: 28.9800496 },
  anchorNote: 'Centre of the dome (OpenStreetMap dome part), 12.6 m west and 8.4 m south of the list coordinate, which lies on the dome.',
  headingDeg: 123.3,
  headingNote: 'Long axis of the building toward the apse: the OpenStreetMap walls of the main block and the dome base square run at 123.3 degrees.',
  build: () => once().model,
  get collision() {
    return once().shapes;
  },
  exclusion: [{ kind: 'polygon', points: offsetRing(COMPLEX, 1.0) }, ...MINARETS.map((s) => ({ kind: 'circle' as const, centre: s.at, radiusM: 5 }))],
  placement: {
    samples: Array.from({ length: 12 }, (_, k) => around(0, 0, 62, k * 30)),
    rule: 'median',
    baseY: 0,
    parts: [],
  },
  sources: [
    { label: 'Hagia Sophia (Wikipedia): 82 x 73 m, height 55 m, interior height 55.6 m, pendentive diameter 32.7-33.5 m', url: WIKI },
    { label: 'Live Science: the four minarets, more than 200 feet (60 m) tall (Kleiner)', url: LIVESCIENCE },
    { label: 'OpenStreetMap (via OpenFreeMap tiles): building parts of the dome, semi-domes, buttresses, narthex, minarets', url: OSM },
  ],
  dimensions,
};

export default definition;
