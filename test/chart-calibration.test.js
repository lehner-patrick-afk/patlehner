import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calibrateChart,
  detectHorizontalGridlineRows,
  clusterRows,
  findAxisColumnLeft,
} from '../src/domain/chart-calibration.js';
import { paintRgba, drawText } from './helpers/png-fixture.js';

const WIDTH = 200;
const HEIGHT = 300;
const BACKGROUND = [10, 12, 16, 255];
const GRIDLINE_COLOR = [60, 65, 75, 255];
const CANDLE_COLOR = [255, 255, 255, 255];
const LABEL_X = 165;

// price(y) = 116 - 0.4*y  =>  y=40 -> 100, y=240 -> 20
const GRIDLINES = [
  { y: 40, price: '100' },
  { y: 90, price: '80' },
  { y: 140, price: '60' },
  { y: 190, price: '40' },
  { y: 240, price: '20' },
];

function buildSyntheticChart() {
  const rgba = paintRgba(WIDTH, HEIGHT, () => BACKGROUND);

  for (const { y } of GRIDLINES) {
    for (let x = 0; x < WIDTH; x += 1) {
      const offset = (y * WIDTH + x) * 4;
      rgba[offset] = GRIDLINE_COLOR[0];
      rgba[offset + 1] = GRIDLINE_COLOR[1];
      rgba[offset + 2] = GRIDLINE_COLOR[2];
      rgba[offset + 3] = 255;
    }
  }

  for (const { y, price } of GRIDLINES) {
    drawText(rgba, WIDTH, LABEL_X, y - 3, price, { scale: 1, color: [255, 255, 255, 255] });
  }

  // A narrow "candle" well inside the plot area, far from the axis scan
  // range — must not be mistaken for a gridline or axis text.
  for (let y = 100; y < 200; y += 1) {
    const offset = (y * WIDTH + 100) * 4;
    rgba[offset] = CANDLE_COLOR[0];
    rgba[offset + 1] = CANDLE_COLOR[1];
    rgba[offset + 2] = CANDLE_COLOR[2];
    rgba[offset + 3] = 255;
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

test('detects the five synthetic gridline rows and ignores the candle column', () => {
  const image = buildSyntheticChart();
  const rows = detectHorizontalGridlineRows(image, { backgroundColor: [10, 12, 16] });
  const clustered = clusterRows(rows);
  assert.deepEqual(clustered, [40, 90, 140, 190, 240]);
});

test('finds the axis column boundary near where the labels were drawn', () => {
  const image = buildSyntheticChart();
  const gridlineYs = [40, 90, 140, 190, 240];
  const axisLeft = findAxisColumnLeft(image, gridlineYs, { backgroundColor: [10, 12, 16] });
  assert.ok(axisLeft <= LABEL_X && axisLeft >= LABEL_X - 5, `axisLeft=${axisLeft} should be close to ${LABEL_X}`);
});

test('calibrateChart recovers the correct linear price scale end to end', () => {
  const image = buildSyntheticChart();
  const result = calibrateChart(image);

  assert.equal(result.gridlineYs.length, 5);
  assert.equal(result.labels.length, 5);
  for (const label of result.labels) {
    assert.equal(label.confidence, 1, `label at y=${label.y} should OCR with full confidence, got text=${label.text}`);
  }

  assert.equal(result.scale.ok, true);
  assert.ok(Math.abs(result.scale.slope - -0.4) < 0.01, `slope=${result.scale.slope}`);
  assert.ok(Math.abs(result.scale.intercept - 116) < 1, `intercept=${result.scale.intercept}`);

  // Round-trip a known point through the fitted transform.
  assert.ok(Math.abs(result.scale.priceForY(140) - 60) < 1);
  assert.ok(Math.abs(result.scale.yForPrice(60) - 140) < 3);

  // The candle at x=100 must be excluded from the plot area's axis side.
  assert.ok(result.plotArea.right > 100);
  assert.ok(result.plotArea.right <= LABEL_X + 1);
});

test('fitPriceScale reports ok:false when fewer than 2 confident labels exist', () => {
  const image = buildSyntheticChart();
  const result = calibrateChart(image, { confidenceThreshold: 2 }); // impossible threshold
  assert.equal(result.scale.ok, false);
});
