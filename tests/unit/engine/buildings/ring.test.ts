import { describe, expect, it } from 'vitest';
import { triangleBudgetFor } from '@/engine/world/buildings/BuildingsLayer';
import { overBudget, planRing, tilesInCircle } from '@/engine/world/buildings/ring';
import { buildingTileKey, latToTileY, lonToTileX } from '@/engine/world/buildings/tiles';

const DEG = Math.PI / 180;
const manhattan = { latRad: 40.7484 * DEG, lonRad: -73.9857 * DEG };
const R = 6_371_000;

/** Tile containing a point offset by metres north / east of Manhattan. */
function tileAt(northM: number, eastM: number) {
  const lat = manhattan.latRad + northM / R;
  const lon = manhattan.lonRad + eastM / (R * Math.cos(manhattan.latRad));
  const x = Math.floor(lonToTileX(lon, 14));
  const y = Math.floor(latToTileY(lat, 14));
  return buildingTileKey(14, x, y);
}

describe('planRing', () => {
  it('wants every tile near a hovering aircraft, nearest first', () => {
    const plan = planRing(manhattan, { radiusM: 3000 });
    // z14 tiles here are about 1.85 km wide: a 3 km radius needs a few dozen.
    expect(plan.wanted.length).toBeGreaterThan(9);
    expect(plan.wanted.length).toBeLessThan(40);
    expect(plan.wanted[0].key).toBe(tileAt(0, 0));
    expect(plan.wanted[0].distanceM).toBe(0);
    for (let i = 1; i < plan.wanted.length; i += 1) {
      expect(plan.wanted[i].score).toBeGreaterThanOrEqual(plan.wanted[i - 1].score);
      expect(plan.wanted[i].distanceM).toBeLessThanOrEqual(3000);
    }
    expect(new Set(plan.wanted.map((tile) => tile.key)).size).toBe(plan.wanted.length);
  });

  it('keeps tiles a little beyond the radius (hysteresis) but does not ask for them', () => {
    const plan = planRing(manhattan, { radiusM: 3000, keepMarginM: 1000 });
    for (const tile of plan.wanted) {
      expect(plan.keep.has(tile.key)).toBe(true);
    }
    const wanted = new Set(plan.wanted.map((tile) => tile.key));
    expect([...plan.keep].filter((key) => !wanted.has(key)).length).toBeGreaterThan(0);
    // A tile 6 km away is beyond radius + margin.
    expect(plan.keep.has(tileAt(0, 6000))).toBe(false);
  });

  it('does not drop tiles the moment the aircraft moves past them', () => {
    const before = planRing(manhattan, { radiusM: 3000, keepMarginM: 1000 });
    const moved = { latRad: manhattan.latRad, lonRad: manhattan.lonRad + 1500 / (R * Math.cos(manhattan.latRad)) };
    const after = planRing(moved, { radiusM: 3000, keepMarginM: 1000 });
    const nowWanted = new Set(after.wanted.map((tile) => tile.key));
    const leftBehind = before.wanted.filter((tile) => !nowWanted.has(tile.key));
    expect(leftBehind.length).toBeGreaterThan(0);
    expect(leftBehind.filter((tile) => after.keep.has(tile.key)).length).toBeGreaterThan(0);
  });

  it('reaches ahead of a fast aircraft and loads what is ahead first', () => {
    // 100 m/s east for 20 s: the capsule reaches 2 km ahead.
    const moving = { ...manhattan, velocityNED: [0, 100, 0] as [number, number, number] };
    const plan = planRing(moving, { radiusM: 2000 });
    const centreX = Math.floor(lonToTileX(manhattan.lonRad, 14));
    const centreY = Math.floor(latToTileY(manhattan.latRad, 14));
    const beyond = plan.wanted.filter((tile) => tile.distanceM > 2000);
    expect(beyond.length).toBeGreaterThan(0);
    for (const tile of beyond) {
      expect(tile.x).toBeGreaterThan(centreX);
    }
    for (const tile of planRing(manhattan, { radiusM: 2000 }).wanted) {
      expect(tile.distanceM).toBeLessThanOrEqual(2000);
    }
    const east = plan.wanted.find((tile) => tile.x === centreX + 1 && tile.y === centreY);
    const west = plan.wanted.find((tile) => tile.x === centreX - 1 && tile.y === centreY);
    expect(east && east.score < east.distanceM).toBe(true);
    expect(west?.score).toBe(west?.distanceM);
  });

  it('caps how far ahead it reaches', () => {
    const jet = { ...manhattan, velocityNED: [0, 300, 0] as [number, number, number] };
    const plan = planRing(jet, { radiusM: 2000, maxAheadM: 1000 });
    expect(plan.wanted.map((tile) => tile.key)).not.toContain(tileAt(0, 5500));
  });

  it('wraps around the antimeridian', () => {
    const plan = planRing({ latRad: 0, lonRad: Math.PI - 1e-6 }, { radiusM: 3000 });
    const xs = new Set(plan.wanted.map((tile) => tile.x));
    expect(xs.has(0)).toBe(true);
    expect(xs.has(2 ** 14 - 1)).toBe(true);
    for (const tile of plan.wanted) {
      expect(tile.x).toBeGreaterThanOrEqual(0);
      expect(tile.x).toBeLessThan(2 ** 14);
    }
  });

  it('gives the tiles covering a circle for ensureLoaded', () => {
    const tiles = tilesInCircle(manhattan.latRad, manhattan.lonRad, 100);
    expect(tiles.length).toBeGreaterThanOrEqual(1);
    expect(tiles.length).toBeLessThanOrEqual(4);
    expect(tiles[0].key).toBe(tileAt(0, 0));
  });
});

describe('overBudget', () => {
  it('keeps the best tiles that fit and drops everything from the first that does not', () => {
    const entries = [
      { key: 1, score: 0, triangles: 400 },
      { key: 2, score: 10, triangles: 400 },
      { key: 3, score: 20, triangles: 400 },
      // Small enough to fit, but farther than a tile that did not fit: dropped too.
      { key: 4, score: 30, triangles: 10 },
    ];
    expect(overBudget(entries, 1000).sort()).toEqual([3, 4]);
    expect(overBudget(entries, 10_000)).toEqual([]);
  });

  it('always keeps the best tile, even over budget', () => {
    expect(overBudget([{ key: 9, score: 5, triangles: 5_000 }, { key: 8, score: 6, triangles: 1 }], 100)).toEqual([8]);
  });
});

describe('triangleBudgetFor', () => {
  it('grows with the ring area within fixed limits', () => {
    expect(triangleBudgetFor(1500)).toBe(250_000);
    expect(triangleBudgetFor(4000)).toBe(1_120_000);
    expect(triangleBudgetFor(6000)).toBe(2_500_000);
    expect(triangleBudgetFor(2500)).toBeLessThan(triangleBudgetFor(4000));
  });
});
