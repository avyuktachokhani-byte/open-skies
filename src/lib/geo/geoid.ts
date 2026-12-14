/**
 * EGM96 geoid undulation: the height of mean sea level (the geoid) above the WGS84 ellipsoid.
 *
 *   MSL height = ellipsoidal height - geoidUndulation(lat, lon)
 *
 * The data is real EGM96 (see geoidGrid.ts for provenance and accuracy), sampled every 0.5
 * degrees and interpolated bilinearly. The grid is decoded once, on first use.
 */

import {
  GEOID_GRID_BASE64,
  GEOID_GRID_BASE_M,
  GEOID_GRID_COLS,
  GEOID_GRID_QUANTUM_M,
  GEOID_GRID_ROWS,
  GEOID_GRID_STEP_DEG,
} from './geoidGrid';

let grid: Int16Array | null = null;

function decodeGrid(): Int16Array {
  const text = atob(GEOID_GRID_BASE64);
  const out = new Int16Array(GEOID_GRID_ROWS * GEOID_GRID_COLS);
  let bytePos = 0;
  let bitBuffer = 0;
  let bitCount = 0;
  const read = (bits: number): number => {
    while (bitCount < bits) {
      bitBuffer = (bitBuffer << 8) | text.charCodeAt(bytePos++);
      bitCount += 8;
    }
    bitCount -= bits;
    const value = (bitBuffer >> bitCount) & ((1 << bits) - 1);
    bitBuffer &= (1 << bitCount) - 1;
    return value;
  };
  for (let r = 0; r < GEOID_GRID_ROWS; r++) {
    for (let c = 0; c < GEOID_GRID_COLS; c++) {
      const code = read(2);
      let residual: number;
      if (code === 0) residual = 0;
      else if (code === 1) residual = 1;
      else if (code === 2) residual = -1;
      else {
        const v = read(4);
        residual = v === 15 ? read(12) - 2048 : v - 7;
      }
      const i = r * GEOID_GRID_COLS + c;
      const west = c > 0 ? out[i - 1] : 0;
      const north = r > 0 ? out[i - GEOID_GRID_COLS] : 0;
      const northWest = r > 0 && c > 0 ? out[i - GEOID_GRID_COLS - 1] : 0;
      out[i] = (r === 0 ? west : c === 0 ? north : west + north - northWest) + residual;
    }
  }
  return out;
}

/**
 * Geoid height above the WGS84 ellipsoid in metres at a latitude / longitude in DEGREES.
 * Latitude is clamped to [-90, 90]; longitude may be any real number. Non-finite input gives 0.
 */
export function geoidUndulation(latDeg: number, lonDeg: number): number {
  if (!Number.isFinite(latDeg) || !Number.isFinite(lonDeg)) return 0;
  if (grid === null) grid = decodeGrid();
  const lat = latDeg > 90 ? 90 : latDeg < -90 ? -90 : latDeg;
  const fr = (90 - lat) / GEOID_GRID_STEP_DEG;
  let r0 = Math.floor(fr);
  if (r0 > GEOID_GRID_ROWS - 2) r0 = GEOID_GRID_ROWS - 2;
  const tr = fr - r0;
  let lon = lonDeg % 360;
  if (lon < 0) lon += 360;
  const fc = lon / GEOID_GRID_STEP_DEG;
  let c0 = Math.floor(fc);
  const tc = fc - c0;
  if (c0 >= GEOID_GRID_COLS) c0 -= GEOID_GRID_COLS;
  const c1 = c0 + 1 === GEOID_GRID_COLS ? 0 : c0 + 1;
  const top = r0 * GEOID_GRID_COLS;
  const bottom = top + GEOID_GRID_COLS;
  const a = grid[top + c0] * (1 - tc) + grid[top + c1] * tc;
  const b = grid[bottom + c0] * (1 - tc) + grid[bottom + c1] * tc;
  return GEOID_GRID_BASE_M + GEOID_GRID_QUANTUM_M * (a * (1 - tr) + b * tr);
}
