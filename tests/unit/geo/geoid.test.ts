import { describe, expect, it } from 'vitest';
import { geoidUndulation } from '@/lib/geo';
import { GEOID_GRID_BASE64 } from '@/lib/geo/geoidGrid';

/**
 * EGM96 geoid heights in metres: [place, latDeg, lonDeg, N].
 * Bilinear interpolation of the full-resolution NGA EGM96 15-arc-minute grid (WW15MGH, as
 * redistributed by GeographicLib), evaluated independently of the shipped 0.5 degree grid.
 * The pole and (0, 0) values are the well-known grid corner values 13.606, -29.534 and 17.16 m.
 */
const EGM96: [string, number, number, number][] = [
  ['Paris, Eiffel Tower', 48.8584, 2.2945, 44.578],
  ['New York', 40.7128, -74.006, -32.76],
  ['Rio de Janeiro, Christ the Redeemer', -22.9519, -43.2105, -5.456],
  ['Sydney Opera House', -33.8568, 151.2153, 22.462],
  ['Mount Everest', 27.9881, 86.925, -28.866],
  ['Tokyo', 35.6762, 139.6503, 36.924],
  ['Cape Town', -33.9249, 18.4241, 31.048],
  ['Reykjavik', 64.1466, -21.9426, 66.414],
  ['Indian Ocean geoid low', 4.75, 78.75, -106.992],
  ['Gulf of Guinea (0, 0)', 0, 0, 17.163],
  ['North Pole', 90, 0, 13.605],
  ['South Pole', -90, 0, -29.535],
  ['Dead Sea', 31.5, 35.5, 19.128],
  ['Denver', 39.7392, -104.9903, -16.981],
  ['Fiji, at the antimeridian', -17.0, 179.9, 51.673],
  ['Quito', -0.1807, -78.4678, 25.653],
  ['Peruvian Andes', -15.0, -72.3, 45.696],
];

describe('geoidUndulation (EGM96)', () => {
  it.each(EGM96)('%s is within 2 m of EGM96', (_name, lat, lon, expected) => {
    expect(Math.abs(geoidUndulation(lat, lon) - expected)).toBeLessThan(2);
  });

  it('is within 2.5 m at the sharpest peak of the whole model', () => {
    // The global maximum of EGM96 (85.39 m, New Guinea, 8.25 S 147.25 E) is a narrow peak that
    // falls between the 0.5 degree nodes: bilinear interpolation clips it by 2.0 m. The build
    // script reports the worst error anywhere on Earth as 3.97 m (0.18 m RMS).
    const n = geoidUndulation(-8.25, 147.25);
    expect(n).toBeLessThan(85.392);
    expect(85.392 - n).toBeLessThan(2.5);
  });

  it('is within 1 m at most places (typical accuracy)', () => {
    const errors = EGM96.map(([, lat, lon, expected]) => Math.abs(geoidUndulation(lat, lon) - expected));
    const within1 = errors.filter((e) => e < 1).length;
    expect(within1).toBeGreaterThanOrEqual(EGM96.length - 2);
    const rms = Math.sqrt(errors.reduce((s, e) => s + e * e, 0) / errors.length);
    expect(rms).toBeLessThan(0.75);
  });

  it('spans the real range of the geoid, about -107 m to +85 m', () => {
    let min = Infinity;
    let max = -Infinity;
    for (let lat = -90; lat <= 90; lat += 0.5) {
      for (let lon = -180; lon < 180; lon += 0.5) {
        const n = geoidUndulation(lat, lon);
        if (n < min) min = n;
        if (n > max) max = n;
      }
    }
    expect(min).toBeGreaterThan(-107.5);
    expect(min).toBeLessThan(-105);
    expect(max).toBeGreaterThan(84);
    expect(max).toBeLessThan(86);
  });

  it('is continuous across the antimeridian and periodic in longitude', () => {
    for (const lat of [-60, -17, 0, 35, 66]) {
      const west = geoidUndulation(lat, 179.999);
      const east = geoidUndulation(lat, -179.999);
      expect(Math.abs(west - east)).toBeLessThan(0.05);
      expect(geoidUndulation(lat, 180)).toBeCloseTo(geoidUndulation(lat, -180), 9);
      expect(geoidUndulation(lat, 370)).toBeCloseTo(geoidUndulation(lat, 10), 9);
      expect(geoidUndulation(lat, -350)).toBeCloseTo(geoidUndulation(lat, 10), 9);
    }
  });

  it('is single-valued at the poles and clamps latitude', () => {
    for (const lon of [-170, -90, 0, 45, 179.5]) {
      expect(geoidUndulation(90, lon)).toBeCloseTo(geoidUndulation(90, 0), 9);
      expect(geoidUndulation(-90, lon)).toBeCloseTo(geoidUndulation(-90, 0), 9);
    }
    expect(geoidUndulation(95, 10)).toBe(geoidUndulation(90, 10));
    expect(geoidUndulation(-123, 10)).toBe(geoidUndulation(-90, 10));
  });

  it('varies smoothly: neighbouring points 1 km apart differ by centimetres to decimetres', () => {
    const a = geoidUndulation(46.0, 7.0);
    const b = geoidUndulation(46.009, 7.0);
    expect(Math.abs(a - b)).toBeLessThan(0.5);
  });

  it('returns 0 for non-finite input instead of NaN', () => {
    expect(geoidUndulation(NaN, 0)).toBe(0);
    expect(geoidUndulation(0, Infinity)).toBe(0);
  });

  it('ships in about 100 kB', () => {
    expect(GEOID_GRID_BASE64.length).toBeLessThan(102_400);
  });
});
