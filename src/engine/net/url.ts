/**
 * Where the multiplayer WebSocket lives: `NEXT_PUBLIC_WS_URL` when set (local development with
 * the standalone server), otherwise the page's own origin at `/api/ws`, `wss:` on https pages.
 */
export function resolveWsUrl(override: string | undefined, location: { protocol: string; host: string }): string {
  const explicit = override?.trim();
  if (explicit) {
    return explicit;
  }
  return `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/api/ws`;
}

/** resolveWsUrl for the current page. Browser only. */
export function defaultWsUrl(): string {
  // Next.js inlines NEXT_PUBLIC_* variables at build time; this exact expression is required for that.
  return resolveWsUrl(process.env.NEXT_PUBLIC_WS_URL, window.location);
}
