/**
 * Eurofighter Typhoon (two EJ200) — tuned flight-model coefficients.
 *
 * Status of every number: PUBLISHED (with the source), DERIVED (with the rule), FIT (adjusted until
 * the model reproduces the published figure named next to it) or ESTIMATE (typical value for the
 * class, no source). The model's predictions of the published figures are in tests/unit/sim/fighters/.
 *
 * Main sources: Eurofighter Technical Guide 2013 (Mach 2.0, +9 / -3 g, brakes off to lift-off
 * < 8 s, carefree handling); Eurofighter's supercruise Mach 1.5 as quoted by Wikipedia (Eurofighter
 * Typhoon and Supercruise articles); Flight International 1998 / 2007 / 2013 (roll rate > 200 deg/s,
 * automatic flaps and slats, AoA limit about 25 deg as a pilot's estimate); jets-research figures.
 * No aerodynamic data set is published: the canard-delta is modelled as strongly unstable subsonic.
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

/** ESTIMATE: delta, aspect ratio b^2/S = 2.34, leading-edge sweep 53 deg, half-chord sweep 33 deg. */
const PLANFORM = { aspectRatio: 2.34, sweepHalfChordDeg: 33, sweepLeadingEdgeDeg: 53, kappa: 0.95 };
const LIFT_SLOPE = estimatedLiftSlope(PLANFORM);
const SPAN_M = 10.95;
const LENGTH_M = 15.96;

export const TYPHOON_MODEL: FlightModelParams = {
  // ESTIMATE: the F-16's non-dimensional radii of gyration (span 10.95 m, length 15.96 m).
  gyrationM: gyrationFromF16Radii(SPAN_M, LENGTH_M),
  aero: {
    // ESTIMATE: two thirds of the delta's root chord.
    chordM: 5.2,
    liftSlope: LIFT_SLOPE,
    lift0: 0,
    // Flaps and slats are automatic (Flight International 2007); the gear-down configuration is
    // the effective landing high lift (ESTIMATE).
    flapLift0: [0, 0.15],
    stall: [],
    liftMin: -0.9,
    // ESTIMATE: canard-delta lift peaks broadly near 32 deg.
    stallRoundDeg: 14,
    stallDropDeg: 6,
    flatPlateLift: 1.8,
    flatPlateDrag: 1.6,
    machSweepCos: 0,
    liftMaxMachLoss: 0,
    liftElevator: 0.05,
    liftPitchRate: 2,
    spoilerLiftLoss: 0,
    groundEffectLift: 0.06,
    drag0: 0.019,
    oswald: 0.8,
    flapDrag: [0, 0.02],
    gearDrag: 0.02,
    // ESTIMATE: dorsal airbrake.
    spoilerDrag: 0.06,
    wave: null,
    sideBeta: -0.9,
    sideRudder: -0.06,
    sideCrossflow: 0.5,
    rollBeta: -0.08,
    rollP: -0.28,
    rollR: 0.05,
    rollAileron: 0.06,
    rollRudder: 0.005,
    stallAsymmetryDeg: 0.3,
    pitch0: 0,
    pitchAlpha: LIFT_SLOPE * 0.15,
    pitchQ: -5,
    // Canards and flaperons together (ESTIMATE).
    pitchElevator: 0.4,
    pitchTrim: 0.4,
    pitchFlap: [0, -0.03],
    pitchStall: -0.1,
    pitchSpoiler: 0,
    yawBeta: 0.12,
    yawR: -0.35,
    yawP: -0.03,
    yawRudder: 0.04,
    yawAileron: -0.003,
  },
  // EJ200: wet throttle ratio 1.07 (design.md SEED), FIT with the supersonic drag to Mach 2.0 at
  // 11,000 m and 1,530 km/h at sea level.
  engine: afterburningEngine(1.07, 1.5),
  systems: {
    flapTimeS: 3,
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
      // ESTIMATE subsonic 0.019. Knots 0.95-1.6 FIT to supercruise at Mach 1.5 (WPTY / WPSC, B:
      // Eurofighter's figure "with an air superiority missile load"; flown clean at 36,089 ft from Mach
      // 0.8, at the MIL detent) and 1,530 km/h at sea level (a C-grade figure); knots 2.0 and 3.0 FIT to
      // Mach 2.0 at 11,000 m; with installed thrust.
      cd0: onMachGrid([
        [0.86, 0.019],
        [0.95, 0.0258],
        [1.05, 0.0278],
        [1.1, 0.0278],
        [1.25, 0.0272],
        [1.6, 0.0272],
        [2.0, 0.0222],
        [3.0, 0.0193],
      ]),
      liftSlope0: LIFT_SLOPE,
      clMax0: 1.6,
      planform: PLANFORM,
      clMaxRatio: GENERIC_CLMAX_RATIO,
      // Up to Mach 1 the generic leading-edge suction (ESTIMATE); above it the supersonic drag due to
      // lift of this planform (fighterCommon inducedDrag; Yechout Table 1.2 for the form's check).
      suction: inducedDrag(PLANFORM, LIFT_SLOPE, genericSuctionTable(0.85, PLANFORM.sweepLeadingEdgeDeg)),
      // ESTIMATE (design.md 2.6): canard-delta, strongly unstable subsonic.
      staticMargin: staticMarginTable(-0.15, 0.05),
    }),
    control: {
      law: 'fbw',
      // Eurofighter Technical Guide: +9 / -3 g.
      gLimitPos: 9,
      gLimitNeg: -3,
      // "About 25 deg" (a pilot's estimate, Flight International 2013, C): the value used.
      aoaLimiter: { kind: 'hard', limitDeg: 25 },
      aoaMinDeg: -15,
      // "In excess of 200 deg/s" (Flight International 1998).
      rollRateDegS: 220,
      rollFade: { startDeg: 15, endDeg: 25, endFraction: 0.3 },
      rudderFade: null,
      blend: { qLoPa: 3000, qHiPa: 6000 },
      gains: { wn: 3, wq: 8, wp: 6, wr: 3, kb: 2.5 },
      maxPitchRateDegS: 40,
    },
    highLift: { mode: 'gear', positions: [0, 1], labels: ['UP', 'GEAR DOWN'], clMaxIncrement: [0, 0.15] },
    speedbrake: { gearDownLimit: null, qbarFade: null },
    // ESTIMATE: brake parachute (fitted, SNIPCHUTE), size and limit not published.
    dragChute: { cdAreaM2: 9, maxDeployKcas: 190 },
    // ESTIMATE: slats scheduled with AoA (telemetry only).
    lef: { perAlpha: 1.0, perQbarOverP: 0, bias: 0, maxDeg: 20 },
  },
};
