/**
 * Web Worker: downloads building tiles, decodes them and builds their meshes and collision
 * data, and hands the arrays back without copying. Keeps all of that off the frame loop
 * (a dense city tile takes 30 to 40 ms to decode and build).
 */
import { BuildingTileError, isAbortError, loadBuildingTile, transferables, type LoadedTile, type TileJob } from './loader';

export type BuildingWorkerRequest = { type: 'build'; id: number; job: TileJob } | { type: 'abort'; id: number };

export type BuildingWorkerResponse =
  | { type: 'done'; id: number; tile: LoadedTile }
  | { type: 'error'; id: number; message: string; status: number | null };

interface WorkerScope {
  onmessage: ((event: MessageEvent<BuildingWorkerRequest>) => void) | null;
  postMessage(message: BuildingWorkerResponse, transfer?: Transferable[]): void;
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
  const { id, job } = request;
  const controller = new AbortController();
  controllers.set(id, controller);
  loadBuildingTile(job, controller.signal).then(
    (tile) => {
      controllers.delete(id);
      if (!controller.signal.aborted) {
        scope.postMessage({ type: 'done', id, tile }, transferables(tile));
      }
    },
    (error: unknown) => {
      controllers.delete(id);
      if (isAbortError(error) || controller.signal.aborted) {
        // The page already settled this job when it asked for the abort.
        return;
      }
      const known = error instanceof BuildingTileError;
      scope.postMessage({
        type: 'error',
        id,
        message: error instanceof Error ? error.message : String(error),
        status: known ? error.status : null,
      });
    },
  );
};
