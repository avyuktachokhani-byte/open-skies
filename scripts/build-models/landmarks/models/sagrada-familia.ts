/**
 * The Basílica de la Sagrada Família, Barcelona, as it stands at the end of 2026: the Latin
 * cross (nave 45 m wide with five aisles, transept of three, the apse with its chapels and the two
 * sacristies), the Tower of Jesus Christ completed on 20 February 2026 at 172.5 m with its white
 * four-armed cross, the four towers of the Evangelists (135 m) and the Tower of the Virgin Mary
 * (138 m) with its star, and the eight apostles' bell towers of the Nativity (north-east) and
 * Passion (south-west) facades with their mosaic pinnacles. The Glory facade (south-east) is
 * still being built: its four towers do not exist yet and are not modelled; the nave ends in its
 * plain wall.
 *
 * Model frame: +Z along the nave toward the Glory facade (bearing 135.4, south-east), +X toward
 * the Nativity facade (north-east), origin at the centre of the Tower of Jesus Christ on the
 * levelled ground.
 */
import { Model } from '../../lib/model';
import { box, extrude, revolve, tube } from '../../lib/primitives';
import { Soup } from '../../lib/soup';
import type { V3 } from '../../lib/vec';
import { dressFacade, gableRoof, regularPolygon, type XZ } from '../architecture';
import { boxShape } from '../parts';
import type { CollisionShape, LandmarkDefinition, LandmarkTerrainZone, PublishedDimension } from '../types';

const PALETTE = {
  stone: { color: '#c2b195', metallic: 0, roughness: 0.92 },
  stoneDark: { color: '#8f7f67', metallic: 0, roughness: 0.95 },
  stoneLight: { color: '#ddd5c4', metallic: 0, roughness: 0.85 },
  ceramic: { color: '#f0eee8', metallic: 0.05, roughness: 0.35 },
  glass: { color: '#46525c', metallic: 0.2, roughness: 0.3 },
  shadow: { color: '#3b342c', metallic: 0, roughness: 0.95 },
  red: { color: '#b3392d', metallic: 0.1, roughness: 0.5 },
  gold: { color: '#cfa846', metallic: 0.7, roughness: 0.35 },
  roof: { color: '#a1927b', metallic: 0, roughness: 0.9 },
};
type Mat = keyof typeof PALETTE;
type Parts = Partial<Record<Mat, Soup>>;

const WIKI = 'https://en.wikipedia.org/wiki/Sagrada_Fam%C3%ADlia';
const BOOKLET = 'https://sagradafamilia.org/documents/20142/1693659/SF_Booklet_10_20260227_digital_AF.pdf/b2061581-3ab8-b179-44b6-7825004f4162';
const OSM = 'https://www.openstreetmap.org/#map=18/41.4036/2.1744';

const GROUND_MSL = 46;

/** Plan: nave and transept half-widths, crossing, apse, the Glory end wall, the transept facades. */
const NAVE_HALF = 22.5;
const CENTRAL_HALF = 7.5;
const TRANSEPT_HALF = 15;
const GLORY_Z = 51.5;
const APSE_Z = -15;
const APSE_R = 22.5;
const FACADE_X = 31;
const AISLE_TOP = 34;
const NAVE_TOP = 58;
const NAVE_RIDGE = 64;

/** Towers. */
const JESUS = 172.5;
const MARY = 138;
const MARY_Z = -23;
const EVANGELIST = 135;
const EVANGELIST_AT = 10.8;
/** Apostles' towers: [x, z, height] (OpenStreetMap positions and heights). */
const NATIVITY: readonly (readonly [number, number, number])[] = [
  [34.5, 15.2, 98.5],
  [34.2, 7.6, 107],
  [33.9, -7.6, 107],
  [34.1, -15.2, 98.5],
];
const PASSION: readonly (readonly [number, number, number])[] = [
  [-36.0, 14.3, 107],
  [-35.6, 7.2, 112],
  [-35.9, -7.0, 112],
  [-36.4, -14.0, 107],
];

function put(parts: Parts, mat: Mat, s: Soup): void {
  const cur = parts[mat];
  if (cur) cur.append(s);
  else parts[mat] = s;
}

function mats(parts: Parts): Map<string, Soup> {
  return new Map(Object.entries(parts).filter((e): e is [string, Soup] => e[1] !== undefined));
}

/** Revolve an (r, y) profile about the vertical through (cx, cz). */
function turn(profile: readonly (readonly [number, number])[], cx: number, cz: number, segments: number, sweep = Math.PI * 2, start = 0): Soup {
  return revolve(
    profile.map(([r, y]) => [y, r] as [number, number]),
    [cx, 0, cz],
    [0, 1, 0],
    segments,
    sweep,
    start,
    [1, 0, 0],
  );
}

/** Small slender pinnacle (the 'fruit' finials of the roofs). */
function pinnacle(x: number, y: number, z: number, h: number, mat: Mat, parts: Parts): void {
  put(parts, mat, extrude(regularPolygon(x, z, h * 0.12, 6), y, y + h * 0.7, [], 0.5));
  put(parts, 'red', extrude(regularPolygon(x, z, h * 0.07, 6), y + h * 0.7, y + h, [], 0));
}

/**
 * A spindle-shaped bell tower (apostles, evangelists): a round shaft slightly tapering, a
 * parabolic head, dark perforations in a spiral, and the pinnacle.
 */
function spindle(parts: Parts, x: number, z: number, r: number, base: number, h: number, mat: Mat, finial: 'mosaic' | 'symbol'): void {
  const shoulder = base + (h - base) * 0.66;
  const neck = base + (h - base) * 0.84;
  const prof: [number, number][] = [
    [r, base - 1],
    [r * 0.9, shoulder],
    [r * 0.74, shoulder + (neck - shoulder) * 0.4],
    [r * 0.46, shoulder + (neck - shoulder) * 0.75],
    [r * 0.22, neck],
    [0, neck + 0.2],
  ];
  put(parts, mat, turn(prof, x, z, 12));
  // Perforations: a spiral of dark slits up the shaft.
  const turns = 5;
  const n = 30;
  for (let i = 0; i < n; i++) {
    const t = i / n;
    const y = base + 6 + t * (shoulder - base - 8);
    const a = 2 * Math.PI * turns * t;
    const rr = r * (1 - 0.08 * t) + 0.03;
    const nrm: V3 = [Math.cos(a), 0, Math.sin(a)];
    const tg: V3 = [-nrm[2] * 0.45, 0, nrm[0] * 0.45];
    const c: V3 = [x + nrm[0] * rr, y, z + nrm[2] * rr];
    put(parts, 'shadow', new Soup().quad([c[0] - tg[0], y, c[2] - tg[2]], [c[0] + tg[0], y, c[2] + tg[2]], [c[0] + tg[0], y + 2.6, c[2] + tg[2]], [c[0] - tg[0], y + 2.6, c[2] - tg[2]]).orientToward(nrm));
  }
  const fh = h - neck;
  if (finial === 'mosaic') {
    // The bishop's pinnacle: a hexagonal shaft, a cross of four lobes, the white ball with its gold cross.
    put(parts, 'ceramic', extrude(regularPolygon(x, z, r * 0.32, 6), neck, neck + fh * 0.55, [], 0.7));
    for (const [dx, dz] of [
      [1, 0],
      [0, 1],
      [-1, 0],
      [0, -1],
    ]) {
      put(parts, 'red', box([x + dx * r * 0.45 - 0.45, neck + fh * 0.4, z + dz * r * 0.45 - 0.45], [x + dx * r * 0.45 + 0.45, neck + fh * 0.62, z + dz * r * 0.45 + 0.45]));
    }
    put(parts, 'ceramic', turn(ballProfile(neck + fh * 0.72, r * 0.3), x, z, 10));
    put(parts, 'gold', tube([x, neck + fh * 0.55, z], [x, h, z], 0.32, 0.12, { segments: 5 }));
    put(parts, 'gold', box([x - 0.9, h - 2.2, z - 0.15], [x + 0.9, h - 1.8, z + 0.15]));
  } else {
    put(parts, 'ceramic', extrude(regularPolygon(x, z, r * 0.45, 8), neck - 2, neck + fh * 0.65, [], 0.55));
    put(parts, 'gold', turn(ballProfile(neck + fh * 0.75, r * 0.35), x, z, 10));
    put(parts, 'ceramic', tube([x, neck + fh * 0.85, z], [x, h, z], r * 0.18, 0.1, { segments: 6 }));
  }
}

/** A ball of radius r centred at y, as an (r, y) profile. */
function ballProfile(y: number, r: number): [number, number][] {
  return Array.from({ length: 7 }, (_, i): [number, number] => {
    const t = -Math.PI / 2 + (Math.PI * i) / 6;
    return [r * Math.cos(t), y + r * Math.sin(t)];
  });
}

function towerShapes(shapes: CollisionShape[], x: number, z: number, r: number, base: number, h: number): void {
  const shoulder = base + (h - base) * 0.66;
  shapes.push({ kind: 'cylinder', base: [x, base, z], radius: r, height: shoulder - base });
  shapes.push({ kind: 'frustum', base: [x, shoulder, z], height: h - shoulder, radiusBottom: r * 0.92, radiusTop: 0.3 });
}

/** The body: nave and aisles, transept arms, crossing, apse; windows, roofs, pinnacles. */
function body(shapes: CollisionShape[]): { nave: Parts; rest: Parts } {
  const nave: Parts = {};
  const p: Parts = {};
  // Nave with its aisles (to the Glory end wall) and the apse.
  const naveRing: XZ[] = [
    [NAVE_HALF, GLORY_Z],
    [-NAVE_HALF, GLORY_Z],
    [-NAVE_HALF, APSE_Z],
  ];
  for (let i = 1; i < 12; i++) {
    const t = Math.PI + (Math.PI * i) / 12;
    naveRing.push([APSE_R * Math.cos(t) * (NAVE_HALF / APSE_R), APSE_Z + APSE_R * Math.sin(t)]);
  }
  naveRing.push([NAVE_HALF, APSE_Z]);
  put(nave, 'stone', extrude(naveRing, -6, AISLE_TOP));
  const dress = dressFacade(naveRing, {
    top: AISLE_TOP - 1,
    base: -6,
    bay: 7.5,
    buttressWidth: 1.6,
    buttressDepth: 1.0,
    pinnacle: 7,
    windows: [
      [6, 15],
      [19, 30],
    ],
    windowFrac: 0.42,
    minEdge: 3,
  });
  put(nave, 'stone', dress.stone);
  put(nave, 'glass', dress.glass);
  // Transept arms between the crossing and the two facades.
  for (const s of [-1, 1]) {
    const x0 = s * NAVE_HALF;
    const x1 = s * FACADE_X;
    const arm: XZ[] = [
      [x0, -TRANSEPT_HALF],
      [x1, -TRANSEPT_HALF],
      [x1, TRANSEPT_HALF],
      [x0, TRANSEPT_HALF],
    ];
    put(p, 'stone', extrude(arm, -6, AISLE_TOP));
    put(p, 'stone', extrude([[x0, -CENTRAL_HALF], [x1, -CENTRAL_HALF], [x1, CENTRAL_HALF], [x0, CENTRAL_HALF]], AISLE_TOP, NAVE_TOP));
    put(p, 'roof', gableRoof(Math.min(x0, x1), Math.max(x0, x1), -CENTRAL_HALF - 0.5, CENTRAL_HALF + 0.5, NAVE_TOP, NAVE_RIDGE, 'x'));
    shapes.push(boxShape([Math.min(x0, x1), 0, -TRANSEPT_HALF], [Math.max(x0, x1), AISLE_TOP, TRANSEPT_HALF]));
    shapes.push(boxShape([Math.min(x0, x1), AISLE_TOP, -CENTRAL_HALF], [Math.max(x0, x1), NAVE_TOP + 3, CENTRAL_HALF]));
  }
  // Central nave above the aisles: clerestory with tall windows, the roof, the row of lanterns.
  const clere: XZ[] = [
    [CENTRAL_HALF, GLORY_Z],
    [-CENTRAL_HALF, GLORY_Z],
    [-CENTRAL_HALF, APSE_Z],
    [CENTRAL_HALF, APSE_Z],
  ];
  put(nave, 'stoneLight', extrude(clere, AISLE_TOP, NAVE_TOP));
  const cd = dressFacade(clere, { top: NAVE_TOP - 1, base: AISLE_TOP, bay: 7.5, buttressWidth: 1.2, buttressDepth: 0.8, pinnacle: 5, windows: [[38, 54]], windowFrac: 0.5, minEdge: 6 });
  put(nave, 'stoneLight', cd.stone);
  put(nave, 'glass', cd.glass);
  put(nave, 'roof', gableRoof(-CENTRAL_HALF, CENTRAL_HALF, TRANSEPT_HALF, GLORY_Z + 0.5, NAVE_TOP, NAVE_RIDGE, 'z', 0.5));
  for (let z = TRANSEPT_HALF + 5; z < GLORY_Z - 2; z += 7.5) pinnacle(0, NAVE_RIDGE - 1, z, 9, 'stoneLight', nave);
  // The apse: the high hyperboloid vault under the Mary tower, ringed by pinnacles.
  put(nave, 'stoneLight', turn([[16, AISLE_TOP - 1], [15, 52], [12, 62], [9.5, 68]], 0, APSE_Z, 20, Math.PI, 0));
  for (let k = 0; k < 7; k++) {
    const t = (Math.PI * (k + 0.5)) / 7;
    pinnacle(Math.cos(t) * 19.5, AISLE_TOP - 1, APSE_Z - Math.sin(t) * 19.5, 14, 'stone', nave);
  }
  // Apse chapels: a ring of seven small polygonal chapels with pointed roofs.
  for (let k = 0; k < 7; k++) {
    const t = (Math.PI * (k + 0.5)) / 7;
    const cx = Math.cos(t) * (NAVE_HALF + 2.5);
    const cz = APSE_Z - Math.sin(t) * (NAVE_HALF + 2.5);
    put(p, 'stoneDark', extrude(regularPolygon(cx, cz, 4.2, 6), -6, 16));
    put(p, 'stoneDark', extrude(regularPolygon(cx, cz, 4.2, 6), 16, 24, [], 0.15));
  }
  // The two sacristies at the corners behind the apse, with their domes of hyperboloids.
  for (const s of [-1, 1]) {
    const cx = s * 28.7;
    const cz = -42.5;
    put(p, 'stone', extrude(regularPolygon(cx, cz, 13.4, 4, 45), -6, 18));
    put(p, 'stoneLight', turn([[9.2, 18], [8.4, 26], [6.0, 33], [3.4, 38], [0, 40]], cx, cz, 12));
    put(p, 'ceramic', tube([cx, 39.5, cz], [cx, 46, cz], 0.9, 0.2, { segments: 6 }));
    shapes.push(boxShape([cx - 9.5, 0, cz - 9.5], [cx + 9.5, 18, cz + 9.5]));
    shapes.push({ kind: 'frustum', base: [cx, 18, cz], height: 22, radiusBottom: 9.2, radiusTop: 0.5 });
  }
  // The crossing block, up to the bases of the central towers.
  put(p, 'stoneLight', extrude(regularPolygon(0, 0, 20.5, 12, 15), AISLE_TOP, 66, [], 0.88));
  const cross = dressFacade(regularPolygon(0, 0, 18.5, 12, 15), { top: 64, base: AISLE_TOP, bay: 4.8, buttressWidth: 0.9, buttressDepth: 0.5, windows: [[44, 58]], windowFrac: 0.4, minEdge: 3 });
  put(p, 'stoneLight', cross.stone);
  put(p, 'glass', cross.glass);
  shapes.push(boxShape([-NAVE_HALF, 0, APSE_Z], [NAVE_HALF, AISLE_TOP, GLORY_Z]));
  shapes.push({ kind: 'cylinder', base: [0, 0, APSE_Z], radius: NAVE_HALF, height: AISLE_TOP });
  shapes.push(boxShape([-CENTRAL_HALF, AISLE_TOP, TRANSEPT_HALF], [CENTRAL_HALF, NAVE_TOP + 3, GLORY_Z]));
  shapes.push({ kind: 'cylinder', base: [0, AISLE_TOP, 0], radius: 20.5, height: 66 - AISLE_TOP });
  shapes.push({ kind: 'frustum', base: [0, AISLE_TOP, APSE_Z], height: 68 - AISLE_TOP, radiusBottom: 16, radiusTop: 9.5 });
  return { nave, rest: p };
}

/** The Nativity and Passion facades: porches between the towers, the sculpted gables. */
function facades(shapes: CollisionShape[]): Parts {
  const p: Parts = {};
  for (const s of [-1, 1]) {
    const mat: Mat = s > 0 ? 'stoneDark' : 'stone';
    const x0 = s * FACADE_X;
    const x1 = s * (FACADE_X + 5);
    const lo = Math.min(x0, x1);
    const hi = Math.max(x0, x1);
    put(p, mat, box([lo, -6, -16], [hi, 24, 16]));
    // Three portals, the central one tallest, each crowned by a gable.
    for (const [zc, w, h] of [
      [0, 4.2, 18],
      [-11.4, 2.6, 13],
      [11.4, 2.6, 13],
    ] as const) {
      const fx = s * (FACADE_X + 5.05);
      put(p, 'shadow', new Soup().quad([fx, 0, zc - w], [fx, 0, zc + w], [fx, h, zc + w], [fx, h, zc - w]).orientToward([s, 0, 0]));
      const g = new Soup();
      const a: V3 = [s * (FACADE_X + 5.4), 24, zc - w - 1.5];
      const b: V3 = [s * (FACADE_X + 5.4), 24, zc + w + 1.5];
      const c: V3 = [s * (FACADE_X + 5.4), 24 + (zc === 0 ? 22 : 12), zc];
      const a2: V3 = [s * (FACADE_X + 3.4), 24, zc - w - 1.5];
      const b2: V3 = [s * (FACADE_X + 3.4), 24, zc + w + 1.5];
      const c2: V3 = [s * (FACADE_X + 3.4), c[1], zc];
      g.tri(a, b, c).tri(b2, a2, c2).quad(a, c, c2, a2).quad(c, b, b2, c2).quad(b, a, a2, b2);
      put(p, mat, g.orientOutward());
    }
    shapes.push(boxShape([lo, 0, -16], [hi + (s > 0 ? 0.5 : 0), 24, 16]));
    shapes.push(boxShape([s > 0 ? FACADE_X + 3.4 : -FACADE_X - 5.4, 24, -3], [s > 0 ? FACADE_X + 5.4 : -FACADE_X - 3.4, 46, 3]));
  }
  // The Glory facade: the plain end wall of the nave while it is being built.
  put(p, 'stoneLight', box([-NAVE_HALF, -6, GLORY_Z], [NAVE_HALF, 30, GLORY_Z + 3]));
  return p;
}

function generate(): { model: Model; shapes: CollisionShape[] } {
  const model = new Model('sagrada-familia', PALETTE);
  const shapes: CollisionShape[] = [];
  const b = body(shapes);
  const church = model.node('church', [0, 30, 0]);
  model.add(model.node('nave', [0, 30, 15], church), mats(b.nave), 35);
  model.add(church, mats(b.rest), 35);
  model.add(model.node('facades', [0, 15, 0], church), mats(facades(shapes)), 35);
  // Apostles' towers.
  for (const [name, list, mat] of [
    ['nativity', NATIVITY, 'stoneDark'],
    ['passion', PASSION, 'stone'],
  ] as const) {
    const outer: Parts = {};
    const inner: Parts = {};
    list.forEach(([x, z, h], i) => {
      spindle(i === 0 || i === 3 ? outer : inner, x, z, 3.7, -6, h, mat, 'mosaic');
      towerShapes(shapes, x, z, 3.7, 0, h);
    });
    const node = model.node(`${name}-towers`, [list[0][0], 50, 0]);
    model.add(node, mats(inner), 40);
    model.add(model.node(`${name}-outer-towers`, [list[0][0], 50, 0], node), mats(outer), 40);
  }
  // The four Evangelists.
  const ev: Parts = {};
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      spindle(ev, sx * EVANGELIST_AT, sz * EVANGELIST_AT, 3.7, 50, EVANGELIST, 'stoneLight', 'symbol');
      towerShapes(shapes, sx * EVANGELIST_AT, sz * EVANGELIST_AT, 3.7, 60, EVANGELIST);
    }
  }
  model.add(model.node('evangelists', [0, 100, 0]), mats(ev), 40);
  // The Virgin Mary, over the apse, with its star.
  const mary: Parts = {};
  put(mary, 'stoneLight', turn([[8.6, 55], [8.0, 90], [6.6, 112], [4.4, 122], [2.2, 127.5], [0, 128.2]], 0, MARY_Z, 16));
  for (let i = 0; i < 24; i++) {
    const t = i / 24;
    const a = 2 * Math.PI * 4 * t;
    const y = 70 + t * 45;
    const rr = 8.6 - 2.4 * t + 0.04;
    const n: V3 = [Math.cos(a), 0, Math.sin(a)];
    const tg: V3 = [-n[2] * 0.6, 0, n[0] * 0.6];
    put(mary, 'glass', new Soup().quad([n[0] * rr - tg[0], y, MARY_Z + n[2] * rr - tg[2]], [n[0] * rr + tg[0], y, MARY_Z + n[2] * rr + tg[2]], [n[0] * rr + tg[0], y + 3, MARY_Z + n[2] * rr + tg[2]], [n[0] * rr - tg[0], y + 3, MARY_Z + n[2] * rr - tg[2]]).orientToward(n));
  }
  // The star: twelve points (glass and steel) about a centre 3.75 m below the top.
  const sc: V3 = [0, MARY - 3.75, MARY_Z];
  for (let k = 0; k < 6; k++) {
    const t = (Math.PI * k) / 6;
    const d: V3 = [Math.cos(t), 0, Math.sin(t)];
    put(mary, 'ceramic', tube([sc[0] - d[0] * 3.75, sc[1], sc[2] - d[2] * 3.75], [sc[0] + d[0] * 3.75, sc[1], sc[2] + d[2] * 3.75], 0.35, 0.35, { segments: 4 }));
  }
  put(mary, 'ceramic', tube([0, 127.5, MARY_Z], [0, MARY, MARY_Z], 0.45, 0.15, { segments: 4 }));
  model.add(model.node('tower-of-mary', [0, 100, MARY_Z]), mats(mary), 40);
  shapes.push({ kind: 'cylinder', base: [0, 55, MARY_Z], radius: 8.6, height: 112 - 55 });
  shapes.push({ kind: 'frustum', base: [0, 112, MARY_Z], height: MARY - 112, radiusBottom: 6.6, radiusTop: 1.5 });
  // The Tower of Jesus Christ: ribbed shaft (completed at 142.5 m in 2024), the crowning, the cross.
  const jc: Parts = {};
  const shaft: [number, number][] = [
    [12.5, 60],
    [11.6, 95],
    [10.2, 118],
    [8.4, 135],
    [6.8, 142.5],
    [5.4, 149],
    [3.4, 154],
    [2.2, 155.6],
    [0, 155.8],
  ];
  put(jc, 'stoneLight', turn(shaft, 0, 0, 18));
  for (let k = 0; k < 18; k++) {
    const t = (2 * Math.PI * (k + 0.5)) / 18;
    const n: V3 = [Math.cos(t), 0, Math.sin(t)];
    for (const [y0, y1, r0, r1] of [
      [98, 115, 11.5, 10.3],
      [120, 133, 10.0, 8.6],
    ] as const) {
      const tg: V3 = [-n[2] * 0.7, 0, n[0] * 0.7];
      put(jc, 'glass', new Soup().quad([n[0] * (r0 + 0.05) - tg[0], y0, n[2] * (r0 + 0.05) - tg[2]], [n[0] * (r0 + 0.05) + tg[0], y0, n[2] * (r0 + 0.05) + tg[2]], [n[0] * (r1 + 0.05) + tg[0], y1, n[2] * (r1 + 0.05) + tg[2]], [n[0] * (r1 + 0.05) - tg[0], y1, n[2] * (r1 + 0.05) - tg[2]]).orientToward(n));
    }
  }
  put(jc, 'ceramic', turn([[6.9, 142.3], [6.9, 143.2], [5.6, 143.2]], 0, 0, 18));
  // The cross: 17 m of white glazed ceramic and glass, four horizontal arms 13.5 m across.
  const cb = JESUS - 17;
  put(jc, 'ceramic', box([-1.3, cb, -1.3], [1.3, JESUS, 1.3]));
  put(jc, 'ceramic', box([-6.75, JESUS - 6.2, -1.0], [6.75, JESUS - 4.2, 1.0]));
  put(jc, 'ceramic', box([-1.0, JESUS - 6.2, -6.75], [1.0, JESUS - 4.2, 6.75]));
  put(jc, 'glass', box([-1.35, cb + 2, -1.35], [1.35, cb + 4, 1.35]));
  model.add(model.node('tower-of-jesus', [0, 120, 0]), mats(jc), 40);
  shapes.push({ kind: 'frustum', base: [0, 60, 0], height: 82.5, radiusBottom: 12.5, radiusTop: 6.8 });
  shapes.push({ kind: 'frustum', base: [0, 142.5, 0], height: 13.3, radiusBottom: 6.8, radiusTop: 1.5 });
  shapes.push(boxShape([-1.3, cb, -1.3], [1.3, JESUS, 1.3]));
  shapes.push(boxShape([-6.75, JESUS - 6.2, -1.0], [6.75, JESUS - 4.2, 1.0]));
  shapes.push(boxShape([-1.0, JESUS - 6.2, -6.75], [1.0, JESUS - 4.2, 6.75]));
  return { model, shapes };
}

let generated: { model: Model; shapes: CollisionShape[] } | null = null;
function once(): { model: Model; shapes: CollisionShape[] } {
  generated ??= generate();
  return generated;
}

/** The building with its porches and sacristies, plus a margin. */
const FOOTPRINT: [number, number][] = [
  [44, -20],
  [44, 20],
  [26, 20],
  [26, 58],
  [-26, 58],
  [-26, 20],
  [-45, 20],
  [-45, -20],
  [-44, -58],
  [44, -58],
];

const terrain: LandmarkTerrainZone[] = [
  // The basilica stands on a levelled platform; the data (a surface model) holds it as a mound
  // and the streets around fall from 50 m (Provença, north-west) to 41-45 m (Marina, Mallorca).
  // The floor is put at 46 m, the median of the streets on the four sides.
  { shape: { kind: 'polygon', points: FOOTPRINT }, mode: 'flatten', heightMslM: GROUND_MSL, blendM: 22 },
];

const dimensions: PublishedDimension[] = [
  { what: 'height of the Tower of Jesus Christ with its cross (172.5 m, completed February 2026)', valueM: 172.5, toleranceM: 0.5, measure: { kind: 'max', axis: 'y', node: 'tower-of-jesus' }, source: WIKI },
  { what: 'height of the Tower of the Virgin Mary (138 m)', valueM: 138, toleranceM: 0.5, measure: { kind: 'max', axis: 'y', node: 'tower-of-mary' }, source: BOOKLET },
  { what: 'height of the towers of the Evangelists (135 m)', valueM: 135, toleranceM: 0.5, measure: { kind: 'max', axis: 'y', node: 'evangelists' }, source: BOOKLET },
  { what: "lowest of the apostles' towers (98.5 m), the outer towers of the Nativity facade", valueM: 98.5, toleranceM: 0.5, measure: { kind: 'max', axis: 'y', node: 'nativity-outer-towers' }, source: BOOKLET },
  { what: 'length of the church, apse to the Glory end wall (90 m inside; the walls outside it)', valueM: 90, toleranceM: 2.5, measure: { kind: 'extent', axis: 'z', node: 'nave' }, source: WIKI },
];

const definition: LandmarkDefinition = {
  id: 'sagrada-familia',
  anchor: { latDeg: 41.4035892, lonDeg: 2.1743461 },
  anchorNote: 'Centre of the Tower of Jesus Christ (OpenStreetMap outline), 4.6 m from the list coordinate.',
  headingDeg: 135.4,
  headingNote: "Perpendicular to the line through the middles of the Passion and Nativity facades' apostle towers (OpenStreetMap): the axis of the nave, toward the Glory facade.",
  build: () => once().model,
  get collision() {
    return once().shapes;
  },
  exclusion: [{ kind: 'polygon', points: FOOTPRINT }],
  terrain,
  placement: {
    samples: [
      [0, 30],
      [0, -30],
      [30, 0],
      [-30, 0],
      [20, -50],
      [-20, -50],
    ],
    rule: 'median',
    baseY: 0,
    parts: [],
  },
  sources: [
    { label: 'Sagrada Família (Wikipedia): Tower of Jesus Christ 172.5 m (20 February 2026), 90 x 60 m, nave 45 m wide, vaults 45/30/60/75 m, Glory facade incomplete', url: WIKI },
    { label: 'Basílica de la Sagrada Família, visitor booklet (2026): Mary 138 m with its star, Evangelists 135 m, apostles 98.5-120 m', url: BOOKLET },
    { label: 'OpenStreetMap (via OpenFreeMap tiles): positions and heights of the towers, the outline of the church and sacristies', url: OSM },
  ],
  dimensions,
};

export default definition;
