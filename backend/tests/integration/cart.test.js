import { describe, it, expect } from 'vitest';
import {
  createUser,
  createVendor,
  createCategory,
  createProduct,
  createCoupon,
  createAdmin,
  addCartItem,
  get,
  post,
  patch,
  del,
} from '../helpers.js';
import SKU from '../../src/models/SKU.js';
import Product from '../../src/models/Product.js';
import Vendor from '../../src/models/Vendor.js';
import Cart from '../../src/models/Cart.js';

async function setup(opts = {}) {
  const category = await createCategory();
  const { vendor, vendorUser } = await createVendor({ commissionRate: opts.commissionRate ?? 10 });
  const { product, skus } = await createProduct({ vendor, category, price: opts.price ?? 50000, stock: opts.stock ?? 8 });
  const customer = await createUser();
  return { category, vendor, vendorUser, product, sku: skus[0], customer };
}

describe('Shopping cart API', () => {
  it('requires an authenticated customer account for every cart operation', async () => {
    const { sku, customer, vendorUser } = await setup();
    const admin = await createAdmin();

    expect((await get('/cart')).status).toBe(401);
    expect((await get('/cart', vendorUser)).status).toBe(403);
    expect((await get('/cart', admin)).status).toBe(403);
    expect((await addCartItem(vendorUser, sku._id, 1)).status).toBe(403);
    expect((await addCartItem(admin, sku._id, 1)).status).toBe(403);

    // No cart row is created for rejected roles.
    await addCartItem(vendorUser, sku._id, 1);
    expect(await Cart.countDocuments({ user: vendorUser._id })).toBe(0);
    expect((await get('/cart', customer)).body.data.cart).toMatchObject({ items: [], summary: { itemCount: 0, subtotal: 0 } });
  });

  it('adds items, increments existing quantities on repeat adds, and never trusts client prices', async () => {
    const { sku, customer, vendor, product } = await setup({ price: 50000, stock: 10 });
    const first = await addCartItem(customer, sku._id, 2);
    expect(first.status).toBe(201);
    expect(first.body.data.cart.items).toHaveLength(1);
    expect(first.body.data.cart.items[0]).toMatchObject({
      skuId: String(sku._id),
      quantity: 2,
      availableQty: 10,
      available: true,
      issue: null,
      unitPrice: 50000,
      lineTotal: 100000,
      sku: { id: String(sku._id), code: sku.code, title: sku.title },
      product: { id: String(product._id), name: product.name, slug: product.slug },
      vendor: { id: String(vendor._id), name: vendor.businessName, slug: vendor.slug },
    });
    expect(first.body.data.cart.summary).toMatchObject({ itemCount: 2, distinctCount: 1, subtotal: 100000, hasIssues: false });

    // Increment: 2 + 3 = 5.
    const second = await addCartItem(customer, sku._id, 3);
    expect(second.status).toBe(200);
    expect(second.body.data.cart.items).toHaveLength(1);
    expect(second.body.data.cart.items[0].quantity).toBe(5);
    expect(second.body.data.cart.summary.itemCount).toBe(5);

    // Tampered fields (price/totals) are rejected by the strict schema and never persisted.
    const tampered = await post('/cart/items', { skuId: String(sku._id), quantity: 1, unitPrice: 1, lineTotal: 1, price: 1 }, customer);
    expect(tampered.status).toBe(400);
    expect(tampered.body.error.code).toBe('VALIDATION_ERROR');
    const stored = await Cart.findOne({ user: customer._id }).lean();
    expect(stored.items).toHaveLength(1);
    expect(stored.items[0].quantity).toBe(5);
    expect(stored.items[0].unitPrice).toBeUndefined();
  });

  it('enforces quantity limits and live stock availability when adding or updating', async () => {
    const { sku, customer } = await setup({ stock: 4 });

    // Single-request upper bound is enforced by request validation.
    const tooManyInOne = await addCartItem(customer, sku._id, 11);
    expect(tooManyInOne.status).toBe(400);
    expect(tooManyInOne.body.error.code).toBe('VALIDATION_ERROR');

    // The cumulative per-line cap (10) is enforced server-side in the controller.
    const { sku: bulkSku, customer: bulkCustomer } = await setup({ stock: 50 });
    expect((await addCartItem(bulkCustomer, bulkSku._id, 6)).status).toBe(201);
    const bulkTooMany = await addCartItem(bulkCustomer, bulkSku._id, 5);
    expect(bulkTooMany.status).toBe(400);
    expect(bulkTooMany.body.error.code).toBe('MAX_QUANTITY');
    expect((await addCartItem(bulkCustomer, bulkSku._id, 4)).status).toBe(200); // exactly 10 is allowed

    const overStock = await addCartItem(customer, sku._id, 5);
    expect(overStock.status).toBe(409);
    expect(overStock.body.error.code).toBe('INSUFFICIENT_STOCK');
    expect(overStock.body.error.details).toMatchObject({ available: 4 });

    expect((await addCartItem(customer, sku._id, 3)).status).toBe(201);
    // Existing 3 + 2 = 5 exceeds stock even though each request alone is within the per-request cap.
    const cumulative = await addCartItem(customer, sku._id, 2);
    expect(cumulative.status).toBe(409);
    expect(cumulative.body.error.code).toBe('INSUFFICIENT_STOCK');

    // Updating uses the same availability checks.
    const badUpdate = await patch(`/cart/items/${sku._id}`, { quantity: 5 }, customer);
    expect(badUpdate.status).toBe(409);
    const goodUpdate = await patch(`/cart/items/${sku._id}`, { quantity: 4 }, customer);
    expect(goodUpdate.status).toBe(200);
    expect(goodUpdate.body.data.cart.items[0].quantity).toBe(4);
    const zero = await patch(`/cart/items/${sku._id}`, { quantity: 0 }, customer);
    expect(zero.status).toBe(400);

    // Another buyer reserves 2 units: the first customer's existing quantity now has an issue, but updates are re-validated.
    await SKU.updateOne({ _id: sku._id }, { $set: { reserved: 2 } });
    const view = await get('/cart', customer);
    expect(view.body.data.cart.items[0]).toMatchObject({ quantity: 4, availableQty: 2, available: false, issue: 'Only 2 left in stock' });
    expect(view.body.data.cart.summary.hasIssues).toBe(true);
    const shrink = await patch(`/cart/items/${sku._id}`, { quantity: 2 }, customer);
    expect(shrink.status).toBe(200);
    expect(shrink.body.data.cart.items[0]).toMatchObject({ available: true, issue: null });

    // Out of stock entirely.
    await SKU.updateOne({ _id: sku._id }, { $set: { reserved: 4 } });
    const oos = await addCartItem(customer, sku._id, 1);
    expect(oos.status).toBe(409);
    expect(oos.body.error.details.available).toBe(0);
    const viewOos = await get('/cart', customer);
    expect(viewOos.body.data.cart.items[0]).toMatchObject({ available: false, issue: 'Out of stock' });
  });

  it('rejects inactive, missing and non-purchasable products', async () => {
    const { sku, customer, product, vendor, category } = await setup();
    const badId = await addCartItem(customer, 'not-an-object-id', 1);
    expect(badId.status).toBe(400);
    const missing = await addCartItem(customer, '64b7f0c2a1b2c3d4e5f60718', 1);
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('SKU_NOT_FOUND');

    await SKU.updateOne({ _id: sku._id }, { $set: { isActive: false } });
    const inactiveSku = await addCartItem(customer, sku._id, 1);
    expect(inactiveSku.status).toBe(404);
    await SKU.updateOne({ _id: sku._id }, { $set: { isActive: true } });

    await Product.updateOne({ _id: product._id }, { $set: { status: 'draft' } });
    const draft = await addCartItem(customer, sku._id, 1);
    expect(draft.status).toBe(409);
    expect(draft.body.error.code).toBe('PRODUCT_UNAVAILABLE');
    await Product.updateOne({ _id: product._id }, { $set: { status: 'published', moderationStatus: 'pending' } });
    expect((await addCartItem(customer, sku._id, 1)).body.error.code).toBe('PRODUCT_UNAVAILABLE');
    await Product.updateOne({ _id: product._id }, { $set: { moderationStatus: 'approved' } });

    await Vendor.updateOne({ _id: vendor._id }, { $set: { status: 'suspended' } });
    expect((await addCartItem(customer, sku._id, 1)).body.error.code).toBe('PRODUCT_UNAVAILABLE');
    await Vendor.updateOne({ _id: vendor._id }, { $set: { status: 'rejected' } });
    expect((await addCartItem(customer, sku._id, 1)).body.error.code).toBe('PRODUCT_UNAVAILABLE');
    void category;
  });

  it('scopes carts per user: update, remove and clear only affect the owner', async () => {
    const { sku, customer } = await setup();
    const other = await createUser();
    const { sku: sku2 } = await setup({ price: 20000 });
    await addCartItem(customer, sku._id, 1);
    await addCartItem(other, sku2._id, 2);

    // Customer cannot update or remove another user's item.
    const crossUpdate = await patch(`/cart/items/${sku2._id}`, { quantity: 1 }, customer);
    expect(crossUpdate.status).toBe(404);
    expect(crossUpdate.body.error.code).toBe('CART_ITEM_NOT_FOUND');
    const crossRemove = await del(`/cart/items/${sku2._id}`, customer);
    expect(crossRemove.status).toBe(200);
    // The other user's cart is untouched.
    const otherCart = await get('/cart', other);
    expect(otherCart.body.data.cart.items).toHaveLength(1);
    expect(otherCart.body.data.cart.items[0].quantity).toBe(2);

    // Removing own item works and is idempotent for the cart.
    const removed = await del(`/cart/items/${sku._id}`, customer);
    expect(removed.status).toBe(200);
    expect(removed.body.data.cart.items).toHaveLength(0);
    expect(removed.body.data.cart.summary.subtotal).toBe(0);
    // Removing when the user has no cart row returns 404.
    const noCart = await createUser();
    expect((await del(`/cart/items/${sku._id}`, noCart)).status).toBe(404);

    // Clear only clears the caller's cart.
    await addCartItem(customer, sku._id, 1);
    const cleared = await del('/cart', customer);
    expect(cleared.status).toBe(200);
    expect(cleared.body.data.cart.items).toEqual([]);
    expect((await get('/cart', other)).body.data.cart.items).toHaveLength(1);
  });

  it('computes a live server-side quote with multi-vendor grouping, tax, shipping and coupon preview', async () => {
    const category = await createCategory();
    const shopA = await createVendor({ businessName: 'Quote Alpha' });
    const shopB = await createVendor({ businessName: 'Quote Beta' });
    const skuA = (await createProduct({ vendor: shopA.vendor, category, price: 30000, stock: 5 })).skus[0];
    const skuB = (await createProduct({ vendor: shopB.vendor, category, price: 40000, stock: 5 })).skus[0];
    const customer = await createUser();

    // Empty cart quote.
    const empty = await post('/cart/preview', {}, customer);
    expect(empty.status).toBe(200);
    expect(empty.body.data.quote).toMatchObject({ empty: true, grandTotal: 0, items: [], groups: [] });

    await addCartItem(customer, skuA._id, 1);
    await addCartItem(customer, skuB._id, 2);
    const coupon = await createCoupon({ type: 'percent', value: 10, maxDiscount: 10000, minOrderAmount: 50000 });
    const res = await post('/cart/preview', { couponCode: coupon.code.toLowerCase() }, customer);
    expect(res.status).toBe(200);
    const quote = res.body.data.quote;
    // Subtotal 30000 + 80000 = 110000. Coupon 10% = 11000 capped at 10000, allocated proportionally:
    // Alpha 30000/110000 → 2727, Beta 80000/110000 → 7273.
    // Alpha: 27273 + 18% tax (4909) = 32182 (< 99900 threshold) + 4900 shipping = 37082.
    // Beta: 72727 + 18% tax (13091) = 85818 (< 99900) + 4900 shipping = 90718.
    expect(quote).toMatchObject({ empty: false, subtotal: 110000, discountTotal: 10000, taxTotal: 18000, shippingTotal: 9800, grandTotal: 37082 + 90718 });
    expect(quote.coupon).toMatchObject({ code: coupon.code, valid: true, discount: 10000 });
    expect(quote.groups).toHaveLength(2);
    const alpha = quote.groups.find((g) => g.vendorId === String(shopA.vendor._id));
    expect(alpha).toMatchObject({ vendorName: 'Quote Alpha', subtotal: 30000, discountTotal: 2727, taxTotal: 4909, shippingTotal: 4900, total: 37082 });
    // Internal commission/payout numbers are never leaked in a customer-facing quote.
    expect(JSON.stringify(quote)).not.toMatch(/commission|payout/i);

    const invalid = await post('/cart/preview', { couponCode: 'NOT-A-COUPON' }, customer);
    expect(invalid.status).toBe(200);
    expect(invalid.body.data.quote.coupon).toMatchObject({ valid: false, discount: 0 });
    expect(invalid.body.data.quote.grandTotal).toBe(110000 + 19800 + 9800);
    // Strict schema rejects arbitrary fields.
    expect((await post('/cart/preview', { couponCode: coupon.code, grandTotal: 1 }, customer)).status).toBe(400);
  });

  it('uses live prices and flags items that become unavailable after being added', async () => {
    const { sku, customer, product, vendor } = await setup({ price: 50000, stock: 6 });
    await SKU.updateOne({ _id: sku._id }, { $set: { compareAtPrice: 70000 } });
    await addCartItem(customer, sku._id, 2);

    let view = await get('/cart', customer);
    expect(view.body.data.cart.items[0]).toMatchObject({ unitPrice: 50000, compareAtPrice: 70000, lineTotal: 100000, lineSavings: 40000 });
    expect(view.body.data.cart.summary).toMatchObject({ subtotal: 100000, savings: 40000 });

    // Vendor changes the price → the cart reflects the new price immediately (no stale price stored on the cart).
    await SKU.updateOne({ _id: sku._id }, { $set: { price: 45000 } });
    view = await get('/cart', customer);
    expect(view.body.data.cart.items[0]).toMatchObject({ unitPrice: 45000, lineTotal: 90000, available: true });
    expect(view.body.data.cart.summary.subtotal).toBe(90000);

    // Product is unpublished → cart item is flagged but still displayed so the customer can remove it.
    await Product.updateOne({ _id: product._id }, { $set: { status: 'archived' } });
    view = await get('/cart', customer);
    expect(view.body.data.cart.items[0]).toMatchObject({ available: false, issue: 'This item is currently unavailable' });
    expect(view.body.data.cart.summary.hasIssues).toBe(true);
    await Product.updateOne({ _id: product._id }, { $set: { status: 'published' } });

    // Vendor is suspended → flagged too.
    await Vendor.updateOne({ _id: vendor._id }, { $set: { status: 'suspended' } });
    view = await get('/cart', customer);
    expect(view.body.data.cart.items[0].available).toBe(false);
    await Vendor.updateOne({ _id: vendor._id }, { $set: { status: 'approved' } });

    // SKU deleted outright → shows as unavailable placeholder and can still be removed.
    await SKU.deleteOne({ _id: sku._id });
    view = await get('/cart', customer);
    expect(view.body.data.cart.items[0]).toMatchObject({ available: false, unitPrice: 0, lineTotal: 0, issue: 'This item is no longer available' });
    const removed = await del(`/cart/items/${sku._id}`, customer);
    expect(removed.body.data.cart.items).toHaveLength(0);
  });

  it('supports multi-variant products as distinct cart lines', async () => {
    const category = await createCategory();
    const { vendor } = await createVendor();
    const { skus } = await createProduct({
      vendor,
      category,
      name: 'Variant Lamp',
      skus: [
        { code: 'LAMP-SMALL', title: 'Small', price: 30000, stock: 4 },
        { code: 'LAMP-LARGE', title: 'Large', price: 45000, stock: 2 },
      ],
    });
    const customer = await createUser();
    expect((await addCartItem(customer, skus[0]._id, 1)).status).toBe(201);
    expect((await addCartItem(customer, skus[1]._id, 2)).status).toBe(201);
    const view = await get('/cart', customer);
    expect(view.body.data.cart.items).toHaveLength(2);
    expect(view.body.data.cart.summary).toMatchObject({ itemCount: 3, distinctCount: 2, subtotal: 120000 });
    // Adding a third unit of the large variant exceeds its stock of 2.
    const third = await addCartItem(customer, skus[1]._id, 1);
    expect(third.status).toBe(409);
  });
});
