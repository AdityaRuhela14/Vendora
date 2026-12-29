import IORedis from 'ioredis';
import env from './env.js';
import logger from './logger.js';

/**
 * Creates a Redis connection. BullMQ requires maxRetriesPerRequest=null for its
 * blocking connections, so callers can opt in.
 */
export function createRedis({ forBull = false, lazy = true } = {}) {
  const client = new IORedis(env.REDIS_URL, {
    maxRetriesPerRequest: forBull ? null : 2,
    enableReadyCheck: true,
    lazyConnect: lazy,
    retryStrategy(times) {
      if (env.isTest) return null;
      return Math.min(times * 250, 5000);
    },
    reconnectOnError(err) {
      return /READONLY|ECONNRESET/.test(err.message);
    },
  });
  client.on('error', (error) => {
    if (!env.isTest) logger.warn({ err: error.message }, 'Redis connection error');
  });
  return client;
}

let shared;
export function getRedis() {
  if (!shared) shared = createRedis({ lazy: false });
  return shared;
}

export async function redisHealth() {
  let client;
  try {
    client = shared || createRedis({ lazy: false });
    if (client.status === 'wait') await client.connect();
    const started = Date.now();
    await client.ping();
    return { ok: true, latencyMs: Date.now() - started };
  } catch (error) {
    return { ok: false, error: error.message };
  } finally {
    if (client && client !== shared) client.disconnect();
  }
}

export async function closeRedis() {
  if (shared) {
    await shared.quit().catch(() => shared.disconnect());
    shared = undefined;
  }
}
