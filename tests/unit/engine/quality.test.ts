import { describe, expect, it } from 'vitest';
import {
  AUTO_LOWER_AFTER_S,
  AUTO_MAX_LEVEL,
  AUTO_RAISE_AFTER_MAX_S,
  AUTO_RAISE_AFTER_S,
  AutoQualityController,
  QUALITY_CHOICES,
  QUALITY_TIERS,
  TIER_SETTINGS,
  autoBaseTier,
  autoNotchKind,
  clampForDevice,
  resolveAutoSettings,
  targetFpsFor,
} from '@/engine/world/quality';

const DESKTOP = { touch: false };
const TOUCH = { touch: true };

/** Feeds constant frames until the level changes; returns elapsed seconds, or null if it never did. */
function timeToChange(controller: AutoQualityController, frameDt: number, busyDt: number, limitS: number): number | null {
  let elapsed = 0;
  while (elapsed < limitS) {
    elapsed += frameDt;
    if (controller.update(frameDt, busyDt)) {
      return elapsed;
    }
  }
  return null;
}

describe('quality tiers', () => {
  it('offers auto plus four tiers', () => {
    expect(QUALITY_TIERS).toEqual(['low', 'medium', 'high', 'ultra']);
    expect(QUALITY_CHOICES).toEqual(['auto', 'low', 'medium', 'high', 'ultra']);
  });

  it('every step up the tiers asks for at least as much detail', () => {
    for (let i = 1; i < QUALITY_TIERS.length; i += 1) {
      const lower = TIER_SETTINGS[QUALITY_TIERS[i - 1]];
      const higher = TIER_SETTINGS[QUALITY_TIERS[i]];
      expect(higher.globeSse).toBeLessThan(lower.globeSse);
      expect(higher.globeTileCache).toBeGreaterThan(lower.globeTileCache);
      expect(higher.imageryMaxLevel).toBeGreaterThanOrEqual(lower.imageryMaxLevel);
      expect(higher.prefetchRadiusM).toBeGreaterThan(lower.prefetchRadiusM);
      expect(higher.objectRadiusM).toBeGreaterThan(lower.objectRadiusM);
      expect(higher.maxPixelRatio).toBeGreaterThan(lower.maxPixelRatio);
      expect(higher.resolutionScale).toBeGreaterThanOrEqual(lower.resolutionScale);
      expect(higher.terrainCacheTiles).toBeGreaterThan(lower.terrainCacheTiles);
      expect(higher.shadowMapSize).toBeGreaterThanOrEqual(lower.shadowMapSize);
      expect(higher.fogSseFactor).toBeLessThan(lower.fogSseFactor);
    }
  });

  it('keeps expensive effects off the lower tiers', () => {
    expect(TIER_SETTINGS.low.shadows).toBe(false);
    expect(TIER_SETTINGS.medium.shadows).toBe(false);
    expect(TIER_SETTINGS.low.hdr).toBe(false);
    expect(TIER_SETTINGS.low.antiAliasing).toBe('none');
    expect(TIER_SETTINGS.high.shadows).toBe(true);
    expect(TIER_SETTINGS.ultra.softShadows).toBe(true);
  });

  it('targets 60 fps on desktop and 30 fps on touch devices', () => {
    expect(targetFpsFor(DESKTOP)).toBe(60);
    expect(targetFpsFor(TOUCH)).toBe(30);
    expect(autoBaseTier(DESKTOP)).toBe('high');
    expect(autoBaseTier(TOUCH)).toBe('medium');
  });

  it('caps the tile caches and the pixel ratio on touch devices only', () => {
    expect(clampForDevice(TIER_SETTINGS.ultra, DESKTOP)).toBe(TIER_SETTINGS.ultra);
    const clamped = clampForDevice(TIER_SETTINGS.ultra, TOUCH);
    // 128 terrain tiles of 262 144 bytes each: 33.5 MB of heights on a phone.
    expect(clamped.terrainCacheTiles).toBe(128);
    expect(clamped.globeTileCache).toBe(100);
    expect(clamped.maxPixelRatio).toBe(2);
    expect(clamped.globeSse).toBe(TIER_SETTINGS.ultra.globeSse);
    expect(TIER_SETTINGS.ultra.terrainCacheTiles).toBe(512);

    const low = clampForDevice(TIER_SETTINGS.low, TOUCH);
    expect(low.terrainCacheTiles).toBe(128);
    expect(low.globeTileCache).toBe(60);
    expect(low.maxPixelRatio).toBe(1);
  });

  it('never asks for satellite imagery beyond the finest level that has real data', () => {
    for (const tier of QUALITY_TIERS) {
      expect(TIER_SETTINGS[tier].imageryMaxLevel).toBeLessThanOrEqual(13);
      expect(TIER_SETTINGS[tier].imageryMaxLevel).toBeGreaterThanOrEqual(10);
    }
  });
});

describe('automatic ladder', () => {
  it('level 0 is the base tier untouched', () => {
    expect(resolveAutoSettings(TIER_SETTINGS.high, 0)).toEqual(TIER_SETTINGS.high);
    expect(autoNotchKind(0)).toBeNull();
  });

  it('gives up tile detail first, then resolution, then effects', () => {
    const order = [];
    for (let level = 1; level <= AUTO_MAX_LEVEL; level += 1) {
      order.push(autoNotchKind(level));
    }
    expect(order).toEqual([
      'tiles',
      'tiles',
      'resolution',
      'resolution',
      'effects',
      'tiles',
      'resolution',
      'effects',
      'tiles',
    ]);
  });

  it('each notch changes exactly the aspect it names and never restores anything', () => {
    const base = TIER_SETTINGS.high;
    const effectsRank = (antiAliasing: string, shadows: boolean) =>
      (shadows ? 2 : 0) + (antiAliasing === 'none' ? 0 : antiAliasing === 'fxaa' ? 1 : 2);

    for (let level = 1; level <= AUTO_MAX_LEVEL; level += 1) {
      const above = resolveAutoSettings(base, level - 1);
      const here = resolveAutoSettings(base, level);
      const kind = autoNotchKind(level);

      const tilesChanged = here.globeSse > above.globeSse;
      const resolutionChanged = here.resolutionScale < above.resolutionScale;
      const effectsChanged =
        effectsRank(here.antiAliasing, here.shadows) < effectsRank(above.antiAliasing, above.shadows);

      expect({ level, tilesChanged, resolutionChanged, effectsChanged }).toEqual({
        level,
        tilesChanged: kind === 'tiles',
        resolutionChanged: kind === 'resolution',
        effectsChanged: kind === 'effects',
      });
      expect(here.globeSse).toBeGreaterThanOrEqual(above.globeSse);
      expect(here.resolutionScale).toBeLessThanOrEqual(above.resolutionScale);
      // The ladder never touches what is loaded for collision or how much is cached.
      expect(here.terrainCacheTiles).toBe(base.terrainCacheTiles);
      expect(here.prefetchRadiusM).toBe(base.prefetchRadiusM);
      expect(here.imageryMaxLevel).toBe(base.imageryMaxLevel);
    }
  });

  it('the first effects notch drops shadows and HDR and falls back to FXAA; the second drops AA', () => {
    const reduced = resolveAutoSettings(TIER_SETTINGS.high, 5);
    expect(reduced.shadows).toBe(false);
    expect(reduced.hdr).toBe(false);
    expect(reduced.antiAliasing).toBe('fxaa');

    const minimal = resolveAutoSettings(TIER_SETTINGS.high, 8);
    expect(minimal.antiAliasing).toBe('none');

    // A base tier without anti-aliasing does not gain it.
    expect(resolveAutoSettings(TIER_SETTINGS.low, 5).antiAliasing).toBe('none');
  });

  it('clamps out-of-range levels and does not mutate the base tier', () => {
    const snapshot = structuredClone(TIER_SETTINGS.high);
    expect(resolveAutoSettings(TIER_SETTINGS.high, -3)).toEqual(TIER_SETTINGS.high);
    expect(resolveAutoSettings(TIER_SETTINGS.high, 99)).toEqual(resolveAutoSettings(TIER_SETTINGS.high, AUTO_MAX_LEVEL));
    expect(autoNotchKind(99)).toBe(autoNotchKind(AUTO_MAX_LEVEL));
    expect(TIER_SETTINGS.high).toEqual(snapshot);
  });
});

describe('AutoQualityController', () => {
  it('lowers one notch after about 2 s over budget, not sooner', () => {
    const controller = new AutoQualityController({ targetFps: 60 });
    const elapsed = timeToChange(controller, 1 / 30, 1 / 30, 30);
    expect(elapsed).not.toBeNull();
    expect(elapsed).toBeGreaterThanOrEqual(AUTO_LOWER_AFTER_S - 1e-6);
    expect(elapsed).toBeLessThan(AUTO_LOWER_AFTER_S + 0.1);
    expect(controller.level).toBe(1);
  });

  it('waits for a settle period before judging the new level, then keeps lowering while over budget', () => {
    const controller = new AutoQualityController({ targetFps: 60 });
    timeToChange(controller, 1 / 30, 1 / 30, 30);
    const second = timeToChange(controller, 1 / 30, 1 / 30, 30);
    // 1 s of settling + 2 s over budget.
    expect(second).toBeGreaterThanOrEqual(3 - 1e-6);
    expect(second).toBeLessThan(3.2);
    expect(controller.level).toBe(2);
  });

  it('stops at the deepest level', () => {
    const controller = new AutoQualityController({ targetFps: 60 });
    for (let t = 0; t < 120; t += 0.1) {
      controller.update(0.1, 0.1);
    }
    expect(controller.level).toBe(AUTO_MAX_LEVEL);

    const capped = new AutoQualityController({ targetFps: 60, maxLevel: 4 });
    for (let t = 0; t < 120; t += 0.1) {
      capped.update(0.1, 0.1);
    }
    expect(capped.level).toBe(4);
    expect(capped.maxLevel).toBe(4);
  });

  it('raises one notch after about 10 s of real headroom, not sooner', () => {
    const controller = new AutoQualityController({ targetFps: 60, initialLevel: 3 });
    const elapsed = timeToChange(controller, 1 / 60, 0.005, 60);
    expect(elapsed).not.toBeNull();
    expect(elapsed).toBeGreaterThanOrEqual(AUTO_RAISE_AFTER_S - 1e-6);
    expect(elapsed).toBeLessThan(AUTO_RAISE_AFTER_S + 0.1);
    expect(controller.level).toBe(2);
  });

  it('never raises above the base tier', () => {
    const controller = new AutoQualityController({ targetFps: 60 });
    expect(timeToChange(controller, 1 / 60, 0.002, 120)).toBeNull();
    expect(controller.level).toBe(0);
  });

  it('does not raise when frames hit the target but the frame is nearly full (refresh-limited)', () => {
    const controller = new AutoQualityController({ targetFps: 60, initialLevel: 3 });
    // 60 fps on a 60 Hz screen with 14 ms of work per frame: no headroom to spend.
    expect(timeToChange(controller, 1 / 60, 0.014, 120)).toBeNull();
    expect(controller.level).toBe(3);
  });

  it('leaves the level alone inside the dead band between "over budget" and "comfortable"', () => {
    const controller = new AutoQualityController({ targetFps: 60, initialLevel: 3 });
    // 18 ms frames: 8 % over a 16.7 ms budget. Not bad enough to lower, not good enough to raise.
    expect(timeToChange(controller, 0.018, 0.004, 120)).toBeNull();
    expect(controller.level).toBe(3);
  });

  it('holds 30 fps on touch devices instead of chasing 60', () => {
    const steady = new AutoQualityController({ targetFps: targetFpsFor(TOUCH) });
    expect(timeToChange(steady, 1 / 30, 1 / 30, 60)).toBeNull();
    expect(steady.level).toBe(0);

    const struggling = new AutoQualityController({ targetFps: targetFpsFor(TOUCH) });
    const elapsed = timeToChange(struggling, 1 / 20, 1 / 20, 60);
    expect(elapsed).toBeGreaterThanOrEqual(AUTO_LOWER_AFTER_S - 1e-6);
    expect(elapsed).toBeLessThan(AUTO_LOWER_AFTER_S + 0.1);
  });

  it('is not dragged down by one 100 ms hitch a second on an otherwise steady 60 fps', () => {
    const controller = new AutoQualityController({ targetFps: 60 });
    for (let second = 0; second < 120; second += 1) {
      // One 100 ms hitch per second, otherwise a steady 60 fps.
      controller.update(0.1, 0.1);
      for (let frame = 0; frame < 54; frame += 1) {
        controller.update(1 / 60, 0.008);
      }
    }
    expect(controller.level).toBe(0);
  });

  it('does not treat a hidden tab or debugger pause as a slow frame', () => {
    const controller = new AutoQualityController({ targetFps: 60 });
    for (let i = 0; i < 50; i += 1) {
      expect(controller.update(5, 5)).toBe(false);
    }
    expect(controller.level).toBe(0);

    // An outlier also restarts the over-budget timer.
    const interrupted = new AutoQualityController({ targetFps: 60 });
    for (let t = 0; t < 1.8; t += 1 / 30) {
      interrupted.update(1 / 30);
    }
    interrupted.update(3);
    const elapsed = timeToChange(interrupted, 1 / 30, 1 / 30, 30);
    expect(elapsed).toBeGreaterThanOrEqual(AUTO_LOWER_AFTER_S - 1e-6);
  });

  it('rejects zero, negative and non-finite samples', () => {
    const controller = new AutoQualityController({ targetFps: 60 });
    for (const dt of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(controller.update(dt)).toBe(false);
    }
    expect(controller.smoothedFrameTime).toBeNull();
    controller.update(0.02);
    expect(controller.smoothedFrameTime).toBeCloseTo(0.02, 12);
  });

  it('converges instead of oscillating when the next level up cannot hold the frame rate', () => {
    const controller = new AutoQualityController({ targetFps: 60 });
    // A machine that manages 40 fps above level 2 and a relaxed 60 fps from level 2 down.
    let elapsed = 0;
    let changes = 0;
    let atLevelTwo = 0;
    const changeTimes: number[] = [];
    while (elapsed < 600) {
      const fast = controller.level >= 2;
      const frameDt = fast ? 1 / 60 : 1 / 40;
      const busyDt = fast ? 0.008 : 1 / 40;
      elapsed += frameDt;
      if (controller.update(frameDt, busyDt)) {
        changes += 1;
        changeTimes.push(elapsed);
      }
      if (controller.level === 2) {
        atLevelTwo += frameDt;
      }
      expect(controller.level).toBeGreaterThanOrEqual(1 - (elapsed < 10 ? 1 : 0));
      expect(controller.level).toBeLessThanOrEqual(2);
    }

    // Without back-off this plant flips every ~14 s (about 85 changes in ten minutes).
    expect(changes).toBeLessThanOrEqual(14);
    expect(atLevelTwo / elapsed).toBeGreaterThan(0.93);
    expect(controller.raiseDelay).toBeGreaterThanOrEqual(160);
    expect(controller.raiseDelay).toBeLessThanOrEqual(AUTO_RAISE_AFTER_MAX_S);

    // The gaps between successive raise attempts grow.
    const raiseGaps: number[] = [];
    for (let i = 4; i < changeTimes.length; i += 2) {
      raiseGaps.push(changeTimes[i] - changeTimes[i - 2]);
    }
    for (let i = 1; i < raiseGaps.length; i += 1) {
      expect(raiseGaps[i]).toBeGreaterThan(raiseGaps[i - 1] * 1.5);
    }
  });

  it('forgets the back-off once a raise holds', () => {
    const controller = new AutoQualityController({ targetFps: 60, initialLevel: 2 });
    let heavy = true;
    const run = (seconds: number) => {
      let elapsed = 0;
      while (elapsed < seconds) {
        const fast = !heavy || controller.level >= 2;
        const frameDt = fast ? 1 / 60 : 1 / 40;
        controller.update(frameDt, fast ? 0.008 : frameDt);
        elapsed += frameDt;
      }
    };

    // One failed raise: 10 s comfortable, raise, 1 s settle + 2 s over budget, lower again.
    run(15);
    expect(controller.level).toBe(2);
    expect(controller.raiseDelay).toBe(AUTO_RAISE_AFTER_S * 2);

    // The scene gets lighter. The next raise comes after the doubled delay and holds.
    heavy = false;
    run(22);
    expect(controller.level).toBe(1);
    expect(controller.raiseDelay).toBe(AUTO_RAISE_AFTER_S * 2);

    // Held for more than 20 s: the delay is back to 10 s (and the level kept improving).
    run(40);
    expect(controller.level).toBe(0);
    expect(controller.raiseDelay).toBe(AUTO_RAISE_AFTER_S);
  });
});
