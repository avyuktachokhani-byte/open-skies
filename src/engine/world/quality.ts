/**
 * Graphics quality: fixed tiers and the automatic controller.
 * Pure (no Cesium, no DOM). `qualityApplier.ts` turns a QualitySettings into viewer state.
 */

export const QUALITY_TIERS = ['low', 'medium', 'high', 'ultra'] as const;
export const QUALITY_CHOICES = ['auto', ...QUALITY_TIERS] as const;

export type QualityTier = (typeof QUALITY_TIERS)[number];
export type QualityChoice = (typeof QUALITY_CHOICES)[number];

export type AntiAliasing = 'none' | 'fxaa' | 'msaa2' | 'msaa4';

export interface QualitySettings {
  /** Upper bound on the device pixel ratio the scene renders at. */
  maxPixelRatio: number;
  /** Extra multiplier on the (capped) render resolution; below 1 renders fewer pixels and upscales. */
  resolutionScale: number;
  /**
   * Globe.maximumScreenSpaceError in pixels. It drives terrain AND imagery detail: higher means
   * coarser terrain tiles, lower-level imagery and fewer requests.
   */
  globeSse: number;
  /** Globe.tileCacheSize: terrain tiles (mesh + imagery textures) Cesium keeps beyond those on screen. */
  globeTileCache: number;
  /** Finest satellite imagery level requested (13 is the source's full 10 m resolution). */
  imageryMaxLevel: number;
  /** TerrainStore cache cap in tiles (262 KB of heights each). */
  terrainCacheTiles: number;
  /** Radius around the aircraft in which collision-level terrain is kept loaded, metres. */
  prefetchRadiusM: number;
  /** Radius around the aircraft in which world layers should build 3D objects (buildings), metres. */
  objectRadiusM: number;
  shadows: boolean;
  /** Shadow map resolution in texels (only used when shadows are on). */
  shadowMapSize: number;
  softShadows: boolean;
  /** High dynamic range rendering (applied only where the GPU supports it). */
  hdr: boolean;
  antiAliasing: AntiAliasing;
  fog: boolean;
  /** Fog.screenSpaceErrorFactor: how strongly fog lets distant tiles drop detail. */
  fogSseFactor: number;
}

export const TIER_SETTINGS: Record<QualityTier, QualitySettings> = {
  low: {
    maxPixelRatio: 1,
    resolutionScale: 0.75,
    globeSse: 4,
    globeTileCache: 60,
    imageryMaxLevel: 12,
    terrainCacheTiles: 128,
    prefetchRadiusM: 8_000,
    objectRadiusM: 1_500,
    shadows: false,
    shadowMapSize: 1024,
    softShadows: false,
    hdr: false,
    antiAliasing: 'none',
    fog: true,
    fogSseFactor: 4,
  },
  medium: {
    maxPixelRatio: 1.5,
    resolutionScale: 1,
    globeSse: 2.5,
    globeTileCache: 100,
    imageryMaxLevel: 13,
    terrainCacheTiles: 192,
    prefetchRadiusM: 10_000,
    objectRadiusM: 2_500,
    shadows: false,
    shadowMapSize: 1024,
    softShadows: false,
    hdr: false,
    antiAliasing: 'fxaa',
    fog: true,
    fogSseFactor: 3,
  },
  high: {
    maxPixelRatio: 2,
    resolutionScale: 1,
    globeSse: 2,
    globeTileCache: 160,
    imageryMaxLevel: 13,
    terrainCacheTiles: 320,
    prefetchRadiusM: 12_000,
    objectRadiusM: 4_000,
    shadows: true,
    shadowMapSize: 2048,
    softShadows: false,
    hdr: true,
    antiAliasing: 'msaa2',
    fog: true,
    fogSseFactor: 2,
  },
  ultra: {
    maxPixelRatio: 3,
    resolutionScale: 1,
    globeSse: 1.5,
    globeTileCache: 300,
    imageryMaxLevel: 13,
    terrainCacheTiles: 512,
    prefetchRadiusM: 16_000,
    objectRadiusM: 6_000,
    shadows: true,
    shadowMapSize: 4096,
    softShadows: true,
    hdr: true,
    antiAliasing: 'msaa4',
    fog: true,
    fogSseFactor: 1.5,
  },
};

export interface DeviceClass {
  /** Primary input is touch (phones, tablets). */
  touch: boolean;
}

/** Frame-rate target the automatic controller holds: 60 fps on desktop, 30 fps on touch devices. */
export function targetFpsFor(device: DeviceClass): number {
  return device.touch ? 30 : 60;
}

/** The tier automatic mode starts from (and never exceeds). */
export function autoBaseTier(device: DeviceClass): QualityTier {
  return device.touch ? 'medium' : 'high';
}

/** 128 tiles of heights are 34 MB; phones kill tabs that hold much more than a few hundred MB in total. */
const MOBILE_MAX_TERRAIN_TILES = 128;
const MOBILE_MAX_GLOBE_TILE_CACHE = 100;
const MOBILE_MAX_PIXEL_RATIO = 2;

/** Applies hard device limits (mobile browsers kill tabs that hold too much memory). */
export function clampForDevice(settings: QualitySettings, device: DeviceClass): QualitySettings {
  if (!device.touch) {
    return settings;
  }
  return {
    ...settings,
    terrainCacheTiles: Math.min(settings.terrainCacheTiles, MOBILE_MAX_TERRAIN_TILES),
    globeTileCache: Math.min(settings.globeTileCache, MOBILE_MAX_GLOBE_TILE_CACHE),
    maxPixelRatio: Math.min(settings.maxPixelRatio, MOBILE_MAX_PIXEL_RATIO),
  };
}

export type AutoNotchKind = 'tiles' | 'resolution' | 'effects';
type EffectsLevel = 'full' | 'reduced' | 'minimal';

interface AutoLevel {
  /** What this level lowers relative to the one above it (null for level 0). */
  lowers: AutoNotchKind | null;
  /** Multiplier on the base tier's globe screen-space error (terrain and imagery detail). */
  sseScale: number;
  /** Multiplier on the base tier's resolution scale. */
  resolutionScale: number;
  effects: EffectsLevel;
}

/**
 * Automatic mode's detail ladder below its base tier, one notch per level. Order within each
 * pass: terrain / imagery detail first, then resolution, then effects, so detail is given up before frames.
 */
const AUTO_LEVELS: readonly AutoLevel[] = [
  { lowers: null, sseScale: 1, resolutionScale: 1, effects: 'full' },
  { lowers: 'tiles', sseScale: 1.5, resolutionScale: 1, effects: 'full' },
  { lowers: 'tiles', sseScale: 2, resolutionScale: 1, effects: 'full' },
  { lowers: 'resolution', sseScale: 2, resolutionScale: 0.85, effects: 'full' },
  { lowers: 'resolution', sseScale: 2, resolutionScale: 0.7, effects: 'full' },
  { lowers: 'effects', sseScale: 2, resolutionScale: 0.7, effects: 'reduced' },
  { lowers: 'tiles', sseScale: 3, resolutionScale: 0.7, effects: 'reduced' },
  { lowers: 'resolution', sseScale: 3, resolutionScale: 0.55, effects: 'reduced' },
  { lowers: 'effects', sseScale: 3, resolutionScale: 0.55, effects: 'minimal' },
  { lowers: 'tiles', sseScale: 4, resolutionScale: 0.55, effects: 'minimal' },
];

/** Deepest automatic level (0 = base tier untouched). */
export const AUTO_MAX_LEVEL = AUTO_LEVELS.length - 1;

/** Which aspect the step from `level - 1` to `level` gives up. */
export function autoNotchKind(level: number): AutoNotchKind | null {
  return AUTO_LEVELS[Math.min(Math.max(Math.round(level), 0), AUTO_MAX_LEVEL)].lowers;
}

/** Concrete settings for automatic mode at `level` notches below `base`. */
export function resolveAutoSettings(base: QualitySettings, level: number): QualitySettings {
  const notch = AUTO_LEVELS[Math.min(Math.max(Math.round(level), 0), AUTO_MAX_LEVEL)];
  const settings: QualitySettings = {
    ...base,
    globeSse: base.globeSse * notch.sseScale,
    resolutionScale: base.resolutionScale * notch.resolutionScale,
  };
  if (notch.effects !== 'full') {
    settings.shadows = false;
    settings.hdr = false;
    settings.antiAliasing = notch.effects === 'minimal' || base.antiAliasing === 'none' ? 'none' : 'fxaa';
  }
  return settings;
}

export interface AutoQualityOptions {
  /** Frame rate to hold. */
  targetFps: number;
  /** Deepest level the controller may reach. Defaults to AUTO_MAX_LEVEL. */
  maxLevel?: number;
  /** Starting level. Defaults to 0 (full base-tier detail). */
  initialLevel?: number;
}

/** Seconds the smoothed frame time must stay over budget before one notch of detail is dropped. */
export const AUTO_LOWER_AFTER_S = 2;
/** Seconds of comfortable headroom before one notch of detail is restored (first attempt). */
export const AUTO_RAISE_AFTER_S = 10;
/** Upper bound for the raise delay after repeated failed attempts. */
export const AUTO_RAISE_AFTER_MAX_S = 320;

/** Over budget: smoothed frame time more than 15 % above the target frame time. */
const OVER_BUDGET_RATIO = 1.15;
/** Meeting the target: smoothed frame time within 5 % of the target frame time. */
const ON_TARGET_RATIO = 1.05;
/** Comfortable: the smoothed busy time (work per frame) uses at most 60 % of the budget. */
const COMFORTABLE_BUSY_RATIO = 0.6;
/** Time constant of the exponential smoothing, seconds. */
const SMOOTHING_S = 0.5;
/** After a change, frames are ignored this long while tiles and render targets settle. */
const SETTLE_S = 1;
/** A raise that is undone within this many seconds counts as failed and doubles the raise delay. */
const RAISE_FAIL_WINDOW_S = 20;
/** Frames longer than this (tab was hidden, debugger pause) are not performance samples. */
const OUTLIER_FRAME_S = 1;

/**
 * Automatic quality controller. Feed it one sample per rendered frame; it lowers the level one
 * notch whenever the smoothed frame time has stayed over budget for AUTO_LOWER_AFTER_S, and
 * raises it one notch after the frame has been comfortably within budget for the raise delay.
 *
 * The smoothed frame time is the reciprocal of the smoothed frame RATE (frames per second,
 * averaged over time). Averaging frame times over time instead would weight a long frame by its
 * own length, so one 100 ms hitch a second on an otherwise steady 60 fps (55 fps, a hitch that
 * lower detail does not cure) would read as 20 ms and drag the level to the bottom.
 *
 * Hysteresis: lowering needs +15 % over budget while raising needs real headroom (busy time at
 * most 60 % of budget), every change is followed by a settle period, and a raise that has to be
 * undone doubles the delay before the next attempt (10 s, 20 s, ... up to 320 s), so the level
 * converges instead of oscillating. The delay returns to 10 s once a raise holds.
 *
 * "Busy time" exists because requestAnimationFrame intervals are quantised to the display
 * refresh: on a 60 Hz screen a frame never arrives faster than 16.7 ms, so headroom cannot be
 * read from the frame interval alone. Callers pass the time the frame callback actually worked.
 */
export class AutoQualityController {
  readonly targetFps: number;
  readonly maxLevel: number;

  private currentLevel: number;
  private clock = 0;
  /** Smoothed frames per second. */
  private rateEma: number | null = null;
  /** Smoothed fraction of wall-clock time the frame callback spends working, 0..1. */
  private dutyEma: number | null = null;
  private overFor = 0;
  private comfortableFor = 0;
  private settleUntil = 0;
  private raiseAfter = AUTO_RAISE_AFTER_S;
  private lastRaiseAt: number | null = null;

  constructor(options: AutoQualityOptions) {
    this.targetFps = options.targetFps;
    this.maxLevel = Math.min(options.maxLevel ?? AUTO_MAX_LEVEL, AUTO_MAX_LEVEL);
    this.currentLevel = Math.min(Math.max(options.initialLevel ?? 0, 0), this.maxLevel);
  }

  /** Notches below the base tier: 0 = full detail, maxLevel = lowest. */
  get level(): number {
    return this.currentLevel;
  }

  /** Smoothed frame time in seconds (1 / smoothed frame rate), or null before the first sample. */
  get smoothedFrameTime(): number | null {
    return this.rateEma === null ? null : 1 / this.rateEma;
  }

  /** Seconds of sustained headroom currently required before detail is raised. */
  get raiseDelay(): number {
    return this.raiseAfter;
  }

  /**
   * @param frameDt real seconds between this frame and the previous one.
   * @param busyDt seconds the frame callback spent working (simulation + render submission).
   *        Defaults to frameDt, which is correct only when frames are not refresh-limited.
   * @returns true when the level changed on this sample.
   */
  update(frameDt: number, busyDt: number = frameDt): boolean {
    if (!Number.isFinite(frameDt) || frameDt <= 0) {
      return false;
    }
    if (frameDt > OUTLIER_FRAME_S) {
      this.overFor = 0;
      this.comfortableFor = 0;
      return false;
    }
    this.clock += frameDt;

    if (this.clock < this.settleUntil) {
      return false;
    }

    const blend = 1 - Math.exp(-frameDt / SMOOTHING_S);
    const rate = 1 / frameDt;
    const duty = Math.min(Math.max(busyDt / frameDt, 0), 1);
    this.rateEma = this.rateEma === null ? rate : this.rateEma + (rate - this.rateEma) * blend;
    this.dutyEma = this.dutyEma === null ? duty : this.dutyEma + (duty - this.dutyEma) * blend;
    const frameTime = 1 / this.rateEma;
    const busyTime = this.dutyEma * frameTime;

    if (this.lastRaiseAt !== null && this.clock - this.lastRaiseAt > RAISE_FAIL_WINDOW_S) {
      // The last raise held: forget the back-off.
      this.raiseAfter = AUTO_RAISE_AFTER_S;
      this.lastRaiseAt = null;
    }

    const budget = 1 / this.targetFps;
    const over = frameTime > budget * OVER_BUDGET_RATIO;
    const comfortable = frameTime <= budget * ON_TARGET_RATIO && busyTime <= budget * COMFORTABLE_BUSY_RATIO;

    this.overFor = over ? this.overFor + frameDt : 0;
    this.comfortableFor = comfortable ? this.comfortableFor + frameDt : 0;

    if (this.overFor >= AUTO_LOWER_AFTER_S && this.currentLevel < this.maxLevel) {
      if (this.lastRaiseAt !== null) {
        this.raiseAfter = Math.min(this.raiseAfter * 2, AUTO_RAISE_AFTER_MAX_S);
        this.lastRaiseAt = null;
      }
      this.changeLevel(this.currentLevel + 1);
      return true;
    }

    if (this.comfortableFor >= this.raiseAfter && this.currentLevel > 0) {
      this.lastRaiseAt = this.clock;
      this.changeLevel(this.currentLevel - 1);
      return true;
    }

    return false;
  }

  private changeLevel(level: number): void {
    this.currentLevel = level;
    this.overFor = 0;
    this.comfortableFor = 0;
    this.rateEma = null;
    this.dutyEma = null;
    this.settleUntil = this.clock + SETTLE_S;
  }
}
