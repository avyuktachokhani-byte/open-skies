/**
 * Where the fair-weather cumulus are: a deterministic field of clouds fixed to the ground, so
 * that flying away and back finds the same clouds. Pure.
 *
 * The world is cut into cells of CELL_DEG of latitude (about 2.8 km) and, in each row, of a
 * longitude span that keeps the cells roughly square. Each cell holds at most one cloud,
 * present with a probability that follows the sky cover; its position inside the cell, its
 * size and its exact base come from a hash of the cell's indices.
 */

export const CELL_DEG = 0.025;
const METRES_PER_DEG = 111_195;

export interface CumulusSpec {
  /** Stable identity of the cell the cloud belongs to. */
  key: string;
  latDeg: number;
  lonDeg: number;
  /** Horizontal diameter, metres. */
  widthM: number;
  /** Vertical extent (base to top), metres. */
  depthM: number;
  /** Base relative to the layer's nominal base, metres (cumulus bases are flat: small spread). */
  baseOffsetM: number;
  /** 0..1 per-cloud random value (shape variety). */
  shape: number;
}

function mix32(value: number): number {
  let h = value | 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return (h ^ (h >>> 16)) >>> 0;
}

/** Uniform 0..1 numbers from a cell's indices and a stream index. */
export function cellRandom(row: number, col: number, stream: number): number {
  const h = mix32(mix32(mix32(row + 0x51ed27) ^ (col + 0x2b7e1516)) ^ (stream * 0x9e3779b9));
  return h / 4_294_967_296;
}

/** Longitude span of the cells in a row (degrees), keeping cells near-square up to high latitude. */
export function rowLonSpan(row: number): number {
  const centreLat = (row + 0.5) * CELL_DEG;
  return CELL_DEG / Math.max(Math.cos((centreLat * Math.PI) / 180), 0.15);
}

/** Probability that a cell holds a cloud for a sky cover (0..1). */
export function cellProbability(coverage: number): number {
  return Math.min(Math.max(coverage, 0) * 1.3, 0.95);
}

/**
 * The clouds whose centres lie within `radiusM` of a point, nearest first, at most `maxCount`.
 * @param coverage sky cover 0..1 of the layer.
 * @param depthRange [min, max] vertical extent of the clouds, metres.
 */
export function cumulusAround(
  latDeg: number,
  lonDeg: number,
  radiusM: number,
  coverage: number,
  depthRange: [number, number],
  maxCount: number,
): CumulusSpec[] {
  const probability = cellProbability(coverage);
  const found: { spec: CumulusSpec; distance: number }[] = [];
  const latSpan = radiusM / METRES_PER_DEG;
  const rowMin = Math.floor((latDeg - latSpan) / CELL_DEG);
  const rowMax = Math.floor((latDeg + latSpan) / CELL_DEG);
  const cosLat = Math.max(Math.cos((latDeg * Math.PI) / 180), 0.05);
  for (let row = rowMin; row <= rowMax; row += 1) {
    if ((row + 1) * CELL_DEG < -90 || row * CELL_DEG > 90) {
      continue;
    }
    const span = rowLonSpan(row);
    const lonReach = Math.min(radiusM / (METRES_PER_DEG * cosLat), 180);
    const colMin = Math.floor((lonDeg - lonReach) / span);
    const colMax = Math.floor((lonDeg + lonReach) / span);
    for (let col = colMin; col <= colMax; col += 1) {
      if (cellRandom(row, col, 0) >= probability) {
        continue;
      }
      const cloudLat = (row + 0.15 + 0.7 * cellRandom(row, col, 1)) * CELL_DEG;
      let cloudLon = (col + 0.15 + 0.7 * cellRandom(row, col, 2)) * span;
      const north = (cloudLat - latDeg) * METRES_PER_DEG;
      const east = (cloudLon - lonDeg) * METRES_PER_DEG * cosLat;
      const distance = Math.hypot(north, east);
      if (distance > radiusM) {
        continue;
      }
      cloudLon -= 360 * Math.floor((cloudLon + 180) / 360);
      const widthM = 650 + 1_150 * cellRandom(row, col, 3);
      const depthM = depthRange[0] + (depthRange[1] - depthRange[0]) * cellRandom(row, col, 4);
      found.push({
        spec: {
          key: `${row}:${col}`,
          latDeg: cloudLat,
          lonDeg: cloudLon,
          widthM,
          depthM,
          baseOffsetM: (cellRandom(row, col, 5) - 0.5) * 120,
          shape: cellRandom(row, col, 6),
        },
        distance,
      });
    }
  }
  found.sort((a, b) => a.distance - b.distance);
  return found.slice(0, Math.max(0, maxCount)).map((entry) => entry.spec);
}

/**
 * How deep a point is inside a cumulus: 0 outside, rising to 1 in the core (the cloud is an
 * ellipsoid of the cloud's width and depth; the outer 40 % of its radius is a soft margin).
 * @param heightAboveBaseM the point's height above the cloud's base.
 */
export function insideCumulus(spec: CumulusSpec, latDeg: number, lonDeg: number, heightAboveBaseM: number): number {
  const cosLat = Math.cos((latDeg * Math.PI) / 180);
  let dLon = lonDeg - spec.lonDeg;
  dLon -= 360 * Math.round(dLon / 360);
  const north = (latDeg - spec.latDeg) * METRES_PER_DEG;
  const east = dLon * METRES_PER_DEG * cosLat;
  const up = heightAboveBaseM - spec.depthM / 2;
  const horizontal = spec.widthM / 2;
  const vertical = spec.depthM / 2;
  const metric = Math.sqrt((north * north + east * east) / (horizontal * horizontal) + (up * up) / (vertical * vertical));
  if (metric >= 1) {
    return 0;
  }
  const t = Math.min((1 - metric) / 0.4, 1);
  return t * t * (3 - 2 * t);
}
