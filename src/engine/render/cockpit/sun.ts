/**
 * Where the sun is, for lighting the cockpit interior. Pure (no DOM, no Cesium, no three.js),
 * unit-tested in tests/unit/cockpit/sun.test.ts.
 *
 * Low-precision solar position after the NOAA / Astronomical Almanac algorithm (accurate to
 * about 0.1 degree between 1950 and 2050, far finer than lighting needs): declination and
 * Greenwich hour angle from the date, turned into a unit vector in ECEF. The sun is far enough
 * away that the direction is the same everywhere on Earth (parallax ~0.0024 degrees).
 */
import type { Vec3 } from '@/sim/types';

const DEG = Math.PI / 180;
const MS_PER_DAY = 86_400_000;
/** Unix time of the J2000.0 epoch, 2000-01-01T12:00:00Z. */
const J2000_MS = Date.UTC(2000, 0, 1, 12, 0, 0);

/** Unit vector from the Earth's centre towards the sun, in ECEF, for a UTC instant (ms since 1970). */
export function sunDirectionEcef(utcMs: number, out: Vec3 = [0, 0, 0]): Vec3 {
  const n = (utcMs - J2000_MS) / MS_PER_DAY;
  // Mean longitude and mean anomaly of the sun, degrees.
  const meanLongitude = 280.46 + 0.9856474 * n;
  const meanAnomaly = (357.528 + 0.9856003 * n) * DEG;
  const eclipticLongitude =
    (meanLongitude + 1.915 * Math.sin(meanAnomaly) + 0.02 * Math.sin(2 * meanAnomaly)) * DEG;
  const obliquity = (23.439 - 0.0000004 * n) * DEG;
  // Right ascension and declination.
  const rightAscension = Math.atan2(Math.cos(obliquity) * Math.sin(eclipticLongitude), Math.cos(eclipticLongitude));
  const declination = Math.asin(Math.sin(obliquity) * Math.sin(eclipticLongitude));
  // Greenwich mean sidereal time, degrees.
  const gmst = (280.46061837 + 360.98564736629 * n) * DEG;
  // Longitude of the sub-solar point: the sun's right ascension minus the sidereal angle.
  const subSolarLongitude = rightAscension - gmst;
  const cosDec = Math.cos(declination);
  out[0] = cosDec * Math.cos(subSolarLongitude);
  out[1] = cosDec * Math.sin(subSolarLongitude);
  out[2] = Math.sin(declination);
  return out;
}

/**
 * Elevation of the sun above the local horizon at a point, radians.
 * @param up the local up (ellipsoid normal) at the point, ECEF unit vector.
 */
export function sunElevation(sunEcef: Readonly<Vec3>, up: Readonly<Vec3>): number {
  const sine = sunEcef[0] * up[0] + sunEcef[1] * up[1] + sunEcef[2] * up[2];
  return Math.asin(Math.min(Math.max(sine, -1), 1));
}
