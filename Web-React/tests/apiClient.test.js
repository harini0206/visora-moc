import test from 'node:test';
import assert from 'node:assert/strict';

import {
  getBaseUrl,
  isValidBaseUrl,
  normalizeBaseUrl,
  setBaseUrl,
} from '../src/config/apiConfig.js';
import { requestWithRetry, testBackendConnection } from '../src/services/apiClient.js';

test('centralized base URL validation and normalization without hardcoded IPs', () => {
  assert.equal(normalizeBaseUrl('http://localhost:4000/'), 'http://localhost:4000');
  assert.equal(isValidBaseUrl('http://localhost:4000'), true);
  assert.equal(isValidBaseUrl('https://api.visora.app'), true);
  assert.equal(isValidBaseUrl('ftp://invalid'), false);
  assert.throws(() => setBaseUrl('not-a-url'));
  setBaseUrl('http://localhost:4000/');
  assert.equal(getBaseUrl(), 'http://localhost:4000');
});

test('retries transient 503 on GET and returns readable error when exhausted', async () => {
  let calls = 0;
  const mockFetch = async () => {
    calls += 1;
    return new Response(JSON.stringify({ error: 'Database is disconnected' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  await assert.rejects(
    () =>
      requestWithRetry('/api/visitors', {
        method: 'GET',
        maxRetries: 2,
        fetchImpl: mockFetch,
      }),
    (err) => err.statusCode === 503 && err.message.includes('Database is disconnected'),
  );
  assert.equal(calls, 3); // 1 initial + 2 retries
});

test('returns readable timeout message on AbortError', async () => {
  const slowFetch = (_url, { signal }) =>
    new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => {
        const err = new Error('Aborted');
        err.name = 'AbortError';
        reject(err);
      });
    });

  const result = await testBackendConnection({
    timeoutMs: 30,
    maxRetries: 0,
    fetchImpl: slowFetch,
  });

  assert.equal(result.ok, false);
  assert.match(result.message, /timed out/i);
});
