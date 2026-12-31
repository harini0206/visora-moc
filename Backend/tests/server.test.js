import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { EventEmitter } from 'node:events';

import { MongoConnectionManager } from '../src/db/mongoClient.js';
import { startServer } from '../src/server.js';

function createMockMongoClientFactory({ shouldFailConnect = false } = {}) {
  const collections = {
    visitors: [],
    users: [],
  };
  let failNextConnect = shouldFailConnect;
  let failPing = false;
  let acknowledgeInsert = true;

  const factory = () => {
    const emitter = new EventEmitter();
    return {
      on: emitter.on.bind(emitter),
      emit: emitter.emit.bind(emitter),
      async connect() {
        if (failNextConnect) {
          throw new Error('connect ECONNREFUSED 127.0.0.1:27017');
        }
      },
      async close() {},
      db() {
        return {
          async command(cmd) {
            if (cmd.ping && failPing) {
              throw new Error('ping failed');
            }
            return { ok: 1 };
          },
          collection(name = 'visitors') {
            const records = collections[name] ?? (collections[name] = []);
            return {
              find(filter = {}) {
                const matched = records.filter((r) => {
                  if (filter.status && r.status !== filter.status) return false;
                  if (filter.$or) {
                    return filter.$or.some((cond) =>
                      Object.entries(cond).some(([k, rx]) => rx.test(String(r[k] ?? ''))),
                    );
                  }
                  return true;
                });
                return {
                  sort() {
                    return {
                      async toArray() {
                        return [...matched];
                      },
                    };
                  },
                };
              },
              async findOne(query) {
                return records.find((r) =>
                  Object.entries(query).every(([k, v]) => r[k] === v),
                ) || null;
              },
              async insertOne(doc) {
                if (!acknowledgeInsert) {
                  return { acknowledged: false, insertedId: null };
                }
                records.unshift({ ...doc });
                return { acknowledged: true, insertedId: doc.id };
              },
              async findOneAndUpdate(query, update) {
                const idx = records.findIndex((r) => r.id === query.id);
                if (idx === -1) return null;
                records[idx] = { ...records[idx], ...update.$set };
                return { ...records[idx] };
              },
              async deleteOne(query) {
                const idx = records.findIndex((r) => r.id === query.id);
                if (idx === -1) return { deletedCount: 0 };
                records.splice(idx, 1);
                return { deletedCount: 1 };
              },
            };
          },
        };
      },
    };
  };

  return {
    factory,
    collections,
    setFailConnect(val) {
      failNextConnect = val;
    },
    setFailPing(val) {
      failPing = val;
    },
    setAcknowledgeInsert(val) {
      acknowledgeInsert = val;
    },
  };
}

test('rejects invalid MONGODB_URI and never reports success when disconnected', async () => {
  const dbManager = new MongoConnectionManager(
    {
      uri: 'invalid-uri',
      dbName: 'visora',
      connectTimeoutMS: 500,
      serverSelectionTimeoutMS: 500,
      reconnectIntervalMS: 60000,
      maxPoolSize: 5,
    },
    { logger: { log() {}, error() {} } },
  );

  const { port, closeAll } = await startServer({
    port: 0,
    host: '127.0.0.1',
    dbManager,
  });

  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    const healthRes = await fetch(`${baseUrl}/health`);
    assert.equal(healthRes.status, 503);
    const healthJson = await healthRes.json();
    assert.equal(healthJson.status, 'degraded');
    assert.equal(healthJson.database.connected, false);
    assert.equal(healthJson.database.status, 'error');

    const visitorsRes = await fetch(`${baseUrl}/api/visitors`);
    assert.equal(visitorsRes.status, 503);

    const createRes = await fetch(`${baseUrl}/api/visitors`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        visitorName: 'Meera',
        phone: '9876543210',
        flatNumber: 'A-101',
      }),
    });
    assert.equal(createRes.status, 503);
  } finally {
    await closeAll();
  }
});

test('handles disconnect -> reconnect safely and executes visitor CRUD when connected', async () => {
  const mock = createMockMongoClientFactory({ shouldFailConnect: true });
  const dbManager = new MongoConnectionManager(
    {
      uri: 'mongodb://127.0.0.1:27017/visora',
      dbName: 'visora',
      connectTimeoutMS: 500,
      serverSelectionTimeoutMS: 500,
      reconnectIntervalMS: 60000,
      maxPoolSize: 5,
    },
    { clientFactory: mock.factory, logger: { log() {}, error() {} } },
  );

  const { port, closeAll } = await startServer({
    port: 0,
    host: '127.0.0.1',
    dbManager,
  });

  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    // Initially disconnected -> 503
    const downRes = await fetch(`${baseUrl}/api/db/status`);
    assert.equal(downRes.status, 503);
    const downJson = await downRes.json();
    assert.equal(downJson.database.connected, false);
    assert.equal(downJson.database.reconnectAttempts, 1);

    // Recover MongoDB and reconnect
    mock.setFailConnect(false);
    const reconnected = await dbManager.connect();
    assert.equal(reconnected, true);

    const upRes = await fetch(`${baseUrl}/health`);
    assert.equal(upRes.status, 200);
    const upJson = await upRes.json();
    assert.equal(upJson.status, 'ok');
    assert.equal(upJson.database.connected, true);
    assert.equal(upJson.database.status, 'connected');

    // Validation error (400)
    const badRes = await fetch(`${baseUrl}/api/visitors`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ visitorName: '' }),
    });
    assert.equal(badRes.status, 400);

    // Create, check-in, check-out, delete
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
    assert.equal(visitor.status, 'expected');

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

    const delRes = await fetch(`${baseUrl}/api/visitors/${visitor.id}`, {
      method: 'DELETE',
    });
    assert.equal(delRes.status, 200);

    const missingRes = await fetch(`${baseUrl}/api/visitors/${visitor.id}`);
    assert.equal(missingRes.status, 404);
  } finally {
    await closeAll();
  }
});

test('automatically resolves port conflict when preferred port is occupied', async () => {
  const mock = createMockMongoClientFactory({ shouldFailConnect: false });
  const dbManager = new MongoConnectionManager(
    {
      uri: 'mongodb://127.0.0.1:27017/visora',
      dbName: 'visora',
      connectTimeoutMS: 500,
      serverSelectionTimeoutMS: 500,
      reconnectIntervalMS: 60000,
      maxPoolSize: 5,
    },
    { clientFactory: mock.factory, logger: { log() {}, error() {} } },
  );

  const blocker = net.createServer();
  await new Promise((resolve) => blocker.listen(0, '127.0.0.1', resolve));
  const occupiedPort = blocker.address().port;

  const { port, closeAll } = await startServer({
    port: occupiedPort,
    host: '127.0.0.1',
    strictPort: false,
    dbManager,
  });

  try {
    assert.notEqual(port, occupiedPort);
    const healthRes = await fetch(`http://127.0.0.1:${port}/api/health`);
    assert.equal(healthRes.status, 200);
  } finally {
    await closeAll();
    await new Promise((resolve) => blocker.close(resolve));
  }
});

test('create account validates fields, hashes password in MongoDB, and prevents duplicate email/phone', async () => {
  const mock = createMockMongoClientFactory({ shouldFailConnect: false });
  const dbManager = new MongoConnectionManager(
    {
      uri: 'mongodb://127.0.0.1:27017/visora',
      dbName: 'visora',
      connectTimeoutMS: 500,
      serverSelectionTimeoutMS: 500,
      reconnectIntervalMS: 60000,
      maxPoolSize: 5,
    },
    { clientFactory: mock.factory, logger: { log() {}, error() {} } },
  );

  const { port, closeAll } = await startServer({
    port: 0,
    host: '127.0.0.1',
    dbManager,
  });

  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    // 1. Validation error (400)
    const badRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'A',
        email: 'bad-email',
        phone: '123',
        password: 'weak',
      }),
    });
    assert.equal(badRes.status, 400);

    // 2. Unacknowledged DB write must NOT return 201 or success
    mock.setAcknowledgeInsert(false);
    const unackRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Harini S',
        email: 'unack@example.com',
        phone: '9876543219',
        password: 'Password123',
      }),
    });
    assert.equal(unackRes.status, 500);
    assert.equal(mock.collections.users.length, 0);
    mock.setAcknowledgeInsert(true);

    // 3. Valid account creation (201 + confirmed: true)
    const okRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Harini S',
        email: 'Harini@Example.com',
        phone: '+91 98765-43210',
        password: 'Password123',
      }),
    });
    assert.equal(okRes.status, 201);
    const okJson = await okRes.json();
    assert.equal(okJson.confirmed, true);
    assert.equal(okJson.user.email, 'harini@example.com');
    assert.equal(okJson.user.phone, '919876543210');
    assert.equal(okJson.user.passwordHash, undefined);
    assert.ok(mock.collections.users[0].passwordHash);

    // 3. Duplicate email (409)
    const dupEmailRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Another User',
        email: 'harini@example.com',
        phone: '9999988888',
        password: 'Password123',
      }),
    });
    assert.equal(dupEmailRes.status, 409);

    // 4. Duplicate phone (409)
    const dupPhoneRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Another User',
        email: 'other@example.com',
        phone: '919876543210',
        password: 'Password123',
      }),
    });
    assert.equal(dupPhoneRes.status, 409);

    // 5. Login with registered credentials -> 200 + JWT token
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'Harini@Example.com',
        password: 'Password123',
      }),
    });
    assert.equal(loginRes.status, 200);
    const loginJson = await loginRes.json();
    assert.equal(loginJson.confirmed, true);
    assert.ok(loginJson.token);
    assert.equal(loginJson.user.email, 'harini@example.com');
    assert.equal(loginJson.user.passwordHash, undefined);

    // 6. Verify JWT with GET /api/auth/me
    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${loginJson.token}` },
    });
    assert.equal(meRes.status, 200);
    const meJson = await meRes.json();
    assert.equal(meJson.user.email, 'harini@example.com');

    // 7. Wrong password -> 401 with understandable message
    const wrongPwdRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'harini@example.com',
        password: 'WrongPassword1',
      }),
    });
    assert.equal(wrongPwdRes.status, 401);
    const wrongPwdJson = await wrongPwdRes.json();
    assert.match(wrongPwdJson.error, /Invalid email or password/i);

    // 8. Tampered JWT -> 401
    const badTokenRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: 'Bearer invalid.jwt.token' },
    });
    assert.equal(badTokenRes.status, 401);
  } finally {
    await closeAll();
  }
});
