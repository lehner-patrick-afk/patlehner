const XML_ESCAPES = { '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' };

function escapeXml(value) {
  return String(value).replace(/[<>&'"]/g, (c) => XML_ESCAPES[c]);
}

function labelMarkup(label, x, y, color) {
  if (!label) return '';
  const ly = Math.max(y - 6, 12);
  return `<text x="${x.toFixed(1)}" y="${ly.toFixed(1)}" fill="${color}" font-size="14" font-family="sans-serif">${escapeXml(label)}</text>`;
}

function renderShape({ shapeType, geometry, color = '#e11d48', label = null }, width, height) {
  const strokeColor = escapeXml(color);
  switch (shapeType) {
    case 'rect': {
      const x = geometry.x * width;
      const y = geometry.y * height;
      const w = geometry.w * width;
      const h = geometry.h * height;
      return (
        `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" ` +
        `fill="none" stroke="${strokeColor}" stroke-width="2" />` +
        labelMarkup(label, x, y, strokeColor)
      );
    }
    case 'line': {
      const x1 = geometry.x1 * width;
      const y1 = geometry.y1 * height;
      const x2 = geometry.x2 * width;
      const y2 = geometry.y2 * height;
      return (
        `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" ` +
        `stroke="${strokeColor}" stroke-width="2" />` +
        labelMarkup(label, x1, y1, strokeColor)
      );
    }
    case 'point': {
      const x = geometry.x * width;
      const y = geometry.y * height;
      return (
        `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4" fill="${strokeColor}" />` +
        labelMarkup(label, x + 6, y - 6, strokeColor)
      );
    }
    case 'text': {
      const x = geometry.x * width;
      const y = geometry.y * height;
      return `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" fill="${strokeColor}" font-size="16" font-family="sans-serif">${escapeXml(label ?? '')}</text>`;
    }
    default:
      throw new Error(`Unbekannter shape_type: ${shapeType}`);
  }
}

/**
 * Build an annotated SVG copy of a screenshot: the original raster image
 * embedded as a data URI, overlaid with vector shapes placed from
 * normalized [0,1] coordinates. Lossless and auditable — display size is
 * decoupled from stored geometry.
 */
export function buildAnnotatedSvg({ width, height, imageBuffer, mimeType, annotations }) {
  const imageBase64 = imageBuffer.toString('base64');
  const shapesMarkup = annotations.map((a) => renderShape(a, width, height)).join('\n  ');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <image href="data:${mimeType};base64,${imageBase64}" x="0" y="0" width="${width}" height="${height}" />
  ${shapesMarkup}
</svg>
`;
}
