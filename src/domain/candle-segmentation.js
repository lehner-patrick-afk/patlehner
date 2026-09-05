import { colorDistance, isCloseToColor } from './pixel-utils.js';

export const CANDLE_SEGMENTATION_ENGINE_VERSION = 1;

const DEFAULT_TOLERANCE = 40;

/**
 * Group a column's worth of columns with matching color into contiguous
 * "slots" — each slot is one candle's x-footprint (body + wick together
 * span multiple adjacent columns before the next background gap).
 */
function groupColumnsIntoSlots(matchingColumns) {
  const slots = [];
  let start = null;
  for (let x = 0; x < matchingColumns.length; x += 1) {
    if (matchingColumns[x]) {
      if (start === null) start = x;
    } else if (start !== null) {
      slots.push([start, x - 1]);
      start = null;
    }
  }
  if (start !== null) slots.push([start, matchingColumns.length - 1]);
  return slots;
}

/**
 * For one candle slot (a column range known to carry the target candle
 * color), find the body's vertical extent — the y-range where the color is
 * present across (almost) the full slot width, as opposed to only the
 * thin wick columns near the center. Falls back to the full extent if the
 * slot is too narrow to distinguish body from wick (1-2px wide).
 */
function findBodyExtent(columnMasks, slotWidth) {
  const height = columnMasks[0].length;
  const bodyThreshold = slotWidth <= 2 ? 1 : slotWidth - 1;
  let overallTop = null;
  let overallBottom = null;
  let bodyTop = null;
  let bodyBottom = null;

  for (let y = 0; y < height; y += 1) {
    let coverage = 0;
    for (let i = 0; i < slotWidth; i += 1) {
      if (columnMasks[i][y]) coverage += 1;
    }
    if (coverage === 0) continue;
    if (overallTop === null) overallTop = y;
    overallBottom = y;
    if (coverage >= bodyThreshold) {
      if (bodyTop === null) bodyTop = y;
      bodyBottom = y;
    }
  }

  if (overallTop === null) return null;
  if (bodyTop === null) {
    // No column reached the body threshold (unusual/very thin render) —
    // fall back to treating the whole wick run as the body.
    bodyTop = overallTop;
    bodyBottom = overallBottom;
  }
  return { overallTop, overallBottom, bodyTop, bodyBottom };
}

function buildColumnMasks(image, left, right, top, bottom, color, tolerance) {
  const height = bottom - top;
  const masks = [];
  for (let x = left; x < right; x += 1) {
    const mask = new Array(height);
    for (let y = 0; y < height; y += 1) {
      mask[y] = isCloseToColor(image.getPixel(x, top + y), color, tolerance);
    }
    masks.push(mask);
  }
  return masks;
}

/**
 * Segment candles of one known body color within the plot area. Returns raw
 * (unordered-by-time) candle geometries in pixel space; callers combine
 * bullish + bearish passes and sort by x to get a left-to-right sequence.
 */
function segmentCandlesForColor(image, plotArea, color, tolerance) {
  const { left, top, right, bottom } = plotArea;
  const masks = buildColumnMasks(image, left, right, top, bottom, color, tolerance);
  const columnHasColor = masks.map((mask) => mask.some(Boolean));
  const slots = groupColumnsIntoSlots(columnHasColor);

  const candles = [];
  for (const [slotStart, slotEnd] of slots) {
    const slotWidth = slotEnd - slotStart + 1;
    const columnMasks = masks.slice(slotStart, slotEnd + 1);
    const extent = findBodyExtent(columnMasks, slotWidth);
    if (!extent) continue;
    candles.push({
      xStart: left + slotStart,
      xEnd: left + slotEnd,
      xCenter: left + (slotStart + slotEnd) / 2,
      wickTopY: top + extent.overallTop,
      wickBottomY: top + extent.overallBottom,
      bodyTopY: top + extent.bodyTop,
      bodyBottomY: top + extent.bodyBottom,
    });
  }
  return candles;
}

/**
 * Extract an OHLC candle sequence from the calibrated plot area.
 *
 * `bullishColor`/`bearishColor` are the two candle body colors (see
 * chart-calibration/detectCandleColors for auto-detection). `priceForY`
 * comes from the fitted price-axis scale. Direction follows solid-body
 * charting convention: a bullish body's top edge is the close (higher
 * price) and bottom edge is the open; bearish is the mirror image.
 */
export function segmentCandles(image, plotArea, priceForY, { bullishColor, bearishColor, tolerance = DEFAULT_TOLERANCE } = {}) {
  const bullish = segmentCandlesForColor(image, plotArea, bullishColor, tolerance).map((c) => ({ ...c, isBullish: true }));
  const bearish = segmentCandlesForColor(image, plotArea, bearishColor, tolerance).map((c) => ({ ...c, isBullish: false }));

  const combined = [...bullish, ...bearish].sort((a, b) => a.xCenter - b.xCenter);

  return combined.map((candle, index) => {
    const open = candle.isBullish ? priceForY(candle.bodyBottomY) : priceForY(candle.bodyTopY);
    const close = candle.isBullish ? priceForY(candle.bodyTopY) : priceForY(candle.bodyBottomY);
    const high = priceForY(candle.wickTopY);
    const low = priceForY(candle.wickBottomY);
    return {
      index,
      isBullish: candle.isBullish,
      xCenter: candle.xCenter,
      open,
      close,
      high,
      low,
    };
  });
}

/** Group a color's occupied columns (a Set of x positions) into contiguous
 * slots and summarize how many there are and how wide they are on average.
 * A real candle color forms many narrow slots (one per candle); a large
 * overlay area (e.g. volume-profile shading) forms one or two very wide
 * ones — this is what tells the two apart in detectCandleColors. */
function summarizeSlots(columnsSet) {
  const sorted = [...columnsSet].sort((a, b) => a - b);
  if (sorted.length === 0) return { numSlots: 0, avgSlotWidth: 0 };
  let numSlots = 1;
  let slotStart = sorted[0];
  let totalWidth = 0;
  for (let i = 1; i <= sorted.length; i += 1) {
    const isBoundary = i === sorted.length || sorted[i] - sorted[i - 1] > 1;
    if (isBoundary) {
      totalWidth += sorted[i - 1] - slotStart + 1;
      if (i < sorted.length) {
        numSlots += 1;
        slotStart = sorted[i];
      }
    }
  }
  return { numSlots, avgSlotWidth: totalWidth / numSlots };
}

/**
 * Best-effort auto-detection of the two candle body colors within a plot
 * area, given the already-known background color. Looks for colors that
 * form multi-pixel-tall vertical runs (candle bodies) in a moderate
 * fraction of columns — this excludes the background, full-width gridlines,
 * and near-every-column hairline overlays (e.g. a VWAP/MA line), which are
 * either too thin vertically or present in almost every column. A further
 * "many narrow slots" check (see summarizeSlots) excludes large overlay
 * areas like volume-profile shading, which would otherwise also pass the
 * coverage/run-length test as one giant column-spanning blob.
 */
export function detectCandleColors(image, plotArea, backgroundColor, { tolerance = DEFAULT_TOLERANCE, bucketSize = 16, minColumnCoverage = 0.03, maxColumnCoverage = 0.9, minAvgRunLength = 2, minSlots = 3, maxAvgSlotWidth = 20 } = {}) {
  const { left, top, right, bottom } = plotArea;
  const width = right - left;
  const buckets = new Map();

  for (let x = left; x < right; x += 1) {
    let y = top;
    while (y < bottom) {
      const pixel = image.getPixel(x, y);
      if (isCloseToColor(pixel, backgroundColor, tolerance)) {
        y += 1;
        continue;
      }
      const key = `${Math.floor(pixel[0] / bucketSize)},${Math.floor(pixel[1] / bucketSize)},${Math.floor(pixel[2] / bucketSize)}`;
      let runStart = y;
      let runEnd = y;
      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let count = 0;
      while (runEnd < bottom) {
        const p = image.getPixel(x, runEnd);
        if (colorDistance(p, pixel) > tolerance) break;
        sumR += p[0];
        sumG += p[1];
        sumB += p[2];
        count += 1;
        runEnd += 1;
      }
      const entry = buckets.get(key) ?? { columns: new Set(), totalRunLength: 0, runCount: 0, r: 0, g: 0, b: 0, n: 0 };
      entry.columns.add(x);
      entry.totalRunLength += runEnd - runStart;
      entry.runCount += 1;
      entry.r += sumR;
      entry.g += sumG;
      entry.b += sumB;
      entry.n += count;
      buckets.set(key, entry);
      y = runEnd;
    }
  }

  const candidates = [];
  for (const entry of buckets.values()) {
    const coverage = entry.columns.size / width;
    const avgRunLength = entry.totalRunLength / entry.runCount;
    if (coverage < minColumnCoverage || coverage > maxColumnCoverage) continue;
    if (avgRunLength < minAvgRunLength) continue;
    const { numSlots, avgSlotWidth } = summarizeSlots(entry.columns);
    if (numSlots < minSlots || avgSlotWidth > maxAvgSlotWidth) continue;
    candidates.push({
      color: [Math.round(entry.r / entry.n), Math.round(entry.g / entry.n), Math.round(entry.b / entry.n)],
      coverage,
      avgRunLength,
      numSlots,
      avgSlotWidth,
      pixelCount: entry.n,
    });
  }

  candidates.sort((a, b) => b.pixelCount - a.pixelCount);
  const top2 = candidates.slice(0, 2);
  if (top2.length < 2) {
    return { ok: false, reason: `Nur ${top2.length} Kerzenfarbe(n) gefunden, 2 erwartet.`, candidates };
  }

  const luminanceOf = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const [a, b] = top2;
  const bullish = luminanceOf(a.color) >= luminanceOf(b.color) ? a : b;
  const bearish = bullish === a ? b : a;

  return {
    ok: true,
    bullishColor: bullish.color,
    bearishColor: bearish.color,
    candidates: top2,
  };
}
