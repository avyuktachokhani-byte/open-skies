/**
 * Statue of Liberty, Liberty Island, New York Harbor (1886). Bartholdi's copper statue (46.05 m
 * from its base to the tip of the torch) on Hunt's granite pedestal (27.13 m) on the concrete
 * foundation (19.81 m) set inside the eleven-pointed star walls of Fort Wood: 92.99 m from the
 * ground to the torch.
 *
 * Model frame: +Z is the direction the statue faces (south-east, toward the Narrows), +X her
 * left (the tablet side), -X her right (the raised torch arm). Origin on the ground at the
 * centre of the pedestal. The pedestal and the foundation terraces are square and axis-aligned.
 */
import { pchip } from '../../lib/curve';
import { Model } from '../../lib/model';
import { box, cylinder, ellipsoid, extrude, loft, revolve, tube } from '../../lib/primitives';
import { Soup } from '../../lib/soup';
import { add, cross, normalize, scale, sub, type V3 } from '../../lib/vec';
import { beamShape, boxShape } from '../parts';
import type { CollisionShape, LandmarkDefinition, PrismShape, PublishedDimension } from '../types';

const PALETTE = {
  /** Verdigris: the pale blue-green patina of the copper skin. */
  copper: { color: '#8dc3ab', metallic: 0.2, roughness: 0.6 },
  copperShade: { color: '#5f9480', metallic: 0.25, roughness: 0.7 },
  /** The 1986 torch flame is gilded with 24-carat gold leaf. */
  gold: { color: '#e0b54e', metallic: 1, roughness: 0.28 },
  /** Stony Creek granite of the pedestal (pinkish grey). */
  granite: { color: '#cdbfb2', metallic: 0, roughness: 0.85 },
  graniteDark: { color: '#b3a395', metallic: 0, roughness: 0.88 },
  /** Granite-faced concrete terraces of the foundation. */
  terrace: { color: '#b9b3a8', metallic: 0, roughness: 0.9 },
  /** Fort Wood's walls (granite blocks) and the paving of the terreplein. */
  fort: { color: '#9d968a', metallic: 0, roughness: 0.92 },
  paving: { color: '#c4bfb4', metallic: 0, roughness: 0.9 },
  shadow: { color: '#2a2a2c', metallic: 0, roughness: 0.9 },
};

const NPS = 'https://www.nps.gov/stli/learn/historyculture/statue-statistics.htm';
const WIKI = 'https://en.wikipedia.org/wiki/Statue_of_Liberty';
const NPS_FORT = 'https://www.nps.gov/places/000/fort-wood.htm';
const OSM = 'https://www.openstreetmap.org/#map=18/40.68925/-74.04453';

/** Heights above the ground (NPS statistics). */
const GROUND_TO_PEDESTAL_TOP = 46.94;
const STATUE_HEIGHT = 46.05;
const TORCH_TIP = GROUND_TO_PEDESTAL_TOP + STATUE_HEIGHT;
const PEDESTAL_HEIGHT = 27.13;
const PEDESTAL_BASE = GROUND_TO_PEDESTAL_TOP - PEDESTAL_HEIGHT;
/** Pedestal: 62 ft square at the base, 39.4 ft square at the top (Wikipedia). */
const PEDESTAL_BASE_HALF = 18.9 / 2;
const PEDESTAL_TOP_HALF = 12.0 / 2;
/** Terreplein of Fort Wood (the plaza around the pedestal, "about two storeys" up). */
const FORT_TOP = 8.0;
const P = GROUND_TO_PEDESTAL_TOP;

/** Heading 147.0: the pedestal sides run at 57.0 / 147.0 degrees in OpenStreetMap; she faces the south-east side. */
const HEADING = 147.0;
const ANCHOR_EAST = -2.7;
const ANCHOR_NORTH = 5.85;

/** Fort Wood's eleven-pointed star (OpenStreetMap way 329654122), metres east / north of the list coordinate. */
const STAR_EN: readonly [number, number][] = [
  [-42.52, 2.36], [-51.14, 16.36], [-36.63, 24.49], [-39.35, 38.95], [-27.56, 36.23], [-23.02, 39.85],
  [-21.21, 51.14], [-8.06, 43.91], [6, 52.5], [14.61, 38.95], [28.22, 41.2], [25.95, 25.85], [41.82, 23.14],
  [34.11, 9.58], [45.45, -7.13], [30.48, -12.55], [25.49, -38.3], [-0.35, -32.42], [-12.6, -43.72],
  [-23.02, -27.91], [-38.44, -29.71], [-34.81, -14.36], [-51.14, -10.29],
];

/** East / north (relative to the list coordinate) to model x, z. */
function toModel([e, n]: readonly [number, number]): [number, number] {
  const h = (HEADING * Math.PI) / 180;
  const de = e - ANCHOR_EAST;
  const dn = n - ANCHOR_NORTH;
  // +Z = (sin h, cos h) in (east, north); +X is 90 degrees to the left of it.
  const x = de * -Math.cos(h) + dn * Math.sin(h);
  const z = de * Math.sin(h) + dn * Math.cos(h);
  return [Math.round(x * 100) / 100, Math.round(z * 100) / 100];
}

const STAR: [number, number][] = STAR_EN.map(toModel);

function square(half: number, y0: number, y1: number, topHalf = half): Soup {
  return extrude(
    [
      [-half, -half],
      [half, -half],
      [half, half],
      [-half, half],
    ],
    y0,
    y1,
    [],
    topHalf / half,
    [0, 0],
  );
}

function fort(shapes: CollisionShape[]): { fort: Soup; paving: Soup; shadow: Soup } {
  const walls = extrude(STAR, -4, FORT_TOP);
  // Paving of the terreplein, set back from the coping.
  const inset = STAR.map(([x, z]): [number, number] => [x * 0.985, z * 0.985]);
  const paving = extrude(inset, FORT_TOP - 0.1, FORT_TOP + 0.04);
  // Gun embrasures: two small dark openings in each long face, just below the coping.
  const shadow = new Soup();
  for (let i = 0; i < STAR.length; i++) {
    const a = STAR[i];
    const b = STAR[(i + 1) % STAR.length];
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 12) continue;
    const t: V3 = normalize([b[0] - a[0], 0, b[1] - a[1]]);
    const mid: V3 = [(a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2];
    // Outward normal of the face: perpendicular to it, pointing away from the fort's centre.
    let n: V3 = [t[2], 0, -t[0]];
    if (n[0] * mid[0] + n[2] * mid[2] < 0) n = scale(n, -1);
    for (const f of [0.33, 0.67]) {
      const c: V3 = [a[0] + (b[0] - a[0]) * f, FORT_TOP - 2.4, a[1] + (b[1] - a[1]) * f];
      const p = add(c, scale(n, 0.04));
      const half = scale(t, 0.6);
      shadow.append(new Soup().quad(sub(p, half), add(p, half), add(add(p, half), [0, 1.1, 0]), add(sub(p, half), [0, 1.1, 0])).orientToward(n));
    }
  }
  // Collision: the star as a central convex polygon (the inner vertices) and one prism per point.
  const inner: [number, number][] = [];
  const points: [number, number][] = [];
  STAR.forEach((p) => (Math.hypot(p[0], p[1]) < 43 ? inner : points).push(p));
  shapes.push({ kind: 'prism', outline: convexHull(inner), bottom: -4, top: FORT_TOP });
  for (let i = 0; i < STAR.length; i++) {
    const p = STAR[i];
    if (Math.hypot(p[0], p[1]) < 43) continue;
    const prev = STAR[(i + STAR.length - 1) % STAR.length];
    const next = STAR[(i + 1) % STAR.length];
    const tri: PrismShape = { kind: 'prism', outline: [prev, p, next], bottom: -4, top: FORT_TOP };
    shapes.push(tri);
  }
  return { fort: walls, paving, shadow };
}

/** Convex hull (monotone chain) of points in (x, z). */
function convexHull(points: readonly [number, number][]): [number, number][] {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const crossZ = (o: [number, number], a: [number, number], b: [number, number]) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [];
  for (const q of p) {
    while (lower.length >= 2 && crossZ(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper: [number, number][] = [];
  for (const q of [...p].reverse()) {
    while (upper.length >= 2 && crossZ(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

/** The granite-faced terraces of the foundation between the terreplein and the pedestal. */
function foundation(shapes: CollisionShape[]): { terrace: Soup; shadow: Soup } {
  const terrace = new Soup();
  const shadow = new Soup();
  const tiers: [number, number, number][] = [
    // [half size, bottom, top]
    [19.8, FORT_TOP - 1, 12.2],
    [12.8, 12.2, 16.3],
    [10.6, 16.3, PEDESTAL_BASE],
  ];
  for (const [h, y0, y1] of tiers) {
    terrace.append(square(h, y0, y1));
    // A coping band at the top of each tier.
    terrace.append(square(h + 0.25, y1 - 0.5, y1));
    shapes.push(boxShape([-h, y0, -h], [h, y1, h]));
  }
  // Staircases up the middle of each face of the first two tiers.
  for (let q = 0; q < 4; q++) {
    const rot = (p: V3): V3 => {
      const a = (q * Math.PI) / 2;
      return [p[0] * Math.cos(a) + p[2] * Math.sin(a), p[1], -p[0] * Math.sin(a) + p[2] * Math.cos(a)];
    };
    const steps = 8;
    for (let i = 0; i < steps; i++) {
      const y = 12.2 + ((16.3 - 12.2) * (i + 1)) / steps;
      const z0 = 12.8 + (6.9 * (steps - i - 1)) / steps;
      terrace.append(box([-3, 12.2, 12.6], [3, y, z0 + 6.9 / steps]).map(rot));
    }
    // Dark door of the pedestal entrance in the first tier.
    shadow.append(box([-1.6, FORT_TOP, 19.75], [1.6, FORT_TOP + 3.2, 19.85]).map(rot));
  }
  return { terrace, shadow };
}

/** Hunt's pedestal: plinth, rusticated shaft, the loggias, the disc frieze, cornice and parapet. */
function pedestal(shapes: CollisionShape[]): { granite: Soup; dark: Soup; shadow: Soup } {
  const granite = new Soup();
  const dark = new Soup();
  const shadow = new Soup();
  const B = PEDESTAL_BASE;
  // Plinth and its mouldings.
  granite.append(square(PEDESTAL_BASE_HALF, B - 0.2, B + 2.2));
  granite.append(square(8.9, B + 2.2, B + 3.0, 8.6));
  // Main shaft, slightly tapering, with heavy corner piers.
  const shaftTop = B + 17.6;
  granite.append(square(8.1, B + 3.0, shaftTop, 7.5));
  for (const [sx, sz] of [
    [1, 1],
    [-1, 1],
    [-1, -1],
    [1, -1],
  ]) {
    for (let k = 0; k < 9; k++) {
      // Rusticated blocks: alternately proud and set back.
      const y0 = B + 3.0 + k * 1.62;
      const y1 = y0 + 1.5;
      const half = 8.1 - (0.6 * (y1 - B - 3)) / (shaftTop - B - 3) + (k % 2 === 0 ? 0.35 : 0.2);
      const w = 3.2;
      const lo: V3 = [sx > 0 ? half - w : -half, y0, sz > 0 ? half - w : -half];
      const hi: V3 = [sx > 0 ? half : -half + w, y1, sz > 0 ? half : -half + w];
      dark.append(box(lo, hi));
    }
  }
  // Each face: a tall recessed panel (shadow) in the shaft and the loggia with four columns.
  const loggiaBottom = shaftTop;
  const loggiaTop = loggiaBottom + 4.6;
  granite.append(square(7.6, loggiaBottom, loggiaBottom + 0.7));
  granite.append(square(7.3, loggiaTop - 0.8, loggiaTop + 0.2));
  // Core behind the loggia.
  granite.append(square(6.0, loggiaBottom, loggiaTop));
  for (let q = 0; q < 4; q++) {
    const a = (q * Math.PI) / 2;
    const rot = (p: V3): V3 => [p[0] * Math.cos(a) + p[2] * Math.sin(a), p[1], -p[0] * Math.sin(a) + p[2] * Math.cos(a)];
    // Loggia piers at the corners.
    granite.append(box([4.6, loggiaBottom, 4.6], [7.3, loggiaTop, 7.3]).map(rot));
    // Columns and the dark opening behind them.
    shadow.append(box([-4.6, loggiaBottom + 0.7, 6.0], [4.6, loggiaTop - 0.8, 6.05]).map(rot));
    for (const x of [-3.3, -1.1, 1.1, 3.3]) {
      granite.append(cylinder([x, loggiaBottom + 0.7, 6.8], [x, loggiaTop - 0.8, 6.8], 0.36, { segments: 8 }).map(rot));
    }
    // Balustrade in front of the loggia.
    granite.append(box([-4.6, loggiaBottom + 0.7, 6.9], [4.6, loggiaBottom + 1.6, 7.3]).map(rot));
    // The recessed panel in the shaft below the loggia (a blind doorway).
    dark.append(box([-2.4, B + 6.5, 7.75], [2.4, B + 14.5, 7.98]).map(rot));
    granite.append(box([-3.2, B + 14.5, 7.85], [3.2, B + 15.4, 8.2]).map(rot));
  }
  // Frieze with the round shields, cornice, attic and the parapet of the observation deck.
  const friezeTop = loggiaTop + 2.0;
  granite.append(square(7.0, loggiaTop + 0.2, friezeTop));
  for (let q = 0; q < 4; q++) {
    const a = (q * Math.PI) / 2;
    const rot = (p: V3): V3 => [p[0] * Math.cos(a) + p[2] * Math.sin(a), p[1], -p[0] * Math.sin(a) + p[2] * Math.cos(a)];
    for (let i = 0; i < 10; i++) {
      const x = -5.85 + i * 1.3;
      dark.append(cylinder([x, loggiaTop + 1.1, 6.95], [x, loggiaTop + 1.1, 7.2], 0.48, { segments: 10 }).map(rot));
    }
  }
  granite.append(square(7.6, friezeTop, friezeTop + 0.9));
  const top = GROUND_TO_PEDESTAL_TOP;
  granite.append(square(PEDESTAL_TOP_HALF + 0.4, friezeTop + 0.9, top - 1.2, PEDESTAL_TOP_HALF));
  // Observation deck parapet (1.2 m) around the statue's feet: a ring with the deck inside.
  granite.append(
    extrude(
      [
        [-PEDESTAL_TOP_HALF, -PEDESTAL_TOP_HALF],
        [PEDESTAL_TOP_HALF, -PEDESTAL_TOP_HALF],
        [PEDESTAL_TOP_HALF, PEDESTAL_TOP_HALF],
        [-PEDESTAL_TOP_HALF, PEDESTAL_TOP_HALF],
      ],
      top - 1.2,
      top,
      [
        [
          [-5.4, -5.4],
          [5.4, -5.4],
          [5.4, 5.4],
          [-5.4, 5.4],
        ],
      ],
    ),
  );
  dark.append(square(5.45, top - 1.25, top - 1.15));
  // Collision: the pedestal as tapered prisms.
  const prism = (h0: number, y0: number, y1: number, h1: number): PrismShape => ({
    kind: 'prism',
    outline: [
      [-h0, -h0],
      [h0, -h0],
      [h0, h0],
      [-h0, h0],
    ],
    bottom: y0,
    top: y1,
    topScale: h1 / h0,
    taperCentre: [0, 0],
  });
  shapes.push(prism(PEDESTAL_BASE_HALF, B, B + 3, PEDESTAL_BASE_HALF));
  shapes.push(prism(8.45, B + 3, shaftTop, 7.85));
  shapes.push(prism(7.6, shaftTop, friezeTop + 0.9, 7.6));
  shapes.push(prism(PEDESTAL_TOP_HALF + 0.4, friezeTop + 0.9, top, PEDESTAL_TOP_HALF));
  return { granite, dark, shadow };
}

// ------------------------------------------------------------------------------------------
// The statue. Heights are above the pedestal top (P); x her left, z forward.
// ------------------------------------------------------------------------------------------

/** Body section half-widths (x), half-depths (z) and centre offset (z) by height above the deck. */
const BODY_Y = [0, 2.5, 8, 13, 16.5, 19.5, 22.5, 25.2, 26.6, 27.5, 28.3];
const BODY_HX = [5.0, 4.75, 4.6, 5.0, 5.33, 5.15, 5.0, 4.9, 4.4, 3.2, 1.7];
const BODY_HZ = [4.3, 3.9, 3.45, 3.35, 3.25, 3.15, 3.45, 3.2, 2.8, 2.3, 1.7];
const BODY_CZ = [-0.7, -0.45, -0.2, 0, 0.05, 0.05, 0.25, 0.15, 0, -0.05, -0.1];
const hx = pchip(BODY_Y, BODY_HX);
const hz = pchip(BODY_Y, BODY_HZ);
const cz = pchip(BODY_Y, BODY_CZ);
/** Amplitude of the vertical folds of the robe (relative), strongest at the hem. */
const foldAmp = pchip([0, 6, 14, 18, 24, 28.3], [0.07, 0.06, 0.04, 0.025, 0.02, 0]);

const RING = 48;

function bodyRing(y: number, k = 1): V3[] {
  const ring: V3[] = [];
  for (let j = 0; j < RING; j++) {
    const t = (j / RING) * Math.PI * 2;
    // Folds: a long wave plus a short one, phase-shifted with height so they wander like cloth.
    const f = 1 + foldAmp(y) * (Math.sin(13 * t + 0.08 * y) * 0.7 + Math.sin(7 * t + 1.3) * 0.3);
    ring.push([Math.cos(t) * hx(y) * f * k, P + y, cz(y) + Math.sin(t) * hz(y) * f * k]);
  }
  return ring;
}

function robe(): Soup {
  const ys: number[] = [];
  for (let y = 0; y <= 28.3 + 1e-9; y += 0.95) ys.push(Math.min(y, 28.3));
  if (ys[ys.length - 1] < 28.3) ys.push(28.3);
  return loft(
    ys.map((y) => bodyRing(y)),
    { capStart: true, capEnd: true },
  );
}

/**
 * The mantle (palla) hanging from her left shoulder: a second layer over the robe whose hem runs
 * diagonally from her left knee up to her right hip, with a heavy roll of cloth across the chest.
 */
function mantle(): Soup {
  const s = new Soup();
  const top = 23.5;
  const hem = (t: number) => {
    // t: angle around the body, 0 = her left (+X), pi/2 = front.
    const c = Math.cos(t);
    return 9.5 + 5.5 * (1 - c) * 0.5 + 1.2 * Math.sin(5 * t);
  };
  const rows = 14;
  const outer: V3[][] = [];
  for (let i = 0; i <= rows; i++) {
    const row: V3[] = [];
    for (let j = 0; j < RING; j++) {
      const t = (j / RING) * Math.PI * 2;
      const y = hem(t) + ((top - hem(t)) * i) / rows;
      const f = 1.07 + 0.05 * Math.sin(11 * t + 0.2 * y);
      row.push([Math.cos(t) * hx(y) * f, P + y, cz(y) + Math.sin(t) * hz(y) * f]);
    }
    outer.push(row);
  }
  // Outer skin: rows go up, columns run toward +Z from +X, so the grid faces outward.
  s.append(new Soup().grid(outer, true));
  // Hem band closing the layer against the robe underneath.
  const inner: V3[] = [];
  for (let j = 0; j < RING; j++) {
    const t = (j / RING) * Math.PI * 2;
    const y = hem(t);
    inner.push([Math.cos(t) * hx(y) * 0.97, P + y, cz(y) + Math.sin(t) * hz(y) * 0.97]);
  }
  // Rows run outward from the robe, columns around: the band faces down.
  s.append(new Soup().grid([inner, outer[0]], true));
  return s;
}

/** A limb or cloth roll as a smooth tube through points with radii. */
function limb(points: readonly V3[], radii: readonly number[], segments = 12): Soup {
  const rings: V3[][] = [];
  for (let i = 0; i < points.length; i++) {
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(points.length - 1, i + 1)];
    const axis = normalize(sub(next, prev));
    const helper: V3 = Math.abs(axis[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const u = normalize(cross(helper, axis));
    const v = cross(axis, u);
    const ring: V3[] = [];
    for (let j = 0; j < segments; j++) {
      const phi = (j / segments) * Math.PI * 2;
      ring.push(add(points[i], add(scale(u, Math.cos(phi) * radii[i]), scale(v, Math.sin(phi) * radii[i]))));
    }
    rings.push(ring);
  }
  return loft(rings, { capStart: true, capEnd: true });
}

const R_SHOULDER: V3 = [-4.3, P + 25.6, 0.2];
const R_ELBOW: V3 = [-5.7, P + 31.6, 0.55];
const R_WRIST: V3 = [-6.85, P + 37.6, 0.85];
const TORCH_X = -7.05;
const TORCH_Z = 0.95;

function head(): { copper: Soup; shade: Soup } {
  const copper = new Soup();
  const shade = new Soup();
  const chin = P + 28.95;
  const crown = chin + 5.26;
  const hc: V3 = [0, (chin + crown) / 2, 0.25];
  // Neck.
  copper.append(limb([[0, P + 27.6, -0.1], [0, P + 29.6, 0.05]], [1.6, 1.25], 14));
  // Head (5.26 m chin to cranium, 3.05 m wide).
  copper.append(ellipsoid(hc, [1.52, 2.63, 1.85], 18, 10));
  // Face: brow, nose (1.37 m), lips, chin.
  copper.append(box([-1.05, hc[1] + 0.55, hc[2] + 1.45], [1.05, hc[1] + 0.95, hc[2] + 1.85]));
  copper.append(
    extrude(
      [
        [-0.32, hc[2] + 1.6],
        [0.32, hc[2] + 1.6],
        [0, hc[2] + 2.15],
      ],
      hc[1] - 0.6,
      hc[1] + 0.75,
    ),
  );
  copper.append(box([-0.5, hc[1] - 1.25, hc[2] + 1.35], [0.5, hc[1] - 0.95, hc[2] + 1.75]));
  // Hair falling to the nape, gathered at the back.
  copper.append(ellipsoid([0, hc[1] - 0.6, hc[2] - 1.0], [1.7, 2.3, 1.4], 14, 8));
  // The diadem of the crown with its 25 windows (as a dark band) and the seven rays.
  const bandY = hc[1] + 1.15;
  copper.append(cylinder([0, bandY, hc[2]], [0, bandY + 1.15, hc[2]], 1.95, { segments: 20 }));
  shade.append(cylinder([0, bandY + 0.35, hc[2]], [0, bandY + 0.8, hc[2]], 1.98, { segments: 20, capStart: false, capEnd: false }));
  copper.append(ellipsoid([0, bandY + 1.15, hc[2]], [1.6, 0.9, 1.6], 14, 6));
  const side: V3 = [1, 0, 0];
  const lift = normalize([0, 0.78, 0.62]);
  for (let i = 0; i < 7; i++) {
    const a = ((10 + (160 * i) / 6) * Math.PI) / 180;
    const dir = normalize(add(scale(side, Math.cos(a)), scale(lift, Math.sin(a))));
    const base = add([0, bandY + 0.6, hc[2]], scale(dir, 1.7));
    const tip = add(base, scale(dir, 3.3));
    copper.append(tube(base, tip, 0.42, 0.02, { segments: 4 }));
  }
  return { copper, shade };
}

function raisedArm(): Soup {
  const s = new Soup();
  // Upper arm in its sleeve, forearm, wrist.
  s.append(limb([R_SHOULDER, add(R_SHOULDER, [-0.6, 3, 0.15]), R_ELBOW, R_WRIST], [2.05, 1.8, 1.25, 0.85], 12));
  // The sleeve hanging from the upper arm toward the armpit.
  s.append(
    limb(
      [
        [-3.4, P + 25.0, 0.0],
        [-4.1, P + 27.6, 0.15],
        [-4.9, P + 30.4, 0.4],
      ],
      [1.5, 1.6, 1.0],
      10,
    ),
  );
  // Fist around the torch handle (hand 5.0 m long including fingers).
  s.append(ellipsoid([TORCH_X, P + 38.6, TORCH_Z], [1.1, 1.5, 1.0], 10, 6));
  return s;
}

function torch(shapes: CollisionShape[]): { copper: Soup; gold: Soup } {
  const copper = new Soup();
  const gold = new Soup();
  const x = TORCH_X;
  const z = TORCH_Z;
  const t0 = P + 37.0;
  const cupBottom = P + 40.6;
  const balcony = P + 42.45;
  // Handle and the fluted cup of the torch.
  copper.append(cylinder([x, t0, z], [x, cupBottom, z], 0.5, { segments: 10 }));
  copper.append(
    revolve(
      [
        [0, 0],
        [0, 0.55],
        [0.6, 0.75],
        [1.4, 1.25],
        [1.85, 1.75],
        [1.85, 0],
      ],
      [x, cupBottom, z],
      [0, 1, 0],
      16,
    ),
  );
  // The balcony (gallery) around the flame with its railing.
  copper.append(cylinder([x, balcony - 0.25, z], [x, balcony, z], 2.45, { segments: 20 }));
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const px = x + Math.cos(a) * 2.3;
    const pz = z + Math.sin(a) * 2.3;
    copper.append(box([px - 0.06, balcony, pz - 0.06], [px + 0.06, balcony + 1.0, pz + 0.06]));
  }
  copper.append(
    revolve(
      [
        [0, 2.38],
        [0, 2.22],
        [0.12, 2.22],
        [0.12, 2.38],
      ].map(([a, r]) => [a + balcony + 0.95 - P, r] as [number, number]),
      [x, P, z],
      [0, 1, 0],
      20,
    ).flip(),
  );
  // The gilded flame: tongues around a tapering core, tip at 92.99 m above the ground.
  const flameBase = balcony;
  const flame = revolve(
    [
      [0, 0],
      [0, 1.05],
      [0.7, 1.35],
      [1.5, 1.2],
      [2.4, 0.75],
      [3.2, 0.3],
      [TORCH_TIP - flameBase, 0],
    ],
    [x, flameBase, z],
    [0, 1, 0],
    20,
  ).map(([px, py, pz]) => {
    const a = Math.atan2(pz - z, px - x);
    const k = 1 + 0.16 * Math.sin(5 * a + (py - flameBase) * 0.9);
    return [x + (px - x) * k, py, z + (pz - z) * k];
  });
  gold.append(flame);
  shapes.push({ kind: 'cylinder', base: [x, t0, z], radius: 1.0, height: cupBottom - t0 });
  shapes.push({ kind: 'cylinder', base: [x, cupBottom, z], radius: 2.5, height: balcony + 1.0 - cupBottom });
  shapes.push({ kind: 'frustum', base: [x, balcony + 1.0, z], height: TORCH_TIP - balcony - 1.0, radiusBottom: 1.4, radiusTop: 0.1 });
  return { copper, gold };
}

function leftArmAndTablet(): { copper: Soup; shade: Soup } {
  const copper = new Soup();
  const shade = new Soup();
  const shoulder: V3 = [4.35, P + 25.4, 0.1];
  const elbow: V3 = [5.55, P + 19.3, 0.2];
  const hand: V3 = [5.6, P + 18.0, 2.9];
  copper.append(limb([shoulder, add(shoulder, [0.45, -2.5, 0.05]), elbow], [1.7, 1.45, 1.15], 12));
  copper.append(limb([elbow, add(elbow, [0.05, -0.6, 1.2]), hand], [1.1, 0.95, 0.85], 10));
  copper.append(ellipsoid(hand, [0.95, 0.8, 1.2], 10, 6));
  // Tablet, 7.19 x 4.14 x 0.61 m, its lower end on the hand and the upper end against her side.
  const bottom: V3 = [5.95, P + 17.1, 3.6];
  const top: V3 = [6.45, P + 24.0, 1.55];
  const along = normalize(sub(top, bottom));
  const facing = normalize([0.55, 0, 0.84]);
  const width = normalize(cross(along, facing));
  const n = normalize(cross(width, along));
  const centre = scale(add(bottom, top), 0.5);
  const half = 7.19 / 2;
  const corner = (a: number, w: number, d: number): V3 =>
    add(centre, add(scale(along, a * half), add(scale(width, (w * 4.14) / 2), scale(n, (d * 0.61) / 2))));
  const tab = box([-1, -1, -1], [1, 1, 1]).map(([a, w, d]) => corner(a, w, d));
  copper.append(tab.orientOutward());
  // The inscription panel (JULY IV MDCCLXXVI) as a darker recessed band.
  const p0 = corner(-0.35, -0.55, 1.02);
  const p1 = corner(-0.35, 0.55, 1.02);
  const p2 = corner(0.15, 0.55, 1.02);
  const p3 = corner(0.15, -0.55, 1.02);
  shade.append(new Soup().quad(p0, p1, p2, p3).orientToward(n));
  return { copper, shade };
}

function foot(): Soup {
  // The left foot stepping forward from under the hem, sandaled; the broken shackle beside it.
  const s = new Soup();
  s.append(ellipsoid([1.7, P + 0.55, 4.3], [0.85, 0.55, 1.6], 10, 6));
  s.append(tube([-0.6, P + 0.25, 4.6], [1.0, P + 0.25, 5.2], 0.22, 0.22, { segments: 6 }));
  return s;
}

function statueShapes(shapes: CollisionShape[]): void {
  // Robe and body as stacked frustums (the robe's widest section, not counting the folds).
  const ys = [0, 8, 16.5, 22.5, 26.6, 28.3];
  for (let i = 0; i + 1 < ys.length; i++) {
    const r0 = Math.max(hx(ys[i]), hz(ys[i])) * 1.05;
    const r1 = Math.max(hx(ys[i + 1]), hz(ys[i + 1])) * 1.05;
    shapes.push({ kind: 'frustum', base: [0, P + ys[i], 0], height: ys[i + 1] - ys[i], radiusBottom: r0, radiusTop: r1 });
  }
  shapes.push({ kind: 'cylinder', base: [0, P + 28.3, 0.25], radius: 2.0, height: 5.9 });
  // The crown's rays reach about 3.3 m beyond the diadem.
  shapes.push({ kind: 'frustum', base: [0, P + 32.6, 0.6], height: 3.8, radiusBottom: 4.6, radiusTop: 2.0 });
  shapes.push(beamShape(R_SHOULDER, R_WRIST, 3.4, 3.4, undefined, undefined, 0.5));
  shapes.push(beamShape([5.95, P + 17.1, 3.6], [6.45, P + 24.0, 1.55], 4.3, 1.6, undefined, undefined, 0.2));
}

function generate(): { model: Model; shapes: CollisionShape[] } {
  const model = new Model('statue-of-liberty', PALETTE);
  const shapes: CollisionShape[] = [];
  const f = fort(shapes);
  model.add(model.node('fort', [0, 0, 0]), { fort: f.fort, paving: f.paving, shadow: f.shadow }, 30);
  const fd = foundation(shapes);
  model.add(model.node('foundation', [0, FORT_TOP, 0]), { terrace: fd.terrace, shadow: fd.shadow }, 30);
  const pd = pedestal(shapes);
  model.add(model.node('pedestal', [0, PEDESTAL_BASE, 0]), { granite: pd.granite, graniteDark: pd.dark, shadow: pd.shadow }, 30);
  const statue = model.node('statue', [0, P, 0]);
  const body = robe();
  const cloak = mantle();
  model.add(model.node('robe', [0, P, 0], statue), { copper: body }, 60);
  model.add(statue, { copper: cloak }, 60);
  const h = head();
  model.add(statue, { copper: h.copper, copperShade: h.shade }, 50);
  model.add(statue, { copper: raisedArm() }, 60);
  const la = leftArmAndTablet();
  model.add(statue, { copper: la.copper, copperShade: la.shade }, 35);
  model.add(statue, { copper: foot() }, 50);
  const t = torch(shapes);
  model.add(model.node('torch', [TORCH_X, P + 42.45, TORCH_Z], statue), { copper: t.copper, gold: t.gold }, 40);
  statueShapes(shapes);
  return { model, shapes };
}

let generated: { model: Model; shapes: CollisionShape[] } | null = null;
function once(): { model: Model; shapes: CollisionShape[] } {
  generated ??= generate();
  return generated;
}

const dimensions: PublishedDimension[] = [
  { what: 'ground to the tip of the torch', valueM: 92.99, toleranceM: 0.3, measure: { kind: 'max', axis: 'y' }, source: NPS },
  { what: 'ground to the top of the pedestal', valueM: 46.94, toleranceM: 0.3, measure: { kind: 'max', axis: 'y', node: 'pedestal' }, source: NPS },
  { what: 'statue, top of the base to the torch', valueM: 46.05, toleranceM: 0.4, measure: { kind: 'extent', axis: 'y', node: 'statue' }, source: NPS },
  { what: 'pedestal height', valueM: 27.13, toleranceM: 1.2, measure: { kind: 'extent', axis: 'y', node: 'pedestal' }, source: WIKI },
  { what: 'pedestal base, 62 ft square', valueM: 18.9, toleranceM: 0.4, measure: { kind: 'extent', axis: 'x', node: 'pedestal' }, source: WIKI },
  { what: 'width of the waist (with the robe)', valueM: 10.67, toleranceM: 0.6, measure: { kind: 'extent', axis: 'x', node: 'robe' }, source: NPS },
];

const definition: LandmarkDefinition = {
  id: 'statue-of-liberty',
  anchor: { latDeg: 40.6892527, lonDeg: -74.0445319 },
  anchorNote:
    'Centre of the pedestal from its OpenStreetMap building parts (way 2296511452 and the terraces under it), ' +
    '2.7 m west and 5.9 m north of the list coordinate.',
  headingDeg: HEADING,
  headingNote:
    'The pedestal sides run at 57.0 and 147.0 degrees in OpenStreetMap; the statue faces south-east (NPS, Wikipedia), ' +
    'i.e. the 147-degree face, which is also where a point of the Fort Wood star lies.',
  build: () => once().model,
  get collision() {
    return once().shapes;
  },
  exclusion: [{ kind: 'polygon', points: STAR }],
  placement: {
    // The island is flat (4.0-5.0 m above sea level around the fort, terrain tiles).
    samples: [
      [0, 0],
      [45, 0],
      [-45, 0],
      [0, 45],
      [0, -45],
      [32, 32],
      [-32, 32],
      [32, -32],
      [-32, -32],
    ],
    rule: 'median',
    baseY: 0,
    parts: [],
  },
  sources: [
    { label: 'National Park Service: Statue of Liberty statistics (heights, arm, head, tablet, waist)', url: NPS },
    { label: 'Statue of Liberty (Wikipedia): pedestal 27.13 m, 62 ft square at the base and 39.4 ft at the top', url: WIKI },
    { label: 'National Park Service: Fort Wood, the eleven-pointed star fort under the statue', url: NPS_FORT },
    { label: 'OpenStreetMap (via OpenFreeMap tiles): pedestal, terraces and the star fort footprint', url: OSM },
  ],
  dimensions,
};

export default definition;
