import { describe, it, expect } from 'vitest';
import { createCategory, createVendor, createProduct, createUser, get, post, API, app } from '../helpers.js';
import request from 'supertest';
import Product from '../../src/models/Product.js';
import SKU from '../../src/models/SKU.js';
import Vendor from '../../src/models/Vendor.js';
import Category from '../../src/models/Category.js';

async function seedCatalog() {
  const electronics = await createCategory({ name: 'Electronics' });
  const decor = await createCategory({ name: 'Home Decor' });
  const inactive = await Category.create({ name: 'Retired', slug: 'retired', isActive: false });

  const shopA = await createVendor({ businessName: 'Aurora Audio', categories: [electronics._id] });
  const shopB = await createVendor({ businessName: 'Loom & Clay', categories: [decor._id] });
  const pendingShop = await createVendor({ businessName: 'Pending Store', status: 'pending' });
  const suspendedShop = await createVendor({ businessName: 'Suspended Store' });
  await Vendor.updateOne({ _id: suspendedShop.vendor._id }, { $set: { status: 'suspended' } });

  const earbuds = await createProduct({ vendor: shopA.vendor, category: electronics, name: 'Aurora Earbuds Pro', price: 499900, stock: 8, tags: ['audio', 'wireless'] });
  await Product.updateOne({ _id: earbuds.product._id }, { $set: { ratingAverage: 4.6, ratingCount: 12, soldCount: 30 } });
  const speaker = await createProduct({ vendor: shopA.vendor, category: electronics, name: 'Aurora Bookshelf Speaker', price: 1299900, stock: 0, tags: ['audio', 'speaker'] });
  await Product.updateOne({ _id: speaker.product._id }, { $set: { ratingAverage: 3.2, ratingCount: 3, soldCount: 2 } });
  const vase = await createProduct({ vendor: shopB.vendor, category: decor, name: 'Terracotta Floor Vase', price: 249900, stock: 4, tags: ['pottery', 'vase'] });
  await Product.updateOne({ _id: vase.product._id }, { $set: { ratingAverage: 4.9, ratingCount: 20, soldCount: 11 } });

  // Things that must never be visible publicly:
  const draft = await createProduct({ vendor: shopA.vendor, category: electronics, name: 'Hidden Draft Gadget', status: 'draft' });
  const unapproved = await createProduct({ vendor: shopA.vendor, category: electronics, name: 'Unapproved Pending Gadget', moderationStatus: 'pending' });
  const flagged = await createProduct({ vendor: shopA.vendor, category: electronics, name: 'Flagged Gadget', moderationStatus: 'flagged' });
  const archived = await createProduct({ vendor: shopA.vendor, category: electronics, name: 'Archived Gadget', status: 'archived' });
  const fromPending = await createProduct({ vendor: pendingShop.vendor, category: electronics, name: 'Pending Vendor Gadget' });
  const fromSuspended = await createProduct({ vendor: suspendedShop.vendor, category: electronics, name: 'Suspended Vendor Gadget' });

  return { electronics, decor, inactive, shopA, shopB, pendingShop, suspendedShop, earbuds, speaker, vase, hidden: { draft, unapproved, flagged, archived, fromPending, fromSuspended } };
}

describe('Public catalogue API', () => {
  it('lists only published, approved products from approved vendors with pagination metadata', async () => {
    const s = await seedCatalog();
    const res = await get('/products');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    const names = res.body.data.products.map((p) => p.name).sort();
    expect(names).toEqual(['Aurora Bookshelf Speaker', 'Aurora Earbuds Pro', 'Terracotta Floor Vase']);
    expect(res.body.data).toMatchObject({ total: 3, page: 1, limit: 12, totalPages: 1 });

    for (const hiddenName of ['Hidden Draft Gadget', 'Unapproved Pending Gadget', 'Flagged Gadget', 'Archived Gadget', 'Pending Vendor Gadget', 'Suspended Vendor Gadget']) {
      expect(names).not.toContain(hiddenName);
    }
    // Cards expose only public vendor/category summaries, never internal fields.
    const card = res.body.data.products.find((p) => p.name === 'Aurora Earbuds Pro');
    expect(card).toMatchObject({ minPrice: 499900, maxPrice: 499900, inStock: true, totalStock: 8, ratingAverage: 4.6, ratingCount: 12 });
    expect(card.vendor).toMatchObject({ businessName: 'Aurora Audio', slug: s.shopA.vendor.slug });
    expect(card.vendor.email).toBeUndefined();
    expect(card.vendor.user).toBeUndefined();
    expect(card.vendor.commissionRate).toBeUndefined();
    expect(card.vendor.status).toBeUndefined();

    const page2 = await get('/products?page=2&limit=2');
    expect(page2.status).toBe(200);
    expect(page2.body.data.products).toHaveLength(1);
    expect(page2.body.data).toMatchObject({ total: 3, page: 2, limit: 2, totalPages: 2 });
  });

  it('supports category/vendor filters (slug or id), price range in rupees, rating, stock and sorting', async () => {
    const s = await seedCatalog();

    const byCategorySlug = await get(`/products?category=${s.decor.slug}`);
    expect(byCategorySlug.body.data.products.map((p) => p.name)).toEqual(['Terracotta Floor Vase']);
    const byCategoryId = await get(`/products?category=${s.electronics._id}`);
    expect(byCategoryId.body.data.total).toBe(2);
    const unknownCategory = await get('/products?category=does-not-exist');
    expect(unknownCategory.status).toBe(200);
    expect(unknownCategory.body.data.products).toHaveLength(0);

    const byVendorSlug = await get(`/products?vendor=${s.shopA.vendor.slug}`);
    expect(byVendorSlug.body.data.total).toBe(2);
    const byVendorId = await get(`/products?vendor=${s.shopB.vendor._id}`);
    expect(byVendorId.body.data.products.map((p) => p.name)).toEqual(['Terracotta Floor Vase']);
    const pendingVendor = await get(`/products?vendor=${s.pendingShop.vendor._id}`);
    expect(pendingVendor.body.data.products).toHaveLength(0);

    // minPrice/maxPrice are rupees: 2000–6000 covers the vase (₹2,499) and earbuds (₹4,999).
    const priced = await get('/products?minPrice=2000&maxPrice=6000');
    expect(priced.body.data.products.map((p) => p.name).sort()).toEqual(['Aurora Earbuds Pro', 'Terracotta Floor Vase']);

    const badRange = await get('/products?minPrice=9000&maxPrice=100');
    expect(badRange.status).toBe(400);
    expect(badRange.body.error.code).toBe('INVALID_PRICE_RANGE');

    const rated = await get('/products?minRating=4.5');
    expect(rated.body.data.products.map((p) => p.name).sort()).toEqual(['Aurora Earbuds Pro', 'Terracotta Floor Vase']);

    const inStock = await get('/products?inStock=true');
    expect(inStock.body.data.products.map((p) => p.name).sort()).toEqual(['Aurora Earbuds Pro', 'Terracotta Floor Vase']);

    const asc = await get('/products?sort=price_asc');
    expect(asc.body.data.products.map((p) => p.minPrice)).toEqual([249900, 499900, 1299900]);
    const desc = await get('/products?sort=price_desc');
    expect(desc.body.data.products.map((p) => p.minPrice)).toEqual([1299900, 499900, 249900]);
    const byRating = await get('/products?sort=rating');
    expect(byRating.body.data.products[0].name).toBe('Terracotta Floor Vase');
    const byPopular = await get('/products?sort=popular');
    expect(byPopular.body.data.products[0].name).toBe('Aurora Earbuds Pro');

    // Text search.
    const search = await get('/products?search=speaker');
    expect(search.body.data.products.map((p) => p.name)).toEqual(['Aurora Bookshelf Speaker']);

    // Query validation.
    const badSort = await get('/products?sort=cheapest');
    expect(badSort.status).toBe(400);
    expect(badSort.body.error.code).toBe('VALIDATION_ERROR');
    const badPage = await get('/products?page=0');
    expect(badPage.status).toBe(400);
  });

  it('returns product details with live available stock, active SKUs only, vendor and category info, and public reviews', async () => {
    const s = await seedCatalog();
    // Soft-deactivated SKU and a reserved quantity must be reflected in availability.
    const [extraSku] = await SKU.insertMany([
      { product: s.earbuds.product._id, vendor: s.shopA.vendor._id, code: 'AUR-OLD-1', title: 'Discontinued colour', price: 100000, stock: 5, isActive: false },
    ]);
    await SKU.updateOne({ _id: s.earbuds.skus[0]._id }, { $set: { reserved: 3 } });

    const res = await get(`/products/${s.earbuds.product.slug}`);
    expect(res.status).toBe(200);
    const p = res.body.data.product;
    expect(p).toMatchObject({ name: 'Aurora Earbuds Pro', minPrice: 499900, maxPrice: 499900, ratingAverage: 4.6, ratingCount: 12 });
    expect(p.skus).toHaveLength(1);
    expect(p.skus[0]).toMatchObject({ id: String(s.earbuds.skus[0]._id), price: 499900, stock: 8, available: 5, inStock: true });
    expect(p.skus.some((sku) => sku.id === String(extraSku._id))).toBe(false);
    expect(p.vendor).toMatchObject({ businessName: 'Aurora Audio' });
    expect(p.vendor.email).toBeUndefined();
    expect(p.vendor.phone).toBeUndefined();
    expect(p.category).toMatchObject({ name: 'Electronics' });
    expect(p.reviews).toEqual([]);
    expect(p.ratingBreakdown).toEqual({ 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 });
    // Related products come only from other vendors in the same category.
    expect(res.body.data.related).toEqual([]);

    // Decor product has no electronics related items, and vice versa when a second decor vendor exists.
    const otherDecor = await createVendor({ businessName: 'Second Decor' });
    const otherVase = await createProduct({ vendor: otherDecor.vendor, category: s.decor, name: 'Blue Ceramic Vase', price: 199900, stock: 3 });
    const decorDetail = await get(`/products/${s.vase.product.slug}`);
    expect(decorDetail.body.data.related.map((r) => r.id)).toEqual([String(otherVase.product._id)]);
    // Same-vendor products never appear as related.
    expect(decorDetail.body.data.related.every((r) => r.vendor.id !== String(s.shopB.vendor._id))).toBe(true);

    // Out-of-stock SKU reports inStock=false.
    const speakerDetail = await get(`/products/${s.speaker.product.slug}`);
    expect(speakerDetail.body.data.product.skus[0]).toMatchObject({ stock: 0, available: 0, inStock: false });

    // Hidden products are 404 regardless of why they are hidden.
    for (const hidden of [s.hidden.draft.product, s.hidden.unapproved.product, s.hidden.flagged.product, s.hidden.archived.product, s.hidden.fromPending.product, s.hidden.fromSuspended.product]) {
      const r = await get(`/products/${hidden.slug}`);
      expect(r.status, hidden.name).toBe(404);
      expect(r.body.error.code).toBe('PRODUCT_NOT_FOUND');
    }
    // Malformed slug is rejected by validation rather than hitting the database.
    expect((await get('/products/UPPER_CASE!')).status).toBe(400);
    expect((await get('/products/no-such-product-at-all')).status).toBe(404);
  });

  it('lists active categories with public product counts, and category detail 404s when inactive', async () => {
    const s = await seedCatalog();
    const res = await get('/categories');
    expect(res.status).toBe(200);
    const listed = res.body.data.categories;
    expect(listed.map((c) => c.name)).not.toContain('Retired');
    expect(listed.find((c) => c.slug === s.electronics.slug)).toMatchObject({ name: 'Electronics', productCount: 2 });
    expect(listed.find((c) => c.slug === s.decor.slug)).toMatchObject({ productCount: 1 });

    const detail = await get(`/categories/${s.electronics.slug}`);
    expect(detail.status).toBe(200);
    expect(detail.body.data.category).toMatchObject({ name: 'Electronics' });
    expect((await get('/categories/retired')).status).toBe(404);
    void s;
  });

  it('serves public vendor listings and storefronts only for approved vendors that have live products', async () => {
    const s = await seedCatalog();
    const list = await get('/vendors');
    expect(list.status).toBe(200);
    const slugs = list.body.data.vendors.map((v) => v.slug);
    expect(slugs).toEqual(expect.arrayContaining([s.shopA.vendor.slug, s.shopB.vendor.slug]));
    expect(slugs).not.toContain(s.pendingShop.vendor.slug);
    expect(slugs).not.toContain(s.suspendedShop.vendor.slug);
    const aurora = list.body.data.vendors.find((v) => v.slug === s.shopA.vendor.slug);
    expect(aurora).toMatchObject({ productCount: 2, soldCount: 32 });
    expect(aurora.email).toBeUndefined();

    const store = await get(`/vendors/${s.shopA.vendor.slug}`);
    expect(store.status).toBe(200);
    expect(store.body.data.vendor).toMatchObject({ businessName: 'Aurora Audio', productCount: 2 });
    expect(store.body.data.products.map((p) => p.name).sort()).toEqual(['Aurora Bookshelf Speaker', 'Aurora Earbuds Pro']);
    expect((await get(`/vendors/${s.pendingShop.vendor.slug}`)).status).toBe(404);
    expect((await get(`/vendors/${s.suspendedShop.vendor.slug}`)).status).toBe(404);

    // An approved vendor with no live products is not listed publicly.
    const emptyShop = await createVendor({ businessName: 'Empty Approved Shop' });
    const listAfter = await get('/vendors');
    expect(listAfter.body.data.vendors.map((v) => v.slug)).not.toContain(emptyShop.vendor.slug);
  });

  it('suggests products by name/brand/tag and safely escapes regex metacharacters', async () => {
    await seedCatalog();
    const res = await get('/products/suggest?q=ear');
    expect(res.status).toBe(200);
    expect(res.body.data.suggestions.map((s) => s.name)).toContain('Aurora Earbuds Pro');
    expect(res.body.data.suggestions[0]).toMatchObject({ slug: expect.any(String), minPrice: expect.any(Number) });

    // Regex injection characters are treated literally and never throw.
    const injected = await get(`/products/suggest?q=${encodeURIComponent('.*(a+)+$[')}`);
    expect(injected.status).toBe(200);
    expect(injected.body.data.suggestions).toEqual([]);
    const empty = await get('/products/suggest?q=');
    expect(empty.body.data.suggestions).toEqual([]);
  });

  it('exposes public storefront settings without sensitive keys', async () => {
    const res = await get('/settings/public');
    expect(res.status).toBe(200);
    const settings = res.body.data.settings;
    expect(settings).toHaveProperty('platformName');
    expect(settings).toHaveProperty('freeShippingThreshold');
    expect(settings).not.toHaveProperty('defaultCommissionRate');
    expect(settings).not.toHaveProperty('_id');
    expect(JSON.stringify(res.body)).not.toMatch(/secret|password|razorpay/i);
  });

  it('does not allow unauthenticated writes to catalogue resources and returns a consistent 404 envelope', async () => {
    const s = await seedCatalog();
    const res = await request(app).post(`${API}/products`).send({ name: 'Hack', price: 1 });
    expect([401, 403, 404]).toContain(res.status);
    const missing = await get('/definitely-not-a-route');
    expect(missing.status).toBe(404);
    expect(missing.body).toMatchObject({ success: false, error: { code: 'ROUTE_NOT_FOUND' } });
    expect(missing.body.requestId).toBeTruthy();
    void s;
    void createUser;
    void post;
  });
});
