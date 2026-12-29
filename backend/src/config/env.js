import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const repoRoot = path.resolve(backendRoot, '..');

// Load backend/.env first, then optional root .env. Existing process env always wins.
dotenv.config({ path: path.join(repoRoot, '.env'), quiet: true });
dotenv.config({ path: path.join(backendRoot, '.env'), quiet: true });

const bool = (defaultValue) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === '' ? defaultValue : ['true', '1', 'yes'].includes(v.toLowerCase())));

const rawSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  MONGODB_URI: z.string().optional(),
  REDIS_URL: z.string().default('redis://127.0.0.1:6379'),
  JWT_SECRET: z.string().optional(),
  JWT_EXPIRES_IN: z.string().default('7d'),
  COOKIE_NAME: z.string().default('vendora_session'),
  CSRF_COOKIE_NAME: z.string().default('vendora_csrf'),
  COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).default('lax'),
  COOKIE_SECURE: z.string().optional(),
  CLIENT_URL: z.string().url().default('http://localhost:5173'),
  CORS_ORIGINS: z.string().optional(),
  TRUST_PROXY: z.string().default('1'),
  LOG_LEVEL: z.string().default('info'),
  RAZORPAY_KEY_ID: z.string().optional().default(''),
  RAZORPAY_KEY_SECRET: z.string().optional().default(''),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional().default(''),
  PAYMENT_CURRENCY: z.string().default('INR'),
  STORAGE_DRIVER: z.enum(['local', 'cloudinary']).default('local'),
  CLOUDINARY_CLOUD_NAME: z.string().optional().default(''),
  CLOUDINARY_API_KEY: z.string().optional().default(''),
  CLOUDINARY_API_SECRET: z.string().optional().default(''),
  SMTP_HOST: z.string().optional().default(''),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_SECURE: bool(false),
  SMTP_USER: z.string().optional().default(''),
  SMTP_PASS: z.string().optional().default(''),
  EMAIL_FROM: z.string().default('Vendora <no-reply@vendora.test>'),
  UPLOAD_DIR: z.string().optional().default(''),
  ENABLE_SWEEPER: bool(true),
  INLINE_WORKERS: bool(false),
  RATE_LIMIT_DISABLED: bool(false),
});

const parsed = rawSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

const isProd = parsed.data.NODE_ENV === 'production';
const isTest = parsed.data.NODE_ENV === 'test';

const defaults = {
  JWT_SECRET: isTest
    ? 'vendora-test-jwt-secret-that-is-long-enough-1234567890'
    : isProd
      ? ''
      : 'vendora-dev-jwt-secret-change-me-please-1234567890',
  MONGODB_URI: isTest
    ? 'mongodb://127.0.0.1:27018/vendora_test?replicaSet=rs0'
    : 'mongodb://127.0.0.1:27018/vendora?replicaSet=rs0',
};

const env = {
  ...parsed.data,
  ...defaults,
  JWT_SECRET: parsed.data.JWT_SECRET || defaults.JWT_SECRET,
  MONGODB_URI: parsed.data.MONGODB_URI || defaults.MONGODB_URI,
  UPLOAD_DIR: parsed.data.UPLOAD_DIR || path.join(backendRoot, 'uploads'),
  COOKIE_SECURE: parsed.data.COOKIE_SECURE === undefined ? isProd : ['true', '1', 'yes'].includes(parsed.data.COOKIE_SECURE.toLowerCase()),
  isProd,
  isTest,
  isDev: parsed.data.NODE_ENV === 'development',
};

if (env.JWT_SECRET.length < 32) {
  console.error('JWT_SECRET must be at least 32 characters.');
  process.exit(1);
}
if (isProd && (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) && process.env.ALLOW_MISSING_PAYMENTS !== 'true') {
  console.warn('WARNING: Razorpay credentials are not configured. Payment endpoints will return a configuration error.');
}

env.corsOrigins = (env.CORS_ORIGINS || env.CLIENT_URL)
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

export default env;
