import * as api from './api.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

const state = {
  timeframe: 'H4',
  selectedId: null,
  selectedScreenshot: null,
  drawMode: null,
  dragStart: null,
};

const el = {
  tabs: document.getElementById('timeframe-tabs'),
  listTimeframe: document.getElementById('list-timeframe'),
  list: document.getElementById('screenshot-list'),
  uploadForm: document.getElementById('upload-form'),
  uploadFile: document.getElementById('upload-file'),
  uploadCapturedAt: document.getElementById('upload-captured-at'),
  uploadCutoff: document.getElementById('upload-analysis-cutoff'),
  uploadNotes: document.getElementById('upload-notes'),
  uploadMessage: document.getElementById('upload-message'),
  detailEmpty: document.getElementById('detail-empty'),
  detailContent: document.getElementById('detail-content'),
  detailMeta: document.getElementById('detail-meta'),
  detailImage: document.getElementById('detail-image'),
  overlay: document.getElementById('annotation-overlay'),
  drawHint: document.getElementById('draw-hint'),
  annotationLabel: document.getElementById('annotation-label'),
  annotationColor: document.getElementById('annotation-color'),
  contextObservedUntil: document.getElementById('context-observed-until'),
  contextNotes: document.getElementById('context-notes'),
  contextSave: document.getElementById('context-save'),
  contextMessage: document.getElementById('context-message'),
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

function isoToLocalInput(iso) {
  if (!iso) return '';
  const date = new Date(iso);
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
    `Analyse-Cutoff: ${new Date(screenshot.analysisCutoff).toLocaleString('de-DE')}`,
    `Handelstag: ${screenshot.tradingDate} (ISO-Woche ${screenshot.isoYear}-W${screenshot.isoWeek})`,
    `${screenshot.width}×${screenshot.height}px${screenshot.dimensionsAreFallback ? ' (Fallback, siehe TODO.md)' : ''}`,
    screenshot.notes ? `Notizen: ${screenshot.notes}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

async function loadList() {
  el.listTimeframe.textContent = state.timeframe;
  const { screenshots } = await api.listScreenshots({ timeframe: state.timeframe });
  el.list.innerHTML = '';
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
    el.list.appendChild(li);
  }
}

async function selectScreenshot(id) {
  state.selectedId = id;
  const screenshot = await api.getScreenshot(id);
  state.selectedScreenshot = screenshot;
  el.detailEmpty.hidden = true;
  el.detailContent.hidden = false;
  el.detailMeta.textContent = formatMeta(screenshot);
  el.detailImage.src = screenshot.imageUrl;
  el.contextObservedUntil.value = screenshot.marketContext
    ? isoToLocalInput(screenshot.marketContext.observedUntil)
    : isoToLocalInput(screenshot.analysisCutoff);
  el.contextNotes.value = screenshot.marketContext?.notes ?? '';
  setMessage(el.contextMessage, '', '');
  renderAnnotations(screenshot.annotations);
  await loadList();
}

function clearOverlay() {
  while (el.overlay.firstChild) el.overlay.removeChild(el.overlay.firstChild);
}

function shapeElement({ shapeType, geometry, color, label }) {
  if (shapeType === 'rect') {
    const rect = document.createElementNS(SVG_NS, 'rect');
    rect.setAttribute('x', geometry.x);
    rect.setAttribute('y', geometry.y);
    rect.setAttribute('width', geometry.w);
    rect.setAttribute('height', geometry.h);
    rect.setAttribute('fill', 'none');
    rect.setAttribute('stroke', color);
    rect.setAttribute('stroke-width', '2');
    rect.setAttribute('vector-effect', 'non-scaling-stroke');
    return rect;
  }
  if (shapeType === 'line') {
    const line = document.createElementNS(SVG_NS, 'line');
    line.setAttribute('x1', geometry.x1);
    line.setAttribute('y1', geometry.y1);
    line.setAttribute('x2', geometry.x2);
    line.setAttribute('y2', geometry.y2);
    line.setAttribute('stroke', color);
    line.setAttribute('stroke-width', '2');
    line.setAttribute('vector-effect', 'non-scaling-stroke');
    return line;
  }
  if (shapeType === 'point') {
    const circle = document.createElementNS(SVG_NS, 'circle');
    circle.setAttribute('cx', geometry.x);
    circle.setAttribute('cy', geometry.y);
    circle.setAttribute('r', '0.006');
    circle.setAttribute('fill', color);
    return circle;
  }
  const text = document.createElementNS(SVG_NS, 'text');
  text.setAttribute('x', geometry.x);
  text.setAttribute('y', geometry.y);
  text.setAttribute('fill', color);
  text.setAttribute('font-size', '0.018');
  text.textContent = label ?? '';
  return text;
}

function renderAnnotations(annotations) {
  clearOverlay();
  for (const annotation of annotations) {
    el.overlay.appendChild(shapeElement(annotation));
    if (annotation.shapeType !== 'text' && annotation.label) {
      const label = document.createElementNS(SVG_NS, 'text');
      const anchor = annotation.geometry;
      label.setAttribute('x', anchor.x ?? anchor.x1);
      label.setAttribute('y', Math.max((anchor.y ?? anchor.y1) - 0.012, 0.02));
      label.setAttribute('fill', annotation.color);
      label.setAttribute('font-size', '0.016');
      label.textContent = annotation.label;
      el.overlay.appendChild(label);
    }
  }
}

function overlayPoint(evt) {
  const rect = el.overlay.getBoundingClientRect();
  const x = Math.min(Math.max((evt.clientX - rect.left) / rect.width, 0), 1);
  const y = Math.min(Math.max((evt.clientY - rect.top) / rect.height, 0), 1);
  return { x, y };
}

async function submitAnnotation(shapeType, geometry) {
  if (!state.selectedId) return;
  const label = el.annotationLabel.value.trim() || null;
  const color = el.annotationColor.value;
  if (shapeType === 'text' && !label) {
    setMessage(el.drawHint, 'Für Text-Annotationen ein Label eingeben.', 'error');
    return;
  }
  await api.addAnnotation(state.selectedId, { shapeType, geometry, label, color });
  const screenshot = await api.getScreenshot(state.selectedId);
  state.selectedScreenshot = screenshot;
  renderAnnotations(screenshot.annotations);
}

let previewEl = null;

function setDrawMode(mode) {
  state.drawMode = mode;
  for (const button of document.querySelectorAll('.draw-mode')) {
    button.classList.toggle('active', button.dataset.mode === mode);
  }
  el.drawHint.textContent = mode
    ? `Modus: ${mode}. Im Bild klicken${mode === 'rect' || mode === 'line' ? '/ziehen' : ''}.`
    : 'Modus wählen, dann im Bild zeichnen.';
}

function initOverlayInteraction() {
  el.overlay.addEventListener('pointerdown', (evt) => {
    if (!state.drawMode || !state.selectedId) return;
    const point = overlayPoint(evt);
    if (state.drawMode === 'point') {
      submitAnnotation('point', point);
      return;
    }
    if (state.drawMode === 'text') {
      submitAnnotation('text', point);
      return;
    }
    state.dragStart = point;
    previewEl = document.createElementNS(SVG_NS, state.drawMode === 'rect' ? 'rect' : 'line');
    previewEl.setAttribute('stroke', el.annotationColor.value);
    previewEl.setAttribute('stroke-width', '2');
    previewEl.setAttribute('stroke-dasharray', '0.01,0.008');
    previewEl.setAttribute('vector-effect', 'non-scaling-stroke');
    if (state.drawMode === 'rect') previewEl.setAttribute('fill', 'none');
    el.overlay.appendChild(previewEl);
  });

  el.overlay.addEventListener('pointermove', (evt) => {
    if (!state.dragStart || !previewEl) return;
    const point = overlayPoint(evt);
    if (state.drawMode === 'rect') {
      const x = Math.min(state.dragStart.x, point.x);
      const y = Math.min(state.dragStart.y, point.y);
      previewEl.setAttribute('x', x);
      previewEl.setAttribute('y', y);
      previewEl.setAttribute('width', Math.abs(point.x - state.dragStart.x));
      previewEl.setAttribute('height', Math.abs(point.y - state.dragStart.y));
    } else if (state.drawMode === 'line') {
      previewEl.setAttribute('x1', state.dragStart.x);
      previewEl.setAttribute('y1', state.dragStart.y);
      previewEl.setAttribute('x2', point.x);
      previewEl.setAttribute('y2', point.y);
    }
  });

  el.overlay.addEventListener('pointerup', async (evt) => {
    if (!state.dragStart) return;
    const point = overlayPoint(evt);
    const start = state.dragStart;
    state.dragStart = null;
    if (previewEl) {
      previewEl.remove();
      previewEl = null;
    }
    if (state.drawMode === 'rect') {
      const geometry = {
        x: Math.min(start.x, point.x),
        y: Math.min(start.y, point.y),
        w: Math.abs(point.x - start.x),
        h: Math.abs(point.y - start.y),
      };
      if (geometry.w < 0.003 || geometry.h < 0.003) return;
      await submitAnnotation('rect', geometry);
    } else if (state.drawMode === 'line') {
      const geometry = { x1: start.x, y1: start.y, x2: point.x, y2: point.y };
      if (Math.hypot(geometry.x2 - geometry.x1, geometry.y2 - geometry.y1) < 0.003) return;
      await submitAnnotation('line', geometry);
    }
  });
}

async function handleUploadSubmit(evt) {
  evt.preventDefault();
  setMessage(el.uploadMessage, '', '');
  try {
    const file = el.uploadFile.files[0];
    if (!file) throw new Error('Bitte eine Bilddatei wählen.');
    const capturedAt = localInputToIso(el.uploadCapturedAt.value);
    if (!capturedAt) throw new Error('Chartzeit ist erforderlich.');
    const analysisCutoff = localInputToIso(el.uploadCutoff.value);
    const imageDataUrl = await fileToDataUrl(file);

    const screenshot = await api.createScreenshot({
      timeframe: state.timeframe,
      capturedAt,
      analysisCutoff: analysisCutoff ?? undefined,
      notes: el.uploadNotes.value.trim() || undefined,
      imageDataUrl,
    });

    setMessage(el.uploadMessage, 'Gespeichert.', 'success');
    el.uploadForm.reset();
    await loadList();
    await selectScreenshot(screenshot.id);
  } catch (error) {
    setMessage(el.uploadMessage, error.message, 'error');
  }
}

async function handleContextSave() {
  if (!state.selectedId) return;
  setMessage(el.contextMessage, '', '');
  try {
    const observedUntil = localInputToIso(el.contextObservedUntil.value);
    if (!observedUntil) throw new Error('observed_until ist erforderlich.');
    await api.upsertContext(state.selectedId, {
      observedUntil,
      notes: el.contextNotes.value.trim() || undefined,
    });
    setMessage(el.contextMessage, 'Kontext gespeichert.', 'success');
  } catch (error) {
    setMessage(el.contextMessage, error.message, 'error');
  }
}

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

function initTabs() {
  el.tabs.addEventListener('click', async (evt) => {
    const button = evt.target.closest('.tab');
    if (!button) return;
    state.timeframe = button.dataset.timeframe;
    for (const tab of el.tabs.querySelectorAll('.tab')) {
      tab.classList.toggle('active', tab === button);
    }
    await loadList();
  });
}

function initDrawToolbar() {
  for (const button of document.querySelectorAll('.draw-mode')) {
    button.addEventListener('click', () => {
      setDrawMode(state.drawMode === button.dataset.mode ? null : button.dataset.mode);
    });
  }
}

function setDefaultDateTimeInputs() {
  const now = isoToLocalInput(new Date().toISOString());
  el.uploadCapturedAt.value = now;
  el.replayAsOf.value = now;
}

function init() {
  initTabs();
  initDrawToolbar();
  initOverlayInteraction();
  el.uploadForm.addEventListener('submit', handleUploadSubmit);
  el.contextSave.addEventListener('click', handleContextSave);
  el.replayRun.addEventListener('click', handleReplayRun);
  setDefaultDateTimeInputs();
  loadList();
}

init();
