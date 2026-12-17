/**
 * Core simulation contracts for Open Skies.
 *
 * Everything under src/sim is PURE TypeScript: no DOM, no Cesium, no three.js.
 * It must run unchanged in Node (unit tests) and in the browser.
 *
 * Conventions (do not deviate):
 *  - SI units everywhere: metres, seconds, kilograms, newtons, radians, kelvin.
 *    Conversions to knots / feet / degrees happen only at the UI edge (src/lib/units.ts).
 *  - Earth: WGS84 ellipsoid at true scale. Positions are ECEF (Earth-centred, Earth-fixed) metres.
 *    The Earth-fixed frame is treated as inertial (Earth rotation is ignored).
 *  - Heights are ELLIPSOIDAL metres unless a name says MSL or AGL.
 *    MSL = ellipsoidal height - geoid undulation (src/lib/geo/geoid.ts).
 *  - Local navigation frame: NED (north, east, down) at the aircraft position.
 *  - Body frame: x forward (nose), y right (starboard wing), z down. Origin at the nominal CG.
 *  - Quaternions are [x, y, z, w] and rotate BODY vectors into ECEF.
 *  - Euler angles (derived, for display): heading/yaw psi about down, pitch theta, roll phi,
 *    standard aerospace 3-2-1 sequence relative to local NED.
 */

export type Vec3 = [number, number, number];
/** [x, y, z, w] */
export type Quat = [number, number, number, number];

export type CivilAircraftId = 'c172s' | 'da62' | 'a320neo' | 'b789' | 'a359';
export type FighterId = 'f16c' | 'fa18e' | 'f35a' | 'typhoon' | 'su27';
export type AircraftId = CivilAircraftId | FighterId;
export const CIVIL_AIRCRAFT_IDS: readonly CivilAircraftId[] = ['c172s', 'da62', 'a320neo', 'b789', 'a359'];
export const FIGHTER_IDS: readonly FighterId[] = ['f16c', 'fa18e', 'f35a', 'typhoon', 'su27'];
/**
 * Every flyable type, in wire order: index i in a state frame is AIRCRAFT_IDS[i]
 * (src/shared/protocol/state.ts). APPEND ONLY: reordering changes what every index means.
 */
export const AIRCRAFT_IDS: readonly AircraftId[] = [...CIVIL_AIRCRAFT_IDS, ...FIGHTER_IDS];

export function isFighterId(id: AircraftId): id is FighterId {
  return (FIGHTER_IDS as readonly string[]).includes(id);
}

export type HandlingMode = 'assisted' | 'realistic';

/**
 * 'turbofan' means an airliner's high-bypass turbofan; the fighters' afterburning (reheat)
 * turbofans are a separate kind so that every existing `=== 'turbofan'` check keeps meaning
 * "airliner".
 */
export type EngineKind = 'piston' | 'turbofan' | 'afterburning-turbofan';

/** A citation for a published figure. */
export interface SourceRef {
  label: string;
  url: string;
}

/**
 * Real, published figures for the type. Stored in the units the manufacturer / type
 * certificate publishes them in, so they can be shown verbatim in the aircraft picker
 * and compared against the simulation in unit tests.
 */
export interface PublishedSpecs {
  /** Maximum take-off mass, kg. */
  mtowKg: number;
  /** Typical operating empty mass, kg. */
  emptyKg: number;
  /** Maximum landing mass, kg (if published). */
  mlwKg?: number;
  wingAreaM2: number;
  wingSpanM: number;
  lengthM: number;
  heightM: number;
  engine: {
    kind: EngineKind;
    count: number;
    /** e.g. "Lycoming IO-360-L2A", "CFM LEAP-1A26". */
    model: string;
    /** Rated power per engine in kW (piston). */
    powerKw?: number;
    /**
     * Rated static thrust per engine in kN: take-off thrust for a turbofan, MAXIMUM (full
     * afterburner, "wet") thrust for an afterburning turbofan.
     */
    thrustKn?: number;
    /** Afterburning turbofans: rated static thrust per engine without afterburner (MIL, "dry"), kN. */
    dryThrustKn?: number;
  };
  /** Stall speed, clean configuration, at MTOW (Vs1), knots calibrated airspeed. */
  stallCleanKt: number;
  /** Stall speed, landing configuration, at the reference mass given by stallLandingMassKg (Vs0), KCAS. */
  stallLandingKt: number;
  /** Mass at which stallLandingKt is quoted (MTOW for light aircraft, MLW for airliners). */
  stallLandingMassKg: number;
  /** Typical cruise true airspeed in knots at cruiseAltFt. */
  cruiseKtas: number;
  /** Typical cruise Mach number (jets). */
  cruiseMach?: number;
  /** Altitude at which the cruise figure is quoted, feet. */
  cruiseAltFt: number;
  /** Power setting (0..1 of rated) the cruise figure is quoted at, for pistons (e.g. 0.75). */
  cruisePowerFraction?: number;
  /** Never-exceed / maximum operating speed, knots (Vne for pistons, Vmo for jets; CAS/IAS). */
  maxSpeedKt: number;
  /** Maximum operating Mach (jets). */
  mmo?: number;
  serviceCeilingFt: number;
  /** Published sea-level (or initial) rate of climb at MTOW, feet per minute. */
  climbRateFpm: number;
  /** Published range, nautical miles (informational). */
  rangeNm?: number;
  /** Seats / typical passengers (informational). */
  seats?: string;
  sources: SourceRef[];
  /** Fighters only: the figures that only fighters have, and which of the fields above are not published. */
  fighter?: FighterPublished;
}

/**
 * Required `PublishedSpecs` fields that a fighter's sources do not give. The aircraft picker and
 * any test must not present such a field as a published figure.
 *  - 'derived':     computed from published figures; `basis` gives the formula and inputs.
 *  - 'estimate':    an engineering assumption; `basis` gives the reason.
 *  - 'design-point': a reference condition chosen for the simulation, not a figure at all.
 *  - 'unpublished': no figure exists in any source found; the field holds NaN so that nothing can
 *                   mistake it for a number.
 */
export type FighterUnpublishedField =
  | 'stallCleanKt'
  | 'stallLandingKt'
  | 'stallLandingMassKg'
  | 'cruiseKtas'
  | 'cruiseMach'
  | 'cruiseAltFt'
  | 'maxSpeedKt'
  | 'climbRateFpm';

export interface FighterFieldNote {
  field: FighterUnpublishedField;
  kind: 'derived' | 'estimate' | 'design-point' | 'unpublished';
  basis: string;
}

/**
 * Published figures that only fighters have (src/sim/aircraft/data/<fighter>.ts). Every number
 * is PUBLISHED and cited in `PublishedSpecs.sources`, unless its comment says otherwise; `null`
 * means no source gives it.
 */
export interface FighterPublished {
  /** Maximum level Mach number, clean. */
  maxMach: number;
  /** Pressure altitude the maximum Mach is quoted at, ft; null when the source gives none. */
  maxMachAltFt: number | null;
  /** Maximum level true airspeed at sea level, kt, where published. */
  maxSeaLevelKtas?: number;
  /** Symmetric load-factor limit, clean, positive (g). */
  gLimitPos: number;
  /** Negative load-factor limit (g, a negative number); null when no source gives it. */
  gLimitNeg: number | null;
  /** Weight-scheduled positive limit (F/A-18E): gLimitPos up to fullLimitUpToKg, then falling linearly in mass to limitAtMtowG at MTOW. */
  gSchedule?: { fullLimitUpToKg: number; limitAtMtowG: number };
  /** Flight-control-system angle-of-attack limit in symmetric flight, deg; null = no limiter. */
  aoaLimitDeg: number | null;
  /** Spread of the published AoA-limit figures where sources disagree, deg. */
  aoaLimitRangeDeg?: [number, number];
  /** Equilibrium AoA with full aft stick at low speed when there is no limiter, deg. */
  maxStickAoaDeg?: number;
  /** Maximum roll rate (or roll-rate command), deg/s, with the condition it applies to. */
  rollRateDegS?: number;
  rollRateNote?: string;
  /** Final approach, where published: speed (KCAS), mass, on-speed AoA, flap setting label. */
  approach?: { kcas?: number; massKg?: number; aoaDeg?: number; flapLabel: string };
  /** Published touchdown speed range, KCAS (Su-27). */
  touchdownKcas?: [number, number];
  /** Take-off ground roll / time to lift-off, where published, with the conditions. */
  takeoff?: {
    groundRollM?: number;
    liftoffTimeS?: number;
    massKg?: number;
    /** Afterburner used for the published figure; null when the source does not say. */
    reheat: boolean | null;
    flapLabel: string;
    headwindKt?: number;
    rotateKcas?: number;
    liftoffKcas?: number;
  };
  /** Landing ground roll, where published, with the conditions. */
  landingRoll?: { m: number; massKg?: number; chute: boolean; headwindKt?: number };
  /** Internal fuel, kg. */
  internalFuelKg: number;
  /** Fitted with a brake (drag) parachute in the variant modelled. */
  dragChute: boolean;
  /** Required fields above that hold no published figure, and why. */
  notPublished: FighterFieldNote[];
  /**
   * Shown figures whose only source is C grade (a secondary source, or the conditions are not
   * stated): the aircraft picker marks them "unverified".
   */
  unverified?: ('climbRateFpm' | 'maxSeaLevelKtas')[];
}

export interface FlapSetting {
  /** Label as placarded on the real aircraft, e.g. "UP", "10°", "1+F", "FULL". */
  label: string;
  /** Flap deflection in degrees (for animation / display). */
  deg: number;
  /** 0..1 normalised position (0 = up, 1 = full). */
  position: number;
}

/** A point on the airframe, body frame metres relative to the nominal CG. */
export interface GearPoint {
  id: 'nose' | 'mainL' | 'mainR' | 'tail';
  /** Tyre contact point with the strut fully extended, body frame. */
  pos: Vec3;
  steerable: boolean;
  braked: boolean;
}

/** Airframe geometry in the body frame (x fwd, y right, z down), metres, relative to nominal CG. */
export interface AircraftGeometry {
  gear: GearPoint[];
  gearRetractable: boolean;
  /**
   * Structural points used for crash / collision checks (nose, tail, wingtips, belly, fin tip,
   * engines). Twin-fin types have `finTipL` / `finTipR` instead of `finTip`.
   */
  hull: { id: string; pos: Vec3 }[];
  /** Pilot eye point (left seat for side-by-side cockpits; on the centreline for single seats). */
  eye: Vec3;
  /**
   * One point per engine: propeller hub (pistons), intake centre (airliner turbofans), or the
   * centre of the nozzle exit (afterburning turbofans: the thrust line).
   */
  engines: Vec3[];
  /** Afterburning turbofans: centre of each air-intake face (two intakes may feed one engine). */
  intakes?: Vec3[];
  propDiameterM?: number;
}

export interface AircraftSpec {
  id: AircraftId;
  /** e.g. "Cessna 172S Skyhawk SP". */
  name: string;
  manufacturer: string;
  /** Short display name, e.g. "C172S". */
  short: string;
  category: 'single-piston' | 'twin-piston' | 'narrowbody-jet' | 'widebody-jet' | 'fighter';
  published: PublishedSpecs;
  flaps: FlapSetting[];
  hasSpoilers: boolean;
  geometry: AircraftGeometry;
  /** Default mass used by the simulation, kg (a realistic mid-weight; MTOW is used for spec tests). */
  defaultMassKg: number;
  /**
   * Tuned aerodynamic / propulsion coefficients. The concrete shape is owned by the flight
   * model implementation (src/sim/aircraft/*.ts); other modules must not read it.
   */
  model: unknown;
}

/** Pilot demands for one physics step. Produced by the input layer (keyboard / touch / gamepad). */
export interface ControlInput {
  /** -1..1. Positive = stick back = nose up. */
  pitch: number;
  /** -1..1. Positive = roll right. */
  roll: number;
  /** -1..1. Positive = nose right (right rudder). On the ground also steers the nose wheel. */
  yaw: number;
  /** 0..1 thrust / power lever position. */
  throttle: number;
  /** 0..1 wheel brakes. */
  brake: number;
  /** Selected flap detent, index into AircraftSpec.flaps. */
  flapIndex: number;
  /** Gear lever. Ignored for fixed-gear aircraft (always down). */
  gearDown: boolean;
  /** 0..1 speedbrake / spoiler lever. Ignored when the type has none. */
  spoiler: number;
  /** -1..1 pitch trim demand (realistic mode only; assisted mode auto-trims). */
  pitchTrim: number;
}

/** Locally planar approximation of the surface under the aircraft, refreshed by the world layer. */
export interface GroundPlane {
  /** Reference point, radians. */
  lat: number;
  lon: number;
  /** Ellipsoidal height of the surface at the reference point, metres. */
  height: number;
  /** Surface slope: metres of height gained per metre travelled north / east. */
  slopeNorth: number;
  slopeEast: number;
}

export interface Environment {
  /** Velocity of the air mass in local NED axes, m/s (wind FROM the north has a negative north component). */
  windNED: Vec3;
  /** 0..1 turbulence intensity. */
  turbulence: number;
  /** Surface under the aircraft; null when unknown (aircraft is treated as airborne). */
  ground: GroundPlane | null;
  /** ISA temperature deviation, kelvin (0 = standard day). */
  isaDeltaK: number;
}

export type CrashReason = 'terrain' | 'obstacle' | 'hard-landing' | 'structure' | 'water' | 'overstress';

export interface SimState {
  /** ECEF position of the CG, metres. */
  pos: Vec3;
  /** ECEF velocity of the CG, m/s. */
  vel: Vec3;
  /** Body -> ECEF attitude. */
  quat: Quat;
  /** Angular velocity in body axes [p, q, r], rad/s. */
  omega: Vec3;
  massKg: number;
  /** Actual surface / system positions (they lag the demanded ControlInput). */
  elevator: number; // -1..1
  aileron: number; // -1..1
  rudder: number; // -1..1
  pitchTrim: number; // -1..1
  /** Lever position being applied, 0..1. */
  throttle: number;
  /** Spooled engine output 0..1 of rated (lags the lever; N1-like for jets, power fraction for pistons). */
  enginePower: number;
  flapIndex: number;
  /** Actual flap position 0..1 (travels at a realistic rate). */
  flapPos: number;
  /** Actual gear position, 0 = up and locked, 1 = down and locked. */
  gearPos: number;
  spoilerPos: number;
  brake: number;
  /** True when any wheel is in contact with the ground. */
  onGround: boolean;
  /** True while the wing is beyond the stall angle of attack. */
  stalled: boolean;
  crashed: CrashReason | null;
  /** Simulated seconds since reset. */
  time: number;
}

/** Derived values for HUD, instruments, audio and networking. Recomputed after every physics step. */
export interface Telemetry {
  latDeg: number;
  lonDeg: number;
  /** Ellipsoidal height, m. */
  altEllipsoidM: number;
  /** Height above mean sea level, m. */
  altMslM: number;
  /** Height of the lowest wheel (or belly, gear up) above the surface, m; null when ground is unknown. */
  aglM: number | null;
  /** True airspeed, m/s. */
  tasMs: number;
  /** Indicated (calibrated) airspeed, m/s. */
  iasMs: number;
  mach: number;
  groundSpeedMs: number;
  /** Positive up, m/s. */
  verticalSpeedMs: number;
  /** True heading, degrees 0..360. */
  headingDeg: number;
  /** Ground track, degrees 0..360. */
  trackDeg: number;
  /** Positive nose up, degrees. */
  pitchDeg: number;
  /** Positive right wing down, degrees. */
  rollDeg: number;
  /** Angle of attack, degrees. */
  alphaDeg: number;
  /** Sideslip, degrees. */
  betaDeg: number;
  /** Normal load factor, g. */
  gLoad: number;
  /** Lever position 0..1. */
  throttle: number;
  /** Engine output 0..1 of rated. */
  enginePower: number;
  /** Propeller RPM (pistons) or N1 percent (turbofans). */
  engineRpm: number;
  flapIndex: number;
  flapPos: number;
  gearPos: number;
  spoilerPos: number;
  brake: number;
  onGround: boolean;
  /** Stall warning (horn / stick shaker): fires a few knots above the stall, like the real system. */
  stallWarning: boolean;
  stalled: boolean;
  /** Above Vne / Vmo / Mmo. */
  overspeed: boolean;
  /** Current 1-g stall speed for the configuration and mass, IAS m/s. */
  stallSpeedMs: number;
  crashed: CrashReason | null;

  // ---- afterburning turbofans and fly-by-wire fighters only (undefined for every other type) ----
  /** Afterburner state. */
  afterburner?: 'off' | 'lighting' | 'lit';
  /** Afterburner share of the thrust range 0..1 ((T - Tmil) / (Tmax - Tmil), clamped), for HUD and audio. */
  afterburnerFraction?: number;
  /** Engine power level 0..100 (NASA TP-1538 convention: 50 = MIL, 100 = maximum afterburner). */
  powerLevel?: number;
  /** Exhaust-nozzle opening 0..1 (cockpit nozzle-position gauge, nozzle animation). */
  nozzle?: number;
  /** Throttle-lever position of the MIL detent; null when the type has none. */
  leverDetent?: number | null;
  /** Leading-edge flap deflection, deg (automatic). */
  lefDeg?: number;
  /** Brake-parachute state, types that have one. */
  dragChute?: 'stowed' | 'deployed' | 'jettisoned';
  /** True while a flight-control limiter (g or angle of attack) is reducing the pilot's command. */
  limiterActive?: boolean;
}

/** Where and how to place the aircraft. */
export interface SpawnInit {
  latDeg: number;
  lonDeg: number;
  /** Ellipsoidal height of the CG (airborne) or of the ground surface (onGround = true), metres. */
  altM: number;
  /** True heading, degrees. */
  headingDeg: number;
  /** True airspeed, m/s (ignored when onGround). */
  speedMs: number;
  onGround: boolean;
}

export interface FlightModel {
  readonly spec: AircraftSpec;
  /** Live, mutable state. The render layer may read it every frame; only step()/reset()/crash() write it. */
  readonly state: SimState;
  /**
   * Place the aircraft. Airborne spawns are trimmed for steady level flight at the requested
   * speed (gear up, flaps up); ground spawns sit on the gear, stationary, brakes on, engine idling.
   * Returns the control lever positions that hold that condition so the input layer can adopt them.
   */
  reset(init: SpawnInit, env: Environment): { throttle: number; flapIndex: number; gearDown: boolean };
  /** Advance the simulation by exactly dt seconds (the caller uses a fixed 1/120 s step). */
  step(dt: number, input: ControlInput, env: Environment, mode: HandlingMode): void;
  /** Flag a crash detected by the world layer (terrain / obstacle collision). */
  crash(reason: CrashReason): void;
  /** Fill and return derived values for the current state. Reuses the passed object when given. */
  telemetry(env: Environment, out?: Telemetry): Telemetry;
}

/** Everything about a type except the tuned simulation coefficients (src/sim/aircraft/data/*.ts). */
export type AircraftData = Omit<AircraftSpec, 'model'>;
