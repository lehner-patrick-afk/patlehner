import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectLineColor,
  traceLine,
  detectOverlayColor,
  measureRowExtents,
  findVolumeZones,
} from '../src/domain/level-detection.js';
import { paintRgba, setPixel } from './helpers/png-fixture.js';

const WIDTH = 150;
const HEIGHT = 200;
const BACKGROUND = [10, 12, 16];
const SHADE_COLOR = [40, 45, 55];
const LINE_COLOR = [255, 200, 0];
const PLOT_AREA = { left: 0, top: 0, right: WIDTH, bottom: HEIGHT };
const priceForY = (y) => 500 - 2 * y;

function buildImage() {
  const rgba = paintRgba(WIDTH, HEIGHT, () => [...BACKGROUND, 255]);

  // Volume-profile bump: rows 40..60 shaded from the left edge out to x=69;
  // every other row has no shading at all.
  for (let y = 40; y <= 60; y += 1) {
    for (let x = 0; x < 70; x += 1) {
      setPixel(rgba, WIDTH, x, y, [...SHADE_COLOR, 255]);
    }
  }

  // A thin diagonal reference line across every column, kept well below the
  // shading bump so the two don't overlap.
  for (let x = 0; x < WIDTH; x += 1) {
    const y = Math.round(100 + x * 0.3);
    if (y < HEIGHT) setPixel(rgba, WIDTH, x, y, [...LINE_COLOR, 255]);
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

test('detectLineColor finds the thin, near-full-width reference line', () => {
  const image = buildImage();
  const result = detectLineColor(image, PLOT_AREA, BACKGROUND);
  assert.equal(result.ok, true);
  assert.ok(result.coverage > 0.9, `expected near-full column coverage, got ${result.coverage}`);
  assert.deepEqual(result.color, LINE_COLOR);
});

test('traceLine follows the diagonal line and converts it to prices', () => {
  const image = buildImage();
  const points = traceLine(image, PLOT_AREA, priceForY, LINE_COLOR);
  const midpoint = points[75];
  const expectedY = Math.round(100 + 75 * 0.3);
  assert.ok(Math.abs(midpoint.y - expectedY) <= 1);
  assert.ok(Math.abs(midpoint.price - priceForY(expectedY)) <= 4);
});

test('detectOverlayColor finds the volume-profile shading, excluding the line', () => {
  const image = buildImage();
  const result = detectOverlayColor(image, PLOT_AREA, BACKGROUND, { excludeColors: [LINE_COLOR] });
  assert.equal(result.ok, true);
  assert.deepEqual(result.color, SHADE_COLOR);
});

test('findVolumeZones identifies the shaded band as a high-volume price zone', () => {
  const image = buildImage();
  const rowExtents = measureRowExtents(image, PLOT_AREA, priceForY, SHADE_COLOR);
  // Sanity: bump rows have extent ~70, everything else 0.
  assert.equal(rowExtents.find((r) => r.y === 50).extent, 70);
  assert.equal(rowExtents.find((r) => r.y === 10).extent, 0);

  const zones = findVolumeZones(rowExtents, priceForY);
  assert.equal(zones.length, 1);
  assert.equal(zones[0].maxExtent, 70);
  // priceHigh corresponds to the smaller y (higher price); band spans 40..60.
  assert.ok(Math.abs(zones[0].priceHigh - priceForY(40)) <= 4);
  assert.ok(Math.abs(zones[0].priceLow - priceForY(60)) <= 4);
});
