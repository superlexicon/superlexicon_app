/**
 * The routes of the app (TD-004_spec.md, the URL contract).
 *
 * The client's code navigates to fixed addresses. In the built app every address with a file
 * name is a real file, so the shell needs no rewrite but one: it answers an address without a
 * file name with the store document (F22, in TD-003_spec.md). So `/app/<slug>`, the address
 * the client's code opens a verified app at, arrives here, and is sent on to the host
 * document, which is a file of its own.
 *
 * The store document is also `apps.html`, the alias the client's code uses for it.
 */

/** `/app/<slug>`: where the client's code opens a verified app. */
const APP_PATH = /^\/app\/([a-z0-9_-]+)\/?$/i;

/** Flags of the website's pages for submitting and editing apps (`/apps.html?create=1`, `?edit=`). */
const WEBSITE_PAGES = ['create', 'edit'] as const;

/** The Settings screen of the app. */
const SETTINGS_PATH = '/settings';

export type StoreRoute =
  /** The store. */
  | { kind: 'store' }
  /** `/settings`: the Settings screen of the app. */
  | { kind: 'settings' }
  /** `/app/<slug>`: goes on to the host document. */
  | { kind: 'app-path'; slug: string }
  /** A page of the website that this app does not have (risk R9). */
  | { kind: 'not-here'; page: string }
  /** `?run=<slug>`: a community app that runs in a sandbox. */
  | { kind: 'sandbox'; slug: string };

/** What the address of the store document asks the store to show (src/boot/main.ts, `showParams`). */
export interface StoreParams {
  /** One of the three views of the store. */
  view: StoreView;
  /** The key of a category the address names (`?cat=<key>`, as the links of the wallet header do), or null. */
  category: string | null;
  /** The slug of the app whose details the address asks for (`?app=<slug>`), or null. */
  app: string | null;
}

/** The views of the store: Discover, and the two others of its sidebar. */
export type StoreView = 'discover' | 'installed' | 'updates';

/** Read `?view=`, `?cat=` and `?app=` from the `search` of an address, as the browser gives it. */
export function storeParams(search: string): StoreParams {
  const params = new URLSearchParams(search);
  const view = params.get('view');
  return {
    view: view === 'installed' || view === 'updates' ? view : 'discover',
    category: params.get('cat')?.trim() || null,
    app: params.get('app')?.trim().toLowerCase() || null,
  };
}

/** What the address of the store document asks for. `pathname` and `search` as the browser gives them. */
export function storeRoute(pathname: string, search: string): StoreRoute {
  // The address without a trailing slash, as `/settings/` is the Settings too.
  const path = pathname.replace(/\/+$/, '') || '/';
  if (path.toLowerCase() === SETTINGS_PATH) return { kind: 'settings' };
  const appPath = APP_PATH.exec(pathname);
  if (appPath) return { kind: 'app-path', slug: appPath[1].toLowerCase() };
  const params = new URLSearchParams(search);
  for (const page of WEBSITE_PAGES) {
    if (params.has(page)) return { kind: 'not-here', page };
  }
  const run = params.get('run');
  if (run) return { kind: 'sandbox', slug: run.trim().toLowerCase() };
  return { kind: 'store' };
}
