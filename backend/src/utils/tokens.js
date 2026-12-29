import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import env from '../config/env.js';

export function signAccessToken(user) {
  return jwt.sign({ sub: String(user._id), role: user.role, typ: 'access' }, env.JWT_SECRET, {
    expiresIn: env.JWT_EXPIRES_IN,
    issuer: 'vendora',
    audience: 'vendora-web',
  });
}

export function verifyAccessToken(token) {
  return jwt.verify(token, env.JWT_SECRET, { issuer: 'vendora', audience: 'vendora-web' });
}

export function generateCsrfToken() {
  return crypto.randomBytes(32).toString('hex');
}

export function cookieOptions({ httpOnly }) {
  return {
    httpOnly,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAME_SITE,
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  };
}

export function setAuthCookies(res, token, csrfToken) {
  res.cookie(env.COOKIE_NAME, token, cookieOptions({ httpOnly: true }));
  res.cookie(env.CSRF_COOKIE_NAME, csrfToken, cookieOptions({ httpOnly: false }));
}

export function clearAuthCookies(res) {
  const base = { secure: env.COOKIE_SECURE, sameSite: env.COOKIE_SAME_SITE, path: '/' };
  res.clearCookie(env.COOKIE_NAME, { ...base, httpOnly: true });
  res.clearCookie(env.CSRF_COOKIE_NAME, { ...base, httpOnly: false });
}
