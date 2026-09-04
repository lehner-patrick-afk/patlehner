import test from 'node:test';
import assert from 'node:assert/strict';
import { getTradingDateInfo } from '../src/domain/trading-calendar.js';

test('ISO week 1 of 2021 starts on Monday 2021-01-04', () => {
  const info = getTradingDateInfo('2021-01-04T10:00:00Z', 'UTC');
  assert.equal(info.tradingDate, '2021-01-04');
  assert.equal(info.weekday, 1);
  assert.equal(info.isoYear, 2021);
  assert.equal(info.isoWeek, 1);
  assert.equal(info.weekStart, '2021-01-04');
});

test('2020-12-31 belongs to ISO week 53 of 2020', () => {
  const info = getTradingDateInfo('2020-12-31T23:00:00Z', 'UTC');
  assert.equal(info.tradingDate, '2020-12-31');
  assert.equal(info.weekday, 4);
  assert.equal(info.isoYear, 2020);
  assert.equal(info.isoWeek, 53);
});

test('a late-year date can roll into ISO week 1 of the following year', () => {
  const info = getTradingDateInfo('2018-12-31T12:00:00Z', 'UTC');
  assert.equal(info.tradingDate, '2018-12-31');
  assert.equal(info.isoYear, 2019);
  assert.equal(info.isoWeek, 1);
});

test('time zone shifts the resolved trading date across the UTC day boundary', () => {
  const berlin = getTradingDateInfo('2026-09-04T22:30:00Z', 'Europe/Berlin');
  const utc = getTradingDateInfo('2026-09-04T22:30:00Z', 'UTC');
  assert.equal(berlin.tradingDate, '2026-09-05');
  assert.equal(utc.tradingDate, '2026-09-04');
});

test('rejects an invalid timestamp', () => {
  assert.throws(() => getTradingDateInfo('not-a-date', 'UTC'));
});
