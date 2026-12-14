/**
 * Downloads, decodes and builds one building tile. Shared by the buildings worker and the
 * main-thread fallback, so both produce identical results. Pure apart from `fetch`.
 */
import { buildTile, type TileBuildResult, type TileGround } from './build';
import type { ExclusionZone } from './exclusions';
import { decodeBuildingTile } from './mvt';

export interface TileJob {
  url: string;
  z: number;
  x: number;
  y: number;
  ground: TileGround;
  exclusions: readonly ExclusionZone[];
}

export interface LoadedTile {
  result: TileBuildResult;
  /** Features in the tile's building layer. */
  features: number;
  downloadBytes: number;
  decodeMs: number;
}

export class BuildingTileError extends Error {
  /** @param status HTTP status, or null when there was no response. */
  constructor(
    message: string,
    readonly status: number | null,
  ) {
    super(message);
    this.name = 'BuildingTileError';
  }
}

export function isAbortError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { name?: unknown }).name === 'AbortError';
}

export async function loadBuildingTile(job: TileJob, signal: AbortSignal): Promise<LoadedTile> {
  let response: Response;
  try {
    response = await fetch(job.url, { signal });
  } catch (error) {
    if (isAbortError(error)) {
      throw error;
    }
    throw new BuildingTileError(`Building tile ${job.z}/${job.x}/${job.y} could not be downloaded.`, null);
  }
  if (!response.ok) {
    throw new BuildingTileError(
      `Building tile ${job.z}/${job.x}/${job.y} answered ${response.status}.`,
      response.status,
    );
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  const started = performance.now();
  const decoded = decodeBuildingTile(bytes);
  const decodeMs = performance.now() - started;
  const result = buildTile({ z: job.z, x: job.x, y: job.y, decoded, ground: job.ground, exclusions: job.exclusions });
  return { result, features: decoded.featureCount, downloadBytes: bytes.byteLength, decodeMs };
}

/** The buffers of a result, to transfer them out of a worker without copying. */
export function transferables(tile: LoadedTile): ArrayBuffer[] {
  const buffers: ArrayBufferLike[] = [];
  for (const chunk of tile.result.chunks) {
    buffers.push(chunk.positions.buffer, chunk.normals.buffer, chunk.colours.buffer, chunk.indices.buffer);
  }
  const c = tile.result.collision;
  buffers.push(
    c.bottoms.buffer,
    c.tops.buffer,
    c.prismRings.buffer,
    c.ringVertices.buffer,
    c.coords.buffer,
    c.boxes.buffer,
    c.grid.cellStart.buffer,
    c.grid.items.buffer,
  );
  // Every array here was allocated by the builder, so these are plain (transferable) ArrayBuffers.
  return buffers.filter((buffer): buffer is ArrayBuffer => buffer instanceof ArrayBuffer);
}
