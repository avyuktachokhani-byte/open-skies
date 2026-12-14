/**
 * Generates the end-to-end collision fixture: a tiny 3D Tiles tileset in public/e2e/.
 *
 *   npm run build:e2e-tileset        (output is deterministic and committed)
 *
 * The app loads it, with collision enabled, only for `?e2e=1&e2eTileset=1`. It goes through
 * the same Cesium3DTileset code path as Google Photorealistic 3D Tiles, so Playwright can test
 * tile-geometry height sampling and ray casts without any API key.
 *
 * Contents, centred on lat 10.0000, lon -30.0000 (open Atlantic, nothing else there):
 *   - a 2 km x 2 km ground patch that follows the WGS84 ellipsoid at height 0
 *   - a 60 m tall, 40 m square box building standing at the centre point
 *   - a smooth 300 m hill (cosine bump, 400 m radius) 500 m east and 400 m north of the centre
 * public/e2e/fixture.json lists the exact coordinates and heights for the tests.
 *
 * Geometry is authored in glTF axes (+Y up, +X east, -Z north) in a local frame whose origin
 * is the centre point; the tile transform is the east-north-up frame at that point. Triangles
 * wind counter-clockwise seen from outside, because Cesium's CPU picking culls back faces.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Document, NodeIO } from '@gltf-transform/core';
import { Cartesian3, Cartographic, Math as CesiumMath, Matrix4, Transforms } from 'cesium';

const ORIGIN_LAT_DEG = 10;
const ORIGIN_LON_DEG = -30;

const PATCH_HALF_SIZE_M = 1000;
const GRID_CELL_M = 25;

const BUILDING_SIZE_M = 40;
const BUILDING_HEIGHT_M = 60;

const HILL_EAST_M = 500;
const HILL_NORTH_M = 400;
const HILL_HEIGHT_M = 300;
const HILL_RADIUS_M = 400;

/** A point of flat patch ground, well away from the hill and the building. */
const FLAT_EAST_M = -700;
const FLAT_NORTH_M = 600;

const outputDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'e2e');

const origin = Cartesian3.fromDegrees(ORIGIN_LON_DEG, ORIGIN_LAT_DEG, 0);
const enuToEcef = Transforms.eastNorthUpToFixedFrame(origin);
const ecefToEnu = Matrix4.inverseTransformation(enuToEcef, new Matrix4());

type Triple = [number, number, number];

/** Geodetic position under the point `east`, `north` metres from the centre on the tangent plane. */
function geodeticAt(east: number, north: number): Cartographic {
  const onTangentPlane = Matrix4.multiplyByPoint(enuToEcef, new Cartesian3(east, north, 0), new Cartesian3());
  return Cartographic.fromCartesian(onTangentPlane);
}

/** glTF-axis position of the point at ellipsoidal height `height` above `east`, `north`. */
function gltfPosition(east: number, north: number, height: number): Triple {
  const geodetic = geodeticAt(east, north);
  const ecef = Cartesian3.fromRadians(geodetic.longitude, geodetic.latitude, height);
  const enu = Matrix4.multiplyByPoint(ecefToEnu, ecef, new Cartesian3());
  return [enu.x, enu.z, -enu.y];
}

function hillHeight(east: number, north: number): number {
  const distance = Math.hypot(east - HILL_EAST_M, north - HILL_NORTH_M);
  if (distance >= HILL_RADIUS_M) {
    return 0;
  }
  return HILL_HEIGHT_M * 0.5 * (1 + Math.cos((Math.PI * distance) / HILL_RADIUS_M));
}

function subtract(a: Triple, b: Triple): Triple {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function cross(a: Triple, b: Triple): Triple {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function dot(a: Triple, b: Triple): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function normalise(a: Triple): Triple {
  const length = Math.hypot(a[0], a[1], a[2]);
  return [a[0] / length, a[1] / length, a[2] / length];
}

interface MeshData {
  positions: Triple[];
  normals: Triple[];
  indices: number[];
}

/** The ground patch with the hill: a regular grid, smooth normals. */
function buildGround(): MeshData {
  const cells = Math.round((2 * PATCH_HALF_SIZE_M) / GRID_CELL_M);
  const side = cells + 1;
  const positions: Triple[] = [];
  for (let row = 0; row < side; row += 1) {
    for (let column = 0; column < side; column += 1) {
      const east = -PATCH_HALF_SIZE_M + column * GRID_CELL_M;
      const north = -PATCH_HALF_SIZE_M + row * GRID_CELL_M;
      positions.push(gltfPosition(east, north, hillHeight(east, north)));
    }
  }

  const indices: number[] = [];
  const accumulated: Triple[] = positions.map(() => [0, 0, 0]);
  const addTriangle = (a: number, b: number, c: number) => {
    const normal = cross(subtract(positions[b], positions[a]), subtract(positions[c], positions[a]));
    if (normal[1] <= 0) {
      throw new Error('Ground triangle is not counter-clockwise seen from above');
    }
    indices.push(a, b, c);
    for (const index of [a, b, c]) {
      accumulated[index] = [
        accumulated[index][0] + normal[0],
        accumulated[index][1] + normal[1],
        accumulated[index][2] + normal[2],
      ];
    }
  };
  for (let row = 0; row < cells; row += 1) {
    for (let column = 0; column < cells; column += 1) {
      const southWest = row * side + column;
      const southEast = southWest + 1;
      const northWest = southWest + side;
      const northEast = northWest + 1;
      addTriangle(southWest, southEast, northEast);
      addTriangle(southWest, northEast, northWest);
    }
  }

  return { positions, normals: accumulated.map(normalise), indices };
}

/** The box building: four walls and a roof, flat-shaded (each face has its own vertices). */
function buildBuilding(): MeshData {
  const half = BUILDING_SIZE_M / 2;
  const footprint: [number, number][] = [
    [-half, -half],
    [half, -half],
    [half, half],
    [-half, half],
  ];
  const base = footprint.map(([east, north]) => gltfPosition(east, north, 0));
  const top = footprint.map(([east, north]) => gltfPosition(east, north, BUILDING_HEIGHT_M));
  const centre = gltfPosition(0, 0, BUILDING_HEIGHT_M / 2);

  const mesh: MeshData = { positions: [], normals: [], indices: [] };
  const addQuad = (a: Triple, b: Triple, c: Triple, d: Triple) => {
    const normal = normalise(cross(subtract(b, a), subtract(d, a)));
    const faceCentre: Triple = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2, (a[2] + c[2]) / 2];
    if (dot(normal, subtract(faceCentre, centre)) <= 0) {
      throw new Error('Building face does not point outwards');
    }
    const first = mesh.positions.length;
    mesh.positions.push(a, b, c, d);
    mesh.normals.push(normal, normal, normal, normal);
    mesh.indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
  };

  for (let i = 0; i < 4; i += 1) {
    const next = (i + 1) % 4;
    addQuad(base[i], base[next], top[next], top[i]);
  }
  addQuad(top[0], top[1], top[2], top[3]);
  return mesh;
}

function addPrimitive(
  document: Document,
  name: string,
  data: MeshData,
  colour: [number, number, number],
): ReturnType<Document['createPrimitive']> {
  const buffer = document.getRoot().listBuffers()[0];
  const position = document
    .createAccessor(`${name}-position`)
    .setType('VEC3')
    .setArray(new Float32Array(data.positions.flat()))
    .setBuffer(buffer);
  const normal = document
    .createAccessor(`${name}-normal`)
    .setType('VEC3')
    .setArray(new Float32Array(data.normals.flat()))
    .setBuffer(buffer);
  const indices = document
    .createAccessor(`${name}-indices`)
    .setType('SCALAR')
    .setArray(new Uint16Array(data.indices))
    .setBuffer(buffer);
  const material = document
    .createMaterial(name)
    .setBaseColorFactor([...colour, 1])
    .setMetallicFactor(0)
    .setRoughnessFactor(1);
  return document
    .createPrimitive()
    .setAttribute('POSITION', position)
    .setAttribute('NORMAL', normal)
    .setIndices(indices)
    .setMaterial(material);
}

function degrees(geodetic: Cartographic): { latDeg: number; lonDeg: number } {
  return {
    latDeg: Number(CesiumMath.toDegrees(geodetic.latitude).toFixed(8)),
    lonDeg: Number(CesiumMath.toDegrees(geodetic.longitude).toFixed(8)),
  };
}

async function main(): Promise<void> {
  const ground = buildGround();
  const building = buildBuilding();
  if (ground.positions.length > 65535) {
    throw new Error('Ground grid needs 32-bit indices');
  }

  const document = new Document();
  document.createBuffer('patch');
  const mesh = document
    .createMesh('e2e-patch')
    .addPrimitive(addPrimitive(document, 'ground', ground, [0.35, 0.5, 0.3]))
    .addPrimitive(addPrimitive(document, 'building', building, [0.75, 0.75, 0.78]));
  const scene = document.createScene('e2e-patch').addChild(document.createNode('e2e-patch').setMesh(mesh));
  document.getRoot().setDefaultScene(scene);

  const glb = await new NodeIO().writeBinary(document);

  const halfExtent = PATCH_HALF_SIZE_M + 10;
  const halfHeight = HILL_HEIGHT_M / 2 + 10;
  const tileset = {
    asset: { version: '1.1', generator: 'open-skies scripts/build-e2e-tileset.ts' },
    geometricError: 500,
    root: {
      // East-north-up frame at the centre point (column-major, as 3D Tiles expects).
      transform: Matrix4.toArray(enuToEcef),
      // Oriented box in the tile's local frame (east, north, up): centre, then three half-axes.
      boundingVolume: {
        box: [0, 0, HILL_HEIGHT_M / 2, halfExtent, 0, 0, 0, halfExtent, 0, 0, 0, halfHeight],
      },
      geometricError: 0,
      refine: 'ADD',
      content: { uri: 'patch.glb' },
    },
  };

  const fixture = {
    description: 'Generated by scripts/build-e2e-tileset.ts. Heights are ellipsoidal metres.',
    centre: { latDeg: ORIGIN_LAT_DEG, lonDeg: ORIGIN_LON_DEG },
    patchHalfSizeM: PATCH_HALF_SIZE_M,
    building: { ...degrees(geodeticAt(0, 0)), heightM: BUILDING_HEIGHT_M, sizeM: BUILDING_SIZE_M },
    hill: { ...degrees(geodeticAt(HILL_EAST_M, HILL_NORTH_M)), heightM: HILL_HEIGHT_M, radiusM: HILL_RADIUS_M },
    flat: { ...degrees(geodeticAt(FLAT_EAST_M, FLAT_NORTH_M)), heightM: 0 },
    outside: { latDeg: ORIGIN_LAT_DEG + 0.5, lonDeg: ORIGIN_LON_DEG - 0.5, heightM: 0 },
  };

  await mkdir(outputDir, { recursive: true });
  await writeFile(path.join(outputDir, 'patch.glb'), glb);
  await writeFile(path.join(outputDir, 'tileset.json'), `${JSON.stringify(tileset, null, 2)}\n`);
  await writeFile(path.join(outputDir, 'fixture.json'), `${JSON.stringify(fixture, null, 2)}\n`);
  process.stdout.write(
    `build-e2e-tileset: wrote ${ground.positions.length + building.positions.length} vertices, ` +
      `${(ground.indices.length + building.indices.length) / 3} triangles to public/e2e (${glb.byteLength} bytes)\n`,
  );
}

main().catch((error: unknown) => {
  process.stderr.write(`build-e2e-tileset failed: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`);
  process.exit(1);
});
