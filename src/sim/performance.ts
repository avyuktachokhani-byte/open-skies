/**
 * Steady-state helpers built on the flight model's trim solver: where to spawn an airborne
 * aircraft, and what a trimmed level-flight condition looks like.
 */

import { geoidUndulation } from '@/lib/geo/geoid';
import { ISA_SEA_LEVEL_DENSITY, casFromTas, isaAtmosphere, tasFromCas } from './atmosphere';
import { RigidBodyFlightModel, type TrimResult } from './flightModel';
import type { FlightModelParams } from './modelParams';
import type { AircraftSpec, Environment } from './types';

const KT = 1852 / 3600;
const FT = 0.3048;

/** Clean 1-g stall speed (CAS, m/s) at a mass, scaled from the published stall speed at MTOW. */
export function cleanStallCasMs(spec: AircraftSpec, massKg: number = spec.defaultMassKg): number {
  return spec.published.stallCleanKt * KT * Math.sqrt(massKg / spec.published.mtowKg);
}

/** The type's normal cruise speed at a height, before asking whether the engines can hold it there. */
function nominalCruiseTasMs(spec: AircraftSpec, alt: number): number {
  const pub = spec.published;
  // Indicated airspeed of the published cruise point.
  const cruiseCas = casFromTas(pub.cruiseKtas * KT, pub.cruiseAltFt * FT);
  let cas = Math.min(cruiseCas, 0.8 * pub.maxSpeedKt * KT);
  if (pub.engine.kind === 'turbofan' && alt < 10000 * FT) cas = Math.min(cas, 250 * KT);
  cas = Math.max(cas, 1.4 * cleanStallCasMs(spec));
  let tas = tasFromCas(cas, alt);
  if (pub.cruiseMach !== undefined) {
    const machLimited = pub.cruiseMach * isaAtmosphere(alt).speedOfSoundMs;
    if (tas > machLimited) tas = machLimited;
  }
  return tas;
}

const CALM: Environment = { windNED: [0, 0, 0], turbulence: 0, ground: null, isaDeltaK: 0 };

/** One scratch model per type for the trim solves below (they do not touch any live aircraft). */
const scratchModels = new Map<string, RigidBodyFlightModel>();

function scratchModel(spec: AircraftSpec): RigidBodyFlightModel {
  let model = scratchModels.get(spec.id);
  if (!model || model.spec !== spec) {
    model = new RigidBodyFlightModel(spec);
    scratchModels.set(spec.id, model);
  }
  return model;
}

/** Lever position of an afterburning type's MIL detent (the afterburner lies above it); null for the others. */
export function throttleDetent(spec: AircraftSpec): number | null {
  const engine = (spec.model as FlightModelParams).engine;
  return engine.kind === 'afterburning-turbofan' ? engine.leverDetent : null;
}

/**
 * A comfortable true airspeed (m/s) for an airborne spawn at a height above mean sea level:
 * the type's normal cruise indicated airspeed, never above 80 % of Vne / Vmo, never above the
 * cruise Mach number, at most 250 kt below 10 000 ft for the jets (the usual speed limit), and
 * never below 1.4 times the clean stall speed (1.25 times where the Mach limit bites) at the
 * default mass.
 *
 * Where the engines cannot hold that speed in level flight (high up, towards the ceiling) the
 * speed is reduced in 4 % steps to the fastest one they can hold with a little thrust in hand;
 * above the ceiling, where nothing can be held, it is the speed of least sink.
 */
export function cruiseSafeSpeedMs(spec: AircraftSpec, altMslM: number): number {
  const alt = Number.isFinite(altMslM) ? Math.min(Math.max(altMslM, -500), 19000) : 0;
  if ((spec.model as FlightModelParams).fighter !== undefined) return fighterCruiseSafeSpeedMs(spec, alt);
  // Keep the stall margin where the Mach limit would bite into it (very high spawns).
  const density = isaAtmosphere(alt).densityKgM3;
  const stallTas = cleanStallCasMs(spec) * Math.sqrt(ISA_SEA_LEVEL_DENSITY / density);
  const floor = 1.25 * stallTas;
  const nominal = Math.max(nominalCruiseTasMs(spec, alt), floor);

  const model = scratchModel(spec);
  const request = { tasMs: nominal, altEllipsoidM: alt + geoidUndulation(0, 0), flapIndex: 0, gearDown: !spec.geometry.gearRetractable };
  let leastSinkTas = nominal;
  let leastSink = -Infinity;
  for (let tas = nominal; tas >= floor; tas *= 0.96) {
    request.tasMs = tas;
    const level = model.solveTrim({ ...request, pathAngleRad: 0 }, CALM);
    if (level.converged && level.throttle <= 0.95) return tas;
    const fullPower = model.solveTrim({ ...request, throttle: 1 }, CALM);
    if (Number.isFinite(fullPower.climbRateMs) && fullPower.climbRateMs > leastSink) {
      leastSink = fullPower.climbRateMs;
      leastSinkTas = tas;
    }
  }
  return leastSinkTas;
}

/** 350 KCAS: a comfortable manoeuvring speed for all five fighters (DESIGN CHOICE, not a published figure). */
const FIGHTER_SPAWN_KCAS = 350;
/** Spawns stay subsonic (no transonic trim change on arrival). */
const FIGHTER_SPAWN_MACH = 0.85;
/** Near the ceiling a fighter's best level speed is transonic: the spawn may go up to this Mach there. */
const FIGHTER_SPAWN_MACH_HIGH = 0.95;

/**
 * Fighters (design.md 10): 350 KCAS (at most 80 % of the airspeed limit), at most Mach 0.85,
 * at least 1.4 times the clean 1-g minimum speed. Where dry thrust cannot hold that in level flight
 * the speed is reduced in 4 % steps until it can with the lever below the MIL detent (a spawned
 * jet does not need the afterburner to hold its speed); failing that, the fastest speed the
 * afterburner can hold, up to Mach 0.95 (close to the ceiling the drag bucket is near Mach 0.9);
 * above the ceiling, the speed of least sink at full afterburner.
 */
function fighterCruiseSafeSpeedMs(spec: AircraftSpec, alt: number): number {
  const air = isaAtmosphere(alt);
  const cas = Math.min(FIGHTER_SPAWN_KCAS * KT, 0.8 * spec.published.maxSpeedKt * KT);
  const tas = Math.min(tasFromCas(cas, alt), FIGHTER_SPAWN_MACH * air.speedOfSoundMs);
  const floor = 1.4 * cleanStallCasMs(spec) * Math.sqrt(ISA_SEA_LEVEL_DENSITY / air.densityKgM3);
  const nominal = Math.max(tas, floor);
  const params = spec.model as FlightModelParams;
  const detent = params.engine.kind === 'afterburning-turbofan' ? params.engine.leverDetent : 1;

  const model = scratchModel(spec);
  const request = { tasMs: nominal, altEllipsoidM: alt + geoidUndulation(0, 0), flapIndex: 0, gearDown: false };
  for (const leverLimit of [0.95 * detent, 1]) {
    for (let v = nominal; v >= floor; v *= 0.96) {
      request.tasMs = v;
      const level = model.solveTrim({ ...request, pathAngleRad: 0 }, CALM);
      if (level.converged && level.throttle <= leverLimit) return v;
    }
  }
  for (let mach = nominal / air.speedOfSoundMs + 0.01; mach <= FIGHTER_SPAWN_MACH_HIGH + 1e-9; mach += 0.01) {
    request.tasMs = mach * air.speedOfSoundMs;
    const level = model.solveTrim({ ...request, pathAngleRad: 0 }, CALM);
    if (level.converged && level.throttle <= 1) return request.tasMs;
  }
  let leastSinkTas = nominal;
  let leastSink = -Infinity;
  for (let v = nominal; v >= floor; v *= 0.96) {
    request.tasMs = v;
    const fullPower = model.solveTrim({ ...request, throttle: 1 }, CALM);
    if (Number.isFinite(fullPower.climbRateMs) && fullPower.climbRateMs > leastSink) {
      leastSink = fullPower.climbRateMs;
      leastSinkTas = v;
    }
  }
  return leastSinkTas;
}

export interface LevelTrimOptions {
  /** Mass, kg (default: the type's default mass). */
  massKg?: number;
  flapIndex?: number;
  gearDown?: boolean;
  latDeg?: number;
  lonDeg?: number;
  /** ISA temperature deviation, K. */
  isaDeltaK?: number;
}

/**
 * Solve steady level flight for a type at a true airspeed (m/s) and a height above mean sea
 * level (m): angle of attack, pitch trim, lever position, engine output and the lift / drag
 * coefficients. `converged` is false when no such condition exists (too slow, or not enough thrust).
 */
export function levelTrim(spec: AircraftSpec, tasMs: number, altMslM: number, options: LevelTrimOptions = {}): TrimResult {
  const latDeg = options.latDeg ?? 0;
  const lonDeg = options.lonDeg ?? 0;
  const model = new RigidBodyFlightModel(spec, { massKg: options.massKg });
  const env: Environment = options.isaDeltaK ? { ...CALM, isaDeltaK: options.isaDeltaK } : CALM;
  return model.solveTrim(
    {
      tasMs,
      altEllipsoidM: altMslM + geoidUndulation(latDeg, lonDeg),
      latDeg,
      lonDeg,
      flapIndex: options.flapIndex ?? 0,
      gearDown: options.gearDown ?? !spec.geometry.gearRetractable,
      pathAngleRad: 0,
    },
    env,
  );
}

