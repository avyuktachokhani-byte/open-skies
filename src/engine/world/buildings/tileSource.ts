/**
 * Where building tiles come from: the OpenFreeMap "planet" TileJSON names the current, versioned
 * tile URL template (e.g. https://tiles.openfreemap.org/planet/20261122_124456_pt/{z}/{x}/{y}.pbf).
 * The version changes with every data release, so it is never hard-coded: the TileJSON is
 * fetched once, cached, and fetched again when a tile answers 404 (the release was withdrawn)
 * or after TEMPLATE_MAX_AGE_MS.
 *
 * No key, no account. Pure apart from the injected `fetch`.
 */
import { BUILDING_ZOOM } from './tiles';

export const OPENFREEMAP_TILEJSON_URL = 'https://tiles.openfreemap.org/planet';
/** Only tiles from this host are ever requested (the CSP allows exactly this host). */
export const OPENFREEMAP_HOST = 'tiles.openfreemap.org';
/** A cached template is re-checked after this long, milliseconds. */
export const TEMPLATE_MAX_AGE_MS = 6 * 3_600_000;

export class TileSourceError extends Error {
  constructor(
    message: string,
    /** HTTP status, or null when the server could not be reached. */
    readonly status: number | null,
  ) {
    super(message);
    this.name = 'TileSourceError';
  }
}

export interface TileTemplate {
  /** The tile URL with `{z}`, `{x}`, `{y}` placeholders. */
  template: string;
  /** Highest zoom the building layer has (14 for OpenMapTiles). */
  maxZoom: number;
}

/**
 * Validates a TileJSON document and extracts the building tile template.
 * @throws TileSourceError when the document does not describe usable building tiles.
 */
export function parseTileJson(json: unknown): TileTemplate {
  if (typeof json !== 'object' || json === null) {
    throw new TileSourceError('The building TileJSON is not an object.', null);
  }
  const document = json as { tiles?: unknown; vector_layers?: unknown };
  const tiles = Array.isArray(document.tiles) ? document.tiles : [];
  const template = tiles.find((entry): entry is string => typeof entry === 'string');
  if (template === undefined || !/\{z\}/.test(template) || !/\{x\}/.test(template) || !/\{y\}/.test(template)) {
    throw new TileSourceError('The building TileJSON names no tile URL template.', null);
  }
  let url: URL;
  try {
    url = new URL(template.replace(/\{[zxy]\}/g, '0'));
  } catch {
    throw new TileSourceError('The building tile URL template is not a URL.', null);
  }
  if (url.protocol !== 'https:' || url.hostname !== OPENFREEMAP_HOST) {
    throw new TileSourceError(`The building tiles moved to an unexpected host (${url.hostname}).`, null);
  }
  const layers = Array.isArray(document.vector_layers) ? (document.vector_layers as unknown[]) : [];
  const building = layers.find(
    (layer): layer is { id: string; maxzoom?: unknown } =>
      typeof layer === 'object' && layer !== null && (layer as { id?: unknown }).id === 'building',
  );
  if (building === undefined) {
    throw new TileSourceError('The vector tiles have no building layer.', null);
  }
  const maxZoom = typeof building.maxzoom === 'number' ? building.maxzoom : BUILDING_ZOOM;
  return { template, maxZoom };
}

/** Fills a template. */
export function tileUrl(template: string, z: number, x: number, y: number): string {
  return template.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y));
}

export interface TileTemplateResolverOptions {
  fetch?: (url: string, init?: RequestInit) => Promise<Response>;
  url?: string;
  /** Milliseconds, monotonic. Default performance.now. */
  now?: () => number;
}

/** Fetches and caches the tile template; refreshes it on demand. */
export class TileTemplateResolver {
  private readonly fetchImpl: (url: string, init?: RequestInit) => Promise<Response>;
  private readonly url: string;
  private readonly now: () => number;
  private cached: { value: TileTemplate; at: number } | null = null;
  private inFlight: Promise<TileTemplate> | null = null;

  constructor(options: TileTemplateResolverOptions = {}) {
    this.fetchImpl = options.fetch ?? ((url, init) => fetch(url, init));
    this.url = options.url ?? OPENFREEMAP_TILEJSON_URL;
    this.now = options.now ?? (() => performance.now());
  }

  /** The cached template, if any (no network). */
  get current(): TileTemplate | null {
    return this.cached?.value ?? null;
  }

  /** The current template: cached, or fetched (one request at a time). */
  resolve(): Promise<TileTemplate> {
    const cached = this.cached;
    if (cached !== null && this.now() - cached.at < TEMPLATE_MAX_AGE_MS) {
      return Promise.resolve(cached.value);
    }
    if (this.inFlight === null) {
      const request = this.load().finally(() => {
        if (this.inFlight === request) {
          this.inFlight = null;
        }
      });
      this.inFlight = request;
    }
    return this.inFlight;
  }

  /**
   * A tile from `template` answered 404: forget the template so the next `resolve` fetches
   * the TileJSON again. Does nothing when a newer template is already cached.
   * @returns true when the template was dropped.
   */
  invalidate(template: string): boolean {
    if (this.cached !== null && this.cached.value.template === template) {
      this.cached = null;
      return true;
    }
    return false;
  }

  private async load(): Promise<TileTemplate> {
    let response: Response;
    try {
      response = await this.fetchImpl(this.url, { cache: 'no-cache' });
    } catch (error) {
      throw new TileSourceError(`The building tile index could not be reached (${String(error)}).`, null);
    }
    if (!response.ok) {
      throw new TileSourceError(`The building tile index answered ${response.status}.`, response.status);
    }
    const value = parseTileJson(await response.json());
    this.cached = { value, at: this.now() };
    return value;
  }
}
