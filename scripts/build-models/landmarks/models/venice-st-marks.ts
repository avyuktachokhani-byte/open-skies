/**
 * Piazza San Marco, Venice: the Campanile (98.6 m: the brick shaft 12 m square and 50 m tall
 * with its lesenes, the Istrian-stone belfry, the attic with its reliefs, the green pyramid and
 * the golden archangel Gabriel, Sansovino's Loggetta at its foot), St Mark's Basilica
 * (76.5 x 62.6 m: the narthex with its five portals, the terrace with the four horses, the
 * upper arches with their ogee crowns, statues and pinnacles, the five domes on their drums,
 * the central one 43 m high), the Doge's Palace (its two Gothic fronts on the Piazzetta and the
 * Molo: the ground arcade, the loggia, the pink upper wall with its tall windows and the
 * balcony, the crenellations) and the two columns of San Marco and San Teodoro.
 *
 * Model frame: +Z along the nave of the basilica toward its east end (bearing 74.9), +X to the
 * north-north-west (so the Piazzetta and the lagoon lie toward -X), origin at the centre of
 * the Campanile on the pavement.
 */
import { Model } from '../../lib/model';
import { box, extrude, revolve, tube } from '../../lib/primitives';
import { Soup } from '../../lib/soup';
import type { V3 } from '../../lib/vec';
import { dressFacade, hippedRoof, regularPolygon, slabXY, type XZ } from '../architecture';
import { boxShape } from '../parts';
import type { CollisionShape, LandmarkDefinition, LandmarkTerrainZone, PublishedDimension } from '../types';

const PALETTE = {
  brick: { color: '#b4644c', metallic: 0, roughness: 0.92 },
  istrian: { color: '#e6e0d3', metallic: 0, roughness: 0.8 },
  marble: { color: '#d6cbbd', metallic: 0, roughness: 0.75 },
  pink: { color: '#e3bcaa', metallic: 0, roughness: 0.85 },
  copper: { color: '#6f9b86', metallic: 0.3, roughness: 0.6 },
  lead: { color: '#8b9298', metallic: 0.25, roughness: 0.55 },
  gold: { color: '#cda54a', metallic: 0.75, roughness: 0.35 },
  mosaic: { color: '#b99045', metallic: 0.5, roughness: 0.45 },
  shadow: { color: '#3c3530', metallic: 0, roughness: 0.95 },
  glass: { color: '#44505a', metallic: 0.2, roughness: 0.3 },
  bronze: { color: '#5d5136', metallic: 0.6, roughness: 0.45 },
  granite: { color: '#8f8a86', metallic: 0, roughness: 0.6 },
  roof: { color: '#8e8780', metallic: 0.1, roughness: 0.8 },
};
type Mat = keyof typeof PALETTE;
type Parts = Partial<Record<Mat, Soup>>;

const WIKI_CAMPANILE = 'https://en.wikipedia.org/wiki/St_Mark%27s_Campanile';
const WIKI_BASILICA = 'https://en.wikipedia.org/wiki/St_Mark%27s_Basilica';
const WIKI_PALACE = 'https://en.wikipedia.org/wiki/Doge%27s_Palace';
const WIKI_COLUMNS = 'https://en.wikipedia.org/wiki/Columns_of_San_Marco_and_San_Todaro';
const OSM = 'https://www.openstreetmap.org/#map=18/45.4340/12.3393';

/** Pavement level used for the Piazza, the basilica and the palace (see the terrain zone). */
const GROUND_MSL = 10.5;

/** Campanile: half the shaft, the top of the shaft cornice, the belfry, the attic, the spire, Gabriel. */
const SHAFT_HALF = 6;
const SHAFT_TOP = 49.2;
const BELFRY_TOP = 58.5;
const ATTIC_TOP = 65;
const SPIRE_TOP = 93.6;
const CAMPANILE_TOP = 98.6;

/**
 * Basilica (OpenStreetMap plan): the nave axis at x = BX; the narthex from its front at z = FRONT
 * to the west wall of the church at NARTHEX; the church to EAST, the east arm, the apse.
 */
const BX = 38.6;
const FRONT = 33.5;
const UPPER = FRONT + 2.6;
const NARTHEX = 47;
const EAST = 95;
const EAST_ARM = 108;
const APSE_C = 117.5;
const APSE_R = 6;
const BODY_HALF = 31.3;
const BODY_TOP = 24;
/** Domes [x, z, top of the shell]: the central one, then west, east, south (the Piazzetta side), north. */
const DOMES: readonly (readonly [number, number, number])[] = [
  [BX, 79.7, 43],
  [BX, 61.4, 39.5],
  [BX, 98.0, 39.5],
  [18.9, 80.7, 39.5],
  [58.8, 79.3, 39.5],
];

/** Doge's Palace: the Piazzetta front at z = PZ (x from -PALACE_X to 0), the Molo front at x = -PALACE_X. */
const PZ = 57.2;
const PALACE_X = 77.4;
const PALACE_END = 131.5;
const WING = 18.5;
const PALACE_TOP = 25.4;
const LOGGIA_TOP = 13.6;

/** The columns on the Piazzetta [x, z]: San Marco (the lion, toward the palace), San Teodoro. */
const COLUMNS: readonly (readonly [number, number])[] = [
  [-91.4, 45.3],
  [-93.1, 24.4],
];

function put(parts: Parts, mat: Mat, s: Soup): void {
  const cur = parts[mat];
  if (cur) cur.append(s);
  else parts[mat] = s;
}

function mats(parts: Parts): Map<string, Soup> {
  return new Map(Object.entries(parts).filter((e): e is [string, Soup] => e[1] !== undefined));
}

/** Revolve an (r, y) profile about the vertical through (cx, cz); a half turn toward +Z with `half`. */
function turn(profile: readonly (readonly [number, number])[], cx: number, cz: number, segments: number, half = false): Soup {
  return revolve(
    profile.map(([r, y]) => [y, r] as [number, number]),
    [cx, 0, cz],
    [0, 1, 0],
    segments,
    half ? Math.PI : Math.PI * 2,
    half ? Math.PI : 0,
    [1, 0, 0],
  );
}

/** Axis-aligned box between two (x, z) corners in any order. */
function boxXZ(a: XZ, b: XZ, y0: number, y1: number): Soup {
  return box([Math.min(a[0], b[0]), y0, Math.min(a[1], b[1])], [Math.max(a[0], b[0]), y1, Math.max(a[1], b[1])]);
}

/** A flat panel on a vertical plane facing `n` (unit, horizontal): centre c, half-width w, from y0 to y1. */
function panel(c: XZ, n: XZ, w: number, y0: number, y1: number, out = 0.05): Soup {
  const t: XZ = [-n[1], n[0]];
  const a: V3 = [c[0] + n[0] * out - t[0] * w, y0, c[1] + n[1] * out - t[1] * w];
  const b: V3 = [c[0] + n[0] * out + t[0] * w, y0, c[1] + n[1] * out + t[1] * w];
  return new Soup().quad(a, b, [b[0], y1, b[2]], [a[0], y1, a[2]]).orientToward([n[0], 0, n[1]]);
}

/** An arch opening as a flat panel facing `n`: a rectangle to `spring`, then a pointed (equilateral) or round head. */
function archPanel(c: XZ, n: XZ, w: number, y0: number, spring: number, pointed: boolean, out = 0.05): Soup {
  const t: XZ = [-n[1], n[0]];
  const pts: [number, number][] = [
    [-w, y0],
    [w, y0],
    [w, spring],
  ];
  const seg = 6;
  for (let k = 1; k < seg; k++) {
    const u = k / seg;
    if (pointed) {
      // Two arcs of radius 2w centred on the opposite springing points.
      const left = u > 0.5;
      const th = left ? Math.PI - (Math.PI / 3) * ((1 - u) / 0.5) : (Math.PI / 3) * (u / 0.5);
      pts.push([(left ? w : -w) + 2 * w * Math.cos(th), spring + 2 * w * Math.sin(th)]);
    } else {
      pts.push([w * Math.cos(Math.PI * u), spring + w * Math.sin(Math.PI * u)]);
    }
  }
  pts.push([-w, spring]);
  const v = pts.map(([u, y]): V3 => [c[0] + n[0] * out + t[0] * u, y, c[1] + n[1] * out + t[1] * u]);
  const s = new Soup();
  for (let i = 1; i < v.length - 1; i++) s.tri(v[0], v[i], v[i + 1]);
  return s.orientToward([n[0], 0, n[1]]);
}

const FACES: readonly XZ[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];
const CORNERS: readonly XZ[] = [
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
];

/** The Campanile and the Loggetta. */
function campanile(shapes: CollisionShape[]): { tower: Parts; shaft: Parts } {
  const p: Parts = {};
  const shaft: Parts = {};
  const H = SHAFT_HALF;
  put(shaft, 'brick', box([-H, -4, -H], [H, SHAFT_TOP - 0.8, H]));
  // Lesenes: five strips on each face, the corner ones included.
  for (const n of FACES) {
    const t: XZ = [-n[1], n[0]];
    for (let k = 0; k < 5; k++) {
      const u = -H + 0.5 + ((2 * H - 1) * k) / 4;
      const c: XZ = [n[0] * H + t[0] * u, n[1] * H + t[1] * u];
      const a: XZ = [c[0] - t[0] * 0.5, c[1] - t[1] * 0.5];
      const b: XZ = [c[0] + t[0] * 0.5 + n[0] * 0.3, c[1] + t[1] * 0.5 + n[1] * 0.3];
      put(p, 'brick', boxXZ(a, b, 0.6, SHAFT_TOP - 3.2));
    }
    // The blind arches that join the lesenes under the cornice.
    for (let k = 0; k < 4; k++) {
      const u = -H + 0.5 + ((2 * H - 1) * (k + 0.5)) / 4;
      put(p, 'shadow', archPanel([n[0] * H + t[0] * u, n[1] * H + t[1] * u], n, 0.9, SHAFT_TOP - 6, SHAFT_TOP - 3.4, true, 0.03));
    }
  }
  put(p, 'istrian', box([-H - 0.35, SHAFT_TOP - 0.8, -H - 0.35], [H + 0.35, SHAFT_TOP, H + 0.35]));
  // Belfry: four arches a side between corner piers and three columns, the bells' chamber in shadow.
  const B = H - 0.3;
  put(p, 'shadow', box([-B + 1.2, SHAFT_TOP, -B + 1.2], [B - 1.2, BELFRY_TOP - 1.4, B - 1.2]));
  for (const [sx, sz] of CORNERS) {
    put(p, 'istrian', boxXZ([sx * B, sz * B], [sx * (B - 1.3), sz * (B - 1.3)], SHAFT_TOP, BELFRY_TOP - 1.4));
  }
  for (let k = 1; k < 4; k++) {
    const u = -B + 0.65 + ((2 * B - 1.3) * k) / 4;
    for (const [x, z] of [
      [u, B - 0.4],
      [u, -B + 0.4],
      [B - 0.4, u],
      [-B + 0.4, u],
    ]) {
      put(p, 'istrian', tube([x, SHAFT_TOP, z], [x, BELFRY_TOP - 3, z], 0.32, 0.27, { segments: 6, capStart: false }));
    }
  }
  put(p, 'istrian', box([-B, BELFRY_TOP - 3, -B], [B, BELFRY_TOP - 1.4, B]));
  put(p, 'istrian', box([-H - 0.25, BELFRY_TOP - 1.4, -H - 0.25], [H + 0.25, BELFRY_TOP, H + 0.25]));
  // Attic: brick, the lion of St Mark and Venice as Justice in stone on alternate faces.
  const A = H - 0.5;
  put(p, 'brick', box([-A, BELFRY_TOP, -A], [A, ATTIC_TOP - 0.8, A]));
  for (const n of FACES) {
    put(p, 'istrian', panel([n[0] * A, n[1] * A], n, 2.3, BELFRY_TOP + 1.2, ATTIC_TOP - 1.8, 0.06));
  }
  put(p, 'istrian', box([-A - 0.35, ATTIC_TOP - 0.8, -A - 0.35], [A + 0.35, ATTIC_TOP, A + 0.35]));
  // The pyramid, its four corner pinnacles, the cupola under the angel, Gabriel.
  const S = A - 0.2;
  const pyramid = regularPolygon(0, 0, S * Math.SQRT2, 4, 45);
  put(p, 'copper', extrude(pyramid, ATTIC_TOP, SPIRE_TOP, [], 0.05));
  for (const [sx, sz] of CORNERS) {
    put(p, 'istrian', extrude(regularPolygon(sx * (S - 0.2), sz * (S - 0.2), 0.55, 4, 45), ATTIC_TOP, ATTIC_TOP + 3.6, [], 0));
  }
  put(
    p,
    'gold',
    turn(
      [
        [0.7, SPIRE_TOP - 0.3],
        [1.0, SPIRE_TOP + 0.5],
        [0.5, SPIRE_TOP + 1.3],
        [0, SPIRE_TOP + 1.4],
      ],
      0,
      0,
      8,
    ),
  );
  put(p, 'gold', tube([0, SPIRE_TOP + 1.3, 0], [0, CAMPANILE_TOP - 0.7, 0], 0.45, 0.3, { segments: 6, capStart: false }));
  put(p, 'gold', tube([0, CAMPANILE_TOP - 0.8, 0], [0, CAMPANILE_TOP, 0], 0.26, 0.12, { segments: 6, capStart: false }));
  put(p, 'gold', box([-1.6, CAMPANILE_TOP - 2.5, -0.1], [1.6, CAMPANILE_TOP - 1.5, 0.1]));
  shapes.push(boxShape([-H - 0.35, 0, -H - 0.35], [H + 0.35, BELFRY_TOP, H + 0.35]));
  shapes.push(boxShape([-A - 0.35, BELFRY_TOP, -A - 0.35], [A + 0.35, ATTIC_TOP, A + 0.35]));
  shapes.push({ kind: 'prism', outline: pyramid, bottom: ATTIC_TOP, top: SPIRE_TOP, topScale: 0.05, taperCentre: [0, 0] });
  shapes.push({ kind: 'cylinder', base: [0, SPIRE_TOP, 0], radius: 1.0, height: CAMPANILE_TOP - SPIRE_TOP });
  // Sansovino's Loggetta on the face toward the basilica (OpenStreetMap: 15 x 6 m and its
  // terrace): three arches between paired columns, the attic.
  const L0 = H - 0.5;
  const L1 = 12;
  put(p, 'marble', box([-7.4, -1, L0], [7.4, 6.4, L1]));
  put(p, 'pink', box([-7.4, 6.4, L0], [7.4, 9.2, L1 - 0.4]));
  put(p, 'istrian', box([-7.6, 6.2, L0], [7.6, 6.8, L1 + 0.2]));
  put(p, 'istrian', box([-7.8, -1, L1], [7.8, 0.9, L1 + 4]));
  for (const dx of [-4.6, 0, 4.6]) {
    put(p, 'shadow', archPanel([dx, L1], [0, 1], 1.4, 0.9, 4.4, false, 0.05));
    for (const s of [-1, 1]) {
      put(p, 'istrian', tube([dx + s * 2.0, 0.9, L1 + 0.3], [dx + s * 2.0, 6.2, L1 + 0.3], 0.24, 0.22, { segments: 6 }));
    }
  }
  shapes.push(boxShape([-7.6, 0, L0], [7.6, 9.2, L1 + 0.2]));
  shapes.push(boxShape([-7.8, 0, L1], [7.8, 0.9, L1 + 4]));
  return { tower: p, shaft };
}

/** The basilica: the church with its east arm and apse, the narthex and the upper front, the domes. */
function basilica(shapes: CollisionShape[]): { body: Parts; front: Parts; domes: Parts; central: Parts } {
  const body: Parts = {};
  const front: Parts = {};
  const domes: Parts = {};
  const central: Parts = {};
  const x0 = BX - BODY_HALF;
  const x1 = BX + BODY_HALF;
  put(body, 'marble', box([x0, -4, NARTHEX], [x1, BODY_TOP, EAST]));
  put(body, 'roof', box([x0 + 0.4, BODY_TOP, NARTHEX + 0.4], [x1 - 0.4, BODY_TOP + 0.5, EAST - 0.4]));
  put(body, 'marble', box([BX - 15.4, -4, EAST], [BX + 15.4, BODY_TOP, EAST_ARM]));
  put(body, 'roof', box([BX - 15, BODY_TOP, EAST - 0.4], [BX + 15, BODY_TOP + 0.5, EAST_ARM - 0.4]));
  put(body, 'marble', box([BX - 12, -4, EAST_ARM], [BX + 12, 18, APSE_C]));
  put(body, 'roof', box([BX - 11.6, 18, EAST_ARM], [BX + 11.6, 18.4, APSE_C - 0.4]));
  put(
    body,
    'marble',
    turn(
      [
        [APSE_R, -4],
        [APSE_R, 16],
        [APSE_R + 0.3, 16],
        [APSE_R + 0.3, 16.6],
        [0, 18.4],
      ],
      BX,
      APSE_C,
      10,
      true,
    ),
  );
  // The lead barrel vaults of the four arms of the Greek cross, between the domes.
  const vault = (a: V3, b: V3): Soup => tube(a, b, 5, 5, { segments: 12 }).map(([x, y, z]): V3 => [x, Math.max(y, BODY_TOP + 0.2), z]);
  put(body, 'lead', vault([BX, BODY_TOP - 2.6, NARTHEX + 3], [BX, BODY_TOP - 2.6, EAST_ARM - 2]));
  put(body, 'lead', vault([x0 + 7, BODY_TOP - 2.6, 79.9], [x1 - 7, BODY_TOP - 2.6, 79.9]));
  const side = dressFacade(
    [
      [x0, NARTHEX],
      [x0, EAST],
      [x1, EAST],
      [x1, NARTHEX],
    ],
    {
      top: BODY_TOP - 1.5,
      base: 0,
      bay: 6.4,
      buttressWidth: 1.0,
      buttressDepth: 0.4,
      windows: [
        [4, 11],
        [14, 20],
      ],
      windowFrac: 0.3,
      minEdge: 5,
      edges: (a, b) => a[1] > NARTHEX + 0.1 || b[1] > NARTHEX + 0.1,
    },
  );
  put(body, 'marble', side.stone);
  put(body, 'shadow', side.glass);
  shapes.push(boxShape([x0, 0, NARTHEX], [x1, BODY_TOP + 0.5, EAST]));
  shapes.push(boxShape([BX - 15.4, 0, EAST], [BX + 15.4, BODY_TOP + 0.5, EAST_ARM]));
  shapes.push(boxShape([BX - 12, 0, EAST_ARM], [BX + 12, 18.4, APSE_C + APSE_R + 0.3]));
  // The narthex with its five portals, the terrace on its roof where the horses stand.
  const fx0 = BX - 25.6;
  const fx1 = BX + 25.6;
  put(front, 'marble', box([fx0, -4, FRONT], [fx1, 15.2, NARTHEX]));
  put(front, 'istrian', box([fx0 - 0.3, 15.2, FRONT - 0.5], [fx1 + 0.3, 16, NARTHEX]));
  const n: XZ = [0, -1];
  const bays = [-20, -10, 0, 10, 20];
  for (const dx of bays) {
    const w = dx === 0 ? 4.0 : 3.3;
    const top = dx === 0 ? 9.5 : 8.0;
    put(front, 'shadow', archPanel([BX + dx, FRONT], n, w, 0, top, false, 0.06));
    put(front, 'mosaic', archPanel([BX + dx, FRONT], n, w * 0.8, top - 0.3, top, false, 0.1));
    for (const s of [-1, 1]) {
      const x = BX + dx + s * (w + 0.5);
      put(front, 'marble', tube([x, 0, FRONT - 0.35], [x, top, FRONT - 0.35], 0.32, 0.28, { segments: 6 }));
    }
  }
  // The upper front: five arches (the central one glazed behind the horses, the others with
  // mosaics) under ogee crowns with statues, pinnacles between them, and behind each arch the
  // lead roof of its vault running back to the church.
  for (const dx of bays) {
    const w = dx === 0 ? 5.2 : 3.9;
    const spring = dx === 0 ? 22 : 20.5;
    const c = BX + dx;
    // The ogee crown: convex from the springing, concave up to the point.
    const W = w + 0.9;
    const crown = w + 4.2;
    const outline: XZ[] = [
      [c - W, 16],
      [c + W, 16],
    ];
    for (let k = 0; k <= 6; k++) outline.push([c + W * (0.5 + 0.5 * Math.cos((Math.PI * k) / 6)), spring + (crown * k) / 6]);
    for (let k = 5; k >= 0; k--) outline.push([c - W * (0.5 + 0.5 * Math.cos((Math.PI * k) / 6)), spring + (crown * k) / 6]);
    put(front, 'marble', slabXY(outline, UPPER, UPPER + 1.6));
    put(front, dx === 0 ? 'glass' : 'mosaic', archPanel([c, UPPER], n, w, 16.4, spring, false, 0.05));
    put(front, 'istrian', tube([c, spring + crown - 0.2, UPPER + 0.8], [c, spring + crown + 2.1, UPPER + 0.8], 0.45, 0.3, { segments: 6 }));
    put(front, 'marble', box([c - W, 16, UPPER + 1.6], [c + W, spring, NARTHEX]));
    put(front, 'lead', tube([c, spring, UPPER + 1.6], [c, spring, NARTHEX], W, W, { segments: 12 }).map(([x, y, z]): V3 => [x, Math.max(y, spring), z]));
  }
  for (const dx of [-25.2, -15, -5, 5, 15, 25.2]) {
    put(front, 'istrian', extrude(regularPolygon(BX + dx, UPPER + 0.8, 0.7, 6), 16, 24.5, [], 0.6));
    put(front, 'istrian', extrude(regularPolygon(BX + dx, UPPER + 0.8, 0.42, 6), 24.5, 28, [], 0));
  }
  // The four horses at the front edge of the terrace over the central portal.
  for (const dx of [-3.3, -1.1, 1.1, 3.3]) {
    put(front, 'bronze', box([BX + dx - 0.35, 16.6, FRONT + 0.4], [BX + dx + 0.35, 18.1, FRONT + 2.2]));
    put(front, 'bronze', box([BX + dx - 0.25, 17.8, FRONT + 0.1], [BX + dx + 0.25, 18.9, FRONT + 0.8]));
  }
  shapes.push(boxShape([fx0 - 0.3, 0, FRONT - 0.5], [fx1 + 0.3, 16, NARTHEX]));
  shapes.push(boxShape([fx0, 16, UPPER], [fx1, 26, NARTHEX]));
  shapes.push(boxShape([BX - 6.1, 26, UPPER], [BX + 6.1, 31.4, UPPER + 1.6]));
  // Domes: the drum with its windows, the raised lead shell, the lantern and its cross.
  for (const [cx, cz, top] of DOMES) {
    const isCentral = top > 40;
    const r = isCentral ? 7.2 : 6.4;
    const target = isCentral ? central : domes;
    put(
      target,
      'marble',
      turn(
        [
          [r + 0.4, BODY_TOP - 0.5],
          [r + 0.4, 29.8],
          [r + 0.8, 29.8],
          [r + 0.8, 30.4],
          [r, 30.4],
        ],
        cx,
        cz,
        20,
      ),
    );
    for (let k = 0; k < 12; k++) {
      const t = (2 * Math.PI * (k + 0.5)) / 12;
      const nn: XZ = [Math.cos(t), Math.sin(t)];
      const rr = (r + 0.4) * Math.cos(Math.PI / 20);
      put(target, 'shadow', archPanel([cx + nn[0] * rr, cz + nn[1] * rr], nn, 0.6, 25.6, 28.2, false, 0.06));
    }
    // A raised shell: it swells a little above the drum, then closes steeply to the lantern.
    const h = top - 30.4;
    const shell: [number, number][] = [];
    for (let i = 0; i < 8; i++) {
      const u = i / 8;
      shell.push([r * (1.04 * Math.cos((Math.PI / 2) * u) + 0.14 * Math.sin(Math.PI * u)), 30.4 + h * Math.sin((Math.PI / 2) * u)]);
    }
    shell.push([0, top]);
    put(target, 'lead', turn(shell, cx, cz, 20));
    put(
      domes,
      'lead',
      turn(
        [
          [1.1, top - 0.5],
          [1.1, top + 1.6],
          [1.6, top + 2.6],
          [1.0, top + 3.8],
          [0.3, top + 4.6],
          [0, top + 4.7],
        ],
        cx,
        cz,
        8,
      ),
    );
    put(domes, 'gold', box([cx - 0.12, top + 4.6, cz - 0.12], [cx + 0.12, top + 6.8, cz + 0.12]));
    put(domes, 'gold', box([cx - 0.7, top + 5.8, cz - 0.1], [cx + 0.7, top + 6.1, cz + 0.1]));
    shapes.push({ kind: 'cylinder', base: [cx, BODY_TOP, cz], radius: r + 0.8, height: 30.4 - BODY_TOP });
    shapes.push({ kind: 'frustum', base: [cx, 30.4, cz], height: h, radiusBottom: r * 1.1, radiusTop: 1.5 });
    shapes.push({ kind: 'cylinder', base: [cx, top, cz], radius: 1.6, height: 6.8 });
  }
  return { body, front, domes, central };
}

/** The Doge's Palace: the Gothic fronts on the Piazzetta and the Molo; the other wings plainer. */
function palace(shapes: CollisionShape[]): Parts {
  const p: Parts = {};
  const X = PALACE_X;
  // Wings: on the Piazzetta (along x), on the Molo (along z), on the Rio di Palazzo.
  const wings: [XZ, XZ][] = [
    [
      [-X, PZ],
      [0.2, PZ + WING],
    ],
    [
      [-X, PZ],
      [-X + WING, PALACE_END],
    ],
    [
      [-X + WING, 110],
      [25.9, 134.7],
    ],
  ];
  for (const [a, b] of wings) {
    put(p, 'istrian', boxXZ(a, b, -4, LOGGIA_TOP));
    put(p, 'pink', boxXZ(a, b, LOGGIA_TOP, PALACE_TOP));
    put(p, 'roof', hippedRoof(a[0] + 0.6, b[0] - 0.6, a[1] + 0.6, b[1] - 0.6, PALACE_TOP, PALACE_TOP + 3.5));
    shapes.push(boxShape([a[0], 0, a[1]], [b[0], PALACE_TOP + 2, b[1]]));
  }
  // The wing on the side of the basilica, closing the courtyard.
  put(p, 'istrian', box([-4, -4, PZ + WING], [6.5, 21, 110]));
  put(p, 'roof', box([-4, 21, PZ + WING], [6.5, 21.4, 110]));
  shapes.push(boxShape([-4, 0, PZ + WING], [6.5, 21.4, 110]));
  // The two Gothic fronts: [start, direction along the front, outward normal, length, arcade arches].
  const fronts: [XZ, XZ, XZ, number, number][] = [
    [[0.2, PZ], [-1, 0], [0, -1], X + 0.2, 18],
    [[-X, PZ], [0, 1], [-1, 0], PALACE_END - PZ, 17],
  ];
  for (const [o, d, n, len, arches] of fronts) {
    const at = (u: number, out: number): XZ => [o[0] + d[0] * u + n[0] * out, o[1] + d[1] * u + n[1] * out];
    const bay = len / arches;
    // Ground arcade: the open portico in shadow behind stout columns and pointed arches.
    for (let k = 0; k < arches; k++) {
      put(p, 'shadow', archPanel(at((k + 0.5) * bay, 0), n, bay * 0.36, 0, 4.3, true, 0.04));
      const c = at(k * bay, 0.45);
      put(p, 'istrian', tube([c[0], 0, c[1]], [c[0], 4.3, c[1]], 0.55, 0.5, { segments: 8 }));
    }
    // The loggia: twice as many slender arches, the band of quatrefoils above them.
    for (let k = 0; k < arches * 2; k++) {
      put(p, 'shadow', archPanel(at((k + 0.5) * (bay / 2), 0), n, bay * 0.17, 8.0, 10.6, true, 0.04));
      const c = at(k * (bay / 2), 0.3);
      put(p, 'istrian', tube([c[0], 8.0, c[1]], [c[0], 10.6, c[1]], 0.22, 0.2, { segments: 6, capStart: false }));
    }
    put(p, 'istrian', boxXZ(at(0, -0.3), at(len, 0.5), 7.2, 8.0));
    put(p, 'istrian', boxXZ(at(0, -0.3), at(len, 0.5), 12.0, LOGGIA_TOP));
    // Upper wall: the tall pointed windows in white frames, the great balcony window in the middle.
    const wins = Math.round(len / 11);
    for (let k = 0; k < wins; k++) {
      const u = ((k + 0.5) * len) / wins;
      const mid = k === Math.floor(wins / 2);
      put(p, 'glass', archPanel(at(u, 0), n, mid ? 1.8 : 1.4, mid ? 15.2 : 16.0, mid ? 20.5 : 19.4, true, 0.06));
      put(p, 'istrian', archPanel(at(u, 0), n, mid ? 2.3 : 1.8, mid ? 14.6 : 15.6, mid ? 20.5 : 19.4, true, 0.03));
      if (mid) {
        put(p, 'istrian', boxXZ(at(u - 3.2, -0.1), at(u + 3.2, 1.4), 14.0, 14.6));
        const top = at(u, 0.6);
        put(p, 'istrian', extrude(regularPolygon(top[0], top[1], 0.5, 6), 20.5, 27.5, [], 0.2));
      }
    }
    put(p, 'istrian', boxXZ(at(0, -0.3), at(len, 0.3), PALACE_TOP - 0.6, PALACE_TOP));
    // Crenellations: the white merlons along the top.
    const merlons = Math.round(len / 2.2);
    for (let k = 0; k < merlons; k++) {
      const c = at(((k + 0.5) * len) / merlons, 0.1);
      put(p, 'istrian', extrude(regularPolygon(c[0], c[1], 0.45, 4, 45), PALACE_TOP, PALACE_TOP + 1.3, [], 0.3));
    }
  }
  return p;
}

/** The columns of San Marco (the winged lion) and San Teodoro on the Piazzetta. */
function columns(shapes: CollisionShape[]): Parts {
  const p: Parts = {};
  COLUMNS.forEach(([x, z], i) => {
    put(p, 'istrian', extrude(regularPolygon(x, z, 2.6, 8, 22.5), -3, 0.6));
    put(p, 'istrian', extrude(regularPolygon(x, z, 1.9, 8, 22.5), 0.6, 1.6));
    put(p, 'granite', tube([x, 1.6, z], [x, 13.6, z], 0.8, 0.7, { segments: 10, capStart: false }));
    put(p, 'istrian', box([x - 1.1, 13.6, z - 1.1], [x + 1.1, 15.1, z + 1.1]));
    if (i === 0) {
      put(p, 'bronze', box([x - 0.6, 15.1, z - 1.6], [x + 0.6, 16.3, z + 1.6]));
      put(p, 'bronze', box([x - 1.8, 15.8, z - 0.4], [x + 1.8, 16.5, z + 0.4]));
      put(p, 'bronze', box([x - 0.45, 16.0, z + 1.1], [x + 0.45, 17.2, z + 1.8]));
    } else {
      put(p, 'istrian', tube([x, 15.1, z], [x, 17.6, z], 0.45, 0.3, { segments: 6 }));
    }
    shapes.push({ kind: 'cylinder', base: [x, 0, z], radius: 2.6, height: 1.6, part: 'piazzetta-columns' });
    shapes.push({ kind: 'cylinder', base: [x, 1.6, z], radius: 1.1, height: i === 0 ? 15.6 : 16, part: 'piazzetta-columns' });
  });
  return p;
}

function generate(): { model: Model; shapes: CollisionShape[] } {
  const model = new Model('venice-st-marks', PALETTE);
  const shapes: CollisionShape[] = [];
  const c = campanile(shapes);
  const tower = model.node('campanile', [0, 50, 0]);
  model.add(tower, mats(c.tower), 35);
  model.add(model.node('campanile-shaft', [0, 24, 0], tower), mats(c.shaft), 35);
  const b = basilica(shapes);
  const bas = model.node('basilica', [BX, 15, 80]);
  model.add(bas, mats(b.body), 35);
  model.add(model.node('basilica-front', [BX, 15, (FRONT + NARTHEX) / 2]), mats(b.front), 35);
  model.add(model.node('domes', [BX, 35, 80], bas), mats(b.domes), 35);
  model.add(model.node('central-dome', [BX, 36, 79.7], bas), mats(b.central), 35);
  model.add(model.node('doges-palace', [-35, 12, 95]), mats(palace(shapes)), 35);
  model.add(model.node('piazzetta-columns', [-92, 8, 35]), mats(columns(shapes)), 35);
  return { model, shapes };
}

let generated: { model: Model; shapes: CollisionShape[] } | null = null;
function once(): { model: Model; shapes: CollisionShape[] } {
  generated ??= generate();
  return generated;
}

const terrain: LandmarkTerrainZone[] = [
  // The elevation data puts the pavement of the Piazza at 10-12 m above the sea (the real
  // pavement stands about a metre above the lagoon: the surface model has blurred the roofs of
  // the city into the ground), with mounds where the basilica and the palace stand, and slopes
  // toward the lagoon. The Piazza, the basilica and the palace are levelled at 10.5 m, the
  // value of the data at the Campanile and on the Piazzetta, so that they stay level with the
  // neighbouring OpenStreetMap buildings that stand on the same data; the quay of the Molo
  // keeps the data.
  {
    shape: {
      kind: 'polygon',
      points: [
        [-79, -15],
        [-79, 137],
        [75, 137],
        [75, -15],
      ],
    },
    mode: 'flatten',
    heightMslM: GROUND_MSL,
    blendM: 14,
  },
];

const dimensions: PublishedDimension[] = [
  { what: 'height of the Campanile to the top of the angel (98.6 m)', valueM: 98.6, toleranceM: 0.3, measure: { kind: 'max', axis: 'y', node: 'campanile' }, source: WIKI_CAMPANILE },
  { what: 'width of the brick shaft of the Campanile (12 m)', valueM: 12, toleranceM: 0.1, measure: { kind: 'extent', axis: 'x', node: 'campanile-shaft' }, source: WIKI_CAMPANILE },
  { what: 'outer height of the central dome of the basilica (43 m)', valueM: 43, toleranceM: 0.3, measure: { kind: 'max', axis: 'y', node: 'central-dome' }, source: WIKI_BASILICA },
  { what: 'width of the basilica (62.6 m)', valueM: 62.6, toleranceM: 1, measure: { kind: 'extent', axis: 'x', node: 'basilica' }, source: WIKI_BASILICA },
  {
    what: 'length of the basilica (76.5 m): the church from the west wall behind the narthex to the apse, which is what the OpenStreetMap plan gives for this figure (90 m with the narthex)',
    valueM: 76.5,
    toleranceM: 1.5,
    measure: { kind: 'extent', axis: 'z', node: 'basilica' },
    source: WIKI_BASILICA,
  },
];

const definition: LandmarkDefinition = {
  id: 'venice-st-marks',
  anchor: { latDeg: 45.434037, lonDeg: 12.3390471 },
  anchorNote: 'Centre of the Campanile (OpenStreetMap outline), 20.5 m from the list coordinate (in the Piazza).',
  headingDeg: 74.9,
  headingNote: 'Bearing of the nave of the basilica, from its west dome to its east dome (OpenStreetMap).',
  build: () => once().model,
  get collision() {
    return once().shapes;
  },
  exclusion: [
    {
      kind: 'polygon',
      points: [
        [-8.5, -8.5],
        [9, -8.5],
        [9, 17],
        [-8.5, 17],
      ],
    },
    {
      kind: 'polygon',
      points: [
        [6.5, 32],
        [75, 32],
        [75, 125],
        [6.5, 125],
      ],
    },
    {
      kind: 'polygon',
      points: [
        [7, 56],
        [7, 111],
        [27, 111],
        [27, 136],
        [-79, 136],
        [-79, 56],
      ],
    },
  ],
  terrain,
  placement: {
    samples: [
      [12, -12],
      [-12, 12],
      [-30, 30],
      [-60, 20],
      [25, 30],
      [80, 60],
    ],
    rule: 'median',
    baseY: 0,
    parts: [
      {
        node: 'piazzetta-columns',
        samples: [
          [COLUMNS[0][0], COLUMNS[0][1]],
          [COLUMNS[1][0], COLUMNS[1][1]],
        ],
        rule: 'mean',
        baseY: 0,
      },
    ],
  },
  sources: [
    { label: "St Mark's Campanile (Wikipedia): 98.6 m, the brick shaft 12 m square and 50 m tall, the belfry, the attic with the lion and Justice, the pyramid, the archangel Gabriel, the Loggetta", url: WIKI_CAMPANILE },
    { label: "St Mark's Basilica (Wikipedia): 76.5 x 62.6 m, the five domes (the outer domes 43 m high), the west front and the four horses on the terrace", url: WIKI_BASILICA },
    { label: "Doge's Palace (Wikipedia): the Gothic fronts on the Piazzetta and the Molo (arcade, loggia, pink upper wall, crenellations)", url: WIKI_PALACE },
    { label: 'Columns of San Marco and San Todaro (Wikipedia): the two granite columns with the lion and St Theodore', url: WIKI_COLUMNS },
    { label: 'OpenStreetMap (via OpenFreeMap tiles): outlines of the Campanile, the basilica and its domes, the palace wings, the positions of the columns', url: OSM },
  ],
  dimensions,
};

export default definition;
