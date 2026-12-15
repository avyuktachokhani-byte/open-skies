/**
 * Local time at a point on the Earth: mean solar time, UTC + 4 minutes per degree of longitude
 * east. Pure.
 *
 * The game has no time-zone boundary data (it would be a multi-megabyte download), so it tells
 * local time by the sun rather than by the civil clock, and the panel says so ("Solar time at
 * 2.3° E"). Solar noon is then always near 12:00, which is what the time-of-day slider is for;
 * civil time can differ from it by an hour or more (zones are wide, and daylight saving).
 */

const MS_PER_MINUTE = 60_000;
const MINUTES_PER_DAY = 1440;

function wrapLon(lonDeg: number): number {
  return lonDeg - 360 * Math.floor((lonDeg + 180) / 360);
}

/** Offset of mean solar time from UTC at a longitude, minutes (rounded to the minute). */
export function solarOffsetMinutes(lonDeg: number): number {
  return Math.round(wrapLon(lonDeg) * 4);
}

export interface LocalClock {
  /** 'YYYY-MM-DD'. */
  date: string;
  /** Minutes after local midnight, with fractions. */
  minutes: number;
  offsetMinutes: number;
}

/** Local (mean solar) date and time of day at a longitude at an instant. */
export function localClock(lonDeg: number, utcMs: number): LocalClock {
  const offset = solarOffsetMinutes(lonDeg);
  const local = new Date(utcMs + offset * MS_PER_MINUTE);
  const minutes = local.getUTCHours() * 60 + local.getUTCMinutes() + local.getUTCSeconds() / 60;
  return { date: isoDate(local), minutes, offsetMinutes: offset };
}

/** The instant at which local (mean solar) time at a longitude reads `minutes` after midnight on `date`. */
export function instantFromLocal(lonDeg: number, date: string, minutes: number): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (match === null) {
    throw new Error(`Not a date: ${date}`);
  }
  const clamped = Math.min(Math.max(minutes, 0), MINUTES_PER_DAY - 1e-6);
  const asUtc = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) + clamped * MS_PER_MINUTE;
  return asUtc - solarOffsetMinutes(lonDeg) * MS_PER_MINUTE;
}

/** 'YYYY-MM-DD' of a Date's UTC fields. */
export function isoDate(date: Date): string {
  const y = date.getUTCFullYear();
  const m = date.getUTCMonth() + 1;
  const d = date.getUTCDate();
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** 'HH:MM' for minutes after midnight (wraps at 24 h). */
export function formatClock(minutes: number): string {
  const total = ((Math.floor(minutes) % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/** 'UTC+5:30', 'UTC-3', 'UTC' for an offset in minutes. */
export function formatUtcOffset(offsetMinutes: number): string {
  if (offsetMinutes === 0) {
    return 'UTC';
  }
  const sign = offsetMinutes > 0 ? '+' : '−';
  const abs = Math.abs(offsetMinutes);
  const hours = Math.floor(abs / 60);
  const minutes = abs % 60;
  return `UTC${sign}${hours}${minutes === 0 ? '' : `:${String(minutes).padStart(2, '0')}`}`;
}

/** How the panel names the time basis: "Solar time at 2.3° E". */
export function describeSolarTime(lonDeg: number): string {
  const lon = wrapLon(lonDeg);
  return `Solar time at ${Math.abs(lon).toFixed(1)}° ${lon < 0 ? 'W' : 'E'}`;
}
