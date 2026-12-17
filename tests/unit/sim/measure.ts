/**
 * Measurements for the performance acceptance tests. Each function FLIES the simulation
 * (fixed 1/120 s steps through the public step() API) and returns what a flight-test
 * engineer would read off the instruments; the tests compare the results with the published
 * figures. Kept apart from the assertions so the same measurements can be tabulated.
 */

import { AIRCRAFT, cleanStallCasMs, isaAtmosphere, tasFromCas, type AircraftId, type HandlingMode } from '@/sim';
import { geodesicDistance } from '@/lib/geo/geodesic';
import { geoidUndulation } from '@/lib/geo/geoid';
import {
  DEG,
  DT,
  FPM,
  FT,
  KT,
  altitudeHoldStick,
  clamp,
  controls,
  env,
  fly,
  groundPlane,
  headingDelta,
  isJet,
  keepWingsLevel,
  modelOf,
} from './helpers';

export const CALM = env();
/** Geoid height at the test location (0 N, 0 E), so that test altitudes are above mean sea level. */
export const GEOID = geoidUndulation(0, 0);

export interface StallResult {
  /** FAR 25.103-style 1-g stall speed: CAS at the peak of n / V^2, divided by sqrt(n). KCAS. */
  vs1gKt: number;
  /** CAS at which state.stalled first became true, KCAS. */
  flagKt: number;
  /** CAS at which the stall warning first fired, KCAS. */
  warningKt: number;
  /** Lowest normal load factor within 6 s after the break. */
  minG: number;
  /** Pitch attitude lost within 6 s after the break, degrees. */
  pitchDropDeg: number;
  /** Highest sink rate within 6 s after the break, m/s. */
  sinkMs: number;
  crashed: string | null;
}

/**
 * Power-off stall, REALISTIC mode, about 300 m above sea level in ISA (speeds are calibrated
 * airspeeds, so the height does not matter): from a trimmed idle glide at 1.3 Vs the pilot
 * raises the nose to lose 1 kt every second (the certification entry rate) until the wing
 * lets go, keeps pulling for 3 more seconds, then freezes the stick.
 */
export function flyStall(id: AircraftId, config: 'clean' | 'landing'): StallResult {
  const spec = AIRCRAFT[id];
  const pub = spec.published;
  const massKg = config === 'clean' ? pub.mtowKg : pub.stallLandingMassKg;
  const publishedKt = config === 'clean' ? pub.stallCleanKt : pub.stallLandingKt;
  const flapIndex = config === 'clean' ? 0 : spec.flaps.length - 1;
  const gearDown = config === 'landing';
  const model = modelOf(id, massKg);
  const startAlt = 300 + GEOID;
  const trim = model.resetTrimmed(
    { tasMs: tasFromCas(1.3 * publishedKt * KT, 300), altEllipsoidM: startAlt, flapIndex, gearDown, throttle: 0 },
    CALM,
  );
  const input = controls({ flapIndex, gearDown, throttle: 0 });
  const jet = isJet(id);
  const pitchGain = jet ? 6 : 3;
  const rateGain = jet ? 3 : 1.2;

  let startCas = 0;
  let speedIntegral = 0;
  let peak = 0;
  const result: StallResult = { vs1gKt: 0, flagKt: 0, warningKt: 0, minG: Infinity, pitchDropDeg: 0, sinkMs: 0, crashed: null };
  let breakTime = -1;
  let breakPitch = 0;
  fly(model, 120, input, CALM, 'realistic', (t, time) => {
    if (time === 0) startCas = t.iasMs;
    if (breakTime < 0 || time < breakTime + 3) {
      const error = t.iasMs - (startCas - KT * time);
      speedIntegral += error * DT;
      const pitchTarget = trim.pitchRad + 0.02 * error + 0.004 * speedIntegral;
      input.pitch = clamp(pitchGain * (pitchTarget - t.pitchDeg * DEG) - rateGain * model.state.omega[1], -1, 1);
    }
    keepWingsLevel(model, t, input);
    if (breakTime < 0) {
      const liftParameter = t.gLoad / (t.iasMs * t.iasMs);
      if (liftParameter > peak) {
        peak = liftParameter;
        result.vs1gKt = t.iasMs / Math.sqrt(t.gLoad) / KT;
      }
      if (result.warningKt === 0 && t.stallWarning) result.warningKt = t.iasMs / KT;
      if (t.stalled) {
        breakTime = time;
        breakPitch = t.pitchDeg;
        result.flagKt = t.iasMs / KT;
      }
    } else {
      result.minG = Math.min(result.minG, t.gLoad);
      result.pitchDropDeg = Math.max(result.pitchDropDeg, breakPitch - t.pitchDeg);
      result.sinkMs = Math.max(result.sinkMs, -t.verticalSpeedMs);
      if (time > breakTime + 6) return false;
    }
    return true;
  });
  result.crashed = model.state.crashed;
  return result;
}

export interface ClimbSetup {
  massKg: number;
  altMslM: number;
  tasMs: number;
  flapIndex?: number;
}

/** Fly a full-throttle climb hands-off from its trim point for 25 s; mean rate of climb over the last 20 s, m/s. */
export function flyClimb(id: AircraftId, setup: ClimbSetup): { rocMs: number; tasDrift: number; crashed: string | null } {
  const model = modelOf(id, setup.massKg);
  const flapIndex = setup.flapIndex ?? 0;
  model.resetTrimmed({ tasMs: setup.tasMs, altEllipsoidM: setup.altMslM + GEOID, flapIndex, gearDown: false, throttle: 1 }, CALM);
  const input = controls({ throttle: 1, flapIndex, gearDown: false });
  let altAt5 = 0;
  let tas0 = 0;
  const end = fly(model, 25, input, CALM, 'assisted', (t, time) => {
    if (time === 0) tas0 = t.tasMs;
    if (Math.abs(time - 5) < DT / 2) altAt5 = t.altMslM;
  });
  return { rocMs: (end.altMslM - altAt5) / 20, tasDrift: end.tasMs / tas0 - 1, crashed: model.state.crashed };
}

/** Speed for the best rate of climb at an altitude, found by scanning trimmed full-throttle climbs. */
export function bestClimbTas(id: AircraftId, massKg: number, altMslM: number): number {
  const model = modelOf(id, massKg);
  const stall = tasFromCas(AIRCRAFT[id].published.stallCleanKt * KT, altMslM);
  let best = -Infinity;
  let bestTas = 0;
  for (let k = 1.08; k <= 2.4; k += 0.02) {
    const r = model.solveTrim({ tasMs: k * stall, altEllipsoidM: altMslM + GEOID, gearDown: false, throttle: 1 }, CALM);
    if (Math.abs(r.pitchTrim) <= 1 && r.climbRateMs > best) {
      best = r.climbRateMs;
      bestTas = k * stall;
    }
  }
  return bestTas;
}

/** Bisect for the altitude (ft) at which `rocAt` falls to `limitFpm`. */
export function ceilingFt(rocAt: (altMslM: number) => number, limitFpm: number, loFt: number, hiFt: number): number {
  let lo = loFt;
  let hi = hiFt;
  for (let i = 0; i < 12; i++) {
    const mid = (lo + hi) / 2;
    if (rocAt(mid * FT) > limitFpm * FPM) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}


export interface CruiseResult {
  /** Stabilised true airspeed, knots. */
  tasKt: number;
  mach: number;
  /** Engine output at the end, 0..1 of rated. */
  enginePower: number;
  /** Height error at the end, m. */
  altErrorM: number;
  /** Change of TAS over the last minute, knots. */
  lastMinuteDriftKt: number;
  /** Change of Mach over the last minute. */
  lastMinuteDriftMach: number;
  overspeed: boolean;
  crashed: string | null;
}

function flyLevel(id: AircraftId, massKg: number | undefined, altMslM: number, startTasMs: number, lever: number, seconds: number): CruiseResult {
  const model = modelOf(id, massKg);
  model.reset({ latDeg: 0, lonDeg: 0, altM: altMslM + GEOID, headingDeg: 90, speedMs: startTasMs, onGround: false }, CALM);
  const input = controls({ throttle: lever, gearDown: false });
  let tasBefore = 0;
  let machBefore = 0;
  const end = fly(model, seconds, input, CALM, 'assisted', (t, time) => {
    input.pitch = altitudeHoldStick(t, altMslM);
    if (Math.abs(time - (seconds - 60)) < DT / 2) {
      tasBefore = t.tasMs;
      machBefore = t.mach;
    }
  });
  return {
    tasKt: end.tasMs / KT,
    mach: end.mach,
    enginePower: end.enginePower,
    altErrorM: end.altMslM - altMslM,
    lastMinuteDriftKt: (end.tasMs - tasBefore) / KT,
    lastMinuteDriftMach: end.mach - machBefore,
    overspeed: end.overspeed,
    crashed: model.state.crashed,
  };
}

/**
 * Piston cruise at MTOW at the published altitude: the lever is set for the published power
 * fraction (wide open if the engine cannot make it there), the aircraft starts 15 % slow and
 * flies level for five minutes.
 */
export function flyPistonCruise(id: AircraftId): CruiseResult {
  const pub = AIRCRAFT[id].published;
  const altMsl = pub.cruiseAltFt * FT;
  const target = pub.cruisePowerFraction as number;
  const model = modelOf(id, pub.mtowKg);
  // Lever position for the published power: read the engine output at trial lever positions.
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    const trial = model.resetTrimmed({ tasMs: pub.cruiseKtas * KT, altEllipsoidM: altMsl + GEOID, throttle: mid }, CALM);
    if (trial.enginePower < target) lo = mid;
    else hi = mid;
  }
  return flyLevel(id, pub.mtowKg, altMsl, 0.85 * pub.cruiseKtas * KT, hi, 300);
}

/** Jet at the default mass, at the published cruise altitude, full thrust, level for ten minutes from the cruise Mach. */
export function flyJetMaxLevelMach(id: AircraftId): CruiseResult {
  const pub = AIRCRAFT[id].published;
  const altMsl = pub.cruiseAltFt * FT;
  return flyLevel(id, undefined, altMsl, (pub.cruiseMach as number) * isaAtmosphere(altMsl).speedOfSoundMs, 1, 600);
}

// =================================================================================================
// Take-off and landing
// =================================================================================================

/** Runway used by the ground tests: 10 N 30 W, 100 m above the ellipsoid, heading 090. */
export const RUNWAY = { latDeg: 10, lonDeg: -30, heightM: 100, headingDeg: 90 };

/** Flap detent used for take-off, by placard label. */
export const TAKEOFF_FLAP_LABEL: Partial<Record<AircraftId, string>> = { c172s: '10°', da62: 'T/O', a320neo: '1+F', b789: '5', a359: '1+F' };

export function takeoffFlapIndex(id: AircraftId): number {
  return AIRCRAFT[id].flaps.findIndex((f) => f.label === TAKEOFF_FLAP_LABEL[id]);
}

export interface TakeoffResult {
  /** 1-g stall speed of the take-off configuration at MTOW (from telemetry), KCAS. */
  stallKt: number;
  rotateKt: number;
  liftoffKt: number;
  /** Brake release to the wheels leaving the ground, m. */
  groundRollM: number;
  /** Brake release to 35 ft above the runway (the airliner field-length screen height), m. */
  distanceTo35ftM: number;
  /** Brake release to 50 ft above the runway (the light-aircraft obstacle height), m. */
  distanceTo50ftM: number;
  /** Largest heading deviation and sideways displacement from the centreline during the ground roll. */
  groundHeadingErrorDeg: number;
  centrelineDeviationM: number;
  /** Brake release to lift-off, s. */
  liftoffTimeS: number;
  maxPitchDeg: number;
  /** Largest heading deviation from the runway heading, degrees. */
  maxHeadingErrorDeg: number;
  maxBankDeg: number;
  /** Height above the runway and rate of climb when the run ended (150 m or 150 s), m and m/s. */
  endAglM: number;
  endClimbMs: number;
  endIasKt: number;
  crashed: string | null;
}

/**
 * Take-off at MTOW, sea-level ISA, calm: line up, set take-off flap, release the brakes with
 * full power, rotate at 1.08 Vs, lift off, hold the initial climb attitude (10 degrees for
 * the light aircraft, 13 for the jets) to 150 m.
 * In assisted mode the pilot only uses the stick; in realistic mode he also keeps the wings
 * level with aileron, the nose on the runway heading with rudder, and rotates smoothly to a
 * target attitude as a human does (snatching the stick back at 1.08 Vs drags the tail).
 */
export function flyTakeoff(id: AircraftId, mode: HandlingMode): TakeoffResult {
  const spec = AIRCRAFT[id];
  const jet = isJet(id);
  const ground = env(groundPlane(RUNWAY.latDeg, RUNWAY.lonDeg, RUNWAY.heightM));
  const model = modelOf(id, spec.published.mtowKg);
  const levers = model.reset(
    { latDeg: RUNWAY.latDeg, lonDeg: RUNWAY.lonDeg, altM: RUNWAY.heightM, headingDeg: RUNWAY.headingDeg, speedMs: 0, onGround: true },
    ground,
  );
  const input = controls({ throttle: levers.throttle, brake: 1, flapIndex: takeoffFlapIndex(id) });
  // Flaps travel to the take-off detent while holding on the brakes.
  const held = fly(model, jet ? 30 : 10, input, ground, mode);
  const stall = held.stallSpeedMs;
  const rotate = 1.08 * stall;
  const startLat = held.latDeg;
  const startLon = held.lonDeg;
  input.brake = 0;
  input.throttle = 1;
  const r: TakeoffResult = {
    stallKt: stall / KT,
    rotateKt: rotate / KT,
    liftoffKt: 0,
    groundRollM: 0,
    distanceTo35ftM: 0,
    distanceTo50ftM: 0,
    groundHeadingErrorDeg: 0,
    centrelineDeviationM: 0,
    liftoffTimeS: 0,
    maxPitchDeg: 0,
    maxHeadingErrorDeg: 0,
    maxBankDeg: 0,
    endAglM: 0,
    endClimbMs: 0,
    endIasKt: 0,
    crashed: null,
  };
  const t0Pitch = held.pitchDeg;
  // The A320 has the tail clearance for 9 degrees on the runway; the long-bodied types and the light aircraft are held to 7.5.
  const rotationAttitude = id === 'a320neo' ? 9 : 7.5;
  const climbAttitude = jet ? 13 : 10;
  let rotateTime = -1;
  const end = fly(model, 150, input, ground, mode, (t, time) => {
    const agl = t.aglM ?? 0;
    const headingError = headingDelta(t.headingDeg, RUNWAY.headingDeg);
    if (r.liftoffKt === 0 && !t.onGround && agl > 0.3) {
      r.liftoffKt = t.iasMs / KT;
      r.liftoffTimeS = time;
      r.groundRollM = geodesicDistance(startLat, startLon, t.latDeg, t.lonDeg);
    }
    if (r.distanceTo35ftM === 0 && agl >= 35 * FT) r.distanceTo35ftM = geodesicDistance(startLat, startLon, t.latDeg, t.lonDeg);
    if (r.distanceTo50ftM === 0 && agl >= 50 * FT) r.distanceTo50ftM = geodesicDistance(startLat, startLon, t.latDeg, t.lonDeg);
    if (r.liftoffKt === 0) {
      r.groundHeadingErrorDeg = Math.max(r.groundHeadingErrorDeg, Math.abs(headingError));
      // The runway points east, so the sideways displacement is the change of latitude.
      r.centrelineDeviationM = Math.max(r.centrelineDeviationM, Math.abs(t.latDeg - startLat) * DEG * 6.36e6);
    }
    if (mode === 'assisted') {
      if (r.liftoffKt === 0) input.pitch = t.iasMs > rotate ? 1 : 0;
      else input.pitch = clamp(0.15 * (climbAttitude - t.pitchDeg), 0, 0.6);
    } else {
      // Rotate at 3 degrees per second to an attitude clear of a tail strike, then to the climb attitude.
      if (rotateTime < 0 && t.iasMs > rotate) rotateTime = time;
      if (rotateTime >= 0) {
        const target = r.liftoffKt === 0 ? Math.min(rotationAttitude, t0Pitch + 3 * (time - rotateTime)) : climbAttitude;
        input.pitch = clamp(0.15 * (target - t.pitchDeg) - 1.5 * model.state.omega[1] + 0.1, -1, 1);
      }
      input.roll = clamp(-3 * t.rollDeg * DEG - model.state.omega[0], -1, 1);
      input.yaw = clamp(-3 * headingError * DEG - 2 * model.state.omega[2], -1, 1);
    }
    r.maxPitchDeg = Math.max(r.maxPitchDeg, t.pitchDeg);
    r.maxHeadingErrorDeg = Math.max(r.maxHeadingErrorDeg, Math.abs(headingError));
    r.maxBankDeg = Math.max(r.maxBankDeg, Math.abs(t.rollDeg));
    return agl < 150;
  });
  r.endAglM = end.aglM ?? 0;
  r.endClimbMs = end.verticalSpeedMs;
  r.endIasKt = end.iasMs / KT;
  r.crashed = model.state.crashed;
  return r;
}

export type LandingVariant = 'flared' | 'unflared' | 'steep' | 'gear-up';

export interface LandingResult {
  approachKt: number;
  /** Sink rate at the first wheel contact, m/s (positive down). */
  touchdownSinkMs: number;
  touchdownKt: number;
  touchdownPitchDeg: number;
  /** Peak load factor from touchdown on. */
  maxG: number;
  /** Number of separate ground contacts (1 = no bounce). */
  contacts: number;
  /** First contact to standstill. 0 when the aircraft never stopped. */
  stopTimeS: number;
  stopDistanceM: number;
  /** Distance moved and speed during the 30 s after stopping, brakes held. */
  creepM: number;
  restSpeedMs: number;
  maxHeadingErrorDeg: number;
  crashed: string | null;
}

/**
 * Approach and landing at the published landing reference mass, landing flap, assisted mode:
 * a trimmed approach at 1.3 Vs0 from 60 m above the runway, then
 *  - 'flared': 3 degree path, power off and flare near the ground, full brakes and spoilers;
 *  - 'unflared': 3 degree path flown into the runway with no flare at all;
 *  - 'steep': 9 degree path flown into the runway;
 *  - 'gear-up': like 'flared' with the gear retracted.
 */
export function flyLanding(id: AircraftId, variant: LandingVariant): LandingResult {
  const spec = AIRCRAFT[id];
  const pub = spec.published;
  const jet = isJet(id);
  const ground = env(groundPlane(RUNWAY.latDeg, RUNWAY.lonDeg, RUNWAY.heightM));
  const model = modelOf(id, pub.stallLandingMassKg);
  const flapIndex = spec.flaps.length - 1;
  const gearDown = variant !== 'gear-up';
  const approach = 1.3 * pub.stallLandingKt * KT;
  const trim = model.resetTrimmed(
    {
      tasMs: approach,
      altEllipsoidM: RUNWAY.heightM + 62,
      latDeg: RUNWAY.latDeg,
      lonDeg: RUNWAY.lonDeg,
      headingDeg: RUNWAY.headingDeg,
      flapIndex,
      gearDown,
      pathAngleRad: (variant === 'steep' ? -9 : -3) * DEG,
    },
    ground,
  );
  const input = controls({ throttle: Math.max(0, trim.throttle), flapIndex, gearDown });
  const flare = variant === 'flared' || variant === 'gear-up';
  const flareHeight = jet ? (pub.mtowKg > 100000 ? 14 : 10) : 4;
  const r: LandingResult = {
    approachKt: approach / KT,
    touchdownSinkMs: 0,
    touchdownKt: 0,
    touchdownPitchDeg: 0,
    maxG: 0,
    contacts: 0,
    stopTimeS: 0,
    stopDistanceM: 0,
    creepM: 0,
    restSpeedMs: 0,
    maxHeadingErrorDeg: 0,
    crashed: null,
  };
  let touchdownTime = -1;
  let touchdownLat = 0;
  let touchdownLon = 0;
  let stopTime = -1;
  let stopLat = 0;
  let stopLon = 0;
  let wasOnGround = false;
  const end = fly(model, 240, input, ground, 'assisted', (t, time) => {
    const agl = t.aglM ?? 99;
    if (t.onGround && !wasOnGround) {
      r.contacts++;
      if (touchdownTime < 0) {
        touchdownTime = time;
        touchdownLat = t.latDeg;
        touchdownLon = t.lonDeg;
        r.touchdownKt = t.iasMs / KT;
      }
    }
    wasOnGround = t.onGround;
    if (touchdownTime < 0) {
      r.touchdownSinkMs = -t.verticalSpeedMs;
      r.touchdownPitchDeg = t.pitchDeg;
      if (flare && agl < flareHeight) {
        input.throttle = 0;
        const sinkTarget = -0.4 - 1.2 * (agl / flareHeight);
        input.pitch = clamp((jet ? 0.4 : 0.35) * (sinkTarget - t.verticalSpeedMs), -0.3, 1);
      }
    } else {
      input.pitch = 0;
      input.throttle = 0;
      input.brake = 1;
      input.spoiler = 1;
      r.maxG = Math.max(r.maxG, t.gLoad);
      r.maxHeadingErrorDeg = Math.max(r.maxHeadingErrorDeg, Math.abs(headingDelta(t.headingDeg, RUNWAY.headingDeg)));
      if (stopTime < 0 && t.groundSpeedMs < 0.05) {
        stopTime = time;
        stopLat = t.latDeg;
        stopLon = t.lonDeg;
        r.stopTimeS = time - touchdownTime;
        r.stopDistanceM = geodesicDistance(touchdownLat, touchdownLon, t.latDeg, t.lonDeg);
      }
      if (stopTime >= 0 && time > stopTime + 30) return false;
    }
    return true;
  });
  if (stopTime >= 0) {
    r.creepM = geodesicDistance(stopLat, stopLon, end.latDeg, end.lonDeg);
    r.restSpeedMs = Math.hypot(model.state.vel[0], model.state.vel[1], model.state.vel[2]);
  }
  r.crashed = model.state.crashed;
  return r;
}

// =================================================================================================
// Stall recovery
// =================================================================================================

export interface StallRecoveryResult {
  /** CAS at the break, knots. */
  stallKt: number;
  /** Height lost from the break to the lowest point, m. */
  heightLossM: number;
  /** Seconds from starting the recovery until the wing was flying again for good. */
  unstallTimeS: number;
  /** Seconds from starting the recovery until level (or climbing) flight above 1.2 Vs. */
  recoveryTimeS: number;
  /** True if the wing stalled again while pulling out. */
  secondaryStall: boolean;
  maxG: number;
  /** Steepest nose-down attitude and largest bank during the manoeuvre, degrees. */
  minPitchDeg: number;
  maxBankDeg: number;
  endIasKt: number;
  endClimbMs: number;
  crashed: string | null;
}

/**
 * Clean power-off stall at the default mass, 2500 m, REALISTIC mode, then either
 *  - 'recover': the standard recovery. One second after the break the pilot lowers the nose to
 *    unload the wing, applies full power, keeps the wings level, and once the speed is back
 *    above 1.25 Vs eases the nose up to level flight (3 degrees per second);
 *  - 'hold': the stick stays where it was, power stays off.
 * Both run for 40 s after the break.
 */
export function flyStallRecovery(id: AircraftId, action: 'recover' | 'hold'): StallRecoveryResult {
  const spec = AIRCRAFT[id];
  const jet = isJet(id);
  const model = modelOf(id);
  const startAlt = 2500;
  const stallCas = cleanStallCasMs(spec, spec.defaultMassKg);
  const trim = model.resetTrimmed(
    { tasMs: tasFromCas(1.3 * stallCas, startAlt), altEllipsoidM: startAlt + GEOID, flapIndex: 0, gearDown: false, throttle: 0 },
    CALM,
  );
  const input = controls({ throttle: 0, gearDown: false });
  const pitchGain = jet ? 6 : 3;
  const rateGain = jet ? 3 : 1.2;
  const noseDownDeg = jet ? -6 : -10;
  const r: StallRecoveryResult = {
    stallKt: 0,
    heightLossM: 0,
    unstallTimeS: 0,
    recoveryTimeS: 0,
    secondaryStall: false,
    maxG: 0,
    minPitchDeg: 0,
    maxBankDeg: 0,
    endIasKt: 0,
    endClimbMs: 0,
    crashed: null,
  };
  let startCas = 0;
  let speedIntegral = 0;
  let breakTime = -1;
  let breakAlt = 0;
  let lowest = Infinity;
  let pullOut = false;
  let pitchTarget = 0;
  let lastStalled = -1;
  const end = fly(model, 200, input, CALM, 'realistic', (t, time) => {
    if (time === 0) startCas = t.iasMs;
    const pitchRad = t.pitchDeg * DEG;
    const q = model.state.omega[1];
    if (breakTime < 0) {
      const error = t.iasMs - (startCas - KT * time);
      speedIntegral += error * DT;
      pitchTarget = trim.pitchRad + 0.02 * error + 0.004 * speedIntegral;
      input.pitch = clamp(pitchGain * (pitchTarget - pitchRad) - rateGain * q, -1, 1);
      if (t.stalled) {
        breakTime = time;
        breakAlt = t.altMslM;
        r.stallKt = t.iasMs / KT;
      }
    } else {
      const since = time - breakTime;
      lowest = Math.min(lowest, t.altMslM);
      r.maxG = Math.max(r.maxG, t.gLoad);
      r.minPitchDeg = Math.min(r.minPitchDeg, t.pitchDeg);
      r.maxBankDeg = Math.max(r.maxBankDeg, Math.abs(t.rollDeg));
      if (t.stalled) lastStalled = since;
      if (action === 'recover' && since >= 1) {
        input.throttle = 1;
        if (!pullOut) {
          pitchTarget = noseDownDeg * DEG;
          if (t.iasMs > 1.25 * stallCas && !t.stalled) pullOut = true;
        } else {
          if (t.stalled) r.secondaryStall = true;
          pitchTarget = Math.min(pitchTarget + 3 * DEG * DT, trim.pitchRad + 4 * DEG);
          if (r.recoveryTimeS === 0 && t.verticalSpeedMs >= 0 && t.iasMs > 1.2 * stallCas) r.recoveryTimeS = since - 1;
        }
        input.pitch = clamp(pitchGain * (pitchTarget - pitchRad) - rateGain * q, -1, 1);
      }
      if (since > 40) return false;
    }
    keepWingsLevel(model, t, input);
    return true;
  });
  r.heightLossM = breakAlt - lowest;
  r.unstallTimeS = Math.max(0, lastStalled - 1);
  r.endIasKt = end.iasMs / KT;
  r.endClimbMs = end.verticalSpeedMs;
  r.crashed = model.state.crashed;
  return r;
}
