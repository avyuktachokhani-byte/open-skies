/**
 * Fetches and decodes one terrarium tile. Shared by the terrain worker and the main-thread
 * fallback, so both produce bit-identical heights.
 */
import { decodePng, UnsupportedPngError } from './png';
import { processTerrariumTile, type ProcessedTile } from './terrarium';
import { TILE_SIZE } from './tileMath';

export class TerrainTileError extends Error {
  /**
   * @param status HTTP status, or null when there was no response (network down, blocked, CORS).
   * @param permanent true when retrying cannot help (the tile does not exist, or it is corrupt).
   */
  constructor(
    message: string,
    readonly status: number | null,
    readonly permanent: boolean,
  ) {
    super(message);
    this.name = 'TerrainTileError';
  }
}

export interface LoadedTerrariumTile extends ProcessedTile {
  decodeMs: number;
  downloadBytes: number;
}

export function isAbortError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { name?: unknown }).name === 'AbortError';
}

/**
 * Decodes PNG bytes through the browser's image decoder with colour management and alpha
 * premultiplication switched off. Only used for PNG flavours png.ts does not read, or where
 * DecompressionStream is missing. Available in pages and in workers.
 * @returns RGBA bytes, row-major.
 */
export async function decodePngWithCanvas(file: Uint8Array<ArrayBuffer>): Promise<Uint8ClampedArray> {
  if (typeof createImageBitmap === 'undefined' || typeof OffscreenCanvas === 'undefined') {
    throw new UnsupportedPngError('No image decoder is available');
  }
  const bitmap = await createImageBitmap(new Blob([file], { type: 'image/png' }), {
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
  });
  try {
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (context === null) {
      throw new UnsupportedPngError('2D canvas is not available');
    }
    context.globalCompositeOperation = 'copy';
    context.drawImage(bitmap, 0, 0);
    return context.getImageData(0, 0, bitmap.width, bitmap.height).data;
  } finally {
    bitmap.close();
  }
}

/** Decodes the bytes of a terrarium PNG and applies the terrain corrections. */
export async function decodeTerrariumFile(
  file: Uint8Array<ArrayBuffer>,
  z: number,
  x: number,
  y: number,
): Promise<ProcessedTile> {
  let pixels: Uint8Array | Uint8ClampedArray;
  let channels: 3 | 4;
  try {
    const png = await decodePng(file);
    if (png.width !== TILE_SIZE || png.height !== TILE_SIZE) {
      throw new TerrainTileError(`Terrain tile is ${png.width} x ${png.height} pixels`, null, true);
    }
    pixels = png.data;
    channels = png.channels;
  } catch (error) {
    if (!(error instanceof UnsupportedPngError)) {
      throw error;
    }
    pixels = await decodePngWithCanvas(file);
    channels = 4;
  }
  return processTerrariumTile(pixels, channels, z, x, y);
}

/**
 * Downloads and decodes one tile.
 * Rejects with `TerrainTileError`, or with the fetch AbortError when `signal` aborts.
 */
export async function loadTerrariumTile(
  url: string,
  z: number,
  x: number,
  y: number,
  signal: AbortSignal,
): Promise<LoadedTerrariumTile> {
  let response: Response;
  try {
    response = await fetch(url, { signal, mode: 'cors', credentials: 'omit' });
  } catch (error) {
    if (isAbortError(error)) {
      throw error;
    }
    throw new TerrainTileError('The terrain server could not be reached', null, false);
  }
  if (!response.ok) {
    // S3 answers 403 or 404 for a key that does not exist.
    const missing = response.status === 404 || response.status === 403;
    throw new TerrainTileError(`The terrain server answered ${response.status}`, response.status, missing);
  }

  let file: Uint8Array<ArrayBuffer>;
  try {
    file = new Uint8Array(await response.arrayBuffer());
  } catch (error) {
    if (isAbortError(error)) {
      throw error;
    }
    throw new TerrainTileError('The terrain tile download was interrupted', null, false);
  }

  const started = performance.now();
  let processed: ProcessedTile;
  try {
    processed = await decodeTerrariumFile(file, z, x, y);
  } catch (error) {
    if (error instanceof TerrainTileError) {
      throw error;
    }
    throw new TerrainTileError(`The terrain tile could not be decoded (${String(error)})`, response.status, true);
  }
  return { ...processed, decodeMs: performance.now() - started, downloadBytes: file.byteLength };
}
