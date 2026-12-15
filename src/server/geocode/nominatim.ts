/**
 * OpenStreetMap Nominatim, server-side only, under its usage policy
 * (operations.osmfoundation.org/policies/nominatim):
 *   - an identifying User-Agent (no personal name or address);
 *   - at most one request per second from the whole deployment (`NominatimGate`);
 *   - results cached (memory, and Redis when configured) so a query is asked once;
 *   - never used for type-ahead: only GET /api/geocode calls this, and the search box calls
 *     that only when the player presses Enter;
 *   - results shown with "© OpenStreetMap contributors" (`NOMINATIM_ATTRIBUTION`).
 */
import { z } from 'zod';
import { GAZETTEER_CREDITS } from '@/data/gazetteer/credits';
import type { SearchResult } from '@/data/gazetteer/search';
import { TtlCache } from './cache';
import type { Clock, GeocodeRedis, NominatimGate } from './limits';

export const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';
export const NOMINATIM_USER_AGENT = 'OpenSkies/0.1 (open-source flight simulator)';
export const NOMINATIM_ATTRIBUTION = GAZETTEER_CREDITS.nominatim.short;

/** Longest wait for the shared one-per-second slot before giving up on this request. */
export const NOMINATIM_MAX_WAIT_MS = 2_500;
export const NOMINATIM_TIMEOUT_MS = 5_000;
export const NOMINATIM_RESULTS = 5;
const CACHE_TTL_MS = 7 * 24 * 3600_000;
const EMPTY_CACHE_TTL_MS = 24 * 3600_000;

const NominatimPlaceSchema = z.object({
  osm_type: z.string().max(16).optional(),
  osm_id: z.union([z.number(), z.string()]).optional(),
  place_id: z.union([z.number(), z.string()]).optional(),
  lat: z.coerce.number().min(-90).max(90),
  lon: z.coerce.number().min(-180).max(180),
  name: z.string().max(500).optional().nullable(),
  display_name: z.string().max(2000),
});

const NominatimReplySchema = z.array(z.unknown()).max(50);

export type NominatimOutcome =
  | { status: 'ok'; results: SearchResult[]; cached: boolean }
  /** Nominatim could not be reached or answered with an error. */
  | { status: 'unavailable'; reason: string }
  /** The shared one-per-second slot did not come free in time. */
  | { status: 'busy' };

export type FetchLike = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<Response>;

export interface NominatimDeps {
  fetch: FetchLike;
  gate: NominatimGate;
  clock: Clock;
  /** Shared result cache; null without Redis. */
  redis: GeocodeRedis | null;
}

function shorten(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}

/** Turns one Nominatim place into our result shape; null for anything malformed. */
export function nominatimResult(raw: unknown): SearchResult | null {
  const parsed = NominatimPlaceSchema.safeParse(raw);
  if (!parsed.success) {
    return null;
  }
  const place = parsed.data;
  const parts = place.display_name.split(',').map((part) => part.trim());
  const name = shorten(place.name && place.name.trim() !== '' ? place.name.trim() : (parts[0] ?? 'Unnamed place'), 120);
  // Leading parts already said by the name ("10", "Downing Street" for "10 Downing Street").
  const lowerName = name.toLowerCase();
  let skip = 0;
  while (skip < parts.length - 1 && lowerName.includes(parts[skip].toLowerCase())) {
    skip++;
  }
  const rest = parts.slice(skip);
  const id =
    place.osm_type !== undefined && place.osm_id !== undefined
      ? `osm:${place.osm_type}:${place.osm_id}`
      : `osm:place:${place.place_id ?? `${place.lat},${place.lon}`}`;
  return {
    id,
    kind: 'address',
    name,
    detail: shorten(rest.join(', '), 160),
    latDeg: place.lat,
    lonDeg: place.lon,
    source: 'nominatim',
  };
}

/** Cache key for a query: case and spacing do not change Nominatim's answer. */
export function nominatimCacheKey(query: string): string {
  return query.trim().toLowerCase().replace(/\s+/g, ' ');
}

export class NominatimClient {
  private readonly memory = new TtlCache<SearchResult[]>(2_000);

  constructor(private readonly deps: NominatimDeps) {}

  async search(query: string): Promise<NominatimOutcome> {
    const key = nominatimCacheKey(query);
    const now = this.deps.clock.now();
    const remembered = this.memory.get(key, now);
    if (remembered !== undefined) {
      return { status: 'ok', results: remembered, cached: true };
    }
    const shared = await this.readShared(key);
    if (shared !== null) {
      this.memory.set(key, shared, CACHE_TTL_MS, now);
      return { status: 'ok', results: shared, cached: true };
    }

    if (!(await this.deps.gate.acquire(NOMINATIM_MAX_WAIT_MS))) {
      return { status: 'busy' };
    }
    const url = `${NOMINATIM_URL}?${new URLSearchParams({
      q: key,
      format: 'jsonv2',
      limit: String(NOMINATIM_RESULTS),
      addressdetails: '0',
      'accept-language': 'en',
    })}`;
    let body: unknown;
    try {
      const response = await this.deps.fetch(url, {
        headers: { 'User-Agent': NOMINATIM_USER_AGENT, Accept: 'application/json' },
        signal: AbortSignal.timeout(NOMINATIM_TIMEOUT_MS),
      });
      if (!response.ok) {
        return { status: 'unavailable', reason: `HTTP ${response.status}` };
      }
      body = await response.json();
    } catch (error) {
      return { status: 'unavailable', reason: error instanceof Error ? error.name : 'network error' };
    }
    const list = NominatimReplySchema.safeParse(body);
    if (!list.success) {
      return { status: 'unavailable', reason: 'unexpected reply' };
    }
    const results = list.data.map(nominatimResult).filter((result): result is SearchResult => result !== null);
    const ttl = results.length > 0 ? CACHE_TTL_MS : EMPTY_CACHE_TTL_MS;
    this.memory.set(key, results, ttl, this.deps.clock.now());
    await this.writeShared(key, results, ttl);
    return { status: 'ok', results, cached: false };
  }

  private async readShared(key: string): Promise<SearchResult[] | null> {
    if (this.deps.redis === null) {
      return null;
    }
    try {
      const raw = await this.deps.redis.get(`os:geocode:nominatim:${key}`);
      if (raw === null) {
        return null;
      }
      const list = z.array(z.unknown()).max(NOMINATIM_RESULTS * 2).safeParse(JSON.parse(raw));
      if (!list.success) {
        return null;
      }
      return list.data.map(revive).filter((result): result is SearchResult => result !== null);
    } catch {
      return null;
    }
  }

  private async writeShared(key: string, results: SearchResult[], ttlMs: number): Promise<void> {
    if (this.deps.redis === null) {
      return;
    }
    try {
      await this.deps.redis.setWithTtl(`os:geocode:nominatim:${key}`, JSON.stringify(results), ttlMs);
    } catch {
      // The memory cache still holds it; a shared-cache miss only costs one more request later.
    }
  }
}

const StoredResultSchema = z.object({
  id: z.string().max(200),
  kind: z.literal('address'),
  name: z.string().max(200),
  detail: z.string().max(300),
  latDeg: z.number().min(-90).max(90),
  lonDeg: z.number().min(-180).max(180),
  source: z.literal('nominatim'),
});

function revive(raw: unknown): SearchResult | null {
  const parsed = StoredResultSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}
