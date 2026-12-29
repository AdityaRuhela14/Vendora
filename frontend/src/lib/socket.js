import { io } from 'socket.io-client';

let socket = null;

/**
 * Lazily connects the realtime gateway (cookie-authenticated).
 * The backend emits `notification` and `order:updated` to the user's room.
 */
export function connectSocket() {
  if (socket) return socket;
  socket = io(import.meta.env.VITE_SOCKET_URL || '/', {
    path: '/socket.io',
    withCredentials: true,
    transports: ['websocket', 'polling'],
    reconnectionAttempts: 5,
    reconnectionDelay: 1500,
  });
  return socket;
}

export function disconnectSocket() {
  if (!socket) return;
  socket.removeAllListeners();
  socket.disconnect();
  socket = null;
}

export function getSocket() {
  return socket;
}
