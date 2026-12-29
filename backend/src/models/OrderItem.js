import mongoose from 'mongoose';
import { GROUP_STATUSES } from '../constants/order.js';

const orderItemSchema = new mongoose.Schema(
  {
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true, index: true },
    groupId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    vendor: { type: mongoose.Schema.Types.ObjectId, ref: 'Vendor', required: true },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    sku: { type: mongoose.Schema.Types.ObjectId, ref: 'SKU', required: true },
    // Immutable snapshots captured at checkout.
    productName: { type: String, required: true },
    productSlug: { type: String, required: true },
    skuCode: { type: String, required: true },
    skuTitle: { type: String, required: true },
    image: { type: String, default: '' },
    unitPrice: { type: Number, required: true, min: 0 },
    quantity: { type: Number, required: true, min: 1, max: 10 },
    subtotal: { type: Number, required: true, min: 0 },
    discount: { type: Number, required: true, min: 0, default: 0 },
    taxRate: { type: Number, required: true, min: 0 },
    taxAmount: { type: Number, required: true, min: 0, default: 0 },
    lineTotal: { type: Number, required: true, min: 0 },
    commissionRate: { type: Number, required: true, min: 0 },
    commissionAmount: { type: Number, required: true, min: 0 },
    vendorPayout: { type: Number, required: true, min: 0 },
    status: { type: String, enum: GROUP_STATUSES, default: 'pending_payment', index: true },
    refundedAmount: { type: Number, default: 0, min: 0 },
    reviewed: { type: Boolean, default: false },
  },
  { timestamps: true },
);

orderItemSchema.index({ order: 1, vendor: 1 });
orderItemSchema.index({ vendor: 1, status: 1, createdAt: -1 });
orderItemSchema.index({ product: 1, customer: 1 });

export default mongoose.model('OrderItem', orderItemSchema);
