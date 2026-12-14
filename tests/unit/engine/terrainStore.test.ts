import { describe, expect, it } from 'vitest';
import { geoidUndulation } from '@/lib/geo/geoid';
import { TerrainStore, type TerrainStoreOptions } from '@/engine/world/terrain/TerrainStore';
import { HEIGHTMAP_SIZE, geographicTileRectangle, renderZoom, tileHeightmap } from '@/engine/world/terrain/renderGrid';
import {
  FlatTerrainSource,
  FunctionTerrainSource,
  type TerrainTileData,
  type TerrainTileSource,
} from '@/engine/world/terrain/sources';
import { TerrainTileError, isAbortError } from '@/engine/world/terrain/terrariumLoader';
import {
  MERCATOR_MAX_LAT,
  TILE_SAMPLES,
  TILE_SIZE,
  latToPixelY,
  lonToPixelX,
  pixelXToLon,
  pixelYToLat,
} from '@/engine/world/terrain/tileMath';

const DEG = Math.PI / 180;

/**
 * A height that is linear in zoom-14 pixel coordinates (and small near 35 N 139 E, so that
 * 32-bit storage does not blur it): bilinear interpolation must reproduce it exactly.
 */
function ramp(latRad: number, lonRad: number): number {
  return 0.25 * (lonToPixelX(lonRad, 14) - 3_716_000) + 0.5 * (latToPixelY(latRad, 14) - 1_661_000);
}

function rampStore(options: Partial<TerrainStoreOptions> = {}): TerrainStore {
  return new TerrainStore({
    source: new FunctionTerrainSource({ name: 'ramp', maxLevel: 14, heightAt: ramp }),
    ...options,
  });
}

interface Call {
  z: number;
  x: number;
  y: number;
  signal: AbortSignal;
  resolve: (data: TerrainTileData) => void;
  reject: (error: unknown) => void;
}

/** A source whose requests are answered by the test. */
class ScriptedSource implements TerrainTileSource {
  readonly name = 'scripted';
  readonly maxLevel = 14;
  readonly calls: Call[] = [];

  loadTile(z: number, x: number, y: number, signal: AbortSignal): Promise<TerrainTileData> {
    return new Promise<TerrainTileData>((resolve, reject) => {
      this.calls.push({ z, x, y, signal, resolve, reject });
    });
  }
}

function flatTile(height: number): TerrainTileData {
  return { heights: new Float32Array(TILE_SAMPLES).fill(height), minHeight: height, maxHeight: height };
}

/** Lets promise callbacks run. */
async function settle(): Promise<void> {
  for (let i = 0; i < 5; i += 1) {
    await Promise.resolve();
  }
}

describe('TerrainStore sampling', () => {
  // 35.0 N, 139.0 E: tile 14/14518/6471 and its neighbours.
  const lat = 35 * DEG;
  const lon = 139 * DEG;

  it('does not know terrain it has not loaded', () => {
    const store = rampStore();
    expect(store.heightAt(lat, lon)).toBeUndefined();
    expect(store.levelAt(lat, lon)).toBeUndefined();
    expect(store.heightAt(Number.NaN, lon)).toBeUndefined();
  });

  it('interpolates bilinearly between pixel centres, across tile borders too', async () => {
    const store = rampStore({ contactRadiusM: 2000 });
    expect(await store.ensureLoaded(lat, lon, 2000)).toBe(true);
    expect(store.levelAt(lat, lon)).toBe(14);

    // Points on both sides of the tile's western and northern borders, and one exactly on a corner.
    const px = lonToPixelX(lon, 14);
    const py = latToPixelY(lat, 14);
    const tileWest = Math.floor(px / TILE_SIZE) * TILE_SIZE;
    const tileNorth = Math.floor(py / TILE_SIZE) * TILE_SIZE;
    const points: [number, number][] = [
      [px, py],
      [tileWest + 0.2, py],
      [tileWest - 0.2, py],
      [px, tileNorth + 0.1],
      [px, tileNorth - 0.3],
      [tileWest, tileNorth],
      [tileWest + 37.77, tileNorth + 201.13],
    ];
    for (const [x, y] of points) {
      const pointLat = pixelYToLat(y, 14);
      const pointLon = pixelXToLon(x, 14);
      expect(store.heightAt(pointLat, pointLon)).toBeCloseTo(ramp(pointLat, pointLon), 2);
    }
  });

  it('falls back to the collision level away from the contact ring, and that is still the same surface', async () => {
    const store = rampStore();
    expect(await store.ensureLoaded(lat, lon, 12_000)).toBe(true);
    // 8 km east: outside the 1.2 km finest-level ring, inside the collision-level radius.
    const farLon = lon + 8000 / (6_371_000 * Math.cos(lat));
    expect(store.levelAt(lat, farLon)).toBe(12);
    expect(store.levelAt(lat, lon)).toBe(14);
    // A zoom-12 pixel is four zoom-14 pixels wide; a linear ramp survives the coarser sampling.
    expect(store.heightAt(lat, farLon)).toBeCloseTo(ramp(lat, farLon), 2);
  });

  it('answers the render grid from the same samples as heightAt', async () => {
    const store = rampStore();
    const level = 15;
    // The Cesium tile containing the point at level 15 (180 / 2^15 degrees wide).
    const size = Math.PI / 2 ** level;
    const x = Math.floor((lon + Math.PI) / size);
    const y = Math.floor((Math.PI / 2 - lat) / size);
    const rectangle = geographicTileRectangle(level, x, y);
    expect(rectangle.west).toBeLessThanOrEqual(lon);
    expect(rectangle.east).toBeGreaterThan(lon);

    const first = tileHeightmap(store, x, y, level);
    expect(first).toBeInstanceOf(Promise);
    const grid = await first;
    expect(grid).toHaveLength(HEIGHTMAP_SIZE * HEIGHTMAP_SIZE);
    // Cached now: the second request is answered synchronously.
    expect(tileHeightmap(store, x, y, level)).toBeInstanceOf(Float32Array);

    for (const [row, col] of [
      [0, 0],
      [0, 64],
      [64, 0],
      [64, 64],
      [31, 17],
    ]) {
      const pointLat = rectangle.north - (row / 64) * size;
      const pointLon = rectangle.west + (col / 64) * size;
      expect(grid[row * HEIGHTMAP_SIZE + col]).toBeCloseTo(ramp(pointLat, pointLon), 2);
      expect(grid[row * HEIGHTMAP_SIZE + col]).toBeCloseTo(store.heightAt(pointLat, pointLon) ?? Number.NaN, 2);
    }
  });

  it('closes the globe beyond the Mercator limit by blending to a constant at each pole', async () => {
    const store = new TerrainStore({
      source: new FunctionTerrainSource({ name: 'plateau', maxLevel: 12, heightAt: () => 500 }),
    });
    const edge = MERCATOR_MAX_LAT;
    expect(await store.ensureLoaded(edge, 0.3, 1000)).toBe(true);
    expect(await store.ensureLoaded(-edge, 0.3, 1000)).toBe(true);
    expect(store.heightAt(edge - 1e-5, 0.3)).toBeCloseTo(500, 3);
    expect(store.heightAt(Math.PI / 2, 0.3)).toBeCloseTo(geoidUndulation(90, 0), 3);
    expect(store.heightAt(-Math.PI / 2, 0.3)).toBeCloseTo(2835 + geoidUndulation(-90, 0), 3);
    const halfway = store.heightAt((edge + Math.PI / 2) / 2, 0.3) ?? Number.NaN;
    expect(halfway).toBeCloseTo((500 + geoidUndulation(90, 0)) / 2, 3);
  });

  it('a constant source (the offline ellipsoid) is known everywhere without tiles', async () => {
    const store = new TerrainStore({ source: new FlatTerrainSource() });
    expect(store.isUniform).toBe(true);
    expect(store.heightAt(1, 2)).toBe(0);
    expect(await store.ensureLoaded(1, 2, 5000)).toBe(true);
    expect(store.stats.tiles).toBe(0);
    const grid = store.heightGrid(0, 0, 0.1, 0.1, 5, 5, 3);
    expect(grid).toBeInstanceOf(Float32Array);
  });
});

describe('render zoom', () => {
  it('matches the source resolution to the Cesium tile, lower towards the poles', () => {
    expect(renderZoom(0, 0, 14)).toBe(0);
    expect(renderZoom(1, 0, 14)).toBe(0);
    expect(renderZoom(2, 0, 14)).toBe(1);
    expect(renderZoom(13, 0, 14)).toBe(12);
    expect(renderZoom(15, 0, 14)).toBe(14);
    expect(renderZoom(20, 0, 14)).toBe(14);
    expect(renderZoom(13, 60 * DEG, 14)).toBe(11);
    expect(renderZoom(13, 89.9 * DEG, 14)).toBeLessThanOrEqual(4);
    expect(renderZoom(3, Math.PI / 2, 14)).toBe(0);
  });

  it('tiles the globe 2 x 1 at level 0 from pole to pole', () => {
    expect(geographicTileRectangle(0, 0, 0)).toEqual({ west: -Math.PI, south: -Math.PI / 2, east: 0, north: Math.PI / 2 });
    const tile = geographicTileRectangle(2, 7, 3);
    expect(tile.east).toBeCloseTo(Math.PI, 12);
    expect(tile.south).toBeCloseTo(-Math.PI / 2, 12);
  });
});

describe('TerrainStore requests', () => {
  it('asks the source once for a tile however many callers want it', async () => {
    const source = new ScriptedSource();
    const store = new TerrainStore({ source });
    const a = store.requestTile(12, 5, 6, 'render');
    const b = store.requestTile(12, 5, 6, 'collision');
    expect(source.calls).toHaveLength(1);
    source.calls[0].resolve(flatTile(42));
    expect((await a).heights[0]).toBe(42);
    expect(await b).toBe(await a);
    await store.requestTile(12, 5, 6, 'focus');
    expect(source.calls).toHaveLength(1);
    expect(store.stats).toMatchObject({ tiles: 1, bytes: 262_144, loaded: 1, pending: 0 });
  });

  it('never runs more than maxConcurrent loads and serves collision requests first', async () => {
    const source = new ScriptedSource();
    const store = new TerrainStore({ source, maxConcurrent: 2 });
    for (let i = 0; i < 4; i += 1) {
      void store.requestTile(12, i, 0, 'render');
    }
    void store.requestTile(12, 99, 0, 'collision');
    expect(source.calls.map((call) => call.x)).toEqual([0, 1]);
    source.calls[0].resolve(flatTile(0));
    await settle();
    // The collision tile jumps the queue; among render requests the newest goes first.
    expect(source.calls.map((call) => call.x)).toEqual([0, 1, 99]);
    source.calls[1].resolve(flatTile(0));
    await settle();
    expect(source.calls.map((call) => call.x)).toEqual([0, 1, 99, 3]);
  });

  it('retries a failed tile with growing delays, then reports it once and backs off', async () => {
    const source = new ScriptedSource();
    const timers: { callback: () => void; delayMs: number }[] = [];
    const settled: [boolean, number | null][] = [];
    let now = 0;
    const store = new TerrainStore({
      source,
      maxAttempts: 3,
      retryBaseMs: 400,
      random: () => 0,
      now: () => now,
      setTimer: (callback, delayMs) => timers.push({ callback, delayMs }),
      onRequestSettled: (ok, error) => settled.push([ok, error?.status ?? null]),
    });
    const request = store.requestTile(12, 1, 1, 'collision');
    let outcome: unknown = 'pending';
    request.catch((error: unknown) => {
      outcome = error;
    });

    for (let attempt = 1; attempt <= 3; attempt += 1) {
      expect(source.calls).toHaveLength(attempt);
      source.calls[attempt - 1].reject(new TerrainTileError('Service unavailable', 503, false));
      await settle();
      if (attempt < 3) {
        expect(outcome).toBe('pending');
        expect(timers).toHaveLength(attempt);
        timers[attempt - 1].callback();
      }
    }
    expect(timers.map((timer) => timer.delayMs)).toEqual([400, 800]);
    expect(outcome).toBeInstanceOf(TerrainTileError);
    expect(settled).toEqual([[false, 503]]);
    expect(store.stats.failed).toBe(1);

    // Asking again straight away does not hit the server; after 15 s it does.
    await expect(store.requestTile(12, 1, 1, 'collision')).rejects.toBeInstanceOf(TerrainTileError);
    expect(source.calls).toHaveLength(3);
    now = 16_000;
    void store.requestTile(12, 1, 1, 'collision');
    expect(source.calls).toHaveLength(4);
  });

  it('does not retry a tile that does not exist, and does not count it against the server', async () => {
    const source = new ScriptedSource();
    const settled: boolean[] = [];
    const store = new TerrainStore({ source, onRequestSettled: (ok) => settled.push(ok) });
    const request = store.requestTile(14, 3, 3, 'render');
    source.calls[0].reject(new TerrainTileError('Not found', 404, true));
    await expect(request).rejects.toMatchObject({ status: 404, permanent: true });
    expect(source.calls).toHaveLength(1);
    expect(settled).toEqual([]);
  });

  it('reports successes, so a healthy stream resets the failover count', async () => {
    const source = new ScriptedSource();
    const settled: boolean[] = [];
    const store = new TerrainStore({ source, onRequestSettled: (ok) => settled.push(ok) });
    const request = store.requestTile(12, 0, 0, 'focus');
    source.calls[0].resolve(flatTile(1));
    await request;
    expect(settled).toEqual([true]);
  });

  it('ensureLoaded resolves false when a collision tile cannot be loaded, and never rejects', async () => {
    const source = new ScriptedSource();
    const store = new TerrainStore({ source, maxAttempts: 1 });
    const loaded = store.ensureLoaded(0.5, 0.5, 100);
    await settle();
    for (const call of source.calls) {
      call.reject(new TerrainTileError('boom', 500, false));
    }
    expect(await loaded).toBe(false);
  });

  it('aborts everything on dispose', async () => {
    const source = new ScriptedSource();
    const store = new TerrainStore({ source });
    const request = store.requestTile(12, 8, 8, 'render');
    const signal = source.calls[0].signal;
    expect(signal.aborted).toBe(false);
    store.dispose();
    expect(signal.aborted).toBe(true);
    const error = await request.catch((reason: unknown) => reason);
    expect(isAbortError(error)).toBe(true);
    expect(isAbortError(await store.requestTile(12, 8, 9, 'render').catch((reason: unknown) => reason))).toBe(true);
    expect(await store.ensureLoaded(0.1, 0.1, 100)).toBe(false);
    expect(store.stats.tiles).toBe(0);
  });
});

describe('TerrainStore cache', () => {
  async function load(store: TerrainStore, x: number): Promise<void> {
    await store.requestTile(12, x, 100, 'render');
  }
  const lonOfTile = (x: number) => pixelXToLon((x + 0.5) * TILE_SIZE, 12);
  const lat = pixelYToLat(100.5 * TILE_SIZE, 12);

  it('keeps at most maxTiles tiles, dropping the least recently used', async () => {
    const store = new TerrainStore({
      source: new FunctionTerrainSource({ name: 'flat', maxLevel: 12, heightAt: () => 7 }),
      maxTiles: 16,
    });
    for (let x = 0; x < 16; x += 1) {
      await load(store, x);
    }
    store.update();
    // Touch tile 0 so that tile 1 is now the oldest.
    expect(store.heightAt(lat, lonOfTile(0))).toBeCloseTo(7, 5);
    store.update();
    for (let x = 16; x < 20; x += 1) {
      await load(store, x);
      store.update();
    }
    expect(store.stats.tiles).toBe(16);
    expect(store.stats.bytes).toBe(16 * 262_144);
    expect(store.stats.evicted).toBe(4);
    expect(store.heightAt(lat, lonOfTile(0))).toBeCloseTo(7, 5);
    expect(store.heightAt(lat, lonOfTile(1))).toBeUndefined();
    expect(store.heightAt(lat, lonOfTile(4))).toBeUndefined();
    expect(store.heightAt(lat, lonOfTile(5))).toBeCloseTo(7, 5);
    expect(store.heightAt(lat, lonOfTile(19))).toBeCloseTo(7, 5);
  });

  it('never evicts a pinned tile or a tile used in the current frame', async () => {
    const store = new TerrainStore({
      source: new FunctionTerrainSource({ name: 'flat', maxLevel: 12, heightAt: () => 7 }),
      maxTiles: 16,
    });
    store.pinTile(12, 0, 100);
    for (let x = 0; x < 30; x += 1) {
      await load(store, x);
      if (x % 3 === 0) {
        store.update();
      }
    }
    store.update();
    expect(store.stats.tiles).toBeLessThanOrEqual(18);
    expect(store.heightAt(lat, lonOfTile(0))).toBeCloseTo(7, 5);
    expect(store.heightAt(lat, lonOfTile(29))).toBeCloseTo(7, 5);
  });

  it('setMaxTiles shrinks the cache at the next frame', async () => {
    const store = new TerrainStore({
      source: new FunctionTerrainSource({ name: 'flat', maxLevel: 12, heightAt: () => 7 }),
      maxTiles: 64,
    });
    for (let x = 0; x < 40; x += 1) {
      await load(store, x);
    }
    store.setMaxTiles(20);
    store.update();
    expect(store.stats.tiles).toBe(20);
  });

  it('keeps the ring around the focus loaded and loads ahead of a moving aircraft', async () => {
    const source = new FunctionTerrainSource({ name: 'flat', maxLevel: 14, heightAt: () => 3 });
    const store = new TerrainStore({ source, prefetchRadiusM: 5000 });
    const focusLat = 46 * DEG;
    const focusLon = 7 * DEG;
    store.setFocus({ latRad: focusLat, lonRad: focusLon, heightM: 2000, velocityNED: [0, 200, 0] });
    store.update();
    await settle();
    await settle();
    store.update();
    // 5 km all round at the collision level, and the finest level at the aircraft.
    const fiveKm = 5000 / 6_371_000;
    expect(store.levelAt(focusLat, focusLon)).toBe(14);
    expect(store.levelAt(focusLat + fiveKm * 0.9, focusLon)).toBe(12);
    expect(store.levelAt(focusLat - fiveKm * 0.9, focusLon)).toBe(12);
    // 25 s ahead at 200 m/s eastwards is 5 km further east: loaded; the same distance west is not.
    const tenKmLon = (10_000 / 6_371_000) / Math.cos(focusLat);
    expect(store.levelAt(focusLat, focusLon + tenKmLon * 0.95)).toBe(12);
    expect(store.levelAt(focusLat, focusLon - tenKmLon * 1.6)).toBeUndefined();
  });
});
