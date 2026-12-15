import { describe, expect, it } from 'vitest';
import { NIGHT_EXPOSURE, cloudColor, goldenHour, hazeColor, sceneGrade } from '@/engine/world/sky/grading';

const luminance = ([r, g, b]: [number, number, number]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

describe('scene grade', () => {
  it('is neutral at noon in clear air and dark, blue, but not black at night', () => {
    const noon = sceneGrade(60, 1);
    expect(noon.grade[0]).toBeCloseTo(1, 6);
    expect(noon.grade[1]).toBeCloseTo(1, 6);
    expect(noon.grade[2]).toBeCloseTo(1, 6);
    expect(noon.desaturate).toBe(0);
    const night = sceneGrade(-30, 1);
    expect(luminance(night.grade)).toBeLessThan(0.35);
    expect(luminance(night.grade)).toBeGreaterThan(0.2);
    expect(night.grade[2]).toBeGreaterThan(night.grade[0]);
    expect(night.grade[2]).toBeCloseTo(NIGHT_EXPOSURE, 6);
  });

  it('gets darker monotonically as the sun sets', () => {
    let previous = Infinity;
    for (let e = 40; e >= -20; e -= 1) {
      const value = luminance(sceneGrade(e, 1).grade);
      expect(value).toBeLessThanOrEqual(previous + 1e-9);
      previous = value;
    }
  });

  it('warms the light at sunset and greys it under overcast', () => {
    const dusk = sceneGrade(2, 1);
    expect(dusk.grade[0]).toBeGreaterThan(dusk.grade[2]);
    expect(goldenHour(2)).toBe(1);
    expect(goldenHour(30)).toBe(0);
    const overcast = sceneGrade(45, 0.35);
    expect(luminance(overcast.grade)).toBeLessThan(luminance(sceneGrade(45, 1).grade));
    expect(overcast.desaturate).toBeGreaterThan(0);
  });
});

describe('haze and cloud colours', () => {
  it('haze is milky in the haze preset and dark at night', () => {
    const clean = hazeColor(45, 0, 1);
    const milky = hazeColor(45, 1, 1);
    expect(milky[0]).toBeGreaterThan(clean[0]);
    expect(luminance(hazeColor(-30, 0, 1))).toBeLessThan(0.06);
  });

  it('sunlit cloud tops are brighter than their bases', () => {
    expect(luminance(cloudColor(45, 'top', 1))).toBeGreaterThan(luminance(cloudColor(45, 'bottom', 1)));
    expect(luminance(cloudColor(-30, 'top', 1))).toBeLessThan(0.05);
  });
});
