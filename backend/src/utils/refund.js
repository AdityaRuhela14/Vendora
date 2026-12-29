import { REFUND_REASONS } from '../constants/order.js';

export const OPEN_REFUND_STATUSES = ['requested', 'processing', 'failed'];

/**
 * Server-side refund eligibility. The client never supplies the refund amount.
 * Returns the maximum eligible amount (paise) for a vendor fulfilment group.
 */
export function computeRefundEligibility({ order, payment = null, group, existingRefunds = [], reasonCategory, requestedAmount, now = new Date(), returnWindowDays = 7 }) {
  const result = (eligible, maxAmount, reason) => ({ eligible, maxAmount: eligible ? maxAmount : 0, reason });
  if (!order) return result(false, 0, 'Order not found');
  if (!group) return result(false, 0, 'Order group not found');
  if (!REFUND_REASONS.includes(reasonCategory)) return result(false, 0, 'Invalid refund reason');

  const paymentStatus = order.paymentStatus;
  if (!['paid', 'partially_refunded'].includes(paymentStatus)) {
    return result(false, 0, 'Only paid orders are eligible for a refund request');
  }
  if (['pending_payment', 'cancelled', 'refunded'].includes(group.status)) {
    return result(false, 0, 'This order group is not eligible for a refund');
  }
  if (existingRefunds.some((r) => String(r.groupId) === String(group._id) && OPEN_REFUND_STATUSES.includes(r.status))) {
    return result(false, 0, 'A refund request for this group is already open');
  }

  if (reasonCategory === 'cancel') {
    if (!['placed', 'processing'].includes(group.status)) {
      return result(false, 0, 'Cancellation is only available before the group has shipped');
    }
  } else if (reasonCategory === 'not_received') {
    if (!['shipped', 'delivered'].includes(group.status)) {
      return result(false, 0, 'A missing-delivery claim is only available after dispatch');
    }
  } else {
    // damaged / wrong_item / other
    if (!['shipped', 'delivered'].includes(group.status)) {
      return result(false, 0, 'This refund reason is only available after dispatch');
    }
    if (group.status === 'delivered' && group.deliveredAt) {
      const deadline = new Date(group.deliveredAt).getTime() + returnWindowDays * 24 * 60 * 60 * 1000;
      if (now.getTime() > deadline) return result(false, 0, 'The return window for this group has closed');
    }
  }

  const groupTotal = Number(group.total || 0);
  const alreadyRefundedForGroup = existingRefunds
    .filter((r) => String(r.groupId) === String(group._id) && r.status === 'processed')
    .reduce((sum, r) => sum + Number(r.amount || 0), 0);
  let maxAmount = Math.max(0, groupTotal - alreadyRefundedForGroup);

  // Never allow refunds above what was actually captured for the order.
  if (payment) {
    const captured = Number(payment.amount || 0);
    const refunded = Number(payment.refundedAmount || 0);
    maxAmount = Math.min(maxAmount, Math.max(0, captured - refunded));
  } else {
    const orderPaid = Number(order.grandTotal || 0);
    const orderRefunded = Number(order.refundedTotal || 0);
    maxAmount = Math.min(maxAmount, Math.max(0, orderPaid - orderRefunded));
  }

  if (maxAmount <= 0) return result(false, 0, 'No refundable amount remains for this group');
  if (requestedAmount != null && (!Number.isInteger(requestedAmount) || requestedAmount > maxAmount)) {
    return result(false, 0, `Refund amount cannot exceed the eligible amount of ${maxAmount} paise`);
  }

  return result(true, maxAmount, null);
}
