import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openDatabase } from '../src/db/connection.js';
import { Repository } from '../src/repository.js';
import { createApp } from '../src/app.js';
import { buildSampleChartRgba } from './helpers/sample-chart.js';
import { encodePng } from './helpers/png-fixture.js';

const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

async function withServer(t, fn) {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'es-app-test-'));
  const db = openDatabase(path.join(dataDir, 'research.sqlite'));
  const repository = new Repository(db, { timeZone: 'UTC' });
  const config = {
    dataDir,
    screenshotsDir: path.join(dataDir, 'screenshots'),
    maxUploadBytes: 5 * 1024 * 1024,
  };
  const server = createServer(createApp({ repository, config }));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    db.close();
    rmSync(dataDir, { recursive: true, force: true });
  });

  return fn(baseUrl);
}

test('POST /api/screenshots then GET list and detail round-trip', async (t) => {
  await withServer(t, async (baseUrl) => {
    const createRes = await fetch(`${baseUrl}/api/screenshots`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        timeframe: 'M15',
        capturedAt: '2026-09-03T14:00:00Z',
        imageDataUrl: `data:image/png;base64,${TINY_PNG_BASE64}`,
      }),
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.equal(created.timeframe, 'M15');
    assert.equal(created.width, 1);

    const listRes = await fetch(`${baseUrl}/api/screenshots?timeframe=M15`);
    const list = await listRes.json();
    assert.equal(list.screenshots.length, 1);

    const detailRes = await fetch(`${baseUrl}/api/screenshots/${created.id}`);
    const detail = await detailRes.json();
    assert.equal(detail.id, created.id);
    assert.deepEqual(detail.annotations, []);
    assert.equal(detail.marketContext, null);

    const imageRes = await fetch(`${baseUrl}/api/screenshots/${created.id}/image`);
    assert.equal(imageRes.status, 200);
    assert.equal(imageRes.headers.get('content-type'), 'image/png');

    const svgRes = await fetch(`${baseUrl}/api/screenshots/${created.id}/annotated.svg`);
    assert.equal(svgRes.status, 200);
    const svgText = await svgRes.text();
    assert.match(svgText, /<svg/);
  });
});

test('uploading identical image bytes twice returns 409', async (t) => {
  await withServer(t, async (baseUrl) => {
    const payload = {
      timeframe: 'H4',
      capturedAt: '2026-09-03T14:00:00Z',
      imageDataUrl: `data:image/png;base64,${TINY_PNG_BASE64}`,
    };
    const first = await fetch(`${baseUrl}/api/screenshots`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    assert.equal(first.status, 201);
    const second = await fetch(`${baseUrl}/api/screenshots`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    assert.equal(second.status, 409);
  });
});

test('analysisCutoff after capturedAt is rejected (look-ahead protection)', async (t) => {
  await withServer(t, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/screenshots`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        timeframe: 'H4',
        capturedAt: '2026-09-03T14:00:00Z',
        analysisCutoff: '2026-09-03T15:00:00Z',
        imageDataUrl: `data:image/png;base64,${TINY_PNG_BASE64}`,
      }),
    });
    assert.equal(res.status, 422);
  });
});

test('annotation and context endpoints validate and persist', async (t) => {
  await withServer(t, async (baseUrl) => {
    const createRes = await fetch(`${baseUrl}/api/screenshots`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        timeframe: 'H4',
        capturedAt: '2026-09-03T14:00:00Z',
        imageDataUrl: `data:image/png;base64,${TINY_PNG_BASE64}`,
      }),
    });
    const created = await createRes.json();

    const badGeometry = await fetch(`${baseUrl}/api/screenshots/${created.id}/annotations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ shapeType: 'rect', geometry: { x: 1.5, y: 0, w: 0.1, h: 0.1 } }),
    });
    assert.equal(badGeometry.status, 400);

    const goodAnnotation = await fetch(`${baseUrl}/api/screenshots/${created.id}/annotations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        shapeType: 'rect',
        geometry: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 },
        label: 'Zone',
      }),
    });
    assert.equal(goodAnnotation.status, 201);

    const contextRes = await fetch(`${baseUrl}/api/screenshots/${created.id}/context`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ observedUntil: '2026-09-03T13:00:00Z', notes: 'ok' }),
    });
    assert.equal(contextRes.status, 200);

    const badContextRes = await fetch(`${baseUrl}/api/screenshots/${created.id}/context`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ observedUntil: '2026-09-04T00:00:00Z' }),
    });
    assert.equal(badContextRes.status, 422);

    const detail = await (await fetch(`${baseUrl}/api/screenshots/${created.id}`)).json();
    assert.equal(detail.annotations.length, 1);
    assert.equal(detail.marketContext.notes, 'ok');
  });
});

test('GET /api/replay requires asOf and only returns available screenshots', async (t) => {
  await withServer(t, async (baseUrl) => {
    await fetch(`${baseUrl}/api/screenshots`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        timeframe: 'H4',
        capturedAt: '2026-09-03T10:00:00Z',
        imageDataUrl: `data:image/png;base64,${TINY_PNG_BASE64}`,
      }),
    });

    const missingAsOf = await fetch(`${baseUrl}/api/replay`);
    assert.equal(missingAsOf.status, 400);

    const tooEarly = await fetch(`${baseUrl}/api/replay?asOf=2026-09-03T05:00:00Z`);
    const tooEarlyBody = await tooEarly.json();
    assert.equal(tooEarlyBody.screenshots.length, 0);

    const afterCutoff = await fetch(`${baseUrl}/api/replay?asOf=2026-09-03T12:00:00Z`);
    const afterCutoffBody = await afterCutoff.json();
    assert.equal(afterCutoffBody.screenshots.length, 1);
  });
});

test('GET / serves the static UI shell', async (t) => {
  await withServer(t, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/`);
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /ES-Futures Research Tool/);
  });
});

test('uploading a real chart PNG runs the chart-vision pipeline and exposes it via the API', async (t) => {
  await withServer(t, async (baseUrl) => {
    const { width, height, rgba } = buildSampleChartRgba();
    const png = encodePng({ width, height, colorType: 6, rgba });
    const imageDataUrl = `data:image/png;base64,${png.toString('base64')}`;

    const createRes = await fetch(`${baseUrl}/api/screenshots`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ timeframe: 'H4', capturedAt: '2026-09-03T14:00:00Z', imageDataUrl }),
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.equal(created.analysisUrl, `/api/screenshots/${created.id}/analysis`);

    const analysisRes = await fetch(`${baseUrl}${created.analysisUrl}`);
    assert.equal(analysisRes.status, 200);
    const analysis = await analysisRes.json();

    assert.equal(analysis.calibration.priceSlope, -1);
    assert.equal(analysis.candles.length, 16);
    assert.equal(analysis.lineTraces.length, 1);
    assert.equal(analysis.lineTraces[0].lineType, 'vwap');
    assert.ok(analysis.levels.length >= 1);
    assert.ok(analysis.patterns.some((p) => p.type === 'fvg_bullish' || p.type === 'fvg_bearish'));

    const frequencyRes = await fetch(`${baseUrl}/api/patterns/frequency?timeframe=H4`);
    assert.equal(frequencyRes.status, 200);
    const { frequency } = await frequencyRes.json();
    assert.ok(frequency.length > 0);
    assert.ok(frequency.every((row) => row.count >= 1));
  });
});
