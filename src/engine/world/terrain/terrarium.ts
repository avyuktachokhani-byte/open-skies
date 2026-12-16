/**
 * Turns one "terrarium" elevation tile (AWS Open Data Terrain Tiles, Mapzen format) into the
 * heights the rest of the engine uses. Pure: runs in Node, in the page and in the worker.
 *
 *   metres above mean sea level = R * 256 + G + B / 256 - 32768
 *
 * Four corrections are applied, in this order, because the published tiles need them:
 *
 * 0. Resampling artefacts are removed. Some zoom levels of the pyramid were resampled with a
 *    sharpening kernel across a no-data hole or a bad source sample, and carry its "ringing": a
 *    few samples hundreds of metres too high next to others hundreds of metres too low, inside an
 *    otherwise smooth landscape (seen near Victoria Falls at zoom 7 to 11, on Batam at zoom 8 to
 *    11, in Victoria Harbour at zoom 12; the zoom levels around each are clean). Rendered from a
 *    distance, where the coarse levels are drawn, they stand on the horizon as dark spikes. See
 *    repairArtefacts for what counts as an artefact and what never does.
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
  metresPerPixel,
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

/**
 * Tile side in samples, as a local constant: an imported binding can compile to a property
 * getter, which costs more than the arithmetic in the loops of correction 0.
 */
const SIDE = TILE_SIZE;

/**
 * Correction 0 thresholds. An artefact must stand ARTEFACT_MIN_M or more out of the terrain
 * around it: ordinary relief and the rounding of the encoding never do.
 */
export const ARTEFACT_MIN_M = 40;
/** Largest half-width, in samples, of a ringing pattern (measured: 2 at zoom 9, 6 at zoom 11). */
const RINGING_MAX_RADIUS = 6;
/**
 * Steepest mean slope, as a tangent, that real terrain has over two samples on every side of
 * a lone summit or hole: 70 degrees. A needle steeper than that all round is an artefact.
 */
const NEEDLE_MAX_SLOPE = Math.tan((70 * Math.PI) / 180);
const ARTEFACT_PASSES = 3;
const FILL_MAX_RADIUS = 8;
const FILL_MIN_SAMPLES = 8;

/** Offsets of the 40 samples two and three away from a sample, with the eighth of the compass each lies in. */
const NEEDLE_RING: readonly { dx: number; dy: number; octant: number }[] = (() => {
  const ring: { dx: number; dy: number; octant: number }[] = [];
  for (let dy = -3; dy <= 3; dy += 1) {
    for (let dx = -3; dx <= 3; dx += 1) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) >= 2) {
        const octant = (Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) + 8) % 8;
        ring.push({ dx, dy, octant });
      }
    }
  }
  return ring;
})();

/** Per-candidate scratch space, allocated once per tile. */
interface ArtefactScratch {
  /** Highest / lowest sample at each Chebyshev distance from the candidate (0 = the candidate). */
  ringMax: Float64Array;
  ringMin: Float64Array;
  /** Heights around a needle candidate, for the median. */
  around: Float64Array;
}

/** Marks the samples within `radius` of (cx, cy) that lie above `above` or below `below`. */
function markOutside(
  heights: Float32Array,
  cx: number,
  cy: number,
  radius: number,
  above: number,
  below: number,
  marks: Uint8Array,
  marked: number[],
): void {
  for (let y = cy - radius; y <= cy + radius; y += 1) {
    for (let x = cx - radius; x <= cx + radius; x += 1) {
      const index = y * SIDE + x;
      if (marks[index] === 0 && (heights[index] > above || heights[index] < below)) {
        marks[index] = 1;
        marked.push(index);
      }
    }
  }
}

/** Whether, within `radius` of (cx, cy), a sample above `above` lies next to one below `below`. */
function highNextToLow(
  heights: Float32Array,
  cx: number,
  cy: number,
  radius: number,
  above: number,
  below: number,
): boolean {
  for (let y = cy - radius; y <= cy + radius; y += 1) {
    for (let x = cx - radius; x <= cx + radius; x += 1) {
      if (heights[y * SIDE + x] <= above) {
        continue;
      }
      for (let v = Math.max(cy - radius, y - 1); v <= Math.min(cy + radius, y + 1); v += 1) {
        for (let u = Math.max(cx - radius, x - 1); u <= Math.min(cx + radius, x + 1); u += 1) {
          if (heights[v * SIDE + u] < below) {
            return true;
          }
        }
      }
    }
  }
  return false;
}

/**
 * Ringing: a square around (cx, cy) holds a sample far above, and right next to it a sample far
 * below, every sample of the two-sample-wide band around the square. Real terrain does not do
 * that: a summit stands above its surroundings and a hollow below them, but neighbouring samples
 * that outdo everything around them in opposite directions are the overshoot and undershoot of a
 * resampling kernel, which alternate from one sample to the next. "Far" is ARTEFACT_MIN_M or half the relief of the band, whichever is more,
 * so rugged terrain needs a far larger pattern than a plain. The square grows from 1 to
 * RINGING_MAX_RADIUS until it holds the whole pattern; the samples marked are those outside the
 * band's range by half that margin. Squares whose band would leave the tile are not judged.
 */
function markRinging(
  heights: Float32Array,
  cx: number,
  cy: number,
  scratch: ArtefactScratch,
  marks: Uint8Array,
  marked: number[],
): boolean {
  const reach = Math.min(RINGING_MAX_RADIUS + 2, cx, cy, SIDE - 1 - cx, SIDE - 1 - cy);
  if (reach < 3) {
    return false;
  }
  const { ringMax, ringMin } = scratch;
  ringMax[0] = heights[cy * SIDE + cx];
  ringMin[0] = ringMax[0];
  for (let distance = 1; distance <= reach; distance += 1) {
    let max = Number.NEGATIVE_INFINITY;
    let min = Number.POSITIVE_INFINITY;
    const top = (cy - distance) * SIDE + cx;
    const bottom = (cy + distance) * SIDE + cx;
    for (let k = -distance; k <= distance; k += 1) {
      const a = heights[top + k];
      const b = heights[bottom + k];
      const c = heights[(cy + k) * SIDE + cx - distance];
      const d = heights[(cy + k) * SIDE + cx + distance];
      max = Math.max(max, a, b, c, d);
      min = Math.min(min, a, b, c, d);
    }
    ringMax[distance] = max;
    ringMin[distance] = min;
  }
  let insideMax = ringMax[0];
  let insideMin = ringMin[0];
  for (let radius = 1; radius + 2 <= reach; radius += 1) {
    insideMax = Math.max(insideMax, ringMax[radius]);
    insideMin = Math.min(insideMin, ringMin[radius]);
    const bandMax = Math.max(ringMax[radius + 1], ringMax[radius + 2]);
    const bandMin = Math.min(ringMin[radius + 1], ringMin[radius + 2]);
    const margin = Math.max(ARTEFACT_MIN_M, (bandMax - bandMin) / 2);
    if (
      insideMax > bandMax + margin &&
      insideMin < bandMin - margin &&
      highNextToLow(heights, cx, cy, radius, bandMax + margin, bandMin - margin)
    ) {
      markOutside(heights, cx, cy, radius, bandMax + margin / 2, bandMin - margin / 2, marks, marked);
      return true;
    }
  }
  return false;
}

/**
 * Whether ground two samples from (cx, cy) that is beyond `limit` (in `direction`) touches a
 * neighbour of (cx, cy) that is beyond it too: a ridge (or gully) running out from the sample.
 */
function highGroundConnects(heights: Float32Array, cx: number, cy: number, direction: 1 | -1, limit: number): boolean {
  for (let dy = -2; dy <= 2; dy += 1) {
    for (let dx = -2; dx <= 2; dx += 1) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== 2 || direction * heights[(cy + dy) * SIDE + cx + dx] <= limit) {
        continue;
      }
      // The neighbours of (cx, cy) that touch this sample.
      for (let ny = Math.max(-1, dy - 1); ny <= Math.min(1, dy + 1); ny += 1) {
        for (let nx = Math.max(-1, dx - 1); nx <= Math.min(1, dx + 1); nx += 1) {
          if ((nx !== 0 || ny !== 0) && direction * heights[(cy + ny) * SIDE + cx + nx] > limit) {
            return true;
          }
        }
      }
    }
  }
  return false;
}

/**
 * Needle: a lone sample higher (or lower) than every sample two and three away from it, by more
 * than a NEEDLE_MAX_SLOPE slope over those two samples allows, in seven of the eight directions
 * of the compass. The eighth may hold the next needle of a group, but not ground that connects
 * to the sample (that is the end of a ridge). A ridge or a valley, however steep, continues in
 * two directions and is never a needle. The neighbours that stand out of the
 * ground around it by ARTEFACT_MIN_M too (the shoulders a resampling kernel gives a spike) go
 * with it. Needles whose surroundings would leave the tile are not judged.
 */
function markNeedle(
  heights: Float32Array,
  cx: number,
  cy: number,
  direction: 1 | -1,
  rise: number,
  scratch: ArtefactScratch,
  marks: Uint8Array,
  marked: number[],
): boolean {
  if (cx < 3 || cy < 3 || cx > SIDE - 4 || cy > SIDE - 4) {
    return false;
  }
  const limit = direction * heights[cy * SIDE + cx] - rise;
  let highOctants = 0;
  const { around } = scratch;
  for (let k = 0; k < NEEDLE_RING.length; k += 1) {
    const { dx, dy, octant } = NEEDLE_RING[k];
    const height = direction * heights[(cy + dy) * SIDE + cx + dx];
    around[k] = height;
    if (height > limit) {
      highOctants |= 1 << octant;
    }
  }
  // More than one bit set: high ground in two or more directions.
  if ((highOctants & (highOctants - 1)) !== 0) {
    return false;
  }
  if (highOctants !== 0 && highGroundConnects(heights, cx, cy, direction, limit)) {
    return false;
  }
  const ground = around.sort()[NEEDLE_RING.length / 2];
  if (direction > 0) {
    markOutside(heights, cx, cy, 1, ground + ARTEFACT_MIN_M, Number.NEGATIVE_INFINITY, marks, marked);
  } else {
    markOutside(heights, cx, cy, 1, Number.POSITIVE_INFINITY, -ground - ARTEFACT_MIN_M, marks, marked);
  }
  return true;
}

/**
 * Whether (cx, cy) is a local maximum (1) or minimum (-1) that stands ARTEFACT_MIN_M or more out
 * of the mean of its neighbours; 0 otherwise. Every artefact contains one.
 */
function localExtremum(heights: Float32Array, cx: number, cy: number): 1 | -1 | 0 {
  const height = heights[cy * SIDE + cx];
  let sum = 0;
  let count = 0;
  let max = Number.NEGATIVE_INFINITY;
  let min = Number.POSITIVE_INFINITY;
  for (let y = Math.max(0, cy - 1); y <= Math.min(SIDE - 1, cy + 1); y += 1) {
    for (let x = Math.max(0, cx - 1); x <= Math.min(SIDE - 1, cx + 1); x += 1) {
      if (x !== cx || y !== cy) {
        const neighbour = heights[y * SIDE + x];
        sum += neighbour;
        count += 1;
        max = Math.max(max, neighbour);
        min = Math.min(min, neighbour);
      }
    }
  }
  const mean = sum / count;
  if (height >= max && height - mean >= ARTEFACT_MIN_M) {
    return 1;
  }
  if (height <= min && mean - height >= ARTEFACT_MIN_M) {
    return -1;
  }
  return 0;
}

/**
 * Replaces marked samples by inverse-distance-squared interpolation of the unmarked samples
 * around them (the nearest FILL_MIN_SAMPLES or more, up to FILL_MAX_RADIUS away). All values are
 * computed before any is written, so the fill does not depend on the order of the samples.
 */
function fillMarked(heights: Float32Array, marks: Uint8Array, marked: number[]): void {
  const values = new Float64Array(marked.length);
  for (let k = 0; k < marked.length; k += 1) {
    const cx = marked[k] % SIDE;
    const cy = (marked[k] - cx) / SIDE;
    values[k] = heights[marked[k]];
    for (let radius = 1; radius <= FILL_MAX_RADIUS; radius += 1) {
      let sum = 0;
      let weights = 0;
      let count = 0;
      for (let y = Math.max(0, cy - radius); y <= Math.min(SIDE - 1, cy + radius); y += 1) {
        for (let x = Math.max(0, cx - radius); x <= Math.min(SIDE - 1, cx + radius); x += 1) {
          const index = y * SIDE + x;
          if (marks[index] === 0) {
            const weight = 1 / ((x - cx) ** 2 + (y - cy) ** 2);
            sum += heights[index] * weight;
            weights += weight;
            count += 1;
          }
        }
      }
      if (count >= FILL_MIN_SAMPLES || (radius === FILL_MAX_RADIUS && count > 0)) {
        values[k] = sum / weights;
        break;
      }
    }
  }
  for (let k = 0; k < marked.length; k += 1) {
    heights[marked[k]] = values[k];
    marks[marked[k]] = 0;
  }
}

/**
 * Correction 0: removes resampling artefacts (ringing and lone needles) from raw tile heights.
 * Runs before the other corrections, on the data as published: the undershoot of a pattern at
 * sea would otherwise be clamped away and leave its overshoot looking one-sided.
 * @param y the tile's row: the size of a sample on the ground follows from its latitude.
 * @returns the number of samples replaced.
 */
export function repairArtefacts(heights: Float32Array, z: number, y: number): number {
  const metresPerSample = metresPerPixel(pixelYToLat((y + 0.5) * SIDE, z), z);
  const needleRise = Math.max(ARTEFACT_MIN_M, 2 * metresPerSample * NEEDLE_MAX_SLOPE);
  const marks = new Uint8Array(SIDE * SIDE);
  const scratch: ArtefactScratch = {
    ringMax: new Float64Array(RINGING_MAX_RADIUS + 3),
    ringMin: new Float64Array(RINGING_MAX_RADIUS + 3),
    around: new Float64Array(NEEDLE_RING.length),
  };
  let repaired = 0;
  for (let pass = 0; pass < ARTEFACT_PASSES; pass += 1) {
    const marked: number[] = [];
    for (let cy = 0; cy < SIDE; cy += 1) {
      for (let cx = 0; cx < SIDE; cx += 1) {
        const extremum = localExtremum(heights, cx, cy);
        if (extremum !== 0 && marks[cy * SIDE + cx] === 0) {
          if (!markRinging(heights, cx, cy, scratch, marks, marked)) {
            markNeedle(heights, cx, cy, extremum, needleRise, scratch, marks, marked);
          }
        }
      }
    }
    if (marked.length === 0) {
      break;
    }
    fillMarked(heights, marks, marked);
    repaired += marked.length;
  }
  return repaired;
}

/**
 * Correction 1: raises open water to its surface level. Returns the number of samples changed.
 * @param published the heights as published, when correction 0 has already changed `heights`: a
 *        sample of open water that was below the surface before or after that repair is raised
 *        to it, so a repaired artefact at sea cannot take the height of the shore it was filled
 *        from, nor sink below the water.
 */
export function clampOpenWater(
  heights: Float32Array,
  z: number,
  x: number,
  y: number,
  published: Float32Array = heights,
): number {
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
      const height = Math.min(heights[base + i], published[base + i]);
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
  const published = heights.slice();
  repairArtefacts(heights, z, y);
  clampOpenWater(heights, z, x, y, published);
  repairInvalidLand(heights);
  addGeoid(heights, z, x, y);
  return { heights, ...heightRange(heights) };
}
