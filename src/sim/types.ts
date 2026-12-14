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

export type AircraftId = 'c172s' | 'da62' | 'a320neo' | 'b789' | 'a359';
export const AIRCRAFT_IDS: readonly AircraftId[] = ['c172s', 'da62', 'a320neo', 'b789', 'a359'];

export type HandlingMode = 'assisted' | 'realistic';

export type EngineKind = 'piston' | 'turbofan';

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
    /** Rated static thrust per engine in kN (turbofan). */
    thrustKn?: number;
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
  /** Structural points used for crash / collision checks (nose, tail, wingtips, belly, fin tip, engines). */
  hull: { id: string; pos: Vec3 }[];
  /** Pilot eye point (left seat for side-by-side cockpits). */
  eye: Vec3;
  /** Propeller hub or engine intake positions, one per engine. */
  engines: Vec3[];
  propDiameterM?: number;
}

export interface AircraftSpec {
  id: AircraftId;
  /** e.g. "Cessna 172S Skyhawk SP". */
  name: string;
  manufacturer: string;
  /** Short display name, e.g. "C172S". */
  short: string;
  category: 'single-piston' | 'twin-piston' | 'narrowbody-jet' | 'widebody-jet';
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
