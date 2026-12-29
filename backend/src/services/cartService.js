import Cart from '../models/Cart.js';
import SKU from '../models/SKU.js';
import Product from '../models/Product.js';
import Vendor from '../models/Vendor.js';
import Coupon from '../models/Coupon.js';
import CouponRedemption from '../models/CouponRedemption.js';
import { calculateTotals, evaluateCoupon } from '../utils/pricing.js';
import { getSettings } from './settingsService.js';

/** Builds the cart view-model from live catalogue records, never from client prices. */
export async function buildCartView(userId) {
  const cart = await Cart.findOne({ user: userId }).lean();
  const rawItems = cart?.items || [];
  if (!rawItems.length) return { items: [], summary: { itemCount: 0, distinctCount: 0, subtotal: 0, savings: 0, hasIssues: false } };

  const skus = await SKU.find({ _id: { $in: rawItems.map((i) => i.sku) } }).lean();
  const skuById = new Map(skus.map((s) => [String(s._id), s]));
  const products = await Product.find({ _id: { $in: skus.map((s) => s.product) } }).lean();
  const productById = new Map(products.map((p) => [String(p._id), p]));
  const vendors = await Vendor.find({ _id: { $in: skus.map((s) => s.vendor) } }).select('businessName slug status').lean();
  const vendorById = new Map(vendors.map((v) => [String(v._id), v]));

  const items = rawItems.map((entry) => {
    const sku = skuById.get(String(entry.sku));
    const product = sku ? productById.get(String(sku.product)) : null;
    const vendor = sku ? vendorById.get(String(sku.vendor)) : null;
    const availableQty = sku && sku.isActive ? Math.max(0, sku.stock - sku.reserved) : 0;
    let issue = null;
    if (!sku || !product || !vendor) issue = 'This item is no longer available';
    else if (product.status !== 'published' || product.moderationStatus !== 'approved' || vendor.status !== 'approved') issue = 'This item is currently unavailable';
    else if (availableQty < entry.quantity) issue = availableQty === 0 ? 'Out of stock' : `Only ${availableQty} left in stock`;

    const unitPrice = sku?.price || 0;
    const compareAtPrice = sku?.compareAtPrice || 0;
    return {
      skuId: String(entry.sku),
      quantity: entry.quantity,
      availableQty,
      available: !issue,
      issue,
      unitPrice,
      compareAtPrice,
      lineTotal: unitPrice * entry.quantity,
      lineSavings: compareAtPrice > unitPrice ? (compareAtPrice - unitPrice) * entry.quantity : 0,
      product: product
        ? { id: String(product._id), name: product.name, slug: product.slug, image: product.images?.[0]?.url || '' }
        : { id: '', name: 'Unavailable item', slug: '', image: '' },
      sku: sku ? { id: String(sku._id), title: sku.title, code: sku.code } : { id: String(entry.sku), title: '', code: '' },
      vendor: vendor ? { id: String(vendor._id), name: vendor.businessName, slug: vendor.slug } : { id: '', name: '', slug: '' },
    };
  });

  const summary = items.reduce(
    (acc, item) => {
      acc.itemCount += item.quantity;
      acc.distinctCount += 1;
      acc.subtotal += item.lineTotal;
      acc.savings += item.lineSavings;
      if (!item.available) acc.hasIssues = true;
      return acc;
    },
    { itemCount: 0, distinctCount: 0, subtotal: 0, savings: 0, hasIssues: false },
  );

  return { items, summary };
}

/**
 * Server-side price quote for the cart (same engine as checkout) so the UI never
 * computes totals client-side. Invalid coupons are reported without failing the quote.
 */
export async function quoteCart(userId, couponCode = '') {
  const settings = await getSettings();
  const cart = await Cart.findOne({ user: userId }).lean();
  const rawItems = cart?.items || [];
  if (!rawItems.length) {
    return {
      quote: {
        empty: true,
        items: [],
        groups: [],
        subtotal: 0,
        discountTotal: 0,
        taxTotal: 0,
        shippingTotal: 0,
        grandTotal: 0,
        currency: settings.currency || 'INR',
        coupon: { code: '', valid: false, discount: 0, reason: null },
      },
    };
  }
  const skus = await SKU.find({ _id: { $in: rawItems.map((i) => i.sku) } }).lean();
  const skuById = new Map(skus.map((s) => [String(s._id), s]));
  const products = await Product.find({ _id: { $in: skus.map((s) => s.product) } }).lean();
  const productById = new Map(products.map((p) => [String(p._id), p]));
  const vendors = await Vendor.find({ _id: { $in: skus.map((s) => s.vendor) } }).select('businessName commissionRate status').lean();
  const vendorById = new Map(vendors.map((v) => [String(v._id), v]));

  const lines = [];
  for (const entry of rawItems) {
    const sku = skuById.get(String(entry.sku));
    const product = sku ? productById.get(String(sku.product)) : null;
    const vendor = sku ? vendorById.get(String(sku.vendor)) : null;
    if (!sku || !product || !vendor) continue;
    lines.push({
      skuId: sku._id,
      productId: product._id,
      vendorId: vendor._id,
      categoryId: product.category,
      vendorName: vendor.businessName,
      name: product.name,
      productSlug: product.slug,
      skuCode: sku.code,
      skuTitle: sku.title,
      image: product.images?.[0]?.url || '',
      unitPrice: sku.price,
      quantity: entry.quantity,
      taxRate: settings.defaultTaxRate,
      commissionRate: vendor.commissionRate ?? settings.defaultCommissionRate,
    });
  }

  const normalized = String(couponCode || '').trim().toUpperCase();
  let coupon = null;
  let couponInfo = { code: normalized, valid: false, discount: 0, reason: null };
  if (normalized && lines.length) {
    coupon = await Coupon.findOne({ code: normalized }).lean();
    const evaluation = evaluateCoupon(coupon, lines, new Date());
    couponInfo = { code: normalized, valid: Boolean(coupon && evaluation.valid), discount: evaluation.discount || 0, reason: evaluation.reason || null };
    if (coupon && evaluation.valid) {
      const used = await CouponRedemption.countDocuments({ coupon: coupon._id, user: userId, status: { $in: ['reserved', 'redeemed'] } });
      if (coupon.perUserLimit != null && used >= coupon.perUserLimit) {
        couponInfo = { code: normalized, valid: false, discount: 0, reason: 'You have already used this coupon the maximum number of times' };
      }
    }
    if (!couponInfo.valid) coupon = null;
  }

  const totals = calculateTotals({ items: lines, coupon, settings, now: new Date() });
  const publicItems = totals.items.map((item) => ({
    skuId: String(item.skuId),
    productId: String(item.productId),
    vendorId: String(item.vendorId),
    vendorName: item.vendorName,
    name: item.name,
    productSlug: item.productSlug,
    skuCode: item.skuCode,
    skuTitle: item.skuTitle,
    image: item.image,
    unitPrice: item.unitPrice,
    quantity: item.quantity,
    subtotal: item.subtotal,
    discount: item.discount,
    taxRate: item.taxRate,
    taxAmount: item.taxAmount,
    lineTotal: item.lineTotal,
  }));
  const groups = totals.groups.map((group) => ({
    vendorId: String(group.vendorId),
    vendorName: vendorById.get(String(group.vendorId))?.businessName || '',
    subtotal: group.subtotal,
    discountTotal: group.discountTotal,
    taxTotal: group.taxTotal,
    shippingTotal: group.shippingTotal,
    total: group.total,
  }));

  return {
    quote: {
      empty: false,
      items: publicItems,
      groups,
      subtotal: totals.subtotal,
      discountTotal: totals.discountTotal,
      taxTotal: totals.taxTotal,
      shippingTotal: totals.shippingTotal,
      grandTotal: totals.grandTotal,
      currency: totals.currency,
      coupon: couponInfo,
      freeShippingThreshold: settings.freeShippingThreshold,
      reservationMinutes: settings.reservationMinutes,
    },
  };
}
