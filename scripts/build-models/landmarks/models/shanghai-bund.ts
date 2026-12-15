/**
 * The Oriental Pearl Tower, Pudong, Shanghai (1994), across the Huangpu from the Bund: 468 m to
 * the tip of its antenna. Three columns carry two large spheres (50 m and 45 m across) and five
 * small ones between them; three inclined legs brace the lower sphere; a single shaft above the
 * upper sphere carries the small 'space module' and the antenna.
 *
 * The skyline around it (Shanghai Tower 632 m, Shanghai World Financial Center 492 m, Jin Mao
 * Tower 420.5 m) has the right heights and stepped forms in OpenStreetMap and is left to it.
 *
 * Model frame: heading 0 (+Z north, +X west); origin at the foot of the tower's axis.
 */
import { Model } from '../../lib/model';
import { ellipsoid, extrude, tube } from '../../lib/primitives';
import { Soup } from '../../lib/soup';
import type { V3 } from '../../lib/vec';
import { regularPolygon } from '../architecture';
import type { CollisionShape, LandmarkDefinition, LandmarkTerrainZone, PublishedDimension } from '../types';

const PALETTE = {
  concrete: { color: '#dcdad5', metallic: 0, roughness: 0.6 },
  pink: { color: '#de6a9e', metallic: 0.15, roughness: 0.3 },
  glass: { color: '#5a6a80', metallic: 0.3, roughness: 0.2 },
  steel: { color: '#cfd3d6', metallic: 0.3, roughness: 0.4 },
  plaza: { color: '#b9b4aa', metallic: 0, roughness: 0.8 },
};
type Mat = keyof typeof PALETTE;
type Parts = Partial<Record<Mat, Soup>>;

const WIKI = 'https://en.wikipedia.org/wiki/Oriental_Pearl_Tower';
const OSM = 'https://www.openstreetmap.org/#map=18/31.2419/121.4953';

/** Heights and sizes from OpenStreetMap's parts of the tower (they match Wikipedia's 468 m and 351 m). */
const TOP = 468;
const TOP_FLOOR = 351;
const LOWER = { y: 96.5, r: 25 };
const UPPER = { y: 275, r: 22.8 };
const MODULE = { y: 348, r: 7 };
const SMALL = [145, 167.5, 189.5, 212.5, 234.5];
const SMALL_R = 9.5;
const COLUMN_R = 4.6;
const COLUMN_AT = 9.2;
/** Bearings of the three columns and of the three inclined legs (OpenStreetMap). */
const COLUMN_BEARINGS = [80, 202, 322];
const LEG_BEARINGS = [22, 138, 262];
const LEG_FOOT = 54.7;
const LEG_HEAD = { y: 86, r: 7.2 };
const LEG_R = 3.5;

/** Model (x, z) of a point at `r` metres on true bearing `deg` (heading 0: +X west, +Z north). */
function at(deg: number, r: number): [number, number] {
  const b = (deg * Math.PI) / 180;
  return [-Math.sin(b) * r, Math.cos(b) * r];
}

function add(parts: Parts, m: Mat, soup: Soup): void {
  const s = parts[m];
  if (s) s.append(soup);
  else parts[m] = soup;
}

/** A sphere with a band of dark glass round its equator (the observation decks). */
function sphere(p: Parts, y: number, r: number, seg: number, rings: number, band: number): void {
  add(p, 'pink', ellipsoid([0, y, 0], [r, r, r], seg, rings));
  if (band > 0) add(p, 'glass', tube([0, y - band / 2, 0], [0, y + band / 2, 0], r * 1.005, r * 1.005, { segments: seg, capStart: false, capEnd: false }));
}

function generate(): { model: Model; shapes: CollisionShape[] } {
  const model = new Model('shanghai-bund', PALETTE);
  const shapes: CollisionShape[] = [];
  const put = (name: string, pivot: V3, parts: Parts, crease = 40) => {
    model.add(model.node(name, pivot), parts as Record<string, Soup>, crease);
  };

  // The round base building and the plaza.
  const base: Parts = {};
  add(base, 'plaza', extrude(regularPolygon(0, 0, 48, 40), -2, 5));
  add(base, 'glass', extrude(regularPolygon(0, 0, 30, 30), 5, 9));
  shapes.push({ kind: 'cylinder', base: [0, -2, 0], radius: 48, height: 7 });
  put('base', [0, 0, 0], base);

  // Three columns to the upper sphere, three inclined legs to the lower sphere.
  const frame: Parts = {};
  for (const deg of COLUMN_BEARINGS) {
    const [x, z] = at(deg, COLUMN_AT);
    add(frame, 'concrete', tube([x, -1, z], [x, UPPER.y, z], COLUMN_R, COLUMN_R, { segments: 14, capStart: false }));
    shapes.push({ kind: 'cylinder', base: [x, 0, z], radius: COLUMN_R, height: UPPER.y });
  }
  for (const deg of LEG_BEARINGS) {
    const [x0, z0] = at(deg, LEG_FOOT);
    const [x1, z1] = at(deg, LEG_HEAD.r);
    add(frame, 'concrete', tube([x0, -1, z0], [x1, LEG_HEAD.y, z1], LEG_R, LEG_R, { segments: 12, capStart: false }));
    // Collision for the leg: a short chain of cylinders along it.
    for (let i = 0; i < 6; i++) {
      const t = (i + 0.5) / 6;
      const cx = x0 + (x1 - x0) * t;
      const cz = z0 + (z1 - z0) * t;
      const cy = LEG_HEAD.y * t;
      shapes.push({ kind: 'cylinder', base: [cx, cy - LEG_HEAD.y / 12, cz], radius: LEG_R + 1.5, height: LEG_HEAD.y / 6 });
    }
  }
  // The shaft above the upper sphere, and the antenna.
  add(frame, 'concrete', tube([0, UPPER.y, 0], [0, TOP_FLOOR + 4, 0], COLUMN_R, COLUMN_R * 0.9, { segments: 14 }));
  add(frame, 'steel', tube([0, TOP_FLOOR + 4, 0], [0, 407, 0], 2.6, 2.0, { segments: 10 }));
  add(frame, 'steel', tube([0, 407, 0], [0, TOP, 0], 1.25, 0.25, { segments: 8 }));
  for (const y of [372, 392, 420, 440]) add(frame, 'steel', tube([0, y - 0.6, 0], [0, y + 0.6, 0], y < 407 ? 3.4 : 2.0, y < 407 ? 3.4 : 2.0, { segments: 10 }));
  shapes.push({ kind: 'cylinder', base: [0, UPPER.y, 0], radius: COLUMN_R, height: TOP_FLOOR + 4 - UPPER.y });
  shapes.push({ kind: 'frustum', base: [0, TOP_FLOOR + 4, 0], height: TOP - TOP_FLOOR - 4, radiusBottom: 2.6, radiusTop: 0.3 });
  put('frame', [0, 0, 0], frame);

  const spheres: Parts = {};
  sphere(spheres, LOWER.y, LOWER.r, 36, 18, 6);
  sphere(spheres, UPPER.y, UPPER.r, 36, 18, 7);
  for (const y of SMALL) sphere(spheres, y, SMALL_R, 20, 10, 0);
  shapes.push({ kind: 'cylinder', base: [0, LOWER.y - LOWER.r * 0.7, 0], radius: LOWER.r * 0.72, height: LOWER.r * 1.4 });
  shapes.push({ kind: 'frustum', base: [0, LOWER.y - LOWER.r, 0], height: LOWER.r * 0.3, radiusBottom: LOWER.r * 0.2, radiusTop: LOWER.r * 0.71 });
  shapes.push({ kind: 'frustum', base: [0, LOWER.y + LOWER.r * 0.7, 0], height: LOWER.r * 0.3, radiusBottom: LOWER.r * 0.71, radiusTop: LOWER.r * 0.2 });
  shapes.push({ kind: 'cylinder', base: [0, UPPER.y - UPPER.r * 0.7, 0], radius: UPPER.r * 0.72, height: UPPER.r * 1.4 });
  shapes.push({ kind: 'frustum', base: [0, UPPER.y - UPPER.r, 0], height: UPPER.r * 0.3, radiusBottom: UPPER.r * 0.2, radiusTop: UPPER.r * 0.71 });
  shapes.push({ kind: 'frustum', base: [0, UPPER.y + UPPER.r * 0.7, 0], height: UPPER.r * 0.3, radiusBottom: UPPER.r * 0.71, radiusTop: UPPER.r * 0.2 });
  for (const y of SMALL) shapes.push({ kind: 'cylinder', base: [0, y - SMALL_R * 0.7, 0], radius: SMALL_R * 0.75, height: SMALL_R * 1.4 });
  put('spheres', [0, LOWER.y, 0], spheres);

  const spaceModule: Parts = {};
  sphere(spaceModule, MODULE.y, MODULE.r, 20, 10, 2.2);
  shapes.push({ kind: 'cylinder', base: [0, MODULE.y - MODULE.r * 0.7, 0], radius: MODULE.r * 0.75, height: MODULE.r * 1.4 });
  put('space-module', [0, MODULE.y, 0], spaceModule);
  return { model, shapes };
}

let generated: { model: Model; shapes: CollisionShape[] } | null = null;
function once(): { model: Model; shapes: CollisionShape[] } {
  generated ??= generate();
  return generated;
}

const terrain: LandmarkTerrainZone[] = [
  {
    // The tower is a mound in the 30 m data; the riverside park around it reads about 4 m.
    shape: { kind: 'circle', centre: [0, 0], radiusM: 70 },
    mode: 'flatten',
    heightMslM: 4,
    blendM: 40,
  },
];

const dimensions: PublishedDimension[] = [
  { what: 'height to the tip of the antenna (468 m)', valueM: TOP, toleranceM: 0.5, measure: { kind: 'max', axis: 'y' }, source: WIKI },
  { what: 'lower sphere, diameter (50 m, OpenStreetMap)', valueM: 50, toleranceM: 0.5, measure: { kind: 'extent', axis: 'x', node: 'spheres' }, source: OSM },
  { what: 'lower sphere, its underside (72 m, OpenStreetMap)', valueM: 72, toleranceM: 1, measure: { kind: 'min', axis: 'y', node: 'spheres' }, source: OSM },
  { what: 'upper sphere, its top (298 m, OpenStreetMap)', valueM: 298, toleranceM: 1, measure: { kind: 'max', axis: 'y', node: 'spheres' }, source: OSM },
  { what: 'space module, its top (355 m, OpenStreetMap; top floor 351 m in Wikipedia)', valueM: 355, toleranceM: 1, measure: { kind: 'max', axis: 'y', node: 'space-module' }, source: OSM },
];

const definition: LandmarkDefinition = {
  id: 'shanghai-bund',
  anchor: { latDeg: 31.2418932, lonDeg: 121.49526 },
  anchorNote: 'The axis of the Oriental Pearl Tower (centre of its three columns in OpenStreetMap), 6.3 m south of the list coordinate.',
  headingDeg: 0,
  headingNote: 'Bearings of the columns (80, 202, 322 degrees) and of the inclined legs (22, 138, 262 degrees) are OpenStreetMap\'s; +Z is north.',
  build: () => once().model,
  get collision() {
    return once().shapes;
  },
  exclusion: [{ kind: 'circle', centre: [0, 0], radiusM: 58 }],
  terrain,
  placement: {
    samples: [
      [30, 30],
      [-30, 30],
      [30, -30],
      [-30, -30],
    ],
    rule: 'median',
    baseY: 0,
    parts: [],
  },
  sources: [
    { label: 'Oriental Pearl Tower (Wikipedia): 468 m, top floor 351 m, 137 m antenna, three spheres on three pillars', url: WIKI },
    { label: 'OpenStreetMap (via OpenFreeMap tiles): the tower\'s parts (spheres, columns, legs, antenna) and the heights of the Pudong towers', url: OSM },
  ],
  dimensions,
};

export default definition;
