import { describe, it, expect } from 'vitest';
import request from 'supertest';
import {
  app,
  API,
  get,
  post,
  patch,
  del,
  bearer,
  createUser,
  createVendor,
  createAdmin,
  createCategory,
  createProduct,
  createAddress,
  createPendingOrder,
  createPaidOrder,
  simulatePayment,
} from '../helpers.js';
import User from '../../src/models/User.js';
import Address from '../../src/models/Address.js';
import Order from '../../src/models/Order.js';
import Refund from '../../src/models/Refund.js';
import Dispute from '../../src/models/Dispute.js';
import AuditLog from '../../src/models/AuditLog.js';

const PNG_HEADER = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const fakePng = () => Buffer.concat([PNG_HEADER, Buffer.alloc(32, 1)]);

function registerAgent() {
  const agent = request.agent(app);
  return agent
    .post(`${API}/auth/register`)
    .send({ name: 'Security Tester', email: `sec-${Date.now()}-${Math.random().toString(16).slice(2)}@test.vendora`, password: 'Password@123' })
    .then((res) => ({ agent, csrf: res.body.data.csrfToken, user: res.body.data.user }));
}

describe('Security hardening', () => {
  it('sets defensive HTTP headers, hides the server fingerprint, and relaxes CSP only for API docs', async () => {
    const api = await get('/products');
    expect(api.status).toBe(200);
    expect(api.headers['x-powered-by']).toBeUndefined();
    expect(api.headers['x-content-type-options']).toBe('nosniff');
    expect(api.headers['x-frame-options']).toBe('SAMEORIGIN');
    expect(api.headers['referrer-policy']).toBe('no-referrer');
    expect(api.headers['cross-origin-resource-policy']).toBe('cross-origin');
    expect(api.headers['content-security-policy']).toContain("default-src 'self'");
    expect(api.headers['content-security-policy']).not.toContain('unsafe-eval');
    expect(api.headers['strict-transport-security']).toBeTruthy();
    expect(api.headers['x-request-id']).toBeTruthy();

    // Swagger UI needs its own inline-script policy, but the rest of the API keeps the strict one.
    const docsPage = await request(app).get('/api/docs/');
    expect(docsPage.status).toBe(200);
    expect(docsPage.headers['content-security-policy']).toContain("script-src 'self' 'unsafe-inline'");
    const spec = await request(app).get('/api/docs.json');
    expect(spec.status).toBe(200);
    expect(spec.body.openapi).toBe('3.0.3');
    expect(spec.body.components.securitySchemes).toHaveProperty('bearerAuth');
    expect(spec.body.components.securitySchemes).toHaveProperty('cookieAuth');
  });

  it('enforces a strict CORS allow-list with credentials for trusted origins only', async () => {
    const allowed = await get('/products').set('Origin', 'http://localhost:5173');
    expect(allowed.status).toBe(200);
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(allowed.headers['access-control-allow-credentials']).toBe('true');
    expect(allowed.headers['vary']).toContain('Origin');

    const secondAllowed = await get('/products').set('Origin', 'https://shop.vendora.test');
    expect(secondAllowed.headers['access-control-allow-origin']).toBe('https://shop.vendora.test');

    const denied = await get('/products').set('Origin', 'https://evil.example');
    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe('CORS_ORIGIN_DENIED');
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();

    // Preflight: allowed origin is told exactly which headers/methods are accepted.
    const preflight = await request(app)
      .options(`${API}/cart/items`)
      .set('Origin', 'http://localhost:5173')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'Content-Type, X-CSRF-Token');
    expect(preflight.status).toBe(204);
    expect(preflight.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(preflight.headers['access-control-allow-methods']).toContain('POST');
    expect(preflight.headers['access-control-allow-headers']).toContain('X-CSRF-Token');
    expect(preflight.headers['access-control-allow-headers']).not.toContain('X-Evil-Header');

    // Disallowed origin preflight is rejected.
    const badPreflight = await request(app).options(`${API}/cart/items`).set('Origin', 'https://evil.example').set('Access-Control-Request-Method', 'POST');
    expect(badPreflight.status).toBe(403);
  });

  it('blocks cookie-authenticated state changes without a matching CSRF token, while Bearer clients are unaffected', async () => {
    const category = await createCategory();
    const { vendor } = await createVendor();
    const { skus } = await createProduct({ vendor, category, price: 20000, stock: 5 });
    const skuId = String(skus[0]._id);
    const { agent, csrf } = await registerAgent();

    // Session cookie alone (as a browser would attach cross-site) is not enough.
    const noToken = await agent.post(`${API}/cart/items`).set('Origin', 'http://localhost:5173').send({ skuId, quantity: 1 });
    expect(noToken.status).toBe(403);
    expect(noToken.body.error.code).toBe('CSRF_INVALID');

    // A token that does not match the cookie is rejected.
    const wrongToken = await agent.post(`${API}/cart/items`).set('X-CSRF-Token', 'f'.repeat(64)).send({ skuId, quantity: 1 });
    expect(wrongToken.status).toBe(403);
    expect(wrongToken.body.error.code).toBe('CSRF_INVALID');

    // Attacker-controlled header/cookie pairs are still useless without the victim's cookie.
    const attackerPair = await request(app)
      .post(`${API}/cart/items`)
      .set('Cookie', `vendora_csrf=${csrf}`)
      .set('X-CSRF-Token', csrf)
      .send({ skuId, quantity: 1 });
    expect(attackerPair.status).toBe(401); // valid CSRF pair but no session → unauthenticated

    // Correct double-submit succeeds.
    const ok = await agent.post(`${API}/cart/items`).set('X-CSRF-Token', csrf).send({ skuId, quantity: 1 });
    expect(ok.status).toBe(201);
    expect(ok.body.data.cart.items).toHaveLength(1);

    // Safe methods never need a CSRF token.
    expect((await agent.get(`${API}/cart`)).status).toBe(200);

    // Logout is exempt so a user can always end their session.
    const logout = await agent.post(`${API}/auth/logout`);
    expect(logout.status).toBe(200);

    // The same write with a Bearer token (not sent automatically by browsers) is not CSRF-able.
    const user = await createUser();
    const viaBearer = await post('/cart/items', { skuId, quantity: 1 }, user);
    expect(viaBearer.status).toBe(201);

    // Webhooks authenticate by HMAC, not CSRF, and do not require a CSRF pair.
    const webhook = await request(app).post(`${API}/webhooks/razorpay`).set('Content-Type', 'application/json').set('X-Razorpay-Signature', 'bad').send('{}');
    expect(webhook.status).toBe(400);
    expect(webhook.body.error.code).toBe('INVALID_WEBHOOK_SIGNATURE');
  });

  it('resists NoSQL operator injection in auth, catalogue search and identifiers', async () => {
    const user = await createUser({ email: 'victim@test.vendora', password: 'Password@123' });

    // Operator objects in login are rejected by strict schema validation, never passed to Mongoose.
    const loginInjection = await request(app)
      .post(`${API}/auth/login`)
      .set('Content-Type', 'application/json')
      .send({ email: { $gt: '' }, password: { $gt: '' } });
    expect(loginInjection.status).toBe(400);
    expect(loginInjection.body.error.code).toBe('VALIDATION_ERROR');
    expect(loginInjection.headers['set-cookie']).toBeUndefined();

    const passwordAsRegex = await request(app).post(`${API}/auth/login`).send({ email: user.email, password: { $ne: null } });
    expect(passwordAsRegex.status).toBe(400);

    // JSON body with raw-typed operators can't sneak past via content-type confusion.
    const asString = await request(app).post(`${API}/auth/login`).set('Content-Type', 'application/json').send(`{"email":"${user.email}","password":"Password@123","role":{"$ne":null}}`);
    expect(asString.status).toBe(400); // strict schema rejects the extra key

    // Identifiers must be 24-hex ObjectIds: operator-like strings are rejected with 400.
    const badId = await get('/products?category[$ne]=none', null);
    expect(badId.status).toBe(200); // unknown filter key ignored by zod; never interpreted as an operator
    const reg = await registerAgent();
    const opInBody = await reg.agent.post(`${API}/cart/items`).set('X-CSRF-Token', reg.csrf).send({ skuId: { $ne: null }, quantity: 1 });
    expect(opInBody.status).toBe(400);
    expect(opInBody.body.error.code).toBe('VALIDATION_ERROR');
    const badAddressId = await post('/checkout', { addressId: { $gt: '' } }, user).set('Idempotency-Key', 'k-1234567890abcdef');
    expect(badAddressId.status).toBe(400);

    // Search terms containing operators/regex are treated as literal text (no injection, no crash).
    const category = await createCategory();
    const { vendor } = await createVendor();
    await createProduct({ vendor, category, name: 'NoSQL Honey Jar', price: 30000, stock: 3 });
    for (const payload of ['{$ne:null}', '$where: "this.name"', '.*', '[a-z]+', '((((((((a', '\\']) {
      const res = await get(`/products?search=${encodeURIComponent(payload)}`);
      expect(res.status, payload).toBe(200);
      expect(Array.isArray(res.body.data.products)).toBe(true);
      const suggestions = await get(`/products/suggest?q=${encodeURIComponent(payload)}`);
      expect(suggestions.status, payload).toBe(200);
    }
    const literal = await get('/products?search=Honey');
    expect(literal.body.data.products.map((p) => p.name)).toEqual(['NoSQL Honey Jar']);
  });

  it('ignores prototype-pollution payloads and mass-assignment attempts without contaminating objects', async () => {
    const payload = JSON.parse('{"name":"Proto User","email":"proto@test.vendora","password":"Password@123","__proto__":{"role":"admin","polluted":true},"constructor":{"prototype":{"admin":true}}}');
    const reg = await request(app).post(`${API}/auth/register`).send(payload);
    // Either rejected outright or safely stored as a plain customer — never elevated.
    expect([400, 201]).toContain(reg.status);
    expect({}.role).toBeUndefined();
    expect({}.polluted).toBeUndefined();
    if (reg.status === 201) {
      expect(reg.body.data.user.role).toBe('customer');
      const stored = await User.findOne({ email: 'proto@test.vendora' }).lean();
      expect(stored.role).toBe('customer');
      expect(stored.polluted).toBeUndefined();
    }

    // Mass assignment on profile update: role/status/balance-style fields are stripped or rejected.
    const user = await createUser();
    const update = await patch('/auth/me', { name: 'Renamed', role: 'admin', status: 'suspended', email: 'new@test.vendora' }, user);
    expect([200, 400]).toContain(update.status);
    const fresh = await User.findById(user._id).lean();
    expect(fresh.role).toBe('customer');
    expect(fresh.status).toBe('active');
    if (update.status === 200) expect(update.body.data.user.email).toBe(user.email);

    // Checkout ignores/refuses injected totals (strict schema).
    const category = await createCategory();
    const { vendor } = await createVendor();
    const { skus } = await createProduct({ vendor, category, price: 150000, stock: 4 });
    const customer = await createUser();
    const address = await createAddress(customer);
    await post('/cart/items', { skuId: String(skus[0]._id), quantity: 1 }, customer);
    const tampered = await post('/checkout', { addressId: String(address._id), grandTotal: 1, paymentStatus: 'paid' }, customer).set('Idempotency-Key', 'tamper-key-1234567890');
    expect(tampered.status).toBe(400);
    expect(await Order.countDocuments({})).toBe(0);
  });

  it('ACCEPTANCE: prevents IDOR across customer-owned resources (orders, payments, refunds, disputes, addresses)', async () => {
    const category = await createCategory();
    const { vendor } = await createVendor();
    const { skus } = await createProduct({ vendor, category, price: 90000, stock: 6 });
    const sku = skus[0];
    const alice = await createUser({ name: 'Alice Owner' });
    const mallory = await createUser({ name: 'Mallory Attacker' });
    const aliceAddress = await createAddress(alice);
    const malloryAddress = await createAddress(mallory);

    // Alice has a paid order and a pending order.
    const paid = await createPaidOrder({ user: alice, address: aliceAddress, sku, quantity: 1 });
    const pending = await createPendingOrder({ user: alice, address: aliceAddress, sku, quantity: 1 });
    const groupId = paid.groupIds[0];

    // --- Mallory cannot read, cancel, invoice, or get payment sessions for Alice's orders.
    expect((await get(`/orders/${paid.orderId}`, mallory)).status).toBe(404);
    expect((await get(`/orders/${paid.orderId}/invoice`, mallory)).status).toBe(404);
    expect((await get(`/orders/${pending.order.id}/payment-session`, mallory)).status).toBe(404);
    const cancel = await post(`/orders/${pending.order.id}/cancel`, {}, mallory);
    expect(cancel.status).toBe(404);
    expect((await get('/orders', mallory)).body.data.orders).toHaveLength(0);
    // Alice's orders are untouched.
    expect((await Order.findById(pending.order.id).lean()).status).toBe('pending_payment');

    // --- Mallory cannot verify or simulate Alice's payment (ownership is checked before confirmation).
    const pendingSim = await simulatePayment(alice, pending.checkout.providerOrderId, 'captured');
    const stealVerify = await post(
      '/payments/verify',
      { razorpay_order_id: pendingSim.razorpay_order_id, razorpay_payment_id: pendingSim.razorpay_payment_id, razorpay_signature: pendingSim.razorpay_signature },
      mallory,
    );
    expect(stealVerify.status).toBe(403);
    expect(stealVerify.body.error.code).toBe('PAYMENT_OWNERSHIP');
    expect((await Order.findById(pending.order.id).lean()).paymentStatus).toBe('pending');
    const stealSimulate = await post('/payments/test-simulate', { providerOrderId: pending.checkout.providerOrderId, outcome: 'captured' }, mallory);
    expect(stealSimulate.status).toBe(404);
    // Alice's own verification still works afterwards.
    const ownVerify = await post(
      '/payments/verify',
      { razorpay_order_id: pendingSim.razorpay_order_id, razorpay_payment_id: pendingSim.razorpay_payment_id, razorpay_signature: pendingSim.razorpay_signature },
      alice,
    );
    expect(ownVerify.status).toBe(200);

    // --- Refunds: Mallory cannot request a refund on Alice's order, nor see it in his list.
    const refundAsMallory = await post('/refunds', { orderId: paid.orderId, groupId, reasonCategory: 'cancel', reason: 'Attempting to redirect someone else’s refund' }, mallory);
    expect(refundAsMallory.status).toBe(404);
    expect(await Refund.countDocuments({})).toBe(0);
    expect((await get('/refunds', mallory)).body.data.refunds).toHaveLength(0);
    // Alice opens a refund; Mallory cannot read it via admin routes or approve it.
    const aliceRefund = await post('/refunds', { orderId: paid.orderId, groupId, reasonCategory: 'cancel', reason: 'Genuinely no longer needed' }, alice);
    expect(aliceRefund.status).toBe(201);
    const admin = await createAdmin();
    expect((await post(`/admin/refunds/${aliceRefund.body.data.refund.id}/approve`, {}, mallory)).status).toBe(403);
    expect((await get('/admin/refunds', mallory)).status).toBe(403);
    void admin;

    // --- Disputes: Mallory cannot open one on Alice's order or see Alice's disputes.
    const disputeAsMallory = await post('/disputes', { orderId: paid.orderId, groupId, subject: 'Not mine', description: 'Opening a dispute against an order I do not own at all.' }, mallory);
    expect(disputeAsMallory.status).toBe(404);
    expect(await Dispute.countDocuments({})).toBe(0);
    const aliceDispute = await post('/disputes', { orderId: paid.orderId, groupId, subject: 'Alice dispute', description: 'The item arrived with a scratch on the side panel.' }, alice);
    expect(aliceDispute.status).toBe(201);
    expect((await get('/disputes', mallory)).body.data.disputes).toHaveLength(0);
    expect((await get('/disputes', alice)).body.data.disputes).toHaveLength(1);

    // --- Addresses: Mallory cannot read, modify, delete or use Alice's address.
    const addressList = await get('/addresses', mallory);
    expect(addressList.body.data.addresses.map((a) => a.id)).toEqual([String(malloryAddress._id)]);
    const patchForeign = await patch(`/addresses/${aliceAddress._id}`, { city: 'Hacked' }, mallory);
    expect(patchForeign.status).toBe(404);
    const deleteForeign = await del(`/addresses/${aliceAddress._id}`, mallory);
    expect(deleteForeign.status).toBe(404);
    expect((await Address.findById(aliceAddress._id).lean()).city).toBe('Bengaluru');
    // Give Mallory a non-empty cart so address ownership is the check being exercised.
    expect((await post('/cart/items', { skuId: String(sku._id), quantity: 1 }, mallory)).status).toBe(201);
    const checkoutForeign = await post('/checkout', { addressId: String(aliceAddress._id) }, mallory).set('Idempotency-Key', 'foreign-address-123456');
    expect(checkoutForeign.status).toBe(400);
    expect(checkoutForeign.body.error.code).toBe('INVALID_ADDRESS');

    // --- Wallet/notifications are per-user.
    const notes = await get('/notifications', mallory);
    expect(notes.status).toBe(200);
    expect(notes.body.data.notifications.every((n) => n.user === undefined || n.user === String(mallory._id))).toBe(true);
    expect(notes.body.data.notifications).toHaveLength(0);

    // Audit log entries from Mallory's forbidden attempts did not get created as successful actions.
    expect(await AuditLog.countDocuments({ actor: mallory._id, action: /refund\.(requested|approved)/ })).toBe(0);
  });

  it('validates uploaded images by MIME type AND file magic bytes, and scopes storage folders by role', async () => {
    const customer = await createUser();
    const { vendorUser } = await createVendor();
    const admin = await createAdmin();

    const upload = (user, buffer, filename, contentType, folder) => {
      const req = request(app).post(`${API}/uploads`).set('Authorization', bearer(user));
      if (folder !== undefined) req.field('folder', folder);
      return req.attach('images', buffer, { filename, contentType });
    };

    // Text disguised as a PNG (valid MIME header, wrong bytes) is rejected by magic-byte inspection.
    const disguised = await upload(customer, Buffer.from('this is definitely not an image at all'), 'evil.png', 'image/png');
    expect(disguised.status).toBe(400);
    expect(disguised.body.error.code).toBe('INVALID_UPLOAD_CONTENT');

    // SVG (script-capable) is rejected at the MIME filter.
    const svg = await upload(customer, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), 'x.svg', 'image/svg+xml');
    expect(svg.status).toBe(400);
    expect(svg.body.error.code).toBe('INVALID_UPLOAD_TYPE');

    // No files at all.
    const none = await post('/uploads', {}, customer);
    expect(none.status).toBe(400);
    expect(none.body.error.code).toBe('NO_FILES');

    // Valid PNG bytes are accepted; customers are forced into the avatars folder regardless of requested folder
    // (including traversal attempts), and vendors into products.
    const okCustomer = await upload(customer, fakePng(), 'avatar.png', 'image/png', '../../products');
    expect(okCustomer.status).toBe(201);
    expect(okCustomer.body.data.images).toHaveLength(1);
    const avatar = okCustomer.body.data.images[0];
    expect(avatar.url).toMatch(/^\/uploads\/avatars\/[a-f0-9-]+\.png$/);
    expect(avatar.publicId).toMatch(/^local:avatars\//);
    // The stored file is served with nosniff + cross-origin resource policy.
    const fetchStored = await request(app).get(avatar.url);
    expect(fetchStored.status).toBe(200);
    expect(fetchStored.headers['x-content-type-options']).toBe('nosniff');
    expect(fetchStored.headers['content-type']).toMatch(/image\/png/);

    const okVendor = await upload(vendorUser, fakePng(), 'product.png', 'image/png', 'avatars');
    expect(okVendor.status).toBe(201);
    expect(okVendor.body.data.images[0].url).toMatch(/^\/uploads\/products\//);
    const okAdmin = await upload(admin, fakePng(), 'category.png', 'image/png', 'categories');
    expect(okAdmin.body.data.images[0].url).toMatch(/^\/uploads\/categories\//);
    // Unknown folders are never used as paths.
    const unknownFolder = await upload(admin, fakePng(), 'x.png', 'image/png', '..%2F..%2Fetc');
    expect(unknownFolder.body.data.images[0].url).toMatch(/^\/uploads\/products\//);

    // JPEG and WebP magic numbers are also recognised.
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(20, 2)]);
    expect((await upload(vendorUser, jpeg, 'photo.jpg', 'image/jpeg')).status).toBe(201);
    const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(16)]);
    expect((await upload(vendorUser, webp, 'photo.webp', 'image/webp')).status).toBe(201);

    // Too many files (limit is 6) is rejected by multer.
    const seven = request(app).post(`${API}/uploads`).set('Authorization', bearer(vendorUser));
    for (let i = 0; i < 7; i += 1) seven.attach('images', fakePng(), { filename: `p${i}.png`, contentType: 'image/png' });
    const tooMany = await seven;
    expect(tooMany.status).toBe(400);
    expect(tooMany.body.error.code).toBe('UPLOAD_ERROR');

    // Unauthenticated uploads are refused.
    const anon = await request(app).post(`${API}/uploads`).attach('images', fakePng(), { filename: 'a.png', contentType: 'image/png' });
    expect([401, 403]).toContain(anon.status);
    // The dummy PNG signature buffer is not a real image but never reaches storage under a non-image extension.
    const extMismatch = await upload(vendorUser, Buffer.from('plain text body with no magic number'), 'notes.txt', 'image/jpeg');
    expect(extMismatch.status).toBe(400);
    expect(extMismatch.body.error.code).toBe('INVALID_UPLOAD_CONTENT');
  });

  it('rejects oversized JSON bodies with 413 and does not leak stack traces in API errors', async () => {
    const huge = JSON.stringify({ email: 'a@b.test', password: 'x'.repeat(1_200_000) });
    const res = await request(app).post(`${API}/auth/login`).set('Content-Type', 'application/json').send(huge);
    expect(res.status).toBe(413);
    expect(res.body.success).toBe(false);
    expect(JSON.stringify(res.body)).not.toMatch(/node_modules|at Object\.|at Layer/);

    const notFound = await get('/no-such-endpoint');
    expect(notFound.status).toBe(404);
    expect(JSON.stringify(notFound.body)).not.toContain('stack');
    expect(notFound.body.requestId).toBeTruthy();

    const invalidJson = await request(app).post(`${API}/auth/login`).set('Content-Type', 'application/json').send('{"email": ');
    expect(invalidJson.status).toBe(400);
    expect(JSON.stringify(invalidJson.body)).not.toMatch(/node_modules|at Object\.|at Layer/);
  });
});
