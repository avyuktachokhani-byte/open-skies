/**
 * Cessna 172S — tuned flight-model coefficients.
 *
 * Stability and control derivatives start from the Cessna 172 data set in Roskam, "Airplane
 * Flight Dynamics and Automatic Flight Controls", Part I, Appendix B (per-radian derivatives
 * multiplied by the control travel to give the full-deflection values used here). Performance
 * coefficients are calibrated against the POH figures quoted next to each number; the
 * calibration is checked by simulation in tests/unit/sim.
 */

import type { FlightModelParams } from '../../modelParams';

export const C172S_MODEL: FlightModelParams = {
  // Roskam: Ixx 948, Iyy 1346, Izz 1967 slug ft^2 at 2650 lb -> radii of gyration.
  gyrationM: { x: 1.11, y: 1.32, z: 1.6 },
  aero: {
    // POH section 6: MAC 58.80 in.
    chordM: 1.494,
    // Roskam CL_alpha 4.6 /rad for the wing-body; 4.9 with the tail.
    liftSlope: 4.9,
    lift0: 0.3,
    flapLift0: [0, 0.22, 0.42, 0.58],
    // POH Figure 5-3, 2550 lb, most forward CG, power off: UP 53 KCAS, 10 deg 51, FULL 48
    // (20 deg interpolated). These set CLmax per detent: 1.54 / 1.66 / 1.77 / 1.88.
    stall: [
      { kcas: 53, massKg: 1157 },
      { kcas: 51, massKg: 1157 },
      { kcas: 49.5, massKg: 1157 },
      { kcas: 48, massKg: 1157 },
    ],
    liftMin: -1.0,
    stallRoundDeg: 4,
    // NACA 2412 wing with washout: a gentle but definite break.
    stallDropDeg: 7,
    flatPlateLift: 1.0,
    flatPlateDrag: 1.7,
    machSweepCos: 0,
    liftMaxMachLoss: 0,
    // Roskam CL_delta_e 0.43 /rad x 28 deg up travel; a download for nose-up elevator.
    liftElevator: -0.2,
    liftPitchRate: 3.9,
    spoilerLiftLoss: 0,
    groundEffectLift: 0.08,
    // Calibrated against POH cruise: 124 KTAS at 8500 ft, 75 % power, 2550 lb.
    drag0: 0.0298,
    // Calibrated against POH Figure 5-6: 730 fpm at sea level, 74 KIAS, and the 14 000 ft service ceiling.
    oswald: 0.72,
    flapDrag: [0, 0.012, 0.03, 0.055],
    gearDrag: 0,
    spoilerDrag: 0,
    wave: null,
    sideBeta: -0.31,
    sideRudder: -0.056,
    sideCrossflow: 0.6,
    rollBeta: -0.089,
    rollP: -0.47,
    rollR: 0.096,
    // Roskam Cl_delta_a 0.178 /rad x 17.5 deg mean travel.
    rollAileron: 0.054,
    rollRudder: -0.0044,
    stallAsymmetryDeg: 0.5,
    pitch0: 0.04,
    pitchAlpha: -0.89,
    pitchQ: -12.4,
    // Roskam Cm_delta_e -1.28 /rad x 28 deg.
    pitchElevator: 0.62,
    pitchTrim: 0.22,
    pitchFlap: [0, -0.01, -0.02, -0.03],
    pitchStall: -0.25,
    pitchSpoiler: 0,
    yawBeta: 0.065,
    yawR: -0.099,
    yawP: -0.03,
    // Roskam Cn_delta_r -0.0657 /rad x 17.5 deg.
    yawRudder: 0.02,
    yawAileron: -0.006,
  },
  engine: {
    kind: 'piston',
    // Lycoming IO-360-L2A, normally aspirated: Gagg-Ferrar altitude law.
    criticalDensityRatio: null,
    idlePower: 0.03,
    // McCauley 76 in fixed-pitch propeller. Efficiency, static thrust and blend are calibrated
    // together against the POH cruise speed, sea-level climb rate, service ceiling and
    // take-off ground roll (960 ft).
    propEfficiency: 0.88,
    staticThrustN: 2200,
    thrustBlend: 3,
    // POH: static RPM 2300-2400 at full throttle; 2700 RPM is only reached in fast level flight.
    fixedPitch: { staticRpmFraction: 0.86, fullRpmSpeedMs: 62 },
    ratedRpm: 2700,
    idleRpm: 650,
    windmillDrag: 0.1,
    responseS: 0.4,
    tailWash: 0.5,
    rotation: 1,
    pFactor: 0.12,
    swirl: 0.03,
  },
  systems: {
    // Electric flaps: about 3 deg/s.
    flapTimeS: 9,
    gearTimeS: 1,
    spoilerTimeS: 1,
    elevatorRate: 3,
    aileronRate: 4,
    rudderRate: 3,
    trimRate: 0.1,
    takeoffTrim: 0.1,
  },
  gear: {
    dampingRatio: 0.3,
    rollingFriction: 0.02,
    // Dry-runway braking that reproduces the POH landing ground roll (575 ft) within about 15 %.
    brakeFriction: 0.5,
    tyreFriction: 0.8,
    steerLowDeg: 15,
    steerHighDeg: 6,
    steerFadeStartMs: 5,
    steerFadeEndMs: 20,
    // Spring-steel main gear: FAR 23.473 design sink rate is at most 10 ft/s; failure is
    // placed at 13 ft/s.
    maxSinkMs: 4.0,
  },
  // Normal category limit loads +3.8 / -1.52 g; ultimate is 1.5 times that. Failure is placed beyond ultimate.
  structure: { failPositiveG: 6.5, failNegativeG: 3.2 },
  assisted: {
    bankLimitDeg: 40,
    pitchUpLimitDeg: 22,
    pitchDownLimitDeg: 20,
    pitchRateDegS: 8,
    bankRateDegS: 30,
    maxG: 2.2,
    minG: 0.2,
    pitchOmega: 2.5,
    rollOmega: 2.5,
    alphaMarginDeg: 2,
    groundPitchLimitDeg: 10,
    sideslipDeg: 10,
  },
  // The reed horn sounds 5 to 10 kt above the stall (POH section 7).
  stallWarningFactor: 1.1,
};
