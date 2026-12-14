/**
 * Runs building tile jobs in the buildings worker, or on the main thread where no worker can be
 * started (the fallback produces identical results, it only costs frame time).
 */
import { BuildingTileError, loadBuildingTile, type LoadedTile, type TileJob } from './loader';
import type { BuildingWorkerRequest, BuildingWorkerResponse } from './worker';

interface Pending {
  resolve: (tile: LoadedTile) => void;
  reject: (error: unknown) => void;
}

function abortError(): DOMException {
  return new DOMException('The building tile request was cancelled', 'AbortError');
}

export class BuildingTileLoader {
  private worker: Worker | null = null;
  private workerFailed = false;
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();

  /** @param createWorker starts the worker; null (or a factory returning null) = main thread. */
  constructor(private readonly createWorker: (() => Worker | null) | null) {}

  /** True while jobs run in a worker. */
  get usesWorker(): boolean {
    return this.ensureWorker() !== null;
  }

  /** Downloads and builds a tile. Rejects with an AbortError when `signal` aborts. */
  load(job: TileJob, signal: AbortSignal): Promise<LoadedTile> {
    if (signal.aborted) {
      return Promise.reject(abortError());
    }
    const worker = this.ensureWorker();
    if (worker === null) {
      return loadBuildingTile(job, signal);
    }
    const id = this.nextId++;
    return new Promise<LoadedTile>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      signal.addEventListener(
        'abort',
        () => {
          if (this.pending.delete(id)) {
            worker.postMessage({ type: 'abort', id } satisfies BuildingWorkerRequest);
            reject(abortError());
          }
        },
        { once: true },
      );
      worker.postMessage({ type: 'build', id, job } satisfies BuildingWorkerRequest);
    });
  }

  dispose(): void {
    this.worker?.terminate();
    this.worker = null;
    for (const pending of this.pending.values()) {
      pending.reject(abortError());
    }
    this.pending.clear();
    this.workerFailed = true;
  }

  private ensureWorker(): Worker | null {
    if (this.worker !== null || this.workerFailed || this.createWorker === null) {
      return this.worker;
    }
    let worker: Worker | null;
    try {
      worker = this.createWorker();
    } catch (error) {
      console.warn('The buildings worker could not be started; building tiles are built on the main thread.', error);
      worker = null;
    }
    if (worker === null) {
      this.workerFailed = true;
      return null;
    }
    worker.onmessage = (event: MessageEvent<BuildingWorkerResponse>) => this.onMessage(event.data);
    worker.onerror = (event) => {
      event.preventDefault();
      console.warn('The buildings worker failed; building tiles are built on the main thread from now on.', event.message);
      worker.terminate();
      this.worker = null;
      this.workerFailed = true;
      for (const pending of this.pending.values()) {
        pending.reject(new BuildingTileError('The buildings worker stopped.', null));
      }
      this.pending.clear();
    };
    this.worker = worker;
    return worker;
  }

  private onMessage(message: BuildingWorkerResponse): void {
    const pending = this.pending.get(message.id);
    if (pending === undefined) {
      return;
    }
    this.pending.delete(message.id);
    if (message.type === 'done') {
      pending.resolve(message.tile);
    } else {
      pending.reject(new BuildingTileError(message.message, message.status));
    }
  }
}
