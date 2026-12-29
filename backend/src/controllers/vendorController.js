import crypto from 'node:crypto';
import mongoose from 'mongoose';
import Vendor from '../models/Vendor.js';
import Category from '../models/Category.js';
import Product from '../models/Product.js';
import SKU from '../models/SKU.js';
import Order from '../models/Order.js';
import OrderItem from '../models/OrderItem.js';
import Cart from '../models/Cart.js';
import Review from '../models/Review.js';
import User from '../models/User.js';
import ApiError from '../utils/ApiError.js';
import asyncHandler from '../utils/asyncHandler.js';
import { slugify, uniqueSlug } from '../utils/slugify.js';
import { runInTransaction } from '../utils/transaction.js';
import { addOutbox } from '../utils/outbox.js';
import { recordAudit } from '../services/auditService.js';
import { recomputeProductStats, serializeSku } from '../services/productService.js';
import { assertGroupTransition, deriveOrderStatus } from '../utils/orderState.js';
import { presentOrder } from '../utils/presenters.js';
import { enqueueOutboxRelay } from '../jobs/queues.js';
import { getSettings } from '../services/settingsService.js';
import { vendorAnalytics } from '../services/analyticsService.js';

function generateSkuCode(vendorId) {
  return `VND-${String(vendorId).slice(-4).toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

function vendorApplicationDto(v) {
  return {
    id: String(v._id),
    businessName: v.businessName,
    slug: v.slug,
    description: v.description,
    email: v.email,
    phone: v.phone,
    address: v.address,
    gstin: v.gstin,
    categories: v.categories,
    status: v.status,
    rejectionReason: v.rejectionReason,
    suspensionReason: v.suspensionReason,
    commissionRate: v.commissionRate,
    approvedAt: v.approvedAt,
    createdAt: v.createdAt,
    updatedAt: v.updatedAt,
  };
}

export const applyVendor = asyncHandler(async (req, res) => {
  const body = req.valid.body;
  const existing = await Vendor.findOne({ user: req.user._id });
  if (existing && existing.status !== 'rejected') {
    throw ApiError.conflict(
      existing.status === 'pending' ? 'Your vendor application is already under review' : 'You already have a vendor account',
      'VENDOR_APPLICATION_EXISTS',
    );
  }
  if (body.categories.length) {
    const count = await Category.countDocuments({ _id: { $in: body.categories }, isActive: true });
    if (count !== body.categories.length) throw ApiError.badRequest('One or more selected categories are invalid', 'INVALID_CATEGORY');
  }
  let vendor;
  if (existing) {
    Object.assign(existing, body, { status: 'pending', rejectionReason: '' });
    vendor = await existing.save();
  } else {
    const slug = await uniqueSlug(Vendor, body.businessName);
    vendor = await Vendor.create({ ...body, slug, user: req.user._id, status: 'pending' });
  }
  await recordAudit({ req, action: existing ? 'vendor.reapplied' : 'vendor.applied', entityType: 'Vendor', entityId: vendor._id });
  res.status(existing ? 200 : 201).json({ success: true, data: { application: vendorApplicationDto(vendor) } });
});

export const getMyApplication = asyncHandler(async (req, res) => {
  const vendor = await Vendor.findOne({ user: req.user._id }).lean();
  res.json({ success: true, data: { application: vendor ? vendorApplicationDto(vendor) : null } });
});

export const getVendorProfile = asyncHandler(async (req, res) => {
  const vendor = await Vendor.findById(req.vendor._id).populate('categories', 'name slug').lean();
  res.json({
    success: true,
    data: {
      vendor: {
        ...vendorApplicationDto(vendor),
        logoUrl: vendor.logoUrl,
        bannerUrl: vendor.bannerUrl,
        categories: (vendor.categories || []).map((c) => ({ id: String(c._id), name: c.name, slug: c.slug })),
      },
    },
  });
});

export const updateVendorProfile = asyncHandler(async (req, res) => {
  const body = req.valid.body;
  const vendor = await Vendor.findById(req.vendor._id);
  if (!vendor) throw ApiError.notFound('Vendor not found');
  if (body.categories?.length) {
    const count = await Category.countDocuments({ _id: { $in: body.categories }, isActive: true });
    if (count !== body.categories.length) throw ApiError.badRequest('One or more selected categories are invalid', 'INVALID_CATEGORY');
  }
  const previousBusinessName = vendor.businessName;
  const previousSlugRoot = slugify(previousBusinessName);
  for (const key of ['businessName', 'description', 'phone', 'email', 'logoUrl', 'bannerUrl', 'categories']) {
    if (body[key] !== undefined) vendor[key] = body[key];
  }
  if (body.address) {
    vendor.address = { ...vendor.address.toObject(), ...body.address };
  }
  if (body.businessName && body.businessName !== previousBusinessName && vendor.slug === previousSlugRoot) {
    vendor.slug = await uniqueSlug(Vendor, body.businessName, vendor._id);
  }
  await vendor.save();
  await recordAudit({ req, action: 'vendor.profile_updated', entityType: 'Vendor', entityId: vendor._id });
  res.json({
    success: true,
    data: { vendor: { ...vendorApplicationDto(vendor), logoUrl: vendor.logoUrl || '', bannerUrl: vendor.bannerUrl || '' } },
  });
});

// ---------------------------------------------------------------------------
// Vendor product management (all queries are scoped by req.vendor._id)
// ---------------------------------------------------------------------------

export const listVendorProducts = asyncHandler(async (req, res) => {
  const { page, limit, status, moderationStatus, search } = req.valid.query;
  const filter = { vendor: req.vendor._id };
  if (status) filter.status = status;
  if (moderationStatus) filter.moderationStatus = moderationStatus;
  if (search) filter.name = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  const [docs, total] = await Promise.all([
    Product.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Product.countDocuments(filter),
  ]);
  const productIds = docs.map((d) => d._id);
  const [categories, skuCounts] = await Promise.all([
    Category.find({ _id: { $in: docs.map((d) => d.category) } }).select('name slug').lean(),
    SKU.aggregate([{ $match: { product: { $in: productIds } } }, { $group: { _id: '$product', count: { $sum: 1 } } }]),
  ]);
  const catById = new Map(categories.map((c) => [String(c._id), c]));
  const countByProduct = new Map(skuCounts.map((c) => [String(c._id), c.count]));
  res.json({
    success: true,
    data: {
      products: docs.map((p) => ({
        id: String(p._id),
        name: p.name,
        slug: p.slug,
        image: p.images?.[0]?.url || '',
        category: catById.get(String(p.category)) ? { id: String(p.category), name: catById.get(String(p.category)).name } : null,
        status: p.status,
        moderationStatus: p.moderationStatus,
        moderationNote: p.moderationNote,
        minPrice: p.minPrice,
        maxPrice: p.maxPrice,
        totalStock: p.totalStock,
        skuCount: countByProduct.get(String(p._id)) || 0,
        soldCount: p.soldCount,
        ratingAverage: p.ratingAverage,
        ratingCount: p.ratingCount,
        updatedAt: p.updatedAt,
        createdAt: p.createdAt,
      })),
      pagination: { total, page, limit, totalPages: Math.ceil(total / limit) || 0 },
    },
  });
});

async function loadOwnedProduct(productId, vendorId, session = null) {
  let query = Product.findOne({ _id: productId, vendor: vendorId });
  if (session) query = query.session(session);
  const product = await query;
  if (!product) throw ApiError.notFound('Product not found', 'PRODUCT_NOT_FOUND');
  return product;
}

async function productDetailDto(product) {
  const [skus, category] = await Promise.all([
    SKU.find({ product: product._id }).sort({ createdAt: 1 }).lean(),
    Category.findById(product.category).select('name slug isActive').lean(),
  ]);
  const p = product.toObject ? product.toObject() : product;
  return {
    id: String(p._id),
    name: p.name,
    slug: p.slug,
    description: p.description,
    brand: p.brand,
    tags: p.tags,
    images: p.images,
    category: category ? { id: String(category._id), name: category.name, slug: category.slug } : null,
    status: p.status,
    moderationStatus: p.moderationStatus,
    moderationNote: p.moderationNote,
    minPrice: p.minPrice,
    maxPrice: p.maxPrice,
    totalStock: p.totalStock,
    soldCount: p.soldCount,
    ratingAverage: p.ratingAverage,
    ratingCount: p.ratingCount,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
    skus: skus.map(serializeSku),
  };
}

export const getVendorProduct = asyncHandler(async (req, res) => {
  const product = await loadOwnedProduct(req.valid.params.id, req.vendor._id);
  res.json({ success: true, data: { product: await productDetailDto(product) } });
});

export const createVendorProduct = asyncHandler(async (req, res) => {
  const body = req.valid.body;
  const category = await Category.findOne({ _id: body.category, isActive: true }).select('_id').lean();
  if (!category) throw ApiError.badRequest('Selected category does not exist or is inactive', 'INVALID_CATEGORY');
  const slug = await uniqueSlug(Product, body.name);
  const codes = body.skus.filter((s) => s.code).map((s) => s.code.toUpperCase());
  if (new Set(codes).size !== codes.length) throw ApiError.badRequest('SKU codes must be unique', 'DUPLICATE_SKU_CODE');
  if (codes.length) {
    const existingCode = await SKU.exists({ code: { $in: codes } });
    if (existingCode) throw ApiError.conflict('A SKU with this code already exists', 'DUPLICATE_SKU_CODE');
  }
  if (body.status === 'published' && body.images.length === 0) {
    throw ApiError.badRequest('Add at least one image before publishing', 'IMAGE_REQUIRED');
  }

  const result = await runInTransaction(async (session) => {
    const [product] = await Product.create(
      [
        {
          vendor: req.vendor._id,
          category: body.category,
          name: body.name,
          slug,
          description: body.description,
          brand: body.brand,
          tags: [...new Set(body.tags)],
          images: body.images,
          status: body.status,
          moderationStatus: 'pending',
          publishedAt: body.status === 'published' ? new Date() : null,
        },
      ],
      { session },
    );
    const skuDocs = body.skus.map((s) => ({
      product: product._id,
      vendor: req.vendor._id,
      code: s.code ? s.code.toUpperCase() : generateSkuCode(req.vendor._id),
      title: s.title,
      attributes: s.attributes,
      price: s.price,
      compareAtPrice: s.compareAtPrice,
      stock: s.stock,
      lowStockThreshold: s.lowStockThreshold,
      isActive: s.isActive,
    }));
    const skus = await SKU.insertMany(skuDocs, { session });
    await recomputeProductStats(product._id, session);
    await recordAudit({
      req,
      action: 'product.created',
      entityType: 'Product',
      entityId: product._id,
      metadata: { name: product.name, skuCount: skus.length },
      session,
    });
    return { productId: product._id };
  });

  const product = await loadOwnedProduct(result.productId, req.vendor._id);
  res.status(201).json({ success: true, data: { product: await productDetailDto(product) } });
});

export const updateVendorProduct = asyncHandler(async (req, res) => {
  const body = req.valid.body;
  const product = await loadOwnedProduct(req.valid.params.id, req.vendor._id);
  if (body.category) {
    const category = await Category.findOne({ _id: body.category, isActive: true }).select('_id').lean();
    if (!category) throw ApiError.badRequest('Selected category does not exist or is inactive', 'INVALID_CATEGORY');
  }
  if (body.images && body.images.length === 0 && (body.status || product.status) === 'published') {
    throw ApiError.badRequest('A published product must have at least one image', 'IMAGE_REQUIRED');
  }
  const contentKeys = ['name', 'description', 'images', 'category', 'brand', 'tags'];
  const contentChanged = contentKeys.some((key) => body[key] !== undefined && JSON.stringify(body[key]) !== JSON.stringify(product[key]));
  for (const key of [...contentKeys, 'status']) {
    if (body[key] !== undefined) product[key] = key === 'tags' ? [...new Set(body[key])] : body[key];
  }
  if (contentChanged && ['flagged', 'removed'].includes(product.moderationStatus)) {
    product.moderationStatus = 'pending';
    product.moderationNote = '';
  }
  if (product.status === 'draft' && body.status === 'published' && product.images.length === 0) {
    throw ApiError.badRequest('Add at least one image before publishing', 'IMAGE_REQUIRED');
  }
  if (body.status === 'published' && !product.publishedAt) product.publishedAt = new Date();
  await product.save();
  await recordAudit({ req, action: 'product.updated', entityType: 'Product', entityId: product._id, metadata: { fields: Object.keys(body) } });
  res.json({ success: true, data: { product: await productDetailDto(product) } });
});

export const deleteVendorProduct = asyncHandler(async (req, res) => {
  const product = await loadOwnedProduct(req.valid.params.id, req.vendor._id);
  const hasOrders = await OrderItem.exists({ product: product._id });
  const skus = await SKU.find({ product: product._id }).select('_id').lean();
  const skuIds = skus.map((s) => s._id);
  const held = await SKU.exists({ _id: { $in: skuIds }, reserved: { $gt: 0 } });

  if (hasOrders || held) {
    // Preserve historical order snapshots: archive instead of hard-deleting.
    await Product.updateOne({ _id: product._id }, { $set: { status: 'archived', totalStock: 0 } });
    await SKU.updateMany({ product: product._id }, { $set: { isActive: false } });
  } else {
    await runInTransaction(async (session) => {
      await SKU.deleteMany({ product: product._id }, { session });
      await Review.deleteMany({ product: product._id }, { session });
      await Product.deleteOne({ _id: product._id }, { session });
      await Cart.updateMany({ 'items.sku': { $in: skuIds } }, { $pull: { items: { sku: { $in: skuIds } } } }, { session });
    });
  }
  await Cart.updateMany({ 'items.sku': { $in: skuIds } }, { $pull: { items: { sku: { $in: skuIds } } } });
  await recordAudit({ req, action: hasOrders || held ? 'product.archived' : 'product.deleted', entityType: 'Product', entityId: product._id, metadata: { name: product.name } });
  res.json({ success: true, data: { deleted: !(hasOrders || held), archived: Boolean(hasOrders || held) } });
});

export const addVendorSku = asyncHandler(async (req, res) => {
  const product = await loadOwnedProduct(req.valid.params.id, req.vendor._id);
  const body = req.valid.body;
  const code = body.code ? body.code.toUpperCase() : generateSkuCode(req.vendor._id);
  if (await SKU.exists({ code })) throw ApiError.conflict('A SKU with this code already exists', 'DUPLICATE_SKU_CODE');
  const sku = await SKU.create({
    product: product._id,
    vendor: req.vendor._id,
    code,
    title: body.title,
    attributes: body.attributes,
    price: body.price,
    compareAtPrice: body.compareAtPrice,
    stock: body.stock,
    lowStockThreshold: body.lowStockThreshold,
    isActive: body.isActive,
  });
  await recomputeProductStats(product._id);
  await recordAudit({ req, action: 'sku.created', entityType: 'SKU', entityId: sku._id, metadata: { productId: String(product._id), code } });
  res.status(201).json({ success: true, data: { sku: serializeSku(sku) } });
});

export const updateVendorSku = asyncHandler(async (req, res) => {
  const { id: productId, skuId } = req.valid.params;
  const product = await loadOwnedProduct(productId, req.vendor._id);
  const sku = await SKU.findOne({ _id: skuId, product: product._id, vendor: req.vendor._id });
  if (!sku) throw ApiError.notFound('SKU not found', 'SKU_NOT_FOUND');
  const body = req.valid.body;
  if (body.code && body.code.toUpperCase() !== sku.code) {
    const taken = await SKU.exists({ code: body.code.toUpperCase(), _id: { $ne: sku._id } });
    if (taken) throw ApiError.conflict('A SKU with this code already exists', 'DUPLICATE_SKU_CODE');
    sku.code = body.code.toUpperCase();
  }
  if (body.stock !== undefined && body.stock < sku.reserved) {
    throw ApiError.badRequest(`Stock cannot be less than the ${sku.reserved} unit(s) currently reserved in pending checkouts`, 'STOCK_BELOW_RESERVED');
  }
  if (body.isActive === false && sku.reserved > 0) {
    throw ApiError.conflict('Cannot deactivate a SKU while stock is reserved in pending checkouts', 'SKU_HAS_RESERVATIONS');
  }
  for (const key of ['title', 'attributes', 'price', 'compareAtPrice', 'stock', 'lowStockThreshold', 'isActive']) {
    if (body[key] !== undefined) sku[key] = body[key];
  }
  await sku.save();
  await recomputeProductStats(product._id);
  await recordAudit({ req, action: 'sku.updated', entityType: 'SKU', entityId: sku._id, metadata: { fields: Object.keys(body) } });
  res.json({ success: true, data: { sku: serializeSku(sku) } });
});

export const deleteVendorSku = asyncHandler(async (req, res) => {
  const { id: productId, skuId } = req.valid.params;
  const product = await loadOwnedProduct(productId, req.vendor._id);
  const sku = await SKU.findOne({ _id: skuId, product: product._id, vendor: req.vendor._id });
  if (!sku) throw ApiError.notFound('SKU not found', 'SKU_NOT_FOUND');
  if (sku.reserved > 0) throw ApiError.conflict('Cannot delete a SKU while stock is reserved in pending checkouts', 'SKU_HAS_RESERVATIONS');
  const count = await SKU.countDocuments({ product: product._id });
  if (count <= 1) throw ApiError.badRequest('A product must keep at least one SKU', 'LAST_SKU');
  const hasOrders = await OrderItem.exists({ sku: sku._id });
  if (hasOrders) {
    sku.isActive = false;
    await sku.save();
  } else {
    await sku.deleteOne();
    await Cart.updateMany({ 'items.sku': sku._id }, { $pull: { items: { sku: sku._id } } });
  }
  await recomputeProductStats(product._id);
  await recordAudit({ req, action: hasOrders ? 'sku.deactivated' : 'sku.deleted', entityType: 'SKU', entityId: sku._id });
  res.json({ success: true, data: { deleted: !hasOrders, deactivated: Boolean(hasOrders) } });
});

export const listVendorInventory = asyncHandler(async (req, res) => {
  const { page, limit, lowStock, search } = req.valid.query;
  const skus = await SKU.find({ vendor: req.vendor._id }).sort({ stock: 1, updatedAt: -1 }).lean();
  const products = await Product.find({ _id: { $in: skus.map((s) => s.product) } }).select('name slug images status').lean();
  const productById = new Map(products.map((p) => [String(p._id), p]));
  let rows = skus.map((s) => {
    const product = productById.get(String(s.product));
    const dto = serializeSku(s);
    return {
      ...dto,
      productName: product?.name || 'Unknown product',
      productSlug: product?.slug || '',
      productStatus: product?.status || 'archived',
      image: product?.images?.[0]?.url || '',
    };
  });
  if (lowStock) rows = rows.filter((r) => r.isLowStock && r.isActive);
  if (search) {
    const needle = search.toLowerCase();
    rows = rows.filter((r) => r.productName.toLowerCase().includes(needle) || r.code.toLowerCase().includes(needle) || r.title.toLowerCase().includes(needle));
  }
  const total = rows.length;
  const paged = rows.slice((page - 1) * limit, page * limit);
  res.json({ success: true, data: { inventory: paged, pagination: { total, page, limit, totalPages: Math.ceil(total / limit) || 0 } } });
});

// ---------------------------------------------------------------------------
// Vendor order queue and fulfilment
// ---------------------------------------------------------------------------

export const listVendorOrders = asyncHandler(async (req, res) => {
  const { page, limit, status } = req.valid.query;
  const groupMatch = { vendor: req.vendor._id };
  if (status) groupMatch.status = status;
  const filter = { groups: { $elemMatch: groupMatch } };
  const [orders, total] = await Promise.all([
    Order.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Order.countDocuments(filter),
  ]);
  const orderIds = orders.map((o) => o._id);
  const items = await OrderItem.find({ order: { $in: orderIds }, vendor: req.vendor._id }).lean();
  const [settings, refunds] = await Promise.all([
    getSettings(),
    mongoose.model('Refund').find({ order: { $in: orderIds }, vendor: req.vendor._id, status: { $in: ['requested', 'processing'] } }).lean(),
  ]);
  res.json({
    success: true,
    data: {
      orders: orders.map((o) => ({
        ...presentOrder({ order: o, items, role: 'vendor', vendorId: req.vendor._id }),
        openRefund: refunds.some((r) => String(r.order) === String(o._id)),
      })),
      pagination: { total, page, limit, totalPages: Math.ceil(total / limit) || 0 },
      returnWindowDays: settings.returnWindowDays,
    },
  });
});

export const getVendorOrder = asyncHandler(async (req, res) => {
  const order = await Order.findOne({ _id: req.valid.params.id, 'groups.vendor': req.vendor._id }).lean();
  if (!order) throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
  const items = await OrderItem.find({ order: order._id, vendor: req.vendor._id }).lean();
  const refunds = await mongoose.model('Refund').find({ order: order._id, vendor: req.vendor._id }).sort({ createdAt: -1 }).lean();
  res.json({
    success: true,
    data: {
      order: presentOrder({ order, items, role: 'vendor', vendorId: req.vendor._id }),
      refunds: refunds.map((r) => ({
        id: String(r._id),
        groupId: String(r.groupId),
        amount: r.amount,
        reasonCategory: r.reasonCategory,
        reason: r.reason,
        status: r.status,
        createdAt: r.createdAt,
      })),
    },
  });
});

export const getVendorAnalytics = asyncHandler(async (req, res) => {
  const analytics = await vendorAnalytics(req.vendor._id, req.valid.query.days);
  res.json({ success: true, data: { analytics } });
});

export const updateFulfilment = asyncHandler(async (req, res) => {
  const { orderId, groupId } = req.valid.params;
  const { status, carrier = '', trackingNumber = '', trackingUrl = '', note = '' } = req.valid.body;
  if (status === 'shipped' && (!carrier.trim() || !trackingNumber.trim())) {
    throw ApiError.badRequest('Carrier and tracking number are required when marking a group as shipped', 'TRACKING_REQUIRED');
  }
  if (trackingUrl && !/^https?:\/\//i.test(trackingUrl)) throw ApiError.badRequest('Tracking URL must start with http:// or https://', 'INVALID_TRACKING_URL');

  const now = new Date();
  let result;
  try {
    result = await runInTransaction(async (session) => {
      const order = await Order.findOne({ _id: orderId, 'groups.vendor': req.vendor._id }).session(session);
      if (!order) throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
      const group = order.groups.id(groupId);
      if (!group || String(group.vendor) !== String(req.vendor._id)) throw ApiError.notFound('Order group not found', 'GROUP_NOT_FOUND');
      if (order.status === 'pending_payment' || order.paymentStatus !== 'paid' && order.paymentStatus !== 'partially_refunded') {
        throw ApiError.conflict('Only paid orders can be fulfilled', 'ORDER_NOT_PAID');
      }
      assertGroupTransition(group.status, status);

      const setFields = { 'groups.$[g].status': status };
      if (status === 'processing') setFields['groups.$[g].processingAt'] = now;
      if (status === 'shipped') {
        setFields['groups.$[g].shippedAt'] = now;
        setFields['groups.$[g].carrier'] = carrier.trim();
        setFields['groups.$[g].trackingNumber'] = trackingNumber.trim();
        setFields['groups.$[g].trackingUrl'] = trackingUrl.trim();
      }
      if (status === 'delivered') setFields['groups.$[g].deliveredAt'] = now;

      const updated = await Order.findOneAndUpdate(
        {
          _id: order._id,
          groups: { $elemMatch: { _id: groupId, vendor: req.vendor._id, status: group.status } },
        },
        { $set: setFields },
        { returnDocument: 'after', session, arrayFilters: [{ 'g._id': groupId, 'g.vendor': req.vendor._id, 'g.status': group.status }] },
      );
      if (!updated) throw ApiError.conflict('This fulfilment group was already updated by another request', 'FULFILMENT_CONFLICT');

      await OrderItem.updateMany({ order: order._id, groupId: group._id, vendor: req.vendor._id }, { $set: { status } }, { session });

      const derived = deriveOrderStatus(updated.groups, { paymentStatus: updated.paymentStatus });
      const updateOps = { $push: { statusHistory: { status: derived, at: now, note: `${group.vendorName}: ${group.status} → ${status}${note ? ` — ${note}` : ''}` } } };
      if (derived !== updated.status) updateOps.$set = { status: derived };
      await Order.updateOne({ _id: updated._id }, updateOps, { session });
      updated.status = derived;

      const customer = await User.findById(updated.customer).select('name email').lean().session(session);
      const updatedGroup = updated.groups.id(groupId);
      await addOutbox(session, {
        eventType: 'order.status_updated',
        aggregateType: 'Order',
        aggregateId: updated._id,
        payload: {
          orderId: String(updated._id),
          orderNumber: updated.orderNumber,
          customerId: String(updated.customer),
          customerName: customer?.name || updated.shippingAddress.fullName,
          customerEmail: customer?.email || '',
          message: note || '',
          group: {
            id: String(updatedGroup._id),
            vendorId: String(updatedGroup.vendor),
            vendorName: updatedGroup.vendorName,
            status: updatedGroup.status,
            carrier: updatedGroup.carrier,
            trackingNumber: updatedGroup.trackingNumber,
            trackingUrl: updatedGroup.trackingUrl,
          },
        },
      });
      await recordAudit({
        req,
        action: 'order.fulfilment_updated',
        entityType: 'Order',
        entityId: updated._id,
        metadata: { groupId: String(groupId), from: group.status, to: status, trackingNumber },
        session,
      });
      return { orderId: updated._id, vendorId: req.vendor._id };
    });
  } catch (error) {
    if (error?.code === 11000) throw ApiError.conflict('This fulfilment update was already processed', 'FULFILMENT_CONFLICT');
    throw error;
  }
  enqueueOutboxRelay().catch(() => {});
  const [order, items] = await Promise.all([
    Order.findById(result.orderId).lean(),
    OrderItem.find({ order: result.orderId, vendor: req.vendor._id }).lean(),
  ]);
  res.json({ success: true, data: { order: presentOrder({ order, items, role: 'vendor', vendorId: req.vendor._id }) } });
});
