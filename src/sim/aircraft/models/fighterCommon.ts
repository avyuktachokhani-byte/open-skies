/**
 * Pieces shared by the five fighter models (src/sim/aircraft/models/{f16c,fa18e,f35a,typhoon,su27}.ts).
 * Every number here is labelled with where it comes from; the per-type files say which of them
 * they use and why.
 */

import { controlPowerFromLiftSlope, genericSuction, inducedDragTable, liftSlopeRatio } from '../../fighter/aero';
import type { AfterburningEngineParams, FighterAeroParams } from '../../fighter/params';
import type { AssistedParams } from '../../modelParams';

/**
 * Shared Mach knots of every fighter table (design.md 2.2): dense through the transonic drag rise,
 * and up to Mach 3 so that a dive past the published maximum Mach stays inside the tables.
 */
export const FIGHTER_MACH: readonly number[] = [0, 0.4, 0.6, 0.8, 0.86, 0.9, 0.95, 1.0, 1.05, 1.1, 1.2, 1.4, 1.6, 1.8, 2.0, 2.2, 2.5, 3.0];

/**
 * A table on FIGHTER_MACH from a few anchor points (Mach, value), linear between anchors and
 * constant beyond the first and last. The model then interpolates the knots with a monotone
 * cubic (src/sim/fighter/tables.ts). Anchors must be in increasing Mach order.
 */
export function onMachGrid(anchors: readonly (readonly [number, number])[]): number[] {
  if (anchors.length === 0) throw new Error('onMachGrid: no anchors');
  for (let i = 1; i < anchors.length; i++) {
    if (!(anchors[i][0] > anchors[i - 1][0])) throw new Error('onMachGrid: anchors must be in increasing Mach order');
  }
  return FIGHTER_MACH.map((m) => {
    if (m <= anchors[0][0]) return anchors[0][1];
    const last = anchors[anchors.length - 1];
    if (m >= last[0]) return last[1];
    let i = 0;
    while (m > anchors[i + 1][0]) i++;
    const [m0, v0] = anchors[i];
    const [m1, v1] = anchors[i + 1];
    return v0 + ((v1 - v0) * (m - m0)) / (m1 - m0);
  });
}

/**
 * Static margin against Mach: `subsonic` up to Mach 0.9, `supersonic` from Mach 1.2, a smooth
 * (cosine) step between (design.md 2.6: the aerodynamic centre moves aft through the transonic
 * range).
 */
export function staticMarginTable(subsonic: number, supersonic: number): number[] {
  return FIGHTER_MACH.map((m) => {
    if (m <= 0.9) return subsonic;
    if (m >= 1.2) return supersonic;
    const t = (m - 0.9) / 0.3;
    return subsonic + (supersonic - subsonic) * 0.5 * (1 - Math.cos(Math.PI * t));
  });
}

/**
 * Generic manoeuvre CLmax against Mach (design.md 2.4, ESTIMATE, the usual fighter trend in the
 * absence of published data): 1.0 up to Mach 0.3, 0.80 at 0.9, 0.60 at 1.2, 0.50 from 2.0.
 */
export const GENERIC_CLMAX_RATIO: readonly number[] = onMachGrid([
  [0.3, 1.0],
  [0.9, 0.8],
  [1.2, 0.6],
  [2.0, 0.5],
]);

/**
 * Installed thrust as a fraction of the published (uninstalled, test-bed) static rating. DERIVED
 * from the one installed engine model in the sources: NASA TP-1538 Table VI (the F-16A's F100)
 * extrapolates to 12,640 lbf MIL and 20,831 lbf MAX at Mach 0, sea level, against the
 * F100-PW-100's ratings of 14,690 / 23,930 lbf (Wikipedia, "Pratt & Whitney F100", from DTIC and
 * the Smithsonian NASM): 0.860 dry, 0.870 wet. Inlet recovery, bleed, power extraction and nozzle
 * losses differ between installations; no figure is published for the other four, so they use the
 * same fractions (ESTIMATE).
 */
export const INSTALLED_FRACTION = { dry: 12640 / 14690, wet: 20831 / 23930 } as const;

/**
 * Engine values that no source gives per type (design.md 3.1):
 *  - MIL detent at 77 % of lever travel: NASA TP-1538 (F-16), PUBLISHED for the F-16 and used as
 *    an ESTIMATE for the other four;
 *  - afterburner light-off 0.4 s and staging 3.5 s: NASA (Burcham & Pai) F100 augmentor
 *    transients, PUBLISHED for the F100, ESTIMATE for the others;
 *  - dry lapse (src/sim/fighter/engine.ts `dryLapse`): ram-drag coefficient 0.155, throttle ratio
 *    1.00, slope 2.2, FIT to the 30 cells of NASA TP-1538 Table VI MIL (Mach 0.2-1.0 x 0-50 kft,
 *    normalised by 12,640 lbf): mean |error| 3.7 %, worst 8.3 % (the form without the ram-drag term,
 *    TR 1.0 and slope 3.0, gave 7.5 % / 22.7 % and grew with Mach: 12-17 % generous at Mach 1.0,
 *    10-30 kft). PUBLISHED shape for the F100, ESTIMATE for the other engines (no installed MIL data
 *    are published for them); wet slope 3.5 (Mattingly eq. 2.54a, low-bypass mixed flow, maximum
 *    power);
 *  - inlet: the MIL-E-5008B reference recovery the lapse equations assume, unless the model file
 *    names a normal-shock (pitot) inlet;
 *  - core speed 70 % at idle (ESTIMATE; no figure found for any of the five), 100 % at MIL;
 *  - installed thrust (see INSTALLED_FRACTION below) unless the model file gives its own.
 * The wet throttle ratio and the lapse cap are per type (FIT, see each model file).
 */
export function afterburningEngine(wetThrottleRatio: number, maxLapse: number, extra: Partial<AfterburningEngineParams> = {}): AfterburningEngineParams {
  return {
    kind: 'afterburning-turbofan',
    wetThrottleRatio,
    dryThrottleRatio: 1.0,
    wetSlope: 3.5,
    drySlope: 2.2,
    dryRamDrag: 0.155,
    inlet: 'reference',
    maxLapse,
    leverDetent: 0.77,
    abLightDelayS: 0.4,
    abStagingS: 3.5,
    coreRpmIdlePct: 70,
    coreRpmMilPct: 100,
    installedDry: INSTALLED_FRACTION.dry,
    installedWet: INSTALLED_FRACTION.wet,
    ...extra,
  };
}

/**
 * Radii of gyration from the F-16's non-dimensional radii (NASA TP-1538 Table I inertias at
 * 9,299 kg: Rx = 0.257 b/2, Ry = 0.378 L/2, Rz = 0.501 (b + L)/4), for types whose inertias are
 * not published (ESTIMATE, design.md App. A).
 */
export function gyrationFromF16Radii(spanM: number, lengthM: number): { x: number; y: number; z: number } {
  return {
    x: 0.257 * (spanM / 2),
    y: 0.378 * (lengthM / 2),
    z: 0.501 * ((spanM + lengthM) / 4),
  };
}

/**
 * Completes a fighter's Mach tables with the default control power (design.md 2.6): pitch and roll
 * control power follow the lift-slope ratio clAlpha(M) / clAlpha(0), capped at 1 above Mach 1
 * (tail and aileron effectiveness fall supersonic). ESTIMATE for all five types.
 */
export function withDefaultControlPower(aero: Omit<FighterAeroParams, 'pitchPower' | 'rollPower'>): FighterAeroParams {
  const power = controlPowerFromLiftSlope({ ...aero, pitchPower: [], rollPower: [] });
  return { ...aero, pitchPower: power, rollPower: power };
}

/**
 * Low-speed lift-curve slope of a fighter with no published lift data (design.md 2.4, ESTIMATE):
 * 1.35 x the planform's slope, the F-16's ratio of its measured slope (NASA TP-1538 Fig. 9,
 * 4.24 /rad) to its planform's (3.13 /rad), which strakes and body lift account for.
 */
export function estimatedLiftSlope(planform: FighterAeroParams['planform']): number {
  return 1.35 * liftSlopeRatio(planform, 0);
}

/**
 * Assisted mode of the fighters (design.md 4.5), the same for all five (DESIGN CHOICE: the
 * beginner's mode, well inside every type's real limits): 60 deg of bank, pitch attitude +20 / -30
 * deg reached at 5 deg/s, 0 to 4 g, 3 deg kept below the lift peak / FCS AoA limit. The limits of
 * the type's own control laws still apply on top.
 */
export function fighterAssisted(groundPitchLimitDeg: number): AssistedParams {
  return {
    bankLimitDeg: 60,
    pitchUpLimitDeg: 20,
    pitchDownLimitDeg: 30,
    pitchRateDegS: 5,
    bankRateDegS: 25,
    maxG: 4,
    minG: 0,
    pitchOmega: 1.5,
    rollOmega: 2,
    alphaMarginDeg: 3,
    groundPitchLimitDeg,
    sideslipDeg: 6,
  };
}

/**
 * Generic leading-edge suction on FIGHTER_MACH (design.md 2.5, ESTIMATE): `s0` up to Mach 0.9,
 * half of it at Mach 1.2, none once the leading edge is supersonic. Only its values up to Mach 1
 * reach the model: `inducedDrag` replaces the supersonic part.
 */
export function genericSuctionTable(s0: number, leadingEdgeSweepDeg: number): number[] {
  return genericSuction(FIGHTER_MACH, s0, leadingEdgeSweepDeg);
}

/**
 * The induced-drag table (FighterAeroParams.suction) on FIGHTER_MACH: the leading-edge suction
 * `lesSuction` up to Mach 1 and the supersonic drag-due-to-lift form of src/sim/fighter/aero.ts
 * above it (the form that reproduces the F-16's published supersonic K; ESTIMATE for the other four
 * planforms, which are themselves estimates).
 */
export function inducedDrag(planform: FighterAeroParams['planform'], liftSlope0: number, lesSuction: readonly number[]): number[] {
  return inducedDragTable({ mach: FIGHTER_MACH, planform, liftSlope0 }, lesSuction);
}
