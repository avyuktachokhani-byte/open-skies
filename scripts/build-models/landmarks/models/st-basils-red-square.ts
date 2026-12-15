/**
 * Red Square, Moscow: St. Basil's Cathedral (the Cathedral of the Intercession on the Moat,
 * 1555-1561) at the south end, and along the west side the Kremlin wall from the Nikolskaya
 * Tower to the Beklemishevskaya Tower on the river slope, with the Spasskaya Tower (clock and
 * ruby star), the Senate, Tsarskaya, Nabatnaya and Konstantino-Eleninskaya towers, Lenin's
 * Mausoleum and the Lobnoye Mesto. GUM and the State Historical Museum are left to
 * OpenStreetMap.
 *
 * St. Basil's: nine churches on one raised base (podklet) with its galleries: the tall central
 * Church of the Intercession with its octagonal tent, four large octagonal churches on the axes
 * and four small ones on the diagonals, each with a painted onion dome; the bell tower to the
 * south-east, St. Basil's own chapel (1588) on the north-east, the covered stairs with their
 * two porches and two small tents on the west front. Plan positions and radii are the
 * OpenStreetMap building parts of the cathedral; the OpenStreetMap heights put the cross of the
 * central church at 61 m while the published height is 47.5 m, so every height is the
 * OpenStreetMap height scaled by 47.5/61. The dome paint patterns (spirals, zigzags, scales)
 * and their colours follow photographs but are not a dome-by-dome survey.
 *
 * Model frame: origin at the centre of the central church on the ground, +Z along the axis
 * from it to the north large church (true bearing 333 degrees: the cathedral's octagons face
 * 63, 153, 243 and 333 degrees in OpenStreetMap), +X toward the Kremlin. Everything on the
 * Kremlin side is one part, `kremlin`, placed on the level of Red Square: terrain zones flatten
 * the square to 150.0 m above sea level (the elevation data 35-60 m out from the wall; next to
 * the wall the data holds the wall itself, the trees of the necropolis and the tribunes), so its
 * heights are metres above 150.0 m; on the river slope beyond the Nabatnaya Tower the wall
 * follows the elevation data sampled 14 m outside it (baked, same tiles as the game).
 */
import { Model } from '../../lib/model';
import { box, extrude, tube } from '../../lib/primitives';
import { Soup } from '../../lib/soup';
import type { V3 } from '../../lib/vec';
import {
  addTo,
  along,
  archOutline,
  around,
  checker,
  keelOutline,
  mergeInto,
  ngon,
  ngonPrism,
  offsetRing,
  onionProfile,
  paintedRevolve,
  plain,
  plateRing,
  spiral,
  starOutline,
  swallowtail,
  wallSlab,
  zigzag,
  type Paint,
  type XZ,
} from '../domes';
import type { CollisionShape, LandmarkDefinition, LandmarkExclusion, LandmarkTerrainZone, PublishedDimension } from '../types';

const PALETTE = {
  brick: { color: '#a3402f', metallic: 0, roughness: 0.85 },
  white: { color: '#ece5d6', metallic: 0, roughness: 0.75 },
  roof: { color: '#4b735c', metallic: 0.1, roughness: 0.6 },
  gold: { color: '#d8a93c', metallic: 0.7, roughness: 0.3 },
  green: { color: '#2f7b4d', metallic: 0.1, roughness: 0.45 },
  yellow: { color: '#e3b641', metallic: 0.1, roughness: 0.45 },
  red: { color: '#bb362b', metallic: 0.1, roughness: 0.45 },
  ivory: { color: '#efece2', metallic: 0.05, roughness: 0.5 },
  blue: { color: '#2d63a6', metallic: 0.1, roughness: 0.45 },
  orange: { color: '#d97b2e', metallic: 0.1, roughness: 0.45 },
  turquoise: { color: '#3d9b8b', metallic: 0.1, roughness: 0.45 },
  shadow: { color: '#3a2a26', metallic: 0, roughness: 0.9 },
  kremlin: { color: '#9b3a2a', metallic: 0, roughness: 0.85 },
  walkway: { color: '#7a3a2e', metallic: 0, roughness: 0.9 },
  tent: { color: '#3f6b52', metallic: 0.1, roughness: 0.55 },
  dial: { color: '#1e2430', metallic: 0.2, roughness: 0.5 },
  ruby: { color: '#b3122a', metallic: 0.3, roughness: 0.25, emissive: '#3c0309' },
  granite: { color: '#6b2b25', metallic: 0.05, roughness: 0.55 },
  graniteDark: { color: '#2a2422', metallic: 0.05, roughness: 0.5 },
  stone: { color: '#c7bfb0', metallic: 0, roughness: 0.85 },
};
type Mat = keyof typeof PALETTE;

const WIKI_BASIL = 'https://en.wikipedia.org/wiki/Saint_Basil%27s_Cathedral';
const WIKI_SPASSKAYA = 'https://en.wikipedia.org/wiki/Spasskaya_Tower';
const WIKI_TOWERS = 'https://en.wikipedia.org/wiki/Kremlin_towers';
const WIKI_WALL = 'https://en.wikipedia.org/wiki/Moscow_Kremlin_Wall';
const WIKI_MAUSOLEUM = 'https://en.wikipedia.org/wiki/Lenin%27s_Mausoleum';
const WIKI_LOBNOYE = 'https://en.wikipedia.org/wiki/Lobnoye_Mesto';
const OSM = 'https://www.openstreetmap.org/#map=17/55.75250/37.62000';

const HEADING = 333;
/** Centre of the central church, metres east and north of the list coordinate (OpenStreetMap parts). */
const ORIGIN_E = -2.51;
const ORIGIN_N = -1.73;

/** OpenStreetMap position (metres east, north of the list coordinate) -> model (x, z). */
function osm(e: number, n: number): [number, number] {
  const de = e - ORIGIN_E;
  const dn = n - ORIGIN_N;
  const s = Math.sin((HEADING * Math.PI) / 180);
  const c = Math.cos((HEADING * Math.PI) / 180);
  return [dn * s - de * c, de * s + dn * c];
}

/** Heights of the OpenStreetMap parts of the cathedral scaled to the published 47.5 m. */
const K = 47.5 / 61;

type Soups = Map<string, Soup>;

function put(m: Soups, key: Mat, s: Soup): void {
  addTo(m, key, s);
}

/** Rectangle outline in the model frame (x0..x1, z0..z1). */
function rect(x0: number, x1: number, z0: number, z1: number): [number, number][] {
  return [
    [x0, z0],
    [x1, z0],
    [x1, z1],
    [x0, z1],
  ];
}

/** Rectangle centred on c, `half` long along the unit direction u and `halfW` across it. */
function orientedRect(c: XZ, u: XZ, half: number, halfW: number): [number, number][] {
  const v: XZ = [u[1], -u[0]];
  return [
    [c[0] - u[0] * half - v[0] * halfW, c[1] - u[1] * half - v[1] * halfW],
    [c[0] + u[0] * half - v[0] * halfW, c[1] + u[1] * half - v[1] * halfW],
    [c[0] + u[0] * half + v[0] * halfW, c[1] + u[1] * half + v[1] * halfW],
    [c[0] - u[0] * half + v[0] * halfW, c[1] - u[1] * half + v[1] * halfW],
  ];
}

/** A gilded Orthodox cross standing on (x, y0, z), h tall, its bars along the model X axis. */
function cross(x: number, y0: number, z: number, h: number): Soup {
  const t = Math.max(0.06, h * 0.05);
  const s = box([x - t, y0, z - t], [x + t, y0 + h, z + t]);
  const bar = (y: number, half: number): Soup => box([x - half, y - t, z - t], [x + half, y + t, z + t]);
  s.append(bar(y0 + h * 0.7, h * 0.3));
  s.append(bar(y0 + h * 0.88, h * 0.16));
  // The slanted foot bar.
  s.append(bar(y0 + h * 0.4, h * 0.18).rotate([0, 0, 1], 0.4, [x, y0 + h * 0.4, z]));
  return s;
}

/** Projects the vertices of a surface revolved about (cx, cz) onto an octagon with corners at 22.5 + k 45 degrees. */
function octagonal(s: Soup, cx: number, cz: number): Soup {
  return s.map(([x, y, z]) => {
    const dx = x - cx;
    const dz = z - cz;
    if (Math.hypot(dx, dz) < 1e-9) return [x, y, z] as V3;
    // Bearing of the vertex (clockwise from +Z, x = -sin); the face normals are at k 45 degrees.
    const deg = (Math.atan2(-dx, dz) * 180) / Math.PI;
    const off = ((deg % 45) + 45) % 45;
    const delta = Math.min(off, 45 - off);
    const k = Math.cos((22.5 * Math.PI) / 180) / Math.cos((delta * Math.PI) / 180);
    return [cx + dx * k, y, cz + dz * k] as V3;
  });
}

// ---------------------------------------------------------------------------------------------
// St. Basil's Cathedral
// ---------------------------------------------------------------------------------------------

/** The gallery level: the podklet with the galleries on top (OpenStreetMap way 30629113, model frame). */
const GALLERY_OUTLINE: readonly XZ[] = [
  [-5.2, -16.0], [-2.5, -19.1], [1.6, -18.9], [4.3, -16.1], [4.4, -11.8], [12.4, -11.9], [12.5, -5.5], [16.7, -5.6],
  [20.0, -2.4], [20.0, 2.1], [17.0, 5.1], [12.4, 5.1], [12.5, 11.5], [3.8, 11.6], [3.8, 15.4], [1.2, 18.2],
  [-2.6, 18.2], [-5.3, 15.3], [-5.2, 11.5], [-13.2, 11.6], [-13.3, 4.4], [-16.8, 4.5], [-19.5, 1.6], [-19.4, -2.1],
  [-16.7, -4.5], [-13.3, -4.6], [-13.3, -11.8], [-5.4, -11.9],
];

/** The gallery as convex pieces for collision: the centre square and the four arms. */
const GALLERY_PIECES: readonly (readonly XZ[])[] = [
  rect(-13.3, 12.5, -11.9, 11.6),
  rect(-5.3, 4.4, 11.6, 18.2),
  rect(-5.3, 4.4, -19.1, -11.9),
  rect(12.5, 20.0, -5.6, 5.1),
  rect(-19.5, -13.3, -4.6, 4.5),
];

/** The whole cathedral with porches, chapel and bell tower (OpenStreetMap way 30305683, model frame). */
const CATHEDRAL_OUTLINE: readonly XZ[] = [
  [11.1, -19.0], [10.6, -18.9], [10.8, -22.9], [10.5, -23.1], [10.4, -25.0], [16.9, -25.1], [16.7, -23.3], [16.2, -23.2],
  [16.8, -19.1], [16.1, -19.1], [16.4, -5.7], [20.0, -2.4], [20.0, 2.1], [17.0, 5.1], [17.4, 19.7], [17.9, 19.6],
  [18.2, 26.5], [10.9, 26.6], [11.1, 24.8], [11.5, 24.6], [11.1, 19.5], [11.7, 19.8], [11.8, 16.0], [6.0, 16.1],
  [3.8, 15.4], [1.2, 18.2], [-2.6, 18.2], [-4.8, 15.9], [-9.8, 16.0], [-9.7, 21.0], [-17.6, 21.1], [-17.6, 16.5],
  [-21.8, 16.7], [-23.3, 15.1], [-23.3, 12.9], [-22.5, 11.4], [-24.2, 9.4], [-24.3, 8.2], [-24.2, 6.4], [-22.6, 4.2],
  [-19.9, 4.0], [-19.0, 2.2], [-19.5, 1.6], [-19.4, -2.1], [-18.1, -3.3], [-21.1, -4.8], [-20.9, -7.4], [-20.0, -8.4],
  [-20.4, -10.5], [-28.4, -12.0], [-26.4, -20.4], [-17.5, -18.5], [-17.8, -17.9], [-15.4, -17.4], [-6.4, -16.6], [-5.2, -16.0],
  [-2.5, -19.1], [1.6, -18.9], [4.3, -16.1], [11.4, -16.6],
];

const BASE_TOP = 11 * K; // gallery roof level (OSM 11 m)

interface ChapelSpec {
  at: [number, number];
  /** Octagon circumradius of the body. */
  body: number;
  bodyTop: number;
  drum: number;
  drumTop: number;
  domeMax: number;
  domeTop: number;
  crossTop: number;
  paint: Paint;
  /** Kokoshnik plate width and height. */
  kokoshnik: [number, number];
}

const DOME_SEGMENTS = 24;

function large(at: [number, number], paint: Paint): ChapelSpec {
  return { at, body: 4.6, bodyTop: 19 * K, drum: 3.3, drumTop: 26.5 * K, domeMax: 4.3, domeTop: 37 * K, crossTop: 39 * K, paint, kokoshnik: [3.1, 2.4] };
}

function small(at: [number, number], paint: Paint): ChapelSpec {
  return { at, body: 3.3, bodyTop: 16.7 * K, drum: 2.3, drumTop: 21 * K, domeMax: 3.0, domeTop: 26.5 * K, crossTop: 28 * K, paint, kokoshnik: [2.3, 1.7] };
}

const CHAPELS: ChapelSpec[] = [
  // North (Cyprian and Justina): green and yellow spirals.
  large(osm(-8.27, 10.75), spiral('green', 'yellow', DOME_SEGMENTS, 4, 0.9)),
  // East (Trinity): green with an ivory zigzag.
  large(osm(10.74, 4.98), zigzag('green', 'ivory', DOME_SEGMENTS, 6, 2)),
  // South (St. Nicholas Velikoretsky): red and white spirals.
  large(osm(4.19, -14.13), spiral('red', 'ivory', DOME_SEGMENTS, 3, -1)),
  // West (Entry into Jerusalem, toward the Kremlin): orange and green scales.
  large(osm(-15.5, -8.56), checker('orange', 'green', 2)),
  small(osm(2.0, 8.88), spiral('blue', 'ivory', DOME_SEGMENTS, 4, 1)),
  small(osm(8.87, -4.3), spiral('yellow', 'red', DOME_SEGMENTS, 4, -1)),
  small(osm(-6.33, -12.13), zigzag('turquoise', 'yellow', DOME_SEGMENTS, 6, 2)),
  small(osm(-13.18, 1.08), checker('green', 'yellow', 2)),
];

/** Octagons of the cathedral face the axes: corners at 22.5 degrees + k 45 in the model frame. */
const OCT = 22.5;

function chapel(c: ChapelSpec, into: Soups, shapes: CollisionShape[]): void {
  const [x, z] = c.at;
  put(into, 'brick', ngonPrism(x, z, c.body, 8, BASE_TOP - 1, c.bodyTop, OCT));
  // White cornice and the ring of keel-shaped kokoshniks above it.
  put(into, 'white', ngonPrism(x, z, c.body + 0.25, 8, c.bodyTop - 0.5, c.bodyTop, OCT));
  const apothem = c.body * Math.cos(Math.PI / 8);
  put(into, 'white', plateRing(x, z, apothem - 0.2, 8, 0, c.bodyTop, keelOutline(c.kokoshnik[0], c.kokoshnik[1]), 0.35));
  // Drum with a white band and cornice.
  const band = c.bodyTop + (c.drumTop - c.bodyTop) * 0.45;
  put(into, 'brick', ngonPrism(x, z, c.drum, 16, c.bodyTop - 0.3, c.drumTop));
  put(into, 'white', ngonPrism(x, z, c.drum + 0.12, 16, band, band + 0.5));
  put(into, 'white', ngonPrism(x, z, c.drum + 0.3, 16, c.drumTop - 0.45, c.drumTop));
  // Onion dome and cross.
  mergeInto(into, paintedRevolve(x, z, onionProfile(c.drumTop, c.drum * 0.95, c.domeMax, c.domeTop - c.drumTop), DOME_SEGMENTS, c.paint));
  put(into, 'gold', cross(x, c.domeTop - 0.2, z, c.crossTop - c.domeTop + 0.2));
  shapes.push({ kind: 'cylinder', base: [x, BASE_TOP, z], radius: c.body, height: c.drumTop - BASE_TOP });
  shapes.push({ kind: 'frustum', base: [x, c.drumTop, z], height: c.domeTop - c.drumTop, radiusBottom: c.domeMax, radiusTop: 0.4 });
}

const CENTRAL = {
  lower: 8.4,
  lowerTop: 25 * K,
  upper: 7.0,
  upperTop: 29 * K,
  drum: 5.2,
  drumTop: 40 * K,
  tentBase: 4.9,
  tentTop: 51 * K,
  tentTopR: 1.05,
  lanternTop: 55 * K,
  domeMax: 1.95,
  domeTop: 59.3 * K,
  crossTop: 47.5,
};

function centralChurch(into: Soups, shapes: CollisionShape[]): void {
  const c = CENTRAL;
  put(into, 'brick', ngonPrism(0, 0, c.lower, 8, BASE_TOP - 1, c.lowerTop, OCT));
  put(into, 'white', ngonPrism(0, 0, c.lower + 0.3, 8, c.lowerTop - 0.6, c.lowerTop, OCT));
  // White pilasters at the corners of the lower octagon and tall white arched panels between them.
  for (let k = 0; k < 8; k++) {
    const [px, pz] = around(0, 0, c.lower - 0.1, OCT + k * 45);
    put(into, 'white', box([px - 0.35, BASE_TOP, pz - 0.35], [px + 0.35, c.lowerTop - 0.6, pz + 0.35]));
  }
  put(into, 'white', plateRing(0, 0, c.lower * Math.cos(Math.PI / 8) - 0.05, 8, 0, BASE_TOP + 2.2, archOutline(2.6, 5.6, 0.2), 0.12));
  put(into, 'brick', ngonPrism(0, 0, c.upper, 8, c.lowerTop - 0.3, c.upperTop, OCT));
  put(into, 'white', ngonPrism(0, 0, c.upper + 0.3, 8, c.upperTop - 0.5, c.upperTop, OCT));
  // Rows of kokoshniks stepping in toward the tent.
  const ap1 = c.upper * Math.cos(Math.PI / 8);
  put(into, 'white', plateRing(0, 0, ap1 - 0.3, 8, 0, c.upperTop, keelOutline(4.6, 2.9), 0.4));
  put(into, 'brick', plateRing(0, 0, ap1 - 0.75, 8, 0, c.upperTop - 0.2, keelOutline(3.8, 2.6), 0.45));
  put(into, 'white', plateRing(0, 0, c.drum * 0.95, 8, 22.5, c.upperTop + 1.8, keelOutline(3.4, 2.5), 0.4));
  // The octagonal drum of the tent, its cornice and a row of small kokoshniks.
  put(into, 'brick', ngonPrism(0, 0, c.drum, 8, c.upperTop - 0.3, c.drumTop, OCT));
  put(into, 'white', ngonPrism(0, 0, c.drum + 0.35, 8, c.drumTop - 0.6, c.drumTop, OCT));
  put(into, 'white', plateRing(0, 0, c.drum * Math.cos(Math.PI / 8) - 0.2, 8, 0, c.drumTop, keelOutline(2.6, 1.6), 0.3));
  // The tent: red with a white diamond lattice, white edge ribs.
  const rows = 10;
  const tentProfile: [number, number][] = Array.from({ length: rows + 1 }, (_, i) => {
    const t = i / rows;
    return [c.drumTop + (c.tentTop - c.drumTop) * t, c.tentBase + (c.tentTopR - c.tentBase) * t];
  });
  for (const [k, s] of paintedRevolve(0, 0, tentProfile, 16, checker('brick', 'white', 1), OCT)) {
    put(into, k as Mat, octagonal(s, 0, 0));
  }
  for (let k = 0; k < 8; k++) {
    const a = around(0, 0, c.tentBase + 0.05, OCT + k * 45);
    const b = around(0, 0, c.tentTopR + 0.05, OCT + k * 45);
    put(into, 'white', tube([a[0], c.drumTop, a[1]], [b[0], c.tentTop, b[1]], 0.18, 0.12, { segments: 4 }));
  }
  // Lantern, gilded onion, cross.
  put(into, 'white', ngonPrism(0, 0, c.tentTopR + 0.25, 8, c.tentTop - 0.2, c.tentTop + 0.3, OCT));
  put(into, 'brick', ngonPrism(0, 0, c.tentTopR, 12, c.tentTop, c.lanternTop));
  put(into, 'white', ngonPrism(0, 0, c.tentTopR + 0.2, 12, c.lanternTop - 0.3, c.lanternTop));
  mergeInto(into, paintedRevolve(0, 0, onionProfile(c.lanternTop, c.tentTopR, c.domeMax, c.domeTop - c.lanternTop), 16, plain('gold')));
  put(into, 'gold', cross(0, c.domeTop - 0.1, 0, c.crossTop - c.domeTop + 0.1));
  shapes.push({ kind: 'cylinder', base: [0, BASE_TOP, 0], radius: c.lower, height: c.lowerTop - BASE_TOP });
  shapes.push({ kind: 'cylinder', base: [0, c.lowerTop, 0], radius: c.upper, height: c.drumTop - c.lowerTop });
  shapes.push({ kind: 'frustum', base: [0, c.drumTop, 0], height: c.tentTop - c.drumTop, radiusBottom: c.tentBase, radiusTop: c.tentTopR });
  shapes.push({ kind: 'cylinder', base: [0, c.tentTop, 0], radius: c.domeMax, height: c.crossTop - c.tentTop });
}

function belltower(into: Soups, shapes: CollisionShape[]): void {
  const corners = (
    [
      [19.8, -2.2],
      [27.9, 0.2],
      [29.9, -7.9],
      [21.8, -9.9],
    ] as const
  ).map(([e, n]) => osm(e, n));
  const [x, z] = osm(24.82, -5.01);
  const baseTop = 9 * K;
  const octTop = 18 * K;
  const tentTop = 29 * K;
  const lanternTop = 30.2 * K;
  const domeTop = 31.4 * K;
  put(into, 'brick', extrude(corners, -3, baseTop));
  put(into, 'white', extrude(offsetRing(corners, 0.25), baseTop - 0.5, baseTop));
  // The open belfry: an octagon with dark arched openings.
  const r = 3.8;
  put(into, 'brick', ngonPrism(x, z, r, 8, baseTop - 0.3, octTop, OCT));
  const ap = r * Math.cos(Math.PI / 8);
  put(into, 'shadow', plateRing(x, z, ap - 0.05, 8, 0, baseTop + 0.6, archOutline(2.0, octTop - baseTop - 1.6), 0.12));
  put(into, 'white', ngonPrism(x, z, r + 0.3, 8, octTop - 0.5, octTop, OCT));
  // Tent with two rows of small dormers (slukhi), lantern, gilded onion.
  put(into, 'tent', ngonPrism(x, z, 3.3, 8, octTop, tentTop, OCT, 0.6 / 3.3));
  for (const [frac, size] of [
    [0.15, 1.0],
    [0.45, 0.75],
  ] as const) {
    const y = octTop + (tentTop - octTop) * frac;
    const rr = (3.3 + (0.6 - 3.3) * (frac + 0.06)) * Math.cos(Math.PI / 8);
    put(into, 'white', plateRing(x, z, rr - 0.3, 8, 0, y, keelOutline(size, size * 1.3), 0.5));
  }
  put(into, 'brick', ngonPrism(x, z, 0.6, 8, tentTop - 0.1, lanternTop, OCT));
  mergeInto(into, paintedRevolve(x, z, onionProfile(lanternTop, 0.55, 0.95, domeTop - lanternTop), 12, plain('gold')));
  put(into, 'gold', cross(x, domeTop - 0.1, z, 1.1));
  shapes.push({ kind: 'prism', outline: corners, bottom: -3, top: baseTop });
  shapes.push({ kind: 'cylinder', base: [x, baseTop, z], radius: r, height: octTop - baseTop });
  shapes.push({ kind: 'frustum', base: [x, octTop, z], height: domeTop - octTop, radiusBottom: 3.3, radiusTop: 0.4 });
}

/** St. Basil's own chapel (1588) on the north-east and the annex beside it. */
function basilChapel(into: Soups, shapes: CollisionShape[]): void {
  const [x, z] = [-16.9, 7.5];
  const top = 9 * K;
  put(into, 'brick', ngonPrism(x, z, 5.4, 8, -3, top, OCT));
  put(into, 'white', ngonPrism(x, z, 5.7, 8, top - 0.5, top, OCT));
  put(into, 'roof', ngonPrism(x, z, 5.5, 8, top, top + 1.2, OCT, 0.5));
  const drumTop = 15 * K;
  put(into, 'brick', ngonPrism(x, z, 2.2, 16, top, drumTop));
  put(into, 'white', ngonPrism(x, z, 2.45, 16, drumTop - 0.4, drumTop));
  const domeTop = 23 * K;
  mergeInto(into, paintedRevolve(x, z, onionProfile(drumTop, 2.1, 2.6, domeTop - drumTop), 20, zigzag('green', 'yellow', 20, 5, 2)));
  put(into, 'gold', cross(x, domeTop - 0.1, z, 24.8 * K - domeTop + 0.1));
  shapes.push({ kind: 'cylinder', base: [x, -3, z], radius: 5.4, height: top + 3 });
  shapes.push({ kind: 'frustum', base: [x, top, z], height: domeTop - top, radiusBottom: 2.6, radiusTop: 0.3 });
  // The annex north of it (OpenStreetMap 8 m).
  const annex = rect(-17.6, -9.7, 15.9, 21.0);
  put(into, 'brick', extrude(annex, -3, 8 * K));
  put(into, 'roof', extrude(offsetRing(annex, 0.3), 8 * K, 8 * K + 1.4, [], 0.55));
  shapes.push({ kind: 'prism', outline: annex, bottom: -3, top: 8 * K });
}

/**
 * The west front: the two covered stairs from the porches up to the gallery, each with a small
 * tent over its landing, and the two porches with their tents (OpenStreetMap parts).
 */
function westFront(into: Soups, shapes: CollisionShape[]): void {
  for (const sgn of [-1, 1]) {
    const span = (z0: number, z1: number): [number, number] => [Math.min(z0 * sgn, z1 * sgn), Math.max(z0 * sgn, z1 * sgn)];
    // Stair blocks rising toward the gallery (OSM 7, 10 and 11 m).
    const blocks: [number, number, [number, number], number][] = [
      [11.4, 16.8, span(16.4, 19.6), 7 * K],
      [11.4, 17.2, span(11.0, 16.4), 10 * K],
      [11.6, 17.0, span(4.6, 11.0), 11 * K],
    ];
    for (const [x0, x1, [z0, z1], top] of blocks) {
      const outline = rect(x0, x1, z0, z1);
      put(into, 'brick', extrude(outline, -3, top - 0.4));
      put(into, 'white', extrude(offsetRing(outline, 0.15), top - 0.4, top));
      shapes.push({ kind: 'prism', outline, bottom: -3, top });
    }
    const [pz0, pz1] = span(19.6, 25.8);
    const porch = rect(10.6, 17.6, pz0, pz1);
    put(into, 'brick', extrude(porch, -3, 9 * K - 0.4));
    put(into, 'white', extrude(offsetRing(porch, 0.15), 9 * K - 0.4, 9 * K));
    put(into, 'shadow', wallSlab([17.62, 22.7 * sgn], 0.3, 1, 0, archOutline(2.4, 3.6), 0.1));
    shapes.push({ kind: 'prism', outline: porch, bottom: -3, top: 9 * K });
    // Landing tent over the stairs and the porch tent.
    const tents: [number, number, number, number][] = [
      [14.3, 13.8 * sgn, 10 * K, 15 * K],
      [14.3, 22.6 * sgn, 9 * K, 14 * K],
    ];
    for (const [x, z, y0, y1] of tents) {
      put(into, 'brick', ngonPrism(x, z, 2.4, 8, y0 - 0.2, y0 + 1.0, OCT));
      put(into, 'roof', ngonPrism(x, z, 2.6, 8, y0 + 1.0, y1, OCT, 0.12));
      put(into, 'gold', ngonPrism(x, z, 0.32, 8, y1 - 0.2, y1 + 0.6, OCT, 0.15));
      shapes.push({ kind: 'frustum', base: [x, y0, z], height: y1 - y0, radiusBottom: 2.6, radiusTop: 0.3 });
    }
  }
}

function inside(poly: readonly XZ[], p: XZ): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}

/** The outward unit normal of a closed outline at a point p on an edge with direction d. */
function outwardNormal(outline: readonly XZ[], p: XZ, d: XZ): XZ {
  const n: XZ = [d[1], -d[0]];
  return inside(outline, [p[0] + n[0] * 0.3, p[1] + n[1] * 0.3]) ? [-n[0], -n[1]] : n;
}

function cathedral(into: Soups, shapes: CollisionShape[]): void {
  // White-stone plinth, the brick podklet and galleries, the white cornice and the green gallery roof.
  put(into, 'white', extrude(offsetRing(GALLERY_OUTLINE, 0.3), -3, 1.2));
  put(into, 'brick', extrude(GALLERY_OUTLINE, 1.0, BASE_TOP - 0.4));
  put(into, 'white', extrude(offsetRing(GALLERY_OUTLINE, 0.2), BASE_TOP - 0.5, BASE_TOP));
  put(into, 'roof', extrude(offsetRing(GALLERY_OUTLINE, -0.3), BASE_TOP, BASE_TOP + 0.5));
  // The arcade of the podklet and the windows of the gallery: white arch frames and dark windows round the outline.
  for (const { p, d } of along([...GALLERY_OUTLINE, GALLERY_OUTLINE[0]], 3.4, 1.7)) {
    const n = outwardNormal(GALLERY_OUTLINE, p, d);
    put(into, 'white', wallSlab(p, 1.4, n[0], n[1], archOutline(1.5, 2.8), 0.12));
    put(into, 'shadow', wallSlab(p, 4.8, n[0], n[1], archOutline(0.8, 1.6), 0.1));
  }
  for (const outline of GALLERY_PIECES) shapes.push({ kind: 'prism', outline, bottom: -3, top: BASE_TOP });
  for (const c of CHAPELS) chapel(c, into, shapes);
  centralChurch(into, shapes);
  belltower(into, shapes);
  basilChapel(into, shapes);
  westFront(into, shapes);
}

/** Lobnoye Mesto: the round stone platform on the square in front of the cathedral. */
const LOBNOE = osm(-37.0, 81.3);
function lobnoe(into: Soups, shapes: CollisionShape[]): void {
  const [x, z] = LOBNOE;
  put(into, 'stone', ngonPrism(x, z, 6.4, 32, -1.5, 1.4));
  put(into, 'stone', extrude(ngon(x, z, 6.4, 32), 1.4, 2.4, [ngon(x, z, 5.9, 32)]));
  put(into, 'shadow', ngonPrism(x, z, 6.5, 32, 0.8, 1.0));
  shapes.push({ kind: 'cylinder', base: [x, -1.5, z], radius: 6.4, height: 3.9 });
}

// ---------------------------------------------------------------------------------------------
// The Kremlin side (part `kremlin`, heights above 150.0 m MSL)
// ---------------------------------------------------------------------------------------------

const KREMLIN = 'kremlin';

/**
 * Centre line of the wall from the Nikolskaya Tower to the Beklemishevskaya Tower (OpenStreetMap
 * wall parts), model frame; both ends are carried into the end towers.
 */
const WALL_PATH: readonly XZ[] = [
  [192.87, 347.43], [147.01, 204.74], [142.81, 195.81], [100.74, 57.99], [94.79, 41.6], [96.66, 21.17], [97.12, 16.52],
  [100.9, -27.57], [103.56, -36.2], [112.31, -101.94], [112.23, -117.31], [128.41, -219.55], [131.21, -273.78],
];
/** How far the first point above lies before the start of the OpenStreetMap wall (the profile's 0). */
const WALL_START = Math.hypot(192.87 - 198.33, 347.43 - 341.04);

/**
 * [distance along the OpenStreetMap wall, ground at the outer face (smoothed), foundation
 * bottom, wall body height] every 8 m. Up to the Nabatnaya Tower (395 m) the ground is the
 * flattened square (0 = 150.0 m MSL); beyond it the elevation data 14 m outside the wall,
 * smoothed over 32 m. The wall is 12 m to the walkway along the square and 15 m on the river
 * slope.
 */
const WALL_PROFILE: readonly (readonly [number, number, number, number])[] = [
  [0, 0, -3, 12], [376, 0, -3, 12], [384, -0.1, -3.1, 12], [392, -0.34, -3.34, 12], [400, -0.66, -3.66, 12],
  [408, -1.11, -4.23, 12], [416, -1.72, -4.72, 12], [424, -2.35, -5.35, 12], [432, -2.97, -6.06, 12],
  [440, -3.68, -6.68, 12], [448, -4.41, -7.41, 12], [456, -5.21, -8.21, 12], [464, -6.15, -9.15, 12],
  [472, -7.08, -10.08, 12], [480, -8.0, -11.3, 15], [488, -8.9, -12.02, 15], [496, -9.73, -12.73, 15],
  [504, -10.47, -13.47, 15], [512, -11.29, -14.29, 15], [520, -12.21, -15.21, 15], [528, -13.22, -16.22, 15],
  [536, -14.3, -17.32, 15], [544, -15.4, -18.48, 15], [552, -16.47, -19.59, 15], [560, -17.54, -20.54, 15],
  [568, -18.49, -21.49, 15], [576, -19.38, -22.67, 15], [584, -20.29, -23.29, 15], [592, -21.19, -24.19, 15],
  [600, -22.02, -25.02, 15], [608, -22.8, -25.99, 15], [616, -23.24, -26.79, 15], [624, -23.65, -27.17, 15],
];

/** Distance along the OpenStreetMap wall where the flattened square ends (the Nabatnaya Tower). */
const ZONE_END = 395.5;

function profileAt(pathS: number): { ground: number; bottom: number; body: number } {
  const s = pathS - WALL_START;
  const p = WALL_PROFILE;
  if (s <= p[0][0]) return { ground: p[0][1], bottom: p[0][2], body: p[0][3] };
  for (let i = 0; i + 1 < p.length; i++) {
    if (s <= p[i + 1][0]) {
      const t = (s - p[i][0]) / (p[i + 1][0] - p[i][0]);
      return {
        ground: p[i][1] + (p[i + 1][1] - p[i][1]) * t,
        bottom: p[i][2] + (p[i + 1][2] - p[i][2]) * t,
        body: t < 0.5 ? p[i][3] : p[i + 1][3],
      };
    }
  }
  const l = p[p.length - 1];
  return { ground: l[1], bottom: l[2], body: l[3] };
}

const WALL_HALF = 2.0;
const MERLON_W = 1.3;
const MERLON_H = 2.4;
const MERLON_STEP = 2.15;

interface Tower {
  at: [number, number];
  /** Bearing of the tower's faces in the model frame (the local wall direction). */
  faceDeg: number;
  /** Ground under the tower relative to 150.0 m MSL (elevation data round the tower). */
  ground: number;
  /** Radius kept clear of merlons round the tower. */
  clear: number;
}

/** Bearing (degrees clockwise from +Z, x = -sin) of the wall segment nearest a point. */
function wallBearingNear(x: number, z: number): number {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i + 1 < WALL_PATH.length; i++) {
    const a = WALL_PATH[i];
    const b = WALL_PATH[i + 1];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz)));
    const d = Math.hypot(a[0] + dx * t - x, a[1] + dz * t - z);
    if (d < bestD) {
      bestD = d;
      best = (Math.atan2(-dx, dz) * 180) / Math.PI;
    }
  }
  return best;
}

function tower(e: number, n: number, ground: number, clear: number): Tower {
  const at = osm(e, n);
  return { at, faceDeg: wallBearingNear(at[0], at[1]), ground, clear };
}

const TOWERS = {
  nikolskaya: tower(-334.2, 222.4, 0, 8.5),
  senate: tower(-221.9, 111.5, 0, 7.5),
  spasskaya: tower(-109.4, 1.4, 0, 8.5),
  tsarskaya: tower(-97.4, -28.9, 0, 3.2),
  nabatnaya: tower(-78.5, -76.4, -1.2, 7.5),
  konstantino: tower(-48.4, -148.5, -9.7, 9),
  beklemishevskaya: tower(6.5, -308.9, -26.6, 7),
};
type TowerName = keyof typeof TOWERS;
/** Centres of the gate foreworks of the Spasskaya and Nikolskaya towers (OpenStreetMap parts, model frame). */
const SPASSKAYA_FOREWORK: XZ = [83.1, 55.9];
const NIKOLSKAYA_FOREWORK: XZ = [183.2, 353.8];

/** A square stage of a tower: centred on the tower, side `side`, faces along the tower's bearing. */
function square(t: Tower, side: number, y0: number, y1: number, topScale = 1): Soup {
  return ngonPrism(t.at[0], t.at[1], (side / 2) * Math.SQRT2, 4, y0, y1, t.faceDeg + 45, topScale);
}

function octagon(t: Tower, r: number, y0: number, y1: number, topScale = 1): Soup {
  return ngonPrism(t.at[0], t.at[1], r, 8, y0, y1, t.faceDeg + 22.5, topScale);
}

/** Plates on the four faces of a square stage (side), standing at y. */
function onFaces(t: Tower, side: number, y: number, outline: readonly XZ[], thick: number): Soup {
  return plateRing(t.at[0], t.at[1], side / 2 - 0.05, 4, t.faceDeg, y, outline, thick);
}

/** A crown of swallowtail merlons round a square stage. */
function merlonCrown(t: Tower, side: number, y: number): Soup {
  const s = new Soup();
  const count = Math.max(2, Math.round(side / MERLON_STEP));
  for (let f = 0; f < 4; f++) {
    const deg = t.faceDeg + f * 90;
    const [nx, nz] = around(0, 0, 1, deg);
    const [rx, rz] = around(0, 0, 1, deg + 90);
    for (let k = 0; k < count; k++) {
      const u = -side / 2 + (k + 0.5) * (side / count);
      const p: XZ = [t.at[0] + nx * (side / 2 - 0.6) + rx * u, t.at[1] + nz * (side / 2 - 0.6) + rz * u];
      s.append(wallSlab(p, y, nx, nz, swallowtail(MERLON_W * 0.9, MERLON_H * 0.85, 0.6), 0.6));
    }
  }
  return s;
}

/**
 * The gate forework (strelnitsa) in front of a gate tower on the square side: a crenellated block
 * centred on c (OpenStreetMap part), `along` wide and `depth` deep, h high, with the gate arch.
 */
function forework(t: Tower, c: XZ, along: number, depth: number, h: number, into: Soups, shapes: CollisionShape[]): void {
  const g = t.ground;
  const u = around(0, 0, 1, t.faceDeg);
  const n = around(0, 0, 1, t.faceDeg - 90);
  const outline = orientedRect(c, u, along / 2, depth / 2);
  put(into, 'kremlin', extrude(outline, g - 3, g + h));
  put(into, 'shadow', wallSlab([c[0] + n[0] * depth * 0.5, c[1] + n[1] * depth * 0.5], g, n[0], n[1], archOutline(4.4, 7.4), 0.12));
  const merlons = new Soup();
  // Merlons along the outer face and both sides (the inner side meets the tower).
  const sides: [XZ, XZ, number][] = [
    [n, u, along],
    [u, n, depth],
    [[-u[0], -u[1]], n, depth],
  ];
  for (const [normal, dir, length] of sides) {
    const half = normal === n ? depth / 2 : along / 2;
    const count = Math.max(2, Math.round(length / MERLON_STEP));
    for (let k = 0; k < count; k++) {
      const w = -length / 2 + (k + 0.5) * (length / count);
      const p: XZ = [c[0] + normal[0] * (half - 0.6) + dir[0] * w, c[1] + normal[1] * (half - 0.6) + dir[1] * w];
      merlons.append(wallSlab(p, g + h, normal[0], normal[1], swallowtail(MERLON_W, MERLON_H, 0.7), 0.6));
    }
  }
  put(into, 'kremlin', merlons);
  shapes.push({ kind: 'prism', outline, bottom: g - 3, top: g + h + MERLON_H, part: KREMLIN });
}

/** The ruby star: two crossed five-pointed stars with a gilded rim, centred at centreY. */
function star(t: Tower, centreY: number, R: number, into: Soups): void {
  for (const turn of [0, 90]) {
    const [nx, nz] = around(0, 0, 1, t.faceDeg + turn);
    put(into, 'ruby', wallSlab(t.at, centreY, nx, nz, starOutline(R, R * 0.42), 0.22, 0.22));
    put(into, 'gold', wallSlab(t.at, centreY, nx, nz, starOutline(R * 1.07, R * 0.47), 0.12, 0.12));
  }
}

const FLAG: readonly XZ[] = [
  [0, 0],
  [1.4, 0.2],
  [1.4, 0.9],
  [0, 1.0],
];

/** A gilded weathervane (rod and flag) from y0 to y1. */
function vane(t: Tower, y0: number, y1: number): Soup {
  const s = ngonPrism(t.at[0], t.at[1], 0.12, 6, y0, y1);
  const [nx, nz] = around(0, 0, 1, t.faceDeg + 90);
  return s.append(wallSlab(t.at, y1 - 1.3, nx, nz, FLAG, 0.08, 0.08));
}

function towerBox(t: Tower, side: number, y0: number, y1: number): CollisionShape {
  const [ax, az] = around(0, 0, 1, t.faceDeg - 90);
  const [bx, bz] = around(0, 0, 1, t.faceDeg);
  return {
    kind: 'box',
    centre: [t.at[0], (y0 + y1) / 2, t.at[1]],
    size: [side, y1 - y0, side],
    axes: [
      [ax, 0, az],
      [0, 1, 0],
      [bx, 0, bz],
    ],
    part: KREMLIN,
  };
}

const MINUTE_HAND: readonly XZ[] = [
  [-0.12, -0.2],
  [0.12, -0.2],
  [0.12, 2.2],
  [-0.12, 2.2],
];
const HOUR_HAND: readonly XZ[] = [
  [-0.15, -0.15],
  [1.7, 0.9],
  [1.6, 1.1],
  [-0.2, 0.1],
];

function spasskaya(into: Soups, shapes: CollisionShape[]): void {
  const t = TOWERS.spasskaya;
  const g = t.ground;
  forework(t, SPASSKAYA_FOREWORK, 13, 11.5, 14, into, shapes);
  put(into, 'kremlin', square(t, 12.0, g - 3, g + 28));
  // Gate passage and the white frames of the windows above it.
  put(into, 'shadow', onFaces(t, 12.0, g, archOutline(4.4, 8.0), 0.15));
  put(into, 'white', onFaces(t, 12.0, g + 14, archOutline(1.6, 3.2), 0.15));
  put(into, 'white', square(t, 13.0, g + 27.3, g + 28.4));
  // The white-stone Gothic stage with its corner pinnacles.
  put(into, 'kremlin', square(t, 9.2, g + 28.4, g + 35));
  put(into, 'white', onFaces(t, 9.2, g + 29.2, archOutline(2.4, 4.6, 0.35), 0.2));
  for (let k = 0; k < 4; k++) {
    const [cx, cz] = around(t.at[0], t.at[1], 5.4 * Math.SQRT2, t.faceDeg + 45 + k * 90);
    put(into, 'white', ngonPrism(cx, cz, 0.75, 4, g + 28.4, g + 33.5, t.faceDeg + 45));
    put(into, 'white', ngonPrism(cx, cz, 0.75, 4, g + 33.5, g + 37, t.faceDeg + 45, 0.05));
    for (const dir of [t.faceDeg + k * 90 + 180, t.faceDeg + (k + 1) * 90 + 180]) {
      const [px, pz] = around(cx, cz, 2.9, dir);
      put(into, 'white', ngonPrism(px, pz, 0.45, 4, g + 28.4, g + 32, t.faceDeg + 45, 0.05));
    }
  }
  // The clock stage: dials (6.1 m) on all four faces.
  put(into, 'kremlin', square(t, 7.8, g + 35, g + 44));
  put(into, 'white', square(t, 8.3, g + 43.4, g + 44.4));
  for (let f = 0; f < 4; f++) {
    const [nx, nz] = around(0, 0, 1, t.faceDeg + f * 90);
    const p: XZ = [t.at[0] + nx * 3.9, t.at[1] + nz * 3.9];
    put(into, 'gold', wallSlab(p, g + 39.4, nx, nz, ngon(0, 0, 3.05, 24), 0.12, 0.05));
    put(into, 'dial', wallSlab(p, g + 39.4, nx, nz, ngon(0, 0, 2.75, 24), 0.2, 0.05));
    put(into, 'gold', wallSlab(p, g + 39.4, nx, nz, MINUTE_HAND, 0.28, 0));
    put(into, 'gold', wallSlab(p, g + 39.4, nx, nz, HOUR_HAND, 0.3, 0));
  }
  // Octagonal belfry, cornice, green tent, the star.
  put(into, 'kremlin', octagon(t, 4.4, g + 44, g + 50));
  put(into, 'shadow', plateRing(t.at[0], t.at[1], 4.4 * Math.cos(Math.PI / 8) - 0.05, 8, t.faceDeg, g + 45, archOutline(1.8, 4.0), 0.12));
  put(into, 'white', octagon(t, 4.75, g + 49.6, g + 50.6));
  put(into, 'tent', octagon(t, 3.7, g + 50.6, g + 66, 0.3 / 3.7));
  put(into, 'gold', octagon(t, 0.45, g + 65.7, g + 67.4));
  star(t, g + 69.02, 1.85, into);
  const [x, z] = t.at;
  shapes.push(towerBox(t, 12.0, g - 3, g + 28.4), towerBox(t, 9.2, g + 28.4, g + 37), towerBox(t, 7.8, g + 37, g + 50.6));
  shapes.push({ kind: 'frustum', base: [x, g + 50.6, z], height: 15.4, radiusBottom: 3.7, radiusTop: 0.4, part: KREMLIN });
  shapes.push({ kind: 'cylinder', base: [x, g + 66, z], radius: 1.9, height: 5, part: KREMLIN });
}

function nikolskaya(into: Soups, shapes: CollisionShape[]): void {
  const t = TOWERS.nikolskaya;
  const g = t.ground;
  forework(t, NIKOLSKAYA_FOREWORK, 14.5, 11, 18, into, shapes);
  put(into, 'kremlin', square(t, 11.0, g - 3, g + 22));
  put(into, 'shadow', onFaces(t, 11.0, g, archOutline(4.0, 7.0, 0.3), 0.15));
  // White Gothic stage: lancet panels, corner pinnacles.
  put(into, 'white', square(t, 11.6, g + 21.6, g + 28));
  put(into, 'kremlin', onFaces(t, 11.6, g + 22.6, archOutline(1.5, 4.4, 0.6), 0.18));
  for (let k = 0; k < 4; k++) {
    const [cx, cz] = around(t.at[0], t.at[1], 5.4 * Math.SQRT2, t.faceDeg + 45 + k * 90);
    put(into, 'white', ngonPrism(cx, cz, 0.6, 4, g + 28, g + 31, t.faceDeg + 45, 0.05));
  }
  put(into, 'kremlin', octagon(t, 5.2, g + 28, g + 42));
  put(into, 'white', plateRing(t.at[0], t.at[1], 5.2 * Math.cos(Math.PI / 8) - 0.05, 8, t.faceDeg, g + 31, archOutline(1.8, 7.0, 0.6), 0.2));
  put(into, 'white', octagon(t, 5.5, g + 41.4, g + 42.4));
  put(into, 'kremlin', octagon(t, 4.2, g + 42.4, g + 52));
  put(into, 'white', plateRing(t.at[0], t.at[1], 4.2 * Math.cos(Math.PI / 8) - 0.05, 8, t.faceDeg, g + 44, archOutline(1.4, 5.5, 0.6), 0.2));
  put(into, 'white', octagon(t, 4.5, g + 51.5, g + 52.4));
  put(into, 'tent', octagon(t, 3.3, g + 52.4, g + 66.4, 0.25 / 3.3));
  put(into, 'gold', octagon(t, 0.4, g + 66.1, g + 67.4));
  star(t, g + 68.69, 1.6, into);
  const [x, z] = t.at;
  shapes.push(towerBox(t, 11.6, g - 3, g + 31), { kind: 'cylinder', base: [x, g + 31, z], radius: 5.2, height: 21.4, part: KREMLIN });
  shapes.push({ kind: 'frustum', base: [x, g + 52.4, z], height: 14, radiusBottom: 3.3, radiusTop: 0.3, part: KREMLIN });
  shapes.push({ kind: 'cylinder', base: [x, g + 66.4, z], radius: 1.7, height: 4.0, part: KREMLIN });
}

function senate(into: Soups, shapes: CollisionShape[]): void {
  const t = TOWERS.senate;
  const g = t.ground;
  put(into, 'kremlin', square(t, 10.6, g - 3, g + 16));
  put(into, 'kremlin', merlonCrown(t, 10.6, g + 16));
  put(into, 'kremlin', square(t, 6.2, g + 16, g + 20.5));
  put(into, 'white', square(t, 6.6, g + 20.2, g + 21));
  put(into, 'kremlin', square(t, 5.2, g + 21, g + 23.5));
  put(into, 'tent', square(t, 5.6, g + 23.5, g + 32.6, 0.08));
  put(into, 'gold', vane(t, g + 32.3, g + 34.3));
  shapes.push(towerBox(t, 10.6, g - 3, g + 18.4), towerBox(t, 6.2, g + 18.4, g + 23.5));
  shapes.push({
    kind: 'prism',
    outline: ngon(t.at[0], t.at[1], 2.8 * Math.SQRT2, 4, t.faceDeg + 45),
    bottom: g + 23.5,
    top: g + 34.3,
    topScale: 0.05,
    part: KREMLIN,
  });
}

function tsarskaya(into: Soups, shapes: CollisionShape[]): void {
  const t = TOWERS.tsarskaya;
  const g = t.ground;
  // A stone tent on four squat pillars standing on the wall.
  for (let k = 0; k < 4; k++) {
    const [cx, cz] = around(t.at[0], t.at[1], 1.9 * Math.SQRT2, t.faceDeg + 45 + k * 90);
    put(into, 'white', ngonPrism(cx, cz, 0.42, 8, g + 12, g + 13.9));
  }
  put(into, 'white', square(t, 4.6, g + 13.9, g + 14.4));
  put(into, 'tent', square(t, 4.8, g + 14.4, g + 16.0, 0.1));
  put(into, 'gold', vane(t, g + 15.8, g + 16.7));
  shapes.push(towerBox(t, 4.8, g + 12, g + 16.0));
}

function nabatnaya(into: Soups, shapes: CollisionShape[]): void {
  const t = TOWERS.nabatnaya;
  const g = t.ground;
  put(into, 'kremlin', square(t, 10.8, g - 3, g + 15));
  put(into, 'kremlin', merlonCrown(t, 10.8, g + 15));
  put(into, 'kremlin', square(t, 6.4, g + 15, g + 20.5));
  put(into, 'white', square(t, 6.8, g + 20.2, g + 20.9));
  put(into, 'kremlin', octagon(t, 3.4, g + 20.9, g + 24.6));
  put(into, 'shadow', plateRing(t.at[0], t.at[1], 3.4 * Math.cos(Math.PI / 8) - 0.05, 8, t.faceDeg, g + 21.4, archOutline(1.6, 2.8), 0.12));
  put(into, 'tent', octagon(t, 3.6, g + 24.6, g + 31.5, 0.3));
  put(into, 'kremlin', octagon(t, 1.1, g + 31.5, g + 34.2));
  put(into, 'tent', octagon(t, 1.3, g + 34.2, g + 36.6, 0.1));
  put(into, 'gold', vane(t, g + 36.4, g + 38));
  const [x, z] = t.at;
  shapes.push(towerBox(t, 10.8, g - 3, g + 17.4), towerBox(t, 6.4, g + 17.4, g + 24.6));
  shapes.push({ kind: 'frustum', base: [x, g + 24.6, z], height: 13.4, radiusBottom: 3.6, radiusTop: 0.3, part: KREMLIN });
}

function konstantino(into: Soups, shapes: CollisionShape[]): void {
  const t = TOWERS.konstantino;
  const g = t.ground;
  put(into, 'kremlin', square(t, 13.0, g - 4, g + 18));
  put(into, 'shadow', onFaces(t, 13.0, g + 0.5, archOutline(4.0, 6.5), 0.15));
  put(into, 'kremlin', square(t, 13.8, g + 17.2, g + 18.6));
  put(into, 'kremlin', merlonCrown(t, 13.8, g + 18.6));
  put(into, 'kremlin', square(t, 7.2, g + 18.6, g + 24.5));
  put(into, 'white', square(t, 7.6, g + 24.2, g + 25));
  put(into, 'tent', square(t, 7.4, g + 25, g + 32, 0.22));
  put(into, 'kremlin', octagon(t, 1.1, g + 32, g + 34.2));
  put(into, 'tent', octagon(t, 1.3, g + 34.2, g + 35.6, 0.1));
  put(into, 'gold', vane(t, g + 35.4, g + 36.8));
  shapes.push(towerBox(t, 13.8, g - 4, g + 21), towerBox(t, 7.4, g + 21, g + 32));
  shapes.push({ kind: 'cylinder', base: [t.at[0], g + 32, t.at[1]], radius: 1.3, height: 4.8, part: KREMLIN });
}

function beklemishevskaya(into: Soups, shapes: CollisionShape[]): void {
  const t = TOWERS.beklemishevskaya;
  const g = t.ground;
  const [x, z] = t.at;
  put(into, 'kremlin', ngonPrism(x, z, 5.9, 24, g - 4, g + 21, 0, 5.4 / 5.9));
  // Machicolated parapet and swallowtail merlons.
  put(into, 'kremlin', ngonPrism(x, z, 6.0, 24, g + 21, g + 23.4));
  for (let k = 0; k < 16; k++) {
    const deg = (k * 360) / 16;
    const [px, pz] = around(x, z, 5.4, deg);
    const [nx, nz] = around(0, 0, 1, deg);
    put(into, 'kremlin', wallSlab([px, pz], g + 23.4, nx, nz, swallowtail(1.2, 2.0, 0.55), 0.55));
  }
  put(into, 'kremlin', octagon(t, 4.4, g + 23.4, g + 27.5));
  put(into, 'white', octagon(t, 4.7, g + 27.2, g + 27.9));
  put(into, 'kremlin', octagon(t, 2.9, g + 27.9, g + 30.8));
  put(into, 'tent', octagon(t, 2.7, g + 30.8, g + 45.2, 0.08));
  put(into, 'white', plateRing(x, z, 2.2, 8, t.faceDeg, g + 33, keelOutline(0.9, 1.3), 0.6));
  put(into, 'white', plateRing(x, z, 1.5, 8, t.faceDeg + 22.5, g + 37, keelOutline(0.6, 1.0), 0.5));
  put(into, 'gold', vane(t, g + 45, g + 46.2));
  shapes.push({ kind: 'cylinder', base: [x, g - 4, z], radius: 6.0, height: 29.4, part: KREMLIN });
  shapes.push({ kind: 'cylinder', base: [x, g + 25.4, z], radius: 4.4, height: 5.4, part: KREMLIN });
  shapes.push({ kind: 'frustum', base: [x, g + 30.8, z], height: 15.4, radiusBottom: 2.7, radiusTop: 0.2, part: KREMLIN });
}

/** Distances along WALL_PATH of its vertices. */
const WALL_CUM: readonly number[] = WALL_PATH.reduce<number[]>((acc, p, i) => {
  acc.push(i === 0 ? 0 : acc[i - 1] + Math.hypot(p[0] - WALL_PATH[i - 1][0], p[1] - WALL_PATH[i - 1][1]));
  return acc;
}, []);

/** The wall: body, walkway, swallowtail merlons on the outer edge; collision boxes per stretch. */
function wall(into: Soups, shapes: CollisionShape[]): void {
  const towers = Object.values(TOWERS);
  // Sections every 4 m and at every vertex (mitred).
  const stations: { s: number; p: [number, number]; n: [number, number] }[] = [];
  for (let i = 0; i + 1 < WALL_PATH.length; i++) {
    const a = WALL_PATH[i];
    const b = WALL_PATH[i + 1];
    const len = WALL_CUM[i + 1] - WALL_CUM[i];
    const d: [number, number] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    // Outward (toward the square): (dz, -dx) in the model frame.
    const nOut: [number, number] = [d[1], -d[0]];
    const steps = Math.max(1, Math.ceil(len / 4));
    for (let k = 0; k <= steps; k++) {
      if (k === 0 && i > 0) continue;
      const t = k / steps;
      let n = nOut;
      if (k === steps && i + 2 < WALL_PATH.length) {
        const c = WALL_PATH[i + 2];
        const l2 = Math.hypot(c[0] - b[0], c[1] - b[1]);
        const n2: [number, number] = [(c[1] - b[1]) / l2, -(c[0] - b[0]) / l2];
        const m = [nOut[0] + n2[0], nOut[1] + n2[1]];
        const ml = Math.hypot(m[0], m[1]);
        const cos = (m[0] * nOut[0] + m[1] * nOut[1]) / ml;
        n = [m[0] / ml / cos, m[1] / ml / cos];
      }
      stations.push({ s: WALL_CUM[i] + len * t, p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], n });
    }
  }
  const secs = stations.map((st) => {
    const pr = profileAt(st.s);
    const top = pr.ground + pr.body;
    const o: [number, number] = [st.p[0] + st.n[0] * WALL_HALF, st.p[1] + st.n[1] * WALL_HALF];
    const i: [number, number] = [st.p[0] - st.n[0] * WALL_HALF, st.p[1] - st.n[1] * WALL_HALF];
    return { ob: [o[0], pr.bottom, o[1]] as V3, ot: [o[0], top, o[1]] as V3, it: [i[0], top, i[1]] as V3, ib: [i[0], pr.bottom, i[1]] as V3 };
  });
  const body = new Soup();
  const walk = new Soup();
  for (let k = 0; k + 1 < secs.length; k++) {
    const a = secs[k];
    const b = secs[k + 1];
    body.quad(b.ob, a.ob, a.ot, b.ot); // outer face, toward the square
    body.quad(a.ib, b.ib, b.it, a.it); // inner face, toward the Kremlin
    walk.quad(a.ot, a.it, b.it, b.ot);
  }
  const first = secs[0];
  const last = secs[secs.length - 1];
  body.quad(first.ob, first.ib, first.it, first.ot);
  body.quad(last.ib, last.ob, last.ot, last.it);
  put(into, 'kremlin', body);
  put(into, 'walkway', walk.orientToward([0, 1, 0]));
  // The merlons on the outer edge.
  const merlons = new Soup();
  const outline = swallowtail(MERLON_W, MERLON_H, 0.75);
  for (const { p, d, s } of along(WALL_PATH, MERLON_STEP, 1.0)) {
    if (towers.some((t) => Math.hypot(t.at[0] - p[0], t.at[1] - p[1]) < t.clear)) continue;
    const pr = profileAt(s);
    const n: [number, number] = [d[1], -d[0]];
    const q: XZ = [p[0] + n[0] * (WALL_HALF - 0.7), p[1] + n[1] * (WALL_HALF - 0.7)];
    merlons.append(wallSlab(q, pr.ground + pr.body - 0.1, n[0], n[1], outline, 0.7));
  }
  put(into, 'kremlin', merlons);
  // Collision: one box per stretch of at most 24 m, to the top of the merlons.
  for (let i = 0; i + 1 < WALL_PATH.length; i++) {
    const a = WALL_PATH[i];
    const b = WALL_PATH[i + 1];
    const len = WALL_CUM[i + 1] - WALL_CUM[i];
    const pieces = Math.max(1, Math.ceil(len / 24));
    const dx = (b[0] - a[0]) / len;
    const dz = (b[1] - a[1]) / len;
    for (let k = 0; k < pieces; k++) {
      const t0 = k / pieces;
      const t1 = (k + 1) / pieces;
      const p0 = profileAt(WALL_CUM[i] + len * t0);
      const p1 = profileAt(WALL_CUM[i] + len * t1);
      const top = Math.max(p0.ground + p0.body, p1.ground + p1.body) + MERLON_H - 0.2;
      const bottom = Math.min(p0.bottom, p1.bottom);
      const tm = (t0 + t1) / 2;
      shapes.push({
        kind: 'box',
        centre: [a[0] + (b[0] - a[0]) * tm, (bottom + top) / 2, a[1] + (b[1] - a[1]) * tm],
        size: [WALL_HALF * 2, top - bottom, len / pieces],
        axes: [
          [dz, 0, -dx],
          [0, 1, 0],
          [dx, 0, dz],
        ],
        part: KREMLIN,
      });
    }
  }
}

const MAUSOLEUM = osm(-203.2, 133.8);

function mausoleum(into: Soups, shapes: CollisionShape[]): void {
  const t: Tower = { at: MAUSOLEUM, faceDeg: wallBearingNear(MAUSOLEUM[0], MAUSOLEUM[1]), ground: 0, clear: 0 };
  // Stepped red granite and black labradorite tiers, the portico slab on top.
  const tiers: [number, number, number, Mat][] = [
    [24, -2, 3.2, 'granite'],
    [17, 3.2, 7.0, 'granite'],
    [17.4, 7.0, 7.6, 'graniteDark'],
    [12.6, 7.6, 9.4, 'granite'],
    [10, 9.4, 10.6, 'granite'],
    [8, 10.6, 11.4, 'graniteDark'],
    [8.6, 11.4, 12.0, 'granite'],
  ];
  for (const [side, y0, y1, mat] of tiers) put(into, mat, square(t, side, y0, y1));
  put(into, 'graniteDark', onFaces(t, 24, 0, archOutline(2.6, 2.9, 0, 2), 0.12));
  shapes.push(towerBox(t, 24, -2, 7.6), towerBox(t, 12.6, 7.6, 12.0));
}

function generate(): { model: Model; shapes: CollisionShape[] } {
  const model = new Model('st-basils-red-square', PALETTE);
  const shapes: CollisionShape[] = [];

  const basil: Soups = new Map();
  cathedral(basil, shapes);
  model.add(model.node('cathedral', [0, 0, 0]), basil, 35);
  const platform: Soups = new Map();
  lobnoe(platform, shapes);
  model.add(model.node('lobnoe', [LOBNOE[0], 0, LOBNOE[1]]), platform, 35);

  const kremlinNode = model.node(KREMLIN, [TOWERS.spasskaya.at[0], 0, TOWERS.spasskaya.at[1]]);
  const towerBuilders: [TowerName, (m: Soups, s: CollisionShape[]) => void][] = [
    ['spasskaya', spasskaya],
    ['nikolskaya', nikolskaya],
    ['senate', senate],
    ['tsarskaya', tsarskaya],
    ['nabatnaya', nabatnaya],
    ['konstantino', konstantino],
    ['beklemishevskaya', beklemishevskaya],
  ];
  for (const [name, fn] of towerBuilders) {
    const m: Soups = new Map();
    fn(m, shapes);
    const t = TOWERS[name];
    model.add(model.node(name, [t.at[0], t.ground, t.at[1]], kremlinNode), m, 35);
  }
  const wallSoups: Soups = new Map();
  wall(wallSoups, shapes);
  model.add(model.node('wall', [TOWERS.spasskaya.at[0], 0, TOWERS.spasskaya.at[1]], kremlinNode), wallSoups, 35);
  const tomb: Soups = new Map();
  mausoleum(tomb, shapes);
  model.add(model.node('mausoleum', [MAUSOLEUM[0], 0, MAUSOLEUM[1]], kremlinNode), tomb, 35);
  return { model, shapes };
}

let generated: { model: Model; shapes: CollisionShape[] } | null = null;
function once(): { model: Model; shapes: CollisionShape[] } {
  generated ??= generate();
  return generated;
}

/**
 * Red Square between the wall and the far side, from the Nikolskaya to the Nabatnaya Tower: one
 * flatten zone per straight stretch of the wall (a single offset polygon would cross itself at
 * the bends), from 3 m outside the wall to 62 m (narrowing to 48 m beside the cathedral).
 */
function squareZones(): LandmarkTerrainZone[] {
  const zones: LandmarkTerrainZone[] = [];
  const width = (s: number): number => (s < 300 ? 62 : 62 - ((s - 300) / (ZONE_END - 300)) * 14);
  for (let i = 0; i + 1 < WALL_PATH.length; i++) {
    const s0 = WALL_CUM[i] - WALL_START;
    if (s0 >= ZONE_END) break;
    const a = WALL_PATH[i];
    const b = WALL_PATH[i + 1];
    const len = WALL_CUM[i + 1] - WALL_CUM[i];
    const d: [number, number] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    const n: [number, number] = [d[1], -d[0]];
    const end = Math.min(len, ZONE_END - s0);
    const q = (t: number, w: number): [number, number] => [a[0] + d[0] * t + n[0] * w, a[1] + d[1] * t + n[1] * w];
    zones.push({
      shape: { kind: 'polygon', points: [q(0, 3), q(end, 3), q(end, width(s0 + end)), q(0, width(Math.max(0, s0)))] },
      mode: 'flatten',
      heightMslM: 150.0,
      blendM: 20,
    });
  }
  return zones;
}

function wallExclusions(): LandmarkExclusion[] {
  const out: LandmarkExclusion[] = [];
  for (let i = 0; i + 1 < WALL_PATH.length; i++) {
    const a = WALL_PATH[i];
    const b = WALL_PATH[i + 1];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const d = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    const n = [d[1], -d[0]];
    const w = 4.5;
    const e = 2;
    out.push({
      kind: 'polygon',
      points: [
        [a[0] - d[0] * e + n[0] * w, a[1] - d[1] * e + n[1] * w],
        [b[0] + d[0] * e + n[0] * w, b[1] + d[1] * e + n[1] * w],
        [b[0] + d[0] * e - n[0] * w, b[1] + d[1] * e - n[1] * w],
        [a[0] - d[0] * e - n[0] * w, a[1] - d[1] * e - n[1] * w],
      ],
    });
  }
  return out;
}

const dimensions: PublishedDimension[] = [
  { what: "St. Basil's Cathedral, height to the top of the central cross", valueM: 47.5, toleranceM: 0.5, measure: { kind: 'max', axis: 'y', node: 'cathedral' }, source: WIKI_BASIL },
  { what: 'Spasskaya Tower with the star (stands on the square level)', valueM: 71, toleranceM: 0.5, measure: { kind: 'max', axis: 'y', node: 'spasskaya' }, source: WIKI_SPASSKAYA },
  { what: 'Nikolskaya Tower with the star', valueM: 70.4, toleranceM: 0.5, measure: { kind: 'max', axis: 'y', node: 'nikolskaya' }, source: WIKI_TOWERS },
  { what: 'Senate Tower', valueM: 34.3, toleranceM: 0.5, measure: { kind: 'max', axis: 'y', node: 'senate' }, source: WIKI_TOWERS },
  {
    what: 'Nabatnaya Tower, 38 m above its ground (1.2 m below the square)',
    valueM: 38 + TOWERS.nabatnaya.ground,
    toleranceM: 0.5,
    measure: { kind: 'max', axis: 'y', node: 'nabatnaya' },
    source: WIKI_TOWERS,
  },
  {
    what: 'Konstantino-Eleninskaya Tower, 36.8 m above its ground (9.7 m below the square)',
    valueM: 36.8 + TOWERS.konstantino.ground,
    toleranceM: 0.5,
    measure: { kind: 'max', axis: 'y', node: 'konstantino' },
    source: WIKI_TOWERS,
  },
  {
    what: 'Beklemishevskaya Tower, 46.2 m above its ground (26.6 m below the square)',
    valueM: 46.2 + TOWERS.beklemishevskaya.ground,
    toleranceM: 0.5,
    measure: { kind: 'max', axis: 'y', node: 'beklemishevskaya' },
    source: WIKI_TOWERS,
  },
  { what: "Lenin's Mausoleum, height", valueM: 12, toleranceM: 0.3, measure: { kind: 'max', axis: 'y', node: 'mausoleum' }, source: WIKI_MAUSOLEUM },
];

/** Ring of ground samples round the cathedral, clear of it. */
const RING_SAMPLES: [number, number][] = Array.from({ length: 12 }, (_, k) => around(0, 0, 40, (k * 360) / 12));

const definition: LandmarkDefinition = {
  id: 'st-basils-red-square',
  anchor: { latDeg: 55.7524845, lonDeg: 37.62306 },
  anchorNote:
    "Centre of the central church of St. Basil's Cathedral (the OpenStreetMap parts of its octagon and tent), 2.5 m " +
    'west and 1.7 m south of the list coordinate, which lies on the cathedral.',
  headingDeg: HEADING,
  headingNote:
    'The octagons of the cathedral (OpenStreetMap parts) have their faces toward true bearings 63, 153, 243 and 333 ' +
    'degrees, and the four large churches stand on those axes; +Z points to the north large church (333 degrees). ' +
    'The Kremlin wall and towers are placed from their own OpenStreetMap parts.',
  build: () => once().model,
  get collision() {
    return once().shapes;
  },
  exclusion: [
    { kind: 'polygon', points: offsetRing(CATHEDRAL_OUTLINE, 1.0) },
    ...Object.values(TOWERS).map((t): LandmarkExclusion => ({ kind: 'circle', centre: t.at, radiusM: t.clear + 3 })),
    ...wallExclusions(),
    { kind: 'circle', centre: SPASSKAYA_FOREWORK, radiusM: 9 },
    { kind: 'circle', centre: NIKOLSKAYA_FOREWORK, radiusM: 9.5 },
    { kind: 'circle', centre: MAUSOLEUM, radiusM: 18 },
    { kind: 'circle', centre: LOBNOE, radiusM: 8 },
  ],
  terrain: squareZones(),
  placement: {
    samples: RING_SAMPLES,
    rule: 'median',
    baseY: 0,
    parts: [
      {
        node: KREMLIN,
        // On the flattened square, 30 m out from the wall: the part's ground is 150.0 m MSL.
        samples: along(WALL_PATH, 40, 40)
          .filter(({ s }) => s - WALL_START < ZONE_END - 40)
          .map(({ p, d }) => [p[0] + d[1] * 30, p[1] - d[0] * 30] as [number, number]),
        rule: 'median',
        baseY: 0,
      },
    ],
  },
  sources: [
    { label: "Saint Basil's Cathedral (Wikipedia): height 47.5 m, nine churches on one base, bell tower, galleries", url: WIKI_BASIL },
    { label: 'Spasskaya Tower (Wikipedia): 71 m with the star, clock dials 6.12 m', url: WIKI_SPASSKAYA },
    { label: 'Kremlin towers (Wikipedia): heights of the Nikolskaya, Senate, Nabatnaya, Konstantino-Eleninskaya and Beklemishevskaya towers', url: WIKI_TOWERS },
    { label: 'Moscow Kremlin Wall (Wikipedia): 5-19 m high, 3.5-6.5 m thick, swallowtail merlons 2-2.5 m', url: WIKI_WALL },
    { label: "Lenin's Mausoleum (Wikipedia): stepped red granite and labradorite tomb, 12 m high", url: WIKI_MAUSOLEUM },
    { label: 'Lobnoye Mesto (Wikipedia): round stone platform on Red Square', url: WIKI_LOBNOYE },
    { label: 'OpenStreetMap (via OpenFreeMap tiles): cathedral parts and outline, wall and tower parts, positions', url: OSM },
  ],
  dimensions,
};

export default definition;
