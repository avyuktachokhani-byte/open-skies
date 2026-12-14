#!/usr/bin/env node
/**
 * Builds src/lib/geo/geoidGrid.ts: the EGM96 geoid undulation grid embedded in the bundle.
 *
 * Source data: the NGA EGM96 15-arc-minute geoid height grid as redistributed by GeographicLib
 * (geoids-distrib/egm96-15.tar.bz2, a 16-bit PGM with "# Offset" / "# Scale" header comments;
 * heights in metres above the WGS84 ellipsoid, rows from 90N southwards, columns from 0E eastwards).
 *
 * The grid is decimated to 0.5 degrees, quantised to 0.5 m and stored as residuals of a planar
 * predictor (west + north - north-west) in a 2-bit code with escapes, then base64. The geoid is
 * smooth, so that fits about a quarter of a million samples into under 100 kB of source text.
 *
 * Usage:
 *   node scripts/build-geoid.mjs                 download the source grid, then build
 *   node scripts/build-geoid.mjs --pgm <file>    build from an already extracted egm96-15.pgm
 */

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SOURCE_URL = 'https://sourceforge.net/projects/geographiclib/files/geoids-distrib/egm96-15.tar.bz2/download';
const STEP = 2; // every 2nd 15' sample... of the 0.25 degree source grid = 0.5 degrees
const QUANTUM_M = 0.5;
const OUT_FILE = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'lib', 'geo', 'geoidGrid.ts');

async function obtainPgm() {
  const flag = process.argv.indexOf('--pgm');
  if (flag !== -1 && process.argv[flag + 1]) return readFileSync(process.argv[flag + 1]);
  const dir = mkdtempSync(join(tmpdir(), 'egm96-'));
  const archive = join(dir, 'egm96-15.tar.bz2');
  const response = await fetch(SOURCE_URL);
  if (!response.ok) throw new Error(`download failed: HTTP ${response.status} for ${SOURCE_URL}`);
  writeFileSync(archive, Buffer.from(await response.arrayBuffer()));
  execFileSync('tar', ['-xjf', archive, '-C', dir]);
  return readFileSync(join(dir, 'geoids', 'egm96-15.pgm'));
}

/** Parse the GeographicLib geoid PGM: returns heights in metres, row-major from 90N / 0E. */
function parsePgm(buf) {
  let pos = 0;
  let offset = NaN;
  let scale = NaN;
  const tokens = [];
  while (tokens.length < 4) {
    while (/\s/.test(String.fromCharCode(buf[pos]))) pos++;
    if (buf[pos] === 0x23) {
      const end = buf.indexOf(0x0a, pos);
      const comment = buf.subarray(pos, end).toString('latin1');
      const o = /^# Offset (-?[\d.]+)/.exec(comment);
      const s = /^# Scale (-?[\d.]+)/.exec(comment);
      if (o) offset = Number(o[1]);
      if (s) scale = Number(s[1]);
      pos = end + 1;
      continue;
    }
    let end = pos;
    while (!/\s/.test(String.fromCharCode(buf[end]))) end++;
    tokens.push(buf.subarray(pos, end).toString('latin1'));
    pos = end;
  }
  pos += 1; // the single whitespace byte after maxval
  const [magic, w, h, maxval] = tokens;
  if (magic !== 'P5' || maxval !== '65535' || !Number.isFinite(offset) || !Number.isFinite(scale)) {
    throw new Error('unexpected PGM header');
  }
  const width = Number(w);
  const height = Number(h);
  const data = new Float64Array(width * height);
  for (let i = 0; i < data.length; i++) data[i] = offset + scale * buf.readUInt16BE(pos + 2 * i);
  return { width, height, data };
}

class BitWriter {
  constructor() {
    this.bytes = [];
    this.current = 0;
    this.filled = 0;
  }
  write(value, bits) {
    for (let b = bits - 1; b >= 0; b--) {
      this.current = (this.current << 1) | ((value >> b) & 1);
      if (++this.filled === 8) {
        this.bytes.push(this.current);
        this.current = 0;
        this.filled = 0;
      }
    }
  }
  finish() {
    if (this.filled > 0) this.bytes.push(this.current << (8 - this.filled));
    return Buffer.from(this.bytes);
  }
}

const pgm = parsePgm(await obtainPgm());
if (pgm.width !== 1440 || pgm.height !== 721) throw new Error(`expected a 1440 x 721 grid, got ${pgm.width} x ${pgm.height}`);

const cols = pgm.width / STEP;
const rows = (pgm.height - 1) / STEP + 1;
const minM = pgm.data.reduce((m, v) => Math.min(m, v), Infinity);
const baseM = Math.floor(minM);
const q = new Int32Array(rows * cols);
for (let r = 0; r < rows; r++) {
  for (let c = 0; c < cols; c++) {
    q[r * cols + c] = Math.round((pgm.data[r * STEP * pgm.width + c * STEP] - baseM) / QUANTUM_M);
  }
}

const writer = new BitWriter();
for (let r = 0; r < rows; r++) {
  for (let c = 0; c < cols; c++) {
    const west = c > 0 ? q[r * cols + c - 1] : 0;
    const north = r > 0 ? q[(r - 1) * cols + c] : 0;
    const northWest = r > 0 && c > 0 ? q[(r - 1) * cols + c - 1] : 0;
    const predicted = r === 0 ? west : c === 0 ? north : west + north - northWest;
    const residual = q[r * cols + c] - predicted;
    if (residual === 0) writer.write(0, 2);
    else if (residual === 1) writer.write(1, 2);
    else if (residual === -1) writer.write(2, 2);
    else {
      writer.write(3, 2);
      if (Math.abs(residual) <= 7) writer.write(residual + 7, 4);
      else {
        if (Math.abs(residual) >= 2048) throw new Error('residual out of range');
        writer.write(15, 4);
        writer.write(residual + 2048, 12);
      }
    }
  }
}
const encoded = writer.finish().toString('base64');

// Accuracy of the shipped grid (bilinear) against every node of the full-resolution source.
let maxErr = 0;
let sumSq = 0;
let weight = 0;
for (let r = 0; r < pgm.height; r++) {
  const fr = r / STEP;
  const r0 = Math.min(Math.floor(fr), rows - 2);
  const tr = fr - r0;
  const w = Math.cos(((90 - r * 0.25) * Math.PI) / 180);
  for (let c = 0; c < pgm.width; c++) {
    const fc = c / STEP;
    const c0 = Math.floor(fc);
    const c1 = (c0 + 1) % cols;
    const tc = fc - c0;
    const top = q[r0 * cols + c0] * (1 - tc) + q[r0 * cols + c1] * tc;
    const bottom = q[(r0 + 1) * cols + c0] * (1 - tc) + q[(r0 + 1) * cols + c1] * tc;
    const err = baseM + QUANTUM_M * (top * (1 - tr) + bottom * tr) - pgm.data[r * pgm.width + c];
    maxErr = Math.max(maxErr, Math.abs(err));
    sumSq += w * err * err;
    weight += w;
  }
}
const rmsErr = Math.sqrt(sumSq / weight);

const lines = [];
for (let i = 0; i < encoded.length; i += 120) lines.push(`  '${encoded.slice(i, i + 120)}'`);
const source = `/**
 * GENERATED by scripts/build-geoid.mjs - do not edit by hand.
 *
 * EGM96 geoid undulation (geoid height above the WGS84 ellipsoid), from the NGA EGM96
 * 15-arc-minute grid as redistributed by GeographicLib (egm96-15.pgm), decimated to
 * ${0.25 * STEP} degrees and quantised to ${QUANTUM_M} m.
 * Against every node of the 15-arc-minute source, bilinear interpolation of this grid is off
 * by ${rmsErr.toFixed(2)} m RMS (area weighted) and ${maxErr.toFixed(2)} m at worst.
 *
 * Layout: ${rows} rows from 90N southwards, ${cols} columns from 0E eastwards, row-major.
 * Encoding: residuals of the predictor west + north - northWest (first row: west; first
 * column: north), bit-packed MSB first: 00 = 0, 01 = +1, 10 = -1, 11 = escape followed by a
 * 4-bit value v (residual = v - 7), where v = 15 means a 12-bit value follows (residual = v - 2048).
 */

export const GEOID_GRID_ROWS = ${rows};
export const GEOID_GRID_COLS = ${cols};
/** Grid spacing, degrees. */
export const GEOID_GRID_STEP_DEG = ${0.25 * STEP};
/** Undulation in metres = GEOID_GRID_BASE_M + GEOID_GRID_QUANTUM_M * sample. */
export const GEOID_GRID_BASE_M = ${baseM};
export const GEOID_GRID_QUANTUM_M = ${QUANTUM_M};

export const GEOID_GRID_BASE64 =
${lines.join(' +\n')};
`;
writeFileSync(OUT_FILE, source);
console.warn(
  `wrote ${OUT_FILE}: ${rows} x ${cols} samples, ${encoded.length} base64 characters, ` +
    `error vs source ${rmsErr.toFixed(3)} m RMS / ${maxErr.toFixed(3)} m max`,
);
