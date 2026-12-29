import Payment from '../models/Payment.js';
import ApiError from '../utils/ApiError.js';
import logger from '../config/logger.js';
import { getPaymentProvider } from './payments/provider.js';

/**
 * Lazily creates the provider order after the local transaction has committed.
 * The external HTTP request is never made while holding a database transaction.
 */
export async function ensureProviderOrder(order, payment, { customer = null } = {}) {
  let current = payment;
  if (!current.providerOrderId) {
    const provider = getPaymentProvider();
    if (!provider.isConfigured()) {
      throw new ApiError(503, 'Payments are not configured on this server', { code: 'PAYMENTS_NOT_CONFIGURED' });
    }
    let created;
    try {
      created = await provider.createOrder({
        amount: current.amount,
        currency: current.currency,
        receipt: String(current._id),
        notes: { orderId: String(order._id), orderNumber: order.orderNumber },
        expireBy: Math.floor(new Date(order.reservationExpiresAt).getTime() / 1000),
        customer,
      });
    } catch (error) {
      logger.error({ err: error.message, paymentId: String(current._id) }, 'Provider order creation failed');
      if (error instanceof ApiError) throw error;
      throw new ApiError(502, 'Could not initialise payment with the provider. Please retry.', { code: 'PAYMENT_INIT_FAILED' });
    }
    if (!created?.id) throw new ApiError(502, 'Payment provider returned an invalid order', { code: 'PAYMENT_INIT_FAILED' });
    current =
      (await Payment.findOneAndUpdate(
        { _id: current._id, $or: [{ providerOrderId: { $exists: false } }, { providerOrderId: null }, { providerOrderId: '' }] },
        { $set: { providerOrderId: created.id } },
        { returnDocument: 'after' },
      )) || (await Payment.findById(current._id));
  }
  return current;
}

export function buildCheckoutSession({ order, payment, settings, customer = null, provider = getPaymentProvider() }) {
  return {
    provider: provider.name,
    isMock: Boolean(provider.isMock),
    testMode: String(provider.keyId || '').startsWith('rzp_test_') || Boolean(provider.isMock),
    keyId: provider.isMock ? 'rzp_test_vendora_mock' : provider.keyId,
    providerOrderId: payment.providerOrderId,
    amount: payment.amount,
    currency: payment.currency,
    orderId: String(order._id),
    orderNumber: order.orderNumber,
    name: settings.platformName || 'Vendora',
    description: `Order ${order.orderNumber}`,
    prefill: {
      name: customer?.name || order.shippingAddress?.fullName || '',
      email: customer?.email || '',
      contact: customer?.phone || order.shippingAddress?.phone || '',
    },
    expiresAt: order.reservationExpiresAt,
  };
}

export function serializeOrderSummary(order) {
  return {
    id: String(order._id),
    orderNumber: order.orderNumber,
    status: order.status,
    paymentStatus: order.paymentStatus,
    currency: order.currency,
    subtotal: order.subtotal,
    discountTotal: order.discountTotal,
    taxTotal: order.taxTotal,
    shippingTotal: order.shippingTotal,
    grandTotal: order.grandTotal,
    reservationExpiresAt: order.reservationExpiresAt,
    groups: (order.groups || []).map((g) => ({
      id: String(g._id),
      vendor: String(g.vendor),
      vendorName: g.vendorName,
      status: g.status,
      total: g.total,
      shippingTotal: g.shippingTotal,
    })),
  };
}
