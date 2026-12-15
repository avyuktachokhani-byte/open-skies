/**
 * The four weather presets (owner's spec: "Weather presets (clear, scattered clouds, overcast,
 * haze) with cloud layers, and wind that affects the aircraft"). Pure data.
 *
 * Heights of cloud layers and of the haze layer are above the ground of the region the player
 * is flying over (the weather system averages the terrain around the aircraft), because that is
 * how real cloud bases behave: a cumulus base is set by how high a rising thermal must climb to
 * condense, measured from the ground it started from.
 *
 * Values are typical of the conditions they name (METAR-style): scattered = 3-4 oktas of fair
 * weather cumulus with bases near 4 000 ft; overcast = a stratus / stratocumulus deck, 8 oktas;
 * haze = a calm high-pressure day with a hazy boundary layer under an inversion.
 */

export const WEATHER_PRESET_IDS = ['clear', 'scattered', 'overcast', 'haze'] as const;
export type WeatherPresetId = (typeof WEATHER_PRESET_IDS)[number];

export type CloudKind = 'cumulus' | 'stratus';

export interface CloudLayerSpec {
  kind: CloudKind;
  /** Cloud base above the regional ground, metres. */
  baseAglM: number;
  /** Cloud tops above the regional ground, metres. */
  topAglM: number;
  /** Sky cover 0..1 (oktas / 8). */
  coverage: number;
}

export interface WindSpec {
  /** Direction the surface wind (10 m) blows FROM, degrees true. */
  surfaceFromDeg: number;
  /** Mean wind speed 10 m above the ground, m/s. */
  surfaceSpeedMs: number;
  /** Mean wind speed at 3 000 m above the ground, m/s. */
  speedAt3kmMs: number;
  /** Mean wind speed at 10 000 m (airliner cruise), m/s. */
  speedAt10kmMs: number;
  /**
   * How far the wind turns clockwise (northern hemisphere; anticlockwise in the southern) from
   * the surface to the top of the boundary layer, degrees (friction veer, typically 20-40 over land).
   */
  veerDeg: number;
  /** Gusts: peak relative change of the mean speed near the ground (0.25 = +-25 %). */
  gustFraction: number;
  /** Turbulence intensity 0..1 handed to the flight model's gust model in the boundary layer. */
  turbulence: number;
}

export interface WeatherPreset {
  id: WeatherPresetId;
  label: string;
  /** One line for the panel. */
  description: string;
  /** Meteorological visibility in the haze layer, metres. */
  visibilityM: number;
  /** Top of the hazy boundary layer above the regional ground, metres; clearer air above. */
  hazeTopAglM: number;
  /** Visibility above the haze layer (and above all cloud), metres. */
  visibilityAloftM: number;
  /** 0..1: how much the haze colour is whitened / greyed (0 = blue-grey, 1 = milky white). */
  hazeWhiteness: number;
  /** 0..1: daylight reaching the ground through the cloud (1 = full sun). */
  sunlight: number;
  layers: readonly CloudLayerSpec[];
  wind: WindSpec;
}

const KT = 1852 / 3600;

export const WEATHER_PRESETS: Record<WeatherPresetId, WeatherPreset> = {
  clear: {
    id: 'clear',
    label: 'Clear',
    description: 'Sunshine, no cloud, good visibility; light westerly wind.',
    visibilityM: 45_000,
    hazeTopAglM: 1_500,
    visibilityAloftM: 120_000,
    hazeWhiteness: 0,
    sunlight: 1,
    layers: [],
    wind: {
      surfaceFromDeg: 270,
      surfaceSpeedMs: 7 * KT,
      speedAt3kmMs: 18 * KT,
      speedAt10kmMs: 45 * KT,
      veerDeg: 25,
      gustFraction: 0.15,
      turbulence: 0.06,
    },
  },
  scattered: {
    id: 'scattered',
    label: 'Scattered clouds',
    description: 'Fair-weather cumulus around 4 000 ft, bumpy below them; fresh south-westerly.',
    visibilityM: 30_000,
    hazeTopAglM: 1_200,
    visibilityAloftM: 90_000,
    hazeWhiteness: 0.15,
    sunlight: 0.95,
    layers: [{ kind: 'cumulus', baseAglM: 1_200, topAglM: 2_300, coverage: 0.4 }],
    wind: {
      surfaceFromDeg: 230,
      surfaceSpeedMs: 12 * KT,
      speedAt3kmMs: 25 * KT,
      speedAt10kmMs: 60 * KT,
      veerDeg: 30,
      gustFraction: 0.3,
      turbulence: 0.22,
    },
  },
  overcast: {
    id: 'overcast',
    label: 'Overcast',
    description: 'A grey cloud deck from 3 000 to 6 000 ft; sunshine above it; southerly wind.',
    visibilityM: 12_000,
    hazeTopAglM: 900,
    visibilityAloftM: 80_000,
    hazeWhiteness: 0.6,
    sunlight: 0.35,
    layers: [{ kind: 'stratus', baseAglM: 900, topAglM: 1_800, coverage: 1 }],
    wind: {
      surfaceFromDeg: 190,
      surfaceSpeedMs: 15 * KT,
      speedAt3kmMs: 32 * KT,
      speedAt10kmMs: 75 * KT,
      veerDeg: 30,
      gustFraction: 0.25,
      turbulence: 0.15,
    },
  },
  haze: {
    id: 'haze',
    label: 'Haze',
    description: 'Calm and milky: 4 km visibility below an inversion near 5 000 ft.',
    visibilityM: 4_000,
    hazeTopAglM: 1_600,
    visibilityAloftM: 60_000,
    hazeWhiteness: 0.8,
    sunlight: 0.8,
    layers: [],
    wind: {
      surfaceFromDeg: 60,
      surfaceSpeedMs: 4 * KT,
      speedAt3kmMs: 10 * KT,
      speedAt10kmMs: 30 * KT,
      veerDeg: 15,
      gustFraction: 0.1,
      turbulence: 0.04,
    },
  },
};

export function isWeatherPresetId(value: unknown): value is WeatherPresetId {
  return typeof value === 'string' && (WEATHER_PRESET_IDS as readonly string[]).includes(value);
}

/**
 * Visibility seen from `aglM` above the regional ground, metres: the preset's value inside the
 * haze layer, blending to the clearer air above its top over a few hundred metres.
 */
export function visibilityAt(preset: WeatherPreset, aglM: number): number {
  const blend = smoothstep(preset.hazeTopAglM - 200, preset.hazeTopAglM + 400, aglM);
  // Interpolate the extinction (1 / visibility), which is what actually adds up along a ray.
  const extinction = (1 - blend) / preset.visibilityM + blend / preset.visibilityAloftM;
  return 1 / extinction;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 === edge0) {
    return x < edge0 ? 0 : 1;
  }
  const t = Math.min(Math.max((x - edge0) / (edge1 - edge0), 0), 1);
  return t * t * (3 - 2 * t);
}
