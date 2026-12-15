/**
 * The Acropolis of Athens as it stands today, on its rock: the Parthenon (the stylobate
 * 69.5 x 30.9 m on its three steps, 73 x 34 m at the foot; the Doric peristyle of 8 x 17
 * columns with its entablature 13.72 m above the stylobate, six columns of the south side
 * missing with the entablature over them, the west pediment whole, of the east pediment only
 * the corners left after the Christian apse; no roof; the cella reduced to low walls save the
 * west wall with its great door and the west porch), the Erechtheion (the roofless main block
 * with the east porch of six Ionic columns, the north porch three metres lower, the Porch of
 * the Caryatids, the west front with its half-columns), the foundations of the Old Temple of
 * Athena, the Propylaea (the central building with its west and east Doric porticoes, the
 * gate wall with five doors and the inner Ionic colonnade, the Pinakotheke and the south
 * wing) with the Temple of Athena Nike on its bastion, and the walls round the plateau.
 *
 * The rock is the terrain, corrected (see `terrain`): the elevation data has smoothed the
 * plateau into a rounded hill; the zones give back the level top, the lower terrace of the
 * Erechtheion, the lower west end at the Propylaea, and the steep drop at the walls.
 *
 * Model frame: +Z along the axis of the Parthenon toward its east front (bearing 77), +X to
 * the north, origin at the centre of the Parthenon on the rock.
 */
import { Model } from '../../lib/model';
import { box, extrude, tube } from '../../lib/primitives';
import { Soup } from '../../lib/soup';
import type { V3 } from '../../lib/vec';
import { Frame, gableRoof, offsetRing, slabXY, type XZ } from '../architecture';
import { beam, beamShape, boxShape } from '../parts';
import type { CollisionShape, LandmarkDefinition, LandmarkTerrainZone, PublishedDimension } from '../types';

const PALETTE = {
  marble: { color: '#ddd2bc', metallic: 0, roughness: 0.8 },
  shade: { color: '#b4a891', metallic: 0, roughness: 0.85 },
  old: { color: '#bfb196', metallic: 0, roughness: 0.9 },
  wall: { color: '#b39d7e', metallic: 0, roughness: 0.92 },
  shadow: { color: '#4d463d', metallic: 0, roughness: 0.95 },
  tile: { color: '#a99c86', metallic: 0, roughness: 0.85 },
};
type Mat = keyof typeof PALETTE;
type Parts = Partial<Record<Mat, Soup>>;

const WIKI_PARTHENON = 'https://en.wikipedia.org/wiki/Parthenon';
const WIKI_ACROPOLIS = 'https://en.wikipedia.org/wiki/Acropolis_of_Athens';
const WIKI_ERECHTHEION = 'https://en.wikipedia.org/wiki/Erechtheion';
const WIKI_PROPYLAEA = 'https://en.wikipedia.org/wiki/Propylaea_(Acropolis_of_Athens)';
const WIKI_NIKE = 'https://en.wikipedia.org/wiki/Temple_of_Athena_Nike';
const OSM = 'https://www.openstreetmap.org/#map=18/37.9715/23.7262';

/** Level of the plateau at the Parthenon (the Acropolis rock, 150 m above the sea). */
const ROCK_MSL = 150;
/** The north terrace and the west side of the Erechtheion, 3 m lower. */
const TERRACE = -3;
/** The west end of the plateau at the Propylaea. */
const WEST = -7;

/** Parthenon: half the stylobate, the step height, the stylobate top, the columns, the order. */
const SX = 15.45;
const SZ = 34.75;
const STEP = 0.51;
const YS = 3 * STEP;
const COL_H = 10.43;
const COL_R = 0.95;
const ORDER = 13.72;
const PED = 3.4;
/** The south side has lost its columns and entablature between these z (OpenStreetMap). */
const GAP: readonly [number, number] = [-7.6, 20.5];

/** The plateau inside the walls (the cliff and wall line of OpenStreetMap). */
const PLATEAU: readonly XZ[] = [
  [-57, 142],
  [13, 131],
  [20, 113],
  [36, 91],
  [46, 75],
  [62, 56],
  [79, 45],
  [83, 25],
  [83, 6],
  [94, -1],
  [96, -19],
  [97, -40],
  [101, -68],
  [93, -75],
  [90, -105],
  [86, -128],
  [80, -139],
  [42, -139],
  [41, -151],
  [32, -155],
  [28, -146],
  [24, -134],
  [-22, -60],
  [-35, -37],
  [-43, -19],
  [-45, 6],
  [-47, 29],
  [-49, 43],
  [-52, 69],
  [-53, 89],
  [-55, 108],
  [-57, 125],
];
/** The west end at the Propylaea and the Nike bastion. */
const WEST_END: readonly XZ[] = [
  [80, -139],
  [42, -139],
  [41, -151],
  [32, -155],
  [28, -146],
  [24, -134],
  [40, -108],
  [88, -110],
  [86, -128],
];
/** The north terrace of the Erechtheion and the Pandroseion to its west. */
const NORTH_TERRACE: readonly XZ[] = [
  [58.5, -45],
  [98, -45],
  [96, -19],
  [94, -1],
  [83, 6],
  [83, 20],
  [72.5, 20],
  [72.5, -12],
  [58.5, -12],
];

function put(parts: Parts, mat: Mat, s: Soup): void {
  const cur = parts[mat];
  if (cur) cur.append(s);
  else parts[mat] = s;
}

function mats(parts: Parts): Map<string, Soup> {
  return new Map(Object.entries(parts).filter((e): e is [string, Soup] => e[1] !== undefined));
}

/** A Doric column (no base): the tapering shaft with its flutes as facets, the echinus and the abacus. */
function doric(p: Parts, x: number, z: number, y0: number, h: number, r: number): void {
  put(p, 'marble', tube([x, y0, z], [x, y0 + h - 0.55, z], r, r * 0.78, { segments: 20, capStart: false, capEnd: false }));
  put(p, 'marble', tube([x, y0 + h - 0.6, z], [x, y0 + h - 0.3, z], r * 0.8, r * 1.12, { segments: 12, capStart: false }));
  put(p, 'marble', box([x - r * 1.18, y0 + h - 0.3, z - r * 1.18], [x + r * 1.18, y0 + h, z + r * 1.18]));
}

/** A stump of a fallen column: the lower drums. */
function stump(p: Parts, x: number, z: number, y0: number, h: number, r: number): void {
  put(p, 'marble', tube([x, y0, z], [x, y0 + h, z], r, r * 0.97, { segments: 20, capStart: false }));
}

/** An Ionic column in a frame: the base, the slender shaft, the capital with its volutes (a wide block). */
function ionic(p: Parts, f: Frame, u: number, v: number, y0: number, h: number, r: number): void {
  put(p, 'marble', f.place(tube([u, y0, v], [u, y0 + 0.35, v], r * 1.35, r * 1.3, { segments: 12, capStart: false })));
  put(p, 'marble', f.place(tube([u, y0 + 0.35, v], [u, y0 + h - 0.45, v], r, r * 0.84, { segments: 16, capStart: false, capEnd: false })));
  put(p, 'marble', f.place(box([u - r * 1.55, y0 + h - 0.45, v - r * 1.05], [u + r * 1.55, y0 + h, v + r * 1.05])));
}

/** The Parthenon: the krepis, the order (peristyle and entablature), the pediments, the cella. */
function parthenon(shapes: CollisionShape[]): { krepis: Parts; stylobate: Parts; order: Parts; rest: Parts } {
  const krepis: Parts = {};
  const stylobate: Parts = {};
  const order: Parts = {};
  const rest: Parts = {};
  put(krepis, 'marble', box([-16.95, -4, -36.45], [16.95, STEP, 36.45]));
  put(rest, 'marble', box([-16.2, STEP, -35.6], [16.2, 2 * STEP, 35.6]));
  put(stylobate, 'marble', box([-SX, 2 * STEP, -SZ], [SX, YS, SZ]));
  // The peristyle: corner contraction on the fronts and the flanks.
  const ax = SX - 1.03;
  const az = SZ - 1.03;
  const front = [-ax, -ax + 3.68];
  for (let k = 1; k <= 5; k++) front.push(front[1] + (k * (2 * ax - 7.36)) / 5);
  front.push(ax);
  const side = [-az, -az + 3.68];
  for (let k = 1; k <= 14; k++) side.push(side[1] + (k * (2 * az - 7.36)) / 14);
  side.push(az);
  const gone = (z: number): boolean => z > GAP[0] && z < GAP[1];
  for (const x of front) {
    doric(order, x, -az, YS, COL_H, COL_R);
    doric(order, x, az, YS, COL_H, COL_R);
  }
  side.slice(1, -1).forEach((z, i) => {
    doric(order, ax, z, YS, COL_H, COL_R);
    if (gone(z)) stump(order, -ax, z, YS, 1.2 + 0.9 * (i % 3), COL_R);
    else doric(order, -ax, z, YS, COL_H, COL_R);
  });
  // The entablature: architrave, frieze with its triglyphs, cornice; none over the south gap.
  const y1 = YS + COL_H;
  const bands: [number, number, number, number][] = [
    [ax - 0.95, ax + 0.95, -az - 0.95, az + 0.95],
    [-ax - 0.95, -ax + 0.95, -az - 0.95, GAP[0]],
    [-ax - 0.95, -ax + 0.95, GAP[1], az + 0.95],
    [-ax - 0.95, ax + 0.95, -az - 0.95, -az + 0.95],
    [-ax - 0.95, ax + 0.95, az - 0.95, az + 0.95],
  ];
  for (const [x0, x1, z0, z1] of bands) {
    put(order, 'marble', box([x0, y1, z0], [x1, y1 + 1.35, z1]));
    put(order, 'marble', box([x0 + 0.1, y1 + 1.35, z0 + 0.1], [x1 - 0.1, y1 + 2.7, z1 - 0.1]));
    put(order, 'marble', box([x0 - 0.35, y1 + 2.7, z0 - 0.35], [x1 + 0.35, YS + ORDER, z1 + 0.35]));
  }
  const triglyph = (x: number, z: number, nx: number, nz: number): void => {
    const w = 0.42;
    put(order, 'shade', box([x - (nz === 0 ? 0.06 : w) + nx * 0.03, y1 + 1.35, z - (nx === 0 ? 0.06 : w) + nz * 0.03], [x + (nz === 0 ? 0.06 : w) + nx * 0.03, y1 + 2.7, z + (nx === 0 ? 0.06 : w) + nz * 0.03]));
  };
  for (let i = 0; i < front.length; i++) {
    for (const t of i < front.length - 1 ? [front[i], (front[i] + front[i + 1]) / 2] : [front[i]]) {
      triglyph(t, -az - 0.85, 0, -1);
      triglyph(t, az + 0.85, 0, 1);
    }
  }
  for (let i = 0; i < side.length; i++) {
    for (const t of i < side.length - 1 ? [side[i], (side[i] + side[i + 1]) / 2] : [side[i]]) {
      triglyph(ax + 0.85, t, 1, 0);
      if (t < GAP[0] - 0.5 || t > GAP[1] + 0.5) triglyph(-ax - 0.85, t, -1, 0);
    }
  }
  // Pediments: the west one whole, the east one only at its corners.
  const y2 = YS + ORDER;
  const half = SX + 0.35;
  for (const [zc, partial] of [
    [-SZ + 1.1, false],
    [SZ - 1.1, true],
  ] as const) {
    const rise = (x: number): number => y2 + PED * (1 - Math.abs(x) / half);
    if (!partial) {
      put(rest, 'marble', slabXY([[-half + 0.6, y2], [half - 0.6, y2], [0, y2 + PED - 0.3]], zc - 0.45, zc + 0.45));
      for (const s of [-1, 1]) {
        put(rest, 'marble', beam([s * half, y2 + 0.3, zc - 0.6], [0, y2 + PED + 0.3, zc - 0.6], 2.0, 0.6));
        shapes.push(beamShape([s * half, y2 + 0.3, zc - 0.6], [0, y2 + PED + 0.3, zc - 0.6], 2.0, 0.6, [0, 1, 0], undefined, 0.3));
      }
    } else {
      for (const s of [-1, 1]) {
        const xi = s * 8;
        put(rest, 'marble', slabXY(s < 0 ? [[-half + 0.6, y2], [xi, y2], [xi, rise(xi) - 0.3]] : [[xi, y2], [half - 0.6, y2], [xi, rise(xi) - 0.3]], zc - 0.45, zc + 0.45));
        put(rest, 'marble', beam([s * half, y2 + 0.3, zc + 0.6], [xi, rise(xi) + 0.3, zc + 0.6], 2.0, 0.6));
        shapes.push(beamShape([s * half, y2 + 0.3, zc + 0.6], [xi, rise(xi) + 0.3, zc + 0.6], 2.0, 0.6, [0, 1, 0], undefined, 0.3));
      }
    }
  }
  // The cella: its raised floor, the long walls reduced to a few courses, higher near the west
  // end, the west wall with its great door, the six columns of the west porch with their
  // architrave, the lower drums of the east porch.
  const yf = YS + 0.5;
  put(rest, 'old', box([-11.3, YS - 0.2, -30], [11.3, yf, 30]));
  put(rest, 'marble', box([9.5, yf, -22], [10.9, yf + 2, 26]));
  put(rest, 'marble', box([-10.9, yf, -21.8], [-9.4, yf + 2, -2.5]));
  put(rest, 'marble', box([-10.9, yf, 15.9], [-9.4, yf + 2, 26.1]));
  for (let k = 0; k < 4; k++) {
    put(rest, 'marble', box([9.5, yf + 2, -22], [10.9, yf + 3.5 + 1.6 * k, -13 - 2.2 * k]));
    put(rest, 'marble', box([-10.9, yf + 2, -21.8], [-9.4, yf + 3 + 1.4 * k, -14 - 2 * k]));
  }
  put(rest, 'marble', box([-10.8, yf, -24.5], [-2.6, yf + 11, -21.7]));
  put(rest, 'marble', box([2.6, yf, -24.5], [10.9, yf + 11, -21.7]));
  put(rest, 'marble', box([-2.6, yf + 9.6, -24.5], [2.6, yf + 11, -21.7]));
  put(rest, 'shadow', box([-2.5, yf, -23.4], [2.5, yf + 9.6, -22.6]));
  const porch = [-8.9, -5.34, -1.78, 1.78, 5.34, 8.9];
  for (const x of porch) {
    doric(rest, x, -28.2, yf, 10.1, 0.83);
    stump(rest, x, 28.2, yf, 1.4, 0.83);
  }
  put(rest, 'marble', box([-9.9, yf + 10.1, -29.1], [9.9, yf + 11.4, -27.3]));
  shapes.push(boxShape([-16.2, 0, -35.6], [16.2, YS, 35.6]));
  shapes.push(boxShape([ax - 1.3, YS, -SZ], [SX + 0.35, y2, SZ]));
  shapes.push(boxShape([-SX - 0.35, YS, -SZ], [-ax + 1.3, y2, GAP[0]]));
  shapes.push(boxShape([-SX - 0.35, YS, GAP[1]], [-ax + 1.3, y2, SZ]));
  shapes.push(boxShape([-SX - 0.35, YS, GAP[0]], [-ax + 1.3, YS + 3, GAP[1]]));
  shapes.push(boxShape([-SX, YS, -SZ - 0.35], [SX, y2, -az + 1.3]));
  shapes.push(boxShape([-SX, YS, az - 1.3], [SX, y2, SZ + 0.35]));
  shapes.push(boxShape([-10.9, YS, -29.1], [10.9, yf + 11.4, -21.7]));
  shapes.push(boxShape([-10.9, YS, -21.7], [10.9, yf + 2, 30]));
  return { krepis, stylobate, order, rest };
}

/** The Erechtheion and the foundations of the Old Temple of Athena. */
function erechtheion(shapes: CollisionShape[]): Parts {
  const p: Parts = {};
  // Frame of the main block: u across to the north, v along the axis toward the east porch.
  const f = new Frame(64.55, 2.55, 8.5);
  const [u0, u1] = [-4.7, 7.6];
  const [v0, v1] = [-11.7, 8.6];
  const top = 8.2;
  // The roofless main block: four walls, the entablature along their top.
  const walls: [number, number, number, number][] = [
    [u0, u0 + 0.8, v0, v1],
    [u1 - 0.8, u1, v0, v1],
    [u0, u1, v0, v0 + 0.8],
    [u0, u1, v1 - 0.8, v1],
  ];
  for (const [a0, a1, b0, b1] of walls) {
    put(p, 'marble', f.place(box([a0, -4, b0], [a1, top, b1])));
    put(p, 'marble', f.place(box([a0 - 0.2, top, b0 - 0.2], [a1 + 0.2, top + 0.8, b1 + 0.2])));
  }
  put(p, 'shadow', f.place(box([u0 + 0.8, -0.2, v0 + 0.8], [u1 - 0.8, 0, v1 - 0.8])));
  put(p, 'shadow', f.place(box([-1.2, 0.6, v1 + 0.02], [1.2, 5.4, v1 + 0.1])));
  // The east porch: six Ionic columns and the entablature, on the upper level.
  put(p, 'marble', f.place(box([u0, -4, v1], [u1, 0.6, 11.7])));
  for (let k = 0; k < 6; k++) ionic(p, f, 1.45 + (k - 2.5) * 2.1, 10.9, 0.6, 6.6, 0.34);
  put(p, 'marble', f.place(box([u0, 7.2, 10.1], [u1, top + 0.8, 11.75])));
  put(p, 'marble', f.place(box([u0, 7.2, v1], [u0 + 0.8, top + 0.8, 10.1])));
  put(p, 'marble', f.place(box([u1 - 0.8, 7.2, v1], [u1, top + 0.8, 10.1])));
  // The west front, on the lower level: four half-columns between three windows above a plain wall.
  for (const u of [-2.6, 0.4, 3.4, 6.2]) {
    put(p, 'marble', f.place(tube([u, 2.6, v0], [u, 7.3, v0], 0.32, 0.29, { segments: 10, capStart: false, capEnd: false })));
  }
  for (const u of [-1.1, 1.9, 4.8]) put(p, 'shadow', f.place(box([u - 0.6, 3.6, v0 - 0.06], [u + 0.6, 6.4, v0])));
  // The north porch, three metres lower: four columns in front and one behind each corner,
  // the entablature, the roof with its low pediment to the north.
  put(p, 'marble', f.place(box([u1, -6, -15.5], [15.3, TERRACE + 0.6, -2.5])));
  for (const v of [-14.6, -11.0, -7.0, -3.4]) ionic(p, f, 14.5, v, TERRACE + 0.6, 7.6, 0.41);
  for (const v of [-14.6, -3.4]) ionic(p, f, 11.0, v, TERRACE + 0.6, 7.6, 0.41);
  put(p, 'marble', f.place(box([u1 - 0.4, TERRACE + 8.2, -15.5], [15.3, TERRACE + 9.9, -2.5])));
  put(p, 'tile', f.place(gableRoof(u1 - 0.4, 15.5, -15.7, -2.3, TERRACE + 9.9, TERRACE + 11.4, 'x')));
  // The Porch of the Caryatids on the south side: the parapet, the six maidens, the entablature and slab.
  put(p, 'marble', f.place(box([-8.5, -1, -11.7], [u0, 1.8, -5.0])));
  for (const [u, v] of [
    [-7.9, -11.0],
    [-7.9, -9.25],
    [-7.9, -7.5],
    [-7.9, -5.75],
    [-5.9, -11.0],
    [-5.9, -5.75],
  ]) {
    put(p, 'marble', f.place(tube([u, 1.8, v], [u, 3.55, v], 0.36, 0.24, { segments: 8, capStart: false })));
    put(p, 'marble', f.place(tube([u, 3.5, v], [u, 3.85, v], 0.13, 0.15, { segments: 6, capStart: false })));
    put(p, 'marble', f.place(box([u - 0.3, 3.85, v - 0.3], [u + 0.3, 4.15, v + 0.3])));
  }
  put(p, 'marble', f.place(box([-8.6, 4.15, -11.8], [u0, 5.0, -4.9])));
  put(p, 'marble', f.place(box([-8.8, 5.0, -12.0], [u0, 5.4, -4.7])));
  shapes.push(f.box([u0, 0, v0], [u1, top + 0.8, 11.75]));
  shapes.push(f.box([u1, TERRACE, -15.5], [15.5, TERRACE + 11.4, -2.3]));
  shapes.push(f.box([-8.8, 0, -12.0], [u0, 5.4, -4.7]));
  // The foundations of the Old Temple of Athena between the Erechtheion and the Parthenon.
  put(
    p,
    'old',
    extrude(
      [
        [58.1, -30.1],
        [55.5, 4.1],
        [42.2, 3.4],
        [44.8, -30.8],
      ],
      -1,
      0.5,
    ),
  );
  return p;
}

/** The Propylaea (on the lower west end) and the Temple of Athena Nike on its bastion. */
function propylaea(shapes: CollisionShape[]): Parts {
  const p: Parts = {};
  const y0 = WEST + 1.2;
  const yE = WEST + 2.8;
  const cx = 52.45;
  const axes = [-9.975, -6.345, -2.715, 2.715, 6.345, 9.975];
  // The platform of the central building and the higher floor of its east part.
  put(p, 'marble', box([41.6, WEST - 4, -131], [63.3, y0, -106.4]));
  put(p, 'marble', box([41.6, y0, -113], [63.3, yE, -106.4]));
  // The west portico: six Doric columns, the middle span wider for the sacred way.
  const wTop = y0 + 8.81;
  for (const a of axes) doric(p, cx + a, -129.8, y0, 8.81, 0.78);
  put(p, 'marble', box([41.6, wTop, -130.7], [63.3, wTop + 1.2, -128.9]));
  put(p, 'marble', box([41.7, wTop + 1.2, -130.6], [63.2, wTop + 2.2, -129]));
  put(p, 'marble', box([41.3, wTop + 2.2, -131], [63.6, wTop + 2.6, -128.6]));
  // The flanking walls of the hall, the inner Ionic colonnade, the gate wall with its five doors.
  put(p, 'marble', box([61.8, y0, -128.9], [63.3, wTop + 2.6, -107.6]));
  put(p, 'marble', box([41.6, y0, -128.9], [43.1, wTop + 2.6, -107.6]));
  for (const z of [-126.5, -122, -117.5]) {
    for (const s of [-1, 1]) {
      const x = cx + s * 4.0;
      put(p, 'marble', tube([x, y0, z], [x, y0 + 0.3, z], 0.7, 0.68, { segments: 12, capStart: false }));
      put(p, 'marble', tube([x, y0 + 0.3, z], [x, y0 + 9.9, z], 0.52, 0.44, { segments: 16, capStart: false, capEnd: false }));
      put(p, 'marble', box([x - 0.8, y0 + 9.9, z - 0.55], [x + 0.8, y0 + 10.3, z + 0.55]));
    }
  }
  const doors: [number, number][] = [
    [-2.1, 7.4],
    [-5.9, 5.3],
    [3.6, 5.3],
    [-8.4, 3.6],
    [6.9, 3.6],
  ];
  const gateTop = wTop + 2.6;
  put(p, 'marble', box([43.1, yE, -113], [61.8, yE + 0.4, -111.8]));
  const cuts = [43.1, cx - 8.4, cx - 6.9, cx - 5.9, cx - 3.6, cx - 2.1, cx + 2.1, cx + 3.6, cx + 5.9, cx + 6.9, cx + 8.4, 61.8];
  for (let k = 0; k < cuts.length - 1; k += 2) put(p, 'marble', box([cuts[k], yE, -113], [cuts[k + 1], gateTop, -111.8]));
  for (const [d0, h] of doors) {
    const w = d0 === -2.1 ? 4.2 : d0 === -5.9 || d0 === 3.6 ? 2.3 : 1.5;
    put(p, 'marble', box([cx + d0, yE + h, -113], [cx + d0 + w, gateTop, -111.8]));
    put(p, 'shadow', box([cx + d0 + 0.05, yE, -112.6], [cx + d0 + w - 0.05, yE + h - 0.05, -112.2]));
  }
  // The east portico, higher, toward the plateau.
  const eTop = yE + 8.53;
  for (const a of axes) doric(p, cx + a, -108.0, yE, 8.53, 0.76);
  put(p, 'marble', box([41.6, eTop, -108.9], [63.3, eTop + 1.2, -107.1]));
  put(p, 'marble', box([41.7, eTop + 1.2, -108.8], [63.2, eTop + 2.2, -107.2]));
  put(p, 'marble', box([41.3, eTop + 2.2, -109.2], [63.6, eTop + 2.6, -106.8]));
  // The Pinakotheke (north wing) and the south wing: rooms behind three Doric columns in antis.
  const wing = (room: readonly [number, number], porch: readonly [number, number], xc: number, z0: number, z1: number): void => {
    put(p, 'marble', box([room[0], WEST - 4, z0], [room[1], WEST + 7.6, z1]));
    put(p, 'marble', box([porch[0], WEST - 4, z0], [porch[1], WEST + 0.6, z1]));
    put(p, 'marble', box([porch[0], WEST + 0.6, z0], [porch[1], WEST + 7.6, z0 + 1.1]));
    put(p, 'marble', box([porch[0], WEST + 0.6, z1 - 1.1], [porch[1], WEST + 7.6, z1]));
    for (let k = 1; k <= 3; k++) doric(p, xc, z0 + 1.1 + ((z1 - z0 - 2.2) * k) / 4, WEST + 0.6, 5.85, 0.52);
    put(p, 'marble', box([porch[0], WEST + 6.45, z0], [porch[1], WEST + 7.6, z1]));
    shapes.push(boxShape([Math.min(room[0], porch[0]), WEST, z0], [Math.max(room[1], porch[1]), WEST + 7.6, z1]));
  };
  wing([67.4, 80], [64, 67.4], 64.7, -138, -125.3);
  wing([33, 37.8], [37.8, 40.1], 39.4, -136, -126);
  shapes.push(boxShape([41.3, WEST, -131], [63.6, wTop + 2.6, -106.8]));
  shapes.push(boxShape([41.3, wTop + 2.6, -109.2], [63.6, eTop + 2.6, -106.8]));
  // The Temple of Athena Nike: four Ionic columns at each end, the cella, the entablature.
  const n = new Frame(37.0, -147.475, 19.3);
  const ny = WEST + 0.75;
  put(p, 'marble', n.place(box([-3.2, WEST - 4, -4.6], [3.2, WEST + 0.25, 4.6])));
  put(p, 'marble', n.place(box([-3.0, WEST + 0.25, -4.38], [3.0, WEST + 0.5, 4.38])));
  put(p, 'marble', n.place(box([-2.82, WEST + 0.5, -4.135], [2.82, ny, 4.135])));
  for (const u of [-2.45, -0.82, 0.82, 2.45]) {
    for (const v of [-3.62, 3.62]) ionic(p, n, u, v, ny, 4.04, 0.26);
  }
  put(p, 'marble', n.place(box([-2.3, ny, -2.7], [2.3, ny + 4.04, 2.0])));
  put(p, 'shadow', n.place(box([-0.9, ny, 2.0], [0.9, ny + 3.3, 2.06])));
  put(p, 'marble', n.place(box([-2.82, ny + 4.04, -4.135], [2.82, ny + 4.6, 4.135])));
  put(p, 'shade', n.place(box([-2.78, ny + 4.6, -4.1], [2.78, ny + 5.05, 4.1])));
  put(p, 'marble', n.place(box([-2.95, ny + 5.05, -4.25], [2.95, ny + 5.35, 4.25])));
  shapes.push(n.box([-3.2, WEST, -4.6], [3.2, ny + 5.35, 4.6]));
  return p;
}

/** The walls round the plateau (not across the front of the Propylaea), their foot deep in the slope. */
function walls(shapes: CollisionShape[]): Parts {
  const p: Parts = {};
  const out = offsetRing(PLATEAU, 1.0);
  const level = (z: number): number => (z < -100 ? WEST : 0);
  for (let i = 0; i < out.length; i++) {
    const a = out[i];
    const b = out[(i + 1) % out.length];
    const pa = PLATEAU[i];
    const pb = PLATEAU[(i + 1) % PLATEAU.length];
    if (pa[1] === -139 && pb[1] === -139) continue;
    const yTop = Math.min(level(pa[1]), level(pb[1])) + 1.2;
    const yBot = yTop - 34;
    const ym = (yTop + yBot) / 2;
    const A: V3 = [a[0], ym, a[1]];
    const B: V3 = [b[0], ym, b[1]];
    put(p, 'wall', beam(A, B, 2.0, yTop - yBot));
    shapes.push(beamShape(A, B, 2.0, yTop - yBot, [0, 1, 0], undefined, 1.0));
  }
  return p;
}

function generate(): { model: Model; shapes: CollisionShape[] } {
  const model = new Model('acropolis', PALETTE);
  const shapes: CollisionShape[] = [];
  const pa = parthenon(shapes);
  const par = model.node('parthenon', [0, 8, 0]);
  model.add(par, mats(pa.rest), 35);
  model.add(model.node('parthenon-krepis', [0, 0, 0], par), mats(pa.krepis), 35);
  model.add(model.node('parthenon-stylobate', [0, 1, 0], par), mats(pa.stylobate), 35);
  model.add(model.node('parthenon-order', [0, 8, 0], par), mats(pa.order), 35);
  model.add(model.node('erechtheion', [64, 4, 0]), mats(erechtheion(shapes)), 35);
  model.add(model.node('propylaea', [52, -2, -125]), mats(propylaea(shapes)), 35);
  model.add(model.node('walls', [20, -15, 0]), mats(walls(shapes)), 35);
  return { model, shapes };
}

let generated: { model: Model; shapes: CollisionShape[] } | null = null;
function once(): { model: Model; shapes: CollisionShape[] } {
  generated ??= generate();
  return generated;
}

const terrain: LandmarkTerrainZone[] = [
  // The elevation data rounds the rock into a hill: 146 m at the Parthenon, 136-139 m at the
  // south wall, 121-128 m at the Propylaea. The plateau inside the walls is levelled at the
  // published height of the rock, with a short blend: the drop at the walls.
  { shape: { kind: 'polygon', points: PLATEAU }, mode: 'flatten', heightMslM: ROCK_MSL, blendM: 4 },
  // The north terrace of the Erechtheion and the Pandroseion, 3 m lower (the Erechtheion stands on both levels).
  { shape: { kind: 'polygon', points: NORTH_TERRACE }, mode: 'flatten', heightMslM: ROCK_MSL + TERRACE, blendM: 2 },
  // The west end at the Propylaea, lower, rising to the plateau over the blend and falling
  // to the west approach outside.
  { shape: { kind: 'polygon', points: WEST_END }, mode: 'flatten', heightMslM: ROCK_MSL + WEST, blendM: 25 },
];

const dimensions: PublishedDimension[] = [
  { what: 'length of the Parthenon on the stylobate (69.5 m)', valueM: 69.5, toleranceM: 0.3, measure: { kind: 'extent', axis: 'z', node: 'parthenon-stylobate' }, source: WIKI_PARTHENON },
  { what: 'width of the Parthenon on the stylobate (30.9 m)', valueM: 30.9, toleranceM: 0.3, measure: { kind: 'extent', axis: 'x', node: 'parthenon-stylobate' }, source: WIKI_PARTHENON },
  { what: 'length of the Parthenon at the foot of its steps (73 m)', valueM: 73, toleranceM: 0.5, measure: { kind: 'extent', axis: 'z', node: 'parthenon-krepis' }, source: WIKI_PARTHENON },
  { what: 'width of the Parthenon at the foot of its steps (34 m)', valueM: 34, toleranceM: 0.5, measure: { kind: 'extent', axis: 'x', node: 'parthenon-krepis' }, source: WIKI_PARTHENON },
  { what: 'height of the Parthenon order, the stylobate to the top of the cornice (13.72 m)', valueM: 13.72, toleranceM: 0.1, measure: { kind: 'extent', axis: 'y', node: 'parthenon-order' }, source: WIKI_PARTHENON },
];

const definition: LandmarkDefinition = {
  id: 'acropolis',
  anchor: { latDeg: 37.9715034, lonDeg: 23.726617 },
  anchorNote: 'Centre of the stylobate of the Parthenon (OpenStreetMap), 7.3 m from the list coordinate.',
  headingDeg: 77,
  headingNote: 'Bearing of the long sides of the stylobate of the Parthenon toward its east front (OpenStreetMap).',
  build: () => once().model,
  get collision() {
    return once().shapes;
  },
  exclusion: [
    {
      kind: 'polygon',
      points: [
        [-17.5, -37.5],
        [17.5, -37.5],
        [17.5, 37.5],
        [-17.5, 37.5],
      ],
    },
    {
      kind: 'polygon',
      points: [
        [41.5, -31.5],
        [83, -31.5],
        [83, 17],
        [41.5, 17],
      ],
    },
    {
      kind: 'polygon',
      points: [
        [32, -139],
        [81, -139],
        [81, -124],
        [64, -124],
        [64, -105],
        [41, -105],
        [41, -124],
        [32, -124],
      ],
    },
    {
      kind: 'polygon',
      points: [
        [31, -156],
        [43, -156],
        [43, -141],
        [31, -141],
      ],
    },
  ],
  terrain,
  placement: {
    samples: [
      [0, 50],
      [-25, 45],
      [30, 60],
      [25, -50],
      [-20, -45],
    ],
    rule: 'median',
    baseY: 0,
    parts: [],
  },
  sources: [
    { label: 'Parthenon (Wikipedia): 69.5 x 30.9 m, 73 x 34 m at the foot, the order 13.72 m, octastyle, 17 columns a side, the 1687 explosion (six columns of the south side fell), the east end altered by the Christian apse', url: WIKI_PARTHENON },
    { label: 'Acropolis of Athens (Wikipedia): the flat-topped rock 150 m above the sea, its walls', url: WIKI_ACROPOLIS },
    { label: 'Erechtheion (Wikipedia): the Ionic east porch of six columns, the north porch, the Porch of the Maidens, the west part 3 m lower', url: WIKI_ERECHTHEION },
    { label: 'Propylaea (Wikipedia): the hexastyle Doric porticoes, the wider middle span, the inner Ionic colonnade, the wings', url: WIKI_PROPYLAEA },
    { label: 'Temple of Athena Nike (Wikipedia): tetrastyle Ionic front and back, about 8 x 5.5 m, on the bastion', url: WIKI_NIKE },
    { label: 'OpenStreetMap (via OpenFreeMap tiles): the Parthenon by parts (the krepis, the cella walls, the missing south entablature, the pediments), the outlines of the Erechtheion, the Old Temple, the Propylaea and the Nike temple, the cliff and wall line round the plateau', url: OSM },
  ],
  dimensions,
};

export default definition;
