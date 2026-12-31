import http from 'node:http';

import { loadConfig } from './config/env.js';
import { VisitorStore } from './services/visitorStore.js';
import { createRequestHandler } from './app.js';
import { findAvailablePort } from './utils/port.js';

export async function startServer(overrides = {}) {
  const config = { ...loadConfig(), ...overrides };
  const store = new VisitorStore(config.dataFile);
  await store.init();

  let activePort = await findAvailablePort(config.port, config.host, {
    strict: config.strictPort,
  });

  const handler = createRequestHandler({
    config,
    store,
    getPort: () => activePort,
  });

  const server = http.createServer((req, res) => {
    handler(req, res);
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(activePort, config.host, () => {
      activePort = server.address().port;
      resolve();
    });
  });

  return { server, config, store, port: activePort };
}

const isDirectRun = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/'));
if (isDirectRun) {
  startServer()
    .then(({ server, config, port }) => {
      console.log(`Visora backend listening at http://${config.host}:${port} (env=${config.nodeEnv})`);
      console.log(`Health check: http://${config.host}:${port}/health`);

      const shutdown = (signal) => {
        console.log(`Received ${signal}, shutting down Visora backend...`);
        server.close(() => process.exit(0));
      };
      process.on('SIGINT', () => shutdown('SIGINT'));
      process.on('SIGTERM', () => shutdown('SIGTERM'));
    })
    .catch((err) => {
      console.error('Failed to start Visora backend:', err.message);
      process.exit(1);
    });
}
