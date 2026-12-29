import OutboxEvent from '../models/OutboxEvent.js';
import Notification from '../models/Notification.js';
import { getQueue, QUEUE_NAMES, queueOptions } from './queues.js';
import {
  orderConfirmationEmail,
  vendorNewOrderEmail,
  orderStatusEmail,
  orderReleasedEmail,
  refundProcessedEmail,
  refundRequestEmail,
} from './emailTemplates.js';

function enqueueEmail({ to, subject, html, text, jobId }) {
  if (!to) return Promise.resolve(null);
  return getQueue(QUEUE_NAMES.emails).add('email.send', { to, subject, html, text }, queueOptions(jobId));
}

function enqueueUserNotification({ userIds, type, title, message, data, dedupeBase }) {
  const unique = [...new Set(userIds.filter(Boolean).map(String))];
  if (!unique.length) return Promise.resolve(null);
  return getQueue(QUEUE_NAMES.notifications).add(
    'notification.dispatch',
    { userIds: unique, type, title, message, data, dedupeBase },
    queueOptions(`notif-${dedupeBase}`),
  );
}

/**
 * Fan-out mapping for domain events. Jobs use deterministic IDs so a relay retry
 * after a crash cannot create duplicate emails or in-app notifications.
 */
export async function dispatchOutboxEvent(event) {
  const p = event.payload || {};
  const id = String(event._id);

  switch (event.eventType) {
    case 'order.paid': {
      const email = orderConfirmationEmail(p);
      await enqueueEmail({ to: p.customerEmail, ...email, jobId: `email-${id}-customer` });
      await enqueueUserNotification({
        userIds: [p.customerId],
        type: 'order_confirmed',
        title: 'Order confirmed',
        message: `Payment received for ${p.orderNumber}. Your order is now being prepared.`,
        data: { orderId: p.orderId, orderNumber: p.orderNumber },
        dedupeBase: `${id}-customer`,
      });
      for (const group of p.groups || []) {
        if (group.vendorEmail) {
          const vendorMail = vendorNewOrderEmail(p, group);
          await enqueueEmail({ to: group.vendorEmail, ...vendorMail, jobId: `email-${id}-vendor-${group.id}` });
        }
        await enqueueUserNotification({
          userIds: [group.vendorUserId],
          type: 'new_order',
          title: 'New order received',
          message: `Order ${p.orderNumber} includes ${group.items?.length || 0} of your product line(s). Please start processing.`,
          data: { orderId: p.orderId, groupId: group.id },
          dedupeBase: `${id}-vendor-${group.id}`,
        });
      }
      break;
    }
    case 'order.released': {
      const email = orderReleasedEmail(p);
      await enqueueEmail({ to: p.customerEmail, ...email, jobId: `email-${id}-customer` });
      await enqueueUserNotification({
        userIds: [p.customerId],
        type: p.reason === 'expired' ? 'reservation_expired' : 'order_cancelled',
        title: p.reason === 'expired' ? 'Reservation expired' : 'Order cancelled',
        message: email.subject,
        data: { orderId: p.orderId, orderNumber: p.orderNumber },
        dedupeBase: `${id}-customer`,
      });
      break;
    }
    case 'order.status_updated': {
      const email = orderStatusEmail({
        orderNumber: p.orderNumber,
        customerName: p.customerName,
        group: p.group,
        status: p.group?.status,
        trackingNumber: p.group?.trackingNumber,
        carrier: p.group?.carrier,
        message: p.message,
      });
      await enqueueEmail({ to: p.customerEmail, ...email, jobId: `email-${id}-customer` });
      await enqueueUserNotification({
        userIds: [p.customerId],
        type: `order_${p.group?.status || 'updated'}`,
        title: `Order ${p.group?.status === 'shipped' ? 'shipped' : 'updated'}`,
        message: `${p.orderNumber}: ${p.group?.vendorName || 'Vendor'} marked your items as ${String(p.group?.status || '').replaceAll('_', ' ')}.`,
        data: { orderId: p.orderId, groupId: p.group?.id, status: p.group?.status },
        dedupeBase: `${id}-customer`,
      });
      break;
    }
    case 'payment.failed': {
      const email = {
        subject: `Payment failed for order ${p.orderNumber}`,
        html: `<p>Hi ${p.customerName || 'there'}, your payment attempt for order ${p.orderNumber} failed. Your stock reservation remains held until it expires. You can retry payment from the order page.</p>`,
        text: `Payment failed for order ${p.orderNumber}. You can retry before the reservation expires.`,
      };
      await enqueueEmail({ to: p.customerEmail, ...email, jobId: `email-${id}-customer` });
      await enqueueUserNotification({
        userIds: [p.customerId],
        type: 'payment_failed',
        title: 'Payment failed',
        message: `We could not confirm payment for ${p.orderNumber}. You can retry before your reservation expires.`,
        data: { orderId: p.orderId, orderNumber: p.orderNumber },
        dedupeBase: `${id}-customer`,
      });
      break;
    }
    case 'refund.requested': {
      const email = refundRequestEmail({ orderNumber: p.orderNumber, customerName: p.customerName, amount: p.amount, status: 'requested' });
      await enqueueEmail({ to: p.customerEmail, ...email, jobId: `email-${id}-customer` });
      await enqueueUserNotification({
        userIds: [p.customerId, ...(p.adminIds || [])],
        type: 'refund_requested',
        title: 'Refund request received',
        message: `Refund request for ${p.orderNumber} (${p.amount} paise) is awaiting review.`,
        data: { orderId: p.orderId, refundId: p.refundId, orderNumber: p.orderNumber },
        dedupeBase: `${id}-refund-requested`,
      });
      break;
    }
    case 'refund.processed': {
      const email = refundProcessedEmail({ orderNumber: p.orderNumber, customerName: p.customerName, amount: p.amount });
      await enqueueEmail({ to: p.customerEmail, ...email, jobId: `email-${id}-customer` });
      await enqueueUserNotification({
        userIds: [p.customerId, p.vendorUserId],
        type: 'refund_processed',
        title: 'Refund processed',
        message: `A refund of ₹${(p.amount / 100).toFixed(2)} for ${p.orderNumber} has been processed.`,
        data: { orderId: p.orderId, refundId: p.refundId, orderNumber: p.orderNumber },
        dedupeBase: `${id}-refund-processed`,
      });
      break;
    }
    case 'refund.rejected': {
      const email = refundRequestEmail({ orderNumber: p.orderNumber, customerName: p.customerName, amount: p.amount, status: 'rejected', note: p.note });
      await enqueueEmail({ to: p.customerEmail, ...email, jobId: `email-${id}-customer` });
      await enqueueUserNotification({
        userIds: [p.customerId],
        type: 'refund_rejected',
        title: 'Refund request declined',
        message: `Your refund request for ${p.orderNumber} was declined.`,
        data: { orderId: p.orderId, refundId: p.refundId },
        dedupeBase: `${id}-customer`,
      });
      break;
    }
    case 'payment.late_capture': {
      const email = refundRequestEmail({ orderNumber: p.orderNumber, customerName: p.customerName, amount: p.grandTotal, status: 'requested', note: 'Payment was captured after your reservation expired. A full refund request has been opened automatically.' });
      await enqueueEmail({ to: p.customerEmail, ...email, jobId: `email-${id}-customer` });
      await enqueueUserNotification({
        userIds: [p.customerId, ...(p.adminIds || [])],
        type: 'late_capture',
        title: 'Late payment captured — refund opened',
        message: `Payment for ${p.orderNumber} arrived after expiry. A full refund request was created automatically.`,
        data: { orderId: p.orderId, orderNumber: p.orderNumber },
        dedupeBase: `${id}-late`,
      });
      break;
    }
    case 'dispute.opened': {
      await enqueueUserNotification({
        userIds: [p.customerId, ...(p.adminIds || []), p.vendorUserId],
        type: 'dispute_opened',
        title: 'Dispute opened',
        message: `A dispute was opened for order ${p.orderNumber}.`,
        data: { orderId: p.orderId, disputeId: p.disputeId },
        dedupeBase: `${id}-dispute`,
      });
      break;
    }
    default:
      // Unknown informational events are acknowledged without side effects.
      break;
  }
}

/** Claims and dispatches due outbox rows. Safe under concurrent relays via atomic claims. */
export async function relayOutboxBatch(limit = 25) {
  let processed = 0;
  for (let i = 0; i < limit; i += 1) {
    const now = new Date();
    const event = await OutboxEvent.findOneAndUpdate(
      { status: { $in: ['pending', 'failed'] }, availableAt: { $lte: now }, attempts: { $lt: 8 }, $or: [{ status: 'pending' }, { status: 'failed', availableAt: { $lte: now } }] },
      { $set: { status: 'processing' }, $inc: { attempts: 1 } },
      { returnDocument: 'after', sort: { createdAt: 1 } },
    );
    if (!event) break;
    try {
      await dispatchOutboxEvent(event);
      await OutboxEvent.updateOne({ _id: event._id }, { $set: { status: 'published', processedAt: new Date(), error: '' } });
      processed += 1;
    } catch (error) {
      const exhausted = event.attempts >= 8;
      await OutboxEvent.updateOne(
        { _id: event._id },
        {
          $set: {
            status: exhausted ? 'failed' : 'pending',
            error: String(error.message).slice(0, 500),
            availableAt: new Date(Date.now() + Math.min(60_000, 2000 * 2 ** Math.min(event.attempts, 5))),
          },
        },
      );
    }
  }
  return processed;
}

/** Notification queue processor. Idempotent via unique dedupeKey. */
export async function processNotificationJob(job) {
  const { userIds, type, title, message, data = {}, dedupeBase } = job.data;
  const created = [];
  for (const userId of userIds) {
    const dedupeKey = `${dedupeBase}:${userId}`;
    const result = await Notification.updateOne(
      { dedupeKey },
      { $setOnInsert: { user: userId, type, title, message, data, dedupeKey, isRead: false } },
      { upsert: true },
    );
    if (result.upsertedCount) created.push(userId);
  }
  return { created: created.length };
}
