import { rateLimit } from 'express-rate-limit';
import env from '../config/env.js';

function limiter({ windowMs, limit, code, message }) {
  return rateLimit({
    windowMs,
    limit: env.RATE_LIMIT_DISABLED ? 1_000_000 : limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler(_req, res) {
      res.status(429).json({ success: false, error: { code, message } });
    },
  });
}

export const apiLimiter = limiter({
  windowMs: 15 * 60 * 1000,
  limit: 1000,
  code: 'RATE_LIMITED',
  message: 'Too many requests. Please try again later.',
});

export const authLimiter = limiter({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  code: 'AUTH_RATE_LIMITED',
  message: 'Too many authentication attempts. Please try again later.',
});

export const checkoutLimiter = limiter({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  code: 'CHECKOUT_RATE_LIMITED',
  message: 'Too many checkout attempts. Please wait before retrying.',
});

export const paymentLimiter = limiter({
  windowMs: 15 * 60 * 1000,
  limit: 80,
  code: 'PAYMENT_RATE_LIMITED',
  message: 'Too many payment requests. Please try again later.',
});
