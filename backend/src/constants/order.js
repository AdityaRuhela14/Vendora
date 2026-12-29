export const ORDER_STATUSES = [
  'pending_payment',
  'placed',
  'processing',
  'partially_shipped',
  'shipped',
  'delivered',
  'partially_refunded',
  'refunded',
  'cancelled',
  'expired',
];

export const GROUP_STATUSES = [
  'pending_payment',
  'placed',
  'processing',
  'shipped',
  'delivered',
  'cancelled',
  'refunded',
];

export const PAYMENT_STATUSES = [
  'pending',
  'paid',
  'failed',
  'partially_refunded',
  'refunded',
  'expired',
  'cancelled',
];

export const PAYMENT_RECORD_STATUSES = [
  'created',
  'captured',
  'failed',
  'partially_refunded',
  'refunded',
  'expired',
  'cancelled',
];

export const REFUND_STATUSES = ['requested', 'processing', 'processed', 'rejected', 'failed'];

export const REFUND_REASONS = ['cancel', 'damaged', 'wrong_item', 'not_received', 'other'];

export const DISPUTE_STATUSES = ['open', 'under_review', 'resolved', 'rejected'];
