import mongoose from 'mongoose';

const vendorSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    businessName: { type: String, required: true, trim: true, minlength: 2, maxlength: 120 },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    description: { type: String, default: '', maxlength: 3000 },
    logoUrl: { type: String, default: '' },
    bannerUrl: { type: String, default: '' },
    email: { type: String, required: true, lowercase: true, trim: true },
    phone: { type: String, required: true, trim: true, maxlength: 20 },
    address: {
      line1: { type: String, required: true, trim: true, maxlength: 200 },
      line2: { type: String, trim: true, maxlength: 200, default: '' },
      city: { type: String, required: true, trim: true, maxlength: 80 },
      state: { type: String, required: true, trim: true, maxlength: 80 },
      postalCode: { type: String, required: true, trim: true, maxlength: 12 },
      country: { type: String, required: true, trim: true, default: 'India', maxlength: 60 },
    },
    gstin: { type: String, trim: true, uppercase: true, default: '', maxlength: 20 },
    categories: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Category' }],
    status: { type: String, enum: ['pending', 'approved', 'rejected', 'suspended'], default: 'pending', index: true },
    rejectionReason: { type: String, default: '', maxlength: 500 },
    suspensionReason: { type: String, default: '', maxlength: 500 },
    commissionRate: { type: Number, min: 0, max: 50, default: 10 },
    approvedAt: { type: Date },
    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    suspendedAt: { type: Date },
    suspendedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

vendorSchema.index({ status: 1, createdAt: -1 });
vendorSchema.index({ businessName: 'text' });

export default mongoose.model('Vendor', vendorSchema);
