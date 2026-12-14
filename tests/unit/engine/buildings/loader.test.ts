import { afterEach, describe, expect, it, vi } from 'vitest';
import { BuildingTileError, isAbortError, loadBuildingTile, transferables, type TileJob } from '@/engine/world/buildings/loader';
import { BuildingTileLoader } from '@/engine/world/buildings/tileLoader';
import { FIXTURE_TILE, fixtureBytes } from './helpers';

const job: TileJob = {
  url: 'https://tiles.openfreemap.org/planet/v/14/8123/5651.pbf',
  ...FIXTURE_TILE,
  ground: { kind: 'constant', heightM: 10 },
  exclusions: [],
};

function stubFetch(handler: (url: string, init?: RequestInit) => Promise<Response>) {
  const fetch = vi.fn(handler);
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('loadBuildingTile', () => {
  it('downloads, decodes and builds a tile', async () => {
    const bytes = fixtureBytes();
    const fetch = stubFetch(() => Promise.resolve(new Response(bytes.slice(), { status: 200 })));
    const tile = await loadBuildingTile(job, new AbortController().signal);
    expect(fetch).toHaveBeenCalledWith(job.url, expect.objectContaining({ signal: expect.any(AbortSignal) }));
    expect(tile.features).toBe(26);
    expect(tile.downloadBytes).toBe(bytes.byteLength);
    expect(tile.result.stats.buildings).toBe(138);
    // Every buffer can be transferred, none twice.
    const buffers = transferables(tile);
    expect(buffers.length).toBe(tile.result.chunks.length * 4 + 8);
    expect(new Set(buffers).size).toBe(buffers.length);
  });

  it('reports HTTP errors with their status', async () => {
    stubFetch(() => Promise.resolve(new Response('gone', { status: 404 })));
    await expect(loadBuildingTile(job, new AbortController().signal)).rejects.toMatchObject({
      name: 'BuildingTileError',
      status: 404,
    });
  });

  it('reports network failures without a status and passes cancellation through', async () => {
    stubFetch(() => Promise.reject(new TypeError('Failed to fetch')));
    const failure = loadBuildingTile(job, new AbortController().signal);
    await expect(failure).rejects.toBeInstanceOf(BuildingTileError);
    await expect(failure).rejects.toMatchObject({ status: null });

    stubFetch((_url, init) => {
      const signal = init?.signal;
      return new Promise<Response>((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      });
    });
    const controller = new AbortController();
    const pending = loadBuildingTile(job, controller.signal);
    controller.abort();
    const error: unknown = await pending.catch((reason: unknown) => reason);
    expect(isAbortError(error)).toBe(true);
  });
});

describe('BuildingTileLoader without a worker', () => {
  it('builds on the main thread and honours cancellation', async () => {
    stubFetch(() => Promise.resolve(new Response(fixtureBytes().slice(), { status: 200 })));
    const loader = new BuildingTileLoader(null);
    expect(loader.usesWorker).toBe(false);
    const tile = await loader.load(job, new AbortController().signal);
    expect(tile.result.stats.buildings).toBe(138);

    const controller = new AbortController();
    controller.abort();
    const error: unknown = await loader.load(job, controller.signal).catch((reason: unknown) => reason);
    expect(isAbortError(error)).toBe(true);
    loader.dispose();
  });

  it('falls back to the main thread when the worker cannot start', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const loader = new BuildingTileLoader(() => {
      throw new Error('no workers here');
    });
    expect(loader.usesWorker).toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});
