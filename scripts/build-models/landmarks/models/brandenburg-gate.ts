/**
 * The Brandenburg Gate, Berlin (Carl Gotthard Langhans, 1788-1791): twelve Doric columns in two
 * rows of six between five passages (the middle one 5.65 m, the others 3.80 m wide), the pier
 * walls between the passages, the entablature with its triglyph frieze, the stepped attic and the
 * Quadriga of Johann Gottfried Schadow (Victoria in her chariot with four horses, the staff with
 * the oak wreath, eagle and cross), and the two side colonnades with the gatehouses on Pariser
 * Platz.
 *
 * Plan from the OpenStreetMap building parts (piers, columns, entablature 13-17 m, attic 16-20 m,
 * wing colonnades and gatehouses 0-12 m); heights from the published 13.5 m columns, 20.3 m
 * structure and 26 m to the top of the Quadriga. The Quadriga is a simplified sculpture.
 *
 * Model frame: origin on the ground in the middle of the central passage, +Z toward Pariser Platz
 * (east, true bearing 83.7 degrees: the OpenStreetMap piers run at 353.7 degrees), +X to the
 * north.
 */
import { Model } from '../../lib/model';
import { box, ellipsoid, extrude, tube } from '../../lib/primitives';
import { Soup } from '../../lib/soup';
import { addTo, around, ngonPrism, wallSlab, type XZ } from '../domes';
import type { CollisionShape, LandmarkDefinition, PublishedDimension } from '../types';

const PALETTE = {
  sandstone: { color: '#dccfb4', metallic: 0, roughness: 0.8 },
  shade: { color: '#b9ab90', metallic: 0, roughness: 0.85 },
  copper: { color: '#5f8f78', metallic: 0.3, roughness: 0.45 },
  roof: { color: '#6f7a7a', metallic: 0.2, roughness: 0.6 },
  dark: { color: '#3b3a37', metallic: 0, roughness: 0.8 },
};
type Mat = keyof typeof PALETTE;
type Soups = Map<string, Soup>;

const WIKI_DE = 'https://de.wikipedia.org/wiki/Brandenburger_Tor';
const WIKI_EN = 'https://en.wikipedia.org/wiki/Brandenburg_Gate';
const OSM = 'https://www.openstreetmap.org/#map=19/52.51627/13.37770';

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

const COLUMN_H = 13.5;
const COLUMN_D = 1.73;
/** Columns (x) of the two rows at z = +-4.2; piers between the passages. */
const COLUMN_X: readonly number[] = [-15.25, -9.3, -3.6, 3.6, 9.3, 15.9];
const PIER_X: readonly [number, number][] = [
  [-16.6, -13.9],
  [-10.3, -8.4],
  [-4.5, -2.6],
  [2.6, 4.6],
  [8.3, 10.2],
  [14.6, 17.5],
];
const ROW_Z = 4.2;
const ENTABLATURE = { x0: -16.6, x1: 17.6, z: 6.3, y0: COLUMN_H, frieze: 15.2, y1: 16.6 };
const ATTIC_TOP = 20.3;
const TOP = 26;

/** A Doric column on a low base, fluted shaft (20 sides), echinus and abacus. */
function column(x: number, z: number, h: number, d: number, m: Soups, shapes: CollisionShape[]): void {
  const r = d / 2;
  put(m, 'sandstone', ngonPrism(x, z, r * 1.25, 16, 0, 0.35));
  put(m, 'sandstone', ngonPrism(x, z, r, 20, 0.35, h - 0.95, 9, 0.86));
  put(m, 'sandstone', ngonPrism(x, z, r * 0.88, 16, h - 0.95, h - 0.45, 0, 1.3));
  put(m, 'sandstone', box([x - r * 1.18, h - 0.45, z - r * 1.18], [x + r * 1.18, h, z + r * 1.18]));
  shapes.push({ kind: 'cylinder', base: [x, 0, z], radius: r, height: h });
}

function gate(m: Soups, shapes: CollisionShape[]): void {
  for (const [x0, x1] of PIER_X) {
    put(m, 'sandstone', extrude(rect(x0, x1, -3.3, 3.3), -1, COLUMN_H));
    // Shallow niches on the passage sides of the piers.
    for (const [x, nx] of [
      [x0, -1],
      [x1, 1],
    ] as const) {
      put(m, 'shade', wallSlab([x, 0], 2.2, nx, 0, rect(-1.4, 1.4, 0, 5.5), 0.06, 0.03));
    }
    shapes.push({ kind: 'box', centre: [(x0 + x1) / 2, (COLUMN_H - 1) / 2, 0], size: [x1 - x0, COLUMN_H + 1, 6.6] });
  }
  // Entablature: architrave, triglyph frieze, cornice.
  const e = ENTABLATURE;
  put(m, 'sandstone', extrude(rect(e.x0, e.x1, -e.z + 0.3, e.z - 0.3), e.y0, e.frieze));
  put(m, 'sandstone', extrude(rect(e.x0 - 0.4, e.x1 + 0.4, -e.z, e.z), e.y1 - 0.6, e.y1));
  for (const z of [-(e.z - 0.3), e.z - 0.3]) {
    const nz = z > 0 ? 1 : -1;
    for (let x = e.x0 + 0.55; x <= e.x1 - 0.4; x += 1.43) {
      put(m, 'shade', wallSlab([x, z], e.y0 + 0.75, 0, nz, rect(-0.35, 0.35, 0, 0.95), 0.08, 0.02));
    }
  }
  // The stepped attic: the long side parts and the raised middle under the Quadriga.
  put(m, 'sandstone', extrude(rect(-15.8, 16.8, -3.3, 3.3), e.y1, 19.0));
  put(m, 'sandstone', extrude(rect(-16.0, 17.0, -3.5, 3.5), 18.6, 19.0));
  put(m, 'sandstone', extrude(rect(-4.7, 4.6, -6.1, 6.1), e.y1, ATTIC_TOP));
  put(m, 'sandstone', extrude(rect(-4.95, 4.85, -6.3, 6.3), ATTIC_TOP - 0.45, ATTIC_TOP));
  for (const z of [-6.1, 6.1]) {
    const nz = z > 0 ? 1 : -1;
    put(m, 'shade', wallSlab([0, z], e.y1 + 0.5, 0, nz, rect(-3.8, 3.8, 0, 2.3), 0.05, 0.02));
  }
  for (const z of [-3.3, 3.3]) {
    const nz = z > 0 ? 1 : -1;
    for (const x of [-10.2, 10.6]) put(m, 'shade', wallSlab([x, z], e.y1 + 0.4, 0, nz, rect(-4.2, 4.2, 0, 1.6), 0.05, 0.02));
  }
  shapes.push({ kind: 'box', centre: [(e.x0 + e.x1) / 2, (e.y0 + e.y1) / 2, 0], size: [e.x1 - e.x0 + 0.8, e.y1 - e.y0, 2 * e.z] });
  shapes.push({ kind: 'box', centre: [0.5, (e.y1 + 19) / 2, 0], size: [32.6, 19 - e.y1, 7] });
  shapes.push({ kind: 'box', centre: [-0.05, (e.y1 + ATTIC_TOP) / 2, 0], size: [9.8, ATTIC_TOP - e.y1, 12.6] });
}

/** One horse of the Quadriga facing +Z, its hooves at y, centred on x. */
function horse(x: number, y: number, z: number, splay: number): Soup {
  const s = new Soup();
  const body: [number, number, number] = [x, y + 1.75, z];
  s.append(ellipsoid(body, [0.42, 0.55, 1.25], 10, 6));
  // Legs: the front pair raised (rearing slightly), the hind pair on the plinth.
  s.append(tube([x - 0.22, y + 1.5, z + 0.8], [x - 0.22, y + 0.9, z + 1.35], 0.1, 0.08, { segments: 5 }));
  s.append(tube([x - 0.22, y + 0.9, z + 1.35], [x - 0.22, y + 0.55, z + 1.1], 0.08, 0.06, { segments: 5 }));
  s.append(tube([x + 0.22, y + 1.5, z + 0.8], [x + 0.22, y + 0.3, z + 1.0], 0.1, 0.07, { segments: 5 }));
  for (const dx of [-0.22, 0.22]) s.append(tube([x + dx, y + 1.5, z - 0.85], [x + dx, y, z - 1.0], 0.12, 0.07, { segments: 5 }));
  // Neck, head, mane.
  const neckTop: [number, number, number] = [x + splay * 0.3, y + 3.0, z + 1.55];
  s.append(tube([x, y + 2.0, z + 0.95], neckTop, 0.3, 0.2, { segments: 6 }));
  s.append(ellipsoid([neckTop[0] + splay * 0.1, neckTop[1] - 0.1, neckTop[2] + 0.35], [0.17, 0.22, 0.45], 8, 5));
  s.append(tube([x, y + 1.6, z - 1.2], [x, y + 0.7, z - 1.55], 0.12, 0.05, { segments: 5 }));
  return s;
}

function quadriga(m: Soups, shapes: CollisionShape[]): void {
  const y = ATTIC_TOP;
  put(m, 'sandstone', extrude(rect(-3.9, 3.9, -3.2, 3.4), y, y + 0.35));
  const q = new Soup();
  for (const [x, splay] of [
    [-2.55, -1],
    [-0.85, -0.3],
    [0.85, 0.3],
    [2.55, 1],
  ] as const) {
    q.append(horse(x, y + 0.35, 0.9 + Math.abs(x) * -0.12, splay));
  }
  // The chariot: body and wheels.
  q.append(box([-0.9, y + 0.9, -2.6], [0.9, y + 2.0, -1.2]));
  for (const x of [-1.0, 1.0]) q.append(tube([x, y + 1.15, -1.9], [x + Math.sign(x) * 0.12, y + 1.15, -1.9], 0.8, 0.8, { segments: 12 }));
  // Victoria: dress, torso, head, wings, the staff with the wreath, eagle and cross.
  q.append(tube([0, y + 1.9, -1.9], [0, y + 3.6, -1.8], 0.55, 0.3, { segments: 10 }));
  q.append(tube([0, y + 3.6, -1.8], [0, y + 4.25, -1.75], 0.3, 0.2, { segments: 8 }));
  q.append(ellipsoid([0, y + 4.45, -1.72], [0.17, 0.21, 0.18], 8, 5));
  for (const sx of [-1, 1]) {
    q.append(wallSlab([sx * 0.25, -2.0], y + 3.3, 0, -1, [
      [0, 0],
      [sx * 1.3, 0.9],
      [sx * 1.6, 1.9],
      [sx * 0.6, 1.2],
    ].map(([u, v]) => [u * -1, v] as [number, number]), 0.06, 0.06));
  }
  q.append(tube([0.55, y + 3.0, -1.55], [0.6, TOP - 1.45, -1.5], 0.05, 0.05, { segments: 5 }));
  q.append(tube([0.15, y + 4.0, -1.6], [0.6, y + 4.1, -1.55], 0.07, 0.06, { segments: 5 }));
  // Oak wreath (a ring), the Iron Cross inside it and the eagle above.
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    const b = ((k + 1) / 12) * Math.PI * 2;
    q.append(tube([0.6 + Math.cos(a) * 0.5, TOP - 2.0 + Math.sin(a) * 0.5, -1.5], [0.6 + Math.cos(b) * 0.5, TOP - 2.0 + Math.sin(b) * 0.5, -1.5], 0.08, 0.08, { segments: 4 }));
  }
  q.append(box([0.6 - 0.35, TOP - 2.08, -1.55], [0.6 + 0.35, TOP - 1.92, -1.45]));
  q.append(box([0.6 - 0.08, TOP - 2.35, -1.55], [0.6 + 0.08, TOP - 1.65, -1.45]));
  q.append(ellipsoid([0.6, TOP - 1.15, -1.5], [0.18, 0.3, 0.16], 6, 4));
  q.append(wallSlab([0.6, -1.5], TOP - 1.3, 0, 1, [
    [-0.8, 0],
    [0.8, 0],
    [0.45, 0.5],
    [0, 0.25],
    [-0.45, 0.5],
  ], 0.04, 0.04));
  q.append(ngonPrism(0.6, -1.5, 0.08, 6, TOP - 0.9, TOP));
  put(m, 'copper', q);
  shapes.push({ kind: 'box', centre: [0, y + 1.6, -0.3], size: [7.0, 3.2, 6.4] });
  shapes.push({ kind: 'box', centre: [0.3, (y + 3.2 + TOP) / 2, -1.7], size: [1.6, TOP - y - 3.2, 0.8] });
}

/** A side colonnade (beside the gate) and the gatehouse on Pariser Platz, mirrored by s = +-1 (north or south). */
function wing(s: 1 | -1, m: Soups, shapes: CollisionShape[]): void {
  const xs = (a: number, b: number): [number, number] => (s > 0 ? [a, b] : [-b, -a]);
  // Colonnade: back wall, two rows of columns, entablature and roof.
  const [c0, c1] = xs(17.3, 32.5);
  put(m, 'sandstone', extrude(rect(c0, c1, -0.6, 0.6), -1, 9.4));
  for (const x of [18.3, 21.6, 25.1, 28.6, 31.9]) for (const z of [-4.3, 4.9]) column(s * x, z, 9.4, 1.0, m, shapes);
  put(m, 'sandstone', extrude(rect(c0, c1, -5.2, 5.9), 9.4, 10.9));
  put(m, 'roof', extrude(rect(c0 + 0.2, c1 - 0.2, -5.0, 5.7), 10.9, 11.9, [], 0.4));
  shapes.push({ kind: 'box', centre: [(c0 + c1) / 2, 4.2, 0], size: [c1 - c0, 10.4, 1.2] });
  shapes.push({ kind: 'box', centre: [(c0 + c1) / 2, 10.65, 0.35], size: [c1 - c0, 2.5, 11.1] });
  // Gatehouse: a temple-fronted block with a portico of columns along its outer sides.
  const [g0, g1] = xs(21.5, 29.5);
  put(m, 'sandstone', extrude(rect(g0, g1, 8.5, 22.1), -1, 9.6));
  for (const x of [20.9, 30.4]) for (const z of [8.2, 11.8, 15.4, 19.0, 22.5]) column(s * x, z, 9.4, 0.9, m, shapes);
  for (const x of [24.0, 27.1]) column(s * x, 22.5, 9.4, 0.9, m, shapes);
  const [h0, h1] = xs(20.0, 31.3);
  put(m, 'sandstone', extrude(rect(h0, h1, 5.7, 23.5), 9.4, 10.9));
  put(m, 'roof', extrude(rect(h0 + 0.2, h1 - 0.2, 5.9, 23.3), 10.9, 12.0, [], 0.45));
  for (const z of [11, 18.5]) put(m, 'dark', wallSlab([s > 0 ? g1 : g0, z], 2.2, s, 0, rect(-0.9, 0.9, 0, 3.4), 0.05, 0.03));
  shapes.push({ kind: 'box', centre: [(g0 + g1) / 2, 4.3, 15.3], size: [g1 - g0, 10.6, 13.6] });
  shapes.push({ kind: 'box', centre: [(h0 + h1) / 2, 10.7, 14.6], size: [h1 - h0, 2.6, 17.8] });
}

function generate(): { model: Model; shapes: CollisionShape[] } {
  const model = new Model('brandenburg-gate', PALETTE);
  const shapes: CollisionShape[] = [];
  const g: Soups = new Map();
  gate(g, shapes);
  model.add(model.node('gate', [0, 0, 0]), g, 35);
  const cols: Soups = new Map();
  for (const x of COLUMN_X) for (const z of [-ROW_Z, ROW_Z]) column(x, z, COLUMN_H, COLUMN_D, cols, shapes);
  model.add(model.node('columns', [0, 0, 0]), cols, 35);
  const q: Soups = new Map();
  quadriga(q, shapes);
  model.add(model.node('quadriga', [0, ATTIC_TOP, 0]), q, 50);
  for (const s of [1, -1] as const) {
    const w: Soups = new Map();
    wing(s, w, shapes);
    model.add(model.node(s > 0 ? 'wing-north' : 'wing-south', [s * 25, 0, 5]), w, 35);
  }
  return { model, shapes };
}

let generated: { model: Model; shapes: CollisionShape[] } | null = null;
function once(): { model: Model; shapes: CollisionShape[] } {
  generated ??= generate();
  return generated;
}

const dimensions: PublishedDimension[] = [
  { what: 'height with the Quadriga (about 26 m)', valueM: 26, toleranceM: 0.3, measure: { kind: 'max', axis: 'y' }, source: WIKI_DE },
  { what: 'height of the gate without the Quadriga (20.3 m)', valueM: 20.3, toleranceM: 0.2, measure: { kind: 'max', axis: 'y', node: 'gate' }, source: WIKI_DE },
  { what: 'depth of the gate (11 m; the OpenStreetMap entablature is 12.6 m with the cornice)', valueM: 11, toleranceM: 1.8, measure: { kind: 'extent', axis: 'z', node: 'gate' }, source: WIKI_DE },
  {
    what: 'width with the colonnades (62.5 m; the OpenStreetMap wings end 65.0-65.9 m apart)',
    valueM: 62.5,
    toleranceM: 3,
    measure: { kind: 'extent', axis: 'x' },
    source: WIKI_DE,
  },
  { what: 'column height 13.5 m (top of the abacus)', valueM: 13.5, toleranceM: 0.1, measure: { kind: 'max', axis: 'y', node: 'columns' }, source: WIKI_DE },
];

const definition: LandmarkDefinition = {
  id: 'brandenburg-gate',
  anchor: { latDeg: 52.5162703, lonDeg: 13.3777015 },
  anchorNote: 'Middle of the central passage (between the OpenStreetMap piers), 0.1 m east and 3.3 m south of the list coordinate.',
  headingDeg: 83.7,
  headingNote: 'The OpenStreetMap piers and colonnades run at 353.7 degrees; +Z faces Pariser Platz and the Quadriga looks that way (east).',
  build: () => once().model,
  get collision() {
    return once().shapes;
  },
  exclusion: [
    { kind: 'polygon', points: rect(-17.5, 18.3, -7.0, 7.0) },
    { kind: 'polygon', points: rect(16.8, 34.0, -5.8, 6.4) },
    { kind: 'polygon', points: rect(-34.0, -16.8, -5.8, 6.4) },
    { kind: 'polygon', points: rect(19.5, 31.8, 5.2, 24.0) },
    { kind: 'polygon', points: rect(-31.8, -19.5, 5.2, 24.0) },
  ],
  placement: {
    samples: Array.from({ length: 12 }, (_, k): XZ => around(0, 0, 40, k * 30)),
    rule: 'median',
    baseY: 0,
    parts: [],
  },
  sources: [
    { label: 'Brandenburger Tor (Wikipedia, de): 26 m with the Quadriga, 20.3 m, 62.5 x 11 m, columns 13.5 m x 1.73 m, passages 5.65 / 3.80 m', url: WIKI_DE },
    { label: 'Brandenburg Gate (Wikipedia, en): the Quadriga, history', url: WIKI_EN },
    { label: 'OpenStreetMap (via OpenFreeMap tiles): piers, columns, entablature, attic, wings', url: OSM },
  ],
  dimensions,
};

export default definition;

