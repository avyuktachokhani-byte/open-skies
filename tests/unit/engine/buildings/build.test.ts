import { describe, expect, it } from 'vitest';
import {
  MAX_CHUNK_VERTICES,
  SINK_M,
  buildTile,
  type MeshChunk,
  type TerrainPatch,
  type TileBuildInput,
  type TileGround,
} from '@/engine/world/buildings/build';
import { decodeBuildingTile, type BuildingPolygon } from '@/engine/world/buildings/mvt';
import { frameEastNorth, type TileFrame } from '@/engine/world/buildings/tiles';
import {
  FIXTURE_TILE,
  TILE,
  building,
  decoded,
  fixtureBytes,
  frameHeight,
  frameOf,
  frameToEcef,
  rect,
  unitToLatLon,
} from './helpers';

type V3 = [number, number, number];

function build(polygons: BuildingPolygon[], ground: TileGround = { kind: 'constant', heightM: 12 }, extra: Partial<TileBuildInput> = {}) {
  return buildTile({ ...TILE, decoded: decoded(polygons), ground, exclusions: [], ...extra });
}

function position(chunk: MeshChunk, i: number): V3 {
  return [chunk.positions[i * 3], chunk.positions[i * 3 + 1], chunk.positions[i * 3 + 2]];
}

function normal(chunk: MeshChunk, i: number): V3 {
  return [chunk.normals[i * 3] / 127, chunk.normals[i * 3 + 1] / 127, chunk.normals[i * 3 + 2] / 127];
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const length = (a: V3) => Math.hypot(a[0], a[1], a[2]);

interface Triangle {
  corners: [number, number, number];
  points: [V3, V3, V3];
  /** Unit geometric normal from the winding (counter-clockwise = front). */
  faceNormal: V3;
  /** Twice the area. */
  size: number;
  centroid: V3;
  /** Mean of the vertex normals. */
  shadingNormal: V3;
}

function triangles(chunk: MeshChunk): Triangle[] {
  const list: Triangle[] = [];
  for (let t = 0; t < chunk.indices.length; t += 3) {
    const corners: [number, number, number] = [chunk.indices[t], chunk.indices[t + 1], chunk.indices[t + 2]];
    const points = corners.map((i) => position(chunk, i)) as [V3, V3, V3];
    const n = cross(sub(points[1], points[0]), sub(points[2], points[0]));
    const size = length(n);
    const normals = corners.map((i) => normal(chunk, i));
    list.push({
      corners,
      points,
      faceNormal: [n[0] / size, n[1] / size, n[2] / size],
      size,
      centroid: [0, 1, 2].map((k) => (points[0][k] + points[1][k] + points[2][k]) / 3) as V3,
      shadingNormal: [0, 1, 2].map((k) => (normals[0][k] + normals[1][k] + normals[2][k]) / 3) as V3,
    });
  }
  return list;
}

/** Frame east / north of a ring given in tile units. */
function frameRing(frame: TileFrame, units: Float64Array): [number, number][] {
  const points: [number, number][] = [];
  for (let i = 0; i < units.length; i += 2) {
    const { latRad, lonRad } = unitToLatLon(units[i], units[i + 1]);
    const out = { x: 0, y: 0 };
    frameEastNorth(frame, latRad, lonRad, out);
    points.push([out.x, out.y]);
  }
  return points;
}

/** Even-odd point in polygon (frame east / north). */
function insideRings(rings: [number, number][][], x: number, y: number): boolean {
  let inside = false;
  for (const points of rings) {
    for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
      const [xi, yi] = points[i];
      const [xj, yj] = points[j];
      if (yi > y !== yj > y && x < xi + ((y - yi) / (yj - yi)) * (xj - xi)) {
        inside = !inside;
      }
    }
  }
  return inside;
}

/** Counts directed edges by exact (float32) end positions. */
function edgeBalance(chunk: MeshChunk): Map<string, number> {
  const key = (p: V3) => p.join(',');
  const edges = new Map<string, number>();
  for (const triangle of triangles(chunk)) {
    for (let k = 0; k < 3; k += 1) {
      const a = key(triangle.points[k]);
      const b = key(triangle.points[(k + 1) % 3]);
      // +1 for a -> b, -1 for b -> a: a closed, consistently wound surface sums to zero everywhere.
      const forward = `${a}|${b}`;
      const backward = `${b}|${a}`;
      if (edges.has(backward)) {
        edges.set(backward, (edges.get(backward) ?? 0) - 1);
      } else {
        edges.set(forward, (edges.get(forward) ?? 0) + 1);
      }
    }
  }
  for (const [edge, count] of edges) {
    if (count === 0) {
      edges.delete(edge);
    }
  }
  return edges;
}

describe('buildTile geometry', () => {
  const frame = frameOf();

  it('extrudes a footprint: walls from below the ground to the roof, roof at ground + height', () => {
    const result = build([building([rect(2000, 2000, 2100, 2100)], 30)]);
    expect(result.chunks).toHaveLength(1);
    expect(result.stats.buildings).toBe(1);
    // 4 walls of 2 triangles and a roof of 2.
    expect(result.stats.triangles).toBe(10);
    const chunk = result.chunks[0];
    expect(chunk.positions.length / 3).toBe(4 * 4 + 4);
    const heights = new Set<number>();
    for (let i = 0; i < chunk.positions.length / 3; i += 1) {
      const [x, y, z] = position(chunk, i);
      heights.add(Math.round(frameHeight(frame, x, y, z) * 100) / 100);
    }
    expect([...heights].sort((a, b) => a - b)).toEqual([12 - SINK_M, 42]);
    expect(result.stats.tallest[0].roofM).toBeCloseTo(42, 6);
    expect(result.stats.tallest[0].heightM).toBe(30);
  });

  it('winds every face counter-clockwise from outside, with normals pointing out', () => {
    const footprint = rect(2000, 2000, 2100, 2100);
    const result = build([building([footprint], 30)]);
    const ringPoints = frameRing(frame, footprint);
    const centre = ringPoints.reduce((sum, [x, y]) => [sum[0] + x / 4, sum[1] + y / 4], [0, 0]);
    for (const triangle of triangles(result.chunks[0])) {
      expect(dot(triangle.faceNormal, triangle.shadingNormal)).toBeGreaterThan(0.99);
      if (triangle.faceNormal[2] > 0.99) {
        continue; // roof
      }
      // Walls: horizontal normals pointing away from the middle of the building.
      expect(Math.abs(triangle.faceNormal[2])).toBeLessThan(1e-3);
      const outward: V3 = [triangle.centroid[0] - centre[0], triangle.centroid[1] - centre[1], 0];
      expect(dot(outward, triangle.faceNormal)).toBeGreaterThan(0);
    }
  });

  it('leaves holes open in the roof and faces the courtyard walls into the courtyard', () => {
    const outline = rect(1800, 1800, 2000, 2000);
    const hole = rect(1850, 1850, 1950, 1950, true);
    const result = build([building([outline, hole], 20)]);
    const rings = [frameRing(frame, outline), frameRing(frame, hole)];
    const area = (points: [number, number][]) =>
      Math.abs(points.reduce((sum, [x, y], i) => {
        const [nx, ny] = points[(i + 1) % points.length];
        return sum + x * ny - nx * y;
      }, 0)) / 2;
    let roofArea = 0;
    for (const triangle of triangles(result.chunks[0])) {
      expect(dot(triangle.faceNormal, triangle.shadingNormal)).toBeGreaterThan(0.99);
      if (triangle.faceNormal[2] > 0.99) {
        roofArea += triangle.size / 2;
        expect(insideRings(rings, triangle.centroid[0], triangle.centroid[1])).toBe(true);
        continue;
      }
      // Just in front of a wall is open air, just behind it is the building.
      const [cx, cy] = triangle.centroid;
      const [nx, ny] = triangle.faceNormal;
      expect(insideRings(rings, cx + nx * 0.5, cy + ny * 0.5)).toBe(false);
      expect(insideRings(rings, cx - nx * 0.5, cy - ny * 0.5)).toBe(true);
    }
    expect(roofArea).toBeCloseTo(area(rings[0]) - area(rings[1]), 0);
    // 8 walls, a roof of 8 triangles around the hole.
    expect(result.stats.triangles).toBe(16 + 8);
  });

  it('gives a raised building:part an underside and a closed, consistently wound surface', () => {
    const result = build([building([rect(2000, 2000, 2060, 2090)], 20, 10)]);
    const chunk = result.chunks[0];
    const all = triangles(chunk);
    const underside = all.filter((t) => t.faceNormal[2] < -0.99);
    expect(underside).toHaveLength(2);
    for (const triangle of underside) {
      const [x, y, z] = triangle.centroid;
      expect(frameHeight(frame, x, y, z)).toBeCloseTo(12 + 10, 2);
      expect(triangle.shadingNormal[2]).toBeLessThan(-0.99);
    }
    for (const triangle of all) {
      expect(dot(triangle.faceNormal, triangle.shadingNormal)).toBeGreaterThan(0.99);
    }
    // Every edge is shared by exactly two faces that run along it in opposite directions.
    expect(edgeBalance(chunk).size).toBe(0);
  });

  it('leaves a building on the ground open only along the bottom of its walls (below ground)', () => {
    const result = build([building([rect(2000, 2000, 2060, 2090)], 20)]);
    const open = edgeBalance(result.chunks[0]);
    expect(open.size).toBe(4);
    for (const edge of open.keys()) {
      for (const point of edge.split('|')) {
        const [x, y, z] = point.split(',').map(Number);
        expect(frameHeight(frame, x, y, z)).toBeCloseTo(12 - SINK_M, 2);
      }
    }
  });

  it('shades curved facades smoothly and keeps hard corners sharp', () => {
    // A 16-gon (22.5 degree turns): smooth. A square: hard corners.
    const points: [number, number][] = [];
    for (let k = 0; k < 16; k += 1) {
      const angle = (-k / 16) * 2 * Math.PI;
      points.push([2048 + 60 * Math.cos(angle), 2048 + 60 * Math.sin(angle)]);
    }
    const round = build([building([Float64Array.from(points.flat())], 20)]);
    const chunk = round.chunks[0];
    const walls = triangles(chunk).filter((t) => Math.abs(t.faceNormal[2]) < 0.5);
    let smooth = 0;
    for (const triangle of walls) {
      for (const corner of triangle.corners) {
        if (dot(normal(chunk, corner), triangle.faceNormal) < 0.99) {
          smooth += 1;
        }
      }
    }
    expect(smooth).toBe(walls.length * 3);
    const square = build([building([rect(2000, 2000, 2100, 2100)], 30)]).chunks[0];
    for (const triangle of triangles(square)) {
      for (const corner of triangle.corners) {
        expect(dot(normal(square, corner), triangle.faceNormal)).toBeGreaterThan(0.999);
      }
    }
  });
});

describe('buildTile heights on terrain', () => {
  /** The building tile itself as a 2 x 2 patch: 100 m on the west side, 200 m on the east. */
  const slope: TerrainPatch = { z: TILE.z, x: TILE.x, y: TILE.y, size: 2, heights: Float32Array.from([100, 200, 100, 200]) };
  /** Height of the slope at tile unit u (bilinear between the pixel centres at u = 1024 and 3072). */
  const slopeAt = (u: number) => 100 + 100 * Math.min(Math.max(u / 2048 - 0.5, 0), 1);

  it('stands a building on the lowest terrain under its corners', () => {
    const result = build([building([rect(2000, 2000, 2100, 2100)], 30)], { kind: 'patch', patch: slope });
    expect(result.stats.tallest[0].roofM).toBeCloseTo(slopeAt(2000) + 30, 3);
    expect(result.collision.bottoms[0]).toBeCloseTo(slopeAt(2000) - SINK_M, 3);
  });

  it('samples a coarser terrain tile that contains the building tile', () => {
    // The z13 parent of the tile, uniformly 70 m.
    const parent: TerrainPatch = { z: 13, x: TILE.x >> 1, y: TILE.y >> 1, size: 2, heights: Float32Array.from([70, 70, 70, 70]) };
    const result = build([building([rect(2000, 2000, 2100, 2100)], 30)], { kind: 'patch', patch: parent });
    expect(result.stats.tallest[0].roofM).toBeCloseTo(100, 3);
  });

  it('stacks overlapping parts on the lowest ground of the group', () => {
    const podium = building([rect(2000, 2000, 2200, 2200)], 10);
    const tower = building([rect(2050, 2050, 2100, 2100)], 100);
    const alone = building([rect(2600, 2000, 2650, 2050)], 10);
    const result = build([podium, tower, alone], { kind: 'patch', patch: slope });
    const tops = [...result.collision.tops].sort((a, b) => a - b);
    // The tower's own corners are higher on the slope, but it shares the podium's ground.
    expect(tops[2]).toBeCloseTo(slopeAt(2000) + 100, 3);
    expect(tops[0]).toBeCloseTo(slopeAt(2000) + 10, 3);
    // A separate building keeps its own ground.
    expect(tops[1]).toBeCloseTo(slopeAt(2600) + 10, 3);
  });
});

describe('buildTile output', () => {
  it('leaves out buildings in exclusion zones', () => {
    const keep = building([rect(1000, 1000, 1050, 1050)], 10);
    const drop = building([rect(3000, 3000, 3050, 3050)], 10);
    const centre = unitToLatLon(3025, 3025);
    const result = build([keep, drop], undefined, {
      exclusions: [{ kind: 'circle', latRad: centre.latRad, lonRad: centre.lonRad, radiusM: 10 }],
    });
    expect(result.stats.buildings).toBe(1);
    expect(result.stats.excluded).toBe(1);
    expect(result.collision.prismCount).toBe(1);
  });

  it('splits large tiles into chunks that fit 16-bit indices, each with a bounding sphere', () => {
    const many: BuildingPolygon[] = [];
    for (let i = 0; i < 60; i += 1) {
      for (let j = 0; j < 40; j += 1) {
        many.push(building([rect(100 + i * 60, 100 + j * 60, 130 + i * 60, 130 + j * 60)], 10 + i));
      }
    }
    const result = build(many);
    expect(result.stats.buildings).toBe(2400);
    expect(result.chunks.length).toBe(Math.ceil((2400 * 20) / MAX_CHUNK_VERTICES));
    let vertices = 0;
    let triangleCount = 0;
    for (const chunk of result.chunks) {
      const count = chunk.positions.length / 3;
      vertices += count;
      triangleCount += chunk.indices.length / 3;
      expect(count).toBeLessThanOrEqual(MAX_CHUNK_VERTICES);
      expect(Math.max(...chunk.indices)).toBeLessThan(count);
      const [cx, cy, cz, r] = chunk.boundingSphere;
      for (let i = 0; i < count; i += 1) {
        const [x, y, z] = position(chunk, i);
        expect(Math.hypot(x - cx, y - cy, z - cz)).toBeLessThanOrEqual(r);
      }
    }
    expect(vertices).toBe(result.stats.vertices);
    expect(triangleCount).toBe(result.stats.triangles);
  });

  it('is deterministic', () => {
    const polygons = [building([rect(2000, 2000, 2100, 2100)], 30, 0, 'red'), building([rect(100, 100, 150, 180)], 8)];
    const a = build(polygons);
    const b = build(polygons);
    expect(a.chunks[0].positions).toEqual(b.chunks[0].positions);
    expect(a.chunks[0].colours).toEqual(b.chunks[0].colours);
  });

  it('makes the two halves of a building cut by a tile border meet exactly', () => {
    const west = buildTile({ ...TILE, decoded: decoded([building([rect(4000, 2000, 4096, 2100)], 25)]), ground: { kind: 'constant', heightM: 5 }, exclusions: [] });
    const eastTile = { z: TILE.z, x: TILE.x + 1, y: TILE.y };
    const east = buildTile({ ...eastTile, decoded: decoded([building([rect(0, 2000, 96, 2100)], 25)]), ground: { kind: 'constant', heightM: 5 }, exclusions: [] });
    const roofCorners = (chunk: MeshChunk, frame: TileFrame) => {
      const corners: V3[] = [];
      for (let i = 0; i < chunk.positions.length / 3; i += 1) {
        const [x, y, z] = position(chunk, i);
        if (normal(chunk, i)[2] > 0.99) {
          corners.push(frameToEcef(frame, x, y, z));
        }
      }
      return corners;
    };
    const westCorners = roofCorners(west.chunks[0], frameOf());
    const eastCorners = roofCorners(east.chunks[0], frameOf(eastTile));
    // The two corners on the border appear in both tiles, within a millimetre.
    let shared = 0;
    for (const a of westCorners) {
      if (eastCorners.some((b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 1e-3)) {
        shared += 1;
      }
    }
    expect(shared).toBe(2);
  });

  it('builds the real fixture tile with consistent winding everywhere', () => {
    const decodedTile = decodeBuildingTile(fixtureBytes());
    const result = buildTile({ ...FIXTURE_TILE, decoded: decodedTile, ground: { kind: 'constant', heightM: 10 }, exclusions: [] });
    expect(result.stats.buildings).toBe(138);
    expect(result.collision.prismCount).toBe(138);
    expect(result.stats.tallest[0].heightM).toBe(79);
    expect(result.stats.tallest[0].roofM).toBeCloseTo(89, 6);
    let checked = 0;
    for (const chunk of result.chunks) {
      for (const triangle of triangles(chunk)) {
        if (triangle.size < 1e-2) {
          continue;
        }
        const shading = triangle.shadingNormal;
        expect(dot(triangle.faceNormal, shading) / length(shading)).toBeGreaterThan(0.9);
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(3000);
  });
});
