/**
 * Deterministic, formula-based pattern detection over an already-segmented
 * OHLC candle series. Nothing here is learned, scored, or guessed — every
 * result is a mechanical rule applied to real extracted prices, with the
 * exact candle indices and price levels kept as evidence. Never add a
 * "confidence" or "probability" field to these outputs; frequency counting
 * (how often a pattern type occurs) happens later, purely by counting real
 * detected instances.
 */

export const PATTERN_DETECTION_ENGINE_VERSION = 1;

/**
 * Three-candle Fair Value Gap: a bullish FVG is a gap between candle[i-1]'s
 * high and candle[i+1]'s low that the middle candle's range never fills;
 * bearish is the mirror image. Standard, provider-independent definition —
 * no parameters to tune.
 */
export function detectFvgPatterns(candles) {
  const patterns = [];
  for (let i = 1; i < candles.length - 1; i += 1) {
    const prev = candles[i - 1];
    const next = candles[i + 1];
    if (prev.high < next.low) {
      patterns.push({
        type: 'fvg_bullish',
        candleIndexStart: i - 1,
        candleIndexEnd: i + 1,
        priceHigh: next.low,
        priceLow: prev.high,
      });
    } else if (prev.low > next.high) {
      patterns.push({
        type: 'fvg_bearish',
        candleIndexStart: i - 1,
        candleIndexEnd: i + 1,
        priceHigh: prev.low,
        priceLow: next.high,
      });
    }
  }
  return patterns;
}

/**
 * A mechanical "reaction": a candle's wick range touches a reference level
 * (VWAP at that candle's position, or a fixed zone price), the candle
 * closes on one side of it, and price keeps moving that same way for at
 * least `moveThreshold` within `lookahead` candles. `levelPriceAt(index)`
 * returns the level's price at that candle index (or null/undefined if
 * unknown there — e.g. a VWAP trace with a gap).
 */
export function detectLevelReactions(candles, levelPriceAt, { lookahead = 3, moveThreshold } = {}) {
  if (!Number.isFinite(moveThreshold) || moveThreshold <= 0) {
    throw new Error('moveThreshold muss eine positive Zahl sein.');
  }
  const reactions = [];
  for (let i = 0; i < candles.length; i += 1) {
    const level = levelPriceAt(i);
    if (level === null || level === undefined) continue;
    const candle = candles[i];
    if (level < candle.low || level > candle.high) continue;

    const confirmIndex = Math.min(i + lookahead, candles.length - 1);
    if (confirmIndex === i) continue;

    const direction = candle.close >= level ? 'up' : 'down';
    const confirmClose = candles[confirmIndex].close;
    const movedAwayBy = direction === 'up' ? confirmClose - level : level - confirmClose;

    if (movedAwayBy >= moveThreshold) {
      reactions.push({
        type: 'level_reaction',
        candleIndex: i,
        confirmIndex,
        direction,
        level,
        movedAwayBy,
      });
    }
  }
  return reactions;
}

/** Average true range-ish measure (mean high-low) used only as a sizing
 * knob for moveThreshold — a config input, not a stored/derived "score". */
export function averageCandleRange(candles) {
  if (candles.length === 0) return 0;
  const total = candles.reduce((sum, c) => sum + (c.high - c.low), 0);
  return total / candles.length;
}
