import { describe, it, expect } from 'vitest';
import crypto from 'node:crypto';
import {
  createUser,
  createVendor,
  createCategory,
  createProduct,
  createAddress,
  createCoupon,
  addCartItem,
  postCheckout,
  post,
  get,
  createPendingOrder,
  createPaidOrder,
  simulatePayment,
  verifyPayment,
  orderDoc,
  skuDoc,
  nextId,
} from '../helpers.js';
import Order from '../../src/models/Order.js';
import OrderItem from '../../src/models/OrderItem.js';
import Payment from '../../src/models/Payment.js';
import SKU from '../../src/models/SKU.js';
import InventoryReservation from '../../src/models/InventoryReservation.js';
import Coupon from '../../src/models/Coupon.js';
import CouponRedemption from '../../src/models/CouponRedemption.js';
import Refund from '../../src/models/Refund.js';
import { releasePendingOrder } from '../../src/services/orderService.js';
import mockProvider from '../../src/services/payments/mockProvider.js';

async function setupShop({ price = 100000, stock = 10, vendorStock = null } = {}) {
  const category = await createCategory();
  const { vendor, vendorUser } = await createVendor();
  const { product, skus } = await createProduct({ vendor, category, price, stock });
  return { category, vendor, vendorUser, product, sku: skus[0] };
}

describe('Checkout, inventory reservation and payment confirmation', () => {
  it('creates a pending order with server-computed totals and held reservations', async () => {
    const { vendor, sku } = await setupShop({ price: 100000, stock: 5 });
    const customer = await createUser();
    const address = await createAddress(customer);
    const pending = await createPendingOrder({ user: customer, address, sku, quantity: 2 });

    expect(pending.order).toMatchObject({ status: 'pending_payment', paymentStatus: 'pending', subtotal: 200000, discountTotal: 0, taxTotal: 36000, shippingTotal: 0, grandTotal: 236000 });
    expect(pending.order.groups).toHaveLength(1);
    expect(pending.order.groups[0].vendor).toBe(String(vendor._id));
    // Commission / payout breakdowns are internal and never exposed in the customer DTO.
    expect(pending.order.groups[0].commissionTotal).toBeUndefined();
    expect(pending.order.groups[0].vendorPayout).toBeUndefined();
    const raw = await orderDoc(pending.order.id);
    expect(raw.groups[0].commissionTotal).toBe(20000);
    expect(raw.groups[0].vendorPayout).toBe(216000);
    expect(pending.checkout).toMatchObject({ provider: 'mock_test', isMock: true, amount: 236000, currency: 'INR' });
    expect(pending.checkout.keySecret).toBeUndefined();

    // Reservation is held; stock is untouched until capture.
    const afterSku = await skuDoc(sku._id);
    expect(afterSku.stock).toBe(5);
    expect(afterSku.reserved).toBe(2);
    const reservations = await InventoryReservation.find({ order: pending.order.id }).lean();
    expect(reservations).toHaveLength(1);
    expect(reservations[0]).toMatchObject({ status: 'held', quantity: 2 });

    // The cart was cleared atomically.
    const cart = await get('/cart', customer);
    expect(cart.body.data.cart.items).toHaveLength(0);
  });

  it('ACCEPTANCE: final-unit race — exactly one of several concurrent buyers succeeds; stock never goes negative', async () => {
    const { sku } = await setupShop({ price: 50000, stock: 1 });
    const buyers = await Promise.all(Array.from({ length: 6 }, () => createUser()));
    const addresses = await Promise.all(buyers.map((b) => createAddress(b)));
    for (const buyer of buyers) {
      const added = await addCartItem(buyer, sku._id, 1);
      expect(added.status).toBe(201);
    }

    const responses = await Promise.all(buyers.map((buyer, i) => postCheckout(buyer, addresses[i]._id, { idempotencyKey: `race-${nextId('k')}` })));
    const statuses = responses.map((r) => r.status);
    const winners = responses.filter((r) => r.status === 201);
    const losers = responses.filter((r) => r.status !== 201);
    expect(winners).toHaveLength(1);
    expect(losers).toHaveLength(5);
    for (const loser of losers) {
      expect(loser.status).toBe(409);
      expect(['INSUFFICIENT_STOCK', 'CART_EMPTY', 'CHECKOUT_CONFLICT']).toContain(loser.body.error.code);
    }

    const after = await skuDoc(sku._id);
    expect(after.stock).toBe(1);
    expect(after.reserved).toBe(1);
    expect(after.stock - after.reserved).toBe(0);
    // Only one pending order exists for this SKU.
    const orders = await Order.find({}).lean();
    expect(orders).toHaveLength(1);
    expect(await InventoryReservation.countDocuments({ status: 'held' })).toBe(1);
    // Losers' carts remain intact so they can retry later.
    const stillInCart = await Promise.all(buyers.map((b) => get('/cart', b)));
    expect(stillInCart.filter((c) => c.body.data.cart.items.length === 1)).toHaveLength(5);
  });

  it('ACCEPTANCE: repeated checkout with the same idempotency key never creates a duplicate order or double reservation', async () => {
    const { sku } = await setupShop({ stock: 5, price: 80000 });
    const customer = await createUser();
    const address = await createAddress(customer);
    const key = `idem-${crypto.randomUUID()}`;

    await addCartItem(customer, sku._id, 2);
    const first = await postCheckout(customer, address._id, { idempotencyKey: key });
    expect(first.status).toBe(201);
    expect(first.body.data.order.grandTotal).toBe(2 * 80000 * 1.18);

    const second = await postCheckout(customer, address._id, { idempotencyKey: key });
    expect(second.status).toBe(201);
    expect(second.body.data.order.id).toBe(first.body.data.order.id);
    expect(second.body.data.order.orderNumber).toBe(first.body.data.order.orderNumber);
    expect(second.body.data.checkout.providerOrderId).toBe(first.body.data.checkout.providerOrderId);

    expect(await Order.countDocuments({ customer: customer._id })).toBe(1);
    const after = await skuDoc(sku._id);
    expect(after.reserved).toBe(2);
    // Only one provider order was created for the payment.
    const payment = await Payment.findOne({ order: first.body.data.order.id }).lean();
    expect(payment.providerOrderId).toBe(first.body.data.checkout.providerOrderId);
    expect(mockProvider.orders.size).toBe(1);
  });

  it('handles concurrent duplicate submissions with the SAME idempotency key without creating two orders', async () => {
    const { sku } = await setupShop({ stock: 5, price: 40000 });
    const customer = await createUser();
    const address = await createAddress(customer);
    const key = `same-${crypto.randomUUID()}`;
    await addCartItem(customer, sku._id, 1);

    const [a, b, c] = await Promise.all([
      postCheckout(customer, address._id, { idempotencyKey: key }),
      postCheckout(customer, address._id, { idempotencyKey: key }),
      postCheckout(customer, address._id, { idempotencyKey: key }),
    ]);
    const orders = await Order.find({}).lean();
    expect(orders).toHaveLength(1);
    for (const res of [a, b, c]) {
      expect([201, 409]).toContain(res.status);
      if (res.status === 201) expect(res.body.data.order.id).toBe(String(orders[0]._id));
    }
    expect([a, b, c].some((r) => r.status === 201)).toBe(true);
    const after = await skuDoc(sku._id);
    expect(after.reserved).toBe(1);
  });

  it('rejects reusing an idempotency key for a different cart with 409 IDEMPOTENCY_KEY_REUSED', async () => {
    const { sku } = await setupShop({ stock: 5, price: 30000 });
    const { sku: sku2 } = await setupShop({ stock: 5, price: 35000 });
    const customer = await createUser();
    const address = await createAddress(customer);
    const key = `reuse-${crypto.randomUUID()}`;
    await addCartItem(customer, sku._id, 1);
    const first = await postCheckout(customer, address._id, { idempotencyKey: key });
    expect(first.status).toBe(201);

    await addCartItem(customer, sku2._id, 1);
    const reused = await postCheckout(customer, address._id, { idempotencyKey: key });
    expect(reused.status).toBe(409);
    expect(reused.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(await Order.countDocuments({})).toBe(1);
    // Neither SKU was reserved by the rejected attempt.
    expect((await skuDoc(sku._id)).reserved).toBe(1);
    expect((await skuDoc(sku2._id)).reserved).toBe(0);
  });

  it('rejects malformed idempotency keys and unknown addresses', async () => {
    const { sku } = await setupShop({ stock: 5 });
    const customer = await createUser();
    const address = await createAddress(customer);
    await addCartItem(customer, sku._id, 1);
    const badKey = await post('/checkout', { addressId: String(address._id) }, customer).set('Idempotency-Key', 'short');
    expect(badKey.status).toBe(400);
    expect(badKey.body.error.code).toBe('INVALID_IDEMPOTENCY_KEY');
    const otherUser = await createUser();
    const badAddress = await postCheckout(customer, (await createAddress(otherUser))._id, { idempotencyKey: `k-${crypto.randomUUID()}` });
    expect(badAddress.status).toBe(400);
    expect(badAddress.body.error.code).toBe('INVALID_ADDRESS');
  });

  it('ACCEPTANCE: failed payment never marks the order paid and releases no stock incorrectly', async () => {
    const { sku } = await setupShop({ stock: 3, price: 60000 });
    const customer = await createUser();
    const address = await createAddress(customer);
    const pending = await createPendingOrder({ user: customer, address, sku, quantity: 1 });

    const failedAttempt = await simulatePayment(customer, pending.checkout.providerOrderId, 'failed');
    expect(failedAttempt.status).toBe('failed');
    const verify = await verifyPayment(customer, failedAttempt);
    expect(verify.status).toBe(400);
    expect(verify.body.success).toBe(false);

    let order = await orderDoc(pending.order.id);
    let payment = await Payment.findOne({ order: pending.order.id }).lean();
    expect(order.status).toBe('pending_payment');
    expect(order.paymentStatus).toBe('pending');
    expect(order.paidAt).toBeUndefined();
    expect(payment.status).toBe('created');
    expect(payment.captured).toBe(false);
    let afterSku = await skuDoc(sku._id);
    expect(afterSku.stock).toBe(3);
    expect(afterSku.reserved).toBe(1);

    // A later successful attempt for the same pending order still works and commits stock exactly once.
    const good = await simulatePayment(customer, pending.checkout.providerOrderId, 'captured');
    const verifyGood = await verifyPayment(customer, good);
    expect(verifyGood.status).toBe(200);
    order = await orderDoc(pending.order.id);
    expect(order.status).toBe('placed');
    expect(order.paymentStatus).toBe('paid');
    afterSku = await skuDoc(sku._id);
    expect(afterSku.stock).toBe(2);
    expect(afterSku.reserved).toBe(0);
  });

  it('rejects underpaid payments and never confirms an order on amount mismatch', async () => {
    const { sku } = await setupShop({ stock: 3, price: 75000 });
    const customer = await createUser();
    const address = await createAddress(customer);
    const pending = await createPendingOrder({ user: customer, address, sku, quantity: 1 });
    const under = await simulatePayment(customer, pending.checkout.providerOrderId, 'underpaid');
    expect(under.razorpay_signature).toBeTruthy(); // signature is valid, but the amount is not
    const verify = await verifyPayment(customer, under);
    expect(verify.status).toBe(400);
    expect(verify.body.error.code).toBe('PAYMENT_VERIFICATION_FAILED');
    const order = await orderDoc(pending.order.id);
    expect(order.paymentStatus).toBe('pending');
    expect(order.status).toBe('pending_payment');
    expect((await skuDoc(sku._id)).stock).toBe(3);
  });

  it('rejects tampered payment signatures and payments belonging to another account', async () => {
    const { sku } = await setupShop({ stock: 3 });
    const alice = await createUser();
    const bob = await createUser();
    const aliceAddress = await createAddress(alice);
    const pending = await createPendingOrder({ user: alice, address: aliceAddress, sku, quantity: 1 });
    const simulated = await simulatePayment(alice, pending.checkout.providerOrderId, 'captured');

    const tampered = await post(
      '/payments/verify',
      { razorpay_order_id: simulated.razorpay_order_id, razorpay_payment_id: simulated.razorpay_payment_id, razorpay_signature: 'deadbeef'.repeat(8) },
      alice,
    );
    expect(tampered.status).toBe(400);
    expect(tampered.body.error.code).toBe('INVALID_PAYMENT_SIGNATURE');

    const byBob = await verifyPayment(bob, simulated);
    expect(byBob.status).toBe(403);
    expect(byBob.body.error.code).toBe('PAYMENT_OWNERSHIP');
    // Neither attempt changed the order.
    const order = await orderDoc(pending.order.id);
    expect(order.status).toBe('pending_payment');
    expect((await skuDoc(sku._id)).stock).toBe(3);
  });

  it('confirms payment idempotently: repeated verification and concurrent verifications commit stock exactly once', async () => {
    const { sku } = await setupShop({ stock: 5 });
    const customer = await createUser();
    const address = await createAddress(customer);
    const pending = await createPendingOrder({ user: customer, address, sku, quantity: 2 });
    const simulated = await simulatePayment(customer, pending.checkout.providerOrderId, 'captured');

    const results = await Promise.all([verifyPayment(customer, simulated), verifyPayment(customer, simulated), verifyPayment(customer, simulated)]);
    // All calls return 200; exactly one performed the capture.
    for (const res of results) expect(res.status).toBe(200);
    expect(results.filter((r) => r.body.data.alreadyProcessed === false)).toHaveLength(1);

    const again = await verifyPayment(customer, simulated);
    expect(again.status).toBe(200);
    expect(again.body.data.alreadyProcessed).toBe(true);

    const after = await skuDoc(sku._id);
    expect(after.stock).toBe(3);
    expect(after.reserved).toBe(0);
    const order = await orderDoc(pending.order.id);
    expect(order.status).toBe('placed');
    expect(order.groups.every((g) => g.status === 'placed')).toBe(true);
    expect(await InventoryReservation.countDocuments({ order: order._id, status: 'committed' })).toBe(1);
  });

  it('ACCEPTANCE: expired reservations are released exactly once even with concurrent release attempts', async () => {
    const { sku } = await setupShop({ stock: 4, price: 45000 });
    const customer = await createUser();
    const address = await createAddress(customer);
    const pending = await createPendingOrder({ user: customer, address, sku, quantity: 3 });
    expect((await skuDoc(sku._id)).reserved).toBe(3);

    await Order.updateOne({ _id: pending.order.id }, { $set: { reservationExpiresAt: new Date(Date.now() - 60_000) } });
    const results = await Promise.all([
      releasePendingOrder({ orderId: pending.order.id, reason: 'expired' }),
      releasePendingOrder({ orderId: pending.order.id, reason: 'expired' }),
      releasePendingOrder({ orderId: pending.order.id, reason: 'expired' }),
    ]);
    expect(results.filter((r) => r.released)).toHaveLength(1);
    const later = await releasePendingOrder({ orderId: pending.order.id, reason: 'expired' });
    expect(later.released).toBe(false);

    const order = await orderDoc(pending.order.id);
    expect(order).toMatchObject({ status: 'expired', paymentStatus: 'expired' });
    const after = await skuDoc(sku._id);
    expect(after.stock).toBe(4);
    expect(after.reserved).toBe(0);
    const payment = await Payment.findOne({ order: pending.order.id }).lean();
    expect(payment.status).toBe('expired');
    expect(await InventoryReservation.countDocuments({ order: pending.order.id, status: 'released' })).toBe(1);
    expect(await InventoryReservation.countDocuments({ order: pending.order.id, status: 'held' })).toBe(0);
  });

  it('does not release a reservation before it expires and allows the customer to cancel a pending order exactly once', async () => {
    const { sku } = await setupShop({ stock: 2 });
    const customer = await createUser();
    const address = await createAddress(customer);
    const pending = await createPendingOrder({ user: customer, address, sku, quantity: 2 });

    const early = await releasePendingOrder({ orderId: pending.order.id, reason: 'expired' });
    expect(early.released).toBe(false);
    expect((await skuDoc(sku._id)).reserved).toBe(2);

    const cancel1 = await post(`/orders/${pending.order.id}/cancel`, {}, customer);
    expect(cancel1.status).toBe(200);
    const cancel2 = await post(`/orders/${pending.order.id}/cancel`, {}, customer);
    expect(cancel2.status).toBe(409);
    const order = await orderDoc(pending.order.id);
    expect(order.status).toBe('cancelled');
    const after = await skuDoc(sku._id);
    expect(after.reserved).toBe(0);
    expect(after.stock).toBe(2);
  });

  it('ACCEPTANCE: a late capture after expiry never commits stock and opens a full refund request automatically', async () => {
    const { sku } = await setupShop({ stock: 5, price: 120000 });
    const customer = await createUser();
    const address = await createAddress(customer);
    const pending = await createPendingOrder({ user: customer, address, sku, quantity: 2 });
    await Order.updateOne({ _id: pending.order.id }, { $set: { reservationExpiresAt: new Date(Date.now() - 60_000) } });
    const released = await releasePendingOrder({ orderId: pending.order.id, reason: 'expired' });
    expect(released.released).toBe(true);
    expect((await skuDoc(sku._id)).reserved).toBe(0);

    // Customer still completes payment at the provider (e.g. bank page left open).
    const simulated = await simulatePayment(customer, pending.checkout.providerOrderId, 'captured');
    const verify = await verifyPayment(customer, simulated);
    expect(verify.status).toBe(200);
    expect(verify.body.data.lateCapture).toBe(true);
    expect(verify.body.data.order.status).toBe('expired');

    const after = await skuDoc(sku._id);
    expect(after.stock).toBe(5); // stock was never committed
    expect(after.reserved).toBe(0);
    const payment = await Payment.findOne({ order: pending.order.id }).lean();
    expect(payment.status).toBe('captured');
    expect(payment.captured).toBe(true);

    const refunds = await Refund.find({ order: pending.order.id }).lean();
    expect(refunds).toHaveLength(1);
    expect(refunds[0]).toMatchObject({ status: 'requested', isLatePayment: true, amount: pending.order.grandTotal });

    // Replaying verification does not create a second refund or duplicate anything.
    const replay = await verifyPayment(customer, simulated);
    expect(replay.status).toBe(200);
    expect(await Refund.countDocuments({ order: pending.order.id })).toBe(1);

    // Admin can approve the late-payment refund; it is processed through the provider and marked refunded.
    const admin = await (await import('../helpers.js')).createAdmin();
    const approve = await post(`/admin/refunds/${refunds[0]._id}/approve`, { note: 'Late capture refunded' }, admin);
    expect(approve.status).toBe(200);
    expect(approve.body.data.refund.status).toBe('processed');
    const finalOrder = await orderDoc(pending.order.id);
    expect(finalOrder.paymentStatus).toBe('refunded');
    expect(finalOrder.refundedTotal).toBe(pending.order.grandTotal);
    const finalSku = await skuDoc(sku._id);
    expect(finalSku.stock).toBe(5);
    expect(finalSku.reserved).toBe(0);
  });

  it('applies a coupon server-side, records redemption, and restores the coupon on expiry', async () => {
    const { sku } = await setupShop({ stock: 10, price: 100000 });
    const customer = await createUser();
    const address = await createAddress(customer);
    const coupon = await createCoupon({ type: 'percent', value: 10, maxDiscount: 20000, minOrderAmount: 99900, perUserLimit: 1, usageLimit: 5 });

    await addCartItem(customer, sku._id, 1);
    const preview = await post('/cart/preview', { couponCode: coupon.code }, customer);
    expect(preview.status).toBe(200);
    expect(preview.body.data.quote).toMatchObject({ subtotal: 100000, discountTotal: 10000, taxTotal: 16200, shippingTotal: 0, grandTotal: 106200 });

    const badPreview = await post('/cart/preview', { couponCode: 'NOPE404' }, customer);
    expect(badPreview.status).toBe(200);
    expect(badPreview.body.data.quote.coupon.valid).toBe(false);

    const pendingRes = await postCheckout(customer, address._id, { idempotencyKey: `coupon-${crypto.randomUUID()}`, couponCode: coupon.code });
    expect(pendingRes.status).toBe(201);
    const pending = pendingRes.body.data;
    expect(pending.order).toMatchObject({ subtotal: 100000, discountTotal: 10000, taxTotal: 16200, shippingTotal: 0, grandTotal: 106200 });
    expect(pending.order.groups[0].total).toBe(106200);
    expect((await orderDoc(pending.order.id)).couponCode).toBe(coupon.code);
    expect((await Coupon.findById(coupon._id).lean()).usedCount).toBe(1);

    const redemption = await CouponRedemption.findOne({ order: pending.order.id }).lean();
    expect(redemption.status).toBe('reserved');

    // Same customer cannot reuse a per-user-limit-1 coupon on a second order.
    await addCartItem(customer, sku._id, 1);
    const second = await postCheckout(customer, address._id, { idempotencyKey: `c-${crypto.randomUUID()}`, couponCode: coupon.code });
    expect(second.status).toBe(400);
    expect(second.body.error.code).toBe('COUPON_INVALID');
    // The failed checkout rolled back the cart clear and any reservation.
    expect((await skuDoc(sku._id)).reserved).toBe(1);
    expect((await get('/cart', customer)).body.data.cart.items).toHaveLength(1);

    // Expiring the first order restores coupon usage.
    await Order.updateOne({ _id: pending.order.id }, { $set: { reservationExpiresAt: new Date(Date.now() - 1000) } });
    const released = await releasePendingOrder({ orderId: pending.order.id, reason: 'expired' });
    expect(released.released).toBe(true);
    expect((await Coupon.findById(coupon._id).lean()).usedCount).toBe(0);
    expect((await CouponRedemption.findOne({ order: pending.order.id }).lean()).status).toBe('released');
    expect((await skuDoc(sku._id)).reserved).toBe(0);
  });

  it('never trusts client-supplied prices or totals (mass assignment is rejected)', async () => {
    const { sku } = await setupShop({ stock: 5, price: 200000 });
    const customer = await createUser();
    const address = await createAddress(customer);
    await addCartItem(customer, sku._id, 1);
    const tampered = await post('/checkout', { addressId: String(address._id), grandTotal: 1, subtotal: 1, items: [{ skuId: String(sku._id), unitPrice: 1, quantity: 1 }] }, customer).set('Idempotency-Key', `tamper-${crypto.randomUUID()}`);
    expect(tampered.status).toBe(400);
    expect(await Order.countDocuments({})).toBe(0);

    const tamperedCart = await post('/cart/items', { skuId: String(sku._id), quantity: 1, price: 1 }, customer);
    expect(tamperedCart.status).toBe(400);

    // Clear the single unit added above so the helper creates a one-unit order.
    const cleared = await (await import('../helpers.js')).del('/cart', customer);
    expect(cleared.status).toBe(200);
    const pending = await createPendingOrder({ user: customer, address, sku, quantity: 1 });
    expect(pending.order.grandTotal).toBe(236000);
    expect(pending.checkout.amount).toBe(236000);
  });

  it('rejects checkout for suspended vendors, unpublished products, or insufficient stock', async () => {
    const category = await createCategory();
    const { vendor } = await createVendor();
    const { product, skus } = await createProduct({ vendor, category, stock: 5 });
    const customer = await createUser();
    const address = await createAddress(customer);
    await addCartItem(customer, skus[0]._id, 2);

    const models = (await import('../../src/models/index.js')).default;
    const { Vendor, Product } = models;
    // Vendor gets suspended after the item was added.
    await Vendor.updateOne({ _id: vendor._id }, { $set: { status: 'suspended' } });
    const blocked = await postCheckout(customer, address._id, { idempotencyKey: `sus-${crypto.randomUUID()}` });
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.code).toBe('PRODUCT_UNAVAILABLE');
    await Vendor.updateOne({ _id: vendor._id }, { $set: { status: 'approved' } });

    // Another buyer takes 4 of the 5 units while 2 are in this customer's cart.
    await SKU.updateOne({ _id: skus[0]._id }, { $set: { reserved: 4 } });
    const noStock = await postCheckout(customer, address._id, { idempotencyKey: `oos-${crypto.randomUUID()}` });
    expect(noStock.status).toBe(409);
    expect(noStock.body.error.code).toBe('INSUFFICIENT_STOCK');
    expect(await Order.countDocuments({})).toBe(0);
    expect((await skuDoc(skus[0]._id)).reserved).toBe(4);

    // Product removed from sale.
    await SKU.updateOne({ _id: skus[0]._id }, { $set: { reserved: 0 } });
    await Product.updateOne({ _id: product._id }, { $set: { moderationStatus: 'removed' } });
    const removed = await postCheckout(customer, address._id, { idempotencyKey: `rem-${crypto.randomUUID()}` });
    expect(removed.status).toBe(409);
    expect(removed.body.error.code).toBe('PRODUCT_UNAVAILABLE');
  });

  it('splits a multi-vendor cart into independent fulfilment groups with per-vendor shipping and correct totals', async () => {
    const category = await createCategory();
    const shopA = await createVendor({ businessName: 'Alpha Goods', commissionRate: 10 });
    const shopB = await createVendor({ businessName: 'Beta Goods', commissionRate: 20 });
    const itemA = await createProduct({ vendor: shopA.vendor, category, price: 30000, stock: 5 });
    const itemB = await createProduct({ vendor: shopB.vendor, category, price: 40000, stock: 5 });
    const customer = await createUser();
    const address = await createAddress(customer);
    await addCartItem(customer, itemA.skus[0]._id, 1);
    await addCartItem(customer, itemB.skus[0]._id, 2);

    const res = await postCheckout(customer, address._id, { idempotencyKey: `multi-${crypto.randomUUID()}` });
    expect(res.status).toBe(201);
    const order = res.body.data.order;
    // Group A: 30000 + 5400 tax = 35400 (< 99900) + 4900 shipping = 40300.
    // Group B: 80000 + 14400 tax = 94400 (< 99900) + 4900 shipping = 99300.
    expect(order.groups).toHaveLength(2);
    const groupA = order.groups.find((g) => g.vendor === String(shopA.vendor._id));
    const groupB = order.groups.find((g) => g.vendor === String(shopB.vendor._id));
    expect(groupA).toMatchObject({ shippingTotal: 4900, total: 40300 });
    expect(groupB).toMatchObject({ shippingTotal: 4900, total: 99300 });
    const raw = await orderDoc(order.id);
    expect(raw.groups.find((g) => String(g.vendor) === String(shopA.vendor._id))).toMatchObject({ subtotal: 30000, taxTotal: 5400, commissionTotal: 3000, vendorPayout: 37300 });
    expect(raw.groups.find((g) => String(g.vendor) === String(shopB.vendor._id))).toMatchObject({ subtotal: 80000, taxTotal: 14400, commissionTotal: 16000, vendorPayout: 83300 });
    expect(order.grandTotal).toBe(40300 + 99300);
    expect(order.subtotal).toBe(110000);
    expect(order.taxTotal).toBe(19800);
    expect(order.shippingTotal).toBe(9800);
    const items = await OrderItem.find({ order: order.id }).lean();
    expect(items).toHaveLength(2);
    expect(items.every((i) => i.status === 'pending_payment')).toBe(true);
    expect(await InventoryReservation.countDocuments({ order: order.id, status: 'held' })).toBe(2);
  });

  it('keeps an order payable only within the reservation window and reports the payment session', async () => {
    const { sku } = await setupShop({ stock: 2 });
    const customer = await createUser();
    const address = await createAddress(customer);
    const pending = await createPendingOrder({ user: customer, address, sku, quantity: 1 });

    const session = await get(`/orders/${pending.order.id}/payment-session`, customer);
    expect(session.status).toBe(200);
    expect(session.body.data.checkout.providerOrderId).toBe(pending.checkout.providerOrderId);
    expect(session.body.data.checkout.isMock).toBe(true);

    await Order.updateOne({ _id: pending.order.id }, { $set: { reservationExpiresAt: new Date(Date.now() - 1000) } });
    const expiredSession = await get(`/orders/${pending.order.id}/payment-session`, customer);
    expect(expiredSession.status).toBe(409);
    expect(expiredSession.body.error.code).toBe('RESERVATION_EXPIRED');

    const verified = await post('/payments/verify', { razorpay_order_id: 'order_unknown', razorpay_payment_id: 'pay_unknown', razorpay_signature: 'z'.repeat(64) }, customer);
    expect(verified.status).toBe(404);
    expect(verified.body.error.code).toBe('PAYMENT_NOT_FOUND');
  });

  it('lets a customer download a PDF invoice for a paid order but not for an unpaid order or someone else’s order', async () => {
    const { sku } = await setupShop({ stock: 3 });
    const customer = await createUser();
    const other = await createUser();
    const address = await createAddress(customer);
    const paid = await createPaidOrder({ user: customer, address, sku, quantity: 1 });

    const invoice = await get(`/orders/${paid.orderId}/invoice`, customer).buffer(true).parse((res, cb) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(invoice.status).toBe(200);
    expect(invoice.headers['content-type']).toContain('application/pdf');
    expect(invoice.body.slice(0, 5).toString()).toBe('%PDF-');

    const forbidden = await get(`/orders/${paid.orderId}/invoice`, other);
    expect(forbidden.status).toBe(404);

    await addCartItem(customer, sku._id, 1);
    const pendingRes = await postCheckout(customer, address._id, { idempotencyKey: `inv-${crypto.randomUUID()}` });
    const unpaid = await get(`/orders/${pendingRes.body.data.order.id}/invoice`, customer);
    expect(unpaid.status).toBe(409);
    expect(unpaid.body.error.code).toBe('ORDER_NOT_PAID');
  });

  it('lists customer orders and order detail with payment info, scoping to the owner', async () => {
    const { sku } = await setupShop({ stock: 5 });
    const customer = await createUser();
    const other = await createUser();
    const address = await createAddress(customer);
    const paid = await createPaidOrder({ user: customer, address, sku, quantity: 1 });

    const list = await get('/orders', customer);
    expect(list.status).toBe(200);
    expect(list.body.data.orders).toHaveLength(1);
    expect(list.body.data.orders[0]).toMatchObject({ status: 'placed', paymentStatus: 'paid' });
    expect(list.body.data.orders[0].payment).toMatchObject({ status: 'captured', amount: paid.pending.order.grandTotal });

    const detail = await get(`/orders/${paid.orderId}`, customer);
    expect(detail.status).toBe(200);
    expect(detail.body.data.order.groups).toHaveLength(1);
    const foreign = await get(`/orders/${paid.orderId}`, other);
    expect(foreign.status).toBe(404);
    const otherList = await get('/orders', other);
    expect(otherList.body.data.orders).toHaveLength(0);
  });
});
