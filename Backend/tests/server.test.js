import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { EventEmitter } from 'node:events';

import { MongoConnectionManager } from '../src/db/mongoClient.js';
import { EmailService } from '../src/services/emailService.js';
import { NotificationService } from '../src/services/notificationService.js';
import { startServer } from '../src/server.js';

function createMockMongoClientFactory({ shouldFailConnect = false } = {}) {
  const collections = {
    visitors: [],
    users: [],
    notifications: [],
    security_logs: [],
    suspicious_reports: [],
    feedback: [],
    sos_alerts: [],
    parking_slots: [],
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
                  async toArray() {
                    return [...matched];
                  },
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
                const idx = records.findIndex((r) =>
                  Object.entries(query).every(([k, v]) => {
                    if (v && typeof v === 'object' && '$ne' in v) {
                      return r[k] !== v.$ne;
                    }
                    return r[k] === v;
                  }),
                );
                if (idx === -1) return null;
                const next = { ...records[idx], ...(update.$set || {}) };
                if (update.$unset) {
                  for (const key of Object.keys(update.$unset)) {
                    delete next[key];
                  }
                }
                records[idx] = next;
                return { ...next };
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
        residentName: 'Harini S',
        purpose: 'guest',
        entryDate: '2026-12-31T10:00:00.000Z',
        notes: 'Family visit',
        checkInNow: false,
      }),
    });
    assert.equal(createRes.status, 201);
    const createJson = await createRes.json();
    assert.equal(createJson.confirmed, true);
    const { visitor } = createJson;
    assert.equal(visitor.status, 'expected');
    assert.equal(visitor.residentName, 'Harini S');
    assert.equal(visitor.notes, 'Family visit');

    // Create admin user and sign in for protected visitor CRUD
    await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Admin User',
        email: 'admin@visora.app',
        phone: '9000000001',
        password: 'Password123',
        role: 'admin',
      }),
    });
    const adminLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@visora.app', password: 'Password123' }),
    });
    const { token: adminToken } = await adminLoginRes.json();
    const authHeader = { Authorization: `Bearer ${adminToken}` };

    const inRes = await fetch(`${baseUrl}/api/visitors/${visitor.id}/check-in`, {
      method: 'PATCH',
      headers: authHeader,
    });
    assert.equal(inRes.status, 200);
    assert.equal((await inRes.json()).visitor.status, 'checkedIn');

    const outRes = await fetch(`${baseUrl}/api/visitors/${visitor.id}/check-out`, {
      method: 'PATCH',
      headers: authHeader,
    });
    assert.equal(outRes.status, 200);
    assert.equal((await outRes.json()).visitor.status, 'checkedOut');

    const delRes = await fetch(`${baseUrl}/api/visitors/${visitor.id}`, {
      method: 'DELETE',
      headers: authHeader,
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

test('forgot/reset password handles token expiry, single-use reset, and email failures without crashing', async () => {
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

  let failEmail = true;
  const emailService = new EmailService({
    mode: 'mock',
    logger: { log() {}, error() {} },
    sender: async () => {
      if (failEmail) {
        throw new Error('SMTP gateway timeout');
      }
    },
  });

  const { port, closeAll } = await startServer({
    port: 0,
    host: '127.0.0.1',
    dbManager,
    emailService,
  });

  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    // Register user
    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Harini S',
        email: 'harini@example.com',
        phone: '9876543210',
        password: 'OldPassword1',
      }),
    });
    assert.equal(regRes.status, 201);

    // 1. Email service failure -> 503 without crashing, token cleared
    const failRes = await fetch(`${baseUrl}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'harini@example.com' }),
    });
    assert.equal(failRes.status, 503);
    const failJson = await failRes.json();
    assert.match(failJson.error, /Email service error/i);
    assert.equal(mock.collections.users[0].resetTokenHash, undefined);

    // 2. Email service recovers -> returns devPreviewToken
    failEmail = false;
    const reqRes = await fetch(`${baseUrl}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'harini@example.com' }),
    });
    assert.equal(reqRes.status, 200);
    const reqJson = await reqRes.json();
    assert.equal(reqJson.confirmed, true);
    assert.ok(reqJson.devPreviewToken);

    // 3. Invalid token rejected (400)
    const badResetRes = await fetch(`${baseUrl}/api/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'harini@example.com',
        token: 'wrong-token',
        newPassword: 'NewPassword1',
      }),
    });
    assert.equal(badResetRes.status, 400);

    // 4. Valid token resets password (200)
    const resetRes = await fetch(`${baseUrl}/api/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'harini@example.com',
        token: reqJson.devPreviewToken,
        newPassword: 'NewPassword1',
      }),
    });
    assert.equal(resetRes.status, 200);

    // 5. Token cannot be reused (single-use)
    const reuseRes = await fetch(`${baseUrl}/api/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'harini@example.com',
        token: reqJson.devPreviewToken,
        newPassword: 'AnotherPassword1',
      }),
    });
    assert.equal(reuseRes.status, 400);

    // 6. Login works with new password
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'harini@example.com',
        password: 'NewPassword1',
      }),
    });
    assert.equal(loginRes.status, 200);

    // 7. Expired token rejected (400)
    await fetch(`${baseUrl}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'harini@example.com' }),
    });
    mock.collections.users[0].resetTokenExpiresAt = new Date(Date.now() - 60000).toISOString();
    const expiredRes = await fetch(`${baseUrl}/api/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'harini@example.com',
        token: 'any-token',
        newPassword: 'NewPassword2',
      }),
    });
    assert.equal(expiredRes.status, 400);
    const expiredJson = await expiredRes.json();
    assert.match(expiredJson.error, /expired/i);
  } finally {
    await closeAll();
  }
});

test('enforces role-based permissions for resident, security_guard, and admin', async () => {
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
    async function createAndLogin(name, email, phone, role) {
      await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, phone, password: 'Password123', role }),
      });
      const res = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: 'Password123' }),
      });
      return res.json();
    }

    const resAuth = await createAndLogin('Res', 'res@visora.app', '9111111111', 'resident');
    const guardAuth = await createAndLogin('Guard', 'guard@visora.app', '9222222222', 'security_guard');
    const adminAuth = await createAndLogin('Admin', 'admin@visora.app', '9333333333', 'admin');

    assert.equal(resAuth.user.role, 'resident');
    assert.equal(guardAuth.user.role, 'security_guard');
    assert.equal(adminAuth.user.role, 'admin');

    // Resident pre-approves visitor (allowed)
    const createRes = await fetch(`${baseUrl}/api/visitors`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${resAuth.token}`,
      },
      body: JSON.stringify({
        visitorName: 'Guest One',
        phone: '9876543210',
        flatNumber: 'A-101',
        residentName: 'Res One',
        purpose: 'guest',
        checkInNow: false,
      }),
    });
    assert.equal(createRes.status, 201);
    const { visitor } = await createRes.json();

    // Resident cannot check-in (403) or access admin panel (403)
    const resCheckIn = await fetch(`${baseUrl}/api/visitors/${visitor.id}/check-in`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${resAuth.token}` },
    });
    assert.equal(resCheckIn.status, 403);

    const resAdmin = await fetch(`${baseUrl}/api/admin/users`, {
      headers: { Authorization: `Bearer ${resAuth.token}` },
    });
    assert.equal(resAdmin.status, 403);

    // Security guard can check-in (200) but cannot delete (403) or access admin (403)
    const guardCheckIn = await fetch(`${baseUrl}/api/visitors/${visitor.id}/check-in`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${guardAuth.token}` },
    });
    assert.equal(guardCheckIn.status, 200);

    const guardDelete = await fetch(`${baseUrl}/api/visitors/${visitor.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${guardAuth.token}` },
    });
    assert.equal(guardDelete.status, 403);

    // Admin can access /api/admin/users (200) and delete visitor (200)
    const adminUsers = await fetch(`${baseUrl}/api/admin/users`, {
      headers: { Authorization: `Bearer ${adminAuth.token}` },
    });
    assert.equal(adminUsers.status, 200);
    assert.equal((await adminUsers.json()).count, 3);

    const adminDelete = await fetch(`${baseUrl}/api/visitors/${visitor.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminAuth.token}` },
    });
    assert.equal(adminDelete.status, 200);
  } finally {
    await closeAll();
  }
});

test('dashboard summary loads real DB counts and updates automatically after changes', async () => {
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
    // Register & login as admin
    await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Admin',
        email: 'dashadmin@visora.app',
        phone: '9444444444',
        password: 'Password123',
        role: 'admin',
      }),
    });
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'dashadmin@visora.app', password: 'Password123' }),
    });
    const { token } = await loginRes.json();
    const authHeaders = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    };

    // 1. Initial empty summary
    let sumRes = await fetch(`${baseUrl}/api/dashboard/summary`);
    assert.equal(sumRes.status, 200);
    let { summary } = await sumRes.json();
    assert.equal(summary.totalVisitors, 0);
    assert.equal(summary.currentlyInside, 0);
    assert.equal(summary.checkedOut, 0);
    assert.equal(summary.pendingApprovals, 0);

    // 2. Add one pending visitor and one checked-in visitor
    const pendingRes = await fetch(`${baseUrl}/api/visitors`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        visitorName: 'Pending Guest',
        phone: '9876543210',
        flatNumber: 'A-101',
        residentName: 'Res One',
        purpose: 'guest',
        checkInNow: false,
      }),
    });
    const pendingVisitor = (await pendingRes.json()).visitor;

    await fetch(`${baseUrl}/api/visitors`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        visitorName: 'Inside Guest',
        phone: '9876543211',
        flatNumber: 'B-202',
        residentName: 'Res Two',
        purpose: 'delivery',
        checkInNow: true,
      }),
    });

    sumRes = await fetch(`${baseUrl}/api/dashboard/summary`);
    summary = (await sumRes.json()).summary;
    assert.equal(summary.totalVisitors, 2);
    assert.equal(summary.currentlyInside, 1);
    assert.equal(summary.pendingApprovals, 1);
    assert.equal(summary.checkedOut, 0);

    // 3. Check in pending visitor -> inside becomes 2, pending becomes 0
    await fetch(`${baseUrl}/api/visitors/${pendingVisitor.id}/check-in`, {
      method: 'PATCH',
      headers: authHeaders,
    });
    sumRes = await fetch(`${baseUrl}/api/dashboard/summary`);
    summary = (await sumRes.json()).summary;
    assert.equal(summary.currentlyInside, 2);
    assert.equal(summary.pendingApprovals, 0);

    // 4. Check out visitor -> inside becomes 1, checkedOut becomes 1
    await fetch(`${baseUrl}/api/visitors/${pendingVisitor.id}/check-out`, {
      method: 'PATCH',
      headers: authHeaders,
    });
    sumRes = await fetch(`${baseUrl}/api/dashboard/summary`);
    summary = (await sumRes.json()).summary;
    assert.equal(summary.currentlyInside, 1);
    assert.equal(summary.checkedOut, 1);
  } finally {
    await closeAll();
  }
});

test('residents can approve or reject visitor requests with optional remarks and guard cannot check in rejected visitors', async () => {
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
    async function createAndLogin(name, email, phone, role) {
      await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, phone, password: 'Password123', role }),
      });
      const res = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: 'Password123' }),
      });
      return res.json();
    }

    const resAuth = await createAndLogin('Res', 'resident@visora.app', '9555555551', 'resident');
    const guardAuth = await createAndLogin('Guard', 'guard2@visora.app', '9555555552', 'security_guard');

    // Create two pending visitors
    const v1Res = await fetch(`${baseUrl}/api/visitors`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        visitorName: 'Approved Guest',
        phone: '9876543210',
        flatNumber: 'A-101',
        residentName: 'Res',
        purpose: 'guest',
        checkInNow: false,
      }),
    });
    const v1 = (await v1Res.json()).visitor;

    const v2Res = await fetch(`${baseUrl}/api/visitors`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        visitorName: 'Rejected Guest',
        phone: '9876543211',
        flatNumber: 'A-101',
        residentName: 'Res',
        purpose: 'delivery',
        checkInNow: false,
      }),
    });
    const v2 = (await v2Res.json()).visitor;

    // Security guard cannot approve (403)
    const guardApproveRes = await fetch(`${baseUrl}/api/visitors/${v1.id}/approve`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${guardAuth.token}`,
      },
      body: JSON.stringify({ remarks: 'Should fail' }),
    });
    assert.equal(guardApproveRes.status, 403);

    // Resident approves v1 with remarks
    const approveRes = await fetch(`${baseUrl}/api/visitors/${v1.id}/approve`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${resAuth.token}`,
      },
      body: JSON.stringify({ remarks: 'Allow at main gate' }),
    });
    assert.equal(approveRes.status, 200);
    const approveJson = await approveRes.json();
    assert.equal(approveJson.confirmed, true);
    assert.equal(approveJson.visitor.status, 'approved');
    assert.equal(approveJson.visitor.approvalRemarks, 'Allow at main gate');

    // Resident rejects v2 with remarks
    const rejectRes = await fetch(`${baseUrl}/api/visitors/${v2.id}/reject`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${resAuth.token}`,
      },
      body: JSON.stringify({ remarks: 'Not expecting delivery' }),
    });
    assert.equal(rejectRes.status, 200);
    const rejectJson = await rejectRes.json();
    assert.equal(rejectJson.confirmed, true);
    assert.equal(rejectJson.visitor.status, 'rejected');
    assert.equal(rejectJson.visitor.approvalRemarks, 'Not expecting delivery');

    // Guard can check in approved v1 (200), but cannot check in rejected v2 (400)
    const guardIn1 = await fetch(`${baseUrl}/api/visitors/${v1.id}/check-in`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${guardAuth.token}` },
    });
    assert.equal(guardIn1.status, 200);

    const guardIn2 = await fetch(`${baseUrl}/api/visitors/${v2.id}/check-in`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${guardAuth.token}` },
    });
    assert.equal(guardIn2.status, 400);
  } finally {
    await closeAll();
  }
});

test('prevents duplicate check-ins, invalid check-outs, and calculates visit duration automatically', async () => {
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
    await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Guard',
        email: 'guard3@visora.app',
        phone: '9666666666',
        password: 'Password123',
        role: 'security_guard',
      }),
    });
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'guard3@visora.app', password: 'Password123' }),
    });
    const { token } = await loginRes.json();
    const authHeader = { Authorization: `Bearer ${token}` };

    const createRes = await fetch(`${baseUrl}/api/visitors`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        visitorName: 'Timed Guest',
        phone: '9876543210',
        flatNumber: 'C-301',
        residentName: 'Res Three',
        purpose: 'guest',
        checkInNow: false,
      }),
    });
    const { visitor } = await createRes.json();

    // 1. Cannot check out before check-in (400)
    const earlyOutRes = await fetch(`${baseUrl}/api/visitors/${visitor.id}/check-out`, {
      method: 'PATCH',
      headers: authHeader,
    });
    assert.equal(earlyOutRes.status, 400);

    // 2. Check in (200)
    const inRes = await fetch(`${baseUrl}/api/visitors/${visitor.id}/check-in`, {
      method: 'PATCH',
      headers: authHeader,
    });
    assert.equal(inRes.status, 200);
    assert.equal((await inRes.json()).confirmed, true);

    // 3. Duplicate check-in prevented (409)
    const dupInRes = await fetch(`${baseUrl}/api/visitors/${visitor.id}/check-in`, {
      method: 'PATCH',
      headers: authHeader,
    });
    assert.equal(dupInRes.status, 409);

    // Backdate checkInTime by 45 minutes to verify duration calculation
    mock.collections.visitors[0].checkInTime = new Date(Date.now() - 45 * 60 * 1000).toISOString();

    // 4. Check out calculates duration automatically
    const outRes = await fetch(`${baseUrl}/api/visitors/${visitor.id}/check-out`, {
      method: 'PATCH',
      headers: authHeader,
    });
    assert.equal(outRes.status, 200);
    const outJson = await outRes.json();
    assert.equal(outJson.confirmed, true);
    assert.equal(outJson.visitor.status, 'checkedOut');
    assert.equal(outJson.visitor.visitDurationMinutes, 45);
    assert.ok(outJson.visitor.checkOutTime);

    // 5. Duplicate check-out prevented (400)
    const dupOutRes = await fetch(`${baseUrl}/api/visitors/${visitor.id}/check-out`, {
      method: 'PATCH',
      headers: authHeader,
    });
    assert.equal(dupOutRes.status, 400);

    // 6. History search and date filter query params
    const filteredRes = await fetch(
      `${baseUrl}/api/visitors?status=checkedOut&q=${encodeURIComponent('Timed Guest')}&fromDate=2020-01-01&toDate=2035-12-31`,
    );
    assert.equal(filteredRes.status, 200);
    const filteredJson = await filteredRes.json();
    assert.equal(filteredJson.count, 1);
    assert.equal(filteredJson.visitors[0].id, visitor.id);

    const outOfRangeRes = await fetch(
      `${baseUrl}/api/visitors?fromDate=2010-01-01&toDate=2010-12-31`,
    );
    assert.equal(outOfRangeRes.status, 200);
    assert.equal((await outOfRangeRes.json()).count, 0);
  } finally {
    await closeAll();
  }
});

test('generates unique QR pass on approval and rejects duplicate or expired QR scans', async () => {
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
    async function createAndLogin(name, email, phone, role) {
      await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, phone, password: 'Password123', role }),
      });
      const res = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: 'Password123' }),
      });
      return res.json();
    }

    const resAuth = await createAndLogin('Res', 'qrres@visora.app', '9777777771', 'resident');
    const guardAuth = await createAndLogin('Guard', 'qrguard@visora.app', '9777777772', 'security_guard');

    // Create two pending visitors and approve both -> unique QR tokens
    const v1 = (
      await (
        await fetch(`${baseUrl}/api/visitors`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            visitorName: 'QR Guest 1',
            phone: '9876543210',
            flatNumber: 'A-101',
            residentName: 'Res',
            purpose: 'guest',
            checkInNow: false,
          }),
        })
      ).json()
    ).visitor;

    const v2 = (
      await (
        await fetch(`${baseUrl}/api/visitors`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            visitorName: 'QR Guest 2',
            phone: '9876543211',
            flatNumber: 'A-102',
            residentName: 'Res',
            purpose: 'delivery',
            checkInNow: false,
          }),
        })
      ).json()
    ).visitor;

    const app1 = await (
      await fetch(`${baseUrl}/api/visitors/${v1.id}/approve`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${resAuth.token}` },
        body: JSON.stringify({ remarks: 'OK' }),
      })
    ).json();
    const app2 = await (
      await fetch(`${baseUrl}/api/visitors/${v2.id}/approve`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${resAuth.token}` },
        body: JSON.stringify({ remarks: 'OK' }),
      })
    ).json();

    assert.match(app1.visitor.qrToken, /^VISQR-/);
    assert.match(app2.visitor.qrToken, /^VISQR-/);
    assert.notEqual(app1.visitor.qrToken, app2.visitor.qrToken);

    // 1. Valid QR scan checks in visitor (200)
    const scan1 = await fetch(`${baseUrl}/api/visitors/verify-qr`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${guardAuth.token}`,
      },
      body: JSON.stringify({ qrToken: app1.visitor.qrToken }),
    });
    assert.equal(scan1.status, 200);
    const scan1Json = await scan1.json();
    assert.equal(scan1Json.confirmed, true);
    assert.equal(scan1Json.visitor.status, 'checkedIn');
    assert.equal(scan1Json.visitor.qrUsed, true);

    // 2. Duplicate QR scan rejected (409)
    const dupScan = await fetch(`${baseUrl}/api/visitors/verify-qr`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${guardAuth.token}`,
      },
      body: JSON.stringify({ qrToken: app1.visitor.qrToken }),
    });
    assert.equal(dupScan.status, 409);

    // 3. Expired QR pass rejected (400)
    const v2Record = mock.collections.visitors.find((v) => v.id === v2.id);
    v2Record.qrExpiresAt = new Date(Date.now() - 60000).toISOString();
    const expScan = await fetch(`${baseUrl}/api/visitors/verify-qr`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${guardAuth.token}`,
      },
      body: JSON.stringify({ qrToken: app2.visitor.qrToken }),
    });
    assert.equal(expScan.status, 400);
    assert.match((await expScan.json()).error, /Expired QR pass/i);
  } finally {
    await closeAll();
  }
});

test('emits notifications for request, approval, rejection, and check-out and handles delivery failures safely', async () => {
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

  let failDispatch = false;
  const notificationService = new NotificationService(dbManager, {
    logger: { log() {}, error() {} },
    dispatcher: async () => {
      if (failDispatch) {
        throw new Error('Push gateway unreachable');
      }
    },
  });

  const { port, closeAll } = await startServer({
    port: 0,
    host: '127.0.0.1',
    dbManager,
    notificationService,
  });

  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    async function createAndLogin(name, email, phone, role) {
      await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, phone, password: 'Password123', role }),
      });
      const res = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: 'Password123' }),
      });
      return res.json();
    }

    const resAuth = await createAndLogin('Res', 'nres@visora.app', '9888888881', 'resident');
    const guardAuth = await createAndLogin('Guard', 'nguard@visora.app', '9888888882', 'security_guard');

    // 1. New visitor request -> notification delivered
    const v1 = (
      await (
        await fetch(`${baseUrl}/api/visitors`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            visitorName: 'Notif Guest 1',
            phone: '9876543210',
            flatNumber: 'A-101',
            residentName: 'Res',
            purpose: 'guest',
            checkInNow: false,
          }),
        })
      ).json()
    ).visitor;

    // 2. Approval -> notification delivered
    await fetch(`${baseUrl}/api/visitors/${v1.id}/approve`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${resAuth.token}` },
      body: JSON.stringify({ remarks: 'Welcome' }),
    });

    // 3. Check-in + Check-out -> checkout notification delivered
    await fetch(`${baseUrl}/api/visitors/${v1.id}/check-in`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${guardAuth.token}` },
    });
    await fetch(`${baseUrl}/api/visitors/${v1.id}/check-out`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${guardAuth.token}` },
    });

    // 4. Rejection when push gateway fails -> notification marked 'failed' safely without crashing
    failDispatch = true;
    const v2 = (
      await (
        await fetch(`${baseUrl}/api/visitors`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            visitorName: 'Notif Guest 2',
            phone: '9876543211',
            flatNumber: 'A-102',
            residentName: 'Res',
            purpose: 'delivery',
            checkInNow: false,
          }),
        })
      ).json()
    ).visitor;

    const rejRes = await fetch(`${baseUrl}/api/visitors/${v2.id}/reject`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${resAuth.token}` },
      body: JSON.stringify({ remarks: 'Not expected' }),
    });
    assert.equal(rejRes.status, 200);

    const listRes = await fetch(`${baseUrl}/api/notifications`);
    assert.equal(listRes.status, 200);
    const listJson = await listRes.json();
    assert.equal(listJson.count, 5);
    const types = listJson.notifications.map((n) => n.type);
    assert.ok(types.includes('visitor_request'));
    assert.ok(types.includes('visitor_approved'));
    assert.ok(types.includes('visitor_checkout'));
    assert.ok(types.includes('visitor_rejected'));

    const failedNotif = listJson.notifications.find((n) => n.status === 'failed');
    assert.ok(failedNotif);
    assert.match(failedNotif.error, /Push gateway unreachable/i);

    // 5. Mark notification read
    const readRes = await fetch(`${baseUrl}/api/notifications/${failedNotif.id}/read`, {
      method: 'PATCH',
    });
    assert.equal(readRes.status, 200);
    assert.equal((await readRes.json()).notification.read, true);
  } finally {
    await closeAll();
  }
});

test('security guard module verifies visitors, logs every action with user+timestamp, and reports suspicious activity', async () => {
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
    async function createAndLogin(name, email, phone, role) {
      await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, phone, password: 'Password123', role }),
      });
      const res = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: 'Password123' }),
      });
      return res.json();
    }

    const resAuth = await createAndLogin('Res', 'sres@visora.app', '9911111111', 'resident');
    const guardAuth = await createAndLogin('Guard', 'sguard@visora.app', '9911111112', 'security_guard');

    const v1 = (
      await (
        await fetch(`${baseUrl}/api/visitors`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            visitorName: 'Audit Guest',
            phone: '9876543210',
            flatNumber: 'A-101',
            residentName: 'Res',
            purpose: 'guest',
            checkInNow: false,
          }),
        })
      ).json()
    ).visitor;

    // 1. Resident blocked from security guard endpoints (403)
    const resVerify = await fetch(`${baseUrl}/api/security/verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${resAuth.token}`,
      },
      body: JSON.stringify({ passCode: v1.passCode }),
    });
    assert.equal(resVerify.status, 403);

    // 2. Guard verifies visitor -> audit log recorded with guard email & timestamp
    const guardVerify = await fetch(`${baseUrl}/api/security/verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${guardAuth.token}`,
      },
      body: JSON.stringify({ passCode: v1.passCode }),
    });
    assert.equal(guardVerify.status, 200);
    const verifyJson = await guardVerify.json();
    assert.equal(verifyJson.log.action, 'visitor_verified');
    assert.equal(verifyJson.log.performedBy, 'sguard@visora.app');
    assert.ok(verifyJson.log.timestamp);

    // 3. Guard checks in & reports suspicious activity -> all recorded with guard + timestamp
    await fetch(`${baseUrl}/api/visitors/${v1.id}/check-in`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${guardAuth.token}` },
    });

    const reportRes = await fetch(`${baseUrl}/api/security/suspicious`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${guardAuth.token}`,
      },
      body: JSON.stringify({
        title: 'Tailgating attempt',
        description: 'Unregistered bike followed car at North Gate',
        severity: 'high',
        flatNumber: 'A-101',
      }),
    });
    assert.equal(reportRes.status, 201);
    const reportJson = await reportRes.json();
    assert.equal(reportJson.report.reportedBy, 'sguard@visora.app');
    assert.ok(reportJson.report.createdAt);

    // 4. Verify all security logs are recorded
    const logsRes = await fetch(`${baseUrl}/api/security/logs`, {
      headers: { Authorization: `Bearer ${guardAuth.token}` },
    });
    assert.equal(logsRes.status, 200);
    const logsJson = await logsRes.json();
    assert.equal(logsJson.count, 3); // visitor_verified, gate_checkin, suspicious_report
    for (const log of logsJson.logs) {
      assert.equal(log.performedBy, 'sguard@visora.app');
      assert.ok(log.timestamp);
    }
  } finally {
    await closeAll();
  }
});

test('residents submit complaints/feedback and admins respond and update progress', async () => {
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
    async function createAndLogin(name, email, phone, role) {
      await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, phone, password: 'Password123', role }),
      });
      const res = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: 'Password123' }),
      });
      return res.json();
    }

    const resAuth = await createAndLogin('Res', 'fres@visora.app', '9922222221', 'resident');
    const adminAuth = await createAndLogin('Admin', 'fadmin@visora.app', '9922222222', 'admin');

    // 1. Resident submits complaint
    const createRes = await fetch(`${baseUrl}/api/feedback`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${resAuth.token}`,
      },
      body: JSON.stringify({
        category: 'complaint',
        title: 'North Gate Intercom',
        description: 'Intercom buzzer is not ringing in Flat A-101',
        flatNumber: 'A-101',
      }),
    });
    assert.equal(createRes.status, 201);
    const createJson = await createRes.json();
    assert.equal(createJson.confirmed, true);
    assert.equal(createJson.feedback.status, 'open');

    const fbId = createJson.feedback.id;

    // 2. Resident cannot update complaint progress (403)
    const resRespond = await fetch(`${baseUrl}/api/feedback/${fbId}/respond`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${resAuth.token}`,
      },
      body: JSON.stringify({ status: 'resolved', adminResponse: 'Self close' }),
    });
    assert.equal(resRespond.status, 403);

    // 3. Admin responds and updates progress (200)
    const adminRespond = await fetch(`${baseUrl}/api/feedback/${fbId}/respond`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({
        status: 'resolved',
        adminResponse: 'Technician replaced the intercom relay.',
      }),
    });
    assert.equal(adminRespond.status, 200);
    const adminJson = await adminRespond.json();
    assert.equal(adminJson.confirmed, true);
    assert.equal(adminJson.feedback.status, 'resolved');
    assert.equal(adminJson.feedback.respondedBy, 'fadmin@visora.app');

    // 4. List returns updated status
    const listRes = await fetch(`${baseUrl}/api/feedback`);
    assert.equal(listRes.status, 200);
    const listJson = await listRes.json();
    assert.equal(listJson.count, 1);
    assert.equal(listJson.feedback[0].status, 'resolved');
  } finally {
    await closeAll();
  }
});

test('emergency SOS prevents accidental unconfirmed alerts, returns contacts, and tracks status', async () => {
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
    async function createAndLogin(name, email, phone, role) {
      await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, phone, password: 'Password123', role }),
      });
      const res = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: 'Password123' }),
      });
      return res.json();
    }

    const resAuth = await createAndLogin('Res', 'sosres@visora.app', '9933333331', 'resident');
    const guardAuth = await createAndLogin('Guard', 'sosguard@visora.app', '9933333332', 'security_guard');

    // 1. Unconfirmed SOS is rejected (400) to prevent accidental alerts
    const unconfirmedRes = await fetch(`${baseUrl}/api/sos`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${resAuth.token}`,
      },
      body: JSON.stringify({
        type: 'medical',
        flatNumber: 'A-101',
        confirmedByUser: false,
      }),
    });
    assert.equal(unconfirmedRes.status, 400);

    // 2. Confirmed SOS succeeds (201)
    const sosRes = await fetch(`${baseUrl}/api/sos`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${resAuth.token}`,
      },
      body: JSON.stringify({
        type: 'medical',
        flatNumber: 'A-101',
        message: 'Urgent medical help',
        confirmedByUser: true,
      }),
    });
    assert.equal(sosRes.status, 201);
    const sosJson = await sosRes.json();
    assert.equal(sosJson.confirmed, true);
    assert.equal(sosJson.alert.status, 'active');

    // 3. Guard acknowledges and resolves SOS
    const ackRes = await fetch(`${baseUrl}/api/sos/${sosJson.alert.id}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${guardAuth.token}`,
      },
      body: JSON.stringify({ status: 'acknowledged', responderNotes: 'Guard en route' }),
    });
    assert.equal(ackRes.status, 200);
    assert.equal((await ackRes.json()).alert.status, 'acknowledged');

    // 4. GET /api/sos returns alerts and emergency contacts
    const getSos = await fetch(`${baseUrl}/api/sos`);
    assert.equal(getSos.status, 200);
    const getJson = await getSos.json();
    assert.equal(getJson.count, 1);
    assert.ok(getJson.contacts.length >= 4);
  } finally {
    await closeAll();
  }
});

test('parking management displays available/occupied/reserved counts and allows authorized users to update slots', async () => {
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
    await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Res',
        email: 'parkres@visora.app',
        phone: '9944444441',
        password: 'Password123',
        role: 'resident',
      }),
    });
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'parkres@visora.app', password: 'Password123' }),
    });
    const { token } = await loginRes.json();

    // 1. Initial parking list shows available, occupied, and reserved counts
    const listRes = await fetch(`${baseUrl}/api/parking`);
    assert.equal(listRes.status, 200);
    const listJson = await listRes.json();
    assert.equal(listJson.summary.total, 4);
    assert.equal(listJson.summary.available, 2);
    assert.equal(listJson.summary.occupied, 1);
    assert.equal(listJson.summary.reserved, 1);

    // 2. Unauthenticated update is blocked (401)
    const unauthRes = await fetch(`${baseUrl}/api/parking/P-A1`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'reserved', assignedFlat: 'A-101' }),
    });
    assert.equal(unauthRes.status, 401);

    // 3. Authorized user updates P-A1 to reserved -> saved and reflected in summary
    const updateRes = await fetch(`${baseUrl}/api/parking/P-A1`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        status: 'reserved',
        assignedFlat: 'A-101',
        vehicleNumber: 'TN 37 ZZ 9999',
        notes: 'Reserved for guest',
      }),
    });
    assert.equal(updateRes.status, 200);
    const updateJson = await updateRes.json();
    assert.equal(updateJson.confirmed, true);
    assert.equal(updateJson.slot.status, 'reserved');
    assert.equal(updateJson.slot.assignedFlat, 'A-101');

    const afterRes = await fetch(`${baseUrl}/api/parking`);
    const afterJson = await afterRes.json();
    assert.equal(afterJson.summary.available, 1);
    assert.equal(afterJson.summary.reserved, 2);
  } finally {
    await closeAll();
  }
});

test('generates daily, weekly, and monthly visitor reports with search and CSV export', async () => {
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
    await fetch(`${baseUrl}/api/visitors`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        visitorName: 'Report Guest A',
        phone: '9876543210',
        flatNumber: 'A-101',
        residentName: 'Harini',
        purpose: 'guest',
        entryDate: '2026-12-30T10:00:00.000Z',
        checkInNow: false,
      }),
    });
    await fetch(`${baseUrl}/api/visitors`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        visitorName: 'Report Delivery B',
        phone: '9876543211',
        flatNumber: 'B-202',
        residentName: 'Kumar',
        purpose: 'delivery',
        entryDate: '2026-12-31T10:00:00.000Z',
        checkInNow: true,
      }),
    });

    // Daily report
    const dailyRes = await fetch(`${baseUrl}/api/reports/visitors?period=daily`);
    assert.equal(dailyRes.status, 200);
    const dailyJson = await dailyRes.json();
    assert.equal(dailyJson.report.summary.totalVisitors, 2);
    assert.equal(dailyJson.report.series.length, 2);
    assert.equal(dailyJson.report.byPurpose.guest, 1);
    assert.equal(dailyJson.report.byPurpose.delivery, 1);

    // Weekly report with search filter
    const weeklyRes = await fetch(
      `${baseUrl}/api/reports/visitors?period=weekly&q=${encodeURIComponent('B-202')}`,
    );
    assert.equal(weeklyRes.status, 200);
    const weeklyJson = await weeklyRes.json();
    assert.equal(weeklyJson.report.summary.totalVisitors, 1);
    assert.match(weeklyJson.report.series[0].label, /^Wk /);

    // Monthly report
    const monthlyRes = await fetch(`${baseUrl}/api/reports/visitors?period=monthly`);
    assert.equal(monthlyRes.status, 200);
    const monthlyJson = await monthlyRes.json();
    assert.equal(monthlyJson.report.series[0].label, '2026-12');

    // CSV export
    const csvRes = await fetch(`${baseUrl}/api/reports/visitors?period=daily&format=csv`);
    assert.equal(csvRes.status, 200);
    assert.match(csvRes.headers.get('content-type') || '', /text\/csv/);
    const csvText = await csvRes.text();
    assert.ok(csvText.includes('Pass Code,Visitor Name,Phone'));
    assert.ok(csvText.includes('Report Guest A'));
    assert.ok(csvText.includes('Report Delivery B'));
  } finally {
    await closeAll();
  }
});

test('complete end-to-end Visora lifecycle across auth, visitor, QR, security, feedback, SOS, parking, and reports', async () => {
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
    // 1. Health & DB connected
    const health = await fetch(`${baseUrl}/health`);
    assert.equal(health.status, 200);

    // 2. Register Resident, Guard, Admin & Login all 3
    async function regAndLogin(name, email, phone, role) {
      const reg = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, phone, password: 'Password123', role }),
      });
      assert.equal(reg.status, 201);
      assert.equal((await reg.json()).confirmed, true);

      const login = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: 'Password123' }),
      });
      assert.equal(login.status, 200);
      return login.json();
    }

    const resAuth = await regAndLogin('E2E Resident', 'e2e.res@visora.app', '9000000011', 'resident');
    const guardAuth = await regAndLogin('E2E Guard', 'e2e.guard@visora.app', '9000000012', 'security_guard');
    const adminAuth = await regAndLogin('E2E Admin', 'e2e.admin@visora.app', '9000000013', 'admin');

    // 3. Resident pre-approves visitor -> approves with remarks -> generates unique QR
    const createRes = await fetch(`${baseUrl}/api/visitors`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${resAuth.token}` },
      body: JSON.stringify({
        visitorName: 'E2E Visitor',
        phone: '9876543210',
        flatNumber: 'A-101',
        residentName: 'E2E Resident',
        purpose: 'guest',
        checkInNow: false,
      }),
    });
    assert.equal(createRes.status, 201);
    const visitor = (await createRes.json()).visitor;

    const appRes = await fetch(`${baseUrl}/api/visitors/${visitor.id}/approve`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${resAuth.token}` },
      body: JSON.stringify({ remarks: 'E2E Approved' }),
    });
    assert.equal(appRes.status, 200);
    const approved = (await appRes.json()).visitor;
    assert.match(approved.qrToken, /^VISQR-/);

    // 4. Guard scans QR -> checks in -> checks out -> duration computed
    const qrRes = await fetch(`${baseUrl}/api/visitors/verify-qr`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${guardAuth.token}` },
      body: JSON.stringify({ qrToken: approved.qrToken }),
    });
    assert.equal(qrRes.status, 200);

    const outRes = await fetch(`${baseUrl}/api/visitors/${visitor.id}/check-out`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${guardAuth.token}` },
    });
    assert.equal(outRes.status, 200);
    assert.equal((await outRes.json()).visitor.status, 'checkedOut');

    // 5. Security log, Feedback, SOS, Parking, Reports, and Dashboard Summary all reflect real data
    const logs = await (
      await fetch(`${baseUrl}/api/security/logs`, {
        headers: { Authorization: `Bearer ${guardAuth.token}` },
      })
    ).json();
    assert.ok(logs.count >= 2);

    const fb = await fetch(`${baseUrl}/api/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${resAuth.token}` },
      body: JSON.stringify({
        category: 'suggestion',
        title: 'E2E Suggestion',
        description: 'Add EV charger in Visitor Bay',
      }),
    });
    assert.equal(fb.status, 201);

    const sos = await fetch(`${baseUrl}/api/sos`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${resAuth.token}` },
      body: JSON.stringify({ type: 'security', flatNumber: 'A-101', confirmedByUser: true }),
    });
    assert.equal(sos.status, 201);

    const park = await fetch(`${baseUrl}/api/parking/P-V1`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminAuth.token}` },
      body: JSON.stringify({ status: 'reserved', assignedFlat: 'A-101' }),
    });
    assert.equal(park.status, 200);

    const report = await (await fetch(`${baseUrl}/api/reports/visitors?period=daily`)).json();
    assert.equal(report.report.summary.totalVisitors, 1);
    assert.equal(report.report.summary.checkedOut, 1);

    const summary = await (await fetch(`${baseUrl}/api/dashboard/summary`)).json();
    assert.equal(summary.summary.totalVisitors, 1);
    assert.equal(summary.summary.checkedOut, 1);
  } finally {
    await closeAll();
  }
});
