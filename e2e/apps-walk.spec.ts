import { expect, test } from '@playwright/test';
import { noFailure, okCheck, reportWhenDone } from './checks';

// The walk goes through the page of every app of the catalog: more than the default timeout.
test('the walk of the apps: GET, OPEN and "← Store" on every app of the catalog', async ({ page }) => {
  test.setTimeout(420_000);
  await page.goto('/?diag=apps');
  await page.waitForLoadState('domcontentloaded');

  // The store's own checks run first; then the walk, page by page. Its report is on the last page
  // of the store, as one line per check without the questions: the count of the apps ends it.
  const report = await reportWhenDone(page, 'in one build, by presses on GET, OPEN', 360_000);
  noFailure(report);
  okCheck(report, '17-store');

  // How many apps came on screen.
  const counts = report.checks.filter((check) => check.id === '17-apps' && check.text.includes('in one build'));
  expect(counts, report.text).toHaveLength(1);
  expect(counts[0]?.mark, report.text).toBe('ok');
  expect(counts[0]?.text, report.text).toContain('22 of 22');

  // One line per app: on screen, the policy out of its way, and the notice for a link that leaves the app.
  const lines = report.checks.filter((check) => check.id === '17-apps' && !check.text.includes('in one build'));
  expect(lines, report.text).toHaveLength(22);
  for (const line of lines) {
    expect(line.mark, line.text).toBe('ok');
    expect(line.text).toMatch(/on screen \d+ ms after its page began · the policy refused nothing · a link that leaves the app: answered with a notice/);
  }
});
