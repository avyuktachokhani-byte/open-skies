/**
 * Web-Mercator tile arithmetic and the local frame every building tile is built in. Pure.
 *
 * Building tiles are OpenMapTiles vector tiles at zoom 14 (the schema's highest zoom, where the
 * `building` layer has every footprint). The XYZ scheme is the same as the terrain tiles', so a
 * building tile and the terrain tile with the same z / x / y cover exactly the same ground.
 *
 * The tile frame: east / north / up axes at the tile's centre on the ellipsoid (height 0),
 * metres. Geometry and collision footprints are stored in it, so float32 keeps sub-millimetre
 * precision anywhere in the tile and the GPU never sees large ECEF numbers.
 */
import { geodeticToEcef } from '@/lib/geo/ecef';
import { ecefToEnuMatrix, ellipsoidNormal } from '@/lib/geo/frames';
import type { Mat3 } from '@/lib/geo/wgs84';
import type { Vec3 } from '@/sim/types';

/** Zoom level of the building tiles (OpenMapTiles has every building at 14, its maximum). */
export const BUILDING_ZOOM = 14;
/** Mean Earth radius used for the small curvature corrections in the tile frame, metres. */
export const CURVATURE_RADIUS_M = 6_371_000;

const MERCATOR_MAX_LAT = Math.atan(Math.sinh(Math.PI));

/** Unique numeric key of a tile (exact in a double for z <= 21). */
export function buildingTileKey(z: number, x: number, y: number): number {
  return (z * 4194304 + x) * 4194304 + y;
}

/** Fractional tile x of a longitude (radians) at zoom z, wrapped to [0, 2^z). */
export function lonToTileX(lonRad: number, z: number): number {
  let unit = (lonRad + Math.PI) / (2 * Math.PI);
  unit -= Math.floor(unit);
  return unit * 2 ** z;
}

/** Fractional tile y of a latitude (radians) at zoom z, clamped to the Mercator square. */
export function latToTileY(latRad: number, z: number): number {
  const lat = Math.min(Math.max(latRad, -MERCATOR_MAX_LAT), MERCATOR_MAX_LAT);
  const unit = (1 - Math.asinh(Math.tan(lat)) / Math.PI) / 2;
  return Math.min(Math.max(unit, 0), 1) * 2 ** z;
}

/** Longitude (radians) of a fractional tile x at zoom z. */
export function tileXToLon(tileX: number, z: number): number {
  return (tileX / 2 ** z) * 2 * Math.PI - Math.PI;
}

/** Latitude (radians) of a fractional tile y at zoom z. */
export function tileYToLat(tileY: number, z: number): number {
  return Math.atan(Math.sinh(Math.PI * (1 - (2 * tileY) / 2 ** z)));
}

/** Wraps a tile x index around the antimeridian. */
export function wrapX(x: number, z: number): number {
  const n = 2 ** z;
  return ((x % n) + n) % n;
}

/** Geographic bounds of a tile, radians. */
export interface TileBounds {
  west: number;
  east: number;
  north: number;
  south: number;
}

export function tileBounds(z: number, x: number, y: number): TileBounds {
  return {
    west: tileXToLon(x, z),
    east: tileXToLon(x + 1, z),
    north: tileYToLat(y, z),
    south: tileYToLat(y + 1, z),
  };
}

/** The east-north-up frame at the centre of a tile, on the ellipsoid. */
export interface TileFrame {
  /** Centre of the tile, radians. */
  latRad: number;
  lonRad: number;
  /** ECEF of the frame origin (the centre at height 0), metres. */
  origin: Vec3;
  /** Rows: the local east, north and up axes in ECEF. */
  enu: Mat3;
}

export function tileFrame(z: number, x: number, y: number): TileFrame {
  const latRad = tileYToLat(y + 0.5, z);
  const lonRad = tileXToLon(x + 0.5, z);
  return {
    latRad,
    lonRad,
    origin: geodeticToEcef(latRad, lonRad, 0, [0, 0, 0]),
    enu: ecefToEnuMatrix(latRad, lonRad, [0, 0, 0, 0, 0, 0, 0, 0, 0]),
  };
}

const scratchPoint: Vec3 = [0, 0, 0];
const scratchNormal: Vec3 = [0, 0, 0];

/**
 * A geodetic point in a tile frame: the frame coordinates of the point at height 0 (`out[0..2]`)
 * and of the ellipsoid normal there (`out[3..5]`). The point at height h is `p + h * n`, exactly.
 */
export function toFrame(frame: TileFrame, latRad: number, lonRad: number, out: Float64Array | number[]): void {
  geodeticToEcef(latRad, lonRad, 0, scratchPoint);
  ellipsoidNormal(latRad, lonRad, scratchNormal);
  const m = frame.enu;
  const dx = scratchPoint[0] - frame.origin[0];
  const dy = scratchPoint[1] - frame.origin[1];
  const dz = scratchPoint[2] - frame.origin[2];
  out[0] = m[0] * dx + m[1] * dy + m[2] * dz;
  out[1] = m[3] * dx + m[4] * dy + m[5] * dz;
  out[2] = m[6] * dx + m[7] * dy + m[8] * dz;
  const [nx, ny, nz] = scratchNormal;
  out[3] = m[0] * nx + m[1] * ny + m[2] * nz;
  out[4] = m[3] * nx + m[4] * ny + m[5] * nz;
  out[5] = m[6] * nx + m[7] * ny + m[8] * nz;
}

/**
 * Local east / north of a geodetic point in a tile frame (height 0), metres. Same mapping as
 * `toFrame`, so footprints and queries agree exactly.
 */
export function frameEastNorth(frame: TileFrame, latRad: number, lonRad: number, out: { x: number; y: number }): void {
  geodeticToEcef(latRad, lonRad, 0, scratchPoint);
  const m = frame.enu;
  const dx = scratchPoint[0] - frame.origin[0];
  const dy = scratchPoint[1] - frame.origin[1];
  const dz = scratchPoint[2] - frame.origin[2];
  out.x = m[0] * dx + m[1] * dy + m[2] * dz;
  out.y = m[3] * dx + m[4] * dy + m[5] * dz;
}
