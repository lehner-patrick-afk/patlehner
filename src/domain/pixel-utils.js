/** Shared low-level helpers for the chart-vision modules (calibration, candle
 * segmentation, level detection). Kept dependency-free and deliberately
 * simple: these are approximations over real screenshots, not a general
 * computer-vision library. */

export function colorDistance([r1, g1, b1], [r2, g2, b2]) {
  return Math.sqrt((r1 - r2) ** 2 + (g1 - g2) ** 2 + (b1 - b2) ** 2);
}

export function luminance([r, g, b]) {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * Estimate the dominant (background) color of a region by quantizing each
 * pixel to a coarse bucket and taking the most frequent bucket's average
 * color. Robust to anti-aliasing noise around gridlines/text.
 */
export function estimateDominantColor(image, { left = 0, top = 0, right = image.width, bottom = image.height, bucketSize = 16 } = {}) {
  const buckets = new Map();
  for (let y = top; y < bottom; y += 1) {
    for (let x = left; x < right; x += 1) {
      const [r, g, b] = image.getPixel(x, y);
      const key = `${Math.floor(r / bucketSize)},${Math.floor(g / bucketSize)},${Math.floor(b / bucketSize)}`;
      const entry = buckets.get(key);
      if (entry) {
        entry.count += 1;
        entry.r += r;
        entry.g += g;
        entry.b += b;
      } else {
        buckets.set(key, { count: 1, r, g, b });
      }
    }
  }
  let winner = null;
  for (const entry of buckets.values()) {
    if (!winner || entry.count > winner.count) winner = entry;
  }
  if (!winner) return [0, 0, 0];
  return [
    Math.round(winner.r / winner.count),
    Math.round(winner.g / winner.count),
    Math.round(winner.b / winner.count),
  ];
}

export function isCloseToColor(pixel, target, tolerance) {
  return colorDistance(pixel, target) <= tolerance;
}
