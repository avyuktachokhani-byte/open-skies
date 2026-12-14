/** Shared set-up for the buildings unit tests (not a test file itself). */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ecefToGeodetic, geodeticToEcef, type Geodetic } from '@/lib/geo/ecef';
import { ellipsoidNormal } from '@/lib/geo/frames';
import type { Vec3 } from '@/sim/types';
import type { BuildingPolygon, DecodedBuildings } from '@/engine/world/buildings/mvt';
import { tileFrame, tileXToLon, tileYToLat, type TileFrame } from '@/engine/world/buildings/tiles';

/** The real tile checked in under tests/fixtures/buildings (Mont-Saint-Michel, see ATTRIBUTION.txt). */
export const FIXTURE_TILE = { z: 14, x: 8123, y: 5651 } as const;

export function fixtureBytes(): Uint8Array {
  const path = fileURLToPath(new URL('../../../fixtures/buildings/openfreemap-14-8123-5651.pbf', import.meta.url));
  return new Uint8Array(readFileSync(path));
}

/** A synthetic tile for geometry and collision tests: Midtown Manhattan, z14. */
export const TILE = { z: 14, x: 4824, y: 6157 } as const;
export const EXTENT = 4096;

/** Geodetic position (radians) of a point given in tile units. */
export function unitToLatLon(u: number, v: number, tile: { z: number; x: number; y: number } = TILE): {
  latRad: number;
  lonRad: number;
} {
  return {
    latRad: tileYToLat(tile.y + v / EXTENT, tile.z),
    lonRad: tileXToLon(tile.x + u / EXTENT, tile.z),
  };
}

/** A flat ring from points in tile units (y south), in the order given. */
export function ring(...points: [number, number][]): Float64Array {
  return Float64Array.from(points.flat());
}

/**
 * An axis-aligned rectangle in tile units, wound like an MVT outline (clockwise on screen,
 * which is positive area in the y-south unit square) or, with `hole`, the other way.
 */
export function rect(u0: number, v0: number, u1: number, v1: number, hole = false): Float64Array {
  const outline = ring([u0, v0], [u1, v0], [u1, v1], [u0, v1]);
  return hole ? ring([u0, v0], [u0, v1], [u1, v1], [u1, v0]) : outline;
}

let nextId = 1;

export function building(
  rings: Float64Array[],
  heightM: number,
  minHeightM = 0,
  colour: string | null = null,
): BuildingPolygon {
  nextId += 1;
  return { featureId: nextId, part: 0, rings, heightM, minHeightM, colour };
}

export function decoded(polygons: BuildingPolygon[]): DecodedBuildings {
  return { extent: EXTENT, polygons, featureCount: polygons.length, hiddenCount: 0 };
}

export function frameOf(tile: { z: number; x: number; y: number } = TILE): TileFrame {
  return tileFrame(tile.z, tile.x, tile.y);
}

/** ECEF of a tile-frame point. */
export function frameToEcef(frame: TileFrame, x: number, y: number, z: number): Vec3 {
  const m = frame.enu;
  return [
    frame.origin[0] + m[0] * x + m[3] * y + m[6] * z,
    frame.origin[1] + m[1] * x + m[4] * y + m[7] * z,
    frame.origin[2] + m[2] * x + m[5] * y + m[8] * z,
  ];
}

/** A tile-frame vector in ECEF. */
export function frameVectorToEcef(frame: TileFrame, x: number, y: number, z: number): Vec3 {
  const m = frame.enu;
  return [m[0] * x + m[3] * y + m[6] * z, m[1] * x + m[4] * y + m[7] * z, m[2] * x + m[5] * y + m[8] * z];
}

/** Ellipsoidal height of a tile-frame point. */
export function frameHeight(frame: TileFrame, x: number, y: number, z: number): number {
  const [ex, ey, ez] = frameToEcef(frame, x, y, z);
  const out: Geodetic = { lat: 0, lon: 0, height: 0 };
  return ecefToGeodetic(ex, ey, ez, out).height;
}

/** ECEF of a geodetic point. */
export function ecef(latRad: number, lonRad: number, heightM: number): Vec3 {
  return geodeticToEcef(latRad, lonRad, heightM, [0, 0, 0]);
}

/** The local downward unit vector (ECEF) at a point. */
export function down(latRad: number, lonRad: number): Vec3 {
  const [x, y, z] = ellipsoidNormal(latRad, lonRad, [0, 0, 0]);
  return [-x, -y, -z];
}

/** Unit ECEF direction from one geodetic point to another. */
export function directionBetween(
  from: { latRad: number; lonRad: number; heightM: number },
  to: { latRad: number; lonRad: number; heightM: number },
): { dir: Vec3; distance: number } {
  const a = ecef(from.latRad, from.lonRad, from.heightM);
  const b = ecef(to.latRad, to.lonRad, to.heightM);
  const d: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const distance = Math.hypot(d[0], d[1], d[2]);
  return { dir: [d[0] / distance, d[1] / distance, d[2] / distance], distance };
}
