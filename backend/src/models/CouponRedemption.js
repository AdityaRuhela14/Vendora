import mongoose from 'mongoose';

const couponRedemptionSchema = new mongoose.Schema(
  {
    coupon: { type: mongoose.Schema.Types.ObjectId, ref: 'Coupon', required: true, index: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true, unique: true },
    discountAmount: { type: Number, required: true, min: 1 },
    status: { type: String, enum: ['reserved', 'redeemed', 'released'], default: 'reserved', index: true },
    redeemedAt: { type: Date },
    releasedAt: { type: Date },
  },
  { timestamps: true },
);

couponRedemptionSchema.index({ coupon: 1, user: 1, status: 1 });

export default mongoose.model('CouponRedemption', couponRedemptionSchema);
