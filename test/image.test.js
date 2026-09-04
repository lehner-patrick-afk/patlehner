import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeImageDataUrl, ImageValidationError } from '../src/domain/image.js';

function buildFakePng(width, height) {
  const buffer = Buffer.alloc(33);
  buffer.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0); // signature
  buffer.writeUInt32BE(13, 8); // IHDR length
  buffer.write('IHDR', 12, 'ascii');
  buffer.writeUInt32BE(width, 16);
  buffer.writeUInt32BE(height, 20);
  return buffer;
}

function buildFakeJpeg(width, height) {
  const buffer = Buffer.alloc(21);
  buffer.set([0xff, 0xd8], 0); // SOI
  buffer.set([0xff, 0xc0], 2); // SOF0
  buffer.writeUInt16BE(11, 4); // segment length (excludes marker bytes)
  buffer.writeUInt8(8, 6); // precision
  buffer.writeUInt16BE(height, 7);
  buffer.writeUInt16BE(width, 9);
  buffer.writeUInt8(1, 11); // number of components
  buffer.set([0xff, 0xd9], 19); // EOI
  return buffer;
}

function dataUrl(mime, buffer) {
  return `data:${mime};base64,${buffer.toString('base64')}`;
}

test('extracts PNG dimensions from the IHDR chunk', () => {
  const result = decodeImageDataUrl(dataUrl('image/png', buildFakePng(1920, 1080)), {
    maxBytes: 1024 * 1024,
  });
  assert.equal(result.width, 1920);
  assert.equal(result.height, 1080);
  assert.equal(result.dimensionsAreFallback, false);
  assert.equal(result.extension, 'png');
  assert.match(result.contentHash, /^[a-f0-9]{64}$/);
});

test('extracts JPEG dimensions from the SOF0 segment', () => {
  const result = decodeImageDataUrl(dataUrl('image/jpeg', buildFakeJpeg(800, 450)), {
    maxBytes: 1024 * 1024,
  });
  assert.equal(result.width, 800);
  assert.equal(result.height, 450);
  assert.equal(result.dimensionsAreFallback, false);
});

test('falls back to 1600x900 for WebP (known limitation, see TODO.md)', () => {
  const fakeWebp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(20), Buffer.from('WEBP')]);
  const result = decodeImageDataUrl(dataUrl('image/webp', fakeWebp), { maxBytes: 1024 * 1024 });
  assert.equal(result.width, 1600);
  assert.equal(result.height, 900);
  assert.equal(result.dimensionsAreFallback, true);
});

test('rejects unsupported mime types', () => {
  assert.throws(
    () => decodeImageDataUrl(dataUrl('image/gif', Buffer.from('x')), { maxBytes: 1024 }),
    ImageValidationError
  );
});

test('rejects payloads above the configured size limit', () => {
  const oversized = buildFakePng(10, 10);
  assert.throws(
    () => decodeImageDataUrl(dataUrl('image/png', oversized), { maxBytes: 8 }),
    ImageValidationError
  );
});

test('rejects malformed data URLs', () => {
  assert.throws(() => decodeImageDataUrl('not-a-data-url', { maxBytes: 1024 }), ImageValidationError);
});

test('the same bytes always hash to the same content hash (dedup basis)', () => {
  const buffer = buildFakePng(4, 4);
  const first = decodeImageDataUrl(dataUrl('image/png', buffer), { maxBytes: 1024 * 1024 });
  const second = decodeImageDataUrl(dataUrl('image/png', buffer), { maxBytes: 1024 * 1024 });
  assert.equal(first.contentHash, second.contentHash);
});
