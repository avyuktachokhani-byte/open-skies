/**
 * Water masks for the rendered terrain tiles, so Cesium draws its animated water (sun glint,
 * waves from a normal map, specular sky reflection) on the sea and nowhere else.
 *
 * A post of a tile is water when the ocean mask (terrain/oceanMask.ts, 1/16 degree cells) says
 * open water there AND the terrain height is at that water's surface AND that water reaches the
 * edge of the tile. The second test does the fine work: the terrain store clamps open-water
 * bathymetry to the surface, so coastal land in a mixed cell stands above it and stays dry. The
 * third keeps low land dry: reclaimed waterfronts lie within a metre or two of the sea in the
 * elevation data, whose noise dips below the surface here and there, and the ocean mask's
 * cells (biased to water) cover whole waterfront districts. Such a pocket is surrounded by land
 * inside the tile, open sea is not. Lakes are not in the mask: they stay land coloured.
 *
 * Pure (the surface lookup is injected); tests in tests/unit/environment/waterMask.test.ts.
 */
import { geoidUndulation } from '@/lib/geo/geoid';
import { openWaterLevel } from '../terrain/oceanMask';

/** A post counts as water up to this far above the water surface, metres (interpolation noise). */
export const WATER_TOLERANCE_M = 0.5;

/** Cesium's water-mask values: one byte per texel, 255 = water, 0 = land. */
const WATER = 255;
const LAND = 0;

export interface TileBounds {
  /** Radians. */
  west: number;
  south: number;
  east: number;
  north: number;
}

/** Ellipsoidal height of the open water's surface at a point, metres, or null on land. */
export type WaterSurface = (latDeg: number, lonDeg: number) => number | null;

/** The real one: sea level (or the Caspian's) on the geoid, where the ocean mask has open water. */
export const openWaterSurface: WaterSurface = (latDeg, lonDeg) => {
  const level = openWaterLevel(latDeg, lonDeg);
  return level === null ? null : level + geoidUndulation(latDeg, lonDeg);
};

/**
 * Water mask of a tile from its heightmap (`size` x `size` ellipsoidal heights, row 0 north,
 * column 0 west, posts on the edges). Returns Cesium's compact one-byte forms for a tile that is
 * all land ([0]) or all water ([255]); otherwise `size` x `size` bytes, row 0 north.
 */
export function tileWaterMask(heights: ArrayLike<number>, size: number, bounds: TileBounds, surface: WaterSurface): Uint8Array {
  const mask = new Uint8Array(size * size);
  const toDeg = 180 / Math.PI;
  const latStep = (bounds.north - bounds.south) / (size - 1);
  const lonStep = (bounds.east - bounds.west) / (size - 1);
  let water = 0;
  for (let row = 0; row < size; row += 1) {
    const latDeg = (bounds.north - row * latStep) * toDeg;
    for (let col = 0; col < size; col += 1) {
      const lonDeg = (bounds.west + col * lonStep) * toDeg;
      const level = surface(latDeg, lonDeg);
      const index = row * size + col;
      if (level !== null && heights[index] <= level + WATER_TOLERANCE_M) {
        mask[index] = WATER;
        water += 1;
      }
    }
  }
  water -= dropEnclosedWater(mask, size);
  if (water === 0) {
    return new Uint8Array([LAND]);
  }
  if (water === mask.length) {
    return new Uint8Array([WATER]);
  }
  return mask;
}

/**
 * Turns water that does not connect (through water posts, diagonals included) to the edge of
 * the tile into land. Returns the number of posts changed.
 */
function dropEnclosedWater(mask: Uint8Array, size: number): number {
  const reached = new Uint8Array(mask.length);
  const queue = new Int32Array(mask.length);
  let tail = 0;
  const visit = (index: number): void => {
    if (mask[index] === WATER && reached[index] === 0) {
      reached[index] = 1;
      queue[tail] = index;
      tail += 1;
    }
  };
  for (let k = 0; k < size; k += 1) {
    visit(k);
    visit((size - 1) * size + k);
    visit(k * size);
    visit(k * size + size - 1);
  }
  for (let head = 0; head < tail; head += 1) {
    const row = Math.floor(queue[head] / size);
    const col = queue[head] - row * size;
    for (let r = Math.max(0, row - 1); r <= Math.min(size - 1, row + 1); r += 1) {
      for (let c = Math.max(0, col - 1); c <= Math.min(size - 1, col + 1); c += 1) {
        visit(r * size + c);
      }
    }
  }
  let dropped = 0;
  for (let index = 0; index < mask.length; index += 1) {
    if (mask[index] === WATER && reached[index] === 0) {
      mask[index] = LAND;
      dropped += 1;
    }
  }
  return dropped;
}
