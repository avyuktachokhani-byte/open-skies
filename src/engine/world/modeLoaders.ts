/**
 * Starts and tears down the three world modes on a viewer (brief, Architecture 2).
 * The decisions (which mode, when to fail over, what to tell the player) live in modes.ts;
 * this file only talks to Cesium.
 */
import {
  buildModuleUrl,
  Cesium3DTileset,
  createGooglePhotorealistic3DTileset,
  createOsmBuildingsAsync,
  createWorldImageryAsync,
  createWorldTerrainAsync,
  Credit,
  EllipsoidTerrainProvider,
  ImageryLayer,
  Ion,
  RequestErrorEvent,
  ShadowMode,
  TileMapServiceImageryProvider,
} from 'cesium';
import type { WorldKeys } from '@/lib/config';
import {
  PROVIDER_FAILURE_RULE,
  TILESET_FAILURE_RULE,
  TileFailureTracker,
  type WorldMode,
} from './modes';
import type { WorldViewer } from './viewer';

export interface ModeContext {
  viewer: WorldViewer;
  keys: WorldKeys;
  /** True once the caller has given up on this start (disposed, timed out or superseded). */
  isCancelled: () => boolean;
  /** Called at most once when a running mode's tile requests fail persistently. */
  onPersistentFailure: () => void;
}

export interface ActiveMode {
  mode: WorldMode;
  /** Collision-enabled tilesets this mode added to the scene. */
  tilesets: Cesium3DTileset[];
  /** Removes everything the mode added and restores the bare ellipsoid globe. */
  dispose: () => void;
}

/**
 * Scenery receives shadows (from the aircraft) but does not cast them: rendering whole cities
 * into the shadow map is expensive, and photogrammetry already has its shadows baked in.
 */
const SCENERY_SHADOWS = ShadowMode.RECEIVE_ONLY;

/** Thrown by a loader that noticed `isCancelled()` after an await; it has already cleaned up. */
export class ModeStartCancelled extends Error {
  constructor() {
    super('World mode start was cancelled');
    this.name = 'ModeStartCancelled';
  }
}

/** HTTP status of a failed Cesium request, or null when the request never got a response. */
export function httpStatusOf(error: unknown): number | null {
  if (error instanceof RequestErrorEvent && typeof error.statusCode === 'number' && error.statusCode > 0) {
    return error.statusCode;
  }
  return null;
}

function persistentFailureWatch(rule: typeof TILESET_FAILURE_RULE, onTrip: () => void) {
  const tracker = new TileFailureTracker(rule);
  let reported = false;
  return {
    failure: () => {
      if (tracker.recordFailure(performance.now()) && !reported) {
        reported = true;
        onTrip();
      }
    },
    success: () => tracker.recordSuccess(),
  };
}

function watchTileset(tileset: Cesium3DTileset, onTrip: () => void): () => void {
  const watch = persistentFailureWatch(TILESET_FAILURE_RULE, onTrip);
  const removeFailed = tileset.tileFailed.addEventListener(watch.failure);
  const removeLoaded = tileset.tileLoad.addEventListener(watch.success);
  return () => {
    removeFailed();
    removeLoaded();
  };
}

async function startOffline(ctx: ModeContext): Promise<ActiveMode> {
  const { viewer } = ctx;
  // Natural Earth II ships inside the cesium package (copied to public/cesium), so this mode
  // needs no network beyond our own origin and no key.
  const provider = await TileMapServiceImageryProvider.fromUrl(buildModuleUrl('Assets/Textures/NaturalEarthII'), {
    fileExtension: 'jpg',
    credit: new Credit('Imagery: Natural Earth', false),
  });
  if (ctx.isCancelled()) {
    throw new ModeStartCancelled();
  }

  viewer.terrainProvider = new EllipsoidTerrainProvider();
  viewer.scene.globe.show = true;
  const layer = new ImageryLayer(provider);
  viewer.imageryLayers.add(layer);

  return {
    mode: 'offline',
    tilesets: [],
    dispose: () => {
      viewer.imageryLayers.remove(layer, true);
    },
  };
}

type OsmBuildingsOptions = NonNullable<Parameters<typeof createOsmBuildingsAsync>[0]> &
  Cesium3DTileset.ConstructorOptions;

async function startIon(ctx: ModeContext): Promise<ActiveMode> {
  const { viewer, keys } = ctx;
  if (keys.ionToken === null) {
    throw new Error('Cesium ion token is not configured');
  }
  Ion.defaultAccessToken = keys.ionToken;

  const [terrain, imagery] = await Promise.all([
    createWorldTerrainAsync({ requestWaterMask: true, requestVertexNormals: true }),
    createWorldImageryAsync(),
  ]);
  if (ctx.isCancelled()) {
    throw new ModeStartCancelled();
  }

  // createOsmBuildingsAsync forwards every option to Cesium3DTileset; its declared type just omits them.
  const buildingsOptions: OsmBuildingsOptions = {
    enableCollision: true,
    showOutline: false,
    shadows: SCENERY_SHADOWS,
  };
  let buildings: Cesium3DTileset | null = null;
  try {
    buildings = await createOsmBuildingsAsync(buildingsOptions);
  } catch (error) {
    // Terrain and imagery work, so the mode is usable; an ion token scoped to specific assets
    // can legitimately lack the buildings asset. Fly without buildings rather than fail over.
    console.warn('Cesium OSM Buildings could not be loaded; continuing without 3D buildings.', error);
  }
  if (ctx.isCancelled()) {
    buildings?.destroy();
    throw new ModeStartCancelled();
  }

  const scene = viewer.scene;
  viewer.terrainProvider = terrain;
  scene.globe.show = true;
  const layer = new ImageryLayer(imagery);
  viewer.imageryLayers.add(layer);

  const providerWatch = persistentFailureWatch(PROVIDER_FAILURE_RULE, ctx.onPersistentFailure);
  const removeTerrainError = terrain.errorEvent.addEventListener(providerWatch.failure);
  const removeImageryError = imagery.errorEvent.addEventListener(providerWatch.failure);

  let unwatchBuildings: (() => void) | null = null;
  if (buildings !== null) {
    scene.primitives.add(buildings);
    unwatchBuildings = watchTileset(buildings, ctx.onPersistentFailure);
  }

  return {
    mode: 'ion',
    tilesets: buildings === null ? [] : [buildings],
    dispose: () => {
      removeTerrainError();
      removeImageryError();
      unwatchBuildings?.();
      if (buildings !== null) {
        scene.primitives.remove(buildings);
      }
      viewer.imageryLayers.remove(layer, true);
      viewer.terrainProvider = new EllipsoidTerrainProvider();
    },
  };
}

async function startGoogle(ctx: ModeContext): Promise<ActiveMode> {
  const { viewer, keys } = ctx;
  if (keys.googleKey === null) {
    throw new Error('Google Maps key is not configured');
  }

  const tileset = await createGooglePhotorealistic3DTileset(
    { key: keys.googleKey, onlyUsingWithGoogleGeocoder: true },
    {
      enableCollision: true,
      shadows: SCENERY_SHADOWS,
      // Google's terms require the per-tile data attribution on screen, not only in the pop-up.
      showCreditsOnScreen: true,
    },
  );
  if (ctx.isCancelled()) {
    tileset.destroy();
    throw new ModeStartCancelled();
  }

  const scene = viewer.scene;
  scene.primitives.add(tileset);
  // The photorealistic tiles are the whole surface; the ellipsoid globe would poke through them.
  scene.globe.show = false;
  const unwatch = watchTileset(tileset, ctx.onPersistentFailure);

  return {
    mode: 'google',
    tilesets: [tileset],
    dispose: () => {
      unwatch();
      scene.primitives.remove(tileset);
      scene.globe.show = true;
    },
  };
}

/**
 * Starts a world mode. Rejects when the mode cannot start (bad key, quota, network); the
 * rejection value is the Cesium error (see `httpStatusOf`) or `ModeStartCancelled`.
 */
export function startMode(mode: WorldMode, ctx: ModeContext): Promise<ActiveMode> {
  if (mode === 'google') {
    return startGoogle(ctx);
  }
  if (mode === 'ion') {
    return startIon(ctx);
  }
  return startOffline(ctx);
}

/** Loads the generated end-to-end collision fixture (see scripts/build-e2e-tileset.ts). */
export async function loadFixtureTileset(url: string): Promise<Cesium3DTileset> {
  return Cesium3DTileset.fromUrl(url, { enableCollision: true });
}
