/**
 * Golden Gate Bridge, San Francisco (1937). Suspension bridge: two 227.4 m steel towers, a
 * 1280.2 m main span and two 342.9 m side spans hung from two 0.92 m main cables 27.4 m apart,
 * a 7.6 m deep stiffening truss under the roadway, the Fort Point arch and the approach
 * viaducts. International Orange.
 *
 * Model frame: +Z runs along the bridge toward Marin (north), +X to the west (left), origin on
 * the water at mid-span. Heights are metres above mean sea level (the placement puts y = 0 on
 * the water, which the terrain clamps to sea level).
 */
import { LANDMARK_PALETTE } from '../../lib/materials';
import { Model } from '../../lib/model';
import { box, tube } from '../../lib/primitives';
import { Soup } from '../../lib/soup';
import { add, normalize, scale, sub, type V3 } from '../../lib/vec';
import { beam, beamShape, boxShape } from '../parts';
import type { CollisionShape, LandmarkDefinition, PublishedDimension } from '../types';

const PALETTE = {
  orange: LANDMARK_PALETTE.internationalOrange,
  concrete: LANDMARK_PALETTE.concrete,
  asphalt: LANDMARK_PALETTE.asphalt,
};

const WIKI = 'https://en.wikipedia.org/wiki/Golden_Gate_Bridge';
const GGBHTD = 'https://www.goldengate.org/bridge/history-research/statistics-data/design-construction-stats/';
const OSM = 'https://www.openstreetmap.org/#map=16/37.8199/-122.4783';

/** Half the main span (1280.2 m between tower centres). */
const TOWER_Z = 640.1;
/** Tower centre + side span (342.9 m) = where the cables enter the anchorages. */
const ANCHOR_Z = 983.0;
/** Half the 27.4 m (90 ft) between the cable planes, which are also the tower leg centres. */
const CABLE_X = 13.7;
const TOWER_TOP = 227.4;
/** Roadway (top of deck) at mid-span, at the towers and at the anchorages. */
const ROAD_MID = 75.5;
const ROAD_TOWER = 73.5;
const ROAD_ANCHOR = 70;
/** Roadway where the approach viaducts meet the ground (OpenStreetMap bridge ends, terrain there). */
const SOUTH_END_Z = -1310;
const NORTH_END_Z = 1406;
const ROAD_SOUTH_END = 57;
const ROAD_NORTH_END = 72;
const TRUSS_DEPTH = 7.6;
/** Main cable centre at mid-span and on the tower saddles (sag 143 m). */
const CABLE_LOW = 78;
const CABLE_SADDLE = 221;
const CABLE_RADIUS = 0.462;
const SIDE_SAG = 8;
/** Suspenders every 50 ft. */
const SUSPENDER_STEP = 15.24;
const PANEL = 7.62;
const DECK_HALF_WIDTH = CABLE_X + 0.4;

/** Terrain (m above sea level) under the approach centre lines, read with probe.ts ground. */
const SOUTH_GROUND: readonly [number, number][] = [
  [-1310, 55.2], [-1283, 47.5], [-1255, 40.9], [-1229, 33.9], [-1202, 25.7], [-1189, 21.6],
  [-1165, 13.2], [-1140, 9.6], [-1100, 7.5], [-1060, 3.9], [-1030, 3.7], [-1000, 4.7], [-983, 1.7],
];
const NORTH_GROUND: readonly [number, number][] = [
  [983, 41.7], [1000, 43.8], [1040, 42.7], [1087, 28.3], [1150, 16.5], [1226, 15.4], [1256, 19.8],
  [1270, 19.8], [1299, 24.0], [1314, 31.8], [1343, 40.4], [1370, 53.7], [1382, 59.4], [1406, 71.4],
];

function interpolate(table: readonly [number, number][], z: number): number {
  for (let i = 0; i + 1 < table.length; i++) {
    const [z0, v0] = table[i];
    const [z1, v1] = table[i + 1];
    if ((z - z0) * (z - z1) <= 0) return z0 === z1 ? v0 : v0 + ((v1 - v0) * (z - z0)) / (z1 - z0);
  }
  return Math.abs(z - table[0][0]) < Math.abs(z - table[table.length - 1][0]) ? table[0][1] : table[table.length - 1][1];
}

function groundAt(z: number): number {
  return z < 0 ? interpolate(SOUTH_GROUND, z) : interpolate(NORTH_GROUND, z);
}

/** Top of the roadway above sea level. */
function roadY(z: number): number {
  const a = Math.abs(z);
  if (a <= TOWER_Z) return ROAD_MID - (ROAD_MID - ROAD_TOWER) * (z / TOWER_Z) ** 2;
  if (a <= ANCHOR_Z) return ROAD_TOWER + ((ROAD_ANCHOR - ROAD_TOWER) * (a - TOWER_Z)) / (ANCHOR_Z - TOWER_Z);
  if (z < 0) return ROAD_ANCHOR + ((ROAD_SOUTH_END - ROAD_ANCHOR) * (a - ANCHOR_Z)) / (-SOUTH_END_Z - ANCHOR_Z);
  return ROAD_ANCHOR + ((ROAD_NORTH_END - ROAD_ANCHOR) * (z - ANCHOR_Z)) / (NORTH_END_Z - ANCHOR_Z);
}

/** Centre line of the roadway: straight between the anchorages, the approaches curve east (south) and west (north). */
function centreX(z: number): number {
  if (z < -1140) return -0.00204 * (z + 1140) ** 2;
  if (z > 1220) return 0.00191 * (z - 1220) ** 2;
  return 0;
}

function roadPoint(z: number, dy = 0): V3 {
  return [centreX(z), roadY(z) + dy, z];
}

/** Unit horizontal vector across the road at z (pointing +X when the road runs straight north). */
function across(z: number): V3 {
  const t = normalize(sub(roadPoint(z + 1), roadPoint(z - 1)));
  return normalize([t[2], 0, -t[0]]);
}

/** Main cable centre height at z on the side x (x does not matter: both cables are alike). */
function cableY(z: number): number {
  const a = Math.abs(z);
  if (a <= TOWER_Z) return CABLE_LOW + (CABLE_SADDLE - CABLE_LOW) * (z / TOWER_Z) ** 2;
  const t = (a - TOWER_Z) / (ANCHOR_Z - TOWER_Z);
  return CABLE_SADDLE + (ROAD_ANCHOR + 3 - CABLE_SADDLE) * t - 4 * SIDE_SAG * t * (1 - t);
}

function chain(points: readonly V3[], width: number, depth: number, s: Soup): void {
  for (let i = 0; i + 1 < points.length; i++) s.append(beam(points[i], points[i + 1], width, depth, i === 0 || i === points.length - 2));
}

function range(from: number, to: number, step: number): number[] {
  const n = Math.max(1, Math.round((to - from) / step));
  return Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n);
}

/** Leg sections from OpenStreetMap building parts: [y0, y1, size across (x), size along (z), outer face |x|]. */
const LEG_SECTIONS: readonly [number, number, number, number, number][] = [
  [21, 74, 7.6, 14.0, 17.5],
  [74, 123, 7.6, 12.1, 17.5],
  [123, 162, 7.6, 10.2, 17.5],
  [162, 195, 5.7, 10.1, 16.4],
  [195, 225, 3.8, 7.8, 15.5],
];
/** Struts between the legs: [y0, y1]; the two lowest are below the deck. */
const STRUTS: readonly [number, number][] = [
  [24, 26],
  [50, 52],
  [111, 121],
  [151, 161],
  [185, 193],
  [215, 223],
];

function legInner(y: number): number {
  const s = LEG_SECTIONS.find(([y0, y1]) => y >= y0 && y <= y1) ?? LEG_SECTIONS[0];
  return s[4] - s[2];
}

function tower(zc: number, base: number, shapes: CollisionShape[]): { orange: Soup; concrete: Soup } {
  const orange = new Soup();
  const concrete = new Soup();
  // Pier (the south one stands in the strait inside its fender, the north one on the shore).
  concrete.append(box([-21.2, base, zc - 10.2], [21.2, 13, zc + 10.2]));
  shapes.push(boxShape([-21.2, base, zc - 10.2], [21.2, 13, zc + 10.2]));
  orange.append(box([-18.7, 13, zc - 8], [18.7, 21, zc + 8]));
  shapes.push(boxShape([-18.7, 13, zc - 8], [18.7, 21, zc + 8]));
  for (const side of [-1, 1]) {
    for (const [y0, y1, wx, wz, outer] of LEG_SECTIONS) {
      const inner = outer - wx;
      const x0 = side > 0 ? inner : -outer;
      const x1 = side > 0 ? outer : -inner;
      orange.append(box([x0, y0, zc - wz / 2], [x1, y1, zc + wz / 2]));
      shapes.push(boxShape([x0, y0, zc - wz / 2], [x1, y1, zc + wz / 2]));
      // Vertical ribs on the faces along the bridge: the tower's fluted look.
      for (const f of [-1, 1]) {
        for (const r of [0.2, 0.5, 0.8]) {
          const x = side * (inner + wx * r);
          orange.append(box([x - 0.35, y0, zc + f * (wz / 2) - 0.3], [x + 0.35, y1 - 1.2, zc + f * (wz / 2) + 0.3]));
        }
      }
      // Set-back ledge at the top of each section.
      orange.append(box([x0 - 0.3, y1 - 1, zc - wz / 2 - 0.3], [x1 + 0.3, y1, zc + wz / 2 + 0.3]));
    }
    // Saddle housing on top of each leg.
    const x0 = side > 0 ? 11.9 : -15.3;
    const x1 = side > 0 ? 15.3 : -11.9;
    orange.append(box([x0, 225, zc - 3.6], [x1, TOWER_TOP, zc + 3.6]));
    shapes.push(boxShape([x0, 225, zc - 3.6], [x1, TOWER_TOP, zc + 3.6]));
  }
  for (const [y0, y1] of STRUTS) {
    const half = legInner((y0 + y1) / 2) + 0.5;
    orange.append(box([-half, y0, zc - 1.9], [half, y1, zc + 1.9]));
    shapes.push(boxShape([-half, y0, zc - 1.9], [half, y1, zc + 1.9]));
    // Portal struts above the deck: recessed panels with vertical ribs.
    if (y1 - y0 > 5) {
      for (const f of [-1, 1]) {
        for (let x = -half + 2; x <= half - 2 + 1e-9; x += (2 * half - 4) / 6) {
          orange.append(box([x - 0.3, y0 + 0.8, zc + f * 1.9 - 0.25], [x + 0.3, y1 - 0.8, zc + f * 1.9 + 0.25]));
        }
      }
    }
  }
  // X-bracing between the legs below the deck.
  for (const [ya, yb] of [
    [26, 50],
    [52, 64],
  ]) {
    for (const f of [-1, 1]) {
      const z = zc + f * 1.2;
      const xa = legInner(ya);
      const xb = legInner(yb);
      orange.append(beam([-xa, ya, z], [xb, yb, z], 1.0, 1.4, false));
      orange.append(beam([xa, ya, z], [-xb, yb, z], 1.0, 1.4, false));
    }
  }
  return { orange, concrete };
}

function suspendedDeck(shapes: CollisionShape[]): { orange: Soup; asphalt: Soup } {
  const orange = new Soup();
  const asphalt = new Soup();
  const zs = range(-ANCHOR_Z, ANCHOR_Z, PANEL);
  const top = (z: number) => roadY(z) - 0.5;
  const bottom = (z: number) => top(z) - TRUSS_DEPTH;
  for (const side of [-1, 1]) {
    const x = side * CABLE_X;
    chain(zs.map((z) => [x, top(z), z]), 0.9, 0.9, orange);
    chain(zs.map((z) => [x, bottom(z), z]), 0.9, 0.9, orange);
    zs.forEach((z, i) => {
      orange.append(beam([x, bottom(z), z], [x, top(z), z], 0.5, 0.5, false));
      if (i + 1 < zs.length) {
        const zn = zs[i + 1];
        const [za, zb] = i % 2 === 0 ? [z, zn] : [zn, z];
        orange.append(beam([x, bottom(za), za], [x, top(zb), zb], 0.45, 0.45, false));
      }
    });
    // Railing along the deck edge.
    chain(range(-ANCHOR_Z, ANCHOR_Z, 4 * PANEL).map((z) => [side * (CABLE_X - 0.9), roadY(z) + 0.6, z]), 0.25, 1.2, orange);
  }
  // Bottom lateral bracing and floor beams.
  zs.forEach((z, i) => {
    orange.append(beam([-CABLE_X, bottom(z), z], [CABLE_X, bottom(z), z], 0.5, 0.7, false));
    if (i % 2 === 0 && i + 2 < zs.length) {
      const zn = zs[i + 2];
      orange.append(beam([-CABLE_X, bottom(z), z], [CABLE_X, bottom(zn), zn], 0.4, 0.4, false));
      orange.append(beam([CABLE_X, bottom(z), z], [-CABLE_X, bottom(zn), zn], 0.4, 0.4, false));
    }
  });
  // Road slab.
  const slabZ = range(-ANCHOR_Z, ANCHOR_Z, 2 * PANEL);
  for (let i = 0; i + 1 < slabZ.length; i++) {
    const a: V3 = [0, roadY(slabZ[i]) - 0.25, slabZ[i]];
    const b: V3 = [0, roadY(slabZ[i + 1]) - 0.25, slabZ[i + 1]];
    asphalt.append(beam(a, b, 2 * DECK_HALF_WIDTH, 0.5, i === 0 || i === slabZ.length - 2));
  }
  // Collision: the deck and trusses as boxes, from the bottom chords to railing height.
  const segZ = range(-ANCHOR_Z, ANCHOR_Z, 8 * PANEL);
  for (let i = 0; i + 1 < segZ.length; i++) {
    const za = segZ[i];
    const zb = segZ[i + 1];
    const mid = (y: (z: number) => number, z: number) => (y(z) + roadY(z) + 1.2) / 2;
    shapes.push(
      beamShape([0, mid(bottom, za), za], [0, mid(bottom, zb), zb], 2 * DECK_HALF_WIDTH + 0.9, roadY(za) + 1.2 - bottom(za) + 0.45, undefined, undefined, 1),
    );
  }
  return { orange, asphalt };
}

function cables(shapes: CollisionShape[]): Soup {
  const s = new Soup();
  const zs = range(-ANCHOR_Z, ANCHOR_Z, SUSPENDER_STEP / 2);
  for (const side of [-1, 1]) {
    const x = side * CABLE_X;
    const pts = zs.map((z): V3 => [x, cableY(z), z]);
    for (let i = 0; i + 1 < pts.length; i++) {
      s.append(tube(pts[i], pts[i + 1], CABLE_RADIUS, CABLE_RADIUS, { segments: 8, capStart: i === 0, capEnd: i === pts.length - 2 }));
    }
    // Suspenders (pairs of ropes, drawn as one thin member).
    for (let z = -ANCHOR_Z + SUSPENDER_STEP; z < ANCHOR_Z - 1; z += SUSPENDER_STEP) {
      if (Math.abs(Math.abs(z) - TOWER_Z) < 8) continue;
      const yTop = cableY(z) - CABLE_RADIUS;
      const yBottom = roadY(z) - 0.5;
      if (yTop - yBottom < 1.5) continue;
      s.append(beam([x, yBottom, z], [x, yTop, z], 0.12, 0.12, false));
    }
    // Collision: the cable as a chain of boxes about 40 m long.
    const cz = [...range(-ANCHOR_Z, -TOWER_Z, 42.9), ...range(-TOWER_Z, TOWER_Z, 40.0).slice(1), ...range(TOWER_Z, ANCHOR_Z, 42.9).slice(1)];
    for (let i = 0; i + 1 < cz.length; i++) {
      shapes.push(beamShape([x, cableY(cz[i]), cz[i]], [x, cableY(cz[i + 1]), cz[i + 1]], 1.4, 1.4, undefined, undefined, 0.5));
    }
  }
  return s;
}

/** Anchorage housing with its two Art Deco pylons, `dir` -1 south, +1 north. */
function anchorage(dir: number, shapes: CollisionShape[]): Soup {
  const s = new Soup();
  const z0 = dir * 966;
  const z1 = dir * 1000;
  const ground = Math.min(groundAt(z0), groundAt(z1), groundAt(dir * ANCHOR_Z)) - 4;
  const zmin = Math.min(z0, z1);
  const zmax = Math.max(z0, z1);
  const roadTop = roadY(dir * ANCHOR_Z) - 0.6;
  s.append(box([-22, ground, zmin], [22, roadTop, zmax]));
  shapes.push(boxShape([-22, ground, zmin], [22, roadTop, zmax]));
  for (const side of [-1, 1]) {
    const xc = side * 17.5;
    const zc = dir * 975;
    const yTop = roadTop + 22;
    s.append(box([xc - 3.2, roadTop, zc - 5], [xc + 3.2, yTop, zc + 5]));
    s.append(box([xc - 2.6, yTop, zc - 4.3], [xc + 2.6, yTop + 3, zc + 4.3]));
    s.append(box([xc - 3.6, roadTop + 8, zc - 5.4], [xc + 3.6, roadTop + 9, zc + 5.4]));
    shapes.push(boxShape([xc - 3.6, roadTop, zc - 5.4], [xc + 3.6, yTop + 3, zc + 5.4]));
  }
  return s;
}

/** The steel arch over Fort Point (span 97.5 m) and the concrete pylon S2 at its south end. */
function fortPointArch(shapes: CollisionShape[]): { orange: Soup; concrete: Soup } {
  const orange = new Soup();
  const concrete = new Soup();
  const zN = -1000;
  const zS = -1097.5;
  const spring = 6;
  const crown = roadY((zN + zS) / 2) - 0.5 - 5.2;
  const archY = (t: number) => spring + (crown - spring) * (1 - (2 * t - 1) ** 2);
  const ts = range(0, 1, 1 / 16);
  for (const x of [-9.5, 9.5]) {
    const pts = ts.map((t): V3 => [x, archY(t), zN + (zS - zN) * t]);
    chain(pts, 1.6, 3.2, orange);
    for (let i = 0; i + 2 < pts.length; i += 2) shapes.push(beamShape(pts[i], pts[i + 2], 2, 3.6, undefined, undefined, 0.5));
    // Spandrel posts up to the deck girder.
    for (let i = 1; i < ts.length - 1; i++) {
      const p = pts[i];
      const top = roadY(p[2]) - 5.5;
      if (top - p[1] > 1) orange.append(beam(p, [x, top, p[2]], 0.6, 0.6, false));
    }
  }
  for (let i = 0; i + 1 < ts.length; i += 2) {
    const za = zN + (zS - zN) * ts[i];
    const zb = zN + (zS - zN) * ts[i + 1];
    orange.append(beam([-9.5, archY(ts[i]), za], [9.5, archY(ts[i + 1]), zb], 0.5, 0.5, false));
    orange.append(beam([9.5, archY(ts[i]), za], [-9.5, archY(ts[i + 1]), zb], 0.5, 0.5, false));
  }
  // Footings and pylon S2.
  for (const z of [zN, zS]) concrete.append(box([-13, 1, z - 4], [13, spring + 1, z + 4]));
  const g = groundAt(zS) - 3;
  const top = roadY(zS) - 0.6;
  concrete.append(box([-16, g, zS - 9], [16, top, zS - 3]));
  shapes.push(boxShape([-16, g, zS - 9], [16, top, zS - 3]));
  for (const side of [-1, 1]) {
    const xc = side * 16.5;
    concrete.append(box([xc - 3, top, zS - 10], [xc + 3, top + 18, zS - 2]));
    concrete.append(box([xc - 2.4, top + 18, zS - 9.4], [xc + 2.4, top + 20.5, zS - 2.6]));
    shapes.push(boxShape([xc - 3, top, zS - 10], [xc + 3, top + 20.5, zS - 2]));
  }
  return { orange, concrete };
}

/**
 * An approach viaduct from z0 to z1 (z0 nearer the main bridge): deck slab and girder along the
 * (curving) centre line on steel bents, and an abutment where it reaches the ground.
 */
function approach(
  z0: number,
  z1: number,
  bentZ: readonly number[],
  shapes: CollisionShape[],
): { orange: Soup; members: Soup; asphalt: Soup; concrete: Soup } {
  const orange = new Soup();
  const members = new Soup();
  const asphalt = new Soup();
  const concrete = new Soup();
  const zs = range(z0, z1, Math.sign(z1 - z0) * 12);
  for (let i = 0; i + 1 < zs.length; i++) {
    const caps = i === 0 || i === zs.length - 2;
    asphalt.append(beam(roadPoint(zs[i], -0.25), roadPoint(zs[i + 1], -0.25), 27.4, 0.5, caps));
    orange.append(beam(roadPoint(zs[i], -2.9), roadPoint(zs[i + 1], -2.9), 22, 4.8, caps));
    for (const side of [-1, 1]) {
      const off = (z: number) => scale(across(z), side * 12.9);
      members.append(beam(add(roadPoint(zs[i], 0.6), off(zs[i])), add(roadPoint(zs[i + 1], 0.6), off(zs[i + 1])), 0.25, 1.2, caps));
    }
  }
  const stations = [z0, ...bentZ, z1];
  for (let i = 0; i + 1 < stations.length; i++) {
    shapes.push(beamShape(roadPoint(stations[i], -2.3), roadPoint(stations[i + 1], -2.3), 27.4, 6.4, undefined, undefined, 1));
  }
  for (const z of bentZ) {
    const g = groundAt(z) - 3;
    const topY = roadY(z) - 5.3;
    if (topY - g < 4) continue;
    const c = roadPoint(z);
    const a = across(z);
    const cols = [-9, 9].map((o): V3 => add([c[0], 0, c[2]], scale(a, o)));
    for (const p of cols) {
      members.append(beam([p[0], g, p[2]], [p[0], topY, p[2]], 1.8, 1.8));
      shapes.push(beamShape([p[0], g, p[2]], [p[0], topY, p[2]], 1.8, 1.8));
    }
    const levels = range(g + 3, topY, 14);
    for (let k = 0; k + 1 < levels.length; k++) {
      const [pa, pb] = cols;
      members.append(beam([pa[0], levels[k + 1], pa[2]], [pb[0], levels[k + 1], pb[2]], 0.8, 1.0, false));
      members.append(beam([pa[0], levels[k], pa[2]], [pb[0], levels[k + 1], pb[2]], 0.5, 0.5, false));
      members.append(beam([pb[0], levels[k], pb[2]], [pa[0], levels[k + 1], pa[2]], 0.5, 0.5, false));
    }
  }
  // Abutment where the road meets the ground.
  const end = roadPoint(z1);
  const a = across(z1);
  const t = normalize(sub(roadPoint(z1), roadPoint(z1 - Math.sign(z1 - z0))));
  const g = groundAt(z1) - 4;
  const corners = [-14, 14].flatMap((o) => [-6, 0].map((l) => add(add([end[0], 0, end[2]], scale(a, o)), scale(t, l))));
  const xs = corners.map((p) => p[0]);
  const zz = corners.map((p) => p[2]);
  const lo: V3 = [Math.min(...xs), g, Math.min(...zz)];
  const hi: V3 = [Math.max(...xs), end[1] - 0.5, Math.max(...zz)];
  concrete.append(box(lo, hi));
  shapes.push(boxShape(lo, hi));
  return { orange, members, asphalt, concrete };
}

function generate(): { model: Model; shapes: CollisionShape[] } {
  const model = new Model('golden-gate-bridge', PALETTE);
  const shapes: CollisionShape[] = [];
  for (const [name, zc, base] of [
    ['south-tower', -TOWER_Z, -6],
    ['north-tower', TOWER_Z, -4],
  ] as const) {
    const node = model.node(name, [0, 0, zc]);
    const t = tower(zc, base, shapes);
    model.add(node, { orange: t.orange, concrete: t.concrete }, 30);
  }
  const deck = suspendedDeck(shapes);
  // Thin members are smooth shaded (crease 100 degrees): their vertices are shared, which halves the file.
  const deckNode = model.node('deck', [0, ROAD_MID, 0]);
  model.add(deckNode, { asphalt: deck.asphalt }, 30);
  model.add(deckNode, { orange: deck.orange }, 100);
  model.add(model.node('cables', [0, CABLE_LOW, 0]), { orange: cables(shapes) }, 100);
  model.add(model.node('south-anchorage', [0, ROAD_ANCHOR, -ANCHOR_Z]), { concrete: anchorage(-1, shapes) }, 30);
  model.add(model.node('north-anchorage', [0, ROAD_ANCHOR, ANCHOR_Z]), { concrete: anchorage(1, shapes) }, 30);
  const arch = fortPointArch(shapes);
  const archNode = model.node('fort-point-arch', [0, 30, -1048]);
  model.add(archNode, { concrete: arch.concrete }, 30);
  model.add(archNode, { orange: arch.orange }, 100);
  for (const [name, pivot, part] of [
    ['south-approach', -1200, approach(-1000, SOUTH_END_Z, [-1133, -1169, -1205, -1241, -1277], shapes)],
    ['north-approach', 1200, approach(1000, NORTH_END_Z, [1040, 1080, 1120, 1160, 1200, 1240, 1280, 1320, 1355], shapes)],
  ] as const) {
    const node = model.node(name, [0, 60, pivot]);
    model.add(node, { orange: part.orange, asphalt: part.asphalt, concrete: part.concrete }, 30);
    model.add(node, { orange: part.members }, 100);
  }
  return { model, shapes };
}

/** Geometry and collision come from the same code; generated once, on first use. */
let generated: { model: Model; shapes: CollisionShape[] } | null = null;
function once(): { model: Model; shapes: CollisionShape[] } {
  generated ??= generate();
  return generated;
}

const dimensions: PublishedDimension[] = [
  {
    what: 'tower height above the water',
    valueM: 227.4,
    toleranceM: 0.5,
    measure: { kind: 'max', axis: 'y', node: 'south-tower' },
    source: WIKI,
  },
  {
    what: 'main span between the tower centres',
    valueM: 1280.2,
    toleranceM: 1,
    measure: { kind: 'distance', nodes: ['south-tower', 'north-tower'], axis: 'z' },
    source: GGBHTD,
  },
  {
    what: 'suspended structure, anchorage to anchorage (main span + two 342.9 m side spans)',
    valueM: 1966.0,
    toleranceM: 3,
    measure: { kind: 'extent', axis: 'z', node: 'cables' },
    source: GGBHTD,
  },
  {
    what: 'deck width, 90 ft between the cable planes plus chords',
    valueM: 28.2,
    toleranceM: 1,
    measure: { kind: 'extent', axis: 'x', node: 'deck' },
    source: GGBHTD,
  },
];

const definition: LandmarkDefinition = {
  id: 'golden-gate-bridge',
  anchor: { latDeg: 37.8197626, lonDeg: -122.4785601 },
  anchorNote:
    'Mid-span: halfway between the two tower centres measured on the OpenStreetMap building parts of the towers ' +
    '(22.9 m west and 15.3 m south of the list coordinate, which is on the deck slightly north-east of mid-span).',
  headingDeg: 354.7,
  headingNote: 'Bearing from the south tower centre to the north tower centre (OpenStreetMap tower parts), 1280.6 m apart.',
  build: () => once().model,
  get collision() {
    return once().shapes;
  },
  exclusion: [
    { kind: 'polygon', points: [[-24, -TOWER_Z - 12], [24, -TOWER_Z - 12], [24, -TOWER_Z + 12], [-24, -TOWER_Z + 12]] },
    { kind: 'polygon', points: [[-24, TOWER_Z - 12], [24, TOWER_Z - 12], [24, TOWER_Z + 12], [-24, TOWER_Z + 12]] },
  ],
  placement: {
    // Open water around mid-span: the terrain clamps the strait to sea level.
    samples: [
      [0, 0],
      [120, 0],
      [-120, 0],
      [0, 250],
      [0, -250],
      [150, 450],
      [-150, -450],
    ],
    rule: 'median',
    baseY: 0,
    parts: [],
  },
  sources: [
    { label: 'Golden Gate Bridge (Wikipedia): tower height, spans, clearance', url: WIKI },
    { label: 'Golden Gate Bridge Highway & Transportation District: design and construction statistics', url: GGBHTD },
    { label: 'OpenStreetMap (via OpenFreeMap tiles): tower parts, road centre lines, bridge ends', url: OSM },
  ],
  dimensions,
};

export default definition;
