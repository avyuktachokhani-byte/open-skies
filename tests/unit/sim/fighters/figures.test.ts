/**
 * The five fighters against their published figures (design.md 11.2; JETS.md: max Mach at
 * altitude, sea-level maximum speed, ceiling, approach speed, g limiter +-0.2 g, AoA limiter
 * +-1 deg, climb, roll rate, take-off distance). Published values are read from the data files
 * (src/sim/aircraft/data/<id>.ts, sources and reliability grades there).
 *
 * FIT = the model was fitted to the figure (a regression check); IND = an independent prediction.
 * A figure the model misses is kept as a test of its own, named "MISS", that pins the simulated
 * value (so a change is noticed) and states the published one; the report gives the reasons.
 *
 * Definitions used here (design.md 11.1 where it applies):
 *  - max level Mach / sea-level speed: trim solver, full lever (maximum afterburner), clean,
 *    default mass;
 *  - service ceiling (design.md 11.1): the height at which the best steady climb at full lever
 *    (maximum afterburner), Mach 0.3-1.6, default mass, is 100 ft/min. JETS-DRY tolerance: the
 *    Su-27 within 5 % of 18 500 m; the others in [published, 1.10 x published], or up to a higher
 *    figure from an opened source (the Typhoon's 20 000 m maximum flight altitude, WPTY). The model's
 *    maximum-power ceilings are 18-42 % above the published figures and outside those bands; they
 *    are pinned as MISS (the report gives the afterburner thrust cut each would need). The US
 *    figures are published as lower bounds ("above 50,000 feet"), which the model meets (tested);
 *  - dry (MIL) level Mach (JETS-DRY): the lever at the MIL detent, clean, default mass, the first
 *    level Mach reached by accelerating from Mach 0.8 at 36 089 ft (trim solver; checked in the time
 *    domain below), and the highest level Mach at sea level;
 *  - initial climb: best steady rate of climb at sea level, full lever, default mass, M <= 1.6 (0.001 Mach steps);
 *  - approach: calibrated airspeed of a 3-degree trimmed descent, gear down, at the published
 *    angle of attack and mass.
 */

import { describe, expect, it } from 'vitest';
import { AIRCRAFT, RigidBodyFlightModel, isaAtmosphere, machFromCas, type AircraftId } from '@/sim';
import { FIGHTER_IDS } from '@/sim/types';
import { FT, KT } from '../helpers';
import { CALM, GEOID } from '../measure';
import {
  aoaLimitPull,
  approachCasKt,
  bestClimb,
  ceilingFt,
  detentOf,
  energyClimbTimeS,
  flyFighterTakeoff,
  gLimitPull,
  highestLevelMach,
  levelAccelTimeS,
  levelMachFromBelow,
  maxLevelMach,
  maxLevelSpeedSlKt,
  maxRollRate,
  modelAt,
  settledLevelMach,
  trimAt,
} from './measure';

function published(id: AircraftId) {
  const fighter = AIRCRAFT[id].published.fighter;
  if (fighter === undefined) throw new Error(`${id} is not a fighter`);
  return { ...AIRCRAFT[id].published, fighter };
}

function flapIndex(id: AircraftId, label: string): number {
  const index = AIRCRAFT[id].flaps.findIndex((f) => f.label === label);
  if (index < 0) throw new Error(`${id}: no flap detent ${label}`);
  return index;
}

/**
 * Lowest calibrated airspeed (kt) at which the trim solver finds steady flight at sea level with
 * the gear down, in a flap configuration, at a fixed lever: the 1-g speed at the lift peak (stall
 * speed, power off with lever 0). The control laws' AoA limits are not involved (the trim solver
 * works on the airframe).
 */
function liftPeakCasKt(id: AircraftId, massKg: number, flap: number, lever: number): number {
  const model = modelAt(id, massKg);
  const air = isaAtmosphere(0);
  const flies = (kcas: number) => trimAt(model, machFromCas(kcas * KT, air.pressurePa), 0, { flapIndex: flap, gearDown: true, throttle: lever }).converged;
  let lo = 50;
  let hi = 300;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (flies(mid)) hi = mid;
    else lo = mid;
  }
  return hi;
}

/** |simulated / published - 1| <= tolerance. */
function expectWithin(simulated: number, publishedValue: number, tolerance: number): void {
  expect(Math.abs(simulated / publishedValue - 1)).toBeLessThanOrEqual(tolerance);
}

/** A miss, pinned at the value the model gives today (+-2 %) so that a change is seen. */
function expectPinned(simulated: number, pinned: number): void {
  expectWithin(simulated, pinned, 0.02);
}

const ceilingMax = (id: AircraftId) => ceilingFt(id, 100, 1, 1.6);
// The climb rate has a sharp peak just below the transonic drag rise: a 0.001 Mach grid finds it (0.02 misses up to 7 %).
const initialClimbFpm = (id: AircraftId) => bestClimb(id, 0, 1, 1.6, undefined, 0.001).fpm;

describe('f16c', () => {
  const pub = published('f16c');
  it('FIT max Mach 2.05 at 40 000 ft (WPF16, B): within 5 %', () => {
    expectWithin(maxLevelMach('f16c', pub.fighter.maxMachAltFt ?? 40000), pub.fighter.maxMach, 0.05);
  });
  it('FIT sea-level maximum speed 800 kt (WPF16, B): within 5 %', () => {
    expectWithin(maxLevelSpeedSlKt('f16c'), pub.fighter.maxSeaLevelKtas ?? Number.NaN, 0.05);
  });
  it('MISS service ceiling 50 000 ft (WPF16, B; USAF "above 50,000 feet"), target 50 000-55 000 ft: at maximum power simulated about 71 100 ft (+42 %); the lower bound is met', () => {
    const ceiling = ceilingMax('f16c');
    expect(ceiling).toBeGreaterThanOrEqual(pub.serviceCeilingFt);
    expectPinned(ceiling, 71084);
  });
  it('MISS initial climb 50 000 ft/min (AWF16, C, conditions not stated): simulated about 65 600 ft/min at Mach 0.98 (+31 %)', () => {
    expectPinned(initialClimbFpm('f16c'), 65564);
    expect(pub.climbRateFpm).toBe(50000);
  });
  it('IND g limit +9 (TP1538, A): +-0.2 g at M0.9, 15 000 ft; negative limit (ESTIMATE -3) enforced', () => {
    const up = gLimitPull('f16c', 0.9, 15000, 1);
    expect(Math.abs(up.maxG - pub.fighter.gLimitPos)).toBeLessThanOrEqual(0.2);
    const down = gLimitPull('f16c', 0.9, 15000, -1);
    expect(Math.abs(down.minG - -3)).toBeLessThanOrEqual(0.35);
    expect(up.crashed).toBeNull();
    expect(down.crashed).toBeNull();
  });
  it('IND AoA limit 25 deg (TP1538, A): +-1 deg with full aft stick from 250 KCAS at idle', () => {
    const pull = aoaLimitPull('f16c');
    expect(Math.abs(pull.peak - (pub.fighter.aoaLimitDeg ?? Number.NaN))).toBeLessThanOrEqual(1);
    expect(Math.abs(pull.held - (pub.fighter.aoaLimitDeg ?? Number.NaN))).toBeLessThanOrEqual(1);
  });
  it('IND roll rate 324 deg/s (C1SV, A): within 15 % at 350 KCAS, 15 000 ft', () => {
    expectWithin(maxRollRate('f16c', 350, 15000).peakDegS, pub.fighter.rollRateDegS ?? Number.NaN, 0.15);
  });
  it('IND approach AoA 13 deg (DASH1F16, C) gives 150-165 kt at 12 000 kg; MISS at 10 000 kg (about 141 kt)', () => {
    const auto = flapIndex('f16c', 'AUTO');
    const heavy = approachCasKt('f16c', 12000, pub.fighter.approach?.aoaDeg ?? 13, auto);
    expect(heavy).toBeGreaterThanOrEqual(150);
    expect(heavy).toBeLessThanOrEqual(165);
    expectPinned(approachCasKt('f16c', 10000, 13, auto), 141.3);
  });
  it('MISS take-off ground roll 1 750 ft = 533 m (AWF16, C; F-16A with 4 000 lb of stores, conditions not stated): simulated about 339 m clean at default mass, full afterburner', () => {
    const run = flyFighterTakeoff('f16c', { lever: 1, rotateKcas: 140 });
    expect(run.crashed).toBeNull();
    expectPinned(run.groundRollM, 339);
    expect(pub.fighter.takeoff?.groundRollM).toBe(533);
  });
});

describe('fa18e', () => {
  const pub = published('fa18e');
  it('FIT max Mach 1.8 at 40 000 ft (WPSH, B): within 5 %', () => {
    expectWithin(maxLevelMach('fa18e', 40000), pub.fighter.maxMach, 0.05);
  });
  it('FIT sea-level maximum speed Mach 1.06 = 700 kt (WPSH, B, from the Navy SAC): within 5 %', () => {
    expect(pub.fighter.maxSeaLevelKtas).toBe(700);
    expectWithin(maxLevelSpeedSlKt('fa18e'), pub.fighter.maxSeaLevelKtas ?? Number.NaN, 0.05);
  });
  it('MISS service ceiling 50 000 ft (AWSH, B; WPSH 52 300 ft), target 50 000-55 000 ft: at maximum power simulated about 61 400 ft (+23 %); the 50 000 ft lower bound is met', () => {
    const ceiling = ceilingMax('fa18e');
    expect(ceiling).toBeGreaterThanOrEqual(pub.serviceCeilingFt);
    expectPinned(ceiling, 61416);
  });
  it('IND initial climb 44 882 ft/min (WPSH, C, conditions not stated): within 15 %', () => {
    expectWithin(initialClimbFpm('fa18e'), pub.climbRateFpm, 0.15);
  });
  it('IND g limit 7.5 g up to 19 140 kg, 5.5 g at MTOW (FI2000, B): +-0.2 g', () => {
    expect(Math.abs(gLimitPull('fa18e', 0.9, 15000, 1, 5, 16000).maxG - 7.5)).toBeLessThanOrEqual(0.2);
    expect(Math.abs(gLimitPull('fa18e', 0.9, 15000, 1, 5, pub.mtowKg).maxG - 5.5)).toBeLessThanOrEqual(0.2);
    // Negative limit not published (ESTIMATE -3): enforced.
    expect(Math.abs(gLimitPull('fa18e', 0.9, 15000, -1).minG - -3)).toBeLessThanOrEqual(0.35);
  });
  it('IND maximum AoA with full aft stick 48 deg (FI2000/FI2013, B): +-1 deg', () => {
    const pull = aoaLimitPull('fa18e');
    expect(Math.abs(pull.peak - 48)).toBeLessThanOrEqual(1);
    expect(Math.abs(pull.held - 48)).toBeLessThanOrEqual(1);
  });
  it('IND roll rate 225 deg/s (FI2000, B) and 360 deg in under 2 s at 240 and 360 KIAS, 15 000 ft: within 15 %', () => {
    expectWithin(maxRollRate('fa18e', 350, 15000).peakDegS, pub.fighter.rollRateDegS ?? Number.NaN, 0.15);
    expect(maxRollRate('fa18e', 240, 15000).time360S).toBeLessThanOrEqual(2 * 1.15);
    expect(maxRollRate('fa18e', 360, 15000).time360S).toBeLessThanOrEqual(2 * 1.15);
  });
  it('FIT approach 121 kt at 15 590 kg, FULL, 8.1 deg (FI2000, B): within 5 %', () => {
    const approach = pub.fighter.approach;
    expect(approach?.kcas).toBe(121);
    expectWithin(approachCasKt('fa18e', approach?.massKg ?? Number.NaN, approach?.aoaDeg ?? Number.NaN, flapIndex('fa18e', 'FULL')), 121, 0.05);
  });
  it('IND approach with HALF flaps 132 kt at 16 340 kg, 8.1 deg (FI2000): within 5 %', () => {
    expectWithin(approachCasKt('fa18e', 16340, 8.1, flapIndex('fa18e', 'HALF')), 132, 0.05);
  });
  it('MISS take-off 365 m ground roll, 13 s (FI2000, B; F model, 16 000 kg, max AB, HALF, 8 kt headwind, rotate 120 kt): simulated about 259 m, 8.5 s', () => {
    const takeoff = pub.fighter.takeoff;
    const run = flyFighterTakeoff('fa18e', { massKg: takeoff?.massKg, flapIndex: flapIndex('fa18e', 'HALF'), lever: 1, rotateKcas: takeoff?.rotateKcas ?? 120, headwindKt: takeoff?.headwindKt });
    expect(run.crashed).toBeNull();
    expectPinned(run.groundRollM, 259);
    expect(takeoff?.groundRollM).toBe(365);
  });
});

describe('f35a', () => {
  const pub = published('f35a');
  it('FIT max Mach 1.6 (LMFF20, A), altitude not published: the highest level Mach between 30 000 and 45 000 ft, within 5 %', () => {
    const best = Math.max(...[30000, 35000, 40000, 45000].map((alt) => maxLevelMach('f35a', alt)));
    expectWithin(best, pub.fighter.maxMach, 0.05);
  });
  it('data: maximum airspeed 700 KCAS (FI2013, B) raises the overspeed flag', () => {
    for (const [kcas, flag] of [
      [690, false],
      [710, true],
    ] as const) {
      const model = new RigidBodyFlightModel(AIRCRAFT.f35a);
      const air = isaAtmosphere(3000);
      const tas = machFromCas(kcas * KT, air.pressurePa) * air.speedOfSoundMs;
      model.reset({ latDeg: 0, lonDeg: 0, altM: 3000 + GEOID, headingDeg: 0, speedMs: tas, onGround: false }, CALM);
      expect(model.telemetry(CALM).overspeed).toBe(flag);
    }
  });
  it('FIT sea-level speed Mach 1.06 = 700 kt (WPF35, B; the same number as the 700 KCAS limit, FI2013): within 5 % (fitted with the dry Mach 1.2 below)', () => {
    expect(pub.maxSpeedKt).toBe(700);
    expectWithin(maxLevelSpeedSlKt('f35a'), 700, 0.05);
  });
  it('MISS service ceiling 50 000 ft (WPF35, B; "above 50,000 ft"), target 50 000-55 000 ft: at maximum power simulated about 59 800 ft (+20 %); the lower bound is met', () => {
    const ceiling = ceilingMax('f35a');
    expect(ceiling).toBeGreaterThanOrEqual(pub.serviceCeilingFt);
    expectPinned(ceiling, 59805);
  });
  it('IND g limit +9 (LMFF20, A): +-0.2 g; negative (ESTIMATE -3) enforced', () => {
    expect(Math.abs(gLimitPull('f35a', 0.9, 15000, 1).maxG - pub.fighter.gLimitPos)).toBeLessThanOrEqual(0.2);
    expect(Math.abs(gLimitPull('f35a', 0.9, 15000, -1).minG - -3)).toBeLessThanOrEqual(0.35);
  });
  it('IND AoA limit 50 deg (FI2013, B): +-1 deg', () => {
    const pull = aoaLimitPull('f35a');
    expect(Math.abs(pull.peak - 50)).toBeLessThanOrEqual(1);
    expect(Math.abs(pull.held - 50)).toBeLessThanOrEqual(1);
  });
});

describe('typhoon', () => {
  const pub = published('typhoon');
  it('FIT max Mach 2.0 (EFTG13, A) at 11 000 m (AWTY, B): within 5 %', () => {
    expectWithin(maxLevelMach('typhoon', pub.fighter.maxMachAltFt ?? 36089), pub.fighter.maxMach, 0.05);
  });
  it('FIT sea-level maximum speed 1 530 km/h (WPTY, C): within 5 %', () => {
    expectWithin(maxLevelSpeedSlKt('typhoon'), pub.fighter.maxSeaLevelKtas ?? Number.NaN, 0.05);
  });
  it('MISS service ceiling 55 000 ft (EFTG13, A, "> 55,000 ft"; WPTY, B, maximum flight altitude 20 000 m = 65 600 ft), target 55 000-65 600 ft: at maximum power simulated about 73 700 ft (+34 %, +12 % over 65 600 ft); the lower bound is met', () => {
    const ceiling = ceilingMax('typhoon');
    expect(ceiling).toBeGreaterThanOrEqual(pub.serviceCeilingFt);
    expectPinned(ceiling, 73721);
  });
  it('IND initial climb 315 m/s (WPTY, C): within 15 %', () => {
    expectWithin(initialClimbFpm('typhoon'), pub.climbRateFpm, 0.15);
  });
  it('IND g limits +9 / -3 (EFTG13, A): +-0.2 g', () => {
    expect(Math.abs(gLimitPull('typhoon', 0.9, 15000, 1).maxG - 9)).toBeLessThanOrEqual(0.2);
    expect(Math.abs(gLimitPull('typhoon', 0.9, 15000, -1).minG - -3)).toBeLessThanOrEqual(0.2);
  });
  it('IND AoA limit: 25 deg used (published 25-32 deg, FI2013, C): +-1 deg', () => {
    const pull = aoaLimitPull('typhoon');
    expect(Math.abs(pull.peak - 25)).toBeLessThanOrEqual(1);
    expect(Math.abs(pull.held - 25)).toBeLessThanOrEqual(1);
  });
  it('IND roll rate "in excess of 200 deg/s" (FDN1998, B): at least 200 deg/s', () => {
    expect(maxRollRate('typhoon', 350, 15000).peakDegS).toBeGreaterThanOrEqual(200);
  });
  it('IND brakes off to lift-off under 8 s (EFTG13, A): at most 9.2 s, full lever, default mass', () => {
    const run = flyFighterTakeoff('typhoon', { lever: 1, rotateKcas: 130 });
    expect(run.crashed).toBeNull();
    expect(run.liftoffTimeS).toBeLessThanOrEqual(9.2);
  });
  it('IND reheat unstick 159 kt after rotating at 125 kt (FI2007, B; two-seater with about 5 000 kg of fuel, about 16 000 kg DERIVED): within 15 %', () => {
    const run = flyFighterTakeoff('typhoon', { massKg: 16000, lever: 1, rotateKcas: 125 });
    expect(run.crashed).toBeNull();
    expectWithin(run.liftoffKcas, 159, 0.15);
  });
  it('IND dry-power take-off airborne in about 500 m after rotating at 145 kt (FI2007, B; about 16 000 kg DERIVED): within 15 %', () => {
    const run = flyFighterTakeoff('typhoon', { massKg: 16000, lever: detentOf('typhoon'), rotateKcas: 145 });
    expect(run.crashed).toBeNull();
    expectWithin(run.groundRollM, 500, 0.15);
  });
  it('IND at low level, 200 kt to Mach 1.0 in under 30 s (EFTG13, A; with a full air-to-air missile fit): clean, 1 000 ft, full lever', () => {
    expect(levelAccelTimeS('typhoon', 1000, 200, 1.0)).toBeLessThan(30);
  });
  it('IND brakes off to 35 000 ft and Mach 1.5 in under 2.5 min (EFTG13, A; with a full air-to-air missile fit): flown take-off plus the minimum-time energy climb, clean, full lever', () => {
    const run = flyFighterTakeoff('typhoon', { lever: 1, rotateKcas: 130 });
    expect(run.crashed).toBeNull();
    const climb = energyClimbTimeS('typhoon', { altFt: 0, tasMs: run.liftoffKcas * KT }, { altFt: 35000, mach: 1.5 });
    expect(run.liftoffTimeS + climb).toBeLessThan(150);
  });
});

describe('su27', () => {
  const pub = published('su27');
  it('FIT max Mach 2.35 at 11 000 m (RUWP27, B): within 5 %', () => {
    expectWithin(maxLevelMach('su27', pub.fighter.maxMachAltFt ?? 36089), pub.fighter.maxMach, 0.05);
  });
  it('FIT sea-level maximum speed 1 400 km/h (DCS27, B): within 5 %', () => {
    expectWithin(maxLevelSpeedSlKt('su27'), pub.fighter.maxSeaLevelKtas ?? Number.NaN, 0.05);
  });
  it('MISS practical ceiling 18 500 m = 60 700 ft (RUWP27, B; a maximum-power figure, climb 0.5 m/s by the Russian definition, RUWPCEIL, B), target within 5 %: simulated about 71 500 ft (+18 %) with the best climb at the Mach 1.6 end of the range; with the range opened to Mach 2.2 about 74 800 ft at Mach 1.74 (+23 %)', () => {
    expectPinned(ceilingMax('su27'), 71465);
    expectPinned(ceilingFt('su27', 100, 1, 2.2), 74824);
    expect(pub.serviceCeilingFt * FT).toBeCloseTo(18500, -1);
  });
  it('IND climb 300 m/s (RUWP27, B; condition not stated): within 15 %', () => {
    expectWithin(initialClimbFpm('su27'), pub.climbRateFpm, 0.15);
  });
  it('IND g limit 9 (RUWP27, B) by the limiting system: +-0.2 g; negative (ESTIMATE -3) enforced', () => {
    expect(Math.abs(gLimitPull('su27', 0.9, 15000, 1).maxG - 9)).toBeLessThanOrEqual(0.2);
    expect(Math.abs(gLimitPull('su27', 0.9, 15000, -1).minG - -3)).toBeLessThanOrEqual(0.35);
  });
  it('IND AoA limit 26 deg (SUSNIP, C): +-1 deg', () => {
    const pull = aoaLimitPull('su27');
    expect(Math.abs(pull.peak - 26)).toBeLessThanOrEqual(1);
    expect(Math.abs(pull.held - 26)).toBeLessThanOrEqual(1);
  });
  it('IND landing speed 225-240 km/h (RUWP27, B): inside [0.95 x 225, 1.05 x 240] km/h at 21 000 and 18 000 kg (touchdown AoA 12 deg, ESTIMATE)', () => {
    const [lo, hi] = pub.fighter.touchdownKcas ?? [Number.NaN, Number.NaN];
    for (const mass of [21000, 18000]) {
      const kcas = approachCasKt('su27', mass, 12, 0);
      expect(kcas).toBeGreaterThanOrEqual(0.95 * lo);
      expect(kcas).toBeLessThanOrEqual(1.05 * hi);
    }
  });
  it('IND take-off run 450 m (DCS27, B; 23 430 kg; Fomin 650-800 m): within 15 % at full lever', () => {
    const takeoff = pub.fighter.takeoff;
    const run = flyFighterTakeoff('su27', { massKg: takeoff?.massKg, lever: 1, rotateKcas: 140 });
    expect(run.crashed).toBeNull();
    expect(takeoff?.groundRollM).toBe(450);
    expectWithin(run.groundRollM, 450, 0.15);
  });
  it('FIT stall speed 200 km/h (RUWP27, B; mass not stated, the 21 000 kg landing mass assumed): the 1-g lift-peak speed at idle with the gear down, within 5 %', () => {
    expectWithin(liftPeakCasKt('su27', 21000, 0, 0), 200 / 1.852, 0.05);
  });
  it('IND roll rate peaks between 550 and 850 km/h IAS (DCS manual, secondary), sweep 400-900 km/h at 10 000 ft', () => {
    let best = 0;
    let bestKmh = 0;
    for (let kmh = 400; kmh <= 900; kmh += 50) {
      const rate = maxRollRate('su27', kmh / 1.852, 10000).peakDegS;
      if (rate > best) {
        best = rate;
        bestKmh = kmh;
      }
    }
    expect(bestKmh).toBeGreaterThanOrEqual(550);
    expect(bestKmh).toBeLessThanOrEqual(850);
  });
});

describe('overspeed warning at the published top speed', () => {
  // The Su-27 is left out on purpose: its two published top speeds conflict (Mach 2.35 at 11 000 m
  // is about 809 KCAS, above the 756 KCAS of the 1 400 km/h sea-level figure; su27.ts).
  it.each([
    ['f16c', 40000],
    ['fa18e', 40000],
    ['f35a', 36089],
    ['typhoon', 36089],
  ] as [AircraftId, number][])('%s: off at its own level top speed at %i ft, on 0.03 above its Mach limit', (id, altFt) => {
    const pub = published(id);
    const air = isaAtmosphere(altFt * FT);
    const flag = (mach: number) => {
      const model = new RigidBodyFlightModel(AIRCRAFT[id]);
      model.reset({ latDeg: 0, lonDeg: 0, altM: altFt * FT + GEOID, headingDeg: 0, speedMs: mach * air.speedOfSoundMs, onGround: false }, CALM);
      return model.telemetry(CALM).overspeed;
    };
    expect(flag(maxLevelMach(id, altFt))).toBe(false);
    expect(flag((pub.mmo ?? Number.NaN) + 0.03)).toBe(true);
  });
});

describe('dry (MIL) level Mach, clean, default mass (JETS-DRY)', () => {
  const TROPOPAUSE_FT = 36089;
  const dry36 = (id: AircraftId) => levelMachFromBelow(id, TROPOPAUSE_FT, detentOf(id), 0.8);
  it('typhoon: FIT supercruise Mach 1.5 (WPTY and WPSC, B: the manufacturer\'s figure, "with an air superiority missile load"; flown clean here): within 5 % at 36 089 ft from M0.8', () => {
    expectWithin(dry36('typhoon'), 1.5, 0.05);
  });
  it('f35a: FIT Mach 1.2 without afterburner (AFA2012, B: "can maintain Mach 1.2 for a dash of 150 miles without using fuel-gulping afterburners"): at least 1.2 and at most 8 % above it at 36 089 ft from M0.8', () => {
    const mach = dry36('f35a');
    expect(mach).toBeGreaterThanOrEqual(1.2);
    expect(mach).toBeLessThanOrEqual(1.2 * 1.08);
  });
  // Sea level to 50 000 ft in 2 500 ft steps, and the tropopause.
  const DRY_ALTITUDES_FT = [...Array.from({ length: 21 }, (_, i) => i * 2500), TROPOPAUSE_FT];
  it.each(['fa18e', 'su27'] as AircraftId[])(
    '%s: FIT below Mach 1.00 at MIL at every altitude from sea level to 50 000 ft (2 500 ft steps and 36 089 ft), at the default mass and at empty + 1 t: the level Mach from M0.8 at 36 089 ft and the highest level Mach at the detent everywhere (not supercruise-capable: absent from the list of supercruising aircraft, WPSC, evidence by omission, C)',
    (id) => {
      expect(dry36(id)).toBeLessThan(1);
      const light = AIRCRAFT[id].published.emptyKg + 1000;
      const supersonic: [number, number, number][] = [];
      for (const altFt of DRY_ALTITUDES_FT) {
        for (const mass of [undefined, light]) {
          const mach = highestLevelMach(id, altFt, detentOf(id), mass);
          if (!(mach < 1)) supersonic.push([altFt, mass ?? AIRCRAFT[id].defaultMassKg, mach]);
        }
      }
      expect(supersonic).toEqual([]);
    },
  );
  it('f16c: MISS below Mach 1.00 (not supercruise-capable: absent from WPSC, evidence by omission, C; the F100 F-16XL "unable to cruise supersonically without the use of afterburner", NASAXL p. viii, A): simulated about Mach 1.075 at 36 089 ft from M0.8 (1.04 at 20 000 ft, 1.08 at 30 000 ft), set by the published supersonic drag (YECHOUT, B) and the TP-1538 MIL thrust; the F110-GE-129 F-16XL-2, whose supersonic performance was "far superior" to the standard F-16\'s (NASAXL p. 288, A), held Mach 1.1 at 20 000 ft in MIL (NASAXL p. 202, A)', () => {
    expectPinned(dry36('f16c'), 1.0748);
  });
  it.each(FIGHTER_IDS)('%s: below Mach 1.00 at sea level at MIL (the highest level Mach at the detent)', (id) => {
    expect(highestLevelMach(id, 0, detentOf(id))).toBeLessThan(1);
  });
  it.each(FIGHTER_IDS)('%s: flown in the time domain (MIL detent, M0.8 at 36 089 ft, altitude hold), the Mach settles within 0.03 of the trim', (id) => {
    const flown = settledLevelMach(id, TROPOPAUSE_FT, detentOf(id), 0.8);
    expect(Math.abs(flown.mach - dry36(id))).toBeLessThanOrEqual(0.03);
    expect(flown.maxAltErrFt).toBeLessThan(100);
  });
});
