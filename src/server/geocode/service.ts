/**
 * GET /api/geocode?q=…[&limit=…] — the place search behind the search box (brief, Architecture 8).
 *
 * In order:
 *   1. the query is validated (zod): 1–120 characters, no control characters; limit 1–10;
 *   2. the client IP is rate-limited (`IpLimiter`, 30 searches a minute);
 *   3. a coordinate pair ("48.8584, 2.2945", "22°57'S 43°12'W"...) is answered locally at once;
 *   4. our gazetteer is searched (landmarks, GeoNames cities, OurAirports airports by name or code);
 *   5. only when the query looks like a street address, or the gazetteer found nothing, OSM
 *      Nominatim is asked (./nominatim.ts: one request per second for the whole deployment, cached).
 * Answers: 200 with results, or with none and `message` "No places found for “…”."; when the
 * address search could not run, the gazetteer's results come back with a `note` saying so.
 * Errors: 400 bad-query, 429 rate-limited (never cached).
 * Successful answers are cacheable by browsers and the CDN; they change only when the data does.
 */
import { z } from 'zod';
import type { GeocodeError, GeocodeErrorCode, GeocodeResponse, NominatimUse } from '@/data/gazetteer/api';
import { GAZETTEER_CREDITS } from '@/data/gazetteer/credits';
import {
  coordinateResult,
  looksLikeAddress,
  MAX_QUERY_LENGTH,
  toSearchResult,
  type GazetteerIndex,
  type SearchResult,
} from '@/data/gazetteer/search';
import { TtlCache } from './cache';
import type { Clock, IpLimiter } from './limits';
import { NOMINATIM_ATTRIBUTION, nominatimCacheKey, type NominatimClient } from './nominatim';

export const DEFAULT_LIMIT = 8;
export const MAX_LIMIT = 10;
export const IP_SEARCHES_PER_MINUTE = 30;

export type { GeocodeError, GeocodeErrorCode, GeocodeResponse, NominatimUse } from '@/data/gazetteer/api';

export interface GeocodeReply {
  status: number;
  headers: Record<string, string>;
  body: GeocodeResponse | GeocodeError;
}

export interface GeocodeService {
  index(): GazetteerIndex;
  /** null: address search switched off (tests). */
  nominatim: NominatimClient | null;
  ipLimiter: IpLimiter;
  clock: Pick<Clock, 'now'>;
  answers: TtlCache<GeocodeResponse>;
}

const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f]/;

export const QuerySchema = z.object({
  q: z
    .string()
    .trim()
    .min(1, 'Type a place, an address or coordinates.')
    .max(MAX_QUERY_LENGTH, `Search text is too long (at most ${MAX_QUERY_LENGTH} characters).`)
    .refine((text) => !CONTROL_CHARACTERS.test(text), 'Search text contains control characters.'),
  limit: z.coerce.number().int().min(1).max(MAX_LIMIT).default(DEFAULT_LIMIT),
});

export const NOTE_UNAVAILABLE =
  'The address search (OpenStreetMap Nominatim) cannot be reached right now, so only built-in places are shown.';
export const NOTE_BUSY = 'The address search is busy, so only built-in places are shown. Try again in a few seconds.';

/** "No places found for “qwxz”." */
export function noResultsMessage(query: string): string {
  return `No places found for “${query}”.`;
}

const JSON_HEADERS = { 'Content-Type': 'application/json; charset=utf-8' };
const CACHE_OK = 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800';
const CACHE_DEGRADED = 'public, max-age=0, s-maxage=60';
const ANSWER_TTL_MS = 3600_000;

function error(status: number, code: GeocodeErrorCode, message: string, headers: Record<string, string> = {}): GeocodeReply {
  return { status, headers: { ...JSON_HEADERS, 'Cache-Control': 'no-store', ...headers }, body: { error: { code, message } } };
}

function answer(body: GeocodeResponse): GeocodeReply {
  const degraded = body.nominatim === 'unavailable' || body.nominatim === 'busy';
  return { status: 200, headers: { ...JSON_HEADERS, 'Cache-Control': degraded ? CACHE_DEGRADED : CACHE_OK }, body };
}

function creditsFor(results: readonly SearchResult[]): string[] {
  const credits = new Set<string>();
  for (const result of results) {
    if (result.kind === 'city') credits.add(GAZETTEER_CREDITS.geonames.short);
    if (result.kind === 'airport') credits.add(GAZETTEER_CREDITS.ourAirports.short);
    if (result.source === 'nominatim') credits.add(NOMINATIM_ATTRIBUTION);
  }
  return [...credits];
}

/** Two results closer than this are the same place (the gazetteer's is kept). */
const SAME_PLACE_M = 300;

function samePlace(a: SearchResult, b: SearchResult): boolean {
  const dLat = (a.latDeg - b.latDeg) * 111_000;
  const dLon = (a.lonDeg - b.lonDeg) * 111_000 * Math.cos((a.latDeg * Math.PI) / 180);
  return Math.hypot(dLat, dLon) < SAME_PLACE_M && a.name.toLowerCase() === b.name.toLowerCase();
}

export async function handleGeocode(params: URLSearchParams, ip: string, service: GeocodeService): Promise<GeocodeReply> {
  if (params.getAll('q').length > 1 || params.getAll('limit').length > 1) {
    return error(400, 'bad-query', 'Give one search text.');
  }
  const parsed = QuerySchema.safeParse({ q: params.get('q') ?? '', limit: params.get('limit') ?? undefined });
  if (!parsed.success) {
    return error(400, 'bad-query', parsed.error.issues[0]?.message ?? 'Bad search.');
  }
  const { q: query, limit } = parsed.data;

  let allowed: boolean;
  try {
    allowed = await service.ipLimiter.allow(ip);
  } catch {
    // The shared counter is unreachable: searching is cheap, so let it through.
    allowed = true;
  }
  if (!allowed) {
    return error(429, 'rate-limited', 'Too many searches. Try again in a minute.', { 'Retry-After': '60' });
  }

  const cacheKey = `${limit}|${nominatimCacheKey(query)}`;
  const remembered = service.answers.get(cacheKey, service.clock.now());
  if (remembered !== undefined) {
    return answer(remembered);
  }

  const coordinates = coordinateResult(query);
  if (coordinates !== null) {
    return answer({ query, results: [coordinates], message: null, note: null, nominatim: 'not-needed', attribution: [] });
  }

  const gazetteer = service
    .index()
    .search(query, limit)
    .map((hit) => toSearchResult(hit.place));
  const addressLike = looksLikeAddress(query);
  let nominatim: NominatimUse = 'not-needed';
  let addresses: SearchResult[] = [];
  let note: string | null = null;
  if ((addressLike || gazetteer.length === 0) && service.nominatim !== null) {
    const outcome = await service.nominatim.search(query);
    if (outcome.status === 'ok') {
      addresses = outcome.results;
      nominatim = outcome.cached ? 'cached' : 'used';
    } else if (outcome.status === 'busy') {
      nominatim = 'busy';
      note = NOTE_BUSY;
    } else {
      nominatim = 'unavailable';
      note = NOTE_UNAVAILABLE;
    }
  }

  const ordered = addressLike ? [...addresses, ...gazetteer] : [...gazetteer, ...addresses];
  const results: SearchResult[] = [];
  for (const result of ordered) {
    if (results.length >= limit) {
      break;
    }
    if (!results.some((kept) => samePlace(kept, result))) {
      results.push(result);
    }
  }
  const body: GeocodeResponse = {
    query,
    results,
    message: results.length === 0 ? noResultsMessage(query) : null,
    note,
    nominatim,
    attribution: creditsFor(results),
  };
  if (nominatim !== 'unavailable' && nominatim !== 'busy') {
    service.answers.set(cacheKey, body, ANSWER_TTL_MS, service.clock.now());
  }
  return answer(body);
}
