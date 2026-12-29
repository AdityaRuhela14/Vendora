import mongoose from 'mongoose';

const productSchema = new mongoose.Schema(
  {
    vendor: { type: mongoose.Schema.Types.ObjectId, ref: 'Vendor', required: true, index: true },
    category: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', required: true, index: true },
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 160 },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    description: { type: String, required: true, maxlength: 5000 },
    brand: { type: String, trim: true, maxlength: 80, default: '' },
    images: [
      {
        url: { type: String, required: true },
        publicId: { type: String, default: '' },
        alt: { type: String, default: '' },
      },
    ],
    tags: [{ type: String, trim: true, lowercase: true, maxlength: 30 }],
    status: { type: String, enum: ['draft', 'published', 'archived'], default: 'draft', index: true },
    moderationStatus: {
      type: String,
      enum: ['pending', 'approved', 'flagged', 'removed'],
      default: 'pending',
      index: true,
    },
    moderationNote: { type: String, default: '', maxlength: 500 },
    moderatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    moderatedAt: { type: Date },
    minPrice: { type: Number, min: 0, default: 0 },
    maxPrice: { type: Number, min: 0, default: 0 },
    totalStock: { type: Number, min: 0, default: 0 },
    soldCount: { type: Number, min: 0, default: 0 },
    ratingAverage: { type: Number, min: 0, max: 5, default: 0 },
    ratingCount: { type: Number, min: 0, default: 0 },
    publishedAt: { type: Date },
  },
  { timestamps: true },
);

productSchema.index(
  { name: 'text', description: 'text', brand: 'text', tags: 'text' },
  { name: 'product_text', weights: { name: 10, brand: 5, tags: 3, description: 1 } },
);
productSchema.index({ status: 1, moderationStatus: 1, category: 1, createdAt: -1 });
productSchema.index({ status: 1, moderationStatus: 1, minPrice: 1 });
productSchema.index({ status: 1, moderationStatus: 1, ratingAverage: -1 });
productSchema.index({ vendor: 1, createdAt: -1 });

export default mongoose.model('Product', productSchema);
