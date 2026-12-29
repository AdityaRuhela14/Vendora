/**
 * Per-file test setup. Environment variables are assigned BEFORE any application
 * module is imported, because the env module reads process.env at import time.
 */
process.env.NODE_ENV = 'test';
process.env.RATE_LIMIT_DISABLED = 'true';
process.env.ENABLE_SWEEPER = 'false';
process.env.INLINE_WORKERS = 'false';
process.env.LOG_LEVEL = 'silent';
// Never inherit the developer's .env database: tests always use a dedicated *_test database.
process.env.MONGODB_URI = process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27018/vendora_test?replicaSet=rs0';
process.env.REDIS_URL = process.env.TEST_REDIS_URL || 'redis://127.0.0.1:6379/1';
// Clearly-labelled test credentials for the non-production payment test driver.
process.env.PAYMENT_TEST_DRIVER = 'mock';
process.env.RAZORPAY_KEY_ID = process.env.RAZORPAY_KEY_ID || 'rzp_test_vendora_mock';
process.env.RAZORPAY_KEY_SECRET = process.env.RAZORPAY_KEY_SECRET || 'test_razorpay_key_secret_vendora';
process.env.RAZORPAY_WEBHOOK_SECRET = process.env.RAZORPAY_WEBHOOK_SECRET || 'test_razorpay_webhook_secret_vendora';
// Deterministic CORS allow-list and an isolated temporary directory for local uploads.
process.env.CORS_ORIGINS = 'http://localhost:5173,https://shop.vendora.test';
process.env.STORAGE_DRIVER = 'local';
process.env.NODE_ENV = 'test';

import os from 'node:os';
import path from 'node:path';
import { beforeAll, afterAll, beforeEach } from 'vitest';
process.env.UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(os.tmpdir(), 'vendora-test-uploads');

beforeAll(async () => {
  const [{ connectDB }, models, helpers] = await Promise.all([
    import('../src/config/db.js'),
    import('../src/models/index.js'),
    import('./helpers.js'),
  ]);
  await connectDB();
  // Make sure every unique index used by concurrency tests exists before tests run.
  await Promise.all(Object.values(models.default).map((model) => model.init()));
  void helpers;
});

beforeEach(async () => {
  const helpers = await import('./helpers.js');
  await helpers.clearDatabase();
  helpers.resetPaymentDouble();
});

afterAll(async () => {
  const { closeQueues } = await import('../src/jobs/queues.js');
  const { closeRedis } = await import('../src/config/redis.js');
  const { disconnectDB } = await import('../src/config/db.js');
  await closeQueues().catch(() => {});
  await closeRedis().catch(() => {});
  await disconnectDB().catch(() => {});
});
