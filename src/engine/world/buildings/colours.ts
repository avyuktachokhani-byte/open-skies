/**
 * Facade and roof colours. Pure.
 *
 * OSM building:colour is used where it is mapped, but toned down (real facades are never the
 * saturated "blue" or "green" the tag says); buildings without it get a muted stone, render,
 * brick or concrete colour chosen deterministically from the building's id, so a city looks
 * the same on every visit. Roofs are a little darker and greyer than their facade.
 */

/** Muted facade colours (sRGB 0..255): limestone, sandstone, render, concrete, brick, glass grey. */
const FACADE_PALETTE: readonly (readonly [number, number, number])[] = [
  [217, 208, 191],
  [203, 191, 168],
  [226, 220, 207],
  [214, 210, 200],
  [185, 178, 166],
  [168, 163, 154],
  [200, 184, 154],
  [181, 159, 134],
  [158, 128, 106],
  [166, 112, 88],
  [191, 195, 196],
  [142, 150, 158],
];

/** The CSS colour names that appear in OSM building:colour, as sRGB. */
const NAMED: Readonly<Record<string, readonly [number, number, number]>> = {
  white: [255, 255, 255],
  black: [0, 0, 0],
  grey: [128, 128, 128],
  gray: [128, 128, 128],
  lightgrey: [211, 211, 211],
  lightgray: [211, 211, 211],
  darkgrey: [169, 169, 169],
  darkgray: [169, 169, 169],
  silver: [192, 192, 192],
  red: [255, 0, 0],
  darkred: [139, 0, 0],
  maroon: [128, 0, 0],
  brown: [165, 42, 42],
  sienna: [160, 82, 45],
  tan: [210, 180, 140],
  beige: [245, 245, 220],
  cream: [255, 253, 208],
  ivory: [255, 255, 240],
  wheat: [245, 222, 179],
  yellow: [255, 255, 0],
  gold: [255, 215, 0],
  orange: [255, 165, 0],
  pink: [255, 192, 203],
  salmon: [250, 128, 114],
  green: [0, 128, 0],
  darkgreen: [0, 100, 0],
  olive: [128, 128, 0],
  blue: [0, 0, 255],
  lightblue: [173, 216, 230],
  navy: [0, 0, 128],
  teal: [0, 128, 128],
  purple: [128, 0, 128],
  violet: [238, 130, 238],
};

/** Parses '#rgb', '#rrggbb' or a CSS colour name; null when not understood. */
export function parseColour(text: string): [number, number, number] | null {
  const value = text.trim().toLowerCase();
  const hex = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/.exec(value);
  if (hex !== null) {
    const digits = hex[1];
    if (digits.length === 3) {
      return [0, 1, 2].map((i) => parseInt(digits[i] + digits[i], 16)) as [number, number, number];
    }
    return [0, 2, 4].map((i) => parseInt(digits.slice(i, i + 2), 16)) as [number, number, number];
  }
  const named = NAMED[value.replace(/[\s_-]/g, '')];
  return named === undefined ? null : [named[0], named[1], named[2]];
}

/** A 32-bit hash of a building's identity (feature id and polygon index). */
export function buildingHash(featureId: number, part: number): number {
  let h = Math.imul((featureId % 4294967296) >>> 0, 0x9e3779b1) ^ Math.imul(Math.floor(featureId / 4294967296), 0x85ebca77);
  h ^= Math.imul(part + 1, 0xc2b2ae3d);
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16;
  return h >>> 0;
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) {
    return [0, 0, l];
  }
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === r) {
    h = (g - b) / d + (g < b ? 6 : 0);
  } else if (max === g) {
    h = (b - r) / d + 2;
  } else {
    h = (r - g) / d + 4;
  }
  return [h / 6, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) {
    return [l, l, l];
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const channel = (t: number) => {
    let u = t;
    if (u < 0) u += 1;
    if (u > 1) u -= 1;
    if (u < 1 / 6) return p + (q - p) * 6 * u;
    if (u < 1 / 2) return q;
    if (u < 2 / 3) return p + (q - p) * (2 / 3 - u) * 6;
    return p;
  };
  return [channel(h + 1 / 3), channel(h), channel(h - 1 / 3)];
}

/** Facade and roof colours (sRGB 0..255) of one building. */
export interface BuildingColours {
  facade: [number, number, number];
  roof: [number, number, number];
}

/**
 * Colours for a building: its OSM colour toned down (saturation at most 0.25, lightness 0.4 to
 * 0.82, 40 % blended towards the palette), else a palette colour; with a small lightness
 * variation from the hash so that neighbours differ.
 */
export function buildingColours(colour: string | null, hash: number): BuildingColours {
  const pick = FACADE_PALETTE[hash % FACADE_PALETTE.length];
  const parsed = colour === null ? null : parseColour(colour);
  let r = pick[0] / 255;
  let g = pick[1] / 255;
  let b = pick[2] / 255;
  if (parsed !== null) {
    const [h, s, l] = rgbToHsl(parsed[0] / 255, parsed[1] / 255, parsed[2] / 255);
    const [mr, mg, mb] = hslToRgb(h, Math.min(s, 0.25), Math.min(Math.max(l, 0.4), 0.82));
    r = mr * 0.6 + r * 0.4;
    g = mg * 0.6 + g * 0.4;
    b = mb * 0.6 + b * 0.4;
  }
  // +-7 % lightness, from bits the palette choice did not use.
  const jitter = 0.93 + (((hash >>> 8) & 0xff) / 255) * 0.14;
  const facade: [number, number, number] = [r, g, b].map((c) => Math.round(Math.min(c * jitter, 1) * 255)) as [
    number,
    number,
    number,
  ];
  const grey = (facade[0] + facade[1] + facade[2]) / 3;
  const roof: [number, number, number] = facade.map((c) => Math.round((c * 0.7 + grey * 0.3) * 0.8)) as [
    number,
    number,
    number,
  ];
  return { facade, roof };
}
