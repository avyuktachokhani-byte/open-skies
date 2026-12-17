/**
 * Handling acceptance tests: stall recovery, the assisted control law, trimmed spawns, wind and
 * turbulence, numerical robustness and speed. Everything goes through the public interface.
 */

import { performance } from 'node:perf_hooks';
import { describe, expect, it } from 'vitest';
import {
  AIRCRAFT,
  AIRCRAFT_IDS,
  CIVIL_AIRCRAFT_IDS,
  cleanStallCasMs,
  createFlightModel,
  cruiseSafeSpeedMs,
  isFighterId,
  isaAtmosphere,
  levelTrim,
  tasFromCas,
  type AircraftId,
  type ControlInput,
  type Environment,
  type FlightModel,
  type FlightModelParams,
  type HandlingMode,
  type Telemetry,
} from '@/sim';
import { scheduledLimitG } from '@/sim/fighter/fcs';
import { geodesicInverse } from '@/lib/geo/geodesic';
import { DEG, DT, FT, KT, altitudeHoldStick, clamp, controls, env, fly, groundPlane, headingDelta, isJet, modelOf } from './helpers';
import { CALM, GEOID, flyStallRecovery } from './measure';

function paramsOf(id: AircraftId): FlightModelParams {
  return AIRCRAFT[id].model as FlightModelParams;
}

/** A model in trimmed level flight at its safe cruise speed at 3000 m, with the levers to hold it. */
function cruising(id: AircraftId, altM = 3000, environment: Environment = CALM) {
  const model = modelOf(id);
  const levers = model.reset({ latDeg: 47, lonDeg: 8, altM, headingDeg: 90, speedMs: cruiseSafeSpeedMs(AIRCRAFT[id], altM), onGround: false }, environment);
  const input = controls({ throttle: levers.throttle, flapIndex: levers.flapIndex, gearDown: levers.gearDown });
  return { model, input, start: model.telemetry(environment) };
}

// =================================================================================================
// (8) Stall recovery
// =================================================================================================

describe.each(CIVIL_AIRCRAFT_IDS)('%s stall recovery (realistic mode)', (id) => {
  const jet = isJet(id);

  it('recovers with the standard technique: nose down, full power, wings level, ease out of the dive', () => {
    const r = flyStallRecovery(id, 'recover');
    expect(r.crashed).toBeNull();
    expect(r.stallKt).toBeGreaterThan(0);
    // The wing is flying again almost as soon as the back pressure is released...
    expect(r.unstallTimeS).toBeLessThan(3);
    // ...and stays flying through the pull-out, which is gentle.
    expect(r.secondaryStall).toBe(false);
    expect(r.maxG).toBeLessThan(2.2);
    expect(r.maxBankDeg).toBeLessThan(15);
    // Level again within seconds, having lost a realistic amount of height
    // (a light aircraft a couple of hundred feet, an airliner the better part of a thousand).
    expect(r.recoveryTimeS).toBeGreaterThan(2);
    expect(r.recoveryTimeS).toBeLessThan(jet ? 30 : 15);
    expect(r.heightLossM).toBeGreaterThan(jet ? 100 : 20);
    expect(r.heightLossM).toBeLessThan(jet ? 450 : 150);
    // 40 s after the break: flying, fast enough, not descending.
    expect(r.endIasKt).toBeGreaterThan(1.3 * r.stallKt);
    expect(r.endClimbMs).toBeGreaterThan(-0.5);
  });

  it('does not recover by itself: with the stick held where it was the aircraft stays stalled and keeps sinking', () => {
    const r = flyStallRecovery(id, 'hold');
    expect(r.crashed).toBeNull();
    expect(r.unstallTimeS).toBeGreaterThan(35);
    expect(r.recoveryTimeS).toBe(0);
    expect(r.heightLossM).toBeGreaterThan(80);
    expect(r.endIasKt).toBeLessThan(1.1 * r.stallKt);
  });
});

// =================================================================================================
// (9) Assisted mode
// =================================================================================================

describe.each(AIRCRAFT_IDS)('%s assisted mode', (id) => {
  const assisted = paramsOf(id).assisted;

  it('cannot be stalled with full back stick: power off for 90 s, then with full power for 60 s', () => {
    for (const [throttle, seconds] of [
      [0, 90],
      [1, 60],
    ]) {
      const { model, input } = cruising(id);
      input.pitch = 1;
      input.throttle = throttle;
      let maxPitch = -90;
      let maxBank = 0;
      let warned = false;
      let minIas = Infinity;
      let stall = 0;
      const end = fly(model, seconds, input, CALM, 'assisted', (t) => {
        expect(t.stalled).toBe(false);
        maxPitch = Math.max(maxPitch, t.pitchDeg);
        maxBank = Math.max(maxBank, Math.abs(t.rollDeg));
        warned ||= t.stallWarning;
        minIas = Math.min(minIas, t.iasMs);
        stall = t.stallSpeedMs;
      });
      expect(end.crashed).toBeNull();
      // Pitch-attitude limit respected (small transient overshoot allowed).
      expect(maxPitch).toBeLessThan(assisted.pitchUpLimitDeg + 3);
      expect(maxBank).toBeLessThan(5);
      // Power off it sits on the angle-of-attack protection: slow enough for the stall warning,
      // settling at about the 1-g stall speed (below it only while the load factor is below 1:
      // over the top of the first zoom, or hanging on the propeller at full power). With full
      // power the jets climb away on the pitch limit well above the stall speed.
      if (throttle === 0) expect(warned).toBe(true);
      expect(minIas).toBeGreaterThan(0.8 * stall);
      expect(end.iasMs).toBeGreaterThan((throttle === 0 ? 0.98 : 0.93) * stall);
      expect(end.stalled).toBe(false);
    }
  });

  it('limits the bank angle with full roll input, turns coordinated without losing height, and levels the wings on release', () => {
    const { model, input, start } = cruising(id);
    input.roll = 1;
    let maxBank = 0;
    let maxSlip = 0;
    let timeTo25 = 0;
    const turning = fly(model, 30, input, CALM, 'assisted', (t, time) => {
      maxBank = Math.max(maxBank, t.rollDeg);
      if (time > 6) maxSlip = Math.max(maxSlip, Math.abs(t.betaDeg));
      if (timeTo25 === 0 && t.rollDeg > 25) timeTo25 = time;
    });
    expect(turning.crashed).toBeNull();
    expect(maxBank).toBeGreaterThan(assisted.bankLimitDeg - 3);
    expect(maxBank).toBeLessThan(assisted.bankLimitDeg + 7);
    // The roll is brisk but not instantaneous.
    expect(timeTo25).toBeGreaterThan(0.8);
    expect(timeTo25).toBeLessThan(6);
    // Settled on the limit, turning right, ball centred, height held without any pitch input.
    expect(Math.abs(turning.rollDeg - assisted.bankLimitDeg)).toBeLessThan(3);
    expect(headingDelta(turning.headingDeg, start.headingDeg)).not.toBeCloseTo(0, 0);
    expect(maxSlip).toBeLessThan(2.5);
    expect(Math.abs(turning.altMslM - start.altMslM)).toBeLessThan(60);
    expect(turning.stalled).toBe(false);
    // Stick released: wings level within 8 s and they stay level.
    input.roll = 0;
    let levelAt = -1;
    const after = fly(model, 20, input, CALM, 'assisted', (t, time) => {
      if (levelAt < 0 && Math.abs(t.rollDeg) < 2) levelAt = time;
    });
    expect(levelAt).toBeGreaterThan(0);
    expect(levelAt).toBeLessThan(8);
    expect(Math.abs(after.rollDeg)).toBeLessThan(1);
  });

  it('holds a small bank angle that the pilot leaves in, and rolls the other way as readily', () => {
    const { model, input } = cruising(id);
    input.roll = -1;
    const banked = fly(model, 60, input, CALM, 'assisted', (t) => t.rollDeg > -15);
    expect(banked.rollDeg).toBeLessThan(-14);
    // Released inside the levelling band it levels; this checks a left roll is the mirror of a right one.
    input.roll = -0.4;
    const held = fly(model, 15, input, CALM, 'assisted');
    expect(held.rollDeg).toBeLessThan(-10);
    expect(held.rollDeg).toBeGreaterThan(-(assisted.bankLimitDeg + 5));
    expect(headingDelta(held.headingDeg, 90)).toBeLessThan(-3);
  });

  it('limits the nose-down attitude and the load factor with full forward stick', () => {
    const { model, input } = cruising(id);
    input.pitch = -1;
    let minPitch = 90;
    let minG = 9;
    let maxG = 0;
    const end = fly(model, 12, input, CALM, 'assisted', (t) => {
      minPitch = Math.min(minPitch, t.pitchDeg);
      minG = Math.min(minG, t.gLoad);
      maxG = Math.max(maxG, t.gLoad);
    });
    expect(end.crashed).toBeNull();
    expect(minPitch).toBeLessThan(-(assisted.pitchDownLimitDeg - 3));
    expect(minPitch).toBeGreaterThan(-(assisted.pitchDownLimitDeg + 3));
    // Never negative g, never a hard pull.
    expect(minG).toBeGreaterThan(-0.05);
    expect(maxG).toBeLessThan(assisted.maxG + 0.3);
  });

  it('holds the attitude when the stick is released (pitch within 1.5 degrees, wings level, for 20 s)', () => {
    const { model, input } = cruising(id);
    input.pitch = 0.5;
    input.throttle = 1;
    fly(model, 3, input, CALM, 'assisted');
    input.pitch = 0;
    const settled = fly(model, 2, input, CALM, 'assisted');
    expect(settled.pitchDeg).toBeGreaterThan(3);
    let deviation = 0;
    let bank = 0;
    fly(model, 20, input, CALM, 'assisted', (t) => {
      deviation = Math.max(deviation, Math.abs(t.pitchDeg - settled.pitchDeg));
      bank = Math.max(bank, Math.abs(t.rollDeg));
    });
    expect(deviation).toBeLessThan(1.5);
    expect(bank).toBeLessThan(1.5);
  });

  it('answers the rudder with a bounded sideslip and comes back to coordinated flight', () => {
    const { model, input } = cruising(id);
    input.yaw = 1;
    let maxSlip = 0;
    const slipping = fly(model, 10, input, CALM, 'assisted', (t) => {
      maxSlip = Math.max(maxSlip, Math.abs(t.betaDeg));
    });
    expect(slipping.crashed).toBeNull();
    expect(maxSlip).toBeGreaterThan(1.5);
    expect(maxSlip).toBeLessThan(assisted.sideslipDeg + 6);
    expect(Math.abs(slipping.rollDeg)).toBeLessThan(12);
    input.yaw = 0;
    const after = fly(model, 12, input, CALM, 'assisted');
    expect(Math.abs(after.betaDeg)).toBeLessThan(0.7);
    expect(Math.abs(after.rollDeg)).toBeLessThan(2);
  });
});

// =================================================================================================
// (10) Trimmed reset
// =================================================================================================

describe.each(AIRCRAFT_IDS)('%s airborne reset', (id) => {
  const spec = AIRCRAFT[id];
  const pub = spec.published;
  const cruiseAlt = pub.cruiseAltFt * FT;
  const conditions: [string, number, number][] = [
    ['safe cruise speed at 1000 m', 1000, cruiseSafeSpeedMs(spec, 1000 - GEOID)],
    ['safe cruise speed at 3000 m', 3000, cruiseSafeSpeedMs(spec, 3000 - GEOID)],
    ['published cruise', cruiseAlt + GEOID, pub.cruiseKtas * KT],
    ['slow flight at 1.4 Vs, 1500 m', 1500, tasFromCas(1.4 * cleanStallCasMs(spec), 1500)],
  ];

  it.each(conditions)('is trimmed: hands off at %s it holds altitude +-15 m and speed +-2 %% for 60 s in both modes', (_label, altM, speedMs) => {
    for (const mode of ['assisted', 'realistic'] as HandlingMode[]) {
      const model = createFlightModel(id);
      const levers = model.reset({ latDeg: 47, lonDeg: 8, altM, headingDeg: 135, speedMs, onGround: false }, CALM);
      // The levers that hold the condition: flaps up, gear up where it retracts, a usable throttle.
      expect(levers.flapIndex).toBe(0);
      expect(levers.gearDown).toBe(!spec.geometry.gearRetractable);
      expect(levers.throttle).toBeGreaterThan(0.05);
      expect(levers.throttle).toBeLessThanOrEqual(1);
      const input = controls({ throttle: levers.throttle, flapIndex: levers.flapIndex, gearDown: levers.gearDown });
      const t = model.telemetry(CALM);
      // Placed where it was asked to be.
      expect(t.altEllipsoidM).toBeCloseTo(altM, 3);
      expect(t.tasMs).toBeCloseTo(speedMs, 3);
      expect(t.headingDeg).toBeCloseTo(135, 3);
      expect(t.latDeg).toBeCloseTo(47, 6);
      expect(t.lonDeg).toBeCloseTo(8, 6);
      expect(Math.abs(t.rollDeg)).toBeLessThan(0.01);
      expect(Math.abs(t.verticalSpeedMs)).toBeLessThan(0.01);
      expect(t.onGround).toBe(false);
      expect(t.stalled).toBe(false);
      expect(t.stallWarning).toBe(false);
      expect(t.overspeed).toBe(false);
      let altDeviation = 0;
      let speedDeviation = 0;
      let bank = 0;
      let headingDeviation = 0;
      for (let i = 0; i < 60 / DT; i++) {
        model.step(DT, input, CALM, mode);
        if (i % 12 === 0) {
          model.telemetry(CALM, t);
          altDeviation = Math.max(altDeviation, Math.abs(t.altEllipsoidM - altM));
          speedDeviation = Math.max(speedDeviation, Math.abs(t.tasMs / speedMs - 1));
          bank = Math.max(bank, Math.abs(t.rollDeg));
          headingDeviation = Math.max(headingDeviation, Math.abs(headingDelta(t.headingDeg, 135)));
        }
      }
      expect(model.state.crashed).toBeNull();
      expect(altDeviation).toBeLessThan(15);
      expect(speedDeviation).toBeLessThan(0.02);
      expect(bank).toBeLessThan(3);
      // The reset trims the moments. In realistic mode nobody is holding the heading, and a
      // single-engine propeller aircraft in slow flight drifts off it slowly, as the real one does.
      expect(headingDeviation).toBeLessThan(mode === 'assisted' ? 2 : 12);
    }
  });

  it('offers a safe cruise speed at every altitude up to the ceiling: flyable, trimmed, inside the envelope', () => {
    for (const fraction of [0, 0.25, 0.5, 0.75, 0.95]) {
      const altMsl = fraction * pub.serviceCeilingFt * FT;
      const tas = cruiseSafeSpeedMs(spec, altMsl);
      const air = isaAtmosphere(altMsl);
      const stallTas = tasFromCas(cleanStallCasMs(spec), altMsl);
      expect(tas).toBeGreaterThan(1.25 * stallTas);
      expect(tas / air.speedOfSoundMs).toBeLessThanOrEqual((pub.mmo ?? 1) + 1e-9);
      const trim = levelTrim(spec, tas, altMsl);
      expect(trim.converged).toBe(true);
      expect(trim.throttle).toBeGreaterThan(0.05);
      expect(trim.throttle).toBeLessThanOrEqual(1);
      expect(Math.abs(trim.climbRateMs)).toBeLessThan(0.01);
      expect(Math.abs(trim.pitchTrim)).toBeLessThan(0.9);
      // And the model agrees when it is flown there.
      const model = createFlightModel(id);
      const levers = model.reset({ latDeg: 0, lonDeg: 0, altM: altMsl + GEOID, headingDeg: 0, speedMs: tas, onGround: false }, CALM);
      expect(levers.throttle).toBeCloseTo(trim.throttle, 3);
      const t = model.telemetry(CALM);
      expect(t.overspeed).toBe(false);
      expect(t.stallWarning).toBe(false);
      expect(t.iasMs).toBeLessThan(pub.maxSpeedKt * KT);
    }
  });
});

// =================================================================================================
// (11) Wind and turbulence
// =================================================================================================

describe.each(AIRCRAFT_IDS)('%s in wind', (id) => {
  const altM = 2000;
  const tas = cruiseSafeSpeedMs(AIRCRAFT[id], altM);

  it('flies in the air mass: a 30 kt headwind takes 30 kt off the ground speed and nothing off the airspeed', () => {
    // Heading 090, wind from the east.
    const wind = env(null, [0, -30 * KT, 0]);
    const model = modelOf(id);
    const levers = model.reset({ latDeg: 47, lonDeg: 8, altM, headingDeg: 90, speedMs: tas, onGround: false }, wind);
    const input = controls({ throttle: levers.throttle, gearDown: levers.gearDown });
    const start = model.telemetry(wind);
    expect(start.tasMs).toBeCloseTo(tas, 3);
    expect(start.groundSpeedMs).toBeCloseTo(tas - 30 * KT, 3);
    const end = fly(model, 60, input, wind, 'assisted');
    expect(Math.abs(end.tasMs / tas - 1)).toBeLessThan(0.02);
    expect(Math.abs(end.groundSpeedMs - (tas - 30 * KT))).toBeLessThan(0.02 * tas);
    expect(Math.abs(end.altEllipsoidM - altM)).toBeLessThan(15);
    // Distance covered over the ground is the ground speed times the time.
    const covered = geodesicInverse(start.latDeg, start.lonDeg, end.latDeg, end.lonDeg).distanceM;
    expect(Math.abs(covered / ((tas - 30 * KT) * 60) - 1)).toBeLessThan(0.02);
    // The same lever position as in still air: wind does not change the trim.
    const still = modelOf(id).reset({ latDeg: 47, lonDeg: 8, altM, headingDeg: 90, speedMs: tas, onGround: false }, CALM);
    expect(levers.throttle).toBeCloseTo(still.throttle, 4);
  });

  it('drifts with a crosswind: the heading stays, the track swings downwind by the drift angle, and the aircraft is carried sideways', () => {
    // Heading north, 25 kt of wind from the west (blowing east).
    const wind = env(null, [0, 25 * KT, 0]);
    const model = modelOf(id);
    const levers = model.reset({ latDeg: 0, lonDeg: 10, altM, headingDeg: 0, speedMs: tas, onGround: false }, wind);
    const input = controls({ throttle: levers.throttle, gearDown: levers.gearDown });
    const start = model.telemetry(wind);
    const drift = Math.atan2(25 * KT, tas) / DEG;
    expect(start.betaDeg).toBeCloseTo(0, 3);
    expect(headingDelta(start.trackDeg, 0)).toBeCloseTo(drift, 2);
    const end = fly(model, 60, input, wind, 'assisted');
    expect(Math.abs(headingDelta(end.headingDeg, 0))).toBeLessThan(1.5);
    expect(Math.abs(headingDelta(end.trackDeg, 0) - drift)).toBeLessThan(1.5);
    expect(Math.abs(end.betaDeg)).toBeLessThan(0.5);
    // Carried east by the wind: 25 kt for 60 s is about 772 m.
    const leg = geodesicInverse(start.latDeg, start.lonDeg, end.latDeg, end.lonDeg);
    const east = leg.distanceM * Math.sin(leg.initialBearingDeg * DEG);
    expect(Math.abs(east / (25 * KT * 60) - 1)).toBeLessThan(0.05);
  });

  it('weathervanes: flying into a sudden crosswind it yaws into the relative wind and the sideslip dies away (realistic, hands off)', () => {
    const model = modelOf(id);
    const levers = model.reset({ latDeg: 0, lonDeg: 10, altM, headingDeg: 0, speedMs: tas, onGround: false }, CALM);
    const input = controls({ throttle: levers.throttle, gearDown: levers.gearDown });
    // The air mass suddenly moves west at 15 % of the airspeed: the relative wind comes from the right.
    const gust = env(null, [0, -0.15 * tas, 0]);
    const first = model.telemetry(gust);
    expect(first.betaDeg).toBeGreaterThan(8);
    let maxG = 0;
    const end = fly(model, 20, input, gust, 'realistic', (t) => {
      maxG = Math.max(maxG, t.gLoad);
    });
    expect(end.crashed).toBeNull();
    expect(Math.abs(end.betaDeg)).toBeLessThan(1.5);
    // Nose swung to the right, towards where the wind comes from.
    expect(headingDelta(end.headingDeg, 0)).toBeGreaterThan(2);
    expect(maxG).toBeLessThan(2.5);
  });

  it('is shaken by turbulence in proportion to its intensity, reproducibly, without leaving controlled flight', () => {
    const measure = (turbulence: number) => {
      const rough = env(null, [0, 0, 0], turbulence);
      const model = modelOf(id);
      const levers = model.reset({ latDeg: 47, lonDeg: 8, altM, headingDeg: 90, speedMs: tas, onGround: false }, rough);
      const input = controls({ throttle: levers.throttle, gearDown: levers.gearDown });
      let sum = 0;
      let sumSq = 0;
      let n = 0;
      let maxBank = 0;
      const end = fly(model, 60, input, rough, 'assisted', (t) => {
        sum += t.gLoad;
        sumSq += t.gLoad * t.gLoad;
        n++;
        maxBank = Math.max(maxBank, Math.abs(t.rollDeg));
      });
      const mean = sum / n;
      return { end, gSigma: Math.sqrt(Math.max(0, sumSq / n - mean * mean)), maxBank, pos: [...model.state.pos] };
    };
    const calm = measure(0);
    const light = measure(0.3);
    const severe = measure(1);
    expect(calm.gSigma).toBeLessThan(0.005);
    expect(light.gSigma).toBeGreaterThan(0.01);
    expect(severe.gSigma).toBeGreaterThan(1.5 * light.gSigma);
    expect(severe.gSigma).toBeLessThan(0.8);
    for (const run of [light, severe]) {
      expect(run.end.crashed).toBeNull();
      expect(run.end.stalled).toBe(false);
      expect(run.maxBank).toBeLessThan(30);
      expect(Math.abs(run.end.altEllipsoidM - altM)).toBeLessThan(150);
    }
    // Seeded gusts: the same flight twice is the same flight.
    expect(measure(0.3).pos).toEqual(light.pos);
  });
});

describe('wind on the ground', () => {
  it.each(AIRCRAFT_IDS)('%s parked with the brakes set stands still in a 25 kt crosswind', (id) => {
    const ground = groundPlane(10, -30, 100);
    const windy = env(ground, [-25 * KT, 0, 0]);
    const model = modelOf(id);
    model.reset({ latDeg: 10, lonDeg: -30, altM: 100, headingDeg: 90, speedMs: 0, onGround: true }, windy);
    const start = model.telemetry(windy);
    expect(start.iasMs / KT).toBeGreaterThan(20);
    const end = fly(model, 60, controls({ brake: 1 }), windy, 'assisted');
    expect(end.crashed).toBeNull();
    expect(end.onGround).toBe(true);
    expect(geodesicInverse(start.latDeg, start.lonDeg, end.latDeg, end.lonDeg).distanceM).toBeLessThan(0.1);
    expect(Math.abs(headingDelta(end.headingDeg, 90))).toBeLessThan(0.5);
    expect(Math.abs(end.rollDeg)).toBeLessThan(3);
  });

  it('a headwind shortens the take-off run and a tailwind lengthens it', () => {
    const roll = (windEast: number) => {
      const ground = env(groundPlane(10, -30, 100), [0, windEast, 0]);
      const model = modelOf('c172s', AIRCRAFT.c172s.published.mtowKg);
      model.reset({ latDeg: 10, lonDeg: -30, altM: 100, headingDeg: 90, speedMs: 0, onGround: true }, ground);
      const input = controls({ brake: 0, throttle: 1, flapIndex: 1 });
      const start = model.telemetry(ground);
      const end = fly(model, 90, input, ground, 'assisted', (t) => {
        input.pitch = t.iasMs > 55 * KT ? 1 : 0;
        return t.onGround || (t.aglM ?? 0) < 0.3;
      });
      expect(model.state.crashed).toBeNull();
      return geodesicInverse(start.latDeg, start.lonDeg, end.latDeg, end.lonDeg).distanceM;
    };
    const calm = roll(0);
    const headwind = roll(-10 * KT);
    const tailwind = roll(10 * KT);
    expect(headwind).toBeLessThan(0.85 * calm);
    expect(tailwind).toBeGreaterThan(1.15 * calm);
  });
});

// =================================================================================================
// (13) Determinism and numerical robustness
// =================================================================================================

/** Small deterministic generator (mulberry32) for the random pilot. */
function randomSource(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface RandomFlight {
  /** Every state number after every 1000th step and at the end. */
  trace: number[];
  finite: boolean;
  maxQuatError: number;
  maxBankDeg: number;
  maxPitchDeg: number;
  minPitchDeg: number;
  inverted: boolean;
  resets: number;
  stalls: number;
  /**
   * Fly-by-wire fighters (0 for the civil types): separate engagements of the flight-control
   * limiter at a limit. One engagement is a stretch in which the FCS reports that it is cutting the
   * pilot's command (Telemetry.limiterActive, the FCS's own flag; gaps under 1 s do not split it),
   * counted when at some sample in it the angle of attack is within 1 deg of the FCS's AoA limit or
   * the load factor within 0.2 g of its g limits (JETS.md tolerances).
   */
  limiterEngagements: number;
}

/** The g and angle-of-attack limits a fighter's FCS holds the stick to (its own parameters), or null. */
function fcsLimits(id: AircraftId, massKg: number): { gPos: number; gNeg: number; aoaDeg: number } | null {
  const fighter = paramsOf(id).fighter;
  if (fighter === undefined) return null;
  const c = fighter.control;
  return { gPos: scheduledLimitG(c.gLimitPos, c.gSchedule, massKg, AIRCRAFT[id].published.mtowKg), gNeg: c.gLimitNeg, aoaDeg: c.aoaLimiter.limitDeg };
}

/**
 * Ten simulated minutes of a pilot who throws the controls around: every 0.3 to 3 s a new
 * random stick, rudder, throttle, flap, gear and spoiler position, in the given mode, with
 * turbulence and wind. When the aircraft breaks up or hits the ground it is put back in the
 * air (that is part of the sequence, so it must be reproducible too).
 */
function randomFlight(id: AircraftId, mode: HandlingMode, seed: number, withGround: boolean): RandomFlight {
  const random = randomSource(seed);
  const spec = AIRCRAFT[id];
  const ground = withGround ? groundPlane(47, 8, 0, 0.02, -0.01) : null;
  const environment = env(ground, [6, -9, 0.5], 0.6);
  const model: FlightModel = createFlightModel(id);
  const spawn = () => {
    const altM = withGround ? 400 + 600 * random() : 1500 + 6000 * random();
    return model.reset({ latDeg: 47, lonDeg: 8, altM, headingDeg: 360 * random(), speedMs: cruiseSafeSpeedMs(spec, altM), onGround: false }, environment);
  };
  const levers = spawn();
  const input: ControlInput = controls({ throttle: levers.throttle, gearDown: levers.gearDown });
  const t: Telemetry = model.telemetry(environment);
  const result: RandomFlight = { trace: [], finite: true, maxQuatError: 0, maxBankDeg: 0, maxPitchDeg: -90, minPitchDeg: 90, inverted: false, resets: 0, stalls: 0, limiterEngagements: 0 };
  const limits = fcsLimits(id, model.state.massKg);
  let limiterLastSeen = -Infinity;
  let engagementCounted = false;
  const s = model.state;
  const record = () => {
    result.trace.push(...s.pos, ...s.vel, ...s.quat, ...s.omega, s.elevator, s.aileron, s.rudder, s.pitchTrim, s.enginePower, s.flapPos, s.gearPos, s.time);
  };
  let nextChange = 0;
  let wasStalled = false;
  const steps = Math.round(600 / DT);
  for (let i = 0; i < steps; i++) {
    if (i >= nextChange) {
      nextChange = i + Math.round((0.3 + 2.7 * random()) / DT);
      // Half of the time full deflections, otherwise anything in between.
      const throwStick = () => (random() < 0.5 ? (random() < 0.5 ? -1 : 1) : 2 * random() - 1);
      input.pitch = throwStick();
      input.roll = throwStick();
      input.yaw = random() < 0.3 ? throwStick() : 0;
      input.throttle = random();
      input.flapIndex = random() < 0.2 ? Math.floor(random() * spec.flaps.length) : input.flapIndex;
      input.gearDown = random() < 0.1 ? !input.gearDown : input.gearDown;
      input.spoiler = random() < 0.1 ? random() : 0;
      input.brake = random() < 0.1 ? 1 : 0;
      input.pitchTrim = random() < 0.2 ? 2 * random() - 1 : 0;
    }
    model.step(DT, input, environment, mode);
    if (s.crashed !== null) {
      result.resets++;
      spawn();
    }
    for (let k = 0; k < 3; k++) {
      if (!Number.isFinite(s.pos[k]) || !Number.isFinite(s.vel[k]) || !Number.isFinite(s.omega[k])) result.finite = false;
    }
    const norm = Math.hypot(s.quat[0], s.quat[1], s.quat[2], s.quat[3]);
    if (!Number.isFinite(norm)) result.finite = false;
    result.maxQuatError = Math.max(result.maxQuatError, Math.abs(norm - 1));
    if (s.stalled && !wasStalled) result.stalls++;
    wasStalled = s.stalled;
    if (i % 20 === 0) {
      model.telemetry(environment, t);
      for (const value of Object.values(t)) {
        if (typeof value === 'number' && !Number.isFinite(value)) result.finite = false;
      }
      result.maxBankDeg = Math.max(result.maxBankDeg, Math.abs(t.rollDeg));
      result.maxPitchDeg = Math.max(result.maxPitchDeg, t.pitchDeg);
      result.minPitchDeg = Math.min(result.minPitchDeg, t.pitchDeg);
      if (Math.abs(t.rollDeg) > 150) result.inverted = true;
      // Read at these samples only: telemetry() refreshes the airspeed the gust filter uses, so
      // reading it more often would change the flight under test.
      if (limits !== null && t.limiterActive === true) {
        if (i - limiterLastSeen > 1 / DT) engagementCounted = false;
        limiterLastSeen = i;
        const atLimit = t.alphaDeg >= limits.aoaDeg - 1 || t.gLoad >= limits.gPos - 0.2 || t.gLoad <= limits.gNeg + 0.2;
        if (atLimit && !engagementCounted) {
          engagementCounted = true;
          result.limiterEngagements++;
        }
      }
    }
    if (i % 1000 === 999) record();
  }
  record();
  return result;
}

describe.each(AIRCRAFT_IDS)('%s numerical robustness', (id) => {
  const fighter = isFighterId(id);
  const coverage = fighter ? 'aerobatic attitudes, the g and AoA limiters engaged' : 'aerobatic attitudes, stalls, spins';
  it(`survives 10 simulated minutes of random full-deflection inputs in realistic mode (${coverage}) with every number finite, bit-for-bit reproducibly`, () => {
    const first = randomFlight(id, 'realistic', 20261214, false);
    expect(first.finite).toBe(true);
    expect(first.trace.every(Number.isFinite)).toBe(true);
    expect(first.maxQuatError).toBeLessThan(1e-9);
    if (!fighter) {
      // The sequence really was aerobatic: beyond knife edge, inverted, steep both ways, stalled repeatedly.
      expect(first.maxBankDeg).toBeGreaterThan(120);
      expect(first.inverted).toBe(true);
      expect(first.maxPitchDeg).toBeGreaterThan(35);
      expect(first.minPitchDeg).toBeLessThan(-35);
      expect(first.stalls).toBeGreaterThan(3);
    } else {
      // The same envelope coverage for a fly-by-wire fighter: beyond knife edge, inverted, steep
      // (the random pilot's fighter flights are dominated by dives), and the limiters reached
      // repeatedly. A carefree AoA limiter sits below the lift peak, so those types cannot stall
      // under it; the Su-27's limiting system is not carefree (its AoA limit is near the lift peak,
      // and with the gear lever down it only pushes back on the stick), so it must stall as well.
      expect(first.maxBankDeg).toBeGreaterThan(120);
      expect(first.inverted).toBe(true);
      expect(first.minPitchDeg).toBeLessThan(-35);
      expect(Math.max(first.maxPitchDeg, -first.minPitchDeg)).toBeGreaterThan(35);
      expect(first.limiterEngagements).toBeGreaterThan(3);
      if (id === 'su27') expect(first.stalls).toBeGreaterThan(3);
    }
    // Same inputs, same result, to the last bit.
    const second = randomFlight(id, 'realistic', 20261214, false);
    expect(second.trace).toEqual(first.trace);
    expect(second.resets).toBe(first.resets);
    // A different seed is a different flight (the comparison above is not vacuous).
    const other = randomFlight(id, 'realistic', 7, false);
    expect(other.finite).toBe(true);
    expect(other.trace).not.toEqual(first.trace);
  });

  it('does the same low over sloping ground in assisted mode, crashes and re-spawns included', () => {
    const first = randomFlight(id, 'assisted', 99, true);
    expect(first.finite).toBe(true);
    expect(first.trace.every(Number.isFinite)).toBe(true);
    expect(first.maxQuatError).toBeLessThan(1e-9);
    expect(first.resets).toBeGreaterThan(0);
    const second = randomFlight(id, 'assisted', 99, true);
    expect(second.trace).toEqual(first.trace);
    expect(second.resets).toBe(first.resets);
  });

  it('ignores invalid time steps and out-of-range inputs instead of propagating them', () => {
    const { model, input } = cruising(id);
    const before = [...model.state.pos, ...model.state.vel, ...model.state.quat];
    for (const dt of [0, -1, Number.NaN]) model.step(dt, input, CALM, 'assisted');
    expect([...model.state.pos, ...model.state.vel, ...model.state.quat]).toEqual(before);
    const wild = controls({ pitch: 50, roll: -50, yaw: 9, throttle: 7, brake: -3, flapIndex: 99, spoiler: 12, pitchTrim: -40, gearDown: false });
    const end = fly(model, 20, wild, CALM, 'realistic');
    for (const value of Object.values(end)) {
      if (typeof value === 'number') expect(Number.isFinite(value)).toBe(true);
    }
    expect(model.state.elevator).toBeLessThanOrEqual(1);
    expect(model.state.aileron).toBeGreaterThanOrEqual(-1);
    expect(model.state.throttle).toBeLessThanOrEqual(1);
    expect(model.state.flapPos).toBeLessThanOrEqual(1);
    expect(model.state.flapIndex).toBeLessThan(AIRCRAFT[id].flaps.length);
  });
});

// =================================================================================================
// (14) Speed
// =================================================================================================

describe('step cost', () => {
  it.each(AIRCRAFT_IDS)('%s: a physics step averages well under 20 microseconds and stays inside a 1 kB allocation budget', (id) => {
    const ground = groundPlane(47, 8, 0);
    const scenarios: { environment: Environment; mode: HandlingMode; onGround: boolean }[] = [
      { environment: env(ground, [5, -8, 0], 0.5), mode: 'assisted', onGround: false },
      { environment: env(ground, [5, -8, 0], 0.5), mode: 'realistic', onGround: false },
      { environment: env(ground, [5, -8, 0], 0), mode: 'assisted', onGround: true },
    ];
    for (const scenario of scenarios) {
      const model = createFlightModel(id);
      const spawn = { latDeg: 47, lonDeg: 8, altM: scenario.onGround ? 0 : 2500, headingDeg: 90, speedMs: cruiseSafeSpeedMs(AIRCRAFT[id], 2500), onGround: scenario.onGround };
      const levers = model.reset(spawn, scenario.environment);
      const input = controls({ throttle: scenario.onGround ? 0 : levers.throttle, gearDown: scenario.onGround || levers.gearDown, brake: 0 });
      const telemetry = model.telemetry(scenario.environment);
      const targetAlt = telemetry.altMslM;
      const trimPitch = telemetry.pitchDeg;
      const omega = model.state.omega;
      // The pilots keep the aircraft inside normal flight for the half hour the test simulates.
      //  - airborne, assisted: S-turns to the bank limit while holding the altitude;
      //  - airborne, realistic: wings held level and the pitch attitude held through the turbulence;
      //  - on the ground: taxiing in S-turns at up to 8 m/s with a brake application every 40 s.
      const run = (steps: number) => {
        for (let i = 0; i < steps; i++) {
          if (scenario.onGround) {
            input.throttle = telemetry.groundSpeedMs < 8 ? 0.4 : 0;
            input.yaw = Math.sin(i * 0.001) * 0.3;
            input.brake = i % 4800 > 3600 ? 1 : 0;
          } else if (scenario.mode === 'assisted') {
            input.roll = Math.sin(i * 0.002) * 0.4;
            input.pitch = altitudeHoldStick(telemetry, targetAlt);
          } else {
            input.roll = clamp(-2 * telemetry.rollDeg * DEG - omega[0], -1, 1);
            input.pitch = clamp(0.05 * (trimPitch - telemetry.pitchDeg) - 1.5 * omega[1], -0.5, 0.5);
            input.yaw = clamp(-2 * omega[2], -1, 1);
          }
          model.step(DT, input, scenario.environment, scenario.mode);
          // The render loop reads telemetry every frame (every second step at 60 fps).
          if ((i & 1) === 0) model.telemetry(scenario.environment, telemetry);
        }
      };
      run(20000); // let the JIT settle
      expect(model.state.crashed).toBeNull();

      // Timing: best of three blocks, so a busy machine does not fail the test.
      let best = Infinity;
      for (let block = 0; block < 3; block++) {
        const t0 = performance.now();
        run(40000);
        best = Math.min(best, ((performance.now() - t0) * 1000) / 40000);
      }
      expect(model.state.crashed).toBeNull();
      expect(best).toBeLessThan(20);

      // Allocation: heap growth over twelve blocks of 10 000 steps (plus 5000 telemetry reads).
      // A block in which the collector ran shows a smaller or negative growth, so the largest
      // growth is the true allocation of a block. The model creates no objects, arrays or
      // closures in step() or telemetry(); what remains is V8 boxing doubles that cross calls
      // it did not inline: 15 to 30 bytes per step when the modules are linked natively,
      // 330 to 510 under this test runner's module wrapper. The budget of 1 kB per step
      // (120 kB per second of flight) catches a per-step object the size of a Telemetry record
      // or a handful of temporary vectors, and keeps the collector to a brief scavenge every
      // minute or so at worst.
      const blockSteps = 10000;
      let largest = -Infinity;
      for (let block = 0; block < 12; block++) {
        const before = process.memoryUsage().heapUsed;
        run(blockSteps);
        largest = Math.max(largest, process.memoryUsage().heapUsed - before);
      }
      expect(largest / blockSteps).toBeLessThan(1024);
    }
  });
});
