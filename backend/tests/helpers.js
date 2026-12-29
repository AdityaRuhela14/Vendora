import crypto from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { signAccessToken } from '../src/utils/tokens.js';
import { mockProvider } from '../src/services/payments/mockProvider.js';
import { hmacSha256Hex } from '../src/utils/payment.js';
import { slugify } from '../src/utils/slugify.js';
import { recomputeProductStats } from '../src/services/productService.js';
import User from '../src/models/User.js';
import Address from '../src/models/Address.js';
import Vendor from '../src/models/Vendor.js';
import Category from '../src/models/Category.js';
import Product from '../src/models/Product.js';
import SKU from '../src/models/SKU.js';
import Order from '../src/models/Order.js';
import Coupon from '../src/models/Coupon.js';

export const app = createApp();
export const API = '/api/v1';
export const WEBHOOK_SECRET = process.env.RAZORPAY_WEBHOOK_SECRET;
export const PAYMENT_SECRET = process.env.RAZORPAY_KEY_SECRET;

let seq = 0;
export function nextId(prefix = 't') {
  seq += 1;
  return `${prefix}${seq}${crypto.randomBytes(3).toString('hex')}`;
}

export async function clearDatabase() {
  const { collections } = mongoose.connection;
  await Promise.all(Object.values(collections).map((collection) => collection.deleteMany({})));
}

export function resetPaymentDouble() {
  mockProvider.reset();
}

// ---------------------------------------------------------------------------
// Domain factories
// ---------------------------------------------------------------------------

export async function createUser({ name = 'Test User', email, password = 'Password@123', role = 'customer', status = 'active' } = {}) {
  seq += 1;
  return User.create({
    name,
    email: email || `user${seq}.${crypto.randomBytes(3).toString('hex')}@test.vendora`,
    passwordHash: password,
    role,
    status,
  });
}

export async function promote(user, role) {
  await User.updateOne({ _id: user._id }, { $set: { role } });
  return User.findById(user._id);
}

export async function createAdmin() {
  return createUser({ name: 'Admin Tester', role: 'admin' });
}

export async function createCategory({ name, description = 'Test category', sortOrder = 0 } = {}) {
  seq += 1;
  const finalName = name || `Category ${seq}`;
  return Category.create({
    name: finalName,
    slug: `${slugify(finalName)}-${seq}`,
    description,
    imageUrl: 'https://example.test/category.jpg',
    sortOrder,
  });
}

export async function createVendor({ businessName, status = 'approved', commissionRate = 10, user = null, categories = [] } = {}) {
  seq += 1;
  const finalName = businessName || `Test Store ${seq}`;
  const vendorUser = user || (await createUser({ name: `${finalName} Owner`, role: status === 'approved' ? 'vendor' : 'customer' }));
  const vendor = await Vendor.create({
    user: vendorUser._id,
    businessName: finalName,
    slug: `${slugify(finalName)}-${seq}`,
    description: 'A test storefront used by the Vendora automated test suite.',
    email: vendorUser.email,
    phone: '+91 98765 00000',
    address: { line1: '1 Test Street', line2: '', city: 'Bengaluru', state: 'Karnataka', postalCode: '560001', country: 'India' },
    gstin: '',
    categories,
    status,
    commissionRate,
    approvedAt: status === 'approved' ? new Date() : null,
  });
  return { vendorUser, vendor };
}

export async function createProduct({
  vendor,
  category,
  name,
  price = 100000,
  compareAtPrice = 0,
  stock = 10,
  reserved = 0,
  status = 'published',
  moderationStatus = 'approved',
  skus = null,
  tags = ['test'],
} = {}) {
  seq += 1;
  const finalName = name || `Test Product ${seq}`;
  const product = await Product.create({
    vendor: vendor._id,
    category: category._id,
    name: finalName,
    slug: `${slugify(finalName)}-${seq}`,
    description: 'A carefully described test product used to exercise the Vendora marketplace flows end to end.',
    brand: 'Test Brand',
    tags,
    images: [{ url: 'https://example.test/product.jpg', publicId: '', alt: finalName }],
    status,
    moderationStatus,
    publishedAt: status === 'published' ? new Date() : null,
  });
  const skuInputs = skus || [{ title: 'Default', price, compareAtPrice, stock, reserved }];
  const skuDocs = await SKU.insertMany(
    skuInputs.map((s, index) => ({
      product: product._id,
      vendor: vendor._id,
      code: (s.code || `TST-${seq}-${index}-${crypto.randomBytes(2).toString('hex')}`).toUpperCase(),
      title: s.title || 'Default',
      attributes: s.attributes || {},
      price: s.price ?? price,
      compareAtPrice: s.compareAtPrice ?? compareAtPrice,
      stock: s.stock ?? stock,
      reserved: s.reserved ?? reserved,
      lowStockThreshold: s.lowStockThreshold ?? 5,
      isActive: s.isActive ?? true,
    })),
  );
  await recomputeProductStats(product._id);
  return { product: await Product.findById(product._id), skus: skuDocs };
}

export async function createAddress(user) {
  return Address.create({
    user: user._id,
    label: 'Home',
    fullName: user.name,
    phone: '+91 98765 43210',
    line1: '42 Test Residency',
    line2: 'Near Central Park',
    city: 'Bengaluru',
    state: 'Karnataka',
    postalCode: '560001',
    country: 'India',
    isDefault: true,
  });
}

export async function createCoupon(overrides = {}) {
  seq += 1;
  return Coupon.create({
    code: `TEST${seq}${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
    description: 'Test coupon',
    type: 'percent',
    value: 10,
    maxDiscount: null,
    minOrderAmount: 0,
    scope: 'all',
    perUserLimit: 5,
    usageLimit: null,
    startsAt: new Date(Date.now() - 60_000),
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    isActive: true,
    ...overrides,
  });
}

// ---------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------

export function bearer(user) {
  return `Bearer ${signAccessToken(user)}`;
}

export function asUser(req, user) {
  return req.set('Authorization', bearer(user));
}

export function get(path, user = null) {
  const req = request(app).get(`${API}${path}`);
  return user ? asUser(req, user) : req;
}

export function post(path, body, user = null) {
  const req = request(app).post(`${API}${path}`);
  return (user ? asUser(req, user) : req).send(body);
}

export function patch(path, body, user = null) {
  const req = request(app).patch(`${API}${path}`);
  return (user ? asUser(req, user) : req).send(body);
}

export function put(path, body, user = null) {
  const req = request(app).put(`${API}${path}`);
  return (user ? asUser(req, user) : req).send(body);
}

export function del(path, user = null) {
  const req = request(app).delete(`${API}${path}`);
  return user ? asUser(req, user) : req;
}

export function addCartItem(user, skuId, quantity = 1) {
  return post('/cart/items', { skuId: String(skuId), quantity }, user);
}

export function postCheckout(user, addressId, { idempotencyKey, couponCode = '' } = {}) {
  return post('/checkout', { addressId: String(addressId), couponCode }, user).set('Idempotency-Key', idempotencyKey || crypto.randomUUID());
}

/** Adds one item to the cart and checks out. Returns the 201 response data. */
export async function createPendingOrder({ user, address, sku, quantity = 1, couponCode = '', idempotencyKey } = {}) {
  const added = await addCartItem(user, sku._id, quantity);
  if (added.status !== 201 && added.status !== 200) {
    throw new Error(`Could not add to cart: ${added.status} ${JSON.stringify(added.body)}`);
  }
  const res = await postCheckout(user, address._id, { idempotencyKey, couponCode });
  if (res.status !== 201) throw new Error(`Checkout failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data;
}

export async function simulatePayment(user, providerOrderId, outcome = 'captured') {
  const res = await post('/payments/test-simulate', { providerOrderId, outcome }, user);
  if (res.status !== 200) throw new Error(`Simulation failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data;
}

export function verifyPayment(user, simulated) {
  return post(
    '/payments/verify',
    {
      razorpay_order_id: simulated.razorpay_order_id,
      razorpay_payment_id: simulated.razorpay_payment_id,
      razorpay_signature: simulated.razorpay_signature,
    },
    user,
  );
}

/** Full happy path: pending order → simulated captured payment → server verification. */
export async function createPaidOrder({ user, address, sku, quantity = 1, couponCode = '', idempotencyKey } = {}) {
  const pending = await createPendingOrder({ user, address, sku, quantity, couponCode, idempotencyKey });
  const simulated = await simulatePayment(user, pending.checkout.providerOrderId, 'captured');
  const verifyRes = await verifyPayment(user, simulated);
  if (verifyRes.status !== 200) throw new Error(`Verification failed: ${verifyRes.status} ${JSON.stringify(verifyRes.body)}`);
  return { pending, simulated, verifyRes, orderId: pending.order.id, groupIds: pending.order.groups.map((g) => g.id) };
}

export function postWebhook(bodyObject, { eventId, signature, secret = WEBHOOK_SECRET, rawBody, signedBody } = {}) {
  const raw = rawBody ?? JSON.stringify(bodyObject);
  // `signedBody` lets a test sign different bytes than the ones actually sent.
  const sig = signature ?? hmacSha256Hex(signedBody ?? raw, secret);
  return request(app)
    .post(`${API}/webhooks/razorpay`)
    .set('Content-Type', 'application/json')
    .set('X-Razorpay-Signature', sig)
    .set('X-Razorpay-Event-Id', eventId || bodyObject?.id || 'evt_test')
    .send(raw);
}

export async function orderDoc(orderId) {
  return Order.findById(orderId).lean();
}

export async function skuDoc(skuId) {
  return SKU.findById(skuId).lean();
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
