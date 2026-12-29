import { describe, it, expect } from 'vitest';
import { calculateTotals, evaluateCoupon, allocateDiscount, couponEligibleLine, DEFAULT_SETTINGS } from '../../src/utils/pricing.js';
import { computeRefundEligibility } from '../../src/utils/refund.js';
import { verifyPaymentSignature, verifyWebhookSignature, validateProviderPayment, hmacSha256Hex, generateOrderNumber, generateInvoiceNumber } from '../../src/utils/payment.js';
import { normalizeCouponCode } from '../../src/services/checkoutService.js';

const VENDOR_A = '64b000000000000000000001';
const VENDOR_B = '64b000000000000000000002';
const CAT_A = '64b000000000000000000011';
const CAT_B = '64b000000000000000000012';

const line = (over = {}) => ({
  skuId: '64b000000000000000000101',
  productId: '64b000000000000000000201',
  vendorId: VENDOR_A,
  categoryId: CAT_A,
  name: 'Test Item',
  skuCode: 'SKU-1',
  skuTitle: 'Default',
  image: '',
  unitPrice: 100000,
  quantity: 1,
  taxRate: 18,
  commissionRate: 10,
  ...over,
});

describe('pricing engine', () => {
  it('computes line totals, tax, commission and payout deterministically', () => {
    const totals = calculateTotals({ items: [line()], settings: DEFAULT_SETTINGS });
    expect(totals.items[0]).toMatchObject({ subtotal: 100000, discount: 0, taxAmount: 18000, lineTotal: 118000, commissionAmount: 10000, vendorPayout: 108000 });
    expect(totals.groups).toHaveLength(1);
    // merchandise 118000 >= free shipping threshold 99900 → free shipping
    expect(totals.groups[0].shippingTotal).toBe(0);
    expect(totals.grandTotal).toBe(118000);
    expect(totals.grandTotal).toBe(totals.subtotal - totals.discountTotal + totals.taxTotal + totals.shippingTotal);
  });

  it('charges flat shipping per vendor group when under the free-shipping threshold', () => {
    const totals = calculateTotals({
      items: [line({ unitPrice: 5000, quantity: 1 }), line({ skuId: '64b000000000000000000102', vendorId: VENDOR_B, categoryId: CAT_B, unitPrice: 6000, quantity: 1 })],
      settings: DEFAULT_SETTINGS,
    });
    expect(totals.groups).toHaveLength(2);
    expect(totals.shippingTotal).toBe(DEFAULT_SETTINGS.flatShippingFee * 2);
    // group A: 5000 + 900 tax + 4900 shipping = 10800; group B: 6000 + 1080 + 4900 = 11980
    expect(totals.groups.map((g) => g.total).sort((a, b) => a - b)).toEqual([10800, 11980]);
    expect(totals.grandTotal).toBe(22780);
  });

  it('gives free shipping per group once that group crosses the threshold', () => {
    const totals = calculateTotals({
      items: [line({ unitPrice: 100000 }), line({ skuId: '64b000000000000000000102', vendorId: VENDOR_B, categoryId: CAT_B, unitPrice: 1000 })],
      settings: DEFAULT_SETTINGS,
    });
    const groupA = totals.groups.find((g) => g.vendorId === VENDOR_A);
    const groupB = totals.groups.find((g) => g.vendorId === VENDOR_B);
    expect(groupA.shippingTotal).toBe(0);
    expect(groupB.shippingTotal).toBe(DEFAULT_SETTINGS.flatShippingFee);
  });

  it('allocates percentage coupons with largest-remainder rounding so the sum always matches', () => {
    const lines = [line({ unitPrice: 33333, quantity: 1 }), line({ skuId: 'x2', unitPrice: 33333 }), line({ skuId: 'x3', unitPrice: 33333 })];
    const coupon = { _id: 'c1', code: 'TEN', type: 'percent', value: 10, scope: 'all', minOrderAmount: 0, isActive: true };
    const totals = calculateTotals({ items: lines, coupon, settings: DEFAULT_SETTINGS });
    expect(totals.discountTotal).toBe(9999); // floor(99999 * 10 / 100)
    expect(totals.items.reduce((s, i) => s + i.discount, 0)).toBe(9999);
    // each line gets 3333 exactly; no paise lost
    expect(totals.items.map((i) => i.discount)).toEqual([3333, 3333, 3333]);
    expect(totals.grandTotal).toBe(totals.subtotal - totals.discountTotal + totals.taxTotal + totals.shippingTotal);
  });

  it('allocateDiscount distributes the exact total even when proportional shares have awkward remainders', () => {
    const lines = [{ unitPrice: 100, quantity: 1 }, { unitPrice: 100, quantity: 1 }, { unitPrice: 100, quantity: 1 }];
    const shares = allocateDiscount(lines, 100);
    expect(shares.reduce((a, b) => a + b, 0)).toBe(100);
    // never allocates more discount than the line's own value
    for (const [i, s] of shares.entries()) expect(s).toBeLessThanOrEqual(lines[i].unitPrice * lines[i].quantity);
  });

  it('caps fixed coupons at the eligible subtotal', () => {
    const coupon = { _id: 'c2', code: 'BIG', type: 'fixed', value: 500000, scope: 'all', minOrderAmount: 0, isActive: true };
    const totals = calculateTotals({ items: [line({ unitPrice: 10000, quantity: 1 })], coupon, settings: DEFAULT_SETTINGS });
    expect(totals.discountTotal).toBe(10000);
    expect(totals.items[0].taxAmount).toBe(0);
    expect(totals.grandTotal).toBe(DEFAULT_SETTINGS.flatShippingFee);
  });

  it('applies vendor-scoped coupons only to eligible lines and spreads discount only across them', () => {
    const coupon = { _id: 'c3', code: 'VENDORA', type: 'percent', value: 20, scope: 'vendor', vendorIds: [VENDOR_B], maxDiscount: null, minOrderAmount: 0, isActive: true };
    const items = [line({ unitPrice: 100000, vendorId: VENDOR_A }), line({ skuId: 'b1', unitPrice: 50000, vendorId: VENDOR_B, categoryId: CAT_B })];
    expect(couponEligibleLine(coupon, items[0])).toBe(false);
    expect(couponEligibleLine(coupon, items[1])).toBe(true);
    const totals = calculateTotals({ items, coupon, settings: DEFAULT_SETTINGS });
    expect(totals.items[0].discount).toBe(0);
    expect(totals.items[1].discount).toBe(10000);
    expect(totals.discountTotal).toBe(10000);
  });

  it('applies category-scoped coupons only to matching categories', () => {
    const coupon = { _id: 'c4', code: 'CATA', type: 'fixed', value: 5000, scope: 'category', categoryIds: [CAT_A], minOrderAmount: 0, isActive: true };
    const items = [line({ unitPrice: 20000, categoryId: CAT_A }), line({ skuId: 'b1', unitPrice: 20000, categoryId: CAT_B })];
    const totals = calculateTotals({ items, coupon, settings: DEFAULT_SETTINGS });
    expect(totals.items[0].discount).toBe(5000);
    expect(totals.items[1].discount).toBe(0);
  });

  it('rejects expired, inactive, not-yet-started, over-limit, ineligible and below-minimum coupons', () => {
    const now = new Date('2026-06-01T00:00:00Z');
    const base = { _id: 'cx', code: 'X', type: 'percent', value: 10, scope: 'all', isActive: true, startsAt: new Date('2026-01-01'), expiresAt: new Date('2026-12-31'), usageLimit: 10, usedCount: 0, minOrderAmount: 0 };
    const items = [line({ unitPrice: 50000 })];
    expect(evaluateCoupon(null, items, now).valid).toBe(false);
    expect(evaluateCoupon({ ...base, isActive: false }, items, now)).toMatchObject({ valid: false, reason: 'Coupon is inactive' });
    expect(evaluateCoupon({ ...base, startsAt: new Date('2026-07-01') }, items, now).valid).toBe(false);
    expect(evaluateCoupon({ ...base, expiresAt: new Date('2026-05-01') }, items, now)).toMatchObject({ valid: false, reason: 'Coupon has expired' });
    expect(evaluateCoupon({ ...base, usedCount: 10 }, items, now)).toMatchObject({ valid: false, reason: 'Coupon usage limit reached' });
    expect(evaluateCoupon({ ...base, scope: 'vendor', vendorIds: [VENDOR_B] }, items, now)).toMatchObject({ valid: false });
    expect(evaluateCoupon({ ...base, minOrderAmount: 999999 }, items, now).valid).toBe(false);
    expect(evaluateCoupon(base, items, now)).toMatchObject({ valid: true, discount: 5000 });
  });

  it('applies maxDiscount cap to percentage coupons', () => {
    const coupon = { _id: 'c5', code: 'CAP', type: 'percent', value: 50, maxDiscount: 10000, scope: 'all', minOrderAmount: 0, isActive: true };
    const totals = calculateTotals({ items: [line({ unitPrice: 100000 })], coupon, settings: DEFAULT_SETTINGS });
    expect(totals.discountTotal).toBe(10000);
  });

  it('throws for an empty cart or an invalid coupon', () => {
    expect(() => calculateTotals({ items: [] })).toThrow();
    expect(() => calculateTotals({ items: [line()], coupon: { code: 'X', type: 'percent', value: 10, isActive: false } })).toThrow();
  });

  it('uses custom tax and commission rates from settings when lines omit them', () => {
    const items = [{ ...line({ unitPrice: 100000 }), taxRate: undefined, commissionRate: undefined }];
    const totals = calculateTotals({ items, settings: { ...DEFAULT_SETTINGS, defaultTaxRate: 12, defaultCommissionRate: 15 } });
    expect(totals.items[0].taxAmount).toBe(12000);
    expect(totals.items[0].commissionAmount).toBe(15000);
    expect(totals.items[0].vendorPayout).toBe(totals.items[0].lineTotal - 15000);
  });

  it('keeps every group total consistent with order grand total (multi-vendor, multi-quantity)', () => {
    const items = [
      line({ skuId: 'a', vendorId: VENDOR_A, unitPrice: 29999, quantity: 3 }),
      line({ skuId: 'b', vendorId: VENDOR_A, unitPrice: 14999, quantity: 2 }),
      line({ skuId: 'c', vendorId: VENDOR_B, categoryId: CAT_B, unitPrice: 89999, quantity: 1 }),
    ];
    const coupon = { _id: 'c6', code: 'MIX', type: 'percent', value: 13, scope: 'all', minOrderAmount: 0, isActive: true };
    const totals = calculateTotals({ items, coupon, settings: DEFAULT_SETTINGS });
    expect(totals.groups.reduce((s, g) => s + g.total, 0)).toBe(totals.grandTotal);
    expect(totals.grandTotal).toBe(totals.subtotal - totals.discountTotal + totals.taxTotal + totals.shippingTotal);
    expect(Number.isInteger(totals.grandTotal)).toBe(true);
    // vendor payout includes shipping: sum(payout) = grandTotal - commission
    expect(totals.vendorPayoutTotal).toBe(totals.grandTotal - totals.commissionTotal);
  });
});

describe('refund eligibility (pure)', () => {
  const group = (over = {}) => ({ _id: 'g1', vendor: VENDOR_A, status: 'delivered', total: 50000, deliveredAt: new Date(), ...over });
  const order = (over = {}) => ({ paymentStatus: 'paid', grandTotal: 100000, refundedTotal: 0, ...over });

  it('computes the group total as the maximum for a delivered order inside the return window', () => {
    const res = computeRefundEligibility({ order: order(), group: group(), reasonCategory: 'damaged', now: new Date() });
    expect(res).toEqual({ eligible: true, maxAmount: 50000, reason: null });
  });

  it('rejects refunds on unpaid orders', () => {
    expect(computeRefundEligibility({ order: order({ paymentStatus: 'pending' }), group: group(), reasonCategory: 'other' }).eligible).toBe(false);
    expect(computeRefundEligibility({ order: order({ paymentStatus: 'failed' }), group: group(), reasonCategory: 'other' }).eligible).toBe(false);
  });

  it('enforces the return window for delivered items', () => {
    const deliveredAt = new Date('2026-01-01T00:00:00Z');
    const res = computeRefundEligibility({ order: order(), group: group({ deliveredAt }), reasonCategory: 'damaged', now: new Date('2026-01-20T00:00:00Z'), returnWindowDays: 7 });
    expect(res.eligible).toBe(false);
    expect(res.maxAmount).toBe(0);
  });

  it('allows cancellation only before shipment', () => {
    const placed = group({ status: 'processing' });
    expect(computeRefundEligibility({ order: order(), group: placed, reasonCategory: 'cancel' }).eligible).toBe(true);
    expect(computeRefundEligibility({ order: order(), group: group({ status: 'shipped' }), reasonCategory: 'cancel' }).eligible).toBe(false);
    expect(computeRefundEligibility({ order: order(), group: group({ status: 'shipped' }), reasonCategory: 'not_received' }).eligible).toBe(true);
    expect(computeRefundEligibility({ order: order(), group: placed, reasonCategory: 'damaged' }).eligible).toBe(false);
  });

  it('blocks a second refund request while one is already open', () => {
    const res = computeRefundEligibility({ order: order(), group: group(), reasonCategory: 'damaged', existingRefunds: [{ groupId: 'g1', status: 'requested', amount: 50000 }] });
    expect(res.eligible).toBe(false);
    expect(res.reason).toMatch(/already open/i);
  });

  it('never exceeds the remaining refundable amount on the payment record', () => {
    // payment captured 60000 but group claims 50000 → cap at captured-refunded
    const payment = { amount: 60000, refundedAmount: 30000 };
    const res = computeRefundEligibility({ order: order(), payment, group: group(), reasonCategory: 'damaged' });
    expect(res.eligible).toBe(true);
    expect(res.maxAmount).toBe(30000);
  });

  it('returns zero when the captured amount is fully refunded', () => {
    const payment = { amount: 50000, refundedAmount: 50000 };
    const res = computeRefundEligibility({ order: order({ paymentStatus: 'partially_refunded' }), payment, group: group(), reasonCategory: 'damaged' });
    expect(res.eligible).toBe(false);
    expect(res.maxAmount).toBe(0);
  });

  it('rejects client-requested amounts greater than the eligible amount or non-integer values', () => {
    expect(computeRefundEligibility({ order: order(), group: group(), reasonCategory: 'damaged', requestedAmount: 50001 }).eligible).toBe(false);
    expect(computeRefundEligibility({ order: order(), group: group(), reasonCategory: 'damaged', requestedAmount: 100.5 }).eligible).toBe(false);
    expect(computeRefundEligibility({ order: order(), group: group(), reasonCategory: 'damaged', requestedAmount: 50000 }).eligible).toBe(true);
  });

  it('rejects unknown reasons and cancelled/refunded groups', () => {
    expect(computeRefundEligibility({ order: order(), group: group(), reasonCategory: 'because' }).eligible).toBe(false);
    expect(computeRefundEligibility({ order: order(), group: group({ status: 'refunded' }), reasonCategory: 'other' }).eligible).toBe(false);
    expect(computeRefundEligibility({ order: order(), group: group({ status: 'cancelled' }), reasonCategory: 'other' }).eligible).toBe(false);
  });

  it('subtracts already processed refunds for the same group', () => {
    const existingRefunds = [{ groupId: 'g1', status: 'processed', amount: 20000 }, { groupId: 'g2', status: 'processed', amount: 40000 }];
    const res = computeRefundEligibility({ order: order(), group: group(), reasonCategory: 'damaged', existingRefunds });
    expect(res.maxAmount).toBe(30000);
  });
});

describe('payment signature and provider validation helpers', () => {
  it('verifies Razorpay checkout signatures with HMAC-SHA256 and rejects tampering', () => {
    const sig = hmacSha256Hex('order_1|pay_1', 'secret_abc');
    expect(verifyPaymentSignature({ orderId: 'order_1', paymentId: 'pay_1', signature: sig }, 'secret_abc')).toBe(true);
    expect(verifyPaymentSignature({ orderId: 'order_1', paymentId: 'pay_1', signature: sig }, 'wrong_secret')).toBe(false);
    expect(verifyPaymentSignature({ orderId: 'order_1', paymentId: 'pay_2', signature: sig }, 'secret_abc')).toBe(false);
    expect(verifyPaymentSignature({ orderId: 'order_1', paymentId: 'pay_1', signature: '' }, 'secret_abc')).toBe(false);
    expect(verifyPaymentSignature({ orderId: 'order_1', paymentId: 'pay_1', signature: sig }, '')).toBe(false);
  });

  it('verifies webhook HMAC over the exact raw bytes', () => {
    const raw = Buffer.from('{"event":"payment.captured","id":"evt_1"}');
    const sig = hmacSha256Hex(raw, 'whsec');
    expect(verifyWebhookSignature(raw, sig, 'whsec')).toBe(true);
    expect(verifyWebhookSignature(Buffer.from('{"event":"payment.captured","id":"evt_2"}'), sig, 'whsec')).toBe(false);
    expect(verifyWebhookSignature(raw, sig, 'other')).toBe(false);
    expect(verifyWebhookSignature(raw, null, 'whsec')).toBe(false);
  });

  it('validates provider payment amount, currency, order and captured status', () => {
    const record = { providerOrderId: 'order_1', amount: 50000, currency: 'INR' };
    const good = { id: 'pay_1', order_id: 'order_1', amount: 50000, currency: 'INR', status: 'captured' };
    expect(validateProviderPayment(good, record)).toEqual({ valid: true, errors: [] });
    expect(validateProviderPayment({ ...good, amount: 49900 }, record).valid).toBe(false);
    expect(validateProviderPayment({ ...good, currency: 'USD' }, record).valid).toBe(false);
    expect(validateProviderPayment({ ...good, order_id: 'order_2' }, record).valid).toBe(false);
    expect(validateProviderPayment({ ...good, status: 'authorized' }, record).valid).toBe(false);
    expect(validateProviderPayment({ ...good, status: 'failed' }, record).valid).toBe(false);
    expect(validateProviderPayment(null, record).valid).toBe(false);
  });

  it('generates well-formed order and invoice numbers', () => {
    const num = generateOrderNumber(new Date('2026-03-04T10:00:00Z'));
    expect(num).toMatch(/^VND-260304-[A-F0-9]{8}$/);
    expect(generateInvoiceNumber(num)).toBe(`INV-260304-${num.split('-')[2]}`);
  });

  it('normalises coupon codes consistently', () => {
    expect(normalizeCouponCode('  welcome10 ')).toBe('WELCOME10');
    expect(normalizeCouponCode(undefined)).toBe('');
  });
});
