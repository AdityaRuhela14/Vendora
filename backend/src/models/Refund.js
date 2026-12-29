import mongoose from 'mongoose';
import { REFUND_REASONS, REFUND_STATUSES } from '../constants/order.js';

const refundSchema = new mongoose.Schema(
  {
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true, index: true },
    groupId: { type: mongoose.Schema.Types.ObjectId, required: true },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    vendor: { type: mongoose.Schema.Types.ObjectId, ref: 'Vendor', required: true, index: true },
    payment: { type: mongoose.Schema.Types.ObjectId, ref: 'Payment', required: true },
    amount: { type: Number, required: true, min: 1, validate: Number.isInteger },
    reasonCategory: { type: String, enum: REFUND_REASONS, required: true },
    reason: { type: String, required: true, trim: true, maxlength: 1000 },
    status: { type: String, enum: REFUND_STATUSES, default: 'requested', index: true },
    isLatePayment: { type: Boolean, default: false },
    providerRefundId: { type: String, sparse: true, unique: true },
    idempotencyKey: { type: String, required: true, unique: true },
    adminNote: { type: String, default: '', maxlength: 1000 },
    processedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    processedAt: { type: Date },
    failureReason: { type: String, default: '' },
  },
  { timestamps: true },
);

refundSchema.index({ status: 1, createdAt: -1 });
refundSchema.index({ order: 1, groupId: 1, status: 1 });

export default mongoose.model('Refund', refundSchema);
