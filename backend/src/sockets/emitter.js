import { Emitter } from '@socket.io/redis-emitter';
import { createRedis } from '../config/redis.js';
import logger from '../config/logger.js';

let redis = null;
let emitter = null;

function getEmitter() {
  if (!redis) {
    redis = createRedis({ lazy: false });
  }
  if (!emitter) emitter = new Emitter(redis);
  return emitter;
}

/** Emits to a user's room from any process (API or worker) via the Redis adapter. */
export function emitRealtimeToUsers(userIds, event, payload) {
  try {
    const unique = [...new Set((userIds || []).filter(Boolean).map(String))];
    if (!unique.length) return;
    const e = getEmitter();
    for (const userId of unique) e.to(`user:${userId}`).emit(event, payload);
  } catch (error) {
    logger.warn({ err: error.message }, 'Realtime emit failed');
  }
}

export async function closeEmitter() {
  if (redis) {
    redis.disconnect();
    redis = null;
    emitter = null;
  }
}
