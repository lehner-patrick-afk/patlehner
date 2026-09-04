import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';

function parseEnvFile(text) {
  const values = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    values[key] = value;
  }
  return values;
}

function loadDotEnv(cwd) {
  const envPath = path.join(cwd, '.env');
  if (!existsSync(envPath)) return {};
  return parseEnvFile(readFileSync(envPath, 'utf8'));
}

export function loadConfig({ cwd = process.cwd(), env = process.env } = {}) {
  const fileValues = loadDotEnv(cwd);
  const get = (key, fallback) => env[key] ?? fileValues[key] ?? fallback;

  const host = get('HOST', '127.0.0.1');
  const port = Number(get('PORT', '4173'));
  const dataDir = path.resolve(cwd, get('DATA_DIR', './data'));
  const maxUploadMb = Number(get('MAX_UPLOAD_MB', '20'));
  const timezone = get('ATAS_TIMEZONE', 'Europe/Berlin');
  const visionProvider = get('VISION_PROVIDER', 'disabled');
  const visionApiKey = get('VISION_API_KEY', '');

  if (!Number.isFinite(port) || port <= 0) {
    throw new Error(`Ungültiger PORT: ${get('PORT', '4173')}`);
  }
  if (!Number.isFinite(maxUploadMb) || maxUploadMb <= 0) {
    throw new Error(`Ungültiger MAX_UPLOAD_MB: ${get('MAX_UPLOAD_MB', '20')}`);
  }

  return {
    host,
    port,
    dataDir,
    screenshotsDir: path.join(dataDir, 'screenshots'),
    databasePath: path.join(dataDir, 'research.sqlite'),
    maxUploadBytes: Math.round(maxUploadMb * 1024 * 1024),
    timezone,
    visionProvider,
    visionApiKey,
  };
}
