/**
 * Build-time and URL-derived configuration shared by the engine and the React shell.
 * Pure: nothing here touches the DOM at import time, so it is safe on the server.
 */

/** URL prefix under which scripts/copy-cesium.mjs publishes Cesium's workers and assets. */
export const CESIUM_BASE_URL = '/cesium/';

/** URL of the generated 3D Tiles fixture used only by end-to-end tests (scripts/build-e2e-tileset.ts). */
export const E2E_TILESET_URL = '/e2e/tileset.json';

export type WorldModeName = 'google' | 'ion' | 'offline';

export interface WorldKeys {
  /** Browser key for the Google Map Tiles API (Photorealistic 3D Tiles), or null when unset. */
  googleKey: string | null;
  /** Cesium ion access token, or null when unset. */
  ionToken: string | null;
}

function cleanKey(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

/**
 * Scenery keys baked into the client bundle. The property accesses must stay literal:
 * Next.js inlines `process.env.NEXT_PUBLIC_*` only when written out in full.
 */
export function readWorldKeys(): WorldKeys {
  return {
    googleKey: cleanKey(process.env.NEXT_PUBLIC_GOOGLE_MAPS_TILES_KEY),
    ionToken: cleanKey(process.env.NEXT_PUBLIC_CESIUM_ION_TOKEN),
  };
}

export interface E2EFlags {
  /** True when the page URL carries `?e2e=1`. Every other flag is ignored unless this is set. */
  enabled: boolean;
  /** `world=offline|ion|google`: force the starting world mode (still subject to key availability). */
  worldOverride: WorldModeName | null;
  /** `e2eTileset=1`: also load the generated collision fixture tileset. */
  tileset: boolean;
}

export const NO_E2E: E2EFlags = { enabled: false, worldOverride: null, tileset: false };

function isWorldModeName(value: string | null): value is WorldModeName {
  return value === 'google' || value === 'ion' || value === 'offline';
}

/** Parses the test-only URL switches from a query string such as `window.location.search`. */
export function parseE2EFlags(search: string): E2EFlags {
  const params = new URLSearchParams(search);
  if (params.get('e2e') !== '1') {
    return NO_E2E;
  }
  const world = params.get('world');
  return {
    enabled: true,
    worldOverride: isWorldModeName(world) ? world : null,
    tileset: params.get('e2eTileset') === '1',
  };
}

/** Where the pre-flight idle camera sits (replaced by the aircraft cameras in a later phase). */
export const IDLE_CAMERA = {
  latDeg: 40.7484,
  lonDeg: -73.9857,
  heightM: 1500,
} as const;
