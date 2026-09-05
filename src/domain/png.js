import { inflateSync } from 'node:zlib';

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const CHANNELS_BY_COLOR_TYPE = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

export class PngDecodeError extends Error {}

function readChunks(buffer) {
  const chunks = [];
  let offset = SIGNATURE.length;
  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    const dataStart = offset + 8;
    const data = buffer.subarray(dataStart, dataStart + length);
    chunks.push({ type, data });
    offset = dataStart + length + 4; // skip CRC
  }
  return chunks;
}

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function unfilter(rawWithFilterBytes, width, height, bpp) {
  const stride = width * bpp;
  const out = Buffer.alloc(stride * height);
  for (let row = 0; row < height; row += 1) {
    const filterType = rawWithFilterBytes[row * (stride + 1)];
    const src = row * (stride + 1) + 1;
    const dst = row * stride;
    const prevDst = dst - stride;
    for (let i = 0; i < stride; i += 1) {
      const x = rawWithFilterBytes[src + i];
      const a = i >= bpp ? out[dst + i - bpp] : 0;
      const b = row > 0 ? out[prevDst + i] : 0;
      const c = row > 0 && i >= bpp ? out[prevDst + i - bpp] : 0;
      let value;
      switch (filterType) {
        case 0:
          value = x;
          break;
        case 1:
          value = x + a;
          break;
        case 2:
          value = x + b;
          break;
        case 3:
          value = x + Math.floor((a + b) / 2);
          break;
        case 4:
          value = x + paethPredictor(a, b, c);
          break;
        default:
          throw new PngDecodeError(`Unbekannter Filtertyp ${filterType} in Zeile ${row}.`);
      }
      out[dst + i] = value & 0xff;
    }
  }
  return out;
}

function toRgba(raw, width, height, colorType, palette) {
  const rgba = new Uint8Array(width * height * 4);
  const channels = CHANNELS_BY_COLOR_TYPE[colorType];
  for (let p = 0; p < width * height; p += 1) {
    const srcOffset = p * channels;
    const dstOffset = p * 4;
    switch (colorType) {
      case 0: {
        const gray = raw[srcOffset];
        rgba[dstOffset] = gray;
        rgba[dstOffset + 1] = gray;
        rgba[dstOffset + 2] = gray;
        rgba[dstOffset + 3] = 255;
        break;
      }
      case 2:
        rgba[dstOffset] = raw[srcOffset];
        rgba[dstOffset + 1] = raw[srcOffset + 1];
        rgba[dstOffset + 2] = raw[srcOffset + 2];
        rgba[dstOffset + 3] = 255;
        break;
      case 3: {
        const index = raw[srcOffset];
        const paletteOffset = index * 3;
        rgba[dstOffset] = palette[paletteOffset];
        rgba[dstOffset + 1] = palette[paletteOffset + 1];
        rgba[dstOffset + 2] = palette[paletteOffset + 2];
        rgba[dstOffset + 3] = 255;
        break;
      }
      case 4: {
        const gray = raw[srcOffset];
        rgba[dstOffset] = gray;
        rgba[dstOffset + 1] = gray;
        rgba[dstOffset + 2] = gray;
        rgba[dstOffset + 3] = raw[srcOffset + 1];
        break;
      }
      case 6:
        rgba[dstOffset] = raw[srcOffset];
        rgba[dstOffset + 1] = raw[srcOffset + 1];
        rgba[dstOffset + 2] = raw[srcOffset + 2];
        rgba[dstOffset + 3] = raw[srcOffset + 3];
        break;
      default:
        throw new PngDecodeError(`Nicht unterstützter colorType ${colorType}.`);
    }
  }
  return rgba;
}

/**
 * Minimal dependency-free PNG decoder: 8-bit depth, non-interlaced,
 * color types 0/2/3/4/6. Sufficient for browser/chart-tool screenshots.
 * Anything else (16-bit depth, Adam7 interlacing) throws PngDecodeError.
 */
export function decodePng(buffer) {
  if (buffer.length < 8 || !buffer.subarray(0, 8).equals(SIGNATURE)) {
    throw new PngDecodeError('Keine gültige PNG-Signatur.');
  }
  const chunks = readChunks(buffer);
  const ihdr = chunks.find((c) => c.type === 'IHDR');
  if (!ihdr) throw new PngDecodeError('IHDR-Chunk fehlt.');

  const width = ihdr.data.readUInt32BE(0);
  const height = ihdr.data.readUInt32BE(4);
  const bitDepth = ihdr.data.readUInt8(8);
  const colorType = ihdr.data.readUInt8(9);
  const interlace = ihdr.data.readUInt8(12);

  if (bitDepth !== 8) {
    throw new PngDecodeError(`Nur bitDepth 8 wird unterstützt (gefunden: ${bitDepth}).`);
  }
  if (interlace !== 0) {
    throw new PngDecodeError('Interlaced PNGs (Adam7) werden nicht unterstützt.');
  }
  if (!(colorType in CHANNELS_BY_COLOR_TYPE)) {
    throw new PngDecodeError(`Nicht unterstützter colorType ${colorType}.`);
  }

  let palette = null;
  if (colorType === 3) {
    const plte = chunks.find((c) => c.type === 'PLTE');
    if (!plte) throw new PngDecodeError('PLTE-Chunk fehlt für indiziertes PNG.');
    palette = plte.data;
  }

  const idatData = Buffer.concat(chunks.filter((c) => c.type === 'IDAT').map((c) => c.data));
  const inflated = inflateSync(idatData);

  const bpp = CHANNELS_BY_COLOR_TYPE[colorType];
  const raw = unfilter(inflated, width, height, bpp);
  const rgba = toRgba(raw, width, height, colorType, palette);

  return {
    width,
    height,
    data: rgba,
    getPixel(x, y) {
      const offset = (y * width + x) * 4;
      return [rgba[offset], rgba[offset + 1], rgba[offset + 2], rgba[offset + 3]];
    },
  };
}
