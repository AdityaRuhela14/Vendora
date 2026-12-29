import { describe, it, expect } from 'vitest';
import {
  createUser,
  createAdmin,
  createVendor,
  createCategory,
  createProduct,
  createAddress,
  createPaidOrder,
  get,
  post,
  patch,
  put,
  del,
} from '../helpers.js';
import User from '../../src/models/User.js';
import Vendor from '../../src/models/Vendor.js';
import Product from '../../src/models/Product.js';
import Category from '../../src/models/Category.js';
import Coupon from '../../src/models/Coupon.js';
import AuditLog from '../../src/models/AuditLog.js';
import Refund from '../../src/models/Refund.js';
import CouponRedemption from '../../src/models/CouponRedemption.js';
import Order from '../../src/models/Order.js';

describe('Admin API and RBAC', () => {
  it('protects every admin endpoint: anonymous → 401, customers and vendors → 403', async () => {
    const admin = await createAdmin();
    const customer = await createUser();
    const { vendorUser } = await createVendor();
    const { product } = await createProduct({ vendor: (await Vendor.findOne({ user: vendorUser._id })), category: await createCategory() });
    const coupon = await Coupon.create({ code: 'ADMINONLY', type: 'percent', value: 5, expiresAt: new Date(Date.now() + 86400000) });
    void admin;
    void product;

    const probes = [
      ['get', '/admin/analytics'],
      ['get', '/admin/queues'],
      ['get', '/admin/vendor-applications'],
      ['get', '/admin/vendors'],
      ['get', '/admin/users'],
      ['get', '/admin/products'],
      ['get', '/admin/categories'],
      ['get', '/admin/reviews'],
      ['get', '/admin/coupons'],
      ['get', '/admin/orders'],
      ['get', '/admin/refunds'],
      ['get', '/admin/disputes'],
      ['get', '/admin/audit-logs'],
      ['get', '/admin/settings'],
      ['post', '/admin/categories', { name: 'Hacked' }],
      ['put', '/admin/settings', { flatShippingFee: 0 }],
      ['post', '/admin/vendors/64b7f0c2a1b2c3d4e5f60718/suspend', { reason: 'Malicious suspension attempt' }],
      ['patch', '/admin/users/64b7f0c2a1b2c3d4e5f60718/status', { status: 'suspended' }],
      ['patch', `/admin/products/${product._id}/moderate`, { moderationStatus: 'removed' }],
      ['delete', `/admin/coupons/${coupon._id}`],
    ];

    for (const [method, path, body] of probes) {
      const anon = await get(path);
      expect(anon.status, `${method} ${path} anonymous`).toBe(401);
      for (const actor of [customer, vendorUser]) {
        let res;
        if (method === 'get') res = await get(path, actor);
        else if (method === 'post') res = await post(path, body, actor);
        else if (method === 'patch') res = await patch(path, body, actor);
        else if (method === 'put') res = await put(path, body, actor);
        else res = await del(path, actor);
        expect(res.status, `${method} ${path}`).toBe(403);
        expect(res.body.error.code).toBe('ROLE_FORBIDDEN');
      }
    }

    // Nothing was mutated by the forbidden attempts.
    expect(await Category.countDocuments({ name: 'Hacked' })).toBe(0);
    expect(await Coupon.countDocuments({ _id: coupon._id })).toBe(1);
    expect((await Product.findById(product._id).lean()).moderationStatus).toBe('approved');

    // The admin can reach the endpoints.
    const ok = await get('/admin/analytics', admin);
    expect(ok.status).toBe(200);
  });

  it('lists users with filters and suspends/reactivates accounts with immediate effect', async () => {
    const admin = await createAdmin();
    const customer = await createUser({ name: 'Riya Sharma' });
    const { vendor, vendorUser } = await createVendor({ businessName: 'Suspended By User Admin' });

    const list = await get('/admin/users?role=customer&search=riya', admin);
    expect(list.status).toBe(200);
    expect(list.body.data.users).toHaveLength(1);
    expect(list.body.data.users[0]).toMatchObject({ id: String(customer._id), name: 'Riya Sharma', role: 'customer', status: 'active' });
    expect(list.body.data.users[0].passwordHash).toBeUndefined();
    expect(list.body.data.users[0].refreshTokenHash).toBeUndefined();

    const vendors = await get('/admin/users?role=vendor', admin);
    expect(vendors.body.data.users.find((u) => u.id === String(vendorUser._id)).vendor).toMatchObject({ id: String(vendor._id), status: 'approved' });

    // Suspend a customer: existing tokens stop working immediately.
    const suspend = await patch(`/admin/users/${customer._id}/status`, { status: 'suspended', reason: 'Fraudulent chargebacks' }, admin);
    expect(suspend.status).toBe(200);
    expect(suspend.body.data.user).toMatchObject({ status: 'suspended' });
    expect(suspend.body.data.user.passwordHash).toBeUndefined();
    expect((await get('/cart', customer)).status).toBe(403);
    expect((await get('/auth/me', customer)).status).toBe(403);
    const badLogin = await post('/auth/login', { email: customer.email, password: 'Password@123' });
    expect(badLogin.status).toBe(403);

    const reactivate = await patch(`/admin/users/${customer._id}/status`, { status: 'active' }, admin);
    expect(reactivate.status).toBe(200);
    expect((await get('/cart', customer)).status).toBe(200);

    // Suspending a vendor user also suspends the vendor organisation.
    const suspendVendorUser = await patch(`/admin/users/${vendorUser._id}/status`, { status: 'suspended', reason: 'Policy breach' }, admin);
    expect(suspendVendorUser.status).toBe(200);
    const storedVendor = await Vendor.findById(vendor._id).lean();
    expect(storedVendor.status).toBe('suspended');
    expect(storedVendor.suspensionReason).toBe('Policy breach');

    // Admin accounts are protected from this endpoint, and self-changes are rejected.
    const otherAdmin = await createAdmin();
    const targetAdmin = await patch(`/admin/users/${otherAdmin._id}/status`, { status: 'suspended' }, admin);
    expect(targetAdmin.status).toBe(403);
    expect(targetAdmin.body.error.code).toBe('ADMIN_PROTECTED');
    const self = await patch(`/admin/users/${admin._id}/status`, { status: 'suspended' }, admin);
    expect(self.status).toBe(403); // admin role guard fires first (ADMIN_PROTECTED)
    const unknown = await patch('/admin/users/64b7f0c2a1b2c3d4e5f60718/status', { status: 'suspended' }, admin);
    expect(unknown.status).toBe(404);
    const invalid = await patch(`/admin/users/${customer._id}/status`, { status: 'deleted' }, admin);
    expect(invalid.status).toBe(400);
  });

  it('manages categories with validation, uniqueness, update preservation and safe deletion', async () => {
    const admin = await createAdmin();
    const created = await post('/admin/categories', { name: 'Artisan Tea', description: 'Loose leaf teas', sortOrder: 5 }, admin);
    expect(created.status).toBe(201);
    expect(created.body.data.category).toMatchObject({ name: 'Artisan Tea', slug: 'artisan-tea', description: 'Loose leaf teas', sortOrder: 5, isActive: true });
    const id = created.body.data.category.id;

    expect((await post('/admin/categories', { name: 'Artisan Tea' }, admin)).status).toBe(409);
    const child = await post('/admin/categories', { name: 'Green Tea', parent: id }, admin);
    expect(child.status).toBe(201);
    expect((await post('/admin/categories', { name: 'Bad Parent', parent: '64b7f0c2a1b2c3d4e5f60718' }, admin)).status).toBe(400);

    // PATCH preserves omitted fields (no default-reset bug).
    const renamed = await patch(`/admin/categories/${id}`, { name: 'Rare Teas' }, admin);
    expect(renamed.status).toBe(200);
    expect(renamed.body.data.category).toMatchObject({ name: 'Rare Teas', description: 'Loose leaf teas', sortOrder: 5, isActive: true, imageUrl: '' });
    const selfParent = await patch(`/admin/categories/${id}`, { parent: id }, admin);
    expect(selfParent.status).toBe(400);

    // Cannot delete a category that has children or products.
    const hasChild = await del(`/admin/categories/${id}`, admin);
    expect(hasChild.status).toBe(409);
    expect(hasChild.body.error.code).toBe('CATEGORY_HAS_CHILDREN');
    await del(`/admin/categories/${child.body.data.category.id}`, admin);
    const { vendor } = await createVendor();
    const { product } = await createProduct({ vendor, category: await Category.findById(id) });
    const inUse = await del(`/admin/categories/${id}`, admin);
    expect(inUse.status).toBe(409);
    expect(inUse.body.error.code).toBe('CATEGORY_IN_USE');

    // After moving the product away, deletion succeeds.
    const otherCategory = await createCategory();
    await Product.updateOne({ _id: product._id }, { $set: { category: otherCategory._id } });
    const deleted = await del(`/admin/categories/${id}`, admin);
    expect(deleted.status).toBe(200);
    expect(await Category.countDocuments({ _id: id })).toBe(0);

    // Public listing only shows active categories.
    const cat = await post('/admin/categories', { name: 'Hidden Category', isActive: false }, admin);
    const publicList = await get('/categories');
    expect(publicList.body.data.categories.map((c) => c.name)).not.toContain('Hidden Category');
    const adminList = await get('/admin/categories', admin);
    expect(adminList.body.data.categories.map((c) => c.name)).toContain('Hidden Category');
    void cat;
  });

  it('creates, validates, updates (without resetting fields) and safely removes coupons', async () => {
    const admin = await createAdmin();
    const customer = await createUser();
    const { vendor } = await createVendor();
    const category = await createCategory();
    const expiresAt = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();

    const created = await post(
      '/admin/coupons',
      { code: 'monsoon25', description: 'Monsoon sale', type: 'percent', value: 25, maxDiscount: 50000, minOrderAmount: 50000, scope: 'all', usageLimit: 100, perUserLimit: 2, expiresAt },
      admin,
    );
    expect(created.status).toBe(201);
    const coupon = created.body.data.coupon;
    expect(coupon).toMatchObject({ code: 'MONSOON25', type: 'percent', value: 25, maxDiscount: 50000, minOrderAmount: 50000, usageLimit: 100, perUserLimit: 2, isActive: true });

    // Uniqueness & validation rules.
    expect((await post('/admin/coupons', { code: 'MONSOON25', type: 'fixed', value: 1000, expiresAt }, admin)).status).toBe(409);
    expect((await post('/admin/coupons', { code: 'TOOBIG', type: 'percent', value: 95, expiresAt }, admin)).status).toBe(400);
    expect((await post('/admin/coupons', { code: 'BADEXPIRY', type: 'fixed', value: 500, expiresAt: new Date(Date.now() - 86400000).toISOString() }, admin)).status).toBe(400);
    expect((await post('/admin/coupons', { code: 'NOVENDORS', type: 'fixed', value: 500, scope: 'vendor', expiresAt }, admin)).status).toBe(400);
    const scoped = await post('/admin/coupons', { code: 'VENDORFEST', type: 'fixed', value: 30000, scope: 'vendor', vendorIds: [String(vendor._id)], expiresAt }, admin);
    expect(scoped.status).toBe(201);
    const scopedCategory = await post('/admin/coupons', { code: 'CATTREAT', type: 'percent', value: 15, scope: 'category', categoryIds: [String(category._id)], expiresAt }, admin);
    expect(scopedCategory.status).toBe(201);
    // Client cannot smuggle extra fields like usedCount.
    expect((await post('/admin/coupons', { code: 'EXTRA', type: 'fixed', value: 500, expiresAt, usedCount: -5 }, admin)).status).toBe(400);

    // PATCH a single field: everything else must stay intact.
    const updated = await patch(`/admin/coupons/${coupon.id}`, { isActive: false }, admin);
    expect(updated.status).toBe(200);
    expect(updated.body.data.coupon).toMatchObject({
      code: 'MONSOON25', description: 'Monsoon sale', type: 'percent', value: 25, maxDiscount: 50000, minOrderAmount: 50000, scope: 'all', usageLimit: 100, perUserLimit: 2, isActive: false,
    });
    // Percent-type guard uses the existing type when patching only the value.
    const badValue = await patch(`/admin/coupons/${coupon.id}`, { value: 95 }, admin);
    expect(badValue.status).toBe(400);
    expect((await Coupon.findById(coupon.id).lean()).value).toBe(25);
    const reactivate = await patch(`/admin/coupons/${coupon.id}`, { isActive: true }, admin);
    expect(reactivate.body.data.coupon.isActive).toBe(true);

    // Listing filters.
    const activeList = await get('/admin/coupons?search=monsoon', admin);
    expect(activeList.body.data.coupons.map((c) => c.code)).toEqual(['MONSOON25']);

    // Unused coupon is hard-deleted.
    const toDelete = await post('/admin/coupons', { code: 'TEMPORARY', type: 'fixed', value: 500, expiresAt }, admin);
    const hard = await del(`/admin/coupons/${toDelete.body.data.coupon.id}`, admin);
    expect(hard.body.data).toMatchObject({ deleted: true, deactivated: false });

    // A coupon with redemptions is deactivated instead of deleted.
    await CouponRedemption.create({ coupon: coupon.id, user: customer._id, status: 'redeemed', discountAmount: 1000, order: (await Order.create({
      orderNumber: `ORD-TEST-${Date.now()}`, customer: customer._id, idempotencyKey: `k-${Date.now()}`, itemsHash: 'x', checkoutFingerprint: 'x', currency: 'INR',
      shippingAddress: { fullName: 'A', phone: '+91 98765 43210', line1: '1 St', line2: '', city: 'B', state: 'K', postalCode: '560001', country: 'India' },
      subtotal: 1000, discountTotal: 0, taxTotal: 0, shippingTotal: 0, grandTotal: 1000, reservationExpiresAt: new Date(Date.now() + 900000),
      groups: [{ vendor: vendor._id, vendorName: 'Test', subtotal: 1000, discountTotal: 0, taxTotal: 0, shippingTotal: 0, total: 1000, commissionTotal: 0, vendorPayout: 1000, status: 'placed', items: [] }],
    }))._id });
    const soft = await del(`/admin/coupons/${coupon.id}`, admin);
    expect(soft.status).toBe(200);
    expect(soft.body.data).toMatchObject({ deleted: false, deactivated: true });
    expect((await Coupon.findById(coupon.id).lean()).isActive).toBe(false);
  });

  it('lists and inspects orders, refunds and disputes for support, with filters', async () => {
    const admin = await createAdmin();
    const category = await createCategory();
    const { vendor, vendorUser } = await createVendor();
    const { skus, product } = await createProduct({ vendor, category, price: 80000, stock: 5 });
    const sku = skus[0];
    const customer = await createUser();
    const address = await createAddress(customer);
    const paid = await createPaidOrder({ user: customer, address, sku, quantity: 1 });

    const refundReq = await post('/refunds', { orderId: paid.orderId, groupId: paid.groupIds[0], reasonCategory: 'cancel', reason: 'Ordered the wrong variant by mistake' }, customer);
    expect(refundReq.status).toBe(201);
    await post('/disputes', { orderId: paid.orderId, groupId: paid.groupIds[0], subject: 'Packaging concern', description: 'The outer box arrived slightly dented but the item is fine.' }, customer);

    const orderNumber = paid.pending.order.orderNumber;
    const orders = await get(`/admin/orders?search=${encodeURIComponent(orderNumber)}`, admin);
    expect(orders.status).toBe(200);
    expect(orders.body.data.orders).toHaveLength(1);
    const summary = orders.body.data.orders[0];
    expect(summary).toMatchObject({ id: String(paid.orderId), status: 'placed', paymentStatus: 'paid', customer: { name: customer.name, email: customer.email } });
    expect(summary.payment).toMatchObject({ status: 'captured', amount: paid.pending.order.grandTotal });
    expect(summary.groups[0]).toMatchObject({ vendor: String(vendor._id), status: 'placed' });

    const paidFilter = await get('/admin/orders?paymentStatus=paid', admin);
    expect(paidFilter.body.data.orders).toHaveLength(1);
    const pendingFilter = await get('/admin/orders?paymentStatus=pending', admin);
    expect(pendingFilter.body.data.orders).toHaveLength(0);

    const detail = await get(`/admin/orders/${paid.orderId}`, admin);
    expect(detail.status).toBe(200);
    expect(detail.body.data.order.groups[0].items).toHaveLength(1);
    // Admins can see commission/payout breakdowns and customer contact info.
    expect(detail.body.data.order.groups[0].commissionTotal).toBeGreaterThan(0);
    expect(detail.body.data.customer).toMatchObject({ email: customer.email });
    expect(detail.body.data.refunds).toHaveLength(1);
    expect(detail.body.data.disputes).toHaveLength(1);
    expect((await get('/admin/orders/64b7f0c2a1b2c3d4e5f60718', admin)).status).toBe(404);

    const refunds = await get('/admin/refunds?status=requested', admin);
    expect(refunds.status).toBe(200);
    expect(refunds.body.data.refunds).toHaveLength(1);
    expect(refunds.body.data.refunds[0]).toMatchObject({ id: refundReq.body.data.refund.id, status: 'requested' });
    const refundDoc = await Refund.findById(refundReq.body.data.refund.id).lean();
    expect(refundDoc.amount).toBe(paid.pending.order.grandTotal);

    const disputes = await get('/admin/disputes?status=open', admin);
    expect(disputes.body.data.disputes).toHaveLength(1);
    expect(disputes.body.data.disputes[0].customer.email).toBe(customer.email);
    void product;
    void vendorUser;
  });

  it('tracks an audit trail for privileged mutations and filters it', async () => {
    const admin = await createAdmin();
    await post('/admin/categories', { name: 'Audit Category' }, admin);
    const { vendorUser } = await createVendor();
    void vendorUser;

    const logs = await get('/admin/audit-logs?action=category.created', admin);
    expect(logs.status).toBe(200);
    const entry = logs.body.data.logs.find((l) => l.metadata?.name === 'Audit Category');
    expect(entry).toBeTruthy();
    expect(entry.actor).toMatchObject({ email: admin.email, role: 'admin' });
    expect(entry.entityType).toBe('Category');
    const filteredByActor = await get(`/admin/audit-logs?actor=${admin._id}`, admin);
    expect(filteredByActor.body.data.logs.every((l) => l.actor && l.actor.email === admin.email)).toBe(true);
    // Invalid actor id rejected.
    expect((await get('/admin/audit-logs?actor=not-an-id', admin)).status).toBe(400);
    expect(await AuditLog.countDocuments({ action: 'category.created' })).toBeGreaterThanOrEqual(1);
  });

  it('reads and updates platform settings, reflecting changes in public settings and pricing', async () => {
    const admin = await createAdmin();
    const customer = await createUser();
    const before = await get('/admin/settings', admin);
    expect(before.status).toBe(200);
    expect(before.body.data.settings).toMatchObject({ flatShippingFee: 4900, freeShippingThreshold: 99900, defaultTaxRate: 18 });

    const updated = await put('/admin/settings', { announcement: 'Festive sale is live', flatShippingFee: 9900, freeShippingThreshold: 50000 }, admin);
    expect(updated.status).toBe(200);
    expect(updated.body.data.settings).toMatchObject({ announcement: 'Festive sale is live', flatShippingFee: 9900, freeShippingThreshold: 50000, defaultTaxRate: 18 });

    const publicSettings = await get('/settings/public');
    expect(publicSettings.body.data.settings).toMatchObject({ announcement: 'Festive sale is live', flatShippingFee: 9900, freeShippingThreshold: 50000 });
    expect(publicSettings.body.data.settings).not.toHaveProperty('defaultCommissionRate');

    // Validation: strict schema, numeric bounds.
    expect((await put('/admin/settings', { flatShippingFee: -1 }, admin)).status).toBe(400);
    expect((await put('/admin/settings', { defaultCommissionRate: 80 }, admin)).status).toBe(400);
    expect((await put('/admin/settings', { razorpayKeySecret: 'steal' }, admin)).status).toBe(400);
    expect((await put('/admin/settings', { supportEmail: 'not-an-email' }, admin)).status).toBe(400);

    // New shipping settings apply to the live server-side quote.
    const category = await createCategory();
    const { vendor } = await createVendor();
    const sku = (await createProduct({ vendor, category, price: 100000, stock: 5 })).skus[0];
    await post('/cart/items', { skuId: String(sku._id), quantity: 1 }, customer);
    const quote = await post('/cart/preview', {}, customer);
    // 100000 + 18% tax = 118000 ≥ 50000 → free shipping.
    expect(quote.body.data.quote).toMatchObject({ subtotal: 100000, taxTotal: 18000, shippingTotal: 0, grandTotal: 118000 });
  });

  it('serves admin analytics, moderation listing filters and queue status', async () => {
    const admin = await createAdmin();
    const category = await createCategory();
    const { vendor } = await createVendor();
    const { product, skus } = await createProduct({ vendor, category, price: 100000, stock: 5, moderationStatus: 'approved' });
    const sku = skus[0];
    const pendingItem = await createProduct({ vendor, category, name: 'Pending Moderation Item', moderationStatus: 'pending' });
    const customer = await createUser();
    const address = await createAddress(customer);
    await createPaidOrder({ user: customer, address, sku, quantity: 2 });

    const pending = await get('/admin/products?moderationStatus=pending', admin);
    expect(pending.body.data.products.map((p) => p.id)).toEqual([String(pendingItem.product._id)]);
    expect(pending.body.data.products[0].vendor).toMatchObject({ id: String(vendor._id), businessName: vendor.businessName });
    expect(pending.body.data.products[0].category).toMatchObject({ id: String(category._id), name: category.name });
    const search = await get(`/admin/products?search=${encodeURIComponent(product.name.slice(0, 8))}`, admin);
    expect(search.body.data.products).toHaveLength(1);
    // Regex metacharacters in search are escaped, not executed.
    const injected = await get(`/admin/products?search=${encodeURIComponent('.*')}`, admin);
    expect(injected.status).toBe(200);
    expect(injected.body.data.products).toHaveLength(0);

    const analytics = await get('/admin/analytics?days=30', admin);
    expect(analytics.status).toBe(200);
    expect(analytics.body.data.analytics).toBeTruthy();
    expect(analytics.body.data.analytics.summary).toBeTruthy();
    expect(JSON.stringify(analytics.body.data.analytics.summary)).toContain('gmv');
    expect((await get('/admin/analytics?days=1', admin)).status).toBe(400);

    const queues = await get('/admin/queues', admin);
    expect(queues.status).toBe(200);
    expect(queues.body.data).toHaveProperty('counts');
    expect(queues.body.data).toHaveProperty('failedJobs');
  });

  it('rejects non-admin mutation of moderation endpoints and keeps audit records for admin actions', async () => {
    const admin = await createAdmin();
    const category = await createCategory();
    const { vendor } = await createVendor();
    const { product } = await createProduct({ vendor, category, moderationStatus: 'pending' });
    const moderation = await patch(`/admin/products/${product._id}/moderate`, { moderationStatus: 'removed', note: 'Counterfeit goods' }, admin);
    expect(moderation.status).toBe(200);
    expect(moderation.body.data.product).toMatchObject({ moderationStatus: 'removed', moderationNote: 'Counterfeit goods' });
    expect((await patch(`/admin/products/${product._id}/moderate`, { moderationStatus: 'bogus' }, admin)).status).toBe(400);
    expect((await patch('/admin/products/64b7f0c2a1b2c3d4e5f60718/moderate', { moderationStatus: 'approved' }, admin)).status).toBe(404);
    expect((await get(`/products/${product.slug}`)).status).toBe(404);
    expect(await AuditLog.countDocuments({ action: 'product.removed', entityId: product._id })).toBe(1);
    void User;
  });
});
