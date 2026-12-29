import { describe, it, expect } from 'vitest';
import {
  createUser,
  createVendor,
  createCategory,
  createProduct,
  createAddress,
  createAdmin,
  createPaidOrder,
  addCartItem,
  postCheckout,
  simulatePayment,
  verifyPayment,
  post,
  get,
  patch,
  orderDoc,
  skuDoc,
  nextId,
} from '../helpers.js';
import Order from '../../src/models/Order.js';
import OrderItem from '../../src/models/OrderItem.js';
import Payment from '../../src/models/Payment.js';
import Refund from '../../src/models/Refund.js';
import Review from '../../src/models/Review.js';
import Product from '../../src/models/Product.js';
import Dispute from '../../src/models/Dispute.js';
import mockProvider from '../../src/services/payments/mockProvider.js';

async function shop(opts = {}) {
  const category = await createCategory();
  const { vendor, vendorUser } = await createVendor(opts.vendor || {});
  const { product, skus } = await createProduct({ vendor, category, price: opts.price ?? 100000, stock: opts.stock ?? 10 });
  return { category, vendor, vendorUser, product, sku: skus[0] };
}

async function paidOrder(opts = {}) {
  const s = await shop();
  const customer = await createUser();
  const address = await createAddress(customer);
  const paid = await createPaidOrder({ user: customer, address, sku: s.sku, quantity: opts.quantity ?? 1 });
  return { ...s, customer, address, ...paid };
}

async function fulfil(vendorUser, orderId, groupId, steps = ['processing', 'shipped', 'delivered']) {
  let last;
  for (const status of steps) {
    const body = status === 'shipped' ? { status, carrier: 'BlueDart', trackingNumber: 'BD123456789', trackingUrl: 'https://tracking.example.test/BD123456789' } : { status };
    last = await patch(`/vendor/orders/${orderId}/groups/${groupId}/fulfilment`, body, vendorUser);
    if (last.status !== 200) return last;
  }
  return last;
}

describe('Fulfilment, refunds, disputes and reviews', () => {
  it('lets the owning vendor advance fulfilment placed → processing → shipped → delivered, and derives the order status', async () => {
    const { vendorUser, customer, orderId, groupIds } = await paidOrder();
    const groupId = groupIds[0];

    const proc = await patch(`/vendor/orders/${orderId}/groups/${groupId}/fulfilment`, { status: 'processing' }, vendorUser);
    expect(proc.status).toBe(200);
    expect(proc.body.data.order.groups[0].status).toBe('processing');
    expect(proc.body.data.order.status).toBe('processing');

    // Skipping a step is rejected.
    const skip = await patch(`/vendor/orders/${orderId}/groups/${groupId}/fulfilment`, { status: 'delivered' }, vendorUser);
    expect(skip.status).toBe(409);
    expect(skip.body.error.code).toBe('INVALID_ORDER_TRANSITION');

    // Shipping requires carrier + tracking number.
    const noTracking = await patch(`/vendor/orders/${orderId}/groups/${groupId}/fulfilment`, { status: 'shipped' }, vendorUser);
    expect(noTracking.status).toBe(400);
    expect(noTracking.body.error.code).toBe('TRACKING_REQUIRED');

    const shipped = await patch(`/vendor/orders/${orderId}/groups/${groupId}/fulfilment`, { status: 'shipped', carrier: 'BlueDart', trackingNumber: 'BD123' }, vendorUser);
    expect(shipped.status).toBe(200);
    expect(shipped.body.data.order.groups[0]).toMatchObject({ status: 'shipped', carrier: 'BlueDart', trackingNumber: 'BD123' });

    const delivered = await patch(`/vendor/orders/${orderId}/groups/${groupId}/fulfilment`, { status: 'delivered', note: 'Left with concierge' }, vendorUser);
    expect(delivered.status).toBe(200);
    expect(delivered.body.data.order.groups[0].status).toBe('delivered');

    const customerView = await get(`/orders/${orderId}`, customer);
    expect(customerView.body.data.order).toMatchObject({ status: 'delivered', paymentStatus: 'paid' });
    expect(customerView.body.data.order.groups[0].deliveredAt).toBeTruthy();
    const items = await OrderItem.find({ order: orderId }).lean();
    expect(items[0].status).toBe('delivered');
    // Vendor payouts/commission are visible to the vendor, but not to the customer.
    expect(delivered.body.data.order.groups[0].commissionTotal).toBeGreaterThan(0);
    expect(customerView.body.data.order.groups[0].commissionTotal).toBeUndefined();
  });

  it('ACCEPTANCE: a vendor cannot read or modify another vendor’s order items', async () => {
    const { vendorUser: vendorAUser, vendor: vendorA, orderId, groupIds } = await paidOrder();
    const { vendor: vendorB, vendorUser: vendorBUser } = await createVendor({ businessName: 'Other Vendor' });
    const groupId = groupIds[0];

    // Vendor B cannot see the order in its list…
    const listB = await get('/vendor/orders', vendorBUser);
    expect(listB.status).toBe(200);
    expect(listB.body.data.orders).toHaveLength(0);
    // …nor fetch it directly…
    const getB = await get(`/vendor/orders/${orderId}`, vendorBUser);
    expect(getB.status).toBe(404);
    // …nor advance its fulfilment group.
    for (const status of ['processing', 'shipped', 'delivered']) {
      const body = status === 'shipped' ? { status, carrier: 'Evil', trackingNumber: 'X1' } : { status };
      const res = await patch(`/vendor/orders/${orderId}/groups/${groupId}/fulfilment`, body, vendorBUser);
      expect(res.status, status).toBe(404);
      expect(res.body.error.code).toBe('ORDER_NOT_FOUND');
    }
    // Nothing changed.
    const order = await orderDoc(orderId);
    expect(order.status).toBe('placed');
    expect(order.groups[0].status).toBe('placed');
    expect(await OrderItem.countDocuments({ order: orderId, status: 'placed' })).toBe(1);
    // Vendor A still can.
    const procA = await patch(`/vendor/orders/${orderId}/groups/${groupId}/fulfilment`, { status: 'processing' }, vendorAUser);
    expect(procA.status).toBe(200);
    // Customers cannot use vendor fulfilment endpoints at all.
    const customer = await createUser();
    const asCustomer = await patch(`/vendor/orders/${orderId}/groups/${groupId}/fulfilment`, { status: 'shipped', carrier: 'X', trackingNumber: '1' }, customer);
    expect(asCustomer.status).toBe(403);

    // A multi-vendor order only exposes the vendor's own group in its own order view.
    const cat = await createCategory();
    const skuB = (await createProduct({ vendor: vendorB, category: cat, price: 50000, stock: 5 })).skus[0];
    const skuA = (await createProduct({ vendor: vendorA, category: cat, price: 60000, stock: 5 })).skus[0];
    const buyer = await createUser();
    const addr = await createAddress(buyer);
    await addCartItem(buyer, skuA._id, 1);
    await addCartItem(buyer, skuB._id, 1);
    const res = await postCheckout(buyer, addr._id, { idempotencyKey: `mv-${nextId('k')}` });
    expect(res.status).toBe(201);
    const sim = await simulatePayment(buyer, res.body.data.checkout.providerOrderId, 'captured');
    expect((await verifyPayment(buyer, sim)).status).toBe(200);
    const multiOrderId = res.body.data.order.id;

    const viewA = await get(`/vendor/orders/${multiOrderId}`, vendorAUser);
    expect(viewA.status).toBe(200);
    expect(viewA.body.data.order.groups).toHaveLength(1);
    expect(viewA.body.data.order.groups[0].vendor).toBe(String(vendorA._id));
    expect(viewA.body.data.order.groups[0].items.every((i) => i.vendor === undefined)).toBe(true);
    const viewB = await get(`/vendor/orders/${multiOrderId}`, vendorBUser);
    expect(viewB.body.data.order.groups).toHaveLength(1);
    expect(viewB.body.data.order.groups[0].vendor).toBe(String(vendorB._id));
    // Vendor B cannot advance Vendor A's group id.
    const crossGroupId = viewA.body.data.order.groups[0].id;
    const cross = await patch(`/vendor/orders/${multiOrderId}/groups/${crossGroupId}/fulfilment`, { status: 'processing' }, vendorBUser);
    expect(cross.status).toBe(404);
  });

  it('ACCEPTANCE: refunds are approved through the provider exactly once, even with concurrent approvals, and never exceed the paid amount', async () => {
    const { customer, address, orderId, groupIds, simulated, pending } = await paidOrder({ quantity: 1 });
    const admin = await createAdmin();
    const groupId = groupIds[0];
    const order = await orderDoc(orderId);
    const groupTotal = order.groups[0].total;

    // Cancel-request is eligible while the group is still only 'placed'.
    const req = await post('/refunds', { orderId, groupId, reasonCategory: 'cancel', reason: 'I no longer need this item' }, customer);
    expect(req.status).toBe(201);
    expect(req.body.data.refund).toMatchObject({ status: 'requested', amount: groupTotal, orderId });
    const refundId = req.body.data.refund.id;

    // Cannot open a second refund for the same group while one is open.
    const dup = await post('/refunds', { orderId, groupId, reasonCategory: 'cancel', reason: 'Trying again while the first is open' }, customer);
    expect(dup.status).toBe(400);
    expect(dup.body.error.code).toBe('REFUND_NOT_ELIGIBLE');

    // Only admins can approve; customers get 403.
    const asCustomer = await post(`/admin/refunds/${refundId}/approve`, {}, customer);
    expect(asCustomer.status).toBe(403);

    const [a, b] = await Promise.all([post(`/admin/refunds/${refundId}/approve`, { note: 'Approved' }, admin), post(`/admin/refunds/${refundId}/approve`, { note: 'Approved' }, admin)]);
    const ok = [a, b].filter((r) => r.status === 200);
    expect(ok.length).toBeGreaterThanOrEqual(1);
    expect(ok.filter((r) => r.body.data.alreadyProcessed === false)).toHaveLength(1);
    expect(ok.some((r) => r.body.data.refund.status === 'processed')).toBe(true);

    const refund = await Refund.findById(refundId).lean();
    expect(refund.status).toBe('processed');
    expect(refund.providerRefundId).toMatch(/^rfnd_test_/);
    expect(mockProvider.refunds.size).toBe(1);

    const payment = await Payment.findOne({ order: orderId }).lean();
    expect(payment.refundedAmount).toBe(groupTotal);
    expect(payment.status).toBe('refunded');
    expect(payment.refundedAmount).toBeLessThanOrEqual(payment.amount);
    const finalOrder = await orderDoc(orderId);
    expect(finalOrder).toMatchObject({ status: 'refunded', paymentStatus: 'refunded', refundedTotal: groupTotal });
    expect(finalOrder.groups[0].status).toBe('refunded');
    const items = await OrderItem.find({ order: orderId }).lean();
    expect(items[0]).toMatchObject({ status: 'refunded', refundedAmount: items[0].lineTotal });

    // A further refund request on the now-refunded group is rejected.
    const again = await post('/refunds', { orderId, groupId, reasonCategory: 'other', reason: 'Attempting a duplicate refund request' }, customer);
    expect(again.status).toBe(400);
    void simulated;
    void pending;
  });

  it('ACCEPTANCE: partial refunds across vendor groups never exceed the captured amount', async () => {
    const category = await createCategory();
    const shopA = await createVendor({ businessName: 'Refund Alpha' });
    const shopB = await createVendor({ businessName: 'Refund Beta' });
    const skuA = (await createProduct({ vendor: shopA.vendor, category, price: 60000, stock: 5 })).skus[0];
    const skuB = (await createProduct({ vendor: shopB.vendor, category, price: 40000, stock: 5 })).skus[0];
    const customer = await createUser();
    const address = await createAddress(customer);
    const admin = await createAdmin();
    await addCartItem(customer, skuA._id, 1);
    await addCartItem(customer, skuB._id, 1);
    const checkout = await postCheckout(customer, address._id, { idempotencyKey: `rf-${nextId('k')}` });
    expect(checkout.status).toBe(201);
    const orderId = checkout.body.data.order.id;
    const sim = await simulatePayment(customer, checkout.body.data.checkout.providerOrderId, 'captured');
    expect((await verifyPayment(customer, sim)).status).toBe(200);
    const order = await orderDoc(orderId);
    const groupA = order.groups.find((g) => String(g.vendor) === String(shopA.vendor._id));
    const groupB = order.groups.find((g) => String(g.vendor) === String(shopB.vendor._id));
    const payment = await Payment.findOne({ order: orderId }).lean();
    expect(payment.amount).toBe(order.grandTotal);
    expect(groupA.total + groupB.total).toBe(order.grandTotal);

    // Refund the first group.
    const reqA = await post('/refunds', { orderId, groupId: String(groupA._id), reasonCategory: 'cancel', reason: 'Cancelling the first vendor group' }, customer);
    expect(reqA.status).toBe(201);
    const approveA = await post(`/admin/refunds/${reqA.body.data.refund.id}/approve`, {}, admin);
    expect(approveA.status).toBe(200);
    let fresh = await orderDoc(orderId);
    expect(fresh.paymentStatus).toBe('partially_refunded');
    expect(fresh.refundedTotal).toBe(groupA.total);
    expect(fresh.status).not.toBe('refunded'); // group B is still active
    let freshPayment = await Payment.findOne({ order: orderId }).lean();
    expect(freshPayment).toMatchObject({ status: 'partially_refunded', refundedAmount: groupA.total });

    // Refund the second group: the remaining refundable amount is exactly groupB.total.
    const reqB = await post('/refunds', { orderId, groupId: String(groupB._id), reasonCategory: 'cancel', reason: 'Cancelling the second vendor group' }, customer);
    expect(reqB.status).toBe(201);
    expect(reqB.body.data.refund.amount).toBe(groupB.total);
    const approveB = await post(`/admin/refunds/${reqB.body.data.refund.id}/approve`, {}, admin);
    expect(approveB.status).toBe(200);

    fresh = await orderDoc(orderId);
    freshPayment = await Payment.findOne({ order: orderId }).lean();
    expect(freshPayment.refundedAmount).toBe(payment.amount);
    expect(freshPayment.refundedAmount).toBeLessThanOrEqual(freshPayment.amount);
    expect(freshPayment.status).toBe('refunded');
    expect(fresh).toMatchObject({ status: 'refunded', paymentStatus: 'refunded', refundedTotal: payment.amount });
  });

  it('ACCEPTANCE: an over-sized refund is refused server-side and never paid out', async () => {
    const { customer, admin: _unused, orderId, groupIds, order: _o } = await paidOrder();
    const admin = await createAdmin();
    const order = await orderDoc(orderId);
    const payment = await Payment.findOne({ order: orderId }).lean();

    // A tampered / corrupted refund record asking for more than was captured.
    const forged = await Refund.create({
      order: order._id,
      groupId: order.groups[0]._id,
      customer: customer._id,
      vendor: order.groups[0].vendor,
      payment: payment._id,
      amount: payment.amount + 100,
      reasonCategory: 'other',
      reason: 'Forged oversized refund record for test',
      status: 'requested',
      idempotencyKey: `forged-${nextId('r')}`,
    });
    const res = await post(`/admin/refunds/${forged._id}/approve`, {}, admin);
    expect(res.status).toBe(409);
    expect(['REFUND_EXCEEDS_PAID', 'REFUND_EXCEEDS_ELIGIBLE', 'REFUND_NOT_ELIGIBLE']).toContain(res.body.error.code);
    expect(mockProvider.refunds.size).toBe(0);
    const unchanged = await Payment.findOne({ order: orderId }).lean();
    expect(unchanged.refundedAmount).toBe(0);
    expect(unchanged.status).toBe('captured');
    const forgedAfter = await Refund.findById(forged._id).lean();
    expect(forgedAfter.status).toBe('requested'); // claim released, never marked processed
    void groupIds;
  });

  it('validates refund eligibility rules for reason categories and time windows', async () => {
    const { vendorUser, customer, orderId, groupIds } = await paidOrder();
    const groupId = groupIds[0];

    // Damaged claim before dispatch is rejected.
    const tooEarly = await post('/refunds', { orderId, groupId, reasonCategory: 'damaged', reason: 'Item arrived damaged in transit' }, customer);
    expect(tooEarly.status).toBe(400);
    // Client-supplied amount fields are rejected by strict validation.
    const withAmount = await post('/refunds', { orderId, groupId, reasonCategory: 'cancel', reason: 'Cancel this order please', amount: 999999999 }, customer);
    expect(withAmount.status).toBe(400);

    await fulfil(vendorUser, orderId, groupId, ['processing', 'shipped', 'delivered']);
    const damaged = await post('/refunds', { orderId, groupId, reasonCategory: 'damaged', reason: 'Item arrived with a cracked base' }, customer);
    expect(damaged.status).toBe(201);
    expect(damaged.body.data.refund.amount).toBe((await orderDoc(orderId)).groups[0].total);

    // Refund on another customer’s order is not found.
    const stranger = await createUser();
    const foreign = await post('/refunds', { orderId, groupId, reasonCategory: 'damaged', reason: 'Not my order but trying anyway' }, stranger);
    expect(foreign.status).toBe(404);

    // Return window: delivered more than 7 days ago → ineligible.
    const oldOrder = await paidOrder();
    await Order.updateOne({ _id: oldOrder.orderId, 'groups._id': oldOrder.groupIds[0] }, { $set: { 'groups.$.status': 'delivered', 'groups.$.deliveredAt': new Date(Date.now() - 10 * 24 * 60 * 60 * 1000) } });
    const late = await post('/refunds', { orderId: oldOrder.orderId, groupId: oldOrder.groupIds[0], reasonCategory: 'damaged', reason: 'Reporting this very late indeed' }, oldOrder.customer);
    expect(late.status).toBe(400);
    expect(late.body.error.code).toBe('REFUND_NOT_ELIGIBLE');
  });

  it('lets an admin reject a refund with a note and lets the customer request again afterwards', async () => {
    const { customer, orderId, groupIds } = await paidOrder();
    const admin = await createAdmin();
    const groupId = groupIds[0];
    const req1 = await post('/refunds', { orderId, groupId, reasonCategory: 'cancel', reason: 'Changed my mind about this order' }, customer);
    expect(req1.status).toBe(201);
    const reject = await post(`/admin/refunds/${req1.body.data.refund.id}/reject`, { note: 'Not eligible under policy' }, admin);
    expect(reject.status).toBe(200);
    expect(reject.body.data.refund).toMatchObject({ status: 'rejected', adminNote: 'Not eligible under policy' });

    // Rejecting again conflicts.
    const rejectAgain = await post(`/admin/refunds/${req1.body.data.refund.id}/reject`, { note: 'again' }, admin);
    expect(rejectAgain.status).toBe(409);

    // Customer sees the rejected refund and can open a fresh request.
    const mine = await get('/refunds', customer);
    expect(mine.body.data.refunds).toHaveLength(1);
    expect(mine.body.data.refunds[0].status).toBe('rejected');
    const req2 = await post('/refunds', { orderId, groupId, reasonCategory: 'cancel', reason: 'Requesting a refund once more' }, customer);
    expect(req2.status).toBe(201);
    const approve = await post(`/admin/refunds/${req2.body.data.refund.id}/approve`, {}, admin);
    expect(approve.status).toBe(200);
    expect(approve.body.data.refund.status).toBe('processed');
  });

  it('supports disputes: open, prevent duplicates, admin review and resolution, customer visibility', async () => {
    const { customer, orderId, groupIds, sku, address } = await paidOrder();
    const admin = await createAdmin();
    const groupId = groupIds[0];

    const created = await post(
      '/disputes',
      { orderId, groupId, subject: 'Wrong colour delivered', description: 'I ordered the indigo variant but received a grey one. Please help resolve this.' },
      customer,
    );
    expect(created.status).toBe(201);
    const disputeId = created.body.data.dispute.id;
    expect(created.body.data.dispute).toMatchObject({ status: 'open', orderId, groupId });

    const dupe = await post('/disputes', { orderId, groupId, subject: 'Second dispute', description: 'Opening another dispute while the first is still open.' }, customer);
    expect(dupe.status).toBe(409);
    expect(dupe.body.error.code).toBe('DISPUTE_EXISTS');

    const stranger = await createUser();
    const foreign = await post('/disputes', { orderId, groupId, subject: 'Not mine', description: 'Trying to open a dispute on an order I do not own.' }, stranger);
    expect(foreign.status).toBe(404);

    // Disputes cannot be opened on unpaid orders.
    const other = await shop();
    const buyer2 = await createUser();
    const addr2 = await createAddress(buyer2);
    await addCartItem(buyer2, other.sku._id, 1);
    const pending = await postCheckout(buyer2, addr2._id, { idempotencyKey: `disp-${nextId('k')}` });
    const unpaid = await post('/disputes', { orderId: pending.body.data.order.id, groupId: pending.body.data.order.groups[0].id, subject: 'Unpaid dispute', description: 'Opening a dispute before this order has been paid for.' }, buyer2);
    expect(unpaid.status).toBe(400);
    expect(unpaid.body.error.code).toBe('ORDER_NOT_PAID');

    // Admin list + status updates.
    const list = await get('/admin/disputes?status=open', admin);
    expect(list.status).toBe(200);
    expect(list.body.data.disputes).toHaveLength(1);
    expect(list.body.data.disputes[0].customer.email).toBe(customer.email);

    const review = await patch(`/admin/disputes/${disputeId}`, { status: 'under_review', resolutionNote: 'Contacted the vendor' }, admin);
    expect(review.status).toBe(200);
    expect(review.body.data.dispute.status).toBe('under_review');
    const resolved = await patch(`/admin/disputes/${disputeId}`, { status: 'resolved', resolutionNote: 'Vendor will ship the correct colour' }, admin);
    expect(resolved.status).toBe(200);
    expect(resolved.body.data.dispute).toMatchObject({ status: 'resolved', resolutionNote: 'Vendor will ship the correct colour' });
    expect(resolved.body.data.dispute.resolvedAt).toBeTruthy();

    const mine = await get('/disputes', customer);
    expect(mine.body.data.disputes).toHaveLength(1);
    expect(mine.body.data.disputes[0]).toMatchObject({ status: 'resolved', orderNumber: expect.any(String), id: disputeId });
    expect(await Dispute.countDocuments({})).toBe(1);
    void sku;
    void address;
  });

  it('accepts reviews only from verified buyers, hides them until moderated, and updates product ratings on approval', async () => {
    const { customer, vendorUser, product, orderId, groupIds, sku } = await paidOrder();
    const admin = await createAdmin();
    const items = await OrderItem.find({ order: orderId }).lean();
    const orderItemId = String(items[0]._id);

    // A stranger cannot review someone else's purchase.
    const stranger = await createUser();
    const foreign = await post('/reviews', { orderItemId, rating: 5, title: 'Great product', comment: 'Reviewing an item I never bought.' }, stranger);
    expect(foreign.status).toBe(404);

    // Pending payment orders cannot be reviewed.
    const other = await shop();
    const buyer2 = await createUser();
    const addr2 = await createAddress(buyer2);
    await addCartItem(buyer2, other.sku._id, 1);
    const pending = await postCheckout(buyer2, addr2._id, { idempotencyKey: `rev-${nextId('k')}` });
    const pendingItem = await OrderItem.findOne({ order: pending.body.data.order.id }).lean();
    const unpaidReview = await post('/reviews', { orderItemId: String(pendingItem._id), rating: 4, title: 'Too soon', comment: 'Trying to review an unpaid order item.' }, buyer2);
    expect(unpaidReview.status).toBe(403);
    expect(unpaidReview.body.error.code).toBe('REVIEW_NOT_ELIGIBLE');

    // Paid item is reviewable while still 'placed' (verified purchase).
    const created = await post('/reviews', { orderItemId, rating: 5, title: 'Beautifully made', comment: 'The fabric quality is excellent and delivery was quick.' }, customer);
    expect(created.status).toBe(201);
    expect(created.body.data.review.status).toBe('pending');
    const reviewId = created.body.data.review.id;

    const dupe = await post('/reviews', { orderItemId, rating: 1, title: 'Second review', comment: 'Attempting to review the same order item twice.' }, customer);
    expect(dupe.status).toBe(409);

    // Pending reviews are not public yet and do not affect the rating.
    const publicBefore = await get(`/products/${product.slug}/reviews`);
    expect(publicBefore.status).toBe(200);
    expect(publicBefore.body.data.reviews).toHaveLength(0);
    expect((await Product.findById(product._id).lean()).ratingCount).toBe(0);

    // Admin moderation queue lists it, approval publishes it and recomputes ratings.
    const queue = await get('/admin/reviews?status=pending', admin);
    expect(queue.body.data.reviews).toHaveLength(1);
    const approve = await patch(`/admin/reviews/${reviewId}/moderate`, { status: 'approved', note: 'Looks genuine' }, admin);
    expect(approve.status).toBe(200);
    const after = await Product.findById(product._id).lean();
    expect(after.ratingAverage).toBe(5);
    expect(after.ratingCount).toBe(1);
    const publicAfter = await get(`/products/${product.slug}/reviews`);
    expect(publicAfter.body.data.reviews).toHaveLength(1);
    expect(publicAfter.body.data.reviews[0]).toMatchObject({ rating: 5, title: 'Beautifully made', verifiedPurchase: true });
    expect(publicAfter.body.data.reviews[0].customerName).toBe(customer.name);

    // Public review listing rejects non-existent products and non-customer roles cannot submit.
    expect((await get('/products/does-not-exist/reviews')).status).toBe(404);
    expect((await post('/reviews', { orderItemId, rating: 5, title: 'Admin review', comment: 'Admins should not be able to post reviews.' }, admin)).status).toBe(403);

    // Rejecting an approved review removes it from the rating.
    const reject = await patch(`/admin/reviews/${reviewId}/moderate`, { status: 'rejected', note: 'Policy violation' }, admin);
    expect(reject.status).toBe(200);
    const finalProduct = await Product.findById(product._id).lean();
    expect(finalProduct.ratingCount).toBe(0);
    expect(finalProduct.ratingAverage).toBe(0);

    const mine = await get('/reviews/mine', customer);
    expect(mine.body.data.reviews).toHaveLength(1);
    expect(mine.body.data.reviews[0].status).toBe('rejected');
    void vendorUser;
    void groupIds;
    void sku;
    void Review;
  });

  it('exposes vendor inventory, analytics and dashboard scoping', async () => {
    const { vendor, vendorUser, customer, sku, product, orderId } = await paidOrder({ quantity: 2 });
    await fulfil(vendorUser, orderId, (await orderDoc(orderId)).groups[0]._id, ['processing', 'shipped', 'delivered']);

    const inventory = await get('/vendor/inventory', vendorUser);
    expect(inventory.status).toBe(200);
    expect(inventory.body.data.inventory).toHaveLength(1);
    expect(inventory.body.data.inventory[0]).toMatchObject({ id: String(sku._id), product: String(product._id), stock: 8, reserved: 0, available: 8 });

    const analytics = await get('/vendor/analytics?days=30', vendorUser);
    expect(analytics.status).toBe(200);
    const a = analytics.body.data.analytics;
    expect(a).toBeTruthy();
    expect(a).toHaveProperty('summary');
    expect(a.summary).toMatchObject({ netRevenue: (await orderDoc(orderId)).groups[0].total, unitsSold: 2, paidOrders: 1 });
    expect(a.recentOrders).toHaveLength(1);
    expect(a.recentOrders[0].orderId).toBe(String(orderId));
    expect(JSON.stringify(a)).not.toContain('adminAnalytics');
    void vendor;

    // The vendor dashboard is not accessible to customers or other approved vendors' data.
    expect((await get('/vendor/analytics', customer)).status).toBe(403);
    expect((await get('/vendor/inventory', customer)).status).toBe(403);
  });

  it('serves public vendor storefronts and hides non-approved stores', async () => {
    const { vendor, customer, product, sku } = await paidOrder();
    const storefront = await get(`/vendors/${vendor.slug}`);
    expect(storefront.status).toBe(200);
    expect(storefront.body.data.vendor).toMatchObject({ id: String(vendor._id), businessName: vendor.businessName });
    expect(storefront.body.data.products.some((p) => p.id === String(product._id))).toBe(true);

    const list = await get('/vendors');
    expect(list.status).toBe(200);
    expect(list.body.data.vendors.some((v) => v.slug === vendor.slug)).toBe(true);

    const admin = await createAdmin();
    const suspend = await post(`/admin/vendors/${vendor._id}/suspend`, { reason: 'Repeated policy violations' }, admin);
    expect(suspend.status).toBe(200);
    expect((await get(`/vendors/${vendor.slug}`)).status).toBe(404);
    const listAfter = await get('/vendors');
    expect(listAfter.body.data.vendors.some((v) => v.slug === vendor.slug)).toBe(false);
    // Suspended vendor's products disappear from public search and cannot be added to cart.
    const search = await get(`/products?search=${encodeURIComponent(product.name)}`);
    expect(search.body.data.products.some((p) => p.id === String(product._id))).toBe(false);
    const add = await addCartItem(customer, sku._id, 1);
    expect(add.status).toBe(409);
    expect(add.body.error.code).toBe('PRODUCT_UNAVAILABLE');
  });
});
