/**
 * Diamond DA62 — tuned flight-model coefficients.
 *
 * No published stability-derivative set exists for the DA62; the derivatives are typical
 * light-twin values (Roskam Part I, Appendix B, Beech 99 / Cessna 310 class) scaled to the
 * DA62's high aspect ratio wing and T-tail. Performance coefficients are calibrated against
 * the Diamond / AFM figures quoted next to each number and checked by simulation in tests/unit/sim.
 */

import type { FlightModelParams } from '../../modelParams';

export const DA62_MODEL: FlightModelParams = {
  // Raymer non-dimensional radii of gyration for a light twin with wing-mounted engines.
  gyrationM: { x: 2.2, y: 1.55, z: 2.6 },
  aero: {
    // AFM section 1.4: MAC 1.247 m.
    chordM: 1.247,
    liftSlope: 5.4,
    lift0: 0.25,
    flapLift0: [0, 0.3, 0.5],
    // AFM chapter 5, 2300 kg, power off: UP 72, T/O 69, LDG 68 KCAS -> CLmax 1.57 / 1.71 / 1.76.
    stall: [
      { kcas: 72, massKg: 2300 },
      { kcas: 69, massKg: 2300 },
      { kcas: 68, massKg: 2300 },
    ],
    liftMin: -0.9,
    stallRoundDeg: 4,
    stallDropDeg: 7,
    flatPlateLift: 1.0,
    flatPlateDrag: 1.7,
    machSweepCos: 0,
    liftMaxMachLoss: 0,
    liftElevator: -0.2,
    liftPitchRate: 5,
    spoilerLiftLoss: 0,
    groundEffectLift: 0.08,
    // Calibrated against Diamond's cruise figure: 180 KTAS at 12 000 ft, 85 % power, 2300 kg
    // (and cross-checked against 192 KTAS at 14 000 ft at maximum continuous power).
    drag0: 0.0265,
    oswald: 0.8,
    flapDrag: [0, 0.015, 0.05],
    gearDrag: 0.014,
    spoilerDrag: 0,
    wave: null,
    sideBeta: -0.4,
    sideRudder: -0.07,
    sideCrossflow: 0.6,
    rollBeta: -0.09,
    rollP: -0.5,
    rollR: 0.1,
    rollAileron: 0.05,
    rollRudder: -0.004,
    stallAsymmetryDeg: 0.4,
    pitch0: 0.03,
    pitchAlpha: -1.1,
    pitchQ: -18,
    pitchElevator: 0.7,
    pitchTrim: 0.3,
    pitchFlap: [0, -0.02, -0.05],
    pitchStall: -0.25,
    pitchSpoiler: 0,
    yawBeta: 0.09,
    yawR: -0.14,
    yawP: -0.03,
    yawRudder: 0.028,
    yawAileron: -0.005,
  },
  engine: {
    kind: 'piston',
    // Austro AE330 turbo-diesel. Diamond quotes the maximum speed (192 KTAS) at 14 000 ft at
    // maximum continuous power (95 %), i.e. the turbocharger holds 95 % up to 14 000 ft
    // (density ratio 0.650); 100 % is therefore held to a density ratio of 0.650 / 0.95.
    criticalDensityRatio: 0.684,
    idlePower: 0.04,
    // MT three-blade constant-speed propellers. Efficiency / static thrust calibrated against
    // the cruise figure above, Diamond's 1028 fpm sea-level climb at 2300 kg and the 480 m
    // take-off ground roll.
    propEfficiency: 0.83,
    staticThrustN: 2800,
    thrustBlend: 3,
    fixedPitch: null,
    // Propeller RPM (geared engine): 2300 at take-off power.
    ratedRpm: 2300,
    idleRpm: 800,
    windmillDrag: 0.08,
    responseS: 0.8,
    // T-tail: the tailplane sits above the slipstream.
    tailWash: 0,
    rotation: 1,
    pFactor: 0.04,
    swirl: 0.008,
  },
  systems: {
    flapTimeS: 8,
    gearTimeS: 6,
    spoilerTimeS: 1,
    elevatorRate: 3,
    aileronRate: 4,
    rudderRate: 3,
    trimRate: 0.08,
    takeoffTrim: 0.1,
  },
  gear: {
    dampingRatio: 0.3,
    rollingFriction: 0.02,
    // Calibrated against Diamond's landing ground roll of 441 m at MTOM, sea level.
    brakeFriction: 0.38,
    tyreFriction: 0.8,
    steerLowDeg: 20,
    steerHighDeg: 6,
    steerFadeStartMs: 5,
    steerFadeEndMs: 22,
    // CS 23.473 design sink rate is at most 10 ft/s; failure is placed at 12.5 ft/s.
    maxSinkMs: 3.8,
  },
  // Normal category limit loads +3.8 / -1.52 g; failure is placed beyond the ultimate load.
  structure: { failPositiveG: 6.5, failNegativeG: 3.2 },
  assisted: {
    bankLimitDeg: 40,
    pitchUpLimitDeg: 22,
    pitchDownLimitDeg: 20,
    pitchRateDegS: 7,
    bankRateDegS: 25,
    maxG: 2.2,
    minG: 0.2,
    pitchOmega: 2.2,
    rollOmega: 2.2,
    alphaMarginDeg: 2,
    groundPitchLimitDeg: 10,
    sideslipDeg: 10,
  },
  stallWarningFactor: 1.08,
};
