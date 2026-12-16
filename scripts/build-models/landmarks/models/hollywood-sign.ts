/**
 * The Hollywood Sign, Mount Lee, Los Angeles (1923 as "HOLLYWOODLAND", rebuilt in steel in
 * 1978): nine white letters 13.7 m (45 ft) tall and 9.4-11.9 m (31-39 ft) wide, 137.2 m
 * (450 ft) from the H to the D, on the steep south face of Mount Lee at about 481 m (1,578 ft)
 * above sea level. Each letter is a flat sheet-steel face on a frame of columns, girts and
 * raking braces anchored in the slope behind it.
 *
 * Model frame: +Z is the way the letters face (south, down the slope toward Hollywood), so +X
 * is east and the word reads from -X to +X; the origin is the middle of the sign at the foot of
 * the letters. Every letter is its own node, set on the ground measured under it.
 */
import { Model } from '../../lib/model';
import { box, extrude } from '../../lib/primitives';
import { Soup } from '../../lib/soup';
import type { V3 } from '../../lib/vec';
import { beam, boxShape } from '../parts';
import type { CollisionShape, LandmarkDefinition, LandmarkPart, PublishedDimension } from '../types';

const PALETTE = {
  /**
   * The sheet-steel faces, repainted bright white (the 1978 sign and its 2005 and 2012 repaints):
   * full white, semi-gloss, so the faces read white in the sun and a light grey in shade rather
   * than the mid grey a 0.96 albedo with a matte finish gave in the app.
   */
  white: { color: '#ffffff', metallic: 0, roughness: 0.42 },
  /** The galvanised frames behind. */
  steel: { color: '#7d8084', metallic: 0.5, roughness: 0.6 },
  concrete: { color: '#a7a39a', metallic: 0, roughness: 0.9 },
};

const WIKI = 'https://en.wikipedia.org/wiki/Hollywood_Sign';
const OSM = 'https://www.openstreetmap.org/node/3204926589';

/** Letter height (45 ft: the infobox; the 1978 section says 44 ft). */
const H = 13.7;
/** From the left edge of the H to the right edge of the D (450 ft). */
const LENGTH = 137.2;
/** Stroke width of the letters. */
const S = 2.5;
/** Thickness of a letter face. */
const T = 0.3;

type Outline = [number, number][];
interface Glyph {
  char: string;
  width: number;
  outline: Outline;
  holes: Outline[];
}

/** Rounded rectangle (u0..u1, v0..v1) with per-corner radii [bottom-left, bottom-right, top-right, top-left], counter-clockwise. */
function rounded(u0: number, v0: number, u1: number, v1: number, r: [number, number, number, number], seg = 6): Outline {
  const out: Outline = [];
  const corner = (cu: number, cv: number, radius: number, a0: number): void => {
    for (let i = 0; i <= seg; i++) {
      const a = a0 + (i / seg) * (Math.PI / 2);
      out.push([cu + Math.cos(a) * radius, cv + Math.sin(a) * radius]);
    }
  };
  const [bl, br, tr, tl] = r;
  if (bl > 0) corner(u0 + bl, v0 + bl, bl, Math.PI);
  else out.push([u0, v0]);
  if (br > 0) corner(u1 - br, v0 + br, br, -Math.PI / 2);
  else out.push([u1, v0]);
  if (tr > 0) corner(u1 - tr, v1 - tr, tr, 0);
  else out.push([u1, v1]);
  if (tl > 0) corner(u0 + tl, v1 - tl, tl, Math.PI / 2);
  else out.push([u0, v1]);
  return out;
}

function glyph(char: string): Glyph {
  switch (char) {
    case 'H': {
      const w = 11.0;
      const outline: Outline = [
        [0, 0],
        [S, 0],
        [S, 5.9],
        [w - S, 5.9],
        [w - S, 0],
        [w, 0],
        [w, H],
        [w - S, H],
        [w - S, 8.4],
        [S, 8.4],
        [S, H],
        [0, H],
      ];
      return { char, width: w, outline, holes: [] };
    }
    case 'O': {
      const w = 11.9;
      const r = 4.9;
      return {
        char,
        width: w,
        outline: rounded(0, 0, w, H, [r, r, r, r]),
        holes: [rounded(S, S, w - S, H - S, [r - S, r - S, r - S, r - S])],
      };
    }
    case 'L': {
      const w = 9.4;
      const outline: Outline = [
        [0, 0],
        [w, 0],
        [w, S],
        [S, S],
        [S, H],
        [0, H],
      ];
      return { char, width: w, outline, holes: [] };
    }
    case 'Y': {
      const w = 11.5;
      // The arms meet the stem at 6.2 m; a = horizontal width of an arm.
      const a = 3.1;
      const stemTop = 6.2;
      const t = (w / 2 - a) / (w / 2 - S / 2);
      const crotch = H - (H - stemTop) * t;
      const outline: Outline = [
        [w / 2 - S / 2, 0],
        [w / 2 + S / 2, 0],
        [w / 2 + S / 2, stemTop],
        [w, H],
        [w - a, H],
        [w / 2, crotch],
        [a, H],
        [0, H],
        [w / 2 - S / 2, stemTop],
      ];
      return { char, width: w, outline, holes: [] };
    }
    case 'W': {
      // Two Vs: four strokes, the middle peak at full height.
      const w = 11.9;
      const a = 2.6;
      const b = 1.8;
      const bl0 = w * 0.25 - b / 2;
      const bl1 = w * 0.25 + b / 2;
      const br0 = w * 0.75 - b / 2;
      const br1 = w * 0.75 + b / 2;
      const notch = H * (1 - a / 2 / (w / 2 + a / 2 - bl1));
      const tv = (w / 2 - (3 * a) / 2) / (b + w / 2 - (3 * a) / 2);
      const valleyV = H * (1 - tv);
      const valleyU = w - a + tv * (br0 - w + a);
      const outline: Outline = [
        [0, H],
        [bl0, 0],
        [bl1, 0],
        [w / 2, notch],
        [br0, 0],
        [br1, 0],
        [w, H],
        [w - a, H],
        [valleyU, valleyV],
        [w / 2 + a / 2, H],
        [w / 2 - a / 2, H],
        [w - valleyU, valleyV],
        [a, H],
      ];
      return { char, width: w, outline, holes: [] };
    }
    case 'D': {
      const w = 11.0;
      const r = 4.6;
      return {
        char,
        width: w,
        outline: rounded(0, 0, w, H, [0, r, r, 0]),
        holes: [rounded(S, S, w - S, H - S, [0, r - S, r - S, 0])],
      };
    }
    default:
      throw new Error(`no glyph for ${char}`);
  }
}

const WORD = 'HOLLYWOOD';
const GLYPHS = [...WORD].map(glyph);
const GAP = (LENGTH - GLYPHS.reduce((acc, g) => acc + g.width, 0)) / (GLYPHS.length - 1);

/** Left edge (x) of each letter. */
const LEFT: number[] = [];
{
  let x = -LENGTH / 2;
  for (const g of GLYPHS) {
    LEFT.push(x);
    x += g.width + GAP;
  }
}
const NAMES = GLYPHS.map((g, i) => `${g.char}${i + 1}`);

/**
 * How far each letter stands forward (+) or back (-) of the line through the origin: the sign
 * follows the contour of the hillside. These are the 481 m contour of the elevation data at each
 * letter (-4.4, 1.6, 9.1, 11.3, 7.9, 1.2, -0.8, -2.8, 0.3 m), smoothed over three letters, so
 * the letters stand within about 2 m of one height along a gentle curve.
 */
const LETTER_Z = [-1.4, 2.1, 7.3, 9.4, 6.8, 2.8, -0.8, -1.1, -1.3];

/** The letter face: the outline in (u, v) extruded through z0 -T/2 .. z0 + T/2. */
function face(g: Glyph, x0: number, z0: number): Soup {
  return extrude(g.outline, -T / 2, T / 2, g.holes)
    .map(([u, z, v]): V3 => [x0 + u, v, z0 - z])
    .orientOutward();
}

/** Columns behind the strokes of a letter, (u, top), and the heights of the girts between them. */
function supports(g: Glyph): { columns: [number, number][]; girts: number[] } {
  const w = g.width;
  switch (g.char) {
    case 'H':
      return { columns: [[S / 2, H - 0.6], [w - S / 2, H - 0.6]], girts: [7.15] };
    case 'O':
      return { columns: [[S * 0.7, H - 3], [w - S * 0.7, H - 3]], girts: [1.2, H - 1.2] };
    case 'L':
      return { columns: [[S / 2, H - 0.6], [w - 0.9, S - 0.3]], girts: [1.2] };
    case 'Y':
      return { columns: [[w / 2, 9.0]], girts: [] };
    case 'W':
      return { columns: [[w * 0.25, 2.6], [w * 0.75, 2.6]], girts: [1.2] };
    case 'D':
      return { columns: [[S / 2, H - 0.6], [w - S * 0.7, H - 3]], girts: [1.2, H - 1.2] };
    default:
      return { columns: [], girts: [] };
  }
}

/**
 * The frame behind a letter: columns from below the ground up behind the strokes, girts, and
 * raking braces down to footings in the slope behind (the ground rises to the north).
 */
function frame(g: Glyph, x0: number, z0: number, steel: Soup, concrete: Soup): void {
  const z = z0 - T / 2 - 0.25;
  const { columns, girts } = supports(g);
  for (const [u, top] of columns) {
    const x = x0 + u;
    steel.append(box([x - 0.2, -4, z - 0.2], [x + 0.2, top, z + 0.2]));
    concrete.append(box([x - 0.6, -4, z - 0.6], [x + 0.6, 0.4, z + 0.6]));
    if (top < 5) continue;
    // Raking brace from two-thirds up the column to a footing 7 m behind, in the slope.
    steel.append(beam([x, top * 0.62, z - 0.2], [x, -1.5, z - 7.5], 0.3, 0.3, true));
    concrete.append(box([x - 0.7, -3, z - 8.3], [x + 0.7, 0.6, z - 6.9]));
  }
  if (columns.length < 2) return;
  const xa = x0 + columns[0][0];
  const xb = x0 + columns[columns.length - 1][0];
  for (const v of girts) steel.append(box([xa - 0.3, v - 0.15, z - 0.45], [xb + 0.3, v + 0.15, z - 0.2]));
}

function generate(): { model: Model; shapes: CollisionShape[] } {
  const model = new Model('hollywood-sign', PALETTE);
  const shapes: CollisionShape[] = [];
  GLYPHS.forEach((g, i) => {
    const x0 = LEFT[i];
    const z0 = LETTER_Z[i];
    const node = model.node(NAMES[i], [x0 + g.width / 2, 0, z0]);
    const steel = new Soup();
    const concrete = new Soup();
    frame(g, x0, z0, steel, concrete);
    model.add(node, { white: face(g, x0, z0), steel, concrete }, 30);
    shapes.push(boxShape([x0, -1, z0 - T / 2 - 0.7], [x0 + g.width, H, z0 + T / 2], NAMES[i]));
  });
  return { model, shapes };
}

let generated: { model: Model; shapes: CollisionShape[] } | null = null;
function once(): { model: Model; shapes: CollisionShape[] } {
  generated ??= generate();
  return generated;
}

/** Each letter on the lowest ground under its foot (the slope falls away in front of it). */
const PARTS: LandmarkPart[] = GLYPHS.map((g, i) => ({
  node: NAMES[i],
  samples: [
    [LEFT[i] + 0.8, LETTER_Z[i]],
    [LEFT[i] + g.width / 2, LETTER_Z[i]],
    [LEFT[i] + g.width - 0.8, LETTER_Z[i]],
  ],
  rule: 'min',
  baseY: 0,
}));

const dimensions: PublishedDimension[] = [
  { what: 'letter height (45 ft)', valueM: H, toleranceM: 0.4, measure: { kind: 'max', axis: 'y', node: 'H1' }, source: WIKI },
  { what: 'letter height (45 ft), the last D', valueM: H, toleranceM: 0.4, measure: { kind: 'max', axis: 'y', node: 'D9' }, source: WIKI },
  { what: 'length of the sign (450 ft)', valueM: LENGTH, toleranceM: 1, measure: { kind: 'extent', axis: 'x' }, source: WIKI },
  { what: 'widest letter (39 ft)', valueM: 11.9, toleranceM: 0.3, measure: { kind: 'extent', axis: 'x', node: 'O2' }, source: WIKI },
  { what: 'narrowest letter (31 ft)', valueM: 9.4, toleranceM: 0.3, measure: { kind: 'extent', axis: 'x', node: 'L3' }, source: WIKI },
];

const definition: LandmarkDefinition = {
  id: 'hollywood-sign',
  anchor: { latDeg: 34.1340991, lonDeg: -118.321652 },
  anchorNote:
    'The OpenStreetMap node of the sign (3204926589, tourism=attraction), 14 m west of the list coordinate and 6 m from ' +
    "Wikipedia's coordinate; the ground there is at 481 m above sea level in the elevation data, the sign's published elevation.",
  headingDeg: 180,
  headingNote:
    'The letters face south, down the slope toward Hollywood. The 481 m contour through the sign in the elevation data runs ' +
    'east-west within 1 degree over the 137 m of the sign (no outline of the letters is mapped in OpenStreetMap).',
  build: () => once().model,
  get collision() {
    return once().shapes;
  },
  exclusion: [
    {
      kind: 'polygon',
      points: [
        [-72, -14],
        [72, -14],
        [72, 14],
        [-72, 14],
      ],
    },
  ],
  placement: {
    samples: [
      [-20, 0],
      [0, 0],
      [20, 0],
    ],
    rule: 'min',
    baseY: 0,
    parts: PARTS,
  },
  sources: [
    { label: 'Hollywood Sign (Wikipedia): letters 45 ft (13.7 m) tall, 31-39 ft wide, 450 ft long, 1,578 ft elevation, steel on concrete footings', url: WIKI },
    { label: 'OpenStreetMap: the sign node (position)', url: OSM },
  ],
  dimensions,
};

export default definition;
