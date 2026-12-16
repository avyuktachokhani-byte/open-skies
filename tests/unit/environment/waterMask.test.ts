import { describe, expect, it } from 'vitest';
import { WATER_TOLERANCE_M, openWaterSurface, tileWaterMask, type TileBounds, type WaterSurface } from '@/engine/world/sky/waterMask';

const deg = Math.PI / 180;
const SIZE = 5;
/** One degree square, 10-11 N, 30-29 W. */
const BOUNDS: TileBounds = { west: -30 * deg, south: 10 * deg, east: -29 * deg, north: 11 * deg };

/** Sea (surface at 20 m ellipsoidal) west of 29.6 W, land east of it. */
const coast: WaterSurface = (_lat, lon) => (lon < -29.6 ? 20 : null);

function grid(height: (row: number, col: number) => number): Float32Array {
  const heights = new Float32Array(SIZE * SIZE);
  for (let row = 0; row < SIZE; row += 1) {
    for (let col = 0; col < SIZE; col += 1) {
      heights[row * SIZE + col] = height(row, col);
    }
  }
  return heights;
}

describe('tile water masks', () => {
  it('marks posts at the water surface in open-water cells as water, row 0 north', () => {
    const heights = grid(() => 20);
    const mask = tileWaterMask(heights, SIZE, BOUNDS, coast);
    expect(mask.length).toBe(SIZE * SIZE);
    // Columns at 30, 29.75 W are sea; 29.5 W and east are land.
    for (let row = 0; row < SIZE; row += 1) {
      expect([...mask.subarray(row * SIZE, row * SIZE + SIZE)]).toEqual([255, 255, 0, 0, 0]);
    }
  });

  it('keeps land above the surface dry even inside an open-water cell', () => {
    // A low island in the west: 3 m above the surface in the north-west corner.
    const heights = grid((row, col) => (row === 0 && col === 0 ? 23 : 20));
    const mask = tileWaterMask(heights, SIZE, BOUNDS, coast);
    expect(mask[0]).toBe(0);
    expect(mask[1]).toBe(255);
    // Interpolation noise just above the surface is still water.
    const noisy = tileWaterMask(grid(() => 20 + WATER_TOLERANCE_M * 0.9), SIZE, BOUNDS, coast);
    expect(noisy[0]).toBe(255);
  });

  it('keeps low land dry: water enclosed by land inside the tile is not open sea', () => {
    // A 9 x 9 tile, all in an open-water cell, 3 m above the surface (a reclaimed waterfront)
    // with one dip of the elevation data to the surface in the middle.
    const size = 9;
    const low = new Float32Array(size * size).fill(23);
    low[4 * size + 4] = 20;
    low[4 * size + 5] = 20;
    expect([...tileWaterMask(low, size, BOUNDS, () => 20)]).toEqual([0]);
    // The same dip with a channel to the edge of the tile (diagonal steps count) is a harbour.
    for (const [row, col] of [
      [3, 6],
      [2, 7],
      [1, 7],
      [0, 7],
    ]) {
      low[row * size + col] = 20;
    }
    const harbour = tileWaterMask(low, size, BOUNDS, () => 20);
    expect(harbour[4 * size + 4]).toBe(255);
    expect(harbour[4 * size + 5]).toBe(255);
    expect(harbour[0 * size + 7]).toBe(255);
    expect(harbour[0]).toBe(0);
  });

  it('uses the compact one-byte forms for all-land and all-water tiles', () => {
    expect([...tileWaterMask(grid(() => 20), SIZE, BOUNDS, () => null)]).toEqual([0]);
    expect([...tileWaterMask(grid(() => 20), SIZE, BOUNDS, () => 20)]).toEqual([255]);
  });

  it('finds the real ocean and the real land', () => {
    // Mid-Atlantic: open water, surface on the geoid (tens of metres from the ellipsoid).
    const atlantic = openWaterSurface(30, -40);
    expect(atlantic).not.toBeNull();
    expect(Math.abs(atlantic ?? 0)).toBeLessThan(100);
    // Central Spain and the middle of Lake Superior (lakes are land in the ocean mask).
    expect(openWaterSurface(40, -3.7)).toBeNull();
    expect(openWaterSurface(47.7, -87.5)).toBeNull();
  });
});
