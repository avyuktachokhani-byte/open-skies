/**
 * PBR (metallic-roughness) material definitions shared by the generated models.
 * Colours are written as sRGB hex and converted to linear for glTF `baseColorFactor`.
 */

export interface MaterialDef {
  /** sRGB colour, '#rrggbb'. */
  color: string;
  metallic: number;
  roughness: number;
  /** Render both faces (thin sheets such as flags or fences). */
  doubleSided?: boolean;
  /** Opacity 0..1; values below 1 switch the material to alpha blending. */
  opacity?: number;
  /** sRGB emissive colour, '#rrggbb' (lights). */
  emissive?: string;
}

export type Palette = Record<string, MaterialDef>;

/** sRGB hex -> linear RGB triple. */
export function srgbHexToLinear(hex: string): [number, number, number] {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) throw new Error(`bad colour ${hex}`);
  const v = parseInt(m[1], 16);
  const channel = (c: number): number => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return [channel((v >> 16) & 255), channel((v >> 8) & 255), channel(v & 255)];
}

/** Neutral aircraft livery: no logos, no markings. */
export const AIRCRAFT_PALETTE = {
  paintWhite: { color: '#f1f2f3', metallic: 0, roughness: 0.42 },
  paintGrey: { color: '#bfc4ca', metallic: 0, roughness: 0.5 },
  antiGlare: { color: '#2a2d32', metallic: 0, roughness: 0.85 },
  glass: { color: '#0e1319', metallic: 0.2, roughness: 0.12 },
  metal: { color: '#c9ccd1', metallic: 0.9, roughness: 0.3 },
  darkMetal: { color: '#3b3e44', metallic: 0.7, roughness: 0.5 },
  strut: { color: '#a3a7ad', metallic: 0.6, roughness: 0.45 },
  tyre: { color: '#1a1a1c', metallic: 0, roughness: 0.92 },
  propBlade: { color: '#1c1d20', metallic: 0.1, roughness: 0.55 },
} satisfies Palette;

/** General-purpose palette for buildings and monuments (extend or replace per model). */
export const LANDMARK_PALETTE = {
  stoneLight: { color: '#d9d2c3', metallic: 0, roughness: 0.85 },
  stoneWarm: { color: '#c9b08a', metallic: 0, roughness: 0.9 },
  stoneGrey: { color: '#8f9294', metallic: 0, roughness: 0.9 },
  concrete: { color: '#b4b3ae', metallic: 0, roughness: 0.88 },
  brick: { color: '#9c5a44', metallic: 0, roughness: 0.9 },
  marble: { color: '#eeece6', metallic: 0, roughness: 0.55 },
  steelPaintedBrown: { color: '#6b5847', metallic: 0.4, roughness: 0.6 },
  steel: { color: '#8d939a', metallic: 0.85, roughness: 0.4 },
  internationalOrange: { color: '#c0362c', metallic: 0.2, roughness: 0.55 },
  copperGreen: { color: '#6fa58f', metallic: 0.3, roughness: 0.6 },
  gold: { color: '#d4af37', metallic: 1, roughness: 0.3 },
  glassBlue: { color: '#4d6f8c', metallic: 0.6, roughness: 0.15 },
  glassDark: { color: '#1d2a36', metallic: 0.6, roughness: 0.12 },
  roofTile: { color: '#8c4a3a', metallic: 0, roughness: 0.8 },
  white: { color: '#f2f2f0', metallic: 0, roughness: 0.6 },
  black: { color: '#1b1b1d', metallic: 0, roughness: 0.7 },
  asphalt: { color: '#3a3b3d', metallic: 0, roughness: 0.95 },
  grass: { color: '#5f7f45', metallic: 0, roughness: 1 },
  water: { color: '#2f5d7c', metallic: 0.1, roughness: 0.2 },
} satisfies Palette;
