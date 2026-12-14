/**
 * Heightmaps for the rendered terrain, sampled from the TerrainStore, i.e. from exactly the data
 * and interpolation `heightAt` uses. Pure (no Cesium); cesiumTerrain.ts wraps this in a Cesium
 * `CustomHeightmapTerrainProvider`.
 *
 * Tiling: Cesium's geographic scheme (2 x 1 tiles at level 0, plate carree). Unlike a
 * Web-Mercator scheme it reaches both poles, so the globe is closed; the store supplies the
 * synthetic cap beyond 85.05 degrees. Each tile is a HEIGHTMAP_SIZE^2 grid including its edges,
 * so neighbouring tiles compute identical heights along shared edges (no cracks at equal
 * level; Cesium's skirts cover level-of-detail steps).
 *
 * Source zoom per Cesium level: a level-L tile spans 180 / 2^L degrees with 64 intervals; a
 * Mercator pixel at zoom z is 360 / (256 * 2^z) degrees of longitude and cos(lat) times that
 * in latitude. z = L - 1 matches the two in longitude; towards the poles the tile's ground
 * footprint shrinks with cos(lat) in longitude only, so the zoom is lowered to match the
 * north-south spacing instead (`renderZoom`). Above the store's finest level the same pixels
 * are interpolated more finely: Cesium keeps refining near the camera (it has no notion of
 * "finest level" for a callback provider), and the mesh then converges onto the bilinear
 * surface `heightAt` returns, which is what keeps wheels on the drawn ground.
 *
 * Triangle budget: 65 x 65 samples = 8 192 triangles per tile (plus skirts), the resolution
 * Cesium's own heightmap terrain uses. Cesium derives the tile's geometric error from the grid
 * size, so a coarser grid would not save triangles: the globe would refine one level further.
 */
import type { TerrainStore } from './TerrainStore';

/** Samples per heightmap edge. */
export const HEIGHTMAP_SIZE = 65;

/**
 * Source zoom level for a Cesium geographic tile.
 * @param level Cesium tile level (0 = two tiles covering the globe).
 * @param minAbsLatRad smallest absolute latitude inside the tile, radians.
 * @param maxLevel finest zoom the store serves.
 */
export function renderZoom(level: number, minAbsLatRad: number, maxLevel: number): number {
  const cos = Math.max(Math.cos(Math.min(Math.abs(minAbsLatRad), Math.PI / 2)), 1e-6);
  const zoom = Math.ceil(level - 1 + Math.log2(cos) - 1e-9);
  return Math.min(Math.max(zoom, 0), maxLevel);
}

export interface GeographicRectangle {
  west: number;
  south: number;
  east: number;
  north: number;
}

/** Bounds in radians of tile (x, y) at `level` of the geographic scheme (y counts from the north). */
export function geographicTileRectangle(level: number, x: number, y: number): GeographicRectangle {
  const size = Math.PI / 2 ** level;
  const west = -Math.PI + x * size;
  const north = Math.PI / 2 - y * size;
  return { west, south: north - size, east: west + size, north };
}

/** Heightmap for one Cesium tile from the store (at once when cached, else a promise). */
export function tileHeightmap(
  store: TerrainStore,
  x: number,
  y: number,
  level: number,
): Float32Array | Promise<Float32Array> {
  const { west, south, east, north } = geographicTileRectangle(level, x, y);
  const minAbsLat = south <= 0 && north >= 0 ? 0 : Math.min(Math.abs(south), Math.abs(north));
  const zoom = renderZoom(level, minAbsLat, store.maxLevel);
  return store.heightGrid(west, south, east, north, HEIGHTMAP_SIZE, HEIGHTMAP_SIZE, zoom);
}
