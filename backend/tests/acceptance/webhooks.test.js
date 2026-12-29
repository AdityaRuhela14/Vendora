import { describe, it, expect } from 'vitest';
import {
  createUser,
  createVendor,
  createCategory,
  createProduct,
  createAddress,
  createAdmin,
  createPendingOrder,
  createPaidOrder,
  simulatePayment,
  postWebhook,
  post,
  get,
  orderDoc,
  skuDoc,
  bearer,
  app,
  API,
} from '../helpers.js';
import request from 'supertest';
import WebhookEvent from '../../src/models/WebhookEvent.js';
import Payment from '../../src/models/Payment.js';
import Refund from '../../src/models/Refund.js';
import { setPaymentProviderForTests, resetPaymentProvider } from '../../src/services/payments/provider.js';
import { realProvider } from '../../src/services/payments/realProvider.js';
import mockProvider from '../../src/services/payments/mockProvider.js';

async function setup() {
  const category = await createCategory();
  const { vendor } = await createVendor();
  const { product, skus } = await createProduct({ vendor, category, price: 90000, stock: 5 });
  const customer = await createUser();
  const address = await createAddress(customer);
  return { vendor, product, sku: skus[0], customer, address };
}

function capturedPayload({ eventId, orderId, paymentId }) {
  return {
    id: eventId,
    event: 'payment.captured',
    payload: { payment: { entity: { id: paymentId, order_id: orderId, amount: 1, currency: 'INR', status: 'captured' } } },
  };
}

describe('Razorpay webhooks', () => {
  it('rejects invalid signatures with 400 before touching the ledger or order state', async () => {
    const { sku, customer, address } = await setup();
    const pending = await createPendingOrder({ user: customer, address, sku, quantity: 1 });
    const simulated = await simulatePayment(customer, pending.checkout.providerOrderId, 'captured');
    const body = capturedPayload({ eventId: 'evt_bad_sig', orderId: simulated.razorpay_order_id, paymentId: simulated.razorpay_payment_id });

    const res = await postWebhook(body, { eventId: 'evt_bad_sig', signature: 'a'.repeat(64) });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_WEBHOOK_SIGNATURE');
    expect(await WebhookEvent.countDocuments({})).toBe(0);
    const order = await orderDoc(pending.order.id);
    expect(order.status).toBe('pending_payment');
    expect(order.paymentStatus).toBe('pending');

    // Signature computed over a different body is also rejected.
    const wrongBodySig = await postWebhook(body, { eventId: 'evt_bad_sig', signedBody: JSON.stringify({ ...body, event: 'payment.failed' }) });
    expect(wrongBodySig.status).toBe(400);
    expect(await WebhookEvent.countDocuments({})).toBe(0);
  });

  it('confirms an order from a validly signed payment.captured webhook and commits stock once', async () => {
    const { sku, customer, address } = await setup();
    const pending = await createPendingOrder({ user: customer, address, sku, quantity: 2 });
    const simulated = await simulatePayment(customer, pending.checkout.providerOrderId, 'captured');
    const body = capturedPayload({ eventId: 'evt_capture_1', orderId: simulated.razorpay_order_id, paymentId: simulated.razorpay_payment_id });

    const res = await postWebhook(body, { eventId: 'evt_capture_1' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ received: true, duplicate: false, outcome: 'processed' });

    const order = await orderDoc(pending.order.id);
    expect(order.status).toBe('placed');
    expect(order.paymentStatus).toBe('paid');
    const payment = await Payment.findOne({ order: pending.order.id }).lean();
    expect(payment).toMatchObject({ status: 'captured', captured: true, providerPaymentId: simulated.razorpay_payment_id });
    const afterSku = await skuDoc(sku._id);
    expect(afterSku.stock).toBe(3);
    expect(afterSku.reserved).toBe(0);
  });

  it('ACCEPTANCE: repeated and concurrent deliveries of the same webhook are acknowledged without duplicate processing', async () => {
    const { sku, customer, address } = await setup();
    const pending = await createPendingOrder({ user: customer, address, sku, quantity: 2 });
    const simulated = await simulatePayment(customer, pending.checkout.providerOrderId, 'captured');
    const body = capturedPayload({ eventId: 'evt_dup_1', orderId: simulated.razorpay_order_id, paymentId: simulated.razorpay_payment_id });

    // First delivery processes the event.
    const first = await postWebhook(body, { eventId: 'evt_dup_1' });
    expect(first.status).toBe(200);
    expect(first.body.data.outcome).toBe('processed');

    // Provider retries with the same event id: acknowledged as duplicate, nothing reprocessed.
    const retries = await Promise.all([1, 2, 3].map(() => postWebhook(body, { eventId: 'evt_dup_1' })));
    for (const r of retries) {
      expect(r.status).toBe(200);
      expect(r.body.data.duplicate).toBe(true);
    }

    // A DIFFERENT event id describing the same captured payment is also idempotent.
    const otherEvent = await postWebhook({ ...body, id: 'evt_dup_2' }, { eventId: 'evt_dup_2' });
    expect(otherEvent.status).toBe(200);
    expect(otherEvent.body.data.outcome).toBe('ignored');

    expect(await WebhookEvent.countDocuments({})).toBe(2);
    const events = await WebhookEvent.find({}).lean();
    expect(events.find((e) => e.eventId === 'evt_dup_1').status).toBe('processed');
    expect(events.find((e) => e.eventId === 'evt_dup_2').status).toBe('ignored');

    const order = await orderDoc(pending.order.id);
    expect(order.status).toBe('placed');
    const afterSku = await skuDoc(sku._id);
    expect(afterSku.stock).toBe(3);
    expect(afterSku.reserved).toBe(0);
    expect(order.statusHistory.filter((h) => h.status === 'placed')).toHaveLength(1);
  });

  it('handles a burst of simultaneous first-time deliveries for the same event id exactly once', async () => {
    const { sku, customer, address } = await setup();
    const pending = await createPendingOrder({ user: customer, address, sku, quantity: 1 });
    const simulated = await simulatePayment(customer, pending.checkout.providerOrderId, 'captured');
    const body = capturedPayload({ eventId: 'evt_burst', orderId: simulated.razorpay_order_id, paymentId: simulated.razorpay_payment_id });

    const results = await Promise.all(Array.from({ length: 5 }, () => postWebhook(body, { eventId: 'evt_burst' })));
    for (const r of results) expect(r.status).toBe(200);
    const processed = results.filter((r) => r.body.data.outcome === 'processed');
    expect(processed).toHaveLength(1);
    expect(results.filter((r) => r.body.data.duplicate === true).length).toBeGreaterThanOrEqual(0);
    expect(await WebhookEvent.countDocuments({ eventId: 'evt_burst' })).toBe(1);
    const afterSku = await skuDoc(sku._id);
    expect(afterSku.stock).toBe(4);
    expect(afterSku.reserved).toBe(0);
    expect((await orderDoc(pending.order.id)).paymentStatus).toBe('paid');
  });

  it('ACCEPTANCE: payment.failed webhook never marks the order as paid; a later capture still succeeds', async () => {
    const { sku, customer, address } = await setup();
    const pending = await createPendingOrder({ user: customer, address, sku, quantity: 1 });
    const failed = await simulatePayment(customer, pending.checkout.providerOrderId, 'failed');
    const failedBody = {
      id: 'evt_failed_1',
      event: 'payment.failed',
      payload: { payment: { entity: { id: failed.razorpay_payment_id, order_id: failed.razorpay_order_id, error_description: 'Insufficient funds' } } },
    };
    const res = await postWebhook(failedBody, { eventId: 'evt_failed_1' });
    expect(res.status).toBe(200);
    expect(res.body.data.outcome).toBe('processed');

    let order = await orderDoc(pending.order.id);
    expect(order.status).toBe('pending_payment');
    expect(order.paymentStatus).toBe('failed');
    expect(order.paidAt).toBeUndefined();
    let payment = await Payment.findOne({ order: pending.order.id }).lean();
    expect(payment).toMatchObject({ status: 'failed', captured: false, failureReason: 'Insufficient funds' });
    let afterSku = await skuDoc(sku._id);
    expect(afterSku.stock).toBe(5);
    expect(afterSku.reserved).toBe(1);

    // Customer retries and succeeds; the captured webhook confirms the order.
    const captured = await simulatePayment(customer, pending.checkout.providerOrderId, 'captured');
    const okBody = capturedPayload({ eventId: 'evt_failed_then_ok', orderId: captured.razorpay_order_id, paymentId: captured.razorpay_payment_id });
    const ok = await postWebhook(okBody, { eventId: 'evt_failed_then_ok' });
    expect(ok.status).toBe(200);
    order = await orderDoc(pending.order.id);
    expect(order).toMatchObject({ status: 'placed', paymentStatus: 'paid' });
    payment = await Payment.findOne({ order: pending.order.id }).lean();
    expect(payment).toMatchObject({ status: 'captured', captured: true });
    afterSku = await skuDoc(sku._id);
    expect(afterSku.stock).toBe(4);
    expect(afterSku.reserved).toBe(0);

    // A late-arriving failure webhook for the earlier failed attempt must never downgrade a paid order.
    const staleBody = { ...failedBody, id: 'evt_stale_fail' };
    const stale = await postWebhook(staleBody, { eventId: 'evt_stale_fail' });
    expect(stale.status).toBe(200);
    order = await orderDoc(pending.order.id);
    expect(order).toMatchObject({ status: 'placed', paymentStatus: 'paid' });
    payment = await Payment.findOne({ order: pending.order.id }).lean();
    expect(payment.status).toBe('captured');
  });

  it('returns 500 on processing failure, records the failure, and lets the provider retry re-claim the event', async () => {
    const { sku, customer, address } = await setup();
    const pending = await createPendingOrder({ user: customer, address, sku, quantity: 1 });
    const simulated = await simulatePayment(customer, pending.checkout.providerOrderId, 'captured');

    // Malformed captured event: no payment entity → processing throws.
    const broken = { id: 'evt_retry', event: 'payment.captured', payload: { payment: {} } };
    const res1 = await postWebhook(broken, { eventId: 'evt_retry' });
    expect(res1.status).toBe(500);
    expect(res1.body.error.code).toBe('WEBHOOK_PROCESSING_FAILED');
    let ledger = await WebhookEvent.findOne({ eventId: 'evt_retry' }).lean();
    expect(ledger.status).toBe('failed');
    expect(ledger.attempts).toBe(1);
    expect((await orderDoc(pending.order.id)).status).toBe('pending_payment');

    // Provider retries with a corrected payload under the same event id: re-claimed and processed.
    const fixed = capturedPayload({ eventId: 'evt_retry', orderId: simulated.razorpay_order_id, paymentId: simulated.razorpay_payment_id });
    const res2 = await postWebhook(fixed, { eventId: 'evt_retry' });
    expect(res2.status).toBe(200);
    expect(res2.body.data).toMatchObject({ duplicate: false, outcome: 'processed' });
    ledger = await WebhookEvent.findOne({ eventId: 'evt_retry' }).lean();
    expect(ledger.status).toBe('processed');
    expect(ledger.attempts).toBe(2);
    expect((await orderDoc(pending.order.id)).paymentStatus).toBe('paid');
    expect((await skuDoc(sku._id)).stock).toBe(4);
  });

  it('ignores unknown and informational events without changing state', async () => {
    const body = { id: 'evt_unknown', event: 'payment.authorized', payload: { payment: { entity: { id: 'pay_x', order_id: 'order_x' } } } };
    const res = await postWebhook(body, { eventId: 'evt_unknown' });
    expect(res.status).toBe(200);
    expect(res.body.data.outcome).toBe('ignored');
    expect((await WebhookEvent.findOne({ eventId: 'evt_unknown' }).lean()).status).toBe('ignored');

    const other = await postWebhook({ id: 'evt_weird', event: 'customer.created', payload: {} }, { eventId: 'evt_weird' });
    expect(other.status).toBe(200);
    expect(other.body.data.outcome).toBe('ignored');
  });

  it('marks a processing refund as failed from a refund.failed webhook and allows the admin to retry it', async () => {
    const { sku, customer, address } = await setup();
    const admin = await createAdmin();
    const paid = await createPaidOrder({ user: customer, address, sku, quantity: 1 });
    const groupId = paid.groupIds[0];
    const requested = await post('/refunds', { orderId: paid.orderId, groupId, reasonCategory: 'cancel', reason: 'Changed my mind about this purchase' }, customer);
    expect(requested.status).toBe(201);
    const refundId = requested.body.data.refund.id;

    // Simulate an in-flight refund at the provider.
    const providerRefund = await mockProvider.refundPayment(paid.simulated.razorpay_payment_id, { amount: 100 });
    await Refund.updateOne({ _id: refundId }, { $set: { status: 'processing', providerRefundId: providerRefund.id } });

    const failBody = { id: 'evt_refund_failed', event: 'refund.failed', payload: { refund: { entity: { id: providerRefund.id, error_description: 'Beneficiary bank rejected' } } } };
    const res = await postWebhook(failBody, { eventId: 'evt_refund_failed' });
    expect(res.status).toBe(200);
    let refund = await Refund.findById(refundId).lean();
    expect(refund.status).toBe('failed');
    expect(refund.failureReason).toContain('Beneficiary bank rejected');

    // Admin retries the failed refund; note the mock provider refund idempotency key returns the same refund result.
    const approve = await post(`/admin/refunds/${refundId}/approve`, { note: 'Retried' }, admin);
    expect(approve.status).toBe(200);
    refund = await Refund.findById(refundId).lean();
    expect(refund.status).toBe('processed');
  });

  it('refuses webhooks with a missing signature header', async () => {
    const raw = JSON.stringify({ id: 'evt_nosig', event: 'payment.captured', payload: {} });
    const res = await request(app).post(`${API}/webhooks/razorpay`).set('Content-Type', 'application/json').set('X-Razorpay-Event-Id', 'evt_nosig').send(raw);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_WEBHOOK_SIGNATURE');
  });

  it('gates the test-only payment simulator: it is unavailable unless the non-production mock provider is active', async () => {
    const { sku, customer, address } = await setup();
    const pending = await createPendingOrder({ user: customer, address, sku, quantity: 1 });

    // With the mock driver (test environment) the simulator works.
    const working = await post('/payments/test-simulate', { providerOrderId: pending.checkout.providerOrderId, outcome: 'captured' }, customer);
    expect(working.status).toBe(200);

    // With the real provider active, the route does not exist (404) — no fake success is possible.
    setPaymentProviderForTests(realProvider);
    try {
      const blocked = await post('/payments/test-simulate', { providerOrderId: pending.checkout.providerOrderId, outcome: 'captured' }, customer);
      expect(blocked.status).toBe(404);
      expect(blocked.body.error.code).toBe('ROUTE_NOT_FOUND');
    } finally {
      resetPaymentProvider();
    }

    // A simulator can never act on another customer's payment.
    const other = await createUser();
    const stolen = await post('/payments/test-simulate', { providerOrderId: pending.checkout.providerOrderId, outcome: 'captured' }, other);
    expect(stolen.status).toBe(404);
    expect(stolen.body.error.code).toBe('PAYMENT_NOT_FOUND');
  });

  it('reports provider status on the health endpoint without leaking secrets', async () => {
    const res = await get('/health');
    expect([200, 503]).toContain(res.status);
    expect(res.body.data.checks.mongodb.ok).toBe(true);
    expect(res.body.data.checks.payments).toMatchObject({ provider: expect.any(String), mock: expect.any(Boolean) });
    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toContain(process.env.RAZORPAY_KEY_SECRET);
    expect(serialized).not.toContain(process.env.JWT_SECRET || 'devsecret');
    expect(res.headers['x-content-type-options']).toBe('nosniff');

    // Root-level health alias works too.
    const alias = await request(app).get('/health');
    expect(alias.status).toBe(res.status);
  });
});
