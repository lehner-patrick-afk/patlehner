// Initiales relationales Datenmodell. Siehe ARCHITECTURE.md, Abschnitt "Datenmodell".
// Nur trading_weeks, trading_days, screenshots, market_contexts und annotations
// werden in Phase 1 über das Repository beschrieben. Die übrigen Tabellen bilden
// die Zielstruktur ab, auf der spätere Engines aufsetzen (siehe TODO.md).

export const SCHEMA_VERSION = 1;

export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS schema_meta (
  version INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS trading_weeks (
  id TEXT PRIMARY KEY,
  iso_year INTEGER NOT NULL,
  iso_week INTEGER NOT NULL,
  week_start TEXT NOT NULL,
  UNIQUE (iso_year, iso_week)
);

CREATE TABLE IF NOT EXISTS trading_days (
  id TEXT PRIMARY KEY,
  trading_week_id TEXT NOT NULL REFERENCES trading_weeks(id),
  trading_date TEXT NOT NULL UNIQUE,
  weekday INTEGER NOT NULL CHECK (weekday BETWEEN 1 AND 7)
);

CREATE INDEX IF NOT EXISTS idx_trading_days_week ON trading_days(trading_week_id);

CREATE TABLE IF NOT EXISTS screenshots (
  id TEXT PRIMARY KEY,
  trading_day_id TEXT NOT NULL REFERENCES trading_days(id),
  timeframe TEXT NOT NULL CHECK (timeframe IN ('H4', 'M15', 'M1')),
  instrument TEXT NOT NULL DEFAULT 'ES',
  captured_at TEXT NOT NULL,
  analysis_cutoff TEXT NOT NULL,
  file_path TEXT NOT NULL,
  content_hash TEXT NOT NULL UNIQUE,
  mime_type TEXT NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  dimensions_are_fallback INTEGER NOT NULL DEFAULT 0,
  byte_size INTEGER NOT NULL,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (analysis_cutoff <= captured_at)
);

CREATE INDEX IF NOT EXISTS idx_screenshots_day_timeframe ON screenshots(trading_day_id, timeframe);
CREATE INDEX IF NOT EXISTS idx_screenshots_cutoff ON screenshots(timeframe, analysis_cutoff);

CREATE TABLE IF NOT EXISTS market_contexts (
  id TEXT PRIMARY KEY,
  screenshot_id TEXT NOT NULL UNIQUE REFERENCES screenshots(id),
  observed_until TEXT NOT NULL,
  notes TEXT,
  features_json TEXT,
  features_version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS annotations (
  id TEXT PRIMARY KEY,
  screenshot_id TEXT NOT NULL REFERENCES screenshots(id),
  shape_type TEXT NOT NULL CHECK (shape_type IN ('rect', 'line', 'point', 'text')),
  geometry_json TEXT NOT NULL,
  label TEXT,
  color TEXT NOT NULL DEFAULT '#e11d48',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_annotations_screenshot ON annotations(screenshot_id);

-- Zone Detection ist noch nicht implementiert (siehe TODO.md #2). Tabellen
-- liegen bereits vor, damit das Schema stabil bleibt, sobald sie befuellt werden.
CREATE TABLE IF NOT EXISTS zones (
  id TEXT PRIMARY KEY,
  timeframe TEXT NOT NULL CHECK (timeframe IN ('H4', 'M15', 'M1')),
  origin_screenshot_id TEXT REFERENCES screenshots(id),
  available_from TEXT NOT NULL,
  price_high REAL,
  price_low REAL,
  merged_into_zone_id TEXT REFERENCES zones(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_zones_timeframe_available ON zones(timeframe, available_from);

CREATE TABLE IF NOT EXISTS zone_tests (
  id TEXT PRIMARY KEY,
  zone_id TEXT NOT NULL REFERENCES zones(id),
  screenshot_id TEXT REFERENCES screenshots(id),
  tested_at TEXT NOT NULL,
  outcome TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS patterns (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  definition_json TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (name, version)
);

CREATE TABLE IF NOT EXISTS pattern_occurrences (
  id TEXT PRIMARY KEY,
  pattern_id TEXT NOT NULL REFERENCES patterns(id),
  screenshot_id TEXT NOT NULL REFERENCES screenshots(id),
  observed_until TEXT NOT NULL,
  outcome_start TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (pattern_id, screenshot_id, observed_until),
  CHECK (outcome_start > observed_until)
);

-- outcomes.measured_from >= pattern_occurrences.outcome_start kann als reiner
-- CHECK nicht ausgedrueckt werden (kein Subquery-CHECK in SQLite). Muss von der
-- schreibenden Repository-Methode in derselben Transaktion validiert werden.
CREATE TABLE IF NOT EXISTS outcomes (
  id TEXT PRIMARY KEY,
  pattern_occurrence_id TEXT NOT NULL UNIQUE REFERENCES pattern_occurrences(id),
  measured_from TEXT NOT NULL,
  result_json TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS scenarios (
  id TEXT PRIMARY KEY,
  zone_id TEXT REFERENCES zones(id),
  screenshot_id TEXT REFERENCES screenshots(id),
  available_from TEXT NOT NULL,
  description TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS targets (
  id TEXT PRIMARY KEY,
  scenario_id TEXT NOT NULL REFERENCES scenarios(id),
  price REAL NOT NULL,
  label TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS entry_candidates (
  id TEXT PRIMARY KEY,
  scenario_id TEXT NOT NULL REFERENCES scenarios(id),
  timeframe TEXT NOT NULL CHECK (timeframe IN ('H4', 'M15', 'M1')),
  price REAL,
  available_from TEXT NOT NULL,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS invalidations (
  id TEXT PRIMARY KEY,
  entry_candidate_id TEXT NOT NULL REFERENCES entry_candidates(id),
  price REAL,
  reason TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
`;

// Automatic chart-vision engine (calibration -> candles -> lines/levels ->
// patterns). Kept as its own set of "detected_*" tables, separate from the
// zones/patterns/pattern_occurrences tables above: those are reserved for
// the future manually-confirmed-zone workflow described in
// ARCHITECTURE.md, with its own outcome-tracking shape. Every table here
// carries engine_version per rule #2 (version each engine, store raw
// evidence) and holds only mechanically detected values — no scores.
export const CHART_VISION_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS chart_calibrations (
  id TEXT PRIMARY KEY,
  screenshot_id TEXT NOT NULL UNIQUE REFERENCES screenshots(id),
  engine_version INTEGER NOT NULL,
  plot_left INTEGER NOT NULL,
  plot_top INTEGER NOT NULL,
  plot_right INTEGER NOT NULL,
  plot_bottom INTEGER NOT NULL,
  price_slope REAL NOT NULL,
  price_intercept REAL NOT NULL,
  background_color_json TEXT NOT NULL,
  labels_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS detected_candles (
  id TEXT PRIMARY KEY,
  screenshot_id TEXT NOT NULL REFERENCES screenshots(id),
  candle_index INTEGER NOT NULL,
  is_bullish INTEGER NOT NULL,
  open REAL NOT NULL,
  high REAL NOT NULL,
  low REAL NOT NULL,
  close REAL NOT NULL,
  x_center REAL NOT NULL,
  engine_version INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (screenshot_id, candle_index)
);

CREATE INDEX IF NOT EXISTS idx_detected_candles_screenshot ON detected_candles(screenshot_id);

CREATE TABLE IF NOT EXISTS detected_line_traces (
  id TEXT PRIMARY KEY,
  screenshot_id TEXT NOT NULL REFERENCES screenshots(id),
  line_type TEXT NOT NULL,
  color_json TEXT NOT NULL,
  points_json TEXT NOT NULL,
  engine_version INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (screenshot_id, line_type)
);

CREATE TABLE IF NOT EXISTS detected_levels (
  id TEXT PRIMARY KEY,
  screenshot_id TEXT NOT NULL REFERENCES screenshots(id),
  level_type TEXT NOT NULL,
  price_high REAL NOT NULL,
  price_low REAL NOT NULL,
  max_extent REAL,
  engine_version INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_detected_levels_screenshot ON detected_levels(screenshot_id);

CREATE TABLE IF NOT EXISTS detected_patterns (
  id TEXT PRIMARY KEY,
  screenshot_id TEXT NOT NULL REFERENCES screenshots(id),
  pattern_type TEXT NOT NULL,
  evidence_json TEXT NOT NULL,
  engine_version INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_detected_patterns_screenshot ON detected_patterns(screenshot_id);
CREATE INDEX IF NOT EXISTS idx_detected_patterns_type ON detected_patterns(pattern_type);
`;

export function migrate(db) {
  db.exec(SCHEMA_SQL);
  db.exec(CHART_VISION_SCHEMA_SQL);
  const row = db.prepare('SELECT version FROM schema_meta LIMIT 1').get();
  if (!row) {
    db.prepare('INSERT INTO schema_meta (version) VALUES (?)').run(SCHEMA_VERSION);
  }
}
