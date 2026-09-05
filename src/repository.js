import { newId } from './domain/id.js';
import { getTradingDateInfo } from './domain/trading-calendar.js';

export class DuplicateScreenshotError extends Error {
  constructor(contentHash) {
    super(`Screenshot mit Content-Hash ${contentHash} existiert bereits.`);
    this.name = 'DuplicateScreenshotError';
    this.contentHash = contentHash;
  }
}

export class LookAheadViolationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'LookAheadViolationError';
  }
}

function runInTransaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export class Repository {
  #db;
  #timeZone;

  constructor(db, { timeZone }) {
    this.#db = db;
    this.#timeZone = timeZone;
  }

  #ensureTradingDay(capturedAt) {
    const info = getTradingDateInfo(capturedAt, this.#timeZone);

    const existingDay = this.#db
      .prepare('SELECT id FROM trading_days WHERE trading_date = ?')
      .get(info.tradingDate);
    if (existingDay) return existingDay.id;

    let week = this.#db
      .prepare('SELECT id FROM trading_weeks WHERE iso_year = ? AND iso_week = ?')
      .get(info.isoYear, info.isoWeek);
    let weekId = week?.id;
    if (!weekId) {
      weekId = newId();
      this.#db
        .prepare('INSERT INTO trading_weeks (id, iso_year, iso_week, week_start) VALUES (?, ?, ?, ?)')
        .run(weekId, info.isoYear, info.isoWeek, info.weekStart);
    }

    const dayId = newId();
    this.#db
      .prepare(
        'INSERT INTO trading_days (id, trading_week_id, trading_date, weekday) VALUES (?, ?, ?, ?)'
      )
      .run(dayId, weekId, info.tradingDate, info.weekday);
    return dayId;
  }

  /**
   * Persist a decoded screenshot. `capturedAt` and `analysisCutoff` are ISO
   * instants; analysisCutoff must be <= capturedAt (enforced by DB CHECK too).
   * Throws DuplicateScreenshotError if contentHash already exists.
   */
  insertScreenshot({
    timeframe,
    instrument = 'ES',
    capturedAt,
    analysisCutoff,
    filePath,
    contentHash,
    mimeType,
    width,
    height,
    dimensionsAreFallback,
    byteSize,
    notes = null,
  }) {
    const existing = this.#db
      .prepare('SELECT id FROM screenshots WHERE content_hash = ?')
      .get(contentHash);
    if (existing) throw new DuplicateScreenshotError(contentHash);

    return runInTransaction(this.#db, () => {
      const tradingDayId = this.#ensureTradingDay(capturedAt);
      const id = newId();
      this.#db
        .prepare(
          `INSERT INTO screenshots
            (id, trading_day_id, timeframe, instrument, captured_at, analysis_cutoff,
             file_path, content_hash, mime_type, width, height, dimensions_are_fallback,
             byte_size, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          id,
          tradingDayId,
          timeframe,
          instrument,
          capturedAt,
          analysisCutoff,
          filePath,
          contentHash,
          mimeType,
          width,
          height,
          dimensionsAreFallback ? 1 : 0,
          byteSize,
          notes
        );
      return id;
    });
  }

  getScreenshotById(id) {
    return this.#db
      .prepare(
        `SELECT s.*, td.trading_date, td.weekday, tw.iso_year, tw.iso_week, tw.week_start
         FROM screenshots s
         JOIN trading_days td ON td.id = s.trading_day_id
         JOIN trading_weeks tw ON tw.id = td.trading_week_id
         WHERE s.id = ?`
      )
      .get(id);
  }

  /** Unrestricted listing for everyday browsing/upload workflows (not replay). */
  listScreenshots({ timeframe, tradingDate } = {}) {
    const clauses = [];
    const params = [];
    if (timeframe) {
      clauses.push('s.timeframe = ?');
      params.push(timeframe);
    }
    if (tradingDate) {
      clauses.push('td.trading_date = ?');
      params.push(tradingDate);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    return this.#db
      .prepare(
        `SELECT s.*, td.trading_date, td.weekday, tw.iso_year, tw.iso_week
         FROM screenshots s
         JOIN trading_days td ON td.id = s.trading_day_id
         JOIN trading_weeks tw ON tw.id = td.trading_week_id
         ${where}
         ORDER BY s.captured_at DESC`
      )
      .all(...params);
  }

  /**
   * Replay-safe listing: only screenshots whose analysis_cutoff is at or
   * before `asOf` are returned. asOf is mandatory — this is the only read
   * path allowed to answer "what was known as of point in time X".
   */
  replayScreenshots({ asOf, timeframe } = {}) {
    if (!asOf) {
      throw new LookAheadViolationError('replayScreenshots benötigt einen expliziten asOf-Wert.');
    }
    const clauses = ['s.analysis_cutoff <= ?'];
    const params = [asOf];
    if (timeframe) {
      clauses.push('s.timeframe = ?');
      params.push(timeframe);
    }
    return this.#db
      .prepare(
        `SELECT s.*, td.trading_date, td.weekday, tw.iso_year, tw.iso_week
         FROM screenshots s
         JOIN trading_days td ON td.id = s.trading_day_id
         JOIN trading_weeks tw ON tw.id = td.trading_week_id
         WHERE ${clauses.join(' AND ')}
         ORDER BY s.captured_at ASC`
      )
      .all(...params);
  }

  upsertMarketContext({ screenshotId, observedUntil, notes = null, features = null }) {
    const screenshot = this.getScreenshotById(screenshotId);
    if (!screenshot) throw new Error(`Screenshot ${screenshotId} nicht gefunden.`);
    if (observedUntil > screenshot.analysis_cutoff) {
      throw new LookAheadViolationError(
        `observed_until (${observedUntil}) darf analysis_cutoff (${screenshot.analysis_cutoff}) nicht überschreiten.`
      );
    }

    const featuresJson = features === null ? null : JSON.stringify(features);
    const existing = this.#db
      .prepare('SELECT id FROM market_contexts WHERE screenshot_id = ?')
      .get(screenshotId);

    if (existing) {
      this.#db
        .prepare(
          'UPDATE market_contexts SET observed_until = ?, notes = ?, features_json = ? WHERE id = ?'
        )
        .run(observedUntil, notes, featuresJson, existing.id);
      return existing.id;
    }

    const id = newId();
    this.#db
      .prepare(
        'INSERT INTO market_contexts (id, screenshot_id, observed_until, notes, features_json) VALUES (?, ?, ?, ?, ?)'
      )
      .run(id, screenshotId, observedUntil, notes, featuresJson);
    return id;
  }

  getMarketContext(screenshotId) {
    return this.#db
      .prepare('SELECT * FROM market_contexts WHERE screenshot_id = ?')
      .get(screenshotId);
  }

  addAnnotation({ screenshotId, shapeType, geometry, label = null, color = '#e11d48' }) {
    const screenshot = this.getScreenshotById(screenshotId);
    if (!screenshot) throw new Error(`Screenshot ${screenshotId} nicht gefunden.`);
    const id = newId();
    this.#db
      .prepare(
        'INSERT INTO annotations (id, screenshot_id, shape_type, geometry_json, label, color) VALUES (?, ?, ?, ?, ?, ?)'
      )
      .run(id, screenshotId, shapeType, JSON.stringify(geometry), label, color);
    return id;
  }

  listAnnotations(screenshotId) {
    return this.#db
      .prepare('SELECT * FROM annotations WHERE screenshot_id = ? ORDER BY created_at ASC')
      .all(screenshotId)
      .map((row) => ({ ...row, geometry: JSON.parse(row.geometry_json) }));
  }

  // --- Chart-vision engine (calibration/candles/lines/levels/patterns) ---
  // Re-running the pipeline on the same screenshot replaces its previous
  // output (delete-then-insert within one transaction) so results always
  // reflect the current engine version, not a stale mix of runs.

  saveChartAnalysis(screenshotId, { calibration, candles, lineTraces, levels, patterns }) {
    const screenshot = this.getScreenshotById(screenshotId);
    if (!screenshot) throw new Error(`Screenshot ${screenshotId} nicht gefunden.`);

    runInTransaction(this.#db, () => {
      this.#db.prepare('DELETE FROM chart_calibrations WHERE screenshot_id = ?').run(screenshotId);
      this.#db.prepare('DELETE FROM detected_candles WHERE screenshot_id = ?').run(screenshotId);
      this.#db.prepare('DELETE FROM detected_line_traces WHERE screenshot_id = ?').run(screenshotId);
      this.#db.prepare('DELETE FROM detected_levels WHERE screenshot_id = ?').run(screenshotId);
      this.#db.prepare('DELETE FROM detected_patterns WHERE screenshot_id = ?').run(screenshotId);

      if (calibration) {
        this.#db
          .prepare(
            `INSERT INTO chart_calibrations
              (id, screenshot_id, engine_version, plot_left, plot_top, plot_right, plot_bottom,
               price_slope, price_intercept, background_color_json, labels_json)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            newId(),
            screenshotId,
            calibration.engineVersion,
            calibration.plotArea.left,
            calibration.plotArea.top,
            calibration.plotArea.right,
            calibration.plotArea.bottom,
            calibration.scale.ok ? calibration.scale.slope : null,
            calibration.scale.ok ? calibration.scale.intercept : null,
            JSON.stringify(calibration.backgroundColor),
            JSON.stringify(calibration.labels)
          );
      }

      const insertCandle = this.#db.prepare(
        `INSERT INTO detected_candles
          (id, screenshot_id, candle_index, is_bullish, open, high, low, close, x_center, engine_version)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const candle of candles ?? []) {
        insertCandle.run(
          newId(),
          screenshotId,
          candle.index,
          candle.isBullish ? 1 : 0,
          candle.open,
          candle.high,
          candle.low,
          candle.close,
          candle.xCenter,
          candle.engineVersion
        );
      }

      const insertTrace = this.#db.prepare(
        `INSERT INTO detected_line_traces (id, screenshot_id, line_type, color_json, points_json, engine_version)
         VALUES (?, ?, ?, ?, ?, ?)`
      );
      for (const trace of lineTraces ?? []) {
        insertTrace.run(newId(), screenshotId, trace.lineType, JSON.stringify(trace.color), JSON.stringify(trace.points), trace.engineVersion);
      }

      const insertLevel = this.#db.prepare(
        `INSERT INTO detected_levels (id, screenshot_id, level_type, price_high, price_low, max_extent, engine_version)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      );
      for (const level of levels ?? []) {
        insertLevel.run(newId(), screenshotId, level.levelType, level.priceHigh, level.priceLow, level.maxExtent ?? null, level.engineVersion);
      }

      const insertPattern = this.#db.prepare(
        `INSERT INTO detected_patterns (id, screenshot_id, pattern_type, evidence_json, engine_version)
         VALUES (?, ?, ?, ?, ?)`
      );
      for (const pattern of patterns ?? []) {
        const { type, engineVersion, ...evidence } = pattern;
        insertPattern.run(newId(), screenshotId, type, JSON.stringify(evidence), engineVersion);
      }
    });
  }

  getChartAnalysis(screenshotId) {
    const calibrationRow = this.#db
      .prepare('SELECT * FROM chart_calibrations WHERE screenshot_id = ?')
      .get(screenshotId);
    const candles = this.#db
      .prepare('SELECT * FROM detected_candles WHERE screenshot_id = ? ORDER BY candle_index ASC')
      .all(screenshotId);
    const lineTraces = this.#db
      .prepare('SELECT * FROM detected_line_traces WHERE screenshot_id = ?')
      .all(screenshotId)
      .map((row) => ({ ...row, color: JSON.parse(row.color_json), points: JSON.parse(row.points_json) }));
    const levels = this.#db
      .prepare('SELECT * FROM detected_levels WHERE screenshot_id = ?')
      .all(screenshotId);
    const patterns = this.#db
      .prepare('SELECT * FROM detected_patterns WHERE screenshot_id = ? ORDER BY created_at ASC')
      .all(screenshotId)
      .map((row) => ({ ...row, evidence: JSON.parse(row.evidence_json) }));

    return {
      calibration: calibrationRow
        ? {
            ...calibrationRow,
            backgroundColor: JSON.parse(calibrationRow.background_color_json),
            labels: JSON.parse(calibrationRow.labels_json),
          }
        : null,
      candles,
      lineTraces,
      levels,
      patterns,
    };
  }

  /** Raw frequency count of each pattern type across all screenshots of a
   * timeframe — a plain COUNT(*), nothing derived or weighted. */
  getPatternFrequency({ timeframe } = {}) {
    const params = [];
    let where = '';
    if (timeframe) {
      where = 'WHERE s.timeframe = ?';
      params.push(timeframe);
    }
    return this.#db
      .prepare(
        `SELECT p.pattern_type AS patternType, COUNT(*) AS count
         FROM detected_patterns p
         JOIN screenshots s ON s.id = p.screenshot_id
         ${where}
         GROUP BY p.pattern_type
         ORDER BY count DESC`
      )
      .all(...params);
  }
}
