import test from 'node:test';
import assert from 'node:assert/strict';
import { detectFvgPatterns, detectLevelReactions, averageCandleRange } from '../src/domain/pattern-detection.js';

function candle({ open, high, low, close }) {
  return { open, high, low, close };
}

test('detects a bullish FVG when candle[i-1].high < candle[i+1].low', () => {
  const candles = [
    candle({ open: 90, close: 95, high: 100, low: 88 }),
    candle({ open: 95, close: 118, high: 120, low: 94 }),
    candle({ open: 118, close: 125, high: 130, low: 105 }),
  ];
  const patterns = detectFvgPatterns(candles);
  assert.equal(patterns.length, 1);
  assert.equal(patterns[0].type, 'fvg_bullish');
  assert.equal(patterns[0].candleIndexStart, 0);
  assert.equal(patterns[0].candleIndexEnd, 2);
  assert.equal(patterns[0].priceLow, 100);
  assert.equal(patterns[0].priceHigh, 105);
});

test('detects a bearish FVG when candle[i-1].low > candle[i+1].high', () => {
  const candles = [
    candle({ open: 100, close: 95, high: 102, low: 95 }),
    candle({ open: 95, close: 75, high: 96, low: 74 }),
    candle({ open: 75, close: 70, high: 80, low: 68 }),
  ];
  const patterns = detectFvgPatterns(candles);
  assert.equal(patterns.length, 1);
  assert.equal(patterns[0].type, 'fvg_bearish');
  assert.equal(patterns[0].priceHigh, 95);
  assert.equal(patterns[0].priceLow, 80);
});

test('no FVG when candle ranges overlap', () => {
  const candles = [
    candle({ open: 90, close: 95, high: 100, low: 88 }),
    candle({ open: 95, close: 98, high: 99, low: 90 }),
    candle({ open: 98, close: 100, high: 101, low: 95 }),
  ];
  assert.deepEqual(detectFvgPatterns(candles), []);
});

test('detects a confirmed reaction: wick touches level, closes above, price keeps rising', () => {
  const candles = [
    candle({ open: 105, close: 108, high: 110, low: 104 }),
    candle({ open: 103, close: 105, high: 106, low: 98 }), // touches 100? no, low=98<100<high=106 -> touch, close 105>=100 -> up
    candle({ open: 105, close: 109, high: 111, low: 104 }),
    candle({ open: 109, close: 115, high: 116, low: 108 }), // confirmIndex, close=115
  ];
  const level = () => 100;
  const reactions = detectLevelReactions(candles, level, { lookahead: 2, moveThreshold: 10 });
  assert.equal(reactions.length, 1);
  assert.equal(reactions[0].candleIndex, 1);
  assert.equal(reactions[0].direction, 'up');
  assert.equal(reactions[0].confirmIndex, 3);
  assert.equal(reactions[0].movedAwayBy, 15); // 115 - 100
});

test('does not report a reaction when price fails to move away enough', () => {
  const candles = [
    candle({ open: 103, close: 105, high: 106, low: 98 }),
    candle({ open: 105, close: 103, high: 107, low: 101 }),
    candle({ open: 103, close: 104, high: 108, low: 100 }),
  ];
  const level = () => 100;
  const reactions = detectLevelReactions(candles, level, { lookahead: 2, moveThreshold: 10 });
  assert.deepEqual(reactions, []);
});

test('supports a per-candle level (e.g. a traced VWAP) rather than a constant', () => {
  const candles = [
    candle({ open: 101, close: 102, high: 103, low: 101 }),
    candle({ open: 102, close: 106, high: 108, low: 101 }),
    candle({ open: 106, close: 112, high: 114, low: 105 }),
  ];
  const vwapAt = [100, 104, null];
  const reactions = detectLevelReactions(candles, (i) => vwapAt[i], { lookahead: 1, moveThreshold: 3 });
  assert.equal(reactions.length, 1);
  assert.equal(reactions[0].candleIndex, 1);
  assert.equal(reactions[0].level, 104);
});

test('averageCandleRange computes the mean high-low width', () => {
  const candles = [candle({ open: 0, close: 0, high: 10, low: 0 }), candle({ open: 0, close: 0, high: 20, low: 10 })];
  assert.equal(averageCandleRange(candles), 10);
  assert.equal(averageCandleRange([]), 0);
});

test('rejects a non-positive moveThreshold', () => {
  assert.throws(() => detectLevelReactions([], () => 1, { moveThreshold: 0 }));
});
