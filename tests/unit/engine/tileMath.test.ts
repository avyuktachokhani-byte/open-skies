import { describe, expect, it } from 'vitest';
import {
  MERCATOR_MAX_LAT,
  TILE_SIZE,
  latToPixelY,
  lonToPixelX,
  metresPerPixel,
  pixelXToLon,
  pixelYToLat,
  tileKey,
  tilesCoveringCircle,
  worldPixels,
  wrapTileX,
} from '@/engine/world/terrain/tileMath';

const DEG = Math.PI / 180;

/** The slippy-map formula as published on the OpenStreetMap wiki (degrees in, tile indices out). */
function osmTile(latDeg: number, lonDeg: number, z: number): [number, number] {
  const n = 2 ** z;
  const lat = latDeg * DEG;
  return [
    Math.floor(((lonDeg + 180) / 360) * n),
    Math.floor(((1 - Math.log(Math.tan(lat) + 1 / Math.cos(lat)) / Math.PI) / 2) * n),
  ];
}

describe('tile maths', () => {
  it('agrees with the OpenStreetMap slippy-map formula', () => {
    const places: [number, number][] = [
      [27.9881, 86.925],
      [35.3606, 138.7274],
      [-25.3444, 131.0369],
      [40.7484, -73.9857],
      [-54.8, -68.3],
      [0.0001, -179.9999],
    ];
    for (const [lat, lon] of places) {
      for (const z of [0, 5, 12, 14, 15]) {
        const x = Math.floor(lonToPixelX(lon * DEG, z) / TILE_SIZE);
        const y = Math.floor(latToPixelY(lat * DEG, z) / TILE_SIZE);
        expect([x, y]).toEqual(osmTile(lat, lon, z));
      }
    }
  });

  it('puts Everest in terrarium tile 14/12148/6864', () => {
    expect(osmTile(27.9881, 86.925, 14)).toEqual([12148, 6864]);
  });

  it('round-trips pixels and coordinates', () => {
    for (const z of [0, 7, 14]) {
      for (const px of [0, 0.5, 123.25, worldPixels(z) - 0.5]) {
        expect(lonToPixelX(pixelXToLon(px, z), z)).toBeCloseTo(px, 6);
        expect(latToPixelY(pixelYToLat(px, z), z)).toBeCloseTo(px, 6);
      }
    }
  });

  it('wraps longitude and clamps latitude at the Mercator limit', () => {
    expect(lonToPixelX(Math.PI + 0.1, 3)).toBeCloseTo(lonToPixelX(-Math.PI + 0.1, 3), 9);
    expect(latToPixelY(Math.PI / 2, 4)).toBe(0);
    expect(latToPixelY(-Math.PI / 2, 4)).toBe(worldPixels(4));
    expect(latToPixelY(MERCATOR_MAX_LAT, 4)).toBeCloseTo(0, 9);
    expect((MERCATOR_MAX_LAT / DEG).toFixed(4)).toBe('85.0511');
  });

  it('knows the ground size of a pixel', () => {
    expect(metresPerPixel(0, 0)).toBeCloseTo(156543.0339, 3);
    expect(metresPerPixel(0, 14)).toBeCloseTo(9.5546, 3);
    expect(metresPerPixel(60 * DEG, 12)).toBeCloseTo(38.2185 / 2, 3);
  });

  it('gives every tile up to zoom 15 its own key', () => {
    const keys = new Set<number>();
    for (const z of [0, 1, 14, 15]) {
      const last = 2 ** z - 1;
      for (const [x, y] of [
        [0, 0],
        [last, 0],
        [0, last],
        [last, last],
      ]) {
        keys.add(tileKey(z, x, y));
      }
    }
    // Zoom 0 has one tile, so its four corners are the same key.
    expect(keys.size).toBe(1 + 4 + 4 + 4);
    expect(Number.isSafeInteger(tileKey(15, 32767, 32767))).toBe(true);
    expect(wrapTileX(-1, 3)).toBe(7);
    expect(wrapTileX(8, 3)).toBe(0);
  });

  it('lists the tiles a circle touches, across the antimeridian too', () => {
    const one = tilesCoveringCircle(10 * DEG, 20 * DEG, 100, 12);
    expect(one).toHaveLength(1);
    expect([one[0].x, one[0].y]).toEqual(osmTile(10, 20, 12));

    // 12 km around a point is at most a 4 x 4 block of zoom-12 tiles (9.8 km each at the equator).
    const ring = tilesCoveringCircle(0.02 * DEG, 0.02 * DEG, 12_000, 12);
    expect(ring.length).toBeGreaterThanOrEqual(9);
    expect(ring.length).toBeLessThanOrEqual(16);

    const wrapped = tilesCoveringCircle(0, Math.PI - 1e-6, 5_000, 10);
    const xs = new Set(wrapped.map((tile) => tile.x));
    expect(xs.has(0)).toBe(true);
    expect(xs.has(1023)).toBe(true);
  });
});
