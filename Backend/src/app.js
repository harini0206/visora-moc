import { readJsonBody, sendJson } from './utils/http.js';
import { signJwt, verifyJwt } from './utils/jwt.js';

export function createRequestHandler({
  config,
  dbManager,
  store,
  userStore,
  emailService,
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

      // Guard all visitor and auth API routes when database is disconnected
      if (
        (pathname.startsWith('/api/visitors') || pathname.startsWith('/api/auth')) &&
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
          { sub: user.id, email: user.email, name: user.name },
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

      // List visitors
      if (req.method === 'GET' && pathname === '/api/visitors') {
        const status = url.searchParams.get('status') || undefined;
        const q = url.searchParams.get('q') || undefined;
        const visitors = await store.list({ status, q });
        return sendJson(res, 200, { count: visitors.length, visitors }, corsOrigin);
      }

      // Create visitor
      if (req.method === 'POST' && pathname === '/api/visitors') {
        const body = await readJsonBody(req);
        const created = await store.create(body);
        return sendJson(res, 201, { visitor: created }, corsOrigin);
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
          const removed = await store.remove(id);
          if (!removed) {
            return sendJson(res, 404, { error: 'Visitor not found' }, corsOrigin);
          }
          return sendJson(res, 200, { deleted: true, id }, corsOrigin);
        }
      }

      const actionMatch = pathname.match(/^\/api\/visitors\/([^/]+)\/(check-in|check-out)$/);
      if (actionMatch && req.method === 'PATCH') {
        const id = decodeURIComponent(actionMatch[1]);
        const action = actionMatch[2];
        const updated = action === 'check-in'
          ? await store.checkIn(id)
          : await store.checkOut(id);
        if (!updated) {
          return sendJson(res, 404, { error: 'Visitor not found' }, corsOrigin);
        }
        return sendJson(res, 200, { visitor: updated }, corsOrigin);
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
