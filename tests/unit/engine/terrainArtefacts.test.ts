import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { decodePng } from '@/engine/world/terrain/png';
import { decodeTerrariumPixels, processTerrariumTile, repairArtefacts } from '@/engine/world/terrain/terrarium';
import { TILE_SAMPLES, TILE_SIZE } from '@/engine/world/terrain/tileMath';

/**
 * Correction 0 of terrarium.ts: resampling artefacts in the published elevation tiles.
 *
 * The fixtures are real tiles, downloaded unmodified from
 * https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png (the file name ends
 * in z_x_y). Three carry the artefacts that stood as dark spikes on the horizon of the live
 * landmark views; the others are steep real relief that must come through untouched.
 */
const FIXTURES = path.join(process.cwd(), 'tests/unit/engine/fixtures');

interface Tile {
  z: number;
  x: number;
  y: number;
  pixels: Uint8Array;
  channels: 3 | 4;
  /** Heights as published (metres above mean sea level). */
  published: Float32Array;
}

async function loadTile(name: string): Promise<Tile> {
  const match = /_(\d+)_(\d+)_(\d+)\.png$/.exec(name);
  if (match === null) {
    throw new Error(`No z_x_y in ${name}`);
  }
  const file = readFileSync(path.join(FIXTURES, name));
  const png = await decodePng(new Uint8Array(file.buffer, file.byteOffset, file.byteLength));
  return {
    z: Number(match[1]),
    x: Number(match[2]),
    y: Number(match[3]),
    pixels: png.data,
    channels: png.channels,
    published: decodeTerrariumPixels(png.data, png.channels),
  };
}

function at(heights: Float32Array, col: number, row: number): number {
  return heights[row * TILE_SIZE + col];
}

/** Highest and lowest height within `radius` samples of (col, row). */
function range(heights: Float32Array, col: number, row: number, radius: number): { max: number; min: number } {
  let max = Number.NEGATIVE_INFINITY;
  let min = Number.POSITIVE_INFINITY;
  for (let y = row - radius; y <= row + radius; y += 1) {
    for (let x = col - radius; x <= col + radius; x += 1) {
      max = Math.max(max, at(heights, x, y));
      min = Math.min(min, at(heights, x, y));
    }
  }
  return { max, min };
}

/** Indices of the samples that differ between two height arrays. */
function changedSamples(a: Float32Array, b: Float32Array): number[] {
  const changed: number[] = [];
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) {
      changed.push(i);
    }
  }
  return changed;
}

/** Pixels of a terrarium tile that encodes `heights` (whole metres). */
function encodeTile(heights: Float32Array): Uint8Array {
  const pixels = new Uint8Array(TILE_SAMPLES * 3);
  for (let i = 0; i < TILE_SAMPLES; i += 1) {
    const value = Math.round(heights[i]) + 32768;
    pixels[i * 3] = Math.floor(value / 256);
    pixels[i * 3 + 1] = value % 256;
  }
  return pixels;
}

describe('resampling artefacts in real tiles are removed', () => {
  it('Victoria Falls, zoom 9: a no-data hole and its ringing become the plateau around it', async () => {
    const tile = await loadTile('victoriafalls_9_292_281.png');
    // As published, 16 km north-west of the falls: -1166 m next to +1469 m on a 900 m plateau.
    expect(range(tile.published, 159, 206, 1)).toEqual({ max: 1469, min: -1166 });

    const heights = tile.published.slice();
    const repaired = repairArtefacts(heights, tile.z, tile.y);
    // 2635 m of relief becomes 120 m at most (a few shallow lobes of the pattern remain: 291 m
    // samples, so slopes under 20 degrees).
    const after = range(heights, 159, 206, 3);
    expect(after.max).toBeLessThan(935);
    expect(after.min).toBeGreaterThan(810);
    // Only the two damaged spots of this tile change: the hole and a smaller pattern at (135, 190).
    const changed = changedSamples(tile.published, heights);
    expect(changed.length).toBe(repaired);
    for (const index of changed) {
      const col = index % TILE_SIZE;
      const row = Math.floor(index / TILE_SIZE);
      const nearHole = Math.max(Math.abs(col - 159), Math.abs(row - 206)) <= 6;
      const nearSecond = Math.max(Math.abs(col - 137), Math.abs(row - 190)) <= 6;
      expect(nearHole || nearSecond).toBe(true);
    }
  });

  it('Batam, zoom 11 (the horizon of the Marina Bay Sands view): kilometre spikes and pits in low hills are removed', async () => {
    const tile = await loadTile('batam_11_1615_1017.png');
    const before = range(tile.published, 100, 194, 7);
    expect(before.max).toBeGreaterThan(1000);
    expect(before.min).toBeLessThan(-800);

    const heights = tile.published.slice();
    repairArtefacts(heights, tile.z, tile.y);
    // The hills here are 0 to 170 m high (the clean zoom 12 and 13 tiles agree).
    const after = range(heights, 100, 194, 7);
    expect(after.max).toBeLessThan(170);
    expect(after.min).toBeGreaterThan(-20);
  });

  it('Victoria Harbour, zoom 12: the double spike standing in the water is removed', async () => {
    const tile = await loadTile('hongkong_12_3347_1787.png');
    expect(at(tile.published, 32, 164)).toBe(396);
    expect(at(tile.published, 35, 168)).toBe(236);

    const heights = tile.published.slice();
    repairArtefacts(heights, tile.z, tile.y);
    expect(range(heights, 32, 163, 1).max).toBeLessThan(40);
    expect(range(heights, 35, 168, 1).max).toBeLessThan(40);
    // The water around stays as it was.
    expect(at(heights, 24, 170)).toBe(at(tile.published, 24, 170));
  });

  it('the whole pipeline (processTerrariumTile) applies the repair', async () => {
    const tile = await loadTile('hongkong_12_3347_1787.png');
    const processed = processTerrariumTile(tile.pixels, tile.channels, tile.z, tile.x, tile.y);
    // Ellipsoidal now: the geoid is about -3 m here.
    expect(range(processed.heights, 32, 163, 1).max).toBeLessThan(40);
    expect(range(processed.heights, 35, 168, 1).max).toBeLessThan(40);
  });
});

describe('real relief is left alone', () => {
  for (const [name, what] of [
    ['torres_13_2434_5447.png', 'Torres del Paine: granite towers, knife-edge ridges, 600 m walls'],
    ['guilin_13_6609_3503.png', 'Guilin: karst towers standing out of a plain'],
    ['everest_12_3037_1716.png', 'Mount Everest and Lhotse'],
    ['fuji_13_7252_3234.png', "Mount Fuji's summit crater"],
    ['deadsea_10_612_417.png', 'the Dead Sea rift'],
    ['badwater_12_719_1605.png', 'Death Valley'],
    ['polder_12_2100_1353.png', 'a Dutch polder below sea level'],
  ] as const) {
    it(what, async () => {
      const tile = await loadTile(name);
      const heights = tile.published.slice();
      expect(repairArtefacts(heights, tile.z, tile.y)).toBe(0);
      expect(changedSamples(tile.published, heights)).toEqual([]);
    });
  }
});

describe('artefacts and relief on synthetic data', () => {
  // Zoom 12 at the equator: 38 m samples. A needle must rise more than 2 * 38 m * tan 70 = 210 m
  // above the ground two samples away, in seven of the eight directions.
  const z = 12;
  const y = 2048;

  function plain(height: number): Float32Array {
    return new Float32Array(TILE_SAMPLES).fill(height);
  }

  it('a lone needle on a plain is removed, with its shoulders', () => {
    const heights = plain(100);
    heights[128 * TILE_SIZE + 128] = 450;
    heights[128 * TILE_SIZE + 129] = 260;
    expect(repairArtefacts(heights, z, y)).toBe(2);
    expect(at(heights, 128, 128)).toBeCloseTo(100, 6);
    expect(at(heights, 129, 128)).toBeCloseTo(100, 6);
  });

  it('a knife-edge ridge just as high and steep is kept: it continues in two directions', () => {
    const heights = plain(100);
    for (let col = 60; col < 200; col += 1) {
      heights[128 * TILE_SIZE + col] = 450;
    }
    const before = heights.slice();
    expect(repairArtefacts(heights, z, y)).toBe(0);
    expect(changedSamples(before, heights)).toEqual([]);
  });

  it('a 60-degree cone is kept; the same height as a one-sample needle is not', () => {
    const cone = plain(100);
    for (let row = 0; row < TILE_SIZE; row += 1) {
      for (let col = 0; col < TILE_SIZE; col += 1) {
        const distanceM = Math.hypot(col - 128, row - 128) * 38.2;
        cone[row * TILE_SIZE + col] = 100 + Math.max(0, 400 - distanceM * Math.tan((60 * Math.PI) / 180));
      }
    }
    const before = cone.slice();
    expect(repairArtefacts(cone, z, y)).toBe(0);
    expect(changedSamples(before, cone)).toEqual([]);
  });

  it('ringing (overshoot next to undershoot) is removed even where it is too shallow to be a needle', () => {
    const heights = plain(900);
    // The pattern of the Victoria Falls tile, scaled down to 150 m: far below the needle slope.
    heights[100 * TILE_SIZE + 100] = 1050;
    heights[100 * TILE_SIZE + 101] = 750;
    heights[101 * TILE_SIZE + 101] = 980;
    expect(repairArtefacts(heights, z, y)).toBe(3);
    const after = range(heights, 100, 100, 2);
    expect(after.max).toBeCloseTo(900, 3);
    expect(after.min).toBeCloseTo(900, 3);
  });

  it('an undershoot at sea next to a cliff ends at the water surface, not at the height it was filled from', () => {
    // Zoom 12 tile 341/2048 is open Pacific in the ocean mask: negative heights there are sea floor.
    const [px, py] = [341, 2048];
    const published = plain(-50);
    for (let row = 0; row < TILE_SIZE; row += 1) {
      for (let col = 0; col < 128; col += 1) {
        published[row * TILE_SIZE + col] = 300;
      }
    }
    const clean = processTerrariumTile(encodeTile(published), 3, z, px, py).heights;
    published[100 * TILE_SIZE + 130] = 900;
    published[100 * TILE_SIZE + 131] = -900;
    const processed = processTerrariumTile(encodeTile(published), 3, z, px, py).heights;
    // The undershoot sample is sea: it ends exactly where the clean tile's sea is.
    expect(at(processed, 131, 100)).toBeCloseTo(at(clean, 131, 100), 3);
  });
});
