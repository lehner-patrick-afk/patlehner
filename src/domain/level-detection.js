import { colorDistance, isCloseToColor } from './pixel-utils.js';

export const LEVEL_DETECTION_ENGINE_VERSION = 1;

const DEFAULT_TOLERANCE = 30;

/**
 * Auto-detect a thin, near-every-column reference line's color (VWAP or a
 * moving average ATAS already draws on the chart) — the mirror image of
 * candle-color detection: high column coverage, short vertical runs.
 */
export function detectLineColor(image, plotArea, backgroundColor, { excludeColors = [], tolerance = DEFAULT_TOLERANCE, bucketSize = 16, minColumnCoverage = 0.85, maxAvgRunLength = 4 } = {}) {
  const { left, top, right, bottom } = plotArea;
  const width = right - left;
  const buckets = new Map();

  for (let x = left; x < right; x += 1) {
    let y = top;
    while (y < bottom) {
      const pixel = image.getPixel(x, y);
      const isExcluded = isCloseToColor(pixel, backgroundColor, tolerance) || excludeColors.some((c) => isCloseToColor(pixel, c, tolerance));
      if (isExcluded) {
        y += 1;
        continue;
      }
      const key = `${Math.floor(pixel[0] / bucketSize)},${Math.floor(pixel[1] / bucketSize)},${Math.floor(pixel[2] / bucketSize)}`;
      const runStart = y;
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

  let best = null;
  for (const entry of buckets.values()) {
    const coverage = entry.columns.size / width;
    const avgRunLength = entry.totalRunLength / entry.runCount;
    if (coverage < minColumnCoverage || avgRunLength > maxAvgRunLength) continue;
    if (!best || entry.n > best.n) best = { ...entry, coverage, avgRunLength };
  }
  if (!best) return { ok: false, reason: 'Keine durchgehende Linie im Plot-Bereich gefunden.' };

  return {
    ok: true,
    color: [Math.round(best.r / best.n), Math.round(best.g / best.n), Math.round(best.b / best.n)],
    coverage: best.coverage,
  };
}

/**
 * Trace a reference line's per-column price. For each column, the vertical
 * center of the matching-color run is used (a thin anti-aliased line can be
 * 1-3px tall). Columns with no match (occluded by a candle, etc.) are null.
 */
export function traceLine(image, plotArea, priceForY, color, { tolerance = DEFAULT_TOLERANCE } = {}) {
  const { left, top, right, bottom } = plotArea;
  const points = [];
  for (let x = left; x < right; x += 1) {
    let sumY = 0;
    let count = 0;
    for (let y = top; y < bottom; y += 1) {
      if (isCloseToColor(image.getPixel(x, y), color, tolerance)) {
        sumY += y;
        count += 1;
      }
    }
    if (count === 0) {
      points.push({ x, y: null, price: null });
    } else {
      const y = sumY / count;
      points.push({ x, y, price: priceForY(y) });
    }
  }
  return points;
}

/**
 * Auto-detect the volume-profile shading color: the largest non-background
 * color cluster in the plot area once known candle/line colors are
 * excluded. The profile shading covers much larger contiguous areas than
 * any single candle, so "most total pixels" reliably picks it out.
 */
export function detectOverlayColor(image, plotArea, backgroundColor, { excludeColors = [], tolerance = DEFAULT_TOLERANCE, bucketSize = 16 } = {}) {
  const { left, top, right, bottom } = plotArea;
  const buckets = new Map();

  for (let y = top; y < bottom; y += 1) {
    for (let x = left; x < right; x += 1) {
      const pixel = image.getPixel(x, y);
      const isExcluded = isCloseToColor(pixel, backgroundColor, tolerance) || excludeColors.some((c) => isCloseToColor(pixel, c, tolerance));
      if (isExcluded) continue;
      const key = `${Math.floor(pixel[0] / bucketSize)},${Math.floor(pixel[1] / bucketSize)},${Math.floor(pixel[2] / bucketSize)}`;
      const entry = buckets.get(key) ?? { r: 0, g: 0, b: 0, n: 0 };
      entry.r += pixel[0];
      entry.g += pixel[1];
      entry.b += pixel[2];
      entry.n += 1;
      buckets.set(key, entry);
    }
  }

  let best = null;
  for (const entry of buckets.values()) {
    if (!best || entry.n > best.n) best = entry;
  }
  if (!best) return { ok: false, reason: 'Keine Overlay-Fläche im Plot-Bereich gefunden.' };

  return {
    ok: true,
    color: [Math.round(best.r / best.n), Math.round(best.g / best.n), Math.round(best.b / best.n)],
    pixelCount: best.n,
  };
}

/**
 * Measure, per row, how far the shading extends from the plot's left edge —
 * a direct read of what the chart tool already rendered as "volume at this
 * price", not a re-derived estimate. Rows are returned top-to-bottom.
 */
export function measureRowExtents(image, plotArea, priceForY, shadingColor, { tolerance = DEFAULT_TOLERANCE } = {}) {
  const { left, top, right, bottom } = plotArea;
  const rows = [];
  for (let y = top; y < bottom; y += 1) {
    let extent = 0;
    for (let x = left; x < right; x += 1) {
      if (isCloseToColor(image.getPixel(x, y), shadingColor, tolerance)) {
        extent += 1;
      } else {
        break;
      }
    }
    rows.push({ y, price: priceForY(y), extent });
  }
  return rows;
}

/**
 * Flag the highest-volume rows (top `topFraction` by extent) and cluster
 * adjacent ones into price bands — candidate "Sammelzonen". `maxExtent` per
 * band is kept as raw evidence; no score or confidence is invented.
 */
export function findVolumeZones(rowExtents, priceForY, { topFraction = 0.2, maxGap = 3 } = {}) {
  const nonZero = rowExtents.filter((r) => r.extent > 0);
  if (nonZero.length === 0) return [];
  const threshold = [...nonZero].sort((a, b) => b.extent - a.extent)[Math.floor(nonZero.length * topFraction)]?.extent ?? 0;
  const highVolumeRows = rowExtents.filter((r) => r.extent >= threshold && r.extent > 0).sort((a, b) => a.y - b.y);

  const bands = [];
  let current = null;
  for (const row of highVolumeRows) {
    if (current && row.y - current.rows[current.rows.length - 1].y <= maxGap) {
      current.rows.push(row);
    } else {
      current = { rows: [row] };
      bands.push(current);
    }
  }

  return bands.map(({ rows }) => {
    const ys = rows.map((r) => r.y);
    const top = Math.min(...ys);
    const bottom = Math.max(...ys);
    const maxExtent = Math.max(...rows.map((r) => r.extent));
    return {
      priceHigh: priceForY(top),
      priceLow: priceForY(bottom),
      maxExtent,
    };
  });
}
