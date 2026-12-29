import crypto from 'node:crypto';
import mongoose from 'mongoose';
import Cart from '../models/Cart.js';
import SKU from '../models/SKU.js';
import Product from '../models/Product.js';
import Vendor from '../models/Vendor.js';
import Address from '../models/Address.js';
import Coupon from '../models/Coupon.js';
import CouponRedemption from '../models/CouponRedemption.js';
import Order from '../models/Order.js';
import OrderItem from '../models/OrderItem.js';
import InventoryReservation from '../models/InventoryReservation.js';
import Payment from '../models/Payment.js';
import { getSettings } from './settingsService.js';
import { calculateTotals, DEFAULT_SETTINGS } from '../utils/pricing.js';
import { evaluateCoupon } from '../utils/pricing.js';
import { generateOrderNumber } from '../utils/payment.js';
import { runInTransaction } from '../utils/transaction.js';
import { addOutbox } from '../utils/outbox.js';
import ApiError from '../utils/ApiError.js';
import { ensureProviderOrder, buildCheckoutSession, serializeOrderSummary } from './paymentSessionService.js';
import { enqueueReservationExpiry, enqueueOutboxRelay } from '../jobs/queues.js';
import logger from '../config/logger.js';

export function normalizeCouponCode(code) {
  return String(code || '').trim().toUpperCase();
}

export function checkoutFingerprint({ addressId, couponCode, cart }) {
  const items = (cart?.items || [])
    .map((item) => ({ sku: String(item.sku?._id || item.sku), quantity: Number(item.quantity) }))
    .sort((a, b) => a.sku.localeCompare(b.sku));
  return crypto
    .createHash('sha256')
    .update(JSON.stringify({ addressId: String(addressId || ''), couponCode: normalizeCouponCode(couponCode), items }))
    .digest('hex');
}

function buildSessionPayload({ order, payment, settings, customer }) {
  return {
    order: serializeOrderSummary(order),
    checkout: buildCheckoutSession({ order, payment, settings, customer }),
    payment: { id: String(payment._id), status: payment.status, provider: payment.provider },
  };
}

async function respondWithExistingOrder({ existing, customer, settings }) {
  if (existing.status !== 'pending_payment') {
    throw ApiError.conflict('This checkout session is no longer payable', 'CHECKOUT_FINALIZED', {
      orderId: String(existing._id),
      orderNumber: existing.orderNumber,
      status: existing.status,
      paymentStatus: existing.paymentStatus,
    });
  }
  const payment = await Payment.findOne({ order: existing._id });
  if (!payment) throw ApiError.conflict('Payment record missing for this checkout', 'PAYMENT_RECORD_MISSING');
  const readyPayment = await ensureProviderOrder(existing, payment, { customer });
  return buildSessionPayload({ order: existing, payment: readyPayment, settings, customer });
}

/**
 * Validates the cart against live database records, calculates every monetary
 * value on the server, atomically reserves stock in a transaction, and creates
 * a pending order with immutable price snapshots.
 */
export async function createCheckout({ userId, idempotencyKey, addressId, couponCode = '' }) {
  const settings = await getSettings();
  const key = String(idempotencyKey || crypto.randomUUID()).trim();
  const normalizedCoupon = normalizeCouponCode(couponCode);

  const customer = await mongoose.model('User').findById(userId).lean();
  if (!customer) throw ApiError.unauthorized('Account no longer exists');

  const [cart, existing] = await Promise.all([
    Cart.findOne({ user: userId }).lean(),
    Order.findOne({ customer: userId, idempotencyKey: key }),
  ]);

  if (existing) {
    if (cart?.items?.length) {
      const fingerprint = checkoutFingerprint({ addressId, couponCode: normalizedCoupon, cart });
      if (fingerprint !== existing.checkoutFingerprint) {
        throw ApiError.conflict('This idempotency key was already used with a different cart', 'IDEMPOTENCY_KEY_REUSED');
      }
    }
    return respondWithExistingOrder({ existing, customer, settings });
  }

  if (!cart?.items?.length) throw ApiError.badRequest('Your cart is empty', 'CART_EMPTY');
  if (cart.items.length > 40) throw ApiError.badRequest('Too many distinct items in one order', 'CART_TOO_LARGE');

  const address = await Address.findOne({ _id: addressId, user: userId }).lean();
  if (!address) throw ApiError.badRequest('Delivery address not found for this account', 'INVALID_ADDRESS');

  // Normalise quantities by SKU (cart service prevents duplicate SKUs, this is defence in depth).
  const wanted = new Map();
  for (const item of cart.items) {
    const id = String(item.sku);
    wanted.set(id, (wanted.get(id) || 0) + Number(item.quantity));
  }
  const skuIds = [...wanted.keys()];
  const skus = await SKU.find({ _id: { $in: skuIds } }).lean();
  const skuById = new Map(skus.map((s) => [String(s._id), s]));
  if (skus.length !== skuIds.length) throw ApiError.conflict('One or more cart items no longer exist', 'CART_ITEM_UNAVAILABLE');

  const productIds = [...new Set(skus.map((s) => String(s.product)))];
  const vendorIds = [...new Set(skus.map((s) => String(s.vendor)))];
  const [products, vendors] = await Promise.all([
    Product.find({ _id: { $in: productIds } }).lean(),
    Vendor.find({ _id: { $in: vendorIds } }).lean(),
  ]);
  const productById = new Map(products.map((p) => [String(p._id), p]));
  const vendorById = new Map(vendors.map((v) => [String(v._id), v]));

  const lines = [];
  for (const [skuId, quantity] of wanted) {
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) {
      throw ApiError.badRequest('Each item quantity must be between 1 and 10', 'INVALID_QUANTITY');
    }
    const sku = skuById.get(skuId);
    const product = productById.get(String(sku.product));
    const vendor = vendorById.get(String(sku.vendor));
    if (!sku.isActive || !product || !vendor) {
      throw ApiError.conflict('An item in your cart is no longer available', 'CART_ITEM_UNAVAILABLE', { skuId });
    }
    if (String(product.vendor) !== String(sku.vendor) || String(product.vendor) !== String(vendor._id)) {
      throw ApiError.conflict('Catalogue ownership mismatch detected', 'CART_ITEM_UNAVAILABLE', { skuId });
    }
    if (product.status !== 'published' || product.moderationStatus !== 'approved' || vendor.status !== 'approved') {
      throw ApiError.conflict(`"${product.name}" is not available for purchase right now`, 'PRODUCT_UNAVAILABLE', { skuId });
    }
    const available = Number(sku.stock) - Number(sku.reserved);
    if (available < quantity) {
      throw ApiError.conflict(`Only ${Math.max(0, available)} unit(s) of "${product.name} — ${sku.title}" are available`, 'INSUFFICIENT_STOCK', {
        skuId,
        available: Math.max(0, available),
        requested: quantity,
      });
    }
    lines.push({
      skuId: sku._id,
      productId: product._id,
      vendorId: vendor._id,
      categoryId: product.category,
      vendorName: vendor.businessName,
      name: product.name,
      productSlug: product.slug,
      skuCode: sku.code,
      skuTitle: sku.title,
      image: product.images?.[0]?.url || '',
      unitPrice: sku.price,
      quantity,
      taxRate: settings.defaultTaxRate,
      commissionRate: vendor.commissionRate ?? settings.defaultCommissionRate,
    });
  }

  let coupon = null;
  if (normalizedCoupon) {
    coupon = await Coupon.findOne({ code: normalizedCoupon }).lean();
    const evaluation = evaluateCoupon(coupon, lines, new Date());
    if (!coupon || !evaluation.valid) {
      throw ApiError.badRequest(evaluation.reason || 'Invalid coupon code', 'COUPON_INVALID');
    }
    const usedByUser = await CouponRedemption.countDocuments({
      coupon: coupon._id,
      user: userId,
      status: { $in: ['reserved', 'redeemed'] },
    });
    if (coupon.perUserLimit != null && usedByUser >= coupon.perUserLimit) {
      throw ApiError.badRequest('You have already used this coupon the maximum number of times', 'COUPON_INVALID');
    }
  }

  let totals;
  try {
    totals = calculateTotals({ items: lines, coupon, settings, now: new Date() });
  } catch (error) {
    throw ApiError.badRequest(error.message, 'PRICING_ERROR');
  }

  const fingerprint = checkoutFingerprint({ addressId, couponCode: normalizedCoupon, cart });
  const now = new Date();
  const reservationExpiresAt = new Date(now.getTime() + settings.reservationMinutes * 60 * 1000);
  const shippingAddress = {
    fullName: address.fullName,
    phone: address.phone,
    line1: address.line1,
    line2: address.line2 || '',
    city: address.city,
    state: address.state,
    postalCode: address.postalCode,
    country: address.country || 'India',
  };

  let created;
  try {
    created = await runInTransaction(async (session) => {
      // Conditional cart clear: concurrent checkouts for the same customer conflict here,
      // the loser retries and then observes an empty cart (no duplicate order).
      const clearedCart = await Cart.findOneAndUpdate(
        { _id: cart._id, 'items.0': { $exists: true } },
        { $set: { items: [] } },
        { returnDocument: 'after', session },
      );
      if (!clearedCart) throw ApiError.badRequest('Your cart is empty', 'CART_EMPTY');

      // Reserve stock atomically. The $expr guard makes stock - reserved >= quantity a
      // single-document compare-and-set, so two buyers can never reserve the same last unit.
      const reserved = [];
      for (const line of lines) {
        const updated = await SKU.findOneAndUpdate(
          {
            _id: line.skuId,
            isActive: true,
            stock: { $gte: line.quantity },
            $expr: { $gte: [{ $subtract: ['$stock', '$reserved'] }, line.quantity] },
          },
          { $inc: { reserved: line.quantity } },
          { returnDocument: 'after', session },
        );
        if (!updated) {
          throw ApiError.conflict(`"${line.name} — ${line.skuTitle}" just went out of stock`, 'INSUFFICIENT_STOCK', {
            skuId: String(line.skuId),
            requested: line.quantity,
          });
        }
        reserved.push(updated);
      }

      if (coupon) {
        const freshCoupon = await Coupon.findById(coupon._id).session(session);
        const evaluation = evaluateCoupon(freshCoupon, lines, new Date());
        if (!freshCoupon || !evaluation.valid || evaluation.discount !== totals.discountTotal) {
          throw ApiError.badRequest(evaluation.reason || 'Coupon is no longer valid', 'COUPON_INVALID');
        }
        const usedByUser = await CouponRedemption.countDocuments({
          coupon: freshCoupon._id,
          user: userId,
          status: { $in: ['reserved', 'redeemed'] },
        }).session(session);
        if (freshCoupon.perUserLimit != null && usedByUser >= freshCoupon.perUserLimit) {
          throw ApiError.badRequest('You have already used this coupon the maximum number of times', 'COUPON_INVALID');
        }
        const filter = { _id: freshCoupon._id, isActive: true };
        if (freshCoupon.usageLimit != null) filter.usedCount = { $lt: freshCoupon.usageLimit };
        const claimedCoupon = await Coupon.findOneAndUpdate(filter, { $inc: { usedCount: 1 } }, { returnDocument: 'after', session });
        if (!claimedCoupon) throw ApiError.badRequest('Coupon usage limit reached', 'COUPON_INVALID');
      }

      const groupDocIds = new Map(totals.groups.map((g) => [String(g.vendorId), new mongoose.Types.ObjectId()]));
      const groups = totals.groups.map((g) => ({
        _id: groupDocIds.get(String(g.vendorId)),
        vendor: g.vendorId,
        vendorName: vendorById.get(String(g.vendorId))?.businessName || 'Vendor',
        status: 'pending_payment',
        subtotal: g.subtotal,
        discountTotal: g.discountTotal,
        taxTotal: g.taxTotal,
        shippingTotal: g.shippingTotal,
        total: g.total,
        commissionTotal: g.commissionTotal,
        vendorPayout: g.vendorPayout,
      }));

      const [order] = await Order.create(
        [
          {
            orderNumber: generateOrderNumber(now),
            customer: userId,
            status: 'pending_payment',
            paymentStatus: 'pending',
            currency: totals.currency,
            subtotal: totals.subtotal,
            discountTotal: totals.discountTotal,
            taxTotal: totals.taxTotal,
            shippingTotal: totals.shippingTotal,
            grandTotal: totals.grandTotal,
            refundedTotal: 0,
            couponCode: totals.coupon?.code || '',
            couponId: totals.coupon?.couponId || null,
            groups,
            shippingAddress,
            idempotencyKey: key,
            checkoutFingerprint: fingerprint,
            reservationExpiresAt,
            statusHistory: [{ status: 'pending_payment', at: now, note: 'Checkout created; stock reserved' }],
          },
        ],
        { session },
      );

      const itemDocs = totals.items.map((item) => ({
        order: order._id,
        groupId: groupDocIds.get(String(item.vendorId)),
        vendor: item.vendorId,
        customer: userId,
        product: item.productId,
        sku: item.skuId,
        productName: item.name,
        productSlug: item.productSlug,
        skuCode: item.skuCode,
        skuTitle: item.skuTitle,
        image: item.image,
        unitPrice: item.unitPrice,
        quantity: item.quantity,
        subtotal: item.subtotal,
        discount: item.discount,
        taxRate: item.taxRate,
        taxAmount: item.taxAmount,
        lineTotal: item.lineTotal,
        commissionRate: item.commissionRate,
        commissionAmount: item.commissionAmount,
        vendorPayout: item.vendorPayout,
        status: 'pending_payment',
      }));
      const items = await OrderItem.insertMany(itemDocs, { session });

      await InventoryReservation.insertMany(
        items.map((item) => ({
          order: order._id,
          orderItem: item._id,
          sku: item.sku,
          vendor: item.vendor,
          quantity: item.quantity,
          status: 'held',
          expiresAt: reservationExpiresAt,
        })),
        { session },
      );

      const [payment] = await Payment.create(
        [
          {
            order: order._id,
            customer: userId,
            provider: 'razorpay',
            amount: totals.grandTotal,
            currency: totals.currency,
            status: 'created',
            notes: { orderNumber: order.orderNumber },
          },
        ],
        { session },
      );
      order.payment = payment._id;
      await Order.updateOne({ _id: order._id }, { $set: { payment: payment._id } }, { session });

      if (coupon) {
        await CouponRedemption.create(
          [
            {
              coupon: coupon._id,
              user: userId,
              order: order._id,
              discountAmount: totals.discountTotal,
              status: 'reserved',
            },
          ],
          { session },
        );
      }

      await addOutbox(session, {
        eventType: 'order.created',
        aggregateType: 'Order',
        aggregateId: order._id,
        payload: { orderId: String(order._id), orderNumber: order.orderNumber, customerId: String(userId), total: order.grandTotal },
      });

      return { orderId: order._id, paymentId: payment._id };
    });
  } catch (error) {
    // Concurrent duplicate submission with the same key: return the winner's checkout.
    if (error?.code === 'CART_EMPTY' || error?.code === 11000) {
      const winner = await Order.findOne({ customer: userId, idempotencyKey: key });
      if (winner) return respondWithExistingOrder({ existing: winner, customer, settings });
    }
    if (error?.code === 11000) {
      throw ApiError.conflict('Checkout conflicted with another request. Please retry.', 'CHECKOUT_CONFLICT');
    }
    throw error;
  }

  const [order, payment] = await Promise.all([Order.findById(created.orderId), Payment.findById(created.paymentId)]);

  // Best-effort delayed job; the worker sweeper is the durable fallback.
  const delay = Math.max(0, new Date(order.reservationExpiresAt).getTime() - Date.now());
  enqueueReservationExpiry(String(order._id), delay).catch((error) => logger.warn({ err: error.message }, 'Could not enqueue reservation expiry'));

  // External provider call happens after the transaction has committed.
  let readyPayment;
  try {
    readyPayment = await ensureProviderOrder(order, payment, { customer });
  } catch (error) {
    throw error;
  }

  return buildSessionPayload({ order, payment: readyPayment, settings, customer });
}

export { buildSessionPayload };
