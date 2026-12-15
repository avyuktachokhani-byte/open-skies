/**
 * Empire State Building, Fifth Avenue and 34th Street, Manhattan (1931). Art Deco skyscraper in
 * Indiana limestone with vertical stainless-steel mullions: a five-storey base filling the lot,
 * the setbacks at the 21st, 25th, 30th, 72nd, 81st and 85th floors, the 86th-floor observatory
 * (320 m), the mooring mast with the 102nd-floor observatory (roof 381 m) and the antenna to
 * 443.2 m. Only the ESB itself: the rest of Manhattan comes from OpenStreetMap.
 *
 * Model frame: +Z points along 34th Street toward Fifth Avenue (east-south-east, the main
 * entrance), +X uptown toward 34th Street. Origin on the ground under the mast. Every setback
 * block is symmetric about the tower axis except the base, which fills the lot.
 */
import { Model } from '../../lib/model';
import { box, cylinder, extrude, tube } from '../../lib/primitives';
import { Soup } from '../../lib/soup';
import { boxShape } from '../parts';
import type { CollisionShape, LandmarkDefinition, PublishedDimension } from '../types';

const PALETTE = {
  /** Indiana limestone, the building's "blonde" colour. */
  limestone: { color: '#d3c9b6', metallic: 0, roughness: 0.82 },
  /** Window columns: glass between nickel-chrome steel mullions and aluminium spandrels. */
  windows: { color: '#7c8691', metallic: 0.6, roughness: 0.35 },
  /** Black granite of the ground-floor storefronts. */
  granite: { color: '#26272a', metallic: 0.1, roughness: 0.5 },
  /** Mast, crown fins and antenna: aluminium and stainless steel. */
  metal: { color: '#c7cbcf', metallic: 0.7, roughness: 0.35 },
  mastGlass: { color: '#3c4a57', metallic: 0.5, roughness: 0.2 },
};

const WIKI = 'https://en.wikipedia.org/wiki/Empire_State_Building';
const ESB = 'https://www.esbnyc.com/about/facts-figures';
const OSM = 'https://www.openstreetmap.org/way/346338542';

const BASE_TOP = 18;
const DECK_86 = 320;
const TOP_FLOOR = 373.1;
const ROOF = 381.0;
const TIP = 443.2;

/** Lot (base) from OpenStreetMap (59.5 x 129.7 m), trimmed to the published 187 x 424 ft. */
const LOT = { x0: -25.65, x1: 31.35, z0: -64.95, z1: 64.25 };

type Outline = [number, number][];

/** Rectangle with optional chamfered corners, centred on the tower axis. */
function rect(hx: number, hz: number, chamfer = 0): Outline {
  if (chamfer <= 0) {
    return [
      [-hx, -hz],
      [hx, -hz],
      [hx, hz],
      [-hx, hz],
    ];
  }
  const c = chamfer;
  return [
    [-hx + c, -hz],
    [hx - c, -hz],
    [hx, -hz + c],
    [hx, hz - c],
    [hx - c, hz],
    [-hx + c, hz],
    [-hx, hz - c],
    [-hx, -hz + c],
  ];
}

/** Outline symmetric in x and z from the outline of one quadrant (x >= 0, z >= 0), listed from (x, 0) toward (0, z). */
function mirrored(quadrant: Outline): Outline {
  const q1 = quadrant;
  const q2 = [...quadrant].reverse().map(([x, z]): [number, number] => [-x, z]);
  const q3 = quadrant.map(([x, z]): [number, number] => [-x, -z]);
  const q4 = [...quadrant].reverse().map(([x, z]): [number, number] => [x, -z]);
  const all = [...q1, ...q2, ...q3, ...q4];
  // Drop the duplicated points on the axes.
  return all.filter((p, i) => {
    const q = all[(i + 1) % all.length];
    return Math.abs(p[0] - q[0]) > 1e-6 || Math.abs(p[1] - q[1]) > 1e-6;
  });
}

interface Block {
  name: string;
  y0: number;
  y1: number;
  outline: Outline;
  /** Convex pieces for collision, as [x0, x1, z0, z1]. */
  pieces: [number, number, number, number][];
}

/** Setback blocks from the OpenStreetMap building parts (symmetrised to the tower axis). */
const BLOCKS: Block[] = [
  {
    // 6th to 21st floor: 60 ft set back from Fifth Avenue and the west end, with corner wings.
    name: 'b21',
    y0: BASE_TOP,
    y1: 75,
    outline: mirrored([
      [20.6, 0],
      [20.6, 14.2],
      [25.1, 14.2],
      [25.1, 35.6],
      [20.6, 35.6],
      [20.6, 47.0],
      [0, 47.0],
    ]),
    pieces: [
      [-20.6, 20.6, -47, 47],
      [20.6, 25.1, 14.2, 35.6],
      [20.6, 25.1, -35.6, -14.2],
      [-25.1, -20.6, 14.2, 35.6],
      [-25.1, -20.6, -35.6, -14.2],
    ],
  },
  {
    name: 'b25',
    y0: 75,
    y1: 90,
    outline: mirrored([
      [20.6, 0],
      [20.6, 14.2],
      [25.1, 14.2],
      [25.1, 35.6],
      [7.5, 35.6],
      [7.5, 34.0],
      [0, 34.0],
    ]),
    pieces: [
      [-20.6, 20.6, -34, 34],
      [7.5, 25.1, 14.2, 35.6],
      [7.5, 25.1, -35.6, -14.2],
      [-25.1, -7.5, 14.2, 35.6],
      [-25.1, -7.5, -35.6, -14.2],
    ],
  },
  {
    name: 'b30',
    y0: 90,
    y1: 115,
    outline: mirrored([
      [20.7, 0],
      [20.7, 28.0],
      [14.3, 28.0],
      [14.3, 34.0],
      [0, 34.0],
    ]),
    pieces: [
      [-20.7, 20.7, -28, 28],
      [-14.3, 14.3, 28, 34],
      [-14.3, 14.3, -34, -28],
    ],
  },
  {
    // The shaft to the 72nd floor, with the deep recesses in the middle of the long faces.
    name: 'b72',
    y0: 115,
    y1: 255,
    outline: mirrored([
      [14.4, 0],
      [14.4, 9.1],
      [20.7, 9.1],
      [20.7, 28.0],
      [0, 28.0],
    ]),
    pieces: [
      [-14.4, 14.4, -28, 28],
      [14.4, 20.7, 9.1, 28],
      [14.4, 20.7, -28, -9.1],
      [-20.7, -14.4, 9.1, 28],
      [-20.7, -14.4, -28, -9.1],
    ],
  },
  {
    name: 'b81',
    y0: 255,
    y1: 290,
    outline: mirrored([
      [14.3, 0],
      [14.3, 11.2],
      [18.8, 11.2],
      [18.8, 26.0],
      [0, 26.0],
    ]),
    pieces: [
      [-14.3, 14.3, -26, 26],
      [14.3, 18.8, 11.2, 26],
      [14.3, 18.8, -26, -11.2],
      [-18.8, -14.3, 11.2, 26],
      [-18.8, -14.3, -26, -11.2],
    ],
  },
  { name: 'b85', y0: 290, y1: 310, outline: rect(14.5, 22.8, 2.2), pieces: [[-14.5, 14.5, -22.8, 22.8]] },
];

function windowStrips(outline: Outline, y0: number, y1: number, pitch = 3.0, width = 1.05): Soup {
  const s = new Soup();
  // Outline winding: make the strips face away from the block's centre.
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i];
    const b = outline[(i + 1) % outline.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 3.5) continue;
    const tx = (b[0] - a[0]) / len;
    const tz = (b[1] - a[1]) / len;
    let nx = tz;
    let nz = -tx;
    const mx = (a[0] + b[0]) / 2;
    const mz = (a[1] + b[1]) / 2;
    // Outward: test a point just off the edge against the outline.
    if (insidePolygon(outline, mx + nx * 0.5, mz + nz * 0.5)) {
      nx = -nx;
      nz = -nz;
    }
    const count = Math.max(1, Math.floor((len - 1.2) / pitch));
    const margin = (len - count * pitch) / 2;
    for (let k = 0; k < count; k++) {
      const c = margin + (k + 0.5) * pitch;
      const px = a[0] + tx * c + nx * 0.06;
      const pz = a[1] + tz * c + nz * 0.06;
      const hw = width / 2;
      const p0: [number, number, number] = [px - tx * hw, y0, pz - tz * hw];
      const p1: [number, number, number] = [px + tx * hw, y0, pz + tz * hw];
      const quad = new Soup().quad(p0, p1, [p1[0], y1, p1[2]], [p0[0], y1, p0[2]]);
      s.append(quad.orientToward([nx, 0, nz]));
    }
  }
  return s;
}

function insidePolygon(poly: Outline, x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

function base(shapes: CollisionShape[]): { limestone: Soup; granite: Soup; windows: Soup } {
  const { x0, x1, z0, z1 } = LOT;
  const lot: Outline = [
    [x0, z0],
    [x1, z0],
    [x1, z1],
    [x0, z1],
  ];
  const limestone = extrude(lot, 5.5, BASE_TOP);
  const granite = extrude(lot, -5, 5.5);
  // Cornice band over the storefronts.
  limestone.append(extrude(lot.map(([x, z]): [number, number] => [x + Math.sign(x - 2.85) * 0.15, z + Math.sign(z) * 0.15]), 5.5, 6.3));
  // Parapet around the roof terrace of the base.
  const inset: Outline = [
    [x0 + 0.5, z0 + 0.5],
    [x1 - 0.5, z0 + 0.5],
    [x1 - 0.5, z1 - 0.5],
    [x0 + 0.5, z1 - 0.5],
  ];
  limestone.append(extrude(lot, BASE_TOP, BASE_TOP + 1.2, [inset]));
  const windows = windowStrips(lot, 7, BASE_TOP - 1.2, 3.0, 1.3);
  // Storefront glazing and the Fifth Avenue entrance (two storeys, under its stainless canopy).
  windows.append(windowStrips(lot, 0.8, 4.6, 6.0, 4.2));
  shapes.push(boxShape([x0, -5, z0], [x1, BASE_TOP + 1.2, z1]));
  return { limestone, granite, windows };
}

function tower(shapes: CollisionShape[]): { limestone: Soup; windows: Soup } {
  const limestone = new Soup();
  const windows = new Soup();
  for (const b of BLOCKS) {
    limestone.append(extrude(b.outline, b.y0, b.y1));
    windows.append(windowStrips(b.outline, b.y0 + 1.5, b.y1 - 2.2));
    for (const [x0, x1, z0, z1] of b.pieces) shapes.push(boxShape([x0, b.y0, z0], [x1, b.y1, z1]));
  }
  return { limestone, windows };
}

/** 86th floor: the observatory block and its terrace parapet, up to the terrace at 320 m. */
function deck86(shapes: CollisionShape[]): { limestone: Soup; windows: Soup } {
  const limestone = new Soup();
  const windows = new Soup();
  const o86 = rect(13.5, 21.7, 1.6);
  limestone.append(extrude(o86, 310, DECK_86 - 1.2));
  windows.append(windowStrips(o86, 311.2, DECK_86 - 2.4, 2.6, 1.6));
  limestone.append(extrude(o86, DECK_86 - 1.2, DECK_86, [rect(12.6, 20.8, 1.4)]));
  limestone.append(extrude(rect(12.7, 20.9, 1.4), DECK_86 - 1.3, DECK_86 - 1.1));
  shapes.push(boxShape([-13.5, 310, -21.7], [13.5, DECK_86 + 2.6, 21.7]));
  return { limestone, windows };
}

/** The observatory's safety fence and the enclosure of the 86th floor up to the base of the mast. */
function crown(shapes: CollisionShape[]): { limestone: Soup; windows: Soup; metal: Soup } {
  const limestone = new Soup();
  const windows = new Soup();
  const metal = new Soup();
  metal.append(extrude(rect(13.5, 21.7, 1.6), DECK_86, DECK_86 + 2.6, [rect(13.35, 21.55, 1.55)]));
  const c1 = rect(10.5, 18.8, 1.5);
  limestone.append(extrude(c1, DECK_86 - 1.2, 330));
  windows.append(windowStrips(c1, DECK_86 + 0.6, 328.5, 2.6, 1.5));
  shapes.push(boxShape([-10.5, DECK_86, -18.8], [10.5, 330, 18.8]));
  return { limestone, windows, metal };
}

/** The mooring mast: buttress wings, the fluted shaft, the 102nd-floor drum and the cap; then the antenna. */
function mast(shapes: CollisionShape[]): { metal: Soup; glass: Soup; limestone: Soup } {
  const metal = new Soup();
  const glass = new Soup();
  const limestone = new Soup();
  // Octagonal shaft (OpenStreetMap: 13.4 m across at its base).
  const shaftTop = 362;
  metal.append(tube([0, 329, 0], [0, shaftTop, 0], 6.9, 5.6, { segments: 8 }).rotate([0, 1, 0], Math.PI / 8));
  // Vertical fins at the eight corners (the shaft's fluting) and four tall buttress wings.
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4 + Math.PI / 8;
    const r0 = 6.9 * Math.cos(Math.PI / 8);
    const r1 = 5.6 * Math.cos(Math.PI / 8);
    const p0: [number, number, number] = [Math.cos(a) * r0, 330, Math.sin(a) * r0];
    const p1: [number, number, number] = [Math.cos(a) * r1, shaftTop - 2, Math.sin(a) * r1];
    metal.append(tube(p0, p1, 0.55, 0.4, { segments: 4 }));
  }
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    // A wing: a tapering slab from the crown up the shaft.
    const wing = extrude(
      [
        [6.4, -0.7],
        [10.0, -0.7],
        [10.0, 0.7],
        [6.4, 0.7],
      ],
      330,
      346,
      [],
      0.78,
      [6.0, 0],
    ).map(([x, y, z]) => [x * c - z * s, y, x * s + z * c]);
    limestone.append(wing);
  }
  // 102nd-floor observatory: a glazed drum, its parapet and the cap.
  glass.append(cylinder([0, shaftTop, 0], [0, TOP_FLOOR - 0.3, 0], 4.7, { segments: 16 }));
  for (let i = 0; i < 16; i++) {
    const a = (i * Math.PI * 2) / 16;
    metal.append(box([Math.cos(a) * 4.7 - 0.18, shaftTop, Math.sin(a) * 4.7 - 0.18], [Math.cos(a) * 4.7 + 0.18, TOP_FLOOR, Math.sin(a) * 4.7 + 0.18]));
  }
  metal.append(cylinder([0, TOP_FLOOR - 0.3, 0], [0, TOP_FLOOR + 1.2, 0], 5.0, { segments: 16 }));
  metal.append(tube([0, TOP_FLOOR + 1.2, 0], [0, ROOF, 0], 4.2, 2.4, { segments: 16 }));
  shapes.push({ kind: 'frustum', base: [0, 329, 0], height: shaftTop - 329, radiusBottom: 7.0, radiusTop: 5.7 });
  shapes.push({ kind: 'cylinder', base: [0, shaftTop, 0], radius: 5.0, height: TOP_FLOOR + 1.2 - shaftTop });
  shapes.push({ kind: 'frustum', base: [0, TOP_FLOOR + 1.2, 0], height: ROOF - TOP_FLOOR - 1.2, radiusBottom: 4.2, radiusTop: 2.4 });
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const cx = Math.cos(a) * 8.2;
    const cz = Math.sin(a) * 8.2;
    const hx = Math.abs(Math.cos(a)) > 0.5 ? 1.8 : 0.7;
    const hz = Math.abs(Math.cos(a)) > 0.5 ? 0.7 : 1.8;
    shapes.push(boxShape([cx - hx, 330, cz - hz], [cx + hx, 346, cz + hz]));
  }
  return { metal, glass, limestone };
}

function antenna(shapes: CollisionShape[]): Soup {
  const s = new Soup();
  const stages: [number, number, number][] = [
    [ROOF, 395, 1.6],
    [395, 410, 1.15],
    [410, 425, 0.8],
    [425, 437, 0.5],
    [437, TIP, 0.22],
  ];
  for (const [y0, y1, r] of stages) {
    s.append(tube([0, y0, 0], [0, y1, 0], r, r * 0.85, { segments: 8 }));
    s.append(cylinder([0, y1 - 0.6, 0], [0, y1, 0], r + 0.35, { segments: 8 }));
  }
  shapes.push({ kind: 'frustum', base: [0, ROOF, 0], height: TIP - ROOF, radiusBottom: 2.0, radiusTop: 0.6 });
  return s;
}

function generate(): { model: Model; shapes: CollisionShape[] } {
  const model = new Model('empire-state-building', PALETTE);
  const shapes: CollisionShape[] = [];
  const b = base(shapes);
  model.add(model.node('base', [0, 0, 0]), { limestone: b.limestone, granite: b.granite, windows: b.windows }, 30);
  const t = tower(shapes);
  model.add(model.node('tower', [0, BASE_TOP, 0]), { limestone: t.limestone, windows: t.windows }, 30);
  const d = deck86(shapes);
  model.add(model.node('deck86', [0, 310, 0]), { limestone: d.limestone, windows: d.windows }, 30);
  const c = crown(shapes);
  model.add(model.node('crown', [0, DECK_86, 0]), { limestone: c.limestone, windows: c.windows, metal: c.metal }, 30);
  const m = mast(shapes);
  model.add(model.node('mast', [0, 330, 0]), { metal: m.metal, mastGlass: m.glass, limestone: m.limestone }, 35);
  model.add(model.node('antenna', [0, ROOF, 0]), { metal: antenna(shapes) }, 35);
  return { model, shapes };
}

let generated: { model: Model; shapes: CollisionShape[] } | null = null;
function once(): { model: Model; shapes: CollisionShape[] } {
  generated ??= generate();
  return generated;
}

const dimensions: PublishedDimension[] = [
  { what: 'height to the tip of the antenna', valueM: TIP, toleranceM: 0.5, measure: { kind: 'max', axis: 'y' }, source: WIKI },
  { what: 'roof (architectural height, 1,250 ft)', valueM: 381, toleranceM: 0.5, measure: { kind: 'max', axis: 'y', node: 'mast' }, source: WIKI },
  { what: '86th-floor observatory (1,050 ft)', valueM: 320, toleranceM: 3, measure: { kind: 'max', axis: 'y', node: 'deck86' }, source: ESB },
  { what: 'footprint east-west (424 ft)', valueM: 129.2, toleranceM: 1, measure: { kind: 'extent', axis: 'z', node: 'base' }, source: WIKI },
  { what: 'footprint north-south (187 ft)', valueM: 57.0, toleranceM: 0.5, measure: { kind: 'extent', axis: 'x', node: 'base' }, source: WIKI },
];

const definition: LandmarkDefinition = {
  id: 'empire-state-building',
  anchor: { latDeg: 40.7484198, lonDeg: -73.9856692 },
  anchorNote:
    'Axis of the mooring mast from the OpenStreetMap building parts (ways 2659326182 and 1374251452), 2.6 m east and ' +
    '2.2 m north of the list coordinate.',
  headingDeg: 119,
  headingNote:
    'The lot and every setback block in OpenStreetMap run along 34th Street at a bearing of 119.0 degrees (the Manhattan ' +
    'grid); +Z points that way, toward Fifth Avenue.',
  build: () => once().model,
  get collision() {
    return once().shapes;
  },
  exclusion: [
    {
      kind: 'polygon',
      points: [
        [-27.5, -66],
        [33.2, -66],
        [33.2, 65.3],
        [-27.5, 65.3],
      ],
    },
  ],
  placement: {
    // The streets around the lot (34th, 33rd, Fifth Avenue, the alley side): Midtown slopes gently.
    samples: [
      [40, 0],
      [-34, 0],
      [0, 75],
      [0, -73],
      [40, 60],
      [-34, 60],
      [40, -60],
      [-34, -60],
    ],
    rule: 'median',
    baseY: 0,
    parts: [],
  },
  sources: [
    { label: 'Empire State Building (Wikipedia): roof 381 m, tip 443.2 m, top floor 373.1 m, footprint 424 x 187 ft, setbacks', url: WIKI },
    { label: 'Empire State Building: facts and figures (86th-floor observatory at 1,050 ft)', url: ESB },
    { label: 'OpenStreetMap (via OpenFreeMap tiles): lot and the setback blocks with their heights', url: OSM },
  ],
  dimensions,
};

export default definition;
