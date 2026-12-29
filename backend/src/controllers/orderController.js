import crypto from 'node:crypto';
import mongoose from 'mongoose';
import PDFDocument from 'pdfkit';
import Order from '../models/Order.js';
import OrderItem from '../models/OrderItem.js';
import Payment from '../models/Payment.js';
import Refund from '../models/Refund.js';
import Dispute from '../models/Dispute.js';
import Vendor from '../models/Vendor.js';
import User from '../models/User.js';
import ApiError from '../utils/ApiError.js';
import asyncHandler from '../utils/asyncHandler.js';
import { presentOrder, presentRefund } from '../utils/presenters.js';
import { createCheckout } from '../services/checkoutService.js';
import { confirmPayment, releasePendingOrder } from '../services/orderService.js';
import { ensureProviderOrder, buildCheckoutSession } from '../services/paymentSessionService.js';
import { getPaymentProvider } from '../services/payments/provider.js';
import { getSettings } from '../services/settingsService.js';
import { computeRefundEligibility } from '../utils/refund.js';
import { addOutbox } from '../utils/outbox.js';
import { recordAudit } from '../services/auditService.js';
import { enqueueOutboxRelay } from '../jobs/queues.js';
import { generateInvoiceNumber } from '../utils/payment.js';

const IDEMPOTENCY_RE = /^[A-Za-z0-9_.:-]{8,100}$/;

export const checkout = asyncHandler(async (req, res) => {
  const headerKey = req.headers['idempotency-key'];
  if (headerKey !== undefined && !IDEMPOTENCY_RE.test(String(headerKey))) {
    throw ApiError.badRequest('Idempotency-Key must be 8–100 characters (letters, digits, _ . : -)', 'INVALID_IDEMPOTENCY_KEY');
  }
  const idempotencyKey = headerKey ? String(headerKey) : crypto.randomUUID();
  const result = await createCheckout({
    userId: req.user._id,
    idempotencyKey,
    addressId: req.valid.body.addressId,
    couponCode: req.valid.body.couponCode,
  });
  await recordAudit({ req, action: 'checkout.created', entityType: 'Order', entityId: result.order.id, metadata: { idempotencyKey } });
  res.status(201).json({ success: true, data: result });
});

export const verifyPayment = asyncHandler(async (req, res) => {
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.valid.body;
  // Ownership is enforced BEFORE any confirmation work so one account can never
  // trigger state changes on another account's payment.
  const ownedPayment = await Payment.findOne({ providerOrderId: razorpay_order_id }).select('customer').lean();
  if (ownedPayment && String(ownedPayment.customer) !== String(req.user._id)) {
    throw ApiError.forbidden('This payment does not belong to your account', 'PAYMENT_OWNERSHIP');
  }
  const result = await confirmPayment({
    providerOrderId: razorpay_order_id,
    providerPaymentId: razorpay_payment_id,
    signature: razorpay_signature,
    requireSignature: true,
    source: 'verify',
  });
  if (String(result.order.customer) !== String(req.user._id)) {
    throw ApiError.forbidden('This payment does not belong to your account', 'PAYMENT_OWNERSHIP');
  }
  const items = await OrderItem.find({ order: result.order._id }).lean();
  await recordAudit({
    req,
    action: result.alreadyProcessed ? 'payment.verify_idempotent' : 'payment.verified',
    entityType: 'Payment',
    entityId: result.payment._id,
    metadata: { orderId: String(result.order._id), providerPaymentId: razorpay_payment_id },
  });
  res.json({
    success: true,
    data: {
      order: presentOrder({ order: result.order, items, role: 'customer', payment: result.payment }),
      alreadyProcessed: result.alreadyProcessed,
      lateCapture: Boolean(result.lateCapture),
      message: result.lateCapture
        ? 'Payment was captured after the reservation expired. A full refund request has been opened automatically.'
        : 'Payment verified. Your order is confirmed.',
    },
  });
});

/** Test-only payment simulator endpoint. Enabled only with PAYMENT_TEST_DRIVER=mock outside production. */
export const simulateTestPayment = asyncHandler(async (req, res) => {
  const provider = getPaymentProvider();
  if (!provider.isMock || typeof provider.simulatePayment !== 'function') {
    throw ApiError.notFound('Route not found', 'ROUTE_NOT_FOUND');
  }
  const payment = await Payment.findOne({ providerOrderId: req.body.providerOrderId, customer: req.user._id });
  if (!payment) throw ApiError.notFound('Payment session not found', 'PAYMENT_NOT_FOUND');
  const outcome = ['captured', 'failed', 'underpaid'].includes(req.body.outcome) ? req.body.outcome : 'captured';
  const simulated = provider.simulatePayment({ orderId: payment.providerOrderId, outcome });
  await recordAudit({ req, action: 'payment.test_simulated', entityType: 'Payment', entityId: payment._id, metadata: { outcome } });
  res.json({ success: true, data: simulated });
});

export const listMyOrders = asyncHandler(async (req, res) => {
  const { page, limit, status, paymentStatus } = req.valid.query;
  const filter = { customer: req.user._id };
  if (status) filter.status = status;
  if (paymentStatus) filter.paymentStatus = paymentStatus;
  const [orders, total] = await Promise.all([
    Order.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Order.countDocuments(filter),
  ]);
  const orderIds = orders.map((o) => o._id);
  const [items, payments] = await Promise.all([
    OrderItem.find({ order: { $in: orderIds } }).lean(),
    Payment.find({ order: { $in: orderIds } }).lean(),
  ]);
  const paymentByOrder = new Map(payments.map((p) => [String(p.order), p]));
  res.json({
    success: true,
    data: {
      orders: orders.map((o) => presentOrder({ order: o, items, role: 'customer', payment: paymentByOrder.get(String(o._id)) })),
      pagination: { total, page, limit, totalPages: Math.ceil(total / limit) || 0 },
    },
  });
});

export const getMyOrder = asyncHandler(async (req, res) => {
  const order = await Order.findOne({ _id: req.valid.params.id, customer: req.user._id }).lean();
  if (!order) throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
  const [items, payment, refunds, disputes] = await Promise.all([
    OrderItem.find({ order: order._id }).lean(),
    Payment.findOne({ order: order._id }).lean(),
    Refund.find({ order: order._id }).sort({ createdAt: -1 }).lean(),
    Dispute.find({ order: order._id }).sort({ createdAt: -1 }).lean(),
  ]);
  res.json({
    success: true,
    data: {
      order: presentOrder({ order, items, role: 'customer', payment }),
      refunds: refunds.map((r) => presentRefund(r, order)),
      disputes: disputes.map((d) => ({ ...d, id: String(d._id), orderId: String(d.order), groupId: String(d.groupId) })),
    },
  });
});

export const cancelMyPendingOrder = asyncHandler(async (req, res) => {
  const order = await Order.findOne({ _id: req.valid.params.id, customer: req.user._id }).lean();
  if (!order) throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
  if (order.status !== 'pending_payment') throw ApiError.conflict('Only orders awaiting payment can be cancelled directly. Request a refund for paid orders.', 'CANCEL_NOT_ALLOWED');
  const result = await releasePendingOrder({ orderId: order._id, reason: 'customer_cancelled' });
  if (!result.released) throw ApiError.conflict('Order could not be cancelled in its current state', 'CANCEL_NOT_ALLOWED');
  await recordAudit({ req, action: 'order.cancelled_pending', entityType: 'Order', entityId: order._id });
  res.json({ success: true, data: { cancelled: true, orderId: String(order._id) } });
});

export const getPaymentSession = asyncHandler(async (req, res) => {
  const order = await Order.findOne({ _id: req.valid.params.id, customer: req.user._id });
  if (!order) throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
  if (order.status !== 'pending_payment') throw ApiError.conflict('This order is not awaiting payment', 'ORDER_NOT_PAYABLE');
  if (new Date(order.reservationExpiresAt).getTime() <= Date.now()) {
    throw ApiError.conflict('The payment window for this order has expired', 'RESERVATION_EXPIRED');
  }
  const payment = await Payment.findOne({ order: order._id });
  if (!payment) throw ApiError.conflict('Payment record missing', 'PAYMENT_NOT_FOUND');
  const settings = await getSettings();
  const ready = await ensureProviderOrder(order, payment, { customer: req.user });
  res.json({ success: true, data: { checkout: buildCheckoutSession({ order, payment: ready, settings, customer: req.user }) } });
});

export const requestRefund = asyncHandler(async (req, res) => {
  const { orderId, groupId, reasonCategory, reason } = req.valid.body;
  const order = await Order.findOne({ _id: orderId, customer: req.user._id });
  if (!order) throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
  const group = order.groups.id(groupId);
  if (!group) throw ApiError.notFound('Order group not found', 'GROUP_NOT_FOUND');
  const [payment, existingRefunds, settings] = await Promise.all([
    Payment.findOne({ order: order._id }),
    Refund.find({ order: order._id, groupId: group._id }),
    getSettings(),
  ]);
  const eligibility = computeRefundEligibility({
    order,
    payment,
    group,
    existingRefunds,
    reasonCategory,
    returnWindowDays: settings.returnWindowDays,
  });
  if (!eligibility.eligible) throw ApiError.badRequest(eligibility.reason, 'REFUND_NOT_ELIGIBLE');

  const adminIds = (await User.find({ role: 'admin', status: 'active' }).distinct('_id')).map(String);
  const refund = await Refund.create({
    order: order._id,
    groupId: group._id,
    customer: req.user._id,
    vendor: group.vendor,
    payment: payment._id,
    amount: eligibility.maxAmount,
    reasonCategory,
    reason,
    status: 'requested',
    idempotencyKey: `refund-${order._id}-${group._id}-${crypto.randomUUID()}`,
  });
  await addOutbox(null, {
    eventType: 'refund.requested',
    aggregateType: 'Refund',
    aggregateId: refund._id,
    payload: {
      refundId: String(refund._id),
      orderId: String(order._id),
      orderNumber: order.orderNumber,
      customerId: String(req.user._id),
      customerName: req.user.name,
      customerEmail: req.user.email,
      amount: refund.amount,
      adminIds,
    },
  });
  await recordAudit({ req, action: 'refund.requested', entityType: 'Refund', entityId: refund._id, metadata: { orderId: String(order._id), groupId: String(group._id), amount: refund.amount, reasonCategory } });
  enqueueOutboxRelay().catch(() => {});
  res.status(201).json({ success: true, data: { refund: presentRefund(refund, order) } });
});

export const listMyRefunds = asyncHandler(async (req, res) => {
  const refunds = await Refund.find({ customer: req.user._id }).sort({ createdAt: -1 }).limit(100).lean();
  const orders = await Order.find({ _id: { $in: refunds.map((r) => r.order) } }).lean();
  const orderById = new Map(orders.map((o) => [String(o._id), o]));
  res.json({ success: true, data: { refunds: refunds.map((r) => presentRefund(r, orderById.get(String(r.order)))) } });
});

export const openDispute = asyncHandler(async (req, res) => {
  const { orderId, groupId, subject, description } = req.valid.body;
  const order = await Order.findOne({ _id: orderId, customer: req.user._id }).lean();
  if (!order) throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
  const group = order.groups.find((g) => String(g._id) === String(groupId));
  if (!group) throw ApiError.notFound('Order group not found', 'GROUP_NOT_FOUND');
  if (order.status === 'pending_payment') throw ApiError.badRequest('Disputes can only be opened for paid orders', 'ORDER_NOT_PAID');
  const open = await Dispute.exists({ order: order._id, groupId: group._id, status: { $in: ['open', 'under_review'] } });
  if (open) throw ApiError.conflict('An open dispute already exists for this order group', 'DISPUTE_EXISTS');
  const dispute = await Dispute.create({ order: order._id, groupId: group._id, customer: req.user._id, vendor: group.vendor, subject, description });
  const [adminIds, vendor] = await Promise.all([
    User.find({ role: 'admin', status: 'active' }).distinct('_id'),
    Vendor.findById(group.vendor).select('user').lean(),
  ]);
  await addOutbox(null, {
    eventType: 'dispute.opened',
    aggregateType: 'Dispute',
    aggregateId: dispute._id,
    payload: { disputeId: String(dispute._id), orderId: String(order._id), orderNumber: order.orderNumber, customerId: String(req.user._id), adminIds: adminIds.map(String), vendorUserId: vendor?.user ? String(vendor.user) : null },
  });
  await recordAudit({ req, action: 'dispute.opened', entityType: 'Dispute', entityId: dispute._id, metadata: { orderId: String(order._id) } });
  enqueueOutboxRelay().catch(() => {});
  res.status(201).json({
    success: true,
    data: { dispute: { ...dispute.toObject(), id: String(dispute._id), orderId: String(order._id), orderNumber: order.orderNumber, groupId: String(group._id) } },
  });
});

export const listMyDisputes = asyncHandler(async (req, res) => {
  const disputes = await Dispute.find({ customer: req.user._id }).sort({ createdAt: -1 }).lean();
  const orders = await Order.find({ _id: { $in: disputes.map((d) => d.order) } }).select('orderNumber groups').lean();
  const orderById = new Map(orders.map((o) => [String(o._id), o]));
  res.json({
    success: true,
    data: {
      disputes: disputes.map((d) => ({
        ...d,
        id: String(d._id),
        orderId: String(d.order),
        orderNumber: orderById.get(String(d.order))?.orderNumber || '',
        groupId: String(d.groupId),
        group: orderById.get(String(d.order))?.groups?.find((g) => String(g._id) === String(d.groupId))?.vendorName || '',
      })),
    },
  });
});

/** Generates a PDF receipt/invoice for a paid order. Customers may download only their own. */
export const downloadInvoice = asyncHandler(async (req, res) => {
  const order = await Order.findById(req.valid.params.id).lean();
  if (!order) throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
  if (req.user.role !== 'admin' && String(order.customer) !== String(req.user._id)) {
    throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
  }
  if (!['paid', 'partially_refunded', 'refunded'].includes(order.paymentStatus)) {
    throw ApiError.conflict('An invoice is available only for paid orders', 'ORDER_NOT_PAID');
  }
  const [items, payment, customer] = await Promise.all([
    OrderItem.find({ order: order._id }).lean(),
    Payment.findOne({ order: order._id }).lean(),
    User.findById(order.customer).select('name email').lean(),
  ]);

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="invoice-${order.orderNumber}.pdf"`);
  res.setHeader('Cache-Control', 'private, no-store');

  const doc = new PDFDocument({ size: 'A4', margin: 48 });
  doc.pipe(res);
  doc.fontSize(22).fillColor('#123c2e').text('VENDORA', { continued: false });
  doc.moveDown(0.2);
  doc.fontSize(16).fillColor('#17211d').text('Payment receipt / Tax invoice');
  doc.fontSize(9).fillColor('#5d6863').text(`Invoice: ${generateInvoiceNumber(order.orderNumber)}   Order: ${order.orderNumber}`);
  doc.text(`Date: ${new Date(order.paidAt || order.createdAt).toLocaleDateString('en-IN')}   Payment: ${payment?.providerPaymentId || 'N/A'} (${payment?.method || 'online'})`);
  doc.moveDown(0.8);
  doc.fillColor('#17211d').fontSize(11).text(`Billed to: ${customer?.name || order.shippingAddress.fullName}`);
  doc.fontSize(9).fillColor('#5d6863').text(`${order.shippingAddress.line1}, ${order.shippingAddress.line2 ? `${order.shippingAddress.line2}, ` : ''}${order.shippingAddress.city}, ${order.shippingAddress.state} ${order.shippingAddress.postalCode}`);
  doc.text(`Email: ${customer?.email || ''}`);
  doc.moveDown(1);

  for (const group of order.groups) {
    doc.fillColor('#123c2e').fontSize(11).text(`Vendor: ${group.vendorName}`, { underline: true });
    doc.moveDown(0.3);
    for (const item of items.filter((i) => String(i.groupId) === String(group._id))) {
      doc.fillColor('#17211d').fontSize(9).text(`${item.productName} — ${item.skuTitle} (${item.skuCode})`, { continued: true });
      doc.text(`   ${item.quantity} × ₹${(item.unitPrice / 100).toFixed(2)} = ₹${(item.lineTotal / 100).toFixed(2)}`, { align: 'right' });
    }
    doc.fillColor('#5d6863').fontSize(9).text(`Shipping: ₹${(group.shippingTotal / 100).toFixed(2)}   Tax: ₹${(group.taxTotal / 100).toFixed(2)}   Group total: ₹${(group.total / 100).toFixed(2)}`, { align: 'right' });
    doc.moveDown(0.7);
  }

  doc.moveTo(48, doc.y).lineTo(547, doc.y).strokeColor('#d9d2c4').stroke();
  doc.moveDown(0.5);
  doc.fillColor('#17211d').fontSize(11);
  doc.text(`Subtotal: ₹${(order.subtotal / 100).toFixed(2)}`, { align: 'right' });
  doc.text(`Discount: − ₹${(order.discountTotal / 100).toFixed(2)}`, { align: 'right' });
  doc.text(`Tax: ₹${(order.taxTotal / 100).toFixed(2)}`, { align: 'right' });
  doc.text(`Shipping: ₹${(order.shippingTotal / 100).toFixed(2)}`, { align: 'right' });
  doc.fontSize(14).fillColor('#123c2e').text(`Total paid: ₹${(order.grandTotal / 100).toFixed(2)}`, { align: 'right' });
  if (order.refundedTotal > 0) {
    doc.fontSize(10).fillColor('#9a3b2a').text(`Refunded: ₹${(order.refundedTotal / 100).toFixed(2)}`, { align: 'right' });
  }
  doc.moveDown(1.2);
  doc.fontSize(8).fillColor('#7a827e').text('This is a computer-generated receipt for a demonstration marketplace. Prices include applicable GST as shown.', { align: 'center' });
  doc.end();
});
