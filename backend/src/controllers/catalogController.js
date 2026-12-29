import mongoose from 'mongoose';
import Product from '../models/Product.js';
import SKU from '../models/SKU.js';
import Vendor from '../models/Vendor.js';
import Category from '../models/Category.js';
import Review from '../models/Review.js';
import User from '../models/User.js';
import ApiError from '../utils/ApiError.js';
import asyncHandler from '../utils/asyncHandler.js';
import { publicProductCard, publicVendor } from '../utils/presenters.js';
import { getSettings, publicSettings } from '../services/settingsService.js';

const OBJECT_ID = /^[a-fA-F0-9]{24}$/;

async function resolveApprovedVendorIds() {
  const ids = await Vendor.find({ status: 'approved' }).distinct('_id');
  return ids;
}

export async function queryPublicProducts(query) {
  const { page, limit, search, category, vendor, minPrice, maxPrice, minRating, inStock, sort } = query;
  const approvedVendorIds = await resolveApprovedVendorIds();
  let vendorIds = approvedVendorIds;

  const filter = { status: 'published', moderationStatus: 'approved', vendor: { $in: vendorIds } };

  if (vendor) {
    const vendorDoc = OBJECT_ID.test(vendor)
      ? await Vendor.findOne({ _id: vendor, status: 'approved' }).select('_id').lean()
      : await Vendor.findOne({ slug: vendor.toLowerCase(), status: 'approved' }).select('_id').lean();
    if (!vendorDoc) return { products: [], total: 0, page, limit, totalPages: 0 };
    filter.vendor = vendorDoc._id;
  }

  if (category) {
    const categoryDoc = OBJECT_ID.test(category)
      ? await Category.findOne({ _id: category, isActive: true }).select('_id').lean()
      : await Category.findOne({ slug: category.toLowerCase(), isActive: true }).select('_id').lean();
    if (!categoryDoc) return { products: [], total: 0, page, limit, totalPages: 0 };
    filter.category = categoryDoc._id;
  }

  if (minPrice !== undefined || maxPrice !== undefined) {
    filter.minPrice = {};
    // Query prices are in rupees; stored values are paise.
    if (minPrice !== undefined) filter.minPrice.$gte = minPrice * 100;
    if (maxPrice !== undefined) filter.minPrice.$lte = maxPrice * 100;
    if (minPrice !== undefined && maxPrice !== undefined && minPrice > maxPrice) {
      throw ApiError.badRequest('minPrice cannot be greater than maxPrice', 'INVALID_PRICE_RANGE');
    }
  }
  if (minRating !== undefined) filter.ratingAverage = { $gte: minRating };
  if (inStock) filter.totalStock = { $gt: 0 };
  if (search) filter.$text = { $search: search };

  const sortMap = {
    newest: { createdAt: -1 },
    price_asc: { minPrice: 1, _id: 1 },
    price_desc: { minPrice: -1, _id: 1 },
    rating: { ratingAverage: -1, ratingCount: -1 },
    popular: { soldCount: -1, ratingAverage: -1 },
  };
  let sortSpec = sortMap[sort] || sortMap.newest;
  let projection = null;
  if (sort === 'relevance') {
    if (search) {
      sortSpec = { score: { $meta: 'textScore' }, soldCount: -1 };
      projection = { score: { $meta: 'textScore' } };
    } else {
      sortSpec = sortMap.newest;
    }
  }

  let findQuery = Product.find(filter).sort(sortSpec).skip((page - 1) * limit).limit(limit).lean();
  if (projection) findQuery = findQuery.select(projection);
  const [docs, total] = await Promise.all([findQuery, Product.countDocuments(filter)]);

  const vendorIdList = [...new Set(docs.map((p) => String(p.vendor)))];
  const categoryIdList = [...new Set(docs.map((p) => String(p.category)))];
  const [vendors, categories] = await Promise.all([
    Vendor.find({ _id: { $in: vendorIdList } }).select('businessName slug').lean(),
    Category.find({ _id: { $in: categoryIdList } }).select('name slug').lean(),
  ]);
  const vendorById = new Map(vendors.map((v) => [String(v._id), v]));
  const categoryById = new Map(categories.map((c) => [String(c._id), c]));

  const products = docs.map((p) => ({
    ...publicProductCard(p, { vendor: vendorById.get(String(p.vendor)), category: categoryById.get(String(p.category)) }),
    compareAtPrice: p.compareAtPrice || 0,
  }));

  return { products, total, page, limit, totalPages: Math.ceil(total / limit) || 0 };
}

export const listProducts = asyncHandler(async (req, res) => {
  const result = await queryPublicProducts(req.valid.query);
  res.json({ success: true, data: result });
});

export const listCategories = asyncHandler(async (_req, res) => {
  const [categories, vendorIds] = await Promise.all([
    Category.find({ isActive: true }).sort({ sortOrder: 1, name: 1 }).lean(),
    resolveApprovedVendorIds(),
  ]);
  const counts = await Product.aggregate([
    { $match: { status: 'published', moderationStatus: 'approved', vendor: { $in: vendorIds } } },
    { $group: { _id: '$category', productCount: { $sum: 1 } } },
  ]);
  const countById = new Map(counts.map((c) => [String(c._id), c.productCount]));
  res.json({
    success: true,
    data: {
      categories: categories.map((c) => ({
        id: String(c._id),
        name: c.name,
        slug: c.slug,
        description: c.description,
        imageUrl: c.imageUrl,
        sortOrder: c.sortOrder,
        productCount: countById.get(String(c._id)) || 0,
      })),
    },
  });
});

export const getCategoryBySlug = asyncHandler(async (req, res) => {
  const category = await Category.findOne({ slug: req.valid.params.slug, isActive: true }).lean();
  if (!category) throw ApiError.notFound('Category not found', 'CATEGORY_NOT_FOUND');
  res.json({
    success: true,
    data: {
      category: {
        id: String(category._id),
        name: category.name,
        slug: category.slug,
        description: category.description,
        imageUrl: category.imageUrl,
      },
    },
  });
});

export const getProductBySlug = asyncHandler(async (req, res) => {
  const product = await Product.findOne({ slug: req.valid.params.slug, status: 'published', moderationStatus: 'approved' }).lean();
  if (!product) throw ApiError.notFound('Product not found', 'PRODUCT_NOT_FOUND');
  const vendor = await Vendor.findOne({ _id: product.vendor, status: 'approved' }).select('businessName slug description logoUrl bannerUrl status createdAt').lean();
  if (!vendor) throw ApiError.notFound('Product not found', 'PRODUCT_NOT_FOUND');
  const category = await Category.findOne({ _id: product.category, isActive: true }).select('name slug').lean();
  if (!category) throw ApiError.notFound('Product not found', 'PRODUCT_NOT_FOUND');

  const [skus, reviews, ratingAgg, relatedDocs] = await Promise.all([
    SKU.find({ product: product._id, isActive: true }).sort({ price: 1 }).lean(),
    Review.find({ product: product._id, status: 'approved' }).sort({ createdAt: -1 }).limit(20).lean(),
    Review.aggregate([
      { $match: { product: product._id, status: 'approved' } },
      { $group: { _id: '$rating', count: { $sum: 1 } } },
    ]),
    Product.find({
      _id: { $ne: product._id },
      category: product.category,
      status: 'published',
      moderationStatus: 'approved',
      vendor: { $ne: product.vendor },
    })
      .sort({ ratingAverage: -1, soldCount: -1 })
      .limit(4)
      .lean(),
  ]);

  const customerIds = [...new Set(reviews.map((r) => String(r.customer)))];
  const customers = await User.find({ _id: { $in: customerIds } }).select('name').lean();
  const customerById = new Map(customers.map((c) => [String(c._id), c]));

  const relatedVendorIds = [...new Set(relatedDocs.map((p) => String(p.vendor)))];
  const [relatedVendors, relatedApproved] = await Promise.all([
    Vendor.find({ _id: { $in: relatedVendorIds } }).select('businessName slug').lean(),
    Vendor.find({ _id: { $in: relatedVendorIds }, status: 'approved' }).select('_id').lean(),
  ]);
  const approvedSet = new Set(relatedApproved.map((v) => String(v._id)));
  const relatedVendorById = new Map(relatedVendors.map((v) => [String(v._id), v]));

  const ratingBreakdown = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
  for (const row of ratingAgg) ratingBreakdown[row._id] = row.count;

  res.json({
    success: true,
    data: {
      product: {
        id: String(product._id),
        name: product.name,
        slug: product.slug,
        description: product.description,
        brand: product.brand,
        tags: product.tags,
        images: product.images,
        status: product.status,
        minPrice: product.minPrice,
        maxPrice: product.maxPrice,
        ratingAverage: product.ratingAverage,
        ratingCount: product.ratingCount,
        soldCount: product.soldCount,
        vendor: publicVendor(vendor),
        category: { id: String(category._id), name: category.name, slug: category.slug },
        skus: skus.map((s) => ({
          id: String(s._id),
          code: s.code,
          title: s.title,
          attributes: s.attributes || {},
          price: s.price,
          compareAtPrice: s.compareAtPrice,
          stock: s.stock,
          available: Math.max(0, s.stock - s.reserved),
          inStock: s.stock - s.reserved > 0,
          isActive: s.isActive,
        })),
        reviews: reviews.map((r) => ({
          id: String(r._id),
          rating: r.rating,
          title: r.title,
          comment: r.comment,
          customerName: customerById.get(String(r.customer))?.name || 'Verified buyer',
          verifiedPurchase: r.verifiedPurchase,
          createdAt: r.createdAt,
        })),
        ratingBreakdown,
        createdAt: product.createdAt,
      },
      related: relatedDocs
        .filter((p) => approvedSet.has(String(p.vendor)))
        .map((p) => publicProductCard(p, { vendor: relatedVendorById.get(String(p.vendor)) })),
    },
  });
});

export const listPublicVendors = asyncHandler(async (req, res) => {
  const { page, limit, search, category, minRating, sort } = req.valid.query;
  const filter = { status: 'approved' };
  if (search) filter.$text = { $search: search };
  const sortSpec = sort === 'newest' ? { createdAt: -1 } : sort === 'name' ? { businessName: 1 } : { createdAt: -1 };
  let vendors = await Vendor.find(filter).sort(sortSpec).lean();

  const vendorIds = vendors.map((v) => v._id);
  const productMatch = { vendor: { $in: vendorIds }, status: 'published', moderationStatus: 'approved' };
  if (category) {
    const categoryDoc = OBJECT_ID.test(category)
      ? await Category.findOne({ _id: category, isActive: true }).select('_id').lean()
      : await Category.findOne({ slug: category.toLowerCase(), isActive: true }).select('_id').lean();
    if (!categoryDoc) {
      return res.json({ success: true, data: { vendors: [], total: 0, page, limit, totalPages: 0 } });
    }
    productMatch.category = categoryDoc._id;
  }
  const stats = await Product.aggregate([
    { $match: productMatch },
    {
      $group: {
        _id: '$vendor',
        productCount: { $sum: 1 },
        ratingAverage: { $avg: '$ratingAverage' },
        ratingCount: { $sum: '$ratingCount' },
        soldCount: { $sum: '$soldCount' },
        minPrice: { $min: '$minPrice' },
      },
    },
  ]);
  const statByVendor = new Map(stats.map((s) => [String(s._id), s]));
  const mapped = vendors
    .filter((v) => statByVendor.has(String(v._id)))
    .map((v) => {
      const s = statByVendor.get(String(v._id));
      return {
        ...publicVendor(v),
        productCount: s.productCount,
        ratingAverage: Math.round((s.ratingAverage || 0) * 10) / 10,
        ratingCount: s.ratingCount,
        soldCount: s.soldCount,
        startingPrice: s.minPrice,
      };
    })
    .filter((v) => !minRating || v.ratingAverage >= minRating);

  if (sort === 'rating') mapped.sort((a, b) => b.ratingAverage - a.ratingAverage || b.soldCount - a.soldCount);
  if (sort === 'name') mapped.sort((a, b) => a.businessName.localeCompare(b.businessName));
  if (sort === 'newest') mapped.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  const total = mapped.length;
  const paged = mapped.slice((page - 1) * limit, page * limit);
  res.json({ success: true, data: { vendors: paged, total, page, limit, totalPages: Math.ceil(total / limit) || 0 } });
});

export const getPublicVendor = asyncHandler(async (req, res) => {
  const vendor = await Vendor.findOne({ slug: req.valid.params.slug, status: 'approved' }).lean();
  if (!vendor) throw ApiError.notFound('Store not found', 'VENDOR_NOT_FOUND');
  const products = await queryPublicProducts({
    page: req.valid.query.page,
    limit: req.valid.query.limit,
    vendor: vendor.slug,
    sort: req.valid.query.sort,
    inStock: req.valid.query.inStock,
  });
  const stats = await Product.aggregate([
    { $match: { vendor: vendor._id, status: 'published', moderationStatus: 'approved' } },
    { $group: { _id: null, productCount: { $sum: 1 }, ratingAverage: { $avg: '$ratingAverage' }, ratingCount: { $sum: '$ratingCount' }, soldCount: { $sum: '$soldCount' } } },
  ]);
  const s = stats[0] || { productCount: 0, ratingAverage: 0, ratingCount: 0, soldCount: 0 };
  res.json({
    success: true,
    data: {
      vendor: {
        ...publicVendor(vendor),
        productCount: s.productCount,
        ratingAverage: Math.round((s.ratingAverage || 0) * 10) / 10,
        ratingCount: s.ratingCount,
        soldCount: s.soldCount,
      },
      products: products.products,
      pagination: { total: products.total, page: products.page, limit: products.limit, totalPages: products.totalPages },
    },
  });
});

export const getPublicSettings = asyncHandler(async (_req, res) => {
  const settings = await getSettings();
  res.json({ success: true, data: { settings: publicSettings(settings) } });
});

export const suggestProducts = asyncHandler(async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 60);
  if (!q) return res.json({ success: true, data: { suggestions: [] } });
  const approvedVendorIds = await resolveApprovedVendorIds();
  const regex = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  const docs = await Product.find({
    status: 'published',
    moderationStatus: 'approved',
    vendor: { $in: approvedVendorIds },
    $or: [{ name: regex }, { brand: regex }, { tags: regex }],
  })
    .select('name slug images minPrice brand')
    .sort({ soldCount: -1 })
    .limit(6)
    .lean();
  res.json({
    success: true,
    data: {
      suggestions: docs.map((p) => ({ id: String(p._id), name: p.name, slug: p.slug, image: p.images?.[0]?.url || '', minPrice: p.minPrice, brand: p.brand })),
    },
  });
});
