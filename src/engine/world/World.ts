/**
 * The world: terrain, imagery, collision, scenery layers, time of day and graphics quality, on
 * top of a viewer the Engine owns. Everything is assembled from keyless open data
 * (src/data/attributions.ts); nothing here talks to Google or Cesium ion.
 *
 * Public surface for the rest of the engine:
 *   world.mode       'open' | 'offline'                        (modes.ts)
 *   world.ready      first view loaded
 *   world.terrain    TerrainStore: heightAt / ensureLoaded      (terrain/TerrainStore.ts)
 *   world.ground     GroundProbe: sampleHeight / groundPlane / raycast / ensureLoaded / addSource
 *   world.setFocus   where the player is; terrain and layers load around it (default: the camera)
 *   world.quality    setChoice('auto' | tier), settings, onChange
 *   world.setTime(date) / world.time / world.setTimeMultiplier(n)
 *   world.retryScenery()   try the open world again after a failover
 * Boot status, the active mode and failover notices are published to `worldStore`.
 *
 * `world.terrain` is replaced when the mode changes (open <-> offline); hold `world`, or use
 * `world.ground`, which always reads the current store.
 */
import {
  Credit,
  EllipsoidTerrainProvider,
  JulianDate,
  type ImageryLayer,
} from 'cesium';
import { ATTRIBUTIONS, creditHtml, escapeHtml } from '@/data/attributions';
import type { E2EFlags, WorldVariant } from '@/lib/config';
import { worldStore } from '@/state/worldStore';
import { TerrainCollisionSource } from './collision';
import { createFixtureTerrainSource } from './fixture';
import { GroundProbe } from './ground';
import { createBaseImageryLayer, createSatelliteImageryLayer } from './imagery';
import { WORLD_LAYERS, WorldLayerHost, type WorldFocus, type WorldLayerFactory } from './layers';
import {
  IMAGERY_FAILURE_RULE,
  TERRAIN_FAILURE_RULE,
  TileFailureTracker,
  imageryNotice,
  offlineNotice,
  selectInitialVariant,
  type FailureCause,
  type WorldMode,
  type WorldNotice,
} from './modes';
import type { QualitySettings } from './quality';
import { QualityManager, detectDeviceClass } from './qualityApplier';
import { TerrainStore } from './terrain/TerrainStore';
import { createStoreTerrainProvider } from './terrain/cesiumTerrain';
import { createTerrainWorker } from './terrain/createWorker';
import { FlatTerrainSource, TerrariumTerrainSource } from './terrain/sources';
import { TerrainTileError } from './terrain/terrariumLoader';
import { updateAtmosphere, type WorldViewer } from './viewer';

export interface WorldOptions {
  e2e: E2EFlags;
}

/** The terrain server must answer the first request within this time, or the world starts offline. */
const TERRAIN_PROBE_TIMEOUT_MS = 12_000;
/** The loading screen never waits longer than this for the first view's tiles. */
const FIRST_VIEW_TIMEOUT_S = 20;
/** Frames that must render with nothing left to load before the first view counts as loaded. */
const SETTLED_FRAMES = 3;

const PROGRESS_SCENERY = 0.45;

/** Everything one world mode put into the scene. */
interface Scenery {
  variant: WorldVariant;
  mode: WorldMode;
  store: TerrainStore;
  layers: WorldLayerHost;
  /** Undo functions, run in reverse order. */
  cleanup: (() => void)[];
}

class ProbeTimeout extends Error {}

export class World {
  readonly ground: GroundProbe;
  readonly quality: QualityManager;

  private store: TerrainStore = new TerrainStore({ source: new FlatTerrainSource() });
  private scenery: Scenery | null = null;
  private baseLayer: ImageryLayer | null = null;
  private satelliteLayer: ImageryLayer | null = null;
  private satelliteLevel = 0;
  private explicitFocus: WorldFocus | null = null;
  private readonly cameraFocus: WorldFocus = { latRad: 0, lonRad: 0, heightM: 0 };

  private generation = 0;
  private disposed = false;
  private firstViewLoaded = false;
  private notice: WorldNotice | null = null;

  private globeQueueLength = 0;
  private maxPending = 0;
  private settledFrames = 0;
  private tilesStageSeconds = 0;
  private readonly removeListeners: (() => void)[] = [];

  /** Creates the world on a viewer. Nothing is loaded until `start()`. */
  constructor(
    readonly viewer: WorldViewer,
    private readonly options: WorldOptions,
  ) {
    this.ground = new GroundProbe(new TerrainCollisionSource(() => this.store));
    this.quality = new QualityManager(viewer, detectDeviceClass(), (status) =>
      worldStore.setState({ quality: status }),
    );
    this.removeListeners.push(
      viewer.scene.globe.tileLoadProgressEvent.addEventListener((queueLength: number) => {
        this.globeQueueLength = queueLength;
      }),
      this.quality.onChange((settings) => this.applyQuality(settings)),
    );
  }

  /**
   * Starts the scenery: the open world, or the offline globe when the terrain server cannot be
   * reached. Resolves once a mode is running; the Engine keeps rendering while this is
   * pending. Rejects only if even the offline globe cannot start.
   */
  async start(): Promise<void> {
    const { e2e } = this.options;
    await this.enter(selectInitialVariant(e2e.enabled ? e2e.world : null));
  }

  /** The world mode currently on screen. */
  get mode(): WorldMode {
    return this.scenery?.mode ?? 'offline';
  }

  /** True once the first view has finished loading (or the loading grace period has passed). */
  get ready(): boolean {
    return this.firstViewLoaded;
  }

  /** Terrain heights of the current mode. Replaced when the mode changes. */
  get terrain(): TerrainStore {
    return this.store;
  }

  /** Names of the scenery layers that are running. */
  get layerNames(): string[] {
    return this.scenery?.layers.layerNames ?? [];
  }

  /**
   * Tells the world where the player is, so terrain, buildings and landmarks load around the
   * aircraft and ahead of it instead of around the camera. Call it every frame (or whenever the
   * state changes) from whatever owns the aircraft, before `world.frame`. The object is read on
   * each frame, so it may be mutated in place. Pass null to go back to following the camera.
   */
  setFocus(focus: WorldFocus | null): void {
    this.explicitFocus = focus;
  }

  /** The focus in effect: the one given to `setFocus`, else the camera position. */
  get focus(): WorldFocus {
    if (this.explicitFocus !== null) {
      return this.explicitFocus;
    }
    const cartographic = this.viewer.camera.positionCartographic;
    this.cameraFocus.latRad = cartographic.latitude;
    this.cameraFocus.lonRad = cartographic.longitude;
    this.cameraFocus.heightM = cartographic.height;
    return this.cameraFocus;
  }

  /**
   * Tries to bring back what a failover took away: the open world when the world is offline,
   * the satellite imagery when only that was lost. Does nothing when nothing is missing.
   */
  async retryScenery(): Promise<void> {
    if (this.disposed || this.notice === null || this.scenery === null) {
      return;
    }
    if (this.notice.kind === 'imagery' && this.scenery.mode === 'open') {
      this.setNotice(null);
      this.addSatellite(this.scenery);
      return;
    }
    await this.enter('open');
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
    updateAtmosphere(this.viewer);
    const focus = this.focus;
    this.store.setFocus(focus);
    this.store.update();
    if (this.scenery !== null) {
      this.scenery.layers.frame(focus, frameDt);
      if (!this.firstViewLoaded) {
        this.trackFirstView(frameDt);
      }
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
    this.leave();
    this.store.dispose();
    if (this.baseLayer !== null && !this.viewer.isDestroyed()) {
      this.viewer.imageryLayers.remove(this.baseLayer, true);
    }
    this.baseLayer = null;
  }

  // ---------------------------------------------------------------------------------------
  // Modes
  // ---------------------------------------------------------------------------------------

  /** Replaces the scenery with `variant`; if the open world cannot start, with the offline globe. */
  private async enter(variant: WorldVariant, reason: WorldNotice | null = null): Promise<void> {
    const generation = (this.generation += 1);
    const stale = () => this.disposed || generation !== this.generation;
    if (!this.firstViewLoaded) {
      worldStore.setState({ stage: 'scenery', progress: PROGRESS_SCENERY });
    }

    if (this.baseLayer === null) {
      const base = await createBaseImageryLayer();
      if (stale()) {
        return;
      }
      this.baseLayer = base;
      this.viewer.imageryLayers.add(base, 0);
    }

    let notice = reason;
    let target = variant;
    let store: TerrainStore | null = null;

    if (target === 'open') {
      const candidate = this.createOpenStore(generation);
      const failure = await this.probe(candidate);
      if (stale()) {
        candidate.dispose();
        return;
      }
      if (failure === null) {
        store = candidate;
      } else {
        candidate.dispose();
        console.warn(`The open world could not start (${failure.kind}); showing the offline globe.`);
        notice = offlineNotice(failure);
        target = 'offline';
      }
    } else if (target === 'fixture') {
      store = this.createStore(new TerrainStore({ source: createFixtureTerrainSource(), ...this.storeTuning() }));
    }
    store ??= new TerrainStore({ source: new FlatTerrainSource() });

    this.leave();
    this.store.dispose();
    this.store = store;

    const mode: WorldMode = target === 'offline' ? 'offline' : 'open';
    const scenery: Scenery = { variant: target, mode, store, layers: new WorldLayerHost(), cleanup: [] };
    this.scenery = scenery;
    this.install(scenery);
    this.setNotice(notice);
    worldStore.setState({ mode });
    if (!this.firstViewLoaded) {
      worldStore.setState({ stage: 'tiles' });
    }

    const factories: WorldLayerFactory[] = [...WORLD_LAYERS];
    if (target === 'fixture') {
      // Loaded on demand: the fixture scene is never part of a normal session.
      const { FixtureLayer } = await import('./fixtureLayer');
      if (stale()) {
        return;
      }
      factories.unshift(() => new FixtureLayer());
    }
    // Not awaited: a layer that needs the network to start must not hold up the world.
    void scenery.layers.start(
      factories,
      {
        viewer: this.viewer,
        terrain: store,
        ground: this.ground,
        quality: this.quality,
        mode,
        e2e: this.options.e2e,
      },
      (html) => this.showCredit(new Credit(html, true)),
    );
  }

  /** Puts a mode's terrain, imagery and credits into the scene. */
  private install(scenery: Scenery): void {
    const { viewer } = this;

    if (scenery.mode === 'offline') {
      viewer.terrainProvider = new EllipsoidTerrainProvider();
      return;
    }

    const fixture = scenery.variant === 'fixture';
    const terrainCredit = fixture ? undefined : new Credit(creditHtml(ATTRIBUTIONS.terrain), ATTRIBUTIONS.terrain.onScreen);
    viewer.terrainProvider = createStoreTerrainProvider(scenery.store, terrainCredit);
    scenery.cleanup.push(() => {
      if (!viewer.isDestroyed()) {
        viewer.terrainProvider = new EllipsoidTerrainProvider();
      }
    });
    if (fixture) {
      return;
    }

    // The notices of the terrain's upstream datasets, listed under "Data attribution".
    for (const text of ATTRIBUTIONS.terrain.sources ?? []) {
      scenery.cleanup.push(this.showCredit(new Credit(escapeHtml(text), false)));
    }
    this.addSatellite(scenery);
    scenery.cleanup.push(() => this.removeSatellite());
  }

  /** Adds a credit to the attribution display. @returns the function that removes it again. */
  private showCredit(credit: Credit): () => void {
    const { viewer } = this;
    viewer.creditDisplay.addStaticCredit(credit);
    return () => {
      if (!viewer.isDestroyed()) {
        viewer.creditDisplay.removeStaticCredit(credit);
      }
    };
  }

  /** Tears down the current scenery (layers first: they may hold on to terrain and imagery). */
  private leave(): void {
    const scenery = this.scenery;
    if (scenery === null) {
      return;
    }
    this.scenery = null;
    scenery.layers.dispose();
    for (const undo of scenery.cleanup.splice(0).reverse()) {
      undo();
    }
  }

  private setNotice(notice: WorldNotice | null): void {
    this.notice = notice;
    worldStore.setState({ notice });
  }

  // ---------------------------------------------------------------------------------------
  // Terrain
  // ---------------------------------------------------------------------------------------

  private storeTuning(): { maxTiles: number; prefetchRadiusM: number } {
    const settings = this.quality.settings;
    return { maxTiles: settings.terrainCacheTiles, prefetchRadiusM: settings.prefetchRadiusM };
  }

  private createStore(store: TerrainStore): TerrainStore {
    // Level 0 is what the two root tiles of the rendered globe are made from: keep it for good.
    store.pinTile(0, 0, 0);
    return store;
  }

  /** The real terrain, with persistent tile failures leading to the offline globe. */
  private createOpenStore(generation: number): TerrainStore {
    const tracker = new TileFailureTracker(TERRAIN_FAILURE_RULE);
    let reported = false;
    return this.createStore(
      new TerrainStore({
        source: new TerrariumTerrainSource({ createWorker: createTerrainWorker }),
        ...this.storeTuning(),
        onRequestSettled: (ok) => {
          if (ok) {
            tracker.recordSuccess();
          } else if (tracker.recordFailure(performance.now()) && !reported) {
            reported = true;
            this.failOver(generation);
          }
        },
      }),
    );
  }

  /**
   * Loads the level-0 tile: proof that the terrain server answers, and the data every coarse
   * view is drawn from. @returns null on success, else why the open world cannot start.
   */
  private async probe(store: TerrainStore): Promise<FailureCause | null> {
    let timer = 0;
    const timeout = new Promise<never>((_, reject) => {
      timer = window.setTimeout(() => reject(new ProbeTimeout()), TERRAIN_PROBE_TIMEOUT_MS);
    });
    try {
      await Promise.race([store.requestTile(0, 0, 0, 'collision'), timeout]);
      return null;
    } catch (error) {
      if (error instanceof ProbeTimeout) {
        return { kind: 'timeout' };
      }
      return { kind: 'unreachable', statusCode: error instanceof TerrainTileError ? error.status : null };
    } finally {
      window.clearTimeout(timer);
    }
  }

  /** The running open world's terrain requests keep failing: switch to the offline globe and say why. */
  private failOver(generation: number): void {
    if (this.disposed || generation !== this.generation || this.scenery?.mode !== 'open') {
      return;
    }
    console.warn('Terrain downloads keep failing; showing the offline globe.');
    this.enter('offline', offlineNotice({ kind: 'tiles' })).catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      console.error('The offline globe could not be started.', error);
      worldStore.setState({ fatalError: `The world could not be loaded (${message}).` });
    });
  }

  // ---------------------------------------------------------------------------------------
  // Imagery
  // ---------------------------------------------------------------------------------------

  private addSatellite(scenery: Scenery): void {
    this.removeSatellite();
    const tracker = new TileFailureTracker(IMAGERY_FAILURE_RULE);
    let lastStatus: number | null = null;
    const layer = createSatelliteImageryLayer(this.quality.settings.imageryMaxLevel, {
      onSuccess: () => tracker.recordSuccess(),
      onFailure: (statusCode) => {
        lastStatus = statusCode ?? lastStatus;
        if (this.satelliteLayer !== layer || this.scenery !== scenery || tracker.tripped) {
          return;
        }
        if (tracker.recordFailure(performance.now())) {
          // Stop asking a server that keeps failing; terrain and everything else carry on.
          console.warn('Satellite imagery downloads keep failing; showing the built-in colour map.');
          this.removeSatellite();
          const cause: FailureCause =
            lastStatus === null ? { kind: 'tiles' } : { kind: 'unreachable', statusCode: lastStatus };
          this.setNotice(imageryNotice(cause));
        }
      },
    });
    this.satelliteLayer = layer;
    this.satelliteLevel = this.quality.settings.imageryMaxLevel;
    this.viewer.imageryLayers.add(layer, 1);
  }

  private removeSatellite(): void {
    if (this.satelliteLayer !== null && !this.viewer.isDestroyed()) {
      this.viewer.imageryLayers.remove(this.satelliteLayer, true);
    }
    this.satelliteLayer = null;
  }

  // ---------------------------------------------------------------------------------------
  // Quality, loading progress
  // ---------------------------------------------------------------------------------------

  private applyQuality(settings: QualitySettings): void {
    this.store.setMaxTiles(settings.terrainCacheTiles);
    this.store.setPrefetch(settings.prefetchRadiusM);
    if (this.satelliteLayer !== null && this.scenery !== null && settings.imageryMaxLevel !== this.satelliteLevel) {
      this.addSatellite(this.scenery);
    }
  }

  private trackFirstView(frameDt: number): void {
    this.tilesStageSeconds += frameDt;

    const pending = this.globeQueueLength;
    const allLoaded = this.viewer.scene.globe.tilesLoaded;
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
