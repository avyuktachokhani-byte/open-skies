/**
 * Water masks for the rendered terrain tiles, so Cesium draws its animated water (sun glint,
 * waves from a normal map, specular sky reflection) on the sea and nowhere else.
 *
 * A post of a tile is water when the ocean mask (terrain/oceanMask.ts, 1/16 degree cells) says
 * open water there AND the terrain height is at that water's surface. The second test does the
 * fine work: the terrain store clamps open-water bathymetry to the surface, so coastal land in
 * a mixed cell stands above it and stays dry. Lakes are not in the mask: they stay land coloured.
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
  if (water === 0) {
    return new Uint8Array([LAND]);
  }
  if (water === mask.length) {
    return new Uint8Array([WATER]);
  }
  return mask;
}
