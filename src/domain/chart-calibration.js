import { colorDistance, luminance, estimateDominantColor } from './pixel-utils.js';
import { classifyGlyph } from './digit-ocr.js';

export const CALIBRATION_ENGINE_VERSION = 1;

const DEFAULT_GRIDLINE_COVERAGE = 0.6;
const DEFAULT_COLOR_TOLERANCE = 30;
const DEFAULT_BRIGHTNESS_DELTA = 55;
const LABEL_HALF_HEIGHT = 7;
const GLYPH_CONFIDENCE_THRESHOLD = 0.75;

/**
 * Rows whose non-background pixel coverage spans most of the width are
 * treated as horizontal price gridlines. Candles and text only occupy a
 * narrow fraction of any single row, so a high coverage threshold discards
 * them without needing to know the plot boundary up front.
 */
export function detectHorizontalGridlineRows(image, { backgroundColor, coverage = DEFAULT_GRIDLINE_COVERAGE, tolerance = DEFAULT_COLOR_TOLERANCE } = {}) {
  const rows = [];
  for (let y = 0; y < image.height; y += 1) {
    let nonBackground = 0;
    for (let x = 0; x < image.width; x += 1) {
      const pixel = image.getPixel(x, y);
      if (colorDistance(pixel, backgroundColor) > tolerance) nonBackground += 1;
    }
    if (nonBackground / image.width >= coverage) rows.push(y);
  }
  return rows;
}

/** Merge consecutive (or near-consecutive) row indices into single gridline
 * centers, since anti-aliasing can spread one logical line over 2-3 rows. */
export function clusterRows(rows, { maxGap = 2 } = {}) {
  if (rows.length === 0) return [];
  const sorted = [...rows].sort((a, b) => a - b);
  const clusters = [[sorted[0]]];
  for (let i = 1; i < sorted.length; i += 1) {
    const current = sorted[i];
    const cluster = clusters[clusters.length - 1];
    if (current - cluster[cluster.length - 1] <= maxGap) {
      cluster.push(current);
    } else {
      clusters.push([current]);
    }
  }
  return clusters.map((cluster) => Math.round(cluster.reduce((a, b) => a + b, 0) / cluster.length));
}

function isBrightPixel(pixel, backgroundLuminance, delta) {
  return luminance(pixel) - backgroundLuminance > delta;
}

/**
 * Find the left edge of the price-axis label column by scanning from the
 * right edge of the image inward, looking for the last column that still
 * carries "bright text near a gridline row" pixels. A short run of empty
 * columns marks the boundary back into the plot area.
 */
export function findAxisColumnLeft(image, gridlineYs, { backgroundColor, brightnessDelta = DEFAULT_BRIGHTNESS_DELTA, emptyColumnRun = 4, maxAxisWidthFraction = 0.25 } = {}) {
  const backgroundLuminance = luminance(backgroundColor);
  const minX = Math.floor(image.width * (1 - maxAxisWidthFraction));
  let emptyRun = 0;
  let axisLeft = image.width;
  for (let x = image.width - 1; x >= minX; x -= 1) {
    let hasText = false;
    for (const gridY of gridlineYs) {
      const top = Math.max(0, gridY - LABEL_HALF_HEIGHT);
      const bottom = Math.min(image.height - 1, gridY + LABEL_HALF_HEIGHT);
      for (let y = top; y <= bottom; y += 1) {
        if (isBrightPixel(image.getPixel(x, y), backgroundLuminance, brightnessDelta)) {
          hasText = true;
          break;
        }
      }
      if (hasText) break;
    }
    if (hasText) {
      axisLeft = x;
      emptyRun = 0;
    } else {
      emptyRun += 1;
      if (emptyRun >= emptyColumnRun && axisLeft < image.width) break;
    }
  }
  return axisLeft;
}

function extractBrightColumns(image, { left, right, top, bottom, backgroundLuminance, brightnessDelta }) {
  const columns = [];
  for (let x = left; x < right; x += 1) {
    let bright = false;
    for (let y = top; y <= bottom; y += 1) {
      if (isBrightPixel(image.getPixel(x, y), backgroundLuminance, brightnessDelta)) {
        bright = true;
        break;
      }
    }
    columns.push(bright);
  }
  return columns;
}

function splitIntoGlyphRuns(columns) {
  const runs = [];
  let start = null;
  for (let i = 0; i < columns.length; i += 1) {
    if (columns[i]) {
      if (start === null) start = i;
    } else if (start !== null) {
      runs.push([start, i - 1]);
      start = null;
    }
  }
  if (start !== null) runs.push([start, columns.length - 1]);
  return runs;
}

/**
 * Widen each glyph's tight ink-run into a full cell that also covers its
 * natural blank margin columns (e.g. digit '1' has bright pixels in only
 * its middle columns). Without this, cropping to the bare ink run and then
 * resizing back up to the template grid stretches the glyph and reintroduces
 * "ink" in columns that should stay blank, hurting match confidence. Cell
 * boundaries fall at the midpoint of the gap to each neighboring run; outer
 * edges get half the average inter-glyph gap (or 1px if there's only one
 * glyph).
 */
function widenRunsToCells(runs, columnCount) {
  if (runs.length === 0) return [];
  const gaps = [];
  for (let i = 1; i < runs.length; i += 1) gaps.push(runs[i][0] - runs[i - 1][1] - 1);
  const averageHalfGap = gaps.length > 0 ? Math.max(1, Math.round(gaps.reduce((a, b) => a + b, 0) / gaps.length / 2)) : 1;

  return runs.map(([start, end], i) => {
    const cellStart = i === 0 ? Math.max(0, start - averageHalfGap) : Math.floor((runs[i - 1][1] + start) / 2) + 1;
    const cellEnd = i === runs.length - 1 ? Math.min(columnCount - 1, end + averageHalfGap) : Math.floor((end + runs[i + 1][0]) / 2);
    return [cellStart, cellEnd];
  });
}

function cropToBinaryGrid(image, { left, right, top, bottom, backgroundLuminance, brightnessDelta }) {
  const grid = [];
  for (let y = top; y <= bottom; y += 1) {
    const row = [];
    for (let x = left; x <= right; x += 1) {
      row.push(isBrightPixel(image.getPixel(x, y), backgroundLuminance, brightnessDelta));
    }
    grid.push(row);
  }
  return grid;
}

/** Tight vertical bounding box (min/max row with any bright pixel) within a
 * search window. Needed because the search window is a generous guess, but
 * feeding that whole window into the glyph resizer would pad every glyph
 * with blank rows and distort its shape (actual glyph height varies with
 * font size/zoom). Returns null if no bright pixel is found at all. */
function tightVerticalBounds(image, { left, right, top, bottom, backgroundLuminance, brightnessDelta }) {
  let minY = null;
  let maxY = null;
  for (let y = top; y <= bottom; y += 1) {
    for (let x = left; x <= right; x += 1) {
      if (isBrightPixel(image.getPixel(x, y), backgroundLuminance, brightnessDelta)) {
        if (minY === null) minY = y;
        maxY = y;
        break;
      }
    }
  }
  return minY === null ? null : { top: minY, bottom: maxY };
}

/**
 * OCR one axis label at gridline row `gridY` within [axisLeft, axisRight).
 * Returns { text, value, confidence } or null if no text pixels were found.
 * `value` is `text` parsed as a float (NaN-safe: null if unparseable).
 */
export function readAxisLabel(image, gridY, axisLeft, axisRight, backgroundColor, { brightnessDelta = DEFAULT_BRIGHTNESS_DELTA } = {}) {
  const backgroundLuminance = luminance(backgroundColor);
  const searchTop = Math.max(0, gridY - LABEL_HALF_HEIGHT);
  const searchBottom = Math.min(image.height - 1, gridY + LABEL_HALF_HEIGHT);
  const columns = extractBrightColumns(image, { left: axisLeft, right: axisRight, top: searchTop, bottom: searchBottom, backgroundLuminance, brightnessDelta });
  const runs = splitIntoGlyphRuns(columns);
  if (runs.length === 0) return null;
  const cells = widenRunsToCells(runs, columns.length);

  const bounds = tightVerticalBounds(image, { left: axisLeft, right: axisRight - 1, top: searchTop, bottom: searchBottom, backgroundLuminance, brightnessDelta });
  if (!bounds) return null;

  let text = '';
  let minConfidence = 1;
  for (const [start, end] of cells) {
    const grid = cropToBinaryGrid(image, {
      left: axisLeft + start,
      right: axisLeft + end,
      top: bounds.top,
      bottom: bounds.bottom,
      backgroundLuminance,
      brightnessDelta,
    });
    const { char, confidence } = classifyGlyph(grid);
    text += char;
    minConfidence = Math.min(minConfidence, confidence);
  }

  const value = /^[0-9.]+$/.test(text) && text !== '.' ? Number.parseFloat(text) : null;
  return { text, value, confidence: minConfidence, y: gridY };
}

/**
 * Fit a linear pixel-to-price transform from a set of OCR'd axis labels.
 * Only labels at/above `confidenceThreshold` are used. Requires at least 2
 * usable points. Uses ordinary least squares over all accepted points so a
 * single noisy read doesn't dominate.
 */
export function fitPriceScale(labels, { confidenceThreshold = GLYPH_CONFIDENCE_THRESHOLD } = {}) {
  const points = labels.filter((l) => l && l.value !== null && l.confidence >= confidenceThreshold);
  if (points.length < 2) {
    return { ok: false, reason: `Nur ${points.length} verlässliche Achsenbeschriftung(en) erkannt, mindestens 2 nötig.`, points };
  }

  const n = points.length;
  const sumY = points.reduce((a, p) => a + p.y, 0);
  const sumPrice = points.reduce((a, p) => a + p.value, 0);
  const sumYY = points.reduce((a, p) => a + p.y * p.y, 0);
  const sumYPrice = points.reduce((a, p) => a + p.y * p.value, 0);
  const denominator = n * sumYY - sumY * sumY;
  if (denominator === 0) {
    return { ok: false, reason: 'Alle erkannten Preis-Labels liegen auf derselben Pixelzeile.', points };
  }
  const slope = (n * sumYPrice - sumY * sumPrice) / denominator;
  const intercept = (sumPrice - slope * sumY) / n;

  return {
    ok: true,
    points,
    slope,
    intercept,
    priceForY: (y) => slope * y + intercept,
    yForPrice: (price) => (price - intercept) / slope,
  };
}

/**
 * Full automatic calibration: plot area + price-axis transform for a
 * decoded chart screenshot. Never treat the result as unquestionable —
 * `scale.ok === false` or low per-label confidence means a human should
 * confirm/correct before this is used for anything downstream.
 */
export function calibrateChart(image, options = {}) {
  const backgroundColor = options.backgroundColor ?? estimateDominantColor(image);
  const gridlineRows = detectHorizontalGridlineRows(image, { backgroundColor, ...options });
  const gridlineYs = clusterRows(gridlineRows);
  const axisLeft = findAxisColumnLeft(image, gridlineYs, { backgroundColor, ...options });
  const labels = gridlineYs
    .map((y) => readAxisLabel(image, y, axisLeft, image.width, backgroundColor, options))
    .filter(Boolean);
  const scale = fitPriceScale(labels, options);

  return {
    engineVersion: CALIBRATION_ENGINE_VERSION,
    backgroundColor,
    plotArea: { left: 0, top: 0, right: axisLeft, bottom: image.height },
    gridlineYs,
    labels,
    scale,
  };
}
