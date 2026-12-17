/**
 * JETS-DRY building blocks against their sources: the dry (MIL) thrust lapse against the NASA
 * TP-1538 MIL table it was fitted to, the inlet recoveries (MIL-E-5008B reference, Aircraft Engine
 * Design eq. 4.12c; the normal-shock total-pressure ratio), and the supersonic drag due to lift
 * against the F-16's published CD0 and K (Yechout et al., "Introduction to Aircraft Flight
 * Mechanics", AIAA 2003, Table 1.2, from Brandt et al. 1997).
 */

import { describe, expect, it } from 'vitest';
import { AIRCRAFT, isaAtmosphere, type FlightModelParams } from '@/sim';
import { buildLiftSlopeTable, inducedFactor, supersonicInducedFactor, supersonicInducedValidMach } from '@/sim/fighter/aero';
import { dryLapse, inletFactor, mattinglyLapse, normalShockRecovery, referenceRecovery } from '@/sim/fighter/engine';
import { MachTableSet } from '@/sim/fighter/tables';
import { FIGHTER_IDS } from '@/sim/types';
import { FT } from '../helpers';

function engineOf(id: (typeof FIGHTER_IDS)[number]) {
  const engine = (AIRCRAFT[id].model as FlightModelParams).engine;
  if (engine.kind !== 'afterburning-turbofan') throw new Error(`${id} has no afterburner`);
  return engine;
}

function fighterAeroOf(id: (typeof FIGHTER_IDS)[number]) {
  const fighter = (AIRCRAFT[id].model as FlightModelParams).fighter;
  if (fighter === undefined) throw new Error(`${id} is not a fighter`);
  return fighter.aero;
}

describe('dry (MIL) lapse', () => {
  // The F-16's table is TP-1538 Table VI MIL divided by its 12 640 lbf static value (f16c.ts).
  const table = engineOf('f16c').normalisedTable;
  const generic = engineOf('fa18e');

  function errors(lapse: (mach: number, theta0: number, delta0: number) => number): number[] {
    if (table === undefined) throw new Error('f16c: no TP-1538 table');
    const out: number[] = [];
    table.mach.forEach((mach, i) => {
      if (mach < 0.2) return;
      table.altFt.forEach((altFt, j) => {
        const air = isaAtmosphere(altFt * FT);
        const ram = 1 + 0.2 * mach * mach;
        const theta0 = (air.temperatureK / 288.15) * ram;
        const delta0 = (air.pressurePa / 101325) * Math.pow(ram, 3.5);
        out.push(lapse(mach, theta0, delta0) / table.mil[i][j] - 1);
      });
    });
    return out;
  }
  const mean = (e: number[]) => e.reduce((a, x) => a + Math.abs(x), 0) / e.length;
  const worst = (e: number[]) => Math.max(...e.map(Math.abs));

  it('the shipped generic form (throttle ratio 1.0, slope 2.2, ram drag 0.155) fits the 30 TP-1538 MIL cells to 3.7 % mean, 8.3 % worst', () => {
    expect([generic.dryThrottleRatio, generic.drySlope, generic.dryRamDrag]).toEqual([1.0, 2.2, 0.155]);
    const e = errors((m, t, d) => dryLapse(m, t, d, generic.dryThrottleRatio, generic.drySlope, generic.dryRamDrag));
    expect(e).toHaveLength(30);
    expect(mean(e)).toBeLessThan(0.038);
    expect(worst(e)).toBeLessThan(0.084);
  });

  it('is twice as close as the form without the ram-drag term it replaced (throttle ratio 1.0, slope 3.0: 7.5 % mean, 22.7 % worst)', () => {
    const before = errors((_m, t, d) => mattinglyLapse(t, d, 1.0, 3.0));
    const after = errors((m, t, d) => dryLapse(m, t, d, 1.0, 2.2, 0.155));
    expect(mean(before)).toBeGreaterThan(0.07);
    expect(worst(before)).toBeGreaterThan(0.2);
    expect(mean(after)).toBeLessThan(mean(before) / 2);
  });

  it('with no ram drag it is Mattingly\'s form', () => {
    for (const [m, t, d] of [
      [0.5, 0.9, 0.6],
      [1.4, 1.2, 0.5],
    ]) {
      expect(dryLapse(m, t, d, 1.0, 3.0, 0)).toBeCloseTo(mattinglyLapse(t, d, 1.0, 3.0), 12);
    }
  });
});

describe('inlet recovery', () => {
  it('MIL-E-5008B reference: 1 up to Mach 1, 1 - 0.075 (M - 1)^1.35 above (0.925 at Mach 2)', () => {
    expect(referenceRecovery(0.8)).toBe(1);
    expect(referenceRecovery(1)).toBe(1);
    expect(referenceRecovery(2)).toBeCloseTo(0.925, 10);
    expect(referenceRecovery(1.5)).toBeCloseTo(1 - 0.075 * Math.pow(0.5, 1.35), 12);
  });
  it('normal shock: the tabulated total-pressure ratios (0.9298 at Mach 1.5, 0.7209 at Mach 2.0)', () => {
    expect(normalShockRecovery(1)).toBe(1);
    expect(normalShockRecovery(1.5)).toBeCloseTo(0.9298, 4);
    expect(normalShockRecovery(2)).toBeCloseTo(0.7209, 4);
  });
  it('a reference inlet changes nothing; a pitot (normal-shock) inlet loses 22 % against the reference at Mach 2', () => {
    for (const m of [0.5, 1, 1.6, 2.5]) expect(inletFactor('reference', m)).toBe(1);
    expect(inletFactor('normal-shock', 0.9)).toBe(1);
    expect(inletFactor('normal-shock', 2)).toBeCloseTo(0.7209 / 0.925, 3);
    expect(engineOf('f16c').inlet).toBe('normal-shock');
    for (const id of ['fa18e', 'f35a', 'typhoon', 'su27'] as const) expect(engineOf(id).inlet).toBe('reference');
  });
});

describe('supersonic drag due to lift', () => {
  // Yechout Table 1.2 (F-16): Mach, CD0, K.
  const YECHOUT = [
    [1.05, 0.043, 0.128],
    [1.5, 0.0382, 0.252],
    [2.0, 0.0358, 0.367],
  ] as const;

  it('the textbook form gives the F-16 values (aspect ratio 3.0, leading-edge sweep 40 deg) at Mach 1.5 and 2.0 to 0.001', () => {
    expect(supersonicInducedFactor(3.0, 40, 1.5)).toBeCloseTo(0.252, 3);
    expect(supersonicInducedFactor(3.0, 40, 2.0)).toBeCloseTo(0.367, 3);
    expect(supersonicInducedValidMach(3.0)).toBeCloseTo(Math.sqrt(1 + 1 / 9), 12);
    expect(supersonicInducedFactor(3.0, 40, 1.02)).toBeNaN();
  });

  // CD0 is exact at the grid's knots (1.05, 2.0); Mach 1.5 lies between the 1.4 and 1.6 knots, where
  // the monotone cubic through the knots gives 0.0393 (+2.9 %). A 1.5 knot on the shared grid would
  // make it exact but moves the F/A-18E's lift-limited Mach 1.6 pull past its g tolerance
  // (glimit.test.ts: 7.715 g against 7.7).
  it('the F-16 model reproduces the published CD0 (to 0.5 % at the knots 1.05 and 2.0, 3 % at 1.5) and K (to 2 %)', () => {
    const aero = fighterAeroOf('f16c');
    const tables = new MachTableSet(aero.mach, [aero.cd0, buildLiftSlopeTable(aero), aero.suction]);
    for (const [mach, cd0, k] of YECHOUT) {
      tables.evaluate(mach);
      expect(Math.abs(tables.values[0] / cd0 - 1)).toBeLessThanOrEqual(aero.mach.includes(mach) ? 0.005 : 0.03);
      const modelK = inducedFactor(tables.values[2], aero.planform.aspectRatio, tables.values[1]);
      expect(Math.abs(modelK / k - 1)).toBeLessThanOrEqual(0.02);
    }
  });

  // Between Mach 1 and the validity Mach (1.03-1.09 for these aspect ratios) K runs linearly from the
  // subsonic value to the textbook one. For the Typhoon's delta that is a 20 % fall (0.162 at Mach 1.0
  // to 0.130 at Mach 1.09, below the full-suction 1/(pi A): an effective suction above 1), a joining
  // artefact between the two theories, not physics; for the Su-27 it is under 0.5 %. Between the knots
  // the model's K departs from the textbook form by up to 5 % (F-35A, Mach 1.27), because the suction
  // and the lift slope are interpolated separately; the test checks it at the knots.
  it.each(FIGHTER_IDS)('%s: K above Mach 1 is the textbook value from its validity Mach on, and rises with Mach there', (id) => {
    const aero = fighterAeroOf(id);
    const tables = new MachTableSet(aero.mach, [aero.cd0, buildLiftSlopeTable(aero), aero.suction]);
    const { aspectRatio, sweepLeadingEdgeDeg } = aero.planform;
    let previous = 0;
    for (const mach of aero.mach) {
      if (mach < 1) continue;
      tables.evaluate(mach);
      const k = inducedFactor(tables.values[2], aspectRatio, tables.values[1]);
      expect(Number.isFinite(k)).toBe(true);
      if (mach < supersonicInducedValidMach(aspectRatio)) continue;
      expect(k).toBeCloseTo(supersonicInducedFactor(aspectRatio, sweepLeadingEdgeDeg, mach), 6);
      expect(k).toBeGreaterThanOrEqual(previous - 1e-9);
      previous = k;
    }
  });
});
