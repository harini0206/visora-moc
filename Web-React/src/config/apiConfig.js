const STORAGE_KEY = 'visora_api_base_url';
const DEFAULT_BASE_URL = 'http://localhost:4000';

export const REQUEST_TIMEOUT_MS = 5000;
export const MAX_GET_RETRIES = 2;

export function normalizeBaseUrl(raw) {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return DEFAULT_BASE_URL;
  return trimmed.endsWith('/') ? trimmed.slice(0, -1) : trimmed;
}

export function isValidBaseUrl(raw) {
  try {
    const parsed = new URL(String(raw ?? '').trim());
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && Boolean(parsed.host);
  } catch {
    return false;
  }
}

function readEnvBaseUrl() {
  try {
    if (typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_BASE_URL) {
      return import.meta.env.VITE_API_BASE_URL;
    }
  } catch {
    // Ignore when running outside Vite
  }
  if (typeof process !== 'undefined' && process.env?.VITE_API_BASE_URL) {
    return process.env.VITE_API_BASE_URL;
  }
  return DEFAULT_BASE_URL;
}

let activeBaseUrl = normalizeBaseUrl(readEnvBaseUrl());

export function getBaseUrl() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved && isValidBaseUrl(saved)) {
        activeBaseUrl = normalizeBaseUrl(saved);
      }
    }
  } catch {
    // Ignore storage access errors
  }
  return activeBaseUrl;
}

export function setBaseUrl(rawUrl) {
  if (!isValidBaseUrl(rawUrl)) {
    throw new Error('Please enter a valid http:// or https:// backend URL.');
  }
  activeBaseUrl = normalizeBaseUrl(rawUrl);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(STORAGE_KEY, activeBaseUrl);
    }
  } catch {
    // Ignore storage access errors
  }
  return activeBaseUrl;
}

export function buildApiUrl(path, query = {}) {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const url = new URL(`${getBaseUrl()}${cleanPath}`);
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && String(value).trim() !== '') {
      url.searchParams.set(key, String(value));
    }
  }
  return url.toString();
}
