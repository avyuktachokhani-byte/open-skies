#!/usr/bin/env node
/**
 * Generates src/engine/world/terrain/oceanMaskData.ts: a compact global land / open-water mask.
 *
 * Why it exists: the terrain tiles (Mapzen "terrarium") contain sea-floor bathymetry, and they
 * are not even consistent about it (zoom <= 10 has bathymetry, zoom >= 11 has 0 m inside SRTM
 * coverage). The terrain decoder clamps heights to sea level wherever this mask says "open
 * water", and leaves genuine below-sea-level land (Dead Sea, Death Valley, polders) alone.
 *
 * Source: Natural Earth 1:10m physical vectors, public domain (naturalearthdata.com):
 *   ne_10m_land + ne_10m_minor_islands. Everything outside those polygons is open water.
 *   Lakes are land (their surface elevation is in the terrain data); the Caspian Sea is a hole
 *   in ne_10m_land and therefore water (the decoder gives it its own level, -28 m).
 *
 * Method: polygons are scan-converted (even-odd rule) on a grid SUBSAMPLES times finer than the
 * mask; a mask cell is LAND only when every sub-sample in it is land. The mask is therefore
 * biased towards water by up to one cell, which is the safe direction: wrongly "water" only
 * lifts coastal land that lies below sea level up to 0 m, whereas wrongly "land" would expose
 * sea floor.
 *
 * Usage: node scripts/build-ocean-mask.mjs
 *   NE_CACHE_DIR=<dir> keeps the downloaded GeoJSON between runs (default: the OS temp dir).
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CELLS_PER_DEGREE = 16;
const SUBSAMPLES = 4;
const COLS = 360 * CELLS_PER_DEGREE;
const ROWS = 180 * CELLS_PER_DEGREE;
const FINE_COLS = COLS * SUBSAMPLES;
const FINE_ROWS = ROWS * SUBSAMPLES;

const SOURCE_BASE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/';
const SOURCES = ['ne_10m_land.geojson', 'ne_10m_minor_islands.geojson'];

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outFile = path.join(repoRoot, 'src/engine/world/terrain/oceanMaskData.ts');
const cacheDir = process.env.NE_CACHE_DIR ?? path.join(os.tmpdir(), 'open-skies-natural-earth');

async function loadGeoJson(name) {
  await mkdir(cacheDir, { recursive: true });
  const cached = path.join(cacheDir, name);
  if (!existsSync(cached)) {
    const response = await fetch(SOURCE_BASE + name);
    if (!response.ok) {
      throw new Error(`Download failed (${response.status}): ${SOURCE_BASE + name}`);
    }
    await writeFile(cached, Buffer.from(await response.arrayBuffer()));
  }
  return JSON.parse(await readFile(cached, 'utf8'));
}

/** One bit per fine-grid sample, 1 = land. */
const fine = new Uint8Array((FINE_COLS * FINE_ROWS) / 8);

function fillSpan(row, fromX, toX) {
  // Samples sit at pixel centres (i + 0.5): fill those with fromX <= i + 0.5 < toX.
  const first = Math.max(0, Math.ceil(fromX - 0.5));
  const last = Math.min(FINE_COLS - 1, Math.ceil(toX - 0.5) - 1);
  const base = row * FINE_COLS;
  for (let i = first; i <= last; i += 1) {
    const bit = base + i;
    fine[bit >> 3] |= 1 << (bit & 7);
  }
}

/** Scan-converts one polygon (outer ring + holes, even-odd rule) into the fine grid. */
function rasterisePolygon(rings) {
  const crossings = new Map();
  for (const ring of rings) {
    for (let i = 0; i + 1 < ring.length; i += 1) {
      const x1 = ((ring[i][0] + 180) / 360) * FINE_COLS;
      const y1 = ((90 - ring[i][1]) / 180) * FINE_ROWS;
      const x2 = ((ring[i + 1][0] + 180) / 360) * FINE_COLS;
      const y2 = ((90 - ring[i + 1][1]) / 180) * FINE_ROWS;
      if (y1 === y2) {
        continue;
      }
      const top = Math.min(y1, y2);
      const bottom = Math.max(y1, y2);
      // Rows whose centre line y = row + 0.5 satisfies top <= y < bottom.
      const firstRow = Math.max(0, Math.ceil(top - 0.5));
      const lastRow = Math.min(FINE_ROWS - 1, Math.ceil(bottom - 0.5) - 1);
      for (let row = firstRow; row <= lastRow; row += 1) {
        const x = x1 + ((row + 0.5 - y1) / (y2 - y1)) * (x2 - x1);
        let list = crossings.get(row);
        if (list === undefined) {
          list = [];
          crossings.set(row, list);
        }
        list.push(x);
      }
    }
  }
  for (const [row, list] of crossings) {
    list.sort((a, b) => a - b);
    for (let i = 0; i + 1 < list.length; i += 2) {
      fillSpan(row, list[i], list[i + 1]);
    }
  }
}

function fineIsLand(col, row) {
  const bit = row * FINE_COLS + col;
  return (fine[bit >> 3] & (1 << (bit & 7))) !== 0;
}

function cellIsLand(col, row) {
  for (let dy = 0; dy < SUBSAMPLES; dy += 1) {
    for (let dx = 0; dx < SUBSAMPLES; dx += 1) {
      if (!fineIsLand(col * SUBSAMPLES + dx, row * SUBSAMPLES + dy)) {
        return false;
      }
    }
  }
  return true;
}

function pushVarint(bytes, value) {
  let rest = value;
  while (rest >= 0x80) {
    bytes.push((rest & 0x7f) | 0x80);
    rest >>>= 7;
  }
  bytes.push(rest);
}

let polygonCount = 0;
for (const name of SOURCES) {
  const collection = await loadGeoJson(name);
  for (const feature of collection.features) {
    const geometry = feature.geometry;
    const polygons = geometry.type === 'MultiPolygon' ? geometry.coordinates : [geometry.coordinates];
    for (const rings of polygons) {
      rasterisePolygon(rings);
      polygonCount += 1;
    }
  }
}

// Row-major from 90N southwards, columns from 180W eastwards. Each row is a list of run
// lengths (LEB128 varints) that alternate water, land, water, ... and sum to COLS.
const bytes = [];
let landCells = 0;
for (let row = 0; row < ROWS; row += 1) {
  let current = false;
  let run = 0;
  for (let col = 0; col < COLS; col += 1) {
    const land = cellIsLand(col, row);
    if (land) {
      landCells += 1;
    }
    if (land === current) {
      run += 1;
    } else {
      pushVarint(bytes, run);
      current = land;
      run = 1;
    }
  }
  pushVarint(bytes, run);
  if (!current) {
    // Every row ends on a land run (possibly empty) so the decoder always reads pairs.
    pushVarint(bytes, 0);
  }
}

const base64 = Buffer.from(Uint8Array.from(bytes)).toString('base64');
const lines = [];
for (let i = 0; i < base64.length; i += 120) {
  lines.push(`  '${base64.slice(i, i + 120)}',`);
}

const source = `/**
 * GENERATED by scripts/build-ocean-mask.mjs - do not edit by hand.
 *
 * Global land / open-water mask from Natural Earth 1:10m (public domain): ne_10m_land plus
 * ne_10m_minor_islands, ${polygonCount} polygons. A cell is land only when all of it is land.
 *
 * Layout: ${ROWS} rows from 90N southwards, ${COLS} columns from 180W eastwards (${CELLS_PER_DEGREE} cells per degree).
 * Encoding: per row, LEB128 run lengths alternating water, land, water, land, ... (each row is
 * a whole number of water/land pairs summing to ${COLS} cells), base64.
 */

export const OCEAN_MASK_ROWS = ${ROWS};
export const OCEAN_MASK_COLS = ${COLS};
export const OCEAN_MASK_CELLS_PER_DEGREE = ${CELLS_PER_DEGREE};

// An array literal, not one long '+' chain: a chain this long is a 900-level-deep expression
// tree, which overflows the stack of some parsers.
export const OCEAN_MASK_BASE64 = [
${lines.join('\n')}
].join('');
`;

await writeFile(outFile, source);
process.stdout.write(
  `Wrote ${path.relative(repoRoot, outFile)}: ${ROWS}x${COLS} cells, ${((100 * landCells) / (ROWS * COLS)).toFixed(2)} % land cells, ` +
    `${bytes.length} bytes of runs (${base64.length} base64 characters).\n`,
);
