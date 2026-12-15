import { describe, expect, it } from 'vitest';
import {
  describeSolarTime,
  formatClock,
  formatUtcOffset,
  instantFromLocal,
  localClock,
  solarOffsetMinutes,
} from '@/engine/world/sky/localTime';
import { solarDay } from '@/engine/world/sky/solar';

describe('mean solar time', () => {
  it('is UTC plus 4 minutes per degree east', () => {
    expect(solarOffsetMinutes(0)).toBe(0);
    expect(solarOffsetMinutes(15)).toBe(60);
    expect(solarOffsetMinutes(-30)).toBe(-120);
    expect(solarOffsetMinutes(2.35)).toBe(9);
    // Longitudes outside -180..180 wrap.
    expect(solarOffsetMinutes(350)).toBe(-40);
  });

  it('reads the local date and time, across midnight', () => {
    const clock = localClock(-30, Date.UTC(2026, 5, 21, 1, 30));
    expect(clock.date).toBe('2026-06-20');
    expect(clock.minutes).toBeCloseTo(23 * 60 + 30, 6);
    expect(clock.offsetMinutes).toBe(-120);
    expect(localClock(139.7, Date.UTC(2026, 0, 1, 20, 0)).date).toBe('2026-01-02');
  });

  it('turns a local date and time back into the same instant', () => {
    for (const lon of [-157.8, -30, 0, 2.35, 139.7, 179.9]) {
      const instant = instantFromLocal(lon, '2026-03-15', 9 * 60 + 41);
      const clock = localClock(lon, instant);
      expect(clock.date).toBe('2026-03-15');
      expect(clock.minutes).toBeCloseTo(9 * 60 + 41, 6);
    }
    expect(() => instantFromLocal(0, 'tomorrow', 0)).toThrow();
  });

  it('puts the sun near its highest at 12:00 solar time (within the equation of time)', () => {
    for (const lon of [-120, -30, 0, 45, 150]) {
      const noon = instantFromLocal(lon, '2026-04-15', 12 * 60);
      const day = solarDay(noon, 40, lon);
      // Equation of time on 15 April is about 0 to +0.5 min; allow the rounding of the offset too.
      expect(Math.abs(day.noonMs - noon) / 60_000).toBeLessThan(2);
    }
  });

  it('formats for the panel', () => {
    expect(formatClock(0)).toBe('00:00');
    expect(formatClock(13 * 60 + 5.9)).toBe('13:05');
    expect(formatClock(1440 + 61)).toBe('01:01');
    expect(formatUtcOffset(0)).toBe('UTC');
    expect(formatUtcOffset(-120)).toBe('UTC−2');
    expect(formatUtcOffset(9)).toBe('UTC+0:09');
    expect(describeSolarTime(-30)).toBe('Solar time at 30.0° W');
    expect(describeSolarTime(2.35)).toBe('Solar time at 2.4° E');
  });
});
