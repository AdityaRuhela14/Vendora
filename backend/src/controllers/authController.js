import User from '../models/User.js';
import Vendor from '../models/Vendor.js';
import ApiError from '../utils/ApiError.js';
import asyncHandler from '../utils/asyncHandler.js';
import { signAccessToken, generateCsrfToken, setAuthCookies, clearAuthCookies } from '../utils/tokens.js';
import { recordAudit } from '../services/auditService.js';

function authResponse(res, user, csrfToken, extra = {}) {
  const token = signAccessToken(user);
  setAuthCookies(res, token, csrfToken);
  return { user: user.toJSON(), csrfToken, ...extra };
}

export const register = asyncHandler(async (req, res) => {
  const { name, email, password } = req.valid.body;
  const existing = await User.findOne({ email }).lean();
  if (existing) throw ApiError.conflict('An account with this email already exists', 'EMAIL_TAKEN');
  const user = await User.create({ name, email, passwordHash: password, role: 'customer' });
  const csrfToken = generateCsrfToken();
  await recordAudit({ req, actor: user._id, actorRole: 'customer', action: 'auth.register', entityType: 'User', entityId: user._id });
  res.status(201).json({ success: true, data: authResponse(res, user, csrfToken) });
});

export const login = asyncHandler(async (req, res) => {
  const { email, password } = req.valid.body;
  const user = await User.findOne({ email }).select('+passwordHash');
  if (!user) throw ApiError.unauthorized('Invalid email or password', 'INVALID_CREDENTIALS');
  const ok = await user.comparePassword(password);
  if (!ok) throw ApiError.unauthorized('Invalid email or password', 'INVALID_CREDENTIALS');
  if (user.status !== 'active') throw ApiError.forbidden('Your account has been suspended', 'ACCOUNT_SUSPENDED');
  user.lastLoginAt = new Date();
  await user.save();
  const vendor = user.role === 'vendor' ? await Vendor.findOne({ user: user._id }).select('status').lean() : null;
  const csrfToken = generateCsrfToken();
  await recordAudit({ req, actor: user._id, actorRole: user.role, action: 'auth.login', entityType: 'User', entityId: user._id });
  res.json({ success: true, data: authResponse(res, user, csrfToken, { vendorStatus: vendor?.status || null }) });
});

export const logout = asyncHandler(async (req, res) => {
  if (req.user) {
    await recordAudit({ req, action: 'auth.logout', entityType: 'User', entityId: req.user._id });
  }
  clearAuthCookies(res);
  res.json({ success: true, data: { loggedOut: true } });
});

export const me = asyncHandler(async (req, res) => {
  const vendor = req.user.role === 'vendor' ? await Vendor.findOne({ user: req.user._id }).select('status businessName slug').lean() : null;
  res.json({
    success: true,
    data: {
      user: req.user.toJSON(),
      vendor: vendor ? { id: String(vendor._id), status: vendor.status, businessName: vendor.businessName, slug: vendor.slug } : null,
    },
  });
});

export const updateProfile = asyncHandler(async (req, res) => {
  const update = req.valid.body;
  const user = await User.findById(req.user._id);
  if (!user) throw ApiError.notFound('Account not found');
  if (update.name !== undefined) user.name = update.name;
  if (update.phone !== undefined) user.phone = update.phone;
  if (update.avatarUrl !== undefined) user.avatarUrl = update.avatarUrl;
  await user.save();
  await recordAudit({ req, action: 'user.profile_updated', entityType: 'User', entityId: user._id, metadata: { fields: Object.keys(update) } });
  res.json({ success: true, data: { user: user.toJSON() } });
});

export const changePassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.valid.body;
  const user = await User.findById(req.user._id).select('+passwordHash');
  if (!user) throw ApiError.notFound('Account not found');
  const ok = await user.comparePassword(currentPassword);
  if (!ok) throw ApiError.badRequest('Current password is incorrect', 'INVALID_CURRENT_PASSWORD');
  user.passwordHash = newPassword;
  await user.save();
  await recordAudit({ req, action: 'user.password_changed', entityType: 'User', entityId: user._id });
  const csrfToken = generateCsrfToken();
  res.json({ success: true, data: authResponse(res, user, csrfToken) });
});
