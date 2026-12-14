/**
 * Creates the Cesium scene the whole game renders into.
 *
 * We use `CesiumWidget` (the bare scene + canvas + credit display that `Viewer` wraps) rather
 * than `Viewer`, so none of the stock UI widgets (timeline, animation, geocoder, base-layer
 * picker, home button, info box, selection indicator...) is ever constructed. It still exposes
 * `scene`, `camera`, `clock`, `entities` and `dataSources`. Everywhere in this codebase "the
 * viewer" means this object.
 */
import {
  CesiumWidget,
  ClockStep,
  DynamicAtmosphereLightingType,
  EllipsoidTerrainProvider,
  SunLight,
} from 'cesium';
import { CESIUM_BASE_URL } from '@/lib/config';

export type WorldViewer = CesiumWidget;

export interface ViewerElements {
  /** Element that receives the WebGL canvas. Must have a non-zero size. */
  container: HTMLElement;
  /** Element that receives the attribution line (logos + "Data attribution" link). */
  creditContainer: HTMLElement;
  /** Element the attribution pop-up is laid out over. */
  creditViewport: HTMLElement;
}

// Both distances are far below the Earth's radius, so the camera is always "beyond" them.
const ALWAYS_LIT_FADE_OUT_M = 1_000_000;
const ALWAYS_LIT_FADE_IN_M = 2_000_000;

/** Tells Cesium where its workers and static assets are served from. Must run before first use. */
export function ensureCesiumBaseUrl(): void {
  (globalThis as { CESIUM_BASE_URL?: string }).CESIUM_BASE_URL = CESIUM_BASE_URL;
}

export function createViewer(elements: ViewerElements): WorldViewer {
  ensureCesiumBaseUrl();

  const viewer = new CesiumWidget(elements.container, {
    // The Engine owns the one requestAnimationFrame loop and calls render() itself.
    useDefaultRenderLoop: false,
    // Render errors are reported through the Engine (store + retry screen), not Cesium's panel.
    showRenderLoopErrors: false,
    // Imagery and terrain are installed by the active world mode.
    baseLayer: false,
    terrainProvider: new EllipsoidTerrainProvider(),
    scene3DOnly: true,
    creditContainer: elements.creditContainer,
    creditViewport: elements.creditViewport,
    // Resolution is set explicitly by the quality applier (device pixel ratio cap * scale).
    useBrowserRecommendedResolution: false,
    msaaSamples: 1,
    shadows: false,
    contextOptions: {
      webgl: {
        alpha: false,
        antialias: false,
        powerPreference: 'high-performance',
      },
    },
  });

  const scene = viewer.scene;

  // Cesium asks the browser for nearest-neighbour canvas scaling; frames rendered below the
  // display resolution (quality tiers, automatic mode) must be upscaled smoothly instead.
  viewer.canvas.style.imageRendering = 'auto';

  // The game drives the camera; Cesium's mouse/touch globe navigation must not fight it.
  scene.screenSpaceCameraController.enableInputs = false;

  // Real-time clock: the sun, moon and stars are placed from the clock's current time.
  viewer.clock.clockStep = ClockStep.SYSTEM_CLOCK_MULTIPLIER;
  viewer.clock.multiplier = 1;
  viewer.clock.shouldAnimate = true;

  // Lighting and atmosphere baseline.
  scene.light = new SunLight();
  scene.globe.enableLighting = true;
  scene.globe.dynamicAtmosphereLighting = true;
  scene.globe.dynamicAtmosphereLightingFromSun = true;
  scene.globe.showGroundAtmosphere = true;
  // Cesium only shades the globe by the sun when the camera is thousands of kilometres up
  // (it compares these distances with the camera's distance from the Earth's centre). A
  // flight simulator needs day and night at every altitude, so shading is always on.
  // nightFadeOut/InDistance are left alone on purpose: lowering them switches the ground
  // atmosphere to a per-fragment path that produces white pixels along the horizon.
  scene.globe.lightingFadeOutDistance = ALWAYS_LIT_FADE_OUT_M;
  scene.globe.lightingFadeInDistance = ALWAYS_LIT_FADE_IN_M;
  scene.atmosphere.dynamicLighting = DynamicAtmosphereLightingType.SUNLIGHT;
  if (scene.skyAtmosphere) {
    scene.skyAtmosphere.show = true;
  }
  if (scene.sun) {
    scene.sun.show = true;
  }
  if (scene.moon) {
    scene.moon.show = true;
  }
  scene.fog.enabled = true;
  // Aircraft and buildings must be hidden by terrain in front of them.
  scene.globe.depthTestAgainstTerrain = true;

  return viewer;
}
