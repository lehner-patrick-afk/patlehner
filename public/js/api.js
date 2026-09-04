async function requestJson(url, options) {
  const res = await fetch(url, options);
  const isJson = (res.headers.get('content-type') || '').includes('application/json');
  const body = isJson ? await res.json() : null;
  if (!res.ok) {
    throw new Error(body?.error || `Anfrage fehlgeschlagen (${res.status})`);
  }
  return body;
}

export function createScreenshot(payload) {
  return requestJson('/api/screenshots', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function listScreenshots({ timeframe, tradingDate } = {}) {
  const params = new URLSearchParams();
  if (timeframe) params.set('timeframe', timeframe);
  if (tradingDate) params.set('tradingDate', tradingDate);
  const query = params.toString();
  return requestJson(`/api/screenshots${query ? `?${query}` : ''}`);
}

export function getScreenshot(id) {
  return requestJson(`/api/screenshots/${id}`);
}

export function addAnnotation(id, payload) {
  return requestJson(`/api/screenshots/${id}/annotations`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function upsertContext(id, payload) {
  return requestJson(`/api/screenshots/${id}/context`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function replay({ asOf, timeframe } = {}) {
  const params = new URLSearchParams();
  if (asOf) params.set('asOf', asOf);
  if (timeframe) params.set('timeframe', timeframe);
  return requestJson(`/api/replay?${params.toString()}`);
}
