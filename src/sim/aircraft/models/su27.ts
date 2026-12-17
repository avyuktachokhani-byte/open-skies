/**
 * Sukhoi Su-27 (two AL-31F) — tuned flight-model coefficients.
 *
 * Status of every number: PUBLISHED (with the source), DERIVED (with the rule), FIT (adjusted until
 * the model reproduces the published figure named next to it) or ESTIMATE (typical value for the
 * class, no source). The model's predictions of the published figures are in tests/unit/sim/fighters/.
 *
 * Main sources: Russian Wikipedia Su-27 (Mach 2.35 at 11,000 m, 18,500 m ceiling, 9 g, stall
 * speed 200 km/h, landing speed 225-240 km/h, SDU-10S description); the DCS Su-27 manual (a
 * simulator manual: 1,400 km/h at sea level, 450 m take-off run, 620 m landing run with the chute,
 * SDU modes and limits); jets-research figures. No aerodynamic data set is published.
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

/** ESTIMATE: aspect ratio b^2/S = 3.48, leading-edge sweep 42 deg, half-chord sweep 27 deg. */
const PLANFORM = { aspectRatio: 3.48, sweepHalfChordDeg: 27, sweepLeadingEdgeDeg: 42, kappa: 0.95 };
const LIFT_SLOPE = estimatedLiftSlope(PLANFORM);
const SPAN_M = 14.698;
const LENGTH_M = 21.935;

export const SU27_MODEL: FlightModelParams = {
  // ESTIMATE: the F-16's non-dimensional radii of gyration (span 14.7 m, length 21.9 m).
  gyrationM: gyrationFromF16Radii(SPAN_M, LENGTH_M),
  aero: {
    // DERIVED: S / b x 1.13.
    chordM: (1.13 * 62.04) / SPAN_M,
    liftSlope: LIFT_SLOPE,
    lift0: 0,
    // The flaperons droop as flaps in TAKEOFF-LANDING mode, selected with the gear (DCS manual):
    // FIT with clMax0 to the published stall speed (200 km/h at the 21,000 kg landing mass).
    flapLift0: [0, 0.2],
    stall: [],
    liftMin: -0.9,
    stallRoundDeg: 16,
    stallDropDeg: 6,
    flatPlateLift: 1.8,
    flatPlateDrag: 1.6,
    machSweepCos: 0,
    liftMaxMachLoss: 0,
    liftElevator: -0.2,
    liftPitchRate: 3,
    spoilerLiftLoss: 0,
    groundEffectLift: 0.06,
    drag0: 0.021,
    oswald: 0.8,
    flapDrag: [0, 0.03],
    gearDrag: 0.02,
    // ESTIMATE: dorsal airbrake.
    spoilerDrag: 0.07,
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
    pitchAlpha: LIFT_SLOPE * 0.05,
    pitchQ: -6,
    pitchElevator: 0.36,
    pitchTrim: 0.36,
    pitchFlap: [0, -0.04],
    pitchStall: -0.1,
    pitchSpoiler: 0,
    yawBeta: 0.14,
    yawR: -0.4,
    yawP: -0.03,
    yawRudder: 0.045,
    yawAileron: -0.003,
  },
  // AL-31F: wet throttle ratio 1.22 and lapse cap 1.2 (design.md 3.2: an engine designed for Mach
  // 2.35 has a high throttle ratio; with 1.07 the thrust at Mach 2.35 / 11 km would be negative),
  // FIT with the supersonic drag to Mach 2.35 at 11,000 m and 1,400 km/h at sea level.
  engine: afterburningEngine(1.22, 1.2),
  systems: {
    flapTimeS: 4,
    gearTimeS: 8,
    spoilerTimeS: 2,
    elevatorRate: 2.0,
    aileronRate: 2.5,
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
      // ESTIMATE subsonic 0.021. The 0.95-1.12 knots are FIT to keep the dry (MIL) level Mach below 1.00
      // at every altitude from sea level to 50,000 ft, at the default mass and at empty + 1 t (peak 0.990
      // near 24,000 ft; not supercruise-capable: absent from Wikipedia's list of supercruising aircraft,
      // WPSC, evidence by omission, C) with 1,400 km/h at sea level; the knots above to Mach 2.35 at
      // 11,000 m; with installed thrust. A fit to the target, not a prediction of the physics.
      cd0: onMachGrid([
        [0.86, 0.021],
        [0.95, 0.031],
        [1.0, 0.0485],
        [1.05, 0.0485],
        [1.12, 0.0455],
        [1.2, 0.0436],
        [1.6, 0.0309],
        [2.35, 0.0223],
        [3.0, 0.0206],
      ]),
      liftSlope0: LIFT_SLOPE,
      clMax0: 1.56,
      planform: PLANFORM,
      clMaxRatio: GENERIC_CLMAX_RATIO,
      // Up to Mach 1 the generic leading-edge suction (ESTIMATE); above it the supersonic drag due to
      // lift of this planform (fighterCommon inducedDrag; Yechout Table 1.2 for the form's check).
      suction: inducedDrag(PLANFORM, LIFT_SLOPE, genericSuctionTable(0.9, PLANFORM.sweepLeadingEdgeDeg)),
      staticMargin: staticMarginTable(-0.05, 0.1),
    }),
    control: {
      law: 'sdu',
      // Russian Wikipedia: 9 g; negative limit not published (ESTIMATE -3).
      gLimitPos: 9,
      gLimitNeg: -3,
      // 26 deg (snippet, C): the stick-travel stop of the limiting system.
      aoaLimiter: { kind: 'pushback', limitDeg: 26 },
      aoaMinDeg: -15,
      // Used by Assisted mode only (the Realistic roll channel is mechanical): ESTIMATE.
      rollRateDegS: 270,
      rollFade: { startDeg: 23, endDeg: 28, endFraction: 0.3 },
      rudderFade: null,
      blend: { qLoPa: 3000, qHiPa: 6000 },
      gains: { wn: 3, wq: 8, wp: 6, wr: 3, kb: 2.5 },
      maxPitchRateDegS: 40,
      sdu: {
        shortPeriodOmega: 3,
        shortPeriodDamping: 0.7,
        // Full aft stick commands 9 g before the limiting stop.
        stickG: 8,
        // The roll rate peaks between 600 and 800 km/h IAS (DCS manual): authority falls above about 20 kPa.
        rollAuthorityQPa: 20000,
        rollDamperTauS: 0.3,
        // Lateral control kept up to 28 deg AoA (DCS manual).
        lateralLimitDeg: 28,
        // Pedal stop at mid travel above 600 km/h with the gear up (DCS manual).
        pedalHalfAboveKmh: 600,
        yawDamperOmega: 2,
      },
    },
    highLift: { mode: 'gear', positions: [0, 1], labels: ['FLIGHT', 'TAKEOFF-LANDING'], clMaxIncrement: [0, 0.2] },
    speedbrake: { gearDownLimit: null, qbarFade: null },
    // ESTIMATE: brake parachute (fitted, Russian Wikipedia), size and limit not published.
    dragChute: { cdAreaM2: 15, maxDeployKcas: 160 },
    // Leading-edge flaps automatic with AoA (Russian Wikipedia; schedule ESTIMATE, telemetry only).
    lef: { perAlpha: 1.0, perQbarOverP: 0, bias: 0, maxDeg: 30 },
  },
};
