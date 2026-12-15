/**
 * Sun position against published ephemeris values.
 *
 * References (independent of the NOAA formulas under test):
 *  - NREL Solar Position Algorithm, Reda & Andreas 2004 (NREL/TP-560-34302), Appendix A.5 test
 *    case: 2003-10-17 12:30:30 (UTC-7) at 39.742476 N, 105.1786 W, 1830.14 m, 820 mbar, 11 C,
 *    delta T 67 s -> topocentric zenith 50.11162 deg, azimuth 194.34024 deg, geocentric
 *    declination -9.31434 deg, equation of time 14.641503 min.
 *  - Meeus, Astronomical Algorithms (2nd ed.), Example 25.a (1992-10-13 0h TD): apparent
 *    longitude 199.90895 deg, declination -7.78507 deg; Example 28.a: equation of time
 *    +13 min 42.6 s.
 *  - US Naval Observatory: March equinox 2024-03-20 03:06 UTC, June solstice 2024-06-20
 *    20:51 UTC (declination 0 and the obliquity, 23.4393 deg, respectively).
 *
 * The tolerance the game needs is 0.5 deg; the NOAA formulas do far better.
 */
import { Cartesian3, JulianDate, Matrix3, Simon1994PlanetaryPositions, Transforms } from 'cesium';
import { describe, expect, it } from 'vitest';
import { daylightFactor, refractionDeg, solarDay, solarPosition } from '@/engine/world/sky/solar';
import { sunAzimuthElevation } from '@/engine/world/sky/sunDirection';

const SPA = {
  timeMs: Date.UTC(2003, 9, 17, 19, 30, 30),
  latDeg: 39.742476,
  lonDeg: -105.1786,
  zenithDeg: 50.11162,
  azimuthDeg: 194.34024,
  declinationDeg: -9.31434,
  equationOfTimeMin: 14.641503,
};

/** 1992-10-13 0h TD = 0h UT minus delta T (59 s in 1992). */
const MEEUS_MS = Date.UTC(1992, 9, 13, 0, 0, 0) - 59_000;

describe('solarPosition (NOAA algorithm)', () => {
  it('matches the NREL SPA reference case', () => {
    const sun = solarPosition(SPA.timeMs, SPA.latDeg, SPA.lonDeg);
    expect(Math.abs(90 - sun.elevationDeg - SPA.zenithDeg)).toBeLessThan(0.05);
    expect(Math.abs(sun.azimuthDeg - SPA.azimuthDeg)).toBeLessThan(0.05);
    expect(Math.abs(sun.declinationDeg - SPA.declinationDeg)).toBeLessThan(0.01);
    expect(Math.abs(sun.equationOfTimeMin - SPA.equationOfTimeMin)).toBeLessThan(0.05);
  });

  it('matches Meeus examples 25.a and 28.a', () => {
    const sun = solarPosition(MEEUS_MS, 0, 0);
    expect(Math.abs(sun.apparentLongitudeDeg - 199.90895)).toBeLessThan(0.01);
    expect(Math.abs(sun.declinationDeg - -7.78507)).toBeLessThan(0.01);
    expect(Math.abs(sun.equationOfTimeMin - (13 + 42.6 / 60))).toBeLessThan(0.1);
  });

  it('puts the sun on the equator at the 2024 March equinox and at the obliquity at the June solstice', () => {
    expect(Math.abs(solarPosition(Date.UTC(2024, 2, 20, 3, 6), 0, 0).declinationDeg)).toBeLessThan(0.01);
    expect(Math.abs(solarPosition(Date.UTC(2024, 5, 20, 20, 51), 0, 0).declinationDeg - 23.4393)).toBeLessThan(0.01);
  });

  it('is overhead at the subsolar point and below the horizon on the far side of the Earth', () => {
    const timeMs = Date.UTC(2024, 5, 20, 20, 51);
    const sun = solarPosition(timeMs, 0, 0);
    // Solar noon is where the hour angle is zero.
    const subsolarLon = -sun.hourAngleDeg;
    const overhead = solarPosition(timeMs, sun.declinationDeg, subsolarLon);
    expect(overhead.geometricElevationDeg).toBeGreaterThan(89.9);
    const antipode = solarPosition(timeMs, -sun.declinationDeg, subsolarLon + 180);
    expect(antipode.geometricElevationDeg).toBeLessThan(-89.9);
  });

  it('applies refraction only near the horizon', () => {
    expect(refractionDeg(89)).toBe(0);
    expect(refractionDeg(45)).toBeLessThan(0.02);
    // About 34' at the horizon.
    expect(refractionDeg(0)).toBeGreaterThan(0.45);
    expect(refractionDeg(0)).toBeLessThan(0.5);
  });
});

describe('solarDay', () => {
  it('gives the solar noon of the SPA reference site', () => {
    const day = solarDay(SPA.timeMs, SPA.latDeg, SPA.lonDeg);
    // Solar noon = 12:00 - 4 min/deg * longitude - equation of time.
    const expected = Date.UTC(2003, 9, 17) + (720 - 4 * SPA.lonDeg - SPA.equationOfTimeMin) * 60_000;
    expect(Math.abs(day.noonMs - expected)).toBeLessThan(10_000);
    const atNoon = solarPosition(day.noonMs, SPA.latDeg, SPA.lonDeg);
    expect(Math.abs(atNoon.hourAngleDeg)).toBeLessThan(0.05);
  });

  it('puts the sun on the horizon (apparent zenith 90.833 deg) at sunrise and sunset', () => {
    const day = solarDay(Date.UTC(2024, 5, 21, 12), 51.5072, -0.1276);
    expect(day.polar).toBe('normal');
    for (const timeMs of [day.sunriseMs, day.sunsetMs]) {
      expect(timeMs).not.toBeNull();
      const sun = solarPosition(timeMs ?? 0, 51.5072, -0.1276);
      expect(Math.abs(sun.geometricElevationDeg - (90 - 90.833))).toBeLessThan(0.02);
    }
    // London, 21 June 2024: sunrise 04:43 BST (03:43 UTC), sunset 21:21 BST (20:21 UTC).
    expect(Math.abs((day.sunriseMs ?? 0) - Date.UTC(2024, 5, 21, 3, 43, 30))).toBeLessThan(90_000);
    expect(Math.abs((day.sunsetMs ?? 0) - Date.UTC(2024, 5, 21, 20, 21, 30))).toBeLessThan(90_000);
  });

  it('reports polar night and midnight sun', () => {
    expect(solarDay(Date.UTC(2024, 11, 21, 12), 78.2, 15.6).polar).toBe('polar-night');
    expect(solarDay(Date.UTC(2024, 5, 21, 12), 78.2, 15.6).polar).toBe('midnight-sun');
  });
});

describe('Cesium sun (what the renderer lights the scene with)', () => {
  it('agrees with the NREL SPA reference within 0.5 deg', () => {
    const direction = sunDirectionLikeCesium(SPA.timeMs);
    const { azimuthDeg, elevationDeg } = sunAzimuthElevation(direction, SPA.latDeg, SPA.lonDeg);
    // SPA's zenith includes about 0.016 deg of refraction; Cesium's direction is geometric.
    const spaGeometricElevation = 90 - SPA.zenithDeg - refractionDeg(90 - SPA.zenithDeg) * (820 / 1010);
    expect(Math.abs(elevationDeg - spaGeometricElevation)).toBeLessThan(0.5);
    expect(Math.abs(azimuthDeg - SPA.azimuthDeg)).toBeLessThan(0.5);
  });

  it('agrees with the NOAA algorithm within 0.5 deg around the clock and the globe', () => {
    let worst = 0;
    for (let hour = 0; hour < 24; hour += 3) {
      for (const [lat, lon] of [
        [48.8584, 2.2945],
        [-33.8568, 151.2153],
        [27.1751, 78.0421],
        [64.1466, -21.9426],
        [10, -30],
      ]) {
        const timeMs = Date.UTC(2026, 11, 15, hour, 17);
        const noaa = solarPosition(timeMs, lat, lon);
        const cesium = sunAzimuthElevation(sunDirectionLikeCesium(timeMs), lat, lon);
        worst = Math.max(worst, angularDistanceDeg(noaa.azimuthDeg, noaa.geometricElevationDeg, cesium.azimuthDeg, cesium.elevationDeg));
      }
    }
    expect(worst).toBeLessThan(0.5);
  });
});

describe('daylightFactor', () => {
  it('is 0 at night, 1 in daylight and monotonic in between', () => {
    expect(daylightFactor(-30)).toBe(0);
    expect(daylightFactor(-12)).toBe(0);
    expect(daylightFactor(10)).toBe(1);
    expect(daylightFactor(60)).toBe(1);
    let previous = 0;
    for (let e = -12; e <= 10; e += 0.5) {
      const f = daylightFactor(e);
      expect(f).toBeGreaterThanOrEqual(previous);
      previous = f;
    }
  });
});

/**
 * The sun direction Cesium's renderer uses (UniformState.setSunAndMoonDirections): Simon 1994
 * planetary positions rotated into the Earth-fixed frame. Without the IAU 2006 data loaded it
 * falls back to the TEME -> pseudo-fixed rotation; this is that fallback, the less exact case.
 */
function sunDirectionLikeCesium(timeMs: number): Cartesian3 {
  const time = JulianDate.fromDate(new Date(timeMs));
  const inertial = Simon1994PlanetaryPositions.computeSunPositionInEarthInertialFrame(time);
  const matrix = Transforms.computeTemeToPseudoFixedMatrix(time);
  const fixed = Matrix3.multiplyByVector(matrix, inertial, new Cartesian3());
  return Cartesian3.normalize(fixed, fixed);
}

function angularDistanceDeg(az1: number, el1: number, az2: number, el2: number): number {
  const d = Math.PI / 180;
  const cos =
    Math.sin(el1 * d) * Math.sin(el2 * d) + Math.cos(el1 * d) * Math.cos(el2 * d) * Math.cos((az1 - az2) * d);
  return Math.acos(Math.min(1, Math.max(-1, cos))) / d;
}
