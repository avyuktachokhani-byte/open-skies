/**
 * Boeing F/A-18E Super Hornet (two F414-GE-400) — tuned flight-model coefficients.
 *
 * Status of every number: PUBLISHED (with the source), DERIVED (with the rule), FIT (adjusted until
 * the model reproduces the published figure named next to it) or ESTIMATE (typical value for the
 * class, no source). The model's predictions of the published figures are in tests/unit/sim/fighters/.
 *
 * Main sources: Flight International 2000 flight test of the F/A-18F (approach 121 kt at about
 * 15,590 kg with FULL flaps and 8.1 deg on-speed AoA, take-off, g schedule, roll rate, no AoA limit
 * in symmetric flight, 48 deg at full aft stick); NASA TM-110216 (F/A-18 HARV simulation: inertias,
 * actuators) for the form and order of magnitude only; jets-research figures (Wikipedia, Boeing).
 * No aerodynamic data set of the Super Hornet is published.
 */

import type { FlightModelParams } from '../../modelParams';
import {
  afterburningEngine,
  FIGHTER_MACH,
  fighterAssisted,
  GENERIC_CLMAX_RATIO,
  genericSuctionTable,
  inducedDrag,
  onMachGrid,
  staticMarginTable,
  withDefaultControlPower,
} from './fighterCommon';

/**
 * ESTIMATE: wing aspect ratio 4.0, leading-edge sweep 29 deg, half-chord sweep 15 deg (the
 * Super Hornet's trapezoidal wing; Boeing publishes no planform data).
 */
const PLANFORM = { aspectRatio: 4.0, sweepHalfChordDeg: 15, sweepLeadingEdgeDeg: 29, kappa: 0.95 };

/** FIT: lift-curve slope and FULL-flap lift increment together reproduce the Flight International approach point. */
const LIFT_SLOPE = 4.99;
const FULL_FLAP_LIFT = 0.72;

export const FA18E_MODEL: FlightModelParams = {
  // DERIVED: NASA TM-110216 HARV radii of gyration (Ixx 22,633, Iyy 174,246, Izz 189,336 slug ft2 at
  // 16,222 kg: 1.375 / 3.816 / 3.978 m) scaled by the span (x1.19) and length (x1.07) ratios.
  gyrationM: { x: 1.64, y: 4.09, z: 4.5 },
  aero: {
    // DERIVED: HARV mean chord 3.51 m scaled by the square root of the wing-area ratio.
    chordM: 3.93,
    liftSlope: LIFT_SLOPE,
    lift0: 0,
    // Flap lever AUTO / HALF (30 deg) / FULL (45 deg): FULL FIT (approach point), HALF in proportion
    // to the deflection (so the HALF approach speed is a prediction).
    flapLift0: [0, (30 / 45) * FULL_FLAP_LIFT, FULL_FLAP_LIFT],
    stall: [],
    liftMin: -1.0,
    // ESTIMATE: the LEX vortex keeps lift rising to a broad peak near 32 deg (CL 2.0), with buffet
    // from about 17 deg (Flight International: light buffet at 17 deg).
    stallRoundDeg: 18,
    stallDropDeg: 6,
    flatPlateLift: 2.0,
    flatPlateDrag: 1.6,
    machSweepCos: 0,
    liftMaxMachLoss: 0,
    liftElevator: -0.2,
    liftPitchRate: 3,
    spoilerLiftLoss: 0,
    groundEffectLift: 0.06,
    drag0: 0.024,
    oswald: 0.8,
    flapDrag: [0, 0.03, 0.06],
    gearDrag: 0.02,
    // No speedbrake panel: the function deflects the spoilers, ailerons and rudders "more as speed
    // decreases" (Flight International 2000); see fighter.speedbrake. ESTIMATE.
    spoilerDrag: 0.07,
    wave: null,
    // Lateral-directional derivatives: ESTIMATES for the class (HARV order of magnitude).
    sideBeta: -1.0,
    sideRudder: -0.08,
    sideCrossflow: 0.5,
    rollBeta: -0.08,
    rollP: -0.3,
    rollR: 0.05,
    rollAileron: 0.06,
    rollRudder: 0.005,
    stallAsymmetryDeg: 0.3,
    pitch0: 0,
    pitchAlpha: -LIFT_SLOPE * 0.02,
    pitchQ: -6,
    pitchElevator: 0.36,
    pitchTrim: 0.36,
    pitchFlap: [0, -0.04, -0.06],
    pitchStall: -0.1,
    pitchSpoiler: 0,
    yawBeta: 0.14,
    yawR: -0.4,
    yawP: -0.03,
    yawRudder: 0.045,
    yawAileron: -0.003,
  },
  // F414: wet throttle ratio 1.07 (Mattingly's typical value; design.md SEED), FIT with the
  // supersonic drag to Mach 1.8 at 40,000 ft and Mach 1.1 at sea level.
  engine: afterburningEngine(1.07, 1.5),
  systems: {
    flapTimeS: 6,
    gearTimeS: 7,
    spoilerTimeS: 2,
    // ESTIMATE (HARV stabilator 40 deg/s on +-24 deg; ailerons and rudders faster).
    elevatorRate: 1.8,
    aileronRate: 3,
    rudderRate: 3,
    trimRate: 0.1,
    takeoffTrim: 0,
  },
  gear: {
    dampingRatio: 0.4,
    rollingFriction: 0.02,
    brakeFriction: 0.45,
    tyreFriction: 0.8,
    steerLowDeg: 60,
    steerHighDeg: 8,
    steerFadeStartMs: 8,
    steerFadeEndMs: 40,
    // ESTIMATE: carrier aircraft (design sink rate about 24 ft/s); failure placed at 28 ft/s.
    maxSinkMs: 8.5,
  },
  // Fighters: the flight model uses 1.5 x the FCS g limits at the instance's mass (design.md 5).
  structure: { failPositiveG: 11.25, failNegativeG: 4.5 },
  assisted: fighterAssisted(12),
  stallWarningFactor: 1.1,
  fighter: {
    aero: withDefaultControlPower({
      mach: FIGHTER_MACH,
      // ESTIMATE subsonic 0.024 (canted pylons and a larger airframe than the F-16's 0.0169). The 0.95-1.1
      // knots are FIT to keep the dry (MIL) level Mach below 1.00 at every altitude from sea level to
      // 50,000 ft, at the default mass and at empty + 1 t (peak 0.991 near 24,000 ft; not
      // supercruise-capable: absent from Wikipedia's list of supercruising aircraft, WPSC, evidence by
      // omission, C) with Mach 1.06 / 700 kt at sea level (WPSH, from the SAC); the knots above to Mach
      // 1.8 at 40,000 ft; with installed thrust. A fit to the target, not a prediction of the physics.
      cd0: onMachGrid([
        [0.84, 0.024],
        [0.95, 0.036],
        [1.0, 0.049],
        [1.05, 0.0517],
        [1.1, 0.0537],
        [1.2, 0.0527],
        [1.4, 0.0477],
        [1.8, 0.0458],
        [3.0, 0.0402],
      ]),
      liftSlope0: LIFT_SLOPE,
      clMax0: 2.0,
      planform: PLANFORM,
      clMaxRatio: GENERIC_CLMAX_RATIO,
      // Up to Mach 1 the generic leading-edge suction (ESTIMATE); above it the supersonic drag due to
      // lift of this planform (fighterCommon inducedDrag; Yechout Table 1.2 for the form's check).
      suction: inducedDrag(PLANFORM, LIFT_SLOPE, genericSuctionTable(0.9, PLANFORM.sweepLeadingEdgeDeg)),
      staticMargin: staticMarginTable(0.02, 0.15),
    }),
    control: {
      law: 'fbw',
      // Flight International 2000: 7.5 g up to 19,140 kg, never less than 5.5 g at maximum weight.
      gLimitPos: 7.5,
      gSchedule: { fullLimitUpToKg: 19140, limitAtMtowG: 5.5 },
      // Not published (ESTIMATE -3).
      gLimitNeg: -3,
      // "No angle of attack limits in any symmetric configuration": full aft stick at low speed
      // stabilises at 48 deg (Flight International 2000 / 2013).
      aoaLimiter: { kind: 'stick', limitDeg: 48 },
      aoaMinDeg: -15,
      // Flight International 2000: 225 deg/s air-to-air.
      rollRateDegS: 225,
      rollFade: { startDeg: 25, endDeg: 45, endFraction: 0.3 },
      rudderFade: null,
      // ESTIMATE: g command at speed, AoA command when slow or with the flaps / gear down.
      blend: { qLoPa: 3000, qHiPa: 6000 },
      gains: { wn: 3, wq: 8, wp: 6, wr: 3, kb: 2.5 },
      maxPitchRateDegS: 40,
    },
    highLift: {
      mode: 'lever',
      positions: [0, 30 / 45, 1],
      labels: ['AUTO', 'HALF', 'FULL'],
      clMaxIncrement: [0, 0.2, 0.3],
    },
    speedbrake: { gearDownLimit: null, qbarFade: { atZeroQ: 1.3, refPa: 20000, min: 0.3, max: 1 } },
    dragChute: null,
    // ESTIMATE: leading-edge flaps scheduled with AoA, up to 34 deg (telemetry only).
    lef: { perAlpha: 1.0, perQbarOverP: 0, bias: 0, maxDeg: 34 },
  },
};
