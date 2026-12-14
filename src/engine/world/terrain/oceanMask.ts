/**
 * Land / open-water lookup used to clamp sea-floor bathymetry in the terrain tiles to sea level
 * (see scripts/build-ocean-mask.mjs for the data, its provenance and its bias).
 *
 * Pure: runs in Node, in the page and in the terrain worker. The mask is decoded on first use
 * into one bit per cell (about 2 MB).
 */
import {
  OCEAN_MASK_BASE64,
  OCEAN_MASK_CELLS_PER_DEGREE,
  OCEAN_MASK_COLS,
  OCEAN_MASK_ROWS,
} from './oceanMaskData';

/**
 * The Caspian Sea is not connected to the ocean: its surface lies about 28 m below mean sea
 * level, and the terrain tiles carry its floor at low zoom levels. Open water inside this box
 * (which contains no other open water) is clamped to this level instead of 0.
 */
const CASPIAN = { south: 36, north: 47.6, west: 46, east: 55.5, levelM: -28 } as const;

let landBits: Uint8Array | null = null;

function decodeMask(): Uint8Array {
  const text = atob(OCEAN_MASK_BASE64);
  const bits = new Uint8Array(Math.ceil((OCEAN_MASK_ROWS * OCEAN_MASK_COLS) / 8));
  let position = 0;
  const readRun = (): number => {
    let value = 0;
    let shift = 0;
    for (;;) {
      const byte = text.charCodeAt(position);
      position += 1;
      value |= (byte & 0x7f) << shift;
      if (byte < 0x80) {
        return value;
      }
      shift += 7;
    }
  };
  for (let row = 0; row < OCEAN_MASK_ROWS; row += 1) {
    let col = 0;
    const base = row * OCEAN_MASK_COLS;
    while (col < OCEAN_MASK_COLS) {
      col += readRun();
      const landEnd = col + readRun();
      for (; col < landEnd; col += 1) {
        const bit = base + col;
        bits[bit >> 3] |= 1 << (bit & 7);
      }
    }
  }
  return bits;
}

/** Mask row for a latitude in degrees (clamped to the grid). */
export function maskRow(latDeg: number): number {
  const row = Math.floor((90 - latDeg) * OCEAN_MASK_CELLS_PER_DEGREE);
  return row < 0 ? 0 : row >= OCEAN_MASK_ROWS ? OCEAN_MASK_ROWS - 1 : row;
}

/** Mask column for a longitude in degrees (wrapped to the grid). */
export function maskCol(lonDeg: number): number {
  let col = Math.floor((lonDeg + 180) * OCEAN_MASK_CELLS_PER_DEGREE) % OCEAN_MASK_COLS;
  if (col < 0) {
    col += OCEAN_MASK_COLS;
  }
  return col;
}

/** True when the mask cell is land (lakes included); false for open water. */
export function maskCellIsLand(row: number, col: number): boolean {
  if (landBits === null) {
    landBits = decodeMask();
  }
  const bit = row * OCEAN_MASK_COLS + col;
  return (landBits[bit >> 3] & (1 << (bit & 7))) !== 0;
}

/**
 * Surface level of the open water at a point, in metres above mean sea level: 0 for the ocean,
 * -28 for the Caspian Sea, and null on land (including lakes, whose surface the terrain data has).
 */
export function openWaterLevel(latDeg: number, lonDeg: number): number | null {
  if (!Number.isFinite(latDeg) || !Number.isFinite(lonDeg)) {
    return null;
  }
  if (maskCellIsLand(maskRow(latDeg), maskCol(lonDeg))) {
    return null;
  }
  return waterLevelOfOpenWater(latDeg, lonDeg);
}

/** Level of open water at a point already known to be open water. */
export function waterLevelOfOpenWater(latDeg: number, lonDeg: number): number {
  const lon = lonDeg - 360 * Math.floor((lonDeg + 180) / 360);
  if (latDeg >= CASPIAN.south && latDeg <= CASPIAN.north && lon >= CASPIAN.west && lon <= CASPIAN.east) {
    return CASPIAN.levelM;
  }
  return 0;
}
