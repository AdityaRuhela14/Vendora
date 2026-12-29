import { Worker } from 'bullmq';
import env from '../config/env.js';
import logger from '../config/logger.js';
import { createRedis } from '../config/redis.js';
import { QUEUE_NAMES, enqueueReservationSweep, closeQueues } from '../jobs/queues.js';
import {
  processReservationExpire,
  processReservationSweep,
  processOutboxRelay,
  processEmailJob,
  processNotificationDispatch,
} from '../jobs/processors.js';
import { closeEmitter } from '../sockets/emitter.js';

const workerConnections = [];
const workers = [];
let sweepTimer = null;

export async function startWorkers({ enableSweeper = env.ENABLE_SWEEPER } = {}) {
  const processors = {
    [QUEUE_NAMES.maintenance]: async (job) => {
      switch (job.name) {
        case 'reservation.expire':
          return processReservationExpire(job);
        case 'reservation.sweep':
          return processReservationSweep(job);
        case 'outbox.relay':
          return processOutboxRelay(job);
        default:
          throw new Error(`Unknown maintenance job: ${job.name}`);
      }
    },
    [QUEUE_NAMES.emails]: processEmailJob,
    [QUEUE_NAMES.notifications]: processNotificationDispatch,
  };

  for (const [queueName, processor] of Object.entries(processors)) {
    const connection = createRedis({ forBull: true, lazy: false });
    workerConnections.push(connection);
    const worker = new Worker(queueName, processor, {
      connection,
      concurrency: queueName === QUEUE_NAMES.emails ? 5 : 3,
    });
    worker.on('failed', (job, error) => {
      logger.error({ queue: queueName, jobId: job?.id, jobName: job?.name, attemptsMade: job?.attemptsMade, err: error.message }, 'Background job failed');
    });
    worker.on('error', (error) => logger.warn({ queue: queueName, err: error.message }, 'Worker error'));
    workers.push(worker);
  }

  if (enableSweeper) {
    const tick = () => enqueueReservationSweep().catch((error) => logger.warn({ err: error.message }, 'Sweep enqueue failed'));
    const intervalMs = Number(process.env.SWEEPER_INTERVAL_MS || 30_000);
    sweepTimer = setInterval(tick, intervalMs);
    sweepTimer.unref?.();
    // Run shortly after startup so crashes are recovered promptly.
    setTimeout(tick, 1500).unref?.();
  }

  logger.info({ queues: Object.values(QUEUE_NAMES), sweeper: enableSweeper }, 'Vendora workers started');
  return workers;
}

export async function stopWorkers() {
  if (sweepTimer) clearInterval(sweepTimer);
  sweepTimer = null;
  await Promise.allSettled(workers.map((w) => w.close()));
  workers.length = 0;
  for (const c of workerConnections) c.disconnect();
  workerConnections.length = 0;
  await closeQueues();
  await closeEmitter();
}
