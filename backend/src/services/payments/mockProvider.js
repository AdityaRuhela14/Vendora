import crypto from 'node:crypto';
import { hmacSha256Hex } from '../../utils/payment.js';

/**
 * In-memory Razorpay-compatible double for automated tests and local E2E runs.
 * It mirrors the real provider contract (orders, captured/failed payments, refunds,
 * signatures) but is NEVER loaded when NODE_ENV=production.
 */
export function createMockProvider() {
  const orders = new Map();
  const payments = new Map();
  const refunds = new Map();
  const idempotentRefunds = new Map();
  let secret = 'test_mock_secret_vendora';

  const provider = {
    name: 'mock_test',
    isMock: true,
    get keyId() {
      return 'rzp_test_vendora_mock';
    },
    setSecret(value) {
      secret = value;
    },
    isConfigured() {
      return true;
    },
    reset() {
      orders.clear();
      payments.clear();
      refunds.clear();
      idempotentRefunds.clear();
    },
    orders,
    payments,
    refunds,
    async createOrder({ amount, currency = 'INR', receipt, notes = {}, expireBy }) {
      const id = `order_test_${crypto.randomBytes(8).toString('hex')}`;
      const order = { id, amount, currency, receipt, notes, status: 'created', expire_by: expireBy, created_at: Math.floor(Date.now() / 1000) };
      orders.set(id, order);
      return { ...order };
    },
    async fetchPayment(paymentId) {
      const payment = payments.get(paymentId);
      if (!payment) {
        const error = new Error('Payment not found');
        error.statusCode = 404;
        throw error;
      }
      return { ...payment };
    },
    /** Test helper: simulates the hosted checkout outcome. */
    simulatePayment({ orderId, outcome = 'captured', method = 'card' }) {
      const order = orders.get(orderId);
      if (!order) throw new Error('Mock provider order not found');
      const id = `pay_test_${crypto.randomBytes(8).toString('hex')}`;
      const captured = outcome === 'captured';
      const payment = {
        id,
        order_id: orderId,
        amount: order.amount,
        currency: order.currency,
        // Simulates an under-paid attempt when requested by tests.
        ...(outcome === 'underpaid' ? { amount: Math.max(1, order.amount - 100) } : {}),
        status: captured ? 'captured' : 'failed',
        method,
        captured,
        fee: 0,
        tax: 0,
      };
      payments.set(id, payment);
      return {
        razorpay_order_id: orderId,
        razorpay_payment_id: id,
        razorpay_signature: hmacSha256Hex(`${orderId}|${id}`, secret),
        status: payment.status,
      };
    },
    async refundPayment(paymentId, { amount, notes = {}, idempotencyKey }) {
      if (idempotencyKey && idempotentRefunds.has(idempotencyKey)) return { ...idempotentRefunds.get(idempotencyKey) };
      const payment = payments.get(paymentId);
      if (!payment) throw new Error('Mock provider payment not found');
      const refund = {
        id: `rfnd_test_${crypto.randomBytes(8).toString('hex')}`,
        payment_id: paymentId,
        amount,
        notes,
        status: 'processed',
        created_at: Math.floor(Date.now() / 1000),
      };
      refunds.set(refund.id, refund);
      if (idempotencyKey) idempotentRefunds.set(idempotencyKey, refund);
      return { ...refund };
    },
  };
  return provider;
}

export const mockProvider = createMockProvider();
export default mockProvider;
