/**
 * End-to-end test hook (brief, Architecture 7). When the page URL has `?e2e=1` the Engine
 * exposes `window.__openSkies`: read-only state plus a few deterministic helpers. Nothing else
 * about the app changes. All angles here are DEGREES and heights are ellipsoidal metres, because
 * tests are written against published coordinates.
 *
 * Extending it: add a member to `OpenSkiesE2E` and define it in `installE2EHook`, or, from
 * another module, augment the interface and assign onto `engine.e2e` (the object is mutable).
 */
import { Cartesian3, Cartographic, Math as CesiumMath } from 'cesium';
import { ecefToGeodetic, geodeticToEcef, type Geodetic } from '@/lib/geo/ecef';
import { ecefToEnuMatrix } from '@/lib/geo/frames';
import type { Mat3 } from '@/lib/geo/wgs84';
import type { Vec3 } from '@/sim/types';
import { worldStore } from '@/state/worldStore';
import type { Engine, EngineSubsystem } from './Engine';
import type { WorldMode } from './world/modes';
import { TerrariumTerrainSource, terrariumTileUrl } from './world/terrain/sources';
import { loadTerrariumTile } from './world/terrain/terrariumLoader';

export interface E2ECameraView {
  latDeg: number;
  lonDeg: number;
  /** Ellipsoidal height, metres. */
  heightM: number;
  /** True heading, degrees clockwise from north. */
  headingDeg: number;
  /** Degrees above the horizon (negative looks down). */
  pitchDeg: number;
}

export interface E2EGroundPlane {
  /** Ellipsoidal surface height at the point, metres. */
  heightM: number;
  /** Metres of height gained per metre travelled north / east. */
  slopeNorth: number;
  slopeEast: number;
}

export interface E2ERayHit {
  /** Metres from the ray origin. */
  distanceM: number;
  /** Name of the collision source that was hit ('terrain', 'fixture', ...). */
  source: string;
  latDeg: number;
  lonDeg: number;
  /** Ellipsoidal height of the hit point, metres. */
  heightM: number;
}

export interface E2ETerrainStats {
  /** Tiles in the terrain cache and the bytes of height data they hold. */
  tiles: number;
  bytes: number;
  pending: number;
  loaded: number;
  failed: number;
  evicted: number;
  /** Mean decode + correction time per tile where it ran (the worker when there is one), ms. */
  meanDecodeMs: number;
  downloadedBytes: number;
  /** True when tiles are fetched and decoded in a Web Worker. */
  worker: boolean;
}

export interface OpenSkiesE2E {
  /** True once the engine is rendering and the first view has finished loading. */
  readonly ready: boolean;
  readonly worldMode: WorldMode | null;
  /** Plain-language failover message on screen, or null. */
  readonly worldNotice: string | null;
  /** Names of the scenery layers that are running. */
  readonly layers: string[];
  /** Frames rendered so far. */
  readonly frameCount: number;
  /** Simulated seconds so far (fixed steps * 1/120). */
  readonly simTime: number;
  readonly ground: {
    /**
     * Highest surface at the point that is not above `maxHeightM` (terrain is always included),
     * ellipsoidal metres; null when the terrain there is not loaded.
     */
    sampleHeight(latDeg: number, lonDeg: number, maxHeightM?: number): number | null;
    /** Distance in metres from `fromHeightM` above the point straight down to the first surface; null when nothing is hit. */
    raycastDown(latDeg: number, lonDeg: number, fromHeightM: number): number | null;
    /**
     * Casts a ray from a geodetic point along a heading (degrees clockwise from north) and a
     * pitch (degrees above the horizon); null when nothing is hit within `maxDistM`.
     */
    raycast(
      latDeg: number,
      lonDeg: number,
      heightM: number,
      headingDeg: number,
      pitchDeg: number,
      maxDistM: number,
    ): E2ERayHit | null;
    /** The ground plane physics would be given at the point (see GroundProbe.groundPlane); null when unknown. */
    plane(latDeg: number, lonDeg: number, radiusM: number, maxHeightM?: number): E2EGroundPlane | null;
    /** Loads collision data within `radiusM` of the point; resolves true when all of it is loaded. */
    ensureLoaded(latDeg: number, lonDeg: number, radiusM: number): Promise<boolean>;
    /** Names of the registered collision sources, terrain first. */
    readonly sources: string[];
  };
  readonly terrain: {
    /** TerrainStore.heightAt: ellipsoidal metres, null when not loaded to collision detail. */
    heightAt(latDeg: number, lonDeg: number): number | null;
    /** Zoom level of the finest loaded tile at the point, null when none. */
    levelAt(latDeg: number, lonDeg: number): number | null;
    /** Height of the terrain mesh Cesium is drawing at the point, null when no tile is rendered there. */
    renderedHeight(latDeg: number, lonDeg: number): number | null;
    /** Downloads and decodes one terrain tile on the main thread; resolves with the decode time in ms. */
    decodeOnMainThread(z: number, x: number, y: number): Promise<number>;
    readonly stats: E2ETerrainStats;
  };
  /** Sets where the world loads around (see World.setFocus); null follows the camera again. */
  setFocus(focus: { latDeg: number; lonDeg: number; heightM: number } | null): void;
  /** Asks the world to try real scenery again after a failover. */
  retryScenery(): Promise<void>;
  readonly camera: {
    /** Holds the camera at a fixed view (overriding every other camera system) until `unpin()`. */
    pin(view: E2ECameraView): void;
    unpin(): void;
  };
  /** Sets the world clock (sun, moon, stars) to an ISO 8601 instant, e.g. "2026-06-21T16:00:00Z". */
  setTime(iso: string): void;
  /** Uncaught errors, unhandled rejections and engine failures seen since the hook was installed. */
  readonly errors: string[];
}

declare global {
  interface Window {
    __openSkies?: OpenSkiesE2E;
  }
}

const toRadians = CesiumMath.toRadians;
const toDegrees = CesiumMath.toDegrees;

function castRay(
  engine: Engine,
  latDeg: number,
  lonDeg: number,
  heightM: number,
  headingDeg: number,
  pitchDeg: number,
  maxDistM: number,
): E2ERayHit | null {
  const lat = toRadians(latDeg);
  const lon = toRadians(lonDeg);
  const origin = geodeticToEcef(lat, lon, heightM, [0, 0, 0]);
  // Rows of the matrix are the local east, north and up axes in ECEF.
  const enu: Mat3 = ecefToEnuMatrix(lat, lon, [0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const heading = toRadians(headingDeg);
  const pitch = toRadians(pitchDeg);
  const east = Math.sin(heading) * Math.cos(pitch);
  const north = Math.cos(heading) * Math.cos(pitch);
  const up = Math.sin(pitch);
  const direction: Vec3 = [
    enu[0] * east + enu[3] * north + enu[6] * up,
    enu[1] * east + enu[4] * north + enu[7] * up,
    enu[2] * east + enu[5] * north + enu[8] * up,
  ];
  const hit = engine.world.ground.raycast(origin, direction, maxDistM);
  if (hit === null) {
    return null;
  }
  const geodetic: Geodetic = ecefToGeodetic(hit.position[0], hit.position[1], hit.position[2], {
    lat: 0,
    lon: 0,
    height: 0,
  });
  return {
    distanceM: hit.distance,
    source: hit.source,
    latDeg: toDegrees(geodetic.lat),
    lonDeg: toDegrees(geodetic.lon),
    heightM: geodetic.height,
  };
}

export function installE2EHook(engine: Engine): { api: OpenSkiesE2E; uninstall: () => void } {
  const errors: string[] = [];

  const onError = (event: ErrorEvent) => {
    errors.push(event.message);
  };
  const onRejection = (event: PromiseRejectionEvent) => {
    errors.push(`Unhandled rejection: ${String(event.reason)}`);
  };
  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);
  const unsubscribeStore = worldStore.subscribe((state, previous) => {
    if (state.fatalError !== null && state.fatalError !== previous.fatalError) {
      errors.push(state.fatalError);
    }
  });

  let unpinCamera: (() => void) | null = null;

  const api: OpenSkiesE2E = {
    get ready() {
      return !engine.disposed && engine.frameCount > 0 && engine.world.ready;
    },
    get worldMode() {
      return worldStore.getState().mode;
    },
    get frameCount() {
      return engine.frameCount;
    },
    get simTime() {
      return engine.simTime;
    },
    get worldNotice() {
      return worldStore.getState().notice?.message ?? null;
    },
    get layers() {
      return engine.world.layerNames;
    },
    ground: {
      sampleHeight(latDeg, lonDeg, maxHeightM) {
        return engine.world.ground.sampleHeight(toRadians(latDeg), toRadians(lonDeg), maxHeightM) ?? null;
      },
      raycastDown(latDeg, lonDeg, fromHeightM) {
        const hit = castRay(engine, latDeg, lonDeg, fromHeightM, 0, -90, fromHeightM + 20_000);
        return hit === null ? null : hit.distanceM;
      },
      raycast(latDeg, lonDeg, heightM, headingDeg, pitchDeg, maxDistM) {
        return castRay(engine, latDeg, lonDeg, heightM, headingDeg, pitchDeg, maxDistM);
      },
      plane(latDeg, lonDeg, radiusM, maxHeightM) {
        const plane = engine.world.ground.groundPlane(toRadians(latDeg), toRadians(lonDeg), radiusM, maxHeightM);
        return plane === null
          ? null
          : { heightM: plane.height, slopeNorth: plane.slopeNorth, slopeEast: plane.slopeEast };
      },
      ensureLoaded(latDeg, lonDeg, radiusM) {
        return engine.world.ground.ensureLoaded(toRadians(latDeg), toRadians(lonDeg), radiusM);
      },
      get sources() {
        return engine.world.ground.sourceNames;
      },
    },
    terrain: {
      heightAt(latDeg, lonDeg) {
        return engine.world.terrain.heightAt(toRadians(latDeg), toRadians(lonDeg)) ?? null;
      },
      levelAt(latDeg, lonDeg) {
        return engine.world.terrain.levelAt(toRadians(latDeg), toRadians(lonDeg)) ?? null;
      },
      renderedHeight(latDeg, lonDeg) {
        return engine.viewer.scene.globe.getHeight(Cartographic.fromDegrees(lonDeg, latDeg)) ?? null;
      },
      async decodeOnMainThread(z, x, y) {
        const tile = await loadTerrariumTile(terrariumTileUrl(z, x, y), z, x, y, new AbortController().signal);
        return tile.decodeMs;
      },
      get stats() {
        const source = engine.world.terrain.source;
        return {
          ...engine.world.terrain.stats,
          worker: source instanceof TerrariumTerrainSource && source.usesWorker,
        };
      },
    },
    setFocus(focus) {
      engine.world.setFocus(
        focus === null
          ? null
          : { latRad: toRadians(focus.latDeg), lonRad: toRadians(focus.lonDeg), heightM: focus.heightM },
      );
    },
    retryScenery() {
      return engine.world.retryScenery();
    },
    camera: {
      pin(view) {
        unpinCamera?.();
        const destination = Cartesian3.fromDegrees(view.lonDeg, view.latDeg, view.heightM);
        const orientation = {
          heading: toRadians(view.headingDeg),
          pitch: toRadians(view.pitchDeg),
          roll: 0,
        };
        // Registered last, so it runs after (and therefore overrides) every other camera system.
        const pinned: EngineSubsystem = {
          name: 'e2e-camera-pin',
          frame: () => engine.viewer.camera.setView({ destination, orientation }),
        };
        unpinCamera = engine.register(pinned);
      },
      unpin() {
        unpinCamera?.();
        unpinCamera = null;
      },
    },
    setTime(iso) {
      const date = new Date(iso);
      if (Number.isNaN(date.getTime())) {
        throw new Error(`Invalid ISO date: ${iso}`);
      }
      engine.world.setTime(date);
    },
    errors,
  };

  window.__openSkies = api;

  return {
    api,
    uninstall: () => {
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
      unsubscribeStore();
      if (window.__openSkies === api) {
        delete window.__openSkies;
      }
    },
  };
}
