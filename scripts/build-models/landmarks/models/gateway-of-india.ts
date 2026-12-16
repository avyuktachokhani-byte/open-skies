/**
 * The Gateway of India, Apollo Bunder, Mumbai (George Wittet, 1924): a triumphal arch of yellow
 * basalt 26 m high on the waterfront. A central block pierced by the great pointed arch, an attic
 * over it with four corner turrets under onion domes and a shallow central dome 15 m across, and
 * two lower side halls with jali-screened arches; it stands at the head of the Apollo Bunder
 * promontory, with steps behind it down to the harbour.
 *
 * Model frame: heading 142 (+Z through the great arch towards the harbour, +X north-east along
 * the front); origin on the plaza at the centre of the central dome.
 */
import { Model } from '../../lib/model';
import { box, ellipsoid, extrude } from '../../lib/primitives';
import { Soup } from '../../lib/soup';
import { Frame, prism, slabXY } from '../architecture';
import { archedSlab, archPanel, finial, onionDome, pointedArch, type ArchSpec } from '../mughal';
import type { CollisionShape, LandmarkDefinition, LandmarkTerrainZone, PublishedDimension } from '../types';

const PALETTE = {
  basalt: { color: '#cda97e', metallic: 0, roughness: 0.85 },
  trim: { color: '#dcc19a', metallic: 0, roughness: 0.8 },
  jali: { color: '#8a7358', metallic: 0, roughness: 0.9 },
  dark: { color: '#3f362d', metallic: 0, roughness: 0.95 },
  paving: { color: '#bcb1a0', metallic: 0, roughness: 0.9 },
  seawall: { color: '#8f8576', metallic: 0, roughness: 0.9 },
};
type Mat = keyof typeof PALETTE;
type Parts = Partial<Record<Mat, Soup>>;

const WIKI = 'https://en.wikipedia.org/wiki/Gateway_of_India';
const OSM = 'https://www.openstreetmap.org/way/28845634';
const OSM_PLAZA = 'https://www.openstreetmap.org/relation/6356858';

function put(parts: Parts, m: Mat, soup: Soup): void {
  const s = parts[m];
  if (s) s.append(soup);
  else parts[m] = soup;
}

/** Overall height to the turret finials and the diameter of the central dome (Wikipedia). */
const TOP = 26;
const DOME_R = 7.5;
/**
 * Plan from OpenStreetMap's parts of the monument: the central block (its arch faces recessed
 * between two piers), the two side halls, the turrets and the dome. Heights are proportions
 * from photographs scaled to the published 26 m.
 */
const CENTRAL = { x0: -9.1, x1: 10.6, z0: -10.0, z1: 9.8 };
const RECESS = { x0: -4.6, x1: 6.6, z: 9.1 };
const CENTRAL_TOP = 18.6;
const WINGS = [
  { x0: -21.7, x1: -9.1 },
  { x0: 10.6, x1: 22.0 },
];
const WING_Z = { z0: -7.0, z1: 6.8 };
const WING_TOP = 16.4;
const WING_PARAPET = 17.6;
const ATTIC = { x0: -7.4, x1: 8.6, z0: -7.8, z1: 7.8, top: 21.2 };
const DOME_CENTRE: [number, number] = [0.6, 0];
const TURRETS: [number, number][] = [
  [-6.75, -7.7],
  [8.35, -7.7],
  [-6.75, 7.7],
  [8.35, 7.7],
];
const GREAT: ArchSpec = { m: 1.0, a: 4.3, sill: 0, spring: 8.0, rise: 5.6 };
/** The harbour wall reaches 1.5 m below sea level (the plaza is at 4.5 m); 15 steps of 0.3 m go down to the water. */
const SEA_BED_Y = -6;
const STEPS = 15;
/** The promontory from OpenStreetMap's coastline: the plaza ends at the harbour wall, with the steps in the middle. */
const PROMONTORY: [number, number][] = [
  [31.7, -22.2],
  [31.8, 18.7],
  [28.3, 23.4],
  [24.3, 23.7],
  [20.5, 20.5],
  [7.9, 20.4],
  [7.9, 26.1],
  [-6.6, 26.0],
  [-6.6, 20.3],
  [-20.7, 20.2],
  [-23.1, 23.6],
  [-27.0, 24.0],
  [-30.4, 19.9],
  [-31.7, -19.0],
  [-31.7, -22.2],
];

/** A band of the arch frame: the strip between the arch `o` and one `w` wider, as a slab from z0 to z1. */
function archBand(o: ArchSpec, w: number, z0: number, z1: number): Soup {
  const outer = pointedArch(o.m, o.a + w, o.spring, o.rise + w * 1.2);
  const inner = pointedArch(o.m, o.a, o.spring, o.rise).reverse();
  return slabXY([[o.m - o.a - w, o.sill], ...outer, [o.m + o.a + w, o.sill], [o.m + o.a, o.sill], ...inner, [o.m - o.a, o.sill]], z0, z1);
}

/** A horizontal moulding round the rectangle x0..x1, z0..z1, standing out by `out`. */
function band(x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, out: number): Soup {
  return box([x0 - out, y0, z0 - out], [x1 + out, y1, z1 + out]);
}

/** One side hall: its block, mouldings, and a jali-screened arch with a doorway on each free face. */
function wing(p: Parts, x0: number, x1: number, outerEnd: 1 | -1, shapes: CollisionShape[]): void {
  const { z0, z1 } = WING_Z;
  put(p, 'basalt', box([x0, 0, z0], [x1, WING_TOP, z1]));
  put(p, 'trim', band(x0, x1, z0, z1, 0, 0.9, 0.3));
  put(p, 'trim', band(x0, x1, z0, z1, 12.3, 13.1, 0.6));
  put(p, 'trim', band(x0, x1, z0, z1, WING_TOP - 0.5, WING_TOP, 0.35));
  put(p, 'basalt', box([x0 + 0.2, WING_TOP, z0 + 0.2], [x1 - 0.2, WING_PARAPET, z1 - 0.2]));
  put(p, 'trim', box([x0 + 0.05, WING_PARAPET, z0 + 0.05], [x1 - 0.05, WING_PARAPET + 0.25, z1 - 0.05]));
  shapes.push({ kind: 'box', centre: [(x0 + x1) / 2, (WING_PARAPET + 0.25) / 2, (z0 + z1) / 2], size: [x1 - x0, WING_PARAPET + 0.25, z1 - z0] });

  const m = (x0 + x1) / 2;
  const half = (x1 - x0) / 2;
  const jali: ArchSpec = { m: 0, a: Math.min(2.8, half - 2), sill: 1.4, spring: 6.4, rise: 3.2 };
  const door: ArchSpec = { m: 0, a: 1.2, sill: 0, spring: 3.6, rise: 1.7 };
  // Faces: the front and back (along x) and the outer end (along z).
  const faces: [Frame, number][] = [
    [new Frame(m, 0, 0), z1],
    [new Frame(m, 0, 180), -z0],
    [new Frame(outerEnd > 0 ? x1 : x0, (z0 + z1) / 2, outerEnd > 0 ? -90 : 90), 0],
  ];
  for (const [f, depth] of faces) {
    put(p, 'jali', f.place(archPanel(jali, depth + 0.05)));
    put(p, 'dark', f.place(archPanel(door, depth + 0.1)));
    put(p, 'trim', f.place(archBand(jali, 0.45, depth, depth + 0.2)));
    put(p, 'trim', f.place(archBand(door, 0.3, depth, depth + 0.15)));
  }
}

function generate(): { model: Model; shapes: CollisionShape[] } {
  const model = new Model('gateway-of-india', PALETTE);
  const shapes: CollisionShape[] = [];

  // The plaza on the promontory, its harbour wall down into the water and the steps down to it.
  const platform: Parts = {};
  put(platform, 'paving', extrude(PROMONTORY, -0.6, 0.15));
  put(platform, 'seawall', extrude(PROMONTORY, SEA_BED_Y, -0.6));
  const steps = new Soup();
  for (let i = 0; i < STEPS; i++) {
    const z = 20.3 + i * 0.58;
    steps.append(box([-6.4, SEA_BED_Y, z], [7.7, 0.15 - (i + 1) * 0.3, z + 0.58]));
  }
  put(platform, 'seawall', steps);
  model.add(model.node('platform', [0, 0, 0]), platform as Record<string, Soup>, 30);
  shapes.push({ kind: 'box', centre: [0, (SEA_BED_Y + 0.15) / 2, -0.85], size: [63.5, 0.15 - SEA_BED_Y, 42.7] });

  // The central block: the great arch through it, the piers on either side of each arch face,
  // the mouldings, the bracket course under the attic, the attic with its inscription panels.
  const central: Parts = {};
  const { x0, x1, z0, z1 } = CENTRAL;
  put(central, 'basalt', archedSlab(x0, x1, 0, CENTRAL_TOP, -RECESS.z, RECESS.z, [GREAT], 10));
  for (const [za, zb] of [
    [z0, -RECESS.z],
    [RECESS.z, z1],
  ]) {
    put(central, 'basalt', box([x0, 0, za], [RECESS.x0, CENTRAL_TOP, zb]));
    put(central, 'basalt', box([RECESS.x1, 0, za], [x1, CENTRAL_TOP, zb]));
  }
  put(central, 'trim', archBand(GREAT, 0.7, RECESS.z, RECESS.z + 0.3));
  put(central, 'trim', archBand(GREAT, 0.7, -RECESS.z - 0.3, -RECESS.z));
  put(central, 'trim', band(x0, x1, z0, z1, 0, 0.9, 0.3));
  put(central, 'trim', band(x0, x1, z0, z1, 12.3, 13.1, 0.6));
  put(central, 'trim', band(x0, x1, z0, z1, 15.0, 15.8, 0.6));
  put(central, 'trim', band(x0, x1, z0, z1, CENTRAL_TOP - 0.4, CENTRAL_TOP + 0.3, 0.7));
  for (const side of [-1, 1]) {
    const zf = side > 0 ? RECESS.z : -RECESS.z;
    for (let i = 0; i < 9; i++) {
      const x = RECESS.x0 + 0.9 + i * ((RECESS.x1 - RECESS.x0 - 1.8) / 8);
      put(central, 'trim', box([x - 0.25, 14.2, Math.min(zf, zf + side * 0.6)], [x + 0.25, 15.0, Math.max(zf, zf + side * 0.6)]));
    }
  }
  put(central, 'basalt', box([ATTIC.x0, CENTRAL_TOP, ATTIC.z0], [ATTIC.x1, ATTIC.top, ATTIC.z1]));
  put(central, 'trim', band(ATTIC.x0, ATTIC.x1, ATTIC.z0, ATTIC.z1, ATTIC.top - 0.35, ATTIC.top, 0.3));
  put(central, 'trim', box([-3.6, 19.2, ATTIC.z1], [5.6, 20.7, ATTIC.z1 + 0.12]));
  put(central, 'trim', box([-3.6, 19.2, ATTIC.z0 - 0.12], [5.6, 20.7, ATTIC.z0]));
  // Turrets: octagonal shafts on the attic corners, a cornice, a drum, an onion dome and a finial.
  for (const [tx, tz] of TURRETS) {
    put(central, 'basalt', prism(tx, tz, 1.5, CENTRAL_TOP, 23.0, 8, 22.5));
    put(central, 'trim', prism(tx, tz, 1.8, 23.0, 23.3, 8, 22.5));
    put(central, 'basalt', prism(tx, tz, 1.25, 23.3, 23.7, 8, 22.5));
    put(central, 'trim', onionDome(tx, 23.7, tz, 1.25, 1.9, 12));
    put(central, 'trim', finial(tx, 25.55, tz, TOP, 0.16, 8, true));
    shapes.push({ kind: 'cylinder', base: [tx, CENTRAL_TOP, tz], radius: 1.5, height: 25.6 - CENTRAL_TOP });
    shapes.push({ kind: 'frustum', base: [tx, 25.6, tz], height: TOP - 25.6, radiusBottom: 0.5, radiusTop: 0 });
  }
  model.add(model.node('central', [DOME_CENTRE[0], 0, DOME_CENTRE[1]]), central as Record<string, Soup>, 30);
  const archL = GREAT.m - GREAT.a;
  const archR = GREAT.m + GREAT.a;
  const blockTop = CENTRAL_TOP + 0.3;
  const blockBox = (bx0: number, bx1: number, y0: number, y1: number): CollisionShape => ({
    kind: 'box',
    centre: [(bx0 + bx1) / 2, (y0 + y1) / 2, (z0 + z1) / 2],
    size: [bx1 - bx0, y1 - y0, z1 - z0],
  });
  shapes.push(blockBox(x0, archL, 0, blockTop));
  shapes.push(blockBox(archR, x1, 0, blockTop));
  shapes.push(blockBox(archL, archR, GREAT.spring + GREAT.rise, blockTop));
  shapes.push(blockBox(archL, archL + 1.6, GREAT.spring + 2.6, GREAT.spring + GREAT.rise));
  shapes.push(blockBox(archR - 1.6, archR, GREAT.spring + 2.6, GREAT.spring + GREAT.rise));
  shapes.push({ kind: 'box', centre: [(ATTIC.x0 + ATTIC.x1) / 2, (blockTop + ATTIC.top) / 2, 0], size: [ATTIC.x1 - ATTIC.x0, ATTIC.top - blockTop, ATTIC.z1 - ATTIC.z0] });

  // The shallow central dome over the hall, 15 m across.
  const dome: Parts = {};
  put(dome, 'trim', ellipsoid([DOME_CENTRE[0], ATTIC.top, DOME_CENTRE[1]], [DOME_R, 2.4, DOME_R], 28, 8));
  model.add(model.node('dome', [DOME_CENTRE[0], ATTIC.top, DOME_CENTRE[1]]), dome as Record<string, Soup>, 40);
  shapes.push({ kind: 'frustum', base: [DOME_CENTRE[0], ATTIC.top, DOME_CENTRE[1]], height: 2.4, radiusBottom: DOME_R, radiusTop: 2.5 });

  // The two side halls.
  const wings: Parts = {};
  wing(wings, WINGS[0].x0, WINGS[0].x1, -1, shapes);
  wing(wings, WINGS[1].x0, WINGS[1].x1, 1, shapes);
  model.add(model.node('wings', [0, 0, 0]), wings as Record<string, Soup>, 30);

  return { model, shapes };
}

let generated: { model: Model; shapes: CollisionShape[] } | null = null;
function once(): { model: Model; shapes: CollisionShape[] } {
  generated ??= generate();
  return generated;
}

/**
 * The 30 m elevation data cannot hold a quay: it reads 0-4 m both over the plaza and over the
 * harbour in front of it (3.8 m 40 m out, where the water is), so the harbour wall and the steps
 * were buried in a slope of "sea". Two zones, in this order:
 *   1. the harbour round the promontory, from the coastline (OpenStreetMap) 150 m out, at sea level;
 *   2. the Apollo Bunder plaza, the OpenStreetMap pedestrian area (relation 6356858, Apollo
 *      Bandar: the promontory and the square behind it to the Taj), at 4.5 m above sea level with
 *      a sharp edge: the harbour wall. The streets round its landward side read 4.3-5.0 m in the
 *      data, so it joins them flush.
 * The open-water clamp (terrain/terrarium.ts) runs when a tile is decoded, before the TerrainStore
 * applies the zones, so it cannot undo them.
 */
const PLAZA_MSL = 4.5;
/** The Apollo Bunder pedestrian area (OpenStreetMap relation 6356858, Apollo Bandar), model frame. */
const PLAZA: [number, number][] = [
  [-31.4, -96.7],
  [-6.8, -102.5],
  [6.8, -102.5],
  [23.3, -96.0],
  [50.5, -96.9],
  [62.3, -86.3],
  [60.9, -84.5],
  [92.5, -59.8],
  [93.0, -55.8],
  ...PROMONTORY.slice(0, -2),
  [-31.7, -19.2],
  [-40.0, -24.3],
  [-37.5, -27.4],
  [-72.8, -45.6],
  [-83.0, -47.2],
  [-82.4, -51.7],
  [-50.7, -68.3],
  [-36.8, -82.4],
];
/** The harbour from the coastline (OpenStreetMap's ocean edge round the plaza) out to 150 m. */
const HARBOUR: [number, number][] = [
  [-130, -60],
  [-90.9, -46.3],
  [-83.0, -47.2],
  [-72.8, -45.6],
  [-37.5, -27.4],
  [-40.0, -24.3],
  [-31.7, -19.2],
  ...PROMONTORY.slice(0, -2).reverse(),
  [93.0, -55.8],
  [96.5, -53.8],
  [99.2, -54.6],
  [100.5, -57.1],
  [130, -60],
  [130, 150],
  [-130, 150],
];
const terrain: LandmarkTerrainZone[] = [
  { shape: { kind: 'polygon', points: HARBOUR }, mode: 'flatten', heightMslM: 0, blendM: 25 },
  { shape: { kind: 'polygon', points: PLAZA }, mode: 'flatten', heightMslM: PLAZA_MSL, blendM: 0 },
];

const dimensions: PublishedDimension[] = [
  { what: 'height (26 m)', valueM: TOP, toleranceM: 0.3, measure: { kind: 'max', axis: 'y' }, source: WIKI },
  { what: 'diameter of the central dome (15 m)', valueM: 15, toleranceM: 0.3, measure: { kind: 'extent', axis: 'x', node: 'dome' }, source: WIKI },
  { what: 'length of the monument across the side halls (OpenStreetMap outline, 43.7 m)', valueM: 43.7, toleranceM: 1.5, measure: { kind: 'extent', axis: 'x', node: 'wings' }, source: OSM },
  { what: 'depth of the central block through the great arch (OpenStreetMap outline, 19.8 m)', valueM: 19.8, toleranceM: 1.5, measure: { kind: 'extent', axis: 'z', node: 'central' }, source: OSM },
];

const definition: LandmarkDefinition = {
  id: 'gateway-of-india',
  anchor: { latDeg: 18.9219612, lonDeg: 72.8345605 },
  anchorNote: 'The centre of the central dome in OpenStreetMap, 15 m south-west of the list coordinate.',
  headingDeg: 142,
  headingNote: 'The axis of the great arch in OpenStreetMap\'s outline (the long sides run on bearings 52 and 232 degrees); +Z looks out to the harbour.',
  build: () => once().model,
  get collision() {
    return once().shapes;
  },
  exclusion: [{ kind: 'circle', centre: [0, 0], radiusM: 25 }],
  terrain,
  placement: {
    samples: [
      [0, -16],
      [-25, -12],
      [25, -12],
      [0, 15],
    ],
    rule: 'median',
    baseY: 0,
    parts: [],
  },
  sources: [
    { label: 'Gateway of India (Wikipedia): 26 m high, central dome 15 m in diameter, yellow basalt, four turrets, jali screens, steps to the sea', url: WIKI },
    { label: 'OpenStreetMap: the monument\'s outline and 3D parts (central block, side halls, turrets, dome) and the coastline of Apollo Bunder', url: OSM },
    { label: 'OpenStreetMap: the Apollo Bandar pedestrian area, the outline of the plaza held at 4.5 m', url: OSM_PLAZA },
  ],
  dimensions,
};

export default definition;
