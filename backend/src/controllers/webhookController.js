import crypto from 'node:crypto';
import WebhookEvent from '../models/WebhookEvent.js';
import Refund from '../models/Refund.js';
import env from '../config/env.js';
import ApiError from '../utils/ApiError.js';
import asyncHandler from '../utils/asyncHandler.js';
import logger from '../config/logger.js';
import { verifyWebhookSignature } from '../utils/payment.js';
import { confirmPayment, markPaymentFailed } from '../services/orderService.js';

/**
 * Razorpay webhook receiver.
 * - mounted with express.raw() so the HMAC is computed over the exact raw bytes
 * - requires a valid X-Razorpay-Signature
 * - idempotent via the unique provider event id in WebhookEvent (the event ledger)
 */
export const razorpayWebhook = asyncHandler(async (req, res) => {
  const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from(typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {}));
  const signature = req.headers['x-razorpay-signature'];
  if (!env.RAZORPAY_WEBHOOK_SECRET) {
    throw new ApiError(503, 'Razorpay webhook secret is not configured', { code: 'WEBHOOK_NOT_CONFIGURED' });
  }

  let payload;
  try {
    payload = JSON.parse(raw.toString('utf8'));
  } catch {
    throw ApiError.badRequest('Invalid webhook JSON body', 'INVALID_WEBHOOK_BODY');
  }

  const eventId = String(req.headers['x-razorpay-event-id'] || payload.id || crypto.createHash('sha256').update(raw).digest('hex')).slice(0, 200);
  const eventType = String(payload.event || 'unknown').slice(0, 120);

  if (!verifyWebhookSignature(raw, signature, env.RAZORPAY_WEBHOOK_SECRET)) {
    // Invalid signatures are rejected before touching the ledger to prevent unauthenticated storage abuse.
    logger.warn({ eventId, eventType, ip: req.ip }, 'Rejected webhook with invalid signature');
    throw ApiError.badRequest('Invalid webhook signature', 'INVALID_WEBHOOK_SIGNATURE');
  }

  // Fast duplicate path: provider retries an event that was already finalised.
  const existing = await WebhookEvent.findOne({ eventId }).lean();
  if (existing && ['processed', 'ignored'].includes(existing.status)) {
    return res.json({ success: true, data: { received: true, duplicate: true } });
  }

  let eventDoc;
  if (!existing) {
    try {
      eventDoc = await WebhookEvent.create({ eventId, provider: 'razorpay', type: eventType, payload, signatureValid: true, status: 'received', attempts: 1 });
    } catch (error) {
      if (error?.code === 11000) {
        const again = await WebhookEvent.findOne({ eventId }).lean();
        if (again && ['processed', 'ignored'].includes(again.status)) return res.json({ success: true, data: { received: true, duplicate: true } });
        eventDoc = await WebhookEvent.findOneAndUpdate(
          { eventId, status: { $in: ['received', 'failed'] } },
          { $set: { status: 'received', error: '' }, $inc: { attempts: 1 } },
          { returnDocument: 'after' },
        );
        if (!eventDoc) return res.json({ success: true, data: { received: true, duplicate: true } });
      } else {
        throw error;
      }
    }
  } else {
    // Retry of a previously failed event.
    eventDoc = await WebhookEvent.findOneAndUpdate(
      { _id: existing._id, status: { $in: ['received', 'failed'] } },
      { $set: { status: 'received', error: '', signatureValid: true }, $inc: { attempts: 1 } },
      { returnDocument: 'after' },
    );
    if (!eventDoc) return res.json({ success: true, data: { received: true, duplicate: true } });
  }

  try {
    let outcome = 'processed';
    const entity = payload.payload || {};

    if (eventType === 'payment.captured' || eventType === 'order.paid') {
      const p = entity.payment?.entity;
      if (!p?.id || !p?.order_id) throw new Error('Webhook payment entity missing id or order_id');
      const result = await confirmPayment({ providerOrderId: p.order_id, providerPaymentId: p.id, signature: null, requireSignature: false, source: 'webhook' });
      outcome = result.alreadyProcessed ? 'ignored' : 'processed';
    } else if (eventType === 'payment.failed') {
      const p = entity.payment?.entity;
      if (!p?.order_id) throw new Error('Webhook failed-payment entity missing order_id');
      await markPaymentFailed({
        providerOrderId: p.order_id,
        providerPaymentId: p.id || '',
        reason: p.error_description || p.error_reason || 'Payment failed at provider',
      });
    } else if (eventType === 'refund.processed' || eventType === 'refund.failed') {
      const r = entity.refund?.entity;
      if (r?.id) {
        const refund = await Refund.findOne({ providerRefundId: r.id });
        if (refund) {
          if (eventType === 'refund.processed' && refund.status === 'processing') {
            // Reconciled by the refund processor in the API; webhook only acknowledges.
            outcome = 'processed';
          } else if (eventType === 'refund.failed' && refund.status === 'processing') {
            await Refund.updateOne({ _id: refund._id, status: 'processing' }, { $set: { status: 'failed', failureReason: r.error_description || 'Provider reported refund failure' } });
          }
        }
      }
    } else if (eventType === 'payment.authorized') {
      // Auto-capture is enabled on created orders; a captured webhook is the source of truth.
      outcome = 'ignored';
    } else {
      outcome = 'ignored';
    }

    await WebhookEvent.updateOne({ _id: eventDoc._id }, { $set: { status: outcome, processedAt: new Date(), error: '' } });
    return res.json({ success: true, data: { received: true, duplicate: false, outcome } });
  } catch (error) {
    logger.error({ err: error.message, eventId, eventType }, 'Webhook processing failed');
    await WebhookEvent.updateOne({ _id: eventDoc._id }, { $set: { status: 'failed', error: String(error.message).slice(0, 500) } }).catch(() => {});
    // Non-2xx tells Razorpay to retry. The failed ledger row can be re-claimed on retry.
    return res.status(500).json({ success: false, error: { code: 'WEBHOOK_PROCESSING_FAILED', message: 'Webhook processing failed; retry expected' } });
  }
});
