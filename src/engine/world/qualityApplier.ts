/**
 * Thin bridge from QualitySettings (pure, quality.ts) to the Cesium viewer, plus the manager
 * that owns the player's choice and runs the automatic controller once per frame.
 */
import type { Cesium3DTileset } from 'cesium';
import {
  AutoQualityController,
  TIER_SETTINGS,
  autoBaseTier,
  clampForDevice,
  resolveAutoSettings,
  targetFpsFor,
  type DeviceClass,
  type QualityChoice,
  type QualitySettings,
} from './quality';
import type { WorldViewer } from './viewer';

const MEGABYTE = 1024 * 1024;

/** Classifies the device by its primary pointer: touch-first devices get the 30 fps target. */
export function detectDeviceClass(): DeviceClass {
  return { touch: window.matchMedia('(pointer: coarse)').matches };
}

/** Writes tileset-level settings; called for every collision or scenery tileset in the scene. */
export function applyQualityToTileset(tileset: Cesium3DTileset, settings: QualitySettings): void {
  tileset.maximumScreenSpaceError = settings.tilesetSse;
  tileset.dynamicScreenSpaceError = settings.dynamicSse;
  tileset.foveatedScreenSpaceError = settings.foveatedSse;
  tileset.cacheBytes = settings.tileCacheMb * MEGABYTE;
  tileset.maximumCacheOverflowBytes = (settings.tileCacheMb * MEGABYTE) / 2;
}

/** Writes scene-level settings. Unsupported features (HDR, MSAA) degrade to the nearest supported one. */
export function applyQualityToViewer(viewer: WorldViewer, settings: QualitySettings): void {
  const scene = viewer.scene;

  const devicePixelRatio = window.devicePixelRatio || 1;
  viewer.useBrowserRecommendedResolution = false;
  viewer.resolutionScale =
    (Math.min(devicePixelRatio, settings.maxPixelRatio) / devicePixelRatio) * settings.resolutionScale;

  const wantsMsaa = settings.antiAliasing === 'msaa2' || settings.antiAliasing === 'msaa4';
  const msaa = wantsMsaa && scene.msaaSupported;
  scene.msaaSamples = msaa ? (settings.antiAliasing === 'msaa4' ? 4 : 2) : 1;
  scene.postProcessStages.fxaa.enabled = settings.antiAliasing === 'fxaa' || (wantsMsaa && !msaa);

  scene.highDynamicRange = settings.hdr && scene.highDynamicRangeSupported;

  scene.shadowMap.enabled = settings.shadows;
  if (settings.shadows) {
    scene.shadowMap.size = settings.shadowMapSize;
    scene.shadowMap.softShadows = settings.softShadows;
  }

  scene.fog.enabled = settings.fog;
  scene.fog.screenSpaceErrorFactor = settings.fogSseFactor;

  scene.globe.maximumScreenSpaceError = settings.globeSse;
}

export interface QualityStatus {
  choice: QualityChoice;
  /** Automatic controller notch (0 = full base-tier detail); null for a fixed tier. */
  autoLevel: number | null;
}

/**
 * Owns the graphics-quality choice for one viewer. With a fixed tier it applies that tier once;
 * with 'auto' it feeds frame timings to the AutoQualityController and re-applies on each notch.
 */
export class QualityManager {
  private currentChoice: QualityChoice = 'auto';
  private controller: AutoQualityController | null = null;
  private currentSettings: QualitySettings;
  private appliedPixelRatio = 0;

  constructor(
    private readonly viewer: WorldViewer,
    private readonly tilesets: () => readonly Cesium3DTileset[],
    private readonly device: DeviceClass,
    private readonly onStatus: (status: QualityStatus) => void,
  ) {
    this.currentSettings = this.resolve();
    this.setChoice('auto');
  }

  get choice(): QualityChoice {
    return this.currentChoice;
  }

  /** The concrete settings currently applied. */
  get settings(): QualitySettings {
    return this.currentSettings;
  }

  get status(): QualityStatus {
    return { choice: this.currentChoice, autoLevel: this.controller?.level ?? null };
  }

  /** Switches to a fixed tier or to automatic mode and applies it immediately. */
  setChoice(choice: QualityChoice): void {
    this.currentChoice = choice;
    this.controller = choice === 'auto' ? new AutoQualityController({ targetFps: targetFpsFor(this.device) }) : null;
    this.apply();
  }

  /** Re-applies the current settings, e.g. after the world mode added or replaced tilesets. */
  refresh(): void {
    this.apply();
  }

  /**
   * Call once per rendered frame.
   * @param frameDt real seconds since the previous frame.
   * @param busyDt seconds the previous frame callback spent working.
   */
  frame(frameDt: number, busyDt: number): void {
    const levelChanged = this.controller?.update(frameDt, busyDt) ?? false;
    if (levelChanged || window.devicePixelRatio !== this.appliedPixelRatio) {
      this.apply();
    }
  }

  private resolve(): QualitySettings {
    if (this.currentChoice === 'auto') {
      const base = TIER_SETTINGS[autoBaseTier(this.device)];
      return clampForDevice(resolveAutoSettings(base, this.controller?.level ?? 0), this.device);
    }
    return clampForDevice(TIER_SETTINGS[this.currentChoice], this.device);
  }

  private apply(): void {
    this.currentSettings = this.resolve();
    this.appliedPixelRatio = window.devicePixelRatio;
    applyQualityToViewer(this.viewer, this.currentSettings);
    for (const tileset of this.tilesets()) {
      applyQualityToTileset(tileset, this.currentSettings);
    }
    this.onStatus(this.status);
  }
}
