/**
 * Build-time and URL-derived configuration shared by the engine and the React shell.
 * Pure: nothing here touches the DOM at import time, so it is safe on the server.
 *
 * The world needs no keys: it is assembled from keyless open data (see src/data/attributions.ts).
 */

/** URL prefix under which scripts/copy-cesium.mjs publishes Cesium's workers and assets. */
export const CESIUM_BASE_URL = '/cesium/';

/** The two world modes (see src/engine/world/modes.ts). */
export type WorldModeName = 'open' | 'offline';

/**
 * What a test may ask the world to be: one of the modes, or `fixture`, the open world with its
 * network sources swapped for the deterministic synthetic scene in src/engine/world/fixture.ts.
 */
export type WorldVariant = WorldModeName | 'fixture';

export interface E2EFlags {
  /** True when the page URL carries `?e2e=1`. Every other flag is ignored unless this is set. */
  enabled: boolean;
  /** `world=open|offline|fixture`: what the world starts as. null = the default (open). */
  world: WorldVariant | null;
}

export const NO_E2E: E2EFlags = { enabled: false, world: null };

function isWorldVariant(value: string | null): value is WorldVariant {
  return value === 'open' || value === 'offline' || value === 'fixture';
}

/** Parses the test-only URL switches from a query string such as `window.location.search`. */
export function parseE2EFlags(search: string): E2EFlags {
  const params = new URLSearchParams(search);
  if (params.get('e2e') !== '1') {
    return NO_E2E;
  }
  const world = params.get('world');
  return { enabled: true, world: isWorldVariant(world) ? world : null };
}

/** Where the pre-flight idle camera sits (replaced by the aircraft cameras in a later phase). */
export const IDLE_CAMERA = {
  latDeg: 40.7484,
  lonDeg: -73.9857,
  heightM: 1500,
} as const;
