/**
 * The wind field: mean wind by height above the ground, friction veer, gusts and turbulence
 * intensity. Pure and deterministic (gusts are a function of simulated time), so a test that
 * fast-forwards the simulation sees the same air every run.
 *
 * Profile (WindSpec in presets.ts gives the anchors):
 *   - surface layer up to BOUNDARY_LAYER_M: power law v(h) = v10 * (h / 10 m)^alpha, alpha = 1/7,
 *     the usual neutral-stability exponent over open country;
 *   - above it: linear to the 3 000 m speed, then linear to the 10 000 m speed, constant above;
 *   - direction: veers (clockwise in the northern hemisphere, anticlockwise in the southern)
 *     by `veerDeg` from the surface to the top of the friction layer, as surface friction
 *     turns the low-level wind towards low pressure.
 * Gusts are three incommensurate sine waves on the mean speed (and a few degrees of direction),
 * strongest near the ground and fading out above the boundary layer. Small-scale turbulence is
 * NOT made here: the flight model has a gust model of its own (Gauss-Markov, scaled by
 * Environment.turbulence); this module only says how rough the air is.
 *
 * Output convention (src/sim/types.ts, Environment.windNED): the velocity of the air in local
 * north-east-down axes; a wind FROM the north has a negative north component.
 */
import type { Vec3 } from '@/sim/types';
import { smoothstep, type CloudKind, type WindSpec } from './presets';

const DEG = Math.PI / 180;
/** Top of the surface (power-law) layer, metres above the ground. */
export const BOUNDARY_LAYER_M = 600;
/** Height over which the friction veer develops, metres. */
const VEER_DEPTH_M = 900;
/** Hellmann exponent of the power law. */
const ALPHA = 1 / 7;
/** Heights below this are treated as this (the power law goes to zero at the surface). */
const MIN_HEIGHT_M = 2;

export interface WindSample {
  /** Air velocity, north-east-down, m/s. */
  windNED: Vec3;
  /** Speed including gusts, m/s. */
  speedMs: number;
  /** Direction the wind blows FROM, degrees true, 0..360. */
  fromDeg: number;
  /** Turbulence intensity 0..1 for the flight model. */
  turbulence: number;
}

export function createWindSample(): WindSample {
  return { windNED: [0, 0, 0], speedMs: 0, fromDeg: 0, turbulence: 0 };
}

/** Mean (gust-free) wind speed at a height above the ground, m/s. */
export function meanWindSpeed(spec: WindSpec, aglM: number): number {
  const h = Math.max(aglM, MIN_HEIGHT_M);
  const top = spec.surfaceSpeedMs * (BOUNDARY_LAYER_M / 10) ** ALPHA;
  if (h <= BOUNDARY_LAYER_M) {
    return spec.surfaceSpeedMs * (h / 10) ** ALPHA;
  }
  if (h <= 3_000) {
    return top + ((spec.speedAt3kmMs - top) * (h - BOUNDARY_LAYER_M)) / (3_000 - BOUNDARY_LAYER_M);
  }
  if (h <= 10_000) {
    return spec.speedAt3kmMs + ((spec.speedAt10kmMs - spec.speedAt3kmMs) * (h - 3_000)) / 7_000;
  }
  return spec.speedAt10kmMs;
}

/** Mean wind direction (FROM, degrees true) at a height above the ground and a latitude. */
export function meanWindFromDeg(spec: WindSpec, aglM: number, latDeg: number): number {
  const hemisphere = latDeg < 0 ? -1 : 1;
  const direction = spec.surfaceFromDeg + hemisphere * spec.veerDeg * smoothstep(0, VEER_DEPTH_M, aglM);
  return wrap360(direction);
}

/** 1 near the ground, fading to 0 above the boundary layer: where gusts and thermals live. */
export function boundaryLayerWeight(aglM: number): number {
  return 1 - smoothstep(BOUNDARY_LAYER_M * 0.5, BOUNDARY_LAYER_M * 2.5, aglM);
}

/** Extra turbulence inside cloud of each kind (cumulus are convective and bumpy). */
export const IN_CLOUD_TURBULENCE: Record<CloudKind, number> = { cumulus: 0.35, stratus: 0.1 };

/**
 * The wind at a point and instant.
 * @param aglM height above the ground, metres (pass the regional estimate when the ground is unknown).
 * @param timeS simulated seconds (gust phase).
 * @param inCloud kind of cloud the point is inside, or null.
 */
export function windAt(
  spec: WindSpec,
  aglM: number,
  latDeg: number,
  timeS: number,
  inCloud: CloudKind | null,
  out: WindSample,
): WindSample {
  const weight = boundaryLayerWeight(aglM);
  const gust =
    spec.gustFraction *
    weight *
    (0.55 * Math.sin((2 * Math.PI * timeS) / 13.7 + 0.4) +
      0.3 * Math.sin((2 * Math.PI * timeS) / 5.9 + 2.1) +
      0.15 * Math.sin((2 * Math.PI * timeS) / 2.3 + 4.4));
  const speed = Math.max(0, meanWindSpeed(spec, aglM) * (1 + gust));
  const swing = 8 * weight * spec.gustFraction * 2 * Math.sin((2 * Math.PI * timeS) / 23.1 + 1.7);
  const fromDeg = wrap360(meanWindFromDeg(spec, aglM, latDeg) + swing);
  const toRad = (fromDeg + 180) * DEG;
  out.windNED[0] = speed * Math.cos(toRad);
  out.windNED[1] = speed * Math.sin(toRad);
  out.windNED[2] = 0;
  out.speedMs = speed;
  out.fromDeg = fromDeg;
  const cloud = inCloud === null ? 0 : IN_CLOUD_TURBULENCE[inCloud];
  out.turbulence = Math.min(1, spec.turbulence * (0.35 + 0.65 * weight) + cloud);
  return out;
}

function wrap360(degrees: number): number {
  return degrees - 360 * Math.floor(degrees / 360);
}
