/**
 * Decodes the `building` layer of an OpenMapTiles vector tile (Mapbox Vector Tile 2.1) into
 * footprints clipped exactly to the tile square. Pure (runs in the worker and in Node tests).
 *
 * What the tiles really contain (checked on 2026-12-14 against the OpenFreeMap planet release
 * 20261122, Manhattan, Paris and Tokyo at zoom 14):
 *   render_height      on every feature, metres above ground (whole metres). The generator fills
 *                      it from OSM height, else building:levels * 3.66 m, else 5 m.
 *   render_min_height  on every feature (0 for most; the underside of a building:part).
 *   hide_3d            true on the outline of a building that is mapped with building:parts;
 *                      the parts carry the shape, the outline must not be extruded.
 *   colour             OSM building:colour, about half the features (named colours or #rrggbb).
 * Features with identical properties are merged into multipolygons (one feature in Paris holds
 * 1000 buildings), so every polygon of a feature is treated as its own building.
 * Missing or unusable heights get DEFAULT_HEIGHT_M, the schema's own default.
 *
 * Geometry extends 64 units (of 4096) beyond the tile as a render buffer. Footprints are
 * clipped to the exact tile square here, so a building that straddles two tiles is drawn
 * exactly once, in two halves that meet on the tile edge.
 */
import { PbfReader } from 'pbf';
import { VectorTile, type VectorTileFeature } from '@mapbox/vector-tile';

/** Height given to a building whose tile feature has no usable render_height, metres (OpenMapTiles' default). */
export const DEFAULT_HEIGHT_M = 5;
/** Anything taller than this is a data error (the tallest building is 828 m), metres. */
export const MAX_HEIGHT_M = 1_000;

export interface BuildingPolygon {
  /** Feature id from the tile (OSM based; shared by the polygons of a merged feature). */
  featureId: number;
  /** Index of the polygon within its feature. */
  part: number;
  /**
   * Rings in tile units (0..extent, y pointing south): the outline first, then holes. Each is
   * a flat [x0, y0, x1, y1, ...] list without a closing point.
   */
  rings: Float64Array[];
  /** Roof height above the ground, metres. */
  heightM: number;
  /** Height of the underside above the ground, metres (0 for an ordinary building). */
  minHeightM: number;
  /** OSM building:colour as given, or null. */
  colour: string | null;
}

export interface DecodedBuildings {
  /** Tile units per tile side (4096 for OpenMapTiles). */
  extent: number;
  polygons: BuildingPolygon[];
  /** Features in the building layer. */
  featureCount: number;
  /** Features left out because they carry hide_3d. */
  hiddenCount: number;
}

/** Decodes the building layer of a tile; an empty tile or one without buildings gives no polygons. */
export function decodeBuildingTile(bytes: Uint8Array): DecodedBuildings {
  if (bytes.byteLength === 0) {
    return { extent: 4096, polygons: [], featureCount: 0, hiddenCount: 0 };
  }
  const tile = new VectorTile(new PbfReader(bytes));
  const layer = tile.layers.building;
  if (layer === undefined) {
    return { extent: 4096, polygons: [], featureCount: 0, hiddenCount: 0 };
  }
  const extent = layer.extent;
  const polygons: BuildingPolygon[] = [];
  let hiddenCount = 0;
  for (let i = 0; i < layer.length; i += 1) {
    const feature = layer.feature(i);
    if (feature.type !== 3) {
      continue;
    }
    const properties = feature.properties;
    if (properties.hide_3d === true) {
      hiddenCount += 1;
      continue;
    }
    const heights = featureHeights(properties);
    if (heights === null) {
      continue;
    }
    const colour = typeof properties.colour === 'string' && properties.colour.length > 0 ? properties.colour : null;
    const featureId = typeof feature.id === 'number' ? feature.id : -1 - i;
    let part = 0;
    for (const rings of groupRings(feature, extent)) {
      polygons.push({
        featureId,
        part,
        rings,
        heightM: heights.height,
        minHeightM: heights.minHeight,
        colour,
      });
      part += 1;
    }
  }
  return { extent, polygons, featureCount: layer.length, hiddenCount };
}

/** Roof and underside heights of a feature, or null when it has no volume. */
export function featureHeights(
  properties: Record<string, number | string | boolean>,
): { height: number; minHeight: number } | null {
  const rawHeight = Number(properties.render_height);
  const rawMin = Number(properties.render_min_height);
  const height = Number.isFinite(rawHeight) && rawHeight > 0 ? Math.min(rawHeight, MAX_HEIGHT_M) : DEFAULT_HEIGHT_M;
  const minHeight = Number.isFinite(rawMin) && rawMin > 0 ? rawMin : 0;
  if (minHeight >= height) {
    return null;
  }
  return { height, minHeight };
}

/** Splits a feature's rings into polygons (outline + holes) by winding, clipped to the tile. */
function groupRings(feature: VectorTileFeature, extent: number): Float64Array[][] {
  const polygons: Float64Array[][] = [];
  let current: Float64Array[] | null = null;
  let outerSign = 0;
  for (const ring of feature.loadGeometry()) {
    let count = ring.length;
    if (count > 1 && ring[0].x === ring[count - 1].x && ring[0].y === ring[count - 1].y) {
      count -= 1;
    }
    if (count < 3) {
      continue;
    }
    const flat = new Float64Array(count * 2);
    for (let k = 0; k < count; k += 1) {
      flat[k * 2] = ring[k].x;
      flat[k * 2 + 1] = ring[k].y;
    }
    const area = ringArea(flat);
    if (area === 0) {
      continue;
    }
    const sign = Math.sign(area);
    if (outerSign === 0) {
      outerSign = sign;
    }
    const isOuter = sign === outerSign;
    if (!isOuter && current === null) {
      // A hole without an outline: malformed, skip it.
      continue;
    }
    const clipped = clipRingToSquare(flat, 0, extent);
    const usable = clipped !== null && Math.abs(ringArea(clipped)) > 1e-9;
    if (isOuter) {
      if (current !== null && current.length > 0) {
        polygons.push(current);
      }
      // An outline clipped away entirely leaves an empty polygon that swallows its holes.
      current = usable ? [clipped] : [];
    } else if (current !== null && current.length > 0 && usable) {
      current.push(clipped);
    }
  }
  if (current !== null && current.length > 0) {
    polygons.push(current);
  }
  return polygons;
}

/** Shoelace area of a flat ring (positive when counter-clockwise in a y-up frame). */
export function ringArea(ring: ArrayLike<number>): number {
  const n = ring.length / 2;
  let sum = 0;
  for (let i = 0, j = n - 1; i < n; j = i, i += 1) {
    sum += (ring[j * 2] - ring[i * 2]) * (ring[j * 2 + 1] + ring[i * 2 + 1]);
  }
  return sum / 2;
}

/**
 * Sutherland–Hodgman clip of a ring to the square [min, max]^2.
 * @returns the ring itself when it lies inside, a new clipped ring, or null when nothing is left.
 */
export function clipRingToSquare(ring: Float64Array, min: number, max: number): Float64Array | null {
  let inside = true;
  for (let i = 0; i < ring.length; i += 1) {
    if (ring[i] < min || ring[i] > max) {
      inside = false;
      break;
    }
  }
  if (inside) {
    return ring;
  }
  let points: number[] = Array.from(ring);
  // Each pass keeps the part of the ring on one side of one border line.
  const passes: [axis: 0 | 1, limit: number, keepAbove: boolean][] = [
    [0, min, true],
    [0, max, false],
    [1, min, true],
    [1, max, false],
  ];
  for (const [axis, limit, keepAbove] of passes) {
    const n = points.length / 2;
    if (n === 0) {
      break;
    }
    const output: number[] = [];
    const isIn = (k: number) => (keepAbove ? points[k * 2 + axis] >= limit : points[k * 2 + axis] <= limit);
    for (let i = 0; i < n; i += 1) {
      const j = (i + n - 1) % n;
      const currentIn = isIn(i);
      const previousIn = isIn(j);
      if (currentIn !== previousIn) {
        const a = points[j * 2 + axis];
        const b = points[i * 2 + axis];
        const t = (limit - a) / (b - a);
        const other = 1 - axis;
        const crossing = points[j * 2 + other] + t * (points[i * 2 + other] - points[j * 2 + other]);
        if (axis === 0) {
          output.push(limit, crossing);
        } else {
          output.push(crossing, limit);
        }
      }
      if (currentIn) {
        output.push(points[i * 2], points[i * 2 + 1]);
      }
    }
    points = output;
  }
  // Drop repeated points the clipping may have produced.
  const cleaned: number[] = [];
  const n = points.length / 2;
  for (let i = 0; i < n; i += 1) {
    const x = points[i * 2];
    const y = points[i * 2 + 1];
    const last = cleaned.length;
    if (last >= 2 && cleaned[last - 2] === x && cleaned[last - 1] === y) {
      continue;
    }
    cleaned.push(x, y);
  }
  while (cleaned.length >= 4 && cleaned[0] === cleaned[cleaned.length - 2] && cleaned[1] === cleaned[cleaned.length - 1]) {
    cleaned.length -= 2;
  }
  return cleaned.length >= 6 ? Float64Array.from(cleaned) : null;
}
