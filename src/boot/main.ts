/**
 * Entry of the store document.
 *
 * The store is the client's own storefront (client/src/embedded-app-directory.js), unchanged
 * (TD-004_spec.md, D24): the search, Discover, Installed and Updates, the categories, GET, OPEN,
 * UPDATE, Remove and the Spec of each app. The app mounts it where the client's root page mounts
 * it, on the SDK, and adds what the client's website gets from its server and from its other
 * pages: the routes of the URL contract, a bar of its own with the way to Settings, and a plain
 * notice where this app has no page. The route `/settings` shows the app's own Settings screen
 * instead of the store (src/ui/settings.ts, AC7). The app's own screens of the store (src/store/,
 * src/ui/tabbar.ts) stay in the tree and are mounted nowhere (D24). A link that
 * leaves the app is answered with a notice (src/boot/outside-links.ts, D25).
 */

// 1. The network profile. It has to be the first import of the document: a module's body
//    runs after all of its imports, so only an import can act before other SDK modules.
import { network } from './apply-network-profile';
// What the content security policy refuses in this document, kept from its start.
import './policy';

// 2. Everything else.
import { cacheCatalogManifestLocal, getCachedCatalogManifestLocal, SlxHfsCache, SlxWalletManager } from '@superlexicon/sdk';
import { mountSlxUnifiedHeader } from '@superlexicon/sdk/ui';
import '@superlexicon/sdk/ui/wallet.css';
import { mountEmbeddedAppDirectory } from '../../client/src/embedded-app-directory.js';
import '../ui/scaffold.css';
import { storeParams, storeRoute, type StoreParams, type StoreRoute } from '../core/routes';
import { loadBundledCatalog, type CatalogManifest } from '../core/catalog';
import {
  appOfTheStoreChecks,
  diagnosticsOpensApp,
  diagnosticsRequested,
  diagnosticsWalksApps,
  diagnosticsWalksSettings,
  formatDiagnostics,
  reportDiagnostics,
  runDiagnostics,
} from './diagnostics';
import { startSettingsWalk, walkSettings } from './settings-walk';
import { appsWalkInProgress, noteStoreRefusals, storeStepOfTheWalk } from './apps-walk';
import { installOutsideLinks } from './outside-links';
import { mountSettings } from '../ui/settings';
import { mountAppBar } from '../ui/app-bar';
import { categoryByKey } from '../store/facts';

const mount = document.getElementById('app') as HTMLElement;

// From the start of the page: a link that leaves the app gets a notice (D25).
installOutsideLinks();

/** The address of the local node, as built into the app. */
const localHost = import.meta.env.SLX_LOCAL_HOST || '127.0.0.1';

/** What the client's storefront gives back: its read of the package and of the chain, to run again. */
type Storefront = NonNullable<ReturnType<typeof mountEmbeddedAppDirectory>>;

/** Replace the page with one plain sentence: for a device that cannot run the app. */
function stop(message: string): void {
  const main = document.createElement('main');
  main.className = 'stop';
  const title = document.createElement('h1');
  title.textContent = 'SuperLexicon';
  const text = document.createElement('p');
  text.textContent = message;
  main.append(title, text);
  document.body.replaceChildren(main);
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

type Profile = NonNullable<typeof network.profile>;
type Header = NonNullable<ReturnType<typeof mountSlxUnifiedHeader>>;

/** The SDK wallet header, mounted as the client mounts it (client/src/client-header.js). */
function mountHeader(profile: Profile, wallet: SlxWalletManager): Header | null {
  const header = mountSlxUnifiedHeader({
    mountContainer: document.getElementById('slxUnifiedHeaderMount'),
    wallet,
    title: 'SuperLexicon',
    subtitle: 'App Store',
    rpcUrlFn: () => profile.rpcUrl,
    onWalletSwitch: async () => {
      await wallet.resolveVerifiedIdentity(profile.rpcUrl).catch(() => null);
      header?.refresh?.();
    },
  });
  return header ?? null;
}

/**
 * What the client's root page does once its store is on screen (client/src/client-header.js),
 * with one difference: the node is the one of the network profile, never one read back from a
 * manifest (risk R3). Not waited for: the store shows its list at once, and merges what the chain
 * holds afterwards.
 */
async function hydrate(profile: Profile, wallet: SlxWalletManager, header: Header | null, store: Storefront): Promise<void> {
  try {
    await SlxHfsCache.hydrateWithManifest();
    await wallet.resolveVerifiedIdentity(profile.rpcUrl).catch(() => null);
    header?.refresh();
    await store.refresh();
  } catch {
    /* the header and the store keep working on the profile alone */
  }
}

/**
 * The list of the package goes to the SDK's own copy of the catalog, where the storefront reads
 * its list as it mounts (F86). Only where that copy is empty, which is a first start: without
 * this the store shows nothing there until the storefront's own read of the package and of the
 * chain is over, and with no node reachable that is as long as the SDK waits for the node.
 */
function warmTheCatalog(catalog: CatalogManifest | null): void {
  if (!catalog || getCachedCatalogManifestLocal()?.apps.length) return;
  // Copied one by one, as the SDK's records are plain objects with any field (src/store/catalog.ts).
  cacheCatalogManifestLocal({ apps: catalog.apps.map((app) => ({ ...app })) });
}

/**
 * What the address asks the store to show: a category (`?cat=<key>`, as the links of the wallet
 * header do), or Installed or Updates (`?view=`). The storefront reads none of it, so its entry
 * is pressed for it, as a user would.
 */
function showParams(host: HTMLElement, params: StoreParams): void {
  const view = params.view === 'installed' ? -1 : params.view === 'updates' ? -2 : null;
  const category = params.category ? categoryByKey(params.category) : null;
  const entry = view ?? category?.id ?? null;
  if (entry === null) return;
  host.querySelector<HTMLElement>(`[data-ed-cat="${entry}"]`)?.click();
}

/** A page the address asks for and this app does not have: said in one card, with the way back. */
function showNotice(route: Exclude<StoreRoute, { kind: 'store' } | { kind: 'app-path' } | { kind: 'settings' }>): void {
  const sandbox = route.kind === 'sandbox';
  const card = element('section', 'notice', '');
  card.append(
    element('h2', '', sandbox ? 'Sandboxed apps are not opened by this version of the app' : 'Not available in this app'),
    element(
      'p',
      '',
      sandbox
        ? `On the website, the page for "${route.slug}" runs an app in a sandbox. This app opens the apps of its store.`
        : 'Apps are submitted and edited on the SuperLexicon website. This app installs and opens them.',
    ),
  );
  const back = document.createElement('a');
  back.href = '/';
  back.textContent = '← Back to the store';
  card.append(back);
  mount.replaceChildren(card);
}

/**
 * The Settings screen (AC7), in the place of the store. The wallet header stays, as on the
 * store. On this screen the diagnostics are the walk of the screen (src/boot/settings-walk.ts):
 * built with SLX_DIAGNOSTICS=settings, or `?diag` in the address.
 */
async function showSettings(profile: Profile): Promise<void> {
  const options = { profile, localHost, catalog: await loadBundledCatalog() };
  const screen = await mountSettings(mount, options);
  if (diagnosticsRequested()) await walkSettings(screen, options);
}

async function showDiagnostics(catalogShownAtMs: number): Promise<void> {
  if (!network.profile) return;
  // At the top of the page: a diagnostics build shows its answers there.
  const section = document.createElement('section');
  section.id = 'diagnostics';
  section.append(element('h2', '', 'Diagnostics'));
  const pre = element('pre', 'diagnostics', 'The checks are running…');
  section.append(pre);
  mount.prepend(section);

  const results = await runDiagnostics({
    profile: network.profile,
    localHost,
    catalog: await loadBundledCatalog(),
    catalogShownAtMs,
    onProgress: (answers) => {
      pre.textContent = `${formatDiagnostics(answers)}\n[·] … running`;
    },
  });
  pre.textContent = formatDiagnostics(results);
  document.documentElement.dataset.diagnostics = 'done';
  window.dispatchEvent(new CustomEvent('slx:diagnostics-done'));
  // Last, and not waited for: the page has its answers whatever the shell does. A build that goes
  // on into an app waits for the report to be handed over, and for the answers to be read from
  // the page.
  const reported = reportDiagnostics(results);
  if (diagnosticsOpensApp()) {
    await Promise.race([reported, new Promise((resolve) => setTimeout(resolve, REPORT_TIMEOUT_MS))]);
    await new Promise((resolve) => setTimeout(resolve, SCREEN_READ_MS));
  }
}

/** How long a build that opens an app waits for the shell to take the report, and for the answers to be read. */
const REPORT_TIMEOUT_MS = 8000;
const SCREEN_READ_MS = 10000;

async function boot(): Promise<void> {
  // Without DecompressionStream the SDK would hand a compressed bundle to the page as text,
  // and the hash check would still pass (TD-004_spec.md, F15).
  if (typeof DecompressionStream === 'undefined') {
    stop('This device cannot run the app: its browser lacks DecompressionStream (Safari 16.4 or later, Firefox 113 or later, and Chromium-based browsers have it).');
    return;
  }
  if (network.error || !network.profile) {
    stop(network.error?.message ?? 'The app could not apply its network profile.');
    return;
  }
  const profile = network.profile;

  const route = storeRoute(location.pathname, location.search);
  if (route.kind === 'app-path') {
    // The shell answers `/app/<slug>` with this document (F22): the host document is a file of
    // its own, and the client's code resolves the app from the address.
    location.replace(`/app.html?app=${encodeURIComponent(route.slug)}`);
    return;
  }

  const wallet = new SlxWalletManager();
  const header = mountHeader(profile, wallet);

  if (route.kind === 'settings') {
    // The screen has its own way back to the store.
    await showSettings(profile);
    return;
  }

  if (route.kind !== 'store') {
    showNotice(route);
    return;
  }

  // The store: the client's own storefront (D24). Its list is on screen as it mounts, from the
  // package, and it merges what the chain holds afterwards.
  const host = document.getElementById('store');
  if (!host) {
    stop('The store could not start: its mount point is missing from the page.');
    return;
  }
  warmTheCatalog(await loadBundledCatalog().catch(() => null));
  const store = mountEmbeddedAppDirectory(host, { rpcUrlFn: () => profile.rpcUrl });
  if (!store) {
    stop("The store could not start: the client's storefront did not mount.");
    return;
  }
  showParams(host, storeParams(location.search));
  mountAppBar(mount);
  performance.mark('slx:store-shown');
  void hydrate(profile, wallet, header, store);
  // For the walk of the apps: what the policy refused before any check tries anything.
  noteStoreRefusals();

  // A diagnostics build that walks the Settings screen (SLX_DIAGNOSTICS=settings): the store is
  // shown, and the bar's link to Settings is pressed, as a user would. The screen does the rest.
  if (diagnosticsWalksSettings()) {
    startSettingsWalk();
    const link = document.querySelector<HTMLAnchorElement>('.app-bar a[data-app="settings"]');
    if (!link) {
      await reportDiagnostics([{ id: '15-settings', question: 'Is there a way to Settings on the store?', result: 'FAILED: the store has no link to Settings', ok: false }], 'settings diagnostics');
      return;
    }
    link.click();
    return;
  }

  // The checks run once. While the walk of the apps brings the store back again and again, they
  // would run at each return: the walk has its own report.
  if (diagnosticsRequested() && !appsWalkInProgress()) await showDiagnostics(performance.now());

  // A diagnostics build that goes on into an app (SLX_DIAGNOSTICS=open): the store is checked,
  // then the host document of the app the store installed checks itself.
  if (diagnosticsOpensApp()) {
    const toOpen = appOfTheStoreChecks(await loadBundledCatalog());
    if (toOpen) location.assign(`/app/${toOpen.slug}`);
    return;
  }

  // The walk of the apps (SLX_DIAGNOSTICS=apps, or `?diag=apps`): it begins here when it is asked
  // for, and goes on at every return of the walk to the store, until its report (src/boot/apps-walk.ts).
  if (diagnosticsWalksApps() || appsWalkInProgress()) await storeStepOfTheWalk({ catalog: await loadBundledCatalog(), requested: diagnosticsWalksApps() });
}

boot().catch((error: unknown) => stop(`The app could not start: ${error instanceof Error ? error.message : String(error)}`));
