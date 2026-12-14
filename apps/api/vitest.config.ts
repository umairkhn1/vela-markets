import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    globalSetup: ['./tests/globalSetup.ts'],
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: 'file:./test.db',
      JWT_SECRET: 'test-secret-test-secret-1234567890',
      SANDBOX_WEBHOOK_SECRET: 'whsec_test_secret_value',
      REAL_TRADING_ENABLED: 'false',
      REAL_DEPOSITS_ENABLED: 'false',
      REAL_WITHDRAWALS_ENABLED: 'false',
      APP_URL: 'http://localhost:3000',
      API_URL: 'http://localhost:4000',
    },
    fileParallelism: false,
    testTimeout: 20000,
  },
});
