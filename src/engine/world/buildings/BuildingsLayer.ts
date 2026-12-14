/**
 * The buildings layer: OpenStreetMap building footprints from OpenFreeMap vector tiles,
 * extruded by us into lit, shadow-casting Cesium primitives around the player, with a
 * collision source ('buildings') over exactly the same prisms.
 *
 * Runs only in the 'open' world (the offline globe makes no third-party requests and the e2e
 * fixture has no OSM data): in those modes `start` returns and the layer stays empty.
 *
 * Streaming (all of it off the frame loop except a few milliseconds of GPU upload per frame)
 *   - Ring: tiles within the quality tier's `objectRadiusM` (1.5 / 2.5 / 4 / 6 km) of the
 *     player, extended up to 20 s ahead along the velocity (ring.ts), nearest first.
 *   - Per tile: the terrain tile under it is taken from the TerrainStore, then the worker
 *     downloads, decodes and builds it (worker.ts). At most MAX_JOBS tiles are in flight; jobs
 *     for tiles that fall out of the ring are cancelled (their downloads aborted).
 *   - Uploads: mesh chunks (at most 16 384 vertices each) become primitives at up to 24 576
 *     vertices per frame (about 3 ms), nearest tile first, so a burst of finished tiles never
 *     makes a frame long or pops a city in at once.
 *   - Budget: triangleBudgetFor(radius) triangles, nearest tiles first. Tiles that
 *     `ensureLoaded` asked for (collision for physics, at most MAX_ENSURE_RADIUS_M around the
 *     point) are pinned for PIN_MS: they count first and are never dropped, so the total stays
 *     within max(budget, pinned triangles).
 *   - Unloading: beyond radius + margin (hysteresis), or beyond the budget, farthest first.
 *   - Failures: retried with backoff (10 s doubling to 160 s); a 404 refreshes the tile URL
 *     template from the TileJSON once.
 */
import { PrimitiveCollection, type Matrix4, type Primitive } from 'cesium';
import { ATTRIBUTIONS, creditHtml } from '@/data/attributions';
import type { WorldFocus, WorldLayer, WorldLayerContext } from '../layers';
import type { QualitySettings } from '../quality';
import type { MeshChunk, TileBuildStats, TileGround } from './build';
import { BuildingsCollisionSource, TileCollision } from './collisionIndex';
import { createBuildingsWorker } from './createWorker';
import { installBuildingsE2E, type BuildingsStats } from './e2e';
import { buildingExclusions, validateZones, zoneTouches, type ExclusionZone } from './exclusions';
import { BuildingTileError, isAbortError, type LoadedTile } from './loader';
import { createBuildingsAppearance, createChunkPrimitive, shadowModeFor, tileModelMatrix } from './render';
import { overBudget, planRing, tilesInCircle, type RingPlan, type RingTile } from './ring';
import { BuildingTileLoader } from './tileLoader';
import { TileTemplateResolver, tileUrl } from './tileSource';
import { tileBounds, tileFrame } from './tiles';

/** Tiles downloading or building at once. */
const MAX_JOBS = 4;
/**
 * Vertices turned into primitives per frame (at least one chunk always goes). Measured cost on
 * the main thread is about 8 000 vertices per millisecond, so this keeps uploads near 3 ms.
 */
const UPLOAD_VERTICES_PER_FRAME = 24_576;
/** The ring is recomputed after the focus moved this far, metres... */
const REPLAN_DISTANCE_M = 120;
/** ...or after this long, milliseconds. */
const REPLAN_INTERVAL_MS = 1_000;
/** Tiles `ensureLoaded` asked for stay loaded at least this long, milliseconds. */
const PIN_MS = 60_000;
/** A tile job that has not finished after this long is abandoned and retried later, milliseconds. */
const JOB_TIMEOUT_MS = 45_000;
const RETRY_BASE_MS = 10_000;
const RETRY_MAX_MS = 160_000;
/**
 * `ensureLoaded` loads (and pins) at most this far from the point; the ring streams the rest.
 * Pinned tiles are exempt from the triangle budget, so this keeps them to a few tiles (a z14
 * tile is 1.2 to 2.4 km wide) even when physics asks for collision 3 km around the aircraft.
 */
const MAX_ENSURE_RADIUS_M = 1_500;
const EARTH_RADIUS_M = 6_371_000;

/** Triangle budget for a ring radius: about 70 000 triangles per square kilometre of radius², 250 k to 2.5 M. */
export function triangleBudgetFor(radiusM: number): number {
  const km = radiusM / 1_000;
  return Math.round(Math.min(Math.max(km * km * 70_000, 250_000), 2_500_000));
}

interface LoadedEntry {
  key: number;
  z: number;
  x: number;
  y: number;
  score: number;
  modelMatrix: Matrix4;
  collision: TileCollision;
  stats: TileBuildStats;
  features: number;
  /** Chunks still to be turned into primitives. */
  queued: MeshChunk[];
  /** Primitives on screen. */
  primitives: Primitive[];
  /** Primitives of a rebuild in progress; they replace `primitives` once all are uploaded. */
  incoming: Primitive[] | null;
}

interface Job {
  key: number;
  z: number;
  x: number;
  y: number;
  score: number;
  controller: AbortController;
  /** Resolved with true when the tile is loaded, false when the job failed or was cancelled. */
  waiters: ((ok: boolean) => void)[];
}

export class BuildingsLayer implements WorldLayer {
  readonly name = 'buildings';

  private ctx: WorldLayerContext | null = null;
  private loader: BuildingTileLoader | null = null;
  private readonly templates = new TileTemplateResolver();
  private readonly appearance = createBuildingsAppearance();
  private collection: PrimitiveCollection | null = null;
  private readonly tiles = new Map<number, LoadedEntry>();
  private readonly collisionTiles = new Map<number, TileCollision>();
  private readonly jobs = new Map<number, Job>();
  private readonly failures = new Map<number, { count: number; retryAt: number }>();
  private readonly pinnedUntil = new Map<number, number>();
  /** Triangles of tiles seen before (budget decisions without downloading them again). */
  private readonly knownTriangles = new Map<number, number>();
  private readonly cleanup: (() => void)[] = [];
  private localZones: readonly ExclusionZone[] = [];
  private zones: readonly ExclusionZone[] = [];

  private plan: RingPlan = { wanted: [], keep: new Set() };
  /** Wanted tiles the triangle budget admits, nearest first (from the last startJobs). */
  private admitted: RingTile[] = [];
  private planLat = Number.NaN;
  private planLon = Number.NaN;
  private planAt = Number.NEGATIVE_INFINITY;
  private radiusM = 0;
  private budget = 0;
  private shadows = false;
  private disposed = false;

  private downloadedBytes = 0;
  private failedCount = 0;
  private builtCount = 0;
  private buildMsTotal = 0;
  private buildMsMax = 0;
  private decodeMsTotal = 0;
  private warned = false;

  start(ctx: WorldLayerContext): void {
    if (ctx.mode !== 'open' || ctx.e2e.world === 'fixture') {
      // Offline: no third-party requests; fixture: no OSM data. Nothing to show.
      return;
    }
    this.ctx = ctx;
    this.loader = new BuildingTileLoader(createBuildingsWorker);
    this.collection = new PrimitiveCollection();
    ctx.viewer.scene.primitives.add(this.collection);

    this.applyQuality(ctx.quality.settings);
    this.cleanup.push(ctx.quality.onChange((settings) => this.applyQuality(settings)));

    const source = new BuildingsCollisionSource(this.collisionTiles, (lat, lon, radius) =>
      this.ensureLoaded(lat, lon, radius),
    );
    this.cleanup.push(ctx.ground.addSource(source));

    ctx.addCredit(creditHtml(ATTRIBUTIONS.openFreeMap));
    ctx.addCredit(creditHtml(ATTRIBUTIONS.openStreetMap));

    this.zones = buildingExclusions.zones;
    this.cleanup.push(buildingExclusions.subscribe(() => this.updateZones()));

    if (ctx.e2e.enabled) {
      this.cleanup.push(
        installBuildingsE2E({
          stats: () => this.stats,
          tallest: (count) => this.tallest(count),
          setExclusions: (zones) => this.setExclusions(zones),
          idle: () => this.idle,
        }),
      );
    }
  }

  /**
   * Suppresses OSM buildings inside these zones (in addition to the zones of the shared
   * registry `buildingExclusions`, which is how other layers do it). Replaces the zones given
   * here before; affects drawing and collision, for tiles already built too.
   */
  setExclusions(zones: readonly ExclusionZone[]): void {
    validateZones(zones);
    this.localZones = [...zones];
    this.updateZones();
  }

  frame(focus: WorldFocus): void {
    const ctx = this.ctx;
    if (ctx === null || this.disposed) {
      return;
    }
    const now = performance.now();
    this.replan(focus, now);
    this.applyRing(now);
    this.startJobs(now);
    this.upload();
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    for (const job of this.jobs.values()) {
      job.controller.abort();
      settle(job, false);
    }
    this.jobs.clear();
    for (const undo of this.cleanup.splice(0).reverse()) {
      undo();
    }
    this.loader?.dispose();
    this.loader = null;
    const ctx = this.ctx;
    if (ctx !== null && this.collection !== null && !ctx.viewer.isDestroyed()) {
      // Removing the collection destroys it and every primitive in it.
      ctx.viewer.scene.primitives.remove(this.collection);
    }
    this.collection = null;
    this.tiles.clear();
    this.collisionTiles.clear();
    this.ctx = null;
  }

  // ---------------------------------------------------------------------------------------
  // Streaming
  // ---------------------------------------------------------------------------------------

  private replan(focus: WorldFocus, now: number): void {
    const movedM =
      Math.hypot(focus.latRad - this.planLat, (focus.lonRad - this.planLon) * Math.cos(focus.latRad)) * EARTH_RADIUS_M;
    if (movedM < REPLAN_DISTANCE_M && now - this.planAt < REPLAN_INTERVAL_MS) {
      return;
    }
    if (!Number.isFinite(focus.latRad) || !Number.isFinite(focus.lonRad)) {
      return;
    }
    this.planLat = focus.latRad;
    this.planLon = focus.lonRad;
    this.planAt = now;
    this.plan = planRing(focus, { radiusM: this.radiusM });
    const scores = new Map(this.plan.wanted.map((tile) => [tile.key, tile.score]));
    for (const entry of this.tiles.values()) {
      entry.score = scores.get(entry.key) ?? Number.MAX_SAFE_INTEGER;
    }
    for (const job of this.jobs.values()) {
      job.score = scores.get(job.key) ?? Number.MAX_SAFE_INTEGER;
    }
  }

  /** Unloads and cancels what the ring and the budget no longer allow. */
  private applyRing(now: number): void {
    const pinned = (key: number) => (this.pinnedUntil.get(key) ?? 0) > now;
    for (const [key, until] of this.pinnedUntil) {
      if (until <= now) {
        this.pinnedUntil.delete(key);
      }
    }
    for (const job of [...this.jobs.values()]) {
      if (!this.plan.keep.has(job.key) && !pinned(job.key) && job.waiters.length === 0) {
        job.controller.abort();
        this.jobs.delete(job.key);
        settle(job, false);
      }
    }
    // Pinned tiles count against the budget first and are never dropped.
    const budgetEntries = [...this.tiles.values()].map((entry) => ({
      key: entry.key,
      score: pinned(entry.key) ? Number.NEGATIVE_INFINITY : entry.score,
      triangles: entry.stats.triangles,
    }));
    const dropped = new Set(overBudget(budgetEntries, this.budget));
    for (const entry of [...this.tiles.values()]) {
      if (pinned(entry.key)) {
        continue;
      }
      if (!this.plan.keep.has(entry.key) || dropped.has(entry.key)) {
        this.unload(entry);
      }
    }
  }

  /**
   * Starts jobs for wanted tiles, nearest first, while the budget allows. Counts exactly as
   * applyRing does (pinned tiles first), so a tile admitted here is never dropped there, which
   * would load and drop it over and over.
   */
  private startJobs(now: number): void {
    const pinned = (key: number) => (this.pinnedUntil.get(key) ?? 0) > now;
    let triangles = 0;
    let counted = 0;
    for (const entry of this.tiles.values()) {
      if (pinned(entry.key)) {
        triangles += entry.stats.triangles;
        counted += 1;
      }
    }
    const admitted: RingTile[] = [];
    for (const tile of this.plan.wanted) {
      if (pinned(tile.key)) {
        // Already counted when loaded; ensureLoaded is fetching it otherwise.
        admitted.push(tile);
        continue;
      }
      const loaded = this.tiles.get(tile.key);
      const expected = loaded?.stats.triangles ?? this.knownTriangles.get(tile.key) ?? 0;
      if (counted > 0 && triangles + expected > this.budget) {
        break;
      }
      triangles += expected;
      counted += 1;
      admitted.push(tile);
    }
    this.admitted = admitted;
    for (const tile of admitted) {
      if (this.jobs.size >= MAX_JOBS) {
        return;
      }
      if (this.tiles.has(tile.key) || this.jobs.has(tile.key)) {
        continue;
      }
      const failure = this.failures.get(tile.key);
      if (failure !== undefined && failure.retryAt > now) {
        continue;
      }
      this.startJob(tile);
    }
  }

  private startJob(tile: Pick<RingTile, 'key' | 'z' | 'x' | 'y' | 'score'>): Job {
    const job: Job = {
      key: tile.key,
      z: tile.z,
      x: tile.x,
      y: tile.y,
      score: tile.score,
      controller: new AbortController(),
      waiters: [],
    };
    this.jobs.set(job.key, job);
    void this.runJob(job);
    return job;
  }

  private async runJob(job: Job): Promise<void> {
    const { signal } = job.controller;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      job.controller.abort();
    }, JOB_TIMEOUT_MS);
    try {
      const ground = await this.groundFor(job);
      const loaded = await this.download(job, ground, signal);
      if (this.jobs.get(job.key) !== job || this.disposed) {
        return;
      }
      this.jobs.delete(job.key);
      this.failures.delete(job.key);
      this.accept(job, loaded);
      settle(job, true);
    } catch (error) {
      if (this.jobs.get(job.key) !== job || this.disposed) {
        return;
      }
      this.jobs.delete(job.key);
      if (isAbortError(error) && !timedOut) {
        settle(job, false);
        return;
      }
      this.recordFailure(job, timedOut ? new Error('timed out') : error);
      settle(job, false);
    } finally {
      clearTimeout(timer);
    }
  }

  /** The terrain under a tile: the terrain tile at the same zoom (or the finest the store has). */
  private async groundFor(job: Job): Promise<TileGround> {
    const terrain = this.ctx?.terrain;
    if (terrain === undefined) {
      throw new DOMException('The buildings layer was disposed', 'AbortError');
    }
    if (terrain.isUniform) {
      return { kind: 'constant', heightM: terrain.heightAt(0, 0) ?? 0 };
    }
    const level = Math.min(terrain.maxLevel, job.z);
    const shift = job.z - level;
    const view = await terrain.requestTile(level, job.x >> shift, job.y >> shift, 'focus');
    const size = Math.round(Math.sqrt(view.heights.length));
    // Read-only here; posting it to the worker copies it.
    return { kind: 'patch', patch: { z: view.z, x: view.x, y: view.y, size, heights: view.heights } };
  }

  private async download(job: Job, ground: TileGround, signal: AbortSignal): Promise<LoadedTile> {
    const loader = this.loader;
    if (loader === null) {
      throw new DOMException('The buildings layer was disposed', 'AbortError');
    }
    for (let attempt = 0; ; attempt += 1) {
      const template = await this.templates.resolve();
      const url = tileUrl(template.template, job.z, job.x, job.y);
      try {
        return await loader.load({ url, z: job.z, x: job.x, y: job.y, ground, exclusions: this.zones }, signal);
      } catch (error) {
        // A withdrawn data release answers 404: fetch the current template once and retry.
        if (attempt === 0 && error instanceof BuildingTileError && error.status === 404 && this.templates.invalidate(template.template)) {
          continue;
        }
        throw error;
      }
    }
  }

  private recordFailure(job: Job, error: unknown): void {
    this.failedCount += 1;
    const previous = this.failures.get(job.key)?.count ?? 0;
    const delay = Math.min(RETRY_BASE_MS * 2 ** previous, RETRY_MAX_MS);
    this.failures.set(job.key, { count: previous + 1, retryAt: performance.now() + delay });
    if (!this.warned) {
      this.warned = true;
      const message = error instanceof Error ? error.message : String(error);
      console.warn(`Buildings could not be loaded for tile ${job.z}/${job.x}/${job.y} (${message}); retrying later.`);
    }
  }

  /** A finished tile: collision at once, meshes queued for upload. */
  private accept(job: Job, loaded: LoadedTile): void {
    const { result } = loaded;
    this.downloadedBytes += loaded.downloadBytes;
    this.builtCount += 1;
    this.buildMsTotal += result.stats.buildMs;
    this.buildMsMax = Math.max(this.buildMsMax, result.stats.buildMs);
    this.decodeMsTotal += loaded.decodeMs;
    this.knownTriangles.set(job.key, result.stats.triangles);

    const frame = tileFrame(job.z, job.x, job.y);
    const collision = new TileCollision(frame, result.collision);
    const existing = this.tiles.get(job.key);
    if (existing !== undefined) {
      // A rebuild (exclusion zones changed): swap collision now, meshes once uploaded.
      existing.collision = collision;
      existing.stats = result.stats;
      existing.features = loaded.features;
      for (const primitive of existing.incoming ?? []) {
        this.collection?.remove(primitive);
      }
      existing.incoming = [];
      existing.queued = [...result.chunks];
      this.collisionTiles.set(job.key, collision);
      if (existing.queued.length === 0) {
        this.finishUpload(existing);
      }
      return;
    }
    const entry: LoadedEntry = {
      key: job.key,
      z: job.z,
      x: job.x,
      y: job.y,
      score: job.score,
      modelMatrix: tileModelMatrix(frame),
      collision,
      stats: result.stats,
      features: loaded.features,
      queued: [...result.chunks],
      primitives: [],
      incoming: null,
    };
    this.tiles.set(job.key, entry);
    this.collisionTiles.set(job.key, collision);
  }

  /** Turns queued chunks into primitives, nearest tile first, up to UPLOAD_VERTICES_PER_FRAME. */
  private upload(): void {
    const collection = this.collection;
    if (collection === null) {
      return;
    }
    let vertices = 0;
    while (vertices < UPLOAD_VERTICES_PER_FRAME) {
      let next: LoadedEntry | null = null;
      for (const entry of this.tiles.values()) {
        if (entry.queued.length > 0 && (next === null || entry.score < next.score)) {
          next = entry;
        }
      }
      const chunk = next?.queued[0];
      if (next === null || chunk === undefined) {
        return;
      }
      const size = chunk.positions.length / 3;
      if (vertices > 0 && vertices + size > UPLOAD_VERTICES_PER_FRAME) {
        return;
      }
      next.queued.shift();
      vertices += size;
      const primitive = collection.add(
        createChunkPrimitive(chunk, next.modelMatrix, this.appearance, shadowModeFor(this.shadows)),
      ) as Primitive;
      (next.incoming ?? next.primitives).push(primitive);
      if (next.queued.length === 0 && next.incoming !== null) {
        this.finishUpload(next);
      }
    }
  }

  /** A rebuild's primitives are all uploaded: they replace the old ones. */
  private finishUpload(entry: LoadedEntry): void {
    for (const primitive of entry.primitives) {
      this.collection?.remove(primitive);
    }
    entry.primitives = entry.incoming ?? [];
    entry.incoming = null;
  }

  private unload(entry: LoadedEntry): void {
    for (const primitive of [...entry.primitives, ...(entry.incoming ?? [])]) {
      this.collection?.remove(primitive);
    }
    this.tiles.delete(entry.key);
    this.collisionTiles.delete(entry.key);
  }

  /** Loads the tiles within radiusM (at most MAX_ENSURE_RADIUS_M and the ring radius) of a point. */
  private async ensureLoaded(latRad: number, lonRad: number, radiusM: number): Promise<boolean> {
    if (this.disposed || this.ctx === null || !Number.isFinite(latRad) || !Number.isFinite(lonRad)) {
      return false;
    }
    const radius = Math.min(Math.max(radiusM, 0), MAX_ENSURE_RADIUS_M, this.radiusM);
    const until = performance.now() + PIN_MS;
    const waits = tilesInCircle(latRad, lonRad, radius).map((tile) => {
      this.pinnedUntil.set(tile.key, Math.max(this.pinnedUntil.get(tile.key) ?? 0, until));
      if (this.tiles.has(tile.key)) {
        return Promise.resolve(true);
      }
      const job = this.jobs.get(tile.key) ?? this.startJob({ ...tile, score: -1 });
      return new Promise<boolean>((resolve) => job.waiters.push(resolve));
    });
    const results = await Promise.all(waits);
    return results.every(Boolean) && !this.disposed;
  }

  // ---------------------------------------------------------------------------------------
  // Exclusions, quality
  // ---------------------------------------------------------------------------------------

  /** Combines the registry's zones with the local ones and rebuilds the tiles a change touches. */
  private updateZones(): void {
    const previous = this.zones;
    const next = [...buildingExclusions.zones, ...this.localZones];
    this.zones = next;
    if (this.ctx === null || this.disposed) {
      return;
    }
    const keyOf = (zone: ExclusionZone) => JSON.stringify(zone);
    const before = new Set(previous.map(keyOf));
    const after = new Set(next.map(keyOf));
    const changed = [...previous.filter((zone) => !after.has(keyOf(zone))), ...next.filter((zone) => !before.has(keyOf(zone)))];
    if (changed.length === 0) {
      return;
    }
    const touched = (z: number, x: number, y: number) => {
      const bounds = tileBounds(z, x, y);
      return changed.some((zone) => zoneTouches(zone, bounds));
    };
    for (const job of [...this.jobs.values()]) {
      if (touched(job.z, job.x, job.y)) {
        // Started with the old zones: start again with the new ones.
        job.controller.abort();
        this.jobs.delete(job.key);
        const restarted = this.startJob(job);
        restarted.waiters.push(...job.waiters);
      }
    }
    for (const entry of this.tiles.values()) {
      if (touched(entry.z, entry.x, entry.y) && !this.jobs.has(entry.key)) {
        this.startJob(entry);
      }
    }
  }

  private applyQuality(settings: QualitySettings): void {
    this.radiusM = settings.objectRadiusM;
    this.budget = triangleBudgetFor(settings.objectRadiusM);
    this.planAt = Number.NEGATIVE_INFINITY;
    if (settings.shadows !== this.shadows) {
      this.shadows = settings.shadows;
      const mode = shadowModeFor(settings.shadows);
      for (const entry of this.tiles.values()) {
        for (const primitive of [...entry.primitives, ...(entry.incoming ?? [])]) {
          primitive.shadows = mode;
        }
      }
    }
  }

  // ---------------------------------------------------------------------------------------
  // Diagnostics
  // ---------------------------------------------------------------------------------------

  /**
   * Settled: nothing downloading or waiting for upload, and every wanted tile the budget admits
   * is loaded (or failed and waiting for its retry).
   */
  private get idle(): boolean {
    if (this.jobs.size > 0) {
      return false;
    }
    for (const entry of this.tiles.values()) {
      if (entry.queued.length > 0) {
        return false;
      }
    }
    return this.admitted.every((tile) => this.tiles.has(tile.key) || this.failures.has(tile.key));
  }

  get stats(): BuildingsStats {
    let buildings = 0;
    let triangles = 0;
    let vertices = 0;
    let meshBytes = 0;
    let queuedChunks = 0;
    let primitives = 0;
    let pinnedTriangles = 0;
    const now = performance.now();
    for (const entry of this.tiles.values()) {
      if ((this.pinnedUntil.get(entry.key) ?? 0) > now) {
        pinnedTriangles += entry.stats.triangles;
      }
      buildings += entry.stats.buildings;
      triangles += entry.stats.triangles;
      vertices += entry.stats.vertices;
      meshBytes += entry.stats.meshBytes;
      queuedChunks += entry.queued.length;
      primitives += entry.primitives.length;
    }
    return {
      tiles: this.tiles.size,
      pending: this.jobs.size,
      queuedChunks,
      primitives,
      buildings,
      triangles,
      vertices,
      meshBytes,
      triangleBudget: this.budget,
      pinnedTriangles,
      radiusM: this.radiusM,
      downloadedBytes: this.downloadedBytes,
      failed: this.failedCount,
      built: this.builtCount,
      meanBuildMs: this.builtCount > 0 ? this.buildMsTotal / this.builtCount : 0,
      maxBuildMs: this.buildMsMax,
      meanDecodeMs: this.builtCount > 0 ? this.decodeMsTotal / this.builtCount : 0,
      worker: this.loader?.usesWorker ?? false,
      template: this.templates.current?.template ?? null,
      zones: this.zones.length,
    };
  }

  /** The tallest loaded buildings, highest roof first. */
  tallest(count: number): { latRad: number; lonRad: number; roofM: number; heightM: number }[] {
    return [...this.tiles.values()]
      .flatMap((entry) => entry.stats.tallest)
      .sort((a, b) => b.roofM - a.roofM)
      .slice(0, Math.max(0, count));
  }
}

function settle(job: Job, ok: boolean): void {
  for (const resolve of job.waiters.splice(0)) {
    resolve(ok);
  }
}

