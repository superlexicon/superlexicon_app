import { expect, test } from '@playwright/test';
import { noFailure, okCheck, reportWhenDone, reportWhenThere } from './checks';

test('the page of an installed app takes over, and answers its checks (AC3, AC4, AC8)', async ({ page }) => {
  // The checks of the store install LexiComm by GET (12-get). The tests start from nothing, each in a browser profile of its own.
  await page.goto('/?diag');
  await page.waitForLoadState('domcontentloaded');
  await reportWhenDone(page, '9-baseline');

  // The host document of the app, at the address the preview server answers with it.
  await page.goto('/app.html?app=telephony&diag');
  await page.waitForLoadState('domcontentloaded');
  const report = await reportWhenThere(page, 'H5-links');
  noFailure(report);
  okCheck(report, 'H1-app');
  okCheck(report, 'H4-policy');
  okCheck(report, 'H5-links');
  expect(report.checks.find((check) => check.id === 'H2-installed')?.text ?? '', report.text).toContain('installed as v');
});
