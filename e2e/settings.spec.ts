import { expect, test } from '@playwright/test';
import { noFailure, okCheck, reportWhenDone } from './checks';

test('the walk of Settings: three readings, and no new build (AC7)', async ({ page }) => {
  await page.goto('/settings?diag');
  await page.waitForLoadState('domcontentloaded');

  const report = await reportWhenDone(page, '15-switch');
  noFailure(report);
  const readings = report.checks.filter((check) => check.id === '15-settings');
  expect(readings, report.text).toHaveLength(3);
  for (const reading of readings) expect(reading.mark, reading.text).toBe('ok');
  expect(okCheck(report, '15-switch').text).toContain('one build');
});
