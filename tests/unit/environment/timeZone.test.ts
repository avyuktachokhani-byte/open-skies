import { describe, expect, it } from 'vitest';
import { localClock } from '@/engine/world/sky/localTime';
import {
  describeZone,
  isOpenSea,
  nauticalOffsetHours,
  nauticalZoneId,
  zoneAt,
  zoneClock,
  zoneInstant,
  zoneOffsetMinutes,
  type LocalZone,
} from '@/engine/world/sky/timeZone';

const JANUARY = Date.UTC(2026, 0, 15, 12, 0);
const JULY = Date.UTC(2026, 6, 15, 12, 0);

/** UTC offsets in hours for January and July 2026 at a place. */
function offsets(latDeg: number, lonDeg: number): { zone: LocalZone; january: number; july: number } {
  const zone = zoneAt(latDeg, lonDeg, { utcMs: JANUARY });
  return { zone, january: zoneOffsetMinutes(zone, JANUARY) / 60, july: zoneOffsetMinutes(zone, JULY) / 60 };
}

describe('the time zone where the aircraft is', () => {
  it.each([
    // name, lat, lon, IANA zone, offset in January, offset in July (hours)
    ['Paris (daylight saving time)', 48.8566, 2.3522, 'Europe/Paris', 1, 2],
    ['New York (daylight saving time)', 40.7128, -74.006, 'America/New_York', -5, -4],
    ['London', 51.5007, -0.1246, 'Europe/London', 0, 1],
    ['Kolkata (half-hour zone)', 22.5726, 88.3639, 'Asia/Kolkata', 5.5, 5.5],
    ["St. John's, Newfoundland (half-hour zone with daylight saving)", 47.5615, -52.7126, 'America/St_Johns', -3.5, -2.5],
    ['Kathmandu (quarter-hour zone)', 27.7172, 85.324, 'Asia/Kathmandu', 5.75, 5.75],
    ['Sydney (southern summer time in January)', -33.8568, 151.2153, 'Australia/Sydney', 11, 10],
    ['Adelaide (half-hour, southern summer time)', -34.9285, 138.6007, 'Australia/Adelaide', 10.5, 9.5],
    ['Phoenix (no daylight saving)', 33.4484, -112.074, 'America/Phoenix', -7, -7],
    ['Tokyo', 35.6586, 139.7454, 'Asia/Tokyo', 9, 9],
    ['Kiritimati (east of 180 but UTC+14)', 1.8721, -157.4278, 'Pacific/Kiritimati', 14, 14],
    ['Apia, Samoa (west of the date line)', -13.8333, -171.7667, 'Pacific/Apia', 13, 13],
    ['Honolulu (east of the date line)', 21.3069, -157.8583, 'Pacific/Honolulu', -10, -10],
    ['Suva, Fiji', -18.1416, 178.4419, 'Pacific/Fiji', 12, 12],
  ] as const)('%s', (_name, latDeg, lonDeg, id, january, july) => {
    const result = offsets(latDeg, lonDeg);
    expect(result.zone).toMatchObject({ kind: 'civil', id });
    expect(result.january).toBe(january);
    expect(result.july).toBe(july);
  });

  it('dates either side of the date line differ by a day at the same instant', () => {
    const tonga = zoneAt(-21.1394, -175.2049, { utcMs: JANUARY });
    const hawaii = zoneAt(19.8968, -155.5828, { utcMs: JANUARY });
    const instant = Date.UTC(2026, 5, 21, 20, 0);
    expect(tonga.id).toBe('Pacific/Tongatapu');
    expect(zoneClock(tonga, instant).date).toBe('2026-06-22');
    expect(zoneClock(hawaii, instant).date).toBe('2026-06-21');
  });

  it('keeps nautical time over the open sea, also where the lookup stretches a coast zone out to sea', () => {
    // The e2e fixture world, mid-Atlantic.
    expect(offsets(10, -30)).toMatchObject({ zone: { kind: 'nautical', id: 'Etc/GMT+2' }, january: -2, july: -2 });
    // The lookup puts this Southern Ocean point in America/Punta_Arenas (UTC-3): it is open sea at 80 W.
    expect(offsets(-60, -80)).toMatchObject({ zone: { kind: 'nautical', id: 'Etc/GMT+5' }, january: -5 });
    // The lookup puts the North Pacific south of the Aleutians in America/Adak (UTC-10).
    expect(offsets(45, -170.5)).toMatchObject({ zone: { kind: 'nautical', id: 'Etc/GMT+11' }, january: -11 });
    // Either side of the 180th meridian in the open North Pacific: UTC+12 and UTC-12, a day apart.
    expect(offsets(30, 179.6)).toMatchObject({ zone: { id: 'Etc/GMT-12' }, january: 12 });
    expect(offsets(30, -179.6)).toMatchObject({ zone: { id: 'Etc/GMT+12' }, january: -12 });
    expect(isOpenSea(10, -30)).toBe(true);
    expect(isOpenSea(48.8566, 2.3522)).toBe(false);
  });

  it('keeps the zone of a small island that the ocean mask is too coarse to see when it is within an hour of nautical time', () => {
    // Santorini: open sea for the 1/16-degree mask, but Greek time (UTC+2 / +3), not UTC+2 all year.
    expect(offsets(36.4618, 25.3753)).toMatchObject({ zone: { kind: 'civil', id: 'Europe/Athens' }, january: 2, july: 3 });
  });

  it('names the nautical zones by longitude', () => {
    expect(nauticalOffsetHours(-30)).toBe(-2);
    expect(nauticalOffsetHours(7.4)).toBe(0);
    expect(nauticalOffsetHours(7.6)).toBe(1);
    expect(nauticalOffsetHours(-0.1)).toBe(0);
    expect(Object.is(nauticalOffsetHours(-0.1), -0)).toBe(false);
    expect(nauticalZoneId(-30)).toBe('Etc/GMT+2');
    expect(nauticalZoneId(150)).toBe('Etc/GMT-10');
    expect(nauticalZoneId(1)).toBe('Etc/GMT');
  });
});

describe('the local clock in a zone', () => {
  const paris = zoneAt(48.8566, 2.3522);
  const newfoundland = zoneAt(47.5615, -52.7126);

  it('reads the local date and time, across midnight and daylight saving time', () => {
    expect(zoneClock(paris, Date.UTC(2026, 0, 15, 13, 5))).toMatchObject({ date: '2026-01-15', minutes: 14 * 60 + 5, offsetMinutes: 60 });
    expect(zoneClock(paris, Date.UTC(2026, 6, 15, 23, 30))).toMatchObject({ date: '2026-07-16', minutes: 90, offsetMinutes: 120 });
    expect(zoneClock(newfoundland, Date.UTC(2026, 0, 15, 2, 0))).toMatchObject({ date: '2026-01-14', minutes: 22 * 60 + 30, offsetMinutes: -210 });
  });

  it('turns a local date and time back into the same instant', () => {
    for (const zone of [paris, newfoundland, zoneAt(-33.8568, 151.2153), zoneAt(1.8721, -157.4278), zoneAt(10, -30)]) {
      for (const date of ['2026-01-15', '2026-06-21', '2026-12-31']) {
        const instant = zoneInstant(zone, date, 9 * 60 + 41);
        const clock = zoneClock(zone, instant);
        expect(clock.date).toBe(date);
        expect(clock.minutes).toBeCloseTo(9 * 60 + 41, 6);
      }
    }
    expect(() => zoneInstant(paris, 'tomorrow', 0)).toThrow();
  });

  it('handles the hour skipped and the hour repeated by daylight saving changes', () => {
    // Paris, 29 March 2026: 02:00 jumps to 03:00. 02:30 does not exist: it is read on the old offset.
    const skipped = zoneInstant(paris, '2026-03-29', 150);
    expect(new Date(skipped).toISOString()).toBe('2026-03-29T01:30:00.000Z');
    expect(zoneClock(paris, skipped).minutes).toBe(210);
    // Paris, 25 October 2026: 03:00 goes back to 02:00. 02:30 happens twice: the first one.
    const repeated = zoneInstant(paris, '2026-10-25', 150);
    expect(new Date(repeated).toISOString()).toBe('2026-10-25T00:30:00.000Z');
    expect(zoneClock(paris, repeated)).toMatchObject({ date: '2026-10-25', minutes: 150, offsetMinutes: 120 });
  });

  it('falls back to mean solar time for a zone the browser does not know', () => {
    const solar: LocalZone = { kind: 'solar', id: null, lonDeg: -30 };
    const instant = Date.UTC(2026, 5, 21, 1, 30);
    expect(zoneClock(solar, instant)).toEqual(localClock(-30, instant));
    expect(zoneClock(solar, zoneInstant(solar, '2026-06-21', 600)).minutes).toBeCloseTo(600, 6);
  });

  it('describes the clock for the panel', () => {
    expect(describeZone(paris, 60)).toBe('Europe/Paris, UTC+1');
    expect(describeZone(newfoundland, -150)).toBe('America/St_Johns, UTC−2:30');
    expect(describeZone(zoneAt(10, -30), -120)).toBe('nautical zone, UTC−2');
    expect(describeZone({ kind: 'solar', id: null, lonDeg: -30 }, -120)).toBe('solar time at 30.0° W, UTC−2');
  });
});
