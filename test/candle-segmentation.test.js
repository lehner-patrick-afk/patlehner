import test from 'node:test';
import assert from 'node:assert/strict';
import { segmentCandles, detectCandleColors } from '../src/domain/candle-segmentation.js';
import { paintRgba, drawCandle, setPixel } from './helpers/png-fixture.js';

const WIDTH = 200;
const HEIGHT = 250;
const BACKGROUND = [10, 12, 16, 255];
const BULLISH_COLOR = [255, 255, 255, 255];
const BEARISH_COLOR = [80, 120, 220, 255];
const VWAP_COLOR = [255, 200, 0, 255];

const PLOT_AREA = { left: 0, top: 0, right: 180, bottom: HEIGHT };
const priceForY = (y) => 300 - y;

function buildImage() {
  const rgba = paintRgba(WIDTH, HEIGHT, () => BACKGROUND);

  // Bullish candle: body 60..100 (close@60=240, open@100=200), wick 40..120 (high=260, low=180)
  drawCandle(rgba, WIDTH, { xCenter: 50, bodyWidth: 5, wickTop: 40, wickBottom: 120, bodyTop: 60, bodyBottom: 100, color: BULLISH_COLOR });
  // Bearish candle: body 70..130 (open@70=230, close@130=170), wick 50..150 (high=250, low=150)
  drawCandle(rgba, WIDTH, { xCenter: 90, bodyWidth: 5, wickTop: 50, wickBottom: 150, bodyTop: 70, bodyBottom: 130, color: BEARISH_COLOR });

  // A thin, near-full-width horizontal "VWAP line" — must NOT be picked up
  // as a candle color (too thin vertically, too wide horizontally).
  for (let x = 0; x < WIDTH; x += 1) {
    setPixel(rgba, WIDTH, x, 110, VWAP_COLOR);
  }

  return {
    width: WIDTH,
    height: HEIGHT,
    getPixel(x, y) {
      const offset = (y * WIDTH + x) * 4;
      return [rgba[offset], rgba[offset + 1], rgba[offset + 2], rgba[offset + 3]];
    },
  };
}

function buildDenseImage() {
  const rgba = paintRgba(WIDTH, HEIGHT, () => BACKGROUND);
  for (let i = 0; i < 16; i += 1) {
    const xCenter = 5 + i * 11;
    const isBullish = i % 2 === 0;
    drawCandle(rgba, WIDTH, {
      xCenter,
      bodyWidth: 5,
      wickTop: 90,
      wickBottom: 160,
      bodyTop: 110,
      bodyBottom: 140,
      color: isBullish ? BULLISH_COLOR : BEARISH_COLOR,
    });
  }
  for (let x = 0; x < WIDTH; x += 1) setPixel(rgba, WIDTH, x, 60, VWAP_COLOR);

  return {
    width: WIDTH,
    height: HEIGHT,
    getPixel(x, y) {
      const offset = (y * WIDTH + x) * 4;
      return [rgba[offset], rgba[offset + 1], rgba[offset + 2], rgba[offset + 3]];
    },
  };
}

test('detectCandleColors finds the two candle colors and excludes the VWAP line', () => {
  const image = buildDenseImage();
  const result = detectCandleColors(image, PLOT_AREA, BACKGROUND.slice(0, 3));
  assert.equal(result.ok, true);
  assert.ok(result.bullishColor[0] > 200, `expected bright bullish color, got ${result.bullishColor}`);
  assert.ok(result.bearishColor[2] > 150, `expected blue-ish bearish color, got ${result.bearishColor}`);
});

test('segmentCandles recovers correct OHLC for both candles in left-to-right order', () => {
  const image = buildImage();
  const candles = segmentCandles(image, PLOT_AREA, priceForY, {
    bullishColor: BULLISH_COLOR.slice(0, 3),
    bearishColor: BEARISH_COLOR.slice(0, 3),
  });

  assert.equal(candles.length, 2);

  const [first, second] = candles;
  assert.equal(first.isBullish, true);
  assert.equal(first.open, 200);
  assert.equal(first.close, 240);
  assert.equal(first.high, 260);
  assert.equal(first.low, 180);

  assert.equal(second.isBullish, false);
  assert.equal(second.open, 230);
  assert.equal(second.close, 170);
  assert.equal(second.high, 250);
  assert.equal(second.low, 150);

  assert.ok(first.xCenter < second.xCenter);
  assert.deepEqual(candles.map((c) => c.index), [0, 1]);
});

test('a narrow (1px) candle falls back to treating the whole wick as the body', () => {
  const rgba = paintRgba(WIDTH, HEIGHT, () => BACKGROUND);
  drawCandle(rgba, WIDTH, { xCenter: 20, bodyWidth: 1, wickTop: 100, wickBottom: 140, bodyTop: 110, bodyBottom: 130, color: BULLISH_COLOR });
  const image = {
    width: WIDTH,
    height: HEIGHT,
    getPixel(x, y) {
      const offset = (y * WIDTH + x) * 4;
      return [rgba[offset], rgba[offset + 1], rgba[offset + 2], rgba[offset + 3]];
    },
  };
  const candles = segmentCandles(image, PLOT_AREA, priceForY, {
    bullishColor: BULLISH_COLOR.slice(0, 3),
    bearishColor: BEARISH_COLOR.slice(0, 3),
  });
  assert.equal(candles.length, 1);
  // Degenerate case: body == full extent, so high==open(close) etc. is
  // acceptable as long as it doesn't throw and gives a sane price range.
  assert.equal(candles[0].high, priceForY(100));
  assert.equal(candles[0].low, priceForY(140));
});
