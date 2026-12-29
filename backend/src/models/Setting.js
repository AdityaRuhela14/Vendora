import mongoose from 'mongoose';

const settingSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, default: 'platform' },
    platformName: { type: String, default: 'Vendora', maxlength: 80 },
    supportEmail: { type: String, default: 'support@vendora.test', maxlength: 120 },
    announcement: { type: String, default: '', maxlength: 300 },
    flatShippingFee: { type: Number, default: 4900, min: 0, validate: Number.isInteger },
    freeShippingThreshold: { type: Number, default: 99900, min: 0, validate: Number.isInteger },
    defaultCommissionRate: { type: Number, default: 10, min: 0, max: 50 },
    defaultTaxRate: { type: Number, default: 18, min: 0, max: 50 },
    reservationMinutes: { type: Number, default: 15, min: 3, max: 120, validate: Number.isInteger },
    returnWindowDays: { type: Number, default: 7, min: 0, max: 60, validate: Number.isInteger },
    currency: { type: String, default: 'INR', enum: ['INR'] },
    maintenanceMode: { type: Boolean, default: false },
  },
  { timestamps: true },
);

export default mongoose.model('Setting', settingSchema);
