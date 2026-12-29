import Order from '../models/Order.js';
import OrderItem from '../models/OrderItem.js';
import Payment from '../models/Payment.js';
import SKU from '../models/SKU.js';
import InventoryReservation from '../models/InventoryReservation.js';
import Coupon from '../models/Coupon.js';
import CouponRedemption from '../models/CouponRedemption.js';
import Refund from '../models/Refund.js';
import Product from '../models/Product.js';
import User from '../models/User.js';
import Vendor from '../models/Vendor.js';
import ApiError from '../utils/ApiError.js';
import { runInTransaction } from '../utils/transaction.js';
import { addOutbox } from '../utils/outbox.js';
import { validateProviderPayment, verifyPaymentSignature } from '../utils/payment.js';
import { getPaymentProvider, verificationSecret } from './payments/provider.js';
import { enqueueOutboxRelay } from '../jobs/queues.js';
import logger from '../config/logger.js';

function fireRelay() {
  enqueueOutboxRelay().catch((error) => logger.warn({ err: error.message }, 'Could not enqueue outbox relay'));
}

async function buildOrderEventPayload(order, session = null) {
  const itemQuery = OrderItem.find({ order: order._id }).lean();
  const vendorQuery = Vendor.find({ _id: { $in: order.groups.map((g) => g.vendor) } })
    .select('businessName user email')
    .lean();
  const customerQuery = User.findById(order.customer).select('name email').lean();
  if (session) {
    itemQuery.session(session);
    vendorQuery.session(session);
    customerQuery.session(session);
  }
  const [items, vendors, customer] = await Promise.all([itemQuery, vendorQuery, customerQuery]);
  const vendorById = new Map(vendors.map((v) => [String(v._id), v]));
  return {
    orderId: String(order._id),
    orderNumber: order.orderNumber,
    customerId: String(order.customer),
    customerName: customer?.name || order.shippingAddress.fullName,
    customerEmail: customer?.email || '',
    currency: order.currency,
    subtotal: order.subtotal,
    discountTotal: order.discountTotal,
    taxTotal: order.taxTotal,
    shippingTotal: order.shippingTotal,
    grandTotal: order.grandTotal,
    groups: order.groups.map((g) => {
      const vendor = vendorById.get(String(g.vendor));
      return {
        id: String(g._id),
        vendorId: String(g.vendor),
        vendorName: g.vendorName,
        vendorUserId: vendor?.user ? String(vendor.user) : null,
        vendorEmail: vendor?.email || '',
        status: g.status,
        subtotal: g.subtotal,
        discountTotal: g.discountTotal,
        taxTotal: g.taxTotal,
        shippingTotal: g.shippingTotal,
        total: g.total,
        commissionTotal: g.commissionTotal,
        vendorPayout: g.vendorPayout,
        carrier: g.carrier,
        trackingNumber: g.trackingNumber,
        items: items
          .filter((i) => String(i.groupId) === String(g._id))
          .map((i) => ({
            productName: i.productName,
            skuTitle: i.skuTitle,
            quantity: i.quantity,
            unitPrice: i.unitPrice,
            lineTotal: i.lineTotal,
          })),
      };
    }),
  };
}

/**
 * Releases a pending order's held inventory, coupon reservation and payment.
 * Conditional state transitions make this safe to call repeatedly and from
 * multiple workers: an expiration is released exactly once.
 */
export async function releasePendingOrder({ orderId, reason = 'expired', now = new Date() }) {
  let result;
  try {
    result = await runInTransaction(async (session) => {
      const filter = { _id: orderId, status: 'pending_payment' };
      if (reason === 'expired') filter.reservationExpiresAt = { $lte: now };
      const newStatus = reason === 'expired' ? 'expired' : 'cancelled';
      const order = await Order.findOneAndUpdate(
        filter,
        {
          $set: {
            status: newStatus,
            paymentStatus: reason === 'expired' ? 'expired' : 'cancelled',
            ...(reason === 'expired' ? { expiredAt: now } : { cancelledAt: now }),
          },
          $push: { statusHistory: { status: newStatus, at: now, note: reason === 'expired' ? 'Reservation expired' : 'Cancelled by customer' } },
        },
        { returnDocument: 'after', session },
      );
      if (!order) return { released: false, reason: 'not_eligible' };

      const reservations = await InventoryReservation.find({ order: order._id, status: 'held' }).session(session);
      for (const reservation of reservations) {
        const claimed = await InventoryReservation.findOneAndUpdate(
          { _id: reservation._id, status: 'held' },
          { $set: { status: 'released', releasedAt: now, releaseReason: reason } },
          { returnDocument: 'after', session },
        );
        if (claimed) {
          const sku = await SKU.findOneAndUpdate(
            { _id: claimed.sku, reserved: { $gte: claimed.quantity } },
            { $inc: { reserved: -claimed.quantity } },
            { returnDocument: 'after', session },
          );
          if (!sku) throw new Error('Inventory invariant violated while releasing a reservation');
        }
      }

      await OrderItem.updateMany({ order: order._id, status: 'pending_payment' }, { $set: { status: 'cancelled' } }, { session });
      await Order.updateOne({ _id: order._id }, { $set: { 'groups.$[g].status': 'cancelled' } }, { arrayFilters: [{ 'g.status': 'pending_payment' }], session });
      await Payment.updateOne(
        { order: order._id, status: { $nin: ['captured', 'partially_refunded', 'refunded'] } },
        { $set: { status: reason === 'expired' ? 'expired' : 'cancelled' } },
        { session },
      );

      const redemption = await CouponRedemption.findOneAndUpdate(
        { order: order._id, status: 'reserved' },
        { $set: { status: 'released', releasedAt: now } },
        { returnDocument: 'after', session },
      );
      if (redemption) {
        await Coupon.updateOne({ _id: redemption.coupon, usedCount: { $gt: 0 } }, { $inc: { usedCount: -1 } }, { session });
      }

      const customer = await User.findById(order.customer).select('name email').lean().session(session);
      await addOutbox(session, {
        eventType: 'order.released',
        aggregateType: 'Order',
        aggregateId: order._id,
        payload: {
          orderId: String(order._id),
          orderNumber: order.orderNumber,
          customerId: String(order.customer),
          customerName: customer?.name || order.shippingAddress.fullName,
          customerEmail: customer?.email || '',
          reason,
          total: order.grandTotal,
          currency: order.currency,
        },
      });
      return { released: true, reason, orderId: String(order._id), orderNumber: order.orderNumber };
    });
  } catch (error) {
    if (error?.code === 11000) return { released: false, reason: 'not_eligible' };
    throw error;
  }
  if (result.released) fireRelay();
  return result;
}

/** Records a failed payment attempt without ever marking the order as paid. */
export async function markPaymentFailed({ providerOrderId, providerPaymentId = '', reason = 'Payment failed' }) {
  const now = new Date();
  const payment = await Payment.findOne({ providerOrderId });
  if (!payment) return { ignored: true, reason: 'payment_not_found' };
  if (['captured', 'partially_refunded', 'refunded'].includes(payment.status)) {
    return { ignored: true, reason: 'already_captured' };
  }
  const updated = await Payment.findOneAndUpdate(
    { _id: payment._id, status: { $in: ['created', 'failed'] } },
    { $set: { status: 'failed', failedAt: now, failureReason: String(reason).slice(0, 300), lastFailedPaymentId: providerPaymentId || payment.lastFailedPaymentId || '' } },
    { returnDocument: 'after' },
  );
  if (!updated) return { ignored: true, reason: 'not_payable' };
  const order = await Order.findOneAndUpdate(
    { _id: payment.order, status: 'pending_payment', paymentStatus: { $ne: 'paid' } },
    { $set: { paymentStatus: 'failed' }, $push: { statusHistory: { status: 'pending_payment', at: now, note: 'Payment attempt failed' } } },
    { returnDocument: 'after' },
  );
  if (order) {
    const customer = await User.findById(order.customer).select('name email').lean();
    await addOutbox(null, {
      eventType: 'payment.failed',
      aggregateType: 'Order',
      aggregateId: order._id,
      payload: {
        orderId: String(order._id),
        orderNumber: order.orderNumber,
        customerId: String(order.customer),
        customerName: customer?.name || '',
        customerEmail: customer?.email || '',
        reason: updated.failureReason,
        reservationExpiresAt: order.reservationExpiresAt,
      },
    });
    fireRelay();
  }
  return { ignored: false, orderId: String(payment.order) };
}

/**
 * Trusted payment confirmation used by both /payments/verify and webhooks.
 * The provider payment is fetched server-side and validated for order, amount,
 * currency and captured status before any inventory or order state is committed.
 */
export async function confirmPayment({ providerOrderId, providerPaymentId, signature = null, requireSignature = false, source = 'verify' }) {
  if (!providerOrderId || !providerPaymentId) throw ApiError.badRequest('Payment identifiers are required', 'PAYMENT_IDENTIFIERS_REQUIRED');
  const paymentBefore = await Payment.findOne({ providerOrderId });
  if (!paymentBefore) throw ApiError.notFound('Payment record not found', 'PAYMENT_NOT_FOUND');

  if (signature) {
    const valid = verifyPaymentSignature({ orderId: providerOrderId, paymentId: providerPaymentId, signature }, verificationSecret());
    if (!valid) throw ApiError.badRequest('Invalid payment signature', 'INVALID_PAYMENT_SIGNATURE');
  } else if (requireSignature) {
    throw ApiError.badRequest('Payment signature is required', 'INVALID_PAYMENT_SIGNATURE');
  }

  if (['captured', 'partially_refunded', 'refunded'].includes(paymentBefore.status)) {
    if (paymentBefore.providerPaymentId && paymentBefore.providerPaymentId !== providerPaymentId) {
      throw ApiError.conflict('A different payment has already been captured for this order', 'PAYMENT_ALREADY_CAPTURED');
    }
    const order = await Order.findById(paymentBefore.order);
    return { order, payment: paymentBefore, alreadyProcessed: true };
  }

  // External provider verification — deliberately outside any DB transaction.
  const provider = getPaymentProvider();
  const providerPayment = await provider.fetchPayment(providerPaymentId);
  const validation = validateProviderPayment(providerPayment, paymentBefore, paymentBefore.currency);
  if (providerPayment?.id !== providerPaymentId) validation.errors.push('Provider payment id mismatch');
  if (!validation.valid) {
    throw ApiError.badRequest(`Payment verification failed: ${validation.errors.join('; ')}`, 'PAYMENT_VERIFICATION_FAILED');
  }

  const now = new Date();
  const captureFields = {
    status: 'captured',
    providerPaymentId,
    captured: true,
    signatureVerified: Boolean(signature),
    verifiedAt: now,
    method: providerPayment.method || '',
    failedAt: null,
    failureReason: '',
  };

  const result = await runInTransaction(async (session) => {
    const freshOrder = await Order.findById(paymentBefore.order).session(session);
    if (!freshOrder) throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');

    if (freshOrder.status !== 'pending_payment') {
      const current = await Payment.findById(paymentBefore._id).session(session);
      if (current && ['captured', 'partially_refunded', 'refunded'].includes(current.status)) {
        if (current.providerPaymentId && current.providerPaymentId !== providerPaymentId) {
          throw ApiError.conflict('A different payment has already been captured for this order', 'PAYMENT_ALREADY_CAPTURED');
        }
        return { order: freshOrder, payment: current, alreadyProcessed: true };
      }
      // Money was captured after the reservation expired/was cancelled. Never commit stock;
      // record the capture and open a full refund request for an administrator to process.
      // The payment record may already be marked expired/cancelled by the reservation
      // release that closed this order, so those states are claimable for a late capture.
      const latePayment = await Payment.findOneAndUpdate(
        { _id: paymentBefore._id, status: { $in: ['created', 'failed', 'expired', 'cancelled'] } },
        { $set: captureFields },
        { returnDocument: 'after', session },
      );
      if (!latePayment) {
        const raced = await Payment.findById(paymentBefore._id).session(session);
        if (raced && ['captured', 'partially_refunded', 'refunded'].includes(raced.status)) {
          return { order: freshOrder, payment: raced, alreadyProcessed: true };
        }
        throw ApiError.conflict('Payment record is no longer awaiting capture', 'PAYMENT_NOT_PAYABLE');
      }
      const firstGroup = freshOrder.groups[0];
      await Refund.create(
        [
          {
            order: freshOrder._id,
            groupId: firstGroup._id,
            customer: freshOrder.customer,
            vendor: firstGroup.vendor,
            payment: latePayment._id,
            amount: latePayment.amount,
            reasonCategory: 'other',
            reason: 'Automatic refund request: payment was captured after the reservation expired or was cancelled.',
            status: 'requested',
            isLatePayment: true,
            idempotencyKey: `late-${freshOrder._id}`,
          },
        ],
        { session },
      );
      await addOutbox(session, {
        eventType: 'payment.late_capture',
        aggregateType: 'Order',
        aggregateId: freshOrder._id,
        payload: (await buildOrderEventPayload(freshOrder, session)),
      });
      return { order: freshOrder, payment: latePayment, alreadyProcessed: false, lateCapture: true };
    }

    const paymentClaim = await Payment.findOneAndUpdate(
      { _id: paymentBefore._id, status: { $in: ['created', 'failed'] } },
      { $set: captureFields },
      { returnDocument: 'after', session },
    );
    if (!paymentClaim) {
      const current = await Payment.findById(paymentBefore._id).session(session);
      if (current && ['captured', 'partially_refunded', 'refunded'].includes(current.status) && current.providerPaymentId === providerPaymentId) {
        return { order: freshOrder, payment: current, alreadyProcessed: true };
      }
      throw ApiError.conflict('Payment record is no longer awaiting capture', 'PAYMENT_NOT_PAYABLE');
    }

    const order = await Order.findOneAndUpdate(
      { _id: freshOrder._id, status: 'pending_payment' },
      {
        $set: { status: 'placed', paymentStatus: 'paid', paidAt: now },
        $push: { statusHistory: { status: 'placed', at: now, note: 'Payment captured and verified' } },
      },
      { returnDocument: 'after', session },
    );
    if (!order) throw ApiError.conflict('Order is no longer awaiting payment', 'ORDER_NOT_PAYABLE');

    const reservations = await InventoryReservation.find({ order: order._id }).session(session);
    if (reservations.length === 0) throw new Error('Order has no inventory reservations');
    for (const reservation of reservations) {
      const committed = await InventoryReservation.findOneAndUpdate(
        { _id: reservation._id, status: 'held' },
        { $set: { status: 'committed', committedAt: now } },
        { returnDocument: 'after', session },
      );
      if (!committed) throw ApiError.conflict('Stock reservation is no longer held', 'RESERVATION_NOT_HELD');
      // Atomic commit: decrement both on-hand stock and reserved quantity. Stock can never go negative.
      const sku = await SKU.findOneAndUpdate(
        { _id: reservation.sku, stock: { $gte: reservation.quantity }, reserved: { $gte: reservation.quantity } },
        { $inc: { stock: -reservation.quantity, reserved: -reservation.quantity } },
        { returnDocument: 'after', session },
      );
      if (!sku) throw new Error('Inventory invariant violated while committing stock');
    }

    await OrderItem.updateMany({ order: order._id, status: 'pending_payment' }, { $set: { status: 'placed' } }, { session });
    await Order.updateOne(
      { _id: order._id },
      { $set: { 'groups.$[g].status': 'placed', 'groups.$[g].placedAt': now } },
      { arrayFilters: [{ 'g.status': 'pending_payment' }], session },
    );

    await CouponRedemption.updateOne({ order: order._id, status: 'reserved' }, { $set: { status: 'redeemed', redeemedAt: now } }, { session });

    const soldByProduct = new Map();
    const items = await OrderItem.find({ order: order._id }).select('product quantity').session(session).lean();
    for (const item of items) {
      const pid = String(item.product);
      soldByProduct.set(pid, (soldByProduct.get(pid) || 0) + item.quantity);
    }
    if (soldByProduct.size) {
      await Product.bulkWrite(
        [...soldByProduct.entries()].map(([product, quantity]) => ({
          updateOne: { filter: { _id: product }, update: { $inc: { soldCount: quantity } } },
        })),
        { session },
      );
    }

    const updatedOrder = await Order.findById(order._id).session(session);
    const payload = await buildOrderEventPayload(updatedOrder, session);
    await addOutbox(session, { eventType: 'order.paid', aggregateType: 'Order', aggregateId: updatedOrder._id, payload });
    return { order: updatedOrder, payment: paymentClaim, payload, alreadyProcessed: false, lateCapture: false };
  });

  if (!result.alreadyProcessed && !result.lateCapture) fireRelay();
  return result;
}

export { buildOrderEventPayload };
