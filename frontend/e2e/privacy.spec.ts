import { expect, test } from '@playwright/test';
import { gotoApp, mockAuthProviders } from './helpers.js';

test.beforeEach(async ({ page }) => {
  await mockAuthProviders(page);
});

test.describe('Privacy notice page', () => {
  test('renders all sections without authentication', async ({ page }) => {
    await gotoApp(page, '/privacy');
    await expect(page.getByRole('heading', { name: 'Privacy notice' })).toBeVisible();
    for (const section of [
      'Data we process',
      'Purposes and legal basis',
      'Third-party services',
      'Retention',
      'Your rights',
      'Security',
    ]) {
      await expect(page.getByRole('heading', { name: section })).toBeVisible();
    }
  });

  test('is linked from the login page and navigates there', async ({ page }) => {
    await gotoApp(page, '/');
    await page.getByRole('link', { name: 'Privacy notice' }).click();
    await expect(page).toHaveURL(/\/privacy/);
    await expect(page.getByRole('heading', { name: 'Privacy notice' })).toBeVisible();
  });
});
