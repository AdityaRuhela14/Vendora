import http from 'node:http';
import app from './app.js';
import env from './config/env.js';
import logger from './config/logger.js';
import { connectDB, disconnectDB } from './config/db.js';
import { closeRedis } from './config/redis.js';
import { initSocket, closeSocket } from './sockets/index.js';
import { startWorkers, stopWorkers } from './workers/runner.js';
import { closeQueues } from './jobs/queues.js';
import { getPaymentProvider } from './services/payments/provider.js';
import { getSettings } from './services/settingsService.js';

async function main() {
  await connectDB();
  try {
    await getSettings();
  } catch (error) {
    logger.warn({ err: error.message }, 'Could not initialise default settings');
  }

  const server = http.createServer(app);
  await initSocket(server);

  let inlineWorkers = false;
  if (env.INLINE_WORKERS) {
    await startWorkers({ enableSweeper: env.ENABLE_SWEEPER });
    inlineWorkers = true;
  }

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(env.PORT, () => resolve());
  });

  const provider = getPaymentProvider();
  logger.info(
    {
      port: env.PORT,
      env: env.NODE_ENV,
      paymentProvider: provider.name,
      paymentConfigured: provider.isConfigured(),
      mockPayments: Boolean(provider.isMock),
      inlineWorkers,
      storage: env.STORAGE_DRIVER,
    },
    `Vendora API listening on http://localhost:${env.PORT}`,
  );

  let shuttingDown = false;
  async function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'Shutting down gracefully');
    const force = setTimeout(() => process.exit(1), 15_000);
    force.unref();
    try {
      await new Promise((resolve) => server.close(resolve));
      await closeSocket();
      if (inlineWorkers) await stopWorkers();
      await closeQueues();
      await closeRedis();
      await disconnectDB();
      clearTimeout(force);
      process.exit(0);
    } catch (error) {
      logger.error({ err: error }, 'Graceful shutdown failed');
      process.exit(1);
    }
  }
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('unhandledRejection', (reason) => logger.error({ err: reason }, 'Unhandled promise rejection'));
}

main().catch((error) => {
  logger.fatal({ err: error }, 'Server failed to start');
  process.exit(1);
});
