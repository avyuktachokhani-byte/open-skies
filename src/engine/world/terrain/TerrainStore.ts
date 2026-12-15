/**
 * The one terrain database of the game: fetches, caches and samples elevation tiles, and
 * serves BOTH the rendered globe (cesiumTerrain.ts builds Cesium heightmaps from `heightGrid`)
 * and the CPU queries physics and collision make (`heightAt`). Collision therefore uses the
 * very data that is drawn, and does not depend on what the camera happens to have loaded.
 *
 * Framework-free and DOM-free (timers, the clock and the tile source are injected), so the
 * whole class is unit-tested in Node.
 *
 * Heights
 * -------
 * Every tile holds 256 x 256 ELLIPSOIDAL heights at pixel centres (see sources.ts). A query is
 * a bilinear interpolation of the four surrounding pixel centres, reaching into neighbouring
 * tiles at tile edges so the surface is continuous across them. Beyond the Web-Mercator limit
 * (85.05 degrees) there is no data: heights there blend linearly from the last data row to a
 * constant at the pole (POLE_HEIGHT_MSL), which keeps the globe closed. That cap is synthetic.
 *
 * Levels
 * ------
 * `collisionLevel` (12): the coarsest level `heightAt` accepts. One pixel is 38 m * cos(lat),
 *   i.e. at or below the ~30 m ground resolution of the global data (SRTM), so nothing the data
 *   knows is lost, and a tile is 10 km * cos(lat) across, so a ring around a fast aircraft is a
 *   handful of tiles.
 * `maxLevel` (14): the finest level fetched. It is what the globe draws at close range (2.4 km
 *   tiles, 9.5 m * cos(lat) pixels: the full detail of the 10 m sources) and what the "contact
 *   ring" right around the aircraft loads, so wheels touch the surface that is on screen.
 * `heightAt` uses the finest cached tile from maxLevel down to collisionLevel.
 *
 * Loading
 * -------
 * Requests are de-duplicated per tile, run at most `maxConcurrent` at a time by priority
 * (collision > focus > render; render requests newest first), are retried with exponential
 * backoff, and are all aborted by `dispose()`. Failed tiles are remembered briefly so they are
 * not hammered. Every finished request is reported through `onRequestSettled` (the world's
 * failover tracker listens). The cache is LRU with a tile-count cap; tiles used in the current
 * tick and pinned tiles are never evicted.
 *
 * Overrides
 * ---------
 * `setOverrides(owner, zones)` replaces the elevation data inside zones (overrides.ts: flatten
 * to a height, or raise missing land, with a blend band). They are applied to every tile when
 * it arrives and, when the zones change, to the cached tiles (from a kept copy of the original
 * data), so `heightAt` and `heightGrid` (the drawn terrain) always read the same overridden
 * surface. Register zones before the area is drawn: the renderer does not ask again for tiles
 * it has already built (the landmarks layer registers its zones when it starts, before the
 * globe requests any tile).
 */
import { geoidUndulation } from '@/lib/geo/geoid';
import type { Vec3 } from '@/sim/types';
import { applyTerrainOverrides, compileTerrainOverrides, zoneTouchesTile, type CompiledTerrainZone, type TerrainOverrideZone } from './overrides';
import type { TerrainTileData, TerrainTileSource } from './sources';
import { heightRange } from './terrarium';
import { isAbortError, TerrainTileError } from './terrariumLoader';
import {
  MERCATOR_MAX_LAT,
  TILE_SIZE,
  latToPixelY,
  lonToPixelX,
  tileKey,
  tilesCoveringCircle,
  worldPixels,
  wrapTileX,
  type TileId,
} from './tileMath';

/** Where the player is: prefetching follows this point, not the camera. */
export interface TerrainFocus {
  latRad: number;
  lonRad: number;
  /** Ellipsoidal height, metres. */
  heightM: number;
  /** Velocity in local north / east / down axes, m/s. Used to load ahead of a moving aircraft. */
  velocityNED?: Vec3;
}

export type TilePriority = 'collision' | 'focus' | 'render';

export interface TerrainStoreOptions {
  source: TerrainTileSource;
  /** Finest level fetched. Default 14, capped by the source. */
  maxLevel?: number;
  /** Coarsest level `heightAt` accepts. Default 12, capped by maxLevel. */
  collisionLevel?: number;
  /** Cache cap in tiles (each is 262 144 bytes). Default 256. */
  maxTiles?: number;
  /** Simultaneous tile loads. Default 6 (browsers allow six HTTP/1.1 connections per host). */
  maxConcurrent?: number;
  /** Attempts per tile before it counts as failed. Default 3. */
  maxAttempts?: number;
  /** First retry delay in milliseconds; doubles per attempt, plus up to 50 % jitter. Default 400. */
  retryBaseMs?: number;
  /** Radius of the collision-level ring kept loaded around the focus, metres. Default 12 000. */
  prefetchRadiusM?: number;
  /** Radius of the finest-level ring kept loaded around the focus, metres. Default 1 200. */
  contactRadiusM?: number;
  /** Called once per finished request: ok, or failed for good (aborts are not reported). */
  onRequestSettled?: (ok: boolean, error: TerrainTileError | null) => void;
  /** Milliseconds, monotonic. Default performance.now. */
  now?: () => number;
  /** Runs `callback` after `delayMs`. Default setTimeout. */
  setTimer?: (callback: () => void, delayMs: number) => void;
  /** 0..1 source for retry jitter. Default Math.random. */
  random?: () => number;
}

export interface TerrainStats {
  /** Tiles in the cache. */
  tiles: number;
  /** Bytes of height data in the cache. */
  bytes: number;
  /** Requests waiting or in flight. */
  pending: number;
  /** Tiles loaded since creation. */
  loaded: number;
  /** Requests that failed for good since creation. */
  failed: number;
  /** Tiles evicted since creation. */
  evicted: number;
  /** Mean decode + correction time per loaded tile, milliseconds (0 when the source does not report it). */
  meanDecodeMs: number;
  /** Bytes downloaded since creation. */
  downloadedBytes: number;
}

interface CachedTile {
  readonly key: number;
  readonly z: number;
  readonly x: number;
  readonly y: number;
  /** The heights in use: the source data with the overrides applied. */
  readonly heights: Float32Array;
  minHeight: number;
  maxHeight: number;
  /** The source data before the overrides changed it; null when no override touches the tile. */
  original: Float32Array | null;
  lastUsed: number;
  pinned: boolean;
}

interface PendingTile {
  readonly key: number;
  readonly z: number;
  readonly x: number;
  readonly y: number;
  priority: number;
  sequence: number;
  attempts: number;
  /** Waiting in the queue (not in flight and not sleeping before a retry). */
  queued: boolean;
  readonly promise: Promise<CachedTile>;
  resolve: (tile: CachedTile) => void;
  reject: (error: unknown) => void;
}

const PRIORITY: Record<TilePriority, number> = { collision: 0, focus: 1, render: 2 };

/** Mean-sea-level height the synthetic polar caps converge to: Arctic Ocean; Amundsen-Scott station, 2835 m. */
export const POLE_HEIGHT_MSL = { north: 0, south: 2835 } as const;

/** `ensureLoaded` never loads more than this radius at once, metres. */
export const MAX_ENSURE_RADIUS_M = 40_000;
/** Above this ellipsoidal height no ground contact is possible, so the contact ring is skipped. */
const CONTACT_RING_CEILING_M = 9_500;
/** Seconds of flight the collision ring is extended ahead of the aircraft. */
const LOOKAHEAD_COLLISION_S = 25;
/** Seconds of flight the contact ring is extended ahead of the aircraft. */
const LOOKAHEAD_CONTACT_S = 6;
/** The prefetch rings are recomputed after the focus moved this far, metres... */
const REFOCUS_DISTANCE_M = 150;
/** ...or after this long, milliseconds (failed tiles become retryable). */
const REFOCUS_INTERVAL_MS = 2_000;
/** How long a failed tile is not requested again, milliseconds. */
const FAILED_TTL_MS = 15_000;
const MISSING_TTL_MS = 600_000;
const POLAR_SPAN = Math.PI / 2 - MERCATOR_MAX_LAT;
const EARTH_RADIUS_M = 6_371_000;

function abortError(): DOMException {
  return new DOMException('The terrain store was disposed', 'AbortError');
}

export class TerrainStore {
  readonly source: TerrainTileSource;
  readonly maxLevel: number;
  readonly collisionLevel: number;

  private readonly tiles = new Map<number, CachedTile>();
  private readonly pending = new Map<number, PendingTile>();
  private readonly failedUntil = new Map<number, { until: number; error: TerrainTileError }>();
  private readonly pinnedKeys = new Set<number>();
  private readonly abort = new AbortController();
  private readonly now: () => number;
  private readonly setTimer: (callback: () => void, delayMs: number) => void;
  private readonly random: () => number;
  private readonly maxConcurrent: number;
  private readonly maxAttempts: number;
  private readonly retryBaseMs: number;
  private readonly onRequestSettled: ((ok: boolean, error: TerrainTileError | null) => void) | undefined;
  private readonly poleHeights: { north: number; south: number };

  private maxTiles: number;
  private prefetchRadiusM: number;
  private contactRadiusM: number;
  private inFlight = 0;
  private sequence = 0;
  private tick = 1;
  private disposed = false;
  private memo: CachedTile | null = null;

  private readonly overrideOwners = new Map<string, readonly TerrainOverrideZone[]>();
  private overrides: CompiledTerrainZone[] = [];

  private focus: TerrainFocus | null = null;
  private wanted: TileId[] = [];
  private lastRingLat = Number.NaN;
  private lastRingLon = Number.NaN;
  private lastRingAt = Number.NEGATIVE_INFINITY;

  private loadedCount = 0;
  private failedCount = 0;
  private evictedCount = 0;
  private decodeMsTotal = 0;
  private decodeSamples = 0;
  private downloadedBytes = 0;

  constructor(options: TerrainStoreOptions) {
    this.source = options.source;
    this.maxLevel = Math.max(0, Math.min(options.maxLevel ?? 14, options.source.maxLevel));
    this.collisionLevel = Math.max(0, Math.min(options.collisionLevel ?? 12, this.maxLevel));
    this.maxTiles = Math.max(16, options.maxTiles ?? 256);
    this.maxConcurrent = Math.max(1, options.maxConcurrent ?? 6);
    this.maxAttempts = Math.max(1, options.maxAttempts ?? 3);
    this.retryBaseMs = options.retryBaseMs ?? 400;
    this.prefetchRadiusM = options.prefetchRadiusM ?? 12_000;
    this.contactRadiusM = options.contactRadiusM ?? 1_200;
    this.onRequestSettled = options.onRequestSettled;
    this.now = options.now ?? (() => performance.now());
    this.setTimer = options.setTimer ?? ((callback, delayMs) => void setTimeout(callback, delayMs));
    this.random = options.random ?? Math.random;
    this.poleHeights = {
      north: POLE_HEIGHT_MSL.north + geoidUndulation(90, 0),
      south: POLE_HEIGHT_MSL.south + geoidUndulation(-90, 0),
    };
  }

  /** True when the source is one constant height everywhere (offline ellipsoid): no tiles exist. */
  get isUniform(): boolean {
    return this.source.constantHeight !== undefined;
  }

  get stats(): TerrainStats {
    return {
      tiles: this.tiles.size,
      bytes: this.tiles.size * TILE_SIZE * TILE_SIZE * Float32Array.BYTES_PER_ELEMENT,
      pending: this.pending.size,
      loaded: this.loadedCount,
      failed: this.failedCount,
      evicted: this.evictedCount,
      meanDecodeMs: this.decodeSamples > 0 ? this.decodeMsTotal / this.decodeSamples : 0,
      downloadedBytes: this.downloadedBytes,
    };
  }

  /** Changes the cache cap (graphics quality, device class). Evicts at once if over the new cap. */
  setMaxTiles(maxTiles: number): void {
    this.maxTiles = Math.max(16, Math.floor(maxTiles));
    this.evict();
  }

  /** Changes the radii of the rings kept loaded around the focus, metres. */
  setPrefetch(prefetchRadiusM: number, contactRadiusM: number = this.contactRadiusM): void {
    this.prefetchRadiusM = Math.min(Math.max(prefetchRadiusM, 0), MAX_ENSURE_RADIUS_M);
    this.contactRadiusM = Math.min(Math.max(contactRadiusM, 0), this.prefetchRadiusM);
    this.lastRingAt = Number.NEGATIVE_INFINITY;
  }

  /**
   * Ellipsoidal terrain height in metres at a point (radians), bilinear, from the finest cached
   * tile between `maxLevel` and `collisionLevel`.
   * @returns undefined when no such tile is cached there: the terrain is UNKNOWN, not absent.
   */
  heightAt(latRad: number, lonRad: number): number | undefined {
    if (this.source.constantHeight !== undefined) {
      return this.source.constantHeight;
    }
    if (!Number.isFinite(latRad) || !Number.isFinite(lonRad)) {
      return undefined;
    }
    for (let z = this.maxLevel; z >= this.collisionLevel; z -= 1) {
      const height = this.sampleLevel(z, latRad, lonRad);
      if (height !== undefined) {
        return height;
      }
    }
    return undefined;
  }

  /** The zoom level `heightAt` would answer from at a point, or undefined when unknown there. */
  levelAt(latRad: number, lonRad: number): number | undefined {
    if (this.source.constantHeight !== undefined) {
      return 0;
    }
    for (let z = this.maxLevel; z >= this.collisionLevel; z -= 1) {
      if (this.sampleLevel(z, latRad, lonRad) !== undefined) {
        return z;
      }
    }
    return undefined;
  }

  /**
   * Highest terrain height stored in the collision-level tile under a point: an upper bound for
   * the terrain anywhere in that tile, used to skip empty air when casting rays.
   */
  ceilingAt(latRad: number, lonRad: number): number | undefined {
    if (this.source.constantHeight !== undefined) {
      return this.source.constantHeight;
    }
    const z = this.collisionLevel;
    const tile = this.cachedTileAt(z, lonToPixelX(lonRad, z), latToPixelY(latRad, z));
    return tile?.maxHeight;
  }

  /**
   * Loads what `heightAt` needs within `radiusM` (capped at MAX_ENSURE_RADIUS_M) of a point:
   * every collision-level tile and, close to the point, the finest level.
   * @returns true when the collision-level tiles are all loaded; false when any failed or the
   *          store was disposed. Never rejects.
   */
  async ensureLoaded(latRad: number, lonRad: number, radiusM: number): Promise<boolean> {
    if (this.source.constantHeight !== undefined) {
      return true;
    }
    if (this.disposed || !Number.isFinite(latRad) || !Number.isFinite(lonRad)) {
      return false;
    }
    const radius = Math.min(Math.max(radiusM, 0), MAX_ENSURE_RADIUS_M);
    const lat = Math.min(Math.max(latRad, -MERCATOR_MAX_LAT), MERCATOR_MAX_LAT);
    const coarse = tilesCoveringCircle(lat, lonRad, radius, this.collisionLevel);
    const fine =
      this.maxLevel > this.collisionLevel
        ? tilesCoveringCircle(lat, lonRad, Math.min(radius, this.contactRadiusM), this.maxLevel)
        : [];
    const required = Promise.all(coarse.map((tile) => this.requestTile(tile.z, tile.x, tile.y, 'collision')));
    const optional = Promise.allSettled(fine.map((tile) => this.requestTile(tile.z, tile.x, tile.y, 'collision')));
    try {
      await required;
      await optional;
      return !this.disposed;
    } catch {
      await optional;
      return false;
    }
  }

  /** Sets the point prefetching follows (the aircraft), or null to stop prefetching. */
  setFocus(focus: TerrainFocus | null): void {
    this.focus = focus;
  }

  /**
   * Call once per frame: advances the LRU clock and keeps the rings around the focus loaded.
   * Cheap when the focus has not moved.
   */
  update(): void {
    this.tick += 1;
    this.evict();
    const focus = this.focus;
    if (this.disposed || focus === null || this.source.constantHeight !== undefined) {
      return;
    }
    if (!Number.isFinite(focus.latRad) || !Number.isFinite(focus.lonRad)) {
      return;
    }

    const now = this.now();
    const movedM =
      Math.hypot(focus.latRad - this.lastRingLat, (focus.lonRad - this.lastRingLon) * Math.cos(focus.latRad)) *
      EARTH_RADIUS_M;
    if (!(movedM < REFOCUS_DISTANCE_M) || now - this.lastRingAt >= REFOCUS_INTERVAL_MS) {
      this.lastRingLat = focus.latRad;
      this.lastRingLon = focus.lonRad;
      this.lastRingAt = now;
      this.wanted = this.ringTiles(focus);
    }
    for (const id of this.wanted) {
      const tile = this.tiles.get(tileKey(id.z, id.x, id.y));
      if (tile !== undefined) {
        tile.lastUsed = this.tick;
      } else if (!this.pending.has(tileKey(id.z, id.x, id.y))) {
        this.requestTile(id.z, id.x, id.y, 'focus').catch(() => {
          // Reported through onRequestSettled; the ring asks again once the failure expires.
        });
      }
    }
  }

  /**
   * Requests one tile (cached, in flight or new). Rejects with TerrainTileError when it cannot
   * be loaded, or with an AbortError after dispose().
   */
  requestTile(z: number, x: number, y: number, priority: TilePriority): Promise<CachedTileView> {
    return this.requestInternal(z, x, y, PRIORITY[priority]);
  }

  /**
   * Sets (replaces) the terrain override zones of one owner; an empty list removes them. The
   * cached tiles they touch, or touched before, are recomputed at once; tiles loaded later get
   * them as they arrive. No effect on a uniform source (offline ellipsoid).
   * @throws on an invalid zone (overrides.ts terrainZoneProblems); nothing changes then.
   */
  setOverrides(owner: string, zones: readonly TerrainOverrideZone[]): void {
    const owners = new Map(this.overrideOwners);
    if (zones.length === 0) {
      owners.delete(owner);
    } else {
      owners.set(owner, [...zones]);
    }
    const compiled = compileTerrainOverrides([...owners.values()].flat());
    this.overrideOwners.clear();
    for (const [name, list] of owners) {
      this.overrideOwners.set(name, list);
    }
    this.overrides = compiled;
    for (const tile of this.tiles.values()) {
      if (tile.original !== null || compiled.some((zone) => zoneTouchesTile(zone, tile.z, tile.x, tile.y))) {
        this.applyOverrides(tile);
      }
    }
  }

  /** The override zones in effect, in the order they apply. */
  get overrideZones(): readonly TerrainOverrideZone[] {
    return this.overrides.map((compiled) => compiled.zone);
  }

  /** Keeps a cached or future tile out of LRU eviction (the world pins the root tile). */
  pinTile(z: number, x: number, y: number): void {
    const key = tileKey(z, x, y);
    this.pinnedKeys.add(key);
    const tile = this.tiles.get(key);
    if (tile !== undefined) {
      tile.pinned = true;
    }
  }

  /**
   * Heights for a regular latitude / longitude grid, for the renderer: `width` columns from
   * `west` to `east` and `height` rows from `north` to `south` (radians, edges included),
   * row-major from the north-west corner, sampled from source zoom `z` exactly as `heightAt`
   * samples.
   * @returns the grid at once when every tile needed is cached, otherwise a promise that
   *          rejects if a needed tile cannot be loaded.
   */
  heightGrid(
    west: number,
    south: number,
    east: number,
    north: number,
    width: number,
    height: number,
    z: number,
  ): Float32Array | Promise<Float32Array> {
    if (this.source.constantHeight !== undefined) {
      return new Float32Array(width * height).fill(this.source.constantHeight);
    }
    const level = Math.max(0, Math.min(Math.round(z), this.maxLevel));
    const missing: Promise<unknown>[] = [];
    for (const id of this.tilesForRectangle(west, south, east, north, level)) {
      const tile = this.tiles.get(tileKey(id.z, id.x, id.y));
      if (tile === undefined) {
        missing.push(this.requestInternal(id.z, id.x, id.y, PRIORITY.render));
      } else {
        tile.lastUsed = this.tick;
      }
    }
    if (missing.length === 0) {
      return this.sampleGrid(west, south, east, north, width, height, level);
    }
    return Promise.all(missing).then(() => this.sampleGrid(west, south, east, north, width, height, level));
  }

  /** Aborts every request, rejects every waiter and empties the cache. Idempotent. */
  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.abort.abort();
    const error = abortError();
    for (const pending of this.pending.values()) {
      pending.reject(error);
    }
    this.pending.clear();
    this.tiles.clear();
    this.failedUntil.clear();
    this.memo = null;
    this.wanted = [];
    this.focus = null;
    this.source.dispose?.();
  }

  // ---------------------------------------------------------------------------------------
  // Sampling
  // ---------------------------------------------------------------------------------------

  /** The cached tile at zoom z containing a global pixel position, if any. */
  private cachedTileAt(z: number, px: number, py: number): CachedTile | undefined {
    const n = 2 ** z;
    const tx = wrapTileX(Math.floor(px / TILE_SIZE), z);
    const ty = Math.min(Math.max(Math.floor(py / TILE_SIZE), 0), n - 1);
    const memo = this.memo;
    if (memo !== null && memo.z === z && memo.x === tx && memo.y === ty) {
      return memo;
    }
    const tile = this.tiles.get(tileKey(z, tx, ty));
    if (tile !== undefined) {
      this.memo = tile;
    }
    return tile;
  }

  private sampleLevel(z: number, latRad: number, lonRad: number): number | undefined {
    const px = lonToPixelX(lonRad, z);
    const py = latToPixelY(latRad, z);
    const height = this.bilinear(z, px, py);
    if (height === undefined) {
      return undefined;
    }
    const beyond = Math.abs(latRad) - MERCATOR_MAX_LAT;
    if (beyond <= 0) {
      return height;
    }
    const pole = latRad > 0 ? this.poleHeights.north : this.poleHeights.south;
    return height + (pole - height) * Math.min(beyond / POLAR_SPAN, 1);
  }

  /**
   * Bilinear height at a global pixel position (pixel centres at half-integers).
   * @returns undefined when the tile containing the position is not cached. Neighbouring tiles
   *          are used when cached; otherwise the edge pixel of the home tile is repeated.
   */
  private bilinear(z: number, px: number, py: number): number | undefined {
    const home = this.cachedTileAt(z, px, py);
    if (home === undefined) {
      return undefined;
    }
    home.lastUsed = this.tick;

    const gx = px - 0.5;
    const gy = py - 0.5;
    const x0 = Math.floor(gx);
    const y0 = Math.floor(gy);
    const fx = gx - x0;
    const fy = gy - y0;
    const lx = x0 - home.x * TILE_SIZE;
    const ly = y0 - home.y * TILE_SIZE;

    if (lx >= 0 && lx < TILE_SIZE - 1 && ly >= 0 && ly < TILE_SIZE - 1) {
      const heights = home.heights;
      const i = ly * TILE_SIZE + lx;
      const top = heights[i] + (heights[i + 1] - heights[i]) * fx;
      const bottom = heights[i + TILE_SIZE] + (heights[i + TILE_SIZE + 1] - heights[i + TILE_SIZE]) * fx;
      return top + (bottom - top) * fy;
    }

    const h00 = this.pixel(z, x0, y0, home);
    const h10 = this.pixel(z, x0 + 1, y0, home);
    const h01 = this.pixel(z, x0, y0 + 1, home);
    const h11 = this.pixel(z, x0 + 1, y0 + 1, home);
    const top = h00 + (h10 - h00) * fx;
    const bottom = h01 + (h11 - h01) * fx;
    return top + (bottom - top) * fy;
  }

  /** One height sample by global pixel index, from its own tile when cached, else clamped into `home`. */
  private pixel(z: number, ix: number, iy: number, home: CachedTile): number {
    const world = worldPixels(z);
    const y = iy < 0 ? 0 : iy >= world ? world - 1 : iy;
    const x = ((ix % world) + world) % world;
    const tx = Math.floor(x / TILE_SIZE);
    const ty = Math.floor(y / TILE_SIZE);
    let tile: CachedTile | undefined = home;
    if (tx !== home.x || ty !== home.y) {
      tile = this.tiles.get(tileKey(z, tx, ty));
    }
    if (tile !== undefined) {
      tile.lastUsed = this.tick;
      return tile.heights[(y - ty * TILE_SIZE) * TILE_SIZE + (x - tx * TILE_SIZE)];
    }
    // Neighbour not loaded: repeat the nearest pixel of the home tile.
    const lx = ix - home.x * TILE_SIZE;
    const cx = lx < 0 ? 0 : lx > TILE_SIZE - 1 ? TILE_SIZE - 1 : lx;
    const ly = y - home.y * TILE_SIZE;
    const cy = ly < 0 ? 0 : ly > TILE_SIZE - 1 ? TILE_SIZE - 1 : ly;
    return home.heights[cy * TILE_SIZE + cx];
  }

  /** Tiles at zoom z needed to sample bilinearly anywhere in a rectangle (radians; east >= west). */
  private tilesForRectangle(west: number, south: number, east: number, north: number, z: number): TileId[] {
    const n = 2 ** z;
    const world = worldPixels(z);
    const pxWest = ((west + Math.PI) / (2 * Math.PI)) * world;
    const pxEast = ((east + Math.PI) / (2 * Math.PI)) * world;
    let x0 = Math.floor((pxWest - 0.5) / TILE_SIZE);
    let x1 = Math.floor((pxEast + 0.5) / TILE_SIZE);
    if (x1 - x0 + 1 >= n) {
      x0 = 0;
      x1 = n - 1;
    }
    const y0 = Math.max(0, Math.floor((latToPixelY(north, z) - 0.5) / TILE_SIZE));
    const y1 = Math.min(n - 1, Math.floor((latToPixelY(south, z) + 0.5) / TILE_SIZE));
    const ids: TileId[] = [];
    for (let y = y0; y <= y1; y += 1) {
      for (let x = x0; x <= x1; x += 1) {
        ids.push({ z, x: wrapTileX(x, z), y });
      }
    }
    return ids;
  }

  private sampleGrid(
    west: number,
    south: number,
    east: number,
    north: number,
    width: number,
    height: number,
    z: number,
  ): Float32Array {
    const world = worldPixels(z);
    const out = new Float32Array(width * height);
    const columns = new Float64Array(width);
    for (let i = 0; i < width; i += 1) {
      const lon = width > 1 ? west + ((east - west) * i) / (width - 1) : west;
      let unit = (lon + Math.PI) / (2 * Math.PI);
      unit -= Math.floor(unit);
      columns[i] = unit * world;
    }
    for (let j = 0; j < height; j += 1) {
      const lat = height > 1 ? north - ((north - south) * j) / (height - 1) : north;
      const py = latToPixelY(lat, z);
      const beyond = Math.abs(lat) - MERCATOR_MAX_LAT;
      const polar = beyond > 0 ? Math.min(beyond / POLAR_SPAN, 1) : 0;
      const pole = lat > 0 ? this.poleHeights.north : this.poleHeights.south;
      const base = j * width;
      for (let i = 0; i < width; i += 1) {
        // Every tile the rectangle needs was loaded before sampling; a tile evicted in between
        // (only possible under an extreme cap) leaves the pole / sea-level value in its place.
        const sample = this.bilinear(z, columns[i], py) ?? pole;
        out[base + i] = polar > 0 ? sample + (pole - sample) * polar : sample;
      }
    }
    return out;
  }

  // ---------------------------------------------------------------------------------------
  // Prefetch rings
  // ---------------------------------------------------------------------------------------

  private ringTiles(focus: TerrainFocus): TileId[] {
    const lat = Math.min(Math.max(focus.latRad, -MERCATOR_MAX_LAT), MERCATOR_MAX_LAT);
    const lon = focus.lonRad;
    const velocity = focus.velocityNED;
    const north = velocity?.[0] ?? 0;
    const east = velocity?.[1] ?? 0;
    const offset = (seconds: number): [number, number] => {
      const cos = Math.max(Math.cos(lat), 0.01);
      const aheadLat = lat + (north * seconds) / EARTH_RADIUS_M;
      return [
        Math.min(Math.max(aheadLat, -MERCATOR_MAX_LAT), MERCATOR_MAX_LAT),
        lon + (east * seconds) / (EARTH_RADIUS_M * cos),
      ];
    };

    const seen = new Set<number>();
    const ids: TileId[] = [];
    const add = (tiles: TileId[]) => {
      for (const tile of tiles) {
        const key = tileKey(tile.z, tile.x, tile.y);
        if (!seen.has(key)) {
          seen.add(key);
          ids.push(tile);
        }
      }
    };

    // The contact ring first: it is requested first.
    if (this.maxLevel > this.collisionLevel && focus.heightM < CONTACT_RING_CEILING_M && this.contactRadiusM > 0) {
      add(tilesCoveringCircle(lat, lon, this.contactRadiusM, this.maxLevel));
      const [aheadLat, aheadLon] = offset(LOOKAHEAD_CONTACT_S);
      add(tilesCoveringCircle(aheadLat, aheadLon, this.contactRadiusM, this.maxLevel));
    }
    add(tilesCoveringCircle(lat, lon, this.prefetchRadiusM, this.collisionLevel));
    const [aheadLat, aheadLon] = offset(LOOKAHEAD_COLLISION_S);
    add(tilesCoveringCircle(aheadLat, aheadLon, this.prefetchRadiusM, this.collisionLevel));
    return ids;
  }

  // ---------------------------------------------------------------------------------------
  // Requests
  // ---------------------------------------------------------------------------------------

  private requestInternal(z: number, x: number, y: number, priority: number): Promise<CachedTile> {
    const key = tileKey(z, x, y);
    const cached = this.tiles.get(key);
    if (cached !== undefined) {
      cached.lastUsed = this.tick;
      return Promise.resolve(cached);
    }
    if (this.disposed) {
      return Promise.reject(abortError());
    }
    const existing = this.pending.get(key);
    if (existing !== undefined) {
      if (priority < existing.priority) {
        existing.priority = priority;
      }
      this.sequence += 1;
      existing.sequence = this.sequence;
      return existing.promise;
    }
    const failed = this.failedUntil.get(key);
    if (failed !== undefined) {
      if (this.now() < failed.until) {
        return Promise.reject(failed.error);
      }
      this.failedUntil.delete(key);
    }

    let resolve!: (tile: CachedTile) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<CachedTile>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    // Callers that only care about the cache (prefetch) may not attach handlers.
    promise.catch(() => {});
    this.sequence += 1;
    this.pending.set(key, {
      key,
      z,
      x,
      y,
      priority,
      sequence: this.sequence,
      attempts: 0,
      queued: true,
      promise,
      resolve,
      reject,
    });
    this.pump();
    return promise;
  }

  /** Starts queued requests while there is capacity, best priority first. */
  private pump(): void {
    while (!this.disposed && this.inFlight < this.maxConcurrent) {
      let best: PendingTile | null = null;
      for (const candidate of this.pending.values()) {
        if (!candidate.queued) {
          continue;
        }
        if (
          best === null ||
          candidate.priority < best.priority ||
          (candidate.priority === best.priority &&
            // Render requests: newest first (the camera has moved on from old ones).
            (candidate.priority === PRIORITY.render
              ? candidate.sequence > best.sequence
              : candidate.sequence < best.sequence))
        ) {
          best = candidate;
        }
      }
      if (best === null) {
        return;
      }
      this.start(best);
    }
  }

  private start(pending: PendingTile): void {
    pending.queued = false;
    pending.attempts += 1;
    this.inFlight += 1;
    this.source.loadTile(pending.z, pending.x, pending.y, this.abort.signal).then(
      (data) => {
        this.inFlight -= 1;
        this.finish(pending, data);
        this.pump();
      },
      (error: unknown) => {
        this.inFlight -= 1;
        this.fail(pending, error);
        this.pump();
      },
    );
  }

  private finish(pending: PendingTile, data: TerrainTileData): void {
    if (this.disposed || this.pending.get(pending.key) !== pending) {
      return;
    }
    this.pending.delete(pending.key);
    const tile: CachedTile = {
      key: pending.key,
      z: pending.z,
      x: pending.x,
      y: pending.y,
      heights: data.heights,
      minHeight: data.minHeight,
      maxHeight: data.maxHeight,
      original: null,
      lastUsed: this.tick,
      pinned: this.pinnedKeys.has(pending.key),
    };
    if (this.overrides.length > 0) {
      this.applyOverrides(tile);
    }
    this.tiles.set(tile.key, tile);
    this.loadedCount += 1;
    if (data.decodeMs !== undefined && data.decodeMs > 0) {
      this.decodeMsTotal += data.decodeMs;
      this.decodeSamples += 1;
    }
    this.downloadedBytes += data.downloadBytes ?? 0;
    this.evict();
    this.onRequestSettled?.(true, null);
    pending.resolve(tile);
  }

  private fail(pending: PendingTile, error: unknown): void {
    if (this.disposed || this.pending.get(pending.key) !== pending) {
      return;
    }
    if (isAbortError(error)) {
      this.pending.delete(pending.key);
      pending.reject(error);
      return;
    }
    const tileError =
      error instanceof TerrainTileError ? error : new TerrainTileError(`Terrain tile failed: ${String(error)}`, null, false);

    if (!tileError.permanent && pending.attempts < this.maxAttempts) {
      const delay = this.retryBaseMs * 2 ** (pending.attempts - 1) * (1 + 0.5 * this.random());
      this.setTimer(() => {
        if (!this.disposed && this.pending.get(pending.key) === pending) {
          pending.queued = true;
          this.pump();
        }
      }, delay);
      return;
    }

    this.pending.delete(pending.key);
    this.failedUntil.set(pending.key, {
      until: this.now() + (tileError.permanent ? MISSING_TTL_MS : FAILED_TTL_MS),
      error: tileError,
    });
    this.failedCount += 1;
    // A tile that does not exist says nothing about the health of the server.
    if (!tileError.permanent) {
      this.onRequestSettled?.(false, tileError);
    }
    pending.reject(tileError);
  }

  /** Recomputes a tile's heights: its original data with the zones that touch it applied. */
  private applyOverrides(tile: CachedTile): void {
    const zones = this.overrides.filter((zone) => zoneTouchesTile(zone, tile.z, tile.x, tile.y));
    const original = tile.original ?? (zones.length > 0 ? tile.heights.slice() : null);
    if (original === null) {
      return;
    }
    tile.heights.set(original);
    const changed = zones.length > 0 ? applyTerrainOverrides(tile.heights, tile.z, tile.x, tile.y, zones) : 0;
    tile.original = changed > 0 ? original : null;
    const range = heightRange(tile.heights);
    tile.minHeight = range.minHeight;
    tile.maxHeight = range.maxHeight;
  }

  /** Drops least-recently-used tiles until the cache is within its cap. */
  private evict(): void {
    if (this.tiles.size <= this.maxTiles) {
      return;
    }
    const candidates: CachedTile[] = [];
    for (const tile of this.tiles.values()) {
      if (!tile.pinned && tile.lastUsed < this.tick) {
        candidates.push(tile);
      }
    }
    candidates.sort((a, b) => a.lastUsed - b.lastUsed);
    for (const tile of candidates) {
      if (this.tiles.size <= this.maxTiles) {
        break;
      }
      this.tiles.delete(tile.key);
      this.evictedCount += 1;
      if (this.memo === tile) {
        this.memo = null;
      }
    }
  }
}

/** What `requestTile` resolves to: one cached tile (read-only). */
export interface CachedTileView {
  readonly z: number;
  readonly x: number;
  readonly y: number;
  /** 256 x 256 ellipsoidal heights at pixel centres, row-major from the north-west corner. */
  readonly heights: Float32Array;
  readonly minHeight: number;
  readonly maxHeight: number;
}
