import { connectDB, disconnectDB } from '../config/db.js';
import logger from '../config/logger.js';
import { startWorkers, stopWorkers } from './runner.js';

async function main() {
  await connectDB();
  await startWorkers();
  logger.info('Worker process ready');

  let shuttingDown = false;
  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'Worker shutting down gracefully');
    try {
      await stopWorkers();
      await disconnectDB();
      process.exit(0);
    } catch (error) {
      logger.error({ err: error }, 'Worker shutdown failed');
      process.exit(1);
    }
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((error) => {
  logger.fatal({ err: error }, 'Worker failed to start');
  process.exit(1);
});
