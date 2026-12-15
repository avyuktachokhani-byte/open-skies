/**
 * The Palace of Westminster, London (Charles Barry and A. W. N. Pugin, 1840-1870), on the
 * Thames: the Elizabeth Tower ("Big Ben", 96.3 m, the four 6.9 m clock dials 54.9 m above the
 * ground) at the north end, the 267 m Perpendicular Gothic river front between the Speaker's
 * House and the Lord Chancellor's residence, the octagonal Central Tower (91 m) over the
 * Central Lobby, the Victoria Tower (98.5 m, with its 22 m flagstaff) at the south-west corner,
 * and medieval Westminster Hall on the west side. Sand-coloured Anston limestone, roofs of
 * dark cast iron and lead.
 *
 * Model frame: +Z runs along the river front toward Westminster Bridge (bearing 7.1 degrees),
 * +X to the west (away from the river). Origin at the centre of the Elizabeth Tower. The palace
 * footprint and its courtyards are the OpenStreetMap outline of the building.
 */
import { Model } from '../../lib/model';
import { box, extrude, tube } from '../../lib/primitives';
import { Soup } from '../../lib/soup';
import type { V3 } from '../../lib/vec';
import { dressFacade, Frame, gableRoof, hippedRoof, prism, regularPolygon, slabXY, spire, splitUp, type XZ } from '../architecture';
import { boxShape } from '../parts';
import type { CollisionShape, LandmarkDefinition, PublishedDimension } from '../types';

const PALETTE = {
  /** Anston limestone, honey-coloured. */
  stone: { color: '#d6c398', metallic: 0, roughness: 0.85 },
  stoneLight: { color: '#e0d0a8', metallic: 0, roughness: 0.85 },
  /** Cast-iron roofs, painted dark. */
  roof: { color: '#565d66', metallic: 0.3, roughness: 0.6 },
  /** Westminster Hall's lead roof. */
  lead: { color: '#7b8187', metallic: 0.3, roughness: 0.55 },
  glass: { color: '#3a3d42', metallic: 0.4, roughness: 0.3 },
  /** Recessed panels of the tracery. */
  shadow: { color: '#9c8a66', metallic: 0, roughness: 0.9 },
  /** The opal-glass clock dials. */
  dial: { color: '#efe9d6', metallic: 0, roughness: 0.4 },
  gold: { color: '#c9a548', metallic: 0.85, roughness: 0.35 },
  black: { color: '#17181a', metallic: 0.2, roughness: 0.6 },
  /** The Elizabeth Tower's spire: cast iron, dark blue-grey. */
  iron: { color: '#2f3640', metallic: 0.4, roughness: 0.5 },
};
type Mat = keyof typeof PALETTE;

const WIKI_BB = 'https://en.wikipedia.org/wiki/Big_Ben';
const WIKI_PALACE = 'https://en.wikipedia.org/wiki/Palace_of_Westminster';
const PARLIAMENT = 'https://www.parliament.uk/about/living-heritage/building/palace/big-ben/';
const OSM = 'https://www.openstreetmap.org/#map=18/51.4995/-0.1248';

/** Elizabeth Tower. */
const ET_TOP = 96.3;
const ET_HALF = 6.1;
const DIAL_Y = 54.9;
const DIAL_R = 3.45;
/** Victoria Tower: OpenStreetMap footprint, 98.5 m to the top of the corner pinnacles. */
const VT = { x: 21.55, z: -268.85, hx: 9.95, hz: 10.25 };
const VT_TOP = 98.5;
const VT_ROOF = 91;
const FLAGSTAFF = 22;
/** Central Tower: octagon over the Central Lobby. */
const CT = { x: -7.5, z: -145.8 };
const CT_TOP = 91;
/** Height of the main body of the palace (parapets of the inner ranges). */
const BODY = 21;
/** River front: the wall line between the end pavilions, and the pavilions' river face. */
const RIVER_X = -54.8;
const PAVILION_X = -66.1;
const RIVER_N = -42;
const RIVER_S = -250;
/** Westminster Hall (outer walls) from OpenStreetMap. */
const HALL = { x0: 30.9, x1: 56.6, z0: -138.0, z1: -63.4 };

/** The palace's outline (OpenStreetMap, model frame, simplified to 1.2 m); Westminster Hall is separate. */
const OUTLINE: XZ[] = [
  [25.9, -67.5], [26.9, -71.7], [29.9, -71.7], [27.3, -59.4], [12.4, -58.7], [7.7, -60.3], [7.5, -58.4], [4.7, -57.3],
  [5.0, -6.8], [-5.5, -6.6], [-5.6, -13.0], [-8.3, -13.8], [-41.8, -13.1], [-65.9, -12.6], [-64.9, -25.1], [-66.3, -42.1], [-55.7, -41.9],
  [-54.6, -48.1], [-54.9, -107.9], [-56.3, -109.6], [-54.9, -113.5], [-56.2, -114.9], [-54.7, -172.4], [-56.4, -183.0],
  [-54.8, -191.4], [-54.6, -249.9], [-66.3, -250.3], [-65.8, -279.9], [-41.8, -279.5], [10.2, -278.5], [11.5, -276.5], [11.5, -261.5],
  [9.7, -260.9], [9.7, -258.3], [11.3, -257.0], [13.7, -258.8], [29.1, -258.8], [31.2, -257.2], [30.6, -214.1],
  [31.5, -209.7], [36.0, -209.5], [36.2, -202.4], [34.9, -200.4], [31.4, -201.1], [30.6, -196.1], [31.4, -156.1],
  [30.2, -153.7], [25.5, -152.4], [23.9, -156.3], [18.2, -157.1], [17.1, -165.2], [3.2, -165.3], [3.1, -157.5],
  [6.5, -157.5], [5.4, -135.7], [3.2, -135.4], [3.1, -118.5], [8.0, -118.4], [7.3, -108.6], [11.1, -108.3],
  [10.8, -101.9], [4.8, -101.5], [4.7, -87.3], [7.8, -86.2], [7.8, -83.5], [5.0, -82.1], [5.0, -67.1], [6.9, -67.0],
  [6.7, -68.4], [15.8, -67.7], [17.5, -93.4], [19.3, -93.2], [19.6, -97.0], [26.1, -96.7], [25.8, -92.9], [27.7, -92.8],
];
/** Its courtyards (OpenStreetMap inner rings); most are partly built over with lower blocks. */
const COURTS: XZ[][] = [
  [[-9.8, -55.9], [-39.8, -55.9], [-39.7, -22.2], [-9.7, -22.2]],
  [[-24.3, -235.3], [-24.1, -233.8], [-15.8, -234.1], [-15.9, -252.5], [-17.5, -256.7], [-15.6, -262.2], [-17.9, -265.7], [-15.5, -270.8], [-40.3, -270.7], [-39.9, -234.1]],
  [[-32.4, -189.4], [-19.2, -189.1], [-19.4, -223.2], [-32.1, -223.1]],
  [[-32.2, -103.3], [-31.8, -66.6], [-20.5, -66.5], [-20.6, -82.3], [-23.0, -83.4], [-22.9, -86.1], [-20.4, -87.1], [-20.6, -103.2]],
  [[3.5, -190.1], [14.8, -190.4], [14.9, -216.6], [3.2, -216.6]],
  [[0.0, -233.5], [15.0, -233.5], [15.0, -251.8], [0.0, -251.4]],
  [[-29.6, -118.2], [-18.7, -118.4], [-19.0, -135.6], [-29.9, -135.8]],
  [[-29.5, -157.1], [-19.0, -157.3], [-18.8, -173.8], [-29.4, -174.0]],
];

type Parts = Partial<Record<Mat, Soup>>;

function mats(parts: Parts): Map<string, Soup> {
  return new Map(Object.entries(parts).filter((e): e is [string, Soup] => e[1] !== undefined));
}

function put(parts: Parts, mat: Mat, s: Soup): void {
  const cur = parts[mat];
  if (cur) cur.append(s);
  else parts[mat] = s;
}

/** The four faces of a square tower: frames whose local +Z points out of each face. */
function faces(cx: number, cz: number): Frame[] {
  return [0, 90, 180, 270].map((b) => new Frame(cx, cz, b));
}

/** A dark pointed-arch window (or opening) on a face: a flat panel at local z, facing +Z. */
function lancet(f: Frame, x: number, y0: number, y1: number, w: number, z: number): Soup {
  const half = w / 2;
  const spring = y1 - half * 1.2;
  const pts: XZ[] = [
    [x - half, y0],
    [x + half, y0],
    [x + half, spring],
    [x + half * 0.5, spring + half * 0.85],
    [x, y1],
    [x - half * 0.5, spring + half * 0.85],
    [x - half, spring],
  ];
  return f.place(slabXY(pts, z - 0.1, z + 0.06));
}

function elizabethTower(shapes: CollisionShape[]): { plinth: Parts; shaft: Parts; clock: Parts; dials: Parts; top: Parts } {
  const plinth: Parts = {};
  const shaft: Parts = {};
  const clock: Parts = {};
  const dials: Parts = {};
  const top: Parts = {};
  const h = ET_HALF;
  // Plinth and shaft, with corner buttresses and a pair of vertical ribs on each face.
  put(plinth, 'stone', box([-h - 0.4, -5, -h - 0.4], [h + 0.4, 3, h + 0.4]));
  put(shaft, 'stone', box([-h + 0.5, 3, -h + 0.5], [h - 0.5, 50, h - 0.5]));
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const x0 = sx > 0 ? h - 1.6 : -h;
      const z0 = sz > 0 ? h - 1.6 : -h;
      put(shaft, 'stoneLight', box([x0, 3, z0], [x0 + 1.6, 50.5, z0 + 1.6]));
    }
  }
  for (const f of faces(0, 0)) {
    for (const u of [-2.2, 2.2]) put(shaft, 'stoneLight', f.place(box([u - 0.3, 3, h - 0.6], [u + 0.3, 49.5, h - 0.25])));
    // Narrow windows in three columns, a row every 6.5 m.
    for (let y = 8; y < 46; y += 6.5) {
      for (const u of [-3.4, 0, 3.4]) put(shaft, 'shadow', lancet(f, u, y, y + 4.6, 1.1, h - 0.5));
    }
  }
  // Clock stage: slightly wider, the gilded square surround, the dial, the hands.
  put(clock, 'stone', box([-h - 0.3, 50, -h - 0.3], [h + 0.3, 61, h + 0.3]));
  for (const f of faces(0, 0)) {
    const z = h + 0.3;
    put(clock, 'gold', f.place(box([-4.4, DIAL_Y - 4.4, z - 0.1], [4.4, DIAL_Y + 4.4, z + 0.12])));
    put(dials, 'dial', f.place(tube([0, DIAL_Y, z], [0, DIAL_Y, z + 0.3], DIAL_R, DIAL_R, { segments: 32, capStart: false, capEnd: true })));
    // Hands at ten past ten: hour hand toward 10, minute hand toward 2.
    // Seen from outside (looking along local -Z) local +X is on the viewer's right.
    const hand = (deg: number, len: number, w: number): Soup => {
      const t = (deg * Math.PI) / 180;
      const tip: V3 = [Math.sin(t) * len, DIAL_Y + Math.cos(t) * len, z + 0.4];
      const a: V3 = [Math.cos(t) * w, DIAL_Y - Math.sin(t) * w, z + 0.4];
      const b: V3 = [-Math.cos(t) * w, DIAL_Y + Math.sin(t) * w, z + 0.4];
      return f.place(new Soup().tri(a, b, tip).orientToward([0, 0, 1]));
    };
    put(dials, 'black', hand(-60, 2.3, 0.22));
    put(dials, 'black', hand(60, 3.2, 0.16));
    // Gable over each dial and the band of tracery under it.
    put(clock, 'stoneLight', f.place(slabXY([[-4.6, 61], [4.6, 61], [0, 65.6]], z - 0.9, z - 0.1)));
  }
  put(clock, 'stoneLight', box([-h - 0.6, 61, -h - 0.6], [h + 0.6, 61.9, h + 0.6]));
  // Belfry with its tall openings, corner pinnacles.
  put(top, 'stone', box([-5.6, 61.9, -5.6], [5.6, 72, 5.6]));
  for (const f of faces(0, 0)) {
    for (const u of [-3, 0, 3]) put(top, 'glass', lancet(f, u, 63.2, 70.8, 1.9, 5.6));
  }
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      put(top, 'stoneLight', prism(sx * 5.8, sz * 5.8, 1.0, 61.9, 73, 4, 45));
      put(top, 'gold', spire(sx * 5.8, sz * 5.8, 1.0, 73, 76.5, 4, 45));
    }
  }
  put(top, 'stoneLight', box([-6.1, 72, -6.1], [6.1, 72.8, 6.1]));
  // The cast-iron roof: a steep pyramid with a gablet on each face, the Ayrton Light lantern,
  // the spire and the finial.
  put(top, 'iron', extrude(regularPolygon(0, 0, 5.8 * Math.SQRT2, 4, 45), 72.8, 84, [], 2.1 / 5.8, [0, 0]));
  for (const f of faces(0, 0)) {
    put(top, 'iron', f.place(slabXY([[-1.6, 74.2], [1.6, 74.2], [1.6, 77.4], [0, 79.6], [-1.6, 77.4]], 3.2, 5.4)));
    put(top, 'gold', f.place(box([-0.9, 75, 5.4], [0.9, 77.6, 5.5])));
  }
  put(top, 'gold', box([-2.3, 84, -2.3], [2.3, 84.6, 2.3]));
  put(top, 'glass', box([-1.8, 84.6, -1.8], [1.8, 87.4, 1.8]));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) put(top, 'gold', box([sx * 1.95 - 0.2, 84.6, sz * 1.95 - 0.2], [sx * 1.95 + 0.2, 87.4, sz * 1.95 + 0.2]));
  put(top, 'gold', box([-2.2, 87.4, -2.2], [2.2, 87.9, 2.2]));
  put(top, 'iron', extrude(regularPolygon(0, 0, 2.0, 8, 22.5), 87.9, 95.1, [], 0, [0, 0]));
  put(top, 'gold', tube([0, 95.1, 0], [0, 95.7, 0], 0.32, 0.32, { segments: 8, capStart: true, capEnd: true }));
  put(top, 'gold', box([-0.07, 95.7, -0.07], [0.07, ET_TOP, 0.07]));
  put(top, 'gold', box([-0.3, 96.0, -0.07], [0.3, 96.12, 0.07]));

  shapes.push(boxShape([-h - 0.4, -5, -h - 0.4], [h + 0.4, 61.9, h + 0.4]));
  shapes.push(boxShape([-6.1, 61.9, -6.1], [6.1, 72.8, 6.1]));
  shapes.push({ kind: 'prism', outline: [[-5.8, -5.8], [5.8, -5.8], [5.8, 5.8], [-5.8, 5.8]], bottom: 72.8, top: 84, topScale: 2.1 / 5.8, taperCentre: [0, 0] });
  shapes.push(boxShape([-2.3, 84, -2.3], [2.3, 87.9, 2.3]));
  shapes.push({ kind: 'frustum', base: [0, 87.9, 0], height: ET_TOP - 87.9, radiusBottom: 2.0, radiusTop: 0.2 });
  return { plinth, shaft, clock, dials, top };
}

function victoriaTower(shapes: CollisionShape[]): { body: Parts; flag: Parts } {
  const body: Parts = {};
  const { x, z, hx, hz } = VT;
  put(body, 'stone', box([x - hx, -5, z - hz], [x + hx, 88, z + hz]));
  // Octagonal corner turrets rising to pinnacles, buttress ribs on the faces.
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      put(body, 'stoneLight', prism(x + sx * (hx - 0.6), z + sz * (hz - 0.6), 2.3, -5, 92.5, 8, 22.5));
      put(body, 'stoneLight', spire(x + sx * (hx - 0.6), z + sz * (hz - 0.6), 2.3, 92.5, VT_TOP, 8, 22.5));
    }
  }
  const fs = [new Frame(x, z, 0), new Frame(x, z, 90), new Frame(x, z, 180), new Frame(x, z, 270)];
  fs.forEach((f, i) => {
    const half = i % 2 === 0 ? hz : hx; // distance from the centre to this face
    const width = i % 2 === 0 ? hx : hz; // half-width of the face
    for (const u of [-width / 3, width / 3]) put(body, 'stoneLight', f.place(box([u - 0.55, 3, half - 0.1], [u + 0.55, 89, half + 0.5])));
    // Three tiers of tall windows, the uppermost the tallest.
    for (const [y0, y1] of [
      [16, 27],
      [36, 50],
      [60, 82],
    ] as const) {
      for (const u of [-width * 0.66, 0, width * 0.66]) put(body, 'glass', lancet(f, u, y0, y1, 2.3, half));
    }
    // The Sovereign's Entrance: a great arch on the south and west faces.
    if (i === 2 || i === 3) put(body, 'glass', lancet(f, 0, 0, 15, 8, half));
    // Parapet with a little tracery band.
    put(body, 'stoneLight', f.place(box([-width, 88, half - 0.2], [width, 90.5, half + 0.4])));
  });
  put(body, 'roof', hippedRoof(x - hx + 0.4, x + hx - 0.4, z - hz + 0.4, z + hz - 0.4, 88, VT_ROOF));
  const flag: Parts = {};
  put(flag, 'stoneLight', tube([x, VT_ROOF - 0.5, z], [x, VT_ROOF + FLAGSTAFF, z], 0.4, 0.18, { segments: 8, capStart: true, capEnd: true }));
  shapes.push(boxShape([x - hx - 1.7, -5, z - hz - 1.7], [x + hx + 1.7, 92.5, z + hz + 1.7]));
  shapes.push(boxShape([x - hx, 92.5, z - hz], [x + hx, VT_TOP, z + hz]));
  shapes.push({ kind: 'cylinder', base: [x, VT_TOP, z], radius: 0.5, height: VT_ROOF + FLAGSTAFF - VT_TOP });
  return { body, flag };
}

function centralTower(shapes: CollisionShape[]): Parts {
  const p: Parts = {};
  const { x, z } = CT;
  put(p, 'stone', prism(x, z, 7.4, BODY - 2, 62, 8, 22.5));
  // Tall windows on the eight faces of the lantern.
  for (let i = 0; i < 8; i++) {
    const f = new Frame(x, z, i * 45);
    put(p, 'glass', lancet(f, 0, 40, 57, 2.0, 7.4 * Math.cos(Math.PI / 8)));
  }
  put(p, 'stoneLight', prism(x, z, 6.9, 62, 63.5, 8, 22.5));
  put(p, 'stoneLight', extrude(regularPolygon(x, z, 6.2, 8, 22.5), 63.5, CT_TOP - 1.2, [], 0.05, [x, z]));
  put(p, 'gold', spire(x, z, 0.4, CT_TOP - 1.2, CT_TOP, 8, 22.5));
  for (const [px, pz] of regularPolygon(x, z, 6.6, 8, 22.5)) put(p, 'stoneLight', spire(px, pz, 0.7, 63.5, 69, 4, 45));
  shapes.push({ kind: 'prism', outline: regularPolygon(x, z, 7.4, 8, 22.5), bottom: BODY - 2, top: 63.5 });
  shapes.push({ kind: 'frustum', base: [x, 63.5, z], height: CT_TOP - 63.5, radiusBottom: 6.6, radiusTop: 0.3 });
  return p;
}

function westminsterHall(shapes: CollisionShape[]): Parts {
  const p: Parts = {};
  const { x0, x1, z0, z1 } = HALL;
  const eaves = 13.5;
  put(p, 'stone', box([x0, -5, z0], [x1, eaves, z1]));
  put(p, 'lead', gableRoof(x0 + 0.4, x1 - 0.4, z0 + 0.4, z1 - 6, eaves, 28.5, 'z', 0.6));
  const d = dressFacade(
    [
      [x0, z0],
      [x0, z1 - 6],
      [x1, z1 - 6],
      [x1, z0],
    ],
    { top: eaves, base: -5, bay: 5.6, buttressWidth: 1.4, buttressDepth: 1.0, pinnacle: 2.5, windows: [[7, 12]], windowFrac: 0.35, minEdge: 20 },
  );
  put(p, 'stoneLight', d.stone);
  put(p, 'glass', d.glass);
  // The north front: two towers flanking the great window, a gabled screen between them.
  for (const [ax, bx] of [
    [x0, x0 + 6],
    [x1 - 6, x1],
  ]) {
    put(p, 'stone', box([ax, -5, z1 - 6.5], [bx, 25, z1]));
    put(p, 'roof', spire((ax + bx) / 2, z1 - 3.25, 3.6, 25, 30.5, 4, 45));
  }
  const north = new Frame((x0 + x1) / 2, z1, 0);
  put(p, 'stone', north.place(slabXY([[-(x1 - x0) / 2 + 6, -5], [(x1 - x0) / 2 - 6, -5], [(x1 - x0) / 2 - 6, 20], [0, 28.5], [-(x1 - x0) / 2 + 6, 20]], -6.5, 0)));
  put(p, 'glass', lancet(north, 0, 8, 24, 10, 0));
  put(p, 'glass', lancet(north, 0, 0, 6, 4, 0));
  shapes.push(boxShape([x0, -5, z0], [x1, eaves, z1]));
  shapes.push(boxShape([x0 + 4, eaves, z0], [x1 - 4, 22, z1]));
  shapes.push(boxShape([x0, eaves, z1 - 6.5], [x1, 27, z1]));
  return p;
}

/** The body of the palace, its courtyards, the long roofs and the Gothic dressing of its walls. */
function palaceBody(shapes: CollisionShape[]): Parts {
  const p: Parts = {};
  // Between the end pavilions the river range stands on the outline's river edge: keep the
  // body just behind its wall line.
  const outline = OUTLINE.map(([x, z]): XZ => (z < RIVER_N && z > RIVER_S && x < RIVER_X + 0.5 ? [RIVER_X + 0.5, z] : [x, z]));
  const body = splitUp(extrude(outline, -5, BODY, COURTS));
  put(p, 'stone', body.side);
  put(p, 'roof', body.up);
  // The courtyards are partly built over with lower blocks: show them as a lower roof level.
  for (const c of COURTS) {
    const infill = splitUp(extrude(c, -5, 11));
    put(p, 'stone', infill.side);
    put(p, 'roof', infill.up);
  }
  // Pitched roofs of the main ranges: the spine from the Victoria Tower to the Commons, the
  // cross range through the Central Lobby, the river range behind the front.
  put(p, 'roof', gableRoof(-15, -1, -268, -58, BODY, BODY + 7, 'z'));
  put(p, 'roof', gableRoof(-9.5, 4.5, -57, -14, BODY, BODY + 6, 'z'));
  put(p, 'roof', gableRoof(-54, 6, -150.5, -141, BODY, BODY + 6, 'x'));
  put(p, 'roof', gableRoof(-42, -33, -232, -60, BODY, BODY + 5, 'z'));
  // Gothic dressing of the outer walls (the river front is dressed separately).
  const d = dressFacade(outline, {
    top: BODY,
    base: -5,
    bay: 5,
    buttressWidth: 0.8,
    buttressDepth: 0.5,
    pinnacle: 2.2,
    windows: [[4, 7.5], [10, 13.5], [16, 19.5]],
    minEdge: 7,
    edges: (a, b) => (a[0] + b[0]) / 2 > -41.5,
  });
  put(p, 'stoneLight', d.stone);
  put(p, 'glass', d.glass);
  shapes.push(boxShape([-55, -5, -250], [4.5, BODY + 4, -13]));
  shapes.push(boxShape([-55, -5, -280], [11.5, BODY + 4, -250]));
  shapes.push(boxShape([4.5, -5, -258], [31, BODY + 3, -152]));
  shapes.push(boxShape([4.5, -5, -152], [17, BODY + 3, -58]));
  shapes.push(boxShape([-5.5, -5, -13], [4.8, BODY, -6.6]));
  return p;
}

/** The river front: the long range with its regular bays, the projecting end pavilions, the towers between. */
function riverFront(shapes: CollisionShape[]): Parts {
  const p: Parts = {};
  const top = 24;
  put(p, 'stone', box([RIVER_X, -5, RIVER_S], [RIVER_X + 13, top, RIVER_N]));
  put(p, 'roof', gableRoof(RIVER_X + 0.8, RIVER_X + 12.5, RIVER_S, RIVER_N, top, top + 6.5, 'z'));
  const d = dressFacade(
    [
      [RIVER_X, RIVER_N],
      [RIVER_X, RIVER_S],
    ],
    { top, base: -5, bay: 4.6, buttressWidth: 0.9, buttressDepth: 0.55, pinnacle: 2.6, windows: [[3.5, 7], [9, 13], [15, 19.5]], closed: false },
  );
  put(p, 'stoneLight', d.stone);
  put(p, 'glass', d.glass);
  // End pavilions (Speaker's House to the north, the Lord Chancellor's residence to the south),
  // each with towers on its river corners.
  for (const [za, zb] of [
    [RIVER_N, -12.6],
    [-279.9, RIVER_S],
  ]) {
    const ptop = 27;
    put(p, 'stone', box([PAVILION_X, -5, za], [RIVER_X + 13, ptop, zb]));
    put(p, 'roof', hippedRoof(PAVILION_X + 0.6, RIVER_X + 12.4, za + 0.6, zb - 0.6, ptop, ptop + 7));
    const pd = dressFacade(
      [
        [PAVILION_X, zb],
        [PAVILION_X, za],
        [RIVER_X + 13, za],
        [RIVER_X + 13, zb],
      ],
      { top: ptop, base: -5, bay: 4.4, buttressWidth: 0.9, buttressDepth: 0.55, pinnacle: 2.4, windows: [[3.5, 7], [9, 13], [15, 19.5], [21.5, 25]], minEdge: 8 },
    );
    put(p, 'stoneLight', pd.stone);
    put(p, 'glass', pd.glass);
    for (const tz of [za + 3, zb - 3]) {
      put(p, 'stone', box([PAVILION_X - 0.5, -5, tz - 3], [PAVILION_X + 5.5, 31.5, tz + 3]));
      put(p, 'roof', spire(PAVILION_X + 2.5, tz, 4.3, 31.5, 37, 4, 45));
    }
    shapes.push(boxShape([PAVILION_X - 0.5, -5, za], [RIVER_X + 13, ptop + 4, zb]));
    shapes.push(boxShape([PAVILION_X - 0.5, ptop + 4, za], [PAVILION_X + 5.5, 37, za + 6]));
    shapes.push(boxShape([PAVILION_X - 0.5, ptop + 4, zb - 6], [PAVILION_X + 5.5, 37, zb]));
  }
  // The two towers that mark the middle of the front.
  for (const tz of [-114.2, -183]) {
    put(p, 'stone', box([RIVER_X - 1.6, -5, tz - 3.2], [RIVER_X + 5, 31, tz + 3.2]));
    put(p, 'roof', spire(RIVER_X + 1.7, tz, 4.6, 31, 36.5, 4, 45));
    shapes.push(boxShape([RIVER_X - 1.6, -5, tz - 3.2], [RIVER_X + 5, 36.5, tz + 3.2]));
  }
  shapes.push(boxShape([RIVER_X - 0.6, -5, RIVER_S], [RIVER_X + 13, top + 3.5, RIVER_N]));
  return p;
}

function generate(): { model: Model; shapes: CollisionShape[] } {
  const model = new Model('big-ben-westminster', PALETTE);
  const shapes: CollisionShape[] = [];
  const et = elizabethTower(shapes);
  const etNode = model.node('elizabeth-tower', [0, 0, 0]);
  model.add(etNode, mats(et.plinth), 30);
  model.add(model.node('elizabeth-shaft', [0, 25, 0], etNode), mats(et.shaft), 30);
  const stage = model.node('clock-stage', [0, DIAL_Y, 0], etNode);
  model.add(stage, mats(et.clock), 30);
  model.add(model.node('clock-dials', [0, DIAL_Y, 0], stage), mats(et.dials), 30);
  model.add(model.node('elizabeth-spire', [0, 72, 0], etNode), mats(et.top), 30);
  const vt = victoriaTower(shapes);
  model.add(model.node('victoria-tower', [VT.x, 0, VT.z]), mats(vt.body), 30);
  model.add(model.node('victoria-flagstaff', [VT.x, VT_ROOF, VT.z]), mats(vt.flag), 60);
  model.add(model.node('central-tower', [CT.x, BODY, CT.z]), mats(centralTower(shapes)), 30);
  model.add(model.node('palace', [-10, 0, -140]), mats(palaceBody(shapes)), 30);
  model.add(model.node('river-front', [RIVER_X, 0, -146]), mats(riverFront(shapes)), 30);
  model.add(model.node('westminster-hall', [(HALL.x0 + HALL.x1) / 2, 0, (HALL.z0 + HALL.z1) / 2]), mats(westminsterHall(shapes)), 30);
  return { model, shapes };
}

let generated: { model: Model; shapes: CollisionShape[] } | null = null;
function once(): { model: Model; shapes: CollisionShape[] } {
  generated ??= generate();
  return generated;
}

const dimensions: PublishedDimension[] = [
  { what: 'Elizabeth Tower, height to the finial (316 ft)', valueM: 96.3, toleranceM: 0.5, measure: { kind: 'max', axis: 'y', node: 'elizabeth-tower' }, source: WIKI_BB },
  { what: 'Elizabeth Tower shaft, side of the square (40 ft)', valueM: 12.2, toleranceM: 0.5, measure: { kind: 'extent', axis: 'x', node: 'elizabeth-shaft' }, source: WIKI_BB },
  { what: 'clock dial diameter (22.5 ft)', valueM: 6.9, toleranceM: 0.1, measure: { kind: 'extent', axis: 'y', node: 'clock-dials' }, source: WIKI_BB },
  {
    what: 'lowest point of the dials: centre 180 ft (54.9 m) above the ground minus the 3.45 m radius',
    valueM: DIAL_Y - DIAL_R,
    toleranceM: 0.2,
    measure: { kind: 'min', axis: 'y', node: 'clock-dials' },
    source: WIKI_BB,
  },
  { what: 'Victoria Tower height (323 ft)', valueM: 98.5, toleranceM: 0.5, measure: { kind: 'max', axis: 'y', node: 'victoria-tower' }, source: WIKI_PALACE },
  { what: 'Victoria Tower flagstaff', valueM: 22, toleranceM: 0.6, measure: { kind: 'extent', axis: 'y', node: 'victoria-flagstaff' }, source: WIKI_PALACE },
  { what: 'Central Tower height (299 ft)', valueM: 91, toleranceM: 0.5, measure: { kind: 'max', axis: 'y', node: 'central-tower' }, source: WIKI_PALACE },
  { what: 'river front, end pavilion to end pavilion (OpenStreetMap outline)', valueM: 267.3, toleranceM: 1.5, measure: { kind: 'extent', axis: 'z', node: 'river-front' }, source: OSM },
];

const definition: LandmarkDefinition = {
  id: 'big-ben-westminster',
  anchor: { latDeg: 51.5007004, lonDeg: -0.1245753 },
  anchorNote:
    'Centre of the Elizabeth Tower from its OpenStreetMap building parts (1.7 m from the list coordinate, which is on the tower). ' +
    'The palace extends 280 m south of it along the river.',
  headingDeg: 7.1,
  headingNote:
    'Bearing of the river front of the palace (OpenStreetMap outline, 267 m from the Lord Chancellor\'s to the Speaker\'s pavilion); ' +
    '+Z points north along the river, +X west.',
  build: () => once().model,
  get collision() {
    return once().shapes;
  },
  exclusion: [
    {
      kind: 'polygon',
      points: [
        [-68, -282],
        [33, -282],
        [37.5, -212],
        [37.5, -150],
        [58, -140],
        [58, -62],
        [29, -57],
        [7.5, -56],
        [7.5, 7.5],
        [-7.5, 7.5],
        [-7.5, -11],
        [-68, -11],
      ],
    },
  ],
  placement: {
    // Street level around the tower, in New Palace Yard and Old Palace Yard (2.7-5.7 m above
    // sea level); the river terrace reads lower and is covered by the foundations.
    samples: [
      [10, 10],
      [-10, 10],
      [20, -30],
      [40, -100],
      [40, -180],
      [40, -230],
      [25, -290],
    ],
    rule: 'median',
    baseY: 0,
    parts: [],
  },
  sources: [
    { label: 'Big Ben / Elizabeth Tower (Wikipedia): 96 m (316 ft), 12 m square, dials 6.9 m at 54.9 m', url: WIKI_BB },
    { label: 'UK Parliament: Big Ben and the Elizabeth Tower', url: PARLIAMENT },
    { label: 'Palace of Westminster (Wikipedia): Victoria Tower 98.5 m and 22 m flagstaff, Central Tower 91 m, plan', url: WIKI_PALACE },
    { label: 'OpenStreetMap (via OpenFreeMap tiles): outline, courtyards, tower and hall footprints, orientation', url: OSM },
  ],
  dimensions,
};

export default definition;
