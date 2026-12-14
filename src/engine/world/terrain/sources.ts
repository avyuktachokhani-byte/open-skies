/**
 * Where the TerrainStore gets its tiles from.
 *
 *   TerrariumTerrainSource   the real world: AWS Open Data "Terrain Tiles" (keyless, CORS *),
 *                            fetched and decoded in a Web Worker (main thread as a fallback).
 *   FunctionTerrainSource    tiles sampled from a height function: the e2e fixture world and
 *                            unit tests. No network.
 *   FlatTerrainSource        the ellipsoid itself (offline mode). No tiles at all.
 *
 * Every source delivers the same thing: 256 x 256 ELLIPSOIDAL heights in metres at the pixel
 * centres of a Web-Mercator XYZ tile, row-major from the north-west corner.
 */
import { loadTerrariumTile, TerrainTileError, type LoadedTerrariumTile } from './terrariumLoader';
import { heightRange } from './terrarium';
import { TILE_SAMPLES, TILE_SIZE, pixelXToLon, pixelYToLat } from './tileMath';
import type { WorkerRequest, WorkerResponse } from './terrainWorker';

export interface TerrainTileData {
  heights: Float32Array;
  minHeight: number;
  maxHeight: number;
  /** Milliseconds spent decoding and correcting the tile (0 for generated tiles). */
  decodeMs?: number;
  /** Size of the downloaded file in bytes (0 for generated tiles). */
  downloadBytes?: number;
}

export interface TerrainTileSource {
  readonly name: string;
  /** Finest zoom level the source serves. */
  readonly maxLevel: number;
  /**
   * Set by sources that are one constant height everywhere (the offline ellipsoid): the store
   * then answers every query with this value and never requests a tile.
   */
  readonly constantHeight?: number;
  /**
   * Loads one tile. Rejects with `TerrainTileError` (see `permanent`) or, when `signal` aborts,
   * with an AbortError.
   */
  loadTile(z: number, x: number, y: number, signal: AbortSignal): Promise<TerrainTileData>;
  dispose?(): void;
}

export const TERRARIUM_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
/** The bucket holds zoom 0 to 15 (zoom 16 answers 404). */
export const TERRARIUM_MAX_LEVEL = 15;

export function terrariumTileUrl(z: number, x: number, y: number, template: string = TERRARIUM_URL): string {
  return template.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y));
}

function abortError(): DOMException {
  return new DOMException('The terrain request was aborted', 'AbortError');
}

interface WorkerJob {
  resolve: (tile: TerrainTileData) => void;
  reject: (error: unknown) => void;
  detach: () => void;
}

export interface TerrariumSourceOptions {
  /** URL template with {z}, {x}, {y}. Defaults to the AWS bucket. */
  urlTemplate?: string;
  /**
   * Creates the decoding worker. Omit (or return null) to decode on the calling thread. If the
   * worker cannot be created or crashes, the source switches to the calling thread for good.
   */
  createWorker?: () => Worker | null;
}

export class TerrariumTerrainSource implements TerrainTileSource {
  readonly name = 'terrarium';
  readonly maxLevel = TERRARIUM_MAX_LEVEL;

  private readonly urlTemplate: string;
  private worker: Worker | null = null;
  private workerTried = false;
  private readonly createWorker: (() => Worker | null) | undefined;
  private readonly jobs = new Map<number, WorkerJob>();
  private nextJobId = 1;
  private disposed = false;

  constructor(options: TerrariumSourceOptions = {}) {
    this.urlTemplate = options.urlTemplate ?? TERRARIUM_URL;
    this.createWorker = options.createWorker;
  }

  /** True while tiles are being decoded off the main thread. */
  get usesWorker(): boolean {
    return this.worker !== null;
  }

  loadTile(z: number, x: number, y: number, signal: AbortSignal): Promise<TerrainTileData> {
    if (signal.aborted || this.disposed) {
      return Promise.reject(abortError());
    }
    const url = terrariumTileUrl(z, x, y, this.urlTemplate);
    const worker = this.ensureWorker();
    if (worker === null) {
      return loadTerrariumTile(url, z, x, y, signal).then(toTileData);
    }

    return new Promise<TerrainTileData>((resolve, reject) => {
      const id = this.nextJobId;
      this.nextJobId += 1;
      const onAbort = () => {
        if (this.jobs.delete(id)) {
          worker.postMessage({ type: 'abort', id } satisfies WorkerRequest);
          reject(abortError());
        }
      };
      signal.addEventListener('abort', onAbort, { once: true });
      this.jobs.set(id, { resolve, reject, detach: () => signal.removeEventListener('abort', onAbort) });
      worker.postMessage({ type: 'load', id, url, z, x, y } satisfies WorkerRequest);
    });
  }

  dispose(): void {
    this.disposed = true;
    this.stopWorker(abortError());
  }

  private ensureWorker(): Worker | null {
    if (this.worker !== null || this.workerTried) {
      return this.worker;
    }
    this.workerTried = true;
    let worker: Worker | null = null;
    try {
      worker = this.createWorker?.() ?? null;
    } catch (error) {
      console.warn('The terrain worker could not be started; decoding terrain on the main thread.', error);
    }
    if (worker === null) {
      return null;
    }
    worker.onmessage = (event: MessageEvent<WorkerResponse>) => this.onWorkerMessage(event.data);
    worker.onerror = (event) => {
      event.preventDefault();
      console.warn('The terrain worker stopped; decoding terrain on the main thread.', event.message);
      this.stopWorker(new TerrainTileError('The terrain worker stopped', null, false));
    };
    this.worker = worker;
    return worker;
  }

  /** Terminates the worker and fails its unfinished jobs (the store retries them). */
  private stopWorker(reason: unknown): void {
    this.worker?.terminate();
    this.worker = null;
    for (const job of this.jobs.values()) {
      job.detach();
      job.reject(reason);
    }
    this.jobs.clear();
  }

  private onWorkerMessage(message: WorkerResponse): void {
    const job = this.jobs.get(message.id);
    if (job === undefined) {
      return;
    }
    this.jobs.delete(message.id);
    job.detach();
    if (message.type === 'done') {
      job.resolve({
        heights: message.heights,
        minHeight: message.minHeight,
        maxHeight: message.maxHeight,
        decodeMs: message.decodeMs,
        downloadBytes: message.downloadBytes,
      });
    } else {
      job.reject(new TerrainTileError(message.message, message.status, message.permanent));
    }
  }
}

function toTileData(tile: LoadedTerrariumTile): TerrainTileData {
  return tile;
}

export interface FunctionSourceOptions {
  name: string;
  /** Finest zoom level to pretend to have. */
  maxLevel: number;
  /** Ellipsoidal height in metres at a point (radians). Must be deterministic. */
  heightAt: (latRad: number, lonRad: number) => number;
}

/** Tiles sampled from a function at the pixel centres. Resolves asynchronously, like a real source. */
export class FunctionTerrainSource implements TerrainTileSource {
  readonly name: string;
  readonly maxLevel: number;
  private readonly heightAt: (latRad: number, lonRad: number) => number;

  constructor(options: FunctionSourceOptions) {
    this.name = options.name;
    this.maxLevel = options.maxLevel;
    this.heightAt = options.heightAt;
  }

  loadTile(z: number, x: number, y: number, signal: AbortSignal): Promise<TerrainTileData> {
    if (signal.aborted) {
      return Promise.reject(abortError());
    }
    const heights = new Float32Array(TILE_SAMPLES);
    const lons = new Float64Array(TILE_SIZE);
    for (let i = 0; i < TILE_SIZE; i += 1) {
      lons[i] = pixelXToLon(x * TILE_SIZE + i + 0.5, z);
    }
    for (let j = 0; j < TILE_SIZE; j += 1) {
      const lat = pixelYToLat(y * TILE_SIZE + j + 0.5, z);
      const base = j * TILE_SIZE;
      for (let i = 0; i < TILE_SIZE; i += 1) {
        heights[base + i] = this.heightAt(lat, lons[i]);
      }
    }
    return Promise.resolve({ heights, ...heightRange(heights), decodeMs: 0, downloadBytes: 0 });
  }
}

/** The bare WGS84 ellipsoid: height 0 everywhere, known everywhere, no tiles. */
export class FlatTerrainSource implements TerrainTileSource {
  readonly name = 'ellipsoid';
  readonly maxLevel = 0;
  readonly constantHeight = 0;

  loadTile(): Promise<TerrainTileData> {
    return Promise.reject(new TerrainTileError('The ellipsoid source has no tiles', null, true));
  }
}
