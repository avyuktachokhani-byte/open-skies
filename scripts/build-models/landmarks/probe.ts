/**
 * Fact-finding probe for landmark modelling (keyless open data only).
 *
 *   npx tsx scripts/build-models/landmarks/probe.ts osm <latDeg> <lonDeg> <radiusM> [layer,layer]
 *     OpenStreetMap features from the OpenFreeMap vector tiles (zoom 14) within radiusM of the
 *     point: one JSON object per line {layer, type, id, props, rings}, rings in metres
 *     [east, north] of the point. Layers: building, transportation, water, poi, ...
 *
 *   npx tsx scripts/build-models/landmarks/probe.ts ground <latDeg> <lonDeg> <headingDeg> x,z [x,z ...]
 *     Terrain height at model-frame points (x to the left of the heading, z along it) from the
 *     same tiles and the same processing (open-water clamp, invalid-land repair, geoid) as the
 *     game's TerrainStore at its finest level: ellipsoidal height and height above sea level.
 *
 * Tiles are cached in $OPEN_SKIES_PROBE_CACHE (default: <os tmpdir>/open-skies-probe).
 * Node needs NODE_USE_ENV_PROXY=1 behind an HTTPS proxy.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PbfReader } from 'pbf';
import { VectorTile } from '@mapbox/vector-tile';
import { geoidUndulation } from '../../../src/lib/geo/geoid';
import { meridianRadius, primeVerticalRadius } from '../../../src/lib/geo/wgs84';
import { decodePng } from '../../../src/engine/world/terrain/png';
import { processTerrariumTile } from '../../../src/engine/world/terrain/terrarium';
import { TERRARIUM_URL } from '../../../src/engine/world/terrain/sources';
import { OPENFREEMAP_TILEJSON_URL, parseTileJson } from '../../../src/engine/world/buildings/tileSource';
import { anchorFrame, modelPointToGeodetic } from '../../../src/engine/world/landmarks/placement';

const ZOOM = 14;
const TILES = 2 ** ZOOM;
const CACHE = process.env.OPEN_SKIES_PROBE_CACHE ?? join(tmpdir(), 'open-skies-probe');
const RAD = Math.PI / 180;

async function cached(name: string, url: string): Promise<Uint8Array> {
  mkdirSync(CACHE, { recursive: true });
  const file = join(CACHE, name);
  if (!existsSync(file)) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    writeFileSync(file, new Uint8Array(await res.arrayBuffer()));
  }
  return new Uint8Array(readFileSync(file));
}

const tileX = (lonDeg: number) => ((lonDeg + 180) / 360) * TILES;
const tileY = (latDeg: number) =>
  ((1 - Math.log(Math.tan(latDeg * RAD) + 1 / Math.cos(latDeg * RAD)) / Math.PI) / 2) * TILES;
const tileLon = (x: number) => (x / TILES) * 360 - 180;
const tileLat = (y: number) => Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / TILES))) / RAD;

async function osm(lat: number, lon: number, radius: number, layers: string[] | null): Promise<void> {
  const json: unknown = JSON.parse(new TextDecoder().decode(await cached('tilejson.json', OPENFREEMAP_TILEJSON_URL)));
  const { template } = parseTileJson(json);
  const mLat = meridianRadius(lat * RAD) * RAD;
  const mLon = primeVerticalRadius(lat * RAD) * Math.cos(lat * RAD) * RAD;
  const tiles = new Set<string>();
  for (const la of [lat - radius / mLat, lat, lat + radius / mLat]) {
    for (const lo of [lon - radius / mLon, lon, lon + radius / mLon]) {
      tiles.add(`${Math.floor(tileX(lo))},${Math.floor(tileY(la))}`);
    }
  }
  for (const key of tiles) {
    const [x, y] = key.split(',').map(Number);
    const url = template.replace('{z}', String(ZOOM)).replace('{x}', String(x)).replace('{y}', String(y));
    const tile = new VectorTile(new PbfReader(await cached(`omt-${ZOOM}-${x}-${y}.pbf`, url)));
    for (const name of Object.keys(tile.layers)) {
      if (layers && !layers.includes(name)) continue;
      const layer = tile.layers[name];
      for (let i = 0; i < layer.length; i++) {
        const f = layer.feature(i);
        const rings = f.loadGeometry().map((ring) =>
          ring.map((p) => {
            const east = (tileLon(x + p.x / f.extent) - lon) * mLon;
            const north = (tileLat(y + p.y / f.extent) - lat) * mLat;
            return [Math.round(east * 100) / 100, Math.round(north * 100) / 100];
          }),
        );
        if (!rings.some((r) => r.some(([e, n]) => Math.hypot(e, n) < radius))) continue;
        process.stdout.write(`${JSON.stringify({ layer: name, type: f.type, id: f.id, props: f.properties, rings })}\n`);
      }
    }
  }
}

const terrainTiles = new Map<string, Float32Array>();

/** Ellipsoidal terrain height, bilinear between the 256 x 256 posts of a zoom-14 tile. */
async function terrainHeight(latDeg: number, lonDeg: number): Promise<number> {
  const px = tileX(lonDeg) * 256 - 0.5;
  const py = tileY(latDeg) * 256 - 0.5;
  const x0 = Math.floor(px);
  const y0 = Math.floor(py);
  const post = async (ix: number, iy: number): Promise<number> => {
    const tx = Math.floor(ix / 256);
    const ty = Math.floor(iy / 256);
    const key = `${tx}/${ty}`;
    let heights = terrainTiles.get(key);
    if (!heights) {
      const url = TERRARIUM_URL.replace('{z}', String(ZOOM)).replace('{x}', String(tx)).replace('{y}', String(ty));
      const png = await decodePng(await cached(`terrarium-${ZOOM}-${tx}-${ty}.png`, url));
      heights = processTerrariumTile(png.data, png.channels, ZOOM, tx, ty).heights;
      terrainTiles.set(key, heights);
    }
    return heights[(iy - ty * 256) * 256 + (ix - tx * 256)];
  };
  const fx = px - x0;
  const fy = py - y0;
  const [h00, h10, h01, h11] = await Promise.all([post(x0, y0), post(x0 + 1, y0), post(x0, y0 + 1), post(x0 + 1, y0 + 1)]);
  return h00 * (1 - fx) * (1 - fy) + h10 * fx * (1 - fy) + h01 * (1 - fx) * fy + h11 * fx * fy;
}

async function ground(lat: number, lon: number, headingDeg: number, points: [number, number][]): Promise<void> {
  const frame = anchorFrame(lat * RAD, lon * RAD, 0, headingDeg);
  for (const [x, z] of points) {
    const p = modelPointToGeodetic(frame, [x, z]);
    const latDeg = p.latRad / RAD;
    const lonDeg = p.lonRad / RAD;
    const h = await terrainHeight(latDeg, lonDeg);
    const msl = h - geoidUndulation(latDeg, lonDeg);
    process.stdout.write(
      `x ${x.toFixed(1).padStart(8)} z ${z.toFixed(1).padStart(8)}  ${latDeg.toFixed(6)}, ${lonDeg.toFixed(6)}  ` +
        `ellipsoid ${h.toFixed(2).padStart(8)} m  MSL ${msl.toFixed(2).padStart(8)} m\n`,
    );
  }
}

async function main(argv: string[]): Promise<void> {
  const [command, ...rest] = argv;
  const num = (s: string | undefined, what: string): number => {
    const v = Number(s);
    if (s === undefined || !Number.isFinite(v)) throw new Error(`${what} must be a number`);
    return v;
  };
  if (command === 'osm') {
    await osm(num(rest[0], 'latDeg'), num(rest[1], 'lonDeg'), num(rest[2], 'radiusM'), rest[3] ? rest[3].split(',') : null);
  } else if (command === 'ground') {
    const points = rest.slice(3).map((a): [number, number] => {
      const [x, z] = a.split(',').map(Number);
      if (!Number.isFinite(x) || !Number.isFinite(z)) throw new Error(`bad point ${a} (expected x,z)`);
      return [x, z];
    });
    await ground(num(rest[0], 'latDeg'), num(rest[1], 'lonDeg'), num(rest[2], 'headingDeg'), points);
  } else {
    throw new Error('usage: probe.ts osm <lat> <lon> <radiusM> [layers] | ground <lat> <lon> <headingDeg> x,z ...');
  }
}

main(process.argv.slice(2)).catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
