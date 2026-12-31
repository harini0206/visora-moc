import http from 'node:http';

import { loadConfig } from './config/env.js';
import { MongoConnectionManager } from './db/mongoClient.js';
import { EmailService } from './services/emailService.js';
import { MongoFeedbackStore } from './services/feedbackStore.js';
import { MongoParkingStore } from './services/parkingStore.js';
import { MongoSosStore } from './services/sosStore.js';
import { MongoUserStore } from './services/mongoUserStore.js';
import { MongoVisitorStore } from './services/mongoVisitorStore.js';
import { NotificationService } from './services/notificationService.js';
import { SecurityLogStore } from './services/securityLogStore.js';
import { createRequestHandler } from './app.js';
import { findAvailablePort } from './utils/port.js';

export async function startServer(overrides = {}) {
  const baseConfig = loadConfig();
  const config = {
    ...baseConfig,
    ...overrides,
    mongo: {
      ...baseConfig.mongo,
      ...(overrides.mongo || {}),
    },
  };

  const dbManager = overrides.dbManager || new MongoConnectionManager(config.mongo);
  await dbManager.connect();

  const store = new MongoVisitorStore(dbManager);
  const userStore = new MongoUserStore(dbManager);
  const emailService =
    overrides.emailService || new EmailService({ mode: config.email.mode });
  const notificationService =
    overrides.notificationService || new NotificationService(dbManager);
  const securityLogStore =
    overrides.securityLogStore || new SecurityLogStore(dbManager);
  const feedbackStore =
    overrides.feedbackStore || new MongoFeedbackStore(dbManager);
  const sosStore = overrides.sosStore || new MongoSosStore(dbManager);
  const parkingStore = overrides.parkingStore || new MongoParkingStore(dbManager);

  let activePort = await findAvailablePort(config.port, config.host, {
    strict: config.strictPort,
  });

  const handler = createRequestHandler({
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

  const closeAll = async () => {
    await new Promise((resolve) => server.close(resolve));
    await dbManager.close();
  };

  return { server, config, dbManager, store, port: activePort, closeAll };
}

const isDirectRun = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/'));
if (isDirectRun) {
  startServer()
    .then(({ config, dbManager, port, closeAll }) => {
      const dbStatus = dbManager.getStatus();
      console.log(`Visora backend listening at http://${config.host}:${port} (env=${config.nodeEnv})`);
      console.log(
        `Database status: ${dbStatus.status} (connected=${dbStatus.connected}, db=${dbStatus.dbName})`,
      );
      if (!dbStatus.connected && dbStatus.lastError) {
        console.warn(`Database warning: ${dbStatus.lastError}`);
      }
      console.log(`Health check: http://${config.host}:${port}/health`);

      const shutdown = async (signal) => {
        console.log(`Received ${signal}, shutting down Visora backend...`);
        await closeAll();
        process.exit(0);
      };
      process.on('SIGINT', () => shutdown('SIGINT'));
      process.on('SIGTERM', () => shutdown('SIGTERM'));
    })
    .catch((err) => {
      console.error('Failed to start Visora backend:', err.message);
      process.exit(1);
    });
}
