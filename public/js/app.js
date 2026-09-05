import * as api from './api.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const TIMEFRAMES = ['H4', 'M15', 'M1'];

const state = {
  selectedId: null,
};

const el = {
  detailEmpty: document.getElementById('detail-empty'),
  detailContent: document.getElementById('detail-content'),
  detailMeta: document.getElementById('detail-meta'),
  detailStatus: document.getElementById('detail-status'),
  detailImage: document.getElementById('detail-image'),
  overlay: document.getElementById('detection-overlay'),
  evidenceList: document.getElementById('pattern-evidence-list'),
  replayAsOf: document.getElementById('replay-as-of'),
  replayTimeframe: document.getElementById('replay-timeframe'),
  replayRun: document.getElementById('replay-run'),
  replayList: document.getElementById('replay-list'),
};

function localInputToIso(value) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

function isoToLocalInput(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function setMessage(node, text, kind) {
  node.textContent = text;
  node.className = `form-message${kind ? ` ${kind}` : ''}`;
}

function formatMeta(screenshot) {
  return [
    `Timeframe: ${screenshot.timeframe}`,
    `Chartzeit: ${new Date(screenshot.capturedAt).toLocaleString('de-DE')}`,
    `Handelstag: ${screenshot.tradingDate} (ISO-Woche ${screenshot.isoYear}-W${screenshot.isoWeek})`,
    `${screenshot.width}×${screenshot.height}px${screenshot.dimensionsAreFallback ? ' (Fallback)' : ''}`,
  ].join(' · ');
}

// --- Per-timeframe columns: upload form + screenshot list + frequency ---

function columnEls(timeframe) {
  const column = document.querySelector(`.timeframe-column[data-timeframe="${timeframe}"]`);
  return {
    form: column.querySelector('.upload-form'),
    file: column.querySelector('.upload-file'),
    capturedAt: column.querySelector('.upload-captured-at'),
    message: column.querySelector('.upload-message'),
    list: column.querySelector('.screenshot-list'),
    frequencyList: column.querySelector('.pattern-frequency .frequency-list'),
  };
}

async function loadList(timeframe) {
  const { list } = columnEls(timeframe);
  const { screenshots } = await api.listScreenshots({ timeframe });
  list.innerHTML = '';
  for (const screenshot of screenshots) {
    const li = document.createElement('li');
    li.className = 'screenshot-item';
    if (screenshot.id === state.selectedId) li.classList.add('selected');
    li.innerHTML = `
      <img src="${screenshot.imageUrl}" alt="" />
      <div class="meta">
        ${new Date(screenshot.capturedAt).toLocaleString('de-DE')}<br />
        ${screenshot.tradingDate}
      </div>
    `;
    li.addEventListener('click', () => selectScreenshot(screenshot.id));
    list.appendChild(li);
  }
}

const PATTERN_LABELS = {
  fvg_bullish: 'FVG (bullisch)',
  fvg_bearish: 'FVG (bärisch)',
  level_reaction_vwap: 'Reaktion an VWAP',
  level_reaction_volume_zone: 'Reaktion an Volumenzone',
};

async function loadFrequency(timeframe) {
  const { frequencyList } = columnEls(timeframe);
  const { frequency } = await api.getPatternFrequency(timeframe);
  frequencyList.innerHTML = '';
  if (frequency.length === 0) {
    frequencyList.innerHTML = '<li class="hint">Noch keine Muster erkannt.</li>';
    return;
  }
  for (const row of frequency) {
    const li = document.createElement('li');
    const label = PATTERN_LABELS[row.patternType] ?? row.patternType;
    li.innerHTML = `<span>${label}</span><span class="count">${row.count}×</span>`;
    frequencyList.appendChild(li);
  }
}

async function refreshColumn(timeframe) {
  await Promise.all([loadList(timeframe), loadFrequency(timeframe)]);
}

async function handleUploadSubmit(timeframe, evt) {
  evt.preventDefault();
  const { file, capturedAt, message, form } = columnEls(timeframe);
  setMessage(message, '', '');
  try {
    if (!file.files[0]) throw new Error('Bitte eine Bilddatei wählen.');
    const capturedAtIso = localInputToIso(capturedAt.value);
    if (!capturedAtIso) throw new Error('Chartzeit ist erforderlich.');
    const imageDataUrl = await fileToDataUrl(file.files[0]);

    const screenshot = await api.createScreenshot({ timeframe, capturedAt: capturedAtIso, imageDataUrl });

    setMessage(message, 'Gespeichert, automatische Analyse gelaufen.', 'success');
    form.reset();
    capturedAt.value = isoToLocalInput(new Date());
    await refreshColumn(timeframe);
    await selectScreenshot(screenshot.id);
  } catch (error) {
    setMessage(message, error.message, 'error');
  }
}

// --- Detail view: selected screenshot + its automatic analysis overlay ---

function clearOverlay() {
  while (el.overlay.firstChild) el.overlay.removeChild(el.overlay.firstChild);
}

function svgEl(tag, attrs) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  return node;
}

function formatPrice(value) {
  return Number.isFinite(value) ? value.toFixed(2) : '–';
}

function formatEvidence(pattern) {
  switch (pattern.type) {
    case 'fvg_bullish':
    case 'fvg_bearish':
      return `${PATTERN_LABELS[pattern.type]}: Kerze ${pattern.candleIndexStart}→${pattern.candleIndexEnd}, Bereich ${formatPrice(pattern.priceLow)}–${formatPrice(pattern.priceHigh)}`;
    case 'level_reaction_vwap':
      return `${PATTERN_LABELS[pattern.type]}: Kerze ${pattern.candleIndex}, Richtung ${pattern.direction === 'up' ? 'aufwärts' : 'abwärts'}, Level ${formatPrice(pattern.level)}, Bewegung danach ${formatPrice(pattern.movedAwayBy)}`;
    case 'level_reaction_volume_zone':
      return `${PATTERN_LABELS[pattern.type]}: Kerze ${pattern.candleIndex}, Richtung ${pattern.direction === 'up' ? 'aufwärts' : 'abwärts'}, Zone ${formatPrice(pattern.zonePriceLow)}–${formatPrice(pattern.zonePriceHigh)}`;
    default:
      return `${pattern.type}: ${JSON.stringify(pattern)}`;
  }
}

function renderDetection(screenshot, analysis) {
  clearOverlay();
  el.evidenceList.innerHTML = '';

  const calibrationOk = analysis.calibration && Number.isFinite(analysis.calibration.priceSlope);
  if (!screenshot.mimeType || screenshot.mimeType !== 'image/png') {
    setMessage(el.detailStatus, 'Automatische Analyse ist bisher nur für PNG implementiert.', '');
    return;
  }
  if (!calibrationOk) {
    setMessage(el.detailStatus, 'Preisachse konnte nicht automatisch gelesen werden — keine Analyse möglich.', 'error');
    return;
  }
  if (analysis.candles.length === 0) {
    setMessage(el.detailStatus, 'Kerzen konnten nicht automatisch erkannt werden.', 'error');
    return;
  }
  setMessage(
    el.detailStatus,
    `${analysis.candles.length} Kerzen erkannt · ${analysis.patterns.length} Muster gefunden.`,
    'success'
  );

  const { width, height } = screenshot;
  const normX = (x) => x / width;
  const normY = (y) => y / height;
  const yForPrice = (price) => (price - analysis.calibration.priceIntercept) / analysis.calibration.priceSlope;
  const candleByIndex = new Map(analysis.candles.map((c) => [c.index, c]));

  for (const level of analysis.levels) {
    const yTop = normY(yForPrice(level.priceHigh));
    const yBottom = normY(yForPrice(level.priceLow));
    el.overlay.appendChild(
      svgEl('rect', {
        x: 0,
        y: yTop,
        width: 1,
        height: Math.max(yBottom - yTop, 0.002),
        fill: 'rgba(96, 165, 250, 0.18)',
        stroke: 'rgba(96, 165, 250, 0.6)',
        'stroke-width': '1',
        'vector-effect': 'non-scaling-stroke',
      })
    );
  }

  for (const trace of analysis.lineTraces) {
    const points = trace.points
      .filter((p) => p.y !== null)
      .map((p) => `${normX(p.x)},${normY(p.y)}`)
      .join(' ');
    if (points) {
      el.overlay.appendChild(
        svgEl('polyline', {
          points,
          fill: 'none',
          stroke: `rgb(${trace.color.join(',')})`,
          'stroke-width': '2',
          'vector-effect': 'non-scaling-stroke',
        })
      );
    }
  }

  for (const pattern of analysis.patterns) {
    if (pattern.type === 'fvg_bullish' || pattern.type === 'fvg_bearish') {
      const startCandle = candleByIndex.get(pattern.candleIndexStart);
      const endCandle = candleByIndex.get(pattern.candleIndexEnd);
      if (!startCandle || !endCandle) continue;
      const x1 = normX(startCandle.xCenter);
      const x2 = normX(endCandle.xCenter);
      const yTop = normY(yForPrice(pattern.priceHigh));
      const yBottom = normY(yForPrice(pattern.priceLow));
      const color = pattern.type === 'fvg_bullish' ? '74, 222, 128' : '248, 113, 113';
      el.overlay.appendChild(
        svgEl('rect', {
          x: Math.min(x1, x2),
          y: yTop,
          width: Math.max(Math.abs(x2 - x1), 0.004),
          height: Math.max(yBottom - yTop, 0.004),
          fill: `rgba(${color}, 0.22)`,
          stroke: `rgb(${color})`,
          'stroke-width': '1.5',
          'vector-effect': 'non-scaling-stroke',
        })
      );
    } else if (pattern.type === 'level_reaction_vwap' || pattern.type === 'level_reaction_volume_zone') {
      const candle = candleByIndex.get(pattern.candleIndex);
      if (!candle) continue;
      const color = pattern.direction === 'up' ? '74, 222, 128' : '248, 113, 113';
      el.overlay.appendChild(
        svgEl('circle', {
          cx: normX(candle.xCenter),
          cy: normY(yForPrice(pattern.level ?? (pattern.zonePriceHigh + pattern.zonePriceLow) / 2)),
          r: 0.008,
          fill: `rgb(${color})`,
        })
      );
    }
  }

  if (analysis.patterns.length === 0) {
    el.evidenceList.innerHTML = '<li class="hint">Keine Muster erkannt.</li>';
  } else {
    for (const pattern of analysis.patterns) {
      const li = document.createElement('li');
      li.textContent = formatEvidence(pattern);
      el.evidenceList.appendChild(li);
    }
  }
}

async function selectScreenshot(id) {
  state.selectedId = id;
  const [screenshot, analysis] = await Promise.all([api.getScreenshot(id), api.getAnalysis(id)]);
  el.detailEmpty.hidden = true;
  el.detailContent.hidden = false;
  el.detailMeta.textContent = formatMeta(screenshot);
  el.detailImage.src = screenshot.imageUrl;
  renderDetection(screenshot, analysis);
  await Promise.all(TIMEFRAMES.map((tf) => loadList(tf)));
}

// --- Replay ---

async function handleReplayRun() {
  const asOf = localInputToIso(el.replayAsOf.value);
  if (!asOf) {
    el.replayList.innerHTML = '<li class="hint">asOf wählen.</li>';
    return;
  }
  const timeframe = el.replayTimeframe.value || undefined;
  const { screenshots } = await api.replay({ asOf, timeframe });
  el.replayList.innerHTML = '';
  if (screenshots.length === 0) {
    el.replayList.innerHTML = '<li class="hint">Keine Screenshots bis zu diesem Zeitpunkt verfügbar.</li>';
    return;
  }
  for (const screenshot of screenshots) {
    const li = document.createElement('li');
    li.className = 'screenshot-item';
    li.innerHTML = `
      <img src="${screenshot.imageUrl}" alt="" />
      <div class="meta">
        ${screenshot.timeframe} · ${new Date(screenshot.capturedAt).toLocaleString('de-DE')}<br />
        Cutoff: ${new Date(screenshot.analysisCutoff).toLocaleString('de-DE')}
      </div>
    `;
    li.addEventListener('click', () => selectScreenshot(screenshot.id));
    el.replayList.appendChild(li);
  }
}

function init() {
  const now = new Date();
  for (const timeframe of TIMEFRAMES) {
    const { form, capturedAt } = columnEls(timeframe);
    capturedAt.value = isoToLocalInput(now);
    form.addEventListener('submit', (evt) => handleUploadSubmit(timeframe, evt));
  }
  el.replayAsOf.value = isoToLocalInput(now);
  el.replayRun.addEventListener('click', handleReplayRun);

  Promise.all(TIMEFRAMES.map((tf) => refreshColumn(tf)));
}

init();
