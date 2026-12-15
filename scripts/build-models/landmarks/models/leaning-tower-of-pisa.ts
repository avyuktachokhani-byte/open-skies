/**
 * Piazza dei Miracoli, Pisa: the Leaning Tower (campanile, 1173-1372) with its real lean of
 * 3.97 degrees to the south (the top 3.9 m from the vertical; 55.86 m high on the low side,
 * 56.67 m on the high side), the Cathedral (Duomo di Santa Maria Assunta: the Latin cross with
 * double aisles, the apses, the elliptical dome, the facade with its four tiers of loggias) and
 * the Baptistery (34.13 m across, 54.86 m high, its dome half lead and half red tiles under the
 * truncated cone and the statue of St John the Baptist).
 *
 * Model frame: +Z along the axis of the cathedral and the baptistery toward the west (bearing
 * 269.34), +X to the south (the direction of the lean), origin at the centre of the base of the
 * tower on the ground. White marble with grey bands; the galleries in shadow.
 */
import { Model } from '../../lib/model';
import { box, extrude, revolve, tube } from '../../lib/primitives';
import { Soup } from '../../lib/soup';
import type { V3 } from '../../lib/vec';
import { dressFacade, ellipseRing, gableRoof, offsetRing, regularPolygon, slabXY, splitUp, type XZ } from '../architecture';
import { boxShape } from '../parts';
import type { CollisionShape, LandmarkDefinition, LandmarkTerrainZone, PublishedDimension } from '../types';

const PALETTE = {
  marble: { color: '#ebe6da', metallic: 0, roughness: 0.75 },
  marbleShade: { color: '#c9c2b3', metallic: 0, roughness: 0.8 },
  grey: { color: '#8f8c86', metallic: 0, roughness: 0.8 },
  shadow: { color: '#5e584f', metallic: 0, roughness: 0.9 },
  gallery: { color: '#a8a092', metallic: 0, roughness: 0.9 },
  lead: { color: '#8d959b', metallic: 0.25, roughness: 0.55 },
  tile: { color: '#b0614a', metallic: 0, roughness: 0.85 },
  bronze: { color: '#6b5a3c', metallic: 0.6, roughness: 0.45 },
};
type Mat = keyof typeof PALETTE;
type Parts = Partial<Record<Mat, Soup>>;

const WIKI_TOWER = 'https://en.wikipedia.org/wiki/Leaning_Tower_of_Pisa';
const WIKI_BAPTISTERY = 'https://en.wikipedia.org/wiki/Pisa_Baptistery';
const WIKI_CATHEDRAL = 'https://en.wikipedia.org/wiki/Pisa_Cathedral';
const OSM = 'https://www.openstreetmap.org/#map=18/43.7231/10.3955';

const GROUND_MSL = 6.9;

/** The tower: tilt, length of its axis (55.86 / 56.67 m at the low / high edge of the top), storeys. */
const TILT = (3.97 * Math.PI) / 180;
const TOP_R = 5.85;
const AXIS_H = (55.86 + 56.67) / 2 / Math.cos(TILT);
const BASE_R = 15.484 / 2;
const FIRST_TOP = 11.2;
const GALLERY_H = 6.6;
const GALLERIES = 6;
const BELFRY = FIRST_TOP + GALLERIES * GALLERY_H;

/** Cathedral (OpenStreetMap outline in the model frame). */
const CX = -31.9;
const FACADE_Z = 122.5;
const EAST_Z = 33.3;
const AISLE_HALF = 19;
const NAVE_HALF = 9.15;
const TRANSEPT_HALF = 32.65;
const TRANSEPT_Z: readonly [number, number] = [43.8, 70.0];
const TRANSEPT_NAVE: readonly [number, number] = [51.1, 64.0];
const AISLE_EAVES = 15.5;
const CLERESTORY_TOP = 31;
const RIDGE = 35;

/** Baptistery. */
const BX = -31.3;
const BZ = 195.9;
const B_R = 34.13 / 2;
const B_TOP = 54.86;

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

/** Tilt tower geometry (built upright about the origin) toward +X. */
function lean(s: Soup): Soup {
  return s.rotate([0, 0, 1], -TILT);
}

/** A point on the tower's axis at height h along it. */
function axisAt(h: number): V3 {
  return [h * Math.sin(TILT), h * Math.cos(TILT), 0];
}

/** The tower, upright: ground storey with its blind arcade, six open galleries, the belfry. */
function tower(): { body: Parts; plinth: Parts; roof: Parts } {
  const p: Parts = {};
  const plinth: Parts = {};
  put(plinth, 'marbleShade', turn([[BASE_R, -1], [BASE_R, 0.45], [0, 0.45]], 0, 0, 32));
  // Ground storey: wall, fifteen half-columns carrying blind arches, grey bands.
  put(p, 'marble', turn([[BASE_R - 0.45, 0.4], [BASE_R - 0.45, FIRST_TOP - 1.0]], 0, 0, 32));
  for (let k = 0; k < 15; k++) {
    const t = (2 * Math.PI * k) / 15;
    const c: V3 = [Math.cos(t) * (BASE_R - 0.4), 0, Math.sin(t) * (BASE_R - 0.4)];
    put(p, 'marble', tube([c[0], 0.4, c[2]], [c[0], 8.6, c[2]], 0.42, 0.38, { segments: 6, capStart: false }));
  }
  put(p, 'marbleShade', turn([[BASE_R - 0.2, 8.6], [BASE_R - 0.05, 9.4], [BASE_R - 0.45, 9.5]], 0, 0, 30));
  for (const y of [2.4, 4.8, 7.0]) put(p, 'grey', turn([[BASE_R - 0.4, y], [BASE_R - 0.4, y + 0.35]], 0, 0, 32));
  for (let k = 0; k < 15; k++) {
    const t = (2 * Math.PI * (k + 0.5)) / 15;
    const f = [Math.cos(t), Math.sin(t)];
    const r = BASE_R - 0.43;
    // A narrow door/window in every third bay.
    if (k % 3 === 0) {
      const a: V3 = [f[0] * r - f[1] * 0.9, 1.0, f[1] * r + f[0] * 0.9];
      const b: V3 = [f[0] * r + f[1] * 0.9, 1.0, f[1] * r - f[0] * 0.9];
      put(p, 'shadow', new Soup().quad(a, b, [b[0], 5.2, b[2]], [a[0], 5.2, a[2]]).orientToward([f[0], 0, f[1]]));
    }
  }
  // Six galleries: cornice and floor, the inner wall in shadow, 30 columns, the arch band.
  for (let g = 0; g < GALLERIES + 1; g++) {
    const y0 = FIRST_TOP + g * GALLERY_H;
    const rim = g === GALLERIES ? TOP_R + 0.9 : 8.2;
    put(p, 'marbleShade', turn([[rim - 0.4, y0 - 1.0], [rim, y0 - 0.6], [rim, y0], [0, y0]], 0, 0, 32));
    if (g === GALLERIES) break;
    put(p, 'gallery', turn([[6.15, y0], [6.15, y0 + GALLERY_H - 1.0]], 0, 0, 24));
    for (let k = 0; k < 30; k++) {
      const t = (2 * Math.PI * k) / 30;
      const c = [Math.cos(t) * 7.55, Math.sin(t) * 7.55];
      put(p, 'marble', tube([c[0], y0, c[1]], [c[0], y0 + 4.55, c[1]], 0.21, 0.19, { segments: 5, capStart: false, capEnd: false }));
    }
    put(p, 'marble', turn([[7.25, y0 + 4.5], [7.85, y0 + 4.5], [7.85, y0 + GALLERY_H - 1.0], [6.15, y0 + GALLERY_H - 1.0]], 0, 0, 32));
    put(p, 'grey', turn([[7.88, y0 + 5.0], [7.88, y0 + 5.3]], 0, 0, 32));
  }
  // The belfry: wall with its arched openings, the top cornice.
  put(p, 'marble', turn([[TOP_R, BELFRY], [TOP_R, AXIS_H - 0.6], [TOP_R + 0.25, AXIS_H - 0.6], [TOP_R, AXIS_H]], 0, 0, 24));
  for (let k = 0; k < 12; k++) {
    const t = (2 * Math.PI * (k + 0.5)) / 12;
    const f = [Math.cos(t), Math.sin(t)];
    const r = TOP_R + 0.03;
    const a: V3 = [f[0] * r - f[1] * 0.75, BELFRY + 0.9, f[1] * r + f[0] * 0.75];
    const b: V3 = [f[0] * r + f[1] * 0.75, BELFRY + 0.9, f[1] * r - f[0] * 0.75];
    put(p, 'shadow', new Soup().quad(a, b, [b[0], BELFRY + 4.2, b[2]], [a[0], BELFRY + 4.2, a[2]]).orientToward([f[0], 0, f[1]]));
  }
  const roof: Parts = {};
  put(roof, 'marbleShade', turn([[TOP_R - 0.6, AXIS_H - 0.5], [TOP_R - 0.6, AXIS_H - 0.4], [0, AXIS_H - 0.4]], 0, 0, 24));
  put(roof, 'lead', turn([[2.4, AXIS_H - 0.4], [0.6, AXIS_H - 0.05], [0, AXIS_H - 0.05]], 0, 0, 12));
  for (const parts of [p, plinth, roof]) for (const s of Object.values(parts)) lean(s);
  return { body: p, plinth, roof };
}

function towerShapes(): CollisionShape[] {
  const out: CollisionShape[] = [];
  const segs: [number, number, number][] = [];
  for (let y = 0; y < BELFRY - 0.1; y += GALLERY_H) segs.push([y, Math.min(BELFRY, y + GALLERY_H), 8.2]);
  segs.push([BELFRY, AXIS_H, TOP_R + 0.4]);
  for (const [a, b, r] of segs) {
    const mid = axisAt((a + b) / 2);
    const y0 = axisAt(a)[1] - (a === 0 ? 0 : r * Math.sin(TILT));
    const y1 = b === AXIS_H ? 56.67 : axisAt(b)[1] + r * Math.sin(TILT);
    out.push({ kind: 'cylinder', base: [mid[0], Math.max(0, y0), 0], radius: r + 0.3, height: y1 - Math.max(0, y0) });
  }
  return out;
}

/** The Latin cross of the cathedral: walls with blind arcades, aisle roofs, the clerestories, the apses. */
function cathedral(shapes: CollisionShape[]): Parts {
  const p: Parts = {};
  const x0 = CX - AISLE_HALF;
  const x1 = CX + AISLE_HALF;
  const t0 = CX - TRANSEPT_HALF;
  const t1 = CX + TRANSEPT_HALF;
  const [tz0, tz1] = TRANSEPT_Z;
  const cross: XZ[] = [
    [x1, FACADE_Z],
    [x1, tz1],
    [t1, tz1],
    [t1, tz0],
    [x1, tz0],
    [x1, EAST_Z],
    [x0, EAST_Z],
    [x0, tz0],
    [t0, tz0],
    [t0, tz1],
    [x0, tz1],
    [x0, FACADE_Z],
  ];
  put(p, 'marbleShade', extrude(offsetRing(cross, 1.6), -0.8, 0.5));
  const walls = splitUp(extrude(cross, 0, AISLE_EAVES));
  put(p, 'marble', walls.side);
  const notFront = (a: XZ, b: XZ) => !(a[1] > FACADE_Z - 0.1 && b[1] > FACADE_Z - 0.1);
  const arcade = dressFacade(cross, { top: AISLE_EAVES - 1.2, base: 0, bay: 3.9, buttressWidth: 0.7, buttressDepth: 0.35, windows: [[4.5, 9.5]], windowFrac: 0.28, minEdge: 3, edges: notFront });
  put(p, 'marble', arcade.stone);
  put(p, 'shadow', arcade.glass);
  for (const y of [3, 6, 9, 12]) put(p, 'grey', extrude(offsetRing(cross, 0.05), y, y + 0.45));
  // Aisle roofs (the parts outside the clerestories show) and the clerestories with their roofs.
  const slope = (22 - AISLE_EAVES) / (AISLE_HALF - NAVE_HALF);
  put(p, 'lead', gableRoof(x0 - 0.5, x1 + 0.5, EAST_Z - 0.5, FACADE_Z - 0.3, AISLE_EAVES, AISLE_EAVES + slope * (AISLE_HALF + 0.5), 'z'));
  put(p, 'lead', gableRoof(t0 - 0.5, t1 + 0.5, tz0 - 0.5, tz1 + 0.5, AISLE_EAVES, AISLE_EAVES + slope * ((tz1 - tz0) / 2 + 0.5), 'x'));
  const [nz0, nz1] = TRANSEPT_NAVE;
  for (const [a, b, c, d, along] of [
    [CX - NAVE_HALF, CX + NAVE_HALF, EAST_Z, FACADE_Z, 'z'],
    [t0, t1, nz0, nz1, 'x'],
  ] as const) {
    const blk = splitUp(extrude([[a, c], [b, c], [b, d], [a, d]], AISLE_EAVES, CLERESTORY_TOP));
    put(p, 'marble', blk.side);
    const dress = dressFacade(
      [
        [a, c],
        [b, c],
        [b, d],
        [a, d],
      ],
      { top: CLERESTORY_TOP - 0.8, base: 20, bay: 4.2, buttressWidth: 0.6, buttressDepth: 0.3, windows: [[24, 28]], windowFrac: 0.3, minEdge: 6, edges: notFront },
    );
    put(p, 'marble', dress.stone);
    put(p, 'shadow', dress.glass);
    put(p, 'grey', extrude(offsetRing([[a, c], [b, c], [b, d], [a, d]], 0.3), CLERESTORY_TOP - 0.8, CLERESTORY_TOP));
    put(p, 'lead', gableRoof(a, b, c, d, CLERESTORY_TOP, RIDGE, along, 0.5));
  }
  // The apse at the east end and those at the ends of the transept: half drums with half cones.
  const apse = (cx: number, cz: number, r: number, h: number, start: number, roofTop: number) => {
    put(p, 'marble', turn([[r, -0.5], [r, h]], cx, cz, 14, Math.PI, start));
    put(p, 'grey', turn([[r + 0.05, h - 2], [r + 0.05, h - 1.5]], cx, cz, 14, Math.PI, start));
    put(p, 'lead', turn([[r + 0.4, h], [0, roofTop]], cx, cz, 14, Math.PI, start));
    for (let k = 0; k < 5; k++) {
      const t = start + (Math.PI * (k + 0.5)) / 5;
      const n: V3 = [Math.cos(t), 0, -Math.sin(t)];
      const c: V3 = [cx + n[0] * (r + 0.02), 0, cz + n[2] * (r + 0.02)];
      const s: V3 = [-n[2] * 0.7, 0, n[0] * 0.7];
      put(p, 'shadow', new Soup().quad([c[0] - s[0], h * 0.45, c[2] - s[2]], [c[0] + s[0], h * 0.45, c[2] + s[2]], [c[0] + s[0], h * 0.72, c[2] + s[2]], [c[0] - s[0], h * 0.72, c[2] - s[2]]).orientToward(n));
    }
  };
  // revolve frame (frameUp +X): angle 0 -> +X, pi/2 -> -Z, pi -> -X.
  apse(CX, EAST_Z, 8.3, 24, 0, 28.5);
  apse(t1 - 3.0, (tz0 + tz1) / 2, 6.3, 17, -Math.PI / 2, 20);
  apse(t0 + 3.0, (tz0 + tz1) / 2, 6.3, 17, Math.PI / 2, 20);
  shapes.push(boxShape([x0, 0, EAST_Z], [x1, AISLE_EAVES, FACADE_Z]));
  shapes.push(boxShape([t0, 0, tz0], [t1, AISLE_EAVES, tz1]));
  shapes.push(boxShape([CX - NAVE_HALF, AISLE_EAVES, EAST_Z], [CX + NAVE_HALF, (CLERESTORY_TOP + RIDGE) / 2, FACADE_Z]));
  shapes.push(boxShape([t0, AISLE_EAVES, nz0], [t1, (CLERESTORY_TOP + RIDGE) / 2, nz1]));
  shapes.push({ kind: 'cylinder', base: [CX, 0, EAST_Z], radius: 8.3, height: 26 });
  shapes.push({ kind: 'cylinder', base: [t1 - 3.0, 0, (tz0 + tz1) / 2], radius: 6.3, height: 18.5 });
  shapes.push({ kind: 'cylinder', base: [t0 + 3.0, 0, (tz0 + tz1) / 2], radius: 6.3, height: 18.5 });
  return p;
}

/** The elliptical dome over the crossing (long axis along the nave, as mapped), with its lantern. */
function cathedralDome(shapes: CollisionShape[]): Parts {
  const p: Parts = {};
  const cz = 57.75;
  const ax = 6.9;
  const az = 9.25;
  const drum = ellipseRing(CX, cz, ax, az, 28);
  put(p, 'marble', extrude(drum, CLERESTORY_TOP, 38.2));
  put(p, 'grey', extrude(ellipseRing(CX, cz, ax + 0.3, az + 0.3, 28), 36.6, 37.1));
  for (let k = 0; k < 14; k++) {
    const t = (2 * Math.PI * (k + 0.5)) / 14;
    const n: V3 = [Math.cos(t) / ax, 0, Math.sin(t) / az];
    const nl = Math.hypot(n[0], n[2]);
    const c: V3 = [CX + (ax + 0.03) * Math.cos(t), 0, cz + (az + 0.03) * Math.sin(t)];
    const s: V3 = [(-n[2] / nl) * 0.6, 0, (n[0] / nl) * 0.6];
    put(p, 'shadow', new Soup().quad([c[0] - s[0], 33.2, c[2] - s[2]], [c[0] + s[0], 33.2, c[2] + s[2]], [c[0] + s[0], 36.0, c[2] + s[2]], [c[0] - s[0], 36.0, c[2] - s[2]]).orientToward([n[0], 0, n[2]]));
  }
  const shell: [number, number][] = [];
  for (let i = 0; i <= 7; i++) {
    const t = (Math.PI / 2) * (i / 7);
    shell.push([Math.cos(t), 38.2 + 6.8 * Math.sin(t)]);
  }
  put(p, 'lead', turn(shell, 0, 0, 28).scale([ax, 1, az]).translate([CX, 0, cz]));
  put(p, 'marble', turn([[1.3, 44.7], [1.3, 46.6], [1.55, 46.6], [1.55, 46.9], [0, 46.9]], CX, cz, 10));
  put(p, 'lead', turn([[1.4, 46.9], [0.3, 47.9], [0, 48.0]], CX, cz, 10));
  shapes.push({ kind: 'prism', outline: ellipseRing(CX, cz, ax + 0.3, az + 0.3, 16), bottom: CLERESTORY_TOP, top: 38.2 });
  shapes.push({ kind: 'prism', outline: ellipseRing(CX, cz, ax, az, 16), bottom: 38.2, top: 45, topScale: 0.2, taperCentre: [CX, cz] });
  shapes.push({ kind: 'cylinder', base: [CX, 45, cz], radius: 1.55, height: 3 });
  return p;
}

/** The west facade: the blind arcade with the three portals, four tiers of loggias, the statue on the gable. */
function cathedralFacade(shapes: CollisionShape[]): Parts {
  const p: Parts = {};
  const z = FACADE_Z;
  const W = AISLE_HALF + 0.35;
  put(p, 'marble', box([CX - W, 0, z - 0.6], [CX + W, AISLE_EAVES, z + 0.4]));
  for (let k = 0; k <= 7; k++) {
    const x = CX - W + 0.6 + ((2 * W - 1.2) * k) / 7;
    put(p, 'marble', tube([x, 0.5, z + 0.75], [x, 11.5, z + 0.75], 0.42, 0.36, { segments: 6 }));
  }
  for (const [dx, hw, h] of [
    [0, 2.1, 8.6],
    [-9.2, 1.6, 7.2],
    [9.2, 1.6, 7.2],
  ] as const) {
    put(p, 'bronze', box([CX + dx - hw, 0.5, z + 0.4], [CX + dx + hw, 0.5 + h, z + 0.46]));
  }
  for (const y of [3.2, 6.4]) put(p, 'grey', box([CX - W, y, z + 0.4], [CX + W, y + 0.4, z + 0.47]));
  put(p, 'marbleShade', box([CX - W - 0.2, AISLE_EAVES - 1.1, z - 0.6], [CX + W + 0.2, AISLE_EAVES, z + 1.2]));
  // Loggia tiers: back wall in shadow, a row of small columns, the cornice; the outer ends of the
  // two lower tiers slope with the aisle roofs.
  const tiers: [number, number, number, number][] = [
    [AISLE_EAVES, 20.8, W, 21],
    [20.8, 25.6, W - 3.2, 17],
    [25.6, 30.2, NAVE_HALF + 0.3, 9],
    [30.2, 33.3, NAVE_HALF + 0.3, 9],
  ];
  for (const [y0, y1, hw, cols] of tiers) {
    put(p, 'shadow', box([CX - hw, y0, z - 1.4], [CX + hw, y1, z - 0.6]));
    for (let k = 0; k < cols; k++) {
      const x = CX - hw + 0.5 + ((2 * hw - 1.0) * k) / (cols - 1);
      put(p, 'marble', tube([x, y0 + 0.2, z + 0.1], [x, y1 - 0.9, z + 0.1], 0.2, 0.18, { segments: 5, capStart: false, capEnd: false }));
    }
    put(p, 'marble', box([CX - hw, y1 - 0.9, z - 1.0], [CX + hw, y1 - 0.25, z + 0.35]));
    put(p, 'marbleShade', box([CX - hw - 0.15, y1 - 0.25, z - 1.4], [CX + hw + 0.15, y1, z + 0.5]));
    put(p, 'marble', box([CX - hw, y0, z - 0.6], [CX + hw, y0 + 0.2, z + 0.35]));
  }
  // Sloping copings at the ends of the lower loggias, the gable, the statue of the Virgin.
  for (const s of [-1, 1]) {
    put(p, 'marble', slabXY([[CX + s * (W - 3.2), 25.6], [CX + s * W, 20.8], [CX + s * (W - 3.2), 20.8]], z - 1.4, z + 0.3));
  }
  put(p, 'marble', slabXY([[CX - NAVE_HALF - 0.5, 33.3], [CX + NAVE_HALF + 0.5, 33.3], [CX, 35.4]], z - 1.4, z + 0.5));
  put(p, 'marble', box([CX - 0.5, 35.2, z - 0.8], [CX + 0.5, 35.8, z + 0.2]));
  put(p, 'marble', tube([CX, 35.8, z - 0.3], [CX, 37.6, z - 0.3], 0.42, 0.25, { segments: 6 }));
  for (const s of [-1, 1]) put(p, 'marble', tube([CX + s * (NAVE_HALF + 0.3), 33.3, z - 0.3], [CX + s * (NAVE_HALF + 0.3), 35.0, z - 0.3], 0.35, 0.2, { segments: 6 }));
  shapes.push(boxShape([CX - W - 0.2, 0, z - 1.4], [CX + W + 0.2, 20.8, z + 1.2]));
  shapes.push(boxShape([CX - NAVE_HALF - 0.5, 20.8, z - 1.4], [CX + NAVE_HALF + 0.5, 35.4, z + 0.5]));
  return p;
}

/** The baptistery: arcaded drum, the gallery, the Gothic gables, the dome half lead half tile, the cone, St John. */
function baptistery(shapes: CollisionShape[]): { body: Parts; wall: Parts; statue: Parts } {
  const p: Parts = {};
  const wall: Parts = {};
  const R = B_R;
  put(p, 'marbleShade', turn([[R + 1.2, -0.8], [R + 1.2, 0.3], [R + 0.6, 0.3], [R + 0.6, 0.6], [R, 0.6]], BX, BZ, 40));
  put(wall, 'marble', turn([[R, 0.5], [R, 12.4]], BX, BZ, 40));
  for (const y of [2.2, 4.4, 6.6, 8.8]) put(wall, 'grey', turn([[R + 0.02, y], [R + 0.02, y + 0.45]], BX, BZ, 40));
  for (let k = 0; k < 20; k++) {
    const t = (2 * Math.PI * k) / 20;
    const c = [BX + Math.cos(t) * (R - 0.35), BZ + Math.sin(t) * (R - 0.35)];
    put(p, 'marble', tube([c[0], 0.6, c[1]], [c[0], 10.0, c[1]], 0.45, 0.4, { segments: 6, capStart: false }));
  }
  put(p, 'marbleShade', turn([[R, 10.0], [R + 0.35, 12.4], [R + 0.35, 13.2], [R - 0.9, 13.2]], BX, BZ, 40));
  // Gallery: shadowed inner wall, 60 small columns, arch band.
  put(p, 'gallery', turn([[R - 1.2, 13.1], [R - 1.2, 19.2]], BX, BZ, 40));
  for (let k = 0; k < 60; k++) {
    const t = (2 * Math.PI * k) / 60;
    const c = [BX + Math.cos(t) * (R - 0.25), BZ + Math.sin(t) * (R - 0.25)];
    put(p, 'marble', tube([c[0], 13.2, c[1]], [c[0], 17.6, c[1]], 0.18, 0.16, { segments: 5, capStart: false, capEnd: false }));
  }
  put(p, 'marble', turn([[R - 0.55, 17.5], [R + 0.05, 17.5], [R + 0.05, 19.6], [R + 0.4, 19.6], [R + 0.4, 20.3], [R - 1.6, 20.3]], BX, BZ, 40));
  // Third storey (set back) with windows, and the ring of Gothic gables and pinnacles in front.
  const R3 = R - 1.4;
  put(p, 'marble', turn([[R3, 20.2], [R3, 30.0], [R3 + 0.4, 30.0], [R3 + 0.4, 30.6], [R3 - 0.4, 30.6]], BX, BZ, 40));
  for (let k = 0; k < 20; k++) {
    const t = (2 * Math.PI * (k + 0.5)) / 20;
    const n: V3 = [Math.cos(t), 0, Math.sin(t)];
    const tg: V3 = [-n[2], 0, n[0]];
    const at = (r: number, side: number, y: number): V3 => [BX + n[0] * r + tg[0] * side, y, BZ + n[2] * r + tg[2] * side];
    put(p, 'shadow', new Soup().quad(at(R3 + 0.03, -0.8, 24.5), at(R3 + 0.03, 0.8, 24.5), at(R3 + 0.03, 0.8, 28.2), at(R3 + 0.03, -0.8, 28.2)).orientToward(n));
    // Gable: a thin triangular slab on the outer ring.
    const half = Math.PI * (R - 0.2) / 20 - 0.3;
    const g = new Soup();
    const a0 = at(R - 0.05, -half, 20.3);
    const a1 = at(R - 0.05, half, 20.3);
    const ap = at(R - 0.05, 0, 25.6);
    const b0 = at(R - 0.55, -half, 20.3);
    const b1 = at(R - 0.55, half, 20.3);
    const bp = at(R - 0.55, 0, 25.6);
    g.tri(a0, a1, ap).tri(b1, b0, bp).quad(a0, ap, bp, b0).quad(ap, a1, b1, bp).quad(a1, a0, b0, b1);
    put(p, 'marble', g.orientOutward());
    const pin = [BX + Math.cos(t + Math.PI / 20) * (R - 0.3), BZ + Math.sin(t + Math.PI / 20) * (R - 0.3)];
    put(p, 'marble', extrude(regularPolygon(pin[0], pin[1], 0.35, 4, 45 + (t * 180) / Math.PI), 20.3, 26.8, [], 0));
  }
  // Dome: the lower dome, its north-western half red tiles, the south-eastern half lead (revolve
  // frame: angle 0 -> +X (south), pi/2 -> -Z (east)); then the truncated cone, the small dome.
  const dome: [number, number][] = [
    [R3 + 0.2, 30.5],
    [R3 - 0.4, 33.4],
    [R3 - 1.8, 36.3],
    [R3 - 3.8, 39.0],
    [R3 - 6.3, 41.3],
    [7.6, 42.4],
  ];
  put(p, 'tile', turn(dome, BX, BZ, 20, Math.PI, (3 * Math.PI) / 4));
  put(p, 'lead', turn(dome, BX, BZ, 20, Math.PI, -Math.PI / 4));
  put(p, 'lead', turn([[7.7, 42.2], [4.1, 49.2], [4.6, 49.2], [4.6, 49.6], [3.3, 51.0], [1.6, 51.8], [0, 52.0]], BX, BZ, 24));
  const statue: Parts = {};
  put(statue, 'bronze', tube([BX, 51.8, BZ], [BX, 53.9, BZ], 0.45, 0.32, { segments: 6, capStart: false }));
  put(statue, 'bronze', tube([BX, 53.8, BZ], [BX, B_TOP, BZ], 0.26, 0.12, { segments: 6, capStart: false }));
  shapes.push({ kind: 'cylinder', base: [BX, 0, BZ], radius: R + 0.4, height: 20.3 });
  shapes.push({ kind: 'cylinder', base: [BX, 20.3, BZ], radius: R3 + 0.4, height: 10.3 });
  shapes.push({ kind: 'frustum', base: [BX, 30.6, BZ], height: 11.8, radiusBottom: R3 + 0.2, radiusTop: 7.6 });
  shapes.push({ kind: 'frustum', base: [BX, 42.4, BZ], height: 9.6, radiusBottom: 7.7, radiusTop: 1.6 });
  shapes.push({ kind: 'cylinder', base: [BX, 52, BZ], radius: 0.5, height: B_TOP - 52 });
  return { body: p, wall, statue };
}

function generate(): { model: Model; shapes: CollisionShape[] } {
  const model = new Model('leaning-tower-of-pisa', PALETTE);
  const shapes: CollisionShape[] = [];
  const t = tower();
  const towerNode = model.node('tower', [0, 28, 0]);
  model.add(towerNode, mats(t.body), 40);
  model.add(model.node('tower-plinth', [0, 0, 0], towerNode), mats(t.plinth), 40);
  model.add(model.node('belfry-roof', axisAt(AXIS_H), towerNode), mats(t.roof), 40);
  for (const s of towerShapes()) shapes.push(s);
  const cath = model.node('cathedral', [CX, 15, 80]);
  model.add(cath, mats(cathedral(shapes)), 35);
  model.add(model.node('cathedral-dome', [CX, 40, 57.75], cath), mats(cathedralDome(shapes)), 35);
  model.add(model.node('cathedral-facade', [CX, 18, FACADE_Z], cath), mats(cathedralFacade(shapes)), 35);
  const b = baptistery(shapes);
  const bap = model.node('baptistery', [BX, 25, BZ]);
  model.add(bap, mats(b.body), 35);
  model.add(model.node('baptistery-wall', [BX, 6, BZ], bap), mats(b.wall), 35);
  model.add(model.node('st-john', [BX, 53, BZ], bap), mats(b.statue), 35);
  return { model, shapes };
}

let generated: { model: Model; shapes: CollisionShape[] } | null = null;
function once(): { model: Model; shapes: CollisionShape[] } {
  generated ??= generate();
  return generated;
}

const CATHEDRAL_FOOTPRINT: [number, number][] = [
  [CX + AISLE_HALF + 3, FACADE_Z + 4],
  [CX + AISLE_HALF + 3, TRANSEPT_Z[1] + 3],
  [CX + TRANSEPT_HALF + 4, TRANSEPT_Z[1] + 3],
  [CX + TRANSEPT_HALF + 4, TRANSEPT_Z[0] - 3],
  [CX + AISLE_HALF + 3, TRANSEPT_Z[0] - 3],
  [CX + AISLE_HALF + 3, EAST_Z - 12],
  [CX - AISLE_HALF - 3, EAST_Z - 12],
  [CX - AISLE_HALF - 3, TRANSEPT_Z[0] - 3],
  [CX - TRANSEPT_HALF - 4, TRANSEPT_Z[0] - 3],
  [CX - TRANSEPT_HALF - 4, TRANSEPT_Z[1] + 3],
  [CX - AISLE_HALF - 3, TRANSEPT_Z[1] + 3],
  [CX - AISLE_HALF - 3, FACADE_Z + 4],
];

const terrain: LandmarkTerrainZone[] = [
  // The elevation data is a surface model: the cathedral and the baptistery are mounds of 2-3 m
  // over the lawns of the square, which it puts at 6.4-7.6 m (7.0 m beside the tower).
  {
    shape: {
      kind: 'polygon',
      points: [
        [25, -25],
        [25, 225],
        [-80, 225],
        [-80, -25],
      ],
    },
    mode: 'flatten',
    heightMslM: GROUND_MSL,
    blendM: 25,
  },
];

const dimensions: PublishedDimension[] = [
  { what: 'height of the tower on the high (north) side (56.67 m)', valueM: 56.67, toleranceM: 0.1, measure: { kind: 'max', axis: 'y', node: 'tower' }, source: WIKI_TOWER },
  { what: 'top of the tower 3.9 m from the vertical through its base (lean of 3.97 degrees), toward the south', valueM: 3.9, toleranceM: 0.15, measure: { kind: 'distance', nodes: ['belfry-roof', 'tower-plinth'], axis: 'x' }, source: WIKI_TOWER },
  { what: 'outer diameter of the tower at the base (15.484 m)', valueM: 15.484, toleranceM: 0.05, measure: { kind: 'extent', axis: 'z', node: 'tower-plinth' }, source: WIKI_TOWER },
  { what: 'height of the baptistery (54.86 m)', valueM: 54.86, toleranceM: 0.2, measure: { kind: 'max', axis: 'y', node: 'baptistery' }, source: WIKI_BAPTISTERY },
  { what: 'diameter of the baptistery (34.13 m), its outer wall', valueM: 34.13, toleranceM: 0.1, measure: { kind: 'extent', axis: 'z', node: 'baptistery-wall' }, source: WIKI_BAPTISTERY },
];

const definition: LandmarkDefinition = {
  id: 'leaning-tower-of-pisa',
  anchor: { latDeg: 43.7229946, lonDeg: 10.3966372 },
  anchorNote: 'Centre of the base of the tower (OpenStreetMap outline of the tower), 2.8 m from the list coordinate.',
  headingDeg: 269.34,
  headingNote: 'Bearing from the centre of the cathedral dome to the centre of the baptistery (OpenStreetMap): the common axis of the two, toward the west.',
  build: () => once().model,
  get collision() {
    return once().shapes;
  },
  exclusion: [
    { kind: 'circle', centre: [0, 0], radiusM: 11 },
    { kind: 'polygon', points: CATHEDRAL_FOOTPRINT },
    { kind: 'circle', centre: [BX, BZ], radiusM: B_R + 3 },
  ],
  terrain,
  placement: {
    samples: [
      [12, 0],
      [-12, 0],
      [0, 12],
      [0, -12],
      [-32, 150],
      [10, 196],
    ],
    rule: 'median',
    baseY: 0,
    parts: [],
  },
  sources: [
    { label: 'Leaning Tower of Pisa (Wikipedia): 55.86 m low side, 56.67 m high side, base 15.484 m, tilt 3.97 degrees (3.9 m), leaning south', url: WIKI_TOWER },
    { label: 'Pisa Baptistery (Wikipedia): 54.86 m high, 34.13 m across, the dome lead on the south-east and red tiles on the north-west', url: WIKI_BAPTISTERY },
    { label: 'Pisa Cathedral (Wikipedia): Latin cross, double aisles, apses, elliptical dome, four tiers of facade loggias', url: WIKI_CATHEDRAL },
    { label: 'OpenStreetMap (via OpenFreeMap tiles): outlines and heights of the tower, cathedral, dome and baptistery', url: OSM },
  ],
  dimensions,
};

export default definition;
