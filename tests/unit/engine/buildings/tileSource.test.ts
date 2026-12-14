import { describe, expect, it, vi } from 'vitest';
import {
  OPENFREEMAP_TILEJSON_URL,
  TEMPLATE_MAX_AGE_MS,
  TileSourceError,
  TileTemplateResolver,
  parseTileJson,
  tileUrl,
} from '@/engine/world/buildings/tileSource';

/** The shape of https://tiles.openfreemap.org/planet (trimmed to what matters). */
function tileJson(version: string) {
  return {
    tilejson: '3.0.0',
    tiles: [`https://tiles.openfreemap.org/planet/${version}/{z}/{x}/{y}.pbf`],
    vector_layers: [
      { id: 'water', minzoom: 0, maxzoom: 14 },
      { id: 'building', minzoom: 13, maxzoom: 14, fields: { render_height: 'Number' } },
    ],
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

describe('parseTileJson', () => {
  it('extracts the versioned template and the building layer zoom', () => {
    expect(parseTileJson(tileJson('20261122_124456_pt'))).toEqual({
      template: 'https://tiles.openfreemap.org/planet/20261122_124456_pt/{z}/{x}/{y}.pbf',
      maxZoom: 14,
    });
  });

  it('refuses documents that do not describe OpenFreeMap building tiles', () => {
    expect(() => parseTileJson(null)).toThrow(TileSourceError);
    expect(() => parseTileJson({ tiles: [] })).toThrow(/template/);
    expect(() => parseTileJson({ ...tileJson('v'), tiles: ['http://tiles.openfreemap.org/planet/v/{z}/{x}/{y}.pbf'] })).toThrow(
      /unexpected host/,
    );
    expect(() => parseTileJson({ ...tileJson('v'), tiles: ['https://example.com/{z}/{x}/{y}.pbf'] })).toThrow(/unexpected host/);
    expect(() => parseTileJson({ ...tileJson('v'), vector_layers: [{ id: 'water' }] })).toThrow(/no building layer/);
  });
});

describe('tileUrl', () => {
  it('fills the template', () => {
    expect(tileUrl('https://tiles.openfreemap.org/planet/v/{z}/{x}/{y}.pbf', 14, 4824, 6157)).toBe(
      'https://tiles.openfreemap.org/planet/v/14/4824/6157.pbf',
    );
  });
});

describe('TileTemplateResolver', () => {
  it('fetches the TileJSON once and caches it', async () => {
    const fetch = vi.fn(() => Promise.resolve(jsonResponse(tileJson('a'))));
    const resolver = new TileTemplateResolver({ fetch, now: () => 0 });
    expect(resolver.current).toBeNull();
    const [first, second] = await Promise.all([resolver.resolve(), resolver.resolve()]);
    expect(first).toEqual(second);
    await resolver.resolve();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(OPENFREEMAP_TILEJSON_URL, { cache: 'no-cache' });
    expect(resolver.current?.template).toContain('/a/');
  });

  it('fetches a new template after a tile of the old one answered 404', async () => {
    let version = 'old';
    const fetch = vi.fn(() => Promise.resolve(jsonResponse(tileJson(version))));
    const resolver = new TileTemplateResolver({ fetch, now: () => 0 });
    const old = await resolver.resolve();
    version = 'new';
    expect(resolver.invalidate(old.template)).toBe(true);
    const fresh = await resolver.resolve();
    expect(fresh.template).toContain('/new/');
    // A late 404 from the old release does not throw the new template away.
    expect(resolver.invalidate(old.template)).toBe(false);
    expect(resolver.current?.template).toBe(fresh.template);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('re-checks the template when it is old', async () => {
    let now = 0;
    const fetch = vi.fn(() => Promise.resolve(jsonResponse(tileJson('a'))));
    const resolver = new TileTemplateResolver({ fetch, now: () => now });
    await resolver.resolve();
    now = TEMPLATE_MAX_AGE_MS - 1;
    await resolver.resolve();
    expect(fetch).toHaveBeenCalledTimes(1);
    now = TEMPLATE_MAX_AGE_MS + 1;
    await resolver.resolve();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('reports failures with the HTTP status and tries again on the next call', async () => {
    const fetch = vi
      .fn<(url: string, init?: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(new Response('busy', { status: 503 }))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(jsonResponse(tileJson('a')));
    const resolver = new TileTemplateResolver({ fetch, now: () => 0 });
    await expect(resolver.resolve()).rejects.toMatchObject({ name: 'TileSourceError', status: 503 });
    await expect(resolver.resolve()).rejects.toMatchObject({ name: 'TileSourceError', status: null });
    await expect(resolver.resolve()).resolves.toMatchObject({ maxZoom: 14 });
  });
});
