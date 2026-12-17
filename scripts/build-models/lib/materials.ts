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

/**
 * Fighter paint and parts: air-superiority greys as the real types wear them (approximations of
 * the published Federal Standard 595 / BS 381C paint colours named below), with no national,
 * unit or manufacturer markings. Transparent canopy glass and the emissive, translucent
 * afterburner flame are shown only by the fighters.
 */
export const FIGHTER_PALETTE = {
  ...AIRCRAFT_PALETTE,
  /** FS 36118 gunship grey (F-16 upper surfaces). */
  greyDark: { color: '#55595d', metallic: 0, roughness: 0.62 },
  /** FS 36270 medium grey (F-16 sides and lower surfaces, Typhoon overall). */
  greyMedium: { color: '#7e858b', metallic: 0, roughness: 0.6 },
  /** FS 36320 dark ghost grey (F/A-18E upper surfaces). */
  ghostDark: { color: '#6c737a', metallic: 0, roughness: 0.6 },
  /** FS 36375 light ghost grey (F/A-18E lower surfaces, F-16 radome). */
  ghostLight: { color: '#9aa1a8', metallic: 0, roughness: 0.58 },
  /** F-35 radar-absorbent coating, about FS 36170. */
  stealthGrey: { color: '#5b6065', metallic: 0.1, roughness: 0.48 },
  /** F-35 edge treatments and panel seals, a shade lighter. */
  stealthEdge: { color: '#686d72', metallic: 0.12, roughness: 0.42 },
  /** Flanker blue-greys (Su-27S scheme), light and medium. */
  flankerLight: { color: '#a9b8c4', metallic: 0, roughness: 0.6 },
  flankerMid: { color: '#7d93a6', metallic: 0, roughness: 0.6 },
  flankerDark: { color: '#5f7488', metallic: 0, roughness: 0.6 },
  /** Dielectric radome / panel grey-white. */
  radome: { color: '#c4c7c9', metallic: 0, roughness: 0.55 },
  /** Inside of the intake ducts (white / light grey on the real aircraft). */
  ductWhite: { color: '#d6d8da', metallic: 0, roughness: 0.7 },
  /** Engine face deep in the duct, and the dark nozzle liner. */
  engineFace: { color: '#1b1c1f', metallic: 0.6, roughness: 0.55 },
  /** Heat-stained titanium / Inconel nozzle flaps. */
  nozzleMetal: { color: '#6b6560', metallic: 0.85, roughness: 0.42 },
  /** Wheel-well and gear-door interiors. */
  wellWhite: { color: '#e2e4e6', metallic: 0, roughness: 0.7 },
  /** Ejection seat and cockpit tub seen through the canopy. */
  seatDark: { color: '#25272a', metallic: 0, roughness: 0.85 },
  /** Tinted canopy glass (smoke), see-through. */
  canopy: { color: '#1f2a33', metallic: 0.3, roughness: 0.06, opacity: 0.42 },
  /** F-16 gold-tinted (indium tin oxide coated) canopy. */
  canopyGold: { color: '#5a4a22', metallic: 0.45, roughness: 0.06, opacity: 0.48 },
  /**
   * Afterburner as it looks in daylight: a yellow-white core leaving the nozzle, brighter shock
   * diamonds in it and a translucent orange plume (the blue-violet tint of the core only shows at
   * night, so it is left out).
   */
  abCore: { color: '#ffe2a8', metallic: 0, roughness: 1, emissive: '#ffd890', opacity: 0.75, doubleSided: true },
  abDiamond: { color: '#fff6dc', metallic: 0, roughness: 1, emissive: '#fff3d0', opacity: 0.9 },
  abPlume: { color: '#ff8a36', metallic: 0, roughness: 1, emissive: '#ff7a24', opacity: 0.5, doubleSided: true },
  abGlow: { color: '#ffa848', metallic: 0, roughness: 1, emissive: '#ff9c38' },
} satisfies Palette;
