/**
 * Lockheed Martin F-35A Lightning II (one F135-PW-100) — tuned flight-model coefficients.
 *
 * Status of every number: PUBLISHED (with the source), DERIVED (with the rule), FIT (adjusted until
 * the model reproduces the published figure named next to it) or ESTIMATE (typical value for the
 * class, no source). The model's predictions of the published figures are in tests/unit/sim/fighters/.
 *
 * Main sources: Lockheed Martin F-35 Fast Facts 2020 (Mach 1.6, 9 g); Flight International 2013
 * (700 KCAS, 50 deg AoA limit); jets-research figures. No aerodynamic data, inertias or engine
 * curves of the F-35 are published: everything aerodynamic here is an ESTIMATE of the class, tuned
 * only to the published maximum Mach.
 */

import type { FlightModelParams } from '../../modelParams';
import {
  afterburningEngine,
  estimatedLiftSlope,
  FIGHTER_MACH,
  fighterAssisted,
  GENERIC_CLMAX_RATIO,
  genericSuctionTable,
  inducedDrag,
  gyrationFromF16Radii,
  onMachGrid,
  staticMarginTable,
  withDefaultControlPower,
} from './fighterCommon';

/** ESTIMATE: aspect ratio b^2/S = 2.68, leading-edge sweep 34 deg, half-chord sweep 12 deg (trailing edge swept forward). */
const PLANFORM = { aspectRatio: 2.68, sweepHalfChordDeg: 12, sweepLeadingEdgeDeg: 34, kappa: 0.95 };
const LIFT_SLOPE = estimatedLiftSlope(PLANFORM);
const SPAN_M = 10.7;
const LENGTH_M = 15.7;

export const F35A_MODEL: FlightModelParams = {
  // ESTIMATE: the F-16's non-dimensional radii of gyration (span 10.7 m, length 15.7 m).
  gyrationM: gyrationFromF16Radii(SPAN_M, LENGTH_M),
  aero: {
    // DERIVED: S / b x 1.13 (the F-16's ratio of mean chord to S / b).
    chordM: (1.13 * 42.7) / SPAN_M,
    liftSlope: LIFT_SLOPE,
    lift0: 0,
    // Effective high lift: clean, and the gear-down configuration (flaps are automatic; ESTIMATE).
    flapLift0: [0, 0.15],
    stall: [],
    liftMin: -1.0,
    // ESTIMATE: broad lift peak near 32 deg; the FCS allows 50 deg (Flight International 2013).
    stallRoundDeg: 16,
    stallDropDeg: 6,
    flatPlateLift: 1.8,
    flatPlateDrag: 1.6,
    machSweepCos: 0,
    liftMaxMachLoss: 0,
    liftElevator: -0.2,
    liftPitchRate: 3,
    spoilerLiftLoss: 0,
    groundEffectLift: 0.05,
    drag0: 0.022,
    oswald: 0.8,
    flapDrag: [0, 0.02],
    gearDrag: 0.02,
    // ESTIMATE: no speedbrake panel; surface deflection as on the F/A-18E (see fighter.speedbrake).
    spoilerDrag: 0.06,
    wave: null,
    sideBeta: -1.0,
    sideRudder: -0.07,
    sideCrossflow: 0.5,
    rollBeta: -0.08,
    rollP: -0.3,
    rollR: 0.05,
    rollAileron: 0.06,
    rollRudder: 0.005,
    stallAsymmetryDeg: 0.3,
    pitch0: 0,
    pitchAlpha: LIFT_SLOPE * 0.03,
    pitchQ: -6,
    pitchElevator: 0.36,
    pitchTrim: 0.36,
    pitchFlap: [0, -0.03],
    pitchStall: -0.1,
    pitchSpoiler: 0,
    yawBeta: 0.14,
    yawR: -0.4,
    yawP: -0.03,
    yawRudder: 0.04,
    yawAileron: -0.003,
  },
  // F135: wet throttle ratio 1.00 (design.md SEED: an engine designed for Mach 1.6), FIT with the
  // supersonic drag to the published Mach 1.6.
  engine: afterburningEngine(1.0, 1.5),
  systems: {
    flapTimeS: 4,
    gearTimeS: 7,
    spoilerTimeS: 2,
    elevatorRate: 2.4,
    aileronRate: 3,
    rudderRate: 3,
    trimRate: 0.1,
    takeoffTrim: 0,
  },
  gear: {
    dampingRatio: 0.35,
    rollingFriction: 0.02,
    brakeFriction: 0.45,
    tyreFriction: 0.8,
    steerLowDeg: 40,
    steerHighDeg: 6,
    steerFadeStartMs: 8,
    steerFadeEndMs: 40,
    maxSinkMs: 4,
  },
  structure: { failPositiveG: 13.5, failNegativeG: 4.5 },
  assisted: fighterAssisted(12),
  stallWarningFactor: 1.1,
  fighter: {
    aero: withDefaultControlPower({
      mach: FIGHTER_MACH,
      // ESTIMATE subsonic 0.022. Knots 0.95-1.3 FIT to Mach 1.2 without afterburner (AFA2012: "can
      // maintain Mach 1.2 for a dash of 150 miles without using fuel-gulping afterburners"; flown at
      // 36,089 ft from Mach 0.8) together with 700 kt at sea level (WPF35); knots 1.6 and 3.0 FIT to
      // Mach 1.6 (the best level Mach between 30,000 and 45,000 ft, an operating limit "with full
      // internal weapons") with the level top speed at 36,089 ft kept inside the overspeed margin.
      cd0: onMachGrid([
        [0.84, 0.022],
        [0.95, 0.029],
        [1.05, 0.04],
        [1.1, 0.0415],
        [1.2, 0.043],
        [1.3, 0.0452],
        [1.6, 0.0488],
        [3.0, 0.042],
      ]),
      liftSlope0: LIFT_SLOPE,
      clMax0: 1.75,
      planform: PLANFORM,
      clMaxRatio: GENERIC_CLMAX_RATIO,
      // Up to Mach 1 the generic leading-edge suction (ESTIMATE); above it the supersonic drag due to
      // lift of this planform (fighterCommon inducedDrag; Yechout Table 1.2 for the form's check).
      suction: inducedDrag(PLANFORM, LIFT_SLOPE, genericSuctionTable(0.9, PLANFORM.sweepLeadingEdgeDeg)),
      staticMargin: staticMarginTable(-0.03, 0.12),
    }),
    control: {
      law: 'fbw',
      // Lockheed Martin: 9 g; negative limit not published (ESTIMATE -3).
      gLimitPos: 9,
      gLimitNeg: -3,
      // Flight International 2013: 50 deg AoA limit.
      aoaLimiter: { kind: 'hard', limitDeg: 50 },
      aoaMinDeg: -15,
      // Not published (ESTIMATE, untested).
      rollRateDegS: 220,
      rollFade: { startDeg: 25, endDeg: 50, endFraction: 0.3 },
      rudderFade: null,
      blend: { qLoPa: 3000, qHiPa: 6000 },
      gains: { wn: 3, wq: 8, wp: 6, wr: 3, kb: 2.5 },
      maxPitchRateDegS: 40,
    },
    highLift: { mode: 'gear', positions: [0, 1], labels: ['UP', 'GEAR DOWN'], clMaxIncrement: [0, 0.15] },
    speedbrake: { gearDownLimit: null, qbarFade: { atZeroQ: 1.3, refPa: 20000, min: 0.3, max: 1 } },
    dragChute: null,
    lef: { perAlpha: 1.0, perQbarOverP: 0, bias: 0, maxDeg: 30 },
  },
};
