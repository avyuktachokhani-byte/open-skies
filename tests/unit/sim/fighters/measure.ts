/**
 * Measurement helpers for the fighter figures (design.md 11.1). Steady-state numbers come from
 * the model's own trim solver (`RigidBodyFlightModel.solveTrim`, the one performance.ts uses);
 * manoeuvres (g and AoA limits, roll rate, take-off) are flown in the time domain through the
 * public interface only.
 */

import { geodesicInverse } from '@/lib/geo/geodesic';
import {
  AIRCRAFT,
  RigidBodyFlightModel,
  casFromMach,
  isaAtmosphere,
  machFromCas,
  type AircraftId,
  type FlightModelParams,
  type HandlingMode,
  type TrimResult,
} from '@/sim';
import { DT, FT, KT, controls, env, groundPlane } from '../helpers';
import { CALM, GEOID } from '../measure';

const FPM = FT / 60;

/** Trim at a Mach number and pressure altitude (ft), clean, with the lever fixed or level flight. */
export function trimAt(model: RigidBodyFlightModel, mach: number, altFt: number, options: { throttle?: number; flapIndex?: number; gearDown?: boolean; pathAngleRad?: number } = {}): TrimResult {
  const air = isaAtmosphere(altFt * FT);
  return model.solveTrim(
    {
      tasMs: mach * air.speedOfSoundMs,
      altEllipsoidM: altFt * FT + GEOID,
      flapIndex: options.flapIndex ?? 0,
      gearDown: options.gearDown ?? false,
      ...(options.throttle === undefined ? {} : { throttle: options.throttle }),
      ...(options.pathAngleRad === undefined ? {} : { pathAngleRad: options.pathAngleRad }),
    },
    CALM,
  );
}

export function modelAt(id: AircraftId, massKg?: number): RigidBodyFlightModel {
  return new RigidBodyFlightModel(AIRCRAFT[id], { massKg: massKg ?? AIRCRAFT[id].defaultMassKg });
}

/** Lever position of the MIL detent. */
export function detentOf(id: AircraftId): number {
  const engine = (AIRCRAFT[id].model as FlightModelParams).engine;
  if (engine.kind !== 'afterburning-turbofan') throw new Error(`${id} has no afterburner`);
  return engine.leverDetent;
}

/** Steady climb at a lever is not negative (trim solver). */
function holdsLevel(model: RigidBodyFlightModel, mach: number, altFt: number, lever: number): boolean {
  const r = trimAt(model, mach, altFt, { throttle: lever });
  return r.converged && r.climbRateMs >= 0;
}

/**
 * Highest level Mach at a lever position: scan down from M3.0 in 0.01 steps to the first Mach that
 * climbs (searching from above skips the subsonic root below the drag hump), then bisect.
 */
export function highestLevelMach(id: AircraftId, altFt: number, lever: number, massKg?: number): number {
  const model = modelAt(id, massKg);
  let m = 3.0;
  while (m > 0.3 && !holdsLevel(model, m, altFt, lever)) m -= 0.01;
  let lo = m;
  let hi = m + 0.01;
  for (let i = 0; i < 12; i++) {
    const mid = (lo + hi) / 2;
    if (holdsLevel(model, mid, altFt, lever)) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** Highest level Mach at full lever (maximum afterburner). */
export function maxLevelMach(id: AircraftId, altFt: number, massKg?: number): number {
  return highestLevelMach(id, altFt, 1, massKg);
}

/**
 * Level Mach at a lever reached by accelerating from `fromMach` (JETS-DRY: the dry, or supercruise,
 * speed with the lever at the MIL detent, from Mach 0.8): scan up from `fromMach` in 0.01 steps while
 * the steady climb at the lever is not negative, then bisect. NaN if the lever cannot hold `fromMach`.
 */
export function levelMachFromBelow(id: AircraftId, altFt: number, lever: number, fromMach = 0.8, massKg?: number): number {
  const model = modelAt(id, massKg);
  if (!holdsLevel(model, fromMach, altFt, lever)) return Number.NaN;
  let m = fromMach;
  while (m < 3 && holdsLevel(model, m + 0.01, altFt, lever)) m += 0.01;
  let lo = m;
  let hi = m + 0.01;
  for (let i = 0; i < 12; i++) {
    const mid = (lo + hi) / 2;
    if (holdsLevel(model, mid, altFt, lever)) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** Maximum level true airspeed at sea level, kt. */
export function maxLevelSpeedSlKt(id: AircraftId, massKg?: number): number {
  return (maxLevelMach(id, 0, massKg) * isaAtmosphere(0).speedOfSoundMs) / KT;
}

/** Best steady rate of climb (ft/min) at a lever position over Mach 0.3..machMax in `machStep` steps, and its Mach. */
export function bestClimb(id: AircraftId, altFt: number, lever: number, machMax: number, massKg?: number, machStep = 0.02): { fpm: number; mach: number } {
  const model = modelAt(id, massKg);
  let best = Number.NEGATIVE_INFINITY;
  let bestMach = 0;
  for (let m = 0.3; m <= machMax + 1e-9; m += machStep) {
    const r = trimAt(model, m, altFt, { throttle: lever });
    if (r.converged && r.climbRateMs > best) {
      best = r.climbRateMs;
      bestMach = m;
    }
  }
  return { fpm: best / FPM, mach: bestMach };
}

/** Highest altitude (ft) at which the best climb reaches `rocFpm` (bisection to about 10 ft). */
export function ceilingFt(id: AircraftId, rocFpm: number, lever: number, machMax: number, massKg?: number): number {
  let lo = 0;
  let hi = 80000;
  for (let i = 0; i < 13; i++) {
    const mid = (lo + hi) / 2;
    if (bestClimb(id, mid, lever, machMax, massKg).fpm >= rocFpm) lo = mid;
    else hi = mid;
  }
  return lo;
}

/**
 * Calibrated airspeed (kt) at which a 3-degree approach, gear down, in the given flap detent,
 * trims at `aoaDeg` (bisection on the speed).
 */
export function approachCasKt(id: AircraftId, massKg: number, aoaDeg: number, flapIndex: number, altFt = 0): number {
  const model = modelAt(id, massKg);
  const air = isaAtmosphere(altFt * FT);
  const alphaAt = (casKt: number) => {
    const mach = machFromCas(casKt * KT, air.pressurePa);
    const r = trimAt(model, mach, altFt, { flapIndex, gearDown: true, pathAngleRad: (-3 * Math.PI) / 180 });
    return r.converged ? (r.alphaRad * 180) / Math.PI : Number.NaN;
  };
  let lo = 80;
  let hi = 260;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    // Faster -> lower angle of attack.
    if (alphaAt(mid) > aoaDeg) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** A model trimmed in level flight at a calibrated airspeed (kt) and pressure altitude (ft). */
function trimmedAt(id: AircraftId, kcas: number, altFt: number, massKg?: number) {
  const model = modelAt(id, massKg);
  const air = isaAtmosphere(altFt * FT);
  const mach = machFromCas(kcas * KT, air.pressurePa);
  const levers = model.reset({ latDeg: 0, lonDeg: 0, altM: altFt * FT + GEOID, headingDeg: 0, speedMs: mach * air.speedOfSoundMs, onGround: false }, CALM);
  const input = controls({ throttle: levers.throttle, gearDown: false });
  return { model, input, t: model.telemetry(CALM) };
}

/** Realistic, trimmed at a Mach number, full lever, stick to `stick` for `seconds`: extreme load factors and AoA. */
export function gLimitPull(id: AircraftId, mach: number, altFt: number, stick: number, seconds = 5, massKg?: number) {
  const air = isaAtmosphere(altFt * FT);
  const kcas = casFromMach(mach, air.pressurePa) / KT;
  const { model, input, t } = trimmedAt(id, kcas, altFt, massKg);
  input.throttle = 1;
  input.pitch = stick;
  let maxG = Number.NEGATIVE_INFINITY;
  let minG = Number.POSITIVE_INFINITY;
  let maxAlpha = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < seconds / DT; i++) {
    model.step(DT, input, CALM, 'realistic');
    model.telemetry(CALM, t);
    maxG = Math.max(maxG, t.gLoad);
    minG = Math.min(minG, t.gLoad);
    maxAlpha = Math.max(maxAlpha, t.alphaDeg);
  }
  return { maxG, minG, maxAlpha, crashed: model.state.crashed };
}

/**
 * AoA limit (design.md 11.1, adapted): Realistic, 250 KCAS at 15 000 ft, idle, full aft stick.
 * The aircraft pulls up into the vertical and runs out of speed; the angle of attack is read
 * while it still flies (IAS above `minKias`, before the tail slide that ends a vertical climb at
 * idle). Returns the peak and the value held over the last two seconds of that window.
 */
export function aoaLimitPull(id: AircraftId, minKias = 60) {
  const { model, input, t } = trimmedAt(id, 250, 15000);
  input.throttle = 0;
  input.pitch = 1;
  let peak = Number.NEGATIVE_INFINITY;
  const recent: number[] = [];
  let windowS = 0;
  for (let i = 0; i < 40 / DT; i++) {
    model.step(DT, input, CALM, 'realistic');
    model.telemetry(CALM, t);
    if (t.iasMs < minKias * KT) break;
    windowS = i * DT;
    peak = Math.max(peak, t.alphaDeg);
    recent.push(t.alphaDeg);
    if (recent.length > 2 / DT) recent.shift();
  }
  return { peak, held: recent.reduce((a, b) => a + b, 0) / recent.length, windowS, crashed: model.state.crashed };
}

/** Realistic, wings level at a calibrated airspeed, full right stick: peak stability-axis roll rate (deg/s) in 3 s and time to 360 deg. */
export function maxRollRate(id: AircraftId, kcas: number, altFt: number) {
  const { model, input, t } = trimmedAt(id, kcas, altFt);
  input.roll = 1;
  let peak = 0;
  let rolled = 0;
  let time360 = Number.NaN;
  for (let i = 0; i < 4 / DT; i++) {
    model.step(DT, input, CALM, 'realistic');
    const [p, , r] = model.state.omega;
    model.telemetry(CALM, t);
    const a = (t.alphaDeg * Math.PI) / 180;
    const pStab = p * Math.cos(a) + r * Math.sin(a);
    if (i * DT <= 3) peak = Math.max(peak, (pStab * 180) / Math.PI);
    rolled += (pStab * DT * 180) / Math.PI;
    if (Number.isNaN(time360) && rolled >= 360) time360 = (i + 1) * DT;
  }
  return { peakDegS: peak, time360S: time360, crashed: model.state.crashed };
}

export const FIGHTER_RUNWAY = { latDeg: 10, lonDeg: -30, heightM: 0, headingDeg: 90 };

/**
 * Take-off: ground spawn at sea level ISA, brakes set, lever to `lever`, 3 s, brakes off,
 * rotate at `rotateKcas` towards 10 deg pitch (stick back, released progressively near the
 * attitude and damped with the pitch rate), until the wheels leave the ground. `headwindKt` blows down the runway.
 */
export function flyFighterTakeoff(id: AircraftId, options: { massKg?: number; flapIndex?: number; lever: number; rotateKcas: number; headwindKt?: number; mode?: HandlingMode }) {
  const spec = AIRCRAFT[id];
  const wind = options.headwindKt ?? 0;
  const ground = env(groundPlane(FIGHTER_RUNWAY.latDeg, FIGHTER_RUNWAY.lonDeg, FIGHTER_RUNWAY.heightM), [0, -wind * KT, 0]);
  const model = modelAt(id, options.massKg ?? spec.defaultMassKg);
  model.reset({ latDeg: FIGHTER_RUNWAY.latDeg, lonDeg: FIGHTER_RUNWAY.lonDeg, altM: FIGHTER_RUNWAY.heightM, headingDeg: FIGHTER_RUNWAY.headingDeg, speedMs: 0, onGround: true }, ground);
  const input = controls({ throttle: options.lever, brake: 1, flapIndex: options.flapIndex ?? 0, gearDown: true });
  const mode = options.mode ?? 'realistic';
  const t = model.telemetry(ground);
  for (let i = 0; i < 3 / DT; i++) model.step(DT, input, ground, mode);
  model.telemetry(ground, t);
  const startLat = t.latDeg;
  const startLon = t.lonDeg;
  input.brake = 0;
  let time = 0;
  let liftoffKcas = Number.NaN;
  let rotating = false;
  while (time < 90) {
    model.step(DT, input, ground, mode);
    time += DT;
    model.telemetry(ground, t);
    if (t.iasMs >= options.rotateKcas * KT) rotating = true;
    // Rotate: full back stick, eased off approaching 10 degrees and checked against the pitch rate
    // so that a quick rotation does not overshoot into a tail strike (realistic: direct mode on wheels).
    const pitchRateDegS = (model.state.omega[1] * 180) / Math.PI;
    input.pitch = rotating ? Math.max(-0.5, Math.min(1, (10 - t.pitchDeg) / 4 - 0.1 * pitchRateDegS)) : 0;
    if (!t.onGround && rotating) {
      liftoffKcas = t.iasMs / KT;
      break;
    }
  }
  const roll = geodesicInverse(startLat, startLon, t.latDeg, t.lonDeg).distanceM;
  return { groundRollM: roll, liftoffTimeS: time, liftoffKcas, crashed: model.state.crashed };
}

/**
 * Level acceleration: Realistic, trimmed at `fromKcas` and `altFt`, lever to full afterburner,
 * altitude held by a vertical-speed test pilot; seconds until the Mach number reaches `toMach`
 * (NaN if it does not within `limitS`).
 */
export function levelAccelTimeS(id: AircraftId, altFt: number, fromKcas: number, toMach: number, limitS = 120): number {
  const { model, input, t } = trimmedAt(id, fromKcas, altFt);
  input.throttle = 1;
  const targetM = altFt * FT;
  let integral = 0;
  for (let i = 0; i < limitS / DT; i++) {
    model.telemetry(CALM, t);
    if (t.mach >= toMach) return i * DT;
    const vsError = Math.max(-10, Math.min(10, 0.1 * (targetM - t.altMslM))) - t.verticalSpeedMs;
    integral += vsError * DT;
    input.pitch = Math.max(-1, Math.min(1, 0.02 * vsError + 0.002 * integral));
    input.roll = Math.max(-1, Math.min(1, -0.02 * t.rollDeg));
    model.step(DT, input, CALM, 'realistic');
  }
  return Number.NaN;
}

/**
 * Time-domain level speed at a lever (JETS-DRY): Realistic, trimmed level at `fromMach`, the lever
 * set, a vertical-speed altitude hold and wings level (as `levelAccelTimeS`), flown until the Mach
 * changes by less than 0.0005 in 30 s. Returns that Mach, the time it took and the largest height
 * error; NaN Mach if it has not settled within `limitS`.
 */
export function settledLevelMach(id: AircraftId, altFt: number, lever: number, fromMach: number, limitS = 1500): { mach: number; timeS: number; maxAltErrFt: number } {
  const air = isaAtmosphere(altFt * FT);
  const { model, input, t } = trimmedAt(id, casFromMach(fromMach, air.pressurePa) / KT, altFt);
  input.throttle = lever;
  const targetM = altFt * FT;
  const perSecond = Math.round(1 / DT);
  const history: number[] = [];
  let integral = 0;
  let maxAltErrFt = 0;
  for (let i = 0; i < limitS * perSecond; i++) {
    model.telemetry(CALM, t);
    maxAltErrFt = Math.max(maxAltErrFt, Math.abs(t.altMslM - targetM) / FT);
    if (i % perSecond === 0) {
      history.push(t.mach);
      const n = history.length;
      if (n > 30 && Math.abs(history[n - 1] - history[n - 31]) < 0.0005) return { mach: t.mach, timeS: n - 1, maxAltErrFt };
    }
    const vsError = Math.max(-10, Math.min(10, 0.1 * (targetM - t.altMslM))) - t.verticalSpeedMs;
    integral += vsError * DT;
    input.pitch = Math.max(-1, Math.min(1, 0.02 * vsError + 0.002 * integral));
    input.roll = Math.max(-1, Math.min(1, -0.02 * t.rollDeg));
    model.step(DT, input, CALM, 'realistic');
  }
  return { mach: Number.NaN, timeS: limitS, maxAltErrFt };
}

/**
 * Minimum time (s) to climb and accelerate from one energy height to another at full lever, by
 * Rutowski's energy method (Rutowski, "Energy approach to the general aircraft performance problem",
 * J. Aeronautical Sciences 21, 1954): at each energy height h + V^2/2g the aircraft is where the
 * specific excess power Ps = (T_max - D) V / W is largest (D: the drag of level 1-g flight, from the
 * trim solver), and the time is the integral of dE / Ps. This is the ideal schedule's time, a lower
 * bound for a flown climb.
 */
export function energyClimbTimeS(id: AircraftId, from: { altFt: number; tasMs: number }, to: { altFt: number; mach: number }, massKg?: number): number {
  const model = modelAt(id, massKg);
  const g = 9.80665;
  const weightN = (massKg ?? AIRCRAFT[id].defaultMassKg) * g;
  const energy = (hM: number, vMs: number) => hM + (vMs * vMs) / (2 * g);
  const e0 = energy(from.altFt * FT, from.tasMs);
  const e1 = energy(to.altFt * FT, to.mach * isaAtmosphere(to.altFt * FT).speedOfSoundMs);
  const stepE = 100;
  let time = 0;
  for (let e = e0; e < e1; e += stepE) {
    const eMid = Math.min(e + stepE / 2, e1);
    let best = 0;
    for (let h = 0; h < eMid; h += 250) {
      const v = Math.sqrt(2 * g * (eMid - h));
      const air = isaAtmosphere(h);
      const mach = v / air.speedOfSoundMs;
      if (mach > 2.2 || v < 60) continue;
      // Ps = (T_max - D) V / W with the drag of level 1-g flight (the level trim's thrust).
      const level = trimAt(model, mach, h / FT, { pathAngleRad: 0 });
      if (!level.converged) continue;
      const ps = ((trimAt(model, mach, h / FT, { throttle: 1 }).thrustN - level.thrustN) * v) / weightN;
      if (ps > best) best = ps;
    }
    if (!(best > 0)) return Number.NaN;
    time += Math.min(stepE, e1 - e) / best;
  }
  return time;
}
