import { deflateSync, crc32 } from 'node:zlib';
import { TEMPLATES } from '../../src/domain/digit-ocr.js';

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const CHANNELS_BY_COLOR_TYPE = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

function chunk(type, data) {
  const typeBuffer = Buffer.from(type, 'ascii');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuffer, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(crcInput) >>> 0, 0);
  return Buffer.concat([length, typeBuffer, data, crc]);
}

/**
 * Test-only PNG encoder (filter type "None" for every scanline). Given RGBA
 * pixel data (Uint8Array, 4 bytes/pixel), produces a real, valid PNG buffer
 * so tests can exercise the production decoder against known ground truth.
 */
export function encodePng({ width, height, colorType = 6, rgba }) {
  const channels = CHANNELS_BY_COLOR_TYPE[colorType];
  const stride = width * channels;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0; // filter type: None
    for (let x = 0; x < width; x += 1) {
      const srcOffset = (y * width + x) * 4;
      const dstOffset = y * (stride + 1) + 1 + x * channels;
      if (colorType === 6) {
        raw[dstOffset] = rgba[srcOffset];
        raw[dstOffset + 1] = rgba[srcOffset + 1];
        raw[dstOffset + 2] = rgba[srcOffset + 2];
        raw[dstOffset + 3] = rgba[srcOffset + 3];
      } else if (colorType === 2) {
        raw[dstOffset] = rgba[srcOffset];
        raw[dstOffset + 1] = rgba[srcOffset + 1];
        raw[dstOffset + 2] = rgba[srcOffset + 2];
      } else if (colorType === 0) {
        raw[dstOffset] = rgba[srcOffset];
      } else {
        throw new Error(`Fixture-Encoder unterstützt colorType ${colorType} nicht.`);
      }
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.writeUInt8(8, 8); // bit depth
  ihdr.writeUInt8(colorType, 9);
  ihdr.writeUInt8(0, 10); // compression
  ihdr.writeUInt8(0, 11); // filter method
  ihdr.writeUInt8(0, 12); // interlace: none

  const idat = deflateSync(raw);

  return Buffer.concat([
    SIGNATURE,
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Draw a single character (from digit-ocr's TEMPLATES) onto an RGBA buffer,
 * scaling each template cell up to `scale x scale` pixels. Top-left corner
 * of the glyph is placed at (x, y). Used to build synthetic chart fixtures
 * with "readable" axis labels for calibration tests. */
export function drawGlyph(rgba, width, x, y, char, { scale = 2, color = [255, 255, 255, 255] } = {}) {
  const template = TEMPLATES[char];
  if (!template) throw new Error(`Kein Template für Zeichen '${char}'.`);
  for (let row = 0; row < template.length; row += 1) {
    for (let col = 0; col < template[row].length; col += 1) {
      if (template[row][col] !== '1') continue;
      for (let dy = 0; dy < scale; dy += 1) {
        for (let dx = 0; dx < scale; dx += 1) {
          const px = x + col * scale + dx;
          const py = y + row * scale + dy;
          const offset = (py * width + px) * 4;
          rgba[offset] = color[0];
          rgba[offset + 1] = color[1];
          rgba[offset + 2] = color[2];
          rgba[offset + 3] = color[3];
        }
      }
    }
  }
}

/** Draw a left-to-right digit string using drawGlyph, with `spacing` pixels
 * between glyphs (in addition to the glyph's own width). */
export function drawText(rgba, width, x, y, text, { scale = 2, color = [255, 255, 255, 255], spacing = 2 } = {}) {
  let cursor = x;
  const glyphWidth = 5 * scale;
  for (const char of text) {
    drawGlyph(rgba, width, cursor, y, char, { scale, color });
    cursor += glyphWidth + spacing;
  }
  return cursor;
}

export function setPixel(rgba, width, x, y, [r, g, b, a = 255]) {
  const offset = (y * width + x) * 4;
  rgba[offset] = r;
  rgba[offset + 1] = g;
  rgba[offset + 2] = b;
  rgba[offset + 3] = a;
}

/** Draw a solid-body candle: a 1px wick from wickTop..wickBottom at
 * xCenter, and a bodyWidth-wide filled rect from bodyTop..bodyBottom. Both
 * use the same color, matching the "no hollow bodies" style described for
 * the target charting tool. */
export function drawCandle(rgba, width, { xCenter, bodyWidth, wickTop, wickBottom, bodyTop, bodyBottom, color }) {
  for (let y = wickTop; y <= wickBottom; y += 1) {
    setPixel(rgba, width, xCenter, y, color);
  }
  const half = Math.floor(bodyWidth / 2);
  for (let x = xCenter - half; x <= xCenter + half; x += 1) {
    for (let y = bodyTop; y <= bodyBottom; y += 1) {
      setPixel(rgba, width, x, y, color);
    }
  }
}

/** Build an RGBA buffer from a `(x, y) => [r,g,b,a]` painter function. */
export function paintRgba(width, height, painter) {
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [r, g, b, a] = painter(x, y);
      const offset = (y * width + x) * 4;
      rgba[offset] = r;
      rgba[offset + 1] = g;
      rgba[offset + 2] = b;
      rgba[offset + 3] = a;
    }
  }
  return rgba;
}
