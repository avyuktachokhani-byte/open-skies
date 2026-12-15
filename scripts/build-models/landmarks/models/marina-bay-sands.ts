/**
 * Marina Bay Sands, Singapore (2010): three 55-storey hotel towers on a gentle arc, each of two
 * legs: the west leg (on the bay side) rises straight, the curved east leg leans against it and
 * joins it about a third of the way up, leaving the tall lobby atrium between them; on top, the
 * Sands SkyPark: a 340 m long ship-shaped deck at 200 m bridging all three towers and
 * cantilevered 66.5 m beyond the north tower, with its gardens, the 146 m infinity pool along
 * the city side and the pavilions on the deck (206.9 m).
 *
 * Model frame: +Z along the SkyPark at the middle tower (bearing 25.2 degrees, north-north-east),
 * +X to the west-north-west (the bay), origin on the ground at the centre of the middle tower's
 * base. The towers stand on an arc of radius 660 m whose centre lies to the west, so tower 1
 * (south) and tower 3 (north) are turned 9.4 degrees either way, as OpenStreetMap draws them.
 */
import { Model } from '../../lib/model';
import { box, tube } from '../../lib/primitives';
import { Soup } from '../../lib/soup';
import type { V3 } from '../../lib/vec';
import { Frame, slabXY } from '../architecture';
import { beamShape } from '../parts';
import type { CollisionShape, LandmarkDefinition, LandmarkTerrainZone, PublishedDimension } from '../types';

const PALETTE = {
  glass: { color: '#bccbd6', metallic: 0.1, roughness: 0.3 },
  frame: { color: '#eceeee', metallic: 0.1, roughness: 0.5 },
  deck: { color: '#d9dad6', metallic: 0.15, roughness: 0.5 },
  underside: { color: '#b7bab9', metallic: 0.1, roughness: 0.6 },
  garden: { color: '#5f8a3c', metallic: 0, roughness: 0.95 },
  tree: { color: '#3d6b2e', metallic: 0, roughness: 0.95 },
  pool: { color: '#3f93b8', metallic: 0.1, roughness: 0.1 },
  lobby: { color: '#7f97a8', metallic: 0.3, roughness: 0.2 },
};
type Mat = keyof typeof PALETTE;
type Parts = Partial<Record<Mat, Soup>>;

const WIKI = 'https://en.wikipedia.org/wiki/Marina_Bay_Sands';
const CTBUH = 'https://www.skyscrapercenter.com/building/marina-bay-sands-hotel-tower-1/2730';
const ARUP = 'https://www.arup.com/projects/marina-bay-sands-integrated-resort/';
const OSM = 'https://www.openstreetmap.org/#map=18/1.2836/103.8607';

/** Radius of the arc the towers stand on; centre-to-centre spacing of the towers along it. */
const ARC_R = 660;
const SPACING = 108;
/** Tower: half-length along the SkyPark, roof, the level where the legs join. */
const HALF_L = 29;
const ROOF = 193;
const JOIN = 85;
const FLOOR = ROOF / 55;
/** Across the tower (local x, + = west): west leg faces, top slab, east leg at the ground. */
const WEST_OUT = 22;
const WEST_IN = 9;
const TOP_EAST = -3;
const EAST_OUT_0 = -28;
const EAST_IN_0 = -11.5;
/** SkyPark: lateral centre (local x), half-width, underside, deck, ends along the arc. */
const PARK_X = 9.5;
const PARK_HALF_W = 19;
const PARK_BOTTOM = ROOF;
const PARK_TOP = 200;
const PARK_SOUTH = -SPACING - HALF_L;
const CANTILEVER = 66.5;
const PARK_NORTH = SPACING + HALF_L + CANTILEVER;
const TOP = 206.9;

function put(parts: Parts, mat: Mat, soup: Soup): void {
  const s = parts[mat];
  if (s) s.append(soup);
  else parts[mat] = soup;
}

/** Frame on the arc at arc length s (local +z along the arc, local +x toward the arc's centre: west). */
function arcFrame(s: number): Frame {
  const phi = s / ARC_R;
  return new Frame(ARC_R * (1 - Math.cos(phi)), ARC_R * Math.sin(phi), (-phi * 180) / Math.PI);
}

/** Model point at arc length s, lateral offset lx (west +), height y. */
function arcPoint(s: number, lx: number, y: number): V3 {
  return arcFrame(s).p(lx, y, 0);
}

/** Outer face of the east leg at height y (local x). */
function eastOut(y: number): number {
  return y >= JOIN ? TOP_EAST : TOP_EAST + (EAST_OUT_0 - TOP_EAST) * Math.pow(1 - y / JOIN, 1.6);
}

/** Inner face of the east leg (the atrium side) at height y. */
function eastIn(y: number): number {
  return WEST_IN + (EAST_IN_0 - WEST_IN) * Math.pow(Math.max(0, 1 - y / JOIN), 1.3);
}

/** Cross-section of a tower in the local (x, y) plane: both legs and the atrium notch between them. */
function towerSection(): [number, number][] {
  const out: [number, number][] = [
    [WEST_OUT, -4],
    [WEST_OUT, ROOF],
    [TOP_EAST, ROOF],
    [TOP_EAST, JOIN],
  ];
  const n = 12;
  for (let i = 1; i <= n; i++) {
    const y = JOIN * (1 - i / n);
    out.push([eastOut(y), y]);
  }
  out.push([eastOut(0), -4], [EAST_IN_0, -4]);
  for (let i = 0; i < n; i++) {
    const y = (JOIN * i) / n;
    out.push([eastIn(y), y]);
  }
  out.push([WEST_IN, -4]);
  return out;
}

function tower(i: number, shapes: CollisionShape[]): Parts {
  const p: Parts = {};
  const s = (i - 2) * SPACING;
  const f = arcFrame(s);
  put(p, 'glass', f.place(slabXY(towerSection(), -HALF_L, HALF_L)));
  // Floor lines on the long faces: straight on the west face, following the curve of the east leg.
  const strips = new Soup();
  for (let k = 1; k < 55; k++) {
    const y = k * FLOOR;
    const h = 0.55;
    strips.append(new Soup().quad([WEST_OUT + 0.06, y, HALF_L], [WEST_OUT + 0.06, y, -HALF_L], [WEST_OUT + 0.06, y + h, -HALF_L], [WEST_OUT + 0.06, y + h, HALF_L]));
    const xe = eastOut(y) - 0.06;
    const xe1 = eastOut(y + h) - 0.06;
    strips.append(new Soup().quad([xe, y, -HALF_L], [xe, y, HALF_L], [xe1, y + h, HALF_L], [xe1, y + h, -HALF_L]));
    if (y < JOIN) {
      // The atrium faces of both legs.
      const xi = eastIn(y) + 0.06;
      const xi1 = eastIn(y + h) + 0.06;
      strips.append(new Soup().quad([xi, y, HALF_L], [xi, y, -HALF_L], [xi1, y + h, -HALF_L], [xi1, y + h, HALF_L]));
    }
  }
  // Vertical edge frames at the ends of the slab.
  for (const z of [-HALF_L, HALF_L]) {
    strips.append(box([WEST_OUT - 1.2, -4, z - 0.6], [WEST_OUT + 0.1, ROOF, z + 0.6]));
    strips.append(box([TOP_EAST - 0.1, JOIN, z - 0.6], [TOP_EAST + 1.2, ROOF, z + 0.6]));
  }
  put(p, 'frame', f.place(strips));
  // The glazed ends of the lobby atrium between the legs.
  put(p, 'lobby', f.place(box([EAST_IN_0 - 2, -4, -HALF_L - 0.3], [WEST_IN + 0.5, 22, HALF_L + 0.3])));
  // Collision: the west leg, the joined upper slab, the east leg as three inclined boxes.
  shapes.push(f.box([WEST_IN, -4, -HALF_L], [WEST_OUT, ROOF, HALF_L]));
  shapes.push(f.box([TOP_EAST, JOIN, -HALF_L], [WEST_IN, ROOF, HALF_L]));
  shapes.push(f.box([EAST_IN_0 - 2, -4, -HALF_L - 0.3], [WEST_IN, 22, HALF_L + 0.3]));
  const ys = [0, 30, 58, JOIN + 4];
  for (let k = 0; k + 1 < ys.length; k++) {
    const c = (y: number) => (eastOut(y) + eastIn(y)) / 2;
    const t = Math.min(eastIn(ys[k]) - eastOut(ys[k]), eastIn(ys[k + 1]) - eastOut(ys[k + 1]));
    const a = f.p(c(ys[k]), ys[k], 0);
    const b = f.p(c(ys[k + 1]), ys[k + 1], 0);
    shapes.push(beamShape(a, b, 2 * HALF_L, t * 0.92, [0, 1, 0], undefined, k === 0 ? 0 : 2));
  }
  return p;
}

/** The low glazed lobby linking the towers at their feet. */
function links(shapes: CollisionShape[]): Parts {
  const p: Parts = {};
  for (const i of [1, 2]) {
    const s0 = (i - 2) * SPACING + HALF_L;
    const s1 = (i - 1) * SPACING - HALF_L;
    const f = arcFrame((s0 + s1) / 2);
    const half = (s1 - s0) / 2 + 1;
    put(p, 'lobby', f.place(box([EAST_IN_0, -4, -half], [WEST_IN + 4, 16, half])));
    put(p, 'frame', f.place(box([EAST_IN_0 - 0.4, 16, -half], [WEST_IN + 4.4, 17, half])));
    shapes.push(f.box([EAST_IN_0 - 0.4, -4, -half], [WEST_IN + 4.4, 17, half]));
  }
  return p;
}

/** Half-width of the SkyPark at arc length s: full over the towers, rounded at the south end, a bow to the north tip. */
function parkHalfWidth(s: number): number {
  const south = s - PARK_SOUTH;
  if (south < 8) return PARK_HALF_W * Math.sqrt(Math.max(0, 1 - ((8 - south) / 8) ** 2)) * 0.55 + PARK_HALF_W * 0.45;
  const taper = SPACING + HALF_L + 8;
  if (s <= taper) return PARK_HALF_W;
  const t = (s - taper) / (PARK_NORTH - taper);
  return PARK_HALF_W * Math.sqrt(Math.max(0, 1 - t * t));
}

/** Stations along the SkyPark. */
function stations(): number[] {
  const out: number[] = [];
  for (let k = 0; k <= 8; k++) out.push(PARK_SOUTH + k);
  for (let s = PARK_SOUTH + 12; s < SPACING + HALF_L + 8; s += 12) out.push(s);
  const taper = SPACING + HALF_L + 8;
  const n = 10;
  for (let k = 0; k <= n; k++) out.push(taper + ((PARK_NORTH - taper) * Math.sin((Math.PI / 2) * (k / n))));
  return [...new Set(out.map((v) => Math.round(v * 1000) / 1000))].sort((a, b) => a - b);
}

/** Flips the triangles of a convex piece so that they face away from `centre`. */
function orientFrom(s: Soup, centre: V3): void {
  const d = s.data;
  for (let t = 0; t < d.length; t += 9) {
    const ab = [d[t + 3] - d[t], d[t + 4] - d[t + 1], d[t + 5] - d[t + 2]];
    const ac = [d[t + 6] - d[t], d[t + 7] - d[t + 1], d[t + 8] - d[t + 2]];
    const n = [ab[1] * ac[2] - ab[2] * ac[1], ab[2] * ac[0] - ab[0] * ac[2], ab[0] * ac[1] - ab[1] * ac[0]];
    const m = [(d[t] + d[t + 3] + d[t + 6]) / 3 - centre[0], (d[t + 1] + d[t + 4] + d[t + 7]) / 3 - centre[1], (d[t + 2] + d[t + 5] + d[t + 8]) / 3 - centre[2]];
    if (n[0] * m[0] + n[1] * m[1] + n[2] * m[2] < 0) {
      for (let k = 0; k < 3; k++) {
        const tmp = d[t + 3 + k];
        d[t + 3 + k] = d[t + 6 + k];
        d[t + 6 + k] = tmp;
      }
    }
  }
}

/** Thickness of the deck: full over the towers, thinning toward the tip of the cantilever. */
function parkBottom(s: number): number {
  const from = SPACING + HALF_L;
  if (s <= from) return PARK_BOTTOM;
  return PARK_BOTTOM + 3.5 * ((s - from) / (PARK_NORTH - from)) ** 1.5;
}

function skypark(shapes: CollisionShape[]): { deck: Parts; cantilever: Parts; pool: Parts; garden: Parts } {
  const deck: Parts = {};
  const cantilever: Parts = {};
  const st = stations();
  // The deck as a loft of cross-sections (outward winding fixed by orientOutward per segment).
  const ringAt = (s: number): V3[] => {
    const w = Math.max(0.05, parkHalfWidth(s));
    const b = parkBottom(s);
    return [arcPoint(s, PARK_X + w, b), arcPoint(s, PARK_X - w, b), arcPoint(s, PARK_X - w, PARK_TOP), arcPoint(s, PARK_X + w, PARK_TOP)];
  };
  const cut = SPACING + HALF_L;
  for (let k = 0; k + 1 < st.length; k++) {
    const r0 = ringAt(st[k]);
    const r1 = ringAt(st[k + 1]);
    const seg = new Soup();
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      seg.quad(r0[i], r0[j], r1[j], r1[i]);
    }
    if (k === 0) seg.quad(r0[3], r0[2], r0[1], r0[0]);
    if (k + 2 === st.length) seg.quad(r1[0], r1[1], r1[2], r1[3]);
    // Face every triangle away from the middle of the (convex) segment.
    let centre: V3 = [0, 0, 0];
    for (const q of [...r0, ...r1]) centre = [centre[0] + q[0] / 8, centre[1] + q[1] / 8, centre[2] + q[2] / 8];
    orientFrom(seg, centre);
    // Sides and underside in one colour, the walking surface in another.
    const top = new Soup();
    const rest = new Soup();
    const d = seg.data;
    for (let t = 0; t < d.length; t += 9) {
      const a: V3 = [d[t], d[t + 1], d[t + 2]];
      const b: V3 = [d[t + 3], d[t + 4], d[t + 5]];
      const c: V3 = [d[t + 6], d[t + 7], d[t + 8]];
      (a[1] === PARK_TOP && b[1] === PARK_TOP && c[1] === PARK_TOP ? top : rest).tri(a, b, c);
    }
    const target = st[k] >= cut - 1e-6 ? cantilever : deck;
    put(target, 'deck', top);
    put(target, 'underside', rest);
  }
  // Collision: a slab every 20 m along the arc, its outline the deck's own width at either end
  // (so the tapering cantilever is followed, not boxed in).
  for (let s = PARK_SOUTH; s < PARK_NORTH - 1; s += 20) {
    const s1 = Math.min(PARK_NORTH, s + 20);
    const a = Math.max(PARK_SOUTH, s - 0.6);
    const b = Math.min(PARK_NORTH, s1 + 0.6);
    const wa = Math.max(parkHalfWidth(a), 1);
    const wb = Math.max(parkHalfWidth(b), 1);
    const outline = [arcPoint(a, PARK_X - wa, 0), arcPoint(a, PARK_X + wa, 0), arcPoint(b, PARK_X + wb, 0), arcPoint(b, PARK_X - wb, 0)].map((p): [number, number] => [p[0], p[2]]);
    shapes.push({ kind: 'prism', outline, bottom: Math.min(parkBottom(s), parkBottom(s1)), top: PARK_TOP });
  }
  // The infinity pool along the city (west) side, 146 m over the middle and north towers.
  const pool: Parts = {};
  // The vanishing edge runs 28 m west of the arc of the tower bases, on a tighter radius.
  const edge = PARK_X + PARK_HALF_W - 0.4;
  const p0 = -14;
  const p1 = p0 + (146 * ARC_R) / (ARC_R - edge);
  const poolSoup = new Soup();
  for (let s = p0; s < p1 - 1e-6; s += 15) {
    const s1 = Math.min(p1, s + 15);
    const a = arcPoint(s, edge, PARK_TOP + 0.08);
    const b = arcPoint(s, edge - 8.6, PARK_TOP + 0.08);
    const c = arcPoint(s1, edge - 8.6, PARK_TOP + 0.08);
    const d = arcPoint(s1, edge, PARK_TOP + 0.08);
    poolSoup.append(new Soup().quad(a, b, c, d).orientToward([0, 1, 0]));
  }
  put(pool, 'pool', poolSoup);
  // Gardens and trees down the middle, and the pavilions on the deck.
  const garden: Parts = {};
  const lawn = new Soup();
  const trees = new Soup();
  for (let s = PARK_SOUTH + 10; s < SPACING + HALF_L + 30; s += 12) {
    const a = arcPoint(s, PARK_X + 8, PARK_TOP + 0.06);
    const b = arcPoint(s, PARK_X - 12, PARK_TOP + 0.06);
    const c = arcPoint(s + 9, PARK_X - 12, PARK_TOP + 0.06);
    const d = arcPoint(s + 9, PARK_X + 8, PARK_TOP + 0.06);
    lawn.append(new Soup().quad(a, b, c, d).orientToward([0, 1, 0]));
    for (const lx of [PARK_X + 4, PARK_X - 8]) {
      const q = arcPoint(s + 4.5, lx, PARK_TOP);
      trees.append(tube(q, [q[0], q[1] + 4.2, q[2]], 2.2, 0.3, { segments: 6, capStart: true, capEnd: true }));
    }
  }
  put(garden, 'garden', lawn);
  put(garden, 'tree', trees);
  for (const [s, len, h] of [
    [SPACING + 10, 34, TOP - PARK_TOP],
    [-SPACING + 8, 26, 4.5],
    [4, 22, 4.5],
  ]) {
    const f = arcFrame(s);
    put(garden, 'frame', f.place(box([PARK_X - 14, PARK_TOP - 0.2, -len / 2], [PARK_X + 2, PARK_TOP + h, len / 2])));
    shapes.push(f.box([PARK_X - 14, PARK_TOP - 0.2, -len / 2], [PARK_X + 2, PARK_TOP + h, len / 2]));
  }
  return { deck, cantilever, pool, garden };
}

function generate(): { model: Model; shapes: CollisionShape[] } {
  const model = new Model('marina-bay-sands', PALETTE);
  const shapes: CollisionShape[] = [];
  const add = (name: string, pivot: V3, parts: Parts, crease = 35) => {
    model.add(model.node(name, pivot), parts as Record<string, Soup>, crease);
  };
  for (const i of [1, 2, 3]) add(`tower${i}`, arcPoint((i - 2) * SPACING, 0, 0), tower(i, shapes), 25);
  add('lobby', [0, 0, 0], links(shapes));
  const park = skypark(shapes);
  add('skypark', [PARK_X, PARK_TOP, 0], park.deck, 20);
  add('cantilever', arcPoint(SPACING + HALF_L, PARK_X, PARK_TOP), park.cantilever, 20);
  add('pool', arcPoint(60, PARK_X + PARK_HALF_W, PARK_TOP), park.pool);
  add('gardens', [PARK_X, PARK_TOP, 0], park.garden);
  return { model, shapes };
}

let generated: { model: Model; shapes: CollisionShape[] } | null = null;
function once(): { model: Model; shapes: CollisionShape[] } {
  generated ??= generate();
  return generated;
}

/**
 * Outline (model x, z) along the arc from s0 to s1 between the lateral offsets `west(s)` and
 * `east(s)`.
 */
function band(s0: number, s1: number, west: (s: number) => number, east: (s: number) => number): [number, number][] {
  const w: [number, number][] = [];
  const e: [number, number][] = [];
  const n = Math.ceil((s1 - s0) / 10);
  for (let k = 0; k <= n; k++) {
    const s = s0 + ((s1 - s0) * k) / n;
    const a = arcPoint(s, west(s), 0);
    const b = arcPoint(s, east(s), 0);
    w.push([a[0], a[2]]);
    e.push([b[0], b[2]]);
  }
  return [...w, ...e.reverse()];
}

const TOWERS_END = SPACING + HALF_L;
/** Where OpenStreetMap buildings give way to the model: the towers, the lobby and the deck above (the cantilever only over its own width). */
const EXCLUSION = band(
  PARK_SOUTH - 3,
  PARK_NORTH + 3,
  () => PARK_X + PARK_HALF_W + 3,
  (s) => (s > TOWERS_END + 3 ? PARK_X - PARK_HALF_W - 3 : EAST_OUT_0 - 3),
);
/** The ground the towers stand on. */
const SITE = band(-TOWERS_END - 6, TOWERS_END + 6, () => WEST_OUT + 6, () => EAST_OUT_0 - 6);

/** Ground around the towers on the reclaimed land (metres above sea level; 0.3-4.8 m west of the towers in the data, mounds of the podium to the east). */
const GROUND_MSL = 4;

const terrain: LandmarkTerrainZone[] = [
  { shape: { kind: 'polygon', points: SITE }, mode: 'flatten', heightMslM: GROUND_MSL, blendM: 20 },
];

const dimensions: PublishedDimension[] = [
  { what: 'architectural height (pavilions on the SkyPark)', valueM: TOP, toleranceM: 0.5, measure: { kind: 'max', axis: 'y' }, source: CTBUH },
  { what: 'SkyPark deck height', valueM: 200, toleranceM: 0.5, measure: { kind: 'max', axis: 'y', node: 'skypark' }, source: ARUP },
  { what: 'SkyPark length (chord of the curved deck)', valueM: 340, toleranceM: 6, measure: { kind: 'extent', axis: 'z' }, source: WIKI },
  { what: 'infinity pool vanishing edge', valueM: 146, toleranceM: 1.5, measure: { kind: 'extent', axis: 'z', node: 'pool' }, source: WIKI },
  { what: 'tower width at the base (middle tower)', valueM: 50.5, toleranceM: 1.5, measure: { kind: 'extent', axis: 'x', node: 'tower2' }, source: OSM },
  { what: 'tower length along the SkyPark (middle tower)', valueM: 60.3, toleranceM: 2.5, measure: { kind: 'extent', axis: 'z', node: 'tower2' }, source: OSM },
];

const definition: LandmarkDefinition = {
  id: 'marina-bay-sands',
  anchor: { latDeg: 1.2835872, lonDeg: 103.860691 },
  anchorNote:
    'Centre of the base of the middle tower (OpenStreetMap footprint), 1.0 m west and 20.7 m north of the list coordinate.',
  headingDeg: 25.2,
  headingNote:
    'The long edges of the middle tower\'s OpenStreetMap footprint run at 25.2 degrees; those of the south and north towers at ' +
    '35 and 16 degrees, so the three stand on an arc (radius 660 m from their 9.4-degree turns and 108 m spacing), as the ' +
    'OpenStreetMap outline of the SkyPark also curves.',
  build: () => once().model,
  get collision() {
    return once().shapes;
  },
  exclusion: [{ kind: 'polygon', points: EXCLUSION }],
  terrain,
  placement: {
    samples: [
      [0, 0],
      [20, -60],
      [20, 60],
      [-20, 0],
    ],
    rule: 'median',
    baseY: 0,
    parts: [],
  },
  sources: [
    { label: 'Marina Bay Sands (Wikipedia): three 55-storey towers, SkyPark 340 m, cantilever 66.5 m, 146 m infinity pool, curved east legs', url: WIKI },
    { label: 'CTBUH Skyscraper Center: Marina Bay Sands Hotel Tower 1, 206.9 m', url: CTBUH },
    { label: 'Arup: the SkyPark sits 200 m high straddling the three towers', url: ARUP },
    { label: 'OpenStreetMap (via OpenFreeMap tiles): tower footprints and orientations, SkyPark outline', url: OSM },
  ],
  dimensions,
};

export default definition;
