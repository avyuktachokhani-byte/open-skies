import { describe, expect, it } from 'vitest';
import { CELL_DEG, cellProbability, cellRandom, cumulusAround, insideCumulus } from '@/engine/world/weather/cumulusField';

describe('cumulus field', () => {
  it('is deterministic and fixed to the ground', () => {
    const a = cumulusAround(46.5, 7.5, 15_000, 0.4, [800, 1_200], 500);
    const b = cumulusAround(46.5, 7.5, 15_000, 0.4, [800, 1_200], 500);
    expect(a).toEqual(b);
    // Seen from a point 5 km away, the clouds both lists include are the same clouds.
    const moved = cumulusAround(46.545, 7.5, 15_000, 0.4, [800, 1_200], 500);
    const byKey = new Map(moved.map((spec) => [spec.key, spec]));
    let shared = 0;
    for (const spec of a) {
      const other = byKey.get(spec.key);
      if (other !== undefined) {
        shared += 1;
        expect(other).toEqual(spec);
      }
    }
    expect(shared).toBeGreaterThan(a.length / 3);
  });

  it('follows the sky cover', () => {
    const area = Math.PI * 20_000 ** 2;
    const cellArea = (CELL_DEG * 111_195) ** 2;
    const count = cumulusAround(10, -30, 20_000, 0.4, [800, 1_200], 10_000).length;
    const expected = (area / cellArea) * cellProbability(0.4);
    expect(count).toBeGreaterThan(expected * 0.75);
    expect(count).toBeLessThan(expected * 1.25);
    expect(cumulusAround(10, -30, 20_000, 0, [800, 1_200], 10_000)).toHaveLength(0);
  });

  it('returns the nearest clouds first and respects the cap', () => {
    const list = cumulusAround(51.5, -0.1, 20_000, 0.5, [800, 1_200], 25);
    expect(list).toHaveLength(25);
    const full = cumulusAround(51.5, -0.1, 20_000, 0.5, [800, 1_200], 10_000);
    expect(list.map((s) => s.key)).toEqual(full.slice(0, 25).map((s) => s.key));
  });

  it('works across the antimeridian and near the poles', () => {
    const across = cumulusAround(0, 179.99, 10_000, 0.5, [800, 1_200], 1_000);
    expect(across.some((s) => s.lonDeg < 0)).toBe(true);
    expect(across.every((s) => s.lonDeg >= -180 && s.lonDeg < 180)).toBe(true);
    expect(cumulusAround(89.9, 0, 10_000, 0.5, [800, 1_200], 1_000).length).toBeGreaterThan(0);
  });

  it('hashes to uniform-looking numbers', () => {
    let sum = 0;
    for (let i = 0; i < 10_000; i += 1) {
      const value = cellRandom(i, -i * 7, 3);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
      sum += value;
    }
    expect(sum / 10_000).toBeGreaterThan(0.48);
    expect(sum / 10_000).toBeLessThan(0.52);
  });
});

describe('insideCumulus', () => {
  const spec = { key: 'x', latDeg: 10, lonDeg: -30, widthM: 1_000, depthM: 800, baseOffsetM: 0, shape: 0.5 };

  it('is 1 in the core, 0 outside and soft at the edge', () => {
    expect(insideCumulus(spec, 10, -30, 400)).toBe(1);
    expect(insideCumulus(spec, 10, -30, -10)).toBe(0);
    expect(insideCumulus(spec, 10, -30, 900)).toBe(0);
    expect(insideCumulus(spec, 10.01, -30, 400)).toBe(0);
    const edge = insideCumulus(spec, 10 + 400 / 111_195, -30, 400);
    expect(edge).toBeGreaterThan(0);
    expect(edge).toBeLessThan(1);
  });
});
