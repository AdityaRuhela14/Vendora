import SKU from '../models/SKU.js';
import Product from '../models/Product.js';

/** Recomputes denormalised price/stock fields from active SKUs (avoids N+1 on catalogue reads). */
export async function recomputeProductStats(productId, session = null) {
  let query = SKU.find({ product: productId, isActive: true });
  if (session) query = query.session(session);
  const skus = await query.lean();
  const prices = skus.map((s) => s.price);
  const stats = {
    minPrice: prices.length ? Math.min(...prices) : 0,
    maxPrice: prices.length ? Math.max(...prices) : 0,
    totalStock: skus.reduce((sum, s) => sum + Math.max(0, s.stock - s.reserved), 0),
  };
  await Product.updateOne({ _id: productId }, { $set: stats }, session ? { session } : {});
  return stats;
}

/** Recalculates a product's approved-review rating aggregate. */
export async function recomputeProductRating(productId) {
  const Review = (await import('../models/Review.js')).default;
  const rows = await Review.aggregate([
    { $match: { product: productId, status: 'approved' } },
    { $group: { _id: null, avg: { $avg: '$rating' }, count: { $sum: 1 } } },
  ]);
  const avg = rows[0]?.avg || 0;
  await Product.updateOne({ _id: productId }, { $set: { ratingAverage: Math.round(avg * 10) / 10, ratingCount: rows[0]?.count || 0 } });
}

export function serializeSku(sku) {
  const s = sku.toObject ? sku.toObject({ flattenMaps: true }) : sku;
  const available = Math.max(0, (s.stock || 0) - (s.reserved || 0));
  return {
    id: String(s._id),
    product: String(s.product),
    code: s.code,
    title: s.title,
    attributes: s.attributes || {},
    price: s.price,
    compareAtPrice: s.compareAtPrice || 0,
    stock: s.stock,
    reserved: s.reserved,
    available,
    lowStockThreshold: s.lowStockThreshold ?? 5,
    isLowStock: available <= (s.lowStockThreshold ?? 5),
    isActive: s.isActive,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
  };
}
