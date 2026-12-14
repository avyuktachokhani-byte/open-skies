/**
 * Turns the decoded footprints of one tile into GPU-ready meshes and the collision data for the
 * same buildings. Pure: runs in the buildings worker (and in Node tests), never on the frame loop.
 *
 * Geometry
 * --------
 * - Positions are in the tile frame (tiles.ts): east / north / up metres from the tile centre
 *   on the ellipsoid, computed exactly (geodetic -> ECEF -> frame), so roofs are level with
 *   the ellipsoid and the drawn buildings meet the collision prisms to the millimetre.
 * - Each building is a prism: walls along every footprint edge (outline and holes) and a flat
 *   roof triangulated with earcut (holes respected). Building parts that start above the ground
 *   (render_min_height > 0) also get an underside.
 * - Winding is counter-clockwise seen from outside (front faces), normals point outwards:
 *   walls horizontally, roofs along the ellipsoid normal.
 * - A building that straddles two tiles is clipped to each and drawn as two closed halves that
 *   meet on the tile border. The walls along the border are kept: back to back they are hidden
 *   inside the building, and they close the step if the halves' grounds differ slightly.
 *
 * Heights
 * -------
 * - The ground of a building is the LOWEST terrain height under any of its footprint corners
 *   (from the terrain tile handed in). Footprints that overlap (building:parts stacked on one
 *   another, a tower on its podium) share the lowest ground of the group, so parts stack
 *   without gaps on a slope.
 * - Roof = ground + render_height; underside = ground + render_min_height, and walls of a
 *   building standing on the ground reach SINK_M below the ground so that nothing floats where
 *   the drawn terrain lies a little lower than the samples.
 */
import earcut from 'earcut';
import { buildingColours, buildingHash } from './colours';
import { excluded, type ExclusionZone } from './exclusions';
import { ringArea, type BuildingPolygon, type DecodedBuildings } from './mvt';
import { tileFrame, tileXToLon, tileYToLat, toFrame } from './tiles';

/** Walls of buildings that stand on the ground continue this far below it, metres. */
export const SINK_M = 5;
/**
 * Vertices per mesh chunk. Turning a chunk into a Cesium primitive costs main-thread time in
 * proportion to its size (measured: about 8 000 vertices per millisecond, mostly Cesium copying
 * the arrays), so chunks are kept small enough to upload one or two per frame within ~3 ms.
 */
export const MAX_CHUNK_VERTICES = 16_384;
/** Collision grid cell size, metres. */
export const GRID_CELL_M = 32;
/** Footprint edges shorter than this get no wall, metres. */
const MIN_EDGE_M = 1e-3;
/** Corners turning by less than about 25 degrees are shaded smoothly (cos 25°). */
const SMOOTH_TURN_COS = 0.906;

/** Terrain under a tile: one terrain tile's heights (any zoom whose tile contains the building tile). */
export interface TerrainPatch {
  z: number;
  x: number;
  y: number;
  /** Samples per side (256 for terrarium tiles). */
  size: number;
  /** size x size ellipsoidal heights at pixel centres, row-major from the north-west corner. */
  heights: Float32Array;
}

export type TileGround = { kind: 'patch'; patch: TerrainPatch } | { kind: 'constant'; heightM: number };

export interface TileBuildInput {
  z: number;
  x: number;
  y: number;
  decoded: DecodedBuildings;
  ground: TileGround;
  exclusions: readonly ExclusionZone[];
}

/** One drawable piece of a tile (16-bit indices). */
export interface MeshChunk {
  /** x, y, z in the tile frame, metres. */
  positions: Float32Array;
  /** Unit normals * 127, in the tile frame. */
  normals: Int8Array;
  /** sRGB, 4 bytes per vertex (alpha 255). */
  colours: Uint8Array;
  indices: Uint16Array;
  /** Centre and radius of a sphere around every vertex, tile frame. */
  boundingSphere: [number, number, number, number];
}

/**
 * Collision prisms of a tile in flat arrays (transferable). Footprint coordinates are tile-frame
 * east / north metres at height 0; heights are ellipsoidal metres.
 */
export interface TileCollisionData {
  prismCount: number;
  bottoms: Float32Array;
  tops: Float32Array;
  /** Per prism: first ring index; prismRings[count] closes the last. */
  prismRings: Uint32Array;
  /** Per ring: first vertex index; ringVertices[ringCount] closes the last. */
  ringVertices: Uint32Array;
  /** x, y per vertex. */
  coords: Float32Array;
  /** minX, minY, maxX, maxY per prism. */
  boxes: Float32Array;
  grid: {
    minX: number;
    minY: number;
    cellSize: number;
    cols: number;
    rows: number;
    /** Per cell: first entry in `items`; cellStart[cols * rows] closes the last. */
    cellStart: Uint32Array;
    items: Uint32Array;
  };
}

export interface TallBuilding {
  /** Roof, ellipsoidal metres. */
  roofM: number;
  /** render_height, metres above its ground. */
  heightM: number;
  /** A point inside the footprint, radians. */
  latRad: number;
  lonRad: number;
}

export interface TileBuildStats {
  /** Buildings (polygons) built. */
  buildings: number;
  /** Buildings left out because an exclusion zone covers them. */
  excluded: number;
  triangles: number;
  vertices: number;
  /** Bytes of vertex and index data. */
  meshBytes: number;
  /** Milliseconds spent building (not decoding). */
  buildMs: number;
  /** The tallest roofs of the tile, highest first (at most TALLEST_PER_TILE). */
  tallest: TallBuilding[];
}

export interface TileBuildResult {
  chunks: MeshChunk[];
  collision: TileCollisionData;
  stats: TileBuildStats;
}

export const TALLEST_PER_TILE = 8;

/** A footprint prepared for building: frame coordinates, triangulation, ground. */
interface Prepared {
  polygon: BuildingPolygon;
  /** Per vertex: frame x, y, z at height 0 and the normal nx, ny, nz. */
  frame: Float64Array;
  /** First vertex of each ring, plus the total vertex count. */
  ringStarts: number[];
  /** Roof triangles (vertex indices), counter-clockwise seen from above. */
  triangles: number[];
  /** Interior point, frame east / north. */
  insideX: number;
  insideY: number;
  latRad: number;
  lonRad: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  /** Lowest terrain under the footprint corners. */
  lowest: number;
  group: number;
}

/** Builds a tile. Deterministic for a given input. */
export function buildTile(input: TileBuildInput): TileBuildResult {
  const started = performance.now();
  const { z, x, y, decoded } = input;
  const frame = tileFrame(z, x, y);
  const extent = decoded.extent;
  const scratch = [0, 0, 0, 0, 0, 0];
  const heightAt = groundSampler(input.ground, z, x, y, extent);

  const prepared: Prepared[] = [];
  let excludedCount = 0;
  for (const polygon of decoded.polygons) {
    const item = prepare(polygon, frame, x, y, z, extent, scratch, heightAt);
    if (item === null) {
      continue;
    }
    if (input.exclusions.length > 0 && excluded(input.exclusions, item.latRad, item.lonRad)) {
      excludedCount += 1;
      continue;
    }
    prepared.push(item);
  }

  const groundOf = groundGroups(prepared);

  const chunks: MeshChunk[] = [];
  const writer = new ChunkWriter();
  let triangles = 0;
  for (let i = 0; i < prepared.length; i += 1) {
    const item = prepared[i];
    const size = sizeOf(item);
    if (size.vertices > MAX_CHUNK_VERTICES || size.indices > MAX_CHUNK_INDICES) {
      // A single footprint this complex is a mapping error; it would not fit a 16-bit chunk.
      continue;
    }
    if (writer.vertexCount + size.vertices > MAX_CHUNK_VERTICES || writer.indexCount + size.indices > MAX_CHUNK_INDICES) {
      chunks.push(writer.finish());
    }
    triangles += writeBuilding(writer, item, groundOf[item.group]);
  }
  if (writer.vertexCount > 0) {
    chunks.push(writer.finish());
  }

  const collision = collisionData(prepared, groundOf);

  const tallest: TallBuilding[] = prepared
    .map((item) => ({
      roofM: groundOf[item.group] + item.polygon.heightM,
      heightM: item.polygon.heightM,
      latRad: item.latRad,
      lonRad: item.lonRad,
    }))
    .sort((a, b) => b.roofM - a.roofM)
    .slice(0, TALLEST_PER_TILE);

  let vertices = 0;
  let meshBytes = 0;
  for (const chunk of chunks) {
    vertices += chunk.positions.length / 3;
    meshBytes += chunk.positions.byteLength + chunk.normals.byteLength + chunk.colours.byteLength + chunk.indices.byteLength;
  }
  return {
    chunks,
    collision,
    stats: {
      buildings: prepared.length,
      excluded: excludedCount,
      triangles,
      vertices,
      meshBytes,
      buildMs: performance.now() - started,
      tallest,
    },
  };
}

/** Terrain height (ellipsoidal) at a point given in the building tile's units. */
type UnitHeight = (u: number, v: number) => number;

function groundSampler(ground: TileGround, z: number, x: number, y: number, extent: number): UnitHeight {
  if (ground.kind === 'constant') {
    const height = ground.heightM;
    return () => height;
  }
  const { patch } = ground;
  const scale = 2 ** (z - patch.z);
  const size = patch.size;
  const heights = patch.heights;
  const last = size - 1;
  // Pixel coordinates in the patch whose integer values are pixel centres.
  return (u, v) => {
    const px = ((x + u / extent) / scale - patch.x) * size - 0.5;
    const py = ((y + v / extent) / scale - patch.y) * size - 0.5;
    const cx = Math.min(Math.max(px, 0), last);
    const cy = Math.min(Math.max(py, 0), last);
    const i0 = Math.min(Math.floor(cx), last - 1);
    const j0 = Math.min(Math.floor(cy), last - 1);
    const fx = cx - i0;
    const fy = cy - j0;
    const row0 = j0 * size;
    const row1 = row0 + size;
    const top = heights[row0 + i0] * (1 - fx) + heights[row0 + i0 + 1] * fx;
    const bottom = heights[row1 + i0] * (1 - fx) + heights[row1 + i0 + 1] * fx;
    return top * (1 - fy) + bottom * fy;
  };
}

function prepare(
  polygon: BuildingPolygon,
  frame: ReturnType<typeof tileFrame>,
  tx: number,
  ty: number,
  z: number,
  extent: number,
  scratch: number[],
  heightAt: UnitHeight,
): Prepared | null {
  let total = 0;
  for (const ring of polygon.rings) {
    total += ring.length / 2;
  }
  const frameCoords = new Float64Array(total * 6);
  const units = new Float64Array(total * 2);
  const ringStarts: number[] = [];
  const flat: number[] = [];
  const holes: number[] = [];
  let lowest = Infinity;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let vertex = 0;

  for (let r = 0; r < polygon.rings.length; r += 1) {
    const ring = polygon.rings[r];
    const count = ring.length / 2;
    // Tile units have y pointing south; the frame has y pointing north, which mirrors the
    // winding. Outlines are made counter-clockwise and holes clockwise in the frame.
    const unitArea = -ringArea(ring);
    const reverse = r === 0 ? unitArea < 0 : unitArea > 0;
    ringStarts.push(vertex);
    if (r > 0) {
      holes.push(vertex);
    }
    for (let k = 0; k < count; k += 1) {
      const source = reverse ? count - 1 - k : k;
      const u = ring[source * 2];
      const v = ring[source * 2 + 1];
      const lat = tileYToLat(ty + v / extent, z);
      const lon = tileXToLon(tx + u / extent, z);
      toFrame(frame, lat, lon, scratch);
      frameCoords.set(scratch, vertex * 6);
      units[vertex * 2] = u;
      units[vertex * 2 + 1] = v;
      flat.push(scratch[0], scratch[1]);
      minX = Math.min(minX, scratch[0]);
      maxX = Math.max(maxX, scratch[0]);
      minY = Math.min(minY, scratch[1]);
      maxY = Math.max(maxY, scratch[1]);
      lowest = Math.min(lowest, heightAt(u, v));
      vertex += 1;
    }
  }
  ringStarts.push(vertex);

  const raw = earcut(flat, holes.length > 0 ? holes : undefined, 2);
  if (raw.length === 0) {
    return null;
  }
  // Orient every triangle counter-clockwise (up-facing) and find the largest one.
  const triangles: number[] = [];
  let largest = -1;
  let insideX = 0;
  let insideY = 0;
  let insideU = 0;
  let insideV = 0;
  for (let t = 0; t < raw.length; t += 3) {
    let a = raw[t];
    let b = raw[t + 1];
    const c = raw[t + 2];
    const area =
      (flat[b * 2] - flat[a * 2]) * (flat[c * 2 + 1] - flat[a * 2 + 1]) -
      (flat[c * 2] - flat[a * 2]) * (flat[b * 2 + 1] - flat[a * 2 + 1]);
    if (area < 0) {
      [a, b] = [b, a];
    }
    triangles.push(a, b, c);
    if (Math.abs(area) > largest) {
      largest = Math.abs(area);
      insideX = (flat[a * 2] + flat[b * 2] + flat[c * 2]) / 3;
      insideY = (flat[a * 2 + 1] + flat[b * 2 + 1] + flat[c * 2 + 1]) / 3;
      insideU = (units[a * 2] + units[b * 2] + units[c * 2]) / 3;
      insideV = (units[a * 2 + 1] + units[b * 2 + 1] + units[c * 2 + 1]) / 3;
    }
  }
  if (!(largest > 0)) {
    return null;
  }
  return {
    polygon,
    frame: frameCoords,
    ringStarts,
    triangles,
    insideX,
    insideY,
    latRad: tileYToLat(ty + insideV / extent, z),
    lonRad: tileXToLon(tx + insideU / extent, z),
    minX,
    minY,
    maxX,
    maxY,
    lowest,
    group: 0,
  };
}

/** Even-odd point-in-polygon over all rings of a prepared footprint (frame east / north). */
function containsPoint(item: Prepared, px: number, py: number): boolean {
  if (px < item.minX || px > item.maxX || py < item.minY || py > item.maxY) {
    return false;
  }
  const coords = item.frame;
  let inside = false;
  for (let r = 0; r + 1 < item.ringStarts.length; r += 1) {
    const start = item.ringStarts[r];
    const end = item.ringStarts[r + 1];
    for (let i = start, j = end - 1; i < end; j = i, i += 1) {
      const yi = coords[i * 6 + 1];
      const yj = coords[j * 6 + 1];
      if (yi > py !== yj > py) {
        const xi = coords[i * 6];
        const xj = coords[j * 6];
        if (px < xi + ((py - yi) / (yj - yi)) * (xj - xi)) {
          inside = !inside;
        }
      }
    }
  }
  return inside;
}

/**
 * Groups footprints that overlap (one's interior point inside the other) and returns the
 * lowest ground of each group; sets `item.group`.
 */
function groundGroups(items: Prepared[]): number[] {
  const parent = items.map((_, i) => i);
  const find = (i: number): number => {
    let root = i;
    while (parent[root] !== root) {
      root = parent[root];
    }
    let node = i;
    while (parent[node] !== root) {
      const next = parent[node];
      parent[node] = root;
      node = next;
    }
    return root;
  };
  if (items.length > 1) {
    let minX = Infinity;
    let minY = Infinity;
    for (const item of items) {
      minX = Math.min(minX, item.minX);
      minY = Math.min(minY, item.minY);
    }
    const cell = 64;
    const buckets = new Map<number, number[]>();
    const key = (cx: number, cy: number) => cx * 65536 + cy;
    items.forEach((item, index) => {
      const x0 = Math.floor((item.minX - minX) / cell);
      const x1 = Math.floor((item.maxX - minX) / cell);
      const y0 = Math.floor((item.minY - minY) / cell);
      const y1 = Math.floor((item.maxY - minY) / cell);
      for (let cx = x0; cx <= x1; cx += 1) {
        for (let cy = y0; cy <= y1; cy += 1) {
          const list = buckets.get(key(cx, cy));
          if (list === undefined) {
            buckets.set(key(cx, cy), [index]);
          } else {
            list.push(index);
          }
        }
      }
    });
    items.forEach((item, index) => {
      const cx = Math.floor((item.insideX - minX) / cell);
      const cy = Math.floor((item.insideY - minY) / cell);
      for (const other of buckets.get(key(cx, cy)) ?? []) {
        if (other !== index && containsPoint(items[other], item.insideX, item.insideY)) {
          const a = find(index);
          const b = find(other);
          if (a !== b) {
            parent[a] = b;
          }
        }
      }
    });
  }
  const lowestByRoot = new Map<number, number>();
  items.forEach((item, index) => {
    const root = find(index);
    lowestByRoot.set(root, Math.min(lowestByRoot.get(root) ?? Infinity, item.lowest));
  });
  const groups: number[] = [];
  const groupOfRoot = new Map<number, number>();
  items.forEach((item, index) => {
    const root = find(index);
    let group = groupOfRoot.get(root);
    if (group === undefined) {
      group = groups.length;
      groupOfRoot.set(root, group);
      groups.push(lowestByRoot.get(root) ?? 0);
    }
    item.group = group;
  });
  return groups;
}

/** Vertices and indices one building needs. */
function sizeOf(item: Prepared): { vertices: number; indices: number } {
  const n = item.ringStarts[item.ringStarts.length - 1];
  const faces = item.polygon.minHeightM > 0 ? 2 : 1;
  return { vertices: n * 4 + n * faces, indices: n * 6 + item.triangles.length * faces };
}

/** Index capacity of a chunk. */
const MAX_CHUNK_INDICES = MAX_CHUNK_VERTICES * 6;

/** Accumulates buildings into one chunk at a time, in reused buffers. */
class ChunkWriter {
  vertexCount = 0;
  indexCount = 0;
  private readonly positions = new Float32Array(MAX_CHUNK_VERTICES * 3);
  private readonly normals = new Int8Array(MAX_CHUNK_VERTICES * 3);
  private readonly colours = new Uint8Array(MAX_CHUNK_VERTICES * 4);
  private readonly indices = new Uint16Array(MAX_CHUNK_INDICES);
  private min = [Infinity, Infinity, Infinity];
  private max = [-Infinity, -Infinity, -Infinity];

  /** Adds the footprint vertex i of `frame` raised to `height`; returns its index. */
  vertex(frame: Float64Array, i: number, height: number, nx: number, ny: number, nz: number, colour: readonly number[]): number {
    const o = i * 6;
    const v = this.vertexCount;
    const p = v * 3;
    const px = frame[o] + frame[o + 3] * height;
    const py = frame[o + 1] + frame[o + 4] * height;
    const pz = frame[o + 2] + frame[o + 5] * height;
    this.positions[p] = px;
    this.positions[p + 1] = py;
    this.positions[p + 2] = pz;
    this.normals[p] = Math.round(nx * 127);
    this.normals[p + 1] = Math.round(ny * 127);
    this.normals[p + 2] = Math.round(nz * 127);
    const c = v * 4;
    this.colours[c] = colour[0];
    this.colours[c + 1] = colour[1];
    this.colours[c + 2] = colour[2];
    this.colours[c + 3] = 255;
    const { min, max } = this;
    if (px < min[0]) min[0] = px;
    if (px > max[0]) max[0] = px;
    if (py < min[1]) min[1] = py;
    if (py > max[1]) max[1] = py;
    if (pz < min[2]) min[2] = pz;
    if (pz > max[2]) max[2] = pz;
    this.vertexCount = v + 1;
    return v;
  }

  triangle(a: number, b: number, c: number): void {
    const i = this.indexCount;
    this.indices[i] = a;
    this.indices[i + 1] = b;
    this.indices[i + 2] = c;
    this.indexCount = i + 3;
  }

  /** Copies the chunk out and starts an empty one. */
  finish(): MeshChunk {
    const count = this.vertexCount;
    const positions = this.positions.slice(0, count * 3);
    const cx = (this.min[0] + this.max[0]) / 2;
    const cy = (this.min[1] + this.max[1]) / 2;
    const cz = (this.min[2] + this.max[2]) / 2;
    let radiusSquared = 0;
    for (let i = 0; i < positions.length; i += 3) {
      const dx = positions[i] - cx;
      const dy = positions[i + 1] - cy;
      const dz = positions[i + 2] - cz;
      radiusSquared = Math.max(radiusSquared, dx * dx + dy * dy + dz * dz);
    }
    const chunk: MeshChunk = {
      positions,
      normals: this.normals.slice(0, count * 3),
      colours: this.colours.slice(0, count * 4),
      indices: this.indices.slice(0, this.indexCount),
      // Float32 rounding of the positions is far below a centimetre; 1 cm of margin covers it.
      boundingSphere: [cx, cy, cz, Math.sqrt(radiusSquared) + 0.01],
    };
    this.vertexCount = 0;
    this.indexCount = 0;
    this.min = [Infinity, Infinity, Infinity];
    this.max = [-Infinity, -Infinity, -Infinity];
    return chunk;
  }
}

/** Writes one building; returns its triangle count. */
function writeBuilding(writer: ChunkWriter, item: Prepared, ground: number): number {
  const { polygon, frame } = item;
  const colours = buildingColours(polygon.colour, buildingHash(polygon.featureId, polygon.part));
  const top = ground + polygon.heightM;
  const bottom = polygon.minHeightM > 0 ? ground + polygon.minHeightM : ground - SINK_M;
  let triangles = 0;

  // Walls. Each edge is a quad with its own vertices (hard corners); where the footprint turns
  // by less than SMOOTH_TURN_COS (a curved facade drawn as many short edges) the normals of the
  // two edges are averaged at their shared corner, so the facade shades smoothly.
  for (let r = 0; r + 1 < item.ringStarts.length; r += 1) {
    const start = item.ringStarts[r];
    const end = item.ringStarts[r + 1];
    const count = end - start;
    const edgeNormals = new Float64Array(count * 2);
    for (let k = 0; k < count; k += 1) {
      const a = start + k;
      const b = k + 1 < count ? a + 1 : start;
      const dx = frame[b * 6] - frame[a * 6];
      const dy = frame[b * 6 + 1] - frame[a * 6 + 1];
      const length = Math.hypot(dx, dy);
      if (length >= MIN_EDGE_M) {
        // Rings run counter-clockwise (holes clockwise): the outside is on the right.
        edgeNormals[k * 2] = dy / length;
        edgeNormals[k * 2 + 1] = -dx / length;
      }
    }
    /** Normal at the corner between edge `into` and edge `out`, for edge `own`. */
    const cornerNormal = (into: number, out: number, own: number): [number, number] => {
      const ix = edgeNormals[into * 2];
      const iy = edgeNormals[into * 2 + 1];
      const ox = edgeNormals[out * 2];
      const oy = edgeNormals[out * 2 + 1];
      if (ix * ox + iy * oy >= SMOOTH_TURN_COS) {
        const length = Math.hypot(ix + ox, iy + oy);
        return [(ix + ox) / length, (iy + oy) / length];
      }
      return [edgeNormals[own * 2], edgeNormals[own * 2 + 1]];
    };
    for (let k = 0; k < count; k += 1) {
      if (edgeNormals[k * 2] === 0 && edgeNormals[k * 2 + 1] === 0) {
        continue;
      }
      const a = start + k;
      const b = k + 1 < count ? a + 1 : start;
      const previous = (k + count - 1) % count;
      const next = (k + 1) % count;
      const [ax, ay] = cornerNormal(previous, k, k);
      const [bx, by] = cornerNormal(k, next, k);
      const a0 = writer.vertex(frame, a, bottom, ax, ay, 0, colours.facade);
      const b0 = writer.vertex(frame, b, bottom, bx, by, 0, colours.facade);
      const b1 = writer.vertex(frame, b, top, bx, by, 0, colours.facade);
      const a1 = writer.vertex(frame, a, top, ax, ay, 0, colours.facade);
      writer.triangle(a0, b0, b1);
      writer.triangle(a0, b1, a1);
      triangles += 2;
    }
  }

  // Roof, and the underside of a raised part.
  const n = item.ringStarts[item.ringStarts.length - 1];
  const roofBase = writer.vertexCount;
  for (let i = 0; i < n; i += 1) {
    writer.vertex(frame, i, top, frame[i * 6 + 3], frame[i * 6 + 4], frame[i * 6 + 5], colours.roof);
  }
  const roof = item.triangles;
  for (let t = 0; t < roof.length; t += 3) {
    writer.triangle(roofBase + roof[t], roofBase + roof[t + 1], roofBase + roof[t + 2]);
  }
  triangles += roof.length / 3;
  if (polygon.minHeightM > 0) {
    const underBase = writer.vertexCount;
    for (let i = 0; i < n; i += 1) {
      writer.vertex(frame, i, bottom, -frame[i * 6 + 3], -frame[i * 6 + 4], -frame[i * 6 + 5], colours.roof);
    }
    for (let t = 0; t < roof.length; t += 3) {
      writer.triangle(underBase + roof[t], underBase + roof[t + 2], underBase + roof[t + 1]);
    }
    triangles += roof.length / 3;
  }
  return triangles;
}

function collisionData(items: Prepared[], groundOf: number[]): TileCollisionData {
  const prismCount = items.length;
  const bottoms = new Float32Array(prismCount);
  const tops = new Float32Array(prismCount);
  const prismRings = new Uint32Array(prismCount + 1);
  let ringCount = 0;
  let vertexCount = 0;
  for (const item of items) {
    ringCount += item.ringStarts.length - 1;
    vertexCount += item.ringStarts[item.ringStarts.length - 1];
  }
  const ringVertices = new Uint32Array(ringCount + 1);
  const coords = new Float32Array(vertexCount * 2);
  const boxes = new Float32Array(prismCount * 4);
  let ring = 0;
  let vertex = 0;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  items.forEach((item, p) => {
    const ground = groundOf[item.group];
    tops[p] = ground + item.polygon.heightM;
    bottoms[p] = item.polygon.minHeightM > 0 ? ground + item.polygon.minHeightM : ground - SINK_M;
    prismRings[p] = ring;
    for (let r = 0; r + 1 < item.ringStarts.length; r += 1) {
      ringVertices[ring] = vertex;
      ring += 1;
      for (let i = item.ringStarts[r]; i < item.ringStarts[r + 1]; i += 1) {
        coords[vertex * 2] = item.frame[i * 6];
        coords[vertex * 2 + 1] = item.frame[i * 6 + 1];
        vertex += 1;
      }
    }
    boxes[p * 4] = item.minX;
    boxes[p * 4 + 1] = item.minY;
    boxes[p * 4 + 2] = item.maxX;
    boxes[p * 4 + 3] = item.maxY;
    minX = Math.min(minX, item.minX);
    minY = Math.min(minY, item.minY);
    maxX = Math.max(maxX, item.maxX);
    maxY = Math.max(maxY, item.maxY);
  });
  prismRings[prismCount] = ring;
  ringVertices[ringCount] = vertex;

  if (prismCount === 0) {
    minX = 0;
    minY = 0;
    maxX = 0;
    maxY = 0;
  }
  const cellSize = GRID_CELL_M;
  const cols = Math.max(1, Math.ceil((maxX - minX) / cellSize) + 1);
  const rows = Math.max(1, Math.ceil((maxY - minY) / cellSize) + 1);
  const counts = new Uint32Array(cols * rows + 1);
  const cellRange = (p: number) => {
    const x0 = Math.min(cols - 1, Math.max(0, Math.floor((boxes[p * 4] - minX) / cellSize)));
    const y0 = Math.min(rows - 1, Math.max(0, Math.floor((boxes[p * 4 + 1] - minY) / cellSize)));
    const x1 = Math.min(cols - 1, Math.max(0, Math.floor((boxes[p * 4 + 2] - minX) / cellSize)));
    const y1 = Math.min(rows - 1, Math.max(0, Math.floor((boxes[p * 4 + 3] - minY) / cellSize)));
    return [x0, y0, x1, y1] as const;
  };
  for (let p = 0; p < prismCount; p += 1) {
    const [x0, y0, x1, y1] = cellRange(p);
    for (let cy = y0; cy <= y1; cy += 1) {
      for (let cx = x0; cx <= x1; cx += 1) {
        counts[cy * cols + cx] += 1;
      }
    }
  }
  const cellStart = new Uint32Array(cols * rows + 1);
  for (let c = 0; c < cols * rows; c += 1) {
    cellStart[c + 1] = cellStart[c] + counts[c];
  }
  const fill = cellStart.slice(0, cols * rows);
  const itemsArray = new Uint32Array(cellStart[cols * rows]);
  for (let p = 0; p < prismCount; p += 1) {
    const [x0, y0, x1, y1] = cellRange(p);
    for (let cy = y0; cy <= y1; cy += 1) {
      for (let cx = x0; cx <= x1; cx += 1) {
        itemsArray[fill[cy * cols + cx]++] = p;
      }
    }
  }
  return {
    prismCount,
    bottoms,
    tops,
    prismRings,
    ringVertices,
    coords,
    boxes,
    grid: { minX, minY, cellSize, cols, rows, cellStart, items: itemsArray },
  };
}
