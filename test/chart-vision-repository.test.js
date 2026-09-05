import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from '../src/db/schema.js';
import { Repository } from '../src/repository.js';

function makeRepository() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  migrate(db);
  return new Repository(db, { timeZone: 'UTC' });
}

function insertScreenshot(repository, overrides = {}) {
  return repository.insertScreenshot({
    timeframe: 'H4',
    capturedAt: '2026-09-03T14:00:00.000Z',
    analysisCutoff: '2026-09-03T14:00:00.000Z',
    filePath: '/tmp/does-not-matter.png',
    contentHash: 'a'.repeat(64),
    mimeType: 'image/png',
    width: 100,
    height: 100,
    dimensionsAreFallback: false,
    byteSize: 1234,
    ...overrides,
  });
}

function sampleAnalysis() {
  return {
    calibration: {
      engineVersion: 1,
      backgroundColor: [10, 12, 16],
      plotArea: { left: 0, top: 0, right: 160, bottom: 200 },
      labels: [{ y: 40, text: '100', value: 100, confidence: 1 }],
      scale: { ok: true, slope: -0.4, intercept: 116 },
    },
    candles: [
      { index: 0, isBullish: true, xCenter: 10, open: 200, close: 240, high: 260, low: 180, engineVersion: 1 },
      { index: 1, isBullish: false, xCenter: 20, open: 230, close: 170, high: 250, low: 150, engineVersion: 1 },
    ],
    lineTraces: [
      { lineType: 'vwap', color: [255, 200, 0], points: [{ x: 0, y: 100, price: 220 }], engineVersion: 1 },
    ],
    levels: [{ levelType: 'volume_zone', priceHigh: 210, priceLow: 190, maxExtent: 70, engineVersion: 1 }],
    patterns: [
      { type: 'fvg_bullish', engineVersion: 1, candleIndexStart: 0, candleIndexEnd: 1, priceHigh: 240, priceLow: 230 },
    ],
  };
}

test('saveChartAnalysis persists calibration, candles, line traces, levels and patterns', () => {
  const repository = makeRepository();
  const screenshotId = insertScreenshot(repository);
  repository.saveChartAnalysis(screenshotId, sampleAnalysis());

  const result = repository.getChartAnalysis(screenshotId);

  assert.equal(result.calibration.engine_version, 1);
  assert.deepEqual(result.calibration.backgroundColor, [10, 12, 16]);
  assert.equal(result.calibration.price_slope, -0.4);

  assert.equal(result.candles.length, 2);
  assert.equal(result.candles[0].open, 200);
  assert.equal(result.candles[1].is_bullish, 0);

  assert.equal(result.lineTraces.length, 1);
  assert.deepEqual(result.lineTraces[0].color, [255, 200, 0]);
  assert.equal(result.lineTraces[0].points[0].price, 220);

  assert.equal(result.levels.length, 1);
  assert.equal(result.levels[0].max_extent, 70);

  assert.equal(result.patterns.length, 1);
  assert.equal(result.patterns[0].pattern_type, 'fvg_bullish');
  assert.equal(result.patterns[0].evidence.priceHigh, 240);
});

test('re-running saveChartAnalysis replaces previous output rather than accumulating', () => {
  const repository = makeRepository();
  const screenshotId = insertScreenshot(repository);
  repository.saveChartAnalysis(screenshotId, sampleAnalysis());
  repository.saveChartAnalysis(screenshotId, sampleAnalysis());

  const result = repository.getChartAnalysis(screenshotId);
  assert.equal(result.candles.length, 2);
  assert.equal(result.patterns.length, 1);
});

test('getPatternFrequency counts real detected instances per pattern type and timeframe', () => {
  const repository = makeRepository();
  const h4Id = insertScreenshot(repository, { contentHash: 'b'.repeat(64), timeframe: 'H4' });
  const m15Id = insertScreenshot(repository, { contentHash: 'c'.repeat(64), timeframe: 'M15' });

  repository.saveChartAnalysis(h4Id, sampleAnalysis());
  repository.saveChartAnalysis(m15Id, {
    ...sampleAnalysis(),
    patterns: [
      { type: 'fvg_bullish', engineVersion: 1, candleIndexStart: 0, candleIndexEnd: 1, priceHigh: 1, priceLow: 0 },
      { type: 'level_reaction', engineVersion: 1, candleIndex: 2, direction: 'up', level: 100, movedAwayBy: 12 },
    ],
  });

  const overall = repository.getPatternFrequency();
  const bullishOverall = overall.find((r) => r.patternType === 'fvg_bullish');
  assert.equal(bullishOverall.count, 2);

  const h4Only = repository.getPatternFrequency({ timeframe: 'H4' });
  assert.equal(h4Only.length, 1);
  assert.equal(h4Only[0].patternType, 'fvg_bullish');
  assert.equal(h4Only[0].count, 1);
});
