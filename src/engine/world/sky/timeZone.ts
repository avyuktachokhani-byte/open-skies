/**
 * Civil local time where the aircraft is: which time zone a point is in, and the clock there.
 *
 *   zoneAt(latDeg, lonDeg)              the zone: civil (IANA, e.g. Europe/Paris), nautical, or solar
 *   zoneClock(zone, utcMs)              local date, minutes after midnight and UTC offset (DST included)
 *   zoneInstant(zone, date, minutes)    the instant at which the local clock reads that
 *   describeZone(zone, offsetMinutes)   "Europe/Paris, UTC+1" / "nautical zone, UTC−2" / "solar time at 30.0° W, UTC−2"
 *
 * Which zone: @photostructure/tz-lookup (code CC0-1.0; its data is timezone-boundary-builder's
 * zones, from OpenStreetMap, ODbL), a 73 kB grid that works offline with no server. Measured
 * against the 70,233 GeoNames places of 5,000 people or more it gives the right UTC offset for
 * 99.3 % of them; the misses are near borders and on small islands (scratch measurements in the
 * ui-polish report). Its grid is coarse at sea: it stretches the zones of coasts and islands far
 * over the open ocean (Pacific/Auckland across the South Pacific, America/Adak across the North
 * Pacific, Atlantic/Reykjavik and America/Nuuk across the North Atlantic), which puts the clock
 * hours off for about 4 % of the open ocean. Ships there keep nautical time, UTC + one hour per 15
 * degrees of longitude, so over open sea (no land in the ocean mask within about 25 km, beyond the
 * 12 nm territorial sea) a looked-up zone whose time of day differs from the nautical zone's by more
 * than an hour is replaced by the nautical zone. The time of day is compared modulo 24 h, so the
 * island states west of the date line (Tonga, Samoa, Wallis, Kiribati) keep their own dates. The
 * ocean mask leaves out islands smaller than about 7 km (terrain/oceanMask.ts), which is why the
 * looked-up zone is kept when it is within an hour of nautical time.
 *
 * The offset for an instant comes from the browser's own time-zone database (Intl), so daylight
 * saving time and half- and quarter-hour zones are right for any date. When the browser does not
 * know a zone the local time falls back to mean solar time at the aircraft's longitude
 * (localTime.ts).
 *
 * Pure apart from the lazily built Intl formatters (cached per zone).
 */
import tzLookup from '@photostructure/tz-lookup';
import { openWaterLevel } from '../terrain/oceanMask';
import { describeSolarTime, formatUtcOffset, instantFromLocal, isoDate, localClock, type LocalClock } from './localTime';

export type ZoneKind = 'civil' | 'nautical' | 'solar';

export interface LocalZone {
  kind: ZoneKind;
  /** IANA zone name ('Europe/Paris', 'Etc/GMT+2' for a nautical zone); null for solar time. */
  id: string | null;
  /** The longitude solar time is reckoned from (solar zones), degrees east. */
  lonDeg: number;
}

const MS_PER_MINUTE = 60_000;
const MINUTES_PER_DAY = 1440;
/** Mask cells (1/16 degree, about 7 km north-south) searched for land around a point at sea. */
const SEA_SEARCH_CELLS = 3.5;
const CELL_DEG = 1 / 16;
/** Daylight-saving changes are looked for this far either side of a local time, ms. */
const TRANSITION_WINDOW_MS = 6 * 3_600_000;

function wrapLon(lonDeg: number): number {
  return lonDeg - 360 * Math.floor((lonDeg + 180) / 360);
}

/** The nautical zone's offset at a longitude, whole hours: -12..+12. */
export function nauticalOffsetHours(lonDeg: number): number {
  const hours = Math.round(wrapLon(lonDeg) / 15);
  return hours === 0 ? 0 : hours;
}

/** The IANA name of the nautical zone at a longitude (POSIX signs: Etc/GMT+2 is UTC−2). */
export function nauticalZoneId(lonDeg: number): string {
  const hours = nauticalOffsetHours(lonDeg);
  return hours === 0 ? 'Etc/GMT' : `Etc/GMT${hours > 0 ? '-' : '+'}${Math.abs(hours)}`;
}

/**
 * True over open water with no land in the ocean mask within about 25 km (the territorial sea
 * is 12 nm, 22 km): there ships keep nautical time.
 */
export function isOpenSea(latDeg: number, lonDeg: number): boolean {
  if (Math.abs(latDeg) > 89) {
    return false;
  }
  const lonCells = Math.min(SEA_SEARCH_CELLS / Math.max(Math.cos((latDeg * Math.PI) / 180), 0.05), 64);
  for (let dy = -SEA_SEARCH_CELLS; dy <= SEA_SEARCH_CELLS; dy += 1) {
    for (let dx = -lonCells; dx <= lonCells; dx += 1) {
      if (openWaterLevel(latDeg + dy * CELL_DEG, wrapLon(lonDeg + dx * CELL_DEG)) === null) {
        return false;
      }
    }
  }
  return true;
}

const formatters = new Map<string, Intl.DateTimeFormat | null>();

/** A formatter for a zone's wall-clock fields, or null when the browser does not know the zone. */
function formatterFor(zone: string): Intl.DateTimeFormat | null {
  let formatter = formatters.get(zone);
  if (formatter === undefined) {
    try {
      formatter = new Intl.DateTimeFormat('en-US', {
        timeZone: zone,
        hourCycle: 'h23',
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
        hour: 'numeric',
        minute: 'numeric',
        second: 'numeric',
      });
    } catch {
      formatter = null;
    }
    formatters.set(zone, formatter);
  }
  return formatter;
}

/** True when this browser can tell the time in `zone`. */
export function zoneSupported(zone: string): boolean {
  return formatterFor(zone) !== null;
}

/** Offset of a zone's wall clock from UTC at an instant, minutes (DST included). */
export function zoneOffsetMinutes(zone: LocalZone, utcMs: number): number {
  if (zone.id === null) {
    return localClock(zone.lonDeg, utcMs).offsetMinutes;
  }
  const formatter = formatterFor(zone.id);
  if (formatter === null) {
    return localClock(zone.lonDeg, utcMs).offsetMinutes;
  }
  const whole = Math.floor(utcMs / 1000) * 1000;
  const fields: Record<string, number> = {};
  for (const part of formatter.formatToParts(new Date(whole))) {
    if (part.type !== 'literal') {
      fields[part.type] = Number(part.value);
    }
  }
  const asUtc = Date.UTC(fields.year, fields.month - 1, fields.day, fields.hour % 24, fields.minute, fields.second);
  return Math.round((asUtc - whole) / MS_PER_MINUTE);
}

/** Smallest difference between two clock offsets as times of day (modulo 24 h), minutes. */
function timeOfDayDifference(a: number, b: number): number {
  const d = (((a - b) % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  return Math.min(d, MINUTES_PER_DAY - d);
}

/** True when two zones' clocks differ by more than an hour in time of day at either solstice month of a year. */
function clocksDiffer(a: string, b: string, year: number): boolean {
  const za: LocalZone = { kind: 'civil', id: a, lonDeg: 0 };
  const zb: LocalZone = { kind: 'civil', id: b, lonDeg: 0 };
  return [Date.UTC(year, 0, 15), Date.UTC(year, 6, 15)].some(
    (ms) => timeOfDayDifference(zoneOffsetMinutes(za, ms), zoneOffsetMinutes(zb, ms)) > 60,
  );
}

export interface ZoneOptions {
  /** Whether a point is open sea (injected for tests; default: the ocean mask, isOpenSea). */
  openSea?: (latDeg: number, lonDeg: number) => boolean;
  /** An instant in the year the zones are compared in (daylight saving rules change), Unix ms. Default: now. */
  utcMs?: number;
}

/**
 * The zone a point is in: the looked-up civil zone (its own Etc/GMT zones over water are nautical
 * zones too); over the open sea the nautical zone when the looked-up one is more than an hour
 * away from it (see the file comment); solar time when the browser does not know the zone.
 */
export function zoneAt(latDeg: number, lonDeg: number, options: ZoneOptions = {}): LocalZone {
  const lat = Math.min(Math.max(latDeg, -90), 90);
  const lon = wrapLon(lonDeg);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return { kind: 'solar', id: null, lonDeg: 0 };
  }
  let id: string;
  try {
    id = tzLookup(lat, lon);
  } catch {
    return { kind: 'solar', id: null, lonDeg: lon };
  }
  if (!zoneSupported(id)) {
    return { kind: 'solar', id: null, lonDeg: lon };
  }
  const nautical = nauticalZoneId(lon);
  if (id !== nautical && (options.openSea ?? isOpenSea)(lat, lon)) {
    const year = new Date(options.utcMs ?? Date.now()).getUTCFullYear();
    if (zoneSupported(nautical) && clocksDiffer(id, nautical, year)) {
      id = nautical;
    }
  }
  return { kind: id.startsWith('Etc/') ? 'nautical' : 'civil', id, lonDeg: lon };
}

/** Local date and time of day in a zone at an instant. */
export function zoneClock(zone: LocalZone, utcMs: number): LocalClock {
  if (zone.id === null) {
    return localClock(zone.lonDeg, utcMs);
  }
  const offset = zoneOffsetMinutes(zone, utcMs);
  const local = new Date(utcMs + offset * MS_PER_MINUTE);
  const minutes = local.getUTCHours() * 60 + local.getUTCMinutes() + local.getUTCSeconds() / 60 + local.getUTCMilliseconds() / 60_000;
  return { date: isoDate(local), minutes, offsetMinutes: offset };
}

/**
 * The instant at which the clock in a zone reads `minutes` after midnight on `date`. A time that
 * does not exist (skipped when the clocks go forward) gives the instant the same number of
 * minutes after midnight on the offset in force before the change, which the clock then shows an
 * hour later; a time that happens twice (clocks go back) gives the first.
 */
export function zoneInstant(zone: LocalZone, date: string, minutes: number): number {
  if (zone.id === null) {
    return instantFromLocal(zone.lonDeg, date, minutes);
  }
  // instantFromLocal at longitude 0 is the wall-clock reading as if it were UTC (and checks the date).
  const wall = instantFromLocal(0, date, Math.min(Math.max(minutes, 0), MINUTES_PER_DAY - 1e-6));
  const guess = wall - zoneOffsetMinutes(zone, wall) * MS_PER_MINUTE;
  // The offsets in force a few hours either side (a zone changes its offset at most once in that time).
  const before = zoneOffsetMinutes(zone, guess - TRANSITION_WINDOW_MS);
  const after = zoneOffsetMinutes(zone, guess + TRANSITION_WINDOW_MS);
  const candidates = [wall - before * MS_PER_MINUTE, wall - after * MS_PER_MINUTE].sort((a, b) => a - b);
  for (const candidate of candidates) {
    if (candidate + zoneOffsetMinutes(zone, candidate) * MS_PER_MINUTE === wall) {
      return candidate;
    }
  }
  // In a gap: keep the offset before the change.
  return wall - before * MS_PER_MINUTE;
}

/** How the panel names the clock: "Europe/Paris, UTC+1", "nautical zone, UTC−2", "solar time at 30.0° W, UTC−2". */
export function describeZone(zone: LocalZone, offsetMinutes: number): string {
  const offset = formatUtcOffset(offsetMinutes);
  switch (zone.kind) {
    case 'civil':
      return `${zone.id ?? ''}, ${offset}`;
    case 'nautical':
      return `nautical zone, ${offset}`;
    case 'solar':
      return `${describeSolarTime(zone.lonDeg).replace(/^Solar/, 'solar')}, ${offset}`;
  }
}
