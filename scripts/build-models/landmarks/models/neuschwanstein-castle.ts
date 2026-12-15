/**
 * Neuschwanstein Castle, Schwangau (1869-1886), on its crag above the Pöllat gorge: the gatehouse
 * of red brick with its corner turrets on the lower court, the Rectangular Tower, the Knights'
 * House and the gallery on the north side and the Bower on the south side of the upper court,
 * and the Palas with its steep slate roofs, the two stair towers (the northern one 65 m) and the
 * turrets of its east gable.
 *
 * Plan from the OpenStreetMap building parts; heights from the published 65 m stair tower and
 * 45 m Rectangular Tower (both on the upper court level), the rest from the OpenStreetMap parts.
 * The elevation data rounds the crag into a smooth hill: the upper court is levelled at 950.0 m
 * (the data under the Palas reads 949-952 m) and the lower court at 941.0 m (the data 936-944 m),
 * and the Palas and the Knights' House stand on a rock foundation that falls away to the gorge
 * where the data is too low.
 *
 * Model frame: origin at the list coordinate on the upper court level, +Z along the castle from
 * the gatehouse to the Palas (true bearing 246.6 degrees, the walls of the Palas), +X to the
 * south-south-east (away from the gorge).
 */
import { Model } from '../../lib/model';
import { extrude } from '../../lib/primitives';
import { Soup } from '../../lib/soup';
import type { V3 } from '../../lib/vec';
import { addTo, along, archOutline, convexHull, ngon, ngonPrism, offsetRing, wallSlab, type XZ } from '../domes';
import type { CollisionShape, LandmarkDefinition, LandmarkTerrainZone, PublishedDimension } from '../types';

const PALETTE = {
  limestone: { color: '#eee9de', metallic: 0, roughness: 0.75 },
  trim: { color: '#d8d0bf', metallic: 0, roughness: 0.8 },
  slate: { color: '#55687a', metallic: 0.15, roughness: 0.55 },
  brick: { color: '#c27a62', metallic: 0, roughness: 0.85 },
  window: { color: '#2d3036', metallic: 0.1, roughness: 0.5 },
  rock: { color: '#8f8a7e', metallic: 0, roughness: 0.95 },
  gold: { color: '#d4a640', metallic: 0.7, roughness: 0.35 },
};
type Mat = keyof typeof PALETTE;
type Soups = Map<string, Soup>;

const WIKI_EN = 'https://en.wikipedia.org/wiki/Neuschwanstein_Castle';
const WIKI_DE = 'https://de.wikipedia.org/wiki/Schloss_Neuschwanstein';
const OSM = 'https://www.openstreetmap.org/#map=18/47.55760/10.74980';

/** Level of the upper court (model y = 0) and of the lower court, metres above sea level. */
const UPPER_MSL = 950.0;
const LOWER_MSL = 941.0;
const LOWER = LOWER_MSL - UPPER_MSL;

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

/** Gabled roof over a rectangle, ridge along z (or x), eaves at y0, ridge at y1, with gable walls. */
function gableRoof(x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, alongZ = true): { roof: Soup; gables: Soup } {
  const roof = new Soup();
  const gables = new Soup();
  if (alongZ) {
    const xm = (x0 + x1) / 2;
    const a: V3 = [x0, y0, z0];
    const b: V3 = [x1, y0, z0];
    const c: V3 = [x1, y0, z1];
    const d: V3 = [x0, y0, z1];
    const r0: V3 = [xm, y1, z0];
    const r1: V3 = [xm, y1, z1];
    roof.quad(a, d, r1, r0).quad(c, b, r0, r1);
    gables.tri(a, r0, b).tri(c, r1, d);
  } else {
    const zm = (z0 + z1) / 2;
    const a: V3 = [x0, y0, z0];
    const b: V3 = [x1, y0, z0];
    const c: V3 = [x1, y0, z1];
    const d: V3 = [x0, y0, z1];
    const r0: V3 = [x0, y1, zm];
    const r1: V3 = [x1, y1, zm];
    roof.quad(b, a, r0, r1).quad(d, c, r1, r0);
    gables.tri(a, d, r0).tri(c, b, r1);
  }
  const centre: V3 = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2];
  const out = (s: Soup): Soup => {
    // Each face away from the centre.
    const fixed = new Soup();
    const d = s.data;
    for (let t = 0; t < d.length; t += 9) {
      const p: V3[] = [
        [d[t], d[t + 1], d[t + 2]],
        [d[t + 3], d[t + 4], d[t + 5]],
        [d[t + 6], d[t + 7], d[t + 8]],
      ];
      const u = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]];
      const v = [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]];
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const m = [(p[0][0] + p[1][0] + p[2][0]) / 3 - centre[0], (p[0][1] + p[1][1] + p[2][1]) / 3 - centre[1], (p[0][2] + p[1][2] + p[2][2]) / 3 - centre[2]];
      if (n[0] * m[0] + n[1] * m[1] + n[2] * m[2] >= 0) fixed.tri(p[0], p[1], p[2]);
      else fixed.tri(p[0], p[2], p[1]);
    }
    return fixed;
  };
  return { roof: out(roof), gables: out(gables) };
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

/** Rows of arched windows round an outline at the given storey heights. */
function windows(outline: readonly XZ[], step: number, ys: readonly number[], w = 1.3, h = 2.6): Soup {
  const s = new Soup();
  for (const { p, d } of along([...outline, outline[0]], step, step / 2)) {
    let n: XZ = [d[1], -d[0]];
    if (inside(outline, [p[0] + n[0] * 0.3, p[1] + n[1] * 0.3])) n = [-n[0], -n[1]];
    for (const y of ys) s.append(wallSlab(p, y, n[0], n[1], archOutline(w, h), 0.08, 0.05));
  }
  return s;
}

/** Battlements round an outline (merlons on the wall top at y). */
function battlements(outline: readonly XZ[], y: number, step = 1.6): Soup {
  const s = new Soup();
  for (const { p, d } of along([...outline, outline[0]], step, step / 2)) {
    let n: XZ = [d[1], -d[0]];
    if (inside(outline, [p[0] + n[0] * 0.3, p[1] + n[1] * 0.3])) n = [-n[0], -n[1]];
    s.append(wallSlab([p[0] - n[0] * 0.5, p[1] - n[1] * 0.5], y, n[0], n[1], rect(-0.45, 0.45, 0, 1.1), 0.5));
  }
  return s;
}

/** Round (polygonal) turret with a conical slate cap and a gilded finial. */
function turret(m: Soups, shapes: CollisionShape[], x: number, z: number, r: number, y0: number, y1: number, capTop: number, mat: Mat = 'limestone', sides = 12): void {
  put(m, mat, ngonPrism(x, z, r, sides, y0, y1));
  put(m, 'trim', ngonPrism(x, z, r + 0.25, sides, y1 - 0.5, y1));
  put(m, 'slate', ngonPrism(x, z, r + 0.35, sides, y1, capTop - 0.8, 0, 0.04));
  put(m, 'gold', ngonPrism(x, z, 0.09, 6, capTop - 1.0, capTop));
  shapes.push({ kind: 'cylinder', base: [x, y0, z], radius: r, height: y1 - y0 });
  shapes.push({ kind: 'frustum', base: [x, y1, z], height: capTop - y1, radiusBottom: r + 0.35, radiusTop: 0.1 });
}

/** A walled block with windows, an optional gabled roof and the matching collision. */
function block(m: Soups, shapes: CollisionShape[], outline: readonly XZ[], y0: number, eaves: number, wins: readonly number[], mat: Mat = 'limestone'): void {
  put(m, mat, extrude(outline, y0, eaves));
  put(m, 'trim', extrude(offsetRing(outline, 0.25), eaves - 0.5, eaves));
  if (wins.length > 0) put(m, 'window', windows(outline, 3.2, wins));
  shapes.push({ kind: 'prism', outline: convexHull(outline), bottom: y0, top: eaves });
}

function roofed(m: Soups, shapes: CollisionShape[], x0: number, x1: number, z0: number, z1: number, eaves: number, ridge: number, alongZ = true): void {
  const { roof, gables } = gableRoof(x0 - 0.4, x1 + 0.4, z0 - 0.2, z1 + 0.2, eaves, ridge, alongZ);
  put(m, 'slate', roof);
  put(m, 'limestone', gables);
  const xm = (x0 + x1) / 2;
  const zm = (z0 + z1) / 2;
  shapes.push({
    kind: 'prism',
    outline: rect(x0 - 0.4, x1 + 0.4, z0 - 0.2, z1 + 0.2),
    bottom: eaves,
    top: ridge,
    topScale: 0.05,
    taperCentre: alongZ ? [xm, zm] : [xm, zm],
  });
}

// ---------------------------------------------------------------------------------------------

function gatehouse(m: Soups, shapes: CollisionShape[]): void {
  const g = LOWER;
  const base = g - 12;
  // Side wings with battlements, the central gate tower, its raised middle.
  for (const wing of [rect(-16.2, -2.1, -40.8, -34.3), rect(5.3, 19.4, -40.6, -34.3)]) {
    block(m, shapes, wing, base, g + 12, [g + 3, g + 7.5], 'brick');
    put(m, 'brick', battlements(wing, g + 12));
  }
  const tower = rect(-5.5, 8.7, -41.1, -33.4);
  block(m, shapes, tower, base, g + 18, [g + 9, g + 13.5], 'brick');
  put(m, 'brick', battlements(tower, g + 18));
  const top = rect(-2.3, 5.6, -41.1, -33.5);
  put(m, 'brick', extrude(top, g + 18, g + 22));
  put(m, 'brick', battlements(top, g + 22, 1.3));
  shapes.push({ kind: 'prism', outline: top, bottom: g + 18, top: g + 23.1 });
  // The gate passage and the light stone gate frame on the approach side.
  put(m, 'trim', wallSlab([1.6, -41.1], g, 0, -1, rect(-3.8, 3.8, 0, 7.8), 0.25, 0.05));
  put(m, 'window', wallSlab([1.6, -41.36], g, 0, -1, archOutline(4.0, 6.0), 0.06, 0.02));
  // The two corner turrets in light stone.
  turret(m, shapes, -16.0, -40.8, 2.2, base, g + 17, g + 23, 'trim', 10);
  turret(m, shapes, 19.8, -41.2, 2.3, base, g + 17, g + 23, 'trim', 10);
  // The curtain wall along the south side of the lower court.
  const wall = rect(-16.2, -12.5, -34.4, -16.4);
  block(m, shapes, wall, base, g + 12, []);
  put(m, 'limestone', battlements(wall, g + 12));
}

function rectangularTower(m: Soups, shapes: CollisionShape[]): void {
  const shaft = rect(-17.4, -7.7, -16.5, -7.5);
  block(m, shapes, shaft, LOWER - 12, 28, [6, 12, 18, 23]);
  // The corbelled upper storey, the octagonal and the crowned twelve-sided top (45 m).
  put(m, 'limestone', extrude(offsetRing(shaft, 0.6), 27.4, 33));
  put(m, 'trim', extrude(offsetRing(shaft, 0.8), 32.4, 33));
  put(m, 'window', windows(offsetRing(shaft, 0.6), 2.6, [29.2], 1.0, 2.2));
  put(m, 'limestone', ngonPrism(-12.6, -11.9, 3.5, 8, 33, 38.5, 22.5));
  put(m, 'limestone', ngonPrism(-12.4, -11.9, 4.7, 12, 38, 43.9));
  put(m, 'limestone', battlements(ngon(-12.4, -11.9, 4.7, 12), 43.9, 1.5));
  put(m, 'window', windows(ngon(-12.4, -11.9, 4.7, 12), 2.4, [39.8], 0.9, 2.0));
  shapes.push({ kind: 'prism', outline: offsetRing(shaft, 0.8), bottom: 27.4, top: 33 });
  shapes.push({ kind: 'cylinder', base: [-12.4, 33, -11.9], radius: 4.7, height: 12 });
}

function upperCourt(m: Soups, shapes: CollisionShape[]): void {
  // Court paving: the levelled rock top between the buildings.
  const court = rect(-13, 8.5, -7.5, 37.3);
  put(m, 'rock', extrude(court, -14, -0.2));
  put(m, 'trim', extrude(offsetRing(court, -0.3), -0.2, 0));
  shapes.push({ kind: 'prism', outline: court, bottom: -14, top: 0 });
  // Gallery along the north side.
  const gallery = rect(-13, -9, -7.4, 39.6);
  block(m, shapes, gallery, -18, 9.5, [2.5, 6.5]);
  put(m, 'limestone', battlements(gallery, 9.5, 1.8));
  // Knights' House with its turret.
  const knights = rect(-22, -13, 7.9, 34.5);
  block(m, shapes, knights, -24, 17, [3, 8, 13]);
  roofed(m, shapes, -22, -13, 7.9, 34.5, 17, 24);
  turret(m, shapes, -19.0, 13.2, 2.3, 12, 28, 35);
  // The Bower on the south side.
  const bower: XZ[] = [
    [9.8, 13.0],
    [14.5, 13.3],
    [14.4, 11.5],
    [19.6, 11.6],
    [19.4, 21.1],
    [20.9, 20.9],
    [21.9, 22.6],
    [22.2, 25.0],
    [20.6, 26.5],
    [17.2, 26.3],
    [17.2, 32.5],
    [14.5, 32.6],
    [14.6, 35.3],
    [9.9, 35.1],
  ];
  block(m, shapes, bower, -16, 12, [3, 7.5]);
  roofed(m, shapes, 9.8, 19.5, 11.5, 35.3, 12, 18);
  turret(m, shapes, 20.7, 23.8, 2.4, 0, 13.5, 19);
  turret(m, shapes, 17.1, 35.3, 2.6, -10, 16, 22);
  const link = rect(6.0, 9.9, 42.1, 52.6);
  block(m, shapes, link, -20, 15, [4, 9.5]);
}

function palas(m: Soups, shapes: CollisionShape[]): void {
  // The wider west part.
  const west: XZ[] = [
    [-12.1, 70.8],
    [9.9, 70.7],
    [14.0, 90.5],
    [8.6, 91.7],
    [8.9, 93.1],
    [-1.8, 95.5],
    [-2.0, 94.1],
    [-7.4, 95.3],
  ];
  block(m, shapes, west, -34, 34, [3, 9, 15, 21, 27]);
  roofed(m, shapes, -10, 11, 70.7, 94.0, 34, 46, false);
  // Bays on the north side.
  const bay = rect(-15.3, -9.1, 48.3, 52.8);
  block(m, shapes, bay, -30, 32, [9, 15, 21, 27]);
  roofed(m, shapes, -15.3, -9.1, 48.3, 52.8, 32, 38, false);
  const bay2 = rect(-13, -9.1, 39.3, 48.5);
  block(m, shapes, bay2, -28, 24, [9, 15, 21]);
  // Balcony of the west front.
  put(m, 'trim', extrude(rect(-1.8, 8.8, 93.1, 96.4), 15, 15.6));
  // Pinnacle turrets flanking the east gable.
  turret(m, shapes, -9.1, 37.5, 1.1, 25, 37, 40.5, 'limestone', 8);
  turret(m, shapes, 5.7, 37.3, 1.1, 25, 37, 40.5, 'limestone', 8);
  // The southern stair tower (52 m).
  turret(m, shapes, 8.5, 68.1, 3.0, -20, 44, 52, 'limestone', 8);
  put(m, 'window', windows(ngon(8.5, 68.1, 3.0, 8, 22.5), 2.3, [36, 40], 0.8, 1.8));
}

/** East part of the Palas (the Hall of the Singers on the fourth floor). */
function palasEast(m: Soups, shapes: CollisionShape[]): void {
  const east = rect(-9.1, 5.9, 37.3, 70.8);
  block(m, shapes, east, -28, 33, [3, 9, 15, 21, 27]);
  roofed(m, shapes, -9.1, 5.9, 37.3, 70.8, 33, 44.5);
}

function northTower(m: Soups, shapes: CollisionShape[]): void {
  // The northern stair tower: octagonal shaft, gallery, slate spire, finial at 65 m.
  put(m, 'limestone', ngonPrism(-13.0, 75.0, 4.3, 8, -34, 45, 22.5));
  put(m, 'window', windows(ngon(-13.0, 75.0, 4.3, 8, 22.5), 3.3, [36, 40.5], 0.9, 2.0));
  put(m, 'trim', ngonPrism(-13.0, 75.0, 4.6, 8, 44.4, 45.0, 22.5));
  put(m, 'limestone', battlements(ngon(-13.0, 75.0, 4.6, 8, 22.5), 45.0, 1.5));
  put(m, 'limestone', ngonPrism(-13.1, 75.0, 3.1, 8, 45, 48, 22.5));
  put(m, 'slate', ngonPrism(-13.1, 75.0, 3.4, 8, 48, 63.6, 22.5, 0.02));
  put(m, 'gold', ngonPrism(-13.1, 75.0, 0.1, 6, 63.0, 65.0));
  shapes.push({ kind: 'cylinder', base: [-13.0, -34, 75.0], radius: 4.4, height: 80 - 1 });
  shapes.push({ kind: 'frustum', base: [-13.1, 45, 75.0], height: 20, radiusBottom: 3.4, radiusTop: 0.1 });
}

/** The crag: a rock foundation under the upper castle, falling away where the elevation data is too low. */
function crag(m: Soups, shapes: CollisionShape[]): void {
  const foot = rect(-30, 26, 2, 104);
  put(m, 'rock', extrude(foot, -46, -6, [], 0.72, [-2, 55]));
  shapes.push({ kind: 'prism', outline: foot, bottom: -46, top: -6, topScale: 0.72, taperCentre: [-2, 55] });
}

function generate(): { model: Model; shapes: CollisionShape[] } {
  const model = new Model('neuschwanstein-castle', PALETTE);
  const shapes: CollisionShape[] = [];
  const build = (name: string, pivot: V3, fn: (m: Soups, s: CollisionShape[]) => void): void => {
    const m: Soups = new Map();
    fn(m, shapes);
    model.add(model.node(name, pivot), m, 40);
  };
  build('crag', [0, -6, 55], crag);
  build('gatehouse', [1.6, LOWER, -37], gatehouse);
  build('rectangular-tower', [-12.5, 0, -12], rectangularTower);
  build('upper-court', [0, 0, 15], upperCourt);
  build('palas-east', [-1.6, 0, 54], palasEast);
  build('palas', [-2, 0, 66], palas);
  build('north-tower', [-13, 0, 75], northTower);
  return { model, shapes };
}

let generated: { model: Model; shapes: CollisionShape[] } | null = null;
function once(): { model: Model; shapes: CollisionShape[] } {
  generated ??= generate();
  return generated;
}

const terrain: LandmarkTerrainZone[] = [
  { shape: { kind: 'polygon', points: rect(-15, 10, -6, 38) }, mode: 'flatten', heightMslM: UPPER_MSL, blendM: 10 },
  { shape: { kind: 'polygon', points: rect(-16, 20, -33, -8) }, mode: 'flatten', heightMslM: LOWER_MSL, blendM: 10 },
];

const dimensions: PublishedDimension[] = [
  { what: 'northern stair tower of the Palas, 65 m', valueM: 65, toleranceM: 0.3, measure: { kind: 'max', axis: 'y', node: 'north-tower' }, source: WIKI_EN },
  { what: 'Rectangular Tower on the upper court level, 45 m', valueM: 45, toleranceM: 0.3, measure: { kind: 'max', axis: 'y', node: 'rectangular-tower' }, source: WIKI_EN },
  { what: 'length of the castle on its ridge, "about 150 m" (the OpenStreetMap buildings span 139 m)', valueM: 150, toleranceM: 12, measure: { kind: 'extent', axis: 'z' }, source: WIKI_DE },
  {
    what: 'outer width of the Palas east part: the 10 m wide Hall of the Singers and its walls (OpenStreetMap 15.0 m)',
    valueM: 15,
    toleranceM: 1,
    measure: { kind: 'extent', axis: 'x', node: 'palas-east' },
    source: WIKI_EN,
  },
];

const definition: LandmarkDefinition = {
  id: 'neuschwanstein-castle',
  anchor: { latDeg: 47.5576, lonDeg: 10.7498 },
  anchorNote: 'The list coordinate, in the upper court between the gatehouse and the Palas.',
  headingDeg: 246.6,
  headingNote: 'Long walls of the Palas (OpenStreetMap) at 246.6 degrees; the castle runs that way from the gatehouse to the Palas.',
  build: () => once().model,
  get collision() {
    return once().shapes;
  },
  exclusion: [
    { kind: 'polygon', points: rect(-20, 23, -45, -30) },
    { kind: 'polygon', points: rect(-23, 23.5, -31, 40) },
    { kind: 'polygon', points: rect(-18.5, 15.5, 35, 97) },
  ],
  terrain,
  placement: {
    samples: [
      [-5, 0],
      [0, 10],
      [3, 20],
      [-3, 30],
      [5, 5],
    ],
    rule: 'median',
    baseY: 0,
    parts: [],
  },
  sources: [
    { label: 'Neuschwanstein Castle (Wikipedia): northern stair tower 65 m, Rectangular Tower 45 m, Hall of the Singers 27 x 10 m, 150 m long', url: WIKI_EN },
    { label: 'Schloss Neuschwanstein (Wikipedia, de): Anlage rund 150 m lang, fünfgeschossiger Palas', url: WIKI_DE },
    { label: 'OpenStreetMap (via OpenFreeMap tiles): plan and heights of the gatehouse, towers, Knights House, Bower and Palas', url: OSM },
  ],
  dimensions,
};

export default definition;

