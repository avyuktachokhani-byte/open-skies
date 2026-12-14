import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { geoidUndulation } from '@/lib/geo/geoid';
import { openWaterLevel } from '@/engine/world/terrain/oceanMask';
import { decodePng } from '@/engine/world/terrain/png';
import {
  LAND_FLOOR_M,
  addGeoid,
  clampOpenWater,
  decodeTerrariumPixels,
  processTerrariumTile,
  repairInvalidLand,
  terrariumHeight,
} from '@/engine/world/terrain/terrarium';
import { decodeTerrariumFile } from '@/engine/world/terrain/terrariumLoader';
import { TILE_SAMPLES, TILE_SIZE, pixelXToLon, pixelYToLat } from '@/engine/world/terrain/tileMath';

/**
 * Real terrarium tiles, downloaded unmodified from
 * https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png, and what Pillow (an
 * independent PNG decoder) makes of them: see fixtures/terrarium-reference.json.
 */
const FIXTURES = path.join(process.cwd(), 'tests/unit/engine/fixtures');

interface ReferenceTile {
  z: number;
  x: number;
  y: number;
  sha256Rgb: string;
  minM: number;
  maxM: number;
  meanM: number;
  samples: { row: number; col: number; rgb: [number, number, number]; heightM: number }[];
}

const reference = JSON.parse(readFileSync(path.join(FIXTURES, 'terrarium-reference.json'), 'utf8')) as {
  tiles: Record<string, ReferenceTile>;
};

function readTile(name: string): Uint8Array<ArrayBuffer> {
  const file = readFileSync(path.join(FIXTURES, name));
  return new Uint8Array(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer);
}

/**
 * A second, deliberately simple PNG decoder written only for this test: Node's zlib for the
 * inflate step and a straightforward un-filter. Handles 8-bit RGB without interlacing.
 */
function referenceDecodeRgb(file: Uint8Array): Uint8Array {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const chunks: Buffer[] = [];
  let width = 0;
  let height = 0;
  for (let offset = 8; offset < file.length; ) {
    const length = view.getUint32(offset);
    const type = String.fromCharCode(...file.subarray(offset + 4, offset + 8));
    const body = file.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      width = view.getUint32(offset + 8);
      height = view.getUint32(offset + 12);
      expect([body[8], body[9], body[12]]).toEqual([8, 2, 0]);
    } else if (type === 'IDAT') {
      chunks.push(Buffer.from(body));
    }
    offset += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(chunks));
  const stride = width * 3;
  const out = new Uint8Array(stride * height);
  for (let row = 0; row < height; row += 1) {
    const filter = raw[row * (stride + 1)];
    for (let i = 0; i < stride; i += 1) {
      const value = raw[row * (stride + 1) + 1 + i];
      const left = i >= 3 ? out[row * stride + i - 3] : 0;
      const up = row > 0 ? out[(row - 1) * stride + i] : 0;
      const upLeft = row > 0 && i >= 3 ? out[(row - 1) * stride + i - 3] : 0;
      let predicted = 0;
      if (filter === 1) {
        predicted = left;
      } else if (filter === 2) {
        predicted = up;
      } else if (filter === 3) {
        predicted = (left + up) >> 1;
      } else if (filter === 4) {
        const p = left + up - upLeft;
        const pa = Math.abs(p - left);
        const pb = Math.abs(p - up);
        const pc = Math.abs(p - upLeft);
        predicted = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
      }
      out[row * stride + i] = (value + predicted) & 255;
    }
  }
  return out;
}

/** Geoid height at the centre of pixel (row, col) of a tile. */
function geoidAtPixel(tile: ReferenceTile, row: number, col: number): number {
  const lat = pixelYToLat(tile.y * TILE_SIZE + row + 0.5, tile.z) * (180 / Math.PI);
  const lon = pixelXToLon(tile.x * TILE_SIZE + col + 0.5, tile.z) * (180 / Math.PI);
  return geoidUndulation(lat, lon);
}

describe('terrarium encoding', () => {
  it('height = R * 256 + G + B / 256 - 32768', () => {
    expect(terrariumHeight(128, 0, 0)).toBe(0);
    expect(terrariumHeight(0, 0, 0)).toBe(-32768);
    expect(terrariumHeight(255, 255, 255)).toBeCloseTo(32767.996, 3);
    expect(terrariumHeight(162, 145, 64)).toBe(8849.25);
    expect(terrariumHeight(126, 98, 164)).toBe(-413.359375);
  });

  it('decodes RGB and RGBA pixel buffers alike', () => {
    const rgb = new Uint8Array(TILE_SAMPLES * 3);
    const rgba = new Uint8Array(TILE_SAMPLES * 4);
    rgb.set([162, 145, 64], 3 * 7);
    rgba.set([162, 145, 64, 255], 4 * 7);
    expect(decodeTerrariumPixels(rgb, 3)[7]).toBe(8849.25);
    expect(decodeTerrariumPixels(rgba, 4)[7]).toBe(8849.25);
    expect(() => decodeTerrariumPixels(new Uint8Array(10), 3)).toThrow(/expected/);
  });
});

describe('decoding real tiles', () => {
  for (const [name, tile] of Object.entries(reference.tiles)) {
    it(`${name}: same bytes as Pillow and as an independent Node decoder`, async () => {
      const file = readTile(name);
      const decoded = await decodePng(file);
      expect([decoded.width, decoded.height, decoded.channels]).toEqual([256, 256, 3]);
      expect(createHash('sha256').update(decoded.data).digest('hex')).toBe(tile.sha256Rgb);
      expect(Buffer.compare(Buffer.from(decoded.data), Buffer.from(referenceDecodeRgb(file)))).toBe(0);

      const heights = decodeTerrariumPixels(decoded.data, decoded.channels);
      let min = Number.POSITIVE_INFINITY;
      let max = Number.NEGATIVE_INFINITY;
      let sum = 0;
      for (const height of heights) {
        min = Math.min(min, height);
        max = Math.max(max, height);
        sum += height;
      }
      expect(min).toBe(tile.minM);
      expect(max).toBe(tile.maxM);
      expect(sum / TILE_SAMPLES).toBeCloseTo(tile.meanM, 6);
      for (const sample of tile.samples) {
        expect(heights[sample.row * TILE_SIZE + sample.col]).toBe(sample.heightM);
      }
    });
  }

  it('rejects files that are not PNG', async () => {
    await expect(decodePng(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]))).rejects.toThrow(/Not a PNG/);
  });
});

describe('corrections on real tiles (mean sea level -> ellipsoid, open water, bad data)', () => {
  async function process(name: string) {
    const tile = reference.tiles[name];
    const processed = await decodeTerrariumFile(readTile(name), tile.z, tile.x, tile.y);
    return { tile, heights: processed.heights, processed };
  }

  it('Dead Sea: the water surface stays at -412 m, it is not raised to sea level', async () => {
    const { tile, heights } = await process('deadsea_12_2451_1670.png');
    expect(tile.minM).toBe(-412);
    expect(tile.maxM).toBe(-412);
    for (const [row, col] of [
      [0, 0],
      [128, 128],
      [255, 255],
    ]) {
      expect(heights[row * TILE_SIZE + col]).toBeCloseTo(-412 + geoidAtPixel(tile, row, col), 1);
    }
    // The geoid is about +18.6 m here: the ellipsoidal height of the surface is about -393 m.
    expect(heights[128 * TILE_SIZE + 128]).toBeGreaterThan(-396);
    expect(heights[128 * TILE_SIZE + 128]).toBeLessThan(-390);
  });

  it('Dead Sea region: shore, water and hills all keep their heights', async () => {
    const { tile, heights } = await process('deadsea_10_612_417.png');
    for (const sample of tile.samples) {
      const expected = sample.heightM + geoidAtPixel(tile, sample.row, sample.col);
      expect(heights[sample.row * TILE_SIZE + sample.col]).toBeCloseTo(expected, 1);
    }
  });

  it('Death Valley: Badwater Basin stays below sea level', async () => {
    const { tile, heights, processed } = await process('badwater_12_719_1605.png');
    expect(tile.minM).toBe(-89);
    let lowest = 0;
    for (let i = 1; i < TILE_SAMPLES; i += 1) {
      if (heights[i] < heights[lowest]) {
        lowest = i;
      }
    }
    const geoid = geoidAtPixel(tile, Math.floor(lowest / TILE_SIZE), lowest % TILE_SIZE);
    expect(processed.minHeight).toBeCloseTo(-89 + geoid, 1);
    // MSL -89 m with a geoid of about -29.6 m: about -118.6 m above the ellipsoid.
    expect(processed.minHeight).toBeLessThan(-115);
    expect(processed.maxHeight).toBeCloseTo(tile.maxM + geoid, 0);
  });

  it('Dutch polder: land below sea level, far from the coast, is left alone', async () => {
    const { tile, heights } = await process('polder_12_2100_1353.png');
    expect(tile.minM).toBeLessThan(-9);
    for (const sample of tile.samples) {
      const expected = sample.heightM + geoidAtPixel(tile, sample.row, sample.col);
      expect(heights[sample.row * TILE_SIZE + sample.col]).toBeCloseTo(expected, 1);
    }
    let sum = 0;
    for (const height of heights) {
      sum += height;
    }
    expect(sum / TILE_SAMPLES).toBeCloseTo(tile.meanM + geoidAtPixel(tile, 128, 128), 1);
  });

  it('mid-Pacific: 2 to 4 km of bathymetry becomes the sea surface', async () => {
    const { tile, processed, heights } = await process('pacific_12_341_2048.png');
    expect(tile.maxM).toBeLessThan(-2000);
    for (const [row, col] of [
      [0, 0],
      [128, 128],
      [255, 255],
      [17, 201],
    ]) {
      expect(heights[row * TILE_SIZE + col]).toBeCloseTo(geoidAtPixel(tile, row, col), 1);
    }
    // Mean sea level is the geoid: about +12.5 m above the ellipsoid at 0 N 150 W.
    expect(processed.minHeight).toBeGreaterThan(11);
    expect(processed.maxHeight).toBeLessThan(14);
  });
});

describe('corrections on synthetic data', () => {
  it('clampOpenWater changes only negative samples in open-water cells', () => {
    // Zoom 5 tile 15/11 spans 11.25 W to 0 W, 40.98 N to 48.92 N: the Bay of Biscay and France.
    const z = 5;
    const x = 15;
    const y = 11;
    const heights = new Float32Array(TILE_SAMPLES).fill(-300);
    heights[0] = 25;
    const changed = clampOpenWater(heights, z, x, y);
    expect(changed).toBeGreaterThan(TILE_SAMPLES * 0.2);
    expect(changed).toBeLessThan(TILE_SAMPLES * 0.9);
    let checked = 0;
    for (let row = 4; row < TILE_SIZE; row += 37) {
      for (let col = 4; col < TILE_SIZE; col += 37) {
        const lat = pixelYToLat(y * TILE_SIZE + row + 0.5, z) * (180 / Math.PI);
        const lon = pixelXToLon(x * TILE_SIZE + col + 0.5, z) * (180 / Math.PI);
        expect(heights[row * TILE_SIZE + col]).toBe(openWaterLevel(lat, lon) === null ? -300 : 0);
        checked += 1;
      }
    }
    expect(checked).toBe(49);
    // Positive heights are never touched, even over water (islands smaller than a mask cell).
    expect(heights[0]).toBe(25);
  });

  it('repairInvalidLand bridges a trench of impossible heights from its valid neighbours', () => {
    const heights = new Float32Array(TILE_SAMPLES);
    for (let row = 0; row < TILE_SIZE; row += 1) {
      for (let col = 0; col < TILE_SIZE; col += 1) {
        heights[row * TILE_SIZE + col] = 100 + col;
      }
    }
    // A vertical stripe like the GMTED block-edge artefacts: -13 km in the middle, pulled-down edges.
    for (let row = 0; row < TILE_SIZE; row += 1) {
      heights[row * TILE_SIZE + 99] = -200;
      heights[row * TILE_SIZE + 100] = -13_000;
      heights[row * TILE_SIZE + 101] = -13_400;
      heights[row * TILE_SIZE + 102] = -6_000;
      heights[row * TILE_SIZE + 103] = -150;
    }
    const invalid = repairInvalidLand(heights);
    expect(invalid).toBe(3 * TILE_SIZE);
    for (let row = 0; row < TILE_SIZE; row += 50) {
      for (let col = 0; col < TILE_SIZE; col += 1) {
        // The repair interpolates linearly, so the original ramp is restored exactly.
        expect(heights[row * TILE_SIZE + col]).toBeCloseTo(100 + col, 3);
      }
    }
  });

  it('repairInvalidLand turns a tile with no valid sample into sea level', () => {
    const heights = new Float32Array(TILE_SAMPLES).fill(LAND_FLOOR_M - 1);
    expect(repairInvalidLand(heights)).toBe(TILE_SAMPLES);
    expect(Math.max(...heights)).toBe(0);
    expect(Math.min(...heights)).toBe(0);
  });

  it('addGeoid matches the geoid model at every pixel to a few centimetres', () => {
    for (const [z, x, y] of [
      [12, 656, 1582],
      [14, 12148, 6865],
      [3, 4, 2],
    ]) {
      const heights = new Float32Array(TILE_SAMPLES);
      addGeoid(heights, z, x, y);
      const tile = { z, x, y } as ReferenceTile;
      let worst = 0;
      for (let row = 0; row < TILE_SIZE; row += 15) {
        for (let col = 0; col < TILE_SIZE; col += 15) {
          worst = Math.max(worst, Math.abs(heights[row * TILE_SIZE + col] - geoidAtPixel(tile, row, col)));
        }
      }
      expect(worst).toBeLessThan(0.05);
    }
  });

  it('processTerrariumTile reports the range of what it returns', () => {
    const pixels = new Uint8Array(TILE_SAMPLES * 3);
    for (let i = 0; i < TILE_SAMPLES; i += 1) {
      pixels.set([128 + (i % 3), i % 251, 0], i * 3);
    }
    // 14/12148/6865 is inland (Everest): nothing is clamped or repaired.
    const processed = processTerrariumTile(pixels, 3, 14, 12148, 6865);
    let min = Number.POSITIVE_INFINITY;
    let max = Number.NEGATIVE_INFINITY;
    for (const height of processed.heights) {
      min = Math.min(min, height);
      max = Math.max(max, height);
    }
    expect(processed.minHeight).toBe(min);
    expect(processed.maxHeight).toBe(max);
    expect(max - min).toBeGreaterThan(700);
  });
});
