import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './quality/browser',
  testMatch: '**/*.spec.mjs',
  use: {
    channel: 'chrome',
    serviceWorkers: 'block',
  },
});
