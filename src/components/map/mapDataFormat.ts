/**
 * The bundled world-map data (public/data/world-map.json), drawn by our own canvas renderer:
 * Natural Earth 1:50m land, lakes and land borders, populated places and country label points
 * (public domain, naturalearthdata.com). Written by scripts/build-gazetteer.ts.
 *
 * Geometry is stored as integer degrees x `scale`, delta-encoded: [lon0, lat0, dLon1, dLat1, ...].
 * Pure: no DOM, used by the build script, the browser and the unit tests.
 */

export const WORLD_MAP_VERSION = 1;

/** [name, lat, lon, rank (0 = most important ... 10), capital (1) or not (0)] */
export type MapCityRecord = [string, number, number, number, number];
/** [name, label lat, label lon, smallest zoom the label suits (Natural Earth min_label)] */
export type MapCountryRecord = [string, number, number, number];

export interface WorldMapFile {
  v: typeof WORLD_MAP_VERSION;
  generated: string;
  /** Integer units per degree. */
  scale: number;
  /** Closed rings of land (coastlines). */
  land: number[][];
  /** Closed rings of the large lakes (holes in the land). */
  lakes: number[][];
  /** Land borders between countries, as lines. */
  borders: number[][];
  cities: MapCityRecord[];
  countries: MapCountryRecord[];
}

/** One ring or line, as flat [lon, lat, lon, lat, ...] degrees. */
export type DegreeLine = Float64Array;

export interface WorldMapData {
  generated: string;
  land: DegreeLine[];
  lakes: DegreeLine[];
  borders: DegreeLine[];
  cities: { name: string; latDeg: number; lonDeg: number; rank: number; capital: boolean }[];
  countries: { name: string; latDeg: number; lonDeg: number; minZoom: number }[];
}

/**
 * Quantizes a line of [lon, lat] pairs to `scale` units and delta-encodes it. Repeated points
 * (after quantizing) are dropped; returns null when fewer than `minPoints` remain.
 */
export function encodeLine(points: readonly (readonly number[])[], scale: number, minPoints: number): number[] | null {
  const out: number[] = [];
  let lastX = 0;
  let lastY = 0;
  let count = 0;
  for (const point of points) {
    const x = Math.round(point[0] * scale);
    const y = Math.round(point[1] * scale);
    if (count > 0 && x === lastX && y === lastY) {
      continue;
    }
    if (count === 0) {
      out.push(x, y);
    } else {
      out.push(x - lastX, y - lastY);
    }
    lastX = x;
    lastY = y;
    count++;
  }
  return count >= minPoints ? out : null;
}

/** Inverse of `encodeLine`: flat [lon, lat, ...] degrees. */
export function decodeLine(encoded: readonly number[], scale: number): DegreeLine {
  const out = new Float64Array(encoded.length);
  let x = 0;
  let y = 0;
  for (let i = 0; i + 1 < encoded.length; i += 2) {
    x += encoded[i];
    y += encoded[i + 1];
    out[i] = x / scale;
    out[i + 1] = y / scale;
  }
  return out;
}

function isFile(value: unknown): value is WorldMapFile {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const file = value as Partial<WorldMapFile>;
  return (
    file.v === WORLD_MAP_VERSION &&
    typeof file.scale === 'number' &&
    file.scale > 0 &&
    Array.isArray(file.land) &&
    Array.isArray(file.lakes) &&
    Array.isArray(file.borders) &&
    Array.isArray(file.cities) &&
    Array.isArray(file.countries)
  );
}

/** Decodes the JSON file; throws on an unexpected shape. */
export function decodeWorldMap(json: unknown): WorldMapData {
  if (!isFile(json)) {
    throw new Error('not a world-map file (version 1)');
  }
  const lines = (list: number[][]) => list.map((line) => decodeLine(line, json.scale));
  return {
    generated: json.generated,
    land: lines(json.land),
    lakes: lines(json.lakes),
    borders: lines(json.borders),
    cities: json.cities.map(([name, lat, lon, rank, capital]) => ({
      name,
      latDeg: lat,
      lonDeg: lon,
      rank,
      capital: capital === 1,
    })),
    countries: json.countries.map(([name, lat, lon, minZoom]) => ({ name, latDeg: lat, lonDeg: lon, minZoom })),
  };
}
