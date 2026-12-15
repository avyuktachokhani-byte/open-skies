/**
 * Where the sun is, from the NOAA Solar Calculator's algorithm (NOAA Global Monitoring
 * Laboratory, "General Solar Position Calculations", after Jean Meeus, Astronomical Algorithms).
 * Pure: no DOM, no Cesium. Accurate to about 0.01 degrees for years 1800-2100, far inside what
 * lighting or a sunrise time needs.
 *
 * The rendered sun is placed by Cesium itself (its SunLight, sky and globe shading use Cesium's
 * own planetary positions); this module answers the questions the game asks about it in
 * degrees and minutes: how high the sun is over the aircraft (dusk tint, shadows, night), and
 * when it rises and sets (the Time & weather panel). tests/unit/environment/solar.test.ts
 * checks both this and Cesium's sun against published ephemeris values.
 *
 * Conventions: times are Unix milliseconds (UTC); latitude north and longitude east positive,
 * degrees; azimuth clockwise from true north.
 */

const DEG = Math.PI / 180;
const MS_PER_DAY = 86_400_000;
const MINUTES_PER_DAY = 1440;
/** Julian Day of the Unix epoch (1970-01-01T00:00Z). */
const UNIX_EPOCH_JD = 2_440_587.5;
/** Julian Day of J2000.0. */
const J2000_JD = 2_451_545;
/** Sun's apparent zenith at sunrise / sunset: 90 deg + 34' refraction + 16' semi-diameter. */
const HORIZON_ZENITH_DEG = 90.833;

export interface SolarPosition {
  /** Degrees clockwise from true north, 0..360. */
  azimuthDeg: number;
  /** Degrees above the horizon, corrected for average atmospheric refraction. */
  elevationDeg: number;
  /** Degrees above the horizon without refraction (geometric). */
  geometricElevationDeg: number;
  /** Solar declination, degrees. */
  declinationDeg: number;
  /** Sun's apparent ecliptic longitude, degrees. */
  apparentLongitudeDeg: number;
  /** Apparent minus mean solar time, minutes. */
  equationOfTimeMin: number;
  /** Hour angle, degrees (negative before solar noon). */
  hourAngleDeg: number;
}

export interface SolarDay {
  /** UTC instant of solar noon (sun on the meridian), Unix ms. */
  noonMs: number;
  /** UTC instant of sunrise, Unix ms; null during polar night or midnight sun. */
  sunriseMs: number | null;
  sunsetMs: number | null;
  /** 'normal', or which polar condition prevents a sunrise / sunset on that day. */
  polar: 'normal' | 'polar-night' | 'midnight-sun';
}

function julianCentury(timeMs: number): number {
  const jd = timeMs / MS_PER_DAY + UNIX_EPOCH_JD;
  return (jd - J2000_JD) / 36_525;
}

function wrap360(degrees: number): number {
  return degrees - 360 * Math.floor(degrees / 360);
}

interface SunTerms {
  declinationDeg: number;
  apparentLongitudeDeg: number;
  equationOfTimeMin: number;
}

/** Declination, apparent longitude and equation of time at Julian century `t`. */
function sunTerms(t: number): SunTerms {
  const meanLongitude = wrap360(280.46646 + t * (36_000.76983 + t * 0.0003032));
  const meanAnomaly = 357.52911 + t * (35_999.05029 - 0.0001537 * t);
  const eccentricity = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
  const m = meanAnomaly * DEG;
  const centre =
    Math.sin(m) * (1.914602 - t * (0.004817 + 0.000014 * t)) +
    Math.sin(2 * m) * (0.019993 - 0.000101 * t) +
    Math.sin(3 * m) * 0.000289;
  const trueLongitude = meanLongitude + centre;
  const omega = (125.04 - 1934.136 * t) * DEG;
  const apparentLongitude = trueLongitude - 0.00569 - 0.00478 * Math.sin(omega);
  const meanObliquity = 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60;
  const obliquity = (meanObliquity + 0.00256 * Math.cos(omega)) * DEG;
  const declination = Math.asin(Math.sin(obliquity) * Math.sin(apparentLongitude * DEG));
  const y = Math.tan(obliquity / 2) ** 2;
  const l0 = meanLongitude * DEG;
  const equationOfTime =
    y * Math.sin(2 * l0) -
    2 * eccentricity * Math.sin(m) +
    4 * eccentricity * y * Math.sin(m) * Math.cos(2 * l0) -
    0.5 * y * y * Math.sin(4 * l0) -
    1.25 * eccentricity * eccentricity * Math.sin(2 * m);
  return {
    declinationDeg: declination / DEG,
    apparentLongitudeDeg: wrap360(apparentLongitude),
    equationOfTimeMin: (4 * equationOfTime) / DEG,
  };
}

/**
 * Average atmospheric refraction (degrees) at a geometric elevation, as in the NOAA calculator
 * (standard pressure and temperature).
 */
export function refractionDeg(elevationDeg: number): number {
  if (elevationDeg > 85) {
    return 0;
  }
  const tanE = Math.tan(elevationDeg * DEG);
  let arcSeconds: number;
  if (elevationDeg > 5) {
    arcSeconds = 58.1 / tanE - 0.07 / tanE ** 3 + 0.000086 / tanE ** 5;
  } else if (elevationDeg > -0.575) {
    arcSeconds = 1735 + elevationDeg * (-518.2 + elevationDeg * (103.4 + elevationDeg * (-12.79 + elevationDeg * 0.711)));
  } else {
    arcSeconds = -20.772 / tanE;
  }
  return arcSeconds / 3600;
}

/** The sun's position seen from a point on the Earth at an instant. */
export function solarPosition(timeMs: number, latDeg: number, lonDeg: number): SolarPosition {
  const terms = sunTerms(julianCentury(timeMs));
  const utcMinutes = wrapMinutes(timeMs / 60_000);
  const trueSolarMinutes = wrapMinutes(utcMinutes + terms.equationOfTimeMin + 4 * lonDeg);
  const hourAngle = trueSolarMinutes / 4 < 0 ? trueSolarMinutes / 4 + 180 : trueSolarMinutes / 4 - 180;

  const lat = latDeg * DEG;
  const dec = terms.declinationDeg * DEG;
  const ha = hourAngle * DEG;
  const cosZenith = clamp(Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(ha), -1, 1);
  const zenith = Math.acos(cosZenith);
  const geometricElevation = 90 - zenith / DEG;

  let azimuth: number;
  const denominator = Math.cos(lat) * Math.sin(zenith);
  if (Math.abs(denominator) < 1e-12) {
    // At a pole or with the sun in the zenith: azimuth follows the hour angle.
    azimuth = wrap360(hourAngle + 180);
  } else {
    const cosAz = clamp((Math.sin(lat) * Math.cos(zenith) - Math.sin(dec)) / denominator, -1, 1);
    const angle = Math.acos(cosAz) / DEG;
    azimuth = hourAngle > 0 ? wrap360(angle + 180) : wrap360(540 - angle);
  }

  return {
    azimuthDeg: azimuth,
    elevationDeg: geometricElevation + refractionDeg(geometricElevation),
    geometricElevationDeg: geometricElevation,
    declinationDeg: terms.declinationDeg,
    apparentLongitudeDeg: terms.apparentLongitudeDeg,
    equationOfTimeMin: terms.equationOfTimeMin,
    hourAngleDeg: hourAngle,
  };
}

/**
 * Solar noon, sunrise and sunset of the UTC calendar day that contains `dayMs`, at a place.
 * (For places far from Greenwich the local day differs; pass a time near the local noon to
 * get that day's events.)
 */
export function solarDay(dayMs: number, latDeg: number, lonDeg: number): SolarDay {
  const midnight = Math.floor(dayMs / MS_PER_DAY) * MS_PER_DAY;
  // Two passes: the second evaluates the sun's terms at the first estimate of each event.
  let noonMinutes = 720 - 4 * lonDeg - sunTerms(julianCentury(midnight + 720 * 60_000)).equationOfTimeMin;
  noonMinutes = 720 - 4 * lonDeg - sunTerms(julianCentury(midnight + noonMinutes * 60_000)).equationOfTimeMin;
  const noonMs = midnight + noonMinutes * 60_000;

  const event = (sign: -1 | 1): number | 'polar-night' | 'midnight-sun' => {
    let minutes = noonMinutes;
    for (let pass = 0; pass < 2; pass += 1) {
      const terms = sunTerms(julianCentury(midnight + minutes * 60_000));
      const lat = latDeg * DEG;
      const dec = terms.declinationDeg * DEG;
      const cosHa = Math.cos(HORIZON_ZENITH_DEG * DEG) / (Math.cos(lat) * Math.cos(dec)) - Math.tan(lat) * Math.tan(dec);
      if (cosHa > 1) {
        return 'polar-night';
      }
      if (cosHa < -1) {
        return 'midnight-sun';
      }
      const haDeg = Math.acos(cosHa) / DEG;
      minutes = 720 - 4 * (lonDeg - sign * haDeg) - terms.equationOfTimeMin;
    }
    return midnight + minutes * 60_000;
  };

  const sunrise = event(-1);
  const sunset = event(1);
  if (typeof sunrise === 'string' || typeof sunset === 'string') {
    return {
      noonMs,
      sunriseMs: null,
      sunsetMs: null,
      polar: typeof sunrise === 'string' ? sunrise : (sunset as 'polar-night' | 'midnight-sun'),
    };
  }
  return { noonMs, sunriseMs: sunrise, sunsetMs: sunset, polar: 'normal' };
}

function wrapMinutes(minutes: number): number {
  return minutes - MINUTES_PER_DAY * Math.floor(minutes / MINUTES_PER_DAY);
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

/**
 * How much daylight there is, 0 (night: sun more than 12 degrees below the horizon, nautical
 * dusk) .. 1 (day: sun 10 degrees or more above it), smooth in between. Drives the night
 * darkening and cloud brightness.
 */
export function daylightFactor(elevationDeg: number): number {
  const x = clamp((elevationDeg + 12) / 22, 0, 1);
  return x * x * (3 - 2 * x);
}
