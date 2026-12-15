/**
 * Tokyo Tower, Minato, Tokyo (1958): a lattice tower after the Eiffel Tower, 332.9 m high,
 * painted in bands of international orange and white: four splayed legs over the FootTown base
 * building, joining into one tapering square shaft; the two-storey Main Deck at 150 m, the Top
 * Deck at 249.6 m and the 90 m antenna above it.
 *
 * Model frame: the base square is axis-aligned, the legs on the diagonals; +Z is the normal of
 * the face toward bearing 33.6 degrees (north-east). Origin at the centre of the base.
 */
import { pchip } from '../../lib/curve';
import { Model } from '../../lib/model';
import { box, extrude, tube } from '../../lib/primitives';
import { Soup } from '../../lib/soup';
import type { V3 } from '../../lib/vec';
import { regularPolygon, type XZ } from '../architecture';
import { beam, latticePanel } from '../parts';
import type { CollisionShape, LandmarkDefinition, LandmarkTerrainZone, PrismShape, PublishedDimension } from '../types';

const PALETTE = {
  orange: { color: '#f45d2a', metallic: 0.1, roughness: 0.55 },
  white: { color: '#f2f2ee', metallic: 0.1, roughness: 0.55 },
  glass: { color: '#4a5866', metallic: 0.4, roughness: 0.2 },
  building: { color: '#d7d5cf', metallic: 0, roughness: 0.8 },
  roof: { color: '#9a9c9c', metallic: 0.1, roughness: 0.8 },
};
type Mat = keyof typeof PALETTE;
type Parts = Partial<Record<Mat, Soup>>;

const WIKI = 'https://en.wikipedia.org/wiki/Tokyo_Tower';
const OSM = 'https://www.openstreetmap.org/#map=18/35.6586/139.7454';

const TOP = 332.9;
const ANTENNA = 90;
const ANTENNA_BASE = TOP - ANTENNA;
const MAIN_FLOOR = 150;
const TOP_FLOOR = 249.6;
const JOIN = 52;
const DECK_Y0 = 143.5;
const DECK_Y1 = 157.5;

/** Half-width of the tower's outer square at height y (OpenStreetMap parts, feet 57.5 m out on the diagonals). */
const outer = pchip([0, 20, 40, 60, 80, 100, 120, 142, 158, 180, 200, 222, ANTENNA_BASE], [44, 37.5, 31.5, 26, 21.6, 17.8, 15.0, 13.4, 10.6, 8.3, 6.6, 5.6, 5.2]);
/** Half-distance between the inner faces of opposite legs; they meet at JOIN. */
const inner = pchip([0, 20, 40, JOIN], [27, 20, 10, 0]);

/** Colour bands from the ground up: [top of band, material]. */
const BANDS: readonly [number, Mat][] = [
  [58, 'orange'],
  [68, 'white'],
  [125, 'orange'],
  [135, 'white'],
  [180, 'orange'],
  [192, 'white'],
  [212, 'orange'],
  [222, 'white'],
  [ANTENNA_BASE + 18, 'orange'],
  [ANTENNA_BASE + 36, 'white'],
  [ANTENNA_BASE + 54, 'orange'],
  [ANTENNA_BASE + 70, 'white'],
  [TOP + 1, 'orange'],
];

function bandAt(y: number): Mat {
  for (const [top, m] of BANDS) if (y < top) return m;
  return 'orange';
}

const QUADRANTS: readonly [number, number][] = [
  [1, 1],
  [-1, 1],
  [-1, -1],
  [1, -1],
];

function range(from: number, to: number, count: number): number[] {
  return Array.from({ length: count + 1 }, (_, i) => from + ((to - from) * i) / count);
}

/** Collects members by colour band (by their mid-height). */
class Painter {
  readonly parts: Parts = {};
  add(soup: Soup, y: number): void {
    this.paint(bandAt(y), soup);
  }
  paint(m: Mat, soup: Soup): void {
    const s = this.parts[m];
    if (s) s.append(soup);
    else this.parts[m] = soup;
  }
}

function legCorner(sx: number, sz: number, a: 0 | 1, b: 0 | 1, y: number): V3 {
  const o = outer(y);
  const i = inner(y);
  return [sx * (a ? o : i), y, sz * (b ? o : i)];
}

function legs(p: Painter): void {
  const ys = range(0, JOIN, 8);
  for (const [sx, sz] of QUADRANTS) {
    for (const [a, b] of [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ] as const) {
      for (let k = 0; k + 1 < ys.length; k++) {
        const size = 2.2 - (0.8 * ys[k]) / JOIN;
        const g = (y: number): V3 => {
          const c = legCorner(sx, sz, a, b, y);
          const d = size / 2;
          return [c[0] - sx * (a ? d : -d), y, c[2] - sz * (b ? d : -d)];
        };
        p.add(beam(g(ys[k]), g(ys[k + 1]), size, size, k === 0), (ys[k] + ys[k + 1]) / 2);
      }
    }
    for (let k = 0; k + 1 < ys.length; k++) {
      const y0 = ys[k];
      const y1 = ys[k + 1];
      const faces: [V3, V3, V3, V3][] = [
        [legCorner(sx, sz, 1, 0, y0), legCorner(sx, sz, 1, 1, y0), legCorner(sx, sz, 1, 1, y1), legCorner(sx, sz, 1, 0, y1)],
        [legCorner(sx, sz, 0, 1, y0), legCorner(sx, sz, 1, 1, y0), legCorner(sx, sz, 1, 1, y1), legCorner(sx, sz, 0, 1, y1)],
        [legCorner(sx, sz, 0, 0, y0), legCorner(sx, sz, 0, 1, y0), legCorner(sx, sz, 0, 1, y1), legCorner(sx, sz, 0, 0, y1)],
        [legCorner(sx, sz, 0, 0, y0), legCorner(sx, sz, 1, 0, y0), legCorner(sx, sz, 1, 0, y1), legCorner(sx, sz, 0, 0, y1)],
      ];
      const width = outer(y0) - inner(y0);
      for (const f of faces) p.add(latticePanel(f, 1, 0.6, Math.max(1, Math.round(width / 6))), (y0 + y1) / 2);
    }
    // Concrete footing.
    const o = legCorner(sx, sz, 1, 1, 0);
    const i = legCorner(sx, sz, 0, 0, 0);
    p.paint('building', box([Math.min(o[0], i[0]), -5, Math.min(o[2], i[2])], [Math.max(o[0], i[0]), 0.8, Math.max(o[2], i[2])]));
  }
  // The belt truss where the legs join.
  const y = JOIN - 2;
  for (let q = 0; q < 4; q++) {
    const [ax, az] = QUADRANTS[q];
    const [bx, bz] = QUADRANTS[(q + 1) % 4];
    const o = outer(y) - 0.8;
    p.add(beam([ax * o, y, az * o], [bx * o, y, bz * o], 1.4, 2.4), y);
  }
}

function shaft(p: Painter): void {
  const ys = [JOIN, ...range(60, ANTENNA_BASE, 23)];
  const corner = (sx: number, sz: number, y: number): V3 => [sx * (outer(y) - 0.6), y, sz * (outer(y) - 0.6)];
  for (const [sx, sz] of QUADRANTS) {
    for (let k = 0; k + 1 < ys.length; k++) {
      const size = 1.7 - (0.9 * (ys[k] - JOIN)) / (ANTENNA_BASE - JOIN);
      p.add(beam(corner(sx, sz, ys[k]), corner(sx, sz, ys[k + 1]), size, size, k === 0 || k === ys.length - 2), (ys[k] + ys[k + 1]) / 2);
    }
  }
  for (let k = 0; k + 1 < ys.length; k++) {
    const y0 = ys[k];
    const y1 = ys[k + 1];
    for (let q = 0; q < 4; q++) {
      const [ax, az] = QUADRANTS[q];
      const [bx, bz] = QUADRANTS[(q + 1) % 4];
      const across = outer(y0) > 14 ? 3 : outer(y0) > 8 ? 2 : 1;
      p.add(latticePanel([corner(ax, az, y0), corner(bx, bz, y0), corner(bx, bz, y1), corner(ax, az, y1)], 1, 0.5, across), (y0 + y1) / 2);
      p.add(beam(corner(ax, az, y1), corner(bx, bz, y1), 0.6, 0.6, false), y1);
    }
  }
}

function antenna(p: Painter, shapes: CollisionShape[]): void {
  const latticeTop = ANTENNA_BASE + 54;
  const half = 2.2;
  const ys = range(ANTENNA_BASE, latticeTop, 9);
  for (const [sx, sz] of QUADRANTS) {
    for (let k = 0; k + 1 < ys.length; k++) {
      const h0 = half + (outer(ANTENNA_BASE) - 0.6 - half) * Math.max(0, 1 - (ys[k] - ANTENNA_BASE) / 8);
      const h1 = half + (outer(ANTENNA_BASE) - 0.6 - half) * Math.max(0, 1 - (ys[k + 1] - ANTENNA_BASE) / 8);
      p.add(beam([sx * h0, ys[k], sz * h0], [sx * h1, ys[k + 1], sz * h1], 0.6, 0.6, k === 0), (ys[k] + ys[k + 1]) / 2);
    }
  }
  for (let k = 0; k + 1 < ys.length; k++) {
    for (let q = 0; q < 4; q++) {
      const [ax, az] = QUADRANTS[q];
      const [bx, bz] = QUADRANTS[(q + 1) % 4];
      const h = (y: number) => half + (outer(ANTENNA_BASE) - 0.6 - half) * Math.max(0, 1 - (y - ANTENNA_BASE) / 8);
      const c = (sx: number, sz: number, y: number): V3 => [sx * h(y), y, sz * h(y)];
      p.add(latticePanel([c(ax, az, ys[k]), c(bx, bz, ys[k]), c(bx, bz, ys[k + 1]), c(ax, az, ys[k + 1])], 1, 0.3), (ys[k] + ys[k + 1]) / 2);
    }
  }
  // The mast above the lattice, in its bands.
  const cuts = [latticeTop, ANTENNA_BASE + 70, TOP - 6, TOP];
  for (let k = 0; k + 1 < cuts.length; k++) {
    const r0 = 1.3 - (0.9 * (cuts[k] - latticeTop)) / (TOP - latticeTop);
    const r1 = 1.3 - (0.9 * (cuts[k + 1] - latticeTop)) / (TOP - latticeTop);
    p.add(tube([0, cuts[k], 0], [0, cuts[k + 1], 0], r0, k === cuts.length - 2 ? 0.15 : r1, { segments: 10 }), (cuts[k] + cuts[k + 1]) / 2);
  }
  shapes.push({ kind: 'prism', outline: square(outer(ANTENNA_BASE)), bottom: ANTENNA_BASE - 1, top: ANTENNA_BASE + 8, topScale: half / outer(ANTENNA_BASE), taperCentre: [0, 0] });
  shapes.push({ kind: 'prism', outline: square(half), bottom: ANTENNA_BASE + 8, top: latticeTop });
  shapes.push({ kind: 'cylinder', base: [0, latticeTop, 0], radius: 1.4, height: TOP - latticeTop });
}

function square(h: number): XZ[] {
  return [
    [-h, -h],
    [h, -h],
    [h, h],
    [-h, h],
  ];
}

/** Chamfered square of half-width h (the outline of the Main Deck). */
function chamfered(h: number, c: number): XZ[] {
  return [
    [h, h - c],
    [h - c, h],
    [-(h - c), h],
    [-h, h - c],
    [-h, -(h - c)],
    [-(h - c), -h],
    [h - c, -h],
    [h, -(h - c)],
  ];
}

function decks(shapes: CollisionShape[]): { main: Parts; mainFloor: Parts; top: Parts; topFloor: Parts } {
  const main: Parts = {};
  const o = chamfered(17.75, 6.5);
  const glassO = chamfered(17.6, 6.45);
  main.white = extrude(o, DECK_Y0, DECK_Y0 + 1.4)
    .append(extrude(o, MAIN_FLOOR - 1.2, MAIN_FLOOR + 0.6))
    .append(extrude(o, DECK_Y1 - 1.4, DECK_Y1));
  main.glass = extrude(glassO, DECK_Y0 + 1.3, DECK_Y1 - 1.3);
  main.roof = extrude(chamfered(14, 5), DECK_Y1, DECK_Y1 + 1.2);
  const mainFloor: Parts = { white: extrude(chamfered(17.8, 6.52), MAIN_FLOOR - 0.6, MAIN_FLOOR) };
  shapes.push({ kind: 'prism', outline: o, bottom: DECK_Y0, top: DECK_Y1 + 1.2 });
  const top: Parts = {};
  const ring = regularPolygon(0, 0, 6.4, 12, 15);
  top.white = extrude(ring, TOP_FLOOR - 2.6, TOP_FLOOR - 0.8).append(extrude(ring, TOP_FLOOR + 3.6, TOP_FLOOR + 4.8));
  top.glass = extrude(regularPolygon(0, 0, 6.3, 12, 15), TOP_FLOOR - 0.9, TOP_FLOOR + 3.7);
  const topFloor: Parts = { white: extrude(regularPolygon(0, 0, 6.45, 12, 15), TOP_FLOOR - 0.5, TOP_FLOOR) };
  shapes.push({ kind: 'cylinder', base: [0, TOP_FLOOR - 2.6, 0], radius: 6.6, height: 7.4 });
  return { main, mainFloor, top, topFloor };
}

/** FootTown: the five-storey base building, its OpenStreetMap outline in the model frame. */
const FOOTTOWN: XZ[] = (
  [
    [48.25, -3.44],
    [19.1, -46.97],
    [4.04, -37.29],
    [2.59, -32.94],
    [4.53, -30.04],
    [-41.13, 0.91],
    [-14.9, 38.63],
  ] as const
).map(([e, n]) => {
  const h = (33.6 * Math.PI) / 180;
  const de = e - 4.0;
  const dn = n + 1.0;
  return [dn * Math.sin(h) - de * Math.cos(h), de * Math.sin(h) + dn * Math.cos(h)];
});

function footTown(shapes: CollisionShape[]): Parts {
  const p: Parts = {};
  p.building = extrude(FOOTTOWN, -3, 19.4);
  const shrink = (k: number): XZ[] => {
    let cx = 0;
    let cz = 0;
    for (const [x, z] of FOOTTOWN) {
      cx += x / FOOTTOWN.length;
      cz += z / FOOTTOWN.length;
    }
    return FOOTTOWN.map(([x, z]) => [cx + (x - cx) * k, cz + (z - cz) * k]);
  };
  const big = FOOTTOWN.map(([x, z]): XZ => [x * 1.003, z * 1.003]);
  p.glass = new Soup();
  for (const y of [1, 5.2, 9.4, 13.6]) p.glass.append(extrude(big, y, y + 2.6));
  p.roof = extrude(shrink(0.97), 19.3, 20);
  shapes.push({ kind: 'prism', outline: hull(FOOTTOWN), bottom: -3, top: 20 });
  return p;
}

/** Convex hull (monotone chain) of points in the (x, z) plane. */
function hull(points: readonly XZ[]): XZ[] {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: XZ, a: XZ, b: XZ) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: XZ[] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: XZ[] = [];
  for (const p of [...pts].reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/** Legs as tapered prisms, then the shaft as one tapering square solid (as for the Eiffel Tower). */
function towerShapes(shapes: CollisionShape[]): void {
  const cuts = [0, 16, 32, 44];
  for (const [sx, sz] of QUADRANTS) {
    for (let k = 0; k + 1 < cuts.length; k++) {
      const y0 = cuts[k];
      const y1 = cuts[k + 1];
      const i0 = inner(y0);
      const o0 = outer(y0);
      const s = (outer(y1) - inner(y1)) / (o0 - i0);
      const c = (inner(y1) - i0 * s) / (1 - s);
      const shape: PrismShape = {
        kind: 'prism',
        outline: [
          [sx * i0, sz * i0],
          [sx * o0, sz * i0],
          [sx * o0, sz * o0],
          [sx * i0, sz * o0],
        ],
        bottom: y0 - (k === 0 ? 5 : 0),
        top: y1,
        topScale: s,
        taperCentre: [sx * c, sz * c],
      };
      shapes.push(shape);
    }
  }
  const solid = [44, 60, 80, 100, 120, 142, 158, 180, 200, 222, ANTENNA_BASE - 1];
  for (let k = 0; k + 1 < solid.length; k++) {
    const o0 = outer(solid[k]);
    shapes.push({ kind: 'prism', outline: square(o0), bottom: solid[k], top: solid[k + 1], topScale: outer(solid[k + 1]) / o0, taperCentre: [0, 0] });
  }
}

function generate(): { model: Model; shapes: CollisionShape[] } {
  const model = new Model('tokyo-tower', PALETTE);
  const shapes: CollisionShape[] = [];
  const add = (name: string, pivot: V3, parts: Parts, crease = 60) => {
    model.add(model.node(name, pivot), parts as Record<string, Soup>, crease);
  };
  const legPaint = new Painter();
  legs(legPaint);
  add('legs', [0, 0, 0], legPaint.parts);
  const shaftPaint = new Painter();
  shaft(shaftPaint);
  add('shaft', [0, JOIN, 0], shaftPaint.parts);
  const antennaPaint = new Painter();
  antenna(antennaPaint, shapes);
  add('antenna', [0, ANTENNA_BASE, 0], antennaPaint.parts, 50);
  const d = decks(shapes);
  add('maindeck', [0, DECK_Y0, 0], d.main, 30);
  add('mainfloor', [0, MAIN_FLOOR, 0], d.mainFloor, 30);
  add('topdeck', [0, TOP_FLOOR, 0], d.top, 30);
  add('topfloor', [0, TOP_FLOOR, 0], d.topFloor, 30);
  add('foottown', [0, 0, 0], footTown(shapes), 30);
  towerShapes(shapes);
  return { model, shapes };
}

let generated: { model: Model; shapes: CollisionShape[] } | null = null;
function once(): { model: Model; shapes: CollisionShape[] } {
  generated ??= generate();
  return generated;
}

const BASE: XZ[] = square(47);

const terrain: LandmarkTerrainZone[] = [
  {
    // The 30 m data holds the tower and FootTown as a mound (48 m at the centre); the plateau of
    // Shiba Park around reads 19-37 m (median 25 m on rings 150-250 m out).
    shape: { kind: 'polygon', points: square(62) },
    mode: 'flatten',
    heightMslM: 24,
    blendM: 30,
  },
];

const dimensions: PublishedDimension[] = [
  { what: 'height to the tip of the antenna', valueM: TOP, toleranceM: 0.5, measure: { kind: 'max', axis: 'y' }, source: WIKI },
  { what: 'antenna length', valueM: ANTENNA, toleranceM: 1, measure: { kind: 'extent', axis: 'y', node: 'antenna' }, source: WIKI },
  { what: 'Main Deck (upper floor)', valueM: MAIN_FLOOR, toleranceM: 0.5, measure: { kind: 'max', axis: 'y', node: 'mainfloor' }, source: WIKI },
  { what: 'Top Deck floor', valueM: TOP_FLOOR, toleranceM: 0.5, measure: { kind: 'max', axis: 'y', node: 'topfloor' }, source: WIKI },
  { what: 'leg spread at the base (outer corners)', valueM: 88, toleranceM: 4, measure: { kind: 'extent', axis: 'x', node: 'legs' }, source: OSM },
];

const definition: LandmarkDefinition = {
  id: 'tokyo-tower',
  anchor: { latDeg: 35.658591, lonDeg: 139.7454442 },
  anchorNote: 'Centre of the tower from its OpenStreetMap building parts and the four leg footings, 4.0 m east and 1.0 m south of the list coordinate.',
  headingDeg: 33.6,
  headingNote:
    'The faces of the tower\'s square run at 33.6 and 123.6 degrees (OpenStreetMap parts); the footings stand on the diagonals ' +
    '(bearings 348, 79, 168 and 259 degrees, 57.5 m from the centre). +Z is the face toward the north-east.',
  build: () => once().model,
  get collision() {
    return once().shapes;
  },
  exclusion: [
    { kind: 'polygon', points: BASE },
    { kind: 'polygon', points: hull(FOOTTOWN).map(([x, z]): XZ => [x * 1.04, z * 1.04]) },
  ],
  terrain,
  placement: {
    samples: [
      [40, 40],
      [-40, 40],
      [-40, -40],
      [40, -40],
    ],
    rule: 'median',
    baseY: 0,
    parts: [],
  },
  sources: [
    { label: 'Tokyo Tower (Wikipedia): 332.9 m, 90 m antenna, two-storey Main Deck at 150 m, Top Deck at 249.6 m, international orange and white', url: WIKI },
    { label: 'OpenStreetMap (via OpenFreeMap tiles): tower parts and widths by height, leg footings, FootTown outline, orientation', url: OSM },
  ],
  dimensions,
};

export default definition;
