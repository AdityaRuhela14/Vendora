import crypto from 'node:crypto';

export function hmacSha256Hex(data, secret) {
  return crypto.createHmac('sha256', secret).update(data).digest('hex');
}

export function safeEqualHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/** Razorpay Checkout signature: HMAC_SHA256("<razorpay_order_id>|<razorpay_payment_id>", key_secret). */
export function verifyPaymentSignature({ orderId, paymentId, signature }, keySecret) {
  if (!orderId || !paymentId || !signature || !keySecret) return false;
  const expected = hmacSha256Hex(`${orderId}|${paymentId}`, keySecret);
  return safeEqualHex(expected, signature);
}

/** Razorpay webhook signature: HMAC_SHA256(rawRequestBody, webhookSecret). */
export function verifyWebhookSignature(rawBody, signature, webhookSecret) {
  if (!rawBody || !signature || !webhookSecret) return false;
  const body = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(rawBody);
  const expected = hmacSha256Hex(body, webhookSecret);
  return safeEqualHex(expected, signature);
}

/**
 * Validates the provider payment entity against the local payment record.
 * A frontend callback alone is never sufficient proof of payment.
 */
export function validateProviderPayment(providerPayment, paymentRecord, expectedCurrency = 'INR') {
  const errors = [];
  if (!providerPayment) errors.push('Provider payment missing');
  if (providerPayment && providerPayment.order_id !== paymentRecord.providerOrderId) errors.push('Provider order id mismatch');
  if (providerPayment && Number(providerPayment.amount) !== Number(paymentRecord.amount)) errors.push('Amount mismatch');
  if (providerPayment && String(providerPayment.currency).toUpperCase() !== String(expectedCurrency).toUpperCase()) {
    errors.push('Currency mismatch');
  }
  if (providerPayment && providerPayment.status !== 'captured') errors.push('Payment is not captured');
  return { valid: errors.length === 0, errors };
}

export function generateOrderNumber(now = new Date()) {
  const y = now.getUTCFullYear().toString().slice(-2);
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  const rand = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `VND-${y}${m}${d}-${rand}`;
}

export function generateInvoiceNumber(orderNumber) {
  return `INV-${orderNumber.replace(/^VND-/, '')}`;
}
