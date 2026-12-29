import mongoose from 'mongoose';

const skuSchema = new mongoose.Schema(
  {
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true, index: true },
    vendor: { type: mongoose.Schema.Types.ObjectId, ref: 'Vendor', required: true, index: true },
    code: { type: String, required: true, unique: true, uppercase: true, trim: true, maxlength: 64 },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    attributes: { type: Map, of: String, default: {} },
    price: { type: Number, required: true, min: 100, max: 1000000000, validate: Number.isInteger },
    compareAtPrice: { type: Number, min: 0, default: 0, validate: Number.isInteger },
    stock: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      validate: Number.isInteger,
    },
    reserved: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      validate: Number.isInteger,
    },
    lowStockThreshold: { type: Number, default: 5, min: 0 },
    isActive: { type: Boolean, default: true, index: true },
  },
  { timestamps: true },
);

skuSchema.pre('validate', function checkReserved() {
  if (this.reserved > this.stock) {
    throw new Error('Reserved stock cannot exceed on-hand stock');
  }
});

skuSchema.virtual('available').get(function available() {
  return Math.max(0, this.stock - this.reserved);
});

skuSchema.index({ product: 1, isActive: 1 });
skuSchema.index({ vendor: 1, stock: 1 });

export default mongoose.model('SKU', skuSchema);
