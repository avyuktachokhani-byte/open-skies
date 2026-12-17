/**
 * Parameter shapes of the fighter flight model (design.md sections 2-5). Stored in
 * `FlightModelParams.engine` (the afterburning turbofan) and `FlightModelParams.fighter`
 * (everything else); only src/sim reads them. Angles are degrees where the name says `Deg`,
 * dynamic pressures are Pa, rates rad/s unless stated.
 */

/**
 * Afterburning (reheat) turbofan. Static thrust comes from the published ratings
 * (`published.engine.dryThrustKn` = MIL, `thrustKn` = MAX, per engine). Thrust lapse with Mach and
 * altitude follows Mattingly's low-bypass mixed-flow form (Mattingly, Heiser & Pratt, "Aircraft
 * Engine Design", 2nd ed., sec. 2.3.2, eq. 2.54):
 *   theta0 = theta (1 + 0.2 M^2), delta0 = delta (1 + 0.2 M^2)^3.5,
 *   lapse = delta0                                  for theta0 <= TR,
 *         = delta0 (1 - slope (theta0 - TR) / theta0) for theta0 > TR,
 * clamped to [0, maxLapse]; or, below Mach 1, a normalised thrust table (the F-16). The dry (MIL)
 * lapse adds the ram-drag term of a low dry specific thrust (see `dryRamDrag`), and both are
 * multiplied by the inlet's total-pressure recovery relative to the reference recovery the lapse
 * equations assume (see `inlet`).
 */
export interface AfterburningEngineParams {
  kind: 'afterburning-turbofan';
  /** Throttle ratio (theta0 break) of the maximum (wet) and military (dry) lapse. */
  wetThrottleRatio: number;
  dryThrottleRatio: number;
  /** Lapse slope above the break, wet and dry. */
  wetSlope: number;
  drySlope: number;
  /**
   * Ram-drag coefficient `a` of the dry lapse: MIL lapse = delta0 (1 - a M sqrt(theta / theta0)
   * - drySlope max(0, theta0 - TR) / theta0). Net thrust is mdot (V9 - V0) with mdot ~ delta0 /
   * sqrt(theta0) at fixed corrected flow and V0 ~ M sqrt(theta), so the ram drag per unit delta0
   * grows as M sqrt(theta / theta0) = M / sqrt(1 + 0.2 M^2); it matters for the dry rating, whose jet
   * velocity is low, and not for the afterburner (NASA TP-1538 Table VI: MIL / delta0 falls by 15-18 %
   * from Mach 0.2 to 1.0 at 30-40 kft, MAX / delta0 stays flat). 0 = Mattingly's form unchanged.
   */
  dryRamDrag: number;
  /**
   * Inlet type for the total-pressure recovery against Mach. 'reference': the MIL-E-5008B recovery
   * that Mattingly's lapse equations already contain (Aircraft Engine Design eq. 4.12c), so no
   * correction; 'normal-shock': a fixed pitot inlet whose recovery is the normal-shock total-pressure
   * ratio (the same book, sec. 10.2.3). Thrust is scaled by recovery / reference recovery (engine
   * airflow at constant corrected flow, the same book eq. 10.16), dry and wet alike.
   */
  inlet: 'reference' | 'normal-shock';
  /** Upper bound of the lapse (compressor-exit pressure limit at low altitude and high Mach). */
  maxLapse: number;
  /** Throttle-lever position of the MIL detent (fraction of travel from idle). */
  leverDetent: number;
  /** Afterburner ignition delay once the core is at MIL with the lever beyond the detent, s. */
  abLightDelayS: number;
  /** Time from light-off to full afterburner when the lever is snapped to MAX (segment staging), s. */
  abStagingS: number;
  /** Core rotor speed at idle and at MIL, percent (cockpit RPM gauge). */
  coreRpmIdlePct: number;
  coreRpmMilPct: number;
  /**
   * Installed thrust as a fraction of the published (uninstalled, test-bed) static rating, dry (MIL)
   * and wet (MAX): inlet total-pressure recovery, bleed and power extraction, nozzle and afterbody
   * losses. Applied to the whole thrust envelope (idle, MIL, MAX).
   */
  installedDry: number;
  installedWet: number;
  /**
   * Optional measured thrust table used below Mach 1 instead of the lapse formulas: MIL and MAX
   * thrust divided by the static rating, at Mach x altitude knots (bilinear). Above the last Mach
   * knot the thrust follows the lapse formulas from the table's last column (continuous).
   */
  normalisedTable?: NormalisedThrustTable;
}

export interface NormalisedThrustTable {
  mach: readonly number[];
  altFt: readonly number[];
  /** [machIndex][altIndex] */
  mil: readonly (readonly number[])[];
  max: readonly (readonly number[])[];
}

/** Mach-dependent aerodynamics (design.md 2.3). Every table is on the shared `mach` knots. */
export interface FighterAeroParams {
  mach: readonly number[];
  /** Zero-lift drag coefficient, clean, gear up, including wave drag. */
  cd0: readonly number[];
  /** Low-speed lift-curve slope of the complete aircraft, per rad. */
  liftSlope0: number;
  /** Clean maximum lift coefficient at low Mach (the peak of the rounded lift curve). */
  clMax0: number;
  /** Planform used for the Mach variation of the lift slope and of the leading-edge suction. */
  planform: { aspectRatio: number; sweepHalfChordDeg: number; sweepLeadingEdgeDeg: number; kappa: number };
  /** CLmax(M) / CLmax(0). */
  clMaxRatio: readonly number[];
  /**
   * Induced-drag parameter S(M) of K = S/(pi A) + (1 - S)/CLalpha. Up to Mach 1 it is the
   * leading-edge suction, 0..1. Above Mach 1 it is the effective value that gives the supersonic K of
   * `supersonicInducedFactor` (src/sim/fighter/aero.ts) at the knot, and it may be negative there (K
   * above 1/CLalpha: wave drag due to lift). Build it with `inducedDragTable`.
   */
  suction: readonly number[];
  /** Static margin (x_np - x_cg)/cbar at the model's CG: + stable. */
  staticMargin: readonly number[];
  /** Pitch and roll control power relative to Mach 0. */
  pitchPower: readonly number[];
  rollPower: readonly number[];
}

/** How the stick's angle-of-attack authority is bounded. */
export type AoaLimiter =
  /** NASA TP-1538 F-16 limiter on the g command: -0.322 g/deg above 15 deg, -1.322 g/deg above 20.4 deg. */
  | { kind: 'tp1538'; limitDeg: number }
  /** A hard limit: the FCS never commands more than `limitDeg`. */
  | { kind: 'hard'; limitDeg: number }
  /** No limiter: full aft stick commands `limitDeg` (the F/A-18E's 48 deg full-aft-stick equilibrium). */
  | { kind: 'stick'; limitDeg: number }
  /** Su-27 SDU: a soft stick-travel stop the limiting system moves to keep AoA and g inside the limits. */
  | { kind: 'pushback'; limitDeg: number };

export interface FighterControlParams {
  /** 'fbw': g / AoA command with NDI inner loops; 'sdu': Su-27 stability augmentation. */
  law: 'fbw' | 'sdu';
  /** Positive and negative load-factor limits (g; neg is negative). */
  gLimitPos: number;
  gLimitNeg: number;
  /** F/A-18E: full limit up to this mass, falling linearly in mass to `limitAtMtowG` at MTOW. */
  gSchedule?: { fullLimitUpToKg: number; limitAtMtowG: number };
  aoaLimiter: AoaLimiter;
  /** Most negative AoA the stick commands, deg. */
  aoaMinDeg: number;
  /** Roll-rate command at full lateral stick (FBW), deg/s. */
  rollRateDegS: number;
  /** Roll-rate command faded from 1 at `startDeg` AoA to `endFraction` at `endDeg`. */
  rollFade: { startDeg: number; endDeg: number; endFraction: number };
  /** Pedal and sideslip feedback faded out between these AoAs (F-16), or null. */
  rudderFade: { startDeg: number; endDeg: number } | null;
  /** g / AoA blend by dynamic pressure (Pa); null = pure g command in flight (F-16). */
  blend: { qLoPa: number; qHiPa: number } | null;
  /** Loop bandwidths: g/AoA outer loop wn, pitch-rate wq, roll-rate wp, yaw-rate wr (rad/s), sideslip gain kb (1/s). */
  gains: { wn: number; wq: number; wp: number; wr: number; kb: number };
  /** Largest pitch rate the outer loop commands, deg/s. */
  maxPitchRateDegS: number;
  /** Su-27 only (law 'sdu'). */
  sdu?: SduParams;
}

/** Su-27 SDU-10S stability augmentation (design.md 4.4). */
export interface SduParams {
  /** Short-period target: natural frequency (rad/s) and damping ratio of the alpha-q dynamics. */
  shortPeriodOmega: number;
  shortPeriodDamping: number;
  /** Full aft stick commands this much g above 1 g before the limiting stop (stick gearing). */
  stickG: number;
  /** Roll: mechanical flaperons + differential stabilator, authority limited above this dynamic pressure (Pa). */
  rollAuthorityQPa: number;
  /** Roll damper target time constant, s. */
  rollDamperTauS: number;
  /** Lateral control is kept up to this AoA, deg; faded over the 5 deg below it. */
  lateralLimitDeg: number;
  /** Above this IAS (km/h) with the gear up, the pedals have half travel. */
  pedalHalfAboveKmh: number;
  /** Yaw damper target, rad/s. */
  yawDamperOmega: number;
}

/** Effective high-lift configurations (design.md 4.8). Index 0 = up and away. */
export interface FighterHighLift {
  /** What lowers the high lift: the flap lever, the gear lever, or either. */
  mode: 'lever' | 'gear' | 'leverOrGear';
  /** Effective flap position of each configuration, 0..1, increasing. */
  positions: number[];
  labels: string[];
  /** Maximum-lift increment of each configuration (added to clMax0). */
  clMaxIncrement: number[];
}

export interface FighterParams {
  aero: FighterAeroParams;
  control: FighterControlParams;
  highLift: FighterHighLift;
  /**
   * Speedbrake: travel limit with the gear down (F-16: 43 of 60 deg), and, for types whose
   * speedbrake function deflects control surfaces (F/A-18E, F-35A), drag that grows as dynamic
   * pressure falls: factor = clamp(atZeroQ - qbar / refPa, min, max).
   */
  speedbrake: { gearDownLimit: number | null; qbarFade: { atZeroQ: number; refPa: number; min: number; max: number } | null };
  /** Brake parachute: drag area (m^2) and the highest CAS it may be streamed at (kt); null when not fitted. */
  dragChute: { cdAreaM2: number; maxDeployKcas: number } | null;
  /** Leading-edge flap schedule (TP-1538 form): deg = a alpha_deg - b qbar/p + c, limited to 0..max. */
  lef: { perAlpha: number; perQbarOverP: number; bias: number; maxDeg: number };
}
