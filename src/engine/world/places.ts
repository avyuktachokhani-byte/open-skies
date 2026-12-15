/**
 * Nearest-place lookups for the HUD's place name and the maps (brief, Architecture 8: "The HUD
 * place name is the nearest gazetteer place — no external call"). Pure: no DOM, no Cesium.
 *
 * `PlaceIndex` buckets points into a grid of `cellDeg` cells and searches outward ring by ring
 * from the query's cell, stopping once no unvisited cell can hold anything closer than the best
 * point found. Distances are great-circle (spherical) metres; longitude wraps at ±180°.
 */
import { greatCircleDistance, greatCircleInitialBearingDeg } from '@/lib/geo/geodesic';
import { EARTH_MEAN_RADIUS_M } from '@/lib/geo/wgs84';

export interface LatLonItem {
  latDeg: number;
  lonDeg: number;
}

export interface NearestHit<T> {
  item: T;
  distanceM: number;
}

/** The sphere `greatCircleDistance` measures on. */
const EARTH_RADIUS_M = EARTH_MEAN_RADIUS_M;
/** Metres per degree of arc on that sphere. */
const METRES_PER_DEGREE = (EARTH_RADIUS_M * Math.PI) / 180;

export class PlaceIndex<T extends LatLonItem> {
  private readonly cells = new Map<number, T[]>();
  private readonly lonCells: number;
  private readonly latCells: number;
  readonly size: number;

  constructor(
    private readonly items: readonly T[],
    readonly cellDeg = 1,
  ) {
    if (!(cellDeg > 0 && cellDeg <= 30)) {
      throw new Error('cellDeg must be in (0, 30]');
    }
    this.lonCells = Math.ceil(360 / cellDeg);
    this.latCells = Math.ceil(180 / cellDeg);
    for (const item of items) {
      if (!Number.isFinite(item.latDeg) || !Number.isFinite(item.lonDeg)) {
        continue;
      }
      const key = this.key(this.row(item.latDeg), this.column(item.lonDeg));
      let bucket = this.cells.get(key);
      if (bucket === undefined) {
        bucket = [];
        this.cells.set(key, bucket);
      }
      bucket.push(item);
    }
    this.size = items.length;
  }

  private row(latDeg: number): number {
    return Math.min(this.latCells - 1, Math.max(0, Math.floor((latDeg + 90) / this.cellDeg)));
  }

  private column(lonDeg: number): number {
    const wrapped = ((((lonDeg + 180) % 360) + 360) % 360) / this.cellDeg;
    return Math.min(this.lonCells - 1, Math.floor(wrapped));
  }

  private key(row: number, column: number): number {
    return row * this.lonCells + column;
  }

  /**
   * The closest item to the point that passes `accept`, or null when none does.
   * @param maxDistanceM ignore anything farther than this.
   */
  nearest(latDeg: number, lonDeg: number, accept?: (item: T) => boolean, maxDistanceM = Infinity): NearestHit<T> | null {
    if (!Number.isFinite(latDeg) || !Number.isFinite(lonDeg) || this.size === 0) {
      return null;
    }
    const row0 = this.row(latDeg);
    const col0 = this.column(lonDeg);
    const visited = new Set<number>();
    let best: NearestHit<T> | null = null;
    const visit = (row: number, column: number) => {
      if (row < 0 || row >= this.latCells) {
        return;
      }
      const key = this.key(row, ((column % this.lonCells) + this.lonCells) % this.lonCells);
      if (visited.has(key)) {
        return;
      }
      visited.add(key);
      const bucket = this.cells.get(key);
      if (bucket === undefined) {
        return;
      }
      for (const item of bucket) {
        if (accept !== undefined && !accept(item)) {
          continue;
        }
        const distanceM = greatCircleDistance(latDeg, lonDeg, item.latDeg, item.lonDeg);
        if (distanceM <= maxDistanceM && (best === null || distanceM < best.distanceM)) {
          best = { item, distanceM };
        }
      }
    };
    const maxRing = Math.max(this.latCells, Math.ceil(this.lonCells / 2));
    for (let ring = 0; ring <= maxRing; ring++) {
      // The cells whose row or column offset is exactly `ring`.
      for (let offset = -ring; offset <= ring; offset++) {
        visit(row0 - ring, col0 + offset);
        visit(row0 + ring, col0 + offset);
        visit(row0 + offset, col0 - ring);
        visit(row0 + offset, col0 + ring);
      }
      // Lower bound of the distance to any cell outside this ring: `ring` cells along a
      // meridian, or `ring` cells of longitude at the most poleward latitude of the band
      // (haversine with cos(lat1) cos(lat2) >= cos^2 of that latitude).
      const arcRad = (ring * this.cellDeg * Math.PI) / 180;
      const poleward = Math.min(Math.PI / 2, ((Math.abs(latDeg) + (ring + 1) * this.cellDeg) * Math.PI) / 180);
      const alongMeridian = EARTH_RADIUS_M * arcRad;
      const alongParallel = 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.cos(poleward) * Math.sin(Math.min(Math.PI, arcRad) / 2)));
      const bound = Math.min(alongMeridian, alongParallel);
      const found = best as NearestHit<T> | null;
      if ((found !== null && found.distanceM <= bound) || bound > maxDistanceM) {
        break;
      }
    }
    return best;
  }

  /** Every item within `radiusM` of the point that passes `accept`, nearest first. */
  within(latDeg: number, lonDeg: number, radiusM: number, accept?: (item: T) => boolean): NearestHit<T>[] {
    const out: NearestHit<T>[] = [];
    if (!Number.isFinite(latDeg) || !Number.isFinite(lonDeg) || !(radiusM >= 0)) {
      return out;
    }
    const latSpan = radiusM / METRES_PER_DEGREE;
    const cosLat = Math.cos((Math.min(89.9, Math.abs(latDeg) + latSpan) * Math.PI) / 180);
    const lonSpan = Math.min(180, latSpan / Math.max(cosLat, 1e-6));
    const rowMin = this.row(latDeg - latSpan);
    const rowMax = this.row(latDeg + latSpan);
    const columns = Math.min(this.lonCells, Math.ceil((2 * lonSpan) / this.cellDeg) + 2);
    const colStart = this.column(lonDeg - lonSpan);
    for (let row = rowMin; row <= rowMax; row++) {
      for (let c = 0; c < columns; c++) {
        const bucket = this.cells.get(this.key(row, (colStart + c) % this.lonCells));
        if (bucket === undefined) {
          continue;
        }
        for (const item of bucket) {
          if (accept !== undefined && !accept(item)) {
            continue;
          }
          const distanceM = greatCircleDistance(latDeg, lonDeg, item.latDeg, item.lonDeg);
          if (distanceM <= radiusM) {
            out.push({ item, distanceM });
          }
        }
      }
    }
    return out.sort((a, b) => a.distanceM - b.distanceM);
  }

  /** Linear scan; the reference the grid search is tested against. */
  nearestByScan(latDeg: number, lonDeg: number, accept?: (item: T) => boolean): NearestHit<T> | null {
    let best: NearestHit<T> | null = null;
    for (const item of this.items) {
      if (accept !== undefined && !accept(item)) {
        continue;
      }
      const distanceM = greatCircleDistance(latDeg, lonDeg, item.latDeg, item.lonDeg);
      if (best === null || distanceM < best.distanceM) {
        best = { item, distanceM };
      }
    }
    return best;
  }
}

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;

/** Eight-point compass direction for a bearing in degrees. */
export function compassPoint(bearingDeg: number): (typeof COMPASS)[number] {
  const index = Math.round((((bearingDeg % 360) + 360) % 360) / 45) % 8;
  return COMPASS[index];
}

/** Direction from `from` to `to` as an eight-point compass word. */
export function directionWord(from: LatLonItem, to: LatLonItem): (typeof COMPASS)[number] {
  return compassPoint(greatCircleInitialBearingDeg(from.latDeg, from.lonDeg, to.latDeg, to.lonDeg));
}
