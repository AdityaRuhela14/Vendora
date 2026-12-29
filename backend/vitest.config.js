import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.js'],
    globalSetup: ['./tests/globalSetup.js'],
    setupFiles: ['./tests/setup.js'],
    // Integration tests share one MongoDB database and reset it between tests.
    fileParallelism: false,
    sequence: { concurrent: false },
    pool: 'forks',
    testTimeout: 30000,
    hookTimeout: 60000,
    reporters: ['default'],
  },
});
