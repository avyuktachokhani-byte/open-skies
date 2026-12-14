/**
 * World-mode selection, failover decisions and the words shown to the player
 * (brief, Architecture 2). Pure: no Cesium and no DOM, so every rule here is unit-tested in Node.
 *
 *   open     the world we assemble from keyless open data: real terrain, satellite imagery,
 *            buildings and landmarks
 *   offline  fallback when the open-data servers cannot be reached: ellipsoid globe with the
 *            Natural Earth II imagery bundled in the cesium package (and our landmark models)
 *
 * Failover only ever goes open -> offline (terrain host unreachable or persistently failing).
 * Losing only the satellite imagery keeps the world open on the bundled base imagery.
 */
import type { WorldModeName, WorldVariant } from '@/lib/config';

export type WorldMode = WorldModeName;

/**
 * What to start: the open world unless a test asked for something else.
 * `override` comes from `?e2e=1&world=open|offline|fixture`.
 */
export function selectInitialVariant(override: WorldVariant | null = null): WorldVariant {
  return override ?? 'open';
}

export type FailureCause =
  /** The first request to the terrain server failed. */
  | { kind: 'unreachable'; statusCode: number | null }
  /** The terrain server did not answer the first request in time. */
  | { kind: 'timeout' }
  /** The world was running and tile requests then failed persistently. */
  | { kind: 'tiles' };

export interface WorldNotice {
  /** What was lost: all real scenery (the world is now offline) or only the satellite imagery. */
  kind: 'offline' | 'imagery';
  cause: FailureCause;
  /** Plain-language explanation for the player. */
  message: string;
}

function describeCause(subject: string, cause: FailureCause): string {
  if (cause.kind === 'tiles') {
    return `Downloads from the ${subject} server kept failing.`;
  }
  if (cause.kind === 'timeout') {
    return `The ${subject} server did not respond in time.`;
  }
  const status = cause.statusCode;
  if (status === 429) {
    return `The ${subject} server is limiting requests right now.`;
  }
  if (status !== null && status >= 500) {
    return `The ${subject} server reported an error (${status}).`;
  }
  if (status !== null && status >= 400) {
    return `The ${subject} server refused the request (${status}).`;
  }
  return `The ${subject} server could not be reached. Check your internet connection.`;
}

/** The notice for a switch from the open world to the offline globe. */
export function offlineNotice(cause: FailureCause): WorldNotice {
  return { kind: 'offline', cause, message: describeCause('terrain', cause) };
}

/** The notice for losing the satellite imagery while the rest of the open world keeps working. */
export function imageryNotice(cause: FailureCause): WorldNotice {
  return { kind: 'imagery', cause, message: describeCause('satellite imagery', cause) };
}

export interface TileFailureOptions {
  /** Failures (with no success in between) that trip the tracker. */
  threshold: number;
  /** The failures must all fall within this many milliseconds. */
  windowMs: number;
}

/**
 * Terrain: the store reports a failure only after its own retries (3 attempts per tile) and
 * reports every success, so a short run of failures already means the server is gone.
 */
export const TERRAIN_FAILURE_RULE: TileFailureOptions = { threshold: 8, windowMs: 30_000 };
/** Imagery: Cesium reports every failed tile once, without retrying, and never a success. */
export const IMAGERY_FAILURE_RULE: TileFailureOptions = { threshold: 24, windowMs: 30_000 };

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
  /** Short headline, e.g. "Real scenery is unavailable". */
  title: string;
  /** One or two plain sentences on what the player is seeing and why. */
  body: string;
  /** Label for the collapsed chip that brings the banner back. */
  chip: string;
  /** True when trying again could help (something failed), false when offline was asked for. */
  canRetry: boolean;
}

const OFFLINE_WORLD = 'You are flying over a low-detail globe with flat terrain and no buildings.';

/**
 * What the scenery banner should say, or null when the open world is running with nothing
 * missing. It is shown whenever the world is offline and whenever something was lost.
 */
export function sceneryBanner(mode: WorldMode, notice: WorldNotice | null): SceneryBanner | null {
  if (mode === 'offline') {
    if (notice === null) {
      // Only reachable through the test switch `?e2e=1&world=offline`.
      return { title: 'Offline scenery', body: OFFLINE_WORLD, chip: 'Scenery: offline globe', canRetry: false };
    }
    return {
      title: 'Real scenery is unavailable',
      body: `${notice.message} ${OFFLINE_WORLD}`,
      chip: 'Scenery: offline globe',
      canRetry: true,
    };
  }
  if (notice !== null && notice.kind === 'imagery') {
    return {
      title: 'Satellite imagery is unavailable',
      body: `${notice.message} The ground is shown with a low-detail colour map; terrain and everything else work normally.`,
      chip: 'Scenery: no satellite imagery',
      canRetry: true,
    };
  }
  return null;
}
