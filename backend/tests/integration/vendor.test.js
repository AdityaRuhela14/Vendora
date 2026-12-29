import { describe, it, expect } from 'vitest';
import {
  createUser,
  createAdmin,
  createCategory,
  createVendor,
  createProduct,
  addCartItem,
  get,
  post,
  patch,
  del,
  skuDoc,
} from '../helpers.js';
import Vendor from '../../src/models/Vendor.js';
import Product from '../../src/models/Product.js';
import SKU from '../../src/models/SKU.js';
import User from '../../src/models/User.js';
import AuditLog from '../../src/models/AuditLog.js';
import Cart from '../../src/models/Cart.js';
import { bearer } from '../helpers.js';

const LONG = 'Handcrafted in small batches by artisans using responsibly sourced materials and traditional techniques.';
const IMAGE = { url: 'https://example.test/new-product.jpg', publicId: '', alt: 'Product photo' };

function applicationBody(overrides = {}) {
  return {
    businessName: 'Saffron & Co',
    description: 'A small studio making handcrafted home fragrance and beeswax candles for modern homes.',
    email: 'studio@saffron.test',
    phone: '+91 98765 43210',
    address: {
      fullName: 'Meera Iyer',
      phone: '+91 98765 43210',
      line1: '14 Temple Road',
      line2: 'Indiranagar',
      city: 'Bengaluru',
      state: 'Karnataka',
      postalCode: '560038',
      country: 'India',
    },
    gstin: '29ABCDE1234F1Z5',
    categories: [],
    ...overrides,
  };
}

function productBody(categoryId, overrides = {}) {
  return {
    name: 'Beeswax Taper Candles',
    category: String(categoryId),
    description: LONG,
    brand: 'Saffron & Co',
    tags: ['candles', 'beeswax'],
    images: [IMAGE],
    status: 'published',
    skus: [
      { code: 'tpl-candle-pair', title: 'Pair', attributes: { pack: '2' }, price: 79900, compareAtPrice: 99900, stock: 25, lowStockThreshold: 5 },
      { title: 'Set of six', attributes: { pack: '6' }, price: 199900, stock: 0 },
    ],
    ...overrides,
  };
}

async function approvedVendor(overrides = {}) {
  return createVendor({ businessName: 'Vendor One', ...overrides });
}

describe('Vendor onboarding, catalogue management and isolation', () => {
  it('lets a signed-in customer apply, blocks duplicate applications, and shows status via /vendor/application', async () => {
    const category = await createCategory();
    const applicant = await createUser();
    const body = applicationBody({ categories: [String(category._id)] });

    const applied = await post('/vendor/apply', body, applicant);
    expect(applied.status).toBe(201);
    expect(applied.body.data.application).toMatchObject({ businessName: 'Saffron & Co', status: 'pending', gstin: '29ABCDE1234F1Z5' });
    expect(applied.body.data.application.id).toBeTruthy();
    expect(applied.body.data.application.user).toBeUndefined();
    const vendorId = applied.body.data.application.id;

    const stored = await Vendor.findById(vendorId).lean();
    expect(stored).toMatchObject({ user: applicant._id, status: 'pending' });
    expect(stored.slug).toMatch(/^saffron-co/);
    // Applying does not change the account role or grant vendor access.
    expect((await User.findById(applicant._id).lean()).role).toBe('customer');

    const again = await post('/vendor/apply', applicationBody({ businessName: 'Another Name' }), applicant);
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('VENDOR_APPLICATION_EXISTS');

    const status = await get('/vendor/application', applicant);
    expect(status.status).toBe(200);
    expect(status.body.data.application).toMatchObject({ id: vendorId, status: 'pending' });

    // New applicants have no application record.
    const fresh = await createUser();
    expect((await get('/vendor/application', fresh)).body.data.application).toBeNull();

    // Unauthenticated access is rejected (unsafe requests without a CSRF token are stopped even earlier).
    expect([401, 403]).toContain((await post('/vendor/apply', applicationBody())).status);
    expect((await get('/vendor/application')).status).toBe(401);

    // Validation: short description, bad GSTIN, unknown category, strict schema.
    const shortDesc = await post('/vendor/apply', applicationBody({ description: 'Too short' }), fresh);
    expect(shortDesc.status).toBe(400);
    const badGstin = await post('/vendor/apply', applicationBody({ gstin: 'NOT-A-GSTIN' }), fresh);
    expect(badGstin.status).toBe(400);
    const badCategory = await post('/vendor/apply', applicationBody({ categories: ['64b7f0c2a1b2c3d4e5f60718'] }), fresh);
    expect(badCategory.status).toBe(400);
    expect(badCategory.body.error.code).toBe('INVALID_CATEGORY');
    const massAssign = await post('/vendor/apply', { ...applicationBody(), status: 'approved', commissionRate: 0 }, fresh);
    expect(massAssign.status).toBe(400);
    // Missing nested address fields are rejected.
    const badAddress = await post('/vendor/apply', applicationBody({ address: { line1: 'x' } }), fresh);
    expect(badAddress.status).toBe(400);
  });

  it('supports the full onboarding lifecycle: reject → re-apply → admin approve promotes the user to vendor', async () => {
    const admin = await createAdmin();
    const applicant = await createUser();
    const first = await post('/vendor/apply', applicationBody(), applicant);
    expect(first.status).toBe(201);
    const vendorId = first.body.data.application.id;

    // Pending vendors cannot use vendor management endpoints.
    expect((await get('/vendor/products', applicant)).status).toBe(403);
    expect((await get('/vendor/profile', applicant)).status).toBe(403);

    // Admin sees the pending application with user summary (never password hashes).
    const queue = await get('/admin/vendor-applications', admin);
    expect(queue.status).toBe(200);
    const listed = queue.body.data.applications.find((a) => a.id === vendorId);
    expect(listed).toMatchObject({ businessName: 'Saffron & Co', status: 'pending' });
    expect(listed.user).toMatchObject({ name: applicant.name, email: applicant.email });
    expect(listed.user.passwordHash).toBeUndefined();

    const rejectNoReason = await post(`/admin/vendor-applications/${vendorId}/reject`, { reason: '' }, admin);
    expect(rejectNoReason.status).toBe(400);
    const rejected = await post(`/admin/vendor-applications/${vendorId}/reject`, { reason: 'GSTIN does not match business name' }, admin);
    expect(rejected.status).toBe(200);
    expect(rejected.body.data.vendor.status).toBe('rejected');
    expect((await User.findById(applicant._id).lean()).role).toBe('customer');

    // Vendor can see the rejection reason and re-apply with corrected details.
    const seen = await get('/vendor/application', applicant);
    expect(seen.body.data.application).toMatchObject({ status: 'rejected', rejectionReason: 'GSTIN does not match business name' });
    const reapplied = await post('/vendor/apply', applicationBody({ businessName: 'Saffron Candle Studio', gstin: '29ABCDE1234F1Z6' }), applicant);
    expect(reapplied.status).toBe(200);
    expect(reapplied.body.data.application).toMatchObject({ id: vendorId, status: 'pending', rejectionReason: '', businessName: 'Saffron Candle Studio' });
    // Still the same unique vendor record (no duplicate application).
    expect(await Vendor.countDocuments({ user: applicant._id })).toBe(1);

    // Approving flips the role inside a transaction and is only valid from 'pending'.
    const approve = await post(`/admin/vendor-applications/${vendorId}/approve`, {}, admin);
    expect(approve.status).toBe(200);
    expect(approve.body.data.vendor.status).toBe('approved');
    expect((await User.findById(applicant._id).lean()).role).toBe('vendor');
    const secondApprove = await post(`/admin/vendor-applications/${vendorId}/approve`, {}, admin);
    expect(secondApprove.status).toBe(409);
    expect(secondApprove.body.error.code).toBe('INVALID_VENDOR_STATE');

    // The same JWT now grants access immediately because the user is reloaded per request.
    const profile = await get('/vendor/profile', applicant);
    expect(profile.status).toBe(200);
    expect(profile.body.data.vendor).toMatchObject({ id: vendorId, businessName: 'Saffron Candle Studio', status: 'approved' });
    expect((await get('/vendor/products', applicant)).status).toBe(200);

    // Audit trail recorded for the lifecycle.
    const logs = await AuditLog.find({ entityId: vendorId }).lean();
    const actions = logs.map((l) => l.action);
    expect(actions).toEqual(expect.arrayContaining(['vendor.applied', 'vendor.rejected', 'vendor.reapplied', 'vendor.approved']));
  });

  it('lets an approved vendor create products and SKUs pending moderation; they stay hidden until an admin approves them', async () => {
    const category = await createCategory();
    const { vendor, vendorUser } = await approvedVendor();
    const admin = await createAdmin();
    const body = productBody(category._id);

    const created = await post('/vendor/products', body, vendorUser);
    expect(created.status).toBe(201);
    const product = created.body.data.product;
    expect(product).toMatchObject({ name: 'Beeswax Taper Candles', status: 'published', moderationStatus: 'pending' });
    expect(product).not.toHaveProperty('vendor');
    expect(product.skus).toHaveLength(2);
    const [pair, six] = [...product.skus].sort((a, b) => a.price - b.price);
    expect(pair).toMatchObject({ code: 'TPL-CANDLE-PAIR', title: 'Pair', attributes: { pack: '2' }, price: 79900, compareAtPrice: 99900, stock: 25, available: 25, isActive: true });
    expect(six.code).toMatch(/^VND-/);
    expect(six).toMatchObject({ title: 'Set of six', price: 199900, stock: 0, available: 0 });
    const stored = await Product.findById(product.id).lean();
    expect(stored.vendor).toEqual(vendor._id);
    expect(stored).toMatchObject({ minPrice: 79900, maxPrice: 199900, totalStock: 25 });

    // Hidden from the public catalogue and from carts while pending.
    expect((await get(`/products/${product.slug}`)).status).toBe(404);
    const customer = await createUser();
    const add = await addCartItem(customer, pair.id, 1);
    expect(add.status).toBe(409);
    expect(add.body.error.code).toBe('PRODUCT_UNAVAILABLE');

    // Admin moderation queue includes it; approval makes it publicly purchasable.
    const queue = await get('/admin/products?moderationStatus=pending', admin);
    expect(queue.body.data.products.some((p) => p.id === product.id)).toBe(true);
    const approve = await patch(`/admin/products/${product.id}/moderate`, { moderationStatus: 'approved', note: 'Looks good' }, admin);
    expect(approve.status).toBe(200);
    expect(approve.body.data.product).toMatchObject({ moderationStatus: 'approved', status: 'published' });

    const publicDetail = await get(`/products/${product.slug}`);
    expect(publicDetail.status).toBe(200);
    expect(publicDetail.body.data.product.skus.map((s) => s.code).sort()).toEqual(['TPL-CANDLE-PAIR', six.code]);
    expect((await addCartItem(customer, pair.id, 2)).status).toBe(201);

    // Vendor can add a new SKU; stats recompute immediately.
    const extra = await post(`/vendor/products/${product.id}/skus`, { code: 'TPL-GIFT-BOX', title: 'Gift box', attributes: { pack: '12' }, price: 349900, stock: 7 }, vendorUser);
    expect(extra.status).toBe(201);
    expect(extra.body.data.sku).toMatchObject({ code: 'TPL-GIFT-BOX', product: product.id, price: 349900, stock: 7, available: 7 });
    const refreshed = await Product.findById(product.id).lean();
    expect(refreshed).toMatchObject({ minPrice: 79900, maxPrice: 349900, totalStock: 32 });

    // Duplicate SKU code rejected across the whole catalogue.
    const dupSku = await post(`/vendor/products/${product.id}/skus`, { code: 'TPL-GIFT-BOX', title: 'Duplicate', price: 10000 }, vendorUser);
    expect(dupSku.status).toBe(409);
    expect(dupSku.body.error.code).toBe('DUPLICATE_SKU_CODE');

    // Creating a product with validation problems is rejected cleanly.
    const noImage = await post('/vendor/products', productBody(category._id, { images: [], skus: [{ title: 'Default', price: 10000 }] }), vendorUser);
    expect(noImage.status).toBe(400);
    expect(noImage.body.error.code).toBe('IMAGE_REQUIRED');
    const dupCodes = await post(
      '/vendor/products',
      productBody(category._id, { skus: [{ code: 'SAME-CODE', title: 'A', price: 10000 }, { code: 'same-code', title: 'B', price: 10000 }] }),
      vendorUser,
    );
    expect(dupCodes.status).toBe(400);
    expect(dupCodes.body.error.code).toBe('DUPLICATE_SKU_CODE');
    const existingCode = await post('/vendor/products', productBody(category._id, { skus: [{ code: 'TPL-CANDLE-PAIR', title: 'Clash', price: 10000 }] }), vendorUser);
    expect(existingCode.status).toBe(409);
    const noSkus = await post('/vendor/products', productBody(category._id, { skus: [] }), vendorUser);
    expect(noSkus.status).toBe(400);
    const badCategory = await post('/vendor/products', productBody('64b7f0c2a1b2c3d4e5f60718'), vendorUser);
    expect(badCategory.status).toBe(400);
    // Vendor cannot set moderation fields or spoof ownership.
    const spoof = await post('/vendor/products', { ...productBody(category._id), moderationStatus: 'approved', vendor: String(vendor._id) }, vendorUser);
    expect(spoof.status).toBe(400);
  });

  it('enforces stock and reservation rules on SKU updates and protects archive/hard-delete decisions', async () => {
    const category = await createCategory();
    const { vendor, vendorUser } = await approvedVendor();
    const customer = await createUser();
    const { product, skus } = await createProduct({
      vendor,
      category,
      stock: 5,
      skus: [
        { title: 'Regular', price: 50000, stock: 5 },
        { title: 'Limited', price: 90000, stock: 2 },
      ],
    });
    const [regular, limited] = skus;

    // Simulate 3 units held by a pending checkout.
    await SKU.updateOne({ _id: regular._id }, { $set: { reserved: 3 } });
    const tooLow = await patch(`/vendor/products/${product._id}/skus/${regular._id}`, { stock: 2 }, vendorUser);
    expect(tooLow.status).toBe(400);
    expect(tooLow.body.error.code).toBe('STOCK_BELOW_RESERVED');
    const deactivate = await patch(`/vendor/products/${product._id}/skus/${regular._id}`, { isActive: false }, vendorUser);
    expect(deactivate.status).toBe(409);
    expect(deactivate.body.error.code).toBe('SKU_HAS_RESERVATIONS');
    const deleteHeld = await del(`/vendor/products/${product._id}/skus/${regular._id}`, vendorUser);
    expect(deleteHeld.status).toBe(409);
    const deleteHeldProduct = await del(`/vendor/products/${product._id}`, vendorUser);
    expect(deleteHeldProduct.status).toBe(200);
    // Held product is archived, not destroyed, and SKUs are deactivated.
    expect(deleteHeldProduct.body.data).toMatchObject({ deleted: false, archived: true });
    expect((await Product.findById(product._id).lean()).status).toBe('archived');
    expect((await skuDoc(regular._id)).isActive).toBe(false);
    expect(await SKU.countDocuments({ product: product._id })).toBe(2);

    // Restock path: update price/stock and verify product stats recompute.
    await SKU.updateOne({ _id: regular._id }, { $set: { reserved: 0 } });
    const { product: p2, skus: s2 } = await createProduct({
      vendor,
      category,
      skus: [
        { title: 'A', price: 20000, stock: 2 },
        { title: 'B', price: 40000, stock: 4 },
      ],
    });
    const restock = await patch(`/vendor/products/${p2._id}/skus/${s2[0]._id}`, { stock: 12, price: 25000, compareAtPrice: 30000, lowStockThreshold: 3 }, vendorUser);
    expect(restock.status).toBe(200);
    expect(restock.body.data.sku).toMatchObject({ price: 25000, stock: 12, available: 12 });
    const stats = await Product.findById(p2._id).lean();
    expect(stats).toMatchObject({ minPrice: 25000, maxPrice: 40000, totalStock: 16 });
    expect((await skuDoc(s2[0]._id)).compareAtPrice).toBe(30000);
    // A PATCH that only sends some fields must never reset omitted ones (stock/attributes/isActive).
    expect(restock.body.data.sku).toMatchObject({ stock: 12, lowStockThreshold: 3, isActive: true });

    // Delete a SKU that has never been ordered and is not the last one.
    const delSku = await del(`/vendor/products/${p2._id}/skus/${s2[1]._id}`, vendorUser);
    expect(delSku.status).toBe(200);
    expect(delSku.body.data).toMatchObject({ deleted: true, deactivated: false });
    expect(await SKU.countDocuments({ product: p2._id })).toBe(1);

    // The last remaining SKU cannot be deleted.
    const lastSku = await del(`/vendor/products/${p2._id}/skus/${s2[0]._id}`, vendorUser);
    expect(lastSku.status).toBe(400);
    expect(lastSku.body.error.code).toBe('LAST_SKU');

    // A product that has never been ordered and holds no reservations is hard-deleted, and removed from carts.
    await addCartItem(customer, s2[0]._id, 1);
    expect((await get('/cart', customer)).body.data.cart.items).toHaveLength(1);
    const hard = await del(`/vendor/products/${p2._id}`, vendorUser);
    expect(hard.status).toBe(200);
    expect(hard.body.data).toMatchObject({ deleted: true, archived: false });
    expect(await Product.countDocuments({ _id: p2._id })).toBe(0);
    expect(await SKU.countDocuments({ product: p2._id })).toBe(0);
    expect((await get('/cart', customer)).body.data.cart.items).toHaveLength(0);
    expect(await Cart.countDocuments({ 'items.sku': s2[0]._id })).toBe(0);
    expect(limited).toBeTruthy();
  });

  it('ACCEPTANCE: vendors cannot read, modify, delete or attach SKUs to another vendor’s products', async () => {
    const category = await createCategory();
    const vendorA = await approvedVendor({ businessName: 'Alpha Atelier' });
    const vendorB = await approvedVendor({ businessName: 'Beta Bazaar' });
    const { product: productA, skus: skusA } = await createProduct({ vendor: vendorA.vendor, category, name: 'Alpha Vase', price: 60000, stock: 6 });
    const { product: productB, skus: skusB } = await createProduct({ vendor: vendorB.vendor, category, name: 'Beta Vase', price: 50000, stock: 6 });
    const skuA = skusA[0];

    // Vendor B listing only shows its own products.
    const listB = await get('/vendor/products', vendorB.vendorUser);
    expect(listB.status).toBe(200);
    expect(listB.body.data.products.map((p) => p.id)).toEqual([String(productB._id)]);
    expect(listB.body.data.products[0].vendor).toBeUndefined();

    // Direct ID access to Vendor A's product returns 404 (not 403) to avoid leaking existence.
    const getB = await get(`/vendor/products/${productA._id}`, vendorB.vendorUser);
    expect(getB.status).toBe(404);
    expect(getB.body.error.code).toBe('PRODUCT_NOT_FOUND');

    // Modifying product fields is blocked.
    const patchB = await patch(`/vendor/products/${productA._id}`, { name: 'Defaced Name', status: 'archived' }, vendorB.vendorUser);
    expect(patchB.status).toBe(404);
    // Updating / deleting its SKUs is blocked.
    const skuPatchB = await patch(`/vendor/products/${productA._id}/skus/${skuA._id}`, { price: 100, stock: 0, isActive: false }, vendorB.vendorUser);
    expect(skuPatchB.status).toBe(404);
    const skuDeleteB = await del(`/vendor/products/${productA._id}/skus/${skuA._id}`, vendorB.vendorUser);
    expect(skuDeleteB.status).toBe(404);
    // Adding a SKU to Vendor A's product is blocked.
    const addSkuB = await post(`/vendor/products/${productA._id}/skus`, { code: 'EVIL-SKU-1', title: 'Injected', price: 10000, stock: 99 }, vendorB.vendorUser);
    expect(addSkuB.status).toBe(404);
    // Using Vendor B's own product id with Vendor A's SKU id is also blocked.
    const mixed = await patch(`/vendor/products/${productB._id}/skus/${skuA._id}`, { price: 100 }, vendorB.vendorUser);
    expect(mixed.status).toBe(404);
    expect(mixed.body.error.code).toBe('SKU_NOT_FOUND');
    // Deleting Vendor A's product is blocked.
    const deleteB = await del(`/vendor/products/${productA._id}`, vendorB.vendorUser);
    expect(deleteB.status).toBe(404);

    // Nothing was changed on Vendor A's side.
    const freshA = await Product.findById(productA._id).lean();
    expect(freshA).toMatchObject({ name: 'Alpha Vase', status: 'published', moderationStatus: 'approved', totalStock: 6 });
    const freshSkuA = await skuDoc(skuA._id);
    expect(freshSkuA).toMatchObject({ price: 60000, stock: 6, isActive: true });
    expect(await SKU.countDocuments({ product: productA._id })).toBe(1);
    expect(await SKU.exists({ code: 'EVIL-SKU-1' })).toBeNull();

    // Vendor A can still manage its own product.
    const okA = await patch(`/vendor/products/${productA._id}`, { brand: 'Alpha Studio' }, vendorA.vendorUser);
    expect(okA.status).toBe(200);
    expect(okA.body.data.product.brand).toBe('Alpha Studio');

    // Inventory listing is scoped too.
    const invA = await get('/vendor/inventory', vendorA.vendorUser);
    expect(invA.body.data.inventory.map((i) => i.id)).toEqual([String(skuA._id)]);
    const invB = await get('/vendor/inventory', vendorB.vendorUser);
    expect(invB.body.data.inventory.map((i) => i.id)).toEqual([String(skusB[0]._id)]);

    // Customers cannot use any vendor endpoints.
    const customer = await createUser();
    expect((await get('/vendor/products', customer)).status).toBe(403);
    expect((await post('/vendor/products', productBody(category._id), customer)).status).toBe(403);
    expect((await get('/vendor/inventory', customer)).status).toBe(403);
    expect((await get('/vendor/orders', customer)).status).toBe(403);
    expect((await get('/vendor/profile', customer)).status).toBe(403);
  });

  it('re-moderates flagged products when content changes, and lets the vendor update their storefront profile', async () => {
    const category = await createCategory();
    const { vendor, vendorUser } = await approvedVendor({ businessName: 'Old Name Atelier' });
    const admin = await createAdmin();
    const { product } = await createProduct({ vendor, category, name: 'Flagged Candle', status: 'published' });

    const flag = await patch(`/admin/products/${product._id}/moderate`, { moderationStatus: 'flagged', note: 'Misleading title' }, admin);
    expect(flag.status).toBe(200);
    expect((await get(`/products/${product.slug}`)).status).toBe(404);

    // Changing only status doesn't reset moderation; changing content sends it back to pending.
    const statusOnly = await patch(`/vendor/products/${product._id}`, { status: 'draft' }, vendorUser);
    expect(statusOnly.body.data.product).toMatchObject({ status: 'draft', moderationStatus: 'flagged' });
    const edited = await patch(`/vendor/products/${product._id}`, { name: 'Honest Beeswax Candle', description: `${LONG} Now with an accurate title.` }, vendorUser);
    expect(edited.status).toBe(200);
    expect(edited.body.data.product).toMatchObject({ moderationStatus: 'pending', moderationNote: '', status: 'draft' });
    // Still hidden while pending and draft; republishing after approval works.
    const approve = await patch(`/admin/products/${product._id}/moderate`, { moderationStatus: 'approved' }, admin);
    expect(approve.status).toBe(200);
    const publish = await patch(`/vendor/products/${product._id}`, { status: 'published' }, vendorUser);
    expect(publish.body.data.product.status).toBe('published');
    expect((await get(`/products/${publish.body.data.product.slug}`)).status).toBe(200);

    // Cannot remove the last image while published.
    const noImages = await patch(`/vendor/products/${product._id}`, { images: [] }, vendorUser);
    expect(noImages.status).toBe(400);
    expect(noImages.body.error.code).toBe('IMAGE_REQUIRED');

    // Profile update: an auto-generated slug (still matching the previous business name) follows a rename.
    await Vendor.updateOne({ _id: vendor._id }, { $set: { slug: 'old-name-atelier' } });
    const updated = await patch('/vendor/profile', { businessName: 'New Name Atelier', description: `${LONG} Now under a new name.`, bannerUrl: 'https://example.test/banner.jpg' }, vendorUser);
    expect(updated.status).toBe(200);
    expect(updated.body.data.vendor).toMatchObject({ businessName: 'New Name Atelier', bannerUrl: 'https://example.test/banner.jpg' });
    const afterRename = await Vendor.findById(vendor._id).lean();
    expect(afterRename.slug).toMatch(/^new-name-atelier/);
    // Cannot change status/commission through the profile update (strict schema).
    const tamper = await patch('/vendor/profile', { businessName: 'Hack', status: 'approved', commissionRate: 0 }, vendorUser);
    expect(tamper.status).toBe(400);
    // Invalid categories rejected.
    const badCats = await patch('/vendor/profile', { categories: ['64b7f0c2a1b2c3d4e5f60718'] }, vendorUser);
    expect(badCats.status).toBe(400);
    expect(badCats.body.error.code).toBe('INVALID_CATEGORY');
  });

  it('suspends vendor access immediately when an admin suspends the store', async () => {
    const category = await createCategory();
    const { vendor, vendorUser } = await approvedVendor();
    const admin = await createAdmin();
    const { product } = await createProduct({ vendor, category, price: 30000, stock: 5 });

    const suspend = await post(`/admin/vendors/${vendor._id}/suspend`, { reason: 'Repeated late shipments' }, admin);
    expect(suspend.status).toBe(200);
    expect(suspend.body.data.vendor.status).toBe('suspended');

    // Suspended vendor loses management access on the very next request.
    const blocked = await get('/vendor/products', vendorUser);
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('VENDOR_NOT_ACTIVE');
    const blockedCreate = await post('/vendor/products', productBody(category._id), vendorUser);
    expect(blockedCreate.status).toBe(403);

    // Reinstatement restores access; suspending twice conflicts.
    const again = await post(`/admin/vendors/${vendor._id}/suspend`, { reason: 'Repeated late shipments' }, admin);
    expect(again.status).toBe(409);
    const reinstate = await post(`/admin/vendors/${vendor._id}/reinstate`, { note: 'Back in good standing' }, admin);
    expect(reinstate.status).toBe(200);
    expect((await get('/vendor/products', vendorUser)).status).toBe(200);
    void product;
    void bearer;
  });
});
