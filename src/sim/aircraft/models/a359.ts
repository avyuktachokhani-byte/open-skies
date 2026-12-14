/**
 * Airbus A350-900 (Trent XWB-84) — tuned flight-model coefficients.
 *
 * Airbus publishes no aerodynamic data set. Stability and control derivatives are typical
 * values for a wide-body twin (Roskam Part I, Appendix B; Hanke & Nordwall, NASA CR-114494,
 * scaled by geometry). Performance coefficients are calibrated against the figures quoted
 * next to each number and checked by simulation in tests/unit/sim.
 */

import type { FlightModelParams } from '../../modelParams';

export const A359_MODEL: FlightModelParams = {
  // Raymer non-dimensional radii of gyration, jet transport with wing-mounted engines.
  gyrationM: { x: 7.8, y: 12.0, z: 14.5 },
  aero: {
    // ESTIMATE: Airbus does not publish the A350 mean aerodynamic chord; 7.5 m is scaled from
    // the 787-9 by mean geometric chord. It only sets the scale of the pitching-moment coefficients.
    chordM: 7.5,
    liftSlope: 5.3,
    lift0: 0.2,
    flapLift0: [0, 0.03, 0.3, 0.55, 0.7, 0.9],
    // Clean (170 kt at 280 t) and CONF FULL (140 kt approach speed / 1.23 at 207 t) are the
    // figures in the aircraft data. No stall table is public for the intermediate detents:
    // their CLmax is interpolated between the two (1.78 / 1.92 / 2.02 / 2.10) and expressed
    // as the stall speed at maximum landing weight.
    stall: [
      { kcas: 170, massKg: 280000 },
      { kcas: 126.2, massKg: 207000 },
      { kcas: 121.5, massKg: 207000 },
      { kcas: 118.4, massKg: 207000 },
      { kcas: 116.2, massKg: 207000 },
      { kcas: 114, massKg: 207000 },
    ],
    liftMin: -0.8,
    stallRoundDeg: 3,
    stallDropDeg: 6,
    flatPlateLift: 1.0,
    flatPlateDrag: 1.7,
    // Quarter-chord sweep 31.9 deg.
    machSweepCos: 0.849,
    liftMaxMachLoss: 0.6,
    liftElevator: -0.2,
    liftPitchRate: 6,
    spoilerLiftLoss: 0.25,
    groundEffectLift: 0.08,
    // Calibrated for a cruise lift-to-drag ratio of about 20 at Mach 0.85, FL390 (typical of
    // the type), which with the thrust lapse below puts the 300 fpm ceiling at 43 100 ft.
    drag0: 0.0129,
    oswald: 0.85,
    flapDrag: [0, 0.004, 0.01, 0.025, 0.035, 0.06],
    gearDrag: 0.016,
    spoilerDrag: 0.04,
    // Drag divergence just above the Mach 0.85 cruise; `steep` is calibrated so that level
    // flight at full thrust at FL390 tops out between cruise Mach and MMO 0.89.
    wave: { mdd0: 0.909, mddPerCl: 0.11, steep: 18 },
    sideBeta: -0.9,
    sideRudder: -0.1,
    sideCrossflow: 0.5,
    rollBeta: -0.12,
    rollP: -0.45,
    rollR: 0.15,
    rollAileron: 0.05,
    rollRudder: -0.004,
    stallAsymmetryDeg: 0.3,
    pitch0: 0.04,
    pitchAlpha: -1.2,
    pitchQ: -22,
    pitchElevator: 0.8,
    pitchTrim: 1.2,
    pitchFlap: [0, 0, -0.03, -0.08, -0.1, -0.14],
    pitchStall: -0.25,
    pitchSpoiler: 0.02,
    yawBeta: 0.14,
    // Includes the yaw damper.
    yawR: -0.3,
    yawP: -0.03,
    yawRudder: 0.04,
    yawAileron: -0.003,
  },
  engine: {
    kind: 'turbofan',
    // Bartel & Young (2008) take-off thrust lapse with Mach for a bypass ratio of 9.6.
    lapseM1: 1.34,
    lapseM2: 0.82,
    // Calibrated against the certified ceiling: 300 fpm left at 43 100 ft, Mach 0.85, 224 t.
    altitudeExponent: 0.55,
    idleThrust: 0.05,
    idleRamPerMach: 0.08,
    n1Max: 100,
    // Idle to take-off thrust in about 7 s.
    spoolBase: 0.035,
    spoolGain: 0.4,
    spoolDown: 0.3,
  },
  systems: {
    flapTimeS: 35,
    gearTimeS: 12,
    spoilerTimeS: 1.5,
    elevatorRate: 2,
    aileronRate: 2.5,
    rudderRate: 1.5,
    trimRate: 0.04,
    takeoffTrim: 0.1,
  },
  gear: {
    dampingRatio: 0.35,
    rollingFriction: 0.015,
    brakeFriction: 0.5,
    tyreFriction: 0.8,
    steerLowDeg: 40,
    steerHighDeg: 6,
    steerFadeStartMs: 8,
    steerFadeEndMs: 35,
    // CS 25.473 design sink rate is 10 ft/s; the 12 ft/s reserve-energy case (CS 25.723) must
    // be absorbed without collapse. Failure is placed at 14 ft/s.
    maxSinkMs: 4.3,
  },
  // CS-25 limit loads +2.5 / -1.0 g; ultimate 3.75 / -1.5 g. Failure is placed beyond ultimate.
  structure: { failPositiveG: 4.5, failNegativeG: 2.0 },
  assisted: {
    bankLimitDeg: 35,
    pitchUpLimitDeg: 20,
    pitchDownLimitDeg: 20,
    pitchRateDegS: 3.5,
    bankRateDegS: 10,
    maxG: 1.8,
    minG: 0.4,
    pitchOmega: 1.1,
    rollOmega: 1.3,
    alphaMarginDeg: 2.5,
    groundPitchLimitDeg: 9.5,
    sideslipDeg: 8,
  },
  stallWarningFactor: 1.08,
};
