import { GROUP_STATUSES } from '../constants/order.js';

export const ALLOWED_FULFILMENT_TRANSITIONS = Object.freeze({
  placed: ['processing'],
  processing: ['shipped'],
  shipped: ['delivered'],
  delivered: [],
  pending_payment: [],
  cancelled: [],
  refunded: [],
});

export function canTransitionGroup(from, to) {
  return Boolean(ALLOWED_FULFILMENT_TRANSITIONS[from]?.includes(to));
}

export function assertGroupTransition(from, to) {
  if (!canTransitionGroup(from, to)) {
    const error = new Error(`Invalid fulfilment transition: ${from} → ${to}`);
    error.statusCode = 409;
    error.code = 'INVALID_ORDER_TRANSITION';
    throw error;
  }
}

const ACTIVE_GROUP_STATUSES = new Set(['placed', 'processing', 'shipped', 'delivered']);

/**
 * Derives the customer-facing order status from vendor fulfilment groups.
 * Refund state is tracked independently on paymentStatus/refundedAmount.
 */
export function deriveOrderStatus(groups, { paymentStatus, previousStatus } = {}) {
  if (!groups?.length) return previousStatus || 'pending_payment';
  const statuses = groups.map((g) => g.status);

  if (paymentStatus === 'pending' || paymentStatus === 'failed') {
    if (paymentStatus === 'expired') return 'expired';
    if (statuses.every((s) => s === 'cancelled')) return 'cancelled';
    return 'pending_payment';
  }
  if (paymentStatus === 'cancelled' || paymentStatus === 'expired') return 'cancelled';

  if (statuses.every((s) => s === 'refunded' || s === 'cancelled')) {
    return statuses.some((s) => s === 'refunded') ? 'refunded' : 'cancelled';
  }

  const active = groups.filter((g) => ACTIVE_GROUP_STATUSES.has(g.status));
  if (active.length === 0) return 'refunded';

  const activeStatuses = active.map((g) => g.status);
  if (activeStatuses.every((s) => s === 'delivered')) return 'delivered';
  if (activeStatuses.every((s) => s === 'shipped' || s === 'delivered')) return 'shipped';
  if (activeStatuses.some((s) => s === 'shipped' || s === 'delivered')) return 'partially_shipped';
  if (activeStatuses.every((s) => s === 'processing')) return 'processing';
  return 'placed';
}

export function isValidGroupStatus(status) {
  return GROUP_STATUSES.includes(status);
}

/** Whether a vendor is allowed to advance a fulfilment group. */
export function canVendorTransitionGroup(group, to) {
  if (!group) return false;
  return canTransitionGroup(group.status, to);
}
