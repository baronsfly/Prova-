import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './quality/browser',
  testMatch: '**/*.spec.mjs',
  fullyParallel: false,
  workers: 1,
  use: {
    channel: 'chrome',
    serviceWorkers: 'block',
  },
});
