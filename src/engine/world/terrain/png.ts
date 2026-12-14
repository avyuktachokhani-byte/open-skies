/**
 * A small, exact PNG decoder for elevation tiles. Pure apart from `DecompressionStream`, which
 * exists in Node 18+, in browsers and in workers.
 *
 * Why not <canvas>: elevation is packed into the colour channels, so every byte must come out
 * exactly as stored. Decoding through an image element or a 2D canvas passes the pixels through
 * the browser's colour management and alpha premultiplication, which may alter them. Inflating
 * the zlib stream and undoing the scanline filters ourselves has no such step, runs unchanged in
 * a worker, and is what the unit tests check against an independent decoder.
 *
 * Supported: 8-bit greyscale, RGB, palette and RGBA, greyscale+alpha; non-interlaced. Anything
 * else throws `UnsupportedPngError` (the caller may then fall back to the canvas path).
 */

export class UnsupportedPngError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnsupportedPngError';
  }
}

export interface DecodedPng {
  width: number;
  height: number;
  /** 3 for RGB, 4 for RGBA. Greyscale and palette images are expanded. */
  channels: 3 | 4;
  /** Row-major, top row first, `channels` bytes per pixel. */
  data: Uint8Array;
}

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function readUint32(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;
}

/** Inflates a zlib (RFC 1950) stream. */
export async function inflateZlib(data: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new UnsupportedPngError('DecompressionStream is not available');
  }
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/** Reverses the PNG scanline filters in place and returns the pixel bytes without filter bytes. */
function unfilter(raw: Uint8Array, width: number, height: number, bytesPerPixel: number): Uint8Array {
  const stride = width * bytesPerPixel;
  if (raw.length < (stride + 1) * height) {
    throw new UnsupportedPngError('PNG image data is truncated');
  }
  const out = new Uint8Array(stride * height);
  for (let row = 0; row < height; row += 1) {
    const filter = raw[row * (stride + 1)];
    const src = row * (stride + 1) + 1;
    const dst = row * stride;
    const up = dst - stride;
    switch (filter) {
      case 0:
        for (let i = 0; i < stride; i += 1) {
          out[dst + i] = raw[src + i];
        }
        break;
      case 1:
        for (let i = 0; i < stride; i += 1) {
          const left = i >= bytesPerPixel ? out[dst + i - bytesPerPixel] : 0;
          out[dst + i] = raw[src + i] + left;
        }
        break;
      case 2:
        for (let i = 0; i < stride; i += 1) {
          out[dst + i] = raw[src + i] + (row > 0 ? out[up + i] : 0);
        }
        break;
      case 3:
        for (let i = 0; i < stride; i += 1) {
          const left = i >= bytesPerPixel ? out[dst + i - bytesPerPixel] : 0;
          const above = row > 0 ? out[up + i] : 0;
          out[dst + i] = raw[src + i] + ((left + above) >> 1);
        }
        break;
      case 4:
        for (let i = 0; i < stride; i += 1) {
          const left = i >= bytesPerPixel ? out[dst + i - bytesPerPixel] : 0;
          const above = row > 0 ? out[up + i] : 0;
          const aboveLeft = row > 0 && i >= bytesPerPixel ? out[up + i - bytesPerPixel] : 0;
          out[dst + i] = raw[src + i] + paeth(left, above, aboveLeft);
        }
        break;
      default:
        throw new UnsupportedPngError(`Unknown PNG filter type ${filter}`);
    }
  }
  return out;
}

/**
 * Decodes a PNG file.
 * @param inflate zlib inflater; defaults to the platform's DecompressionStream.
 */
export async function decodePng(
  file: Uint8Array,
  inflate: (data: Uint8Array<ArrayBuffer>) => Promise<Uint8Array> = inflateZlib,
): Promise<DecodedPng> {
  for (let i = 0; i < SIGNATURE.length; i += 1) {
    if (file[i] !== SIGNATURE[i]) {
      throw new UnsupportedPngError('Not a PNG file');
    }
  }

  let width = 0;
  let height = 0;
  let colourType = -1;
  let palette: Uint8Array | null = null;
  const idat: Uint8Array[] = [];
  let idatLength = 0;

  let offset = SIGNATURE.length;
  while (offset + 8 <= file.length) {
    const length = readUint32(file, offset);
    const type = String.fromCharCode(file[offset + 4], file[offset + 5], file[offset + 6], file[offset + 7]);
    const body = offset + 8;
    if (body + length > file.length) {
      throw new UnsupportedPngError('PNG file is truncated');
    }
    if (type === 'IHDR') {
      width = readUint32(file, body);
      height = readUint32(file, body + 4);
      const bitDepth = file[body + 8];
      colourType = file[body + 9];
      const interlace = file[body + 12];
      if (bitDepth !== 8) {
        throw new UnsupportedPngError(`Unsupported PNG bit depth ${bitDepth}`);
      }
      if (interlace !== 0) {
        throw new UnsupportedPngError('Interlaced PNG is not supported');
      }
    } else if (type === 'PLTE') {
      palette = file.subarray(body, body + length);
    } else if (type === 'IDAT') {
      idat.push(file.subarray(body, body + length));
      idatLength += length;
    } else if (type === 'IEND') {
      break;
    }
    offset = body + length + 4;
  }

  const sourceChannels = colourType === 0 || colourType === 3 ? 1 : colourType === 2 ? 3 : colourType === 4 ? 2 : colourType === 6 ? 4 : 0;
  if (sourceChannels === 0 || width === 0 || height === 0) {
    throw new UnsupportedPngError(`Unsupported PNG colour type ${colourType}`);
  }
  if (colourType === 3 && palette === null) {
    throw new UnsupportedPngError('Palette PNG without a palette');
  }

  const compressed = new Uint8Array(idatLength);
  let position = 0;
  for (const chunk of idat) {
    compressed.set(chunk, position);
    position += chunk.length;
  }
  const pixels = unfilter(await inflate(compressed), width, height, sourceChannels);

  if (colourType === 2) {
    return { width, height, channels: 3, data: pixels };
  }
  if (colourType === 6) {
    return { width, height, channels: 4, data: pixels };
  }

  const count = width * height;
  if (colourType === 4) {
    const data = new Uint8Array(count * 4);
    for (let i = 0; i < count; i += 1) {
      const grey = pixels[i * 2];
      data[i * 4] = grey;
      data[i * 4 + 1] = grey;
      data[i * 4 + 2] = grey;
      data[i * 4 + 3] = pixels[i * 2 + 1];
    }
    return { width, height, channels: 4, data };
  }
  const data = new Uint8Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    const value = pixels[i];
    if (palette !== null) {
      data[i * 3] = palette[value * 3];
      data[i * 3 + 1] = palette[value * 3 + 1];
      data[i * 3 + 2] = palette[value * 3 + 2];
    } else {
      data[i * 3] = value;
      data[i * 3 + 1] = value;
      data[i * 3 + 2] = value;
    }
  }
  return { width, height, channels: 3, data };
}
