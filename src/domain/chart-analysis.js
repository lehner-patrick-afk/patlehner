import { calibrateChart } from './chart-calibration.js';
import { segmentCandles, detectCandleColors, CANDLE_SEGMENTATION_ENGINE_VERSION } from './candle-segmentation.js';
import {
  detectLineColor,
  traceLine,
  detectOverlayColor,
  measureRowExtents,
  findVolumeZones,
  LEVEL_DETECTION_ENGINE_VERSION,
} from './level-detection.js';
import { detectFvgPatterns, detectLevelReactions, averageCandleRange, PATTERN_DETECTION_ENGINE_VERSION } from './pattern-detection.js';

const MOVE_THRESHOLD_MULTIPLIER = 1.5;

function nearestVwapPriceAt(vwapPoints, candles) {
  return (index) => {
    const candle = candles[index];
    if (!candle) return null;
    let nearest = null;
    let bestDistance = Infinity;
    for (const point of vwapPoints) {
      if (point.price === null) continue;
      const distance = Math.abs(point.x - candle.xCenter);
      if (distance < bestDistance) {
        bestDistance = distance;
        nearest = point;
      }
    }
    return nearest ? nearest.price : null;
  };
}

/**
 * Run the full automatic chart-vision pipeline on one decoded screenshot:
 * calibrate the price axis, segment candles, trace the chart tool's own
 * VWAP/MA line, read its volume-profile shading, then apply the
 * deterministic pattern rules on top. Every step can fail independently
 * (e.g. no readable axis labels) — `status` says how far it got, and later
 * steps are simply skipped rather than guessed at.
 */
export function analyzeChartImage(image) {
  const calibration = calibrateChart(image);
  const empty = { calibration, candles: [], lineTraces: [], levels: [], patterns: [] };

  if (!calibration.scale.ok) {
    return { ...empty, status: 'calibration_failed', statusDetail: calibration.scale.reason };
  }
  const { priceForY } = calibration.scale;
  const { plotArea, backgroundColor } = calibration;

  const candleColors = detectCandleColors(image, plotArea, backgroundColor);
  if (!candleColors.ok) {
    return { ...empty, status: 'candle_colors_not_found', statusDetail: candleColors.reason };
  }

  const candles = segmentCandles(image, plotArea, priceForY, {
    bullishColor: candleColors.bullishColor,
    bearishColor: candleColors.bearishColor,
  }).map((candle) => ({ ...candle, engineVersion: CANDLE_SEGMENTATION_ENGINE_VERSION }));

  const excludeCandleColors = [candleColors.bullishColor, candleColors.bearishColor];
  const lineTraces = [];
  let vwapPoints = null;
  const lineColor = detectLineColor(image, plotArea, backgroundColor, { excludeColors: excludeCandleColors });
  if (lineColor.ok) {
    vwapPoints = traceLine(image, plotArea, priceForY, lineColor.color);
    lineTraces.push({ lineType: 'vwap', color: lineColor.color, points: vwapPoints, engineVersion: LEVEL_DETECTION_ENGINE_VERSION });
  }

  const excludeForOverlay = lineColor.ok ? [...excludeCandleColors, lineColor.color] : excludeCandleColors;
  const levels = [];
  const overlay = detectOverlayColor(image, plotArea, backgroundColor, { excludeColors: excludeForOverlay });
  if (overlay.ok) {
    const rowExtents = measureRowExtents(image, plotArea, priceForY, overlay.color);
    for (const zone of findVolumeZones(rowExtents, priceForY)) {
      levels.push({ levelType: 'volume_zone', ...zone, engineVersion: LEVEL_DETECTION_ENGINE_VERSION });
    }
  }

  const patterns = [];
  for (const fvg of detectFvgPatterns(candles)) {
    patterns.push({ ...fvg, engineVersion: PATTERN_DETECTION_ENGINE_VERSION });
  }

  const moveThreshold = averageCandleRange(candles) * MOVE_THRESHOLD_MULTIPLIER || 1;

  if (vwapPoints && candles.length > 0) {
    const vwapAt = nearestVwapPriceAt(vwapPoints, candles);
    for (const reaction of detectLevelReactions(candles, vwapAt, { moveThreshold })) {
      patterns.push({ ...reaction, type: 'level_reaction_vwap', engineVersion: PATTERN_DETECTION_ENGINE_VERSION });
    }
  }

  for (const zone of levels) {
    const zoneMid = (zone.priceHigh + zone.priceLow) / 2;
    for (const reaction of detectLevelReactions(candles, () => zoneMid, { moveThreshold })) {
      patterns.push({
        ...reaction,
        type: 'level_reaction_volume_zone',
        zonePriceHigh: zone.priceHigh,
        zonePriceLow: zone.priceLow,
        engineVersion: PATTERN_DETECTION_ENGINE_VERSION,
      });
    }
  }

  return { calibration, candles, lineTraces, levels, patterns, status: 'ok' };
}
