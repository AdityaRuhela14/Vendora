import mongoose from 'mongoose';

const webhookEventSchema = new mongoose.Schema(
  {
    eventId: { type: String, required: true, unique: true },
    provider: { type: String, default: 'razorpay' },
    type: { type: String, required: true },
    payload: { type: mongoose.Schema.Types.Mixed, required: true },
    signatureValid: { type: Boolean, default: true },
    status: { type: String, enum: ['received', 'processed', 'ignored', 'failed'], default: 'received', index: true },
    attempts: { type: Number, default: 0 },
    error: { type: String, default: '' },
    processedAt: { type: Date },
  },
  { timestamps: true },
);

webhookEventSchema.index({ status: 1, createdAt: -1 });
webhookEventSchema.index({ type: 1, createdAt: -1 });

export default mongoose.model('WebhookEvent', webhookEventSchema);
