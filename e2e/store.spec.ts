import { expect, test } from '@playwright/test';
import { noFailure, okCheck, reportWhenDone } from './checks';

test('the store lists the catalog, and its checks pass', async ({ page }) => {
  await page.goto('/?diag');
  await page.waitForLoadState('domcontentloaded');

  // The checks of the store (AC1, AC2, AC4, AC7 to AC8), ended by their baseline numbers.
  const report = await reportWhenDone(page, '9-baseline');
  noFailure(report);
  okCheck(report, '11-store');
  okCheck(report, '12-get');
  okCheck(report, '18-links');

  // The list is the client's storefront's: one article per app of the catalog, at the size of the window.
  const layout = await page.evaluate(() => ({
    cards: document.querySelectorAll('#store article').length,
    page: document.documentElement.scrollWidth,
    window: window.innerWidth,
  }));
  expect(layout.cards).toBe(22);
  expect(layout.page).toBeLessThanOrEqual(layout.window);
});

test('a link that leaves the app gets the notice, and the page stays (D25)', async ({ page }) => {
  await page.goto('/');
  // The storefront's own link to GitHub, pressed as a person presses it: the checks of the app
  // click one by code, on an address that does not exist.
  const link = page.locator('#store a[href^="https://github.com/"]').first();
  await expect(link).toBeVisible();
  const newWindow = page.waitForEvent('popup', { timeout: 2_000 }).catch(() => null);
  await link.click();
  await expect(page.locator('#slx-outside-link-notice')).toContainText('This app does not open addresses outside it.');
  expect(await newWindow, 'a new window opened').toBeNull();
  expect(new URL(page.url()).pathname).toBe('/');
});
