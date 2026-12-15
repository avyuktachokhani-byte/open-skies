/**
 * Petronas Towers, Kuala Lumpur (1998): two 88-storey towers on the plan of an eight-pointed
 * star (Rub el Hizb) with the inner corners rounded into lobes, stepping back five times toward
 * the top, crowned by stacked drums and the 46.4 m spire to 451.9 m; the stainless steel and
 * glass facade in horizontal bands; the round annexes (bustles) on the north-west sides; and
 * the two-storey skybridge on levels 41-42, 170 m above the ground, carried by the two-hinged
 * arch whose legs are bolted to level 29 of each tower. Below the arch and above the bridge the
 * 49 m gap between the towers is open.
 *
 * Model frame: +Z from Tower 1 (south-west) to Tower 2 (north-east), bearing 49.55 degrees; +X
 * to the north-west; origin on the ground midway between the towers. The towers are mirror
 * images of each other about the plane z = 0 (as OpenStreetMap draws their star points).
 */
import { Model } from '../../lib/model';
import { box, ellipsoid, extrude, tube } from '../../lib/primitives';
import { Soup } from '../../lib/soup';
import type { V3 } from '../../lib/vec';
import { regularPolygon, type XZ } from '../architecture';
import { beamShape, boxShape } from '../parts';
import type { CollisionShape, LandmarkDefinition, LandmarkExclusion, LandmarkTerrainZone, PublishedDimension } from '../types';

const PALETTE = {
  steel: { color: '#e2e5e8', metallic: 0.3, roughness: 0.4 },
  glass: { color: '#8297aa', metallic: 0.2, roughness: 0.2 },
  spire: { color: '#e6e8ea', metallic: 0.4, roughness: 0.3 },
  podium: { color: '#b9b2a6', metallic: 0, roughness: 0.8 },
};
type Mat = keyof typeof PALETTE;
type Parts = Partial<Record<Mat, Soup>>;

const WIKI = 'https://en.wikipedia.org/wiki/Petronas_Towers';
const OSM = 'https://www.openstreetmap.org/#map=18/3.1579/101.7117';

/** Tower centres on the model z axis (OpenStreetMap: 107.0 m apart). */
const TOWER_Z = 53.5;
/** Radius of the star points at the base (OpenStreetMap: 57.3 m across). */
const R = 28.9;
/** Angle of a star point of Tower 1 from +Z toward +X (Tower 2: mirrored). */
const POINT_DEG = -7;
/** Setbacks: [bottom, top, plan scale] (OpenStreetMap building parts; levels 57, 69, 76, 83, 87). */
const SEGMENTS: readonly [number, number, number][] = [
  [-4, 240, 1],
  [240, 295, 0.927],
  [295, 325, 0.832],
  [325, 355, 0.667],
  [355, 370, 0.44],
];
/** The crown: stacked drums [bottom, top, radius], then the spire. */
const CROWN: readonly [number, number, number][] = [
  [370, 380, 7.85],
  [380, 390, 5.8],
  [390, 400, 3.7],
  [400, 405.5, 2.5],
];
const SPIRE_BASE = 405.5;
const TOP = 451.9;
const FLOOR = 4.26;
const BRIDGE_BOTTOM = 170;
const BRIDGE_TOP = 179.2;
const BRIDGE_HALF = 58.4 / 2;
const BRIDGE_X = -3.2;
const BRIDGE_W = 6.4;
/** Level 29, where the arch legs are bolted to the towers. */
const ARCH_FOOT_Y = 125;
const ARCH_FOOT_Z = 22;
/** Annex (bustle): centre relative to its tower, radius, heights. */
const ANNEX: readonly [number, number] = [42.9, 4.4];
const ANNEX_R = 11;
const ANNEX_TOP = 185;
const LINK_TOP = 175;

function put(parts: Parts, mat: Mat, soup: Soup): void {
  const s = parts[mat];
  if (s) s.append(soup);
  else parts[mat] = soup;
}

/**
 * Plan of a tower: an eight-pointed star of point radius r whose inner corners are filled with
 * circular lobes reaching 0.93 r; 6 vertices per lobe. `mirror` flips z (Tower 2).
 */
function lobedOutline(cz: number, r: number, mirror: boolean): XZ[] {
  const deg = Math.PI / 180;
  const at = (theta: number, rr: number): [number, number] => [rr * Math.sin(theta * deg), rr * Math.cos(theta * deg)];
  const pts: [number, number][] = [];
  const rc = (r * Math.cos(45 * deg)) / Math.cos(22.5 * deg);
  const f = 0.45;
  for (let k = 0; k < 8; k++) {
    const t = POINT_DEG + 45 * k;
    const tip = at(t, r);
    const next = at(t + 45, r);
    const c = at(t + 22.5, rc);
    const u = at(t + 22.5, 1);
    const a: [number, number] = [c[0] + f * (tip[0] - c[0]), c[1] + f * (tip[1] - c[1])];
    const b: [number, number] = [c[0] + f * (next[0] - c[0]), c[1] + f * (next[1] - c[1])];
    const lobe = 0.93 * r;
    const aa = a[0] * a[0] + a[1] * a[1];
    const au = a[0] * u[0] + a[1] * u[1];
    const d = (aa - lobe * lobe) / (2 * au - 2 * lobe);
    const rho = lobe - d;
    const o: [number, number] = [d * u[0], d * u[1]];
    const ang = (p: readonly [number, number]) => Math.atan2(p[1] - o[1], p[0] - o[0]);
    const wrap = (v: number) => Math.atan2(Math.sin(v), Math.cos(v));
    const phiT = Math.atan2(u[1], u[0]);
    const dA = wrap(ang(a) - phiT);
    const dB = wrap(ang(b) - phiT);
    pts.push(tip);
    for (const phi of [phiT + dA, phiT + dA / 2, phiT, phiT + dB / 2, phiT + dB]) {
      pts.push([o[0] + rho * Math.cos(phi), o[1] + rho * Math.sin(phi)]);
    }
  }
  return pts.map(([x, z]) => [x, (mirror ? -z : z) + cz]);
}

/** The outline scaled about the tower axis. */
function scaled(outline: readonly XZ[], cz: number, k: number): XZ[] {
  return outline.map(([x, z]) => [x * k, cz + (z - cz) * k]);
}

/** Open ring (walls only) of an outline from y0 to y1: a band of glass around a steel body. */
function ring(outline: readonly XZ[], y0: number, y1: number): Soup {
  const s = new Soup();
  const n = outline.length;
  for (let i = 0; i < n; i++) {
    const p = outline[i];
    const q = outline[(i + 1) % n];
    s.quad([p[0], y0, p[1]], [q[0], y0, q[1]], [q[0], y1, q[1]], [p[0], y1, p[1]]);
  }
  return s;
}

/** Faces a ring outward (its outline may wind either way). */
function outward(s: Soup, cx: number, cz: number): Soup {
  const d = s.data;
  const out = new Soup();
  for (let i = 0; i < d.length; i += 9) {
    const a: V3 = [d[i], d[i + 1], d[i + 2]];
    const b: V3 = [d[i + 3], d[i + 4], d[i + 5]];
    const c: V3 = [d[i + 6], d[i + 7], d[i + 8]];
    const nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]);
    const nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const mx = (a[0] + b[0] + c[0]) / 3 - cx;
    const mz = (a[2] + b[2] + c[2]) / 3 - cz;
    if (nx * mx + nz * mz >= 0) out.tri(a, b, c);
    else out.tri(a, c, b);
  }
  return out;
}

/** Glass bands: one per floor between y0 and y1 (window height 2.0 m of the 4.26 m floor). */
function bands(outline: readonly XZ[], cx: number, cz: number, r: number, y0: number, y1: number): Soup {
  const k = 1 + 0.08 / r;
  const o = outline.map(([x, z]): XZ => [cx + (x - cx) * k, cz + (z - cz) * k]);
  const s = new Soup();
  for (let y = y0 + 1.4; y + 2.0 < y1 - 0.6; y += FLOOR) s.append(ring(o, y, y + 2.0));
  return outward(s, cx, cz);
}

function tower(n: 1 | 2, shapes: CollisionShape[]): { body: Parts; crown: Parts; spire: Parts; annex: Parts } {
  const mirror = n === 2;
  const cz = mirror ? TOWER_Z : -TOWER_Z;
  const base = lobedOutline(cz, R, mirror);
  const body: Parts = {};
  for (const [y0, y1, k] of SEGMENTS) {
    const o = scaled(base, cz, k);
    put(body, 'steel', extrude(o, y0, y1));
    put(body, 'glass', bands(o, 0, cz, R * k, Math.max(y0, 6), y1));
    // A thin steel cornice at each setback.
    put(body, 'steel', extrude(scaled(base, cz, k * (1 + 0.25 / (R * k))), y1 - 0.8, y1 + 0.2));
    shapes.push({ kind: 'prism', outline: regularPolygon(0, cz, R * k, 16, 90 - POINT_DEG), bottom: y0, top: y1 + 0.2 });
  }
  const crown: Parts = {};
  for (const [y0, y1, r] of CROWN) {
    put(crown, 'spire', tube([0, y0, cz], [0, y1, cz], r, r * 0.92, { segments: 24, capStart: false, capEnd: true }));
    put(crown, 'glass', tube([0, y0 + 2, cz], [0, y1 - 2, cz], r * 1.01, r * 0.94, { segments: 24, capStart: false, capEnd: false }));
    put(crown, 'spire', tube([0, y1 - 0.6, cz], [0, y1, cz], r * 1.08, r * 1.08, { segments: 24 }));
    shapes.push({ kind: 'cylinder', base: [0, y0, cz], radius: r * 1.08, height: y1 - y0 });
  }
  const spire: Parts = {};
  put(spire, 'spire', tube([0, SPIRE_BASE, cz], [0, TOP, cz], 1.25, 0.12, { segments: 12, capStart: true, capEnd: true }));
  // The ring ball and the spire ball on the mast.
  put(spire, 'spire', ellipsoid([0, 414, cz], [2.6, 1.3, 2.6], 16, 6));
  put(spire, 'spire', ellipsoid([0, 424, cz], [1.6, 1.6, 1.6], 12, 6));
  shapes.push({ kind: 'frustum', base: [0, SPIRE_BASE, cz], height: TOP - SPIRE_BASE, radiusBottom: 2.6, radiusTop: 0.5 });
  // The annex on the north-west side, joined to the tower by a lower link.
  const annex: Parts = {};
  const [ax, az] = [ANNEX[0], cz + (mirror ? -ANNEX[1] : ANNEX[1])];
  const circle = regularPolygon(ax, az, ANNEX_R, 24, 0);
  put(annex, 'steel', extrude(circle, -4, ANNEX_TOP));
  put(annex, 'glass', bands(circle, ax, az, ANNEX_R, 6, ANNEX_TOP));
  const link: XZ[] = [
    [20, az - 8],
    [ax, az - 8],
    [ax, az + 8],
    [20, az + 8],
  ];
  put(annex, 'steel', extrude(link, -4, LINK_TOP));
  put(annex, 'glass', bands(link, (20 + ax) / 2, az, 9, 6, LINK_TOP));
  shapes.push({ kind: 'cylinder', base: [ax, -4, az], radius: ANNEX_R, height: ANNEX_TOP + 4 });
  shapes.push(boxShape([20, -4, az - 8], [ax, LINK_TOP, az + 8]));
  return { body, crown, spire, annex };
}

function skybridge(shapes: CollisionShape[]): { deck: Parts; arch: Parts } {
  const deck: Parts = {};
  const x0 = BRIDGE_X - BRIDGE_W / 2;
  const x1 = BRIDGE_X + BRIDGE_W / 2;
  put(deck, 'steel', box([x0, BRIDGE_BOTTOM, -BRIDGE_HALF], [x1, BRIDGE_TOP, BRIDGE_HALF]));
  for (const y of [BRIDGE_BOTTOM + 1.3, BRIDGE_BOTTOM + 5.9]) {
    put(deck, 'glass', box([x0 - 0.05, y, -BRIDGE_HALF + 3], [x1 + 0.05, y + 2.4, BRIDGE_HALF - 3]));
  }
  // The roof of the bridge: a shallow ridge.
  put(deck, 'steel', box([x0 - 0.3, BRIDGE_TOP - 0.4, -BRIDGE_HALF + 2], [x1 + 0.3, BRIDGE_TOP, BRIDGE_HALF - 2]));
  shapes.push(boxShape([x0 - 0.3, BRIDGE_BOTTOM, -BRIDGE_HALF], [x1 + 0.3, BRIDGE_TOP, BRIDGE_HALF]));
  // The arch: a pair of legs from level 29 of each tower to a bearing under mid-span.
  const arch: Parts = {};
  const apex: V3 = [BRIDGE_X, BRIDGE_BOTTOM - 1.2, 0];
  for (const side of [-1, 1]) {
    for (const dx of [-2.2, 2.2]) {
      const foot: V3 = [BRIDGE_X + dx, ARCH_FOOT_Y, side * ARCH_FOOT_Z];
      const top: V3 = [BRIDGE_X + dx * 0.35, apex[1], side * 1.2];
      put(arch, 'steel', tube(foot, top, 0.85, 0.7, { segments: 8 }));
      shapes.push(beamShape(foot, top, 1.8, 1.8, [0, 1, 0], undefined, 0.5));
    }
  }
  put(arch, 'steel', box([BRIDGE_X - 1.6, apex[1] - 0.6, -1.6], [BRIDGE_X + 1.6, BRIDGE_BOTTOM, 1.6]));
  return { deck, arch };
}

function generate(): { model: Model; shapes: CollisionShape[] } {
  const model = new Model('petronas-towers', PALETTE);
  const shapes: CollisionShape[] = [];
  const add = (name: string, pivot: V3, parts: Parts, crease = 40) => {
    model.add(model.node(name, pivot), parts as Record<string, Soup>, crease);
  };
  for (const n of [1, 2] as const) {
    const t = tower(n, shapes);
    const cz = n === 2 ? TOWER_Z : -TOWER_Z;
    add(`tower${n}`, [0, 0, cz], t.body, 30);
    add(`crown${n}`, [0, 370, cz], t.crown, 50);
    add(`spire${n}`, [0, SPIRE_BASE, cz], t.spire, 50);
    add(`annex${n}`, [ANNEX[0], 0, cz], t.annex, 30);
  }
  const b = skybridge(shapes);
  add('skybridge', [BRIDGE_X, BRIDGE_BOTTOM, 0], b.deck, 30);
  add('arch', [BRIDGE_X, ARCH_FOOT_Y, 0], b.arch, 40);
  return { model, shapes };
}

let generated: { model: Model; shapes: CollisionShape[] } | null = null;
function once(): { model: Model; shapes: CollisionShape[] } {
  generated ??= generate();
  return generated;
}

/** Plaza level around the towers (metres above sea level): the 30 m data holds the towers and the podium as mounds (34-79 m). */
const PLAZA_MSL = 42;

const SITE: [number, number][] = [
  [-34, -86],
  [58, -86],
  [58, 86],
  [-34, 86],
];

const terrain: LandmarkTerrainZone[] = [{ shape: { kind: 'polygon', points: SITE }, mode: 'flatten', heightMslM: PLAZA_MSL, blendM: 25 }];

const exclusion: LandmarkExclusion[] = [
  { kind: 'circle', centre: [0, -TOWER_Z], radiusM: 31 },
  { kind: 'circle', centre: [0, TOWER_Z], radiusM: 31 },
  { kind: 'circle', centre: [ANNEX[0], -TOWER_Z + ANNEX[1]], radiusM: 13 },
  { kind: 'circle', centre: [ANNEX[0], TOWER_Z - ANNEX[1]], radiusM: 13 },
  {
    kind: 'polygon',
    points: [
      [-10, -30],
      [5, -30],
      [5, 30],
      [-10, 30],
    ],
  },
];

const dimensions: PublishedDimension[] = [
  { what: 'height to the tip of the spire', valueM: TOP, toleranceM: 0.5, measure: { kind: 'max', axis: 'y' }, source: WIKI },
  { what: 'antenna spire', valueM: 46.4, toleranceM: 0.5, measure: { kind: 'extent', axis: 'y', node: 'spire1' }, source: WIKI },
  { what: 'skybridge height above the ground', valueM: 170, toleranceM: 0.5, measure: { kind: 'min', axis: 'y', node: 'skybridge' }, source: WIKI },
  { what: 'skybridge length', valueM: 58.4, toleranceM: 0.5, measure: { kind: 'extent', axis: 'z', node: 'skybridge' }, source: WIKI },
  { what: 'tower width at the base (Tower 1)', valueM: 57.3, toleranceM: 1.5, measure: { kind: 'extent', axis: 'x', node: 'tower1' }, source: OSM },
  { what: 'distance between the towers', valueM: 107, toleranceM: 1.5, measure: { kind: 'distance', nodes: ['spire1', 'spire2'] }, source: OSM },
];

const definition: LandmarkDefinition = {
  id: 'petronas-towers',
  anchor: { latDeg: 3.157919, lonDeg: 101.7117916 },
  anchorNote:
    'Midway between the two towers (OpenStreetMap building parts: Tower 1 centre 19.4 m west and 32.6 m south, Tower 2 ' +
    '62.0 m east and 36.8 m north of the list coordinate), 21.4 m east-north-east of the list coordinate.',
  headingDeg: 49.55,
  headingNote: 'Bearing from the centre of Tower 1 to the centre of Tower 2 (OpenStreetMap parts, 107.0 m apart): the skybridge runs along +Z.',
  build: () => once().model,
  get collision() {
    return once().shapes;
  },
  exclusion,
  terrain,
  placement: {
    samples: [
      [-25, 0],
      [-25, -60],
      [-25, 60],
      [50, 0],
    ],
    rule: 'median',
    baseY: 0,
    parts: [],
  },
  sources: [
    { label: 'Petronas Towers (Wikipedia): 451.9 m, spire 46.4 m, top floor 375 m, skybridge on levels 41-42 at 170 m, 58.4 m long, arch legs 51 m from level 29', url: WIKI },
    { label: 'OpenStreetMap (via OpenFreeMap tiles): tower, annex and skybridge parts with heights, positions and orientation', url: OSM },
  ],
  dimensions,
};

export default definition;
