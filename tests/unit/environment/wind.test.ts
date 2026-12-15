import { describe, expect, it } from 'vitest';
import { WEATHER_PRESETS, WEATHER_PRESET_IDS, visibilityAt } from '@/engine/world/weather/presets';
import {
  BOUNDARY_LAYER_M,
  boundaryLayerWeight,
  createWindSample,
  meanWindFromDeg,
  meanWindSpeed,
  windAt,
} from '@/engine/world/weather/wind';

describe('wind profile', () => {
  const spec = WEATHER_PRESETS.scattered.wind;

  it('has the preset surface wind at 10 m and the anchors aloft', () => {
    expect(meanWindSpeed(spec, 10)).toBeCloseTo(spec.surfaceSpeedMs, 6);
    expect(meanWindSpeed(spec, 3_000)).toBeCloseTo(spec.speedAt3kmMs, 6);
    expect(meanWindSpeed(spec, 10_000)).toBeCloseTo(spec.speedAt10kmMs, 6);
    expect(meanWindSpeed(spec, 12_000)).toBeCloseTo(spec.speedAt10kmMs, 6);
  });

  it('follows the 1/7 power law in the surface layer and is continuous above it', () => {
    expect(meanWindSpeed(spec, 100) / meanWindSpeed(spec, 10)).toBeCloseTo(10 ** (1 / 7), 6);
    const below = meanWindSpeed(spec, BOUNDARY_LAYER_M - 0.01);
    const above = meanWindSpeed(spec, BOUNDARY_LAYER_M + 0.01);
    expect(Math.abs(above - below)).toBeLessThan(0.01);
  });

  it('never goes negative and is finite at and below the ground', () => {
    for (const h of [-50, 0, 1, 2]) {
      const v = meanWindSpeed(spec, h);
      expect(Number.isFinite(v)).toBe(true);
      expect(v).toBeGreaterThan(0);
    }
  });

  it('increases with height in every preset', () => {
    for (const id of WEATHER_PRESET_IDS) {
      const wind = WEATHER_PRESETS[id].wind;
      let previous = 0;
      for (let h = 2; h <= 11_000; h += 50) {
        const v = meanWindSpeed(wind, h);
        expect(v).toBeGreaterThanOrEqual(previous - 1e-9);
        previous = v;
      }
    }
  });

  it('veers clockwise with height in the north and backs in the south', () => {
    expect(meanWindFromDeg(spec, 10, 45)).toBeCloseTo(spec.surfaceFromDeg + spec.veerDeg * meanVeerShare(10), 3);
    expect(meanWindFromDeg(spec, 2_000, 45)).toBeCloseTo(spec.surfaceFromDeg + spec.veerDeg, 6);
    expect(meanWindFromDeg(spec, 2_000, -45)).toBeCloseTo(spec.surfaceFromDeg - spec.veerDeg, 6);
  });
});

describe('windAt', () => {
  it('blows towards the opposite of where it comes from (NED convention)', () => {
    const calm = { ...WEATHER_PRESETS.clear.wind, gustFraction: 0, veerDeg: 0 };
    const out = createWindSample();
    windAt({ ...calm, surfaceFromDeg: 0 }, 10, 45, 0, null, out);
    expect(out.windNED[0]).toBeCloseTo(-calm.surfaceSpeedMs, 6);
    expect(out.windNED[1]).toBeCloseTo(0, 6);
    windAt({ ...calm, surfaceFromDeg: 270 }, 10, 45, 0, null, out);
    expect(out.windNED[1]).toBeCloseTo(calm.surfaceSpeedMs, 6);
    expect(out.windNED[2]).toBe(0);
  });

  it('gusts near the ground, deterministically, within the preset fraction', () => {
    const spec = WEATHER_PRESETS.scattered.wind;
    const a = createWindSample();
    const b = createWindSample();
    let min = Infinity;
    let max = 0;
    for (let t = 0; t < 120; t += 0.25) {
      windAt(spec, 50, 45, t, null, a);
      windAt(spec, 50, 45, t, null, b);
      expect(a.windNED).toEqual(b.windNED);
      min = Math.min(min, a.speedMs);
      max = Math.max(max, a.speedMs);
    }
    const mean = meanWindSpeed(spec, 50);
    expect(max).toBeGreaterThan(mean * 1.1);
    expect(min).toBeLessThan(mean * 0.9);
    expect(max).toBeLessThanOrEqual(mean * (1 + spec.gustFraction) + 1e-9);
    expect(min).toBeGreaterThanOrEqual(mean * (1 - spec.gustFraction) - 1e-9);
  });

  it('does not gust well above the boundary layer', () => {
    const spec = WEATHER_PRESETS.scattered.wind;
    const out = createWindSample();
    windAt(spec, 6_000, 45, 3.3, null, out);
    expect(out.speedMs).toBeCloseTo(meanWindSpeed(spec, 6_000), 6);
    expect(boundaryLayerWeight(6_000)).toBe(0);
    expect(boundaryLayerWeight(0)).toBe(1);
  });

  it('is light turbulence in clear air and rougher in cumulus', () => {
    const out = createWindSample();
    for (const id of WEATHER_PRESET_IDS) {
      windAt(WEATHER_PRESETS[id].wind, 300, 45, 0, null, out);
      expect(out.turbulence).toBeGreaterThan(0);
      expect(out.turbulence).toBeLessThanOrEqual(0.25);
    }
    const clearAir = windAt(WEATHER_PRESETS.scattered.wind, 1_500, 45, 0, null, createWindSample()).turbulence;
    const inCloud = windAt(WEATHER_PRESETS.scattered.wind, 1_500, 45, 0, 'cumulus', createWindSample()).turbulence;
    expect(inCloud).toBeGreaterThan(clearAir + 0.2);
  });
});

describe('visibility', () => {
  it('is the preset value in the haze layer and clearer above it', () => {
    for (const id of WEATHER_PRESET_IDS) {
      const preset = WEATHER_PRESETS[id];
      expect(visibilityAt(preset, 0)).toBeCloseTo(preset.visibilityM, 0);
      expect(visibilityAt(preset, preset.hazeTopAglM + 1_000)).toBeCloseTo(preset.visibilityAloftM, 0);
      expect(visibilityAt(preset, preset.hazeTopAglM)).toBeGreaterThan(preset.visibilityM);
    }
    expect(visibilityAt(WEATHER_PRESETS.haze, 0)).toBeLessThan(visibilityAt(WEATHER_PRESETS.clear, 0) / 5);
  });
});

function meanVeerShare(h: number): number {
  const t = Math.min(Math.max(h / 900, 0), 1);
  return t * t * (3 - 2 * t);
}
