import mongoose from 'mongoose';
import User from '../models/User.js';
import Vendor from '../models/Vendor.js';
import Product from '../models/Product.js';
import SKU from '../models/SKU.js';
import Category from '../models/Category.js';
import Order from '../models/Order.js';
import OrderItem from '../models/OrderItem.js';
import Payment from '../models/Payment.js';
import Refund from '../models/Refund.js';
import Dispute from '../models/Dispute.js';
import Review from '../models/Review.js';
import Coupon from '../models/Coupon.js';
import CouponRedemption from '../models/CouponRedemption.js';
import Notification from '../models/Notification.js';
import AuditLog from '../models/AuditLog.js';
import ApiError from '../utils/ApiError.js';
import asyncHandler from '../utils/asyncHandler.js';
import { uniqueSlug } from '../utils/slugify.js';
import { runInTransaction } from '../utils/transaction.js';
import { addOutbox } from '../utils/outbox.js';
import { recordAudit } from '../services/auditService.js';
import { recomputeProductRating } from '../services/productService.js';
import { getPaymentProvider } from '../services/payments/provider.js';
import { getSettings, updateSettings } from '../services/settingsService.js';
import { adminAnalytics } from '../services/analyticsService.js';
import { presentOrder, presentRefund } from '../utils/presenters.js';
import { deriveOrderStatus } from '../utils/orderState.js';
import { queueHealth, listFailedJobs } from '../jobs/queues.js';
import { enqueueOutboxRelay } from '../jobs/queues.js';
import logger from '../config/logger.js';

const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

async function notify(userId, type, title, message, data = {}) {
  if (!userId) return;
  try {
    await Notification.create({ user: userId, type, title, message, data });
  } catch (error) {
    logger.warn({ err: error.message }, 'Failed to create notification');
  }
}

// ---------------------------------------------------------------------------
// Vendor applications & vendors
// ---------------------------------------------------------------------------

export const listVendorApplications = asyncHandler(async (req, res) => {
  const { page, limit, search } = req.valid.query;
  const status = req.valid.query.status || 'pending';
  const filter = { status };
  if (search) filter.businessName = new RegExp(escapeRegex(search), 'i');
  const [vendors, total] = await Promise.all([
    Vendor.find(filter).sort({ createdAt: 1 }).skip((page - 1) * limit).limit(limit).lean(),
    Vendor.countDocuments(filter),
  ]);
  const users = await User.find({ _id: { $in: vendors.map((v) => v.user) } }).select('name email status createdAt').lean();
  const userById = new Map(users.map((u) => [String(u._id), u]));
  res.json({
    success: true,
    data: {
      applications: vendors.map((v) => ({ ...v, id: String(v._id), user: userById.get(String(v.user)) || null })),
      pagination: { total, page, limit, totalPages: Math.ceil(total / limit) || 0 },
    },
  });
});

export const listVendors = asyncHandler(async (req, res) => {
  const { page, limit, status, search } = req.valid.query;
  const filter = {};
  if (status) filter.status = status;
  else filter.status = { $in: ['approved', 'suspended'] };
  if (search) filter.$or = [{ businessName: new RegExp(escapeRegex(search), 'i') }, { email: new RegExp(escapeRegex(search), 'i') }];
  const [vendors, total] = await Promise.all([
    Vendor.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Vendor.countDocuments(filter),
  ]);
  const [users, productCounts] = await Promise.all([
    User.find({ _id: { $in: vendors.map((v) => v.user) } }).select('name email status').lean(),
    Product.aggregate([{ $match: { vendor: { $in: vendors.map((v) => v._id) } } }, { $group: { _id: '$vendor', count: { $sum: 1 }, published: { $sum: { $cond: [{ $eq: ['$status', 'published'] }, 1, 0] } } } }]),
  ]);
  const userById = new Map(users.map((u) => [String(u._id), u]));
  const countByVendor = new Map(productCounts.map((c) => [String(c._id), c]));
  res.json({
    success: true,
    data: {
      vendors: vendors.map((v) => ({
        ...v,
        id: String(v._id),
        user: userById.get(String(v.user)) || null,
        productCount: countByVendor.get(String(v._id))?.count || 0,
        publishedCount: countByVendor.get(String(v._id))?.published || 0,
      })),
      pagination: { total, page, limit, totalPages: Math.ceil(total / limit) || 0 },
    },
  });
});

export const approveVendor = asyncHandler(async (req, res) => {
  const vendor = await Vendor.findById(req.valid.params.id);
  if (!vendor) throw ApiError.notFound('Vendor application not found', 'VENDOR_NOT_FOUND');
  if (vendor.status !== 'pending') throw ApiError.conflict(`Only pending applications can be approved (current: ${vendor.status})`, 'INVALID_VENDOR_STATE');
  const now = new Date();
  await runInTransaction(async (session) => {
    vendor.status = 'approved';
    vendor.approvedAt = now;
    vendor.approvedBy = req.user._id;
    vendor.rejectionReason = '';
    await vendor.save({ session });
    await User.updateOne({ _id: vendor.user }, { $set: { role: 'vendor' } }, { session });
    await recordAudit({ req, action: 'vendor.approved', entityType: 'Vendor', entityId: vendor._id, metadata: { businessName: vendor.businessName }, session });
  });
  await notify(vendor.user, 'vendor_approved', 'Vendor application approved', `${vendor.businessName} is now live on Vendora. Complete your storefront and publish products.`, { vendorId: String(vendor._id) });
  res.json({ success: true, data: { vendor: { ...vendor.toObject(), id: String(vendor._id) } } });
});

export const rejectVendor = asyncHandler(async (req, res) => {
  const vendor = await Vendor.findById(req.valid.params.id);
  if (!vendor) throw ApiError.notFound('Vendor application not found', 'VENDOR_NOT_FOUND');
  if (vendor.status !== 'pending') throw ApiError.conflict('Only pending applications can be rejected', 'INVALID_VENDOR_STATE');
  vendor.status = 'rejected';
  vendor.rejectionReason = req.valid.body.reason;
  await vendor.save();
  await recordAudit({ req, action: 'vendor.rejected', entityType: 'Vendor', entityId: vendor._id, metadata: { reason: req.valid.body.reason } });
  await notify(vendor.user, 'vendor_rejected', 'Vendor application needs changes', `Your application for ${vendor.businessName} was not approved: ${req.valid.body.reason}`, { vendorId: String(vendor._id) });
  res.json({ success: true, data: { vendor: { ...vendor.toObject(), id: String(vendor._id) } } });
});

export const suspendVendor = asyncHandler(async (req, res) => {
  const vendor = await Vendor.findById(req.valid.params.id);
  if (!vendor) throw ApiError.notFound('Vendor not found', 'VENDOR_NOT_FOUND');
  if (vendor.status !== 'approved') throw ApiError.conflict('Only approved vendors can be suspended', 'INVALID_VENDOR_STATE');
  vendor.status = 'suspended';
  vendor.suspensionReason = req.valid.body.reason;
  vendor.suspendedAt = new Date();
  vendor.suspendedBy = req.user._id;
  await vendor.save();
  await recordAudit({ req, action: 'vendor.suspended', entityType: 'Vendor', entityId: vendor._id, metadata: { reason: req.valid.body.reason } });
  await notify(vendor.user, 'vendor_suspended', 'Vendor account suspended', `Your store ${vendor.businessName} has been suspended: ${req.valid.body.reason}`, { vendorId: String(vendor._id) });
  res.json({ success: true, data: { vendor: { ...vendor.toObject(), id: String(vendor._id) } } });
});

export const reinstateVendor = asyncHandler(async (req, res) => {
  const vendor = await Vendor.findById(req.valid.params.id);
  if (!vendor) throw ApiError.notFound('Vendor not found', 'VENDOR_NOT_FOUND');
  if (vendor.status !== 'suspended') throw ApiError.conflict('Only suspended vendors can be reinstated', 'INVALID_VENDOR_STATE');
  vendor.status = 'approved';
  vendor.suspensionReason = '';
  vendor.suspendedAt = null;
  vendor.suspendedBy = null;
  await vendor.save();
  await recordAudit({ req, action: 'vendor.reinstated', entityType: 'Vendor', entityId: vendor._id, metadata: { note: req.valid.body.note } });
  await notify(vendor.user, 'vendor_reinstated', 'Vendor account reinstated', `${vendor.businessName} is active again.`, { vendorId: String(vendor._id) });
  res.json({ success: true, data: { vendor: { ...vendor.toObject(), id: String(vendor._id) } } });
});

// ---------------------------------------------------------------------------
// Customer / user management
// ---------------------------------------------------------------------------

export const listUsers = asyncHandler(async (req, res) => {
  const { page, limit, role, status, search } = req.valid.query;
  const filter = {};
  if (role) filter.role = role;
  if (status) filter.status = status;
  if (search) filter.$or = [{ name: new RegExp(escapeRegex(search), 'i') }, { email: new RegExp(escapeRegex(search), 'i') }];
  const [users, total] = await Promise.all([
    User.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    User.countDocuments(filter),
  ]);
  const vendorByUser = new Map();
  const vendors = await Vendor.find({ user: { $in: users.filter((u) => u.role === 'vendor').map((u) => u._id) } }).select('user businessName slug status').lean();
  for (const v of vendors) vendorByUser.set(String(v.user), { id: String(v._id), businessName: v.businessName, slug: v.slug, status: v.status });
  res.json({
    success: true,
    data: {
      users: users.map((u) => ({
        id: String(u._id),
        name: u.name,
        email: u.email,
        role: u.role,
        status: u.status,
        phone: u.phone,
        createdAt: u.createdAt,
        lastLoginAt: u.lastLoginAt,
        vendor: vendorByUser.get(String(u._id)) || null,
      })),
      pagination: { total, page, limit, totalPages: Math.ceil(total / limit) || 0 },
    },
  });
});

export const updateUserStatus = asyncHandler(async (req, res) => {
  const { status, reason } = req.valid.body;
  const user = await User.findById(req.valid.params.id);
  if (!user) throw ApiError.notFound('User not found', 'USER_NOT_FOUND');
  if (user.role === 'admin') throw ApiError.forbidden('Administrator accounts cannot be suspended from this endpoint', 'ADMIN_PROTECTED');
  if (String(user._id) === String(req.user._id)) throw ApiError.badRequest('You cannot change your own account status', 'SELF_ACTION_FORBIDDEN');
  user.status = status;
  await user.save();
  if (user.role === 'vendor' && status === 'suspended') {
    await Vendor.updateOne({ user: user._id, status: 'approved' }, { $set: { status: 'suspended', suspensionReason: reason || 'Account suspended by administrator', suspendedAt: new Date(), suspendedBy: req.user._id } });
  }
  await recordAudit({ req, action: status === 'suspended' ? 'user.suspended' : 'user.reactivated', entityType: 'User', entityId: user._id, metadata: { reason, role: user.role } });
  res.json({ success: true, data: { user: user.toJSON() } });
});

// ---------------------------------------------------------------------------
// Product moderation
// ---------------------------------------------------------------------------

export const listAdminProducts = asyncHandler(async (req, res) => {
  const { page, limit, moderationStatus, status, search } = req.valid.query;
  const filter = {};
  if (moderationStatus) filter.moderationStatus = moderationStatus;
  if (status) filter.status = status;
  if (search) filter.name = new RegExp(escapeRegex(search), 'i');
  const [docs, total] = await Promise.all([
    Product.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Product.countDocuments(filter),
  ]);
  const [vendors, categories] = await Promise.all([
    Vendor.find({ _id: { $in: docs.map((d) => d.vendor) } }).select('businessName slug status').lean(),
    Category.find({ _id: { $in: docs.map((d) => d.category) } }).select('name slug').lean(),
  ]);
  const vendorById = new Map(vendors.map((v) => [String(v._id), v]));
  const categoryById = new Map(categories.map((c) => [String(c._id), c]));
  res.json({
    success: true,
    data: {
      products: docs.map((p) => ({
        id: String(p._id),
        name: p.name,
        slug: p.slug,
        image: p.images?.[0]?.url || '',
        status: p.status,
        moderationStatus: p.moderationStatus,
        moderationNote: p.moderationNote,
        minPrice: p.minPrice,
        maxPrice: p.maxPrice,
        totalStock: p.totalStock,
        vendor: vendorById.get(String(p.vendor)) ? { id: String(p.vendor), ...vendorById.get(String(p.vendor)) } : null,
        category: categoryById.get(String(p.category)) ? { id: String(p.category), name: categoryById.get(String(p.category)).name } : null,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
      })),
      pagination: { total, page, limit, totalPages: Math.ceil(total / limit) || 0 },
    },
  });
});

export const moderateProduct = asyncHandler(async (req, res) => {
  const { moderationStatus, note } = req.valid.body;
  const product = await Product.findById(req.valid.params.id);
  if (!product) throw ApiError.notFound('Product not found', 'PRODUCT_NOT_FOUND');
  product.moderationStatus = moderationStatus;
  product.moderationNote = note || '';
  product.moderatedBy = req.user._id;
  product.moderatedAt = new Date();
  await product.save();
  const vendor = await Vendor.findById(product.vendor).select('user businessName').lean();
  const messages = {
    approved: 'Your product has been approved and is visible to customers once published.',
    flagged: `Your product was flagged by moderation: ${note || 'please review the listing'}`,
    removed: `Your product was removed from the marketplace: ${note || 'policy violation'}`,
  };
  await notify(vendor?.user, `product_${moderationStatus}`, `Product ${moderationStatus}`, `${product.name}: ${messages[moderationStatus]}`, { productId: String(product._id) });
  await recordAudit({ req, action: `product.${moderationStatus}`, entityType: 'Product', entityId: product._id, metadata: { note } });
  res.json({ success: true, data: { product: { id: String(product._id), status: product.status, moderationStatus: product.moderationStatus, moderationNote: product.moderationNote } } });
});

// ---------------------------------------------------------------------------
// Categories
// ---------------------------------------------------------------------------

export const listAdminCategories = asyncHandler(async (_req, res) => {
  const [categories, counts] = await Promise.all([
    Category.find({}).sort({ sortOrder: 1, name: 1 }).lean(),
    Product.aggregate([{ $group: { _id: '$category', count: { $sum: 1 } } }]),
  ]);
  const countById = new Map(counts.map((c) => [String(c._id), c.count]));
  res.json({ success: true, data: { categories: categories.map((c) => ({ ...c, id: String(c._id), productCount: countById.get(String(c._id)) || 0 })) } });
});

export const createCategory = asyncHandler(async (req, res) => {
  const body = req.valid.body;
  if (await Category.exists({ name: body.name })) throw ApiError.conflict('A category with this name already exists', 'CATEGORY_EXISTS');
  if (body.parent) {
    const parent = await Category.exists({ _id: body.parent });
    if (!parent) throw ApiError.badRequest('Parent category not found', 'INVALID_PARENT');
  }
  const slug = await uniqueSlug(Category, body.name);
  const category = await Category.create({ ...body, slug });
  await recordAudit({ req, action: 'category.created', entityType: 'Category', entityId: category._id, metadata: { name: category.name } });
  res.status(201).json({ success: true, data: { category: { ...category.toObject(), id: String(category._id) } } });
});

export const updateCategory = asyncHandler(async (req, res) => {
  const category = await Category.findById(req.valid.params.id);
  if (!category) throw ApiError.notFound('Category not found', 'CATEGORY_NOT_FOUND');
  const body = req.valid.body;
  if (body.parent && String(body.parent) === String(category._id)) throw ApiError.badRequest('A category cannot be its own parent', 'INVALID_PARENT');
  if (body.parent) {
    const parent = await Category.exists({ _id: body.parent });
    if (!parent) throw ApiError.badRequest('Parent category not found', 'INVALID_PARENT');
  }
  if (body.name && body.name.toLowerCase() !== category.name.toLowerCase()) {
    const clash = await Category.exists({ name: body.name, _id: { $ne: category._id } });
    if (clash) throw ApiError.conflict('A category with this name already exists', 'CATEGORY_EXISTS');
  }
  for (const key of ['name', 'description', 'imageUrl', 'parent', 'isActive', 'sortOrder']) {
    if (body[key] !== undefined) category[key] = body[key];
  }
  await category.save();
  await recordAudit({ req, action: 'category.updated', entityType: 'Category', entityId: category._id, metadata: { fields: Object.keys(body) } });
  res.json({ success: true, data: { category: { ...category.toObject(), id: String(category._id) } } });
});

export const deleteCategory = asyncHandler(async (req, res) => {
  const category = await Category.findById(req.valid.params.id);
  if (!category) throw ApiError.notFound('Category not found', 'CATEGORY_NOT_FOUND');
  const [productCount, childCount] = await Promise.all([Product.countDocuments({ category: category._id }), Category.countDocuments({ parent: category._id })]);
  if (productCount > 0) throw ApiError.conflict(`Cannot delete: ${productCount} product(s) use this category. Deactivate it instead.`, 'CATEGORY_IN_USE');
  if (childCount > 0) throw ApiError.conflict('Cannot delete a category that has child categories', 'CATEGORY_HAS_CHILDREN');
  await category.deleteOne();
  await recordAudit({ req, action: 'category.deleted', entityType: 'Category', entityId: category._id, metadata: { name: category.name } });
  res.json({ success: true, data: { deleted: true } });
});

// ---------------------------------------------------------------------------
// Reviews
// ---------------------------------------------------------------------------

export const listAdminReviews = asyncHandler(async (req, res) => {
  const { page, limit, status } = req.valid.query;
  const filter = status ? { status } : {};
  const [reviews, total] = await Promise.all([
    Review.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Review.countDocuments(filter),
  ]);
  const [products, customers] = await Promise.all([
    Product.find({ _id: { $in: reviews.map((r) => r.product) } }).select('name slug').lean(),
    User.find({ _id: { $in: reviews.map((r) => r.customer) } }).select('name email').lean(),
  ]);
  const productById = new Map(products.map((p) => [String(p._id), p]));
  const customerById = new Map(customers.map((c) => [String(c._id), c]));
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
        createdAt: r.createdAt,
        product: productById.get(String(r.product)) ? { id: String(r.product), ...productById.get(String(r.product)) } : null,
        customer: customerById.get(String(r.customer)) || null,
      })),
      pagination: { total, page, limit, totalPages: Math.ceil(total / limit) || 0 },
    },
  });
});

export const moderateReview = asyncHandler(async (req, res) => {
  const review = await Review.findById(req.valid.params.id);
  if (!review) throw ApiError.notFound('Review not found', 'REVIEW_NOT_FOUND');
  const { status, note } = req.valid.body;
  review.status = status;
  review.adminNote = note || '';
  review.moderatedBy = req.user._id;
  review.moderatedAt = new Date();
  await review.save();
  await recomputeProductRating(review.product);
  await notify(review.customer, `review_${status}`, status === 'approved' ? 'Review published' : 'Review not published', status === 'approved' ? 'Thank you — your review is now live.' : `Your review was not published: ${note || 'it did not meet our guidelines'}`, { reviewId: String(review._id) });
  await recordAudit({ req, action: `review.${status}`, entityType: 'Review', entityId: review._id, metadata: { note } });
  res.json({ success: true, data: { review: { id: String(review._id), status: review.status } } });
});

// ---------------------------------------------------------------------------
// Promotions / coupons
// ---------------------------------------------------------------------------

export const listAdminCoupons = asyncHandler(async (req, res) => {
  const { page, limit, isActive, search } = req.valid.query;
  const filter = {};
  if (isActive !== undefined) filter.isActive = isActive;
  if (search) filter.code = new RegExp(escapeRegex(search.toUpperCase()), 'i');
  const [coupons, total] = await Promise.all([
    Coupon.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Coupon.countDocuments(filter),
  ]);
  res.json({ success: true, data: { coupons: coupons.map((c) => ({ ...c, id: String(c._id) })), pagination: { total, page, limit, totalPages: Math.ceil(total / limit) || 0 } } });
});

function validateCouponShape(data, existing = null) {
  const type = data.type ?? existing?.type;
  const value = data.value ?? existing?.value;
  if (type === 'percent' && value > 90) throw ApiError.badRequest('Percent coupons cannot exceed 90%', 'INVALID_COUPON');
  if (type === 'fixed' && !Number.isInteger(value)) throw ApiError.badRequest('Fixed discount must be a whole number of paise', 'INVALID_COUPON');
  const scope = data.scope ?? existing?.scope ?? 'all';
  const vendorIds = data.vendorIds ?? existing?.vendorIds ?? [];
  const categoryIds = data.categoryIds ?? existing?.categoryIds ?? [];
  if (scope === 'vendor' && vendorIds.length === 0) throw ApiError.badRequest('Vendor-scoped coupons need at least one vendor', 'INVALID_COUPON');
  if (scope === 'category' && categoryIds.length === 0) throw ApiError.badRequest('Category-scoped coupons need at least one category', 'INVALID_COUPON');
  const startsAt = data.startsAt ?? existing?.startsAt ?? new Date();
  const expiresAt = data.expiresAt ?? existing?.expiresAt;
  if (expiresAt && new Date(expiresAt) <= new Date(startsAt)) throw ApiError.badRequest('Coupon expiry must be after its start date', 'INVALID_COUPON');
}

export const createCoupon = asyncHandler(async (req, res) => {
  const body = req.valid.body;
  validateCouponShape(body);
  if (await Coupon.exists({ code: body.code })) throw ApiError.conflict('A coupon with this code already exists', 'COUPON_EXISTS');
  if (body.scope === 'vendor') {
    const count = await Vendor.countDocuments({ _id: { $in: body.vendorIds }, status: 'approved' });
    if (count !== body.vendorIds.length) throw ApiError.badRequest('One or more vendors are invalid', 'INVALID_COUPON');
  }
  if (body.scope === 'category') {
    const count = await Category.countDocuments({ _id: { $in: body.categoryIds } });
    if (count !== body.categoryIds.length) throw ApiError.badRequest('One or more categories are invalid', 'INVALID_COUPON');
  }
  const coupon = await Coupon.create({ ...body, createdBy: req.user._id });
  await recordAudit({ req, action: 'coupon.created', entityType: 'Coupon', entityId: coupon._id, metadata: { code: coupon.code } });
  res.status(201).json({ success: true, data: { coupon: { ...coupon.toObject(), id: String(coupon._id) } } });
});

export const updateCoupon = asyncHandler(async (req, res) => {
  const coupon = await Coupon.findById(req.valid.params.id);
  if (!coupon) throw ApiError.notFound('Coupon not found', 'COUPON_NOT_FOUND');
  const body = req.valid.body;
  validateCouponShape(body, coupon.toObject());
  if (body.code && body.code !== coupon.code) {
    if (await Coupon.exists({ code: body.code, _id: { $ne: coupon._id } })) throw ApiError.conflict('A coupon with this code already exists', 'COUPON_EXISTS');
  }
  if (body.scope === 'vendor') {
    const count = await Vendor.countDocuments({ _id: { $in: body.vendorIds || [] }, status: 'approved' });
    if (count !== (body.vendorIds || []).length) throw ApiError.badRequest('One or more vendors are invalid', 'INVALID_COUPON');
  }
  if (body.scope === 'category') {
    const count = await Category.countDocuments({ _id: { $in: body.categoryIds || [] } });
    if (count !== (body.categoryIds || []).length) throw ApiError.badRequest('One or more categories are invalid', 'INVALID_COUPON');
  }
  for (const key of ['code', 'description', 'type', 'value', 'maxDiscount', 'minOrderAmount', 'scope', 'vendorIds', 'categoryIds', 'usageLimit', 'perUserLimit', 'startsAt', 'expiresAt', 'isActive']) {
    if (body[key] !== undefined) coupon[key] = body[key];
  }
  await coupon.save();
  await recordAudit({ req, action: 'coupon.updated', entityType: 'Coupon', entityId: coupon._id, metadata: { fields: Object.keys(body) } });
  res.json({ success: true, data: { coupon: { ...coupon.toObject(), id: String(coupon._id) } } });
});

export const deleteCoupon = asyncHandler(async (req, res) => {
  const coupon = await Coupon.findById(req.valid.params.id);
  if (!coupon) throw ApiError.notFound('Coupon not found', 'COUPON_NOT_FOUND');
  const redemptions = await CouponRedemption.countDocuments({ coupon: coupon._id });
  if (coupon.usedCount > 0 || redemptions > 0) {
    coupon.isActive = false;
    await coupon.save();
    await recordAudit({ req, action: 'coupon.deactivated', entityType: 'Coupon', entityId: coupon._id });
    return res.json({ success: true, data: { deleted: false, deactivated: true } });
  }
  await coupon.deleteOne();
  await recordAudit({ req, action: 'coupon.deleted', entityType: 'Coupon', entityId: coupon._id, metadata: { code: coupon.code } });
  res.json({ success: true, data: { deleted: true, deactivated: false } });
});

// ---------------------------------------------------------------------------
// Orders
// ---------------------------------------------------------------------------

export const listAdminOrders = asyncHandler(async (req, res) => {
  const { page, limit, status, paymentStatus, search } = req.valid.query;
  const filter = {};
  if (status) filter.status = status;
  if (paymentStatus) filter.paymentStatus = paymentStatus;
  if (search) filter.$or = [{ orderNumber: new RegExp(escapeRegex(search), 'i') }, { 'shippingAddress.fullName': new RegExp(escapeRegex(search), 'i') }];
  const [orders, total] = await Promise.all([
    Order.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Order.countDocuments(filter),
  ]);
  const [customers, payments] = await Promise.all([
    User.find({ _id: { $in: orders.map((o) => o.customer) } }).select('name email').lean(),
    Payment.find({ order: { $in: orders.map((o) => o._id) } }).select('order status amount method providerPaymentId').lean(),
  ]);
  const customerById = new Map(customers.map((c) => [String(c._id), c]));
  const paymentByOrder = new Map(payments.map((p) => [String(p.order), p]));
  res.json({
    success: true,
    data: {
      orders: orders.map((o) => ({
        id: String(o._id),
        orderNumber: o.orderNumber,
        customer: customerById.get(String(o.customer)) || null,
        status: o.status,
        paymentStatus: o.paymentStatus,
        grandTotal: o.grandTotal,
        refundedTotal: o.refundedTotal,
        currency: o.currency,
        groups: o.groups.map((g) => ({ id: String(g._id), vendor: String(g.vendor), vendorName: g.vendorName, status: g.status, total: g.total })),
        payment: paymentByOrder.get(String(o._id)) || null,
        createdAt: o.createdAt,
        paidAt: o.paidAt,
      })),
      pagination: { total, page, limit, totalPages: Math.ceil(total / limit) || 0 },
    },
  });
});

export const getAdminOrder = asyncHandler(async (req, res) => {
  const order = await Order.findById(req.valid.params.id).lean();
  if (!order) throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
  const [items, payment, refunds, disputes, customer] = await Promise.all([
    OrderItem.find({ order: order._id }).lean(),
    Payment.findOne({ order: order._id }).lean(),
    Refund.find({ order: order._id }).sort({ createdAt: -1 }).lean(),
    Dispute.find({ order: order._id }).sort({ createdAt: -1 }).lean(),
    User.findById(order.customer).select('name email phone status').lean(),
  ]);
  res.json({
    success: true,
    data: {
      order: presentOrder({ order, items, role: 'admin', payment }),
      customer: customer ? { id: String(customer._id), ...customer } : null,
      refunds: refunds.map((r) => presentRefund(r, order)),
      disputes: disputes.map((d) => ({ ...d, id: String(d._id), orderId: String(d.order), groupId: String(d.groupId) })),
    },
  });
});

// ---------------------------------------------------------------------------
// Refunds & disputes
// ---------------------------------------------------------------------------

export const listAdminRefunds = asyncHandler(async (req, res) => {
  const { page, limit, status } = req.valid.query;
  const filter = status ? { status } : {};
  const [refunds, total] = await Promise.all([
    Refund.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Refund.countDocuments(filter),
  ]);
  const [orders, customers] = await Promise.all([
    Order.find({ _id: { $in: refunds.map((r) => r.order) } }).lean(),
    User.find({ _id: { $in: refunds.map((r) => r.customer) } }).select('name email').lean(),
  ]);
  const orderById = new Map(orders.map((o) => [String(o._id), o]));
  const customerById = new Map(customers.map((c) => [String(c._id), c]));
  res.json({
    success: true,
    data: {
      refunds: refunds.map((r) => ({
        ...presentRefund(r, orderById.get(String(r.order))),
        customer: customerById.get(String(r.customer)) || null,
      })),
      pagination: { total, page, limit, totalPages: Math.ceil(total / limit) || 0 },
    },
  });
});

function assertRefundStillEligible(refund, order, payment, group) {
  if (!order || !payment || !group) throw ApiError.conflict('Refund references missing order data', 'REFUND_NOT_ELIGIBLE');
  if (refund.isLatePayment) {
    if (payment.status !== 'captured') throw ApiError.conflict('Late payment is not in a refundable state', 'REFUND_NOT_ELIGIBLE');
    if (payment.refundedAmount + refund.amount > payment.amount) throw ApiError.conflict('Refund amount exceeds the captured payment amount', 'REFUND_EXCEEDS_PAID');
    return;
  }
  if (!['paid', 'partially_refunded'].includes(order.paymentStatus)) throw ApiError.conflict('Order is not in a refundable payment state', 'REFUND_NOT_ELIGIBLE');
  if (!['captured', 'partially_refunded'].includes(payment.status)) throw ApiError.conflict('Payment is not in a refundable state', 'REFUND_NOT_ELIGIBLE');
  if (!refund.isLatePayment && !['placed', 'processing', 'shipped', 'delivered'].includes(group.status)) {
    throw ApiError.conflict('Order group is no longer refundable', 'REFUND_NOT_ELIGIBLE');
  }
  if (!refund.isLatePayment && refund.amount > group.total) throw ApiError.conflict('Refund amount exceeds the group total', 'REFUND_EXCEEDS_ELIGIBLE');
  if (payment.refundedAmount + refund.amount > payment.amount) throw ApiError.conflict('Refund amount exceeds the captured payment amount', 'REFUND_EXCEEDS_PAID');
}

/**
 * Approves and processes a refund through Razorpay. The provider HTTP request is
 * made after an atomic claim and before the finalisation transaction — no DB
 * transaction is held across the network call. Every amount check is repeated
 * server-side, so an administrator cannot approve more than was paid.
 */
export const approveRefund = asyncHandler(async (req, res) => {
  const refund = await Refund.findById(req.valid.params.id);
  if (!refund) throw ApiError.notFound('Refund request not found', 'REFUND_NOT_FOUND');
  if (!['requested', 'failed', 'processing'].includes(refund.status)) {
    throw ApiError.conflict(`Refund has already been finalised (${refund.status})`, 'REFUND_ALREADY_FINALISED');
  }
  const [order, payment] = await Promise.all([Order.findById(refund.order), Payment.findById(refund.payment)]);
  const group = order?.groups.id(refund.groupId);
  assertRefundStillEligible(refund, order, payment, group);
  if (!payment.providerPaymentId) throw ApiError.conflict('No captured provider payment is attached to this refund', 'REFUND_NOT_ELIGIBLE');

  const provider = getPaymentProvider();
  if (!provider.isConfigured()) throw new ApiError(503, 'Payments are not configured on this server', { code: 'PAYMENTS_NOT_CONFIGURED' });

  const claimed = await Refund.findOneAndUpdate(
    { _id: refund._id, status: { $in: ['requested', 'failed', 'processing'] } },
    { $set: { status: 'processing', failureReason: '', processedBy: req.user._id } },
    { returnDocument: 'after' },
  );
  if (!claimed) throw ApiError.conflict('Refund is already being processed', 'REFUND_ALREADY_FINALISED');

  // Re-read payment immediately before the provider call to avoid over-refunding across concurrent refunds.
  const latestPayment = await Payment.findById(refund.payment).lean();
  if (!latestPayment || latestPayment.refundedAmount + claimed.amount > latestPayment.amount) {
    await Refund.updateOne({ _id: claimed._id, status: 'processing' }, { $set: { status: 'requested', failureReason: 'Concurrent refund exceeded captured amount' } });
    throw ApiError.conflict('Refund amount exceeds the remaining captured amount', 'REFUND_EXCEEDS_PAID');
  }

  let providerRefund;
  try {
    providerRefund = await provider.refundPayment(latestPayment.providerPaymentId, {
      amount: claimed.amount,
      notes: { orderNumber: order.orderNumber, refundId: String(claimed._id) },
      idempotencyKey: claimed.idempotencyKey,
    });
  } catch (error) {
    await Refund.updateOne({ _id: claimed._id, status: 'processing' }, { $set: { status: 'failed', failureReason: String(error.message).slice(0, 500) } });
    throw error instanceof ApiError ? error : new ApiError(502, 'Refund could not be processed by the payment provider', { code: 'REFUND_PROVIDER_FAILED' });
  }

  const now = new Date();
  let alreadyFinalised = false;
  let outboxPayload = null;
  let vendorUserId = null;
  await runInTransaction(async (session) => {
    // Claim finalisation exactly once (protects against concurrent approve calls).
    const finalised = await Refund.findOneAndUpdate(
      { _id: claimed._id, status: 'processing' },
      { $set: { status: 'processed', providerRefundId: providerRefund.id, processedAt: now, processedBy: req.user._id, adminNote: req.valid.body.note || claimed.adminNote || '', failureReason: '' } },
      { returnDocument: 'after', session },
    );
    if (!finalised) {
      alreadyFinalised = true;
      return;
    }

    const freshPayment = await Payment.findById(claimed.payment).session(session);
    const freshOrder = await Order.findById(claimed.order).session(session);
    if (!freshPayment || !freshOrder) throw new Error('Refund references missing order data');
    if (freshPayment.refundedAmount + finalised.amount > freshPayment.amount) {
      throw ApiError.conflict('Refund amount exceeds the captured payment amount', 'REFUND_EXCEEDS_PAID');
    }
    const newPaymentRefunded = freshPayment.refundedAmount + finalised.amount;
    const newPaymentStatus = newPaymentRefunded >= freshPayment.amount ? 'refunded' : 'partially_refunded';
    const guardedPayment = await Payment.findOneAndUpdate(
      { _id: freshPayment._id, refundedAmount: freshPayment.refundedAmount, status: { $in: ['captured', 'partially_refunded'] } },
      { $inc: { refundedAmount: finalised.amount }, $set: { status: newPaymentStatus } },
      { returnDocument: 'after', session },
    );
    if (!guardedPayment) throw ApiError.conflict('Payment changed concurrently; refund was not finalised', 'REFUND_CONFLICT');

    const newOrderRefunded = freshOrder.refundedTotal + finalised.amount;
    const newOrderPaymentStatus = newOrderRefunded >= freshOrder.grandTotal ? 'refunded' : 'partially_refunded';
    if (!finalised.isLatePayment) {
      await Order.updateOne(
        { _id: freshOrder._id, groups: { $elemMatch: { _id: finalised.groupId, status: { $in: ['placed', 'processing', 'shipped', 'delivered'] } } } },
        { $set: { 'groups.$[g].status': 'refunded', 'groups.$[g].refundedAt': now } },
        { arrayFilters: [{ 'g._id': finalised.groupId }], session },
      );
      const itemsInGroup = await OrderItem.find({ order: freshOrder._id, groupId: finalised.groupId }).session(session);
      for (const item of itemsInGroup) {
        item.status = 'refunded';
        item.refundedAmount = item.lineTotal;
        await item.save({ session });
      }
    }
    const updatedOrder = await Order.findById(freshOrder._id).session(session);
    let derivedStatus = deriveOrderStatus(updatedOrder.groups, { paymentStatus: newOrderPaymentStatus });
    if (finalised.isLatePayment) derivedStatus = 'refunded';
    updatedOrder.refundedTotal = newOrderRefunded;
    updatedOrder.paymentStatus = newOrderPaymentStatus;
    if (derivedStatus !== updatedOrder.status) updatedOrder.status = derivedStatus;
    updatedOrder.statusHistory.push({ status: derivedStatus, at: now, note: `Refund of ₹${(finalised.amount / 100).toFixed(2)} processed` });
    await updatedOrder.save({ session });

    const [customer, vendor] = await Promise.all([
      User.findById(updatedOrder.customer).select('name email').lean().session(session),
      Vendor.findById(finalised.vendor).select('user businessName').lean().session(session),
    ]);
    vendorUserId = vendor?.user ? String(vendor.user) : null;
    outboxPayload = {
      refundId: String(finalised._id),
      orderId: String(updatedOrder._id),
      orderNumber: updatedOrder.orderNumber,
      customerId: String(updatedOrder.customer),
      customerName: customer?.name || updatedOrder.shippingAddress.fullName,
      customerEmail: customer?.email || '',
      vendorUserId,
      vendorName: vendor?.businessName || '',
      amount: finalised.amount,
    };
    await addOutbox(session, { eventType: 'refund.processed', aggregateType: 'Refund', aggregateId: finalised._id, payload: outboxPayload });
    await recordAudit({
      req,
      action: 'refund.processed',
      entityType: 'Refund',
      entityId: finalised._id,
      metadata: { orderId: String(updatedOrder._id), amount: finalised.amount, providerRefundId: providerRefund.id },
      session,
    });
  });

  if (!alreadyFinalised) enqueueOutboxRelay().catch(() => {});
  const finalRefund = await Refund.findById(claimed._id).lean();
  const finalOrder = await Order.findById(claimed.order).lean();
  res.json({
    success: true,
    data: {
      refund: presentRefund(finalRefund, finalOrder),
      alreadyProcessed: alreadyFinalised,
      message: alreadyFinalised ? 'Refund was already processed' : 'Refund processed successfully',
    },
  });
});

export const rejectRefund = asyncHandler(async (req, res) => {
  const refund = await Refund.findOneAndUpdate(
    { _id: req.valid.params.id, status: 'requested' },
    { $set: { status: 'rejected', adminNote: req.valid.body.note || '', processedBy: req.user._id, processedAt: new Date() } },
    { returnDocument: 'after' },
  );
  if (!refund) {
    const exists = await Refund.exists({ _id: req.valid.params.id });
    if (!exists) throw ApiError.notFound('Refund request not found', 'REFUND_NOT_FOUND');
    throw ApiError.conflict('Only requested refunds can be rejected', 'REFUND_ALREADY_FINALISED');
  }
  const [order, customer, vendor] = await Promise.all([
    Order.findById(refund.order).lean(),
    User.findById(refund.customer).select('name email').lean(),
    Vendor.findById(refund.vendor).select('user').lean(),
  ]);
  await addOutbox(null, {
    eventType: 'refund.rejected',
    aggregateType: 'Refund',
    aggregateId: refund._id,
    payload: {
      refundId: String(refund._id),
      orderId: String(refund.order),
      orderNumber: order?.orderNumber || '',
      customerId: String(refund.customer),
      customerName: customer?.name || '',
      customerEmail: customer?.email || '',
      vendorUserId: vendor?.user ? String(vendor.user) : null,
      amount: refund.amount,
      note: refund.adminNote,
    },
  });
  await recordAudit({ req, action: 'refund.rejected', entityType: 'Refund', entityId: refund._id, metadata: { note: refund.adminNote } });
  enqueueOutboxRelay().catch(() => {});
  res.json({ success: true, data: { refund: presentRefund(refund, order) } });
});

export const listAdminDisputes = asyncHandler(async (req, res) => {
  const { page, limit, status } = req.valid.query;
  const filter = status ? { status } : {};
  const [disputes, total] = await Promise.all([
    Dispute.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Dispute.countDocuments(filter),
  ]);
  const [orders, customers, vendors] = await Promise.all([
    Order.find({ _id: { $in: disputes.map((d) => d.order) } }).select('orderNumber').lean(),
    User.find({ _id: { $in: disputes.map((d) => d.customer) } }).select('name email').lean(),
    Vendor.find({ _id: { $in: disputes.map((d) => d.vendor) } }).select('businessName').lean(),
  ]);
  const orderById = new Map(orders.map((o) => [String(o._id), o]));
  const customerById = new Map(customers.map((c) => [String(c._id), c]));
  const vendorById = new Map(vendors.map((v) => [String(v._id), v]));
  res.json({
    success: true,
    data: {
      disputes: disputes.map((d) => ({
        ...d,
        id: String(d._id),
        orderId: String(d.order),
        orderNumber: orderById.get(String(d.order))?.orderNumber || '',
        groupId: String(d.groupId),
        customer: customerById.get(String(d.customer)) || null,
        vendorName: vendorById.get(String(d.vendor))?.businessName || '',
      })),
      pagination: { total, page, limit, totalPages: Math.ceil(total / limit) || 0 },
    },
  });
});

export const updateDispute = asyncHandler(async (req, res) => {
  const { status, resolutionNote } = req.valid.body;
  const update = { status, resolutionNote: resolutionNote || '' };
  if (['resolved', 'rejected'].includes(status)) {
    update.resolvedBy = req.user._id;
    update.resolvedAt = new Date();
  }
  const dispute = await Dispute.findByIdAndUpdate(req.valid.params.id, { $set: update }, { returnDocument: 'after', runValidators: true });
  if (!dispute) throw ApiError.notFound('Dispute not found', 'DISPUTE_NOT_FOUND');
  await recordAudit({ req, action: `dispute.${status}`, entityType: 'Dispute', entityId: dispute._id, metadata: { resolutionNote } });
  await notify(dispute.customer, 'dispute_updated', `Dispute ${status.replace('_', ' ')}`, resolutionNote || `Your dispute is now ${status.replace('_', ' ')}.`, { disputeId: String(dispute._id) });
  res.json({ success: true, data: { dispute: { ...dispute.toObject(), id: String(dispute._id) } } });
});

// ---------------------------------------------------------------------------
// Audit logs, settings, analytics, queue monitoring
// ---------------------------------------------------------------------------

export const listAuditLogs = asyncHandler(async (req, res) => {
  const { page, limit, action, entityType, actor } = req.valid.query;
  const filter = {};
  if (action) filter.action = new RegExp(escapeRegex(action), 'i');
  if (entityType) filter.entityType = entityType;
  if (actor) filter.actor = actor;
  const [logs, total] = await Promise.all([
    AuditLog.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    AuditLog.countDocuments(filter),
  ]);
  const actors = await User.find({ _id: { $in: logs.map((l) => l.actor).filter(Boolean) } }).select('name email role').lean();
  const actorById = new Map(actors.map((a) => [String(a._id), a]));
  res.json({
    success: true,
    data: {
      logs: logs.map((l) => ({ ...l, id: String(l._id), actor: l.actor ? actorById.get(String(l.actor)) || { id: String(l.actor) } : null })),
      pagination: { total, page, limit, totalPages: Math.ceil(total / limit) || 0 },
    },
  });
});

export const getAdminSettings = asyncHandler(async (_req, res) => {
  const settings = await getSettings();
  res.json({ success: true, data: { settings } });
});

export const putAdminSettings = asyncHandler(async (req, res) => {
  const before = await getSettings();
  const settings = await updateSettings(req.valid.body);
  await recordAudit({
    req,
    action: 'settings.updated',
    entityType: 'Setting',
    entityId: settings.id,
    metadata: { changes: req.valid.body, previous: Object.fromEntries(Object.keys(req.valid.body).map((k) => [k, before[k]])) },
  });
  res.json({ success: true, data: { settings } });
});

export const getAdminAnalytics = asyncHandler(async (req, res) => {
  const analytics = await adminAnalytics(req.valid.query.days);
  res.json({ success: true, data: { analytics } });
});

export const getQueueStatus = asyncHandler(async (_req, res) => {
  const [counts, failedJobs] = await Promise.all([queueHealth(), listFailedJobs(20)]);
  res.json({ success: true, data: { counts, failedJobs } });
});
