/**
 * End-to-end test hook (brief, Architecture 7). When the page URL has `?e2e=1` the Engine
 * exposes `window.__openSkies`: read-only state plus a few deterministic helpers. Nothing else
 * about the app changes. All angles here are DEGREES and heights are ellipsoidal metres, because
 * tests are written against published coordinates.
 *
 * Extending it: add a member to `OpenSkiesE2E` and define it in `installE2EHook`, or, from
 * another module, augment the interface and assign onto `engine.e2e` (the object is mutable).
 */
import { Cartesian3, Math as CesiumMath } from 'cesium';
import type { Vec3 } from '@/sim/types';
import { worldStore } from '@/state/worldStore';
import type { Engine, EngineSubsystem } from './Engine';
import type { WorldMode } from './world/modes';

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

export interface OpenSkiesE2E {
  /** True once the engine is rendering and the first view has finished loading. */
  readonly ready: boolean;
  readonly worldMode: WorldMode | null;
  /** Frames rendered so far. */
  readonly frameCount: number;
  /** Simulated seconds so far (fixed steps * 1/120). */
  readonly simTime: number;
  readonly ground: {
    /** Highest loaded surface at the point, ellipsoidal metres; null when no geometry is loaded there. */
    sampleHeight(latDeg: number, lonDeg: number): number | null;
    /** Distance in metres from `fromHeightM` above the point straight down to the first surface; null when nothing is hit. */
    raycastDown(latDeg: number, lonDeg: number, fromHeightM: number): number | null;
    /** The ground plane physics would be given at the point (see GroundProbe.groundPlane); null when unknown. */
    plane(latDeg: number, lonDeg: number, radiusM: number): E2EGroundPlane | null;
  };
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

const scratchNormal = new Cartesian3();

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
    ground: {
      sampleHeight(latDeg, lonDeg) {
        return engine.world.ground.sampleHeight(CesiumMath.toRadians(latDeg), CesiumMath.toRadians(lonDeg)) ?? null;
      },
      raycastDown(latDeg, lonDeg, fromHeightM) {
        const origin = Cartesian3.fromDegrees(lonDeg, latDeg, fromHeightM);
        const up = Cartesian3.fromDegrees(lonDeg, latDeg, fromHeightM + 1, undefined, scratchNormal);
        const down: Vec3 = [origin.x - up.x, origin.y - up.y, origin.z - up.z];
        const hit = engine.world.ground.raycast([origin.x, origin.y, origin.z], down, fromHeightM + 20_000);
        return hit === null ? null : hit.distance;
      },
      plane(latDeg, lonDeg, radiusM) {
        const plane = engine.world.ground.groundPlane(
          CesiumMath.toRadians(latDeg),
          CesiumMath.toRadians(lonDeg),
          radiusM,
        );
        return plane === null
          ? null
          : { heightM: plane.height, slopeNorth: plane.slopeNorth, slopeEast: plane.slopeEast };
      },
    },
    camera: {
      pin(view) {
        unpinCamera?.();
        const destination = Cartesian3.fromDegrees(view.lonDeg, view.latDeg, view.heightM);
        const orientation = {
          heading: CesiumMath.toRadians(view.headingDeg),
          pitch: CesiumMath.toRadians(view.pitchDeg),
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
