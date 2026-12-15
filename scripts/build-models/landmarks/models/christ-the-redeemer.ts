/**
 * Christ the Redeemer (Cristo Redentor), summit of Corcovado, Rio de Janeiro (1931). Paul
 * Landowski's Art Deco statue in reinforced concrete clad in a mosaic of pale soapstone: 30 m
 * from its base to the top of the head, arms spread 28 m, on an 8 m pedestal that holds the
 * chapel of Nossa Senhora Aparecida (consecrated 2006), on the summit terrace at about 709 m
 * above sea level. The front faces Guanabara Bay (east-north-east), the back the Tijuca Forest.
 *
 * Model frame: +Z is the direction the statue faces, +X the statue's left hand, origin on the terrace at the centre of the pedestal. The terrace (OpenStreetMap
 * pedestrian area) runs on in front of the statue as the long viewing walkway along the ridge.
 *
 * Terrain: the elevation data holds Corcovado's needle as a blunt hump whose top is some 180 m
 * too low (529 m above sea level under the statue against the published 709-710 m) and lies
 * 150 m to the west. A `raise` zone restores the summit under the terrace, blended into the data
 * over 180 m, so the statue stands on the top of the mountain at its real height.
 */
import { pchip } from '../../lib/curve';
import { Model } from '../../lib/model';
import { box, ellipsoid, extrude, loft, tube } from '../../lib/primitives';
import { Soup } from '../../lib/soup';
import type { V3 } from '../../lib/vec';
import { beam, boxShape } from '../parts';
import type { CollisionShape, LandmarkDefinition, PrismShape, PublishedDimension } from '../types';

const PALETTE = {
  /** The soapstone mosaic: pale grey with a faint green-ochre cast, nearly white in the sun. */
  soapstone: { color: '#d9d6c9', metallic: 0, roughness: 0.75 },
  soapstoneShade: { color: '#b9b5a6', metallic: 0, roughness: 0.8 },
  /** Pedestal cladding (light stone) and its darker grooves. */
  pedestal: { color: '#cfc9ba', metallic: 0, roughness: 0.85 },
  pedestalDark: { color: '#9c968a', metallic: 0, roughness: 0.85 },
  /** Chapel door and openings. */
  shadow: { color: '#2b2a28', metallic: 0, roughness: 0.9 },
  /** Terrace paving, retaining walls and the white balustrade. */
  paving: { color: '#c4bdae', metallic: 0, roughness: 0.92 },
  wall: { color: '#a8a296', metallic: 0, roughness: 0.92 },
  balustrade: { color: '#e6e2d8', metallic: 0, roughness: 0.8 },
};

const WIKI = 'https://en.wikipedia.org/wiki/Christ_the_Redeemer_(statue)';
const WIKI_PT = 'https://pt.wikipedia.org/wiki/Cristo_Redentor';
const OSM = 'https://www.openstreetmap.org/#map=19/-22.95192/-43.21046';

/** Heights above the terrace (Wikipedia: 30 m statue on an 8 m pedestal, arms 28 m). */
const P = 8;
const STATUE = 30;
const SPAN = 28;
/** The terrace's height above sea level (pt.wikipedia: 709 m; the summit 710 m). */
const TERRACE_MSL = 709;

/** Faces Guanabara Bay: the pedestal's sides run at 77.6 / 167.6 degrees in OpenStreetMap. */
const HEADING = 77.6;

/**
 * Summit terrace, model frame: OpenStreetMap pedestrian area 161472693 (the platform round the
 * pedestal and the walkway in front of the statue along the ridge), turned about the anchor.
 */
const TERRACE: [number, number][] = [
  [10.46, -4.45], [9.87, -1.76], [12.54, -1.17], [10.42, 8.51], [3.3, 15.39], [1.16, 14.92], [0.76, 24.4],
  [2.78, 25.41], [3.61, 26.72], [2.84, 32.74], [0.53, 35.62], [-0.58, 48.33], [-1.59, 50.36], [-2.77, 50.67],
  [-3.73, 49.89], [-5.1, 48.47], [-4.51, 35.63], [-6.83, 33.43], [-6.36, 26.22], [-3.64, 24.0], [-3.11, 13.98],
  [-5.19, 10.71], [-10.54, 4.46], [-12.62, 1.18], [-13.1, -1.74], [-10.43, -1.16], [-9.36, -5.99], [-1.3, -12.1],
  [2.56, -11.82], [4.04, -10.93],
];

/** Chamfered square, half-size `h`, corners cut by `c`, as an (x, z) outline. */
function chamfered(h: number, c: number): [number, number][] {
  return [
    [-h + c, -h],
    [h - c, -h],
    [h, -h + c],
    [h, h - c],
    [h - c, h],
    [-h + c, h],
    [-h, h - c],
    [-h, -h + c],
  ];
}

function terrace(shapes: CollisionShape[]): { paving: Soup; wall: Soup; balustrade: Soup } {
  const paving = extrude(TERRACE, -1.6, 0);
  // Retaining walls of the platform down into the rock of the summit.
  const wall = extrude(TERRACE, -14, -1.6);
  const balustrade = new Soup();
  // The white balustrade along the edge, set 0.2 m in; posts at the corners.
  const inward = (p: [number, number]): V3 => {
    // Pull toward the walkway's centre line (x = -1) or the platform's centre.
    const tx = p[1] > 16 ? -1 : 0;
    const tz = p[1] > 16 ? p[1] : 0;
    const d = Math.hypot(p[0] - tx, p[1] - tz) || 1;
    return [p[0] - ((p[0] - tx) / d) * 0.2, 0, p[1] - ((p[1] - tz) / d) * 0.2];
  };
  for (let i = 0; i < TERRACE.length; i++) {
    const a = inward(TERRACE[i]);
    const b = inward(TERRACE[(i + 1) % TERRACE.length]);
    // The stair down to the lower terraces and the station leaves a gap at the back.
    const mid: [number, number] = [(a[0] + b[0]) / 2, (a[2] + b[2]) / 2];
    if (mid[1] < -8 && mid[0] < -3) continue;
    balustrade.append(beam([a[0], 0.55, a[2]], [b[0], 0.55, b[2]], 0.28, 1.1, true));
    balustrade.append(box([a[0] - 0.22, 0, a[2] - 0.22], [a[0] + 0.22, 1.25, a[2] + 0.22]));
  }
  // Collision: the platform and the walkway as boxes (the outline is not convex).
  shapes.push(boxShape([-13.1, -14, -12.1], [12.5, 0, 15.4]));
  shapes.push(boxShape([-6.8, -14, 13.9], [3.6, 0, 35.6]));
  shapes.push(boxShape([-5.1, -14, 35.6], [0.6, 0, 50.7]));
  return { paving, wall, balustrade };
}

function pedestal(shapes: CollisionShape[]): { stone: Soup; dark: Soup; shadow: Soup } {
  const stone = new Soup();
  const dark = new Soup();
  const shadow = new Soup();
  // Plinth, shaft, cornice and the block under the statue (OpenStreetMap: 7.9 m across).
  stone.append(extrude(chamfered(4.85, 1.5), -0.4, 0.9));
  stone.append(extrude(chamfered(4.45, 1.35), 0.9, 1.25));
  stone.append(extrude(chamfered(3.95, 1.25), 1.25, 6.55, [], 0.97, [0, 0]));
  stone.append(extrude(chamfered(4.3, 1.35), 6.55, 7.15));
  stone.append(extrude(chamfered(3.55, 1.05), 7.15, P));
  // Art Deco grooves on the four faces and the chapel door at the back.
  for (let q = 0; q < 4; q++) {
    const a = (q * Math.PI) / 2;
    const rot = (p: V3): V3 => [p[0] * Math.cos(a) + p[2] * Math.sin(a), p[1], -p[0] * Math.sin(a) + p[2] * Math.cos(a)];
    for (const x of q === 2 ? [-2.2, 2.2] : [-2.2, -0.75, 0.75, 2.2]) {
      dark.append(box([x - 0.14, 1.7, 3.83], [x + 0.14, 6.0, 3.95]).map(rot));
    }
    dark.append(box([-2.6, 6.2, 3.84], [2.6, 6.4, 3.95]).map(rot));
  }
  // The chapel's door (back face, -Z) with its frame.
  shadow.append(box([-1.05, 1.25, -3.97], [1.05, 4.2, -3.88]));
  stone.append(box([-1.45, 1.25, -4.12], [-1.05, 4.6, -3.8]));
  stone.append(box([1.05, 1.25, -4.12], [1.45, 4.6, -3.8]));
  stone.append(box([-1.45, 4.2, -4.12], [1.45, 4.6, -3.8]));
  const prism = (h: number, c: number, y0: number, y1: number): PrismShape => ({ kind: 'prism', outline: chamfered(h, c), bottom: y0, top: y1 });
  shapes.push(prism(4.85, 1.5, -0.4, 1.25), prism(4.3, 1.35, 1.25, 7.15), prism(3.55, 1.05, 7.15, P));
  return { stone, dark, shadow };
}

// ------------------------------------------------------------------------------------------
// The statue. s = height above the pedestal (0..30); x the statue's left, z forward.
// ------------------------------------------------------------------------------------------

/** Half-width, half-depth and forward offset of the robe by height (front and side photographs, 28 m span). */
const BODY_S = [0, 0.7, 4, 9, 13, 15.8, 16.6, 18.2, 20.5, 22.4, 23.6, 24.5, 25.3, 25.9];
const BODY_HX = [2.85, 2.72, 2.62, 2.62, 2.68, 2.62, 2.7, 2.92, 3.25, 3.55, 3.75, 3.6, 2.8, 1.25];
const BODY_HZ = [2.1, 2.0, 1.85, 1.78, 1.74, 1.7, 1.74, 1.84, 1.95, 2.0, 1.95, 1.8, 1.45, 0.95];
const BODY_CZ = [0.3, 0.22, 0.1, 0.02, 0, 0, 0, 0, 0.05, 0.02, -0.05, -0.1, -0.05, 0.05];
const hx = pchip(BODY_S, BODY_HX);
const hz = pchip(BODY_S, BODY_HZ);
const cz = pchip(BODY_S, BODY_CZ);
/** The straight Art Deco folds of the robe: deep at the hem, fading toward the chest. */
const fold = pchip([0, 6, 12, 16, 20, 24, 25.9], [0.075, 0.06, 0.045, 0.02, 0.025, 0.012, 0]);
const RING = 40;

function bodyRing(s: number, k = 1): V3[] {
  const ring: V3[] = [];
  for (let j = 0; j < RING; j++) {
    const t = (j / RING) * Math.PI * 2;
    // Folds mostly on the front and the sides (sin t > -0.3): the back hangs plainer.
    const front = Math.max(0, Math.sin(t) + 0.3) / 1.3;
    const f = 1 + fold(s) * front * Math.sin(12 * t + 0.4);
    ring.push([Math.cos(t) * hx(s) * f * k, P + s, cz(s) + Math.sin(t) * hz(s) * f * k]);
  }
  return ring;
}

function robe(): Soup {
  const ss: number[] = [];
  for (let s = 0; s < 25.9; s += 0.85) ss.push(s);
  ss.push(25.9);
  const body = loft(
    ss.map((s) => bodyRing(s)),
    { capStart: true, capEnd: true },
  );
  // The cord round the waist, a little proud of the robe.
  body.append(loft([bodyRing(15.9, 1.05), bodyRing(16.15, 1.08), bodyRing(16.45, 1.05)], { capStart: true, capEnd: true }));
  return body;
}

function head(): { stone: Soup; shade: Soup } {
  const stone = new Soup();
  const shade = new Soup();
  const pivot: V3 = [0, P + 26.6, 0.1];
  // Neck, head bowed a little toward the city, hair to the shoulders, beard.
  stone.append(tube([0, P + 25.3, 0.0], [0, P + 27.0, 0.25], 1.0, 0.85, { segments: 12 }));
  const h = new Soup();
  h.append(ellipsoid([0, P + 28.2, 0.45], [1.18, 1.86, 1.38], 16, 10));
  h.append(ellipsoid([0, P + 27.9, 0.0], [1.34, 1.78, 1.25], 14, 8));
  h.append(ellipsoid([0, P + 26.75, -0.3], [1.55, 0.95, 1.05], 12, 6));
  h.append(ellipsoid([0, P + 27.05, 1.15], [0.82, 0.72, 0.55], 10, 6));
  // Nose and brow.
  h.append(
    extrude(
      [
        [-0.2, 1.68],
        [0.2, 1.68],
        [0, 2.02],
      ],
      P + 27.85,
      P + 28.75,
    ).translate([0, 0, 0.12]),
  );
  h.append(box([-0.85, P + 28.75, 1.5], [0.85, P + 29.0, 1.72]));
  stone.append(h.rotate([1, 0, 0], (11 * Math.PI) / 180, pivot));
  // Shade of the eyes under the brow.
  shade.append(box([-0.75, P + 28.42, 1.62], [0.75, P + 28.72, 1.66]).rotate([1, 0, 0], (11 * Math.PI) / 180, pivot));
  return { stone, shade };
}

/** Both arms (horizontal), the hanging sleeves and the open hands, palms forward. */
function arms(): Soup {
  const s = new Soup();
  const half = SPAN / 2;
  for (const side of [1, -1]) {
    // Upper arm and forearm in the sleeve.
    s.append(tube([side * 2.4, P + 24.0, 0.15], [side * 11.15, P + 23.95, 0.3], 1.35, 1.05, { segments: 14 }));
    s.append(ellipsoid([side * 3.6, P + 24.15, 0.1], [1.7, 1.45, 1.6], 12, 6));
    // The sleeve hanging under the forearm (deepest toward the wrist), 1 m thick.
    const drape: [number, number][] = [
      [3.4, 23.4],
      [10.95, 23.35],
      [10.75, 21.3],
      [9.9, 20.3],
      [8.3, 20.55],
      [6.3, 21.5],
      [4.3, 22.6],
    ];
    const d = extrude(
      drape.map(([x, y]) => [side * x, y] as [number, number]),
      -0.35,
      0.75,
    )
      .map(([x, y, z]) => [x, P + z, y])
      .orientOutward();
    s.append(d);
    // Sleeve cuff and the hand: open, fingers together pointing out, the thumb raised.
    s.append(tube([side * 10.75, P + 23.95, 0.3], [side * 11.25, P + 23.95, 0.3], 1.12, 1.12, { segments: 14 }));
    s.append(ellipsoid([side * (half - 1.5), P + 23.95, 0.4], [1.5, 0.78, 0.3], 12, 6));
    s.append(tube([side * 11.7, P + 24.35, 0.5], [side * 12.15, P + 25.25, 0.75], 0.24, 0.17, { segments: 6 }));
  }
  return s;
}

/** The Sacred Heart on the chest (the statue's left), a small relief. */
function heart(): Soup {
  const outline: [number, number][] = [];
  for (let i = 0; i < 24; i++) {
    const t = (i / 24) * Math.PI * 2;
    // Classic heart curve, about 1.3 m across.
    const x = 16 * Math.sin(t) ** 3;
    const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
    outline.push([0.95 + x * 0.04, P + 21.2 + y * 0.04]);
  }
  const zFront = 0.05 + hz(21.2) * 0.98;
  return extrude(outline, zFront - 0.2, zFront + 0.18)
    .map(([x, y, z]) => [x, z, y])
    .orientOutward();
}

function feet(): Soup {
  const s = new Soup();
  for (const side of [1, -1]) s.append(ellipsoid([side * 0.8, P + 0.3, 2.15], [0.55, 0.32, 0.85], 10, 5));
  return s;
}

function statueShapes(shapes: CollisionShape[]): void {
  // The robe as boxes of its widest section (with the folds), stacked.
  const ss = [0, 9, 16, 20.5, 23.6, 25.9];
  for (let i = 0; i + 1 < ss.length; i++) {
    const x = Math.max(hx(ss[i]), hx(ss[i + 1])) * 1.06;
    const z = Math.max(hz(ss[i]), hz(ss[i + 1])) * 1.06;
    shapes.push(boxShape([-x, P + ss[i], -z + 0.1], [x, P + ss[i + 1], z + 0.25]));
  }
  shapes.push({ kind: 'cylinder', base: [0, P + 25.9, 0.3], radius: 1.7, height: STATUE - 25.9 });
  // Arms with the sleeves, and the hands.
  shapes.push(boxShape([-11.3, P + 22.8, -1.0], [11.3, P + 25.25, 1.4]));
  for (const side of [1, -1]) {
    shapes.push(boxShape(side > 0 ? [4.3, P + 20.3, -0.4] : [-10.95, P + 20.3, -0.4], side > 0 ? [10.95, P + 22.8, 0.8] : [-4.3, P + 22.8, 0.8]));
    shapes.push(boxShape(side > 0 ? [11.3, P + 23.1, -0.1] : [-SPAN / 2, P + 23.1, -0.1], side > 0 ? [SPAN / 2, P + 25.4, 0.9] : [-11.3, P + 25.4, 0.9]));
  }
}

function generate(): { model: Model; shapes: CollisionShape[] } {
  const model = new Model('christ-the-redeemer', PALETTE);
  const shapes: CollisionShape[] = [];
  const t = terrace(shapes);
  model.add(model.node('terrace', [0, 0, 0]), { paving: t.paving, wall: t.wall, balustrade: t.balustrade }, 30);
  const pd = pedestal(shapes);
  model.add(model.node('pedestal', [0, 0, 0]), { pedestal: pd.stone, pedestalDark: pd.dark, shadow: pd.shadow }, 30);
  const statue = model.node('statue', [0, P, 0]);
  model.add(statue, { soapstone: robe() }, 50);
  const h = head();
  model.add(statue, { soapstone: h.stone, soapstoneShade: h.shade }, 50);
  model.add(statue, { soapstone: arms() }, 45);
  model.add(statue, { soapstoneShade: heart() }, 40);
  model.add(statue, { soapstone: feet() }, 50);
  statueShapes(shapes);
  return { model, shapes };
}

let generated: { model: Model; shapes: CollisionShape[] } | null = null;
function once(): { model: Model; shapes: CollisionShape[] } {
  generated ??= generate();
  return generated;
}

const dimensions: PublishedDimension[] = [
  { what: 'statue height, excluding the pedestal', valueM: STATUE, toleranceM: 0.3, measure: { kind: 'extent', axis: 'y', node: 'statue' }, source: WIKI },
  { what: 'pedestal height', valueM: P, toleranceM: 0.2, measure: { kind: 'max', axis: 'y', node: 'pedestal' }, source: WIKI },
  { what: 'total height with the pedestal', valueM: P + STATUE, toleranceM: 0.3, measure: { kind: 'max', axis: 'y' }, source: WIKI },
  { what: 'arm span', valueM: SPAN, toleranceM: 0.3, measure: { kind: 'extent', axis: 'x', node: 'statue' }, source: WIKI },
];

const definition: LandmarkDefinition = {
  id: 'christ-the-redeemer',
  anchor: { latDeg: -22.9519172, lonDeg: -43.2104625 },
  anchorNote:
    'Centre of the pedestal from its OpenStreetMap outline (pedestrian area 161472693, with the statue and chapel nodes ' +
    'on it), 3.9 m east and 1.9 m south of the list coordinate.',
  headingDeg: HEADING,
  headingNote:
    'The pedestal sides run at 77.6 and 167.6 degrees in OpenStreetMap; the statue faces Guanabara Bay with its back to ' +
    'the Tijuca Forest (pt.wikipedia), i.e. the 77.6-degree face, toward the viewing walkway along the ridge.',
  build: () => once().model,
  get collision() {
    return once().shapes;
  },
  exclusion: [{ kind: 'polygon', points: TERRACE }],
  terrain: [
    {
      shape: { kind: 'polygon', points: TERRACE },
      mode: 'raise',
      // 1 m under the paving (the terrace slab is 1.6 m thick).
      heightMslM: TERRACE_MSL - 1,
      blendM: 180,
    },
  ],
  placement: {
    // On the restored summit under the terrace (y = -1 sits on it, the paving at 709 m).
    samples: [
      [0, 0],
      [8, 0],
      [-8, 0],
      [0, 10],
      [0, -8],
      [-1, 30],
      [-2, 45],
    ],
    rule: 'median',
    baseY: -1,
    parts: [],
  },
  sources: [
    { label: 'Christ the Redeemer (Wikipedia): 30 m statue, 8 m pedestal, 28 m arm span, faces east, chapel', url: WIKI },
    { label: 'Cristo Redentor (pt.wikipedia): 709 m above sea level, front toward Guanabara Bay, soapstone', url: WIKI_PT },
    { label: 'OpenStreetMap (via OpenFreeMap tiles): pedestal outline, statue and chapel nodes, summit terrace', url: OSM },
  ],
  dimensions,
};

export default definition;
