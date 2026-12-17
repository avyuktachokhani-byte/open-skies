/**
 * Engines and systems: spool-up, power and thrust against altitude, flap / gear / spoiler
 * travel and their effect on the aircraft. Flown through the public interface.
 */

import { describe, expect, it } from 'vitest';
import { AIRCRAFT, CIVIL_AIRCRAFT_IDS, cruiseSafeSpeedMs } from '@/sim';
import { FT, KT, controls, env, fly, groundPlane, isJet, modelOf } from './helpers';
import { CALM, GEOID } from './measure';

describe.each(CIVIL_AIRCRAFT_IDS)('%s engines', (id) => {
  const spec = AIRCRAFT[id];
  const pub = spec.published;
  const jet = isJet(id);

  it('idles, spools up with a realistic lag and gives its rated static output on the brakes', () => {
    const ground = env(groundPlane(0, 0, 0));
    const model = modelOf(id);
    model.reset({ latDeg: 0, lonDeg: 0, altM: 0, headingDeg: 0, speedMs: 0, onGround: true }, ground);
    const input = controls({ brake: 1, throttle: 0 });
    const idle = fly(model, 5, input, ground, 'assisted');
    expect(idle.enginePower).toBeGreaterThan(0.02);
    expect(idle.enginePower).toBeLessThan(0.1);
    input.throttle = 1;
    let half = 0;
    let most = 0;
    const full = fly(model, 20, input, ground, 'assisted', (t, time) => {
      if (half === 0 && t.enginePower > 0.5) half = time;
      if (most === 0 && t.enginePower > 0.8) most = time;
    });
    expect(full.throttle).toBe(1);
    if (jet) {
      // A big turbofan takes several seconds from idle: slow at first, then quickly.
      expect(half).toBeGreaterThan(2.5);
      expect(most).toBeLessThan(9);
      expect(most - half).toBeLessThan(half);
      expect(full.enginePower).toBeCloseTo(1, 2);
      // N1: about 20 % at idle, 100 % at take-off thrust.
      expect(idle.engineRpm).toBeGreaterThan(15);
      expect(idle.engineRpm).toBeLessThan(30);
      expect(full.engineRpm).toBeCloseTo(100, 0);
    } else {
      // A piston engine answers the throttle within a second or two.
      expect(half).toBeGreaterThan(0.1);
      expect(most).toBeLessThan(3);
      expect(idle.engineRpm).toBeGreaterThan(500);
      expect(idle.engineRpm).toBeLessThan(1000);
      if (id === 'c172s') {
        // Fixed-pitch propeller: POH static RPM 2300 to 2400, so less than rated power standing still.
        expect(full.engineRpm).toBeGreaterThan(2250);
        expect(full.engineRpm).toBeLessThan(2450);
        expect(full.enginePower).toBeLessThan(0.92);
      } else {
        expect(full.engineRpm).toBeCloseTo(2300, -1);
        expect(full.enginePower).toBeCloseTo(1, 2);
      }
    }
    // The brakes hold it at full power.
    expect(full.groundSpeedMs).toBeLessThan(0.05);
    // Closing the throttle brings it back to idle.
    input.throttle = 0;
    const back = fly(model, 15, input, ground, 'assisted');
    expect(back.enginePower).toBeCloseTo(idle.enginePower, 2);
  });

  it('loses power / thrust with altitude the way its engine type does', () => {
    const model = modelOf(id);
    const at = (ft: number) => model.resetTrimmed({ tasMs: cruiseSafeSpeedMs(spec, ft * FT), altEllipsoidM: ft * FT + GEOID, throttle: 1 }, CALM);
    if (id === 'c172s') {
      // Normally aspirated: power falls steadily; 75 % is all there is at about 8500 ft (POH cruise tables).
      const powers = [0, 4000, 8500, 12000].map((ft) => at(ft).enginePower);
      expect(powers[0]).toBeGreaterThan(0.95);
      for (let i = 1; i < powers.length; i++) expect(powers[i]).toBeLessThan(powers[i - 1] - 0.05);
      expect(Math.abs(powers[2] - 0.75)).toBeLessThan(0.02);
    } else if (id === 'da62') {
      // Turbocharged: full power up to the critical altitude, 95 % (maximum continuous) still
      // available at 14 000 ft where Diamond quotes the maximum speed, falling away above.
      expect(at(0).enginePower).toBeCloseTo(1, 3);
      expect(at(10000).enginePower).toBeCloseTo(1, 3);
      expect(Math.abs(at(14000).enginePower - 0.95)).toBeLessThan(0.01);
      expect(at(18000).enginePower).toBeLessThan(0.88);
      expect(at(18000).enginePower).toBeGreaterThan(0.75);
    } else {
      // Turbofan: thrust falls with density and with Mach number; about a quarter of the
      // static rating is left at the top of climb.
      const staticThrust = (pub.engine.thrustKn as number) * 1000 * pub.engine.count;
      const low = at(0).thrustN;
      const mid = at(20000).thrustN;
      const high = at(35000).thrustN;
      expect(low).toBeLessThan(0.75 * staticThrust);
      expect(low).toBeGreaterThan(0.5 * staticThrust);
      expect(mid).toBeLessThan(0.75 * low);
      expect(high).toBeLessThan(0.75 * mid);
      expect(high / staticThrust).toBeGreaterThan(0.15);
      expect(high / staticThrust).toBeLessThan(0.3);
    }
  });
});

describe.each(CIVIL_AIRCRAFT_IDS)('%s systems', (id) => {
  const spec = AIRCRAFT[id];
  const pub = spec.published;

  function slowFlight() {
    const model = modelOf(id);
    const levers = model.reset({ latDeg: 0, lonDeg: 0, altM: 1500, headingDeg: 0, speedMs: 1.6 * pub.stallCleanKt * KT, onGround: false }, CALM);
    const input = controls({ throttle: levers.throttle, gearDown: levers.gearDown });
    return { model, input, start: model.telemetry(CALM) };
  }

  it('moves the flaps at a realistic rate, and they lower the stall speed to the published landing figure', () => {
    const { model, input, start } = slowFlight();
    const cleanStall = start.stallSpeedMs;
    // Clean stall speed for the actual mass, scaled from the published MTOW figure.
    expect(Math.abs(cleanStall / KT / (pub.stallCleanKt * Math.sqrt(spec.defaultMassKg / pub.mtowKg)) - 1)).toBeLessThan(0.01);
    input.flapIndex = spec.flaps.length - 1;
    let travel = 0;
    let previous = cleanStall;
    const end = fly(model, 60, input, CALM, 'assisted', (t, time) => {
      if (travel === 0 && t.flapPos >= 0.999) travel = time;
      // The stall speed only ever comes down as the flaps run out.
      expect(t.stallSpeedMs).toBeLessThanOrEqual(previous + 1e-9);
      previous = t.stallSpeedMs;
    });
    expect(end.crashed).toBeNull();
    expect(end.flapIndex).toBe(spec.flaps.length - 1);
    expect(end.flapPos).toBe(1);
    // Light aircraft: under 10 s. Airliners: half a minute through every detent.
    expect(travel).toBeGreaterThan(isJet(id) ? 20 : 4);
    expect(travel).toBeLessThan(isJet(id) ? 45 : 12);
    const landingStall = pub.stallLandingKt * Math.sqrt(spec.defaultMassKg / pub.stallLandingMassKg);
    expect(Math.abs(end.stallSpeedMs / KT / landingStall - 1)).toBeLessThan(0.01);
    expect(end.stalled).toBe(false);
  });

  it.runIf(spec.geometry.gearRetractable)('cycles the gear in several seconds, and the gear costs drag', () => {
    const { model, input, start } = slowFlight();
    expect(start.gearPos).toBe(0);
    input.gearDown = true;
    let travel = 0;
    fly(model, 30, input, CALM, 'assisted', (t, time) => {
      if (travel === 0 && t.gearPos >= 1) travel = time;
    });
    expect(travel).toBeGreaterThan(4);
    expect(travel).toBeLessThan(15);
    // Same speed, same height: more thrust needed with the wheels out.
    const tas = 1.6 * pub.stallCleanKt * KT;
    const up = model.solveTrim({ tasMs: tas, altEllipsoidM: 1500, gearDown: false, pathAngleRad: 0 }, CALM);
    const down = model.solveTrim({ tasMs: tas, altEllipsoidM: 1500, gearDown: true, pathAngleRad: 0 }, CALM);
    expect(down.dragCoefficient).toBeGreaterThan(up.dragCoefficient * 1.1);
    expect(down.throttle).toBeGreaterThan(up.throttle);
  });

  it.runIf(!spec.geometry.gearRetractable)('keeps its fixed gear down whatever the lever says', () => {
    const { model, input } = slowFlight();
    input.gearDown = false;
    const end = fly(model, 10, input, CALM, 'assisted');
    expect(end.gearPos).toBe(1);
  });

  it.runIf(spec.hasSpoilers)('extends the speedbrakes quickly; they kill lift and add drag, so the aircraft sinks', () => {
    const { model, input } = slowFlight();
    input.spoiler = 1;
    let travel = 0;
    const end = fly(model, 20, input, CALM, 'realistic', (t, time) => {
      if (travel === 0 && t.spoilerPos >= 1) travel = time;
    });
    expect(travel).toBeGreaterThan(0.5);
    expect(travel).toBeLessThan(3);
    expect(end.verticalSpeedMs).toBeLessThan(-3);
    expect(end.crashed).toBeNull();
  });

  it.runIf(!spec.hasSpoilers)('has no speedbrakes: the lever does nothing', () => {
    const { model, input, start } = slowFlight();
    input.spoiler = 1;
    const end = fly(model, 10, input, CALM, 'assisted');
    expect(end.spoilerPos).toBe(0);
    expect(Math.abs(end.altMslM - start.altMslM)).toBeLessThan(5);
  });

  it('trims in realistic mode: nose-up trim raises the nose and slows the aircraft, hands off', () => {
    const { model, input, start } = slowFlight();
    const initialTrim = model.state.pitchTrim;
    input.pitchTrim = 1;
    fly(model, 4, input, CALM, 'realistic');
    input.pitchTrim = 0;
    const trimPosition = model.state.pitchTrim;
    expect(trimPosition).toBeGreaterThan(initialTrim);
    // Averaged over two minutes (the phugoid the trim change sets off takes about a minute).
    let sum = 0;
    let n = 0;
    const end = fly(model, 120, input, CALM, 'realistic', (t) => {
      sum += t.iasMs;
      n++;
    });
    // The trim stays where it was left and the aircraft flies slower on average.
    expect(model.state.pitchTrim).toBeCloseTo(trimPosition, 6);
    expect(end.crashed).toBeNull();
    expect(sum / n).toBeLessThan(0.97 * start.iasMs);
  });
});
