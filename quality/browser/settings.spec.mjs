import { test, expect } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const webRoot = fileURLToPath(new URL('../../Web/', import.meta.url));
const origin = 'http://localhost';

test('a new local profile can open Settings', async ({ context, page }) => {
  // Serve the packaged Web assets inside the isolated browser context.
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    const pathname = decodeURIComponent(url.pathname);
    const file = path.resolve(webRoot, '.' + (pathname === '/' ? '/index.html' : pathname));
    if (!file.startsWith(webRoot)) return route.abort();
    await route.fulfill({ path: file });
  });

  await page.goto(origin);
  const settings = page.locator('#settingsView');
  await expect(settings).toBeHidden();
  await page.getByRole('navigation').locator('button[data-view="settingsView"]').click();
  await expect(settings.getByText('Account Settings', { exact: true })).toBeVisible();
});
