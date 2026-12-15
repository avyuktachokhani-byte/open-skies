/**
 * Tower Bridge, London (1886-1894): a combined bascule and suspension bridge over the Thames.
 * Two 65 m Gothic towers of granite and Portland stone stand on boat-shaped piers 61 m apart;
 * the two bascules of the central span are drawn down (closed), 8.8 m above the river; the two
 * high-level walkways join the towers 44 m above the river; the 82 m side spans hang from
 * curved lattice chains between the towers and the abutment towers on the banks. Steelwork in
 * the light blue and white of the 2010 repainting.
 *
 * Model frame: +Z runs along the bridge toward the north bank (the Tower of London side,
 * bearing 22.8 degrees), +X to the west (upstream), origin on the river at mid-span. Heights
 * are metres above the river surface the terrain shows (y = 0); aircraft can fly under the
 * walkways, over the bascules, and under the side-span decks where the water allows it.
 */
import { Model } from '../../lib/model';
import { box, extrude } from '../../lib/primitives';
import { Soup } from '../../lib/soup';
import type { V3 } from '../../lib/vec';
import { arcadeWall, Frame, hippedRoof, prism, slabXY, spire, type XZ } from '../architecture';
import { beam, beamShape, boxShape, latticePanel } from '../parts';
import type { CollisionShape, LandmarkDefinition, PublishedDimension } from '../types';

const PALETTE = {
  /** Portland stone over a granite base. */
  stone: { color: '#d2ccbc', metallic: 0, roughness: 0.85 },
  granite: { color: '#9c9a94', metallic: 0, roughness: 0.9 },
  roof: { color: '#4d5560', metallic: 0.2, roughness: 0.6 },
  gold: { color: '#c9a548', metallic: 0.85, roughness: 0.35 },
  /** The 2010 colour scheme: light blue and white. */
  blue: { color: '#6f9fd2', metallic: 0.3, roughness: 0.5 },
  white: { color: '#eeeeea', metallic: 0.2, roughness: 0.5 },
  glass: { color: '#2e3a46', metallic: 0.5, roughness: 0.2 },
  asphalt: { color: '#3d3e40', metallic: 0, roughness: 0.95 },
};
type Mat = keyof typeof PALETTE;
type Parts = Partial<Record<Mat, Soup>>;

const WIKI = 'https://en.wikipedia.org/wiki/Tower_Bridge';
const TBX = 'https://www.towerbridge.org.uk/discover/history';
const OSM = 'https://www.openstreetmap.org/#map=18/51.5055/-0.0754';

/** Pier faces: the 61 m central span runs between z = -30.5 and 30.5 (OpenStreetMap piers). */
const PIER_IN = 30.5;
const PIER_OUT = 51.8;
const PIER_HALF_X = 28.5;
/** Tower bodies (OpenStreetMap): 20.2 m across the bridge, 10.6 m along it, centred at z = +-41.5. */
const TOWER_Z = 41.5;
const TOWER_HX = 10.1;
const TOWER_HZ = 5.3;
const TOWER_TOP = 65;
/** Walkways: two, 4 m wide, centred 7.3 m either side of the axis, floor 44 m above the river. */
const WALK_X = 7.3;
const WALK_FLOOR = 44;
const WALK_TOP = 48.6;
/** Road surface over the bascules (closed: 29 ft = 8.8 m clearance) and on the side spans. */
const BASCULE_UNDER = 8.8;
const ROAD = 10.3;
const ROAD_ABUT = 9.6;
const ROAD_END = 8.6;
/** Abutment towers (OpenStreetMap), road ends on the banks. */
const ABUT_IN = 134.5;
const ABUT_OUT = 142.2;
const ABUT_HX = 10.8;
const ABUT_TOP = 30;
const END_Z = 163;
/** Deck: 60 ft (18.3 m) between the parapets on the side spans, 49 ft (14.9 m) over the bascules. */
const DECK_HALF = 9.15;
const BASCULE_HALF = 7.45;
/** Side-span chains: in the planes x = +-CHAIN_X, from the towers' tops down to the abutments. */
const CHAIN_X = 9.7;

function put(parts: Parts, mat: Mat, s: Soup): void {
  const cur = parts[mat];
  if (cur) cur.append(s);
  else parts[mat] = s;
}

function mats(parts: Parts): Map<string, Soup> {
  return new Map(Object.entries(parts).filter((e): e is [string, Soup] => e[1] !== undefined));
}

/** A dark pointed window on a face (local frame: the face at local z, facing +Z). */
function lancet(f: Frame, x: number, y0: number, y1: number, w: number, z: number, mat: Soup): void {
  const half = w / 2;
  const spring = y1 - half * 1.3;
  const pts: XZ[] = [
    [x - half, y0],
    [x + half, y0],
    [x + half, spring],
    [x + half * 0.55, spring + half * 0.9],
    [x, y1],
    [x - half * 0.55, spring + half * 0.9],
    [x - half, spring],
  ];
  mat.append(f.place(slabXY(pts, z - 0.1, z + 0.06)));
}

function tower(side: -1 | 1, shapes: CollisionShape[]): Parts {
  const p: Parts = {};
  const zc = side * TOWER_Z;
  const pc = (side * (PIER_IN + PIER_OUT)) / 2;
  const ph = (PIER_OUT - PIER_IN) / 2;
  // Boat-shaped pier with cutwaters up- and downstream.
  const pier: XZ[] = [
    [-PIER_HALF_X, pc],
    [-PIER_HALF_X + 7, pc - ph],
    [PIER_HALF_X - 7, pc - ph],
    [PIER_HALF_X, pc],
    [PIER_HALF_X - 7, pc + ph],
    [-PIER_HALF_X + 7, pc + ph],
  ];
  put(p, 'granite', extrude(pier, -5, 3.5));
  put(p, 'granite', extrude(pier.map(([x, z]): XZ => [x * 0.93, pc + (z - pc) * 0.9]), 3.5, 4.3));
  shapes.push({ kind: 'prism', outline: pier, bottom: -5, top: 4.3 });
  // Base of the tower from the pier to the road, then the storey with the road arch.
  const bx = TOWER_HX + 1.5;
  const bz = TOWER_HZ + 1.3;
  put(p, 'granite', box([-bx, 4.3, zc - bz], [bx, ROAD - 0.4, zc + bz]));
  put(p, 'granite', box([-bx, ROAD - 0.4, zc - bz], [-BASCULE_HALF - 0.4, 13, zc + bz]));
  put(p, 'granite', box([BASCULE_HALF + 0.4, ROAD - 0.4, zc - bz], [bx, 13, zc + bz]));
  put(p, 'stone', arcadeWall(-TOWER_HX, TOWER_HX, zc, 2 * TOWER_HZ, ROAD - 0.4, 27, 1, (2 * BASCULE_HALF + 0.6) / (2 * TOWER_HX), 17, { segments: 12 }));
  put(p, 'asphalt', box([-BASCULE_HALF, ROAD - 0.4, zc - bz], [BASCULE_HALF, ROAD, zc + bz]));
  shapes.push(boxShape([-bx, 4.3, zc - bz], [bx, ROAD - 0.4, zc + bz]));
  shapes.push(boxShape([-bx, ROAD - 0.4, zc - bz], [-BASCULE_HALF - 0.4, 27, zc + bz]));
  shapes.push(boxShape([BASCULE_HALF + 0.4, ROAD - 0.4, zc - bz], [bx, 27, zc + bz]));
  shapes.push(boxShape([-TOWER_HX, 24.5, zc - TOWER_HZ], [TOWER_HX, 27, zc + TOWER_HZ]));
  // Upper body, string courses, corner turrets with their spirelets.
  put(p, 'stone', box([-TOWER_HX, 27, zc - TOWER_HZ], [TOWER_HX, 54, zc + TOWER_HZ]));
  for (const y of [27, 39.5, 52.5]) put(p, 'granite', box([-TOWER_HX - 0.3, y, zc - TOWER_HZ - 0.3], [TOWER_HX + 0.3, y + 0.9, zc + TOWER_HZ + 0.3]));
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const tx = sx * TOWER_HX;
      const tz = zc + sz * TOWER_HZ;
      put(p, 'stone', prism(tx, tz, 2.1, 4.3, 57, 8, 22.5));
      put(p, 'granite', prism(tx, tz, 2.35, 54, 55, 8, 22.5));
      put(p, 'roof', spire(tx, tz, 2.1, 57, 62.5, 8, 22.5));
      put(p, 'gold', spire(tx, tz, 0.25, 62.5, 63.6, 4, 45));
    }
  }
  // Main roof: a steep hipped roof with dormers, a central fleche and finial.
  put(p, 'roof', hippedRoof(-TOWER_HX + 0.4, TOWER_HX - 0.4, zc - TOWER_HZ + 0.4, zc + TOWER_HZ - 0.4, 54, 61));
  put(p, 'roof', spire(0, zc, 1.6, 60, 64.2, 4, 45));
  put(p, 'gold', spire(0, zc, 0.3, 64.2, TOWER_TOP, 4, 45));
  for (const sz of [-1, 1]) {
    for (const u of [-5, 0, 5]) {
      const f = new Frame(u, zc, sz > 0 ? 0 : 180);
      put(p, 'stone', f.place(slabXY([[-1.1, 54], [1.1, 54], [1.1, 56.2], [0, 57.6], [-1.1, 56.2]], TOWER_HZ - 2.2, TOWER_HZ - 0.4)));
    }
  }
  shapes.push(boxShape([-TOWER_HX - 2.1, 27, zc - TOWER_HZ - 2.1], [TOWER_HX + 2.1, 57, zc + TOWER_HZ + 2.1]));
  shapes.push({
    kind: 'prism',
    outline: [
      [-TOWER_HX, zc - TOWER_HZ],
      [TOWER_HX, zc - TOWER_HZ],
      [TOWER_HX, zc + TOWER_HZ],
      [-TOWER_HX, zc + TOWER_HZ],
    ],
    bottom: 57,
    top: 61,
    topScale: 0.45,
    taperCentre: [0, zc],
  });
  shapes.push({ kind: 'frustum', base: [0, 61, zc], height: TOWER_TOP - 61, radiusBottom: 1.6, radiusTop: 0.2 });
  // Windows: tall paired lancets on the up- and downstream faces (seen from the river), and
  // on the faces along the road above and below the walkways.
  const glass = new Soup();
  for (const sx of [-1, 1]) {
    const f = new Frame(0, zc, sx > 0 ? 270 : 90);
    for (const [y0, y1] of [
      [29.5, 37.5],
      [41.5, 50.5],
    ] as const) {
      for (const u of [-1.6, 1.6]) lancet(f, u, y0, y1, 1.9, TOWER_HX, glass);
    }
    for (const u of [-1.6, 1.6]) lancet(f, u, 16, 23, 1.6, TOWER_HX, glass);
  }
  for (const sz of [-1, 1]) {
    const f = new Frame(0, zc, sz > 0 ? 0 : 180);
    for (const u of [-5.2, 0, 5.2]) lancet(f, u, 29.5, 37.5, 1.8, TOWER_HZ, glass);
    for (const u of [-3.2, 3.2]) lancet(f, u, 49, 52, 1.4, TOWER_HZ, glass);
  }
  put(p, 'glass', glass);
  // Brackets under the walkways where they leave the tower.
  const inner = zc - side * TOWER_HZ;
  for (const sx of [-1, 1]) {
    for (const dx of [-1.6, 1.6]) {
      const x = sx * WALK_X + dx;
      put(p, 'blue', beam([x, WALK_FLOOR - 7, inner], [x, WALK_FLOOR, inner - side * 6.5], 0.5, 0.7));
    }
  }
  return p;
}

/** The two bascules, closed: decks, fascia girders, parapets. */
function bascules(shapes: CollisionShape[]): Parts {
  const p: Parts = {};
  for (const side of [-1, 1]) {
    const z0 = 0;
    const z1 = side * PIER_IN;
    const lo = Math.min(z0, z1);
    const hi = Math.max(z0, z1);
    put(p, 'blue', box([-BASCULE_HALF, BASCULE_UNDER, lo], [BASCULE_HALF, ROAD - 0.2, hi]));
    put(p, 'asphalt', box([-BASCULE_HALF + 0.6, ROAD - 0.2, lo], [BASCULE_HALF - 0.6, ROAD, hi]));
    for (const sx of [-1, 1]) {
      put(p, 'white', box([sx * BASCULE_HALF - (sx > 0 ? 0.6 : 0), ROAD - 0.2, lo], [sx * BASCULE_HALF + (sx < 0 ? 0.6 : 0), ROAD + 0.15, hi]));
      put(p, 'blue', box([sx * (BASCULE_HALF - 0.3) - 0.12, ROAD + 0.15, lo], [sx * (BASCULE_HALF - 0.3) + 0.12, ROAD + 1.2, hi]));
      put(p, 'white', box([sx * BASCULE_HALF - 0.08, BASCULE_UNDER + 0.2, lo], [sx * BASCULE_HALF + 0.08, BASCULE_UNDER + 0.5, hi]));
    }
    shapes.push(boxShape([-BASCULE_HALF, BASCULE_UNDER, lo], [BASCULE_HALF, ROAD, hi]));
  }
  return p;
}

/** The high-level walkways: lattice girders with glazed galleries, light blue and white. */
function walkways(shapes: CollisionShape[]): Parts {
  const p: Parts = {};
  const zEnd = TOWER_Z - TOWER_HZ;
  const bays = 16;
  for (const sx of [-1, 1]) {
    const xc = sx * WALK_X;
    const x0 = xc - 2;
    const x1 = xc + 2;
    put(p, 'glass', box([x0 + 0.3, WALK_FLOOR + 0.7, -zEnd], [x1 - 0.3, WALK_TOP - 0.6, zEnd]));
    put(p, 'blue', box([x0, WALK_FLOOR, -zEnd], [x1, WALK_FLOOR + 0.7, zEnd]));
    put(p, 'blue', box([x0 - 0.15, WALK_TOP - 0.6, -zEnd], [x1 + 0.15, WALK_TOP, zEnd]));
    for (const x of [x0, x1]) {
      for (let k = 0; k <= bays; k++) {
        const z = -zEnd + (2 * zEnd * k) / bays;
        put(p, 'white', box([x - 0.2, WALK_FLOOR + 0.7, z - 0.2], [x + 0.2, WALK_TOP - 0.6, z + 0.2]));
      }
      const face: [V3, V3, V3, V3] = [
        [x, WALK_FLOOR + 0.7, -zEnd],
        [x, WALK_FLOOR + 0.7, zEnd],
        [x, WALK_TOP - 0.6, zEnd],
        [x, WALK_TOP - 0.6, -zEnd],
      ];
      put(p, 'blue', latticePanel(face, 1, 0.3, bays));
    }
    shapes.push(boxShape([x0 - 0.15, WALK_FLOOR, -zEnd], [x1 + 0.15, WALK_TOP, zEnd]));
  }
  return p;
}

/** Road height on the side span at |z|. */
function sideRoad(a: number): number {
  return ROAD + ((ROAD_ABUT - ROAD) * (a - PIER_OUT)) / (ABUT_IN - PIER_OUT);
}

/** A side span: the deck from the pier to the abutment tower, the hangers, the curved lattice chains. */
function sideSpan(side: -1 | 1, shapes: CollisionShape[]): { deck: Parts; chains: Parts } {
  const deck: Parts = {};
  const chains: Parts = {};
  const za = side * (TOWER_Z - 2);
  // Deck: slab with blue fascia girders and parapets.
  const segs = 6;
  for (let i = 0; i < segs; i++) {
    const a0 = PIER_OUT - 0.5 + ((ABUT_IN + 0.5 - PIER_OUT + 0.5) * i) / segs;
    const a1 = PIER_OUT - 0.5 + ((ABUT_IN + 0.5 - PIER_OUT + 0.5) * (i + 1)) / segs;
    const y0 = sideRoad(a0);
    const y1 = sideRoad(a1);
    const pa: V3 = [0, y0 - 0.9, side * a0];
    const pb: V3 = [0, y1 - 0.9, side * a1];
    put(deck, 'asphalt', beam(add(pa, [0, 0.35, 0]), add(pb, [0, 0.35, 0]), 2 * DECK_HALF - 1, 1.1));
    for (const sx of [-1, 1]) {
      const g = (v: V3, dy: number): V3 => [sx * (DECK_HALF - 0.35), v[1] + dy, v[2]];
      put(deck, 'blue', beam(g(pa, -0.3), g(pb, -0.3), 0.7, 1.9));
      put(deck, 'blue', beam(g(pa, 1.55), g(pb, 1.55), 0.25, 1.1));
    }
  }
  shapes.push(beamShape([0, ROAD - 1.3, side * PIER_OUT], [0, ROAD_ABUT - 1.3, side * ABUT_IN], 2 * DECK_HALF, 2.6, undefined, undefined, 0.5));
  // Chains: deep lattice girders hanging in a half-parabola from the tower top to the abutment.
  const n = 14;
  const at = (t: number): { z: number; yc: number; d: number } => {
    const z = side * (Math.abs(za) + (ABUT_IN + 1 - Math.abs(za)) * t);
    return { z, yc: 15 + (WALK_FLOOR - 1.5 - 15) * (1 - t) ** 2, d: 3.4 - 1.9 * t };
  };
  for (const sx of [-1, 1]) {
    const x = sx * CHAIN_X;
    const top: V3[] = [];
    const bot: V3[] = [];
    for (let i = 0; i <= n; i++) {
      const { z, yc, d } = at(i / n);
      top.push([x, yc + d / 2, z]);
      bot.push([x, yc - d / 2, z]);
    }
    for (let i = 0; i < n; i++) {
      put(chains, 'blue', beam(top[i], top[i + 1], 0.9, 0.7));
      put(chains, 'blue', beam(bot[i], bot[i + 1], 0.9, 0.7));
      put(chains, 'white', beam(i % 2 === 0 ? top[i] : bot[i], i % 2 === 0 ? bot[i + 1] : top[i + 1], 0.45, 0.45, false));
      put(chains, 'white', beam(top[i + 1], bot[i + 1], 0.45, 0.45, false));
      // Hangers down to the deck.
      if (i > 0 && i % 2 === 0) {
        const b = bot[i];
        put(chains, 'white', beam(b, [b[0], sideRoad(Math.abs(b[2])) + 0.5, b[2]], 0.35, 0.35));
      }
    }
    for (let i = 0; i < n; i += 3) {
      const j = Math.min(n, i + 3);
      const a: V3 = [x, (top[i][1] + bot[i][1]) / 2, top[i][2]];
      const b: V3 = [x, (top[j][1] + bot[j][1]) / 2, top[j][2]];
      shapes.push(beamShape(a, b, 1.2, Math.max(top[i][1] - bot[i][1], top[j][1] - bot[j][1]) + 0.8, undefined, undefined, 0.6));
    }
  }
  return { deck, chains };
}

function abutment(side: -1 | 1, shapes: CollisionShape[]): { tower: Parts; approach: Parts } {
  const p: Parts = {};
  const r: Parts = {};
  const z0 = side * ABUT_IN;
  const z1 = side * ABUT_OUT;
  const lo = Math.min(z0, z1);
  const hi = Math.max(z0, z1);
  const zc = (lo + hi) / 2;
  const hz = (hi - lo) / 2;
  put(p, 'granite', box([-ABUT_HX - 1, -4, lo - 1.5], [ABUT_HX + 1, ROAD_ABUT - 0.4, hi + 2.8]));
  put(p, 'stone', arcadeWall(-ABUT_HX, ABUT_HX, zc, 2 * hz, ROAD_ABUT - 0.4, 22, 1, 11 / (2 * ABUT_HX), 15, { segments: 10 }));
  put(p, 'asphalt', box([-5.5, ROAD_ABUT - 0.4, lo - 1.5], [5.5, ROAD_ABUT, hi + 2.8]));
  put(p, 'roof', hippedRoof(-ABUT_HX + 0.5, ABUT_HX - 0.5, lo + 0.5, hi - 0.5, 22, 26));
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const tx = sx * ABUT_HX;
      const tz = zc + sz * hz;
      put(p, 'stone', prism(tx, tz, 1.4, ROAD_ABUT - 0.4, 24, 8, 22.5));
      put(p, 'roof', spire(tx, tz, 1.4, 24, 28, 8, 22.5));
    }
  }
  put(p, 'roof', spire(0, zc, 1.3, 25, ABUT_TOP - 0.6, 4, 45));
  put(p, 'gold', spire(0, zc, 0.25, ABUT_TOP - 0.6, ABUT_TOP, 4, 45));
  shapes.push(boxShape([-ABUT_HX - 1, -4, lo - 1.5], [ABUT_HX + 1, ROAD_ABUT - 0.4, hi + 2.8]));
  shapes.push(boxShape([-ABUT_HX - 1.4, ROAD_ABUT - 0.4, lo - 1.4], [-5.5, 22, hi + 1.4]));
  shapes.push(boxShape([5.5, ROAD_ABUT - 0.4, lo - 1.4], [ABUT_HX + 1.4, 22, hi + 1.4]));
  shapes.push(boxShape([-ABUT_HX - 1.4, 20, lo - 1.4], [ABUT_HX + 1.4, 26, hi + 1.4]));
  shapes.push({ kind: 'frustum', base: [0, 26, zc], height: ABUT_TOP - 26, radiusBottom: 1.4, radiusTop: 0.2 });
  // The approach from the abutment to the bank, a solid ramp of masonry.
  const za = side * (ABUT_OUT + 2.8);
  const zb = side * END_Z;
  put(r, 'granite', box([-DECK_HALF - 0.5, -3, Math.min(za, zb)], [DECK_HALF + 0.5, ROAD_END - 0.3, Math.max(za, zb)]));
  put(r, 'asphalt', beam([0, ROAD_ABUT - 0.4, za], [0, ROAD_END - 0.4, zb], 2 * DECK_HALF - 1, 0.6));
  for (const sx of [-1, 1]) put(r, 'blue', beam([sx * (DECK_HALF - 0.2), ROAD_ABUT + 0.4, za], [sx * (DECK_HALF - 0.2), ROAD_END + 0.4, zb], 0.3, 1.1));
  shapes.push(boxShape([-DECK_HALF - 0.5, -3, Math.min(za, zb)], [DECK_HALF + 0.5, ROAD_END, Math.max(za, zb)]));
  return { tower: p, approach: r };
}

function add(a: V3, b: V3): V3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function generate(): { model: Model; shapes: CollisionShape[] } {
  const model = new Model('tower-bridge', PALETTE);
  const shapes: CollisionShape[] = [];
  const bridge = model.node('bridge', [0, 0, 0]);
  model.add(model.node('south-tower', [0, 0, -TOWER_Z], bridge), mats(tower(-1, shapes)), 30);
  model.add(model.node('north-tower', [0, 0, TOWER_Z], bridge), mats(tower(1, shapes)), 30);
  model.add(model.node('bascules', [0, ROAD, 0], bridge), mats(bascules(shapes)), 30);
  model.add(model.node('walkways', [0, WALK_FLOOR, 0], bridge), mats(walkways(shapes)), 30);
  for (const [name, side] of [
    ['south', -1],
    ['north', 1],
  ] as const) {
    const span = sideSpan(side, shapes);
    model.add(model.node(`${name}-span`, [0, ROAD, side * 90], bridge), mats(span.deck), 30);
    model.add(model.node(`${name}-chains`, [0, 25, side * 90], bridge), mats(span.chains), 60);
    const ab = abutment(side, shapes);
    model.add(model.node(`${name}-abutment`, [0, ROAD_ABUT, side * ABUT_IN], bridge), mats(ab.tower), 30);
    model.add(model.node(`${name}-approach`, [0, ROAD_END, side * (END_Z - 10)]), mats(ab.approach), 30);
  }
  return { model, shapes };
}

let generated: { model: Model; shapes: CollisionShape[] } | null = null;
function once(): { model: Model; shapes: CollisionShape[] } {
  generated ??= generate();
  return generated;
}

const dimensions: PublishedDimension[] = [
  { what: 'tower height (213 ft)', valueM: 65, toleranceM: 0.5, measure: { kind: 'max', axis: 'y', node: 'south-tower' }, source: WIKI },
  { what: 'central span between the piers (200 ft)', valueM: 61, toleranceM: 0.5, measure: { kind: 'extent', axis: 'z', node: 'bascules' }, source: WIKI },
  { what: 'walkways above the river (143 ft)', valueM: 44, toleranceM: 0.5, measure: { kind: 'min', axis: 'y', node: 'walkways' }, source: WIKI },
  { what: 'clearance under the closed bascules (29 ft)', valueM: 8.8, toleranceM: 0.3, measure: { kind: 'min', axis: 'y', node: 'bascules' }, source: WIKI },
  { what: 'width over the bascules (49 ft)', valueM: 14.9, toleranceM: 0.3, measure: { kind: 'extent', axis: 'x', node: 'bascules' }, source: WIKI },
  { what: 'width between the parapets of the side spans (60 ft)', valueM: 18.3, toleranceM: 0.4, measure: { kind: 'extent', axis: 'x', node: 'south-span' }, source: WIKI },
  { what: 'side span, pier to abutment (270 ft)', valueM: 82.3, toleranceM: 1.5, measure: { kind: 'extent', axis: 'z', node: 'south-span' }, source: WIKI },
  { what: 'length including the abutments (940 ft)', valueM: 290, toleranceM: 3, measure: { kind: 'extent', axis: 'z', node: 'bridge' }, source: WIKI },
];

const definition: LandmarkDefinition = {
  id: 'tower-bridge',
  anchor: { latDeg: 51.5055153, lonDeg: -0.0753662 },
  anchorNote:
    'Mid-span, halfway between the centres of the two towers (OpenStreetMap building parts), 2.9 m north-east of the list coordinate.',
  headingDeg: 22.8,
  headingNote: 'Bearing from the south tower centre to the north tower centre (OpenStreetMap), along the roadway.',
  build: () => once().model,
  get collision() {
    return once().shapes;
  },
  exclusion: [
    { kind: 'polygon', points: [[-13, -END_Z - 2], [13, -END_Z - 2], [13, END_Z + 2], [-13, END_Z + 2]] },
    { kind: 'polygon', points: [[-30, -PIER_OUT - 1.5], [30, -PIER_OUT - 1.5], [30, -PIER_IN + 1.5], [-30, -PIER_IN + 1.5]] },
    { kind: 'polygon', points: [[-30, PIER_IN - 1.5], [30, PIER_IN - 1.5], [30, PIER_OUT + 1.5], [-30, PIER_OUT + 1.5]] },
  ],
  placement: {
    // The river around mid-span and under the side spans (the terrain shows the Thames 0.4-1.1 m
    // below sea level here).
    samples: [
      [0, 0],
      [30, 0],
      [-30, 0],
      [40, 70],
      [-40, 70],
      [40, -70],
      [-40, -70],
      [0, 100],
      [0, -100],
    ],
    rule: 'median',
    baseY: 0,
    parts: [],
  },
  sources: [
    { label: 'Tower Bridge (Wikipedia): 65 m towers, 61 m span, 82 m side spans, 290 m length, walkways 44 m, clearance 29 ft, widths', url: WIKI },
    { label: 'Tower Bridge (official site): history and engineering', url: TBX },
    { label: 'OpenStreetMap (via OpenFreeMap tiles): towers, piers, walkways, abutments, orientation', url: OSM },
  ],
  dimensions,
};

export default definition;
