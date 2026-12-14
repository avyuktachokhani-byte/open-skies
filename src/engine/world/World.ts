/**
 * The world layer: scenery (world modes with runtime failover), time of day, graphics quality
 * and ground probing, on top of a viewer the Engine owns.
 *
 * Public surface for the rest of the engine:
 *   world.mode / world.ready / world.collisionTilesets
 *   world.ground    sampleHeight / groundPlane / raycast          (ground.ts)
 *   world.quality   setChoice('auto' | tier), settings, status   (qualityApplier.ts)
 *   world.setTime(date) / world.time / world.setTimeMultiplier(n)
 * Boot status, the active mode and failover notices are published to `worldStore`.
 */
import { JulianDate, type Cesium3DTileset } from 'cesium';
import { E2E_TILESET_URL, type E2EFlags, type WorldKeys } from '@/lib/config';
import { worldStore } from '@/state/worldStore';
import { GroundProbe } from './ground';
import { ModeStartCancelled, httpStatusOf, loadFixtureTileset, startMode, type ActiveMode } from './modeLoaders';
import {
  failoverNotice,
  nextMode,
  selectInitialMode,
  type FailureCause,
  type WorldMode,
  type WorldNotice,
} from './modes';
import { QualityManager, detectDeviceClass } from './qualityApplier';
import type { WorldViewer } from './viewer';

export interface WorldOptions {
  keys: WorldKeys;
  e2e: E2EFlags;
}

/** A mode that has not finished starting after this long is abandoned for the next one. */
const MODE_START_TIMEOUT_MS = 20_000;
/** The loading screen never waits longer than this for the first view's tiles. */
const FIRST_VIEW_TIMEOUT_S = 20;
/** Frames that must render with nothing left to load before the first view counts as loaded. */
const SETTLED_FRAMES = 3;

const PROGRESS_SCENERY = 0.45;

class ModeStartTimeout extends Error {
  constructor() {
    super('World mode start timed out');
    this.name = 'ModeStartTimeout';
  }
}

export class World {
  readonly ground: GroundProbe;
  readonly quality: QualityManager;

  private active: ActiveMode | null = null;
  private fixture: Cesium3DTileset | null = null;
  private tilesetList: Cesium3DTileset[] = [];
  private generation = 0;
  private disposed = false;
  private firstViewLoaded = false;
  private notice: WorldNotice | null = null;

  private globeQueueLength = 0;
  private tilesetPending = new Map<Cesium3DTileset, number>();
  private maxPending = 0;
  private settledFrames = 0;
  private tilesStageSeconds = 0;
  private readonly removeListeners: (() => void)[] = [];

  /** Creates the world layer on a viewer. Nothing is loaded until `start()`. */
  constructor(
    readonly viewer: WorldViewer,
    private readonly options: WorldOptions,
  ) {
    this.ground = new GroundProbe(viewer.scene, () => this.tilesetList);
    this.quality = new QualityManager(
      viewer,
      () => this.tilesetList,
      detectDeviceClass(),
      (status) => worldStore.setState({ quality: status }),
    );
    this.removeListeners.push(
      viewer.scene.globe.tileLoadProgressEvent.addEventListener((queueLength: number) => {
        this.globeQueueLength = queueLength;
      }),
    );
  }

  /**
   * Starts the scenery: picks the initial mode from the available keys, falls back through the
   * remaining modes if it cannot start, and resolves once a mode is running. The Engine keeps
   * rendering while this is pending. Rejects only if even the offline globe cannot start.
   */
  async start(): Promise<void> {
    const { keys, e2e } = this.options;
    worldStore.setState({ keys: { google: keys.googleKey !== null, ion: keys.ionToken !== null } });
    await this.enter(selectInitialMode(keys, e2e.enabled ? e2e.worldOverride : null), null);
    if (e2e.enabled && e2e.tileset) {
      await this.loadFixture();
    }
  }

  /** The world mode currently on screen. */
  get mode(): WorldMode {
    return this.active?.mode ?? 'offline';
  }

  /** True once the first view has finished loading (or the loading grace period has passed). */
  get ready(): boolean {
    return this.firstViewLoaded;
  }

  /** Every collision-enabled tileset in the scene (scenery plus the e2e fixture when loaded). */
  get collisionTilesets(): readonly Cesium3DTileset[] {
    return this.tilesetList;
  }

  /** Current simulated date and time (drives the sun, moon and stars). Returns a copy. */
  get time(): JulianDate {
    return JulianDate.clone(this.viewer.clock.currentTime);
  }

  /** Jumps the world clock to a date and time; lighting follows on the next frame. */
  setTime(time: JulianDate | Date): void {
    const julian = time instanceof Date ? JulianDate.fromDate(time) : time;
    JulianDate.clone(julian, this.viewer.clock.currentTime);
  }

  /** Rate at which the world clock runs relative to real time (1 = real time, 0 = frozen). */
  setTimeMultiplier(multiplier: number): void {
    this.viewer.clock.multiplier = multiplier;
  }

  /**
   * Per-frame housekeeping, called by the Engine before it renders.
   * @param frameDt real seconds since the previous frame.
   * @param busyDt seconds the previous frame callback spent working.
   */
  frame(frameDt: number, busyDt: number): void {
    if (this.disposed) {
      return;
    }
    this.quality.frame(frameDt, busyDt);
    if (!this.firstViewLoaded && this.active !== null) {
      this.trackFirstView(frameDt);
    }
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.generation += 1;
    for (const remove of this.removeListeners.splice(0)) {
      remove();
    }
    this.active?.dispose();
    this.active = null;
    if (this.fixture !== null) {
      this.viewer.scene.primitives.remove(this.fixture);
      this.fixture = null;
    }
    this.tilesetList = [];
    this.tilesetPending.clear();
  }

  private rebuildTilesetList(): void {
    this.tilesetList = [...(this.active?.tilesets ?? []), ...(this.fixture ? [this.fixture] : [])];
    for (const tileset of this.tilesetList) {
      if (!this.tilesetPending.has(tileset)) {
        this.tilesetPending.set(tileset, 0);
        tileset.loadProgress.addEventListener((pendingRequests: number, tilesProcessing: number) => {
          this.tilesetPending.set(tileset, pendingRequests + tilesProcessing);
        });
      }
    }
    for (const tileset of [...this.tilesetPending.keys()]) {
      if (!this.tilesetList.includes(tileset)) {
        this.tilesetPending.delete(tileset);
      }
    }
    this.ground.invalidate();
    this.quality.refresh();
  }

  /** Starts `mode`, walking down the failover chain until one starts. */
  private async enter(mode: WorldMode, notice: WorldNotice | null): Promise<void> {
    let target = mode;
    let pendingNotice = notice;

    for (;;) {
      const generation = (this.generation += 1);
      if (!this.firstViewLoaded) {
        worldStore.setState({ stage: 'scenery', progress: PROGRESS_SCENERY });
      }

      let cause: FailureCause;
      let failure: unknown;
      try {
        const active = await this.startWithTimeout(target, generation);
        if (this.disposed || generation !== this.generation) {
          active.dispose();
          return;
        }
        this.active = active;
        this.notice = pendingNotice;
        this.rebuildTilesetList();
        worldStore.setState({ mode: active.mode, notice: pendingNotice });
        if (!this.firstViewLoaded) {
          worldStore.setState({ stage: 'tiles' });
        }
        return;
      } catch (error) {
        if (this.disposed || error instanceof ModeStartCancelled) {
          return;
        }
        failure = error;
        cause = error instanceof ModeStartTimeout ? { kind: 'timeout' } : { kind: 'root', statusCode: httpStatusOf(error) };
      }

      const fallback = nextMode(target, this.options.keys);
      if (fallback === null) {
        throw failure instanceof Error ? failure : new Error(String(failure));
      }
      console.warn(`World mode "${target}" could not start; falling back to "${fallback}".`, failure);
      pendingNotice = failoverNotice(target, fallback, cause, pendingNotice);
      target = fallback;
    }
  }

  private startWithTimeout(mode: WorldMode, generation: number): Promise<ActiveMode> {
    let timedOut = false;
    const start = startMode(mode, {
      viewer: this.viewer,
      keys: this.options.keys,
      isCancelled: () => this.disposed || timedOut || generation !== this.generation,
      onPersistentFailure: () => this.handlePersistentFailure(generation),
    });
    return new Promise<ActiveMode>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        timedOut = true;
        reject(new ModeStartTimeout());
      }, MODE_START_TIMEOUT_MS);
      start.then(
        (active) => {
          window.clearTimeout(timer);
          if (timedOut) {
            active.dispose();
          } else {
            resolve(active);
          }
        },
        (error: unknown) => {
          window.clearTimeout(timer);
          reject(error);
        },
      );
    });
  }

  /** A running mode's tile requests kept failing: switch to the next mode down and say why. */
  private handlePersistentFailure(generation: number): void {
    if (this.disposed || generation !== this.generation || this.active === null) {
      return;
    }
    const from = this.active.mode;
    const fallback = nextMode(from, this.options.keys);
    if (fallback === null) {
      return;
    }
    console.warn(`World mode "${from}" kept failing to load tiles; falling back to "${fallback}".`);
    this.active.dispose();
    this.active = null;
    this.rebuildTilesetList();
    const notice = failoverNotice(from, fallback, { kind: 'tiles' }, this.notice);
    this.enter(fallback, notice).catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      console.error('No world mode could be started.', error);
      worldStore.setState({ fatalError: `The world could not be loaded (${message}).` });
    });
  }

  private async loadFixture(): Promise<void> {
    const tileset = await loadFixtureTileset(E2E_TILESET_URL);
    if (this.disposed) {
      tileset.destroy();
      return;
    }
    this.viewer.scene.primitives.add(tileset);
    this.fixture = tileset;
    this.rebuildTilesetList();
  }

  private trackFirstView(frameDt: number): void {
    this.tilesStageSeconds += frameDt;

    let pending = this.globeQueueLength;
    let allLoaded = !this.viewer.scene.globe.show || this.viewer.scene.globe.tilesLoaded;
    for (const tileset of this.tilesetList) {
      pending += this.tilesetPending.get(tileset) ?? 0;
      allLoaded = allLoaded && tileset.tilesLoaded;
    }
    this.maxPending = Math.max(this.maxPending, pending);
    this.settledFrames = allLoaded && pending === 0 ? this.settledFrames + 1 : 0;

    if (this.settledFrames >= SETTLED_FRAMES || this.tilesStageSeconds >= FIRST_VIEW_TIMEOUT_S) {
      this.firstViewLoaded = true;
      worldStore.setState({ stage: 'ready', progress: 1 });
      return;
    }

    const fraction = this.maxPending > 0 ? 1 - pending / this.maxPending : 0;
    const progress = PROGRESS_SCENERY + (1 - PROGRESS_SCENERY) * Math.min(Math.max(fraction, 0), 1) * 0.98;
    if (Math.abs(progress - worldStore.getState().progress) >= 0.01) {
      worldStore.setState({ progress });
    }
  }
}
