/**
 * The Colosseum (Flavian Amphitheatre), Rome (AD 70-80): an ellipse 189 x 156 m, its travertine
 * outer wall 48 m high in four storeys (three arcades of 80 arches framed by Tuscan, Ionic and
 * Corinthian half-columns, and the windowed attic with its pilasters). As it stands today: the
 * outer wall survives on the north side only, its broken ends held by Stern's (east, 1807) and
 * Valadier's (west, 1820s) brick buttresses; on the south side the outer rings are gone and the
 * arcaded inner ring stands, ragged, at about two thirds of the height; the seating is gone,
 * leaving the stepped brick and tufa substructures; the arena floor is open over the
 * hypogeum's maze of walls, with the modern wooden platform over its eastern end.
 *
 * Model frame: +Z along the major axis toward the east-south-east (bearing 110.5 degrees), +X
 * toward the north-north-east (the surviving outer wall), origin at the centre of the arena on
 * the ground. Ellipse points are written with the parametric angle phi measured from +Z toward
 * +X: (x, z) = (b sin phi, a cos phi).
 */
import { Model } from '../../lib/model';
import { box, extrude } from '../../lib/primitives';
import { Soup } from '../../lib/soup';
import type { V3 } from '../../lib/vec';
import { arcadeWall, ellipseRing, Frame, slabXY, splitUp, type XZ } from '../architecture';
import { beamShape, boxShape } from '../parts';
import type { CollisionShape, HeightfieldShape, LandmarkDefinition, LandmarkTerrainZone, PublishedDimension } from '../types';

const PALETTE = {
  travertine: { color: '#d3c6ab', metallic: 0, roughness: 0.9 },
  travertineDark: { color: '#b3a58b', metallic: 0, roughness: 0.92 },
  brick: { color: '#a8735a', metallic: 0, roughness: 0.92 },
  tufa: { color: '#b89f80', metallic: 0, roughness: 0.95 },
  shadow: { color: '#4a4038', metallic: 0, roughness: 0.95 },
  wood: { color: '#8c6b4a', metallic: 0, roughness: 0.85 },
};
type Mat = keyof typeof PALETTE;
type Parts = Partial<Record<Mat, Soup>>;

const WIKI = 'https://en.wikipedia.org/wiki/Colosseum';
const PARCO = 'https://colosseo.it/en/area/the-colosseum/';
const OSM = 'https://www.openstreetmap.org/#map=18/41.8902/12.4923';

/** Outer ellipse: 189 x 156 m. */
const A = 94.5;
const B = 78;
const BAYS = 80;
/** Arena: 87 x 55 m. */
const ARENA_A = 43.5;
const ARENA_B = 27.5;
/** Inward offsets of the rings from the outer wall line. */
const OUTER_T = 2.4;
const RING3 = 13.5;
const PODIUM = 48;
/** Storeys of the outer wall: [bottom, top, springing of the arches, opening fraction of the bay]. */
const STOREYS: readonly (readonly [number, number, number, number])[] = [
  [0, 10.5, 6.6, 0.58],
  [10.5, 22.35, 17.6, 0.55],
  [22.35, 33.95, 29.2, 0.55],
];
const TOP = 48;
/** The surviving outer wall, parametric angles (OpenStreetMap outline of the 49 m part). */
const SURVIVES_FROM = 5.5;
const SURVIVES_TO = 172.5;
/** Hypogeum floor below the ground around the building. */
const HYPOGEUM = -6;

function put(parts: Parts, mat: Mat, s: Soup): void {
  const cur = parts[mat];
  if (cur) cur.append(s);
  else parts[mat] = s;
}

function mats(parts: Parts): Map<string, Soup> {
  return new Map(Object.entries(parts).filter((e): e is [string, Soup] => e[1] !== undefined));
}

/** Deterministic pseudo-random in [0, 1) for ragged ruins. */
function noise(k: number): number {
  const s = Math.sin(k * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

function ellipsePoint(a: number, b: number, phiDeg: number): XZ {
  const t = (phiDeg * Math.PI) / 180;
  return [b * Math.sin(t), a * Math.cos(t)];
}

/**
 * Parametric angles of the bay boundaries for `n` bays of equal arc length on the ellipse
 * (a, b), the first bay centred on phi = 0 (the main axis entrance).
 */
function bayAngles(a: number, b: number, n: number): number[] {
  const steps = 7200;
  const len: number[] = [0];
  for (let i = 1; i <= steps; i++) {
    const p = ellipsePoint(a, b, (360 * i) / steps);
    const q = ellipsePoint(a, b, (360 * (i - 1)) / steps);
    len.push(len[i - 1] + Math.hypot(p[0] - q[0], p[1] - q[1]));
  }
  const total = len[steps];
  const out: number[] = [];
  for (let k = 0; k < n; k++) {
    const target = ((k + 0.5) * total) / n;
    let i = 1;
    while (len[i] < target) i++;
    const f = (target - len[i - 1]) / (len[i] - len[i - 1]);
    out.push((360 * (i - 1 + f)) / steps);
  }
  return out;
}

const PHI = bayAngles(A, B, BAYS);

/** A bay of a ring at inward offset d: a frame on the chord with local +Z outward, local x from x0 to x1. */
function bay(k: number, d: number): { f: Frame; x0: number; x1: number; mid: number } {
  const p = ellipsePoint(A - d, B - d, PHI[k]);
  const q = ellipsePoint(A - d, B - d, PHI[(k + 1) % BAYS]);
  const t: XZ = [q[0] - p[0], q[1] - p[1]];
  const len = Math.hypot(t[0], t[1]);
  let n: XZ = [t[1] / len, -t[0] / len];
  const m: XZ = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  if (n[0] * m[0] + n[1] * m[1] < 0) n = [-n[0], -n[1]];
  // Frame bearing b: local +Z = (-sin b, cos b) = n.
  const bearing = (Math.atan2(-n[0], n[1]) * 180) / Math.PI;
  const f = new Frame(p[0], p[1], bearing);
  const sx = Math.cos((bearing * Math.PI) / 180) * t[0] + Math.sin((bearing * Math.PI) / 180) * t[1];
  return sx > 0 ? { f, x0: 0, x1: len, mid: len / 2 } : { f, x0: -len, x1: 0, mid: -len / 2 };
}

function survives(k: number): boolean {
  const a = PHI[k];
  const b = PHI[(k + 1) % BAYS];
  return a >= SURVIVES_FROM && b <= SURVIVES_TO && b > a;
}

/** The outer wall where it stands: three arcaded storeys, the attic, half-columns, cornices. */
function outerWall(shapes: CollisionShape[]): Parts {
  const p: Parts = {};
  const standing: number[] = [];
  for (let k = 0; k < BAYS; k++) if (survives(k)) standing.push(k);
  for (const k of standing) {
    const { f, x0, x1 } = bay(k, 0);
    const sign = x0 < 0 ? -1 : 1;
    const zc = -OUTER_T / 2;
    for (const [y0, y1, spring, open] of STOREYS) {
      put(p, 'travertine', f.place(arcadeWall(x0, x1, zc, OUTER_T, y0, y1, 1, open, spring, { segments: 8 })));
      // Engaged half-column at the pier (both ends of the bay share piers with neighbours: draw at x = 0).
      const pier = sign > 0 ? x0 : x1;
      put(p, 'travertine', f.place(box([pier - 0.55, y0 + 0.9, 0], [pier + 0.55, y1 - 1.5, 0.5])));
      // Entablature and cornice band, slightly proud.
      put(p, 'travertineDark', f.place(box([x0, y1 - 1.5, -0.1], [x1, y1, 0.45])));
    }
    // Attic: solid wall with a small window in every other bay, pilasters, top cornice.
    put(p, 'travertine', f.place(box([x0, STOREYS[2][1], -OUTER_T], [x1, TOP - 1.2, 0])));
    put(p, 'travertineDark', f.place(box([x0, TOP - 1.2, -OUTER_T], [x1, TOP, 0.4])));
    const pier = sign > 0 ? x0 : x1;
    put(p, 'travertine', f.place(box([pier - 0.5, STOREYS[2][1] + 0.6, 0], [pier + 0.5, TOP - 1.2, 0.35])));
    if (k % 2 === 0) {
      const m = (x0 + x1) / 2;
      put(p, 'shadow', f.place(box([m - 0.75, 37.4, -0.05], [m + 0.75, 39.4, 0.05])));
    }
  }
  // Collision: chords of three bays, the full height.
  for (let i = 0; i < standing.length; i += 3) {
    const k0 = standing[i];
    const k1 = standing[Math.min(standing.length - 1, i + 2)];
    const a = ellipsePoint(A - OUTER_T / 2, B - OUTER_T / 2, PHI[k0]);
    const b = ellipsePoint(A - OUTER_T / 2, B - OUTER_T / 2, PHI[(k1 + 1) % BAYS]);
    shapes.push(beamShape([a[0], TOP / 2, a[1]], [b[0], TOP / 2, b[1]], OUTER_T + 1.6, TOP, undefined, undefined, 0.5));
  }
  return p;
}

/** The brick buttresses at the broken ends of the outer wall (Stern's to the east, Valadier's to the west). */
function buttresses(shapes: CollisionShape[]): Parts {
  const p: Parts = {};
  const ends: [number, number][] = [];
  for (let k = 0; k < BAYS; k++) {
    if (survives(k) && !survives((k + BAYS - 1) % BAYS)) ends.push([k, -1]);
    if (survives(k) && !survives((k + 1) % BAYS)) ends.push([k, 1]);
  }
  for (const [k, dir] of ends) {
    const { f, x0, x1 } = bay(k, 0);
    // The end of the wall in the local frame and the direction away from the standing wall.
    const endX = (x0 < 0) === (dir > 0) ? Math.min(x0, x1) : Math.max(x0, x1);
    const out = endX === Math.min(x0, x1) ? -1 : 1;
    const run = dir < 0 ? 14 : 12;
    const profile: XZ[] =
      dir < 0
        ? [
            [endX, -3],
            [endX + out * run, -3],
            [endX + out * run, 2],
            [endX, TOP - 0.5],
          ]
        : [
            [endX, -3],
            [endX + out * run, -3],
            [endX + out * run, 6],
            [endX + out * run * 0.66, 6],
            [endX + out * run * 0.66, 20],
            [endX + out * run * 0.33, 20],
            [endX + out * run * 0.33, 34],
            [endX, 34],
            [endX, TOP - 1.5],
          ];
    const ring = out < 0 ? profile : [...profile].reverse();
    put(p, 'brick', f.place(slabXY(ring, -RING3 + 4, 0.6)));
    const xs = profile.map((q) => q[0]);
    shapes.push(f.box([Math.min(...xs), -3, -RING3 + 4], [Math.max(...xs), dir < 0 ? 24 : 27, 0.6]));
  }
  return p;
}

/** The inner (third) ring: arcaded, ragged on the south side where it is the outer face today. */
function innerRing(): Parts {
  const p: Parts = {};
  const t = 2.2;
  for (let k = 0; k < BAYS; k++) {
    const { f, x0, x1 } = bay(k, RING3);
    const north = survives(k) || survives((k + 1) % BAYS) || survives((k + BAYS - 1) % BAYS);
    const top = north ? 36 : 29 + 7 * noise(k);
    if (north) {
      // Hidden behind the outer wall and the ambulatory vaults: plain masonry.
      put(p, 'tufa', f.place(box([x0, 0, -t], [x1, top, 0])));
      continue;
    }
    const levels = STOREYS.filter(([y0]) => y0 < top - 4);
    for (const [y0, y1, spring, open] of levels) {
      const yt = Math.min(y1, top);
      if (yt - y0 < spring - y0 + (x1 - x0) * open * 0.5 + 0.8) {
        put(p, 'tufa', f.place(box([x0, y0, -t], [x1, yt, 0])));
      } else {
        put(p, 'travertineDark', f.place(arcadeWall(x0, x1, -t / 2, t, y0, yt, 1, open, spring, { segments: 6 })));
      }
    }
    const last = levels.length > 0 ? Math.min(levels[levels.length - 1][1], top) : 0;
    if (top > last + 0.3) put(p, 'brick', f.place(box([x0, last, -t], [x1, top, 0])));
  }
  return p;
}

/**
 * Between the outer wall line and the inner ring: on the north side the vaulted ambulatories
 * (a floor at the third storey), on the south side the ground with the stubs of the radial walls.
 */
function ambulatories(): Parts {
  const p: Parts = {};
  for (let k = 0; k < BAYS; k++) {
    const north = survives(k);
    const a0 = ellipsePoint(A - OUTER_T + 0.1, B - OUTER_T + 0.1, PHI[k]);
    const a1 = ellipsePoint(A - OUTER_T + 0.1, B - OUTER_T + 0.1, PHI[(k + 1) % BAYS]);
    const b0 = ellipsePoint(A - RING3 - 0.1, B - RING3 - 0.1, PHI[k]);
    const b1 = ellipsePoint(A - RING3 - 0.1, B - RING3 - 0.1, PHI[(k + 1) % BAYS]);
    if (north) {
      // The outer ambulatory stays open behind the arches (vault soffits at each storey); the
      // rest up to the inner ring is solid to the third-storey floor.
      const c0 = ellipsePoint(A - OUTER_T - 4.5, B - OUTER_T - 4.5, PHI[k]);
      const c1 = ellipsePoint(A - OUTER_T - 4.5, B - OUTER_T - 4.5, PHI[(k + 1) % BAYS]);
      const block = splitUp(extrude([c0, c1, b1, b0], 0, 34));
      put(p, 'shadow', block.side);
      put(p, 'tufa', block.up);
      for (const [, y1] of STOREYS) put(p, 'tufa', extrude([a0, a1, c1, c0], y1 - 1.6, y1 - 0.6));
      put(p, 'shadow', extrude([a0, a1, c1, c0], -0.5, 0));
    } else {
      // Radial wall stubs at the bay boundary, from the old outer line to the inner ring.
      const h = 1.5 + 7 * noise(k + 100);
      const r0 = ellipsePoint(A - 0.5, B - 0.5, PHI[k]);
      const dx = b0[0] - r0[0];
      const dz = b0[1] - r0[1];
      const l = Math.hypot(dx, dz);
      const nx = (-dz / l) * 0.9;
      const nz = (dx / l) * 0.9;
      put(p, 'brick', extrude([[r0[0] - nx, r0[1] - nz], [r0[0] + nx, r0[1] + nz], [b0[0] + nx, b0[1] + nz], [b0[0] - nx, b0[1] - nz]], -1, h));
      // The travertine pavement where the outer ring stood.
      put(p, 'travertineDark', extrude([ellipsePoint(A, B, PHI[k]), ellipsePoint(A, B, PHI[(k + 1) % BAYS]), a1, a0], -1, 0.6));
    }
  }
  return p;
}

/** Height of the seating substructure at inward offset d (from the inner ring to the podium). */
function caveaHeight(d: number): number {
  const t = (d - RING3) / (PODIUM - RING3);
  return 30 - 26 * t;
}

/** The ruined cavea: stepped terraces with the radial walls standing proud of them. */
function cavea(): Parts {
  const p: Parts = {};
  const tiers = 7;
  const segs = BAYS;
  for (let i = 0; i < tiers; i++) {
    const d0 = RING3 + 2 + ((PODIUM - RING3 - 2) * i) / tiers;
    const d1 = RING3 + 2 + ((PODIUM - RING3 - 2) * (i + 1)) / tiers;
    const y = caveaHeight(d0);
    const outer = PHI.slice(0, segs).map((ph) => ellipsePoint(A - d0, B - d0, ph));
    const inner = PHI.slice(0, segs).map((ph) => ellipsePoint(A - d1, B - d1, ph));
    put(p, i % 2 === 0 ? 'tufa' : 'brick', extrude(outer, HYPOGEUM, y, [inner]));
  }
  // Radial walls, every bay, a little above the terraces; vaulted passages between some of them.
  for (let k = 0; k < BAYS; k++) {
    const r0 = ellipsePoint(A - RING3 - 2, B - RING3 - 2, PHI[k]);
    const r1 = ellipsePoint(A - PODIUM + 4, B - PODIUM + 4, PHI[k]);
    const dx = r1[0] - r0[0];
    const dz = r1[1] - r0[1];
    const l = Math.hypot(dx, dz);
    const nx = (-dz / l) * 0.6;
    const nz = (dx / l) * 0.6;
    const lift = 1.2 + 1.8 * noise(k + 300);
    const s = extrude([[r0[0] - nx, r0[1] - nz], [r0[0] + nx, r0[1] + nz], [r1[0] + nx, r1[1] + nz], [r1[0] - nx, r1[1] - nz]], 0, 1);
    // Slope the top: the wall follows the cavea down toward the arena.
    s.map(([x, y, z]): V3 => {
      if (y < 0.5) return [x, HYPOGEUM, z];
      const u = ((x - r0[0]) * dx + (z - r0[1]) * dz) / (l * l);
      return [x, caveaHeight(RING3 + 2 + (PODIUM - 4 - RING3 - 2) * u) + lift, z];
    });
    put(p, 'brick', s.orientOutward());
  }
  // The podium wall around the arena.
  const pod0 = PHI.map((ph) => ellipsePoint(A - PODIUM + 1, B - PODIUM + 1, ph));
  const pod1 = PHI.map((ph) => ellipsePoint(ARENA_A, ARENA_B, ph));
  for (let k = 0; k < BAYS; k++) {
    const k1 = (k + 1) % BAYS;
    put(p, 'travertineDark', extrude([pod0[k], pod0[k1], pod1[k1], pod1[k]], HYPOGEUM, 4));
  }
  return p;
}

/** The arena: the hypogeum's walls (the floor is the terrain, lowered) and the wooden platform at the east end. */
function arena(shapes: CollisionShape[]): Parts {
  const p: Parts = {};
  // Long walls parallel to the major axis, cross walls, the central corridor.
  for (let x = -22; x <= 22; x += 4.4) {
    const half = (ARENA_A - 1) * Math.sqrt(Math.max(0, 1 - (x / (ARENA_B - 1)) ** 2));
    if (half < 3) continue;
    const gap = Math.abs(x) < 3 ? 2.2 : 0;
    for (const [z0, z1] of gap > 0 ? [[-half, -gap], [gap, half]] : [[-half, half]]) {
      put(p, 'tufa', box([x - 0.45, HYPOGEUM, z0], [x + 0.45, -0.6, z1]));
    }
  }
  for (let z = -36; z <= 36; z += 6) {
    const half = (ARENA_B - 1) * Math.sqrt(Math.max(0, 1 - (z / (ARENA_A - 1)) ** 2));
    if (half < 3) continue;
    put(p, 'brick', box([-half, HYPOGEUM, z - 0.4], [half, -1.6, z + 0.4]));
  }
  // The modern arena floor over the eastern end.
  const ring = ellipseRing(0, 0, ARENA_B, ARENA_A, 48).filter(([, z]) => z > 18);
  ring.push([-ARENA_B * Math.sqrt(1 - (18 / ARENA_A) ** 2), 18], [ARENA_B * Math.sqrt(1 - (18 / ARENA_A) ** 2), 18]);
  ring.sort((u, v) => Math.atan2(u[1] - 30, u[0]) - Math.atan2(v[1] - 30, v[0]));
  put(p, 'wood', extrude(ring, -0.4, 0.1));
  shapes.push(boxShape([-ARENA_B * 0.8, -0.4, 18], [ARENA_B * 0.8, 0.1, ARENA_A - 6]));
  return p;
}

/** Collision for everything inside the outer wall: a heightfield over the ellipse. */
function interiorField(): HeightfieldShape {
  const cell = 4;
  const x0 = -B - 2;
  const z0 = -A - 2;
  const columns = Math.ceil((2 * B + 4) / cell) + 1;
  const rows = Math.ceil((2 * A + 4) / cell) + 1;
  const heights: number[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      const x = x0 + c * cell;
      const z = z0 + r * cell;
      // Inward offset of (x, z) from the outer ellipse, approximately.
      const rho = Math.hypot(x / B, z / A);
      // Distance inward from the outer ellipse along the ray from the centre.
      const dd = rho < 1e-6 ? A : Math.min(A, ((1 - rho) * Math.hypot(x, z)) / rho);
      const phi = (((Math.atan2(x / B, z / A) * 180) / Math.PI) % 360 + 360) % 360;
      const north = phi > SURVIVES_FROM + 2 && phi < SURVIVES_TO - 2;
      let h = HYPOGEUM;
      if (dd < 0) h = HYPOGEUM;
      else if (dd < RING3 - 0.5) h = north ? 34 : -1;
      else if (dd < RING3 + 2.5) h = north ? 36 : 29;
      else if (dd < PODIUM) h = caveaHeight(dd);
      else if (dd < PODIUM + 3) h = 4;
      heights.push(h);
    }
  }
  return { kind: 'heightfield', origin: [x0, z0], cellSize: cell, columns, rows, heights, bottom: HYPOGEUM };
}

function generate(): { model: Model; shapes: CollisionShape[] } {
  const model = new Model('colosseum', PALETTE);
  const shapes: CollisionShape[] = [];
  model.add(model.node('outer-wall', [0, 24, 60]), mats(outerWall(shapes)), 30);
  model.add(model.node('buttresses', [0, 20, 0]), mats(buttresses(shapes)), 30);
  model.add(model.node('inner-ring', [0, 15, 0]), mats(innerRing()), 30);
  model.add(model.node('ambulatories', [0, 10, 0]), mats(ambulatories()), 30);
  model.add(model.node('cavea', [0, 10, 0]), mats(cavea()), 30);
  model.add(model.node('arena', [0, -3, 0]), mats(arena(shapes)), 30);
  shapes.push(interiorField());
  return { model, shapes };
}

let generated: { model: Model; shapes: CollisionShape[] } | null = null;
function once(): { model: Model; shapes: CollisionShape[] } {
  generated ??= generate();
  return generated;
}

/** Outline of the building plus a margin, as (x, z) points. */
function ellipseOutline(a: number, b: number, n = 48): [number, number][] {
  return ellipseRing(0, 0, b, a, n);
}

const terrain: LandmarkTerrainZone[] = [
  // The elevation data is a surface model here: it holds the building as a mound (48 m above
  // sea level on the north wall) and the slope of the Oppian Hill reaches its north side. The
  // amphitheatre stands on its levelled travertine platform, at the level of the valley floor
  // around it (median of the data 100-150 m out on the south, west and east sides: 30.5 m).
  { shape: { kind: 'polygon', points: ellipseOutline(A + 14, B + 14) }, mode: 'flatten', heightMslM: 30.5, blendM: 45 },
  // The arena floor is open down to the hypogeum, 6 m below. The zone reaches a little under
  // the podium so that the step in the terrain is hidden by the masonry.
  { shape: { kind: 'polygon', points: ellipseOutline(ARENA_A + 4, ARENA_B + 4) }, mode: 'flatten', heightMslM: 30.5 + HYPOGEUM, blendM: 0 },
];

const dimensions: PublishedDimension[] = [
  { what: 'length of the ellipse (189 m): the ring of the outer wall, standing or marked by its pavement', valueM: 189, toleranceM: 1, measure: { kind: 'extent', axis: 'z', node: 'ambulatories' }, source: WIKI },
  { what: 'height of the outer wall (48 m)', valueM: 48, toleranceM: 0.5, measure: { kind: 'max', axis: 'y', node: 'outer-wall' }, source: WIKI },
  { what: 'width of the ellipse (156 m), measured on the pavement ring of the lost south side and the north wall', valueM: 156, toleranceM: 2.5, measure: { kind: 'extent', axis: 'x' }, source: WIKI },
  { what: 'arena length (87 m), the podium wall', valueM: 87, toleranceM: 3, measure: { kind: 'extent', axis: 'z', node: 'arena' }, source: WIKI },
  { what: 'arena width (55 m)', valueM: 55, toleranceM: 3, measure: { kind: 'extent', axis: 'x', node: 'arena' }, source: WIKI },
];

const definition: LandmarkDefinition = {
  id: 'colosseum',
  anchor: { latDeg: 41.890191, lonDeg: 12.4923235 },
  anchorNote:
    'Centre of the ellipse fitted (189 x 156 m) to the OpenStreetMap outline of the surviving outer wall, 10.3 m east of the list coordinate.',
  headingDeg: 110.5,
  headingNote: 'Bearing of the major axis of that ellipse toward the east-south-east; the standing outer wall is on the north (+X) side.',
  build: () => once().model,
  get collision() {
    return once().shapes;
  },
  exclusion: [{ kind: 'polygon', points: ellipseOutline(A + 3, B + 3, 40) }],
  terrain,
  placement: {
    // On the levelled platform (the terrain zone), around the building.
    samples: [
      [B + 6, 0],
      [-B - 6, 0],
      [0, A + 6],
      [0, -A - 6],
      [60, 70],
      [-60, -70],
    ],
    rule: 'median',
    baseY: 0,
    parts: [],
  },
  sources: [
    { label: 'Colosseum (Wikipedia): 189 x 156 m, 48 m high, arena 87 x 55 m, 80 arches, four storeys, the buttresses', url: WIKI },
    { label: 'Parco archeologico del Colosseo: the monument', url: PARCO },
    { label: 'OpenStreetMap (via OpenFreeMap tiles): outline of the surviving outer wall and the inner ring', url: OSM },
  ],
  dimensions,
};

export default definition;
