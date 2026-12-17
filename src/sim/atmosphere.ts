/**
 * International Standard Atmosphere (ISO 2533 / US Standard Atmosphere 1976) and airspeed
 * conversions. Pure functions, no allocation when an output object is supplied.
 *
 * Layers (geopotential altitude): troposphere to 11 km (-6.5 K/km), isothermal lower
 * stratosphere to 20 km (216.65 K), then +1.0 K/km to 32 km and +2.8 K/km to 47 km. Altitudes
 * outside [-5 km, 47 km] are clamped to that range. The model is exact to the published tables
 * over the 0-20 km range the aircraft can reach.
 *
 * `isaDeltaK` shifts the temperature at every altitude by a constant (an "ISA + 15" day) while
 * the pressure stays the standard pressure for the altitude, so density = p / (R (T_isa + delta)).
 */

export const ISA_SEA_LEVEL_TEMPERATURE_K = 288.15;
export const ISA_SEA_LEVEL_PRESSURE_PA = 101325;
/** Specific gas constant of dry air, J/(kg K). */
export const AIR_GAS_CONSTANT = 287.05287;
export const AIR_GAMMA = 1.4;
/** Standard gravity, m/s^2. */
export const STANDARD_GRAVITY = 9.80665;
export const ISA_SEA_LEVEL_DENSITY = ISA_SEA_LEVEL_PRESSURE_PA / (AIR_GAS_CONSTANT * ISA_SEA_LEVEL_TEMPERATURE_K);
export const ISA_SEA_LEVEL_SOUND_SPEED = Math.sqrt(AIR_GAMMA * AIR_GAS_CONSTANT * ISA_SEA_LEVEL_TEMPERATURE_K);

/** Earth radius used by the standard atmosphere to convert geometric to geopotential altitude, m. */
const ISA_EARTH_RADIUS_M = 6356766;
const GMR = STANDARD_GRAVITY / AIR_GAS_CONSTANT; // K/m

const TROPOPAUSE_M = 11000;
const TROPOSPHERE_LAPSE = -0.0065;
const TROPOPAUSE_TEMPERATURE_K = ISA_SEA_LEVEL_TEMPERATURE_K + TROPOSPHERE_LAPSE * TROPOPAUSE_M; // 216.65
const TROPOPAUSE_PRESSURE_PA =
  ISA_SEA_LEVEL_PRESSURE_PA * Math.pow(TROPOPAUSE_TEMPERATURE_K / ISA_SEA_LEVEL_TEMPERATURE_K, -GMR / TROPOSPHERE_LAPSE);
const LAYER2_BASE_M = 20000;
const LAYER2_LAPSE = 0.001;
const LAYER2_BASE_PRESSURE_PA =
  TROPOPAUSE_PRESSURE_PA * Math.exp((-GMR * (LAYER2_BASE_M - TROPOPAUSE_M)) / TROPOPAUSE_TEMPERATURE_K);
const LAYER3_BASE_M = 32000;
const LAYER3_LAPSE = 0.0028;
const LAYER3_BASE_TEMPERATURE_K = TROPOPAUSE_TEMPERATURE_K + LAYER2_LAPSE * (LAYER3_BASE_M - LAYER2_BASE_M); // 228.65
const LAYER3_BASE_PRESSURE_PA =
  LAYER2_BASE_PRESSURE_PA * Math.pow(LAYER3_BASE_TEMPERATURE_K / TROPOPAUSE_TEMPERATURE_K, -GMR / LAYER2_LAPSE);
const MIN_GEOPOTENTIAL_M = -5000;
const MAX_GEOPOTENTIAL_M = 47000;

export interface Atmosphere {
  /** Static air temperature, K. */
  temperatureK: number;
  /** Static pressure, Pa. */
  pressurePa: number;
  /** Density, kg/m^3. */
  densityKgM3: number;
  /** Speed of sound, m/s. */
  speedOfSoundMs: number;
}

/** Geopotential altitude (m) for a geometric altitude above mean sea level (m). */
export function geopotentialAltitude(altMslM: number): number {
  return (ISA_EARTH_RADIUS_M * altMslM) / (ISA_EARTH_RADIUS_M + altMslM);
}

/**
 * Standard atmosphere at a geometric altitude above mean sea level.
 * @param altMslM  geometric altitude above MSL, metres
 * @param isaDeltaK  temperature deviation from standard, kelvin
 * @param out  optional object to fill (avoids allocation)
 */
export function isaAtmosphere(altMslM: number, isaDeltaK = 0, out?: Atmosphere): Atmosphere {
  let h = geopotentialAltitude(altMslM);
  if (h < MIN_GEOPOTENTIAL_M) h = MIN_GEOPOTENTIAL_M;
  else if (h > MAX_GEOPOTENTIAL_M) h = MAX_GEOPOTENTIAL_M;
  let t: number;
  let p: number;
  if (h <= TROPOPAUSE_M) {
    t = ISA_SEA_LEVEL_TEMPERATURE_K + TROPOSPHERE_LAPSE * h;
    p = ISA_SEA_LEVEL_PRESSURE_PA * Math.pow(t / ISA_SEA_LEVEL_TEMPERATURE_K, -GMR / TROPOSPHERE_LAPSE);
  } else if (h <= LAYER2_BASE_M) {
    t = TROPOPAUSE_TEMPERATURE_K;
    p = TROPOPAUSE_PRESSURE_PA * Math.exp((-GMR * (h - TROPOPAUSE_M)) / TROPOPAUSE_TEMPERATURE_K);
  } else if (h <= LAYER3_BASE_M) {
    t = TROPOPAUSE_TEMPERATURE_K + LAYER2_LAPSE * (h - LAYER2_BASE_M);
    p = LAYER2_BASE_PRESSURE_PA * Math.pow(t / TROPOPAUSE_TEMPERATURE_K, -GMR / LAYER2_LAPSE);
  } else {
    t = LAYER3_BASE_TEMPERATURE_K + LAYER3_LAPSE * (h - LAYER3_BASE_M);
    p = LAYER3_BASE_PRESSURE_PA * Math.pow(t / LAYER3_BASE_TEMPERATURE_K, -GMR / LAYER3_LAPSE);
  }
  let actual = t + isaDeltaK;
  if (actual < 150) actual = 150;
  const o = out ?? { temperatureK: 0, pressurePa: 0, densityKgM3: 0, speedOfSoundMs: 0 };
  o.temperatureK = actual;
  o.pressurePa = p;
  o.densityKgM3 = p / (AIR_GAS_CONSTANT * actual);
  o.speedOfSoundMs = Math.sqrt(AIR_GAMMA * AIR_GAS_CONSTANT * actual);
  return o;
}

/**
 * Impact (pitot minus static) pressure divided by static pressure for a Mach number:
 * isentropic below Mach 1, Rayleigh's pitot formula above.
 */
function impactPressureRatio(mach: number): number {
  const m2 = mach * mach;
  if (mach <= 1) return Math.pow(1 + 0.2 * m2, 3.5) - 1;
  return (166.92158 * m2 * m2 * m2 * mach) / Math.pow(7 * m2 - 1, 2.5) - 1;
}

/**
 * Calibrated airspeed (m/s) from Mach number and static pressure: the speed that would give
 * the same pitot impact pressure at sea level in the standard atmosphere. This is what an
 * airspeed indicator shows (instrument and position error aside).
 */
export function casFromMach(mach: number, pressurePa: number): number {
  if (mach <= 0) return 0;
  const qc = pressurePa * impactPressureRatio(mach);
  const x = qc / ISA_SEA_LEVEL_PRESSURE_PA;
  // Above 661.5 kt the sea-level pitot itself is supersonic: invert Rayleigh's formula instead.
  if (x > SONIC_IMPACT_RATIO) return ISA_SEA_LEVEL_SOUND_SPEED * supersonicPitotMach(x + 1);
  // Subsonic inversion, exact up to the 661.5 kt where sea-level CAS reaches Mach 1.
  return ISA_SEA_LEVEL_SOUND_SPEED * Math.sqrt(5 * (Math.pow(x + 1, 2 / 7) - 1));
}

/**
 * Mach number that produces the given calibrated airspeed (m/s) at a static pressure: isentropic
 * while both the sea-level reference and the flight condition are subsonic, Rayleigh's pitot
 * formula (inverted by Newton's method) where either is supersonic.
 */
export function machFromCas(casMs: number, pressurePa: number): number {
  if (casMs <= 0) return 0;
  const r = casMs / ISA_SEA_LEVEL_SOUND_SPEED;
  const qc = r <= 1 ? ISA_SEA_LEVEL_PRESSURE_PA * (Math.pow(1 + 0.2 * r * r, 3.5) - 1) : ISA_SEA_LEVEL_PRESSURE_PA * impactPressureRatio(r);
  if (qc / pressurePa > SONIC_IMPACT_RATIO) return supersonicPitotMach(qc / pressurePa + 1);
  return Math.sqrt(5 * (Math.pow(qc / pressurePa + 1, 2 / 7) - 1));
}

/** Impact pressure over static pressure at exactly Mach 1: 1.2^3.5 - 1. */
const SONIC_IMPACT_RATIO = Math.pow(1.2, 3.5) - 1;

/**
 * Supersonic Mach number whose Rayleigh pitot pressure ratio pt2/p equals `ratio` (> 1.2^3.5):
 * Newton's method on 166.92158 M^7 / (7 M^2 - 1)^2.5, which rises monotonically for M >= 1.
 */
function supersonicPitotMach(ratio: number): number {
  let m = Math.max(1, Math.sqrt(5 * (Math.pow(ratio, 2 / 7) - 1)));
  for (let i = 0; i < 20; i++) {
    const m2 = m * m;
    const b = 7 * m2 - 1;
    const f = (166.92158 * m2 * m2 * m2 * m) / Math.pow(b, 2.5) - ratio;
    const df = (166.92158 * m2 * m2 * m2 * (14 * m2 - 7)) / Math.pow(b, 3.5);
    const step = f / df;
    m -= step;
    if (m < 1) m = 1;
    if (Math.abs(step) < 1e-12 * m) break;
  }
  return m;
}

const scratch: Atmosphere = { temperatureK: 0, pressurePa: 0, densityKgM3: 0, speedOfSoundMs: 0 };

/** Calibrated airspeed (m/s) for a true airspeed at a geometric MSL altitude. */
export function casFromTas(tasMs: number, altMslM: number, isaDeltaK = 0): number {
  isaAtmosphere(altMslM, isaDeltaK, scratch);
  return casFromMach(tasMs / scratch.speedOfSoundMs, scratch.pressurePa);
}

/** True airspeed (m/s) for a calibrated airspeed at a geometric MSL altitude. */
export function tasFromCas(casMs: number, altMslM: number, isaDeltaK = 0): number {
  isaAtmosphere(altMslM, isaDeltaK, scratch);
  return machFromCas(casMs, scratch.pressurePa) * scratch.speedOfSoundMs;
}

/** Equivalent airspeed (m/s): TAS scaled by the square root of the density ratio. */
export function easFromTas(tasMs: number, densityKgM3: number): number {
  return tasMs * Math.sqrt(densityKgM3 / ISA_SEA_LEVEL_DENSITY);
}

/** Mach number for a true airspeed at a geometric MSL altitude. */
export function machFromTas(tasMs: number, altMslM: number, isaDeltaK = 0): number {
  isaAtmosphere(altMslM, isaDeltaK, scratch);
  return tasMs / scratch.speedOfSoundMs;
}
