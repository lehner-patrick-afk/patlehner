import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeChartImage } from '../src/domain/chart-analysis.js';
import { buildSampleChartImage } from './helpers/sample-chart.js';
import { paintRgba } from './helpers/png-fixture.js';

test('analyzeChartImage runs the full pipeline end to end on a realistic synthetic chart', () => {
  const image = buildSampleChartImage();
  const result = analyzeChartImage(image);

  assert.equal(result.status, 'ok');
  assert.equal(result.calibration.scale.ok, true);
  assert.ok(Math.abs(result.calibration.scale.slope - -1) < 0.05, `slope=${result.calibration.scale.slope}`);

  assert.equal(result.candles.length, 16);
  for (const candle of result.candles) {
    assert.ok(candle.high >= candle.low, 'high must be >= low');
    assert.ok(candle.high >= Math.max(candle.open, candle.close));
    assert.ok(candle.low <= Math.min(candle.open, candle.close));
  }

  assert.equal(result.lineTraces.length, 1);
  assert.equal(result.lineTraces[0].lineType, 'vwap');
  assert.ok(result.lineTraces[0].points.length > 200);

  assert.ok(result.levels.length >= 1, 'expected at least one detected volume zone');
  assert.ok(result.levels[0].priceHigh > result.levels[0].priceLow);

  // The seeded +25 jump (candle index 9) should produce at least one FVG.
  const fvgs = result.patterns.filter((p) => p.type === 'fvg_bullish' || p.type === 'fvg_bearish');
  assert.ok(fvgs.length >= 1, 'expected at least one FVG from the seeded price jump');

  assert.ok(Array.isArray(result.patterns));
});

test('analyzeChartImage reports calibration_failed when no readable axis exists', () => {
  const rgba = paintRgba(100, 100, () => [8, 10, 14, 255]);
  const image = {
    width: 100,
    height: 100,
    getPixel(x, y) {
      const offset = (y * 100 + x) * 4;
      return [rgba[offset], rgba[offset + 1], rgba[offset + 2], rgba[offset + 3]];
    },
  };
  const result = analyzeChartImage(image);
  assert.equal(result.status, 'calibration_failed');
  assert.deepEqual(result.candles, []);
});
