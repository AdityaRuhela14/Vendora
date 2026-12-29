import mongoose from 'mongoose';

const couponSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true, uppercase: true, trim: true, maxlength: 32 },
    description: { type: String, default: '', maxlength: 300 },
    type: { type: String, enum: ['percent', 'fixed'], required: true },
    value: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator() {
          if (this.type === 'percent') return this.value <= 90;
          return Number.isInteger(this.value);
        },
        message: 'Percent coupons must be 1–90; fixed coupons must be whole paise',
      },
    },
    maxDiscount: { type: Number, min: 0, default: null },
    minOrderAmount: { type: Number, min: 0, default: 0 },
    scope: { type: String, enum: ['all', 'vendor', 'category'], default: 'all' },
    vendorIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Vendor' }],
    categoryIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Category' }],
    usageLimit: { type: Number, min: 1, default: null },
    perUserLimit: { type: Number, min: 1, default: 1 },
    usedCount: { type: Number, min: 0, default: 0 },
    startsAt: { type: Date, default: Date.now },
    expiresAt: { type: Date, required: true },
    isActive: { type: Boolean, default: true, index: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);

couponSchema.index({ isActive: 1, expiresAt: 1 });

export default mongoose.model('Coupon', couponSchema);
