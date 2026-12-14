/**
 * Which building tiles to have around the player. Pure.
 *
 * The ring is a capsule: every tile within `radiusM` of the segment from the focus to the point
 * the aircraft reaches in `lookaheadS` seconds (at most `maxAheadM` ahead), so loading runs
 * ahead of a fast aircraft. Tiles are loaded nearest first, with tiles ahead preferred.
 * Hysteresis: a loaded tile is only dropped once it is farther than radiusM + keepMarginM from
 * the capsule, so flying along a tile border does not load and unload the same tiles.
 */
import { BUILDING_ZOOM, buildingTileKey, latToTileY, lonToTileX, tileXToLon, tileYToLat, wrapX } from './tiles';

const EARTH_RADIUS_M = 6_371_000;

export interface RingFocus {
  latRad: number;
  lonRad: number;
  /** North, east, down m/s (only north and east are used). */
  velocityNED?: readonly [number, number, number] | [number, number, number];
}

export interface RingOptions {
  /** Tiles closer than this to the capsule are wanted, metres. */
  radiusM: number;
  /** Seconds of flight to load ahead. Default 20. */
  lookaheadS?: number;
  /** The capsule never extends more than this ahead, metres. Default radiusM. */
  maxAheadM?: number;
  /** Extra distance before a loaded tile is dropped, metres. Default max(500, radiusM / 4). */
  keepMarginM?: number;
  /** Tile zoom. Default BUILDING_ZOOM. */
  zoom?: number;
}

export interface RingTile {
  key: number;
  z: number;
  x: number;
  y: number;
  /** Ground distance from the focus to the nearest point of the tile, metres. */
  distanceM: number;
  /** Load order: lower first (distance, reduced for tiles ahead). */
  score: number;
}

export interface RingPlan {
  /** Tiles to load, best first. */
  wanted: RingTile[];
  /** Keys of tiles that may stay loaded (a superset of `wanted`). */
  keep: Set<number>;
}

interface Rect {
  minN: number;
  maxN: number;
  minE: number;
  maxE: number;
}

/** A tile's extent in metres north / east of the focus (equirectangular around the focus). */
function tileRect(focus: RingFocus, z: number, x: number, y: number): Rect {
  const cosLat = Math.cos(focus.latRad);
  const north = tileYToLat(y, z);
  const south = tileYToLat(y + 1, z);
  let west = tileXToLon(x, z) - focus.lonRad;
  west -= 2 * Math.PI * Math.round(west / (2 * Math.PI));
  const width = tileXToLon(x + 1, z) - tileXToLon(x, z);
  return {
    minN: (south - focus.latRad) * EARTH_RADIUS_M,
    maxN: (north - focus.latRad) * EARTH_RADIUS_M,
    minE: west * EARTH_RADIUS_M * cosLat,
    maxE: (west + width) * EARTH_RADIUS_M * cosLat,
  };
}

function pointRectDistance(n: number, e: number, rect: Rect): number {
  const dn = n < rect.minN ? rect.minN - n : n > rect.maxN ? n - rect.maxN : 0;
  const de = e < rect.minE ? rect.minE - e : e > rect.maxE ? e - rect.maxE : 0;
  return Math.hypot(dn, de);
}

/** Distance from a rectangle to the segment from the origin to (aheadN, aheadE), sampled along the segment. */
function segmentRectDistance(aheadN: number, aheadE: number, rect: Rect): number {
  const length = Math.hypot(aheadN, aheadE);
  const steps = Math.max(1, Math.ceil(length / 250));
  let best = Infinity;
  for (let i = 0; i <= steps; i += 1) {
    const f = i / steps;
    best = Math.min(best, pointRectDistance(aheadN * f, aheadE * f, rect));
  }
  return best;
}

/** The ring around a focus. */
export function planRing(focus: RingFocus, options: RingOptions): RingPlan {
  const z = options.zoom ?? BUILDING_ZOOM;
  const radius = Math.max(options.radiusM, 0);
  const keepMargin = options.keepMarginM ?? Math.max(500, radius / 4);
  const maxAhead = options.maxAheadM ?? radius;
  const lookahead = options.lookaheadS ?? 20;
  const velocity = focus.velocityNED;
  let aheadN = 0;
  let aheadE = 0;
  if (velocity !== undefined && Number.isFinite(velocity[0]) && Number.isFinite(velocity[1])) {
    aheadN = velocity[0] * lookahead;
    aheadE = velocity[1] * lookahead;
    const length = Math.hypot(aheadN, aheadE);
    if (length > maxAhead) {
      aheadN *= maxAhead / length;
      aheadE *= maxAhead / length;
    }
  }
  const aheadLength = Math.hypot(aheadN, aheadE);

  // Candidate tiles: the bounding box of the capsule grown by the keep distance.
  const reach = radius + keepMargin;
  const cosLat = Math.max(Math.cos(focus.latRad), 1e-6);
  const latSpan = (reach + aheadLength) / EARTH_RADIUS_M;
  const lonSpan = (reach + aheadLength) / (EARTH_RADIUS_M * cosLat);
  const n = 2 ** z;
  const yMin = Math.max(0, Math.floor(latToTileY(focus.latRad + latSpan, z)));
  const yMax = Math.min(n - 1, Math.floor(latToTileY(focus.latRad - latSpan, z)));
  const xCentre = lonToTileX(focus.lonRad, z);
  const xSpan = Math.min((lonSpan / (2 * Math.PI)) * n, n / 2);
  const xMin = Math.floor(xCentre - xSpan);
  const xMax = Math.floor(xCentre + xSpan);

  const wanted: RingTile[] = [];
  const keep = new Set<number>();
  for (let y = yMin; y <= yMax; y += 1) {
    for (let rawX = xMin; rawX <= xMax; rawX += 1) {
      const x = wrapX(rawX, z);
      const rect = tileRect(focus, z, x, y);
      const capsule = segmentRectDistance(aheadN, aheadE, rect);
      if (capsule > reach) {
        continue;
      }
      const key = buildingTileKey(z, x, y);
      keep.add(key);
      if (capsule > radius) {
        continue;
      }
      const distanceM = pointRectDistance(0, 0, rect);
      // Prefer tiles ahead: subtract a share of how far ahead the tile's centre is.
      const centreN = (rect.minN + rect.maxN) / 2;
      const centreE = (rect.minE + rect.maxE) / 2;
      const forward = aheadLength > 0 ? (centreN * aheadN + centreE * aheadE) / aheadLength : 0;
      const score = distanceM - 0.5 * Math.min(Math.max(forward, 0), aheadLength);
      wanted.push({ key, z, x, y, distanceM, score });
    }
  }
  wanted.sort((a, b) => a.score - b.score);
  return { wanted, keep };
}

/** Tiles covering a circle (for ensureLoaded), nearest first. */
export function tilesInCircle(latRad: number, lonRad: number, radiusM: number, zoom: number = BUILDING_ZOOM): RingTile[] {
  return planRing({ latRad, lonRad }, { radiusM, keepMarginM: 0, zoom }).wanted;
}

export interface BudgetEntry {
  key: number;
  score: number;
  triangles: number;
}

/**
 * Applies a triangle budget: entries are kept best score first while the running total stays
 * within the budget; from the first entry that does not fit on, everything is dropped (a far
 * tile never stays while a nearer one is missing). The best entry is always kept.
 * @returns the keys that do not fit.
 */
export function overBudget(entries: readonly BudgetEntry[], budget: number): number[] {
  const sorted = [...entries].sort((a, b) => a.score - b.score);
  const dropped: number[] = [];
  let total = 0;
  let full = false;
  sorted.forEach((entry, index) => {
    if (full || (index > 0 && total + entry.triangles > budget)) {
      full = true;
      dropped.push(entry.key);
      return;
    }
    total += entry.triangles;
  });
  return dropped;
}
