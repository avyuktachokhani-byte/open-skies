/**
 * Airbus A320neo (LEAP-1A26) — tuned flight-model coefficients.
 *
 * Airbus publishes no aerodynamic data set. Stability and control derivatives are typical
 * values for a twin-jet transport of this layout (Roskam Part I, Appendix B, and the
 * low-speed data in Hanke & Nordwall, NASA CR-114494, scaled by geometry). Performance
 * coefficients are calibrated against the figures quoted next to each number and checked by
 * simulation in tests/unit/sim.
 */

import type { FlightModelParams } from '../../modelParams';

export const A320NEO_MODEL: FlightModelParams = {
  // Raymer non-dimensional radii of gyration, jet transport with wing-mounted engines.
  gyrationM: { x: 4.4, y: 7.0, z: 8.2 },
  aero: {
    // Mean aerodynamic chord 4.19 m (Airbus weight-and-balance reference).
    chordM: 4.19,
    liftSlope: 5.5,
    lift0: 0.2,
    flapLift0: [0, 0.02, 0.45, 0.58, 0.7, 1.1],
    // Clean and CONF FULL are the figures in the aircraft data (171 kt at 79 t; 131.5 kt
    // approach speed / 1.23 at 67.4 t). The intermediate detents are the FCOM-derived VS1g
    // values at 65 t from the FlyByWire A32NX table: CONF 1 127, 1+F 117, 2 114, 3 112 kt.
    stall: [
      { kcas: 171, massKg: 79000 },
      { kcas: 127, massKg: 65000 },
      { kcas: 117, massKg: 65000 },
      { kcas: 114, massKg: 65000 },
      { kcas: 112, massKg: 65000 },
      { kcas: 107, massKg: 67400 },
    ],
    liftMin: -0.8,
    stallRoundDeg: 3,
    stallDropDeg: 6,
    flatPlateLift: 1.0,
    flatPlateDrag: 1.7,
    // Quarter-chord sweep 25 deg.
    machSweepCos: 0.906,
    // Buffet onset: usable lift falls to about 0.85 at Mach 0.78 (1.3 g margin at FL370-390).
    liftMaxMachLoss: 0.65,
    liftElevator: -0.2,
    liftPitchRate: 6,
    spoilerLiftLoss: 0.25,
    groundEffectLift: 0.08,
    // Calibrated for a cruise lift-to-drag ratio of about 17.5 at Mach 0.78, FL370 (typical
    // of the type), which with the thrust lapse below puts the 300 fpm ceiling at 39 800 ft.
    drag0: 0.0185,
    oswald: 0.82,
    flapDrag: [0, 0.005, 0.018, 0.03, 0.045, 0.08],
    gearDrag: 0.02,
    spoilerDrag: 0.045,
    // Drag divergence just above the Mach 0.78 cruise; `steep` is calibrated so that level
    // flight at full thrust at FL370 tops out between cruise Mach and MMO 0.82.
    wave: { mdd0: 0.844, mddPerCl: 0.11, steep: 18 },
    sideBeta: -0.9,
    sideRudder: -0.1,
    sideCrossflow: 0.5,
    rollBeta: -0.11,
    rollP: -0.45,
    rollR: 0.15,
    // Ailerons plus roll spoilers: about 25 deg/s at approach speed.
    rollAileron: 0.05,
    rollRudder: -0.004,
    stallAsymmetryDeg: 0.3,
    pitch0: 0.04,
    pitchAlpha: -1.2,
    pitchQ: -22,
    pitchElevator: 0.8,
    // Trimmable horizontal stabiliser: more authority than the elevator.
    pitchTrim: 1.2,
    pitchFlap: [0, 0, -0.04, -0.07, -0.09, -0.16],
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
    // Bartel & Young (2008) take-off thrust lapse with Mach for a bypass ratio of 11.
    lapseM1: 1.43,
    lapseM2: 0.86,
    // Calibrated against the certified ceiling: 300 fpm left at 39 800 ft, Mach 0.78, 63.2 t.
    altitudeExponent: 0.6,
    idleThrust: 0.05,
    idleRamPerMach: 0.08,
    n1Max: 100,
    // Idle to take-off thrust in about 6 s (certification requires 8 s or less from flight idle).
    spoolBase: 0.04,
    spoolGain: 0.42,
    spoolDown: 0.35,
  },
  systems: {
    flapTimeS: 30,
    gearTimeS: 10,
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
    // Carbon brakes with anti-skid on a dry runway.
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
    pitchRateDegS: 4,
    bankRateDegS: 12,
    maxG: 1.8,
    minG: 0.4,
    pitchOmega: 1.3,
    rollOmega: 1.5,
    alphaMarginDeg: 2.5,
    // Tail strike at 11.7 deg with the main gear compressed (Airbus).
    groundPitchLimitDeg: 10.5,
    sideslipDeg: 8,
  },
  stallWarningFactor: 1.08,
};
