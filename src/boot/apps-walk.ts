/**
 * The walk of the apps (TD-004_spec.md, AC3 and AC8): the way a user goes, app by app.
 *
 * The walk goes by itself, so that it is the same on every system. Asked for with
 * SLX_DIAGNOSTICS=apps, or with `?diag=apps` in the address of the store in a browser. On the
 * store it presses GET on an app that is not installed, then OPEN. On the page of the app it
 * reads what is on screen and what the content security policy refused, clicks a link that
 * leaves the app and reads whether the notice answered (D25), then presses "← Store". So it
 * goes on to the last app, and the last page of the store reports one line per app: to the log
 * of the shell, and on the page.
 *
 * The walk keeps its place in localStorage, because each page hands over to the next by
 * navigating, as a user does. It is gone when the walk is over. The place carries the name of the
 * opening of the window that began the walk: a walk that was cut short leaves its place behind,
 * and an app started again does not go on with it (F95 of TD-004_spec.md).
 */

import type { CatalogApp, CatalogManifest } from '../core/catalog';
import { pageText, reportDiagnostics, waitForTheApp, type AppState, type Diagnostic } from './diagnostics';
import { refusedByPolicy, refusalsAsText } from './policy';
import { cardOf, openLinkOf, storeNotice } from './storefront';
import { outsideLinkNotice } from './outside-links';

/** Key of the walk's place, between the pages. */
const WALK_KEY = 'slx-app.apps-walk';

/**
 * Key of the name of the opening of the window that began the walk, in sessionStorage: kept from
 * page to page of one opening of the window, and gone when the window is opened again.
 */
const RUN_KEY = 'slx-app.apps-walk-run';

/** A page hands over to the next within seconds. A walk whose last page is older was left: the app starts over. */
const HANDOVER_MS = 90_000;

/** How long GET may take on one app. */
const GET_TIMEOUT_MS = 25_000;

/** How long the page of an app stays before "← Store" is pressed: long enough to see it there. */
const LOOK_MS = 1_200;

/** What one app came to on its page. */
interface Sighting {
  slug: string;
  title: string;
  state: AppState | 'not-installed';
  /** When the app was on screen, in milliseconds since its page began. Null otherwise. */
  at: number | null;
  /** What the policy refused on the page, as one line. */
  refusals: string;
  /** Whether a link that leaves the app got the notice on that page (D25). */
  link: boolean;
}

interface Walk {
  startedAt: number;
  /** When its last page handed over. */
  lastAt: number;
  /** The name of the opening of the window that began the walk (RUN_KEY). */
  run: string;
  /** The app the store is to open next: its place among the apps of the catalog. */
  next: number;
  /** What the policy refused on the pages of the store, counted. */
  storeRefusals: number;
  sightings: Sighting[];
}

/**
 * Whether a place that was kept is that of a walk to go on with: of this opening of the window
 * (the name it finds in sessionStorage), and handed over a moment ago.
 */
export function placeGoesOn(kept: unknown, run: string | null, now: number): kept is Walk {
  if (!kept || typeof kept !== 'object') return false;
  const walk = kept as Partial<Walk>;
  if (typeof walk.next !== 'number' || !Array.isArray(walk.sightings)) return false;
  if (typeof walk.lastAt !== 'number' || now - walk.lastAt > HANDOVER_MS) return false;
  return run !== null && walk.run === run;
}

function readWalk(): Walk | null {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(WALK_KEY) ?? 'null');
    return placeGoesOn(kept, sessionStorage.getItem(RUN_KEY), Date.now()) ? kept : null;
  } catch {
    return null;
  }
}

/**
 * A name for the opening of the window that begins a walk. Without sessionStorage the name is
 * not kept: then the place is never read as a walk in progress, and the walk stops after its
 * first page.
 */
function nameOfThisOpening(): string {
  const run = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  try {
    sessionStorage.setItem(RUN_KEY, run);
  } catch {
    /* the walk stops after its first page */
  }
  return run;
}

function writeWalk(walk: Walk): void {
  try {
    localStorage.setItem(WALK_KEY, JSON.stringify(walk));
  } catch {
    /* without storage the walk stops after the first page */
  }
}

function clearWalk(): void {
  try {
    localStorage.removeItem(WALK_KEY);
  } catch {
    /* it is left, and read as stale */
  }
}

/** The apps the walk opens: those that take over the host document, in the order of the catalog. */
function appsOf(catalog: CatalogManifest): CatalogApp[] {
  return catalog.apps.filter((app) => app.execMode === 1);
}

/** Whether a walk is in progress: its place is kept, and it was handed over a moment ago. */
export function appsWalkInProgress(): boolean {
  return readWalk() !== null;
}

/**
 * Count what the policy refused on a page of the store, before its checks run: the check of the
 * policy refuses a script on purpose, which is not the policy in anyone's way.
 */
let refusalsBeforeChecks: number | null = null;
export function noteStoreRefusals(): void {
  refusalsBeforeChecks = refusedByPolicy().length;
}

/** What the report of the walk says on the page of the store. */
function showOnTheStore(text: string): void {
  let section = document.getElementById('diagnostics');
  if (!section) {
    section = document.createElement('section');
    section.id = 'diagnostics';
    section.append(Object.assign(document.createElement('h2'), { textContent: 'Diagnostics · the walk of the apps' }), document.createElement('pre'));
    section.querySelector('pre')!.className = 'diagnostics';
    document.getElementById('app')?.prepend(section);
  }
  section.querySelector('pre')!.textContent = text;
}

/** What the page of an app says of the walk. */
function showOnTheApp(text: string): void {
  let section = document.getElementById('diagnostics');
  if (!section) {
    section = document.createElement('section');
    section.id = 'diagnostics';
    section.className = 'host-diagnostics';
    section.append(Object.assign(document.createElement('h2'), { textContent: 'Diagnostics · the walk of the apps' }), document.createElement('pre'));
    document.body.append(section);
  }
  section.querySelector('pre')!.textContent = text;
}

/** Press GET on an app, as a user does, and wait for the card to offer OPEN. */
async function installFromCard(slug: string): Promise<'installed' | 'failed' | 'timeout'> {
  const card = cardOf(slug);
  if (!card) return 'failed';
  if (openLinkOf(slug)) return 'installed';
  const get = [...card.querySelectorAll<HTMLButtonElement>('button.slx-pill-get')].find((button) => button.textContent?.trim() === 'GET');
  if (!get) return 'failed';
  const noteBefore = storeNotice();
  const started = performance.now();
  get.click();
  let sawInstalling = false;
  while (performance.now() - started < GET_TIMEOUT_MS) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    if (openLinkOf(slug)) return 'installed';
    // What the storefront says of a GET that failed: a message that begins with ⚠, where it shows
    // one. On a device where nothing is installed yet it shows none (F80): the button says
    // INSTALLING, then GET again.
    const note = storeNotice();
    if (/^⚠/.test(note) && note !== noteBefore) return 'failed';
    const text = cardOf(slug)?.querySelector('button.slx-pill-get')?.textContent ?? '';
    if (/INSTALLING/.test(text)) sawInstalling = true;
    else if (sawInstalling) return 'failed';
  }
  return 'timeout';
}

/** One answer of the report, for one app. */
function sightingDiagnostic(sighting: Sighting): Diagnostic {
  const onScreen = sighting.state === 'mounted';
  const clean = sighting.refusals === 'nothing';
  const result =
    sighting.state === 'mounted'
      ? `on screen ${sighting.at} ms after its page began · the policy refused ${sighting.refusals} · a link that leaves the app: ${sighting.link ? 'answered with a notice' : 'not answered'}`
      : sighting.state === 'not-installed'
        ? `not opened: GET did not install it`
        : sighting.state === 'gate'
          ? `no: its install gate is on screen`
          : sighting.state === 'error'
            ? 'no: an error card is on screen'
            : 'no: nothing took over the page within 20 seconds';
  return {
    id: '17-apps',
    question: `Does "${sighting.title}" (${sighting.slug}) take over its page, does the policy stay out of its way, and does a link that leaves the app get the notice (AC3, AC8, D25)?`,
    result,
    ok: onScreen && clean && sighting.link,
  };
}

/**
 * The report of the walk, as the last page of the store gives it.
 *
 * The apps that were not reached are said so: a walk that was cut short is reported as what it is.
 */
export function reportOf(walk: Walk, catalog: CatalogManifest): Diagnostic[] {
  const apps = appsOf(catalog);
  const seen = new Map(walk.sightings.map((sighting) => [sighting.slug, sighting]));
  const results = apps.map((app) => {
    const sighting = seen.get(app.slug);
    return sighting ? sightingDiagnostic(sighting) : { id: '17-apps', question: `Does "${app.title}" (${app.slug}) take over its page (AC3)?`, result: 'not reached by the walk', ok: false };
  });
  const mounted = walk.sightings.filter((sighting) => sighting.state === 'mounted').length;
  results.push({
    id: '17-store',
    question: 'Did the content security policy refuse anything on the pages of the store (AC8, D18)?',
    result: `the policy refused ${walk.storeRefusals} thing(s) over ${walk.sightings.length + 1} page(s) of the store`,
    ok: walk.storeRefusals === 0,
  });
  results.push({
    id: '17-apps',
    question: 'How many apps of the catalog came on screen in the walk?',
    result: `${mounted} of ${apps.length}, in one build, by presses on GET, OPEN and "← Store"`,
    ok: mounted === apps.length,
  });
  return results;
}

export interface WalkStepOptions {
  catalog: CatalogManifest;
  /** Whether the walk is asked for on this page: then it begins when none is in progress. */
  requested: boolean;
}

/**
 * The store's part of the walk: GET and OPEN on the next app, or the report when the last one
 * came back. Returns whether a page was left for an app.
 */
export async function storeStepOfTheWalk(options: WalkStepOptions): Promise<'went' | 'reported' | 'none'> {
  const { catalog, requested } = options;
  const apps = appsOf(catalog);
  let walk = readWalk();
  // A walk that began and never reached its first app is a leftover of one that was cut short.
  if (walk && walk.next === 0 && walk.sightings.length === 0 && !requested) {
    clearWalk();
    walk = null;
  }
  if (!walk) {
    if (!requested) return 'none';
    walk = { startedAt: Date.now(), lastAt: Date.now(), run: nameOfThisOpening(), next: 0, storeRefusals: 0, sightings: [] };
    writeWalk(walk);
  }
  // What the policy refused on this page of the store: noted before its checks ran, when they did.
  walk.storeRefusals += refusalsBeforeChecks ?? refusedByPolicy().length;

  /** The walk is over: the report goes to the page and to the shell, and the walk is forgotten. */
  const finish = async (): Promise<'reported'> => {
    const results = reportOf(walk!, catalog);
    clearWalk();
    showOnTheStore(results.map((result) => `[${result.ok ? 'ok' : 'FAILED'}] ${result.id} ${result.result}`).join('\n'));
    await reportDiagnostics(results, 'the walk of the apps');
    document.documentElement.dataset.diagnostics = 'done';
    return 'reported';
  };

  if (walk.next >= apps.length) return finish();

  // An app GET could not install is passed over, and said so in the report.
  while (walk.next < apps.length) {
    const app = apps[walk.next]!;
    const install = await installFromCard(app.slug);
    if (install === 'installed') break;
    walk.sightings.push({ slug: app.slug, title: app.title, state: 'not-installed', at: null, refusals: 'nothing', link: false });
    walk.next += 1;
  }
  walk.lastAt = Date.now();
  writeWalk(walk);
  if (walk.next >= apps.length) return finish();

  const app = apps[walk.next]!;
  showOnTheStore(`the walk of the apps: ${walk.next + 1} of ${apps.length}, opening ${app.title} (${app.slug})`);
  const open = openLinkOf(app.slug);
  if (!open) return 'none';
  open.click();
  return 'went';
}

/**
 * The app's part of the walk: read the page, then press "← Store". Does nothing when no walk is
 * in progress.
 */
export async function hostStepOfTheWalk(catalog: CatalogManifest, slug: string): Promise<void> {
  const walk = readWalk();
  if (!walk) return;
  const app = catalog.apps.find((item) => item.slug === slug) ?? { slug, title: slug } as CatalogApp;
  const { state, at } = await waitForTheApp();
  const refusals = refusalsAsText(refusedByPolicy());
  // Once the app is on screen: does a link that leaves the app get the notice here? (D25)
  const link = state === 'mounted' && outsideLinkNotice() !== null;
  walk.sightings.push({ slug, title: app.title, state, at: state === 'mounted' ? at : null, refusals, link });
  walk.next += 1;
  walk.lastAt = Date.now();
  writeWalk(walk);
  const seen = `${app.title} (${slug}): ${state === 'mounted' ? `on screen ${at} ms after its page began` : state === 'gate' ? 'its install gate is on screen' : state === 'error' ? 'an error card is on screen' : 'nothing took over the page'} · the policy refused ${refusals} · a link that leaves the app: ${link ? 'answered with a notice' : state === 'mounted' ? 'not answered' : 'not asked'}`;
  showOnTheApp(`${walk.next} of ${appsOf(catalog).length} · ${seen}\n\non screen: "${pageText().slice(0, 160)}"`);
  await new Promise((resolve) => setTimeout(resolve, LOOK_MS));
  const back = document.querySelector<HTMLAnchorElement>('#slx-store-button');
  if (back) back.click();
  else location.assign('/');
}
