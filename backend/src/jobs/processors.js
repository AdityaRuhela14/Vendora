import Order from '../models/Order.js';
import { releasePendingOrder } from '../services/orderService.js';
import { sendMail } from '../config/mailer.js';
import { relayOutboxBatch, processNotificationJob } from './relay.js';
import { emitRealtimeToUsers } from '../sockets/emitter.js';

export async function processReservationExpire(job) {
  const result = await releasePendingOrder({ orderId: job.data.orderId, reason: 'expired' });
  return result;
}

export async function processReservationSweep() {
  const now = new Date();
  const expired = await Order.find({ status: 'pending_payment', reservationExpiresAt: { $lte: now } }).select('_id').limit(200).lean();
  let released = 0;
  for (const order of expired) {
    const result = await releasePendingOrder({ orderId: order._id, reason: 'expired', now });
    if (result.released) released += 1;
  }
  const relayed = await relayOutboxBatch(50);
  return { scanned: expired.length, released, relayed };
}

export async function processOutboxRelay() {
  const processed = await relayOutboxBatch(50);
  return { processed };
}

export async function processEmailJob(job) {
  return sendMail(job.data);
}

export async function processNotificationDispatch(job) {
  const result = await processNotificationJob(job);
  const { userIds, type, title, message, data = {} } = job.data;
  const notification = { type, title, message, data, createdAt: new Date().toISOString() };
  emitRealtimeToUsers(userIds, 'notification', notification);
  if (data.orderId) {
    emitRealtimeToUsers(userIds, 'order:updated', { orderId: data.orderId, groupId: data.groupId || null, status: data.status || null, type });
  }
  return result;
}
