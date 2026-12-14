/**
 * World-mode selection and failover decisions (brief, Architecture 2).
 * Pure: no Cesium and no DOM, so every rule here is unit-tested in Node.
 *
 *   google   Google Photorealistic 3D Tiles (needs NEXT_PUBLIC_GOOGLE_MAPS_TILES_KEY)
 *   ion      Cesium World Terrain + ion imagery + OSM Buildings (needs NEXT_PUBLIC_CESIUM_ION_TOKEN)
 *   offline  ellipsoid globe with the Natural Earth II imagery bundled in the cesium package
 */
import type { WorldKeys, WorldModeName } from '@/lib/config';

export type WorldMode = WorldModeName;

/** Preference order: best scenery first. Failover only ever moves to the right. */
export const MODE_PREFERENCE: readonly WorldMode[] = ['google', 'ion', 'offline'];

export function isModeAvailable(mode: WorldMode, keys: WorldKeys): boolean {
  if (mode === 'google') {
    return keys.googleKey !== null;
  }
  if (mode === 'ion') {
    return keys.ionToken !== null;
  }
  return true;
}

/**
 * The mode to start in: Google key present -> google; else ion token present -> ion; else offline.
 * `override` (test-only, from `?e2e=1&world=...`) wins when that mode has its key; an override
 * for a mode whose key is missing is ignored and the normal rule applies.
 */
export function selectInitialMode(keys: WorldKeys, override: WorldMode | null = null): WorldMode {
  if (override !== null && isModeAvailable(override, keys)) {
    return override;
  }
  return MODE_PREFERENCE.find((mode) => isModeAvailable(mode, keys)) ?? 'offline';
}

/** The mode to fall back to when `current` fails, or null when there is nothing below it. */
export function nextMode(current: WorldMode, keys: WorldKeys): WorldMode | null {
  const index = MODE_PREFERENCE.indexOf(current);
  for (let i = index + 1; i < MODE_PREFERENCE.length; i += 1) {
    if (isModeAvailable(MODE_PREFERENCE[i], keys)) {
      return MODE_PREFERENCE[i];
    }
  }
  return null;
}

export type FailureCause =
  /** The mode could not start: its first request (tileset root, terrain or imagery metadata) failed. */
  | { kind: 'root'; statusCode: number | null }
  /** The mode did not finish starting within the allowed time. */
  | { kind: 'timeout' }
  /** The mode started but tile requests then failed persistently. */
  | { kind: 'tiles' };

export interface WorldNotice {
  from: WorldMode;
  to: WorldMode;
  cause: FailureCause;
  /** Plain-language explanation for the player. */
  message: string;
}

const SCENERY_NAME: Record<WorldMode, string> = {
  google: 'Google photorealistic 3D scenery',
  ion: 'Cesium ion terrain and satellite imagery',
  offline: 'the built-in offline globe',
};

const PROVIDER_NAME: Record<WorldMode, string> = {
  google: 'Google',
  ion: 'Cesium ion',
  offline: 'the app',
};

const CREDENTIAL_NAME: Record<WorldMode, string> = {
  google: 'Google Maps key',
  ion: 'Cesium ion token',
  offline: 'configuration',
};

function describeCause(mode: WorldMode, cause: FailureCause): string {
  const scenery = SCENERY_NAME[mode];
  const provider = PROVIDER_NAME[mode];
  const credential = CREDENTIAL_NAME[mode];
  const capitalised = scenery.charAt(0).toUpperCase() + scenery.slice(1);

  if (cause.kind === 'tiles') {
    return `${capitalised} stopped loading: requests to ${provider} kept failing.`;
  }
  if (cause.kind === 'timeout') {
    return `${capitalised} could not start: ${provider} did not respond in time.`;
  }
  const status = cause.statusCode;
  if (status === 429) {
    return `${capitalised} could not start: the usage quota for the ${credential} has been used up.`;
  }
  if (status === 400 || status === 401 || status === 403) {
    const hint =
      mode === 'google'
        ? ' Check that the key is valid, that the Map Tiles API is enabled for it and that this website is an allowed referrer.'
        : ' Check that the token is valid and allowed for this website.';
    return `${capitalised} could not start: the ${credential} was rejected.${hint}`;
  }
  if (status !== null && status >= 500) {
    return `${capitalised} could not start: ${provider} reported a server error (${status}).`;
  }
  return `${capitalised} could not start: ${provider} could not be reached. Check your internet connection.`;
}

/**
 * Builds the player-facing notice for a failover from one mode to the next.
 * @param previous the notice already showing, when this failover follows an earlier one in the
 *        same chain (google -> ion -> offline); its explanation is kept in front of the new one.
 */
export function failoverNotice(
  from: WorldMode,
  to: WorldMode,
  cause: FailureCause,
  previous: WorldNotice | null = null,
): WorldNotice {
  const step = `${describeCause(from, cause)} Switched to ${SCENERY_NAME[to]}.`;
  return {
    from: previous?.from ?? from,
    to,
    cause,
    message: previous ? `${previous.message} ${step}` : step,
  };
}

export interface TileFailureOptions {
  /** Failures (with no success in between) that trip the tracker. */
  threshold: number;
  /** The failures must all fall within this many milliseconds. */
  windowMs: number;
}

/** Google 3D Tiles and OSM Buildings report both successes and failures per tile. */
export const TILESET_FAILURE_RULE: TileFailureOptions = { threshold: 12, windowMs: 30_000 };
/** Terrain and imagery providers only report errors, so the bar is higher. */
export const PROVIDER_FAILURE_RULE: TileFailureOptions = { threshold: 24, windowMs: 30_000 };

/**
 * Decides when tile failures are "persistent". It trips once `threshold` failures have happened
 * within `windowMs` with no successful tile in between; any success clears the count, so the odd
 * missing tile in an otherwise healthy stream never triggers a failover.
 */
export class TileFailureTracker {
  private failures: number[] = [];
  private isTripped = false;

  constructor(private readonly options: TileFailureOptions) {}

  get tripped(): boolean {
    return this.isTripped;
  }

  /** Records a failed tile request. Returns true when this failure trips (or has tripped) the tracker. */
  recordFailure(nowMs: number): boolean {
    this.failures.push(nowMs);
    const cutoff = nowMs - this.options.windowMs;
    while (this.failures.length > 0 && this.failures[0] < cutoff) {
      this.failures.shift();
    }
    if (this.failures.length >= this.options.threshold) {
      this.isTripped = true;
    }
    return this.isTripped;
  }

  /** Records a successful tile request. */
  recordSuccess(): void {
    if (!this.isTripped) {
      this.failures.length = 0;
    }
  }
}

export interface SceneryBanner {
  /** Short headline, e.g. "Photorealistic scenery is off". */
  title: string;
  /** One or two plain sentences on what the player is seeing and why. */
  body: string;
  /** Names of the environment variables that are not set. */
  missingKeys: string[];
}

export const GOOGLE_KEY_ENV = 'NEXT_PUBLIC_GOOGLE_MAPS_TILES_KEY';
export const ION_TOKEN_ENV = 'NEXT_PUBLIC_CESIUM_ION_TOKEN';

/** Which scenery credentials the build was given (presence only, never the values). */
export interface KeyPresence {
  google: boolean;
  ion: boolean;
}

/**
 * What the scenery banner should say for the current mode, or null when the best scenery is
 * active and nothing went wrong. Shown persistently in offline mode (brief) and whenever a
 * failover happened.
 */
export function sceneryBanner(mode: WorldMode, keys: KeyPresence, notice: WorldNotice | null): SceneryBanner | null {
  const missingKeys: string[] = [];
  if (!keys.google) {
    missingKeys.push(GOOGLE_KEY_ENV);
  }
  if (!keys.ion) {
    missingKeys.push(ION_TOKEN_ENV);
  }

  if (mode === 'google') {
    return null;
  }

  if (mode === 'ion') {
    if (notice !== null) {
      return { title: 'Photorealistic scenery is unavailable', body: notice.message, missingKeys };
    }
    return {
      title: 'Photorealistic scenery is off',
      body: 'No Google Maps key is configured, so cities and landmarks are not photorealistic. You are flying over Cesium ion terrain, satellite imagery and simple 3D buildings.',
      missingKeys,
    };
  }

  const offlineWorld = 'You are flying over a low-detail offline globe with flat terrain and no buildings.';
  if (notice !== null) {
    return { title: 'Photorealistic scenery is unavailable', body: `${notice.message} ${offlineWorld}`, missingKeys };
  }
  if (missingKeys.length < 2) {
    // Only reachable through the test-only `world=offline` override: a key exists but was not used.
    return { title: 'Photorealistic scenery is off', body: offlineWorld, missingKeys };
  }
  return {
    title: 'Photorealistic scenery is off',
    body: `Neither a Google Maps key nor a Cesium ion token is configured, so real terrain, cities and landmarks cannot be loaded. ${offlineWorld}`,
    missingKeys,
  };
}
