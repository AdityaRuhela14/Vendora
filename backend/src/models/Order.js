import mongoose from 'mongoose';
import { GROUP_STATUSES, ORDER_STATUSES, PAYMENT_STATUSES } from '../constants/order.js';

const orderGroupSchema = new mongoose.Schema(
  {
    vendor: { type: mongoose.Schema.Types.ObjectId, ref: 'Vendor', required: true },
    vendorName: { type: String, required: true },
    status: { type: String, enum: GROUP_STATUSES, default: 'pending_payment' },
    subtotal: { type: Number, required: true, min: 0 },
    discountTotal: { type: Number, required: true, min: 0, default: 0 },
    taxTotal: { type: Number, required: true, min: 0, default: 0 },
    shippingTotal: { type: Number, required: true, min: 0, default: 0 },
    total: { type: Number, required: true, min: 0 },
    commissionTotal: { type: Number, required: true, min: 0, default: 0 },
    vendorPayout: { type: Number, required: true, min: 0, default: 0 },
    carrier: { type: String, default: '', maxlength: 80 },
    trackingNumber: { type: String, default: '', maxlength: 120 },
    trackingUrl: { type: String, default: '', maxlength: 500 },
    placedAt: { type: Date },
    processingAt: { type: Date },
    shippedAt: { type: Date },
    deliveredAt: { type: Date },
    refundedAt: { type: Date },
    cancellationReason: { type: String, default: '', maxlength: 500 },
  },
  { _id: true },
);

const orderSchema = new mongoose.Schema(
  {
    orderNumber: { type: String, required: true, unique: true },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    status: { type: String, enum: ORDER_STATUSES, default: 'pending_payment', index: true },
    paymentStatus: { type: String, enum: PAYMENT_STATUSES, default: 'pending', index: true },
    subtotal: { type: Number, required: true, min: 0 },
    discountTotal: { type: Number, required: true, min: 0, default: 0 },
    taxTotal: { type: Number, required: true, min: 0, default: 0 },
    shippingTotal: { type: Number, required: true, min: 0, default: 0 },
    grandTotal: { type: Number, required: true, min: 0 },
    refundedTotal: { type: Number, required: true, min: 0, default: 0 },
    currency: { type: String, default: 'INR' },
    couponCode: { type: String, default: '', uppercase: true },
    couponId: { type: mongoose.Schema.Types.ObjectId, ref: 'Coupon', default: null },
    groups: { type: [orderGroupSchema], validate: (v) => v.length > 0 },
    shippingAddress: {
      fullName: { type: String, required: true },
      phone: { type: String, required: true },
      line1: { type: String, required: true },
      line2: { type: String, default: '' },
      city: { type: String, required: true },
      state: { type: String, required: true },
      postalCode: { type: String, required: true },
      country: { type: String, required: true, default: 'India' },
    },
    payment: { type: mongoose.Schema.Types.ObjectId, ref: 'Payment', default: null },
    idempotencyKey: { type: String, required: true },
    checkoutFingerprint: { type: String, required: true },
    reservationExpiresAt: { type: Date, required: true, index: true },
    paidAt: { type: Date },
    cancelledAt: { type: Date },
    expiredAt: { type: Date },
    statusHistory: [
      {
        status: { type: String, required: true },
        at: { type: Date, default: Date.now },
        note: { type: String, default: '' },
      },
    ],
  },
  { timestamps: true },
);

orderSchema.index({ customer: 1, createdAt: -1 });
orderSchema.index({ customer: 1, idempotencyKey: 1 }, { unique: true });
orderSchema.index({ 'groups.vendor': 1, createdAt: -1 });
orderSchema.index({ status: 1, reservationExpiresAt: 1 });
orderSchema.index({ createdAt: -1 });
orderSchema.index({ 'groups._id': 1 });

export default mongoose.model('Order', orderSchema);
