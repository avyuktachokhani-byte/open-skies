/**
 * World layers: independent pieces of scenery that live on top of the globe (buildings,
 * landmarks, the e2e fixture scene). The World starts them once the world mode is known,
 * calls `frame` on each before every rendered frame, and disposes them when the mode changes
 * or the engine shuts down.
 *
 * HOW TO ADD A LAYER
 *   1. Implement `WorldLayer` in your own directory (e.g. src/engine/world/buildings/).
 *   2. Append ONE factory to `WORLD_LAYERS` at the bottom of this file:
 *        () => new BuildingsLayer(),
 *      A factory, not an instance: every engine start (and every mode change) gets fresh layers.
 *
 * Lifecycle guarantees
 *   - `start(ctx)` is called once per layer instance, after terrain, imagery and the ground
 *     probe exist. It may be async; `frame` is not called until it has settled. The world does
 *     not wait for it: the loading screen ends when the first view of the globe has loaded.
 *   - `ctx.mode` and `ctx.terrain` do not change during the life of a layer instance: when the
 *     world falls back from 'open' to 'offline', all layers are disposed and new instances are
 *     started with the new context. A layer that has nothing to show in a mode simply returns
 *     from `start` (e.g. buildings in 'offline').
 *   - `dispose()` must remove everything the layer added (primitives, collision sources).
 *     Credits added through `ctx.addCredit` are removed for you.
 *   - A layer that throws or rejects is logged once, disposed and left out; the world goes on.
 */
import type { E2EFlags } from '@/lib/config';
import { BuildingsLayer } from './buildings/BuildingsLayer';
import type { GroundProbe } from './ground';
import { LandmarksLayer } from './landmarks/LandmarksLayer';
import type { WorldMode } from './modes';
import type { QualityManager } from './qualityApplier';
import type { TerrainFocus, TerrainStore } from './terrain/TerrainStore';
import type { WorldViewer } from './viewer';

/**
 * Where the player is (radians, ellipsoidal metres; velocity in local north / east / down
 * axes, m/s). Layers load and build around this point, never around the camera.
 */
export type WorldFocus = TerrainFocus;

export interface WorldLayerContext {
  /** The Cesium scene owner (`scene`, `camera`, `clock`, `entities`). */
  readonly viewer: WorldViewer;
  /** Terrain heights for this layer's lifetime (flat ellipsoid in 'offline'). */
  readonly terrain: TerrainStore;
  /** Register collision geometry here: `ctx.ground.addSource(source)`. */
  readonly ground: GroundProbe;
  /** Graphics quality: read `quality.settings`, follow changes with `quality.onChange`. */
  readonly quality: QualityManager;
  /** 'open' = real scenery and network access; 'offline' = no third-party requests may be made. */
  readonly mode: WorldMode;
  /**
   * Test switches. With `e2e.world === 'fixture'` the world is the synthetic test scene: layers
   * must not make third-party requests (use local fixtures or stay empty).
   */
  readonly e2e: E2EFlags;
  /**
   * Shows an attribution in the always-visible credit line for as long as the layer lives.
   * @param html e.g. '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'.
   * @returns a function that removes it early.
   */
  addCredit(html: string): () => void;
}

export interface WorldLayer {
  readonly name: string;
  start(ctx: WorldLayerContext): void | Promise<void>;
  /** Before every rendered frame. @param dtSeconds real seconds since the previous frame. */
  frame(focus: WorldFocus, dtSeconds: number): void;
  dispose(): void;
}

export type WorldLayerFactory = () => WorldLayer;

interface RunningLayer {
  layer: WorldLayer;
  /** True once start() has settled successfully. */
  started: boolean;
  removeCredits: (() => void)[];
}

/** Runs a set of layers for one world mode and isolates their failures from each other. */
export class WorldLayerHost {
  private running: RunningLayer[] = [];
  private disposed = false;

  /**
   * Creates the layers and calls their `start` (synchronously, in order). Resolves when every
   * asynchronous start has settled; never rejects.
   * @param context everything of WorldLayerContext except `addCredit`.
   * @param showCredit puts an attribution on screen and returns the function that removes it;
   *        the host removes whatever a layer left behind when the layer ends.
   */
  async start(
    factories: readonly WorldLayerFactory[],
    context: Omit<WorldLayerContext, 'addCredit'>,
    showCredit: (html: string) => () => void,
  ): Promise<void> {
    const starts: Promise<void>[] = [];
    for (const factory of factories) {
      let layer: WorldLayer;
      try {
        layer = factory();
      } catch (error) {
        console.error('A world layer could not be created and was left out.', error);
        continue;
      }
      const entry: RunningLayer = { layer, started: false, removeCredits: [] };
      this.running.push(entry);
      const ctx: WorldLayerContext = {
        ...context,
        addCredit: (html) => {
          const hide = showCredit(html);
          let shown = true;
          const remove = () => {
            if (shown) {
              shown = false;
              hide();
            }
          };
          entry.removeCredits.push(remove);
          return remove;
        },
      };
      let result: void | Promise<void>;
      try {
        result = layer.start(ctx);
      } catch (error) {
        this.drop(entry, 'could not start', error);
        continue;
      }
      if (result === undefined) {
        entry.started = true;
        continue;
      }
      starts.push(
        result.then(
          () => {
            entry.started = !this.disposed && this.running.includes(entry);
          },
          (error: unknown) => this.drop(entry, 'could not start', error),
        ),
      );
    }
    await Promise.all(starts);
  }

  /** Names of the layers that are running (diagnostics and tests). */
  get layerNames(): string[] {
    return this.running.filter((entry) => entry.started).map((entry) => entry.layer.name);
  }

  frame(focus: WorldFocus, dtSeconds: number): void {
    for (const entry of [...this.running]) {
      if (!entry.started) {
        continue;
      }
      try {
        entry.layer.frame(focus, dtSeconds);
      } catch (error) {
        this.drop(entry, 'failed', error);
      }
    }
  }

  dispose(): void {
    this.disposed = true;
    for (const entry of this.running.splice(0).reverse()) {
      this.release(entry);
    }
  }

  private drop(entry: RunningLayer, what: string, error: unknown): void {
    const index = this.running.indexOf(entry);
    if (index < 0) {
      return;
    }
    this.running.splice(index, 1);
    console.error(`World layer "${entry.layer.name}" ${what} and was switched off.`, error);
    this.release(entry);
  }

  private release(entry: RunningLayer): void {
    entry.started = false;
    try {
      entry.layer.dispose();
    } catch (error) {
      console.error(`World layer "${entry.layer.name}" failed while being disposed.`, error);
    }
    for (const remove of entry.removeCredits.splice(0)) {
      remove();
    }
  }
}

/**
 * THE REGISTRY. Each scenery engineer appends exactly one factory here (see the file header).
 * Order is start order; layers must not depend on each other.
 */
export const WORLD_LAYERS: readonly WorldLayerFactory[] = [
  () => new BuildingsLayer(),
  () => new LandmarksLayer(),
];
