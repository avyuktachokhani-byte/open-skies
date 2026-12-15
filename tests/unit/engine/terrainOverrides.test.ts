import { describe, expect, it } from 'vitest';
import { LANDMARK_MODELS } from '@/data/landmarkModels';
import { LANDMARK_TERRAIN } from '@/data/landmarkTerrain';
import { landmarkTerrainOverrides } from '@/engine/world/landmarks/LandmarksLayer';
import { geoidUndulation } from '@/lib/geo/geoid';
import { HEIGHTMAP_SIZE, geographicTileRectangle, tileHeightmap } from '@/engine/world/terrain/renderGrid';
import { FlatTerrainSource, FunctionTerrainSource } from '@/engine/world/terrain/sources';
import { TerrainStore } from '@/engine/world/terrain/TerrainStore';
import {
  applyTerrainOverrides,
  blendWeight,
  compileTerrainOverrides,
  overrideAt,
  terrainZoneProblems,
  zoneTouchesTile,
  type TerrainOverrideZone,
} from '@/engine/world/terrain/overrides';
import { TILE_SAMPLES, TILE_SIZE, latToPixelY, lonToPixelX, pixelXToLon, pixelYToLat } from '@/engine/world/terrain/tileMath';

const DEG = Math.PI / 180;
/** The Giza plateau, where the elevation data holds the pyramids as mounds. */
const LAT0 = 29.9792;
const LON0 = 31.1342;
const M_LAT = 110_850; // metres per degree of latitude near 30 N (WGS84)
const M_LON = 96_490; // metres per degree of longitude near 30 N

/** A point `east`, `north` metres from (LAT0, LON0), radians. */
function at(east: number, north: number): [number, number] {
  return [(LAT0 + north / M_LAT) * DEG, (LON0 + east / M_LON) * DEG];
}

/** A point east / north of the reference, degrees. */
function deg(east: number, north: number): { latDeg: number; lonDeg: number } {
  return { latDeg: LAT0 + north / M_LAT, lonDeg: LON0 + east / M_LON };
}

/** A square outline of half-size `half` metres about the reference. */
function square(half: number): TerrainOverrideZone['shape'] {
  return { kind: 'polygon', points: [deg(-half, -half), deg(half, -half), deg(half, half), deg(-half, half)] };
}

const N = geoidUndulation(LAT0, LON0);

/** The data: a 60 m plateau with a 40 m mound 100 m wide centred on the reference point (ellipsoidal heights). */
function mound(latRad: number, lonRad: number): number {
  const east = (lonRad / DEG - LON0) * M_LON;
  const north = (latRad / DEG - LAT0) * M_LAT;
  return 60 + N + 40 * Math.exp(-(east * east + north * north) / (2 * 50 * 50));
}

describe('terrain override maths', () => {
  it('blends with a smoothstep from 1 on the outline to 0 at the blend width', () => {
    expect(blendWeight(-5, 30)).toBe(1);
    expect(blendWeight(0, 30)).toBe(1);
    expect(blendWeight(15, 30)).toBeCloseTo(0.5, 12);
    expect(blendWeight(30, 30)).toBe(0);
    expect(blendWeight(100, 30)).toBe(0);
    // A sharp edge.
    expect(blendWeight(0.01, 0)).toBe(0);
    let previous = 1;
    for (let d = 0; d <= 30; d += 1) {
      const w = blendWeight(d, 30);
      expect(w).toBeLessThanOrEqual(previous);
      previous = w;
    }
  });

  it('flattens inside a polygon to the height above sea level, leaves the data outside the blend band, blends between', () => {
    const zones = compileTerrainOverrides([{ shape: square(100), mode: 'flatten', heightMslM: 60, blendM: 40 }]);
    const target = 60 + N;
    // Inside: exactly the target, whatever the data (the mound top, a hollow).
    for (const [e, n] of [
      [0, 0],
      [90, -90],
      [-99, 50],
    ]) {
      const [lat, lon] = at(e, n);
      expect(overrideAt(zones, lat, lon, 123)).toBeCloseTo(target, 6);
      expect(overrideAt(zones, lat, lon, -5)).toBeCloseTo(target, 6);
    }
    // Beyond the outline plus the blend band: the data is untouched.
    for (const [e, n] of [
      [141, 0],
      [0, -141],
      [300, 300],
    ]) {
      const [lat, lon] = at(e, n);
      expect(overrideAt(zones, lat, lon, 123)).toBe(123);
    }
    // In the band: a mix, half way at half the band.
    const [lat, lon] = at(120, 0);
    expect(overrideAt(zones, lat, lon, target + 10)).toBeCloseTo(target + 5, 1);
    // Corners: the distance is to the corner, not to the edge lines.
    const [cLat, cLon] = at(100 + 20 / Math.SQRT2, 100 + 20 / Math.SQRT2);
    expect(overrideAt(zones, cLat, cLon, target + 10)).toBeCloseTo(target + 5, 1);
  });

  it('raises land below the height and keeps land above it', () => {
    const zones = compileTerrainOverrides([{ shape: { kind: 'circle', centre: deg(0, 0), radiusM: 200 }, mode: 'raise', heightMslM: 3, blendM: 0 }]);
    const [lat, lon] = at(50, 50);
    expect(overrideAt(zones, lat, lon, N - 2)).toBeCloseTo(N + 3, 6);
    expect(overrideAt(zones, lat, lon, N + 25)).toBe(N + 25);
    const [oLat, oLon] = at(205, 0);
    expect(overrideAt(zones, oLat, oLon, N - 2)).toBe(N - 2);
  });

  it('applies zones in order: a later zone sees the result of the earlier ones', () => {
    const big = { shape: square(200), mode: 'flatten' as const, heightMslM: 10, blendM: 0 };
    const small = { shape: square(50), mode: 'raise' as const, heightMslM: 5, blendM: 0 };
    const [lat, lon] = at(0, 0);
    // The raise to 5 m finds the flattened 10 m and keeps it.
    expect(overrideAt(compileTerrainOverrides([big, small]), lat, lon, 0)).toBeCloseTo(10 + N, 6);
    // The other way round the flatten wins.
    expect(overrideAt(compileTerrainOverrides([small, big]), lat, lon, 0)).toBeCloseTo(10 + N, 6);
    const flattenLow = { ...big, heightMslM: 2 };
    expect(overrideAt(compileTerrainOverrides([flattenLow, small]), lat, lon, 0)).toBeCloseTo(5 + N, 6);
  });

  it('changes a tile exactly as the point formula says, and only the tiles a zone touches', () => {
    const zones = compileTerrainOverrides([
      { shape: square(120), mode: 'flatten', heightMslM: 60, blendM: 60 },
      { shape: { kind: 'circle', centre: deg(400, 0), radiusM: 80 }, mode: 'raise', heightMslM: 90, blendM: 30 },
    ]);
    const z = 15;
    const px = lonToPixelX(LON0 * DEG, z);
    const py = latToPixelY(LAT0 * DEG, z);
    const x = Math.floor(px / TILE_SIZE);
    const y = Math.floor(py / TILE_SIZE);
    expect(zoneTouchesTile(zones[0], z, x, y)).toBe(true);
    expect(zoneTouchesTile(zones[0], z, x + 5, y)).toBe(false);
    expect(zoneTouchesTile(zones[0], z, x, y - 5)).toBe(false);

    const heights = new Float32Array(TILE_SAMPLES);
    const data = new Float32Array(TILE_SAMPLES);
    for (let j = 0; j < TILE_SIZE; j += 1) {
      for (let i = 0; i < TILE_SIZE; i += 1) {
        const lat = pixelYToLat(y * TILE_SIZE + j + 0.5, z);
        const lon = pixelXToLon(x * TILE_SIZE + i + 0.5, z);
        data[j * TILE_SIZE + i] = mound(lat, lon);
      }
    }
    heights.set(data);
    const changed = applyTerrainOverrides(heights, z, x, y, zones);
    expect(changed).toBeGreaterThan(100);
    let compared = 0;
    for (let j = 0; j < TILE_SIZE; j += 3) {
      for (let i = 0; i < TILE_SIZE; i += 3) {
        const lat = pixelYToLat(y * TILE_SIZE + j + 0.5, z);
        const lon = pixelXToLon(x * TILE_SIZE + i + 0.5, z);
        expect(heights[j * TILE_SIZE + i]).toBeCloseTo(overrideAt(zones, lat, lon, data[j * TILE_SIZE + i]), 3);
        compared += 1;
      }
    }
    expect(compared).toBeGreaterThan(7000);
    // A tile far away is not touched.
    const far = data.slice();
    expect(applyTerrainOverrides(far, z, x + 8, y, zones)).toBe(0);
    expect(far).toEqual(data);
  });

  it('handles an outline across the antimeridian', () => {
    const zones = compileTerrainOverrides([
      {
        shape: {
          kind: 'polygon',
          points: [
            { latDeg: -17.01, lonDeg: 179.99 },
            { latDeg: -17.01, lonDeg: -179.99 },
            { latDeg: -16.99, lonDeg: -179.99 },
            { latDeg: -16.99, lonDeg: 179.99 },
          ],
        },
        mode: 'raise',
        heightMslM: 20,
        blendM: 0,
      },
    ]);
    const expected = 20 + geoidUndulation(-17, 180);
    expect(overrideAt(zones, -17 * DEG, 179.995 * DEG, 0)).toBeCloseTo(expected, 3);
    expect(overrideAt(zones, -17 * DEG, -179.995 * DEG, 0)).toBeCloseTo(expected, 3);
    expect(overrideAt(zones, -17 * DEG, 179.98 * DEG, 0)).toBe(0);
  });

  it('rejects invalid zones with a reason', () => {
    expect(terrainZoneProblems({ shape: square(10), mode: 'flatten', heightMslM: 1, blendM: 0 })).toEqual([]);
    expect(terrainZoneProblems({ shape: square(10), mode: 'flatten', heightMslM: Number.NaN, blendM: -1 })).toHaveLength(2);
    expect(terrainZoneProblems({ shape: { kind: 'polygon', points: [deg(0, 0), deg(1, 1)] }, mode: 'raise', heightMslM: 0, blendM: 0 })).toHaveLength(1);
    expect(terrainZoneProblems({ shape: { kind: 'circle', centre: deg(0, 0), radiusM: 0 }, mode: 'raise', heightMslM: 0, blendM: 0 })).toHaveLength(1);
    expect(() => compileTerrainOverrides([{ shape: square(10), mode: 'flatten', heightMslM: 1, blendM: Number.POSITIVE_INFINITY }])).toThrow(/blendM/);
  });
});

describe('TerrainStore overrides: collision heights equal the drawn terrain', () => {
  const zone: TerrainOverrideZone = { shape: square(100), mode: 'flatten', heightMslM: 60, blendM: 50 };
  const store = () => new TerrainStore({ source: new FunctionTerrainSource({ name: 'mound', maxLevel: 14, heightAt: mound }) });

  /** The level-16 Cesium tile containing a point (geographic tiling: 2 x 1 tiles at level 0). */
  function cesiumTile(latRad: number, lonRad: number, level: number) {
    const size = Math.PI / 2 ** level;
    return { x: Math.floor((lonRad + Math.PI) / size), y: Math.floor((Math.PI / 2 - latRad) / size), size };
  }

  it('applies zones set before the tiles arrive, to heightAt and to the render grid alike', async () => {
    const terrain = store();
    terrain.setOverrides('landmarks', [zone]);
    const [lat, lon] = at(0, 0);
    expect(await terrain.ensureLoaded(lat, lon, 600)).toBe(true);
    expect(terrain.heightAt(lat, lon)).toBeCloseTo(60 + N, 3);
    const [oLat, oLon] = at(0, 300);
    expect(Math.abs((terrain.heightAt(oLat, oLon) ?? Number.NaN) - mound(oLat, oLon))).toBeLessThan(0.5);

    const level = 16;
    const { x, y, size } = cesiumTile(lat, lon, level);
    const grid = await tileHeightmap(terrain, x, y, level);
    const rect = geographicTileRectangle(level, x, y);
    let inside = 0;
    for (let row = 0; row < HEIGHTMAP_SIZE; row += 4) {
      for (let col = 0; col < HEIGHTMAP_SIZE; col += 4) {
        const pLat = rect.north - (row / (HEIGHTMAP_SIZE - 1)) * size;
        const pLon = rect.west + (col / (HEIGHTMAP_SIZE - 1)) * size;
        const collision = terrain.heightAt(pLat, pLon) ?? Number.NaN;
        expect(grid[row * HEIGHTMAP_SIZE + col]).toBeCloseTo(collision, 3);
        if (Math.abs(collision - (60 + N)) < 1e-3) inside += 1;
      }
    }
    expect(inside).toBeGreaterThan(10);
  });

  it('recomputes cached tiles when zones change, and restores the data when they are removed', async () => {
    const terrain = store();
    const [lat, lon] = at(10, -20);
    expect(await terrain.ensureLoaded(lat, lon, 600)).toBe(true);
    const before = terrain.heightAt(lat, lon) ?? Number.NaN;
    // Bilinear between ~10 m samples of a 50 m wide bump: within half a metre of the function.
    expect(Math.abs(before - mound(lat, lon))).toBeLessThan(0.5);
    expect(before - (60 + N)).toBeGreaterThan(30);

    terrain.setOverrides('landmarks', [zone]);
    expect(terrain.heightAt(lat, lon)).toBeCloseTo(60 + N, 3);
    expect(terrain.overrideZones).toHaveLength(1);

    // Another owner's zones add to them; replacing one owner's list keeps the other's.
    terrain.setOverrides('other', [{ shape: { kind: 'circle', centre: deg(0, 400), radiusM: 50 }, mode: 'raise', heightMslM: 200, blendM: 0 }]);
    const [rLat, rLon] = at(0, 400);
    expect(terrain.heightAt(rLat, rLon)).toBeCloseTo(200 + N, 2);
    expect(terrain.heightAt(lat, lon)).toBeCloseTo(60 + N, 3);

    terrain.setOverrides('landmarks', []);
    expect(terrain.heightAt(lat, lon)).toBeCloseTo(before, 4);
    expect(terrain.heightAt(rLat, rLon)).toBeCloseTo(200 + N, 2);
    terrain.setOverrides('other', []);
    expect(Math.abs((terrain.heightAt(rLat, rLon) ?? Number.NaN) - mound(rLat, rLon))).toBeLessThan(0.5);
    expect(terrain.overrideZones).toHaveLength(0);
  });

  it('refuses an invalid zone and keeps the zones in effect', async () => {
    const terrain = store();
    terrain.setOverrides('landmarks', [zone]);
    expect(() => terrain.setOverrides('landmarks', [{ ...zone, blendM: -1 }])).toThrow();
    const [lat, lon] = at(0, 0);
    await terrain.ensureLoaded(lat, lon, 300);
    expect(terrain.heightAt(lat, lon)).toBeCloseTo(60 + N, 3);
  });

  it('does nothing on the uniform offline ellipsoid', () => {
    const terrain = new TerrainStore({ source: new FlatTerrainSource() });
    terrain.setOverrides('landmarks', [zone]);
    const [lat, lon] = at(0, 0);
    expect(terrain.heightAt(lat, lon)).toBe(0);
  });
});

describe('landmark terrain overrides (manifest and data)', () => {
  it('turns the Giza platforms into geodetic zones that flatten the mounds to the plateau', () => {
    const giza = LANDMARK_MODELS['pyramids-of-giza'];
    expect(giza.terrain?.length).toBeGreaterThanOrEqual(3);
    const zones = landmarkTerrainOverrides([giza]);
    expect(zones).toHaveLength((giza.terrain?.length ?? 0) + Object.values(LANDMARK_TERRAIN).reduce((n, c) => n + c.zones.length, 0));
    for (const zone of zones) expect(terrainZoneProblems(zone)).toEqual([]);
    const compiled = compileTerrainOverrides(zones);
    const n = geoidUndulation(giza.anchor.latDeg, giza.anchor.lonDeg);
    // The data's mound peaks about 45 m east and 30 m south of Khufu's centre (107 m above sea level).
    const lat = (giza.anchor.latDeg - 30 / M_LAT) * DEG;
    const lon = (giza.anchor.lonDeg + 45 / M_LON) * DEG;
    expect(overrideAt(compiled, lat, lon, 107 + n)).toBeCloseTo(59.9 + n, 1);
    // Khufu's south-west corner: model x is west, so the frame is turned correctly when this is flattened too.
    const swLat = (giza.anchor.latDeg - 110 / M_LAT) * DEG;
    const swLon = (giza.anchor.lonDeg - 110 / M_LON) * DEG;
    expect(overrideAt(compiled, swLat, swLon, 64 + n)).toBeCloseTo(59.9 + n, 1);
    // Well outside every platform (500 m north of Khufu) the data stays.
    expect(overrideAt(compiled, (giza.anchor.latDeg + 500 / M_LAT) * DEG, giza.anchor.lonDeg * DEG, 33 + n)).toBe(33 + n);
  });

  it('registers no zone for a model without terrain', () => {
    const eiffel = LANDMARK_MODELS['eiffel-tower'];
    expect(eiffel.terrain).toBeUndefined();
    expect(landmarkTerrainOverrides([eiffel])).toHaveLength(Object.values(LANDMARK_TERRAIN).reduce((n, c) => n + c.zones.length, 0));
  });
});
