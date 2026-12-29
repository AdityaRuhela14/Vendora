import { Server } from 'socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import env from '../config/env.js';
import logger from '../config/logger.js';
import { createRedis } from '../config/redis.js';
import { verifyAccessToken } from '../utils/tokens.js';
import User from '../models/User.js';

let io = null;
let pubClient = null;
let subClient = null;

function parseCookies(header = '') {
  return Object.fromEntries(
    String(header)
      .split(';')
      .map((part) => part.trim().split('='))
      .filter(([key, value]) => key && value !== undefined)
      .map(([key, ...rest]) => [key, decodeURIComponent(rest.join('='))]),
  );
}

/**
 * Initialises Socket.IO. Uses the Redis adapter when available so notifications
 * emitted by separate worker processes reach API-connected clients.
 */
export async function initSocket(httpServer) {
  io = new Server(httpServer, {
    cors: { origin: env.corsOrigins, credentials: true },
    serveClient: false,
  });

  if (!env.isTest || process.env.ENABLE_SOCKET_REDIS === 'true') {
    try {
      pubClient = createRedis({ lazy: false });
      subClient = createRedis({ lazy: false });
      await Promise.all([pubClient.connect().catch(() => {}), subClient.connect().catch(() => {})]);
      io.adapter(createAdapter(pubClient, subClient));
    } catch (error) {
      logger.warn({ err: error.message }, 'Socket.IO Redis adapter unavailable; using in-process adapter');
    }
  }

  io.use(async (socket, next) => {
    try {
      const cookies = parseCookies(socket.handshake.headers.cookie);
      const token = cookies[env.COOKIE_NAME] || socket.handshake.auth?.token;
      if (!token) return next(new Error('unauthorized'));
      const payload = verifyAccessToken(token);
      const user = await User.findById(payload.sub).select('name email role status').lean();
      if (!user || user.status !== 'active') return next(new Error('unauthorized'));
      socket.user = { id: String(user._id), role: user.role, name: user.name };
      return next();
    } catch {
      return next(new Error('unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    socket.join(`user:${socket.user.id}`);
    if (socket.user.role === 'admin') socket.join('role:admin');
    socket.emit('connected', { userId: socket.user.id, role: socket.user.role });
  });

  return io;
}

export function getIO() {
  return io;
}

export function emitToUser(userId, event, payload) {
  if (!io || !userId) return;
  io.to(`user:${userId}`).emit(event, payload);
}

export async function closeSocket() {
  if (io) {
    await io.close();
    io = null;
  }
  pubClient?.disconnect();
  subClient?.disconnect();
  pubClient = null;
  subClient = null;
}
