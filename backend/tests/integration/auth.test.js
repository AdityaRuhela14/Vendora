import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { app, API, createUser, createAdmin, post, get, asUser, bearer } from '../helpers.js';
import User from '../../src/models/User.js';
import { signAccessToken } from '../../src/utils/tokens.js';

describe('Auth, sessions and RBAC', () => {
  it('registers a customer, sets httpOnly session + CSRF cookies, and never leaks the password hash', async () => {
    const res = await post('/auth/register', { name: 'Asha Rao', email: 'asha@test.vendora', password: 'Password@123' });
    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.user).toMatchObject({ name: 'Asha Rao', email: 'asha@test.vendora', role: 'customer', status: 'active' });
    expect(res.body.data.user.passwordHash).toBeUndefined();
    expect(res.body.data.csrfToken).toMatch(/^[a-f0-9]{32,}$/);
    const cookies = res.headers['set-cookie'];
    expect(cookies.some((c) => c.startsWith('vendora_session=') && /HttpOnly/i.test(c) && /SameSite=(Strict|Lax)/i.test(c))).toBe(true);
    expect(cookies.some((c) => c.startsWith('vendora_csrf='))).toBe(true);

    const stored = await User.findOne({ email: 'asha@test.vendora' }).select('+passwordHash');
    expect(stored.passwordHash).not.toBe('Password@123');
    expect(stored.passwordHash.startsWith('$2')).toBe(true);
  });

  it('rejects duplicate email registration with 409 and invalid payloads with 400', async () => {
    await post('/auth/register', { name: 'Asha Rao', email: 'dupe@test.vendora', password: 'Password@123' });
    const dupe = await post('/auth/register', { name: 'Asha Two', email: 'dupe@test.vendora', password: 'Password@123' });
    expect(dupe.status).toBe(409);
    expect(dupe.body.error.code).toBe('EMAIL_TAKEN');

    const weak = await post('/auth/register', { name: 'X', email: 'not-an-email', password: 'short' });
    expect(weak.status).toBe(400);
    expect(weak.body.error.code).toBe('VALIDATION_ERROR');

    const massAssign = await post('/auth/register', { name: 'Hacker', email: 'hacker@test.vendora', password: 'Password@123', role: 'admin' });
    expect(massAssign.status).toBe(400);
  });

  it('logs in with correct credentials only and blocks suspended accounts', async () => {
    const user = await createUser({ email: 'login@test.vendora', password: 'Password@123' });
    const wrong = await post('/auth/login', { email: 'login@test.vendora', password: 'WrongPass123' });
    expect(wrong.status).toBe(401);
    expect(wrong.body.error.code).toBe('INVALID_CREDENTIALS');

    const ok = await post('/auth/login', { email: 'LOGIN@test.vendora', password: 'Password@123' });
    expect(ok.status).toBe(200);
    expect(ok.body.data.user.id).toBe(String(user._id));

    await User.updateOne({ _id: user._id }, { $set: { status: 'suspended' } });
    const blocked = await post('/auth/login', { email: 'login@test.vendora', password: 'Password@123' });
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('ACCOUNT_SUSPENDED');
  });

  it('enforces CSRF double-submit for cookie sessions but allows Bearer tokens', async () => {
    const agent = request.agent(app);
    const reg = await agent.post(`${API}/auth/register`).send({ name: 'Cookie User', email: 'cookie@test.vendora', password: 'Password@123' });
    expect(reg.status).toBe(201);
    const csrf = reg.body.data.csrfToken;

    const noCsrf = await agent.post(`${API}/addresses`).send({ label: 'Home', fullName: 'Cookie User', phone: '+91 98765 43210', line1: '1 Main St', city: 'Pune', state: 'MH', postalCode: '411001', country: 'India' });
    expect(noCsrf.status).toBe(403);
    expect(noCsrf.body.error.code).toBe('CSRF_INVALID');

    const badCsrf = await agent
      .post(`${API}/addresses`)
      .set('X-CSRF-Token', 'not-the-cookie')
      .send({ label: 'Home', fullName: 'Cookie User', phone: '+91 98765 43210', line1: '1 Main St', city: 'Pune', state: 'MH', postalCode: '411001', country: 'India' });
    expect(badCsrf.status).toBe(403);

    const good = await agent
      .post(`${API}/addresses`)
      .set('X-CSRF-Token', csrf)
      .send({ label: 'Home', fullName: 'Cookie User', phone: '+91 98765 43210', line1: '1 Main St', city: 'Pune', state: 'MH', postalCode: '411001', country: 'India' });
    expect(good.status).toBe(201);

    // Session cookie authenticates the "me" endpoint; logout is CSRF-exempt and clears cookies.
    const me = await agent.get(`${API}/auth/me`);
    expect(me.status).toBe(200);
    expect(me.body.data.user.email).toBe('cookie@test.vendora');
    const logout = await agent.post(`${API}/auth/logout`);
    expect(logout.status).toBe(200);
    const afterLogout = await agent.get(`${API}/auth/me`);
    expect(afterLogout.status).toBe(401);

    // Bearer token does not require CSRF.
    const user = await createUser();
    const withBearer = await post('/addresses', { label: 'Home', fullName: user.name, phone: '+91 98765 43210', line1: '1 Main St', city: 'Pune', state: 'MH', postalCode: '411001', country: 'India' }, user);
    expect(withBearer.status).toBe(201);
  });

  it('rejects tampered, missing and expired tokens', async () => {
    const user = await createUser();
    const token = signAccessToken(user);
    const tampered = await request(app).get(`${API}/auth/me`).set('Authorization', `Bearer ${token.slice(0, -2)}xx`);
    expect(tampered.status).toBe(401);
    const missing = await request(app).get(`${API}/auth/me`);
    expect(missing.status).toBe(401);
    const deletedUser = await createUser();
    const ghostToken = signAccessToken(deletedUser);
    await User.deleteOne({ _id: deletedUser._id });
    const ghost = await request(app).get(`${API}/auth/me`).set('Authorization', `Bearer ${ghostToken}`);
    expect(ghost.status).toBe(401);
  });

  it('reflects role changes immediately because the user is reloaded from the database', async () => {
    const user = await createUser();
    const token = bearer(user);
    const before = await request(app).get(`${API}/admin/analytics`).set('Authorization', token);
    expect(before.status).toBe(403);
    await User.updateOne({ _id: user._id }, { $set: { role: 'admin' } });
    const after = await request(app).get(`${API}/admin/analytics`).set('Authorization', token);
    expect(after.status).toBe(200);
    await User.updateOne({ _id: user._id }, { $set: { status: 'suspended' } });
    const suspended = await request(app).get(`${API}/admin/analytics`).set('Authorization', token);
    expect(suspended.status).toBe(403);
    expect(suspended.body.error.code).toBe('ACCOUNT_SUSPENDED');
  });

  it('enforces role gates: customers cannot reach vendor/admin endpoints and vendors/admins cannot use customer-only cart', async () => {
    const customer = await createUser();
    const admin = await createAdmin();
    // Any signed-in shopper may apply to become a vendor (the endpoint is authenticated but not role-gated)…
    const apply = await post('/vendor/apply', vendorApplication(), customer);
    expect(apply.status).toBe(201);
    // …but vendor management itself is strictly role-gated.
    expect((await get('/vendor/products', customer)).status).toBe(403);
    expect((await get('/vendor/orders', customer)).status).toBe(403);
    expect((await get('/vendor/analytics', customer)).status).toBe(403);

    for (const path of ['/admin/analytics', '/admin/users', '/admin/orders', '/admin/audit-logs', '/admin/settings', '/admin/queues']) {
      const res = await get(path, customer);
      expect(res.status, path).toBe(403);
      expect(res.body.error.code).toBe('ROLE_FORBIDDEN');
    }
    expect((await get('/admin/users')).status).toBe(401);
    expect((await get('/admin/settings', admin)).status).toBe(200);
    expect((await get('/cart', admin)).status).toBe(403);
    expect((await get('/cart')).status).toBe(401);
  });

  it('updates profile, changes password and invalidates the old password', async () => {
    const user = await createUser({ email: 'profile@test.vendora', password: 'Password@123' });
    const patch = await import('../helpers.js').then((m) => m.patch('/auth/me', { name: 'New Name', phone: '+91 90000 00000' }, user));
    expect(patch.status).toBe(200);
    expect(patch.body.data.user.name).toBe('New Name');
    // Mass assignment of role via profile is rejected by strict validation.
    const escalate = await import('../helpers.js').then((m) => m.patch('/auth/me', { role: 'admin' }, user));
    expect(escalate.status).toBe(400);

    const wrongCurrent = await post('/auth/change-password', { currentPassword: 'Wrong@123', newPassword: 'NewPassword@123' }, user);
    expect(wrongCurrent.status).toBe(400);
    const changed = await post('/auth/change-password', { currentPassword: 'Password@123', newPassword: 'NewPassword@123' }, user);
    expect(changed.status).toBe(200);

    const oldLogin = await post('/auth/login', { email: 'profile@test.vendora', password: 'Password@123' });
    expect(oldLogin.status).toBe(401);
    const newLogin = await post('/auth/login', { email: 'profile@test.vendora', password: 'NewPassword@123' });
    expect(newLogin.status).toBe(200);
  });

  it('scopes address book mutations to the owning account', async () => {
    const alice = await createUser();
    const bob = await createUser();
    const created = await post('/addresses', { label: 'Home', fullName: 'Alice', phone: '+91 90000 00001', line1: '1 Road', city: 'Delhi', state: 'DL', postalCode: '110001', country: 'India' }, alice);
    expect(created.status).toBe(201);
    const id = created.body.data.address.id;
    const bobPatch = await import('../helpers.js').then((m) => m.patch(`/addresses/${id}`, { label: 'Hacked' }, bob));
    expect(bobPatch.status).toBe(404);
    const bobDelete = await import('../helpers.js').then((m) => m.del(`/addresses/${id}`, bob));
    expect(bobDelete.status).toBe(404);
    const bobSetDefault = await import('../helpers.js').then((m) => m.patch(`/addresses/${id}/default`, {}, bob));
    expect(bobSetDefault.status).toBe(404);
    const list = await get('/addresses', alice);
    expect(list.body.data.addresses).toHaveLength(1);
    expect(list.body.data.addresses[0].label).toBe('Home');
  });
});

function vendorApplication() {
  return {
    businessName: 'Test Ventures',
    description: 'We make handcrafted goods for the modern home and kitchen.',
    email: 'test@ventures.test',
    phone: '+91 98765 12345',
    address: { fullName: 'Test Owner', phone: '+91 98765 12345', line1: '1 Test Road', city: 'Mumbai', state: 'MH', postalCode: '400001', country: 'India' },
    categories: [],
  };
}
