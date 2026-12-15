/**
 * The search box's call to GET /api/geocode (only when the player presses Enter or the search
 * button: type-ahead never leaves the browser).
 */
import { GEOCODE_PATH, type GeocodeError, type GeocodeResponse } from '@/data/gazetteer/api';

export type ServerSearchOutcome = { kind: 'ok'; response: GeocodeResponse } | { kind: 'error'; message: string };

export const SEARCH_OFFLINE_MESSAGE = 'The search service could not be reached. Check the connection and try again.';

function isResponse(value: unknown): value is GeocodeResponse {
  const body = value as Partial<GeocodeResponse> | null;
  return typeof body === 'object' && body !== null && Array.isArray(body.results) && typeof body.query === 'string';
}

function errorMessage(value: unknown): string | null {
  const body = value as Partial<GeocodeError> | null;
  return typeof body?.error?.message === 'string' ? body.error.message : null;
}

export async function searchServer(query: string, signal?: AbortSignal): Promise<ServerSearchOutcome> {
  let response: Response;
  try {
    response = await fetch(`${GEOCODE_PATH}?${new URLSearchParams({ q: query })}`, { signal, headers: { Accept: 'application/json' } });
  } catch (error) {
    if (signal?.aborted) {
      throw error;
    }
    return { kind: 'error', message: SEARCH_OFFLINE_MESSAGE };
  }
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  if (response.ok && isResponse(body)) {
    return { kind: 'ok', response: body };
  }
  return { kind: 'error', message: errorMessage(body) ?? SEARCH_OFFLINE_MESSAGE };
}
