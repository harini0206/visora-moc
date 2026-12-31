import { readJsonBody, sendJson } from './utils/http.js';

export function createRequestHandler({ config, store, startedAt = Date.now(), getPort = () => config.port }) {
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

      // Health checks
      if (req.method === 'GET' && (pathname === '/health' || pathname === '/api/health')) {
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
            storage: {
              ok: store.initialized,
              totalVisitors: store.list().length,
            },
          },
          corsOrigin,
        );
      }

      // List visitors
      if (req.method === 'GET' && pathname === '/api/visitors') {
        const status = url.searchParams.get('status') || undefined;
        const q = url.searchParams.get('q') || undefined;
        const visitors = store.list({ status, q });
        return sendJson(res, 200, { count: visitors.length, visitors }, corsOrigin);
      }

      // Create visitor
      if (req.method === 'POST' && pathname === '/api/visitors') {
        const body = await readJsonBody(req);
        const created = await store.create(body);
        return sendJson(res, 201, { visitor: created }, corsOrigin);
      }

      // Single visitor routes: /api/visitors/:id[/check-in|/check-out]
      const singleMatch = pathname.match(/^\/api\/visitors\/([^/]+)$/);
      if (singleMatch) {
        const id = decodeURIComponent(singleMatch[1]);
        if (req.method === 'GET') {
          const visitor = store.findById(id);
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
