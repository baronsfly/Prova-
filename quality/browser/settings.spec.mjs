import { test, expect } from '@playwright/test';
import { servePackagedWeb } from './serve-web.mjs';

async function reopenAppSettings(page) {
  await page.reload();
  await page.locator('nav [data-view="settingsView"]').click();
  const app=page.locator('[data-settings-group="app"]');
  if (!(await app.evaluate(element=>element.open))) await app.locator('summary').first().click();
}

test('a new local profile can open Settings', async ({ context, page }) => {
  await servePackagedWeb(context);
  await page.goto('http://localhost');
  const settings = page.locator('#settingsView');
  await expect(settings).toBeHidden();
  await page.getByRole('navigation').locator('button[data-view="settingsView"]').click();
  await expect(settings.getByText('Account', { exact: true })).toBeVisible();
});

test('shared settings group owns display preferences and the logbook controls', async ({context,page}) => {
  await servePackagedWeb(context);
  await page.goto('http://localhost');
  await page.locator('nav [data-view="settingsView"]').click();
  await page.getByText('Account', {exact:true}).click();
  await expect(page.getByLabel('Name Surname')).toBeVisible();
  await expect(page.getByRole('button',{name:'Choose profile photo'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Sign in',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Sign up',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Forgot password',exact:true})).toBeVisible();
  await expect(page.locator('#crewDirectory, #refreshAirportsBtn, #cloudSignOutBtn, #equipmentPanel')).toHaveCount(0);
  await page.getByText('App Settings',{exact:true}).click();
  await page.getByLabel('Duration format').selectOption('decimal');
  await page.getByLabel('Date format').selectOption('iso');
  const roster = page.locator('[data-settings-group="roster"]');
  if (!(await roster.evaluate(element => element.open))) await roster.locator('summary').first().click();
  await page.getByText('Logbook Legislation',{exact:true}).click();
  await page.getByLabel('Regulatory profile').selectOption('FAA');
  await page.locator('nav [data-view="dashboardView"]').click();
  await expect(page.locator('#settingsSaveDialog')).toBeVisible();
  await page.locator('#settingsSaveYes').click();
  await expect(page.locator('#settingsSaveDialog')).toBeHidden();
  await expect(page.locator('#settingsView')).toBeHidden();
  await expect(page.locator('#dashboardView')).toBeVisible();
  await reopenAppSettings(page);
  await expect(page.getByLabel('Duration format')).toHaveValue('decimal');
  await expect(page.getByLabel('Date format')).toHaveValue('iso');
  if (!(await roster.evaluate(element => element.open))) await roster.locator('summary').first().click();
  await page.getByText('Logbook Legislation',{exact:true}).click();
  await expect(page.getByLabel('Regulatory profile')).toHaveValue('FAA');
});

test('submitting the Settings form asks for Yes and No keeps saved preferences', async ({ context, page }) => {
  await servePackagedWeb(context);
  await page.goto('http://localhost');
  await page.locator('nav [data-view="settingsView"]').click();
  await page.getByText('App Settings', { exact:true }).click();
  const format=page.getByLabel('Duration format');
  const previous=await format.inputValue();
  await format.selectOption(previous==='decimal'?'clock':'decimal');
  await page.locator('#appSettingsForm').evaluate(form=>form.requestSubmit());
  await expect(page.locator('#settingsSaveDialog')).toBeVisible();
  await page.locator('#settingsSaveNo').click();
  await reopenAppSettings(page);
  await expect(format).toHaveValue(previous);
});
