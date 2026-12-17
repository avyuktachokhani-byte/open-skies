/**
 * Fighter robustness and building blocks (design.md 11.3): no NaN or Infinity anywhere in
 * Mach 0-2.5 x 0-20 km (Mach 1.0 exactly included), the Mach tables (monotone, continuous through
 * Mach 1), the engine (lapse, the detent, the afterburner states), the supersonic airspeed
 * conversion, and the structure (1.5 x the limit load gives 'overstress', whatever the control
 * laws are set to).
 */

import { describe, expect, it } from 'vitest';
import {
  AIRCRAFT,
  FIGHTER_IDS,
  RigidBodyFlightModel,
  casFromMach,
  isaAtmosphere,
  machFromCas,
  type AircraftSpec,
  type ControlInput,
  type FlightModelParams,
  type HandlingMode,
} from '@/sim';
import { buildLiftSlopeTable } from '@/sim/fighter/aero';
import { AfterburningEngine } from '@/sim/fighter/engine';
import { MachTableSet } from '@/sim/fighter/tables';
import { DT, controls } from '../helpers';
import { CALM, GEOID } from '../measure';

const MACHS = [0, 0.2, 0.5, 0.8, 0.95, 0.99, 1.0, 1.01, 1.05, 1.2, 1.6, 2.0, 2.5];
const ALTS_KM = [0, 5, 11, 15, 20];

function paramsOf(spec: AircraftSpec): FlightModelParams {
  return spec.model as FlightModelParams;
}

describe('no NaN or Infinity anywhere in the envelope (Mach 0-2.5 x 0-20 km, Mach 1.0 exactly included)', () => {
  it.each(FIGHTER_IDS)('%s: reset there, then 3 s of full stick and lever inputs in both modes', (id) => {
    const input: ControlInput = controls({ gearDown: false });
    for (const mode of ['realistic', 'assisted'] as HandlingMode[]) {
      for (const altKm of ALTS_KM) {
        const air = isaAtmosphere(altKm * 1000);
        for (const mach of MACHS) {
          const model = new RigidBodyFlightModel(AIRCRAFT[id]);
          const levers = model.reset({ latDeg: 0, lonDeg: 0, altM: altKm * 1000 + GEOID, headingDeg: 45, speedMs: mach * air.speedOfSoundMs, onGround: false }, CALM);
          expect(Number.isFinite(levers.throttle), `${id} ${mode} M${mach} ${altKm} km`).toBe(true);
          const t = model.telemetry(CALM);
          for (let i = 0; i < 3 / DT; i++) {
            const phase = Math.floor(i / 60) % 4;
            input.pitch = phase === 0 ? 1 : phase === 2 ? -1 : 0;
            input.roll = phase === 1 ? 1 : phase === 3 ? -1 : 0;
            input.throttle = phase < 2 ? 1 : 0;
            model.step(DT, input, CALM, mode);
            if (i % 30 === 0 || i === 3 / DT - 1) {
              model.telemetry(CALM, t);
              for (const [key, value] of Object.entries(t)) {
                if (typeof value === 'number') expect(Number.isFinite(value), `${id} ${mode} M${mach} ${altKm} km t=${i * DT}: ${key}`).toBe(true);
              }
            }
          }
          for (const v of [...model.state.pos, ...model.state.vel, ...model.state.quat, ...model.state.omega]) expect(Number.isFinite(v)).toBe(true);
        }
      }
    }
  });
});

describe('Mach tables', () => {
  it('interpolate monotone data without overshoot (random monotone tables)', () => {
    let seed = 12345;
    const random = () => {
      seed = (seed * 1103515245 + 12345) >>> 0;
      return seed / 4294967296;
    };
    for (let trial = 0; trial < 50; trial++) {
      const mach = [0];
      const rising = [0];
      const falling = [10];
      for (let k = 1; k < 10; k++) {
        mach.push(mach[k - 1] + 0.05 + random() * 0.4);
        rising.push(rising[k - 1] + random() * (random() < 0.3 ? 0 : 2));
        falling.push(falling[k - 1] - random());
      }
      const set = new MachTableSet(mach, [rising, falling]);
      let previous = [Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY];
      for (let m = -0.5; m <= mach[mach.length - 1] + 0.5; m += 0.001) {
        set.evaluate(m);
        expect(set.values[0]).toBeGreaterThanOrEqual(previous[0] - 1e-12);
        expect(set.values[1]).toBeLessThanOrEqual(previous[1] + 1e-12);
        previous = [set.values[0], set.values[1]];
      }
      // Held constant beyond the ends, exact at the knots.
      set.evaluate(-1);
      expect(set.values[0]).toBe(rising[0]);
      set.evaluate(mach[4]);
      expect(set.values[1]).toBeCloseTo(falling[4], 12);
    }
  });

  it.each(FIGHTER_IDS)('%s: lift slope finite and positive on Mach 0-3, no jump over 3 percent per 0.001 Mach around Mach 1', (id) => {
    const fa = paramsOf(AIRCRAFT[id]).fighter?.aero;
    expect(fa).toBeDefined();
    if (fa === undefined) return;
    const set = new MachTableSet(fa.mach, [buildLiftSlopeTable(fa), fa.cd0]);
    let previous = Number.NaN;
    for (let m = 0; m <= 3; m += 0.001) {
      set.evaluate(m);
      const slope = set.values[0];
      expect(Number.isFinite(slope) && slope > 0).toBe(true);
      expect(set.values[1]).toBeGreaterThan(0);
      if (m > 0.8 && m < 1.3 && Number.isFinite(previous)) expect(Math.abs(slope / previous - 1)).toBeLessThan(0.03);
      previous = slope;
    }
  });
});

describe('afterburning engine', () => {
  // Net thrust: at idle it goes negative at speed (ram drag exceeds the gross thrust, as in the
  // TP-1538 idle tables); from MIL up it never does.
  it.each(FIGHTER_IDS)('%s: thrust finite on Mach 0-3 x 0-20 km, non-negative from MIL up, rising with the lever, continuous at the detent', (id) => {
    const spec = AIRCRAFT[id];
    const engineParams = paramsOf(spec).engine;
    expect(engineParams.kind).toBe('afterburning-turbofan');
    if (engineParams.kind !== 'afterburning-turbofan') return;
    const engine = new AfterburningEngine(engineParams, spec.published.engine.count, spec.published.engine.thrustKn ?? 0, spec.published.engine.dryThrustKn ?? 0);
    const levels = { idle: 0, mil: 0, max: 0 };
    const d = engineParams.leverDetent;
    for (let altKm = 0; altKm <= 20; altKm += 2.5) {
      const air = isaAtmosphere(altKm * 1000);
      for (let mach = 0; mach <= 3; mach += 0.1) {
        engine.levels(mach, air, levels);
        let previous = Number.NEGATIVE_INFINITY;
        for (const lever of [0, 0.25, 0.5, d - 1e-6, d, d + 1e-6, 0.9, 1]) {
          engine.setSteady(lever);
          const thrust = engine.thrustAt(levels);
          expect(Number.isFinite(thrust)).toBe(true);
          if (lever >= d) expect(thrust).toBeGreaterThanOrEqual(0);
          expect(thrust).toBeGreaterThanOrEqual(previous - 1e-6);
          if (lever === d + 1e-6) expect(thrust - previous).toBeLessThan(1e-3 * Math.max(levels.max, 1));
          previous = thrust;
        }
      }
    }
  });

  it('lights the afterburner after the delay and reaches full thrust; MIL from idle takes seconds, not a step', () => {
    const spec = AIRCRAFT.f16c;
    const engineParams = paramsOf(spec).engine;
    if (engineParams.kind !== 'afterburning-turbofan') throw new Error('f16c engine');
    const engine = new AfterburningEngine(engineParams, 1, spec.published.engine.thrustKn ?? 0, spec.published.engine.dryThrustKn ?? 0);
    engine.setSteady(0);
    const states: string[] = [];
    let milAt = Number.NaN;
    for (let i = 0; i < 20 / DT; i++) {
      engine.update(DT, i * DT < 10 ? engineParams.leverDetent : 1);
      if (Number.isNaN(milAt) && engine.power >= 49.5) milAt = i * DT;
      if (states[states.length - 1] !== engine.afterburner) states.push(engine.afterburner);
    }
    expect(milAt).toBeGreaterThan(1);
    expect(milAt).toBeLessThan(10);
    expect(states).toEqual(['off', 'lighting', 'lit']);
    expect(engine.power).toBeCloseTo(100, 3);
  });
});

describe('supersonic airspeed conversion', () => {
  it('round-trips CAS and Mach on Mach 0.05-3.0 x 0-20 km to 1e-9 and is continuous at CAS = a0', () => {
    for (let altKm = 0; altKm <= 20; altKm += 2) {
      const p = isaAtmosphere(altKm * 1000).pressurePa;
      for (let mach = 0.05; mach <= 3.0001; mach += 0.05) {
        const cas = casFromMach(mach, p);
        expect(Math.abs(machFromCas(cas, p) / mach - 1)).toBeLessThan(1e-9);
      }
    }
    const a0 = isaAtmosphere(0).speedOfSoundMs;
    const p0 = isaAtmosphere(0).pressurePa;
    expect(machFromCas(a0 * (1 - 1e-9), p0)).toBeCloseTo(machFromCas(a0 * (1 + 1e-9), p0), 6);
  });
});

describe('structure', () => {
  /** A copy of the f16c whose control laws allow `fcsG` (positive) and `fcsNegG`; structure unchanged. */
  function f16WithFcs(fcsG: number, fcsNegG: number): AircraftSpec {
    const spec = AIRCRAFT.f16c;
    const params = paramsOf(spec);
    const fighter = params.fighter;
    if (fighter === undefined) throw new Error('f16c fighter params');
    return { ...spec, model: { ...params, fighter: { ...fighter, control: { ...fighter.control, gLimitPos: fcsG, gLimitNeg: fcsNegG } } } };
  }

  /** Full stick from 600 KCAS at 10 000 ft for 6 s; the load factor reached before any failure. */
  function pull(spec: AircraftSpec, stick: number) {
    const model = new RigidBodyFlightModel(spec);
    const air = isaAtmosphere(3048);
    const tas = machFromCas(600 * 0.514444, air.pressurePa) * air.speedOfSoundMs;
    const levers = model.reset({ latDeg: 0, lonDeg: 0, altM: 3048 + GEOID, headingDeg: 0, speedMs: tas, onGround: false }, CALM);
    const input = controls({ throttle: levers.throttle, gearDown: false, pitch: stick });
    const t = model.telemetry(CALM);
    let max = 1;
    let min = 1;
    for (let i = 0; i < 6 / DT; i++) {
      model.step(DT, input, CALM, 'realistic');
      if (model.state.crashed !== null) break;
      model.telemetry(CALM, t);
      max = Math.max(max, t.gLoad);
      min = Math.min(min, t.gLoad);
    }
    return { crashed: model.state.crashed, max, min };
  }

  it('f16c with its real limits: full aft or forward stick at 600 KCAS never breaks it', () => {
    expect(pull(AIRCRAFT.f16c, 1).crashed).toBeNull();
    expect(pull(AIRCRAFT.f16c, -1).crashed).toBeNull();
  });

  it('control laws opened to 20 g / -10 g (structure unchanged): it breaks at 1.5 x the limit load, 13.5 g and -4.5 g', () => {
    // The failure check filters the load over 50 ms (single-step spikes), so the airframe breaks
    // just after the load passes the ultimate figure.
    const up = pull(f16WithFcs(20, -10), 1);
    expect(up.crashed).toBe('overstress');
    expect(up.max).toBeGreaterThan(13.5);
    expect(up.max).toBeLessThan(13.5 + 0.8);
    const down = pull(f16WithFcs(20, -10), -1);
    expect(down.crashed).toBe('overstress');
    expect(down.min).toBeLessThan(-4.5);
    expect(down.min).toBeGreaterThan(-4.5 - 0.8);
  });

  it('control laws opened to 12.5 g / -3.8 g: held there, the airframe survives', () => {
    const up = pull(f16WithFcs(12.5, -3.8), 1);
    expect(up.crashed).toBeNull();
    expect(up.max).toBeGreaterThan(12);
    const down = pull(f16WithFcs(12.5, -3.8), -1);
    expect(down.crashed).toBeNull();
    expect(down.min).toBeLessThan(-3.5);
  });
});
