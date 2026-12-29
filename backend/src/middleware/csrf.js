import crypto from 'node:crypto';
import env from '../config/env.js';
import ApiError from '../utils/ApiError.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
// Login/register establish a new session, so no pre-existing CSRF cookie can exist yet.
// Webhooks use HMAC signature verification instead and are mounted before this middleware.
const EXEMPT_PATHS = new Set(['/auth/login', '/auth/register', '/auth/logout']);

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Double-submit CSRF protection for cookie-authenticated requests.
 * Bearer-token clients are not vulnerable to CSRF because browsers never attach
 * Authorization headers automatically.
 */
export function csrfProtection(req, _res, next) {
  if (SAFE_METHODS.has(req.method)) return next();
  if (req.headers.authorization?.startsWith('Bearer ')) return next();

  const path = (req.originalUrl.split('?')[0] || '').replace(/^\/api\/v1/, '');
  if (EXEMPT_PATHS.has(path)) return next();

  const cookieToken = req.cookies?.[env.CSRF_COOKIE_NAME];
  const headerToken = req.headers['x-csrf-token'];
  const sessionCookie = req.cookies?.[env.COOKIE_NAME];

  // Unauthenticated state-changing calls (other than exempted auth routes) must carry a CSRF pair.
  if (!cookieToken || !headerToken || !safeEqual(cookieToken, headerToken)) {
    return next(ApiError.forbidden('CSRF token missing or invalid', 'CSRF_INVALID'));
  }
  if (sessionCookie && !cookieToken) {
    return next(ApiError.forbidden('CSRF token missing or invalid', 'CSRF_INVALID'));
  }
  return next();
}

export default csrfProtection;
