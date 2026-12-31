import { hasPermission } from './auth/roles.js';
import { buildVisitorReport, formatVisitorReportCsv } from './services/reportService.js';
import { EMERGENCY_CONTACTS } from './services/sosStore.js';
import { readJsonBody, sendJson } from './utils/http.js';
import { signJwt, verifyJwt } from './utils/jwt.js';

function authenticateRequest(req, secret) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) return null;
  return verifyJwt(token, secret);
}

export function createRequestHandler({
  config,
  dbManager,
  store,
  userStore,
  emailService,
  notificationService,
  securityLogStore,
  feedbackStore,
  sosStore,
  parkingStore,
  startedAt = Date.now(),
  getPort = () => config.port,
}) {
  return async function handleRequest(req, res) {
    const corsOrigin = config.corsOrigin;

    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': corsOrigin,
        'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      });
      res.end();
      return;
    }

    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      const pathname = url.pathname;

      // Health & database status checks (never return 200 when DB is disconnected)
      if (
        req.method === 'GET' &&
        (pathname === '/health' || pathname === '/api/health' || pathname === '/api/db/status')
      ) {
        const dbReachable = await dbManager.ping();
        const dbStatus = dbManager.getStatus();

        if (!dbReachable || !dbStatus.connected) {
          return sendJson(
            res,
            503,
            {
              status: 'degraded',
              service: 'visora-backend',
              env: config.nodeEnv,
              port: getPort(),
              uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
              timestamp: new Date().toISOString(),
              error: 'Database is disconnected',
              database: dbStatus,
            },
            corsOrigin,
          );
        }

        return sendJson(
          res,
          200,
          {
            status: 'ok',
            service: 'visora-backend',
            env: config.nodeEnv,
            port: getPort(),
            uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
            timestamp: new Date().toISOString(),
            database: dbStatus,
          },
          corsOrigin,
        );
      }

      // Guard all visitor, dashboard, notification, security, feedback, sos, auth, and admin API routes when database is disconnected
      if (
        (pathname.startsWith('/api/visitors') ||
          pathname.startsWith('/api/dashboard') ||
          pathname.startsWith('/api/notifications') ||
          pathname.startsWith('/api/security') ||
          pathname.startsWith('/api/feedback') ||
          pathname.startsWith('/api/sos') ||
          pathname.startsWith('/api/parking') ||
          pathname.startsWith('/api/reports') ||
          pathname.startsWith('/api/auth') ||
          pathname.startsWith('/api/admin')) &&
        !dbManager.isConnected()
      ) {
        return sendJson(
          res,
          503,
          {
            error: 'Database is disconnected. Cannot process request.',
            database: dbManager.getStatus(),
          },
          corsOrigin,
        );
      }

      // Create account
      if (req.method === 'POST' && pathname === '/api/auth/register') {
        const body = await readJsonBody(req);
        const user = await userStore.createAccount(body);
        return sendJson(
          res,
          201,
          {
            confirmed: true,
            message: 'Account created successfully.',
            user,
          },
          corsOrigin,
        );
      }

      // Login with email & password -> JWT
      if (req.method === 'POST' && pathname === '/api/auth/login') {
        const body = await readJsonBody(req);
        const user = await userStore.authenticateUser(body);
        const token = signJwt(
          { sub: user.id, email: user.email, name: user.name, role: user.role },
          config.jwt.secret,
          config.jwt.expiresInSeconds,
        );
        return sendJson(
          res,
          200,
          {
            confirmed: true,
            message: 'Signed in successfully.',
            token,
            user,
          },
          corsOrigin,
        );
      }

      // Current authenticated user via Bearer JWT
      if (req.method === 'GET' && pathname === '/api/auth/me') {
        const authHeader = req.headers.authorization || '';
        const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
        let claims;
        try {
          claims = verifyJwt(token, config.jwt.secret);
        } catch {
          return sendJson(
            res,
            401,
            { error: 'Authentication required. Please sign in again.' },
            corsOrigin,
          );
        }
        const user = await userStore.findById(claims.sub);
        if (!user) {
          return sendJson(res, 404, { error: 'User account not found.' }, corsOrigin);
        }
        return sendJson(res, 200, { user }, corsOrigin);
      }

      // Forgot password -> generate expiring token & send email safely
      if (req.method === 'POST' && pathname === '/api/auth/forgot-password') {
        const body = await readJsonBody(req);
        const { user, resetToken, expiresAt } = await userStore.requestPasswordReset(
          body?.email,
          { ttlSeconds: config.jwt.resetTokenTtlSeconds },
        );

        const emailResult = await emailService.sendPasswordResetEmail({
          toEmail: user.email,
          name: user.name,
          resetToken,
          expiresAt,
        });

        if (!emailResult.delivered) {
          await userStore.clearPasswordResetToken(user.id).catch(() => {});
          return sendJson(
            res,
            503,
            {
              error: emailResult.error || 'Unable to send password reset email right now.',
            },
            corsOrigin,
          );
        }

        return sendJson(
          res,
          200,
          {
            confirmed: true,
            message: 'Password reset instructions sent to your email.',
            expiresAt,
            ...(config.nodeEnv !== 'production' && emailService.mode === 'mock'
              ? { devPreviewToken: resetToken }
              : {}),
          },
          corsOrigin,
        );
      }

      // Reset password -> verify token & expiry, update scrypt hash
      if (req.method === 'POST' && pathname === '/api/auth/reset-password') {
        const body = await readJsonBody(req);
        const user = await userStore.resetPassword({
          email: body?.email,
          token: body?.token,
          newPassword: body?.newPassword,
        });
        return sendJson(
          res,
          200,
          {
            confirmed: true,
            message: 'Password reset successfully. You can now sign in.',
            user,
          },
          corsOrigin,
        );
      }

      // Dashboard summary from live MongoDB data
      if (req.method === 'GET' && pathname === '/api/dashboard/summary') {
        const summary = await store.getDashboardSummary();
        return sendJson(res, 200, { summary }, corsOrigin);
      }

      // Visitor Reports (daily, weekly, monthly + search + CSV/JSON export)
      if (req.method === 'GET' && pathname === '/api/reports/visitors') {
        const period = url.searchParams.get('period') || 'daily';
        const q = url.searchParams.get('q') || '';
        const format = (url.searchParams.get('format') || 'json').toLowerCase();

        const allRecords = await store.list();
        const report = buildVisitorReport(allRecords, { period, q });

        if (format === 'csv') {
          const csv = formatVisitorReportCsv(report);
          res.writeHead(200, {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': 'attachment; filename="visora-visitor-report.csv"',
            'Content-Length': Buffer.byteLength(csv),
            'Access-Control-Allow-Origin': corsOrigin,
          });
          res.end(csv);
          return;
        }

        return sendJson(res, 200, { report }, corsOrigin);
      }

      // Notifications
      if (req.method === 'GET' && pathname === '/api/notifications') {
        const unreadOnly = url.searchParams.get('unreadOnly') === 'true';
        const notifications = notificationService
          ? await notificationService.list({ unreadOnly })
          : [];
        return sendJson(res, 200, { count: notifications.length, notifications }, corsOrigin);
      }

      const notifReadMatch = pathname.match(/^\/api\/notifications\/([^/]+)\/read$/);
      if (notifReadMatch && req.method === 'PATCH') {
        const updated = notificationService
          ? await notificationService.markRead(decodeURIComponent(notifReadMatch[1]))
          : null;
        if (!updated) {
          return sendJson(res, 404, { error: 'Notification not found' }, corsOrigin);
        }
        return sendJson(res, 200, { confirmed: true, notification: updated }, corsOrigin);
      }

      // List visitors (with status, search query, and date filters)
      if (req.method === 'GET' && pathname === '/api/visitors') {
        const status = url.searchParams.get('status') || undefined;
        const q = url.searchParams.get('q') || undefined;
        const fromDate = url.searchParams.get('fromDate') || undefined;
        const toDate = url.searchParams.get('toDate') || undefined;
        const visitors = await store.list({ status, q, fromDate, toDate });
        return sendJson(res, 200, { count: visitors.length, visitors }, corsOrigin);
      }

      // Parking Management routes (/api/parking)
      if (pathname.startsWith('/api/parking')) {
        if (req.method === 'GET' && pathname === '/api/parking') {
          const status = url.searchParams.get('status') || undefined;
          const result = parkingStore
            ? await parkingStore.list({ status })
            : { summary: { total: 0, available: 0, occupied: 0, reserved: 0 }, slots: [] };
          return sendJson(res, 200, result, corsOrigin);
        }

        const slotMatch = pathname.match(/^\/api\/parking\/([^/]+)$/);
        if (slotMatch && req.method === 'PATCH') {
          let claims = null;
          try {
            claims = authenticateRequest(req, config.jwt.secret);
          } catch {
            claims = null;
          }
          if (!claims) {
            return sendJson(
              res,
              401,
              { error: 'Authentication required to update parking spaces.' },
              corsOrigin,
            );
          }
          const role = claims.role || 'resident';
          if (!hasPermission(role, 'parking:update')) {
            return sendJson(
              res,
              403,
              { error: `Access denied: ${role} role cannot update parking spaces.` },
              corsOrigin,
            );
          }
          const body = await readJsonBody(req);
          const updated = await parkingStore.updateSlot(decodeURIComponent(slotMatch[1]), {
            status: body?.status,
            vehicleNumber: body?.vehicleNumber,
            assignedFlat: body?.assignedFlat,
            notes: body?.notes,
            updatedBy: claims.email || claims.name || claims.sub || 'user',
          });
          if (!updated) {
            return sendJson(res, 404, { error: 'Parking slot not found.' }, corsOrigin);
          }
          return sendJson(
            res,
            200,
            {
              confirmed: true,
              message: `Parking slot ${updated.slotId} updated to ${updated.status}.`,
              slot: updated,
            },
            corsOrigin,
          );
        }
      }

      // Emergency SOS routes (/api/sos)
      if (pathname.startsWith('/api/sos')) {
        if (req.method === 'GET' && pathname === '/api/sos') {
          const alerts = sosStore ? await sosStore.list() : [];
          return sendJson(
            res,
            200,
            { count: alerts.length, alerts, contacts: EMERGENCY_CONTACTS },
            corsOrigin,
          );
        }

        let claims = null;
        try {
          claims = authenticateRequest(req, config.jwt.secret);
        } catch {
          claims = null;
        }
        if (!claims) {
          return sendJson(
            res,
            401,
            { error: 'Authentication required for SOS emergency actions.' },
            corsOrigin,
          );
        }
        const role = claims.role || 'resident';
        const actor = claims.email || claims.name || claims.sub || 'resident';

        if (req.method === 'POST' && pathname === '/api/sos') {
          const body = await readJsonBody(req);
          const alert = await sosStore.trigger({
            type: body?.type,
            message: body?.message,
            flatNumber: body?.flatNumber,
            confirmedByUser: body?.confirmedByUser,
            triggeredBy: actor,
            triggeredByRole: role,
          });
          if (securityLogStore) {
            await securityLogStore.recordAction({
              action: 'sos_triggered',
              flatNumber: alert.flatNumber,
              details: `SOS [${alert.type.toUpperCase()}] ${alert.message || 'Emergency alert'}`,
              performedBy: actor,
              performedByRole: role,
            });
          }
          if (notificationService) {
            await notificationService.notify({
              type: 'sos_alert',
              title: `SOS Emergency (${alert.type.toUpperCase()})`,
              message: `${actor} triggered SOS${alert.flatNumber ? ` at Flat ${alert.flatNumber}` : ''}`,
              flatNumber: alert.flatNumber,
            });
          }
          return sendJson(
            res,
            201,
            {
              confirmed: true,
              message: 'SOS alert submitted successfully. Security has been notified.',
              alert,
            },
            corsOrigin,
          );
        }

        const sosStatusMatch = pathname.match(/^\/api\/sos\/([^/]+)\/status$/);
        if (sosStatusMatch && req.method === 'PATCH') {
          if (!hasPermission(role, 'sos:manage')) {
            return sendJson(
              res,
              403,
              { error: `Access denied: ${role} role cannot update SOS alert status.` },
              corsOrigin,
            );
          }
          const body = await readJsonBody(req);
          const updated = await sosStore.updateStatus(decodeURIComponent(sosStatusMatch[1]), {
            status: body?.status,
            responderNotes: body?.responderNotes,
            respondedBy: actor,
          });
          if (!updated) {
            return sendJson(res, 404, { error: 'SOS alert not found.' }, corsOrigin);
          }
          return sendJson(
            res,
            200,
            {
              confirmed: true,
              message: `SOS alert marked as ${updated.status}.`,
              alert: updated,
            },
            corsOrigin,
          );
        }
      }

      // Complaints & Feedback routes (/api/feedback)
      if (pathname.startsWith('/api/feedback')) {
        if (req.method === 'GET' && pathname === '/api/feedback') {
          const status = url.searchParams.get('status') || undefined;
          const category = url.searchParams.get('category') || undefined;
          const items = feedbackStore ? await feedbackStore.list({ status, category }) : [];
          return sendJson(res, 200, { count: items.length, feedback: items }, corsOrigin);
        }

        let claims = null;
        try {
          claims = authenticateRequest(req, config.jwt.secret);
        } catch {
          claims = null;
        }
        if (!claims) {
          return sendJson(
            res,
            401,
            { error: 'Authentication required for complaint/feedback actions.' },
            corsOrigin,
          );
        }
        const role = claims.role || 'resident';
        const actor = claims.email || claims.name || claims.sub || 'resident';

        if (req.method === 'POST' && pathname === '/api/feedback') {
          const body = await readJsonBody(req);
          const created = await feedbackStore.create({
            category: body?.category,
            title: body?.title,
            description: body?.description,
            flatNumber: body?.flatNumber,
            submittedBy: actor,
            submittedByRole: role,
          });
          return sendJson(
            res,
            201,
            {
              confirmed: true,
              message: 'Submitted successfully. You can track its status here.',
              feedback: created,
            },
            corsOrigin,
          );
        }

        const respondMatch = pathname.match(/^\/api\/feedback\/([^/]+)\/respond$/);
        if (respondMatch && req.method === 'PATCH') {
          if (!hasPermission(role, 'feedback:manage')) {
            return sendJson(
              res,
              403,
              { error: `Access denied: ${role} role cannot update complaint/feedback progress.` },
              corsOrigin,
            );
          }
          const body = await readJsonBody(req);
          const updated = await feedbackStore.respond(decodeURIComponent(respondMatch[1]), {
            status: body?.status,
            adminResponse: body?.adminResponse,
            respondedBy: actor,
          });
          if (!updated) {
            return sendJson(res, 404, { error: 'Complaint/feedback record not found.' }, corsOrigin);
          }
          return sendJson(
            res,
            200,
            {
              confirmed: true,
              message: 'Complaint/feedback progress updated.',
              feedback: updated,
            },
            corsOrigin,
          );
        }
      }

      // Security Guard module routes (/api/security/*)
      if (pathname.startsWith('/api/security')) {
        let claims = null;
        try {
          claims = authenticateRequest(req, config.jwt.secret);
        } catch {
          claims = null;
        }
        if (!claims) {
          return sendJson(
            res,
            401,
            { error: 'Authentication required for security guard operations.' },
            corsOrigin,
          );
        }
        const role = claims.role || 'resident';
        const actor = claims.email || claims.name || claims.sub || 'guard';

        if (req.method === 'GET' && pathname === '/api/security/logs') {
          if (!hasPermission(role, 'security:monitor')) {
            return sendJson(
              res,
              403,
              { error: `Access denied: ${role} role cannot view security logs.` },
              corsOrigin,
            );
          }
          const logs = securityLogStore ? await securityLogStore.listLogs() : [];
          return sendJson(res, 200, { count: logs.length, logs }, corsOrigin);
        }

        if (req.method === 'POST' && pathname === '/api/security/verify') {
          if (!hasPermission(role, 'security:verify')) {
            return sendJson(
              res,
              403,
              { error: `Access denied: ${role} role cannot verify visitors.` },
              corsOrigin,
            );
          }
          const body = await readJsonBody(req);
          const passCode = typeof body?.passCode === 'string' ? body.passCode.trim().toUpperCase() : '';
          const visitorId = typeof body?.visitorId === 'string' ? body.visitorId.trim() : '';
          const all = await store.list();
          const target = all.find(
            (v) =>
              (visitorId && v.id === visitorId) ||
              (passCode && v.passCode.toUpperCase() === passCode),
          );
          if (!target) {
            return sendJson(res, 404, { error: 'Visitor pass not found for verification.' }, corsOrigin);
          }
          const log = securityLogStore
            ? await securityLogStore.recordAction({
                action: 'visitor_verified',
                visitorId: target.id,
                visitorName: target.visitorName,
                flatNumber: target.flatNumber,
                details: `Verified ${target.passCode} (${target.status})`,
                performedBy: actor,
                performedByRole: role,
              })
            : null;
          return sendJson(
            res,
            200,
            {
              confirmed: true,
              message: `Verified ${target.visitorName} (${target.passCode}).`,
              visitor: target,
              log,
            },
            corsOrigin,
          );
        }

        if (req.method === 'GET' && pathname === '/api/security/suspicious') {
          if (!hasPermission(role, 'security:monitor')) {
            return sendJson(
              res,
              403,
              { error: `Access denied: ${role} role cannot view suspicious reports.` },
              corsOrigin,
            );
          }
          const reports = securityLogStore ? await securityLogStore.listSuspiciousReports() : [];
          return sendJson(res, 200, { count: reports.length, reports }, corsOrigin);
        }

        if (req.method === 'POST' && pathname === '/api/security/suspicious') {
          if (!hasPermission(role, 'security:report')) {
            return sendJson(
              res,
              403,
              { error: `Access denied: ${role} role cannot report suspicious activity.` },
              corsOrigin,
            );
          }
          const body = await readJsonBody(req);
          const report = await securityLogStore.reportSuspicious({
            title: body?.title,
            description: body?.description,
            severity: body?.severity,
            flatNumber: body?.flatNumber,
            visitorId: body?.visitorId,
            reportedBy: actor,
            reportedByRole: role,
          });
          return sendJson(
            res,
            201,
            {
              confirmed: true,
              message: 'Suspicious activity reported and logged.',
              report,
            },
            corsOrigin,
          );
        }
      }

      // Admin-only routes: /api/admin/users and /api/admin/users/:id/role
      if (pathname.startsWith('/api/admin')) {
        let claims;
        try {
          claims = authenticateRequest(req, config.jwt.secret);
        } catch {
          claims = null;
        }
        if (!claims) {
          return sendJson(res, 401, { error: 'Authentication required. Please sign in.' }, corsOrigin);
        }
        const role = claims.role || 'resident';
        if (!hasPermission(role, 'admin:users')) {
          return sendJson(
            res,
            403,
            { error: `Access denied: ${role} role cannot access admin controls.` },
            corsOrigin,
          );
        }
        if (req.method === 'GET' && pathname === '/api/admin/users') {
          const users = await userStore.listUsers();
          return sendJson(res, 200, { count: users.length, users }, corsOrigin);
        }
        const roleMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)\/role$/);
        if (roleMatch && req.method === 'PATCH') {
          const body = await readJsonBody(req);
          const updated = await userStore.updateUserRole(
            decodeURIComponent(roleMatch[1]),
            body?.role,
          );
          if (!updated) {
            return sendJson(res, 404, { error: 'User account not found.' }, corsOrigin);
          }
          return sendJson(res, 200, { user: updated }, corsOrigin);
        }
      }

      // Create visitor (if resident attempts immediate walk-in check-in, require guard/admin)
      if (req.method === 'POST' && pathname === '/api/visitors') {
        const body = await readJsonBody(req);
        let claims = null;
        try {
          claims = authenticateRequest(req, config.jwt.secret);
        } catch {
          return sendJson(res, 401, { error: 'Invalid authentication token.' }, corsOrigin);
        }
        if (claims && body?.checkInNow === true && !hasPermission(claims.role, 'visitors:create_walkin')) {
          return sendJson(
            res,
            403,
            { error: 'Access denied: only security guards or admins can check in walk-in visitors.' },
            corsOrigin,
          );
        }
        const created = await store.create(body);
        const notification = notificationService
          ? await notificationService.notify({
              type: 'visitor_request',
              title: 'New Visitor Request',
              message: `${created.visitorName} (${created.purpose}) for Flat ${created.flatNumber}`,
              visitorId: created.id,
              flatNumber: created.flatNumber,
            })
          : null;
        return sendJson(
          res,
          201,
          {
            confirmed: true,
            message: 'Visitor entry saved successfully.',
            visitor: created,
            notification,
          },
          corsOrigin,
        );
      }

      // Verify & consume single-use QR pass (guard/admin)
      if (req.method === 'POST' && pathname === '/api/visitors/verify-qr') {
        let claims = null;
        try {
          claims = authenticateRequest(req, config.jwt.secret);
        } catch {
          claims = null;
        }
        if (!claims) {
          return sendJson(
            res,
            401,
            { error: 'Authentication required to verify QR passes.' },
            corsOrigin,
          );
        }
        if (!hasPermission(claims.role || 'resident', 'visitors:checkin')) {
          return sendJson(
            res,
            403,
            { error: `Access denied: ${claims.role} role cannot verify gate QR passes.` },
            corsOrigin,
          );
        }
        const body = await readJsonBody(req);
        const verified = await store.verifyQrPass(body?.qrToken);
        if (securityLogStore) {
          await securityLogStore.recordAction({
            action: 'qr_verified_checkin',
            visitorId: verified.id,
            visitorName: verified.visitorName,
            flatNumber: verified.flatNumber,
            details: `QR verified: ${verified.qrToken}`,
            performedBy: claims.email || claims.name || claims.sub || 'guard',
            performedByRole: claims.role || 'security_guard',
          });
        }
        return sendJson(
          res,
          200,
          {
            confirmed: true,
            message: `QR pass verified. ${verified.visitorName} checked in.`,
            visitor: verified,
          },
          corsOrigin,
        );
      }

      // Single visitor routes: /api/visitors/:id
      const singleMatch = pathname.match(/^\/api\/visitors\/([^/]+)$/);
      if (singleMatch) {
        const id = decodeURIComponent(singleMatch[1]);
        if (req.method === 'GET') {
          const visitor = await store.findById(id);
          if (!visitor) {
            return sendJson(res, 404, { error: 'Visitor not found' }, corsOrigin);
          }
          return sendJson(res, 200, { visitor }, corsOrigin);
        }
        if (req.method === 'DELETE') {
          let claims = null;
          try {
            claims = authenticateRequest(req, config.jwt.secret);
          } catch {
            claims = null;
          }
          if (!claims) {
            return sendJson(res, 401, { error: 'Authentication required to delete visitor logs.' }, corsOrigin);
          }
          if (!hasPermission(claims.role || 'resident', 'visitors:delete')) {
            return sendJson(
              res,
              403,
              { error: `Access denied: ${claims.role} role cannot delete visitor records.` },
              corsOrigin,
            );
          }
          const removed = await store.remove(id);
          if (!removed) {
            return sendJson(res, 404, { error: 'Visitor not found' }, corsOrigin);
          }
          return sendJson(res, 200, { deleted: true, id }, corsOrigin);
        }
      }

      const approvalMatch = pathname.match(/^\/api\/visitors\/([^/]+)\/(approve|reject)$/);
      if (approvalMatch && req.method === 'PATCH') {
        let claims = null;
        try {
          claims = authenticateRequest(req, config.jwt.secret);
        } catch {
          claims = null;
        }
        if (!claims) {
          return sendJson(
            res,
            401,
            { error: 'Authentication required to approve or reject visitor requests.' },
            corsOrigin,
          );
        }
        const action = approvalMatch[2];
        const permission = action === 'approve' ? 'visitors:approve' : 'visitors:reject';
        if (!hasPermission(claims.role || 'resident', permission)) {
          return sendJson(
            res,
            403,
            { error: `Access denied: ${claims.role} role cannot ${action} visitor requests.` },
            corsOrigin,
          );
        }
        const body = await readJsonBody(req);
        const id = decodeURIComponent(approvalMatch[1]);
        const decidedBy = claims.email || claims.sub || '';
        const updated = action === 'approve'
          ? await store.approve(id, { remarks: body?.remarks, decidedBy })
          : await store.reject(id, { remarks: body?.remarks, decidedBy });
        if (!updated) {
          return sendJson(res, 404, { error: 'Visitor not found' }, corsOrigin);
        }
        if (securityLogStore) {
          await securityLogStore.recordAction({
            action: action === 'check-in' ? 'gate_checkin' : 'gate_checkout',
            visitorId: updated.id,
            visitorName: updated.visitorName,
            flatNumber: updated.flatNumber,
            details: action === 'check-in'
              ? `Checked in (${updated.passCode})`
              : `Checked out (${updated.visitDurationMinutes ?? 0}m)`,
            performedBy: claims.email || claims.name || claims.sub || 'guard',
            performedByRole: claims.role || 'security_guard',
          });
        }
        const notification = notificationService
          ? await notificationService.notify({
              type: action === 'approve' ? 'visitor_approved' : 'visitor_rejected',
              title: action === 'approve' ? 'Visitor Approved' : 'Visitor Rejected',
              message: `${updated.visitorName} (Flat ${updated.flatNumber}) was ${action === 'approve' ? 'approved' : 'rejected'}.`,
              visitorId: updated.id,
              flatNumber: updated.flatNumber,
            })
          : null;
        return sendJson(
          res,
          200,
          {
            confirmed: true,
            message: action === 'approve'
              ? 'Visitor request approved.'
              : 'Visitor request rejected.',
            visitor: updated,
            notification,
          },
          corsOrigin,
        );
      }

      const actionMatch = pathname.match(/^\/api\/visitors\/([^/]+)\/(check-in|check-out)$/);
      if (actionMatch && req.method === 'PATCH') {
        let claims = null;
        try {
          claims = authenticateRequest(req, config.jwt.secret);
        } catch {
          claims = null;
        }
        if (!claims) {
          return sendJson(res, 401, { error: 'Authentication required for gate check-in/out.' }, corsOrigin);
        }
        const permission = actionMatch[2] === 'check-in' ? 'visitors:checkin' : 'visitors:checkout';
        if (!hasPermission(claims.role || 'resident', permission)) {
          return sendJson(
            res,
            403,
            { error: `Access denied: ${claims.role} role cannot perform gate ${actionMatch[2]}.` },
            corsOrigin,
          );
        }
        const id = decodeURIComponent(actionMatch[1]);
        const action = actionMatch[2];
        const updated = action === 'check-in'
          ? await store.checkIn(id)
          : await store.checkOut(id);
        if (!updated) {
          return sendJson(res, 404, { error: 'Visitor not found' }, corsOrigin);
        }
        if (securityLogStore) {
          await securityLogStore.recordAction({
            action: action === 'check-in' ? 'gate_checkin' : 'gate_checkout',
            visitorId: updated.id,
            visitorName: updated.visitorName,
            flatNumber: updated.flatNumber,
            details: action === 'check-in'
              ? `Checked in (${updated.passCode})`
              : `Checked out (${updated.visitDurationMinutes ?? 0}m)`,
            performedBy: claims.email || claims.name || claims.sub || 'guard',
            performedByRole: claims.role || 'security_guard',
          });
        }
        const notification =
          action === 'check-out' && notificationService
            ? await notificationService.notify({
                type: 'visitor_checkout',
                title: 'Visitor Checked Out',
                message: `${updated.visitorName} checked out from Flat ${updated.flatNumber} (${updated.visitDurationMinutes ?? 0}m).`,
                visitorId: updated.id,
                flatNumber: updated.flatNumber,
              })
            : null;
        return sendJson(
          res,
          200,
          {
            confirmed: true,
            message: action === 'check-in' ? 'Visitor checked in.' : 'Visitor checked out.',
            visitor: updated,
            ...(notification ? { notification } : {}),
          },
          corsOrigin,
        );
      }

      return sendJson(
        res,
        404,
        { error: 'Route not found', method: req.method, path: pathname },
        corsOrigin,
      );
    } catch (err) {
      const statusCode = Number.isInteger(err?.statusCode) ? err.statusCode : 500;
      const message = statusCode === 500 ? 'Internal server error' : err.message;
      return sendJson(res, statusCode, { error: message }, corsOrigin);
    }
  };
}
