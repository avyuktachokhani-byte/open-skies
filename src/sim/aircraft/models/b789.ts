/**
 * Boeing 787-9 (GEnx-1B) — tuned flight-model coefficients.
 *
 * Boeing publishes no aerodynamic data set. Stability and control derivatives are typical
 * values for a wide-body twin (Roskam Part I, Appendix B; Hanke & Nordwall, NASA CR-114494,
 * scaled by geometry). Performance coefficients are calibrated against the figures quoted
 * next to each number and checked by simulation in tests/unit/sim.
 */

import type { FlightModelParams } from '../../modelParams';

export const B789_MODEL: FlightModelParams = {
  // Raymer non-dimensional radii of gyration, jet transport with wing-mounted engines.
  gyrationM: { x: 7.2, y: 11.3, z: 13.5 },
  aero: {
    // Mean aerodynamic chord 246.9 in.
    chordM: 6.27,
    liftSlope: 5.3,
    lift0: 0.2,
    flapLift0: [0, 0.03, 0.32, 0.55, 0.68, 0.85, 1.0],
    // Clean (180 kt at 254 692 kg) and flaps 30 (VREF 144 kt / 1.23 at 192 776 kg) are the
    // figures in the aircraft data. No stall table is public for the intermediate detents:
    // their CLmax is interpolated between the two (1.75 / 1.90 / 2.05 / 2.12 / 2.25) and
    // expressed as the stall speed at maximum landing weight.
    stall: [
      { kcas: 180, massKg: 254692 },
      { kcas: 136, massKg: 192776 },
      { kcas: 130.5, massKg: 192776 },
      { kcas: 125.6, massKg: 192776 },
      { kcas: 123.5, massKg: 192776 },
      { kcas: 119.9, massKg: 192776 },
      { kcas: 117, massKg: 192776 },
    ],
    liftMin: -0.8,
    stallRoundDeg: 3,
    stallDropDeg: 6,
    flatPlateLift: 1.0,
    flatPlateDrag: 1.7,
    // Quarter-chord sweep 32.2 deg.
    machSweepCos: 0.846,
    liftMaxMachLoss: 0.6,
    liftElevator: -0.2,
    liftPitchRate: 6,
    spoilerLiftLoss: 0.25,
    groundEffectLift: 0.08,
    // Calibrated for a cruise lift-to-drag ratio of about 20 at Mach 0.85, FL390 (typical of
    // the type), which with the thrust lapse below puts the 300 fpm ceiling at 43 100 ft.
    drag0: 0.0142,
    oswald: 0.85,
    flapDrag: [0, 0.004, 0.01, 0.022, 0.03, 0.045, 0.06],
    gearDrag: 0.018,
    spoilerDrag: 0.04,
    // Drag divergence just above the Mach 0.85 cruise; `steep` is calibrated so that level
    // flight at full thrust at FL390 tops out between cruise Mach and MMO 0.90.
    wave: { mdd0: 0.9155, mddPerCl: 0.11, steep: 18 },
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
    pitchFlap: [0, 0, -0.03, -0.07, -0.09, -0.12, -0.15],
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
    // Bartel & Young (2008) take-off thrust lapse with Mach for a bypass ratio of 9.1.
    lapseM1: 1.31,
    lapseM2: 0.8,
    // Calibrated against the certified ceiling: 300 fpm left at 43 100 ft, Mach 0.85, 203.8 t.
    altitudeExponent: 0.56,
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
    // FAR 25.473 design sink rate is 10 ft/s; the 12 ft/s reserve-energy case (25.723) must be
    // absorbed without collapse. Failure is placed at 14 ft/s.
    maxSinkMs: 4.3,
  },
  // FAR 25 limit loads +2.5 / -1.0 g; ultimate 3.75 / -1.5 g. Failure is placed beyond ultimate.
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
    groundPitchLimitDeg: 10,
    sideslipDeg: 8,
  },
  stallWarningFactor: 1.08,
};
