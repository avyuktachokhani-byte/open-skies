/**
 * The JSON of GET /api/geocode (src/app/api/geocode/route.ts), shared by the server and the
 * search box.
 */
import type { SearchResult } from './search';

/** Whether the address search (OSM Nominatim) took part in an answer, and how. */
export type NominatimUse = 'not-needed' | 'used' | 'cached' | 'unavailable' | 'busy';

export interface GeocodeResponse {
  /** The query as understood (trimmed). */
  query: string;
  results: SearchResult[];
  /** For the player when nothing was found: "No places found for “…”." Otherwise null. */
  message: string | null;
  /** For the player when part of the search could not run (address search unreachable / busy). */
  note: string | null;
  nominatim: NominatimUse;
  /** Credits for the sources of these results, to show with them. */
  attribution: string[];
}

export type GeocodeErrorCode = 'bad-query' | 'rate-limited';

export interface GeocodeError {
  error: { code: GeocodeErrorCode; message: string };
}

export const GEOCODE_PATH = '/api/geocode';
