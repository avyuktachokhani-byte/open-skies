/**
 * Performance acceptance tests: every figure is MEASURED by flying the simulation (fixed
 * 1/120 s steps through the public step() API) and compared with the published number in
 * src/sim/aircraft/data. The trim solver is only used to set up initial conditions and to
 * pick a speed to fly; no assertion is made on a formula the model was tuned with.
 */

import { describe, expect, it } from 'vitest';
import { AIRCRAFT, AIRCRAFT_IDS, CIVIL_AIRCRAFT_IDS, isaAtmosphere, tasFromCas, type AircraftId } from '@/sim';
import { FPM, FT, KT, controls, fly, isJet, modelOf } from './helpers';
import { CALM, GEOID, bestClimbTas, ceilingFt, flyClimb, flyJetMaxLevelMach, flyPistonCruise, flyStall } from './measure';

// =================================================================================================
// (1) Stall speeds
// =================================================================================================

describe.each(CIVIL_AIRCRAFT_IDS)('%s stall speeds (simulated power-off deceleration at 1 kt/s, realistic mode)', (id) => {
  const pub = AIRCRAFT[id].published;

  it.each([
    ['clean, at MTOW', 'clean', pub.stallCleanKt],
    ['landing configuration, at the published reference mass', 'landing', pub.stallLandingKt],
  ] as const)('%s: within 5 %% of the published speed, with warning and a definite break', (_label, config, publishedKt) => {
    const r = flyStall(id, config);
    expect(r.crashed).toBeNull();
    // The stall happened at all.
    expect(r.flagKt).toBeGreaterThan(0);
    // 1-g stall speed from the peak lift coefficient the aircraft actually reached.
    expect(Math.abs(r.vs1gKt / publishedKt - 1)).toBeLessThan(0.05);
    // The speed at which the wing actually let go during the deceleration.
    expect(Math.abs(r.flagKt / publishedKt - 1)).toBeLessThan(0.05);
    // Warning a few knots before the stall, not at it and not far above it.
    expect(r.warningKt).toBeGreaterThan(r.flagKt * 1.03);
    expect(r.warningKt).toBeLessThan(r.flagKt * 1.2);
    // An unmistakable break: lift is lost, the nose falls, the aircraft sinks.
    expect(r.minG).toBeLessThan(0.7);
    expect(r.pitchDropDeg).toBeGreaterThan(6);
    expect(r.sinkMs).toBeGreaterThan(8);
  });
});

// =================================================================================================
// (2) Cruise speed
// =================================================================================================

describe.each(CIVIL_AIRCRAFT_IDS.filter((id) => !isJet(id)))('%s cruise speed (simulated)', (id) => {
  const pub = AIRCRAFT[id].published;

  /**
   * At MTOW, at the published cruise altitude, the lever is set so that the engine delivers
   * the published power fraction (or wide open if the engine cannot reach it there: the
   * normally aspirated C172S makes 74.6 % at 8500 ft against the 75 % of the POH). The
   * aircraft then flies level (altitude held through the stick, assisted mode) for five
   * minutes; the stabilised true airspeed must be within 5 % of the published cruise speed.
   */
  it('stabilises within 5 % of the published cruise TAS at the published altitude and power', () => {
    const r = flyPistonCruise(id);
    expect(r.crashed).toBeNull();
    // The engine really is at the published power (within 2 % of rated).
    expect(Math.abs(r.enginePower - (pub.cruisePowerFraction as number))).toBeLessThan(0.02);
    // Level and stabilised.
    expect(Math.abs(r.altErrorM)).toBeLessThan(10);
    expect(Math.abs(r.lastMinuteDriftKt)).toBeLessThan(0.5);
    expect(Math.abs(r.tasKt / pub.cruiseKtas - 1)).toBeLessThan(0.05);
  });
});

describe.each(AIRCRAFT_IDS.filter(isJet))('%s cruise speed (simulated)', (id) => {
  const pub = AIRCRAFT[id].published;
  const altMsl = pub.cruiseAltFt * FT;
  const cruiseMach = pub.cruiseMach as number;

  /**
   * A jet's published cruise is a Mach number the crew selects, not a full-power speed, so
   * "within 5 %" is checked from both sides at the default mass (80 % of MTOW; at MTOW these
   * types cannot yet reach their final cruise level, in the simulation as in reality):
   *  (a) the published cruise point is a real, sustainable condition: trimmed there, the
   *      aircraft holds Mach and altitude hands-off with the thrust lever between 55 % and 92 %
   *      (a realistic margin: neither idling nor flat out);
   *  (b) the fastest level flight the aircraft can sustain at that altitude at full thrust is
   *      above the published cruise Mach, within 5 % of it, and below MMO.
   */
  it('holds the published cruise Mach at the published altitude with a realistic thrust margin', () => {
    const model = modelOf(id);
    const levers = model.reset(
      { latDeg: 0, lonDeg: 0, altM: altMsl + GEOID, headingDeg: 90, speedMs: cruiseMach * isaAtmosphere(altMsl).speedOfSoundMs, onGround: false },
      CALM,
    );
    expect(levers.throttle).toBeGreaterThan(0.55);
    expect(levers.throttle).toBeLessThan(0.92);
    const input = controls({ throttle: levers.throttle, gearDown: levers.gearDown, flapIndex: levers.flapIndex });
    const end = fly(model, 180, input, CALM, 'assisted');
    expect(model.state.crashed).toBeNull();
    expect(Math.abs(end.mach - cruiseMach)).toBeLessThan(0.005);
    expect(Math.abs(end.altMslM - altMsl)).toBeLessThan(30);
    expect(Math.abs(end.tasMs / KT / pub.cruiseKtas - 1)).toBeLessThan(0.01);
    expect(end.overspeed).toBe(false);
    expect(end.stallWarning).toBe(false);
  });

  it('tops out in level flight at full thrust between the published cruise Mach and +5 % / MMO', () => {
    const r = flyJetMaxLevelMach(id);
    expect(r.crashed).toBeNull();
    expect(Math.abs(r.altErrorM)).toBeLessThan(30);
    expect(Math.abs(r.lastMinuteDriftMach)).toBeLessThan(0.002);
    expect(r.mach).toBeGreaterThan(cruiseMach);
    expect(r.mach).toBeLessThan(cruiseMach * 1.05);
    expect(r.mach).toBeLessThan(pub.mmo as number);
    expect(r.overspeed).toBe(false);
  });
});

// =================================================================================================
// (3) Rate of climb and (4) service ceiling
// =================================================================================================

describe.each(CIVIL_AIRCRAFT_IDS.filter((id) => !isJet(id)))('%s climb (simulated)', (id) => {
  const pub = AIRCRAFT[id].published;

  it('climbs at MTOW from sea level at its best-rate speed within 15 % of the published rate', () => {
    const tasMs = bestClimbTas(id, pub.mtowKg, 0);
    const r = flyClimb(id, { massKg: pub.mtowKg, altMslM: 0, tasMs });
    expect(r.crashed).toBeNull();
    // A steady climb, not a zoom.
    expect(Math.abs(r.tasDrift)).toBeLessThan(0.02);
    expect(Math.abs(r.rocMs / FPM / pub.climbRateFpm - 1)).toBeLessThan(0.15);
  });
});

describe('c172s service ceiling (simulated)', () => {
  const pub = AIRCRAFT.c172s.published;

  /** Service ceiling of a piston aircraft: the altitude where the best rate of climb at MTOW has fallen to 100 ft/min (POH definition). */
  it('has its 100 ft/min ceiling within 10 % of the published 14 000 ft', () => {
    const rocAt = (alt: number) => flyClimb('c172s', { massKg: pub.mtowKg, altMslM: alt, tasMs: bestClimbTas('c172s', pub.mtowKg, alt) }).rocMs;
    const ceiling = ceilingFt(rocAt, 100, 0.5 * pub.serviceCeilingFt, 1.5 * pub.serviceCeilingFt);
    expect(Math.abs(ceiling / pub.serviceCeilingFt - 1)).toBeLessThan(0.1);
  });
});

describe('da62 ceiling (simulated)', () => {
  const pub = AIRCRAFT.da62.published;

  /**
   * CONFLICT WITH THE PUBLISHED FIGURE, stated rather than hidden: Diamond's 20 000 ft is the
   * CERTIFIED maximum operating altitude ("certified service ceiling", EASA TCDS), not the
   * altitude where the climb rate falls to 100 ft/min. With both turbocharged engines holding
   * 95 % power to 14 000 ft (Diamond's own maximum-speed altitude), a 100 ft/min performance
   * ceiling near 20 000 ft is not physically compatible with the published 1028 ft/min
   * sea-level climb and 192 KTAS at 14 000 ft. So this test does NOT claim "within 10 %".
   * It asserts what is true of the real aircraft: it can still climb at its certified ceiling,
   * and the climb rate has fallen substantially from the sea-level value by then.
   */
  it('can reach its certified 20 000 ft ceiling (still climbing there, at a reduced rate)', () => {
    const alt = pub.serviceCeilingFt * FT;
    const atCeiling = flyClimb('da62', { massKg: pub.mtowKg, altMslM: alt, tasMs: bestClimbTas('da62', pub.mtowKg, alt) });
    expect(atCeiling.crashed).toBeNull();
    expect(atCeiling.rocMs / FPM).toBeGreaterThan(100);
    expect(atCeiling.rocMs / FPM).toBeLessThan(0.75 * pub.climbRateFpm);
  });
});

/**
 * Jet climb figures in the data are EUROCONTROL "initial climb (to 5000 ft)" values, quoted
 * at a stated indicated airspeed in the take-off / departure configuration, not a clean
 * best-rate climb. They are therefore reproduced at the condition they are quoted for:
 * MTOW, sea level ISA, gear up, full rated thrust, the quoted IAS and the high-lift setting a
 * crew has at that speed.
 */
const JET_INITIAL_CLIMB: Partial<Record<AircraftId, { iasKt: number; flapLabel: string }>> = {
  a320neo: { iasKt: 175, flapLabel: '1+F' },
  b789: { iasKt: 190, flapLabel: '5' },
  a359: { iasKt: 220, flapLabel: '1' },
};

describe.each(AIRCRAFT_IDS.filter(isJet))('%s climb and ceiling (simulated)', (id) => {
  const spec = AIRCRAFT[id];
  const pub = spec.published;

  it('climbs at MTOW from sea level within 15 % of the published initial climb rate', () => {
    const condition = JET_INITIAL_CLIMB[id];
    if (!condition) throw new Error(`no initial-climb condition for ${id}`);
    const flapIndex = spec.flaps.findIndex((f) => f.label === condition.flapLabel);
    expect(flapIndex).toBeGreaterThan(0);
    const r = flyClimb(id, { massKg: pub.mtowKg, altMslM: 0, tasMs: condition.iasKt * KT, flapIndex });
    expect(r.crashed).toBeNull();
    expect(Math.abs(r.tasDrift)).toBeLessThan(0.02);
    expect(Math.abs(r.rocMs / FPM / pub.climbRateFpm - 1)).toBeLessThan(0.15);
  });

  /**
   * Jet ceiling: the altitude where the rate of climb at the cruise Mach number and full
   * thrust has fallen to 300 ft/min (the usual "cruise ceiling" criterion; the certified
   * maximum operating altitudes in the data are close to it at typical weights). Flown at
   * the default mass (80 % of MTOW).
   */
  it('has its 300 ft/min cruise ceiling within 10 % of the published ceiling', () => {
    const mach = pub.cruiseMach as number;
    const rocAt = (alt: number) =>
      flyClimb(id, { massKg: spec.defaultMassKg, altMslM: alt, tasMs: mach * isaAtmosphere(alt).speedOfSoundMs }).rocMs;
    const ceiling = ceilingFt(rocAt, 300, 0.7 * pub.serviceCeilingFt, 1.3 * pub.serviceCeilingFt);
    expect(Math.abs(ceiling / pub.serviceCeilingFt - 1)).toBeLessThan(0.1);
  });
});

// =================================================================================================
// (5) Overspeed flag
// =================================================================================================

describe.each(CIVIL_AIRCRAFT_IDS)('%s overspeed warning', (id) => {
  const pub = AIRCRAFT[id].published;

  it('is off just below Vne / Vmo and on just above it', () => {
    const model = modelOf(id);
    for (const [factor, expected] of [
      [0.98, false],
      [1.02, true],
    ] as const) {
      model.reset(
        { latDeg: 0, lonDeg: 0, altM: 1000 + GEOID, headingDeg: 0, speedMs: tasFromCas(factor * pub.maxSpeedKt * KT, 1000), onGround: false },
        CALM,
      );
      const t = model.telemetry(CALM);
      expect(t.iasMs / KT / pub.maxSpeedKt).toBeCloseTo(factor, 3);
      expect(t.overspeed).toBe(expected);
    }
  });

  it.runIf(pub.mmo !== undefined)('is off just below MMO and on just above it, at an altitude where Vmo is not reached', () => {
    const model = modelOf(id);
    const alt = 11500;
    const soundSpeed = isaAtmosphere(alt).speedOfSoundMs;
    for (const [factor, expected] of [
      [0.99, false],
      [1.01, true],
    ] as const) {
      model.reset(
        { latDeg: 0, lonDeg: 0, altM: alt + GEOID, headingDeg: 0, speedMs: factor * (pub.mmo as number) * soundSpeed, onGround: false },
        CALM,
      );
      const t = model.telemetry(CALM);
      expect(t.iasMs / KT).toBeLessThan(pub.maxSpeedKt);
      expect(t.overspeed).toBe(expected);
    }
  });

  it('comes on in a full-power dive as the airspeed crosses the limit', () => {
    const model = modelOf(id);
    const start = 0.85 * pub.maxSpeedKt * KT;
    model.reset({ latDeg: 0, lonDeg: 0, altM: 3000 + GEOID, headingDeg: 0, speedMs: tasFromCas(start, 3000), onGround: false }, CALM);
    const input = controls({ throttle: 1, pitch: -1, gearDown: false });
    let lastOffKt = 0;
    let firstOnKt = 0;
    fly(model, 90, input, CALM, 'assisted', (t) => {
      const exceeded = t.iasMs > pub.maxSpeedKt * KT || t.mach > (pub.mmo ?? Infinity);
      expect(t.overspeed).toBe(exceeded);
      if (!t.overspeed) lastOffKt = t.iasMs / KT;
      else if (firstOnKt === 0) firstOnKt = t.iasMs / KT;
      return firstOnKt === 0 || t.iasMs < 1.01 * pub.maxSpeedKt * KT;
    });
    expect(model.state.crashed).toBeNull();
    expect(firstOnKt).toBeGreaterThan(0);
    expect(lastOffKt).toBeLessThanOrEqual(pub.maxSpeedKt);
    expect(firstOnKt).toBeGreaterThan(pub.maxSpeedKt);
    expect(firstOnKt).toBeLessThan(pub.maxSpeedKt + 1);
  });
});
