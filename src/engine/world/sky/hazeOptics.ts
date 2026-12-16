/**
 * Optics of the haze the atmosphere pass (atmosphereFx.ts) draws: how much air lies between the
 * camera and a pixel, on a round Earth. Pure; the GLSL in atmosphereFx.ts is a line-by-line
 * transcription of `skyDepth` and `surfaceDepth` below, and tests/unit/environment/hazeOptics.test.ts
 * checks the maths (continuity in view elevation and camera height, sky against terrain at the
 * horizon, Koschmieder's law near the ground).
 *
 * The air is two exponential layers above the weather's reference ground (the terrain the
 * weather system averages around the aircraft):
 *   - boundary-layer haze (aerosol), scale height about 60 % of the preset's haze top, so the
 *     haze is thick near the ground, thins through the inversion and is gone a few kilometres up;
 *   - clear air (molecules and background aerosol), scale height 8 km, as clear as the preset's
 *     `visibilityAloftM` at the haze top and clearer still higher up.
 * Their sum at the reference ground is the preset's `visibilityM` (Koschmieder: 3.912 / extinction).
 *
 * Optical depth is integrated along the real (straight) line of sight over the curved Earth:
 *   - towards the sky, out to space, with Schüler's approximation of the Chapman function
 *     (GPU Pro 3, 2012) for an exponential atmosphere, including rays that dip past their lowest
 *     point first. It is continuous in view elevation and camera height: the sky just above the
 *     horizon is seen through the whole grazing haze layer, the zenith through a thin column;
 *   - towards terrain and objects, over the measured distance, in up to MAX_SEGMENTS pieces whose
 *     end heights are exact and between which the density is integrated as an exponential (the
 *     Chapman approximation is accurate for a whole ray but not for the difference of two).
 * A ray towards terrain at the horizon and a ray towards the sky just above it pass through the
 * same grazing haze, so the two meet without an edge.
 */

/** Mean Earth radius: the curvature the haze geometry uses, metres. */
export const EARTH_RADIUS_M = 6_371_000;
/** Scale height of the clear air above the haze, metres (the molecular atmosphere's, about 8 km). */
export const ALOFT_SCALE_HEIGHT_M = 8_000;
/** The boundary-layer haze's scale height as a share of the preset's haze top. */
export const HAZE_SCALE_SHARE = 0.6;
/** Lower bound of the haze scale height, metres. */
export const MIN_HAZE_SCALE_HEIGHT_M = 250;
/** Longest piece a line of sight to a surface is integrated in, metres. */
export const SEGMENT_M = 25_000;
/** Most pieces per line of sight (8 x 25 km covers the horizon from airliner heights). */
export const MAX_SEGMENTS = 8;
/** Exponents are clamped here so densities cannot overflow 32-bit floats in the shader. */
export const MAX_EXPONENT = 30;
/** Koschmieder's constant: ln(1 / 0.02), contrast threshold 2 %. */
export const KOSCHMIEDER = 3.912;

/** Extinction coefficients (1/m) at the reference ground and scale heights (m) of the two layers. */
export interface HazeProfile {
  hazeExtinction: number;
  hazeScaleHeightM: number;
  aloftExtinction: number;
  aloftScaleHeightM: number;
}

/** What the profile is built from (a weather preset's haze fields). */
export interface HazeSpec {
  /** Visibility at the reference ground, metres. */
  visibilityM: number;
  /** Top of the hazy boundary layer above the reference ground, metres. */
  hazeTopAglM: number;
  /** Visibility just above the haze layer, metres. */
  visibilityAloftM: number;
}

/** Koschmieder: extinction coefficient (1/m) for a meteorological visibility (2 % contrast). */
export function extinctionForVisibility(visibilityM: number): number {
  return KOSCHMIEDER / Math.max(visibilityM, 1);
}

export function hazeProfile(spec: HazeSpec): HazeProfile {
  const aloftScaleHeightM = ALOFT_SCALE_HEIGHT_M;
  const aloftExtinction = extinctionForVisibility(spec.visibilityAloftM) * Math.exp(spec.hazeTopAglM / aloftScaleHeightM);
  return {
    hazeExtinction: Math.max(extinctionForVisibility(spec.visibilityM) - aloftExtinction, 0),
    hazeScaleHeightM: Math.max(spec.hazeTopAglM * HAZE_SCALE_SHARE, MIN_HAZE_SCALE_HEIGHT_M),
    aloftExtinction,
    aloftScaleHeightM,
  };
}

/** Extinction (1/m) at `altitudeM` above the reference ground. */
export function extinctionAt(profile: HazeProfile, altitudeM: number): number {
  return (
    profile.hazeExtinction * density(altitudeM, profile.hazeScaleHeightM) +
    profile.aloftExtinction * density(altitudeM, profile.aloftScaleHeightM)
  );
}

/** Density relative to the reference ground, exp(-a / H), clamped against overflow. */
export function density(altitudeM: number, scaleHeightM: number): number {
  return Math.exp(Math.min(-altitudeM / scaleHeightM, MAX_EXPONENT));
}

/** Schüler's Chapman approximation for a ray at or above the horizontal (mu = cos zenith >= 0). */
export function chapmanUp(radiusM: number, mu: number, scaleHeightM: number): number {
  const c = Math.sqrt((Math.PI / 2) * (radiusM / scaleHeightM));
  return c / ((c - 1) * mu + 1);
}

/**
 * Optical depth of a unit-extinction exponential layer from a point (distance from the Earth's
 * centre `radiusM`, `altitudeM` above the reference) out to space along a direction whose cosine
 * with the local vertical is `mu`. A downward ray (mu < 0) passes its lowest point first.
 */
export function unitDepthToSpace(radiusM: number, altitudeM: number, mu: number, scaleHeightM: number): number {
  if (mu >= 0) {
    return scaleHeightM * density(altitudeM, scaleHeightM) * chapmanUp(radiusM, mu, scaleHeightM);
  }
  // Height lost down to the lowest point, r (1 - sin zenith), written without cancellation.
  const drop = (radiusM * mu * mu) / (1 + Math.sqrt(Math.max(1 - mu * mu, 0)));
  const lowestRadius = radiusM - drop;
  const grazing =
    2 * scaleHeightM * density(altitudeM - drop, scaleHeightM) * Math.sqrt((Math.PI / 2) * (lowestRadius / scaleHeightM));
  return Math.max(grazing - scaleHeightM * density(altitudeM, scaleHeightM) * chapmanUp(radiusM, -mu, scaleHeightM), 0);
}

/**
 * Optical depth of a unit-extinction exponential layer over the first `distanceM` metres of a ray
 * (same arguments as unitDepthToSpace). Heights of the piece ends are exact; between them the
 * height is taken as linear, which is within a few metres of the true curve for 25 km pieces.
 */
export function unitDepthAlong(radiusM: number, altitudeM: number, mu: number, distanceM: number, scaleHeightM: number): number {
  const pieces = Math.min(Math.max(Math.ceil(distanceM / SEGMENT_M), 1), MAX_SEGMENTS);
  const step = distanceM / pieces;
  let total = 0;
  let previousAltitude = altitudeM;
  let previousDensity = density(altitudeM, scaleHeightM);
  for (let i = 1; i <= pieces; i += 1) {
    const s = step * i;
    const rise = 2 * radiusM * mu * s + s * s;
    const radius = Math.sqrt(radiusM * radiusM + rise);
    const altitude = altitudeM + rise / (radiusM + radius);
    const d = density(altitude, scaleHeightM);
    const x = (altitude - previousAltitude) / scaleHeightM;
    // Integral of exp over the piece: step * (d0 - d1) / x, by its series where x is tiny.
    total += Math.abs(x) < 1e-3 ? step * previousDensity * (1 - 0.5 * x) : (step * (previousDensity - d)) / x;
    previousAltitude = altitude;
    previousDensity = d;
  }
  return total;
}

/** Where the camera is, for the haze: distance from the Earth's centre and height above the reference. */
export interface HazeViewpoint {
  radiusM: number;
  altitudeM: number;
}

export function hazeViewpoint(cameraHeightM: number, referenceHeightM: number): HazeViewpoint {
  return { radiusM: EARTH_RADIUS_M + cameraHeightM, altitudeM: cameraHeightM - referenceHeightM };
}

/**
 * Optical depth towards the sky. Cesium's sky already shows the clear air, so only
 * `aloftShare` of the clear-air layer is added to it (all of the haze layer is).
 */
export function skyDepth(profile: HazeProfile, view: HazeViewpoint, mu: number, aloftShare: number): number {
  return (
    profile.hazeExtinction * unitDepthToSpace(view.radiusM, view.altitudeM, mu, profile.hazeScaleHeightM) +
    aloftShare * profile.aloftExtinction * unitDepthToSpace(view.radiusM, view.altitudeM, mu, profile.aloftScaleHeightM)
  );
}

/** Optical depth towards a surface `distanceM` away. */
export function surfaceDepth(profile: HazeProfile, view: HazeViewpoint, mu: number, distanceM: number): number {
  return (
    profile.hazeExtinction * unitDepthAlong(view.radiusM, view.altitudeM, mu, distanceM, profile.hazeScaleHeightM) +
    profile.aloftExtinction * unitDepthAlong(view.radiusM, view.altitudeM, mu, distanceM, profile.aloftScaleHeightM)
  );
}

/**
 * Cosine of the view ray with the local vertical at which a ray from the camera touches the
 * reference ground sphere (the geometric horizon of flat ground at the reference height), or 0
 * when the camera is at or below it.
 */
export function horizonMu(view: HazeViewpoint): number {
  if (view.altitudeM <= 0) {
    return 0;
  }
  const groundRadius = view.radiusM - view.altitudeM;
  return -Math.sqrt(Math.max(1 - (groundRadius / view.radiusM) ** 2, 0));
}
