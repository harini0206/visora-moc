import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BACKEND_ROOT = path.resolve(__dirname, '..', '..');

function parseEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = value;
    }
  }
}

function parsePositiveInt(rawValue, fallback) {
  const parsed = Number.parseInt(rawValue ?? '', 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export function validateMongoUri(uri) {
  if (typeof uri !== 'string' || !uri.trim()) {
    return { valid: false, error: 'MONGODB_URI is missing or empty.' };
  }
  const trimmed = uri.trim();
  if (!trimmed.startsWith('mongodb://') && !trimmed.startsWith('mongodb+srv://')) {
    return {
      valid: false,
      error: 'MONGODB_URI must start with "mongodb://" or "mongodb+srv://".',
    };
  }
  return { valid: true, uri: trimmed };
}

export function loadConfig(envFilePath = path.join(BACKEND_ROOT, '.env')) {
  parseEnvFile(envFilePath);

  const parsedPort = Number.parseInt(process.env.PORT ?? '4000', 10);
  const port = Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535
    ? parsedPort
    : 4000;

  return {
    port,
    host: process.env.HOST || '127.0.0.1',
    nodeEnv: process.env.NODE_ENV || 'development',
    corsOrigin: process.env.CORS_ORIGIN || '*',
    strictPort: String(process.env.STRICT_PORT || 'false').toLowerCase() === 'true',
    jwt: {
      secret: process.env.JWT_SECRET || 'visora-dev-secret-change-in-production',
      expiresInSeconds: parsePositiveInt(process.env.JWT_EXPIRES_IN_SECONDS, 86400),
      resetTokenTtlSeconds: parsePositiveInt(process.env.RESET_TOKEN_TTL_SECONDS, 900),
    },
    email: {
      mode: process.env.EMAIL_SERVICE_MODE || 'mock',
    },
    mongo: {
      uri: process.env.MONGODB_URI ?? 'mongodb://127.0.0.1:27017/visora',
      dbName: process.env.MONGODB_DB_NAME || 'visora',
      connectTimeoutMS: parsePositiveInt(process.env.MONGODB_CONNECT_TIMEOUT_MS, 3000),
      serverSelectionTimeoutMS: parsePositiveInt(
        process.env.MONGODB_SERVER_SELECTION_TIMEOUT_MS,
        3000,
      ),
      reconnectIntervalMS: parsePositiveInt(process.env.MONGODB_RECONNECT_INTERVAL_MS, 5000),
      maxPoolSize: parsePositiveInt(process.env.MONGODB_MAX_POOL_SIZE, 10),
    },
  };
}
