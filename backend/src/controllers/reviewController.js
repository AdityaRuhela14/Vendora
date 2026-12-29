import Review from '../models/Review.js';
import OrderItem from '../models/OrderItem.js';
import Order from '../models/Order.js';
import Product from '../models/Product.js';
import User from '../models/User.js';
import ApiError from '../utils/ApiError.js';
import asyncHandler from '../utils/asyncHandler.js';
import { recordAudit } from '../services/auditService.js';

export const createReview = asyncHandler(async (req, res) => {
  const { orderItemId, rating, title, comment } = req.valid.body;
  const item = await OrderItem.findOne({ _id: orderItemId, customer: req.user._id }).lean();
  if (!item) throw ApiError.notFound('Purchased item not found', 'ORDER_ITEM_NOT_FOUND');
  const order = await Order.findOne({ _id: item.order, customer: req.user._id }).select('paymentStatus status').lean();
  if (!order || !['paid', 'partially_refunded'].includes(order.paymentStatus)) {
    throw ApiError.forbidden('Only paid purchases can be reviewed', 'REVIEW_NOT_ELIGIBLE');
  }
  if (!['placed', 'processing', 'shipped', 'delivered'].includes(item.status)) {
    throw ApiError.forbidden('This item is not eligible for review', 'REVIEW_NOT_ELIGIBLE');
  }
  if (await Review.exists({ orderItem: item._id })) {
    throw ApiError.conflict('You have already reviewed this item', 'REVIEW_EXISTS');
  }
  const review = await Review.create({
    product: item.product,
    customer: req.user._id,
    vendor: item.vendor,
    order: item.order,
    orderItem: item._id,
    rating,
    title,
    comment,
    status: 'pending',
    verifiedPurchase: true,
  });
  await OrderItem.updateOne({ _id: item._id }, { $set: { reviewed: true } });
  await recordAudit({ req, action: 'review.submitted', entityType: 'Review', entityId: review._id, metadata: { productId: String(item.product), rating } });
  res.status(201).json({
    success: true,
    data: {
      review: {
        id: String(review._id),
        product: String(review.product),
        productName: item.productName,
        rating: review.rating,
        title: review.title,
        comment: review.comment,
        status: review.status,
        verifiedPurchase: review.verifiedPurchase,
        createdAt: review.createdAt,
        message: 'Thanks! Your review will appear after moderation.',
      },
    },
  });
});

export const listProductReviews = asyncHandler(async (req, res) => {
  const product = await Product.findOne({ slug: req.valid.params.slug, status: 'published', moderationStatus: 'approved' }).select('_id').lean();
  if (!product) throw ApiError.notFound('Product not found', 'PRODUCT_NOT_FOUND');
  const { page, limit } = req.valid.query;
  const filter = { product: product._id, status: 'approved' };
  const [reviews, total] = await Promise.all([
    Review.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Review.countDocuments(filter),
  ]);
  const customers = await User.find({ _id: { $in: reviews.map((r) => r.customer) } }).select('name').lean();
  const customerById = new Map(customers.map((c) => [String(c._id), c]));
  res.json({
    success: true,
    data: {
      reviews: reviews.map((r) => ({
        id: String(r._id),
        rating: r.rating,
        title: r.title,
        comment: r.comment,
        customerName: customerById.get(String(r.customer))?.name || 'Verified buyer',
        verifiedPurchase: r.verifiedPurchase,
        createdAt: r.createdAt,
      })),
      pagination: { total, page, limit, totalPages: Math.ceil(total / limit) || 0 },
    },
  });
});

export const listMyReviews = asyncHandler(async (req, res) => {
  const reviews = await Review.find({ customer: req.user._id }).sort({ createdAt: -1 }).lean();
  const products = await Product.find({ _id: { $in: reviews.map((r) => r.product) } }).select('name slug images').lean();
  const productById = new Map(products.map((p) => [String(p._id), p]));
  res.json({
    success: true,
    data: {
      reviews: reviews.map((r) => ({
        id: String(r._id),
        rating: r.rating,
        title: r.title,
        comment: r.comment,
        status: r.status,
        adminNote: r.adminNote,
        verifiedPurchase: r.verifiedPurchase,
        createdAt: r.createdAt,
        product: productById.get(String(r.product))
          ? { id: String(r.product), name: productById.get(String(r.product)).name, slug: productById.get(String(r.product)).slug, image: productById.get(String(r.product)).images?.[0]?.url || '' }
          : null,
      })),
    },
  });
});
