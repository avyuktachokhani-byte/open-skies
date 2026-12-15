/**
 * Stonehenge as it stands today: the sarsen circle (30 m across; of its 30 uprights, 4.1 m
 * high, 17 stand, six lintels still lie on them with their tops 4.9 m above the ground, the
 * fallen stones lie where they fell), the horseshoe of five trilithons open to the north-east
 * (13.7 m across: three stand whole, of the Great Trilithon only stone 56, 6.7 m high, the
 * rest of it lying on the Altar Stone, of the fifth only stone 60), the bluestones of the
 * circle and of the horseshoe (low and many broken), the fallen Slaughter Stone in the
 * entrance and the Heel Stone on the axis of the Avenue, 77.4 m out, leaning toward the circle.
 *
 * Model frame: +Z along the solstice axis toward the Heel Stone (bearing 49.9, north-east), +X
 * to the north-west, origin at the centre of the circle on the ground. Stones are numbered as
 * on the standard plan: the sarsen uprights 1-30 clockwise from the entrance, the trilithon
 * uprights 51-60 clockwise from the east.
 */
import { Model } from '../../lib/model';
import { extrude } from '../../lib/primitives';
import type { Soup } from '../../lib/soup';
import { Frame, type XZ } from '../architecture';
import type { CollisionShape, LandmarkDefinition, PublishedDimension } from '../types';

const PALETTE = {
  sarsen: { color: '#8e897d', metallic: 0, roughness: 0.95 },
  lichen: { color: '#a19a86', metallic: 0, roughness: 0.95 },
  blue: { color: '#6c7076', metallic: 0, roughness: 0.9 },
  altar: { color: '#7c7166', metallic: 0, roughness: 0.9 },
};
type Mat = keyof typeof PALETTE;
type Parts = Partial<Record<Mat, Soup>>;

const WIKI = 'https://en.wikipedia.org/wiki/Stonehenge';
const WIKI_HEEL = 'https://en.wikipedia.org/wiki/Heel_Stone';
const OSM = 'https://www.openstreetmap.org/#map=19/51.17883/-1.82618';

/** Sarsen circle: radius of the stones' centres (outer faces at 15 m), an upright, a lintel. */
const R_SARSEN = 14.47;
const UP_W = 2.13;
const UP_D = 1.06;
const UP_H = 4.11;
const LINTEL_T = 0.8;
/** Uprights standing today and the lintels in place (a lintel n rests on uprights n and n + 1). */
const STANDING = new Set([1, 2, 3, 4, 5, 6, 7, 10, 11, 16, 21, 22, 23, 27, 28, 29, 30]);
const LINTELS = [30, 1, 2, 5, 6, 22];
/** Uprights fallen and lying by their holes (the others are gone or buried stumps). */
const FALLEN = [8, 9, 12, 14, 15, 19, 25, 26];
const HEEL_Z = 77.4;

function put(parts: Parts, mat: Mat, s: Soup): void {
  const cur = parts[mat];
  if (cur) cur.append(s);
  else parts[mat] = s;
}

function mats(parts: Parts): Map<string, Soup> {
  return new Map(Object.entries(parts).filter((e): e is [string, Soup] => e[1] !== undefined));
}

/** Deterministic jitter in [-1, 1] for stone k (sizes and angles vary a little from stone to stone). */
function jitter(k: number): number {
  const s = Math.sin(k * 12.9898 + 4.1414) * 43758.5453;
  return 2 * (s - Math.floor(s)) - 1;
}

/** Frame of a stone at bearing `deg` (clockwise from the axis) and radius r: local +Z outward, +X along the circle. */
function at(deg: number, r: number): Frame {
  const t = (deg * Math.PI) / 180;
  return new Frame(-r * Math.sin(t), r * Math.cos(t), deg);
}

/** A dressed stone block in frame f: w along local x, d along local z, from y0 to y1, its corners chamfered and its top a little narrower. */
function block(f: Frame, w: number, d: number, y0: number, y1: number, top = 0.9, lean = 0): Soup {
  const c = Math.min(w, d) * 0.15;
  const ring: XZ[] = [
    [-w / 2 + c, -d / 2],
    [w / 2 - c, -d / 2],
    [w / 2, -d / 2 + c],
    [w / 2, d / 2 - c],
    [w / 2 - c, d / 2],
    [-w / 2 + c, d / 2],
    [-w / 2, d / 2 - c],
    [-w / 2, -d / 2 + c],
  ];
  const s = extrude(ring, y0, y1, [], top, [0, 0]);
  if (lean !== 0) s.rotate([1, 0, 0], lean, [0, 0, 0]);
  return f.place(s);
}

/** A stone lying flat in frame f: length l along local z (from z0), width w across, thickness t. */
function lying(f: Frame, l: number, w: number, t: number, z0: number): Soup {
  return f.place(extrude(
    [
      [-w / 2, z0],
      [w / 2, z0],
      [w / 2 * 0.9, z0 + l],
      [-w / 2 * 0.9, z0 + l],
    ],
    -0.4,
    t - 0.4,
  ));
}

function sarsens(shapes: CollisionShape[]): { lintelled: Parts; free: Parts; ground: Parts } {
  const lintelled: Parts = {};
  const free: Parts = {};
  const ground: Parts = {};
  const bearing = (k: number): number => 6 + (k - 1) * 12;
  const carries = new Set<number>();
  for (const n of LINTELS) {
    carries.add(n);
    carries.add((n % 30) + 1);
  }
  for (let k = 1; k <= 30; k++) {
    const f = at(bearing(k), R_SARSEN);
    if (STANDING.has(k)) {
      const small = k === 11;
      const w = small ? 1.2 : UP_W + 0.15 * jitter(k);
      const h = small ? 3.0 : UP_H;
      const target = carries.has(k) ? lintelled : free;
      put(target, k % 3 === 0 ? 'lichen' : 'sarsen', block(f, w, UP_D, -1.5, h, carries.has(k) ? 0.95 : 0.88));
      shapes.push(f.box([-w / 2, 0, -UP_D / 2], [w / 2, h, UP_D / 2]));
    } else if (FALLEN.includes(k)) {
      // Lying outward (or inward, every other one) from its hole.
      const g = at(bearing(k) + 3 * jitter(k), R_SARSEN);
      const s = k % 2 === 0 ? lying(g, 4.6, UP_W, UP_D, 0.6) : lying(new Frame(g.x, g.z, bearing(k) + 180), 4.6, UP_W, UP_D, 0.6);
      put(ground, 'sarsen', s);
    }
  }
  for (const n of LINTELS) {
    const f = at(bearing(n) + 6, R_SARSEN);
    put(lintelled, 'sarsen', block(f, 3.25, 1.0, UP_H, UP_H + LINTEL_T, 0.97));
    shapes.push(f.box([-1.62, UP_H, -0.5], [1.62, UP_H + LINTEL_T, 0.5]));
  }
  // Fallen lintels inside the circle.
  for (const [deg, r, turn] of [
    [118, 11.5, 70],
    [200, 12.2, 100],
    [292, 11.8, 75],
  ]) {
    put(ground, 'sarsen', lying(at(deg, r).child(0, 0, turn), 3.2, 1.0, LINTEL_T, -1.6));
  }
  return { lintelled, free, ground };
}

/**
 * The trilithon horseshoe: [bearing, radius, upright height, standing uprights, lintel in place].
 * Uprights 51-52, 53-54, 55-56 (the Great Trilithon), 57-58, 59-60.
 */
const TRILITHONS: readonly (readonly [number, number, number, readonly boolean[], boolean])[] = [
  [90, 6.3, 5.0, [true, true], true],
  [135, 6.6, 5.5, [true, true], true],
  [180, 7.3, 6.7, [false, true], false],
  [225, 6.6, 5.5, [true, true], true],
  [270, 6.3, 5.0, [false, true], false],
];

function trilithons(shapes: CollisionShape[]): { horseshoe: Parts; great: Parts } {
  const horseshoe: Parts = {};
  const great: Parts = {};
  TRILITHONS.forEach(([deg, r, h, stand, lintel], i) => {
    const f = at(deg, r);
    const target = i === 2 ? great : horseshoe;
    [-1.2, 1.2].forEach((dx, j) => {
      const g = f.child(dx, 0);
      if (stand[j]) {
        const lean = i === 2 ? -0.035 : 0;
        put(target, 'sarsen', block(g, 2.2, 1.15, -2.4, h, 0.9, lean));
        shapes.push(g.box([-1.1, 0, -0.6], [1.1, h, 0.6]));
      } else {
        // Fallen inward across the middle of the horseshoe, broken in two.
        put(target, 'sarsen', lying(g.child(0, 0, 180 + 8 * (j - 0.5)), 3.6, 2.2, 1.1, 0.8));
        put(target, 'sarsen', lying(g.child(0, 0, 180 + 8 * (j - 0.5)), 3.0, 2.0, 1.0, 4.8));
      }
    });
    if (lintel) {
      put(target, 'sarsen', block(f, 4.6, 1.0, h, h + 1.0, 0.97));
      shapes.push(f.box([-2.3, h, -0.5], [2.3, h + 1.0, 0.5]));
    } else {
      put(target, 'sarsen', lying(f.child(-1.5, -2.2, 80), 4.6, 1.0, 1.0, -2.3));
    }
  });
  // The Altar Stone, lying under the fallen stones of the Great Trilithon.
  put(great, 'altar', lying(at(180, 4.4).child(0, 0, 90), 4.9, 1.0, 0.5, -2.45));
  return { horseshoe, great };
}

/** Bluestones: the circle (gaps where stones are gone) and the horseshoe inside the trilithons, low and broken. */
function bluestones(): Parts {
  const p: Parts = {};
  for (let k = 0; k < 60; k++) {
    if (jitter(k + 100) > 0.15) continue;
    const deg = 3 + k * 6 + 1.5 * jitter(k + 200);
    const h = 0.4 + 1.6 * Math.abs(jitter(k + 300));
    put(p, 'blue', block(at(deg, 11.7), 1.0 + 0.3 * jitter(k + 400), 0.7, -1, h, 0.85, 0.12 * jitter(k + 500)));
  }
  for (let k = 0; k < 19; k++) {
    if (jitter(k + 600) > 0.35) continue;
    const deg = 75 + (k * 210) / 18;
    const r = 4.3 + 0.9 * Math.abs(Math.cos(((deg - 180) * Math.PI) / 180));
    const h = 0.8 + 1.5 * Math.abs(jitter(k + 700));
    put(p, 'blue', block(at(deg, r), 0.7, 0.55, -1, h, 0.7, 0.1 * jitter(k + 800)));
  }
  return p;
}

function generate(): { model: Model; shapes: CollisionShape[] } {
  const model = new Model('stonehenge', PALETTE);
  const shapes: CollisionShape[] = [];
  const s = sarsens(shapes);
  const circle = model.node('sarsen-circle', [0, 2, 0]);
  model.add(circle, mats(s.lintelled), 30);
  model.add(model.node('free-sarsens', [0, 2, 0], circle), mats(s.free), 30);
  model.add(model.node('fallen-stones', [0, 0, 0]), mats(s.ground), 30);
  const t = trilithons(shapes);
  const horseshoe = model.node('trilithons', [0, 3, -4]);
  model.add(horseshoe, mats(t.horseshoe), 30);
  model.add(model.node('great-trilithon', [0, 3, -7], horseshoe), mats(t.great), 30);
  model.add(model.node('bluestones', [0, 1, 0]), mats(bluestones()), 30);
  // The Slaughter Stone, fallen in the entrance, and the Heel Stone, each on its own ground.
  const slaughter: Parts = {};
  put(slaughter, 'sarsen', lying(new Frame(-2.5, 44, 120), 4.9, 2.1, 0.8, -2.45));
  model.add(model.node('slaughter-stone', [-2.5, 0, 44]), mats(slaughter), 30);
  const heel: Parts = {};
  const hf = new Frame(0, HEEL_Z, 0);
  // 4.7 m high to its tapered top, leaning 27 degrees toward the circle (local -Z).
  const lean = (27 * Math.PI) / 180;
  const length = (4.7 - 1.2 * 0.55 * Math.sin(lean)) / Math.cos(lean);
  put(heel, 'lichen', block(hf, 2.6, 2.4, -1.2, length, 0.55, -lean));
  model.add(model.node('heel-stone', [0, 2, HEEL_Z]), mats(heel), 30);
  shapes.push({ ...hf.box([-1.3, 0, -2.6], [1.3, 2.5, 1.2]), part: 'heel-stone' });
  shapes.push({ ...hf.box([-1.0, 2.5, -3.6], [1.0, 4.7, -1.2]), part: 'heel-stone' });
  return { model, shapes };
}

let generated: { model: Model; shapes: CollisionShape[] } | null = null;
function once(): { model: Model; shapes: CollisionShape[] } {
  generated ??= generate();
  return generated;
}

const dimensions: PublishedDimension[] = [
  { what: 'diameter of the sarsen circle (30 m), along the axis', valueM: 30, toleranceM: 0.5, measure: { kind: 'extent', axis: 'z', node: 'sarsen-circle' }, source: WIKI },
  { what: 'tops of the lintels of the sarsen circle above the ground (4.9 m)', valueM: 4.9, toleranceM: 0.1, measure: { kind: 'max', axis: 'y', node: 'sarsen-circle' }, source: WIKI },
  { what: 'height of a sarsen upright above the ground (4.11 m)', valueM: 4.11, toleranceM: 0.05, measure: { kind: 'max', axis: 'y', node: 'free-sarsens' }, source: WIKI },
  { what: 'width of the trilithon horseshoe (13.7 m)', valueM: 13.7, toleranceM: 0.4, measure: { kind: 'extent', axis: 'x', node: 'trilithons' }, source: WIKI },
  { what: 'the standing upright of the Great Trilithon above the ground (6.7 m)', valueM: 6.7, toleranceM: 0.1, measure: { kind: 'max', axis: 'y', node: 'great-trilithon' }, source: WIKI },
  { what: 'the Heel Stone from the centre of the circle (77.4 m)', valueM: 77.4, toleranceM: 1, measure: { kind: 'distance', nodes: ['sarsen-circle', 'heel-stone'], axis: 'z' }, source: WIKI_HEEL },
  { what: 'height of the Heel Stone to its tapered top (4.7 m)', valueM: 4.7, toleranceM: 0.15, measure: { kind: 'max', axis: 'y', node: 'heel-stone' }, source: WIKI_HEEL },
];

const definition: LandmarkDefinition = {
  id: 'stonehenge',
  anchor: { latDeg: 51.178828, lonDeg: -1.8261814 },
  anchorNote: 'Label point of the Stonehenge henge outline in OpenStreetMap (taken as the centre of the circle; within 2 m of the Wikipedia coordinate), 8.1 m from the list coordinate.',
  headingDeg: 49.9,
  headingNote: 'The solstice axis toward the Heel Stone: the direction of the Avenue from the centre in OpenStreetMap (50.0 degrees).',
  build: () => once().model,
  get collision() {
    return once().shapes;
  },
  exclusion: [],
  placement: {
    samples: [
      [18, 0],
      [-18, 0],
      [0, 18],
      [0, -18],
      [13, 13],
      [-13, -13],
      [13, -13],
      [-13, 13],
    ],
    rule: 'median',
    baseY: 0,
    parts: [
      {
        node: 'slaughter-stone',
        samples: [
          [-4, 42],
          [-1, 46],
        ],
        rule: 'mean',
        baseY: 0,
      },
      {
        node: 'heel-stone',
        samples: [
          [-2, HEEL_Z],
          [2, HEEL_Z],
          [0, HEEL_Z - 2],
          [0, HEEL_Z + 2],
        ],
        rule: 'min',
        baseY: 0,
      },
    ],
  },
  sources: [
    { label: 'Stonehenge (Wikipedia): the sarsen circle 30 m across, uprights 4.11 x 2.13 x 1.06 m, lintels 3.2 x 1 x 0.8 m with their tops at 4.9 m, the horseshoe of five trilithons 13.7 m across, the Great Trilithon (one upright, 6.7 m above the ground), the bluestones, the Slaughter Stone (4.9 m, fallen), the falls and re-erections of 1797, 1900, 1958 and 1963', url: WIKI },
    { label: 'Heel Stone (Wikipedia): 4.7 m high to its tapered top, 2.4 m thick, leaning 27 degrees toward the circle, 77.4 m from the centre', url: WIKI_HEEL },
    { label: 'OpenStreetMap (via OpenFreeMap tiles): the henge outline (centre) and the Avenue (direction of the axis)', url: OSM },
  ],
  dimensions,
};

export default definition;
