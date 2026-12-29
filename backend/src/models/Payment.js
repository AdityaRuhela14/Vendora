import mongoose from 'mongoose';
import { PAYMENT_RECORD_STATUSES } from '../constants/order.js';

const paymentSchema = new mongoose.Schema(
  {
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true, unique: true },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    provider: { type: String, enum: ['razorpay'], default: 'razorpay' },
    providerOrderId: { type: String, unique: true, sparse: true },
    providerPaymentId: { type: String, unique: true, sparse: true },
    lastFailedPaymentId: { type: String, default: '' },
    amount: { type: Number, required: true, min: 0, validate: Number.isInteger },
    currency: { type: String, required: true, default: 'INR' },
    status: { type: String, enum: PAYMENT_RECORD_STATUSES, default: 'created', index: true },
    method: { type: String, default: '' },
    captured: { type: Boolean, default: false },
    signatureVerified: { type: Boolean, default: false },
    verifiedAt: { type: Date },
    failedAt: { type: Date },
    failureReason: { type: String, default: '' },
    refundedAmount: { type: Number, default: 0, min: 0 },
    providerReceipt: { type: String, default: '' },
    notes: { type: Map, of: String, default: {} },
  },
  { timestamps: true },
);

paymentSchema.index({ status: 1, createdAt: -1 });

export default mongoose.model('Payment', paymentSchema);
