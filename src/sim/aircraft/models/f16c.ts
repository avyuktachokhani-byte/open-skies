/**
 * Lockheed Martin F-16C Block 50 (one F110-GE-129) — tuned flight-model coefficients.
 *
 * Status of every number: PUBLISHED (with the source), DERIVED (with the rule), FIT (adjusted until
 * the model reproduces the published figure named next to it; a regression test, not a
 * prediction) or ESTIMATE (typical value for the class, no source). The model's predictions of the
 * published figures, with errors, are in tests/unit/sim/fighters/.
 *
 * Main sources: NASA TP-1538 (Nguyen et al. 1979, F-16 simulator study: geometry and inertias
 * Table I, lift curve Fig. 9, engine Table VI and power-level law, flight-control system App. A);
 * Yechout et al., "Introduction to Aircraft Flight Mechanics" (AIAA 2003), Table 1.2 (F-16 CD0 and
 * K at Mach 0.1-2.0, from Brandt et al. 1997); NASA SP-2014-618 (Piccirillo, "Elegance in Flight":
 * the Large Normal Shock Inlet of the F110 F-16s); jets-research figures (Wikipedia F-16 and F110
 * specifications, Code One).
 */

import type { FlightModelParams } from '../../modelParams';
import { afterburningEngine, FIGHTER_MACH, fighterAssisted, GENERIC_CLMAX_RATIO, inducedDrag, onMachGrid, staticMarginTable, withDefaultControlPower } from './fighterCommon';

/**
 * TP-1538 reference planform: aspect ratio 3.0, leading-edge sweep 40 deg; half-chord sweep 25 deg
 * and section factor 0.95 (design.md 2.4).
 */
const PLANFORM = { aspectRatio: 3.0, sweepHalfChordDeg: 25, sweepLeadingEdgeDeg: 40, kappa: 0.95 };

/**
 * NASA TP-1538 Table VI, F100 (F-16A) thrust in lbf at Mach 0.2-1.0 x 0-50,000 ft, MIL and MAX
 * rows. The model uses its SHAPE: each row is divided by the table's static thrust (MIL 12,640 lbf
 * and MAX 20,831 lbf, the Mach 0 extrapolations, design.md 3.2) and multiplied by the F110-GE-129's
 * published static ratings times the installed fraction (fighterCommon INSTALLED_FRACTION: the
 * table's static values are 86-87 % of the F100-PW-100's own ratings, so the table carries the
 * F-16's installation losses). That use for a Block 50 is DERIVED, not published.
 */
const TP1538_ALT_FT = [0, 10000, 20000, 30000, 40000, 50000];
const TP1538_MIL_LBF = [
  [12680, 9150, 6313, 4040, 2470, 1400],
  [12610, 9312, 6610, 4290, 2600, 1560],
  [12640, 9839, 7090, 4660, 2840, 1660],
  [12390, 10176, 7750, 5320, 3250, 1930],
  [11680, 9848, 8050, 6100, 3800, 2310],
];
const TP1538_MAX_LBF = [
  [21420, 15700, 11225, 7323, 4435, 2600],
  [22700, 16860, 12250, 8154, 5000, 2835],
  [24240, 18910, 13760, 9285, 5700, 3215],
  [26070, 21075, 15975, 11115, 6860, 3950],
  [28886, 23319, 18300, 13484, 8642, 5057],
];
const F100_MIL_STATIC_LBF = 12640;
const F100_MAX_STATIC_LBF = 20831;

/**
 * The normalised table with a Mach 0 row added: the Mach 0.2 row scaled so that sea level is
 * exactly the static rating (DERIVED: the published static thrust is the Mach 0 value at sea level;
 * the altitude shape is the Mach 0.2 row's).
 */
function normalisedRows(rows: number[][], staticLbf: number): number[][] {
  const first = rows[0];
  return [first.map((v) => v / first[0]), ...rows.map((row) => row.map((v) => v / staticLbf))];
}

export const F16C_MODEL: FlightModelParams = {
  // DERIVED: NASA TP-1538 Table I inertias (Ixx 9,496, Iyy 55,814, Izz 63,100 slug ft2 at 9,299 kg)
  // as radii of gyration, kept at the Block 50 mass.
  gyrationM: { x: 1.177, y: 2.853, z: 3.033 },
  aero: {
    // TP-1538 Table I: mean aerodynamic chord 3.45 m.
    chordM: 3.45,
    // TP-1538 Fig. 9: CL 0.74 at 10 deg (0.074 per degree, 0-10 deg).
    liftSlope: 4.24,
    lift0: 0,
    // Effective high-lift configurations (fighter.highLift): clean (LEF scheduled by the FLCS, its
    // lift is inside the clean curve) and TEF / flaperons down 20 deg. ESTIMATE, sized so that the
    // 13 deg on-speed AoA comes out at 150-165 kt at landing weights (jets-research derived band).
    flapLift0: [0, 0.06],
    // Fighters: maximum lift is fighter.aero.clMax0 + highLift.clMaxIncrement (no stall points).
    stall: [],
    // ESTIMATE: TP-1538 Fig. 9 is drawn for positive AoA only.
    liftMin: -0.9,
    // With CLmax 1.58 and 12 deg of rounding the model gives CL 1.56 at 25 deg (TP-1538 Fig. 9:
    // 1.56) and the flat-plate term below gives 1.73 / 1.88 at 30 / 35 deg (Fig. 9: 1.81 / 1.89).
    stallRoundDeg: 9.75,
    stallDropDeg: 5,
    flatPlateLift: 2.0,
    flatPlateDrag: 1.6,
    machSweepCos: 0,
    liftMaxMachLoss: 0,
    // ESTIMATE (TP-1538 order of magnitude: CL per unit stabilator, nose-up stabilator lowers lift).
    liftElevator: -0.2,
    liftPitchRate: 3,
    spoilerLiftLoss: 0,
    groundEffectLift: 0.05,
    // Fighters: zero-lift drag from fighter.aero.cd0 (this is its Mach 0 value).
    drag0: 0.0169,
    oswald: 0.8,
    flapDrag: [0, 0.02],
    // ESTIMATE (design.md 4.8).
    gearDrag: 0.02,
    // ESTIMATE: two 60 deg split speedbrake panels of about 1.4 m2 each.
    spoilerDrag: 0.07,
    wave: null,
    // Lateral-directional derivatives: ESTIMATES of the F-16's low-AoA values (TP-1538 tables).
    sideBeta: -1.0,
    sideRudder: -0.06,
    sideCrossflow: 0.5,
    rollBeta: -0.08,
    rollP: -0.3,
    rollR: 0.05,
    // Flaperons plus differential stabilator: authority for the 324 deg/s command at 350 KCAS.
    rollAileron: 0.06,
    rollRudder: 0.005,
    stallAsymmetryDeg: 0.3,
    pitch0: 0,
    // Fighters: = -liftSlope x staticMargin at Mach 0 (the flight model uses the Mach table).
    pitchAlpha: 0.212,
    pitchQ: -6,
    // All-moving stabilator, +-25 deg (TP-1538): Cm per unit command, ESTIMATE.
    pitchElevator: 0.36,
    // The stabilator is its own trim.
    pitchTrim: 0.36,
    pitchFlap: [0, -0.03],
    pitchStall: -0.1,
    pitchSpoiler: 0,
    yawBeta: 0.15,
    yawR: -0.4,
    yawP: -0.03,
    yawRudder: 0.04,
    yawAileron: -0.003,
  },
  // Wet throttle ratio 1.13 FIT to Mach 2.05 at 40,000 ft with the published supersonic drag and the
  // inlet below (design.md 3.2: the throttle ratio is the variable to move, not the drag).
  engine: afterburningEngine(1.13, 1.5, {
    // NASA (Piccirillo, "Elegance in Flight", NASA SP-2014-618, p. 84): the F110 F-16s have the
    // fixed "Large Normal Shock Inlet"; a pitot inlet's recovery is the normal-shock total-pressure
    // ratio (Aircraft Engine Design sec. 10.2.3).
    inlet: 'normal-shock',
    normalisedTable: {
      mach: [0, 0.2, 0.4, 0.6, 0.8, 1.0],
      altFt: TP1538_ALT_FT,
      mil: normalisedRows(TP1538_MIL_LBF, F100_MIL_STATIC_LBF),
      max: normalisedRows(TP1538_MAX_LBF, F100_MAX_STATIC_LBF),
    },
  }),
  systems: {
    flapTimeS: 3,
    gearTimeS: 6,
    spoilerTimeS: 2,
    // TP-1538: stabilator 60 deg/s on +-25 deg, rudder 120 deg/s on +-30 deg; flaperons ESTIMATE.
    elevatorRate: 2.4,
    aileronRate: 3,
    rudderRate: 4,
    trimRate: 0.1,
    takeoffTrim: 0,
  },
  gear: {
    dampingRatio: 0.35,
    rollingFriction: 0.02,
    brakeFriction: 0.45,
    tyreFriction: 0.8,
    // ESTIMATE: nose-wheel steering +-32 deg at taxi speed, a few degrees at take-off speed.
    steerLowDeg: 32,
    steerHighDeg: 6,
    steerFadeStartMs: 8,
    steerFadeEndMs: 40,
    // ESTIMATE: land-based fighter, 10 ft/s design sink rate; failure placed at 13 ft/s.
    maxSinkMs: 4,
  },
  // Fighters: the flight model uses 1.5 x the FCS g limits (design.md 5); these are the same numbers.
  structure: { failPositiveG: 13.5, failNegativeG: 4.5 },
  // ESTIMATE: about 15 deg to a tail scrape with the struts compressed; 12 deg kept.
  assisted: fighterAssisted(12),

  stallWarningFactor: 1.1,
  fighter: {
    aero: withDefaultControlPower({
      mach: FIGHTER_MACH,
      // PUBLISHED: Yechout et al., "Introduction to Aircraft Flight Mechanics" (AIAA 2003) Table 1.2,
      // from Brandt et al. 1997: 0.0169 flat to Mach 0.86, 0.0430 at 1.05, 0.0382 at 1.5, 0.0358 at
      // 2.0. The 0.95 knot shapes the drag rise (ESTIMATE); the 1.1 and 1.2 knots are FIT to 800 kt at
      // sea level with the engine below; the 3.0 knot carries the published 1.5-2.0 slope on (ESTIMATE).
      cd0: onMachGrid([
        [0.86, 0.0169],
        [0.95, 0.024],
        [1.05, 0.043],
        [1.1, 0.049],
        [1.2, 0.049],
        [1.5, 0.0382],
        [2.0, 0.0358],
        [3.0, 0.031],
      ]),
      liftSlope0: 4.24,
      clMax0: 1.564,
      planform: PLANFORM,
      clMaxRatio: GENERIC_CLMAX_RATIO,
      // Up to Mach 1: leading-edge suction FIT to Yechout's K, 0.117 (Mach 0.1-0.86) gives 0.92 and
      // 0.128 at Mach 1.05 gives 0.83. Above: the supersonic form, which gives Yechout's published K
      // (0.128 / 0.252 / 0.367 at Mach 1.05 / 1.5 / 2.0) with this planform.
      suction: inducedDrag(
        PLANFORM,
        4.24,
        onMachGrid([
          [0.86, 0.92],
          [1.05, 0.83],
          [1.556, 0],
        ]),
      ),
      // ESTIMATE: relaxed static stability subsonic (TP-1538 reference CG 0.35 MAC), stable supersonic.
      staticMargin: staticMarginTable(-0.05, 0.1),
    }),
    control: {
      law: 'fbw',
      // TP-1538 App. A: +9 g (Category I); the negative limit is not published (ESTIMATE -3).
      gLimitPos: 9,
      gLimitNeg: -3,
      // TP-1538 App. A limiter: about 25 deg in 1-g flight.
      aoaLimiter: { kind: 'tp1538', limitDeg: 25 },
      aoaMinDeg: -15,
      // Code One: 324 deg/s maximum roll-rate command.
      rollRateDegS: 324,
      // TP-1538 / jets-research: roll command reduced at high AoA (off above 29 deg).
      rollFade: { startDeg: 15, endDeg: 29, endFraction: 0.15 },
      // Rudder (pedal and sideslip feedback) faded out between 20 and 30 deg AoA.
      rudderFade: { startDeg: 20, endDeg: 30 },
      // The F-16 FLCS commands g at every speed (no AoA blend in up-and-away flight).
      blend: null,
      gains: { wn: 3, wq: 8, wp: 6, wr: 3, kb: 2.5 },
      maxPitchRateDegS: 40,
    },
    highLift: {
      // TP-1538: the flaperons droop with the gear down; ALT FLAPS lowers them with the gear up.
      mode: 'leverOrGear',
      positions: [0, 1],
      labels: ['UP', 'TEF DOWN'],
      clMaxIncrement: [0, 0.06],
    },
    // TP-1538: 60 deg; 43 deg with the gear down (Dash-1 quotation, C).
    speedbrake: { gearDownLimit: 43 / 60, qbarFade: null },
    dragChute: null,
    // TP-1538 leading-edge-flap schedule: 1.38 alpha - 9.05 qbar/p + 1.45 deg, 0..25 deg.
    lef: { perAlpha: 1.38, perQbarOverP: 9.05, bias: 1.45, maxDeg: 25 },
  },
};
