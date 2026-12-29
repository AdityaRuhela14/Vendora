import Razorpay from 'razorpay';
import env from '../../config/env.js';
import ApiError from '../../utils/ApiError.js';

let client = null;

function getClient() {
  if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) {
    throw new ApiError(503, 'Razorpay is not configured on this server', { code: 'PAYMENTS_NOT_CONFIGURED' });
  }
  if (!client) {
    client = new Razorpay({ key_id: env.RAZORPAY_KEY_ID, key_secret: env.RAZORPAY_KEY_SECRET });
  }
  return client;
}

function wrapProviderError(error, action) {
  const description = error?.error?.description || error?.message || 'Razorpay request failed';
  return new ApiError(502, `Payment provider error: ${description}`, { code: 'PAYMENT_PROVIDER_ERROR', details: { action } });
}

/** Real Razorpay integration. All calls happen server-side; the secret never reaches clients. */
export const realProvider = {
  name: 'razorpay',
  isMock: false,
  get keyId() {
    return env.RAZORPAY_KEY_ID;
  },
  isConfigured() {
    return Boolean(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET);
  },
  async createOrder({ amount, currency = 'INR', receipt, notes = {}, expireBy }) {
    try {
      const payload = { amount, currency, receipt, notes, payment_capture: 1 };
      if (expireBy) payload.expire_by = expireBy;
      const order = await getClient().orders.create(payload);
      return { id: order.id, amount: order.amount, currency: order.currency, status: order.status, receipt: order.receipt };
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw wrapProviderError(error, 'createOrder');
    }
  },
  async fetchPayment(paymentId) {
    try {
      const payment = await getClient().payments.fetch(paymentId);
      return {
        id: payment.id,
        order_id: payment.order_id,
        amount: payment.amount,
        currency: payment.currency,
        status: payment.status,
        method: payment.method,
        captured: payment.captured,
        fee: payment.fee,
        tax: payment.tax,
      };
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw wrapProviderError(error, 'fetchPayment');
    }
  },
  async refundPayment(paymentId, { amount, notes = {}, idempotencyKey }) {
    try {
      const auth = Buffer.from(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`).toString('base64');
      if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) {
        throw new ApiError(503, 'Razorpay is not configured on this server', { code: 'PAYMENTS_NOT_CONFIGURED' });
      }
      const response = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}/refund`, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/json',
          'X-Razorpay-Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify({ amount, notes, speed: 'normal' }),
        signal: AbortSignal.timeout(15000),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new ApiError(502, `Payment provider error: ${body?.error?.description || response.statusText}`, {
          code: 'PAYMENT_PROVIDER_ERROR',
          details: { action: 'refundPayment' },
        });
      }
      return { id: body.id, payment_id: body.payment_id, amount: body.amount, status: body.status, created_at: body.created_at };
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw wrapProviderError(error, 'refundPayment');
    }
  },
};

export default realProvider;
