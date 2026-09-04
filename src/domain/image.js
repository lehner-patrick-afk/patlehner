import { createHash } from 'node:crypto';

const ALLOWED_MIME_TYPES = new Map([
  ['image/png', 'png'],
  ['image/jpeg', 'jpg'],
  ['image/webp', 'webp'],
]);

const FALLBACK_WIDTH = 1600;
const FALLBACK_HEIGHT = 900;

export class ImageValidationError extends Error {}

function readPngDimensions(buffer) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (buffer.length < 24 || !buffer.subarray(0, 8).equals(signature)) return null;
  if (buffer.toString('ascii', 12, 16) !== 'IHDR') return null;
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

const SOF_MARKERS = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
]);
const NO_LENGTH_MARKERS = new Set([0xd8, 0xd9, 0x01]);

function readJpegDimensions(buffer) {
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 1 < buffer.length) {
    if (buffer[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = buffer[offset + 1];
    if (marker === 0xff) {
      offset += 1;
      continue;
    }
    if (NO_LENGTH_MARKERS.has(marker) || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }
    if (offset + 9 > buffer.length) return null;
    const length = buffer.readUInt16BE(offset + 2);
    if (SOF_MARKERS.has(marker)) {
      return {
        height: buffer.readUInt16BE(offset + 5),
        width: buffer.readUInt16BE(offset + 7),
      };
    }
    if (marker === 0xda) return null; // start of scan reached without SOF
    offset += 2 + length;
  }
  return null;
}

function readDimensions(mime, buffer) {
  if (mime === 'image/png') return readPngDimensions(buffer);
  if (mime === 'image/jpeg') return readJpegDimensions(buffer);
  return null; // WebP: siehe TODO.md / bekannte Probleme
}

/**
 * Decode a `data:<mime>;base64,<payload>` string into a validated image buffer.
 * Throws ImageValidationError on unsupported mime type, malformed payload, or
 * a decoded size above maxBytes.
 */
export function decodeImageDataUrl(dataUrl, { maxBytes }) {
  if (typeof dataUrl !== 'string') {
    throw new ImageValidationError('Bilddaten fehlen.');
  }
  const match = /^data:([\w./+-]+);base64,(.+)$/s.exec(dataUrl.trim());
  if (!match) {
    throw new ImageValidationError('Erwartet wird eine data:-URL mit Base64-Payload.');
  }
  const [, mime, base64] = match;
  const extension = ALLOWED_MIME_TYPES.get(mime.toLowerCase());
  if (!extension) {
    throw new ImageValidationError(`Nicht unterstützter Bildtyp: ${mime}`);
  }
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) {
    throw new ImageValidationError('Base64-Payload ist ungültig.');
  }
  const buffer = Buffer.from(base64, 'base64');
  if (buffer.length === 0) {
    throw new ImageValidationError('Bilddaten sind leer.');
  }
  if (buffer.length > maxBytes) {
    throw new ImageValidationError(
      `Bild ist zu groß (${(buffer.length / (1024 * 1024)).toFixed(1)} MB > ${(maxBytes / (1024 * 1024)).toFixed(1)} MB).`
    );
  }

  const contentHash = createHash('sha256').update(buffer).digest('hex');
  const normalizedMime = mime.toLowerCase();
  const parsedDimensions = readDimensions(normalizedMime, buffer);
  const dimensions = parsedDimensions ?? { width: FALLBACK_WIDTH, height: FALLBACK_HEIGHT };

  return {
    buffer,
    mime: normalizedMime,
    extension,
    contentHash,
    byteSize: buffer.length,
    width: dimensions.width,
    height: dimensions.height,
    dimensionsAreFallback: parsedDimensions === null,
  };
}
