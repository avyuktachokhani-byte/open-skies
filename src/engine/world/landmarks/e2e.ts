/**
 * Test diagnostics for the landmarks layer: with `?e2e=1` the running layer adds
 * `window.__openSkies.landmarks` (degrees, like the rest of the hook) and removes it when it
 * ends. `inject` adds a test-only model (e.g. a copy of a real one, re-anchored in the fixture
 * world); it lives until `remove` or the end of the layer and is never part of the manifest.
 */
import type { OpenSkiesE2E } from '@/engine/e2eHook';
import type { LandmarkRuntimeStatus, NearestLandmark } from './status';
import type { LandmarkModelEntry } from './types';

export interface LandmarkE2EStatus extends LandmarkRuntimeStatus {
  anchor: { latDeg: number; lonDeg: number };
  headingDeg: number;
  /** Ellipsoidal height of the model origin, metres; null while placing. */
  originHeightM: number | null;
  /** Vertical offset of each separately placed part, metres. */
  partOffsets: Record<string, number>;
  /** The main ground samples, degrees: the terrain there decides `groundM`. */
  samples: { latDeg: number; lonDeg: number }[];
  /** Zoom level of the terrain the placement was measured on (0 for the flat offline/fixture ground). */
  terrainLevel: number | null;
  /** True for a model added with `inject`. */
  injected: boolean;
}

export interface LandmarksE2E {
  /** Landmark models within range, nearest first. */
  readonly status: LandmarkE2EStatus[];
  readonly nearest: NearestLandmark | null;
  /**
   * Adds a test-only model (any id; the GLB at `entry.url`).
   * @throws when the entry's collision shapes are invalid.
   */
  inject(entry: LandmarkModelEntry): void;
  /** Removes an injected model. */
  remove(id: string): void;
}

declare module '@/engine/e2eHook' {
  interface OpenSkiesE2E {
    /** Present while the landmarks layer runs. */
    landmarks?: LandmarksE2E;
  }
}

export interface LandmarksE2ESource {
  status(): LandmarkE2EStatus[];
  nearest(): NearestLandmark | null;
  inject(entry: LandmarkModelEntry): void;
  remove(id: string): void;
}

/** Adds `landmarks` to the e2e hook when there is one. @returns the function that removes it. */
export function installLandmarksE2E(source: LandmarksE2ESource): () => void {
  if (typeof window === 'undefined' || window.__openSkies === undefined) {
    return () => {};
  }
  const hook: OpenSkiesE2E = window.__openSkies;
  const api: LandmarksE2E = {
    get status() {
      return source.status();
    },
    get nearest() {
      return source.nearest();
    },
    inject(entry) {
      source.inject(entry);
    },
    remove(id) {
      source.remove(id);
    },
  };
  hook.landmarks = api;
  return () => {
    if (hook.landmarks === api) {
      delete hook.landmarks;
    }
  };
}
