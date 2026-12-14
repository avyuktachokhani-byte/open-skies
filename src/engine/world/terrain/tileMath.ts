/**
 * Web-Mercator XYZ tile arithmetic for the terrain store. Pure.
 *
 * Conventions: zoom `z` has 2^z by 2^z tiles of TILE_SIZE pixels; x grows eastwards from 180W,
 * y grows southwards from the northern Mercator limit. A "global pixel coordinate" at zoom z is
 * measured in pixels from that north-west corner, so pixel (i, j) covers [i, i+1) x [j, j+1)
 * and its centre, where the height sample sits, is at (i + 0.5, j + 0.5).
 */

export const TILE_SIZE = 256;
export const TILE_SAMPLES = TILE_SIZE * TILE_SIZE;

/** Latitude of the top / bottom edge of the Web-Mercator square: atan(sinh(pi)), radians. */
export const MERCATOR_MAX_LAT = Math.atan(Math.sinh(Math.PI));

const TWO_PI = 2 * Math.PI;

/** Number of pixels across the whole world at a zoom level. */
export function worldPixels(z: number): number {
  return TILE_SIZE * 2 ** z;
}

/** Fractional global pixel x of a longitude (radians) at zoom z, in [0, worldPixels). Wraps. */
export function lonToPixelX(lonRad: number, z: number): number {
  let unit = (lonRad + Math.PI) / TWO_PI;
  unit -= Math.floor(unit);
  return unit * worldPixels(z);
}

/**
 * Fractional global pixel y of a latitude (radians) at zoom z. Latitudes beyond the Mercator
 * limit are clamped to it, so the result is always within [0, worldPixels].
 */
export function latToPixelY(latRad: number, z: number): number {
  const lat = latRad > MERCATOR_MAX_LAT ? MERCATOR_MAX_LAT : latRad < -MERCATOR_MAX_LAT ? -MERCATOR_MAX_LAT : latRad;
  const unit = (1 - Math.asinh(Math.tan(lat)) / Math.PI) / 2;
  return (unit < 0 ? 0 : unit > 1 ? 1 : unit) * worldPixels(z);
}

/** Longitude in radians of a global pixel x at zoom z. */
export function pixelXToLon(px: number, z: number): number {
  return (px / worldPixels(z)) * TWO_PI - Math.PI;
}

/** Latitude in radians of a global pixel y at zoom z. */
export function pixelYToLat(py: number, z: number): number {
  return Math.atan(Math.sinh(Math.PI * (1 - (2 * py) / worldPixels(z))));
}

/** Ground size in metres of one pixel at zoom z and a latitude (both directions: Mercator is conformal). */
export function metresPerPixel(latRad: number, z: number): number {
  return (TWO_PI * 6378137 * Math.cos(latRad)) / worldPixels(z);
}

/**
 * Cache key for a tile: unique for 0 <= z <= 21 and exact in a double.
 * (z * 2^22 + x) * 2^22 + y < 2^49.
 */
export function tileKey(z: number, x: number, y: number): number {
  return (z * 4194304 + x) * 4194304 + y;
}

export interface TileId {
  z: number;
  x: number;
  y: number;
}

/** Wraps a tile x index around the antimeridian. */
export function wrapTileX(x: number, z: number): number {
  const n = 2 ** z;
  return ((x % n) + n) % n;
}

/**
 * The tiles at zoom z whose pixels are needed to sample bilinearly anywhere inside a circle on
 * the ground: the tiles the circle touches, grown by half a pixel so that samples next to a
 * tile edge find the neighbouring tile's first row or column.
 */
export function tilesCoveringCircle(latRad: number, lonRad: number, radiusM: number, z: number): TileId[] {
  const n = 2 ** z;
  const pixelSize = Math.max(metresPerPixel(latRad, z), 1e-6);
  const reach = radiusM / pixelSize + 0.5;
  const cx = lonToPixelX(lonRad, z);
  const cy = latToPixelY(latRad, z);
  const world = worldPixels(z);

  const y0 = Math.max(0, Math.floor((cy - reach) / TILE_SIZE));
  const y1 = Math.min(n - 1, Math.floor(Math.min(world - 1e-9, cy + reach) / TILE_SIZE));
  let x0 = Math.floor((cx - reach) / TILE_SIZE);
  let x1 = Math.floor((cx + reach) / TILE_SIZE);
  if (x1 - x0 + 1 >= n) {
    x0 = 0;
    x1 = n - 1;
  }

  const tiles: TileId[] = [];
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      tiles.push({ z, x: wrapTileX(x, z), y });
    }
  }
  return tiles;
}

/** Latitude in DEGREES of the centre of every pixel row of a tile, north to south. */
export function tileRowLatitudesDeg(z: number, y: number): Float64Array {
  const out = new Float64Array(TILE_SIZE);
  for (let j = 0; j < TILE_SIZE; j += 1) {
    out[j] = (pixelYToLat(y * TILE_SIZE + j + 0.5, z) * 180) / Math.PI;
  }
  return out;
}

/** Longitude in DEGREES of the centre of every pixel column of a tile, west to east. */
export function tileColLongitudesDeg(z: number, x: number): Float64Array {
  const out = new Float64Array(TILE_SIZE);
  for (let i = 0; i < TILE_SIZE; i += 1) {
    out[i] = (pixelXToLon(x * TILE_SIZE + i + 0.5, z) * 180) / Math.PI;
  }
  return out;
}
