import { describe, expect, it } from 'vitest';
import {
  DEG_TO_RAD,
  RAD_TO_DEG,
  WGS84_A,
  WGS84_B,
  WGS84_E2,
  WGS84_F,
  ecefToEnuMatrix,
  ecefToGeodetic,
  ecefToNedMatrix,
  ecefVectorToEnu,
  ecefVectorToNed,
  ellipsoidNormal,
  enuVectorToEcef,
  geodeticToEcef,
  mat3MulVec,
  mat3TransposeMulVec,
  meridianRadius,
  nedVectorToEcef,
  primeVerticalRadius,
  wrap360,
  wrapLonDeg,
  wrapPi,
  type Geodetic,
  type Mat3,
  type Vec3,
} from '@/lib/geo';

/**
 * [latDeg, lonDeg, heightM, x, y, z]. The first rows are exact by construction (points on the
 * axes); the 45 degree row is the textbook value N(45) cos 45 = 4 517 590.879 m; the rest were
 * computed with an independent double-precision Python implementation of the defining formula.
 */
const KNOWN_ECEF: [number, number, number, number, number, number][] = [
  [0, 0, 0, 6378137, 0, 0],
  [0, 90, 0, 0, 6378137, 0],
  [0, 180, 0, -6378137, 0, 0],
  [90, 0, 0, 0, 0, 6356752.3142],
  [-90, 0, 0, 0, 0, -6356752.3142],
  [0, 0, 1000, 6379137, 0, 0],
  [45, 0, 0, 4517590.8788, 0, 4487348.4089],
  [48.8584, 2.2945, 330, 4201152.7587, 168331.7945, 4780461.5607],
  [-33.8568, 151.2153, 50, -4647005.0284, 2553096.9137, -3533294.9834],
  [27.9881, 86.925, 8848.86, 302769.9343, 5636026.2255, 2979493.4909],
  [89.999, -135, -100, -78.9783, -78.9783, 6356652.3133],
  [-0.0001, 179.9999, 12000, -6390137.0, 11.1529, -11.0784],
  [40.6413, -73.7781, 4.0, 1353946.3875, -4653673.9849, 4132281.2537],
];

describe('WGS84 constants', () => {
  it('match the defining values', () => {
    expect(WGS84_A).toBe(6378137);
    expect(1 / WGS84_F).toBeCloseTo(298.257223563, 9);
    expect(WGS84_B).toBeCloseTo(6356752.314245, 5);
    expect(WGS84_E2).toBeCloseTo(0.00669437999014, 13);
  });

  it('gives the known radii of curvature', () => {
    // At the equator M = a (1 - e^2) and N = a; at the pole both equal a^2 / b.
    expect(meridianRadius(0)).toBeCloseTo(WGS84_A * (1 - WGS84_E2), 6);
    expect(primeVerticalRadius(0)).toBeCloseTo(WGS84_A, 6);
    expect(meridianRadius(Math.PI / 2)).toBeCloseTo((WGS84_A * WGS84_A) / WGS84_B, 5);
    expect(primeVerticalRadius(Math.PI / 2)).toBeCloseTo((WGS84_A * WGS84_A) / WGS84_B, 5);
  });
});

describe('geodeticToEcef', () => {
  it.each(KNOWN_ECEF)('(%f, %f, %f m) -> ECEF', (latDeg, lonDeg, h, x, y, z) => {
    const out: Vec3 = [0, 0, 0];
    geodeticToEcef(latDeg * DEG_TO_RAD, lonDeg * DEG_TO_RAD, h, out);
    expect(out[0]).toBeCloseTo(x, 3);
    expect(out[1]).toBeCloseTo(y, 3);
    expect(out[2]).toBeCloseTo(z, 3);
  });
});

describe('ecefToGeodetic', () => {
  it.each(KNOWN_ECEF)('recovers (%f, %f, %f m) from its ECEF', (latDeg, lonDeg, h, x, y, z) => {
    const g: Geodetic = { lat: 0, lon: 0, height: 0 };
    ecefToGeodetic(x, y, z, g);
    // Reference ECEF values are rounded to 0.1 mm, i.e. about 1e-11 rad.
    expect(g.lat * RAD_TO_DEG).toBeCloseTo(latDeg, 8);
    if (Math.abs(latDeg) < 89.9) {
      const dLon = wrapLonDeg(g.lon * RAD_TO_DEG - lonDeg);
      expect(Math.abs(dLon)).toBeLessThan(1e-8);
    }
    expect(g.height).toBeCloseTo(h, 3);
  });

  it('round-trips to well below a millimetre over the whole globe and from -11 km to GEO altitude', () => {
    const p: Vec3 = [0, 0, 0];
    const back: Vec3 = [0, 0, 0];
    const g: Geodetic = { lat: 0, lon: 0, height: 0 };
    const heights = [-11000, -430, 0, 1, 100, 3000, 12000, 20000, 400000, 35786000];
    let worst = 0;
    let count = 0;
    for (let latDeg = -90; latDeg <= 90; latDeg += 2.5) {
      for (let lonDeg = -180; lonDeg < 180; lonDeg += 7.5) {
        for (const h of heights) {
          geodeticToEcef(latDeg * DEG_TO_RAD, lonDeg * DEG_TO_RAD, h, p);
          ecefToGeodetic(p[0], p[1], p[2], g);
          geodeticToEcef(g.lat, g.lon, g.height, back);
          const err = Math.hypot(back[0] - p[0], back[1] - p[1], back[2] - p[2]);
          worst = Math.max(worst, err);
          // Height and latitude individually, not just the reconstructed position.
          expect(Math.abs(g.height - h)).toBeLessThan(1e-4);
          expect(Math.abs(g.lat * RAD_TO_DEG - latDeg)).toBeLessThan(1e-9);
          count++;
        }
      }
    }
    expect(count).toBeGreaterThan(30000);
    // 0.1 mm even at geostationary height; micrometres near the surface.
    expect(worst).toBeLessThan(1e-4);
  });

  it('is exact to micrometres at flight altitudes', () => {
    const p: Vec3 = [0, 0, 0];
    const back: Vec3 = [0, 0, 0];
    const g: Geodetic = { lat: 0, lon: 0, height: 0 };
    let worst = 0;
    for (let i = 0; i < 20000; i++) {
      // Deterministic low-discrepancy scatter.
      const latDeg = -90 + 180 * ((i * 0.6180339887) % 1);
      const lonDeg = -180 + 360 * ((i * 0.7548776662) % 1);
      const h = -500 + 21000 * ((i * 0.5698402909) % 1);
      geodeticToEcef(latDeg * DEG_TO_RAD, lonDeg * DEG_TO_RAD, h, p);
      ecefToGeodetic(p[0], p[1], p[2], g);
      geodeticToEcef(g.lat, g.lon, g.height, back);
      worst = Math.max(worst, Math.hypot(back[0] - p[0], back[1] - p[1], back[2] - p[2]));
    }
    expect(worst).toBeLessThan(2e-8);
  });

  it('handles the poles and the antimeridian', () => {
    const g: Geodetic = { lat: 0, lon: 0, height: 0 };
    ecefToGeodetic(0, 0, WGS84_B + 5000, g);
    expect(g.lat).toBeCloseTo(Math.PI / 2, 12);
    expect(g.height).toBeCloseTo(5000, 6);
    ecefToGeodetic(0, 0, -WGS84_B, g);
    expect(g.lat).toBeCloseTo(-Math.PI / 2, 12);
    expect(g.height).toBeCloseTo(0, 6);
    ecefToGeodetic(-WGS84_A, 0, 0, g);
    expect(Math.abs(g.lon)).toBeCloseTo(Math.PI, 12);
    expect(g.lat).toBeCloseTo(0, 12);
    ecefToGeodetic(-WGS84_A, -1e-3, 0, g);
    expect(g.lon).toBeLessThan(0);
    expect(g.lon).toBeCloseTo(-Math.PI, 9);
  });
});

describe('local frames', () => {
  it('NED axes at the equator / prime meridian point along the expected ECEF axes', () => {
    const m: Mat3 = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    ecefToNedMatrix(0, 0, m);
    // north = +z, east = +y, down = -x
    expect([m[0], m[1], m[2]].map((v) => Math.round(v * 1e12) / 1e12 + 0)).toEqual([0, 0, 1]);
    expect([m[3], m[4], m[5]].map((v) => Math.round(v * 1e12) / 1e12 + 0)).toEqual([0, 1, 0]);
    expect([m[6], m[7], m[8]].map((v) => Math.round(v * 1e12) / 1e12 + 0)).toEqual([-1, 0, 0]);
  });

  it('down is the inward ellipsoid normal and the basis is orthonormal and right-handed', () => {
    const m: Mat3 = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    const up: Vec3 = [0, 0, 0];
    for (const [latDeg, lonDeg] of [
      [48.86, 2.29],
      [-33.86, 151.21],
      [89.9, -120],
      [-75, 179.99],
      [0.01, -179.99],
    ]) {
      const lat = latDeg * DEG_TO_RAD;
      const lon = lonDeg * DEG_TO_RAD;
      ecefToNedMatrix(lat, lon, m);
      ellipsoidNormal(lat, lon, up);
      expect(m[6]).toBeCloseTo(-up[0], 14);
      expect(m[7]).toBeCloseTo(-up[1], 14);
      expect(m[8]).toBeCloseTo(-up[2], 14);
      const n: Vec3 = [m[0], m[1], m[2]];
      const e: Vec3 = [m[3], m[4], m[5]];
      const d: Vec3 = [m[6], m[7], m[8]];
      const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
      expect(dot(n, n)).toBeCloseTo(1, 14);
      expect(dot(e, e)).toBeCloseTo(1, 14);
      expect(dot(d, d)).toBeCloseTo(1, 14);
      expect(dot(n, e)).toBeCloseTo(0, 14);
      expect(dot(n, d)).toBeCloseTo(0, 14);
      // n x e = d
      expect(n[1] * e[2] - n[2] * e[1]).toBeCloseTo(d[0], 14);
      expect(n[2] * e[0] - n[0] * e[2]).toBeCloseTo(d[1], 14);
      expect(n[0] * e[1] - n[1] * e[0]).toBeCloseTo(d[2], 14);
    }
  });

  it('the normal is perpendicular to the surface: moving 1 m north / east changes height by < 1e-6 m', () => {
    const p0: Vec3 = [0, 0, 0];
    const step: Vec3 = [0, 0, 0];
    const g: Geodetic = { lat: 0, lon: 0, height: 0 };
    const lat = 37 * DEG_TO_RAD;
    const lon = -122 * DEG_TO_RAD;
    geodeticToEcef(lat, lon, 250, p0);
    for (const ned of [
      [1, 0, 0],
      [0, 1, 0],
    ] as Vec3[]) {
      nedVectorToEcef(ned, lat, lon, step);
      ecefToGeodetic(p0[0] + step[0], p0[1] + step[1], p0[2] + step[2], g);
      expect(Math.abs(g.height - 250)).toBeLessThan(1e-6);
    }
    nedVectorToEcef([0, 0, 10], lat, lon, step);
    ecefToGeodetic(p0[0] + step[0], p0[1] + step[1], p0[2] + step[2], g);
    expect(g.height).toBeCloseTo(240, 8);
  });

  it('vector rotations invert each other and agree with the matrices', () => {
    const lat = -41.3 * DEG_TO_RAD;
    const lon = 174.8 * DEG_TO_RAD;
    const v: Vec3 = [12.5, -340.25, 77.125];
    const ned: Vec3 = [0, 0, 0];
    const back: Vec3 = [0, 0, 0];
    const viaMatrix: Vec3 = [0, 0, 0];
    const m: Mat3 = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    ecefVectorToNed(v, lat, lon, ned);
    mat3MulVec(ecefToNedMatrix(lat, lon, m), v, viaMatrix);
    for (let i = 0; i < 3; i++) expect(ned[i]).toBeCloseTo(viaMatrix[i], 10);
    nedVectorToEcef(ned, lat, lon, back);
    for (let i = 0; i < 3; i++) expect(back[i]).toBeCloseTo(v[i], 10);
    mat3TransposeMulVec(m, ned, back);
    for (let i = 0; i < 3; i++) expect(back[i]).toBeCloseTo(v[i], 10);

    const enu: Vec3 = [0, 0, 0];
    ecefVectorToEnu(v, lat, lon, enu);
    expect(enu[0]).toBeCloseTo(ned[1], 10);
    expect(enu[1]).toBeCloseTo(ned[0], 10);
    expect(enu[2]).toBeCloseTo(-ned[2], 10);
    mat3MulVec(ecefToEnuMatrix(lat, lon, m), v, viaMatrix);
    for (let i = 0; i < 3; i++) expect(enu[i]).toBeCloseTo(viaMatrix[i], 10);
    enuVectorToEcef(enu, lat, lon, back);
    for (let i = 0; i < 3; i++) expect(back[i]).toBeCloseTo(v[i], 10);
  });

  it('supports in-place rotation', () => {
    const v: Vec3 = [1, 2, 3];
    const expected: Vec3 = [0, 0, 0];
    ecefVectorToNed(v, 0.5, 1.2, expected);
    ecefVectorToNed(v, 0.5, 1.2, v);
    expect(v).toEqual(expected);
  });
});

describe('angle wrapping', () => {
  it('wraps longitudes and bearings', () => {
    expect(wrapLonDeg(190)).toBeCloseTo(-170, 12);
    expect(wrapLonDeg(-190)).toBeCloseTo(170, 12);
    expect(wrapLonDeg(180)).toBe(-180);
    expect(wrapLonDeg(540)).toBe(-180);
    expect(wrap360(-10)).toBe(350);
    expect(wrap360(360)).toBe(0);
    expect(wrap360(725)).toBe(5);
    expect(wrapPi(3 * Math.PI)).toBeCloseTo(Math.PI, 12);
    expect(wrapPi(-Math.PI)).toBeCloseTo(Math.PI, 12);
    expect(wrapPi(0.5)).toBe(0.5);
  });
});
