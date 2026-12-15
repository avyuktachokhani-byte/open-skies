import { describe, expect, it } from 'vitest';
import { greatCircleDistance } from '@/lib/geo/geodesic';
import { compassPoint, directionWord, PlaceIndex } from '@/engine/world/places';

interface Point {
  id: number;
  latDeg: number;
  lonDeg: number;
}

/** Deterministic pseudo-random numbers (mulberry32). */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function scatter(count: number, seed: number, latMax = 90): Point[] {
  const next = random(seed);
  return Array.from({ length: count }, (_, id) => ({
    id,
    latDeg: (next() * 2 - 1) * latMax,
    lonDeg: next() * 360 - 180,
  }));
}

describe('PlaceIndex.nearest', () => {
  it('agrees with a linear scan everywhere, poles and antimeridian included', () => {
    const points = scatter(3_000, 1);
    const index = new PlaceIndex(points, 1);
    const queries = [
      ...scatter(400, 2),
      { id: -1, latDeg: 89.9, lonDeg: 10 },
      { id: -2, latDeg: -89.95, lonDeg: -170 },
      { id: -3, latDeg: 0.2, lonDeg: 179.95 },
      { id: -4, latDeg: -12, lonDeg: -179.99 },
    ];
    for (const q of queries) {
      const grid = index.nearest(q.latDeg, q.lonDeg);
      const scan = index.nearestByScan(q.latDeg, q.lonDeg);
      expect(grid?.distanceM).toBeCloseTo(scan?.distanceM ?? NaN, 6);
    }
  });

  it('agrees with a linear scan for sparse data (search spreads far)', () => {
    const points = scatter(12, 3);
    const index = new PlaceIndex(points, 1);
    for (const q of scatter(200, 4)) {
      expect(index.nearest(q.latDeg, q.lonDeg)?.item.id).toBe(index.nearestByScan(q.latDeg, q.lonDeg)?.item.id);
    }
  });

  it('finds across the antimeridian', () => {
    const index = new PlaceIndex(
      [
        { id: 1, latDeg: -17.7, lonDeg: 178.4 },
        { id: 2, latDeg: -17.7, lonDeg: -170 },
      ],
      1,
    );
    expect(index.nearest(-17.7, -179.9)?.item.id).toBe(1);
  });

  it('applies a filter and a maximum distance', () => {
    const index = new PlaceIndex(
      [
        { id: 1, latDeg: 48.85, lonDeg: 2.35 },
        { id: 2, latDeg: 48.9, lonDeg: 2.4 },
      ],
      1,
    );
    expect(index.nearest(48.85, 2.35, (p) => p.id === 2)?.item.id).toBe(2);
    expect(index.nearest(48.85, 2.35, undefined, 1)?.item.id).toBe(1);
    expect(index.nearest(10, 10, undefined, 1_000)).toBeNull();
  });

  it('is null for an empty index or a bad position', () => {
    expect(new PlaceIndex<Point>([], 1).nearest(0, 0)).toBeNull();
    const index = new PlaceIndex([{ id: 1, latDeg: 0, lonDeg: 0 }], 1);
    expect(index.nearest(Number.NaN, 0)).toBeNull();
  });

  it('answers in well under a millisecond with 40 000 places', () => {
    const points = scatter(40_000, 5, 70);
    const index = new PlaceIndex(points, 1);
    const queries = scatter(2_000, 6, 70);
    const started = performance.now();
    for (const q of queries) {
      index.nearest(q.latDeg, q.lonDeg);
    }
    const perQueryMs = (performance.now() - started) / queries.length;
    expect(perQueryMs).toBeLessThan(0.5);
  });
});

describe('PlaceIndex.within', () => {
  it('returns everything inside the radius, nearest first', () => {
    const points = scatter(5_000, 7);
    const index = new PlaceIndex(points, 2);
    for (const q of scatter(50, 8)) {
      const radius = 600_000;
      const got = index.within(q.latDeg, q.lonDeg, radius).map((hit) => hit.item.id);
      const expected = points
        .map((p) => ({ id: p.id, d: greatCircleDistance(q.latDeg, q.lonDeg, p.latDeg, p.lonDeg) }))
        .filter((p) => p.d <= radius)
        .sort((a, b) => a.d - b.d)
        .map((p) => p.id);
      expect(got).toEqual(expected);
    }
  });
});

describe('compass words', () => {
  it('rounds bearings to eight points', () => {
    expect(compassPoint(0)).toBe('N');
    expect(compassPoint(22)).toBe('N');
    expect(compassPoint(23)).toBe('NE');
    expect(compassPoint(180)).toBe('S');
    expect(compassPoint(-90)).toBe('W');
    expect(compassPoint(359)).toBe('N');
  });

  it('gives the direction from one place to another', () => {
    expect(directionWord({ latDeg: 48.8566, lonDeg: 2.3522 }, { latDeg: 49.0, lonDeg: 2.55 })).toBe('NE');
  });
});
