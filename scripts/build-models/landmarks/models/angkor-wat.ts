/**
 * Angkor Wat, Siem Reap (12th century): the temple-mountain of Suryavarman II, facing west. A
 * moat 190 m wide (1.5 by 1.3 km) around a laterite enclosure wall (1024 by 802 m, 4.5 m) with
 * its western gopura; the causeway over the moat and the 350 m raised causeway to the temple;
 * the temple's three levels of galleries (187 by 215 m, 100 by 115 m, and the 60 m square
 * Bakan) and its quincunx of lotus-bud towers, the central one 65 m above the ground.
 *
 * Model frame: +Z points west along the temple's axis (true bearing 270.7 degrees), +X south.
 * Origin at the foot of the central tower. Outlines and positions are OpenStreetMap's.
 */
import { Model } from '../../lib/model';
import { box, extrude } from '../../lib/primitives';
import { Soup } from '../../lib/soup';
import type { V3 } from '../../lib/vec';
import { gableRoof, offsetRing, type XZ } from '../architecture';
import type { CollisionShape, LandmarkDefinition, LandmarkTerrainZone, PublishedDimension } from '../types';

const PALETTE = {
  stone: { color: '#a89f8a', metallic: 0, roughness: 0.9 },
  dark: { color: '#80786a', metallic: 0, roughness: 0.92 },
  roof: { color: '#8d8573', metallic: 0, roughness: 0.9 },
  laterite: { color: '#8a5d45', metallic: 0, roughness: 0.95 },
  water: { color: '#4f6150', metallic: 0.1, roughness: 0.15 },
};
type Mat = keyof typeof PALETTE;
type Parts = Partial<Record<Mat, Soup>>;

const WIKI = 'https://en.wikipedia.org/wiki/Angkor_Wat';
const OSM = 'https://www.openstreetmap.org/way/1092292990';

const TOWER_TOP = 65;
/** Floors of the three levels (estimated from OpenStreetMap's gallery heights: roofs at 8, 11 and 23 m). */
const LEVEL_1 = 3.5;
const LEVEL_2 = 7.0;
const BAKAN = 19.0;
/** The moat's water, below the surrounding ground. */
const WATER = -2.3;

function rect(x0: number, x1: number, z0: number, z1: number): XZ[] {
  return [
    [x0, z0],
    [x1, z0],
    [x1, z1],
    [x0, z1],
  ];
}

function add(parts: Parts, m: Mat, soup: Soup): void {
  const s = parts[m];
  if (s) s.append(soup);
  else parts[m] = soup;
}

/** Moat halves (OpenStreetMap), north and south of the two causeways. */
const MOAT_NORTH: XZ[] = [
  [-5.9, 594.4],
  [-452.8, 595.6],
  [-454.6, -514.3],
  [-38.0, -520.7],
  [-32.4, -535.4],
  [-33.7, -707.8],
  [-645.8, -700.5],
  [-644.9, 790.6],
  [-6.8, 786.4],
  [-7.1, 695.8],
  [-17.5, 695.8],
  [-17.5, 684.7],
  [-5.6, 684.6],
];
const MOAT_SOUTH: XZ[] = [
  [4.7, 593.9],
  [5.0, 688.1],
  [16.5, 688.1],
  [16.6, 694.8],
  [6.7, 694.8],
  [7.0, 786.2],
  [639.0, 775.4],
  [639.9, -717.3],
  [30.4, -708.5],
  [31.7, -520.6],
  [444.9, -523.6],
  [448.1, 588.2],
];
const MOAT_OUTER: XZ[] = rect(-646, 640, -717.5, 791);
const MOAT_INNER: XZ[] = rect(-454, 447, -521, 595);

/** Reflecting ponds either side of the causeway. */
const PONDS: XZ[][] = [rect(-83.7, -35.9, 217.6, 294.8), rect(30.4, 80.9, 218.5, 293.6)];

/** The laterite enclosure wall (OpenStreetMap barrier lines), 4.5 m high. */
const ENCLOSURE: XZ[] = rect(-410, 406.5, -477.5, 554.5);
const ENCLOSURE_HIGH = 4.5;

/** Gallery outlines of the temple's levels (OpenStreetMap, porches left off). */
const GALLERY_1 = rect(-90.9, 88.3, -93.0, 118.5);
const GALLERY_2 = rect(-52.0, 49.4, -53.8, 67.2);
const BAKAN_HALF = 30.7;

function moat(): Parts {
  const p: Parts = {};
  add(p, 'water', extrude(MOAT_NORTH, WATER - 0.2, WATER));
  add(p, 'water', extrude(MOAT_SOUTH, WATER - 0.2, WATER));
  // Sandstone steps down to the water along both banks.
  add(p, 'dark', extrude(offsetRing(MOAT_OUTER, 2), WATER - 0.5, 0.15, [MOAT_OUTER]));
  add(p, 'dark', extrude(MOAT_INNER, WATER - 0.5, 0.15, [offsetRing(MOAT_INNER, -2)]));
  for (const pond of PONDS) {
    add(p, 'water', extrude(pond, -1.4, -1.2));
    add(p, 'laterite', extrude(offsetRing(pond, 1.2), -1.6, 0.2, [pond]));
  }
  return p;
}

/** A naga balustrade: a low rail on posts along both edges of a causeway running along z. */
function rails(x0: number, x1: number, z0: number, z1: number, y: number): Soup {
  const s = new Soup();
  for (const x of [x0 + 0.3, x1 - 0.3]) s.append(box([x - 0.3, y, z0], [x + 0.3, y + 0.9, z1]));
  return s;
}

function causeways(shapes: CollisionShape[]): Parts {
  const p: Parts = {};
  // Over the moat: 12 m wide, its cruciform landing at the west bank.
  add(p, 'stone', extrude(rect(-6.0, 5.4, 563, 788), -3.0, 0.9));
  add(p, 'stone', extrude(rect(-17.5, 16.6, 684.7, 695.8), -3.0, 0.9));
  add(p, 'dark', rails(-6.0, 5.4, 594, 684.7, 0.9));
  add(p, 'dark', rails(-6.0, 5.4, 695.8, 788, 0.9));
  shapes.push({ kind: 'prism', outline: rect(-6.0, 5.4, 563, 788), bottom: -3, top: 0.9 });
  // The east causeway is an earth bank between the two halves of the moat.
  add(p, 'laterite', extrude(rect(-33, 31, -712, -521), -3.0, 0.3));
  // From the western gopura to the temple: 350 m, raised 1.5 m, with the Terrace of Honour at its east end.
  add(p, 'stone', extrude(rect(-4.75, 4.75, 175, 551), -0.5, 1.5));
  add(p, 'dark', rails(-4.75, 4.75, 175, 540, 1.5));
  for (const z of [240, 300, 360, 420]) {
    // Stairs down to the side at regular landings.
    add(p, 'stone', extrude(rect(-10.5, 10.5, z - 3, z + 3), -0.5, 1.2));
  }
  add(p, 'stone', extrude(rect(-10.3, 10.4, 150, 163), -0.5, 2.6));
  add(p, 'stone', extrude(rect(-4.5, 4.5, 138, 175), -0.5, 2.6));
  shapes.push({ kind: 'prism', outline: rect(-4.75, 4.75, 175, 551), bottom: -0.5, top: 1.5 });
  shapes.push({ kind: 'prism', outline: rect(-10.3, 10.4, 138, 175), bottom: -0.5, top: 2.6 });
  return p;
}

/** A gallery around a rectangle: walls `width` deep inside the outline, a ridged stone roof over them. */
function galleryRing(p: Parts, outline: XZ[], width: number, floor: number, wallTop: number, ridge: number, shapes: CollisionShape[], porch = 0): void {
  const [[x0, z0], , [x1, z1]] = outline;
  if (porch > 0) {
    // The outer half-gallery: a lean-to roof on a row of square pillars.
    const outer = offsetRing(outline, porch);
    const rows: V3[][] = [outline.map(([x, z]): V3 => [x, wallTop - 0.2, z]), outer.map(([x, z]): V3 => [x, wallTop - 1.3, z])];
    const lean = new Soup().grid(rows, true);
    lean.orientToward([0, 1, 0]);
    add(p, 'roof', lean);
    const pillars = new Soup();
    for (let j = 0; j < 4; j++) {
      const a = offsetRing(outline, porch - 0.4)[j];
      const b = offsetRing(outline, porch - 0.4)[(j + 1) % 4];
      const n = Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 3.6);
      for (let i = 0; i < n; i++) {
        const x = a[0] + ((b[0] - a[0]) * i) / n;
        const z = a[1] + ((b[1] - a[1]) * i) / n;
        pillars.append(box([x - 0.3, floor, z - 0.3], [x + 0.3, wallTop - 1.3, z + 0.3]));
      }
    }
    add(p, 'stone', pillars);
  }
  const sides: [number, number, number, number, 'x' | 'z'][] = [
    [x0, x0 + width, z0, z1, 'z'],
    [x1 - width, x1, z0, z1, 'z'],
    [x0, x1, z0, z0 + width, 'x'],
    [x0, x1, z1 - width, z1, 'x'],
  ];
  for (const [a, b, c, d, along] of sides) {
    add(p, 'stone', box([a, floor, c], [b, wallTop, d]));
    add(p, 'roof', gableRoof(a, b, c, d, wallTop, ridge, along, 0.6));
    shapes.push({ kind: 'box', centre: [(a + b) / 2, (floor + ridge) / 2, (c + d) / 2], size: [b - a, ridge - floor, d - c] });
  }
}

/** A raised stepped platform: `steps` setbacks from y0 to y1, each moulded with a darker band. */
function steppedPlatform(p: Parts, outline: XZ[], y0: number, y1: number, steps: number, setback: number): void {
  for (let i = 0; i < steps; i++) {
    const a = y0 + ((y1 - y0) * i) / steps;
    const b = y0 + ((y1 - y0) * (i + 1)) / steps;
    const ring = offsetRing(outline, -setback * i);
    add(p, 'stone', extrude(ring, a, b - 0.35));
    add(p, 'dark', extrude(offsetRing(ring, 0.15), b - 0.35, b));
  }
}

/** Stairs up a platform side, on the axis: a wedge `w` wide from the foot out at `reach` to the top. */
function stairs(p: Parts, x: number, z: number, dir: XZ, w: number, reach: number, y0: number, y1: number): void {
  const [dx, dz] = dir;
  const [px, pz] = [-dz, dx];
  const at = (s: number, t: number, y: number): V3 => [x + dx * s + px * t, y, z + dz * s + pz * t];
  const f0 = at(reach, -w / 2, y0);
  const f1 = at(reach, w / 2, y0);
  const b0 = at(0, -w / 2, y0);
  const b1 = at(0, w / 2, y0);
  const h0 = at(0, -w / 2, y1);
  const h1 = at(0, w / 2, y1);
  const s = new Soup();
  s.quad(f0, f1, h1, h0);
  s.quad(b0, b1, h1, h0);
  s.quad(f0, f1, b1, b0);
  s.tri(f0, b0, h0);
  s.tri(f1, b1, h1);
  add(p, 'dark', s.orientOutward());
}

/** The redented square plan of a Khmer tower (two recesses at each corner), half-size r. */
function redented(cx: number, cz: number, r: number): XZ[] {
  const q: XZ[] = [
    [1, 0.55],
    [0.85, 0.55],
    [0.85, 0.7],
    [0.7, 0.7],
    [0.7, 0.85],
    [0.55, 0.85],
    [0.55, 1],
  ];
  const out: XZ[] = [];
  for (let k = 0; k < 4; k++) {
    const c = [1, 0, -1, 0][k];
    const s = [0, 1, 0, -1][k];
    for (const [a, b] of q) out.push([cx + r * (a * c - b * s), cz + r * (a * s + b * c)]);
  }
  return out;
}

/**
 * A lotus-bud tower (prasat): a redented body to `bodyTop`, then tiers of mouldings drawing in to
 * a point at `top`.
 */
function prasat(cx: number, cz: number, base: number, bodyTop: number, top: number, r: number, tiers: number): Soup {
  const rings: V3[][] = [];
  const ring = (y: number, k: number) => redented(cx, cz, r * k).map(([x, z]): V3 => [x, y, z]);
  rings.push(ring(base, 1.08));
  rings.push(ring(base + 0.8, 1.08));
  rings.push(ring(base + 0.8, 1));
  rings.push(ring(bodyTop, 1));
  const h = top - bodyTop;
  for (let i = 0; i < tiers; i++) {
    const t0 = i / tiers;
    const t1 = (i + 1) / tiers;
    const env = (t: number) => Math.max(0.02, (1 - t ** 1.8) ** 0.75);
    rings.push(ring(bodyTop + h * t0 + 0.15, env(t0) * 1.06));
    rings.push(ring(bodyTop + h * (t0 + (t1 - t0) * 0.35), env(t0) * 1.06));
    rings.push(ring(bodyTop + h * (t0 + (t1 - t0) * 0.45), env(t1 * 0.6 + t0 * 0.4) * 0.92));
  }
  const s = new Soup().grid(rings, true);
  s.fan([cx, top, cz], [...rings[rings.length - 1]].reverse());
  s.fan([cx, base, cz], rings[0]);
  return s.orientOutward();
}

function temple(shapes: CollisionShape[]): { platforms: Parts; outer: Parts; galleries: Parts; towers: Parts } {
  const platforms: Parts = {};
  const outer: Parts = {};
  const galleries: Parts = {};
  const towers: Parts = {};
  // First level: the platform and the outer gallery (with its gopuras on the axes).
  steppedPlatform(platforms, offsetRing(GALLERY_1, 1.5), 0, LEVEL_1, 1, 0);
  galleryRing(outer, GALLERY_1, 7.8, LEVEL_1, LEVEL_1 + 3.4, 8.2, shapes, 2.6);
  shapes.push({ kind: 'prism', outline: offsetRing(GALLERY_1, 1.5), bottom: -0.5, top: LEVEL_1 });
  // The cruciform cloister between the first and second levels.
  add(galleries, 'stone', box([-34, LEVEL_1, 73.5], [34, LEVEL_1 + 3.2, 80]));
  add(galleries, 'stone', box([-34, LEVEL_1, 98], [34, LEVEL_1 + 3.2, 104.7]));
  add(galleries, 'stone', box([-3.5, LEVEL_1, 67], [3.5, LEVEL_1 + 3.2, 118.5]));
  add(galleries, 'roof', gableRoof(-34, 34, 73.5, 80, LEVEL_1 + 3.2, LEVEL_1 + 4.6, 'x', 0.5));
  add(galleries, 'roof', gableRoof(-34, 34, 98, 104.7, LEVEL_1 + 3.2, LEVEL_1 + 4.6, 'x', 0.5));
  add(galleries, 'roof', gableRoof(-3.5, 3.5, 67, 118.5, LEVEL_1 + 3.2, LEVEL_1 + 4.6, 'z', 0.5));
  shapes.push({ kind: 'box', centre: [0, (LEVEL_1 + LEVEL_1 + 4.6) / 2, 89], size: [68, 4.6, 31.2] });
  // Gopuras of the outer gallery: a cross of higher halls on each axis, three on the west front.
  const gopura = (x: number, z: number, w: number, d: number, y0: number, hgt: number, top: number) => {
    add(galleries, 'stone', box([x - w / 2, y0, z - d / 2], [x + w / 2, y0 + hgt, z + d / 2]));
    add(galleries, 'roof', gableRoof(x - w / 2, x + w / 2, z - d / 2, z + d / 2, y0 + hgt, y0 + hgt + 1.8, w > d ? 'x' : 'z', 0.5));
    add(towers, 'stone', prasat(x, z, y0 + hgt, y0 + hgt + 1.2, top, Math.min(w, d) * 0.32, 4));
    shapes.push({ kind: 'box', centre: [x, (y0 + y0 + hgt + 1.8) / 2, z], size: [w, hgt + 1.8, d] });
  };
  gopura(0, 118.5, 14, 14, LEVEL_1, 5.0, 15.5);
  gopura(-28, 118.5, 10, 11, LEVEL_1, 4.2, 12.5);
  gopura(28, 118.5, 10, 11, LEVEL_1, 4.2, 12.5);
  gopura(0, -93, 10, 11, LEVEL_1, 4.2, 12.5);
  gopura(-90.9, 0, 11, 10, LEVEL_1, 4.2, 12.5);
  gopura(88.3, 0, 11, 10, LEVEL_1, 4.2, 12.5);
  for (const [x, z] of [
    [-90.9, -93],
    [88.3, -93],
    [-90.9, 118.5],
    [88.3, 118.5],
  ]) {
    add(galleries, 'stone', box([x - 6, LEVEL_1, z - 6], [x + 6, LEVEL_1 + 4.0, z + 6]));
    add(galleries, 'roof', gableRoof(x - 6, x + 6, z - 6, z + 6, LEVEL_1 + 4.0, LEVEL_1 + 5.8, 'x', 0.5));
  }
  // West stairs to the first level.
  stairs(platforms, 0, GALLERY_1[2][1] + 1.5, [0, 1], 10, 5, 0, LEVEL_1);
  // Second level.
  steppedPlatform(platforms, offsetRing(GALLERY_2, 1.2), LEVEL_1 - 0.5, LEVEL_2, 2, 0.6);
  galleryRing(galleries, GALLERY_2, 5.4, LEVEL_2, LEVEL_2 + 2.8, 11.0, shapes);
  shapes.push({ kind: 'prism', outline: offsetRing(GALLERY_2, 1.2), bottom: LEVEL_1 - 0.5, top: LEVEL_2 });
  for (const [x, z] of [
    [-52, -53.8],
    [49.4, -53.8],
    [-52, 67.2],
    [49.4, 67.2],
  ]) {
    add(galleries, 'stone', box([x - 5, LEVEL_2, z - 5], [x + 5, LEVEL_2 + 3.6, z + 5]));
    add(towers, 'stone', prasat(x, z, LEVEL_2 + 3.6, LEVEL_2 + 5, 19.5, 3.4, 5));
    shapes.push({ kind: 'prism', outline: rect(x - 5, x + 5, z - 5, z + 5), bottom: LEVEL_2, top: 19.5, topScale: 0.15, taperCentre: [x, z] });
  }
  gopura(0, 67.2, 10, 9, LEVEL_2, 3.6, 16);
  stairs(platforms, 0, 67.2 + 1.2, [0, 1], 8, 4, LEVEL_1, LEVEL_2);
  // The Bakan: a steep stepped base 60 m square, its gallery, stairs in the middle of each side.
  const bakan = rect(-BAKAN_HALF, BAKAN_HALF, -BAKAN_HALF, BAKAN_HALF);
  steppedPlatform(platforms, offsetRing(bakan, 4.5), LEVEL_2, BAKAN, 4, 1.5);
  shapes.push({ kind: 'prism', outline: offsetRing(bakan, 4.5), bottom: LEVEL_2, top: BAKAN, topScale: (BAKAN_HALF - 0) / (BAKAN_HALF + 4.5), taperCentre: [0, 0] });
  galleryRing(galleries, bakan, 4.2, BAKAN, BAKAN + 2.6, 23.2, shapes);
  for (const dir of [
    [0, 1],
    [0, -1],
    [1, 0],
    [-1, 0],
  ] as XZ[]) {
    stairs(platforms, dir[0] * (BAKAN_HALF + 4.5 - 6 * 1.5), dir[1] * (BAKAN_HALF + 4.5 - 6 * 1.5), dir, 5.5, 9.5, LEVEL_2, BAKAN);
  }
  // The cruciform galleries inside the Bakan, from the central shrine to the four sides.
  add(galleries, 'stone', box([-2.6, BAKAN, -BAKAN_HALF], [2.6, BAKAN + 2.6, BAKAN_HALF]));
  add(galleries, 'stone', box([-BAKAN_HALF, BAKAN, -2.6], [BAKAN_HALF, BAKAN + 2.6, 2.6]));
  add(galleries, 'roof', gableRoof(-2.6, 2.6, -BAKAN_HALF, BAKAN_HALF, BAKAN + 2.6, 23.2, 'z', 0.5));
  add(galleries, 'roof', gableRoof(-BAKAN_HALF, BAKAN_HALF, -2.6, 2.6, BAKAN + 2.6, 23.2, 'x', 0.5));
  // The quincunx: the central tower on its raised shrine, and the four corner towers.
  add(platforms, 'stone', extrude(redented(0, 0, 10.5), BAKAN, 22));
  add(towers, 'stone', prasat(0, 0, 22, 34.5, TOWER_TOP, 7.4, 9));
  shapes.push({ kind: 'prism', outline: rect(-10.5, 10.5, -10.5, 10.5), bottom: BAKAN, top: 34.5 });
  shapes.push({ kind: 'prism', outline: rect(-7.8, 7.8, -7.8, 7.8), bottom: 34.5, top: TOWER_TOP, topScale: 0.03, taperCentre: [0, 0] });
  const c = BAKAN_HALF - 5.5;
  for (const [x, z] of [
    [-c, -c],
    [c, -c],
    [-c, c],
    [c, c],
  ]) {
    add(platforms, 'stone', extrude(redented(x, z, 7.2), BAKAN, 22));
    add(towers, 'stone', prasat(x, z, 22, 30.5, 45, 5.4, 7));
    shapes.push({ kind: 'prism', outline: rect(x - 7.2, x + 7.2, z - 7.2, z + 7.2), bottom: BAKAN, top: 30.5 });
    shapes.push({ kind: 'prism', outline: rect(x - 5.8, x + 5.8, z - 5.8, z + 5.8), bottom: 30.5, top: 45, topScale: 0.04, taperCentre: [x, z] });
  }
  return { platforms, outer, galleries, towers };
}

function enclosureWall(shapes: CollisionShape[]): Parts {
  const inner = offsetRing(ENCLOSURE, -1.6);
  for (let j = 0; j < 4; j++) {
    const a = ENCLOSURE[j];
    const b = ENCLOSURE[(j + 1) % 4];
    shapes.push({ kind: 'prism', outline: [a, b, inner[(j + 1) % 4], inner[j]], bottom: -0.5, top: ENCLOSURE_HIGH });
  }
  return { laterite: extrude(ENCLOSURE, -0.5, ENCLOSURE_HIGH, [inner]) };
}

/** The western gopura (three ruined towers and its galleries), the gates on the other sides, the libraries. */
function enclosure(shapes: CollisionShape[]): Parts {
  const p: Parts = {};
  // Western gopura: a gallery 235 m long with its three towers and the elephant gates at the ends.
  const zc = 557;
  add(p, 'stone', box([-117, -0.5, zc - 6], [117, 5.8, zc + 6]));
  add(p, 'roof', gableRoof(-117, 117, zc - 6, zc + 6, 5.8, 8.2, 'x', 0.6));
  shapes.push({ kind: 'box', centre: [0, 3.85, zc], size: [234, 8.7, 12] });
  for (const [x, w, top] of [
    [0, 22, 21],
    [-38, 15, 16],
    [38, 15, 16],
    [-110, 10, 11],
    [110, 10, 11],
  ]) {
    add(p, 'stone', box([x - w / 2, -0.5, zc - w / 2 - 2], [x + w / 2, 8.5, zc + w / 2 + 2]));
    add(p, 'stone', prasat(x, zc, 8.5, 10.0, top, w * 0.3, 4));
    shapes.push({ kind: 'box', centre: [x, 4, zc], size: [w, 9, w + 4] });
    shapes.push({ kind: 'prism', outline: rect(x - w * 0.33, x + w * 0.33, zc - w * 0.33, zc + w * 0.33), bottom: 8.5, top, topScale: 0.05, taperCentre: [x, zc] });
  }
  // The north, south and east gates.
  for (const [x, z, w, d] of [
    [-410, 3, 12, 30],
    [406.5, -5, 12, 30],
    [2, -477.5, 30, 12],
  ]) {
    add(p, 'stone', box([x - w / 2, -0.5, z - d / 2], [x + w / 2, 6, z + d / 2]));
    add(p, 'roof', gableRoof(x - w / 2, x + w / 2, z - d / 2, z + d / 2, 6, 8, w > d ? 'x' : 'z', 0.5));
    add(p, 'stone', prasat(x, z, 8, 9, 13, 3.2, 3));
    shapes.push({ kind: 'box', centre: [x, 3.75, z], size: [w, 8.5, d] });
  }
  // The two libraries beside the causeway.
  for (const x of [-31.4, 32.8]) {
    add(p, 'stone', box([x - 7, 0, 355], [x + 7, 7, 383]));
    add(p, 'stone', box([x - 13, 0, 363], [x + 13, 6, 375]));
    add(p, 'roof', gableRoof(x - 7, x + 7, 355, 383, 7, 10, 'z', 0.5));
    add(p, 'roof', gableRoof(x - 13, x + 13, 363, 375, 6, 9, 'x', 0.5));
    shapes.push({ kind: 'box', centre: [x, 5, 369], size: [14, 10, 28] });
  }
  return p;
}

function generate(): { model: Model; shapes: CollisionShape[] } {
  const model = new Model('angkor-wat', PALETTE);
  const shapes: CollisionShape[] = [];
  const put = (name: string, pivot: V3, parts: Parts, crease = 40) => {
    model.add(model.node(name, pivot), parts as Record<string, Soup>, crease);
  };
  put('moat', [0, WATER, 40], moat());
  put('enclosure-wall', [0, 0, 40], enclosureWall(shapes));
  put('gates', [0, 0, 40], enclosure(shapes));
  put('causeways', [0, 0, 480], causeways(shapes));
  const t = temple(shapes);
  put('levels', [0, 0, 10], t.platforms);
  put('outer-gallery', [0, LEVEL_1, 10], t.outer);
  put('galleries', [0, LEVEL_1, 10], t.galleries);
  put('towers', [0, BAKAN, 0], t.towers);
  return { model, shapes };
}

let generated: { model: Model; shapes: CollisionShape[] } | null = null;
function once(): { model: Model; shapes: CollisionShape[] } {
  generated ??= generate();
  return generated;
}

const terrain: LandmarkTerrainZone[] = [
  {
    // The 30 m data holds the forest canopy and the temple as mounds; the causeway reads 24.2-24.5 m, the ground about 23 m.
    shape: { kind: 'polygon', points: offsetRing(MOAT_OUTER, 12) },
    mode: 'flatten',
    heightMslM: 23,
    blendM: 30,
  },
  { shape: { kind: 'polygon', points: MOAT_NORTH }, mode: 'flatten', heightMslM: 23 - 2.6, blendM: 2 },
  { shape: { kind: 'polygon', points: MOAT_SOUTH }, mode: 'flatten', heightMslM: 23 - 2.6, blendM: 2 },
  ...PONDS.map((pond): LandmarkTerrainZone => ({ shape: { kind: 'polygon', points: pond }, mode: 'flatten', heightMslM: 23 - 1.5, blendM: 1 })),
];

const dimensions: PublishedDimension[] = [
  { what: 'central tower, height above the ground (65 m)', valueM: TOWER_TOP, toleranceM: 0.3, measure: { kind: 'max', axis: 'y', node: 'towers' }, source: WIKI },
  { what: 'moat, east to west (1.5 km)', valueM: 1500, toleranceM: 20, measure: { kind: 'extent', axis: 'z', node: 'moat' }, source: WIKI },
  { what: 'moat, north to south (1.3 km)', valueM: 1300, toleranceM: 20, measure: { kind: 'extent', axis: 'x', node: 'moat' }, source: WIKI },
  { what: 'enclosure wall, east to west (1,024 m)', valueM: 1024, toleranceM: 12, measure: { kind: 'extent', axis: 'z', node: 'enclosure-wall' }, source: WIKI },
  { what: 'enclosure wall, north to south (802 m)', valueM: 802, toleranceM: 16, measure: { kind: 'extent', axis: 'x', node: 'enclosure-wall' }, source: WIKI },
  { what: 'outer gallery with its pillared half-gallery, east to west (215 m)', valueM: 215, toleranceM: 4, measure: { kind: 'extent', axis: 'z', node: 'outer-gallery' }, source: WIKI },
  { what: 'outer gallery with its pillared half-gallery, north to south (187 m)', valueM: 187, toleranceM: 4, measure: { kind: 'extent', axis: 'x', node: 'outer-gallery' }, source: WIKI },
];

const definition: LandmarkDefinition = {
  id: 'angkor-wat',
  anchor: { latDeg: 13.41245, lonDeg: 103.86693 },
  anchorNote: 'The foot of the central tower: the centre of the quincunx of towers in OpenStreetMap, 7.5 m west and 5.5 m south of the list coordinate.',
  headingDeg: 270.7,
  headingNote: 'The temple faces west; its axis (central tower to the western gopura and causeway in OpenStreetMap) runs 0.7 degrees north of due west. +Z points west.',
  build: () => once().model,
  get collision() {
    return once().shapes;
  },
  exclusion: [
    { kind: 'polygon', points: offsetRing(GALLERY_1, 8) },
    { kind: 'polygon', points: rect(-122, 122, 535, 580) },
    { kind: 'polygon', points: rect(-12, 12, 130, 540) },
    { kind: 'polygon', points: rect(-48, 50, 345, 392) },
    { kind: 'polygon', points: rect(-428, -392, -22, 28) },
    { kind: 'polygon', points: rect(388, 422, -30, 20) },
    { kind: 'polygon', points: rect(-25, 30, -504, -456) },
  ],
  terrain,
  placement: {
    samples: [
      [200, 300],
      [-200, 300],
      [200, -300],
      [-200, -300],
    ],
    rule: 'median',
    baseY: 0,
    parts: [],
  },
  sources: [
    {
      label:
        'Angkor Wat (Wikipedia): moat 190 m wide, 1.5 x 1.3 km; enclosure wall 1,024 x 802 m, 4.5 m; 350 m causeway; galleries 187 x 215 m, 100 x 115 m, Bakan 60 m square; central tower 65 m above the ground, faces west',
      url: WIKI,
    },
    { label: 'OpenStreetMap (API map data): moat, enclosure wall, gopuras, causeways, galleries, towers and their heights', url: OSM },
  ],
  dimensions,
};

export default definition;
