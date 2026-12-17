/**
 * The g limiters across the flight envelope (JETS.md: g-limit enforcement within +-0.2 g). Full
 * aft and full forward stick for 4 s, Realistic mode, from a trimmed start at low-level high
 * dynamic pressure, transonic and supersonic points, and at altitude. figures.test.ts checks the
 * limit itself at Mach 0.9 / 15,000 ft; this checks that the limiter holds it everywhere it can
 * be reached, without overshooting.
 *
 * Positive limits: the published values (F/A-18E 7.5 g below 19,140 kg). Negative limits: -3 g,
 * published for the Typhoon (EFTG13) and an ESTIMATE for the other four.
 */

import { describe, expect, it } from 'vitest';
import { AIRCRAFT, FIGHTER_IDS, type AircraftId } from '@/sim';
import { gLimitPull } from './measure';

/** (Mach, pressure altitude ft): low-level high-q, transonic, supersonic and high-altitude points. */
const GRID: readonly (readonly [number, number])[] = [
  [0.5, 5000],
  [0.6, 0],
  [0.9, 0],
  [0.9, 15000],
  [1.05, 10000],
  [1.2, 30000],
  [1.3, 20000],
  [0.7, 30000],
  [1.6, 40000],
  [2.0, 40000],
];

function limits(id: AircraftId): { pos: number; neg: number } {
  const fighter = AIRCRAFT[id].published.fighter;
  if (fighter === undefined) throw new Error(`${id} is not a fighter`);
  return { pos: fighter.gLimitPos, neg: fighter.gLimitNeg ?? -3 };
}

describe.each(FIGHTER_IDS)('%s g limiter across the envelope', (id) => {
  const { pos, neg } = limits(id);
  it.each(GRID)(`full aft and full forward stick at Mach %s, %s ft: never beyond the limits by more than 0.2 g`, (mach, altFt) => {
    const up = gLimitPull(id, mach, altFt, 1, 4);
    const down = gLimitPull(id, mach, altFt, -1, 4);
    expect(up.crashed).toBeNull();
    expect(down.crashed).toBeNull();
    expect(up.maxG).toBeLessThanOrEqual(pos + 0.2);
    expect(down.minG).toBeGreaterThanOrEqual(neg - 0.2);
  });
});
