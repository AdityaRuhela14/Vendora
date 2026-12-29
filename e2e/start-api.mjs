/**
 * Boots the API for the Playwright suite.
 *
 *   1. Drops the dedicated E2E database for a deterministic run.
 *   2. Runs the regular seed script against it (categories, settings, demo vendors, coupons).
 *   3. Starts the real server (src/server.js) with the mock payment provider.
 *
 * The mock provider is test-only: backend/src/services/payments/provider.js refuses to
 * enable it when NODE_ENV=production. The database name must end in `_e2e` so a
 * misconfigured invocation can never point at the development database.
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';

const here = path.dirname(fileURLToPath(import.meta.url));
const backendDir = path.resolve(here, '../backend');
const mongoUri = process.env.E2E_MONGODB_URI || 'mongodb://127.0.0.1:27018/vendora_e2e?replicaSet=rs0';
const dbName = new URL(mongoUri.replace('mongodb://', 'http://')).pathname.replace(/^\//, '');

if (!dbName.endsWith('_e2e')) {
  console.error(`Refusing to run E2E against database "${dbName}" (name must end with _e2e).`);
  process.exit(1);
}

process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = mongoUri;
process.env.REDIS_URL = process.env.E2E_REDIS_URL || 'redis://127.0.0.1:6379/2';
process.env.PORT = process.env.E2E_API_PORT || '4000';
process.env.PAYMENT_TEST_DRIVER = 'mock';
process.env.RATE_LIMIT_DISABLED = 'true';
process.env.INLINE_WORKERS = 'false';
process.env.ENABLE_SWEEPER = 'false';
process.env.CLIENT_URL = process.env.E2E_BASE_URL || 'http://localhost:5173';
process.env.CORS_ORIGINS = process.env.CLIENT_URL;
process.env.APP_BASE_URL = process.env.CLIENT_URL;
process.env.LOG_LEVEL = 'warn';

console.log(`[e2e] Resetting database ${dbName} …`);
await mongoose.connect(mongoUri);
await mongoose.connection.dropDatabase();
await mongoose.disconnect();

console.log('[e2e] Seeding demo marketplace …');
const seed = spawnSync(process.execPath, ['scripts/seed.js'], {
  cwd: backendDir,
  env: process.env,
  stdio: 'inherit',
});
if (seed.status !== 0) {
  console.error('[e2e] Seeding failed.');
  process.exit(seed.status ?? 1);
}

console.log('[e2e] Starting API with mock payment provider …');
await import('../backend/src/server.js');
