/**
 * Test diagnostics for the buildings layer: with `?e2e=1` the running layer adds
 * `window.__openSkies.buildings` (degrees, like the rest of the hook) and removes it when it
 * ends. Read-only apart from `setExclusions`.
 */
import type { OpenSkiesE2E } from '@/engine/e2eHook';
import type { ExclusionZone } from './exclusions';

export interface BuildingsStats {
  /** Tiles loaded (built and collidable). */
  tiles: number;
  /** Tiles downloading or building. */
  pending: number;
  /** Mesh chunks waiting to be uploaded. */
  queuedChunks: number;
  /** Primitives on screen. */
  primitives: number;
  buildings: number;
  triangles: number;
  vertices: number;
  /** Vertex and index bytes of the loaded tiles. */
  meshBytes: number;
  /** Triangles never exceed max(triangleBudget, pinnedTriangles). */
  triangleBudget: number;
  /** Triangles of the tiles `ensureLoaded` pinned for collision (exempt from the budget for PIN_MS). */
  pinnedTriangles: number;
  /** Ring radius of the current quality tier, metres. */
  radiusM: number;
  downloadedBytes: number;
  /** Tile jobs that failed since start. */
  failed: number;
  /** Tiles built since start. */
  built: number;
  /** Building time per tile (worker), milliseconds. */
  meanBuildMs: number;
  maxBuildMs: number;
  /** Vector tile decode time per tile (worker), milliseconds. */
  meanDecodeMs: number;
  /** True when tiles are built in the worker. */
  worker: boolean;
  /** The tile URL template resolved from the TileJSON. */
  template: string | null;
  /** Exclusion zones in force. */
  zones: number;
}

/** An exclusion zone in degrees: a circle, or a polygon of [lat, lon] points. */
export type E2EExclusionZone = { latDeg: number; lonDeg: number; radiusM: number } | { pointsDeg: [number, number][] };

export interface BuildingsE2E {
  readonly stats: BuildingsStats;
  /** The tallest loaded buildings, highest roof (ellipsoidal metres) first. */
  tallest(count: number): { latDeg: number; lonDeg: number; roofM: number; heightM: number }[];
  /** BuildingsLayer.setExclusions, in degrees. */
  setExclusions(zones: E2EExclusionZone[]): void;
  /** True when nothing is loading or waiting for upload and the ring is complete. */
  readonly idle: boolean;
}

declare module '@/engine/e2eHook' {
  interface OpenSkiesE2E {
    /** Present while the buildings layer runs (open world). */
    buildings?: BuildingsE2E;
  }
}

export interface BuildingsE2ESource {
  stats(): BuildingsStats;
  tallest(count: number): { latRad: number; lonRad: number; roofM: number; heightM: number }[];
  setExclusions(zones: readonly ExclusionZone[]): void;
  idle(): boolean;
}

const DEG = Math.PI / 180;

/** Adds `buildings` to the e2e hook when there is one. @returns the function that removes it. */
export function installBuildingsE2E(source: BuildingsE2ESource): () => void {
  if (typeof window === 'undefined' || window.__openSkies === undefined) {
    return () => {};
  }
  const hook: OpenSkiesE2E = window.__openSkies;
  const api: BuildingsE2E = {
    get stats() {
      return source.stats();
    },
    tallest(count) {
      return source
        .tallest(count)
        .map((entry) => ({ latDeg: entry.latRad / DEG, lonDeg: entry.lonRad / DEG, roofM: entry.roofM, heightM: entry.heightM }));
    },
    setExclusions(zones) {
      source.setExclusions(
        zones.map((zone): ExclusionZone =>
          'radiusM' in zone
            ? { kind: 'circle', latRad: zone.latDeg * DEG, lonRad: zone.lonDeg * DEG, radiusM: zone.radiusM }
            : { kind: 'polygon', vertices: zone.pointsDeg.map(([lat, lon]) => ({ latRad: lat * DEG, lonRad: lon * DEG })) },
        ),
      );
    },
    get idle() {
      return source.idle();
    },
  };
  hook.buildings = api;
  return () => {
    if (hook.buildings === api) {
      delete hook.buildings;
    }
  };
}
