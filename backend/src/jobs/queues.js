import { Queue } from 'bullmq';
import env from '../config/env.js';
import { createRedis } from '../config/redis.js';
import logger from '../config/logger.js';

export const QUEUE_NAMES = {
  maintenance: 'vendora-maintenance',
  notifications: 'vendora-notifications',
  emails: 'vendora-emails',
};

const queues = new Map();
let connection = null;

function queuesEnabled() {
  return !(env.isTest && process.env.ENABLE_QUEUES_IN_TEST !== 'true');
}

function getConnection() {
  if (!connection) connection = createRedis({ forBull: true });
  return connection;
}

export function getQueue(name) {
  if (!queues.has(name)) queues.set(name, new Queue(name, { connection: getConnection() }));
  return queues.get(name);
}

export function queueOptions(jobId, extra = {}) {
  return {
    jobId,
    attempts: 5,
    backoff: { type: 'exponential', delay: 3000 },
    removeOnComplete: { age: 24 * 3600, count: 1000 },
    removeOnFail: { age: 7 * 24 * 3600, count: 5000 },
    ...extra,
  };
}

/** Best-effort enqueue: failures are logged; the worker sweeper is the durable fallback. */
export async function enqueueReservationExpiry(orderId, delayMs) {
  if (!queuesEnabled()) return null;
  try {
    return await getQueue(QUEUE_NAMES.maintenance).add(
      'reservation.expire',
      { orderId: String(orderId) },
      queueOptions(`expire-${orderId}`, { delay: Math.max(0, delayMs), attempts: 3 }),
    );
  } catch (error) {
    logger.warn({ err: error.message, orderId }, 'Unable to enqueue reservation expiry');
    return null;
  }
}

export async function enqueueOutboxRelay() {
  if (!queuesEnabled()) return null;
  try {
    return await getQueue(QUEUE_NAMES.maintenance).add('outbox.relay', {}, queueOptions(`relay-${Date.now()}`, { attempts: 3, removeOnComplete: { age: 3600, count: 100 } }));
  } catch (error) {
    logger.warn({ err: error.message }, 'Unable to enqueue outbox relay');
    return null;
  }
}

export async function enqueueReservationSweep() {
  if (!queuesEnabled()) return null;
  try {
    return await getQueue(QUEUE_NAMES.maintenance).add('reservation.sweep', {}, queueOptions(`sweep-${Math.floor(Date.now() / 1000)}`, { attempts: 1, removeOnComplete: { age: 300, count: 20 } }));
  } catch (error) {
    logger.warn({ err: error.message }, 'Unable to enqueue reservation sweep');
    return null;
  }
}

export async function closeQueues() {
  await Promise.allSettled([...queues.values()].map((q) => q.close()));
  queues.clear();
  if (connection) {
    connection.disconnect();
    connection = null;
  }
}

export async function queueHealth() {
  const out = {};
  for (const [key, name] of Object.entries(QUEUE_NAMES)) {
    try {
      const counts = await getQueue(name).getJobCounts('waiting', 'active', 'completed', 'failed', 'delayed');
      out[key] = counts;
    } catch (error) {
      out[key] = { error: error.message };
    }
  }
  return out;
}

export async function listFailedJobs(limit = 20) {
  const results = [];
  for (const [key, name] of Object.entries(QUEUE_NAMES)) {
    try {
      const jobs = await getQueue(name).getFailed(0, limit - 1);
      for (const job of jobs) {
        results.push({ queue: key, id: job.id, name: job.name, attemptsMade: job.attemptsMade, failedReason: job.failedReason, data: job.data, failedAt: job.finishedOn });
      }
    } catch (error) {
      results.push({ queue: key, error: error.message });
    }
  }
  return results.sort((a, b) => (b.failedAt || 0) - (a.failedAt || 0)).slice(0, limit);
}
