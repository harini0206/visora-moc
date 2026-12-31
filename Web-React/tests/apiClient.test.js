import test from 'node:test';
import assert from 'node:assert/strict';

import {
  getBaseUrl,
  isValidBaseUrl,
  normalizeBaseUrl,
  setBaseUrl,
} from '../src/config/apiConfig.js';
import {
  requestWithRetry,
  testBackendConnection,
  visoraApi,
} from '../src/services/apiClient.js';
import {
  enqueuePendingAction,
  flushPendingQueue,
  loadPendingQueue,
  savePendingQueue,
} from '../src/services/offlineSync.js';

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

test('registerAccount returns success on 201 and readable conflict on 409', async () => {
  const created = await visoraApi.registerAccount(
    {
      name: 'Harini',
      email: 'harini@example.com',
      phone: '9876543210',
      password: 'Password123',
    },
    {
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            confirmed: true,
            message: 'Account created successfully.',
            user: { id: 'u1', name: 'Harini', email: 'harini@example.com' },
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        ),
    },
  );
  assert.equal(created.confirmed, true);
  assert.equal(created.message, 'Account created successfully.');

  await assert.rejects(
    () =>
      visoraApi.registerAccount(
        {
          name: 'Harini',
          email: 'harini@example.com',
          phone: '9876543210',
          password: 'Password123',
        },
        {
          fetchImpl: async () =>
            new Response(
              JSON.stringify({ message: 'Unconfirmed' }),
              { status: 201, headers: { 'Content-Type': 'application/json' } },
            ),
        },
      ),
    (err) => err.message.includes('did not confirm'),
  );

  await assert.rejects(
    () =>
      visoraApi.registerAccount(
        {
          name: 'Harini',
          email: 'harini@example.com',
          phone: '9876543210',
          password: 'Password123',
        },
        {
          fetchImpl: async () =>
            new Response(
              JSON.stringify({ error: 'An account with this email ID already exists.' }),
              { status: 409, headers: { 'Content-Type': 'application/json' } },
            ),
        },
      ),
    (err) => err.statusCode === 409 && err.message.includes('already exists'),
  );
});

test('loginAccount returns JWT on 200 and readable message on 401', async () => {
  const ok = await visoraApi.loginAccount(
    { email: 'harini@example.com', password: 'Password123' },
    {
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            confirmed: true,
            token: 'jwt.token.value',
            user: { id: 'u1', name: 'Harini', email: 'harini@example.com' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    },
  );
  assert.equal(ok.token, 'jwt.token.value');

  await assert.rejects(
    () =>
      visoraApi.loginAccount(
        { email: 'harini@example.com', password: 'WrongPassword' },
        {
          fetchImpl: async () =>
            new Response(
              JSON.stringify({ error: 'Invalid email or password. Please check your credentials and try again.' }),
              { status: 401, headers: { 'Content-Type': 'application/json' } },
            ),
        },
      ),
    (err) => err.statusCode === 401 && err.message.includes('Invalid email or password'),
  );
});

test('requestPasswordReset handles email failure (503) and resetPassword handles 200', async () => {
  await assert.rejects(
    () =>
      visoraApi.requestPasswordReset('harini@example.com', {
        fetchImpl: async () =>
          new Response(
            JSON.stringify({ error: 'Email service error: SMTP timeout' }),
            { status: 503, headers: { 'Content-Type': 'application/json' } },
          ),
      }),
    (err) => err.statusCode === 503 && err.message.includes('Email service error'),
  );

  const resetOk = await visoraApi.resetPassword(
    { email: 'harini@example.com', token: 'abc', newPassword: 'NewPassword1' },
    {
      fetchImpl: async () =>
        new Response(
          JSON.stringify({ confirmed: true, message: 'Password reset successfully.' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    },
  );
  assert.equal(resetOk.confirmed, true);
});

test('listAdminUsers throws readable 403 error when role lacks permission', async () => {
  await assert.rejects(
    () =>
      visoraApi.listAdminUsers('resident-token', {
        fetchImpl: async () =>
          new Response(
            JSON.stringify({ error: 'Access denied: resident role cannot access admin controls.' }),
            { status: 403, headers: { 'Content-Type': 'application/json' } },
          ),
      }),
    (err) => err.statusCode === 403 && err.message.includes('Access denied'),
  );
});

test('getDashboardSummary returns dynamic counts from backend', async () => {
  const data = await visoraApi.getDashboardSummary({
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          summary: {
            totalVisitors: 12,
            currentlyInside: 4,
            checkedOut: 6,
            pendingApprovals: 2,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
  });
  assert.equal(data.summary.totalVisitors, 12);
  assert.equal(data.summary.currentlyInside, 4);
  assert.equal(data.summary.checkedOut, 6);
  assert.equal(data.summary.pendingApprovals, 2);
});

test('createVisitor requires DB confirmation and saves full entry fields', async () => {
  const res = await visoraApi.createVisitor(
    {
      visitorName: 'Rohan Verma',
      phone: '9876543210',
      residentName: 'Harini S',
      flatNumber: 'A-204',
      purpose: 'guest',
      entryDate: '2026-12-31',
      notes: 'Evening visit',
    },
    {
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            confirmed: true,
            message: 'Visitor entry saved successfully.',
            visitor: {
              id: 'v1',
              visitorName: 'Rohan Verma',
              passCode: 'VIS-1234',
            },
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        ),
    },
  );
  assert.equal(res.confirmed, true);
  assert.equal(res.visitor.passCode, 'VIS-1234');
});

test('approveVisitor and rejectVisitor persist status and optional remarks', async () => {
  const approved = await visoraApi.approveVisitor('v1', 'Allow in', {
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          confirmed: true,
          visitor: { id: 'v1', status: 'approved', approvalRemarks: 'Allow in' },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
  });
  assert.equal(approved.visitor.status, 'approved');
  assert.equal(approved.visitor.approvalRemarks, 'Allow in');

  const rejected = await visoraApi.rejectVisitor('v2', 'Wrong flat', {
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          confirmed: true,
          visitor: { id: 'v2', status: 'rejected', approvalRemarks: 'Wrong flat' },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
  });
  assert.equal(rejected.visitor.status, 'rejected');
  assert.equal(rejected.visitor.approvalRemarks, 'Wrong flat');
});

test('checkInVisitor and checkOutVisitor require DB confirmation and handle 409 duplicate check-in', async () => {
  const out = await visoraApi.checkOutVisitor('v1', {
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          confirmed: true,
          visitor: { id: 'v1', status: 'checkedOut', visitDurationMinutes: 30 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
  });
  assert.equal(out.visitor.visitDurationMinutes, 30);

  await assert.rejects(
    () =>
      visoraApi.checkInVisitor('v1', {
        fetchImpl: async () =>
          new Response(
            JSON.stringify({ error: 'Visitor is already checked in. Duplicate check-in is not allowed.' }),
            { status: 409, headers: { 'Content-Type': 'application/json' } },
          ),
      }),
    (err) => err.statusCode === 409 && err.message.includes('Duplicate check-in'),
  );
});

test('listVisitors passes search, status, fromDate, and toDate query parameters', async () => {
  let requestedUrl = '';
  const data = await visoraApi.listVisitors(
    { q: 'A-204', status: 'checkedOut', fromDate: '2026-12-01', toDate: '2026-12-31' },
    {
      fetchImpl: async (url) => {
        requestedUrl = url;
        return new Response(JSON.stringify({ count: 1, visitors: [{ id: 'v1' }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      },
    },
  );
  assert.equal(data.count, 1);
  assert.ok(requestedUrl.includes('q=A-204'));
  assert.ok(requestedUrl.includes('status=checkedOut'));
  assert.ok(requestedUrl.includes('fromDate=2026-12-01'));
  assert.ok(requestedUrl.includes('toDate=2026-12-31'));
});

test('verifyQrPass confirms valid pass and rejects duplicate/expired passes', async () => {
  const ok = await visoraApi.verifyQrPass('VISQR-ABC123', {
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          confirmed: true,
          message: 'QR pass verified.',
          visitor: { id: 'v1', status: 'checkedIn', qrUsed: true },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
  });
  assert.equal(ok.confirmed, true);

  await assert.rejects(
    () =>
      visoraApi.verifyQrPass('VISQR-ABC123', {
        fetchImpl: async () =>
          new Response(
            JSON.stringify({ error: 'Duplicate QR scan rejected: this QR pass has already been used.' }),
            { status: 409, headers: { 'Content-Type': 'application/json' } },
          ),
      }),
    (err) => err.statusCode === 409 && err.message.includes('Duplicate QR scan'),
  );
});

test('listNotifications and markNotificationRead handle delivery statuses safely', async () => {
  const list = await visoraApi.listNotifications({
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          count: 1,
          notifications: [
            { id: 'n1', type: 'visitor_request', title: 'New Visitor Request', status: 'delivered', read: false },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
  });
  assert.equal(list.count, 1);
  assert.equal(list.notifications[0].status, 'delivered');

  const marked = await visoraApi.markNotificationRead('n1', {
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          confirmed: true,
          notification: { id: 'n1', read: true },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
  });
  assert.equal(marked.notification.read, true);
});

test('security guard API verifies visitors and reports suspicious activity with DB confirmation', async () => {
  const verified = await visoraApi.verifyVisitorGate(
    { passCode: 'VIS-4821' },
    'guard-token',
    {
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            confirmed: true,
            message: 'Verified Aarav Sharma (VIS-4821).',
            visitor: { id: 'v1' },
            log: { action: 'visitor_verified', performedBy: 'guard@visora.app' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    },
  );
  assert.equal(verified.confirmed, true);

  const reported = await visoraApi.reportSuspiciousActivity(
    { title: 'Tailgating', description: 'Bike at gate', severity: 'high' },
    'guard-token',
    {
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            confirmed: true,
            message: 'Suspicious activity reported and logged.',
            report: { id: 'r1', reportedBy: 'guard@visora.app', severity: 'high' },
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        ),
    },
  );
  assert.equal(reported.report.reportedBy, 'guard@visora.app');
});

test('submitFeedback and respondToFeedback track status and admin responses', async () => {
  const created = await visoraApi.submitFeedback(
    { category: 'complaint', title: 'Gate light', description: 'Lamp out at gate' },
    'res-token',
    {
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            confirmed: true,
            feedback: { id: 'fb1', status: 'open', title: 'Gate light' },
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        ),
    },
  );
  assert.equal(created.feedback.status, 'open');

  const updated = await visoraApi.respondToFeedback(
    'fb1',
    { status: 'resolved', adminResponse: 'Replaced bulb' },
    'admin-token',
    {
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            confirmed: true,
            feedback: { id: 'fb1', status: 'resolved', adminResponse: 'Replaced bulb' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    },
  );
  assert.equal(updated.feedback.status, 'resolved');
});

test('triggerSosAlert requires explicit confirmation and tracks status updates', async () => {
  await assert.rejects(
    () => visoraApi.triggerSosAlert({ type: 'medical', confirmedByUser: false }, 'res-token'),
    (err) => err.message.includes('Explicit confirmation is required'),
  );

  const triggered = await visoraApi.triggerSosAlert(
    { type: 'medical', flatNumber: 'A-101', confirmedByUser: true },
    'res-token',
    {
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            confirmed: true,
            message: 'SOS alert submitted successfully.',
            alert: { id: 'sos1', status: 'active', type: 'medical' },
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        ),
    },
  );
  assert.equal(triggered.confirmed, true);
  assert.equal(triggered.alert.status, 'active');
});

test('listParkingSlots and updateParkingSlot return summary and persist changes', async () => {
  const list = await visoraApi.listParkingSlots({
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          summary: { total: 4, available: 2, occupied: 1, reserved: 1 },
          slots: [{ slotId: 'P-A1', status: 'available' }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
  });
  assert.equal(list.summary.available, 2);

  const updated = await visoraApi.updateParkingSlot(
    'P-A1',
    { status: 'occupied', assignedFlat: 'A-101', vehicleNumber: 'TN 37 AA 1111' },
    'user-token',
    {
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            confirmed: true,
            message: 'Parking slot P-A1 updated to occupied.',
            slot: { slotId: 'P-A1', status: 'occupied', assignedFlat: 'A-101' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    },
  );
  assert.equal(updated.confirmed, true);
  assert.equal(updated.slot.status, 'occupied');
});

test('getVisitorReport and getVisitorReportCsvUrl support daily/weekly/monthly, search, and export', async () => {
  let requestedUrl = '';
  const data = await visoraApi.getVisitorReport(
    { period: 'monthly', q: 'A-101' },
    {
      fetchImpl: async (url) => {
        requestedUrl = url;
        return new Response(
          JSON.stringify({
            report: {
              period: 'monthly',
              summary: { totalVisitors: 3, currentlyInside: 1, checkedOut: 2, averageDurationMinutes: 25 },
              series: [{ label: '2026-12', count: 3 }],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      },
    },
  );
  assert.equal(data.report.summary.totalVisitors, 3);
  assert.ok(requestedUrl.includes('period=monthly'));
  assert.ok(requestedUrl.includes('q=A-101'));

  const csvUrl = visoraApi.getVisitorReportCsvUrl({ period: 'weekly', q: 'A-101' });
  assert.ok(csvUrl.includes('period=weekly'));
  assert.ok(csvUrl.includes('format=csv'));
});

test('offlineSync queues pending actions when offline and flushes them when reconnected', async () => {
  const store = {};
  globalThis.window = {
    localStorage: {
      getItem: (k) => store[k] ?? null,
      setItem: (k, v) => {
        store[k] = String(v);
      },
    },
  };

  savePendingQueue([]);
  enqueuePendingAction('createVisitor', {
    body: { visitorName: 'Offline Guest' },
    token: 'tok',
  });
  assert.equal(loadPendingQueue().length, 1);

  let createdCount = 0;
  const result = await flushPendingQueue({
    createVisitor: async () => {
      createdCount += 1;
      return { confirmed: true, visitor: { id: 'v-sync' } };
    },
  });

  assert.equal(result.synced, 1);
  assert.equal(result.remaining, 0);
  assert.equal(createdCount, 1);
  assert.equal(loadPendingQueue().length, 0);
});
