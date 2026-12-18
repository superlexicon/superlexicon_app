import { expect, type Page } from '@playwright/test';

/**
 * What the checks of the app say on a page (src/boot/diagnostics.ts, apps-walk.ts,
 * settings-walk.ts), read as a person reads them: one line per check, with its mark.
 */

export type Mark = 'ok' | '·' | 'FAILED';

/** One line of a report: the mark, the id of the check, and what the page says under that id. */
export interface Check {
  mark: Mark;
  id: string;
  /** The rest of the line, and the answer under it when the report gives one. */
  text: string;
}

/** A report as the page shows it. */
export interface Report {
  checks: Check[];
  /** The whole text, for the message of a failure. */
  text: string;
}

function parse(text: string): Check[] {
  // `[ok] 11-store <the question>\n       <the answer>`, and the shorter `[ok] 17-apps <the answer>` of the
  // walk. The first line may follow a heading on the same line, as textContent gives it.
  const pattern = /\[(ok|·|FAILED)\] (\S+) ([^\n]*)(?:\n[ \t]+([^\n]*))?/g;
  const checks: Check[] = [];
  for (const match of text.matchAll(pattern)) {
    checks.push({ mark: match[1] as Mark, id: match[2] ?? '', text: [match[3], match[4]].filter(Boolean).join(' · ') ?? '' });
  }
  return checks;
}

/** What one reading of a page gave: its report, and whether the page says it is over. */
type Seen = Report & { done: boolean };

async function reportOf(page: Page): Promise<Seen | null> {
  // A page that is navigating answers nothing for a moment.
  return page
    .evaluate(() => ({ done: document.documentElement.dataset.diagnostics === 'done', text: document.querySelector('#diagnostics')?.textContent ?? '' }))
    .then((state): Seen => ({ ...state, checks: parse(state.text) }))
    .catch(() => null);
}

/**
 * The report of a page, once the page says that its checks are over and the report holds the
 * last line of them. The walk of the apps navigates from page to page: the report is looked for
 * again after each.
 */
export async function reportWhenDone(page: Page, lastLine: string, timeout = 120_000): Promise<Report> {
  const until = Date.now() + timeout;
  let seen: Seen | null = null;
  while (Date.now() < until) {
    seen = await reportOf(page);
    if (seen?.done && seen.text.includes(lastLine)) return seen;
    await page.waitForTimeout(500);
  }
  throw new Error(`The checks of the page did not end within ${timeout / 1000} s. The page says:\n${seen?.text.slice(0, 800) ?? '(nothing)'}`);
}

/**
 * The report of a page that says nothing when it is over: the page of an app, which cannot say
 * it (F63). Its last check is looked for.
 */
export async function reportWhenThere(page: Page, lastLine: string, timeout = 90_000): Promise<Report> {
  const until = Date.now() + timeout;
  let seen: Seen | null = null;
  while (Date.now() < until) {
    seen = await reportOf(page);
    if (seen?.text.includes(lastLine)) return seen;
    await page.waitForTimeout(500);
  }
  throw new Error(`The checks of the page did not say "${lastLine}" within ${timeout / 1000} s. The page says:\n${seen?.text.slice(0, 800) ?? '(nothing)'}`);
}

/** No line of the report says FAILED. */
export function noFailure(report: Report): void {
  expect(report.checks.filter((check) => check.mark === 'FAILED'), report.text).toEqual([]);
}

/** The check with that id, marked ok. Fails with the whole report when it is not there. */
export function okCheck(report: Report, id: string): Check {
  const found = report.checks.find((check) => check.id === id && check.mark === 'ok');
  if (!found) throw new Error(`No line says [ok] ${id}. The page says:\n${report.text}`);
  return found;
}
