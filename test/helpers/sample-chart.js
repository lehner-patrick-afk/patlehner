import { paintRgba, drawCandle, drawText, setPixel } from './png-fixture.js';

export const SAMPLE_CHART_WIDTH = 320;
export const SAMPLE_CHART_HEIGHT = 250;
const BACKGROUND = [8, 10, 14, 255];
const BULLISH_COLOR = [255, 255, 255, 255];
const BEARISH_COLOR = [70, 110, 210, 255];
const VWAP_COLOR = [255, 200, 0, 255];
const SHADE_COLOR = [35, 40, 50, 255];

const GRIDLINES = [
  { y: 30, price: '200' },
  { y: 80, price: '150' },
  { y: 130, price: '100' },
  { y: 180, price: '50' },
  { y: 230, price: '0' },
];

// price(y) = 230 - y  (y=30 -> 200, y=230 -> 0)
export function priceForY(y) {
  return 230 - y;
}

function yForPrice(price) {
  return 230 - price;
}

export const SAMPLE_CHART_SEED_STEPS = [4, -6, 8, -3, 5, -7, 9, -4, 6, 25, 4, -8, 5, -6, 7, -5];

/**
 * A synthetic but realistic-enough ATAS-style chart: dark theme, dotted
 * gridlines with readable price labels, a left-anchored volume-profile
 * shading bump, a sloped VWAP line, and 16 candles (one seeded price jump
 * guaranteed to leave an FVG). Used to prove the chart-vision pipeline
 * end-to-end without needing the user's real screenshot files.
 */
export function buildSampleChartRgba() {
  const width = SAMPLE_CHART_WIDTH;
  const height = SAMPLE_CHART_HEIGHT;
  const rgba = paintRgba(width, height, () => BACKGROUND);

  for (const { y } of GRIDLINES) {
    for (let x = 0; x < width; x += 1) setPixel(rgba, width, x, y, [55, 60, 70, 255]);
  }
  for (const { y, price } of GRIDLINES) {
    drawText(rgba, width, 285, y - 3, price, { scale: 1, color: [255, 255, 255, 255] });
  }

  for (let y = 0; y < height; y += 1) {
    const price = priceForY(y);
    const extent = price > 110 && price < 150 ? 60 : 15;
    for (let x = 0; x < extent; x += 1) setPixel(rgba, width, x, y, SHADE_COLOR);
  }

  for (let x = 0; x < 280; x += 1) {
    const y = Math.round(140 - x * 0.15);
    if (y >= 0 && y < height) setPixel(rgba, width, x, y, VWAP_COLOR);
  }

  let price = 180;
  for (let i = 0; i < SAMPLE_CHART_SEED_STEPS.length; i += 1) {
    const xCenter = 15 + i * 13;
    const isBullish = SAMPLE_CHART_SEED_STEPS[i] >= 0;
    const open = price;
    const close = price + SAMPLE_CHART_SEED_STEPS[i];
    const bodyHighPrice = Math.max(open, close);
    const bodyLowPrice = Math.min(open, close);
    drawCandle(rgba, width, {
      xCenter,
      bodyWidth: 5,
      wickTop: yForPrice(bodyHighPrice + 3),
      wickBottom: yForPrice(bodyLowPrice - 3),
      bodyTop: yForPrice(bodyHighPrice),
      bodyBottom: yForPrice(bodyLowPrice),
      color: isBullish ? BULLISH_COLOR : BEARISH_COLOR,
    });
    price = close;
  }

  return { width, height, rgba };
}

export function buildSampleChartImage() {
  const { width, height, rgba } = buildSampleChartRgba();
  return {
    width,
    height,
    getPixel(x, y) {
      const offset = (y * width + x) * 4;
      return [rgba[offset], rgba[offset + 1], rgba[offset + 2], rgba[offset + 3]];
    },
  };
}
