import { describe, expect, it } from 'vitest';
import {
  EARTH_RADIUS_M,
  extinctionAt,
  extinctionForVisibility,
  hazeProfile,
  hazeViewpoint,
  horizonMu,
  skyDepth,
  surfaceDepth,
  unitDepthAlong,
  unitDepthToSpace,
} from '@/engine/world/sky/hazeOptics';
import { WEATHER_PRESETS, WEATHER_PRESET_IDS } from '@/engine/world/weather/presets';

const DEG = Math.PI / 180;
/** Share of the haze colour a pixel gets for an optical depth. */
const veil = (tau: number) => 1 - Math.exp(-tau);

describe('haze profile', () => {
  it('gives every preset its visibility at the ground and its aloft visibility at the haze top', () => {
    for (const id of WEATHER_PRESET_IDS) {
      const preset = WEATHER_PRESETS[id];
      const profile = hazeProfile(preset);
      expect(3.912 / extinctionAt(profile, 0)).toBeCloseTo(preset.visibilityM, -1);
      // The haze layer has thinned to a few per cent of itself at its top: the air there is
      // about as clear as the preset's aloft visibility.
      const atTop = extinctionAt(profile, preset.hazeTopAglM);
      expect(atTop).toBeGreaterThan(extinctionForVisibility(preset.visibilityAloftM));
      expect(atTop).toBeLessThan(1.5 * extinctionForVisibility(preset.visibilityAloftM) + 0.25 * profile.hazeExtinction);
      // And clearer still higher up.
      expect(extinctionAt(profile, 8_000)).toBeLessThan(0.5 * extinctionForVisibility(preset.visibilityAloftM));
    }
  });
});

describe('optical depth along a line of sight', () => {
  const clear = hazeProfile(WEATHER_PRESETS.clear);

  it("follows Koschmieder's law over short horizontal distances at the ground", () => {
    const ground = hazeViewpoint(0, 0);
    for (const distance of [100, 1_000, 5_000]) {
      expect(surfaceDepth(clear, ground, 0, distance)).toBeCloseTo(extinctionAt(clear, 0) * distance, 3);
    }
  });

  it('integrates a vertical column exactly', () => {
    for (const scale of [600, 900, 8_000]) {
      expect(unitDepthAlong(EARTH_RADIUS_M, 0, 1, 200_000, scale)).toBeCloseTo(scale, -1);
      expect(unitDepthToSpace(EARTH_RADIUS_M, 0, 1, scale)).toBeCloseTo(scale, 6);
      // From 2 km up the column above is exp(-2000 / H) of it.
      expect(unitDepthToSpace(EARTH_RADIUS_M + 2_000, 2_000, 1, scale)).toBeCloseTo(scale * Math.exp(-2_000 / scale), 3);
    }
  });

  it('agrees between the sky formula and the piecewise integral for long grazing rays', () => {
    for (const scale of [600, 900, 8_000]) {
      const toSpace = unitDepthToSpace(EARTH_RADIUS_M, 0, 0, scale);
      // Far enough to climb nine scale heights.
      const along = unitDepthAlong(EARTH_RADIUS_M, 0, 0, 3 * Math.sqrt(2 * EARTH_RADIUS_M * scale), scale);
      expect(Math.abs(along - toSpace) / toSpace).toBeLessThan(0.03);
    }
  });

  it('is continuous in view elevation for the sky, from the ground up to airliner heights', () => {
    for (const id of WEATHER_PRESET_IDS) {
      const profile = hazeProfile(WEATHER_PRESETS[id]);
      for (const heightM of [2, 300, 1_000, 3_000, 9_000, 12_000]) {
        const view = hazeViewpoint(heightM, 0);
        const lowest = Math.asin(horizonMu(view)) / DEG;
        let previous = veil(skyDepth(profile, view, Math.sin(lowest * DEG), 0));
        // Fine steps (a tenth of a pixel row of a 1080 p picture) near the horizon, where the haze
        // changes fastest: a hard edge would jump by the same amount at any step size.
        for (let elevation = lowest + 0.005; elevation <= 90; elevation += elevation < 10 ? 0.005 : 0.05) {
          const current = veil(skyDepth(profile, view, Math.sin(elevation * DEG), 0));
          expect(Math.abs(current - previous)).toBeLessThan(0.03);
          // Haze thins upwards.
          expect(current).toBeLessThanOrEqual(previous + 1e-9);
          previous = current;
        }
      }
    }
  });

  it('is continuous in camera height for the sky', () => {
    const profile = hazeProfile(WEATHER_PRESETS.haze);
    for (const elevation of [-1, 0, 2, 10, 45]) {
      const mu = Math.sin(elevation * DEG);
      let previous = veil(skyDepth(profile, hazeViewpoint(Math.max(0, 50), 0), mu, 0));
      for (let heightM = 60; heightM <= 12_000; heightM += 10) {
        const view = hazeViewpoint(heightM, 0);
        if (mu < horizonMu(view)) {
          continue;
        }
        const current = veil(skyDepth(profile, view, mu, 0));
        expect(Math.abs(current - previous)).toBeLessThan(0.02);
        previous = current;
      }
    }
  });

  it('meets the haze on the most distant terrain at the horizon (no edge between sky and ground)', () => {
    for (const id of WEATHER_PRESET_IDS) {
      const profile = hazeProfile(WEATHER_PRESETS[id]);
      for (const heightM of [1_000, 3_000, 9_000]) {
        const view = hazeViewpoint(heightM, 0);
        const mu = horizonMu(view);
        const horizonM = Math.sqrt(view.radiusM ** 2 - (view.radiusM - view.altitudeM) ** 2);
        const terrain = veil(surfaceDepth(profile, view, mu, horizonM));
        const sky = veil(skyDepth(profile, view, mu + 1e-5, 0));
        expect(terrain).toBeGreaterThan(0.97);
        expect(Math.abs(sky - terrain)).toBeLessThan(0.03);
      }
    }
  });

  it('leaves the zenith nearly clear and the sky near the horizon milky', () => {
    const view = hazeViewpoint(2, 0);
    const clearProfile = hazeProfile(WEATHER_PRESETS.clear);
    expect(veil(skyDepth(clearProfile, view, 1, 0))).toBeLessThan(0.06);
    expect(veil(skyDepth(clearProfile, view, Math.sin(0.5 * DEG), 0))).toBeGreaterThan(0.85);
    const hazy = hazeProfile(WEATHER_PRESETS.haze);
    expect(veil(skyDepth(hazy, view, 1, 0))).toBeGreaterThan(veil(skyDepth(clearProfile, view, 1, 0)));
  });

  it('stays finite for rays aimed below the horizon and cameras below the reference ground', () => {
    const profile = hazeProfile(WEATHER_PRESETS.overcast);
    for (const heightM of [-500, 0, 4_000]) {
      for (const mu of [-1, -0.5, -0.01, 0, 0.3, 1]) {
        const view = hazeViewpoint(heightM, 0);
        expect(Number.isFinite(skyDepth(profile, view, mu, 0))).toBe(true);
        expect(Number.isFinite(surfaceDepth(profile, view, mu, 30_000))).toBe(true);
        expect(surfaceDepth(profile, view, mu, 30_000)).toBeGreaterThanOrEqual(0);
      }
    }
  });
});
