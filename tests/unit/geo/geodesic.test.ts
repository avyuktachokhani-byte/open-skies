import { describe, expect, it } from 'vitest';
import {
  EARTH_MEAN_RADIUS_M,
  WGS84_A,
  WGS84_B,
  geodesicDirect,
  geodesicDistance,
  geodesicInverse,
  greatCircleDestination,
  greatCircleDistance,
  greatCircleInitialBearingDeg,
  wrap360,
  wrapLonDeg,
} from '@/lib/geo';

/**
 * Reference solutions from GeographicLib 2.1 (Karney's algorithm, accurate to nanometres), an
 * implementation independent of this code: [name, lat1, lon1, lat2, lon2, s12 m, azi1, azi2].
 * The last row is Vincenty's own published test line (Flinders Peak - Buninyong, 54 972.271 m).
 */
const INVERSE: [string, number, number, number, number, number, number, number][] = [
  ['JFK - LHR', 40.6413, -73.7781, 51.47, -0.4543, 5554908.7905, 51.3816479, 107.9828291],
  ['SYD - SCL', -33.9399, 151.1753, -33.393, -70.7858, 11363267.1864, 145.252862, 34.4968027],
  ['LAX - NRT', 33.9416, -118.4085, 35.772, 140.3929, 8771808.2171, 305.7679935, 236.0541332],
  ['across the antimeridian near Fiji', -17.7, 178.0, -13.8, -171.8, 1174863.5888, 69.8999842, 67.1228423],
  ['across the pole', 89.0, 10.0, 89.0, -170.0, 223387.7298, 0.0, 180.0],
  ['Eiffel Tower - Louvre', 48.8584, 2.2945, 48.8606, 2.3376, 3172.0144, 85.560191, 85.5926496],
  [
    'Flinders Peak - Buninyong',
    -37.95103341666667,
    144.42486788888888,
    -37.65282113888889,
    143.92649552777777,
    54972.2711,
    306.8681592,
    307.1736306,
  ],
];

/** Nearly antipodal pairs, where Vincenty's iteration fails. Same source and layout. */
const ANTIPODAL: [string, number, number, number, number, number, number, number][] = [
  ['near antipodal, mid latitude', 30.0, 10.0, -29.9, -169.7, 19986108.0083, 332.6038214, 207.3664859],
  ['near antipodal, equatorial', 0.0, 0.0, 0.3, 179.7, 19965251.4086, 19.0670401, 160.9326903],
];

/** GeographicLib direct solutions: [lat1, lon1, azi1, s12, lat2, lon2, azi2]. */
const DIRECT: [number, number, number, number, number, number, number][] = [
  [48.8584, 2.2945, 63.0, 500000.0, 50.731242445, 8.610874072, 67.8267399],
  [-33.9, 151.2, 225.0, 12000000.0, -22.837717311, 18.248824169, 320.4187071],
  [89.5, 0.0, 10.0, 300000.0, 87.804766267, 167.734791423, 177.7327562],
  [10.0, 179.5, 90.0, 200000.0, 9.995002113, -178.675856231, 90.316707],
];

function bearingDiff(a: number, b: number): number {
  return Math.abs(wrapLonDeg(a - b));
}

describe('geodesicInverse (WGS84 ellipsoid)', () => {
  it.each(INVERSE)('%s', (_name, lat1, lon1, lat2, lon2, s12, azi1, azi2) => {
    const r = geodesicInverse(lat1, lon1, lat2, lon2);
    expect(Math.abs(r.distanceM - s12)).toBeLessThan(0.002);
    expect(bearingDiff(r.initialBearingDeg, azi1)).toBeLessThan(1e-5);
    expect(bearingDiff(r.finalBearingDeg, azi2)).toBeLessThan(1e-5);
    // Symmetric in the reverse direction.
    const back = geodesicInverse(lat2, lon2, lat1, lon1);
    expect(Math.abs(back.distanceM - s12)).toBeLessThan(0.002);
    expect(bearingDiff(back.initialBearingDeg, azi2 + 180)).toBeLessThan(1e-5);
  });

  it.each(ANTIPODAL)('%s (azimuth search)', (_name, lat1, lon1, lat2, lon2, s12, azi1, azi2) => {
    const r = geodesicInverse(lat1, lon1, lat2, lon2);
    expect(Math.abs(r.distanceM - s12)).toBeLessThan(0.01);
    // Azimuths are ill-conditioned near the antipode; a millidegree is centimetres at the far end.
    expect(bearingDiff(r.initialBearingDeg, azi1)).toBeLessThan(1e-3);
    expect(bearingDiff(r.finalBearingDeg, azi2)).toBeLessThan(1e-3);
    // The solution really arrives at the destination.
    const d = geodesicDirect(lat1, lon1, r.initialBearingDeg, r.distanceM);
    expect(greatCircleDistance(d.latDeg, d.lonDeg, lat2, lon2)).toBeLessThan(0.5);
  });

  it('gives exact textbook lengths along the equator and the meridian', () => {
    // One degree of longitude on the equator is a * pi / 180.
    expect(geodesicDistance(0, 10, 0, 11)).toBeCloseTo((WGS84_A * Math.PI) / 180, 3);
    expect(geodesicInverse(0, 10, 0, 11).initialBearingDeg).toBeCloseTo(90, 9);
    expect(geodesicInverse(0, 11, 0, 10).initialBearingDeg).toBeCloseTo(270, 9);
    // Equator to pole: the meridian quadrant, 10 001 965.729 m.
    expect(geodesicDistance(0, 25, 90, 25)).toBeCloseTo(10001965.729, 2);
    expect(geodesicInverse(0, 25, 90, 25).initialBearingDeg).toBeCloseTo(0, 9);
    expect(geodesicInverse(10, 25, -10, 25).initialBearingDeg).toBeCloseTo(180, 9);
  });

  it('handles exactly antipodal points: the shortest way is over a pole', () => {
    const halfMeridian = 2 * 10001965.729;
    const r = geodesicInverse(0, 0, 0, 180);
    expect(r.distanceM).toBeCloseTo(halfMeridian, 1);
    expect([0, 180]).toContain(Math.round(r.initialBearingDeg));
    const poles = geodesicInverse(90, 0, -90, 0);
    expect(poles.distanceM).toBeCloseTo(halfMeridian, 1);
    const general = geodesicInverse(35, 20, -35, -160);
    expect(general.distanceM).toBeCloseTo(halfMeridian, 1);
    // Shorter than going round the equator (a * pi), as it must be on an oblate ellipsoid.
    expect(r.distanceM).toBeLessThan(WGS84_A * Math.PI);
    expect(r.distanceM).toBeGreaterThan(WGS84_B * Math.PI);
  });

  it('returns zero for coincident points and stays finite at the poles', () => {
    expect(geodesicInverse(12.3, 45.6, 12.3, 45.6).distanceM).toBe(0);
    expect(geodesicInverse(90, 0, 90, 123).distanceM).toBeLessThan(1e-6);
    const r = geodesicInverse(90, 0, 80, 40);
    expect(r.distanceM).toBeGreaterThan(1.1e6);
    expect(Number.isFinite(r.initialBearingDeg)).toBe(true);
    // From the pole every direction is south; arriving at 80N the track is due south.
    expect(r.finalBearingDeg).toBeCloseTo(180, 6);
  });

  it('is unaffected by longitude wrapping', () => {
    const a = geodesicInverse(-17.7, 178.0, -13.8, -171.8);
    const b = geodesicInverse(-17.7, 178.0, -13.8, 188.2);
    const c = geodesicInverse(-17.7, -182.0, -13.8, -171.8);
    expect(b.distanceM).toBeCloseTo(a.distanceM, 6);
    expect(c.distanceM).toBeCloseTo(a.distanceM, 6);
    expect(b.initialBearingDeg).toBeCloseTo(a.initialBearingDeg, 9);
  });
});

describe('geodesicDirect (WGS84 ellipsoid)', () => {
  it.each(DIRECT)('from (%f, %f) on %f deg for %f m', (lat1, lon1, azi1, s12, lat2, lon2, azi2) => {
    const r = geodesicDirect(lat1, lon1, azi1, s12);
    expect(r.latDeg).toBeCloseTo(lat2, 7);
    expect(Math.abs(wrapLonDeg(r.lonDeg - lon2))).toBeLessThan(2e-7);
    expect(bearingDiff(r.finalBearingDeg, azi2)).toBeLessThan(1e-5);
  });

  it('inverts geodesicInverse', () => {
    for (const [, lat1, lon1, lat2, lon2] of INVERSE) {
      const inv = geodesicInverse(lat1, lon1, lat2, lon2);
      const d = geodesicDirect(lat1, lon1, inv.initialBearingDeg, inv.distanceM);
      expect(d.latDeg).toBeCloseTo(lat2, 8);
      expect(Math.abs(wrapLonDeg(d.lonDeg - lon2))).toBeLessThan(1e-7);
      expect(bearingDiff(d.finalBearingDeg, inv.finalBearingDeg)).toBeLessThan(1e-6);
    }
  });

  it('crosses the antimeridian and the pole', () => {
    const east = geodesicDirect(0, 179.9, 90, 50000);
    expect(east.lonDeg).toBeLessThan(-179.6);
    expect(east.lonDeg).toBeGreaterThanOrEqual(-180);
    const overPole = geodesicDirect(89.9, 30, 0, 30000);
    expect(overPole.latDeg).toBeLessThan(90);
    expect(Math.abs(wrapLonDeg(overPole.lonDeg - -150))).toBeLessThan(1e-6);
    expect(overPole.finalBearingDeg).toBeCloseTo(180, 6);
    const zero = geodesicDirect(12, 34, 77, 0);
    expect(zero.latDeg).toBeCloseTo(12, 12);
    expect(zero.lonDeg).toBeCloseTo(34, 12);
  });
});

describe('great-circle (spherical) formulas', () => {
  it('measures a quarter of the sphere from equator to pole', () => {
    expect(greatCircleDistance(0, 0, 90, 0)).toBeCloseTo((Math.PI / 2) * EARTH_MEAN_RADIUS_M, 6);
    expect(greatCircleDistance(0, 0, 0, 180)).toBeCloseTo(Math.PI * EARTH_MEAN_RADIUS_M, 6);
    expect(greatCircleDistance(10, 20, 10, 20)).toBe(0);
  });

  it('is within 0.5 % of the ellipsoidal distance for real city pairs', () => {
    for (const [, lat1, lon1, lat2, lon2, s12] of INVERSE) {
      const gc = greatCircleDistance(lat1, lon1, lat2, lon2);
      expect(Math.abs(gc - s12) / s12).toBeLessThan(0.005);
    }
    // JFK - LHR on the mean sphere: 5 540 km (the ellipsoidal figure is 5 555 km).
    expect(greatCircleDistance(40.6413, -73.7781, 51.47, -0.4543) / 1000).toBeCloseTo(5540, -1);
  });

  it('gives cardinal bearings and matches the ellipsoid to a fraction of a degree elsewhere', () => {
    expect(greatCircleInitialBearingDeg(0, 0, 10, 0)).toBeCloseTo(0, 9);
    expect(greatCircleInitialBearingDeg(0, 0, 0, 10)).toBeCloseTo(90, 9);
    expect(greatCircleInitialBearingDeg(0, 0, -10, 0)).toBeCloseTo(180, 9);
    expect(greatCircleInitialBearingDeg(0, 0, 0, -10)).toBeCloseTo(270, 9);
    expect(greatCircleInitialBearingDeg(-17.7, 178.0, -13.8, -171.8)).toBeGreaterThan(60);
    expect(greatCircleInitialBearingDeg(-17.7, 178.0, -13.8, -171.8)).toBeLessThan(80);
    for (const [, lat1, lon1, lat2, lon2, , azi1] of INVERSE.slice(0, 4)) {
      expect(bearingDiff(greatCircleInitialBearingDeg(lat1, lon1, lat2, lon2), azi1)).toBeLessThan(0.3);
    }
  });

  it('destination point inverts distance and bearing, including across the antimeridian', () => {
    const d = greatCircleDestination(-17.7, 178.0, 69.9, 1_170_000);
    expect(d.lonDeg).toBeLessThan(-170);
    expect(greatCircleDistance(-17.7, 178.0, d.latDeg, d.lonDeg)).toBeCloseTo(1_170_000, 3);
    expect(greatCircleInitialBearingDeg(-17.7, 178.0, d.latDeg, d.lonDeg)).toBeCloseTo(69.9, 6);
    const north = greatCircleDestination(89, 0, 0, 2 * 111_195);
    expect(north.latDeg).toBeCloseTo(89, 2);
    expect(Math.abs(wrap360(north.lonDeg) - 180)).toBeLessThan(1e-6);
  });
});
