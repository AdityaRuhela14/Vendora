import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end suite.
 *
 * Playwright starts an isolated stack:
 *  - API on :4000 using the `vendora_e2e` database (dropped + re-seeded on start) and the
 *    test-only mock payment provider (`PAYMENT_TEST_DRIVER=mock`, refused in production).
 *  - Web app on :5173 (Vite dev server) proxying /api, /uploads and /socket.io to the API.
 *
 * Prerequisites: MongoDB replica set on 127.0.0.1:27018 and Redis on 127.0.0.1:6379.
 * Ports 4000 and 5173 must be free (stop `npm run dev` before running `npm run test:e2e`).
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  expect: { timeout: 12_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : [['list'], ['html', { open: 'never' }]],
  outputDir: 'test-results',
  use: {
    baseURL: process.env.E2E_BASE_URL || 'http://localhost:5173',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1360, height: 900 } } }],
  webServer: [
    {
      command: 'node e2e/start-api.mjs',
      url: 'http://localhost:4000/health',
      reuseExistingServer: false,
      timeout: 120_000,
      stdout: 'pipe',
      stderr: 'pipe',
      env: {
        E2E_MONGODB_URI: process.env.E2E_MONGODB_URI || 'mongodb://127.0.0.1:27018/vendora_e2e?replicaSet=rs0',
        E2E_REDIS_URL: process.env.E2E_REDIS_URL || 'redis://127.0.0.1:6379/2',
      },
    },
    {
      command: 'npm run dev -w frontend',
      url: 'http://localhost:5173',
      reuseExistingServer: false,
      timeout: 120_000,
      stdout: 'pipe',
      stderr: 'pipe',
      env: {
        VITE_API_TARGET: process.env.E2E_API_URL || 'http://localhost:4000',
        VITE_PORT: '5173',
      },
    },
  ],
});
