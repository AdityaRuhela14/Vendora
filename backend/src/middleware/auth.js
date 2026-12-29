import User from '../models/User.js';
import env from '../config/env.js';
import ApiError from '../utils/ApiError.js';
import { verifyAccessToken } from '../utils/tokens.js';

export function extractToken(req) {
  const header = req.headers.authorization;
  if (header?.startsWith('Bearer ')) return { token: header.slice(7).trim(), source: 'bearer' };
  if (req.cookies?.[env.COOKIE_NAME]) return { token: req.cookies[env.COOKIE_NAME], source: 'cookie' };
  return { token: null, source: null };
}

export async function resolveUserFromToken(token) {
  let payload;
  try {
    payload = verifyAccessToken(token);
  } catch {
    throw ApiError.unauthorized('Session is invalid or has expired', 'INVALID_TOKEN');
  }
  const user = await User.findById(payload.sub).select('+passwordHash');
  if (!user) throw ApiError.unauthorized('Account no longer exists', 'INVALID_TOKEN');
  if (user.status !== 'active') throw ApiError.forbidden('Your account has been suspended', 'ACCOUNT_SUSPENDED');
  return user;
}

export async function authenticate(req, _res, next) {
  try {
    const { token, source } = extractToken(req);
    if (!token) throw ApiError.unauthorized('Authentication required', 'UNAUTHENTICATED');
    const user = await resolveUserFromToken(token);
    // passwordHash is selected for the compare helper but must never travel further.
    user.passwordHash = undefined;
    req.user = user;
    req.authSource = source;
    next();
  } catch (error) {
    next(error);
  }
}

export async function optionalAuth(req, _res, next) {
  try {
    const { token } = extractToken(req);
    if (!token) return next();
    const user = await resolveUserFromToken(token);
    user.passwordHash = undefined;
    req.user = user;
    return next();
  } catch {
    return next();
  }
}
