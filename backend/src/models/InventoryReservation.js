import mongoose from 'mongoose';

const inventoryReservationSchema = new mongoose.Schema(
  {
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true, index: true },
    orderItem: { type: mongoose.Schema.Types.ObjectId, ref: 'OrderItem', required: true, unique: true },
    sku: { type: mongoose.Schema.Types.ObjectId, ref: 'SKU', required: true, index: true },
    vendor: { type: mongoose.Schema.Types.ObjectId, ref: 'Vendor', required: true },
    quantity: { type: Number, required: true, min: 1, validate: Number.isInteger },
    status: { type: String, enum: ['held', 'committed', 'released'], default: 'held', index: true },
    expiresAt: { type: Date, required: true },
    committedAt: { type: Date },
    releasedAt: { type: Date },
    releaseReason: { type: String, default: '' },
  },
  { timestamps: true },
);

inventoryReservationSchema.index({ status: 1, expiresAt: 1 });
inventoryReservationSchema.index({ order: 1, status: 1 });

export default mongoose.model('InventoryReservation', inventoryReservationSchema);
