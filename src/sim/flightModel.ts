/**
 * Six-degree-of-freedom rigid-body flight model.
 *
 * State is integrated in ECEF with a fixed step (semi-implicit Euler: velocities first, then
 * positions with the new velocities), gravity along the local ellipsoid normal, attitude as a
 * renormalised body -> ECEF quaternion. Aerodynamic velocity is inertial velocity minus wind
 * and gusts. Everything the step needs is preallocated: step() and telemetry(out) allocate
 * nothing.
 *
 * Forces and moments:
 *  - Aerodynamics from non-dimensional coefficients (src/sim/modelParams.ts), with a lift curve
 *    that is linear, rounds off to the maximum lift of the configuration, breaks, and joins the
 *    flat-plate curve; the two wing halves are evaluated separately so that a stalled wing loses
 *    its roll damping and drops.
 *  - Propulsion: piston engine + propeller, or turbofan with spool lag, or (fighters) an
 *    afterburning turbofan (src/sim/fighter/engine.ts).
 *  - Fighters add Mach tables for drag, lift slope, maximum lift, induced drag, static margin and
 *    control power, their flight-control laws (src/sim/fighter/fcs.ts), automatic high lift, a
 *    speedbrake and a brake parachute. All of it runs only when `params.fighter` is set: the
 *    civil types execute exactly the statements they did before (tests/unit/sim/civilDigest.test.ts).
 *  - Landing gear: one spring-damper strut per leg on the sloped ground plane, with a
 *    stretched-string tyre model (true static friction: the aircraft stands still with the
 *    brakes on, also on a slope).
 *
 * Handling modes:
 *  - 'realistic': pitch / roll / yaw inputs are the control-surface positions; `pitchTrim` input
 *    runs the trim (a rate, like a trim switch). No protections.
 *  - 'assisted': the same aircraft and physics flown through a control law that only moves the
 *    control surfaces and the trim (never the throttle). See updateAssisted().
 */

import { ecefToGeodetic, geodeticToEcef, type Geodetic } from '@/lib/geo/ecef';
import { bodyToEcefQuat } from '@/lib/geo/attitude';
import { geoidUndulation } from '@/lib/geo/geoid';
import { RAD_TO_DEG, DEG_TO_RAD, WGS84_A, WGS84_E2 } from '@/lib/geo/wgs84';
import { AIRCRAFT_DIMENSIONS } from './aircraft/data';
import {
  ISA_SEA_LEVEL_DENSITY,
  STANDARD_GRAVITY,
  casFromMach,
  isaAtmosphere,
  machFromCas,
  type Atmosphere,
} from './atmosphere';
import type { FlightModelParams, PistonEngineParams, TurbofanEngineParams } from './modelParams';
import { buildLiftSlopeTable, inducedFactor as inducedDragFactor } from './fighter/aero';
import { AfterburningEngine, type ThrustLevels } from './fighter/engine';
import { FighterFcs, createFcsIo, scheduledLimitG, type FcsIo } from './fighter/fcs';
import type { FighterParams } from './fighter/params';
import { MachTableSet } from './fighter/tables';
import type {
  AircraftSpec,
  ControlInput,
  CrashReason,
  Environment,
  FlightModel,
  HandlingMode,
  Quat,
  SimState,
  SpawnInit,
  Telemetry,
  Vec3,
} from './types';

const KT = 1852 / 3600;
const G0 = STANDARD_GRAVITY;
const RHO0 = ISA_SEA_LEVEL_DENSITY;
/** Mean Earth radius used for the decrease of gravity with height, m. */
const GRAVITY_RADIUS_M = 6371008.8;
const TWO_PI = 2 * Math.PI;
/**
 * Share of a wing half that lets go asymmetrically at the stall: the two-panel strip model
 * would otherwise stall a whole half wing at once and overstate the wing drop.
 */
const STALL_ROLL_FRACTION = 0.5;
/** Strut rebound damping relative to compression damping. */
const REBOUND_DAMPING_FACTOR = 3;
/** ISA density ratio at the 11 km tropopause. */
const TROPOPAUSE_DENSITY_RATIO = 0.2971;

/** Turbulence at intensity 1: RMS gust speed (m/s) and length scale (m) of the gust field. */
const GUST_RMS_HORIZONTAL = 4.0;
const GUST_RMS_VERTICAL = 3.0;
const GUST_LENGTH_M = 300;
const GUST_SEED = 0x9e3779b9;

/** Fighters: how far past the published Mach limit and maximum airspeed the overspeed warning comes on. */
export const OVERSPEED_MARGIN = { mach: 0.02, casFraction: 0.01 } as const;

/** Columns of a fighter's Mach table set. */
const MACH_CD0 = 0;
const MACH_CL_ALPHA = 1;
const MACH_CL_MAX_RATIO = 2;
const MACH_SUCTION = 3;
const MACH_MARGIN = 4;
const MACH_PITCH_POWER = 5;
const MACH_ROLL_POWER = 6;

function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

function wrapPi(a: number): number {
  let w = a % TWO_PI;
  if (w > Math.PI) w -= TWO_PI;
  else if (w <= -Math.PI) w += TWO_PI;
  return w;
}

/** Move `current` towards `target` by at most `maxStep`. */
function approach(current: number, target: number, maxStep: number): number {
  const d = target - current;
  if (d > maxStep) return current + maxStep;
  if (d < -maxStep) return current - maxStep;
  return target;
}

export interface FlightModelOptions {
  /** Mass to fly at, kg. Defaults to `spec.defaultMassKg`. Constant for the life of the model. */
  massKg?: number;
}

/** What to solve a steady, wings-level flight condition for. */
export interface TrimRequest {
  /** True airspeed, m/s. */
  tasMs: number;
  /** Ellipsoidal height, m. */
  altEllipsoidM: number;
  latDeg?: number;
  lonDeg?: number;
  headingDeg?: number;
  flapIndex?: number;
  gearDown?: boolean;
  spoiler?: number;
  /**
   * Flight-path angle relative to the air, rad (0 = level). Ignored when `throttle` is given.
   */
  pathAngleRad?: number;
  /** When given, the lever is fixed at this position and the flight-path angle is solved for. */
  throttle?: number;
}

export interface TrimResult {
  /** True when the force and moment residuals vanished (a steady condition exists). */
  converged: boolean;
  alphaRad: number;
  pitchRad: number;
  pitchTrim: number;
  /** Lever position (may be outside 0..1 when the condition needs more thrust than exists). */
  throttle: number;
  pathAngleRad: number;
  /** Rate of climb, m/s (true airspeed x sin(path angle)). */
  climbRateMs: number;
  /** Engine output 0..1 at the trim point (same meaning as SimState.enginePower). */
  enginePower: number;
  liftCoefficient: number;
  dragCoefficient: number;
  thrustN: number;
}

export class RigidBodyFlightModel implements FlightModel {
  readonly spec: AircraftSpec;
  readonly state: SimState;

  private readonly params: FlightModelParams;
  private readonly piston: PistonEngineParams | null;
  private readonly fan: TurbofanEngineParams | null;
  /** Fighters only (null for every civil type). */
  private readonly fighter: FighterParams | null;
  private readonly jet: AfterburningEngine | null;
  private readonly fcs: FighterFcs | null;
  private readonly fcsIo: FcsIo;
  /** Fighters: the Mach tables, columns in the order of the MACH_* indices. */
  private readonly machTables: MachTableSet | null;
  /** High-lift maximum-lift increment per configuration (fighters). */
  private readonly clMaxIncTab: Float64Array;
  /** Structural failure load factors (fighters: 1.5 x the limit load at this mass). */
  private readonly failPositiveG: number;
  private readonly failNegativeG: number;

  // ---- constants derived from the specification -------------------------------------------
  private readonly wingArea: number;
  private readonly span: number;
  private readonly chord: number;
  private readonly inducedK: number;
  private readonly engineCount: number;
  private readonly ratedPowerW: number;
  private readonly staticThrustN: number;
  private readonly propDiscArea: number;
  private readonly propDiameter: number;
  /** Mean height of the thrust line below the CG (body z), m. */
  private readonly thrustArmZ: number;
  private readonly ixx: number;
  private readonly iyy: number;
  private readonly izz: number;
  /** Spanwise arm of each wing half as a fraction of the span (strip-theory roll damping). */
  private readonly panelArm: number;
  private readonly vmoMs: number;
  private readonly mmo: number;
  private readonly retractable: boolean;

  // Flap-detent tables (index = detent).
  private readonly flapPosTab: Float64Array;
  private readonly lift0Tab: Float64Array;
  private readonly liftMaxWingTab: Float64Array;
  private readonly liftMaxTrimTab: Float64Array;
  private readonly flapDragTab: Float64Array;
  private readonly pitchFlapTab: Float64Array;

  // Landing gear (index = leg).
  private readonly gearCount: number;
  private readonly gearX: Float64Array;
  private readonly gearY: Float64Array;
  private readonly gearZ: Float64Array;
  private readonly gearSpring: Float64Array;
  private readonly gearDamper: Float64Array;
  private readonly tyreSpring: Float64Array;
  private readonly tyreDamper: Float64Array;
  private readonly tyreRelaxM: Float64Array;
  private readonly gearSteerable: Uint8Array;
  private readonly gearBraked: Uint8Array;
  private readonly gearContact: Uint8Array;
  private readonly tyreLong: Float64Array;
  private readonly tyreLat: Float64Array;
  private readonly staticDeflection: number;
  private readonly referenceMassKg: number;

  // Hull points.
  private readonly hullCount: number;
  private readonly tailArmM: number;
  private readonly hullX: Float64Array;
  private readonly hullY: Float64Array;
  private readonly hullZ: Float64Array;

  // ---- per-step kinematics -----------------------------------------------------------------
  private readonly geo: Geodetic = { lat: 0, lon: 0, height: 0 };
  private readonly atmo: Atmosphere = { temperatureK: 288.15, pressurePa: 101325, densityKgM3: 1.225, speedOfSoundMs: 340.3 };
  private readonly rEn = new Float64Array(9);
  private readonly rBe = new Float64Array(9);
  private readonly rBn = new Float64Array(9);
  private altMsl = 0;
  private vN = 0;
  private vE = 0;
  private vD = 0;
  private ua = 0;
  private va = 0;
  private wa = 0;
  private airspeed = 0;
  private alpha = 0;
  private beta = 0;
  private sinBeta = 0;
  private qbar = 0;
  private mach = 0;
  private theta = 0;
  private phi = 0;
  private psi = 0;
  private gravity = G0;
  // Ground plane relative to the CG.
  private hasGround = false;
  private groundHeightCg = 0;
  private slopeN = 0;
  private slopeE = 0;
  private normN = 0;
  private normE = 0;
  private normD = -1;
  private normLen = 1;

  // ---- configuration-dependent lift curve (refreshed every step) ---------------------------
  private cl0 = 0;
  private clSlope = 5;
  private clMaxWing = 1.4;
  private clMinWing = -0.8;
  private clMaxTrim = 1.4;
  private alphaStall = 0.25;
  private alphaLinMax = 0.2;
  private alphaStallNeg = -0.2;
  private alphaLinMin = -0.15;
  private roundK = 0;
  private flapDrag = 0;
  private pitchFlap = 0;
  private lastSeparation = 0;
  private lastDeviation = 0;

  // ---- fighters: Mach-dependent values refreshed with the configuration ----------------------
  private fCd0 = 0;
  private fInducedK = 0;
  private fCmAlpha = 0;
  private fPitchPower = 1;
  private fRollPower = 1;
  /** Highest lift coefficient the FCS lets the wing use (at the AoA limit or the lift peak). */
  private fUsableCl = 1;
  private readonly thrustLevels: ThrustLevels = { idle: 0, mil: 0, max: 0 };
  // Control moments per unit surface and the rest of the moment (last step), for the NDI laws.
  private pitchCtrlMoment = 0;
  private rollAilMoment = 0;
  private rollRudMoment = 0;
  private yawAilMoment = 0;
  private yawRudMoment = 0;
  private limiterActive = false;
  private chute: 'stowed' | 'deployed' | 'jettisoned' = 'stowed';
  private brakePrev = 0;

  // ---- forces, moments and derived outputs --------------------------------------------------
  private fx = 0;
  private fy = 0;
  private fz = 0;
  private mx = 0;
  private my = 0;
  private mz = 0;
  private thrust = 0;
  private liftCoefficient = 0;
  private dragCoefficient = 0;
  private engineRpm = 0;
  private gLoad = 1;
  private aeroLoadFiltered = 1;
  private wheelsOnGround = 0;
  private wheelsOnGroundPrev = 0;
  private tailDynamicPressure = 0;

  // ---- engine -------------------------------------------------------------------------------
  /** Turbofan spool state: 0 = idle, 1 = maximum available thrust. */
  private spool = 0;

  // ---- lateral trim (aileron / rudder tabs set when the aircraft is trimmed) ----------------
  private rollTrim = 0;
  private yawTrim = 0;

  // ---- assisted control law state -----------------------------------------------------------
  private thetaRef = 0;
  private phiRef = 0;
  private psiRef = 0;
  private pitchIntegral = 0;
  private rollIntegral = 0;
  private yawIntegral = 0;
  private alphaRate = 0;
  private alphaPrev = 0;
  private elevatorCmd = 0;
  private aileronCmd = 0;
  private rudderCmd = 0;

  // ---- turbulence ---------------------------------------------------------------------------
  private rng = GUST_SEED;
  private gustN = 0;
  private gustE = 0;
  private gustD = 0;
  private gustRoll = 0;

  constructor(spec: AircraftSpec, options: FlightModelOptions = {}) {
    this.spec = spec;
    const params = spec.model as FlightModelParams;
    this.params = params;
    this.piston = params.engine.kind === 'piston' ? params.engine : null;
    this.fan = params.engine.kind === 'turbofan' ? params.engine : null;
    const pub = spec.published;
    const aero = params.aero;
    const fighter = params.fighter ?? null;
    this.fighter = fighter;
    this.fcsIo = createFcsIo();

    this.wingArea = pub.wingAreaM2;
    this.span = pub.wingSpanM;
    this.chord = aero.chordM;
    const aspect = (this.span * this.span) / this.wingArea;
    this.inducedK = 1 / (Math.PI * aero.oswald * aspect);
    this.engineCount = pub.engine.count;
    this.ratedPowerW = (pub.engine.powerKw ?? 0) * 1000;
    this.staticThrustN = (pub.engine.thrustKn ?? 0) * 1000;
    this.propDiameter = spec.geometry.propDiameterM ?? 0;
    this.propDiscArea = (Math.PI * this.propDiameter * this.propDiameter) / 4;
    let armZ = 0;
    for (const e of spec.geometry.engines) armZ += e[2];
    this.thrustArmZ = spec.geometry.engines.length > 0 ? armZ / spec.geometry.engines.length : 0;
    this.panelArm = Math.sqrt(Math.abs(aero.rollP) / (2 * aero.liftSlope));
    this.vmoMs = pub.maxSpeedKt * KT;
    this.mmo = pub.mmo ?? Infinity;
    this.retractable = spec.geometry.gearRetractable;

    const massKg = options.massKg ?? spec.defaultMassKg;
    this.ixx = massKg * params.gyrationM.x * params.gyrationM.x;
    this.iyy = massKg * params.gyrationM.y * params.gyrationM.y;
    this.izz = massKg * params.gyrationM.z * params.gyrationM.z;

    if (fighter !== null) {
      const fa = fighter.aero;
      if (params.engine.kind !== 'afterburning-turbofan') throw new Error(`${spec.id}: a fighter needs an afterburning engine`);
      this.jet = new AfterburningEngine(params.engine, pub.engine.count, pub.engine.thrustKn ?? 0, pub.engine.dryThrustKn ?? 0);
      const columns: (readonly number[])[] = [];
      columns[MACH_CD0] = fa.cd0;
      columns[MACH_CL_ALPHA] = buildLiftSlopeTable(fa);
      columns[MACH_CL_MAX_RATIO] = fa.clMaxRatio;
      columns[MACH_SUCTION] = fa.suction;
      columns[MACH_MARGIN] = fa.staticMargin;
      columns[MACH_PITCH_POWER] = fa.pitchPower;
      columns[MACH_ROLL_POWER] = fa.rollPower;
      this.machTables = new MachTableSet(fa.mach, columns);
      this.fcs = new FighterFcs(fighter.control, params.assisted, massKg, pub.mtowKg);
      // Structure: ultimate load 1.5 x the published limit load (design.md 5), scheduled with
      // mass like the limit itself, and independent of what the control laws are set to. Where no
      // limit is published the model's own structure figure (an estimate) stands.
      const limits = pub.fighter;
      this.failPositiveG = limits === undefined ? params.structure.failPositiveG : 1.5 * scheduledLimitG(limits.gLimitPos, limits.gSchedule, massKg, pub.mtowKg);
      const limitNeg = limits === undefined ? null : limits.gLimitNeg;
      this.failNegativeG = limitNeg === null ? params.structure.failNegativeG : 1.5 * Math.abs(limitNeg);
    } else {
      this.jet = null;
      this.machTables = null;
      this.fcs = null;
      this.failPositiveG = params.structure.failPositiveG;
      this.failNegativeG = params.structure.failNegativeG;
    }

    // ---- flap tables: maximum lift of each configuration from its stall speed ----------------
    const detents = fighter !== null ? fighter.highLift.positions.length : spec.flaps.length;
    if (fighter !== null) {
      // Fighters: the tables describe the effective high-lift configurations, and the maximum
      // lift is the published / fitted clean value plus each configuration's increment.
      const hl = fighter.highLift;
      if (aero.flapLift0.length !== detents || aero.flapDrag.length !== detents || aero.pitchFlap.length !== detents || hl.clMaxIncrement.length !== detents) {
        throw new Error(`${spec.id}: fighter high-lift tables must have one entry per configuration`);
      }
    } else if (
      aero.flapLift0.length !== detents ||
      aero.stall.length !== detents ||
      aero.flapDrag.length !== detents ||
      aero.pitchFlap.length !== detents
    ) {
      throw new Error(`${spec.id}: flight-model flap tables must have one entry per flap detent`);
    }
    this.flapPosTab = new Float64Array(detents);
    this.lift0Tab = new Float64Array(detents);
    this.liftMaxWingTab = new Float64Array(detents);
    this.liftMaxTrimTab = new Float64Array(detents);
    this.flapDragTab = new Float64Array(detents);
    this.pitchFlapTab = new Float64Array(detents);
    this.clMaxIncTab = new Float64Array(detents);
    const round = aero.stallRoundDeg * DEG_TO_RAD;
    for (let d = 0; fighter !== null && d < detents; d++) {
      this.flapPosTab[d] = fighter.highLift.positions[d];
      this.lift0Tab[d] = aero.lift0 + aero.flapLift0[d];
      this.flapDragTab[d] = aero.flapDrag[d];
      this.pitchFlapTab[d] = aero.pitchFlap[d];
      this.clMaxIncTab[d] = fighter.highLift.clMaxIncrement[d];
      this.liftMaxWingTab[d] = fighter.aero.clMax0 + fighter.highLift.clMaxIncrement[d];
      this.liftMaxTrimTab[d] = this.liftMaxWingTab[d];
    }
    for (let d = 0; fighter === null && d < detents; d++) {
      this.flapPosTab[d] = spec.flaps[d].position;
      this.lift0Tab[d] = aero.lift0 + aero.flapLift0[d];
      this.flapDragTab[d] = aero.flapDrag[d];
      this.pitchFlapTab[d] = aero.pitchFlap[d];
      const v = aero.stall[d].kcas * KT;
      // Lift coefficient of the whole, trimmed aircraft at the published 1-g stall speed.
      const trimmed = (2 * aero.stall[d].massKg * G0) / (RHO0 * this.wingArea * v * v);
      this.liftMaxTrimTab[d] = trimmed;
      // The elevator held aft at the stall pushes the tail down; the wing must make that up.
      let wing = trimmed;
      for (let i = 0; i < 6; i++) {
        const alphaS = (wing + (aero.liftSlope * round) / 2 - this.lift0Tab[d]) / aero.liftSlope;
        const momentNeeded = -(aero.pitch0 + aero.pitchAlpha * Math.sin(alphaS) + aero.pitchFlap[d]);
        wing = trimmed - (aero.liftElevator / aero.pitchElevator) * momentNeeded;
      }
      this.liftMaxWingTab[d] = wing;
    }

    // ---- landing gear -------------------------------------------------------------------------
    const dims = AIRCRAFT_DIMENSIONS[spec.id];
    this.staticDeflection = dims.stance.gearStaticDeflectionM;
    this.referenceMassKg = pub.mtowKg;
    const gear = spec.geometry.gear;
    this.gearCount = gear.length;
    this.gearX = new Float64Array(gear.length);
    this.gearY = new Float64Array(gear.length);
    this.gearZ = new Float64Array(gear.length);
    this.gearSpring = new Float64Array(gear.length);
    this.gearDamper = new Float64Array(gear.length);
    this.tyreSpring = new Float64Array(gear.length);
    this.tyreDamper = new Float64Array(gear.length);
    this.tyreRelaxM = new Float64Array(gear.length);
    this.gearSteerable = new Uint8Array(gear.length);
    this.gearBraked = new Uint8Array(gear.length);
    this.gearContact = new Uint8Array(gear.length);
    this.tyreLong = new Float64Array(gear.length);
    this.tyreLat = new Float64Array(gear.length);
    // Static load on each leg at the reference (maximum) mass: moments about the CG.
    let xFront = 0;
    let xRear = 0;
    let nFront = 0;
    let nRear = 0;
    for (const leg of gear) {
      if (leg.pos[0] > 0) {
        xFront += leg.pos[0];
        nFront++;
      } else {
        xRear += leg.pos[0];
        nRear++;
      }
    }
    if (nFront === 0 || nRear === 0) throw new Error(`${spec.id}: gear must have legs ahead of and behind the CG`);
    xFront /= nFront;
    xRear /= nRear;
    const weightRef = this.referenceMassKg * G0;
    const frontShare = -xRear / (xFront - xRear);
    // Tyre: lateral / longitudinal carcass stiffness such that 1 g deflects it 40 % of the strut's
    // static travel; relaxation length six times that (cornering stiffness ~ 6 x load per radian).
    const tyreDeflection = 0.4 * this.staticDeflection;
    for (let i = 0; i < gear.length; i++) {
      const leg = gear[i];
      this.gearX[i] = leg.pos[0];
      this.gearY[i] = leg.pos[1];
      this.gearZ[i] = leg.pos[2];
      const load = leg.pos[0] > 0 ? (weightRef * frontShare) / nFront : (weightRef * (1 - frontShare)) / nRear;
      const legMass = load / G0;
      this.gearSpring[i] = load / this.staticDeflection;
      this.gearDamper[i] = 2 * params.gear.dampingRatio * Math.sqrt(this.gearSpring[i] * legMass);
      this.tyreSpring[i] = load / tyreDeflection;
      this.tyreDamper[i] = 2 * 0.8 * Math.sqrt(this.tyreSpring[i] * legMass);
      this.tyreRelaxM[i] = 6 * tyreDeflection;
      this.gearSteerable[i] = leg.steerable ? 1 : 0;
      this.gearBraked[i] = leg.braked ? 1 : 0;
    }

    const hull = spec.geometry.hull;
    // Distance from the main wheels back to the rearmost hull point: the lever of a tail strike.
    let tailArm = 1;
    this.hullCount = hull.length;
    this.hullX = new Float64Array(hull.length);
    this.hullY = new Float64Array(hull.length);
    this.hullZ = new Float64Array(hull.length);
    for (let i = 0; i < hull.length; i++) {
      this.hullX[i] = hull[i].pos[0];
      this.hullY[i] = hull[i].pos[1];
      this.hullZ[i] = hull[i].pos[2];
      if (xRear - hull[i].pos[0] > tailArm) tailArm = xRear - hull[i].pos[0];
    }
    this.tailArmM = tailArm;

    this.state = {
      pos: [WGS84_A + 1000, 0, 0],
      vel: [0, 0, 0],
      quat: [0, 0, 0, 1],
      omega: [0, 0, 0],
      massKg,
      elevator: 0,
      aileron: 0,
      rudder: 0,
      pitchTrim: 0,
      throttle: 0,
      enginePower: 0,
      flapIndex: 0,
      flapPos: 0,
      gearPos: 1,
      spoilerPos: 0,
      brake: 0,
      onGround: false,
      stalled: false,
      crashed: null,
      time: 0,
    };
    this.reset(
      { latDeg: 0, lonDeg: 0, altM: 1000, headingDeg: 0, speedMs: 0, onGround: false },
      { windNED: [0, 0, 0], turbulence: 0, ground: null, isaDeltaK: 0 },
    );
  }

  // =============================================================================================
  // Public API
  // =============================================================================================

  reset(init: SpawnInit, env: Environment): { throttle: number; flapIndex: number; gearDown: boolean } {
    const s = this.state;
    this.clearState();

    if (init.onGround) {
      this.placeOnGround(init, env);
      return { throttle: 0, flapIndex: 0, gearDown: true };
    }

    // Airborne: steady level flight, clean. Never slower than 1.15 x the clean stall speed.
    const geoid = geoidUndulation(init.latDeg, init.lonDeg);
    isaAtmosphere(init.altM - geoid, env.isaDeltaK, this.atmo);
    const stallEas = Math.sqrt((2 * s.massKg * G0) / (RHO0 * this.wingArea * this.liftMaxTrimTab[0]));
    const minTas = 1.15 * stallEas * Math.sqrt(RHO0 / this.atmo.densityKgM3);
    const tas = init.speedMs > minTas ? init.speedMs : minTas;
    const request: TrimRequest = {
      tasMs: tas,
      altEllipsoidM: init.altM,
      latDeg: init.latDeg,
      lonDeg: init.lonDeg,
      headingDeg: init.headingDeg,
      flapIndex: 0,
      gearDown: !this.retractable,
      pathAngleRad: 0,
    };
    let result = this.resetTrimmed(request, env);
    if (!result.converged) {
      // Level flight at this speed is beyond the engines here (above the ceiling, or faster
      // than full power gives): keep the speed and let the flight path go where the lever
      // limit puts it, so the aircraft still starts in equilibrium.
      request.pathAngleRad = undefined;
      request.throttle = result.throttle > 0.5 ? 1 : 0;
      result = this.resetTrimmed(request, env);
    }
    return { throttle: clamp(result.throttle, 0, 1), flapIndex: 0, gearDown: !this.retractable };
  }

  /**
   * Like an airborne reset(), but for any steady wings-level condition: a chosen flap detent,
   * gear position and flight-path angle (e.g. established on a 3 degree final approach), or a
   * fixed lever position with the path angle solved for (a climb or a glide). The aircraft is
   * left exactly at the trim point with every transient state cleared.
   */
  resetTrimmed(req: TrimRequest, env: Environment): TrimResult {
    const s = this.state;
    this.clearState();
    s.onGround = false;
    const result = this.solveTrim(req, env);
    const throttle = clamp(result.throttle, 0, 1);
    // Leave the aircraft exactly at the trim point (the solver's last evaluation may be a probe).
    this.applyTrimPoint(
      req.tasMs,
      req.altEllipsoidM,
      req.latDeg ?? 0,
      req.lonDeg ?? 0,
      req.headingDeg ?? 0,
      result.alphaRad,
      result.pathAngleRad,
      env,
    );
    s.pitchTrim = clamp(result.pitchTrim, -1, 1);
    s.throttle = throttle;
    this.kinematics(env);
    this.setSteadyEngine(throttle);
    this.thetaRef = this.theta;
    this.phiRef = 0;
    this.psiRef = this.psi;
    this.alphaPrev = this.alpha;
    // The fighter's g command starts at the trimmed load factor (less than 1 g in level flight over
    // the curved Earth), so the trimmed condition is held hands-off.
    if (this.fcs !== null) this.fcs.reset(this.theta, this.psi, this.alpha, s.pitchTrim, false, this.gLoad);
    return result;
  }

  /** Clear every transient state (crash flag, clock, surfaces, control-law and tyre states, gust generator). */
  private clearState(): void {
    const s = this.state;
    s.crashed = null;
    s.time = 0;
    s.stalled = false;
    s.elevator = 0;
    s.aileron = 0;
    s.rudder = 0;
    s.spoilerPos = 0;
    s.flapIndex = 0;
    s.flapPos = 0;
    this.rollTrim = 0;
    this.yawTrim = 0;
    this.pitchIntegral = 0;
    this.rollIntegral = 0;
    this.yawIntegral = 0;
    this.alphaRate = 0;
    this.elevatorCmd = 0;
    this.aileronCmd = 0;
    this.rudderCmd = 0;
    this.rng = GUST_SEED;
    this.gustN = 0;
    this.gustE = 0;
    this.gustD = 0;
    this.gustRoll = 0;
    this.aeroLoadFiltered = 1;
    this.gLoad = 1;
    this.gearContact.fill(0);
    this.tyreLong.fill(0);
    this.tyreLat.fill(0);
    this.wheelsOnGround = 0;
    this.wheelsOnGroundPrev = 0;
    s.brake = 0;
    s.gearPos = this.retractable ? 0 : 1;
    if (this.fighter !== null) {
      this.chute = 'stowed';
      this.brakePrev = 0;
      this.limiterActive = false;
    }
  }

  step(dt: number, input: ControlInput, env: Environment, mode: HandlingMode): void {
    const s = this.state;
    if (s.crashed !== null || !(dt > 0)) return;

    this.updateGusts(dt, env.turbulence);
    this.kinematics(env);
    this.refreshConfiguration();
    this.updateSystems(dt, input);
    if (this.fcs !== null) this.updateFighterLaws(dt, input, mode);
    else if (mode === 'assisted') this.updateAssisted(dt, input);
    else this.updateRealistic(dt, input);
    this.updateSurfaces(dt);
    this.updateEngine(dt);
    this.forcesAndMoments(dt);
    if (s.crashed !== null) return;

    // ---- integrate (semi-implicit Euler) ------------------------------------------------------
    const m = s.massKg;
    const ax = this.fx / m;
    const ay = this.fy / m;
    const az = this.fz / m;
    const be = this.rBe;
    const en = this.rEn;
    const g = this.gravity;
    // Gravity acts along the inward ellipsoid normal = the NED "down" row of rEn.
    s.vel[0] += (be[0] * ax + be[1] * ay + be[2] * az + g * en[6]) * dt;
    s.vel[1] += (be[3] * ax + be[4] * ay + be[5] * az + g * en[7]) * dt;
    s.vel[2] += (be[6] * ax + be[7] * ay + be[8] * az + g * en[8]) * dt;
    s.pos[0] += s.vel[0] * dt;
    s.pos[1] += s.vel[1] * dt;
    s.pos[2] += s.vel[2] * dt;

    const p = s.omega[0];
    const q = s.omega[1];
    const r = s.omega[2];
    s.omega[0] = p + ((this.mx - (this.izz - this.iyy) * q * r) / this.ixx) * dt;
    s.omega[1] = q + ((this.my - (this.ixx - this.izz) * r * p) / this.iyy) * dt;
    s.omega[2] = r + ((this.mz - (this.iyy - this.ixx) * p * q) / this.izz) * dt;

    const qt = s.quat;
    const hx = 0.5 * dt * s.omega[0];
    const hy = 0.5 * dt * s.omega[1];
    const hz = 0.5 * dt * s.omega[2];
    const qx = qt[0];
    const qy = qt[1];
    const qz = qt[2];
    const qw = qt[3];
    // q <- q + 0.5 dt q * (omega, 0)
    let nx = qx + (qw * hx + qy * hz - qz * hy);
    let ny = qy + (qw * hy - qx * hz + qz * hx);
    let nz = qz + (qw * hz + qx * hy - qy * hx);
    let nw = qw - (qx * hx + qy * hy + qz * hz);
    const inv = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz + nw * nw);
    nx *= inv;
    ny *= inv;
    nz *= inv;
    nw *= inv;
    qt[0] = nx;
    qt[1] = ny;
    qt[2] = nz;
    qt[3] = nw;

    s.time += dt;

    // ---- flags ----------------------------------------------------------------------------------
    s.onGround = this.wheelsOnGround > 0;
    const flying = this.qbar * this.wingArea * this.clMaxTrim > 0.25 * m * G0;
    if (flying && (this.alpha > this.alphaStall || this.alpha < this.alphaStallNeg)) s.stalled = true;
    else if (!flying || (this.alpha < this.alphaStall - 0.02 && this.alpha > this.alphaStallNeg + 0.02)) s.stalled = false;

    // Structural failure: aerodynamic load beyond the failure load factors. The 50 ms filter
    // only keeps single-step spikes out; a wing does not survive a tenth of a second at 9 g.
    const k = dt / (0.05 + dt);
    this.aeroLoadFiltered += (this.gLoad - this.aeroLoadFiltered) * k;
    if (!s.onGround && (this.aeroLoadFiltered > this.failPositiveG || this.aeroLoadFiltered < -this.failNegativeG)) {
      this.wreck('overstress');
    }
  }

  crash(reason: CrashReason): void {
    if (this.state.crashed === null) this.wreck(reason);
  }

  /** End of the flight: the reason is recorded and the wreck stays where it is, at rest, until the next reset. */
  private wreck(reason: CrashReason): void {
    const s = this.state;
    s.crashed = reason;
    s.vel[0] = 0;
    s.vel[1] = 0;
    s.vel[2] = 0;
    s.omega[0] = 0;
    s.omega[1] = 0;
    s.omega[2] = 0;
  }

  telemetry(env: Environment, out?: Telemetry): Telemetry {
    const s = this.state;
    this.kinematics(env);
    this.refreshConfiguration();
    const t: Telemetry = out ?? {
      latDeg: 0,
      lonDeg: 0,
      altEllipsoidM: 0,
      altMslM: 0,
      aglM: null,
      tasMs: 0,
      iasMs: 0,
      mach: 0,
      groundSpeedMs: 0,
      verticalSpeedMs: 0,
      headingDeg: 0,
      trackDeg: 0,
      pitchDeg: 0,
      rollDeg: 0,
      alphaDeg: 0,
      betaDeg: 0,
      gLoad: 1,
      throttle: 0,
      enginePower: 0,
      engineRpm: 0,
      flapIndex: 0,
      flapPos: 0,
      gearPos: 0,
      spoilerPos: 0,
      brake: 0,
      onGround: false,
      stallWarning: false,
      stalled: false,
      overspeed: false,
      stallSpeedMs: 0,
      crashed: null,
    };
    t.latDeg = this.geo.lat * RAD_TO_DEG;
    t.lonDeg = this.geo.lon * RAD_TO_DEG;
    t.altEllipsoidM = this.geo.height;
    t.altMslM = this.altMsl;
    t.aglM = this.hasGround ? this.lowestPointHeight() : null;
    t.tasMs = this.airspeed;
    const cas = casFromMach(this.mach, this.atmo.pressurePa);
    t.iasMs = cas;
    t.mach = this.mach;
    const gs = Math.hypot(this.vN, this.vE);
    t.groundSpeedMs = gs;
    t.verticalSpeedMs = -this.vD;
    let heading = this.psi * RAD_TO_DEG;
    if (heading < 0) heading += 360;
    if (heading >= 360) heading = 0;
    t.headingDeg = heading;
    if (gs > 0.25) {
      let track = Math.atan2(this.vE, this.vN) * RAD_TO_DEG;
      if (track < 0) track += 360;
      if (track >= 360) track = 0;
      t.trackDeg = track;
    } else {
      t.trackDeg = heading;
    }
    t.pitchDeg = this.theta * RAD_TO_DEG;
    t.rollDeg = this.phi * RAD_TO_DEG;
    const moving = this.airspeed > 1;
    t.alphaDeg = moving ? this.alpha * RAD_TO_DEG : 0;
    t.betaDeg = moving ? this.beta * RAD_TO_DEG : 0;
    t.gLoad = this.gLoad;
    t.throttle = s.throttle;
    t.enginePower = s.enginePower;
    t.engineRpm = this.currentEngineRpm();
    t.flapIndex = s.flapIndex;
    t.flapPos = s.flapPos;
    t.gearPos = s.gearPos;
    t.spoilerPos = s.spoilerPos;
    t.brake = s.brake;
    t.onGround = s.onGround;
    t.stalled = s.stalled;
    t.crashed = s.crashed;

    // 1-g stall speed for this configuration and mass, as a calibrated airspeed at this altitude.
    const pressure = this.atmo.pressurePa;
    let stallCas = Math.sqrt((2 * s.massKg * G0) / (RHO0 * this.wingArea * this.clMaxTrim));
    const loss = this.params.aero.liftMaxMachLoss;
    if (loss > 0) {
      const stallMach = machFromCas(stallCas, pressure);
      const factor = 1 - loss * Math.max(0, stallMach - 0.25);
      stallCas /= Math.sqrt(factor > 0.3 ? factor : 0.3);
    }
    t.stallSpeedMs = stallCas;
    // Horn / stick shaker: the angle of attack at which lift is CLmax / factor^2, in flight only.
    const f = this.params.stallWarningFactor;
    const airborneSpeed = this.qbar * this.wingArea * this.clMaxTrim > 0.25 * s.massKg * G0;
    if (this.fighter !== null) {
      // Fighters: a low-speed warning. It sounds when the angle of attack is in the top of the
      // usable range (lift above usable / factor^2) while slow (below 1.3 x the 1-g minimum
      // speed), or when the wing is stalled; not in hard manoeuvring at speed, where flying on the
      // FCS limit is normal. An engineering rule of this simulation, not a published system.
      const alphaWarnF = (this.fUsableCl / (f * f) - this.cl0) / this.clSlope;
      t.stallWarning = s.crashed === null && !s.onGround && airborneSpeed && ((this.alpha > alphaWarnF && cas < 1.3 * stallCas) || s.stalled);
      this.fighterTelemetry(t);
    } else {
      const alphaWarn = (this.clMaxWing / (f * f) - this.cl0) / this.clSlope;
      t.stallWarning = s.crashed === null && !s.onGround && airborneSpeed && (this.alpha > alphaWarn || s.stalled);
    }
    // Fighters: the published top speeds are both the limit and what full afterburner gives in level
    // flight (the model is fitted to them), and they are quoted to two decimals of Mach or to the
    // nearest 10 kt; the warning comes on a margin above them (OVERSPEED_MARGIN), so level flight at
    // full afterburner does not flicker it and a dive past the limit still sets it.
    t.overspeed =
      this.fighter !== null
        ? cas > this.vmoMs * (1 + OVERSPEED_MARGIN.casFraction) || this.mach > this.mmo + OVERSPEED_MARGIN.mach
        : cas > this.vmoMs || this.mach > this.mmo;
    return t;
  }

  /** Afterburner, nozzle, high-lift and limiter telemetry of a fighter. */
  private fighterTelemetry(t: Telemetry): void {
    const jet = this.jet as AfterburningEngine;
    const fighter = this.fighter as FighterParams;
    t.afterburner = jet.afterburner;
    t.afterburnerFraction = jet.afterburnerFraction();
    t.powerLevel = jet.power;
    t.nozzle = jet.nozzle();
    t.leverDetent = jet.params.leverDetent;
    const lef = fighter.lef;
    const aDeg = this.alpha * RAD_TO_DEG;
    const qOverP = this.atmo.pressurePa > 0 ? this.qbar / this.atmo.pressurePa : 0;
    t.lefDeg = this.state.onGround ? 0 : clamp(lef.perAlpha * aDeg - lef.perQbarOverP * qOverP + lef.bias, 0, lef.maxDeg);
    if (fighter.dragChute !== null) t.dragChute = this.chute;
    t.limiterActive = this.limiterActive;
  }

  /**
   * Solve a steady, wings-level, unaccelerated flight condition (see TrimRequest) and leave the
   * model in it. Used by reset() and by the performance helpers.
   */
  solveTrim(req: TrimRequest, env: Environment): TrimResult {
    const s = this.state;
    const latDeg = req.latDeg ?? 0;
    const lonDeg = req.lonDeg ?? 0;
    const headingDeg = req.headingDeg ?? 0;
    const fixedThrottle = req.throttle !== undefined;
    const flapIndex = clamp(Math.round(req.flapIndex ?? 0), 0, (this.fighter !== null ? this.spec.flaps.length : this.flapPosTab.length) - 1);
    s.flapIndex = flapIndex;
    s.flapPos = this.fighter !== null ? this.fighterFlapTarget(flapIndex, req.gearDown === true) : this.flapPosTab[flapIndex];
    s.gearPos = this.retractable ? (req.gearDown ? 1 : 0) : 1;
    s.spoilerPos = this.spec.hasSpoilers ? clamp(req.spoiler ?? 0, 0, 1) : 0;
    s.elevator = 0;
    s.aileron = 0;
    s.rudder = 0;
    s.brake = 0;
    s.crashed = null;
    this.rollTrim = 0;
    this.yawTrim = 0;

    // Unknowns: angle of attack, pitch trim, and throttle (level / given path) or path angle.
    let alpha = 0.05;
    let trim = 0;
    let third = fixedThrottle ? 0 : 0.5;
    const res = this.trimResidual;
    const base = this.trimBase;
    const jac = this.trimJacobian;
    const evaluate = (a: number, tr: number, z: number, target: Float64Array): void => {
      const throttle = fixedThrottle ? (req.throttle as number) : z;
      const gamma = fixedThrottle ? z : (req.pathAngleRad ?? 0);
      this.applyTrimPoint(req.tasMs, req.altEllipsoidM, latDeg, lonDeg, headingDeg, a, gamma, env);
      s.pitchTrim = tr;
      s.throttle = throttle;
      // The steady engine output depends on density and airspeed at the new point.
      this.kinematics(env);
      this.setSteadyEngine(throttle);
      this.trimForces(env, gamma, target);
    };
    let converged = false;
    for (let iter = 0; iter < 60; iter++) {
      evaluate(alpha, trim, third, base);
      const err = Math.abs(base[0]) + Math.abs(base[1]) + Math.abs(base[2]);
      if (err < 1e-10) {
        converged = true;
        break;
      }
      const steps = [1e-5, 1e-5, 1e-5];
      for (let j = 0; j < 3; j++) {
        evaluate(alpha + (j === 0 ? steps[0] : 0), trim + (j === 1 ? steps[1] : 0), third + (j === 2 ? steps[2] : 0), res);
        for (let i = 0; i < 3; i++) jac[i * 3 + j] = (res[i] - base[i]) / steps[j];
      }
      // Solve J d = -base by Cramer's rule.
      const a = jac[0];
      const b = jac[1];
      const c = jac[2];
      const d = jac[3];
      const e = jac[4];
      const f = jac[5];
      const g = jac[6];
      const h = jac[7];
      const k = jac[8];
      const det = a * (e * k - f * h) - b * (d * k - f * g) + c * (d * h - e * g);
      if (!(Math.abs(det) > 1e-18)) break;
      const r0 = -base[0];
      const r1 = -base[1];
      const r2 = -base[2];
      let dA = (r0 * (e * k - f * h) - b * (r1 * k - f * r2) + c * (r1 * h - e * r2)) / det;
      let dT = (a * (r1 * k - f * r2) - r0 * (d * k - f * g) + c * (d * r2 - r1 * g)) / det;
      let dZ = (a * (e * r2 - r1 * h) - b * (d * r2 - r1 * g) + r0 * (d * h - e * g)) / det;
      // Damp large steps so the iteration stays on the attached-flow branch of the lift curve.
      const scale = Math.max(Math.abs(dA) / 0.05, Math.abs(dT) / 0.5, Math.abs(dZ) / 0.5, 1);
      dA /= scale;
      dT /= scale;
      dZ /= scale;
      alpha = clamp(alpha + dA, -0.3, this.alphaStall);
      trim += dT;
      third += dZ;
    }
    evaluate(alpha, trim, third, base);
    const throttle = fixedThrottle ? (req.throttle as number) : third;
    const gamma = fixedThrottle ? third : (req.pathAngleRad ?? 0);
    this.solveLateralTrim();
    return {
      converged: converged && Math.abs(trim) <= 1 && throttle <= 1.0000001 && throttle >= -1e-7,
      alphaRad: alpha,
      pitchRad: alpha + gamma,
      pitchTrim: trim,
      throttle,
      pathAngleRad: gamma,
      climbRateMs: req.tasMs * Math.sin(gamma),
      enginePower: s.enginePower,
      liftCoefficient: this.liftCoefficient,
      dragCoefficient: this.dragCoefficient,
      thrustN: this.thrust,
    };
  }

  // =============================================================================================
  // Trim support
  // =============================================================================================

  private readonly trimResidual = new Float64Array(3);
  private readonly trimBase = new Float64Array(3);
  private readonly trimJacobian = new Float64Array(9);
  private readonly scratchPos: Vec3 = [0, 0, 0];
  private readonly scratchQuat: Quat = [0, 0, 0, 1];

  /** Put the aircraft at a point, wings level, flying at `tas` through the air mass. */
  private applyTrimPoint(
    tas: number,
    altEllipsoidM: number,
    latDeg: number,
    lonDeg: number,
    headingDeg: number,
    alpha: number,
    gamma: number,
    env: Environment,
  ): void {
    const s = this.state;
    const lat = latDeg * DEG_TO_RAD;
    const lon = lonDeg * DEG_TO_RAD;
    const psi = headingDeg * DEG_TO_RAD;
    geodeticToEcef(lat, lon, altEllipsoidM, this.scratchPos);
    s.pos[0] = this.scratchPos[0];
    s.pos[1] = this.scratchPos[1];
    s.pos[2] = this.scratchPos[2];
    bodyToEcefQuat(lat, lon, psi, alpha + gamma, 0, this.scratchQuat);
    s.quat[0] = this.scratchQuat[0];
    s.quat[1] = this.scratchQuat[1];
    s.quat[2] = this.scratchQuat[2];
    s.quat[3] = this.scratchQuat[3];
    // Velocity over the ground = velocity through the air + wind.
    const vn = tas * Math.cos(gamma) * Math.cos(psi) + env.windNED[0];
    const ve = tas * Math.cos(gamma) * Math.sin(psi) + env.windNED[1];
    const vd = -tas * Math.sin(gamma) + env.windNED[2];
    const sLat = Math.sin(lat);
    const cLat = Math.cos(lat);
    const sLon = Math.sin(lon);
    const cLon = Math.cos(lon);
    const hComp = -sLat * vn - cLat * vd;
    s.vel[0] = cLon * hComp - sLon * ve;
    s.vel[1] = sLon * hComp + cLon * ve;
    s.vel[2] = cLat * vn - sLat * vd;
    s.omega[0] = 0;
    s.omega[1] = 0;
    s.omega[2] = 0;
  }

  /** Residuals of steady flight: along-path and normal acceleration (in g) and pitch acceleration. */
  private trimForces(env: Environment, gamma: number, out: Float64Array): void {
    const s = this.state;
    const savedGround = this.groundOverride;
    this.groundOverride = true;
    this.kinematics(env);
    this.refreshConfiguration();
    this.forcesAndMoments(0);
    this.groundOverride = savedGround;
    const bn = this.rBn;
    const m = s.massKg;
    const ax = this.fx / m;
    const ay = this.fy / m;
    const az = this.fz / m;
    const aN = bn[0] * ax + bn[1] * ay + bn[2] * az;
    const aE = bn[3] * ax + bn[4] * ay + bn[5] * az;
    const aD = bn[6] * ax + bn[7] * ay + bn[8] * az + this.gravity;
    const cg = Math.cos(gamma);
    const sg = Math.sin(gamma);
    const cp = Math.cos(this.psi);
    const sp = Math.sin(this.psi);
    // Holding a constant height over the curved Earth needs a small downward acceleration.
    const sLat = Math.sin(this.geo.lat);
    const w2 = 1 - WGS84_E2 * sLat * sLat;
    const primeVertical = WGS84_A / Math.sqrt(w2);
    const meridian = (WGS84_A * (1 - WGS84_E2)) / (w2 * Math.sqrt(w2));
    const curvature = (cp * cp) / (meridian + this.geo.height) + (sp * sp) / (primeVertical + this.geo.height);
    const groundSpeedSq = this.vN * this.vN + this.vE * this.vE;
    const centripetal = groundSpeedSq * curvature;
    out[0] = (aN * cg * cp + aE * cg * sp - aD * sg) / G0;
    out[1] = (aN * sg * cp + aE * sg * sp + aD * cg - centripetal * cg) / G0;
    out[2] = this.my / this.iyy;
  }

  /** Aileron and rudder trim that cancel the steady rolling and yawing moments (propeller torque). */
  private solveLateralTrim(): void {
    const qSb = this.qbar * this.wingArea * this.span;
    const aero = this.params.aero;
    if (qSb <= 0) return;
    // Two linear equations in the two trim deflections.
    const a11 = qSb * aero.rollAileron;
    const a12 = qSb * aero.rollRudder;
    const a21 = qSb * aero.yawAileron;
    const a22 = this.tailDynamicPressure * this.wingArea * this.span * aero.yawRudder;
    const det = a11 * a22 - a12 * a21;
    if (Math.abs(det) < 1e-9) return;
    this.rollTrim = clamp((-this.mx * a22 + this.mz * a12) / det, -0.5, 0.5);
    this.yawTrim = clamp((-this.mz * a11 + this.mx * a21) / det, -0.5, 0.5);
  }

  /** Engine at the steady output for a lever position (no spool lag). */
  private setSteadyEngine(throttle: number): void {
    const s = this.state;
    const th = clamp(throttle, 0, 1);
    if (this.fan) {
      this.spool = th;
      s.enginePower = this.fan.idleThrust + (1 - this.fan.idleThrust) * th;
    } else if (this.piston) {
      s.enginePower = this.pistonPowerTarget(th);
    } else if (this.jet !== null) {
      this.jet.setSteady(th);
      s.enginePower = this.jetPowerFraction();
    }
  }

  /** Fighters: net thrust now as a share of the static MAX rating, 0..1 (SimState.enginePower). */
  private jetPowerFraction(): number {
    const jet = this.jet as AfterburningEngine;
    const levels = jet.levels(this.mach, this.atmo, this.thrustLevels);
    return clamp(jet.thrustAt(levels) / jet.maxStaticThrustN, 0, 1);
  }

  /** Fighters: effective high-lift position for a flap-lever detent and the gear lever (design.md 4.8). */
  private fighterFlapTarget(leverIndex: number, gearDown: boolean): number {
    const hl = (this.fighter as FighterParams).highLift;
    const lever = hl.mode === 'gear' ? 0 : this.spec.flaps[leverIndex].position;
    const gear = hl.mode !== 'lever' && gearDown ? 1 : 0;
    return lever > gear ? lever : gear;
  }

  private groundOverride = false;

  // =============================================================================================
  // Ground placement
  // =============================================================================================

  private placeOnGround(init: SpawnInit, env: Environment): void {
    const s = this.state;
    const lat = init.latDeg * DEG_TO_RAD;
    const lon = init.lonDeg * DEG_TO_RAD;
    const ground = env.ground;
    let surface = init.altM;
    let sN = 0;
    let sE = 0;
    if (ground) {
      // Use the plane the physics will see, so the wheels start exactly on it.
      sN = ground.slopeNorth;
      sE = ground.slopeEast;
      const sLat = Math.sin(lat);
      const w2 = 1 - WGS84_E2 * sLat * sLat;
      const primeVertical = WGS84_A / Math.sqrt(w2);
      const meridian = (WGS84_A * (1 - WGS84_E2)) / (w2 * Math.sqrt(w2));
      const dN = (lat - ground.lat) * (meridian + ground.height);
      const dE = wrapPi(lon - ground.lon) * (primeVertical + ground.height) * Math.cos(lat);
      surface = ground.height + sN * dN + sE * dE;
    }
    const len = Math.sqrt(1 + sN * sN + sE * sE);
    // Unit normal of the surface (pointing up) in NED.
    const nN = -sN / len;
    const nE = -sE / len;
    const nD = -1 / len;
    const psi = init.headingDeg * DEG_TO_RAD;
    // Forward along the surface, then right = forward x up, down = forward x right.
    let fN = Math.cos(psi);
    let fE = Math.sin(psi);
    let fD = 0;
    const along = fN * nN + fE * nE;
    fN -= along * nN;
    fE -= along * nE;
    fD -= along * nD;
    const fLen = Math.hypot(fN, fE, fD);
    fN /= fLen;
    fE /= fLen;
    fD /= fLen;
    const rD = fN * nE - fE * nN;
    const dN_ = -nN;
    const dE_ = -nE;
    const dD_ = -nD;
    const thetaP = AIRCRAFT_DIMENSIONS[this.spec.id].stance.groundPitchDeg * DEG_TO_RAD;
    const ct = Math.cos(thetaP);
    const st = Math.sin(thetaP);
    // Body axes in NED with the parked pitch about the surface-aligned right axis.
    const xN = fN * ct - dN_ * st;
    const xE = fE * ct - dE_ * st;
    const xD = fD * ct - dD_ * st;
    const zD = fD * st + dD_ * ct;
    const theta = -Math.asin(clamp(xD, -1, 1));
    const phi = Math.atan2(rD, zD);
    const heading = Math.atan2(xE, xN);

    // CG height normal to the surface so that every leg carries its static load.
    const compression = (this.staticDeflection * s.massKg) / this.referenceMassKg;
    let reach = 0;
    for (let i = 0; i < this.gearCount; i++) reach += -this.gearX[i] * st + this.gearZ[i] * ct;
    reach /= this.gearCount;
    const cgNormalHeight = reach - compression;

    geodeticToEcef(lat, lon, surface + cgNormalHeight * len, this.scratchPos);
    s.pos[0] = this.scratchPos[0];
    s.pos[1] = this.scratchPos[1];
    s.pos[2] = this.scratchPos[2];
    bodyToEcefQuat(lat, lon, heading, theta, phi, this.scratchQuat);
    s.quat[0] = this.scratchQuat[0];
    s.quat[1] = this.scratchQuat[1];
    s.quat[2] = this.scratchQuat[2];
    s.quat[3] = this.scratchQuat[3];
    s.vel[0] = 0;
    s.vel[1] = 0;
    s.vel[2] = 0;
    s.omega[0] = 0;
    s.omega[1] = 0;
    s.omega[2] = 0;
    s.gearPos = 1;
    s.brake = 1;
    s.throttle = 0;
    s.pitchTrim = this.params.systems.takeoffTrim;
    s.onGround = true;
    this.gearContact.fill(1);
    this.wheelsOnGround = this.gearCount;
    this.wheelsOnGroundPrev = this.gearCount;
    this.kinematics(env);
    this.setSteadyEngine(0);

    // Let the struts and tyres find their exact equilibrium (brakes on, engine idling), then
    // start the clock from a state of rest.
    const settleEnv: Environment = ground
      ? env
      : { windNED: env.windNED, turbulence: env.turbulence, isaDeltaK: env.isaDeltaK, ground: { lat, lon, height: surface, slopeNorth: 0, slopeEast: 0 } };
    const hold: ControlInput = {
      pitch: 0,
      roll: 0,
      yaw: 0,
      throttle: 0,
      brake: 1,
      flapIndex: 0,
      gearDown: true,
      spoiler: 0,
      pitchTrim: 0,
    };
    for (let i = 0; i < 600 && s.crashed === null; i++) this.step(1 / 120, hold, settleEnv, 'realistic');
    s.time = 0;
    this.rng = GUST_SEED;
    this.kinematics(settleEnv);
    this.thetaRef = this.theta;
    this.phiRef = 0;
    this.psiRef = this.psi;
    this.alphaPrev = 0;
    this.alphaRate = 0;
    this.pitchIntegral = 0;
    if (this.fcs !== null) {
      this.fcs.reset(this.theta, this.psi, this.alpha, s.pitchTrim, true, 1);
      this.chute = 'stowed';
    }
  }

  // =============================================================================================
  // Kinematics and environment
  // =============================================================================================

  private updateGusts(dt: number, intensity: number): void {
    if (!(intensity > 0)) {
      this.gustN = 0;
      this.gustE = 0;
      this.gustD = 0;
      this.gustRoll = 0;
      return;
    }
    const level = intensity > 1 ? 1 : intensity;
    // First-order Gauss-Markov gusts: correlation time = length scale / airspeed.
    const speed = this.airspeed > 15 ? this.airspeed : 15;
    const tau = GUST_LENGTH_M / speed;
    const decay = dt / tau;
    const drive = Math.sqrt(2 * decay);
    const keep = 1 - decay;
    this.gustN = this.gustN * keep + GUST_RMS_HORIZONTAL * level * drive * this.gaussian();
    this.gustE = this.gustE * keep + GUST_RMS_HORIZONTAL * level * drive * this.gaussian();
    this.gustD = this.gustD * keep + GUST_RMS_VERTICAL * level * drive * this.gaussian();
    // Spanwise gust gradient, expressed as a difference in angle of attack between the wing halves.
    this.gustRoll = this.gustRoll * keep + ((0.5 * GUST_RMS_VERTICAL * level) / speed) * drive * this.gaussian();
  }

  /** Deterministic approximately normal variate (sum of four uniforms), unit variance. */
  private gaussian(): number {
    let sum = 0;
    let state = this.rng;
    for (let i = 0; i < 4; i++) {
      // mulberry32
      state = (state + 0x6d2b79f5) | 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      sum += ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    this.rng = state;
    return (sum - 2) * 1.7320508075688772;
  }

  private kinematics(env: Environment): void {
    const s = this.state;
    const geo = this.geo;
    ecefToGeodetic(s.pos[0], s.pos[1], s.pos[2], geo);
    const sLat = Math.sin(geo.lat);
    const cLat = Math.cos(geo.lat);
    const sLon = Math.sin(geo.lon);
    const cLon = Math.cos(geo.lon);
    const en = this.rEn;
    en[0] = -sLat * cLon;
    en[1] = -sLat * sLon;
    en[2] = cLat;
    en[3] = -sLon;
    en[4] = cLon;
    en[5] = 0;
    en[6] = -cLat * cLon;
    en[7] = -cLat * sLon;
    en[8] = -sLat;

    const x = s.quat[0];
    const y = s.quat[1];
    const z = s.quat[2];
    const w = s.quat[3];
    const be = this.rBe;
    be[0] = 1 - 2 * (y * y + z * z);
    be[1] = 2 * (x * y - w * z);
    be[2] = 2 * (x * z + w * y);
    be[3] = 2 * (x * y + w * z);
    be[4] = 1 - 2 * (x * x + z * z);
    be[5] = 2 * (y * z - w * x);
    be[6] = 2 * (x * z - w * y);
    be[7] = 2 * (y * z + w * x);
    be[8] = 1 - 2 * (x * x + y * y);

    const bn = this.rBn;
    for (let i = 0; i < 3; i++) {
      const e0 = en[i * 3];
      const e1 = en[i * 3 + 1];
      const e2 = en[i * 3 + 2];
      bn[i * 3] = e0 * be[0] + e1 * be[3] + e2 * be[6];
      bn[i * 3 + 1] = e0 * be[1] + e1 * be[4] + e2 * be[7];
      bn[i * 3 + 2] = e0 * be[2] + e1 * be[5] + e2 * be[8];
    }

    const vx = s.vel[0];
    const vy = s.vel[1];
    const vz = s.vel[2];
    this.vN = en[0] * vx + en[1] * vy + en[2] * vz;
    this.vE = en[3] * vx + en[4] * vy + en[5] * vz;
    this.vD = en[6] * vx + en[7] * vy + en[8] * vz;

    const sinTheta = -bn[6];
    this.theta = Math.asin(sinTheta > 1 ? 1 : sinTheta < -1 ? -1 : sinTheta);
    this.phi = Math.atan2(bn[7], bn[8]);
    this.psi = Math.atan2(bn[3], bn[0]);

    this.altMsl = geo.height - geoidUndulation(geo.lat * RAD_TO_DEG, geo.lon * RAD_TO_DEG);
    isaAtmosphere(this.altMsl, env.isaDeltaK, this.atmo);
    const gr = GRAVITY_RADIUS_M / (GRAVITY_RADIUS_M + geo.height);
    this.gravity = G0 * gr * gr;

    // Air-relative velocity in body axes.
    const aN = this.vN - env.windNED[0] - this.gustN;
    const aE = this.vE - env.windNED[1] - this.gustE;
    const aD = this.vD - env.windNED[2] - this.gustD;
    const ua = bn[0] * aN + bn[3] * aE + bn[6] * aD;
    const va = bn[1] * aN + bn[4] * aE + bn[7] * aD;
    const wa = bn[2] * aN + bn[5] * aE + bn[8] * aD;
    this.ua = ua;
    this.va = va;
    this.wa = wa;
    const v = Math.sqrt(ua * ua + va * va + wa * wa);
    this.airspeed = v;
    if (v > 1e-3) {
      this.alpha = Math.atan2(wa, ua);
      const sb = clamp(va / v, -1, 1);
      this.sinBeta = sb;
      this.beta = Math.asin(sb);
    } else {
      this.alpha = 0;
      this.beta = 0;
      this.sinBeta = 0;
    }
    this.qbar = 0.5 * this.atmo.densityKgM3 * v * v;
    this.mach = v / this.atmo.speedOfSoundMs;

    // Ground plane expressed relative to the CG.
    const ground = env.ground;
    if (ground && !this.groundOverride) {
      const w2 = 1 - WGS84_E2 * sLat * sLat;
      const sw = Math.sqrt(w2);
      const primeVertical = WGS84_A / sw;
      const meridian = (WGS84_A * (1 - WGS84_E2)) / (w2 * sw);
      const dN = (geo.lat - ground.lat) * (meridian + ground.height);
      const dE = wrapPi(geo.lon - ground.lon) * (primeVertical + ground.height) * cLat;
      const sN = ground.slopeNorth;
      const sE = ground.slopeEast;
      this.hasGround = true;
      this.slopeN = sN;
      this.slopeE = sE;
      this.groundHeightCg = geo.height - (ground.height + sN * dN + sE * dE);
      const len = Math.sqrt(1 + sN * sN + sE * sE);
      this.normLen = len;
      this.normN = -sN / len;
      this.normE = -sE / len;
      this.normD = -1 / len;
    } else {
      this.hasGround = false;
    }
  }

  /** Height above the surface (vertical, m) of the lowest wheel, or of the lowest hull point with the gear up. */
  private lowestPointHeight(): number {
    const bn = this.rBn;
    const useGear = this.state.gearPos > 0.5;
    const n = useGear ? this.gearCount : this.hullCount;
    const xs = useGear ? this.gearX : this.hullX;
    const ys = useGear ? this.gearY : this.hullY;
    const zs = useGear ? this.gearZ : this.hullZ;
    let lowest = Infinity;
    for (let i = 0; i < n; i++) {
      const dn = bn[0] * xs[i] + bn[1] * ys[i] + bn[2] * zs[i];
      const de = bn[3] * xs[i] + bn[4] * ys[i] + bn[5] * zs[i];
      const dd = bn[6] * xs[i] + bn[7] * ys[i] + bn[8] * zs[i];
      const h = this.groundHeightCg - dd - this.slopeN * dn - this.slopeE * de;
      if (h < lowest) lowest = h;
    }
    return lowest > 0 ? lowest : 0;
  }

  /** Interpolate the flap tables and rebuild the lift curve for the current configuration and Mach number. */
  private refreshConfiguration(): void {
    const aero = this.params.aero;
    const pos = this.state.flapPos;
    const tab = this.flapPosTab;
    const last = tab.length - 1;
    let i = 0;
    while (i < last - 1 && pos > tab[i + 1]) i++;
    let lift0: number;
    let maxWing: number;
    let maxTrim: number;
    if (last === 0) {
      lift0 = this.lift0Tab[0];
      maxWing = this.liftMaxWingTab[0];
      maxTrim = this.liftMaxTrimTab[0];
      this.flapDrag = this.flapDragTab[0];
      this.pitchFlap = this.pitchFlapTab[0];
    } else {
      const span = tab[i + 1] - tab[i];
      const t = span > 0 ? clamp((pos - tab[i]) / span, 0, 1) : 0;
      lift0 = this.lift0Tab[i] + (this.lift0Tab[i + 1] - this.lift0Tab[i]) * t;
      maxWing = this.liftMaxWingTab[i] + (this.liftMaxWingTab[i + 1] - this.liftMaxWingTab[i]) * t;
      maxTrim = this.liftMaxTrimTab[i] + (this.liftMaxTrimTab[i + 1] - this.liftMaxTrimTab[i]) * t;
      this.flapDrag = this.flapDragTab[i] + (this.flapDragTab[i + 1] - this.flapDragTab[i]) * t;
      this.pitchFlap = this.pitchFlapTab[i] + (this.pitchFlapTab[i + 1] - this.pitchFlapTab[i]) * t;
    }
    if (this.fighter !== null) {
      this.refreshFighter(lift0, maxWing);
      return;
    }
    // Compressibility: steeper lift curve, lower maximum lift.
    let slopeFactor = 1;
    let maxFactor = 1;
    if (aero.machSweepCos > 0) {
      const mn = Math.min(this.mach * aero.machSweepCos, 0.85);
      slopeFactor = 1 / Math.sqrt(1 - mn * mn);
    }
    if (aero.liftMaxMachLoss > 0 && this.mach > 0.25) {
      maxFactor = Math.max(0.3, 1 - aero.liftMaxMachLoss * (this.mach - 0.25));
    }
    const slope = aero.liftSlope * slopeFactor;
    const round = aero.stallRoundDeg * DEG_TO_RAD;
    this.clSlope = slope;
    this.cl0 = lift0 * slopeFactor;
    this.clMaxWing = maxWing * maxFactor;
    this.clMaxTrim = maxTrim;
    this.clMinWing = aero.liftMin * maxFactor;
    this.alphaStall = (this.clMaxWing + (slope * round) / 2 - this.cl0) / slope;
    this.alphaLinMax = this.alphaStall - round;
    this.alphaStallNeg = (this.clMinWing - (slope * round) / 2 - this.cl0) / slope;
    this.alphaLinMin = this.alphaStallNeg + round;
    this.roundK = slope / (2 * round);
  }

  /**
   * Fighters: lift curve, drag, stability and control power at the present Mach number from the
   * Mach tables (design.md 2.3-2.6), on top of the interpolated high-lift configuration.
   */
  private refreshFighter(lift0: number, maxWing: number): void {
    const aero = this.params.aero;
    const fa = (this.fighter as FighterParams).aero;
    const tables = this.machTables as MachTableSet;
    tables.evaluate(this.mach);
    const t = tables.values;
    const slope = t[MACH_CL_ALPHA];
    const round = aero.stallRoundDeg * DEG_TO_RAD;
    this.clSlope = slope;
    this.cl0 = lift0;
    this.clMaxWing = maxWing * t[MACH_CL_MAX_RATIO];
    this.clMinWing = aero.liftMin * (this.clMaxWing / (maxWing > 0 ? maxWing : 1));
    this.alphaStall = (this.clMaxWing + (slope * round) / 2 - this.cl0) / slope;
    this.alphaLinMax = this.alphaStall - round;
    this.alphaStallNeg = (this.clMinWing - (slope * round) / 2 - this.cl0) / slope;
    this.alphaLinMin = this.alphaStallNeg + round;
    this.roundK = slope / (2 * round);
    // Usable lift: at the FCS angle-of-attack limit, or the lift peak if that comes first.
    const aLim = (this.fcs as FighterFcs).aoaLimitRad;
    let usable = this.clMaxWing;
    if (aLim < this.alphaStall) {
      if (aLim <= this.alphaLinMax) usable = this.cl0 + slope * aLim;
      else {
        const d = this.alphaStall - aLim;
        usable = this.clMaxWing - this.roundK * d * d;
      }
    }
    this.fUsableCl = usable;
    this.fCd0 = t[MACH_CD0];
    this.fInducedK = inducedDragFactor(t[MACH_SUCTION], fa.planform.aspectRatio, slope);
    this.fCmAlpha = -slope * t[MACH_MARGIN];
    this.fPitchPower = t[MACH_PITCH_POWER];
    this.fRollPower = t[MACH_ROLL_POWER];
    // Trimmed maximum lift: the wing's lift at the limit plus the stabilator's own lift where it is
    // held to trim there (with relaxed stability the tail lifts, so the trimmed value is higher).
    const aUse = aLim < this.alphaStall ? aLim : this.alphaStall;
    const control = aero.pitchElevator * this.fPitchPower;
    const trimDeflection = clamp(-(aero.pitch0 + this.pitchFlap + this.fCmAlpha * Math.sin(aUse)) / control, -1, 1);
    this.clMaxTrim = usable + aero.liftElevator * trimDeflection;
  }

  /**
   * Lift coefficient of a wing panel at angle of attack `alpha` (any value in -pi..pi).
   * Also sets lastSeparation (0 attached .. 1 fully separated) and lastDeviation (lift lost
   * relative to the linear lift curve).
   */
  private liftAt(alpha: number): number {
    const aero = this.params.aero;
    const linear = this.cl0 + this.clSlope * alpha;
    let cl: number;
    let sep = 0;
    if (alpha >= this.alphaLinMin && alpha <= this.alphaLinMax) {
      cl = linear;
    } else {
      const drop = aero.stallDropDeg * DEG_TO_RAD;
      const plate = aero.flatPlateLift * Math.sin(2 * alpha);
      if (alpha > this.alphaLinMax) {
        if (alpha <= this.alphaStall) {
          const d = this.alphaStall - alpha;
          cl = this.clMaxWing - this.roundK * d * d;
        } else if (alpha < this.alphaStall + drop) {
          const g = 0.5 * (1 + Math.cos((Math.PI * (alpha - this.alphaStall)) / drop));
          cl = this.clMaxWing * g + plate * (1 - g);
          sep = 1 - g;
        } else {
          cl = plate;
          sep = 1;
        }
      } else if (alpha >= this.alphaStallNeg) {
        const d = alpha - this.alphaStallNeg;
        cl = this.clMinWing + this.roundK * d * d;
      } else if (alpha > this.alphaStallNeg - drop) {
        const g = 0.5 * (1 + Math.cos((Math.PI * (this.alphaStallNeg - alpha)) / drop));
        cl = this.clMinWing * g + plate * (1 - g);
        sep = 1 - g;
      } else {
        cl = plate;
        sep = 1;
      }
    }
    this.lastSeparation = sep;
    this.lastDeviation = cl - linear;
    return cl;
  }

  // =============================================================================================
  // Systems, controls and engine
  // =============================================================================================

  private updateSystems(dt: number, input: ControlInput): void {
    const s = this.state;
    const sys = this.params.systems;
    const detents = this.fighter !== null ? this.spec.flaps.length : this.flapPosTab.length;
    const index = clamp(Math.round(Number.isFinite(input.flapIndex) ? input.flapIndex : 0), 0, detents - 1);
    s.flapIndex = index;
    const flapTarget = this.fighter !== null ? this.fighterFlapTarget(index, input.gearDown === true) : this.flapPosTab[index];
    s.flapPos = approach(s.flapPos, flapTarget, dt / sys.flapTimeS);
    if (this.retractable) {
      // The gear cannot retract while it carries weight.
      const target = input.gearDown || this.wheelsOnGround > 0 ? 1 : 0;
      s.gearPos = approach(s.gearPos, target, dt / sys.gearTimeS);
    } else {
      s.gearPos = 1;
    }
    let spoilerTarget = this.spec.hasSpoilers ? clamp(input.spoiler, 0, 1) : 0;
    if (this.fighter !== null) {
      // F-16: the split speedbrakes open only to 43 of 60 deg with the gear down (nozzle clearance).
      const limit = this.fighter.speedbrake.gearDownLimit;
      if (limit !== null && s.gearPos > 0.5 && spoilerTarget > limit) spoilerTarget = limit;
    }
    s.spoilerPos = approach(s.spoilerPos, spoilerTarget, dt / sys.spoilerTimeS);
    s.brake = approach(s.brake, clamp(input.brake, 0, 1), dt / 0.15);
    s.throttle = clamp(input.throttle, 0, 1);
    if (this.fighter !== null && this.fighter.dragChute !== null) this.updateChute(clamp(input.brake, 0, 1));
  }

  /**
   * Brake parachute (design.md 4.8): streamed when the brakes are applied on the ground above 30 kt
   * and below its deployment speed; jettisoned below 30 kt, when the lever goes past MIL, or once
   * airborne; stays jettisoned until the next spawn.
   */
  private updateChute(brake: number): void {
    const s = this.state;
    const chute = (this.fighter as FighterParams).dragChute as { cdAreaM2: number; maxDeployKcas: number };
    const groundSpeed = Math.sqrt(this.vN * this.vN + this.vE * this.vE);
    const onGround = this.wheelsOnGround > 0;
    const detent = (this.jet as AfterburningEngine).params.leverDetent;
    if (this.chute === 'stowed') {
      if (onGround && brake > 0 && this.brakePrev === 0 && groundSpeed > 30 * KT && casFromMach(this.mach, this.atmo.pressurePa) < chute.maxDeployKcas * KT) {
        this.chute = 'deployed';
      }
    } else if (this.chute === 'deployed') {
      if (groundSpeed < 30 * KT || s.throttle > detent || !onGround) this.chute = 'jettisoned';
    }
    this.brakePrev = brake;
  }

  /** Fighters: fill the flight-control laws' inputs, run them, and take their surface commands. */
  private updateFighterLaws(dt: number, input: ControlInput, mode: HandlingMode): void {
    const s = this.state;
    const io = this.fcsIo;
    const fcs = this.fcs as FighterFcs;
    io.dt = dt;
    io.assisted = mode === 'assisted';
    io.onGround = this.wheelsOnGround > 0;
    io.gearLever = input.gearDown === true;
    io.stickPitch = Number.isFinite(input.pitch) ? input.pitch : 0;
    io.stickRoll = Number.isFinite(input.roll) ? input.roll : 0;
    io.stickYaw = Number.isFinite(input.yaw) ? input.yaw : 0;
    io.trimInput = Number.isFinite(input.pitchTrim) ? input.pitchTrim : 0;
    io.v = this.airspeed;
    io.qbar = this.qbar;
    io.rho = this.atmo.densityKgM3;
    io.mach = this.mach;
    io.cas = casFromMach(this.mach, this.atmo.pressurePa);
    io.alpha = this.alpha;
    io.beta = this.beta;
    io.p = s.omega[0];
    io.q = s.omega[1];
    io.r = s.omega[2];
    io.phi = this.phi;
    io.theta = this.theta;
    io.psi = this.psi;
    io.nz = this.gLoad;
    const weight = s.massKg * this.gravity;
    io.nzPath = (this.fx * Math.sin(this.alpha) - this.fz * Math.cos(this.alpha)) / weight;
    io.gravityPath = Math.cos(this.alpha) * Math.cos(this.phi) * Math.cos(this.theta) + Math.sin(this.alpha) * Math.sin(this.theta);
    io.mass = s.massKg;
    io.gravity = this.gravity;
    io.ixx = this.ixx;
    io.iyy = this.iyy;
    io.izz = this.izz;
    io.wingArea = this.wingArea;
    io.span = this.span;
    io.chord = this.chord;
    io.clAlpha = this.clSlope;
    io.cmAlpha = this.fCmAlpha;
    const aero = this.params.aero;
    io.pitchQ = aero.pitchQ;
    io.rollP = aero.rollP;
    io.yawR = aero.yawR;
    io.alphaStall = this.alphaStall;
    io.clUsable = this.fUsableCl;
    io.pitchCtrl = this.pitchCtrlMoment;
    // Everything but the controls, including the inertial coupling of the rigid-body equations
    // (as integrated in step()), so the laws invert the whole rotational dynamics.
    const p = s.omega[0];
    const q = s.omega[1];
    const r = s.omega[2];
    io.pitchOther = this.my - (this.ixx - this.izz) * r * p - this.pitchCtrlMoment * (s.elevator + s.pitchTrim);
    io.rollAil = this.rollAilMoment;
    io.rollRud = this.rollRudMoment;
    io.yawAil = this.yawAilMoment;
    io.yawRud = this.yawRudMoment;
    const aileron = s.aileron + this.rollTrim;
    const rudder = s.rudder + this.yawTrim;
    io.rollOther = this.mx - (this.izz - this.iyy) * q * r - this.rollAilMoment * aileron - this.rollRudMoment * rudder;
    io.yawOther = this.mz - (this.iyy - this.ixx) * p * q - this.yawAilMoment * aileron - this.yawRudMoment * rudder;
    io.elevator = s.elevator;
    io.pitchTrim = s.pitchTrim;
    io.trimRate = this.params.systems.trimRate;
    io.groundSpeed = Math.sqrt(this.vN * this.vN + this.vE * this.vE);
    io.wheelHeight = this.hasGround && s.gearPos > 0.5 ? this.lowestPointHeight() : Number.NaN;
    io.tailArm = this.tailArmM;
    fcs.update(io);
    this.elevatorCmd = io.elevatorCmd;
    this.aileronCmd = io.aileronCmd;
    this.rudderCmd = io.rudderCmd;
    s.pitchTrim = io.newPitchTrim;
    this.limiterActive = io.limiterActive;
  }

  private updateRealistic(dt: number, input: ControlInput): void {
    const s = this.state;
    this.elevatorCmd = clamp(input.pitch, -1, 1);
    this.aileronCmd = clamp(input.roll, -1, 1);
    this.rudderCmd = clamp(input.yaw, -1, 1);
    s.pitchTrim = clamp(s.pitchTrim + clamp(input.pitchTrim, -1, 1) * this.params.systems.trimRate * dt, -1, 1);
    // Keep the assisted law's references following the aircraft so a mode switch is smooth.
    this.thetaRef = this.theta;
    this.phiRef = this.phi;
    this.psiRef = this.psi;
    this.pitchIntegral = 0;
    this.rollIntegral = 0;
    this.yawIntegral = 0;
    this.alphaPrev = this.alpha;
    this.alphaRate = 0;
  }

  /**
   * Assisted handling: a fly-by-wire style control law on top of the unchanged aircraft.
   *
   *  - Pitch: the stick commands a pitch rate (limited so the load factor stays between minG and
   *    maxG); with the stick released the pitch attitude is held. Attitude is limited to
   *    +pitchUpLimit / -pitchDownLimit. Angle-of-attack protection lowers the attitude target so
   *    that alpha stays `alphaMargin` below the stall: with the stick held back at idle power the
   *    aircraft mushes down at just above the stall speed with the stall warning sounding, but
   *    does not stall. Pitch trim follows automatically (it slowly takes over whatever elevator
   *    is being held).
   *  - Roll: the stick commands a bank angle up to bankLimit; released, the wings level.
   *  - Yaw: the rudder coordinates turns (zero sideslip + yaw damping); rudder input commands a
   *    sideslip. On the ground the rudder / nose wheel hold the heading while the rudder input
   *    is centred, and steer directly otherwise.
   *
   * The law only produces elevator, aileron, rudder and trim demands; the surfaces then move at
   * their normal rates and the forces are whatever the aerodynamics give.
   */
  private updateAssisted(dt: number, input: ControlInput): void {
    const s = this.state;
    const a = this.params.assisted;
    const aero = this.params.aero;
    const onGround = this.wheelsOnGround > 0;
    const p = s.omega[0];
    const q = s.omega[1];
    const r = s.omega[2];
    const v = this.airspeed;
    const qS = this.qbar * this.wingArea;
    // Fraction of flying speed: fades the laws in as the controls gain authority.
    const stallQ = (s.massKg * G0) / (this.wingArea * this.clMaxTrim);
    const authority = clamp(this.qbar / (0.16 * stallQ), 0, 1);
    const tailQ = this.tailDynamicPressure > this.qbar ? this.tailDynamicPressure : this.qbar;

    // ---- pitch ----------------------------------------------------------------------------------
    const stick = clamp(input.pitch, -1, 1);
    const vRef = v > 20 ? v : 20;
    const rateLimit = a.pitchRateDegS * DEG_TO_RAD;
    const upRate = Math.min(rateLimit, ((a.maxG - 1) * G0) / vRef);
    const downRate = Math.min(rateLimit, ((1 - a.minG) * G0) / vRef);
    let qCmd = stick >= 0 ? stick * upRate : stick * downRate;
    const cosPhi = Math.cos(this.phi);
    const sinPhi = Math.sin(this.phi);
    const thetaDot = q * cosPhi - r * sinPhi;

    // Angle-of-attack rate (filtered) for a little lead in the protection.
    const rawRate = wrapPi(this.alpha - this.alphaPrev) / dt;
    this.alphaPrev = this.alpha;
    this.alphaRate += (rawRate - this.alphaRate) * (dt / (0.15 + dt));

    let upper = a.pitchUpLimitDeg * DEG_TO_RAD;
    const lower = -a.pitchDownLimitDeg * DEG_TO_RAD;
    let lead = 6 * DEG_TO_RAD;
    // On the ground the integral only works while the pilot is rotating (or holding the nose
    // off) at a speed where the elevator can do it; otherwise it bleeds away.
    const rotating = onGround && Math.abs(stick) >= 0.05 && this.qbar > 0.4 * stallQ;
    if (onGround) {
      upper = Math.min(upper, a.groundPitchLimitDeg * DEG_TO_RAD);
      lead = 5 * DEG_TO_RAD;
      if (!rotating) {
        this.thetaRef = this.theta;
        this.pitchIntegral -= this.pitchIntegral * (dt / (0.5 + dt));
      }
    } else if (authority > 0.5) {
      // Tail-strike protection: close to the surface with the gear down the attitude is kept to
      // what the tail clears. That is the rotation attitude with the wheels on the ground, plus
      // the angle the wheel height opens up over the lever arm to the tail (80 % of it used).
      if (this.hasGround && s.gearPos > 0.5) {
        const wheelHeight = this.lowestPointHeight();
        if (wheelHeight < this.tailArmM) upper = Math.min(upper, a.groundPitchLimitDeg * DEG_TO_RAD + (0.8 * wheelHeight) / this.tailArmM);
      }
      const alphaLimit = this.alphaStall - a.alphaMarginDeg * DEG_TO_RAD;
      // Flying on the angle-of-attack limit is a constant-alpha phugoid, which is barely damped:
      // give some of the limit back while the flight path points up, so the speed stays up.
      const climbAngle = this.theta - this.alpha;
      const room = alphaLimit - this.alpha - 0.3 * Math.max(0, this.alphaRate) - 0.3 * Math.max(0, climbAngle);
      upper = Math.min(upper, this.theta + room);
    }
    // Ease into the attitude limits instead of running into them at the full rate.
    if (qCmd > 0) qCmd = Math.min(qCmd, Math.max(0, 1.5 * (upper - (onGround && this.theta > this.thetaRef ? this.theta : this.thetaRef))));
    else if (qCmd < 0) qCmd = Math.max(qCmd, Math.min(0, 1.5 * (lower - this.thetaRef)));
    this.thetaRef += qCmd * dt;
    this.thetaRef = clamp(this.thetaRef, this.theta - lead, this.theta + lead);
    if (this.thetaRef < lower) {
      this.thetaRef = lower;
      if (qCmd < 0) qCmd = 0;
    }
    if (this.thetaRef > upper) {
      this.thetaRef = upper;
      if (qCmd > 0) qCmd = 0;
    }

    const pitchPower = (tailQ * this.wingArea * this.chord * aero.pitchElevator) / this.iyy;
    const wn = a.pitchOmega;
    const kTheta = Math.min(((onGround ? 2.5 : 1) * wn * wn) / Math.max(pitchPower, 1e-6), 12);
    // With the nose wheel off the ground the aircraft pivots on its main wheels and the growing
    // wing lift unloads them, which is destabilising in pitch: the rate loop is stiffer there.
    const kQ = onGround ? Math.min((5 * wn) / Math.max(pitchPower, 1e-6), 12) : Math.min((1.8 * wn) / Math.max(pitchPower, 1e-6), 6);
    const error = this.thetaRef - this.theta;
    // Feed-forward: the elevator a steady pull-up at qCmd (and the extra load factor of a banked
    // turn) needs against the aircraft's own pitch stiffness and damping, so that the
    // attitude follows the command without waiting for the integral.
    let feedForward = 0;
    if (!onGround && authority > 0.5 && this.qbar > 1) {
      const cosBank = cosPhi > 0.5 ? cosPhi : 0.5;
      const turnRate = (G0 / vRef) * sinPhi * (sinPhi / cosBank);
      const loadIncrement = (vRef * qCmd) / G0 + (1 / cosBank - 1);
      const alphaIncrement = (loadIncrement * s.massKg * G0) / (qS * this.clSlope);
      const rateHat = ((qCmd + turnRate) * this.chord) / (2 * vRef);
      feedForward = -(aero.pitchAlpha * alphaIncrement + aero.pitchQ * rateHat) / ((aero.pitchElevator * tailQ) / this.qbar);
      feedForward = clamp(feedForward, -0.6, 0.6);
    }
    const proportional = feedForward + kTheta * error + kQ * (qCmd - thetaDot);
    // On the ground the integral must not keep winding up once the nose is already coming up
    // faster than commanded (the rotation then needs less elevator, not more): it is bled off.
    const overRotating = onGround && error > 0 && thetaDot > qCmd;
    if (overRotating) {
      if (this.pitchIntegral > 0) this.pitchIntegral -= this.pitchIntegral * (dt / (0.3 + dt));
    } else if (!onGround || rotating) {
      // Integral action finds the elevator that holds the attitude; frozen while saturated.
      const next = this.pitchIntegral + (onGround ? 2.5 : 0.8) * wn * kTheta * error * dt;
      const total = proportional + next;
      if ((total < 1 && total > -1) || Math.abs(next) < Math.abs(this.pitchIntegral)) this.pitchIntegral = clamp(next, -1, 1);
    }
    this.elevatorCmd = clamp(proportional + this.pitchIntegral, -1, 1);

    // Auto-trim: the trim slowly takes over the held elevator (in flight only).
    if (!onGround) {
      const trimStep = clamp(0.5 * this.elevatorCmd, -1, 1) * this.params.systems.trimRate * dt;
      const before = s.pitchTrim;
      s.pitchTrim = clamp(s.pitchTrim + trimStep, -1, 1);
      // Hand the same moment back from the integrator so the transfer is bumpless.
      this.pitchIntegral = clamp(
        this.pitchIntegral - ((s.pitchTrim - before) * aero.pitchTrim) / aero.pitchElevator,
        -1,
        1,
      );
    }

    // ---- roll -----------------------------------------------------------------------------------
    const bankLimit = (onGround ? 5 : a.bankLimitDeg) * DEG_TO_RAD;
    const bankTarget = clamp(input.roll, -1, 1) * bankLimit;
    this.phiRef = approach(this.phiRef, bankTarget, a.bankRateDegS * DEG_TO_RAD * dt);
    // Never let the reference run away from the aircraft (after an upset, or a mode switch).
    this.phiRef = clamp(this.phiRef, -bankLimit, bankLimit);
    const rollPower = (qS * this.span * aero.rollAileron) / this.ixx;
    const rollDamping = (0.25 * this.atmo.densityKgM3 * v * this.wingArea * this.span * this.span * aero.rollP) / this.ixx;
    const bankError = wrapPi(this.phiRef - this.phi);
    const pCmd = clamp(a.rollOmega * bankError, -1.2, 1.2);
    const rollGain = 1 / Math.max(rollPower, 1e-6);
    const aileron = (-rollDamping * pCmd + 2.5 * a.rollOmega * (pCmd - p)) * rollGain;
    if (onGround) {
      this.rollIntegral = 0;
    } else {
      // Automatic aileron trim: slowly takes out a steady rolling moment (propeller torque).
      const staticGain = (2.5 * a.rollOmega - rollDamping) * a.rollOmega * rollGain;
      // (only once the commanded bank has stopped moving, so it does not wind up in a roll-in).
      const next = this.rollIntegral + (staticGain / 2.5) * bankError * dt;
      const settled = this.phiRef === bankTarget && Math.abs(bankError) < 0.1;
      if (settled && (Math.abs(aileron + next) < 1 || Math.abs(next) < Math.abs(this.rollIntegral))) {
        this.rollIntegral = clamp(next, -0.4, 0.4);
      }
    }
    this.aileronCmd = clamp(aileron + this.rollIntegral, -1, 1) * authority;

    // ---- yaw ------------------------------------------------------------------------------------
    const pedal = clamp(input.yaw, -1, 1);
    const yawPower = (tailQ * this.wingArea * this.span * aero.yawRudder) / this.izz;
    if (onGround) {
      const groundSpeed = Math.hypot(this.vN, this.vE);
      const wy = 0.7;
      const kPsi = Math.min((wy * wy) / Math.max(yawPower, 1e-6), 4);
      const kR = Math.min((1.4 * wy) / Math.max(yawPower, 1e-6), 3);
      if (Math.abs(pedal) > 0.02 || groundSpeed < 1) {
        this.psiRef = this.psi;
        this.yawIntegral = 0;
        this.rudderCmd = clamp(pedal - 0.3 * kR * r, -1, 1);
      } else {
        // Heading hold on the runway; the integral takes out a steady yawing moment (propeller slipstream).
        const headingError = wrapPi(this.psiRef - this.psi);
        this.yawIntegral = clamp(this.yawIntegral + 0.5 * kPsi * headingError * dt, -0.4, 0.4);
        this.rudderCmd = clamp(clamp(kPsi * headingError, -0.6, 0.6) + this.yawIntegral - kR * r, -1, 1);
      }
    } else {
      this.psiRef = this.psi;
      const betaRef = -pedal * a.sideslipDeg * DEG_TO_RAD;
      const rCoordinated = (G0 * sinPhi * Math.cos(this.theta)) / vRef;
      const kBeta = aero.yawBeta / aero.yawRudder;
      const kR = ((0.25 / aero.yawRudder) * this.span) / (2 * vRef);
      // Automatic rudder trim: keeps the sideslip at the commanded value in the long run.
      this.yawIntegral = clamp(this.yawIntegral + (kBeta / 3) * (this.beta - betaRef) * dt * authority, -0.4, 0.4);
      this.rudderCmd = clamp(kBeta * (this.beta - betaRef) + this.yawIntegral - kR * (r - rCoordinated), -1, 1) * authority;
    }
  }

  private updateSurfaces(dt: number): void {
    const s = this.state;
    const sys = this.params.systems;
    s.elevator = approach(s.elevator, this.elevatorCmd, sys.elevatorRate * dt);
    s.aileron = approach(s.aileron, this.aileronCmd, sys.aileronRate * dt);
    s.rudder = approach(s.rudder, this.rudderCmd, sys.rudderRate * dt);
  }

  /** Steady power fraction of a piston engine for a lever position at the current density / speed. */
  private pistonPowerTarget(throttle: number): number {
    const e = this.piston as PistonEngineParams;
    const sigma = this.atmo.densityKgM3 / RHO0;
    let available = e.criticalDensityRatio === null ? (sigma - 0.117) / 0.883 : Math.min(1, sigma / e.criticalDensityRatio);
    if (e.fixedPitch) {
      const fwd = this.ua > 0 ? this.ua : 0;
      available *= Math.min(1, e.fixedPitch.staticRpmFraction + ((1 - e.fixedPitch.staticRpmFraction) * fwd) / e.fixedPitch.fullRpmSpeedMs);
    }
    if (available < e.idlePower) available = e.idlePower;
    return e.idlePower + (available - e.idlePower) * throttle;
  }

  private updateEngine(dt: number): void {
    const s = this.state;
    if (this.fan) {
      const e = this.fan;
      const target = s.throttle;
      if (target > this.spool) {
        // Slow at low thrust, quicker once the core is up to speed; first-order near the target.
        const rate = Math.min(e.spoolBase + e.spoolGain * this.spool, (target - this.spool) / 0.4 + 0.02);
        this.spool = Math.min(target, this.spool + rate * dt);
      } else {
        const rate = Math.min(e.spoolDown, (this.spool - target) / 0.4 + 0.02);
        this.spool = Math.max(target, this.spool - rate * dt);
      }
      s.enginePower = e.idleThrust + (1 - e.idleThrust) * this.spool;
    } else if (this.piston) {
      const target = this.pistonPowerTarget(s.throttle);
      s.enginePower += (target - s.enginePower) * (dt / (this.piston.responseS + dt));
    } else if (this.jet !== null) {
      this.jet.update(dt, s.throttle);
      s.enginePower = this.jetPowerFraction();
    }
  }

  private currentEngineRpm(): number {
    const s = this.state;
    if (this.fan) return this.fan.n1Max * Math.sqrt(Math.max(0, s.enginePower));
    if (this.jet !== null) return this.jet.rpmPercent();
    const e = this.piston as PistonEngineParams;
    if (e.fixedPitch) {
      // A fixed-pitch propeller absorbs power roughly with the cube of its speed.
      const fwd = this.ua > 0 ? this.ua : 0;
      const fullFraction = Math.min(1, e.fixedPitch.staticRpmFraction + ((1 - e.fixedPitch.staticRpmFraction) * fwd) / e.fixedPitch.fullRpmSpeedMs);
      const sigma = this.atmo.densityKgM3 / RHO0;
      const fullPower = Math.max(e.idlePower, fullFraction * (e.criticalDensityRatio === null ? (sigma - 0.117) / 0.883 : 1));
      const rpm = e.ratedRpm * fullFraction * Math.cbrt(clamp(s.enginePower / fullPower, 0, 1));
      return rpm > e.idleRpm ? rpm : e.idleRpm;
    }
    // Constant-speed propeller: governed between 80 % and 100 % of rated RPM, less near idle.
    const load = clamp((s.enginePower - e.idlePower) / (1 - e.idlePower), 0, 1);
    const governed = e.ratedRpm * (0.8 + 0.2 * load);
    const rpm = e.idleRpm + (governed - e.idleRpm) * Math.min(1, 4 * load);
    return rpm;
  }

  /**
   * Fighters: speedbrake drag coefficient at full travel. The F/A-18E has no speedbrake panel: its
   * speedbrake function deflects control surfaces, "more as speed decreases" (Flight International
   * 2000), modelled as a drag that grows as dynamic pressure falls.
   */
  private speedbrakeDrag(): number {
    const sb = (this.fighter as FighterParams).speedbrake;
    const cd = this.params.aero.spoilerDrag;
    if (sb.qbarFade === null) return cd;
    return cd * clamp(sb.qbarFade.atZeroQ - this.qbar / sb.qbarFade.refPa, sb.qbarFade.min, sb.qbarFade.max);
  }

  // =============================================================================================
  // Forces and moments
  // =============================================================================================

  /**
   * Total non-gravitational force (body axes, N) and moment about the CG (N m).
   * @param dt step used to advance the tyre deflection states; 0 evaluates without ground contact dynamics.
   */
  private forcesAndMoments(dt: number): void {
    const s = this.state;
    const aero = this.params.aero;
    const S = this.wingArea;
    const b = this.span;
    const c = this.chord;
    const rho = this.atmo.densityKgM3;
    const v = this.airspeed;
    const qbar = this.qbar;
    const p = s.omega[0];
    const q = s.omega[1];
    const r = s.omega[2];
    const alpha = this.alpha;
    const sinAlpha = Math.sin(alpha);
    const cosAlpha = Math.cos(alpha);
    const sinBeta = this.sinBeta;
    const cosBeta = Math.sqrt(1 - sinBeta * sinBeta);
    // +1 in normal forward flight, -1 when sliding backwards: fin and controls work in forward flow.
    const axial = Math.sqrt(this.ua * this.ua + this.wa * this.wa);
    const forward = axial > 1e-6 ? this.ua / axial : 1;
    const forwardPos = forward > 0 ? forward : 0;

    // ---- propulsion -----------------------------------------------------------------------------
    let thrust = 0;
    let propTorque = 0;
    let propYaw = 0;
    let wash = 0;
    const fwdSpeed = this.ua > 0 ? this.ua : 0;
    if (this.fan) {
      const e = this.fan;
      const sigma = rho / RHO0;
      const altitude =
        sigma >= TROPOPAUSE_DENSITY_RATIO
          ? Math.pow(sigma, e.altitudeExponent)
          : Math.pow(TROPOPAUSE_DENSITY_RATIO, e.altitudeExponent) * (sigma / TROPOPAUSE_DENSITY_RATIO);
      const m = fwdSpeed / this.atmo.speedOfSoundMs;
      const mc = m < 1.2 ? m : 1.2;
      const maxFraction = Math.max(0.02, altitude * (1 - e.lapseM1 * mc + e.lapseM2 * mc * mc));
      const idleFraction = altitude * Math.max(-0.03, e.idleThrust - e.idleRamPerMach * mc);
      thrust = this.engineCount * this.staticThrustN * (idleFraction + (maxFraction - idleFraction) * this.spool);
    } else if (this.piston) {
      const e = this.piston;
      const sigma = rho / RHO0;
      const power = s.enginePower * this.ratedPowerW;
      const staticPower = this.ratedPowerW * (e.fixedPitch ? e.fixedPitch.staticRpmFraction : 1);
      const ratio = power / staticPower;
      const staticThrust = e.staticThrustN * Math.cbrt(ratio * ratio * sigma);
      const usable = e.propEfficiency * power;
      const cornerSpeed = staticThrust > 1e-6 ? usable / staticThrust : 0;
      const n = e.thrustBlend;
      const blended = Math.pow(Math.pow(fwdSpeed, n) + Math.pow(cornerSpeed, n), 1 / n);
      const perEngine = blended > 1e-6 ? usable / blended : 0;
      const load = clamp((s.enginePower - e.idlePower) / (1 - e.idlePower), 0, 1);
      const windmill = e.windmillDrag * 0.5 * rho * fwdSpeed * fwdSpeed * this.propDiscArea * (1 - load) * (1 - load);
      thrust = this.engineCount * (perEngine - windmill);
      const powered = this.engineCount * perEngine;
      // Slipstream: extra dynamic pressure at the tail (momentum theory, T / disc area).
      if (e.tailWash > 0) wash = (e.tailWash * powered) / (this.engineCount * this.propDiscArea);
      if (e.rotation !== 0) {
        const rpm = this.currentEngineRpm();
        propTorque = (-e.rotation * this.engineCount * power) / ((rpm * TWO_PI) / 60);
        const slipstream = powered / (powered + qbar * this.propDiscArea * this.engineCount + 1e-6);
        propYaw = -e.rotation * powered * this.propDiameter * (e.pFactor * sinAlpha * forwardPos + e.swirl * slipstream);
      }
    } else if (this.jet !== null) {
      thrust = this.jet.thrustAt(this.jet.levels(this.mach, this.atmo, this.thrustLevels));
    }
    this.thrust = thrust;
    const tailQ = qbar + wash;
    this.tailDynamicPressure = tailQ;

    // ---- lift: two wing halves ------------------------------------------------------------------
    const vSafe = v > 5 ? v : 5;
    const armM = this.panelArm * b;
    const dAlpha = clamp((p * armM) / vSafe + this.gustRoll, -0.35, 0.35);
    const bias = aero.stallAsymmetryDeg * DEG_TO_RAD;
    const clRight = this.liftAt(alpha + dAlpha);
    const sepRight = this.lastSeparation;
    const devRight = this.lastDeviation;
    const clLeft = this.liftAt(alpha - dAlpha + bias);
    const sepLeft = this.lastSeparation;
    const devLeft = this.lastDeviation;
    let clWing = 0.5 * (clLeft + clRight);
    const separation = 0.5 * (sepLeft + sepRight);

    if (s.spoilerPos > 0 && clWing > 0) clWing *= 1 - aero.spoilerLiftLoss * s.spoilerPos;

    // Ground effect: less induced drag and a little more lift within about a span of the surface.
    let inducedFactor = 1;
    if (this.hasGround) {
      const hb = Math.max(this.groundHeightCg / this.normLen, 0) / b;
      const x = 16 * hb;
      inducedFactor = (x * x) / (1 + x * x);
      // Never below a tenth: the wing is always some way above the wheels.
      if (inducedFactor < 0.1) inducedFactor = 0.1;
      clWing *= 1 + aero.groundEffectLift * (1 - inducedFactor);
    }

    const tailDeflection = s.elevator + (s.pitchTrim * aero.pitchTrim) / aero.pitchElevator;
    const qHat = (q * c) / (2 * vSafe);
    const cl = clWing + (aero.liftElevator * tailDeflection * forwardPos * tailQ) / (qbar > 1 ? qbar : 1) + aero.liftPitchRate * qHat;

    // ---- drag -----------------------------------------------------------------------------------
    // (Fighters: zero-lift drag, induced-drag factor and speedbrake drag from the Mach tables.)
    const fighter = this.fighter;
    const drag0 = fighter !== null ? this.fCd0 : aero.drag0;
    const spoilerDrag = fighter !== null ? this.speedbrakeDrag() : aero.spoilerDrag;
    const inducedK = fighter !== null ? this.fInducedK : this.inducedK;
    let cd =
      drag0 +
      this.flapDrag +
      aero.gearDrag * s.gearPos +
      spoilerDrag * s.spoilerPos +
      inducedK * inducedFactor * cl * cl +
      separation * aero.flatPlateDrag * sinAlpha * sinAlpha;
    if (aero.wave) {
      const mdd = aero.wave.mdd0 - aero.wave.mddPerCl * Math.abs(cl);
      const over = Math.min(this.mach - (mdd - 0.108), 0.45);
      if (over > 0) {
        const o2 = over * over;
        cd += 20 * o2 * o2;
        const beyond = Math.min(this.mach - mdd, 0.3);
        if (beyond > 0) cd += aero.wave.steep * beyond * beyond;
      }
    }
    this.liftCoefficient = cl;
    this.dragCoefficient = cd;

    // ---- side force -----------------------------------------------------------------------------
    const rudder = s.rudder + this.yawTrim;
    const aileron = s.aileron + this.rollTrim;
    const cy = aero.sideBeta * sinBeta - aero.sideCrossflow * sinBeta * Math.abs(sinBeta) + aero.sideRudder * rudder * forwardPos;

    const qS = qbar * S;
    const lift = qS * cl;
    const drag = qS * cd;
    let fx = -drag * cosAlpha * cosBeta + lift * sinAlpha + thrust;
    let fy = qS * cy - drag * sinBeta;
    let fz = -drag * sinAlpha * cosBeta - lift * cosAlpha;

    // ---- moments --------------------------------------------------------------------------------
    const qSb = qS * b;
    const qSc = qS * c;
    const tailS = tailQ * S;
    const dampB = 0.25 * rho * v * S * b * b;
    const dampC = 0.25 * rho * v * S * c * c;
    // A stalled wing half loses its lift-curve slope: asymmetric lift rolls, asymmetric drag yaws.
    const stallRoll = (STALL_ROLL_FRACTION * (devLeft - devRight) * this.panelArm) / 2;
    const stallYaw = ((sepRight - sepLeft) * aero.flatPlateDrag * sinAlpha * sinAlpha * this.panelArm) / 2;
    const aileronPower = 1 - 0.6 * separation;
    // (Fighters: pitch stiffness and control power vary with Mach; the stabilator is its own trim.)
    const rollAileron = fighter !== null ? aero.rollAileron * this.fRollPower : aero.rollAileron;
    const pitchAlpha = fighter !== null ? this.fCmAlpha : aero.pitchAlpha;
    const pitchElevator = fighter !== null ? aero.pitchElevator * this.fPitchPower : aero.pitchElevator;
    const pitchTrim = fighter !== null ? aero.pitchTrim * this.fPitchPower : aero.pitchTrim;
    let mx =
      qSb * (aero.rollBeta * sinBeta * forward + rollAileron * aileron * aileronPower * forwardPos + stallRoll) +
      tailS * b * aero.rollRudder * rudder * forwardPos +
      dampB * (aero.rollP * p + aero.rollR * r) +
      propTorque;
    let my =
      qSc * (aero.pitch0 + pitchAlpha * sinAlpha + this.pitchFlap + aero.pitchStall * separation + aero.pitchSpoiler * s.spoilerPos) +
      tailS * c * (pitchElevator * s.elevator + pitchTrim * s.pitchTrim) * forwardPos +
      dampC * aero.pitchQ * q +
      thrust * this.thrustArmZ;
    let mz =
      qSb * (aero.yawBeta * sinBeta * forward + aero.yawAileron * aileron * forwardPos + stallYaw) +
      tailS * b * aero.yawRudder * rudder * forwardPos +
      dampB * (aero.yawR * r + aero.yawP * p) +
      propYaw;

    if (fighter !== null) {
      // Brake parachute: drag along the relative wind.
      if (this.chute === 'deployed' && v > 1) {
        const chuteDrag = qbar * (fighter.dragChute as { cdAreaM2: number }).cdAreaM2;
        fx -= (chuteDrag * this.ua) / v;
        fy -= (chuteDrag * this.va) / v;
        fz -= (chuteDrag * this.wa) / v;
      }
      // Moment per unit of each control, for the flight-control laws' dynamic inversion.
      this.pitchCtrlMoment = tailS * c * pitchElevator * forwardPos;
      this.rollAilMoment = qSb * rollAileron * aileronPower * forwardPos;
      this.rollRudMoment = tailS * b * aero.rollRudder * forwardPos;
      this.yawAilMoment = qSb * aero.yawAileron * forwardPos;
      this.yawRudMoment = tailS * b * aero.yawRudder * forwardPos;
    }

    // Normal load factor from the aerodynamic and thrust forces (gear loads are added below).
    const weight = s.massKg * G0;
    const aeroNz = -fz / weight;

    // ---- landing gear and hull ------------------------------------------------------------------
    let wheels = 0;
    if (this.hasGround && dt > 0) {
      const bn = this.rBn;
      const nN = this.normN;
      const nE = this.normE;
      const nD = this.normD;
      const len = this.normLen;
      const hCg = this.groundHeightCg;
      const sN = this.slopeN;
      const sE = this.slopeE;
      // Surface normal in body axes.
      const nbx = bn[0] * nN + bn[3] * nE + bn[6] * nD;
      const nby = bn[1] * nN + bn[4] * nE + bn[7] * nD;
      const nbz = bn[2] * nN + bn[5] * nE + bn[8] * nD;
      const gearDown = s.gearPos > 0.98;
      const gp = this.params.gear;

      // Hull points: any of them through the surface is a crash.
      for (let i = 0; i < this.hullCount; i++) {
        const hx = this.hullX[i];
        const hy = this.hullY[i];
        const hz = this.hullZ[i];
        const dn = bn[0] * hx + bn[1] * hy + bn[2] * hz;
        const de = bn[3] * hx + bn[4] * hy + bn[5] * hz;
        const dd = bn[6] * hx + bn[7] * hy + bn[8] * hz;
        if (hCg - dd - sN * dn - sE * de < 0) {
          const closing = -(this.vN * nN + this.vE * nE + this.vD * nD);
          this.wreck(this.wheelsOnGroundPrev > 0 || closing < 6 ? 'structure' : 'terrain');
          return;
        }
      }

      if (gearDown) {
        // Nose-wheel steering angle: full authority when taxiing, fading out with speed.
        const groundSpeed = Math.hypot(this.vN, this.vE);
        let steerMax: number;
        if (groundSpeed <= gp.steerFadeStartMs) steerMax = gp.steerLowDeg;
        else if (groundSpeed < gp.steerFadeEndMs) {
          const t = (groundSpeed - gp.steerFadeStartMs) / (gp.steerFadeEndMs - gp.steerFadeStartMs);
          const sm = t * t * (3 - 2 * t);
          steerMax = gp.steerLowDeg + (gp.steerHighDeg - gp.steerLowDeg) * sm;
        } else {
          const k = gp.steerFadeEndMs / groundSpeed;
          steerMax = gp.steerHighDeg * k * k;
        }
        const steer = clamp(s.rudder, -1, 1) * steerMax * DEG_TO_RAD;
        const cosSteer = Math.cos(steer);
        const sinSteer = Math.sin(steer);

        // Wheel heading: body x projected onto the surface; right = forward x normal.
        let fN = bn[0];
        let fE = bn[3];
        let fD = bn[6];
        const fDotN = fN * nN + fE * nE + fD * nD;
        fN -= fDotN * nN;
        fE -= fDotN * nE;
        fD -= fDotN * nD;
        const fLen = Math.sqrt(fN * fN + fE * fE + fD * fD);
        const hasHeading = fLen > 0.05;
        if (hasHeading) {
          fN /= fLen;
          fE /= fLen;
          fD /= fLen;
        }
        const rN = fE * nD - fD * nE;
        const rE = fD * nN - fN * nD;
        const rD = fN * nE - fE * nN;

        for (let i = 0; i < this.gearCount; i++) {
          const gx = this.gearX[i];
          const gy = this.gearY[i];
          const gz = this.gearZ[i];
          const dn = bn[0] * gx + bn[1] * gy + bn[2] * gz;
          const de = bn[3] * gx + bn[4] * gy + bn[5] * gz;
          const dd = bn[6] * gx + bn[7] * gy + bn[8] * gz;
          const compression = -(hCg - dd - sN * dn - sE * de) / len;
          if (compression <= 0) {
            this.gearContact[i] = 0;
            this.tyreLong[i] = 0;
            this.tyreLat[i] = 0;
            continue;
          }
          // Contact point: the extended wheel position moved back up the surface normal.
          const cx = gx + compression * nbx;
          const cyb = gy + compression * nby;
          const cz = gz + compression * nbz;
          // Velocity of that point over the ground, NED.
          const wx = q * cz - r * cyb;
          const wy = r * cx - p * cz;
          const wz = p * cyb - q * cx;
          const pN = this.vN + bn[0] * wx + bn[1] * wy + bn[2] * wz;
          const pE = this.vE + bn[3] * wx + bn[4] * wy + bn[5] * wz;
          const pD = this.vD + bn[6] * wx + bn[7] * wy + bn[8] * wz;
          const vNormal = pN * nN + pE * nE + pD * nD;
          if (this.gearContact[i] === 0) {
            this.gearContact[i] = 1;
            if (-vNormal > gp.maxSinkMs) {
              this.wreck('hard-landing');
              return;
            }
          }
          // Oleo-like damping: soft in compression, stiff in rebound (so the aircraft does not bounce).
          const damping = vNormal > 0 ? REBOUND_DAMPING_FACTOR * this.gearDamper[i] : this.gearDamper[i];
          let normal = this.gearSpring[i] * compression - damping * vNormal;
          if (normal < 0) normal = 0;
          wheels++;

          // Tangential velocity in the wheel's own axes.
          let lN = fN;
          let lE = fE;
          let lD = fD;
          let sN_ = rN;
          let sE_ = rE;
          let sD_ = rD;
          if (this.gearSteerable[i] === 1 && steer !== 0) {
            lN = fN * cosSteer + rN * sinSteer;
            lE = fE * cosSteer + rE * sinSteer;
            lD = fD * cosSteer + rD * sinSteer;
            sN_ = -fN * sinSteer + rN * cosSteer;
            sE_ = -fE * sinSteer + rE * cosSteer;
            sD_ = -fD * sinSteer + rD * cosSteer;
          }
          const vLong = pN * lN + pE * lE + pD * lD;
          const vLat = pN * sN_ + pE * sE_ + pD * sD_;
          const absLong = vLong < 0 ? -vLong : vLong;

          // Lateral: stretched-string tyre. The carcass deflection relaxes over a rolling
          // distance tyreRelaxM (exact exponential, stable at any speed) and is a pure spring at rest.
          const kT = this.tyreSpring[i];
          const cT = this.tyreDamper[i];
          const roll = (absLong * dt) / this.tyreRelaxM[i];
          let zLat = this.tyreLat[i];
          if (roll < 1e-6) zLat += vLat * dt;
          else {
            const steady = (this.tyreRelaxM[i] * vLat) / absLong;
            zLat = steady + (zLat - steady) * Math.exp(-roll);
          }
          let fLat = -kT * zLat - (cT * vLat) / (1 + absLong / 2);

          // Longitudinal: rolling resistance plus brakes, with true static friction.
          let zLong = this.tyreLong[i] + vLong * dt;
          const capacity = normal * (gp.rollingFriction + (this.gearBraked[i] === 1 ? s.brake * gp.brakeFriction : 0));
          let fLong = -kT * zLong - cT * vLong;
          if (fLong > capacity) {
            fLong = capacity;
            zLong = -fLong / kT;
          } else if (fLong < -capacity) {
            fLong = -capacity;
            zLong = -fLong / kT;
          }

          // Friction circle.
          const grip = normal * gp.tyreFriction;
          const total = Math.sqrt(fLong * fLong + fLat * fLat);
          if (total > grip) {
            const k = total > 1e-9 ? grip / total : 0;
            fLong *= k;
            fLat *= k;
            zLat = -fLat / kT;
            zLong = -fLong / kT;
          }
          if (!hasHeading) {
            fLong = 0;
            fLat = 0;
            zLong = 0;
            zLat = 0;
          }
          this.tyreLong[i] = zLong;
          this.tyreLat[i] = zLat;

          // Sum in NED, then into body axes at the contact point.
          const wN = normal * nN + fLong * lN + fLat * sN_;
          const wE = normal * nE + fLong * lE + fLat * sE_;
          const wD = normal * nD + fLong * lD + fLat * sD_;
          const bx = bn[0] * wN + bn[3] * wE + bn[6] * wD;
          const by = bn[1] * wN + bn[4] * wE + bn[7] * wD;
          const bz = bn[2] * wN + bn[5] * wE + bn[8] * wD;
          fx += bx;
          fy += by;
          fz += bz;
          mx += cyb * bz - cz * by;
          my += cz * bx - cx * bz;
          mz += cx * by - cyb * bx;
        }
      } else {
        this.gearContact.fill(0);
      }
      this.wheelsOnGroundPrev = this.wheelsOnGround;
      this.wheelsOnGround = wheels;
    } else if (dt > 0) {
      this.gearContact.fill(0);
      this.wheelsOnGroundPrev = this.wheelsOnGround;
      this.wheelsOnGround = 0;
    }

    this.fx = fx;
    this.fy = fy;
    this.fz = fz;
    this.mx = mx;
    this.my = my;
    this.mz = mz;
    // Reported load factor includes the gear (1 g standing still); the structural check uses it
    // only in flight, where it equals the aerodynamic load factor.
    this.gLoad = wheels > 0 ? -fz / weight : aeroNz;
  }
}
