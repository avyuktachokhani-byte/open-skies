import type { AfterburningEngineParams, FighterParams } from './fighter/params';

export type { AfterburningEngineParams, FighterParams } from './fighter/params';

/**
 * Shape of the tuned flight-model coefficients stored in `AircraftSpec.model`.
 *
 * Only the flight model (src/sim/flightModel.ts) reads these. All angles are radians unless a
 * name ends in `Deg`; all coefficients are non-dimensional on the published wing area, span
 * (lateral) and mean aerodynamic chord (longitudinal).
 *
 * Control-derivative convention: every control coefficient is the increment at FULL deflection
 * of the normalised control (elevator +1 = full nose-up, aileron +1 = full right roll, rudder
 * +1 = full nose-right, pitch trim +1 = full nose-up).
 */

/** A published (or cited) 1-g stall speed for one flap detent. */
export interface StallPoint {
  /** Calibrated airspeed, knots. */
  kcas: number;
  /** Mass the speed is quoted at, kg. */
  massKg: number;
}

export interface AeroParams {
  /** Mean aerodynamic chord, m. */
  chordM: number;

  // ---- lift -------------------------------------------------------------------------------
  /** Low-speed lift-curve slope of the whole aircraft, per radian. */
  liftSlope: number;
  /** Lift coefficient at zero body angle of attack, flaps up. */
  lift0: number;
  /** Shift of the lift curve at constant angle of attack, one entry per flap detent. */
  flapLift0: number[];
  /**
   * 1-g stall speed per flap detent; sets the maximum lift coefficient of each configuration.
   * Fighters: empty (their maximum lift is `fighter.aero.clMax0` plus the high-lift increments).
   */
  stall: StallPoint[];
  /** Most negative lift coefficient (inverted stall), flaps up. */
  liftMin: number;
  /** Angle over which the lift curve rounds off from linear to its peak. */
  stallRoundDeg: number;
  /** Angle over which lift falls from the peak to the separated-flow (flat plate) value. */
  stallDropDeg: number;
  /** Separated flow: CL = flatPlateLift * sin(2 alpha), CD += flatPlateDrag * sin^2(alpha). */
  flatPlateLift: number;
  flatPlateDrag: number;
  /**
   * Compressibility: lift slope is multiplied by 1 / sqrt(1 - (M * machSweepCos)^2)
   * (Prandtl-Glauert on the Mach number normal to the swept wing). 0 disables it.
   */
  machSweepCos: number;
  /** Fraction of maximum lift lost per unit Mach above 0.25 (shock-induced separation / buffet). */
  liftMaxMachLoss: number;
  /** Tail lift at full nose-up elevator (negative: a download). */
  liftElevator: number;
  /** Lift due to non-dimensional pitch rate q c / 2V. */
  liftPitchRate: number;
  /** Fraction of wing lift dumped by full spoilers / speedbrakes. */
  spoilerLiftLoss: number;
  /** Extra lift in ground effect at zero height, as a fraction (fades with height / span). */
  groundEffectLift: number;

  // ---- drag -------------------------------------------------------------------------------
  /** Zero-lift drag coefficient, clean (fixed gear included for fixed-gear types). */
  drag0: number;
  /** Oswald span efficiency: induced drag = CL^2 / (pi * e * AR). */
  oswald: number;
  /** Profile-drag increment per flap detent. */
  flapDrag: number[];
  /** Drag increment with the gear down (retractable types). */
  gearDrag: number;
  /** Drag increment at full spoilers. */
  spoilerDrag: number;
  /**
   * Transonic drag rise (jets), or null. Drag-divergence Mach number Mdd = mdd0 - mddPerCl * CL;
   * below it Lock's law CDw = 20 (M - Mcrit)^4 with Mcrit = Mdd - 0.108, beyond it an additional
   * steep * (M - Mdd)^2.
   */
  wave: { mdd0: number; mddPerCl: number; steep: number } | null;

  // ---- side force -------------------------------------------------------------------------
  sideBeta: number;
  sideRudder: number;
  /** Cross-flow drag of the fuselage and fin at large sideslip: CY -= sideCrossflow sin b |sin b|. */
  sideCrossflow: number;

  // ---- rolling moment ---------------------------------------------------------------------
  rollBeta: number;
  rollP: number;
  rollR: number;
  rollAileron: number;
  rollRudder: number;
  /** Left-wing angle-of-attack bias, degrees: which wing lets go first at the stall. */
  stallAsymmetryDeg: number;

  // ---- pitching moment --------------------------------------------------------------------
  pitch0: number;
  pitchAlpha: number;
  pitchQ: number;
  pitchElevator: number;
  /** Full nose-up pitch trim (trim tab or trimmable stabiliser). */
  pitchTrim: number;
  /** Pitching-moment increment per flap detent. */
  pitchFlap: number[];
  /** Extra nose-down moment when the flow is fully separated (the pitch break at the stall). */
  pitchStall: number;
  pitchSpoiler: number;

  // ---- yawing moment ----------------------------------------------------------------------
  yawBeta: number;
  yawR: number;
  yawP: number;
  yawRudder: number;
  yawAileron: number;
}

export interface PistonEngineParams {
  kind: 'piston';
  /**
   * Density ratio at the critical altitude of a turbocharged engine: full rated power is held
   * while sigma >= this value and falls in proportion to density above. Null for a normally
   * aspirated engine, which follows the Gagg-Ferrar law P/P0 = (sigma - 0.117) / 0.883.
   */
  criticalDensityRatio: number | null;
  /** Power at idle as a fraction of rated. */
  idlePower: number;
  /** Peak propulsive efficiency of the propeller. */
  propEfficiency: number;
  /** Static thrust per engine at the static full-throttle power, sea level, N. */
  staticThrustN: number;
  /** Sharpness of the blend between the static-thrust limit and eta * P / V. */
  thrustBlend: number;
  /**
   * Fixed-pitch propeller: at full throttle the engine only reaches rated RPM (and rated power)
   * at `fullRpmSpeedMs`; at rest it turns `staticRpmFraction` of rated RPM. Null for a
   * constant-speed propeller, which holds rated RPM.
   */
  fixedPitch: { staticRpmFraction: number; fullRpmSpeedMs: number } | null;
  /** Propeller RPM at rated power and at idle (for instruments and audio). */
  ratedRpm: number;
  idleRpm: number;
  /** Windmilling drag of a throttled-back propeller: D = windmillDrag * qbar * disc area. */
  windmillDrag: number;
  /** Power response time constant, s. */
  responseS: number;
  /** Share of the propeller slipstream dynamic pressure felt by the tail (0 = tail outside it). */
  tailWash: number;
  /** +1 for propellers turning clockwise seen from the cockpit, 0 to ignore torque effects. */
  rotation: number;
  /** P-factor: yawing moment = -rotation * pFactor * thrust * prop diameter * sin(alpha). */
  pFactor: number;
  /** Spiral slipstream on the fin: yawing moment = -rotation * swirl * thrust * prop diameter at rest. */
  swirl: number;
}

export interface TurbofanEngineParams {
  kind: 'turbofan';
  /**
   * Maximum thrust = static rating * altitude factor * (1 - lapseM1 * M + lapseM2 * M^2).
   * The Mach terms follow Bartel & Young (2008) for the engine's bypass ratio. The altitude
   * factor is sigma^altitudeExponent in the troposphere (sigma = density ratio) and falls in
   * proportion to density above the tropopause.
   */
  lapseM1: number;
  lapseM2: number;
  altitudeExponent: number;
  /** Idle thrust at rest as a fraction of the static rating. */
  idleThrust: number;
  /** Ram drag at idle: idle thrust fraction falls by this much per unit Mach. */
  idleRamPerMach: number;
  /** N1 at full thrust, percent. */
  n1Max: number;
  /** Spool-up rate in thrust fraction per second: spoolBase + spoolGain * current fraction. */
  spoolBase: number;
  spoolGain: number;
  /** Spool-down rate, thrust fraction per second. */
  spoolDown: number;
}

export interface SystemsParams {
  /** Seconds for the flaps to travel from fully up to fully down. */
  flapTimeS: number;
  /** Seconds for a full gear extension or retraction. */
  gearTimeS: number;
  /** Seconds for full spoiler travel. */
  spoilerTimeS: number;
  /** Control-surface rates, full deflections per second. */
  elevatorRate: number;
  aileronRate: number;
  rudderRate: number;
  /** Pitch-trim rate at full trim demand, full ranges per second. */
  trimRate: number;
  /** Pitch trim set for a ground start. */
  takeoffTrim: number;
}

export interface GearParams {
  /** Strut damping ratio (compression). */
  dampingRatio: number;
  rollingFriction: number;
  /** Peak braking friction coefficient at full brake pressure. */
  brakeFriction: number;
  /** Tyre / runway friction limit (dry). */
  tyreFriction: number;
  /** Nose-wheel steering angle at full rudder, taxi speed, degrees. */
  steerLowDeg: number;
  /** Steering angle left by `steerFadeEndMs`; above that it shrinks with 1 / V^2. */
  steerHighDeg: number;
  steerFadeStartMs: number;
  steerFadeEndMs: number;
  /** Touchdown sink rate (normal to the surface) beyond which the landing gear fails, m/s. */
  maxSinkMs: number;
}

export interface StructureParams {
  /** Sustained normal load factors beyond which the airframe fails (ultimate load and beyond). */
  failPositiveG: number;
  failNegativeG: number;
}

export interface AssistedParams {
  bankLimitDeg: number;
  pitchUpLimitDeg: number;
  pitchDownLimitDeg: number;
  /** Pitch rate at full stick, deg/s (further limited by the load-factor limits below). */
  pitchRateDegS: number;
  /** Rate at which the commanded bank follows the stick, deg/s. */
  bankRateDegS: number;
  /** Load-factor range the pitch command stays within. */
  maxG: number;
  minG: number;
  /** Closed-loop natural frequencies of the attitude loops, rad/s. */
  pitchOmega: number;
  rollOmega: number;
  /** Margin kept below the stall angle of attack, degrees. */
  alphaMarginDeg: number;
  /** Highest pitch attitude commanded while the wheels are on the ground (tail clearance), degrees. */
  groundPitchLimitDeg: number;
  /** Sideslip commanded by full rudder input in flight, degrees. */
  sideslipDeg: number;
}

export interface FlightModelParams {
  /** Radii of gyration about the body axes, m (inertia = mass * k^2). */
  gyrationM: { x: number; y: number; z: number };
  aero: AeroParams;
  engine: PistonEngineParams | TurbofanEngineParams | AfterburningEngineParams;
  systems: SystemsParams;
  gear: GearParams;
  structure: StructureParams;
  assisted: AssistedParams;
  /** Stall warning fires at this multiple of the current stall speed (in flight). */
  stallWarningFactor: number;
  /**
   * Fighters only: Mach-dependent aerodynamics, control laws, high lift, speedbrake and chute
   * (src/sim/fighter/params.ts). For a fighter, `aero` holds the Mach 0 values, the flap tables
   * (`flapLift0`, `flapDrag`, `pitchFlap`) have one entry per effective high-lift configuration
   * (`fighter.highLift`), not per lever detent, and `aero.stall` is empty.
   */
  fighter?: FighterParams;
}
