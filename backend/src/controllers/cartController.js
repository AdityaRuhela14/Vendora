import Cart from '../models/Cart.js';
import SKU from '../models/SKU.js';
import Product from '../models/Product.js';
import Vendor from '../models/Vendor.js';
import ApiError from '../utils/ApiError.js';
import asyncHandler from '../utils/asyncHandler.js';
import { buildCartView, quoteCart } from '../services/cartService.js';

async function assertSkuPurchasable(skuId, quantity) {
  const sku = await SKU.findById(skuId).lean();
  if (!sku || !sku.isActive) throw ApiError.notFound('Product variant not found or inactive', 'SKU_NOT_FOUND');
  const [product, vendor] = await Promise.all([
    Product.findById(sku.product).select('name status moderationStatus vendor').lean(),
    Vendor.findById(sku.vendor).select('status').lean(),
  ]);
  if (!product || !vendor || product.status !== 'published' || product.moderationStatus !== 'approved' || vendor.status !== 'approved') {
    throw ApiError.conflict('This product is not available for purchase right now', 'PRODUCT_UNAVAILABLE');
  }
  const available = sku.stock - sku.reserved;
  if (available < quantity) {
    throw ApiError.conflict(available <= 0 ? 'This variant is out of stock' : `Only ${available} unit(s) available`, 'INSUFFICIENT_STOCK', { available: Math.max(0, available) });
  }
  return sku;
}

export const getCart = asyncHandler(async (req, res) => {
  const cart = await buildCartView(req.user._id);
  res.json({ success: true, data: { cart } });
});

export const addToCart = asyncHandler(async (req, res) => {
  const { skuId, quantity } = req.valid.body;
  let cart = await Cart.findOne({ user: req.user._id });
  const existing = cart?.items.find((item) => String(item.sku) === String(skuId));
  const newQuantity = (existing?.quantity || 0) + quantity;
  if (newQuantity > 10) throw ApiError.badRequest('Maximum quantity per item is 10', 'MAX_QUANTITY');
  await assertSkuPurchasable(skuId, newQuantity);

  if (!cart) cart = new Cart({ user: req.user._id, items: [] });
  if (existing) existing.quantity = newQuantity;
  else cart.items.push({ sku: skuId, quantity });
  await cart.save();
  const view = await buildCartView(req.user._id);
  res.status(existing ? 200 : 201).json({ success: true, data: { cart: view } });
});

export const updateCartItem = asyncHandler(async (req, res) => {
  const { skuId } = req.valid.params;
  const { quantity } = req.valid.body;
  const cart = await Cart.findOne({ user: req.user._id });
  const item = cart?.items.find((i) => String(i.sku) === String(skuId));
  if (!cart || !item) throw ApiError.notFound('Item is not in your cart', 'CART_ITEM_NOT_FOUND');
  await assertSkuPurchasable(skuId, quantity);
  item.quantity = quantity;
  await cart.save();
  const view = await buildCartView(req.user._id);
  res.json({ success: true, data: { cart: view } });
});

export const removeCartItem = asyncHandler(async (req, res) => {
  const { skuId } = req.valid.params;
  const cart = await Cart.findOneAndUpdate({ user: req.user._id }, { $pull: { items: { sku: skuId } } }, { returnDocument: 'after' });
  if (!cart) throw ApiError.notFound('Cart not found', 'CART_NOT_FOUND');
  const view = await buildCartView(req.user._id);
  res.json({ success: true, data: { cart: view } });
});

export const previewCart = asyncHandler(async (req, res) => {
  const { quote } = await quoteCart(req.user._id, req.valid.body.couponCode);
  res.json({ success: true, data: { quote } });
});

export const clearCart = asyncHandler(async (req, res) => {
  await Cart.findOneAndUpdate({ user: req.user._id }, { $set: { items: [] } }, { upsert: true });
  const view = await buildCartView(req.user._id);
  res.json({ success: true, data: { cart: view } });
});
