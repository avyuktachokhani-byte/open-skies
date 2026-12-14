/**
 * Web Worker: downloads terrain tiles, decodes the PNG, applies the terrain corrections and
 * hands the finished height array back without copying. Keeps all of that off the frame loop.
 */
import { isAbortError, loadTerrariumTile, TerrainTileError } from './terrariumLoader';

export type WorkerRequest =
  | { type: 'load'; id: number; url: string; z: number; x: number; y: number }
  | { type: 'abort'; id: number };

export type WorkerResponse =
  | {
      type: 'done';
      id: number;
      heights: Float32Array;
      minHeight: number;
      maxHeight: number;
      decodeMs: number;
      downloadBytes: number;
    }
  | { type: 'error'; id: number; message: string; status: number | null; permanent: boolean };

interface WorkerScope {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage(message: WorkerResponse, transfer?: Transferable[]): void;
}

const scope = globalThis as unknown as WorkerScope;
const controllers = new Map<number, AbortController>();

scope.onmessage = (event) => {
  const request = event.data;
  if (request.type === 'abort') {
    controllers.get(request.id)?.abort();
    controllers.delete(request.id);
    return;
  }

  const { id, url, z, x, y } = request;
  const controller = new AbortController();
  controllers.set(id, controller);
  loadTerrariumTile(url, z, x, y, controller.signal).then(
    (tile) => {
      controllers.delete(id);
      scope.postMessage(
        {
          type: 'done',
          id,
          heights: tile.heights,
          minHeight: tile.minHeight,
          maxHeight: tile.maxHeight,
          decodeMs: tile.decodeMs,
          downloadBytes: tile.downloadBytes,
        },
        [tile.heights.buffer],
      );
    },
    (error: unknown) => {
      controllers.delete(id);
      if (isAbortError(error)) {
        // The page already rejected this job when it asked for the abort.
        return;
      }
      const known = error instanceof TerrainTileError;
      scope.postMessage({
        type: 'error',
        id,
        message: known ? error.message : String(error),
        status: known ? error.status : null,
        permanent: known ? error.permanent : false,
      });
    },
  );
};
