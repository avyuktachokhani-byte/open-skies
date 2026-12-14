/**
 * Turns one "terrarium" elevation tile (AWS Open Data Terrain Tiles, Mapzen format) into the
 * heights the rest of the engine uses. Pure: runs in Node, in the page and in the worker.
 *
 *   metres above mean sea level = R * 256 + G + B / 256 - 32768
 *
 * Three corrections are applied, in this order, because the published tiles need them:
 *
 * 1. Open water is clamped to its surface. The tiles carry sea-floor bathymetry, and not even
 *    consistently (zoom <= 10 has it everywhere, zoom >= 11 has 0 m inside SRTM / EU-DEM
 *    coverage). Wherever the Natural Earth mask (oceanMask.ts) says open water, heights below
 *    the water level (0 m; -28 m for the Caspian Sea) are raised to it. Land below sea level
 *    (Dead Sea shore, Death Valley, polders) is not open water and is left alone.
 *
 * 2. Garbage is repaired. Along the edges of some source rasters (GMTED blocks at 60E, 90E, ...
 *    north of 60N and in Antarctica) the tiles contain trenches thousands of metres deep where
 *    a no-data column was interpolated. No land on Earth lies below about -430 m (Dead Sea
 *    shore), so land samples below LAND_FLOOR_M are treated as missing and filled in by linear
 *    interpolation across the gap, row-wise, then column-wise for gaps that span a whole row.
 *
 * 3. Heights become ellipsoidal: + EGM96 geoid undulation (src/lib/geo/geoid.ts). The tile data
 *    is orthometric (SRTM and friends are referenced to EGM96).
 */
import { geoidUndulation } from '@/lib/geo/geoid';
import { maskCellIsLand, maskCol, maskRow, waterLevelOfOpenWater } from './oceanMask';
import {
  TILE_SAMPLES,
  TILE_SIZE,
  pixelXToLon,
  pixelYToLat,
  tileColLongitudesDeg,
  tileRowLatitudesDeg,
} from './tileMath';

/** Land samples below this many metres (MSL) cannot be real; see correction 2 above. */
export const LAND_FLOOR_M = -500;

/** Height in metres above mean sea level encoded by one terrarium pixel. */
export function terrariumHeight(r: number, g: number, b: number): number {
  return r * 256 + g + b / 256 - 32768;
}

/**
 * Decodes the pixels of a 256 x 256 terrarium tile into metres above mean sea level,
 * row-major from the north-west corner. No corrections are applied.
 * @param channels bytes per pixel in `pixels` (3 = RGB, 4 = RGBA; alpha is ignored).
 */
export function decodeTerrariumPixels(pixels: Uint8Array | Uint8ClampedArray, channels: 3 | 4): Float32Array {
  if (pixels.length < TILE_SAMPLES * channels) {
    throw new Error(`Terrain tile has ${pixels.length} bytes, expected ${TILE_SAMPLES * channels}`);
  }
  const heights = new Float32Array(TILE_SAMPLES);
  for (let i = 0, p = 0; i < TILE_SAMPLES; i += 1, p += channels) {
    heights[i] = pixels[p] * 256 + pixels[p + 1] + pixels[p + 2] / 256 - 32768;
  }
  return heights;
}

/** Correction 1: raises open water to its surface level. Returns the number of samples changed. */
export function clampOpenWater(heights: Float32Array, z: number, x: number, y: number): number {
  const lats = tileRowLatitudesDeg(z, y);
  const lons = tileColLongitudesDeg(z, x);
  const cols = new Int32Array(TILE_SIZE);
  for (let i = 0; i < TILE_SIZE; i += 1) {
    cols[i] = maskCol(lons[i]);
  }
  let changed = 0;
  for (let j = 0; j < TILE_SIZE; j += 1) {
    const row = maskRow(lats[j]);
    const base = j * TILE_SIZE;
    for (let i = 0; i < TILE_SIZE; i += 1) {
      const height = heights[base + i];
      if (height < 0 && !maskCellIsLand(row, cols[i])) {
        const level = waterLevelOfOpenWater(lats[j], lons[i]);
        if (height < level) {
          heights[base + i] = level;
          changed += 1;
        }
      }
    }
  }
  return changed;
}

/**
 * Fills runs of invalid samples along one line of the tile (a row or a column).
 * @param start index of the first sample of the line. @param step index distance between samples.
 * @returns false when the whole line is invalid (nothing to interpolate from).
 */
function repairLine(heights: Float32Array, start: number, step: number): boolean {
  let i = 0;
  let anyValid = false;
  while (i < TILE_SIZE) {
    if (!(heights[start + i * step] < LAND_FLOOR_M)) {
      anyValid = true;
      i += 1;
      continue;
    }
    let end = i;
    while (end + 1 < TILE_SIZE && heights[start + (end + 1) * step] < LAND_FLOOR_M) {
      end += 1;
    }
    // The samples next to a trench are pulled down by the same interpolation that made it,
    // without crossing the threshold: widen the gap by a quarter of its length plus one.
    const grow = Math.ceil((end - i + 1) / 4) + 1;
    const from = Math.max(0, i - grow);
    let to = Math.min(TILE_SIZE - 1, end + grow);
    // Never interpolate from a sample that is itself invalid: swallow a gap that follows directly.
    while (to < TILE_SIZE - 1 && heights[start + (to + 1) * step] < LAND_FLOOR_M) {
      to += 1;
    }
    const hasBefore = from > 0;
    const hasAfter = to < TILE_SIZE - 1;
    if (!hasBefore && !hasAfter) {
      return anyValid;
    }
    const before = hasBefore ? heights[start + (from - 1) * step] : heights[start + (to + 1) * step];
    const after = hasAfter ? heights[start + (to + 1) * step] : before;
    const span = to - from + 2;
    for (let k = from; k <= to; k += 1) {
      const t = (k - from + 1) / span;
      heights[start + k * step] = before + (after - before) * t;
    }
    anyValid = true;
    i = to + 1;
  }
  return anyValid;
}

/** Correction 2: replaces impossible land heights. Returns the number of samples that were invalid. */
export function repairInvalidLand(heights: Float32Array): number {
  let invalid = 0;
  for (let i = 0; i < TILE_SAMPLES; i += 1) {
    if (heights[i] < LAND_FLOOR_M) {
      invalid += 1;
    }
  }
  if (invalid === 0) {
    return 0;
  }
  let rowsLeft = false;
  for (let j = 0; j < TILE_SIZE; j += 1) {
    if (!repairLine(heights, j * TILE_SIZE, 1)) {
      rowsLeft = true;
    }
  }
  if (rowsLeft) {
    let columnsLeft = false;
    for (let i = 0; i < TILE_SIZE; i += 1) {
      if (!repairLine(heights, i, TILE_SIZE)) {
        columnsLeft = true;
      }
    }
    if (columnsLeft) {
      // Nothing valid anywhere in the tile: sea level is the only defensible value.
      for (let i = 0; i < TILE_SAMPLES; i += 1) {
        if (heights[i] < LAND_FLOOR_M) {
          heights[i] = 0;
        }
      }
    }
  }
  return invalid;
}

/** Geoid lattice spacing in pixels: exact per pixel for the huge low-zoom tiles, 16 px otherwise. */
function geoidStep(z: number): number {
  return z >= 6 ? 16 : 1;
}

/** Correction 3: adds the geoid undulation, turning orthometric heights into ellipsoidal ones. */
export function addGeoid(heights: Float32Array, z: number, x: number, y: number): void {
  const lats = tileRowLatitudesDeg(z, y);
  const lons = tileColLongitudesDeg(z, x);
  const step = geoidStep(z);
  if (step === 1) {
    for (let j = 0; j < TILE_SIZE; j += 1) {
      const base = j * TILE_SIZE;
      for (let i = 0; i < TILE_SIZE; i += 1) {
        heights[base + i] += geoidUndulation(lats[j], lons[i]);
      }
    }
    return;
  }
  // The geoid grid is 0.5 degrees; from zoom 6 a 16-pixel lattice is finer than that, so
  // interpolating the lattice reproduces the grid's own bilinear surface to well under 0.5 m
  // (and to millimetres at the zoom levels used for collision).
  const nodes = TILE_SIZE / step + 1;
  const lattice = new Float64Array(nodes * nodes);
  // Lattice nodes sit on pixel edges: node n is n * step pixels from the tile's north / west edge.
  const latAt = (edge: number): number => (pixelYToLat(y * TILE_SIZE + edge, z) * 180) / Math.PI;
  const lonAt = (edge: number): number => (pixelXToLon(x * TILE_SIZE + edge, z) * 180) / Math.PI;
  for (let n = 0; n < nodes; n += 1) {
    for (let m = 0; m < nodes; m += 1) {
      lattice[n * nodes + m] = geoidUndulation(latAt(n * step), lonAt(m * step));
    }
  }
  for (let j = 0; j < TILE_SIZE; j += 1) {
    const fy = (j + 0.5) / step;
    const n = Math.min(Math.floor(fy), nodes - 2);
    const ty = fy - n;
    const base = j * TILE_SIZE;
    for (let i = 0; i < TILE_SIZE; i += 1) {
      const fx = (i + 0.5) / step;
      const m = Math.min(Math.floor(fx), nodes - 2);
      const tx = fx - m;
      const top = lattice[n * nodes + m] * (1 - tx) + lattice[n * nodes + m + 1] * tx;
      const bottom = lattice[(n + 1) * nodes + m] * (1 - tx) + lattice[(n + 1) * nodes + m + 1] * tx;
      heights[base + i] += top * (1 - ty) + bottom * ty;
    }
  }
}

export interface ProcessedTile {
  /** Ellipsoidal heights in metres at pixel centres, row-major from the north-west corner. */
  heights: Float32Array;
  minHeight: number;
  maxHeight: number;
}

/** Lowest and highest value of a height array. */
export function heightRange(heights: Float32Array): { minHeight: number; maxHeight: number } {
  let minHeight = Number.POSITIVE_INFINITY;
  let maxHeight = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < heights.length; i += 1) {
    const height = heights[i];
    if (height < minHeight) {
      minHeight = height;
    }
    if (height > maxHeight) {
      maxHeight = height;
    }
  }
  return { minHeight, maxHeight };
}

/**
 * The whole pipeline for one tile: decoded pixels in, corrected ellipsoidal heights out.
 * @param channels bytes per pixel in `pixels`.
 */
export function processTerrariumTile(
  pixels: Uint8Array | Uint8ClampedArray,
  channels: 3 | 4,
  z: number,
  x: number,
  y: number,
): ProcessedTile {
  const heights = decodeTerrariumPixels(pixels, channels);
  clampOpenWater(heights, z, x, y);
  repairInvalidLand(heights);
  addGeoid(heights, z, x, y);
  return { heights, ...heightRange(heights) };
}
