/**
 * Unit conversion and display formatting.
 *
 * The simulation is SI throughout (metres, seconds, kilograms, radians). Everything a person
 * reads or types goes through this file at the UI edge.
 */

/** Exact by definition. */
export const METRES_PER_FOOT = 0.3048;
export const METRES_PER_NAUTICAL_MILE = 1852;
export const METRES_PER_STATUTE_MILE = 1609.344;
export const KG_PER_POUND = 0.45359237;
export const SECONDS_PER_HOUR = 3600;

export const MS_PER_KNOT = METRES_PER_NAUTICAL_MILE / SECONDS_PER_HOUR;
export const MS_PER_KMH = 1000 / SECONDS_PER_HOUR;
export const MS_PER_MPH = METRES_PER_STATUTE_MILE / SECONDS_PER_HOUR;
export const MS_PER_FPM = METRES_PER_FOOT / 60;

export const msToKnots = (ms: number): number => ms / MS_PER_KNOT;
export const knotsToMs = (kt: number): number => kt * MS_PER_KNOT;
export const msToKmh = (ms: number): number => ms / MS_PER_KMH;
export const kmhToMs = (kmh: number): number => kmh * MS_PER_KMH;
export const msToMph = (ms: number): number => ms / MS_PER_MPH;
export const mphToMs = (mph: number): number => mph * MS_PER_MPH;
export const knotsToKmh = (kt: number): number => (kt * MS_PER_KNOT) / MS_PER_KMH;
export const kmhToKnots = (kmh: number): number => (kmh * MS_PER_KMH) / MS_PER_KNOT;
export const knotsToMph = (kt: number): number => (kt * MS_PER_KNOT) / MS_PER_MPH;
export const mphToKnots = (mph: number): number => (mph * MS_PER_MPH) / MS_PER_KNOT;
export const kmhToMph = (kmh: number): number => (kmh * MS_PER_KMH) / MS_PER_MPH;
export const mphToKmh = (mph: number): number => (mph * MS_PER_MPH) / MS_PER_KMH;

export const metresToFeet = (m: number): number => m / METRES_PER_FOOT;
export const feetToMetres = (ft: number): number => ft * METRES_PER_FOOT;
export const metresToNauticalMiles = (m: number): number => m / METRES_PER_NAUTICAL_MILE;
export const nauticalMilesToMetres = (nm: number): number => nm * METRES_PER_NAUTICAL_MILE;
export const metresToStatuteMiles = (m: number): number => m / METRES_PER_STATUTE_MILE;
export const statuteMilesToMetres = (mi: number): number => mi * METRES_PER_STATUTE_MILE;

export const msToFpm = (ms: number): number => ms / MS_PER_FPM;
export const fpmToMs = (fpm: number): number => fpm * MS_PER_FPM;

export const kgToPounds = (kg: number): number => kg / KG_PER_POUND;
export const poundsToKg = (lb: number): number => lb * KG_PER_POUND;

export const degToRad = (deg: number): number => (deg * Math.PI) / 180;
export const radToDeg = (rad: number): number => (rad * 180) / Math.PI;

/**
 * Display unit systems selectable in the settings:
 *  - aviation: knots, feet, feet per minute, nautical miles, kilograms
 *  - metric:   km/h, metres, metres per second, kilometres, kilograms
 *  - imperial: mph, feet, feet per minute, statute miles, pounds
 */
export type UnitSystem = 'aviation' | 'metric' | 'imperial';
export const UNIT_SYSTEMS: readonly UnitSystem[] = ['aviation', 'metric', 'imperial'];

export interface UnitLabels {
  speed: string;
  altitude: string;
  verticalSpeed: string;
  distance: string;
  mass: string;
}

const LABELS: Record<UnitSystem, UnitLabels> = {
  aviation: { speed: 'kt', altitude: 'ft', verticalSpeed: 'fpm', distance: 'nm', mass: 'kg' },
  metric: { speed: 'km/h', altitude: 'm', verticalSpeed: 'm/s', distance: 'km', mass: 'kg' },
  imperial: { speed: 'mph', altitude: 'ft', verticalSpeed: 'fpm', distance: 'mi', mass: 'lb' },
};

export function unitLabels(system: UnitSystem): UnitLabels {
  return LABELS[system];
}

/** Speed in the system's unit (kt, km/h or mph) from metres per second. */
export function speedInUnits(ms: number, system: UnitSystem): number {
  return system === 'aviation' ? msToKnots(ms) : system === 'metric' ? msToKmh(ms) : msToMph(ms);
}

/** Metres per second from a speed in the system's unit. */
export function speedFromUnits(value: number, system: UnitSystem): number {
  return system === 'aviation' ? knotsToMs(value) : system === 'metric' ? kmhToMs(value) : mphToMs(value);
}

/** Altitude / height in the system's unit (ft or m) from metres. */
export function altitudeInUnits(m: number, system: UnitSystem): number {
  return system === 'metric' ? m : metresToFeet(m);
}

/** Metres from an altitude in the system's unit. */
export function altitudeFromUnits(value: number, system: UnitSystem): number {
  return system === 'metric' ? value : feetToMetres(value);
}

/** Vertical speed in the system's unit (fpm or m/s) from metres per second. */
export function verticalSpeedInUnits(ms: number, system: UnitSystem): number {
  return system === 'metric' ? ms : msToFpm(ms);
}

/** Distance in the system's unit (nm, km or statute miles) from metres. */
export function distanceInUnits(m: number, system: UnitSystem): number {
  return system === 'aviation' ? metresToNauticalMiles(m) : system === 'metric' ? m / 1000 : metresToStatuteMiles(m);
}

/** Mass in the system's unit (kg or lb) from kilograms. */
export function massInUnits(kg: number, system: UnitSystem): number {
  return system === 'imperial' ? kgToPounds(kg) : kg;
}

/** Fixed-decimals number with thousands separators ("12,345"), independent of the browser locale. */
export function formatNumber(value: number, decimals = 0): string {
  if (!Number.isFinite(value)) return '--';
  const fixed = Math.abs(value).toFixed(decimals);
  const dot = fixed.indexOf('.');
  const whole = dot === -1 ? fixed : fixed.slice(0, dot);
  const fraction = dot === -1 ? '' : fixed.slice(dot);
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const isZero = Number(fixed) === 0;
  return `${value < 0 && !isZero ? '-' : ''}${grouped}${fraction}`;
}

/** "124 kt", "230 km/h", "143 mph". */
export function formatSpeed(ms: number, system: UnitSystem, decimals = 0): string {
  return `${formatNumber(speedInUnits(ms, system), decimals)} ${LABELS[system].speed}`;
}

/** "8,500 ft", "2,591 m". */
export function formatAltitude(m: number, system: UnitSystem, decimals = 0): string {
  return `${formatNumber(altitudeInUnits(m, system), decimals)} ${LABELS[system].altitude}`;
}

/**
 * Signed vertical speed: "+730 fpm", "-3.7 m/s". Feet per minute are shown to the nearest
 * `fpmStep` (instruments read in tens), metres per second to one decimal.
 */
export function formatVerticalSpeed(ms: number, system: UnitSystem, fpmStep = 10): string {
  if (!Number.isFinite(ms)) return `-- ${LABELS[system].verticalSpeed}`;
  const value = system === 'metric' ? Math.round(ms * 10) / 10 : Math.round(msToFpm(ms) / fpmStep) * fpmStep;
  const sign = value > 0 ? '+' : '';
  return `${sign}${formatNumber(value, system === 'metric' ? 1 : 0)} ${LABELS[system].verticalSpeed}`;
}

/** "12.4 nm", "23.0 km", "14.3 mi"; whole numbers from 100 upwards. */
export function formatDistance(m: number, system: UnitSystem): string {
  const value = distanceInUnits(m, system);
  return `${formatNumber(value, Math.abs(value) >= 100 ? 0 : 1)} ${LABELS[system].distance}`;
}

/** "1,157 kg", "2,551 lb". */
export function formatMass(kg: number, system: UnitSystem): string {
  return `${formatNumber(massInUnits(kg, system), 0)} ${LABELS[system].mass}`;
}

/** Three-digit compass heading, "007", "360" for north. */
export function formatHeading(deg: number): string {
  if (!Number.isFinite(deg)) return '---';
  const rounded = Math.round((((deg % 360) + 360) % 360)) % 360;
  return (rounded === 0 ? 360 : rounded).toString().padStart(3, '0');
}

/** "M 0.78" */
export function formatMach(mach: number): string {
  return Number.isFinite(mach) ? `M ${mach.toFixed(2)}` : 'M --';
}

/** "4.5 G": normal load factor, one decimal (the same in every unit system). */
export function formatLoadFactor(g: number): string {
  if (!Number.isFinite(g)) return '-- G';
  const text = g.toFixed(1);
  return `${text === '-0.0' ? '0.0' : text} G`;
}

/** "α 12°": angle of attack, whole degrees (the same in every unit system). */
export function formatAoa(deg: number): string {
  if (!Number.isFinite(deg)) return 'α --°';
  const rounded = Math.round(deg);
  return `α ${rounded === 0 ? 0 : rounded}°`;
}
