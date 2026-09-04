import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from '../src/db/schema.js';
import {
  Repository,
  DuplicateScreenshotError,
  LookAheadViolationError,
} from '../src/repository.js';

function makeRepository() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  migrate(db);
  return new Repository(db, { timeZone: 'UTC' });
}

function baseScreenshot(overrides = {}) {
  return {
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
  };
}

test('insertScreenshot creates trading week/day and links the screenshot', () => {
  const repository = makeRepository();
  const id = repository.insertScreenshot(baseScreenshot());
  const row = repository.getScreenshotById(id);
  assert.equal(row.timeframe, 'H4');
  assert.equal(row.trading_date, '2026-09-03');
  assert.equal(row.iso_year, 2026);
  assert.equal(row.iso_week, 36);
});

test('a second screenshot on the same trading day reuses the trading_day row', () => {
  const repository = makeRepository();
  repository.insertScreenshot(baseScreenshot({ contentHash: 'a'.repeat(64) }));
  repository.insertScreenshot(
    baseScreenshot({ contentHash: 'b'.repeat(64), capturedAt: '2026-09-03T15:00:00.000Z', analysisCutoff: '2026-09-03T15:00:00.000Z' })
  );
  const rows = repository.listScreenshots({ tradingDate: '2026-09-03' });
  assert.equal(rows.length, 2);
});

test('duplicate content hash is rejected', () => {
  const repository = makeRepository();
  repository.insertScreenshot(baseScreenshot({ contentHash: 'c'.repeat(64) }));
  assert.throws(
    () => repository.insertScreenshot(baseScreenshot({ contentHash: 'c'.repeat(64) })),
    DuplicateScreenshotError
  );
});

test('replayScreenshots requires an explicit asOf', () => {
  const repository = makeRepository();
  assert.throws(() => repository.replayScreenshots({}), LookAheadViolationError);
});

test('replayScreenshots only returns screenshots with analysis_cutoff <= asOf', () => {
  const repository = makeRepository();
  repository.insertScreenshot(
    baseScreenshot({
      contentHash: 'd'.repeat(64),
      capturedAt: '2026-09-03T10:00:00.000Z',
      analysisCutoff: '2026-09-03T10:00:00.000Z',
    })
  );
  repository.insertScreenshot(
    baseScreenshot({
      contentHash: 'e'.repeat(64),
      capturedAt: '2026-09-03T20:00:00.000Z',
      analysisCutoff: '2026-09-03T20:00:00.000Z',
    })
  );

  const early = repository.replayScreenshots({ asOf: '2026-09-03T15:00:00.000Z' });
  assert.equal(early.length, 1);
  assert.equal(early[0].content_hash, 'd'.repeat(64));

  const late = repository.replayScreenshots({ asOf: '2026-09-03T23:00:00.000Z' });
  assert.equal(late.length, 2);
});

test('upsertMarketContext rejects observed_until beyond analysis_cutoff', () => {
  const repository = makeRepository();
  const id = repository.insertScreenshot(
    baseScreenshot({ contentHash: 'f'.repeat(64), analysisCutoff: '2026-09-03T14:00:00.000Z' })
  );
  assert.throws(
    () =>
      repository.upsertMarketContext({
        screenshotId: id,
        observedUntil: '2026-09-03T15:00:00.000Z',
      }),
    LookAheadViolationError
  );
});

test('upsertMarketContext accepts and updates a valid context', () => {
  const repository = makeRepository();
  const id = repository.insertScreenshot(baseScreenshot({ contentHash: 'g'.repeat(64) }));
  repository.upsertMarketContext({
    screenshotId: id,
    observedUntil: '2026-09-03T13:00:00.000Z',
    notes: 'first',
  });
  repository.upsertMarketContext({
    screenshotId: id,
    observedUntil: '2026-09-03T13:30:00.000Z',
    notes: 'updated',
  });
  const context = repository.getMarketContext(id);
  assert.equal(context.notes, 'updated');
  assert.equal(context.observed_until, '2026-09-03T13:30:00.000Z');
});

test('annotations are stored and retrievable with parsed geometry', () => {
  const repository = makeRepository();
  const id = repository.insertScreenshot(baseScreenshot({ contentHash: 'h'.repeat(64) }));
  repository.addAnnotation({
    screenshotId: id,
    shapeType: 'rect',
    geometry: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 },
    label: 'Zone',
  });
  const annotations = repository.listAnnotations(id);
  assert.equal(annotations.length, 1);
  assert.deepEqual(annotations[0].geometry, { x: 0.1, y: 0.1, w: 0.2, h: 0.2 });
});
