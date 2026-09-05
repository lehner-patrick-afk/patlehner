import { createReadStream, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeImageDataUrl, ImageValidationError } from './domain/image.js';
import { decodePng } from './domain/png.js';
import { analyzeChartImage } from './domain/chart-analysis.js';
import { buildAnnotatedSvg } from './annotation-svg.js';
import { DuplicateScreenshotError, LookAheadViolationError } from './repository.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, '..', 'public');

const TIMEFRAMES = new Set(['H4', 'M15', 'M1']);
const SHAPE_TYPES = new Set(['rect', 'line', 'point', 'text']);

const STATIC_CONTENT_TYPES = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.ico', 'image/x-icon'],
]);

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function toIsoInstant(value, fieldName) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new HttpError(400, `${fieldName} fehlt.`);
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new HttpError(400, `${fieldName} ist kein gültiger Zeitstempel: ${value}`);
  }
  return date.toISOString();
}

function readJsonBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let received = 0;
    req.on('data', (chunk) => {
      received += chunk.length;
      if (received > maxBytes) {
        reject(new HttpError(413, 'Anfrage überschreitet MAX_UPLOAD_MB.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new HttpError(400, 'Ungültiges JSON.'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

function toScreenshotDto(row) {
  return {
    id: row.id,
    timeframe: row.timeframe,
    instrument: row.instrument,
    capturedAt: row.captured_at,
    analysisCutoff: row.analysis_cutoff,
    contentHash: row.content_hash,
    mimeType: row.mime_type,
    width: row.width,
    height: row.height,
    dimensionsAreFallback: Boolean(row.dimensions_are_fallback),
    byteSize: row.byte_size,
    notes: row.notes,
    createdAt: row.created_at,
    tradingDate: row.trading_date,
    weekday: row.weekday,
    isoYear: row.iso_year,
    isoWeek: row.iso_week,
    imageUrl: `/api/screenshots/${row.id}/image`,
    annotatedSvgUrl: `/api/screenshots/${row.id}/annotated.svg`,
    analysisUrl: `/api/screenshots/${row.id}/analysis`,
  };
}

function validateGeometry(shapeType, geometry) {
  if (!geometry || typeof geometry !== 'object') {
    throw new HttpError(400, 'geometry fehlt.');
  }
  const fields = {
    rect: ['x', 'y', 'w', 'h'],
    line: ['x1', 'y1', 'x2', 'y2'],
    point: ['x', 'y'],
    text: ['x', 'y'],
  }[shapeType];
  for (const field of fields) {
    const value = geometry[field];
    if (typeof value !== 'number' || Number.isNaN(value)) {
      throw new HttpError(400, `geometry.${field} muss eine Zahl sein.`);
    }
    if (value < 0 || value > 1) {
      throw new HttpError(400, `geometry.${field} muss zwischen 0 und 1 liegen (normalisierte Koordinate).`);
    }
  }
}

async function serveStatic(req, res, pathname) {
  const relativePath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const resolved = path.normalize(path.join(PUBLIC_DIR, relativePath));
  if (!resolved.startsWith(PUBLIC_DIR)) {
    res.writeHead(403).end('Forbidden');
    return;
  }
  try {
    const data = await readFile(resolved);
    const ext = path.extname(resolved);
    res.writeHead(200, {
      'Content-Type': STATIC_CONTENT_TYPES.get(ext) ?? 'application/octet-stream',
    });
    res.end(data);
  } catch {
    res.writeHead(404).end('Not found');
  }
}

export function createApp({ repository, config }) {
  return async function requestListener(req, res) {
    try {
      const url = new URL(req.url, `http://${req.headers.host ?? 'localhost'}`);
      const { pathname } = url;

      if (req.method === 'POST' && pathname === '/api/screenshots') {
        await handleCreateScreenshot(req, res);
        return;
      }
      if (req.method === 'GET' && pathname === '/api/screenshots') {
        handleListScreenshots(res, url);
        return;
      }
      if (req.method === 'GET' && pathname === '/api/replay') {
        handleReplay(res, url);
        return;
      }
      if (req.method === 'GET' && pathname === '/api/patterns/frequency') {
        handlePatternFrequency(res, url);
        return;
      }

      const screenshotMatch = pathname.match(/^\/api\/screenshots\/([^/]+)(\/.*)?$/);
      if (screenshotMatch) {
        const [, id, subPath] = screenshotMatch;
        if (req.method === 'GET' && (!subPath || subPath === '')) {
          handleGetScreenshot(res, id);
          return;
        }
        if (req.method === 'GET' && subPath === '/image') {
          await handleGetImage(res, id);
          return;
        }
        if (req.method === 'GET' && subPath === '/annotated.svg') {
          await handleGetAnnotatedSvg(res, id);
          return;
        }
        if (req.method === 'GET' && subPath === '/annotations') {
          handleListAnnotations(res, id);
          return;
        }
        if (req.method === 'POST' && subPath === '/annotations') {
          await handleAddAnnotation(req, res, id);
          return;
        }
        if (req.method === 'PUT' && subPath === '/context') {
          await handleUpsertContext(req, res, id);
          return;
        }
        if (req.method === 'GET' && subPath === '/analysis') {
          handleGetAnalysis(res, id);
          return;
        }
      }

      if (req.method === 'GET' && !pathname.startsWith('/api/')) {
        await serveStatic(req, res, pathname);
        return;
      }

      res.writeHead(404).end('Not found');
    } catch (error) {
      if (error instanceof HttpError) {
        sendJson(res, error.status, { error: error.message });
        return;
      }
      console.error(error);
      sendJson(res, 500, { error: 'Interner Fehler.' });
    }
  };

  async function handleCreateScreenshot(req, res) {
    const body = await readJsonBody(req, config.maxUploadBytes);
    if (!TIMEFRAMES.has(body.timeframe)) {
      throw new HttpError(400, `timeframe muss H4, M15 oder M1 sein.`);
    }
    const capturedAt = toIsoInstant(body.capturedAt, 'capturedAt');
    const analysisCutoff = body.analysisCutoff
      ? toIsoInstant(body.analysisCutoff, 'analysisCutoff')
      : capturedAt;
    if (analysisCutoff > capturedAt) {
      throw new HttpError(422, 'analysisCutoff darf capturedAt nicht überschreiten (Look-ahead-Schutz).');
    }

    let decoded;
    try {
      decoded = decodeImageDataUrl(body.imageDataUrl, { maxBytes: config.maxUploadBytes });
    } catch (error) {
      if (error instanceof ImageValidationError) throw new HttpError(400, error.message);
      throw error;
    }

    mkdirSync(config.screenshotsDir, { recursive: true });
    const filePath = path.join(config.screenshotsDir, `${decoded.contentHash}.${decoded.extension}`);
    if (!existsSync(filePath)) {
      writeFileSync(filePath, decoded.buffer);
    }

    let screenshotId;
    try {
      screenshotId = repository.insertScreenshot({
        timeframe: body.timeframe,
        instrument: typeof body.instrument === 'string' && body.instrument ? body.instrument : 'ES',
        capturedAt,
        analysisCutoff,
        filePath,
        contentHash: decoded.contentHash,
        mimeType: decoded.mime,
        width: decoded.width,
        height: decoded.height,
        dimensionsAreFallback: decoded.dimensionsAreFallback,
        byteSize: decoded.byteSize,
        notes: typeof body.notes === 'string' ? body.notes : null,
      });
    } catch (error) {
      if (error instanceof DuplicateScreenshotError) {
        throw new HttpError(409, error.message);
      }
      throw error;
    }

    // Best-effort: an image whose automatic chart-vision analysis fails
    // (unsupported format, unreadable axis, ...) still gets stored — the
    // core function is saving the screenshot, analysis is an enhancement
    // layered on top. Only PNG pixel decoding is implemented so far.
    if (decoded.mime === 'image/png') {
      try {
        const image = decodePng(decoded.buffer);
        const analysis = analyzeChartImage(image);
        repository.saveChartAnalysis(screenshotId, analysis);
      } catch (error) {
        console.error(`Chart-Analyse fehlgeschlagen für Screenshot ${screenshotId}:`, error);
      }
    }

    sendJson(res, 201, toScreenshotDto(repository.getScreenshotById(screenshotId)));
  }

  function handleListScreenshots(res, url) {
    const timeframe = url.searchParams.get('timeframe') || undefined;
    if (timeframe && !TIMEFRAMES.has(timeframe)) {
      throw new HttpError(400, 'timeframe muss H4, M15 oder M1 sein.');
    }
    const tradingDate = url.searchParams.get('tradingDate') || undefined;
    const rows = repository.listScreenshots({ timeframe, tradingDate });
    sendJson(res, 200, { screenshots: rows.map((row) => toScreenshotDto(row)) });
  }

  function handleReplay(res, url) {
    const asOf = url.searchParams.get('asOf');
    if (!asOf) {
      throw new HttpError(400, 'asOf ist erforderlich (ISO-Zeitstempel).');
    }
    const asOfIso = toIsoInstant(asOf, 'asOf');
    const timeframe = url.searchParams.get('timeframe') || undefined;
    if (timeframe && !TIMEFRAMES.has(timeframe)) {
      throw new HttpError(400, 'timeframe muss H4, M15 oder M1 sein.');
    }
    let rows;
    try {
      rows = repository.replayScreenshots({ asOf: asOfIso, timeframe });
    } catch (error) {
      if (error instanceof LookAheadViolationError) throw new HttpError(400, error.message);
      throw error;
    }
    sendJson(res, 200, { asOf: asOfIso, screenshots: rows.map((row) => toScreenshotDto(row)) });
  }

  function handleGetScreenshot(res, id) {
    const row = repository.getScreenshotById(id);
    if (!row) throw new HttpError(404, 'Screenshot nicht gefunden.');
    const annotations = repository.listAnnotations(id);
    const context = repository.getMarketContext(id);
    sendJson(res, 200, {
      ...toScreenshotDto(row),
      annotations: annotations.map((a) => ({
        id: a.id,
        shapeType: a.shape_type,
        geometry: a.geometry,
        label: a.label,
        color: a.color,
        createdAt: a.created_at,
      })),
      marketContext: context
        ? {
            observedUntil: context.observed_until,
            notes: context.notes,
            features: context.features_json ? JSON.parse(context.features_json) : null,
          }
        : null,
    });
  }

  async function handleGetImage(res, id) {
    const row = repository.getScreenshotById(id);
    if (!row) throw new HttpError(404, 'Screenshot nicht gefunden.');
    res.writeHead(200, { 'Content-Type': row.mime_type });
    createReadStream(row.file_path).pipe(res);
  }

  async function handleGetAnnotatedSvg(res, id) {
    const row = repository.getScreenshotById(id);
    if (!row) throw new HttpError(404, 'Screenshot nicht gefunden.');
    const imageBuffer = await readFile(row.file_path);
    const annotations = repository.listAnnotations(id).map((a) => ({
      shapeType: a.shape_type,
      geometry: a.geometry,
      label: a.label,
      color: a.color,
    }));
    const svg = buildAnnotatedSvg({
      width: row.width,
      height: row.height,
      imageBuffer,
      mimeType: row.mime_type,
      annotations,
    });
    res.writeHead(200, { 'Content-Type': 'image/svg+xml; charset=utf-8' });
    res.end(svg);
  }

  function handleListAnnotations(res, id) {
    const row = repository.getScreenshotById(id);
    if (!row) throw new HttpError(404, 'Screenshot nicht gefunden.');
    const annotations = repository.listAnnotations(id);
    sendJson(res, 200, {
      annotations: annotations.map((a) => ({
        id: a.id,
        shapeType: a.shape_type,
        geometry: a.geometry,
        label: a.label,
        color: a.color,
        createdAt: a.created_at,
      })),
    });
  }

  async function handleAddAnnotation(req, res, id) {
    const row = repository.getScreenshotById(id);
    if (!row) throw new HttpError(404, 'Screenshot nicht gefunden.');
    const body = await readJsonBody(req, config.maxUploadBytes);
    if (!SHAPE_TYPES.has(body.shapeType)) {
      throw new HttpError(400, 'shapeType muss rect, line, point oder text sein.');
    }
    validateGeometry(body.shapeType, body.geometry);
    const annotationId = repository.addAnnotation({
      screenshotId: id,
      shapeType: body.shapeType,
      geometry: body.geometry,
      label: typeof body.label === 'string' && body.label ? body.label : null,
      color: typeof body.color === 'string' && body.color ? body.color : '#e11d48',
    });
    sendJson(res, 201, { id: annotationId });
  }

  async function handleUpsertContext(req, res, id) {
    const row = repository.getScreenshotById(id);
    if (!row) throw new HttpError(404, 'Screenshot nicht gefunden.');
    const body = await readJsonBody(req, config.maxUploadBytes);
    const observedUntil = toIsoInstant(body.observedUntil, 'observedUntil');
    try {
      repository.upsertMarketContext({
        screenshotId: id,
        observedUntil,
        notes: typeof body.notes === 'string' ? body.notes : null,
        features: body.features ?? null,
      });
    } catch (error) {
      if (error instanceof LookAheadViolationError) throw new HttpError(422, error.message);
      throw error;
    }
    sendJson(res, 200, repository.getMarketContext(id));
  }

  function handleGetAnalysis(res, id) {
    const row = repository.getScreenshotById(id);
    if (!row) throw new HttpError(404, 'Screenshot nicht gefunden.');
    const analysis = repository.getChartAnalysis(id);

    sendJson(res, 200, {
      calibration: analysis.calibration
        ? {
            engineVersion: analysis.calibration.engine_version,
            plotArea: {
              left: analysis.calibration.plot_left,
              top: analysis.calibration.plot_top,
              right: analysis.calibration.plot_right,
              bottom: analysis.calibration.plot_bottom,
            },
            priceSlope: analysis.calibration.price_slope,
            priceIntercept: analysis.calibration.price_intercept,
            backgroundColor: analysis.calibration.backgroundColor,
            labels: analysis.calibration.labels,
          }
        : null,
      candles: analysis.candles.map((c) => ({
        index: c.candle_index,
        isBullish: Boolean(c.is_bullish),
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        xCenter: c.x_center,
      })),
      lineTraces: analysis.lineTraces.map((t) => ({ lineType: t.line_type, color: t.color, points: t.points })),
      levels: analysis.levels.map((l) => ({
        levelType: l.level_type,
        priceHigh: l.price_high,
        priceLow: l.price_low,
        maxExtent: l.max_extent,
      })),
      patterns: analysis.patterns.map((p) => ({
        type: p.pattern_type,
        engineVersion: p.engine_version,
        ...p.evidence,
      })),
    });
  }

  function handlePatternFrequency(res, url) {
    const timeframe = url.searchParams.get('timeframe') || undefined;
    if (timeframe && !TIMEFRAMES.has(timeframe)) {
      throw new HttpError(400, 'timeframe muss H4, M15 oder M1 sein.');
    }
    const frequency = repository.getPatternFrequency({ timeframe });
    sendJson(res, 200, { frequency });
  }
}
