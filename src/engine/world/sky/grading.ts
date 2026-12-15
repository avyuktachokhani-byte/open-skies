/**
 * Colours of the light by time of day and weather: the scene grade (exposure and tint), the
 * colour of distance haze and of cloud. Pure; AtmosphereFx and the cloud layers apply them.
 *
 * Night is "dark but usable": Cesium already keeps 30 % ambient light on the night side of the
 * globe; the grade takes that down to about a tenth of daylight with a blue tint (scotopic
 * vision sees moonlit country in blue-greys), so terrain, coastlines and the horizon stay
 * readable under the stars.
 */
import { daylightFactor } from './solar';

export type Rgb = [number, number, number];

/** Exposure multiplier at full night (before Cesium's own 30 % night ambient). */
export const NIGHT_EXPOSURE = 0.33;

const NIGHT_TINT: Rgb = [0.6, 0.72, 1];
/** Warm low-sun light, scaled to unit luminance so it shifts colour without changing exposure. */
const GOLDEN_TINT: Rgb = unitLuminance([1, 0.84, 0.66]);

function unitLuminance([r, g, b]: Rgb): Rgb {
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return [r / y, g / y, b / y];
}

export interface SceneGrade {
  /** Per-channel multiplier: exposure x tint. */
  grade: Rgb;
  /** 0..1 blend towards grey (overcast, night). */
  desaturate: number;
}

/** 0..1: strength of the low-sun "golden hour" colouring (peaks with the sun just above the horizon). */
export function goldenHour(sunElevationDeg: number): number {
  if (sunElevationDeg <= -5 || sunElevationDeg >= 14) {
    return 0;
  }
  return sunElevationDeg < 2 ? (sunElevationDeg + 5) / 7 : 1 - (sunElevationDeg - 2) / 12;
}

function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/**
 * 0..1 share of the day exposure. Cesium's sky and globe shading already dim as the sun sinks,
 * so the grade only starts to darken once the sun is down: about 0.8 at the end of civil
 * twilight (-6 degrees), full night below nautical twilight (-12).
 */
function twilightExposure(sunElevationDeg: number): number {
  const x = Math.min(Math.max((sunElevationDeg + 13) / 12, 0), 1);
  return x * x * (3 - 2 * x);
}

/**
 * @param sunElevationDeg sun above the camera's horizon.
 * @param sunlight 0..1 share of direct sunlight that gets through the cloud (weather).
 */
export function sceneGrade(sunElevationDeg: number, sunlight: number): SceneGrade {
  const day = twilightExposure(sunElevationDeg);
  const exposure = (NIGHT_EXPOSURE + (1 - NIGHT_EXPOSURE) * day) * (0.72 + 0.28 * sunlight);
  let tint = mix(NIGHT_TINT, [1, 1, 1], day);
  tint = mix(tint, GOLDEN_TINT, 0.6 * goldenHour(sunElevationDeg) * sunlight);
  return {
    grade: [exposure * tint[0], exposure * tint[1], exposure * tint[2]],
    desaturate: Math.min(0.6, 0.3 * (1 - sunlight) + 0.35 * (1 - day)),
  };
}

/**
 * Colour distant things fade to.
 * @param whiteness 0 = clean blue-grey air, 1 = milky haze.
 */
export function hazeColor(sunElevationDeg: number, whiteness: number, sunlight: number): Rgb {
  const day = daylightFactor(sunElevationDeg);
  let colour = mix([0.68, 0.77, 0.89], [0.84, 0.84, 0.82], whiteness);
  colour = mix(colour, [0.66, 0.68, 0.7], 1 - sunlight);
  colour = mix(colour, [0.96, 0.74, 0.56], 0.7 * goldenHour(sunElevationDeg) * sunlight);
  const level = 0.05 + 0.95 * day;
  return [colour[0] * level, colour[1] * level, colour[2] * level];
}

export type CloudSide = 'top' | 'bottom' | 'inside';

/** Colour of cloud: sunlit tops, grey bases, the inside of a cloud. */
export function cloudColor(sunElevationDeg: number, side: CloudSide, sunlight: number): Rgb {
  const day = daylightFactor(sunElevationDeg);
  const base: Rgb = side === 'top' ? [0.98, 0.98, 0.99] : side === 'bottom' ? [0.6, 0.62, 0.66] : [0.82, 0.83, 0.85];
  const lit = side === 'top' ? 1 : 0.65 + 0.35 * sunlight;
  const colour = mix(base, [1, 0.78, 0.6], 0.55 * goldenHour(sunElevationDeg) * (side === 'bottom' ? 0.5 : 1));
  const level = (0.04 + 0.96 * day) * lit;
  return [colour[0] * level, colour[1] * level, colour[2] * level];
}
