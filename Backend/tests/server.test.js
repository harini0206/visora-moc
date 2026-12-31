import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

import { startServer } from '../src/server.js';

async function makeTempDataFile() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'visora-backend-'));
  return { dir, dataFile: path.join(dir, 'visitors.json') };
}

test('health check, visitor CRUD, validation errors, and 404 handling', async () => {
  const { dir, dataFile } = await makeTempDataFile();
  const { server, port } = await startServer({
    port: 0,
    host: '127.0.0.1',
    dataFile,
  });

  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Health check
    const healthRes = await fetch(`${baseUrl}/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = await healthRes.json();
    assert.equal(healthJson.status, 'ok');
    assert.equal(healthJson.service, 'visora-backend');
    assert.equal(healthJson.storage.ok, true);

    // 2. List seeded visitors
    const listRes = await fetch(`${baseUrl}/api/visitors`);
    assert.equal(listRes.status, 200);
    const listJson = await listRes.json();
    assert.ok(listJson.count >= 2);

    // 3. Validation error on invalid POST
    const badRes = await fetch(`${baseUrl}/api/visitors`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ visitorName: '' }),
    });
    assert.equal(badRes.status, 400);
    const badJson = await badRes.json();
    assert.ok(badJson.error.includes('visitorName'));

    // 4. Create visitor
    const createRes = await fetch(`${baseUrl}/api/visitors`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        visitorName: 'Meera Krishnan',
        phone: '9876501234',
        flatNumber: 'B-401',
        purpose: 'guest',
        checkInNow: false,
      }),
    });
    assert.equal(createRes.status, 201);
    const { visitor } = await createRes.json();
    assert.equal(visitor.visitorName, 'Meera Krishnan');
    assert.equal(visitor.status, 'expected');
    assert.match(visitor.passCode, /^VIS-\d{4}$/);

    // 5. Check in & check out
    const inRes = await fetch(`${baseUrl}/api/visitors/${visitor.id}/check-in`, {
      method: 'PATCH',
    });
    assert.equal(inRes.status, 200);
    assert.equal((await inRes.json()).visitor.status, 'checkedIn');

    const outRes = await fetch(`${baseUrl}/api/visitors/${visitor.id}/check-out`, {
      method: 'PATCH',
    });
    assert.equal(outRes.status, 200);
    assert.equal((await outRes.json()).visitor.status, 'checkedOut');

    // 6. Delete & 404 check
    const delRes = await fetch(`${baseUrl}/api/visitors/${visitor.id}`, {
      method: 'DELETE',
    });
    assert.equal(delRes.status, 200);

    const missingRes = await fetch(`${baseUrl}/api/visitors/${visitor.id}`);
    assert.equal(missingRes.status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('automatically resolves port conflict when preferred port is occupied', async () => {
  const { dir, dataFile } = await makeTempDataFile();

  // Occupy a random port first
  const blocker = net.createServer();
  await new Promise((resolve) => blocker.listen(0, '127.0.0.1', resolve));
  const occupiedPort = blocker.address().port;

  const { server, port } = await startServer({
    port: occupiedPort,
    host: '127.0.0.1',
    dataFile,
    strictPort: false,
  });

  try {
    assert.notEqual(port, occupiedPort);
    const healthRes = await fetch(`http://127.0.0.1:${port}/api/health`);
    assert.equal(healthRes.status, 200);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await new Promise((resolve) => blocker.close(resolve));
    await fs.rm(dir, { recursive: true, force: true });
  }
});
