import test from 'node:test';
import assert from 'node:assert/strict';
import { decodePng, PngDecodeError } from '../src/domain/png.js';
import { encodePng, paintRgba } from './helpers/png-fixture.js';

test('decodes an RGBA (colorType 6) PNG back to the exact source pixels', () => {
  const width = 5;
  const height = 4;
  const rgba = paintRgba(width, height, (x, y) => [x * 10, y * 20, 100, 255 - x]);
  const png = encodePng({ width, height, colorType: 6, rgba });

  const decoded = decodePng(png);
  assert.equal(decoded.width, width);
  assert.equal(decoded.height, height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      assert.deepEqual(decoded.getPixel(x, y), [x * 10, y * 20, 100, 255 - x]);
    }
  }
});

test('decodes an RGB (colorType 2) PNG, defaulting alpha to 255', () => {
  const width = 3;
  const height = 3;
  const rgba = paintRgba(width, height, (x, y) => [x === y ? 255 : 0, 0, 0, 255]);
  const png = encodePng({ width, height, colorType: 2, rgba });

  const decoded = decodePng(png);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const expected = x === y ? [255, 0, 0, 255] : [0, 0, 0, 255];
      assert.deepEqual(decoded.getPixel(x, y), expected);
    }
  }
});

test('decodes a grayscale (colorType 0) PNG, replicating into R/G/B', () => {
  const width = 4;
  const height = 2;
  const rgba = paintRgba(width, height, (x) => [x * 50, 0, 0, 255]);
  const png = encodePng({ width, height, colorType: 0, rgba });

  const decoded = decodePng(png);
  for (let x = 0; x < width; x += 1) {
    const gray = x * 50;
    assert.deepEqual(decoded.getPixel(x, 0), [gray, gray, gray, 255]);
  }
});

test('a solid-color image round-trips exactly at larger size (exercises multiple scanlines)', () => {
  const width = 64;
  const height = 48;
  const rgba = paintRgba(width, height, () => [12, 34, 56, 255]);
  const png = encodePng({ width, height, colorType: 6, rgba });

  const decoded = decodePng(png);
  assert.deepEqual(decoded.getPixel(0, 0), [12, 34, 56, 255]);
  assert.deepEqual(decoded.getPixel(width - 1, height - 1), [12, 34, 56, 255]);
  assert.deepEqual(decoded.getPixel(32, 24), [12, 34, 56, 255]);
});

test('rejects a buffer without a valid PNG signature', () => {
  assert.throws(() => decodePng(Buffer.from('not a png')), PngDecodeError);
});

test('rejects 16-bit depth as unsupported', () => {
  const width = 1;
  const height = 1;
  const rgba = paintRgba(width, height, () => [1, 2, 3, 255]);
  const png = encodePng({ width, height, colorType: 6, rgba });
  // Flip the bit-depth byte in IHDR (offset: signature(8) + length(4) + type(4) + width(4) + height(4) = 24)
  const mutated = Buffer.from(png);
  mutated[24] = 16;
  assert.throws(() => decodePng(mutated), PngDecodeError);
});
