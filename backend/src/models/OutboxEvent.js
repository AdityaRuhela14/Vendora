import mongoose from 'mongoose';

const outboxEventSchema = new mongoose.Schema(
  {
    eventType: { type: String, required: true, index: true },
    aggregateType: { type: String, required: true },
    aggregateId: { type: String, required: true },
    payload: { type: mongoose.Schema.Types.Mixed, default: {} },
    status: { type: String, enum: ['pending', 'processing', 'published', 'failed'], default: 'pending' },
    attempts: { type: Number, default: 0 },
    availableAt: { type: Date, default: Date.now },
    processedAt: { type: Date },
    error: { type: String, default: '' },
  },
  { timestamps: true },
);

outboxEventSchema.index({ status: 1, availableAt: 1, createdAt: 1 });

export default mongoose.model('OutboxEvent', outboxEventSchema);
