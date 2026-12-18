/**
 * The store (M5; TD-004_spec.md, "Steps").
 *
 * Mounted nowhere since 2026-12-17: the store of the app is the client's own storefront, which
 * this was made after (D24). The screens stay as they are, for a layout of them in a desktop
 * window, if that is wanted (D24 in TD-004_spec.md: option C of Q1.1).
 *
 * These screens were made for a phone, where the client's own storefront, a layout for a desktop
 * screen, is wider than the page (F66): a column at most 760 px wide. They follow that storefront,
 * in plain TypeScript with no library (D2), on the same SDK functions and with the same behaviour
 * as the client's (client/src/embedded-app-directory.js):
 *
 *  - the search is on top, under the wallet header; the views are the tabs of the bar at the
 *    bottom (src/ui/tabbar.ts): Discover, Installed, Updates, and the app's Settings;
 *  - the categories are a row of chips under the search, which scrolls sideways;
 *  - an app is a card a row wide: its icon, its name, the mark of a verified app, its summary,
 *    its category, its size on chain, the mark of a cached bundle, and GET, OPEN or UPDATE;
 *  - a tap on a card shows the details of the app (src/store/details.ts), where the version,
 *    Remove and the Spec are;
 *  - what the client says of an action ("✓ Installed …", "⚠ …") is always on screen: it floats
 *    above the bar at the bottom, wherever the list is scrolled to. The client draws it in its
 *    dock, which shows only once an app is installed: there, a GET that fails on a fresh device
 *    says nothing (F80);
 *  - the dock of the client is not drawn. Its three things are the Installed tab, the count on the
 *    Updates tab, and those messages;
 *  - the links of the client that do nothing in this app are not drawn: Submit App and Full
 *    Store, which are pages of the website (risk R9), and GitHub and HFS Repo, which the shell
 *    does not open (F69).
 *
 * No action here sends a transaction: each is a read on the node or a write on the device.
 */

import { SlxPersonalAppContainer, type AppCategory, type SdkAppRecord } from '@superlexicon/sdk';
import { storeParams, storeRoute, type StoreParams, type StoreView } from '../core/routes';
import { button, link, node } from '../ui/dom';
import { mountTabBar } from '../ui/tabbar';
import '../ui/store.css';
import { StoreCatalog } from './catalog';
import { detailsScreen } from './details';
import {
  appHref,
  categories,
  categoryByKey,
  categoryOf,
  cleanTitle,
  hasSpec,
  iconOf,
  markOf,
  openSpec,
  sizeLabel,
  updateScope,
  viewOf,
  type AppView,
} from './facts';

export interface StoreOptions {
  /** The node the store reads the chain with, asked for at each use. */
  rpcUrl: () => string;
  /** What the address of the page asks the store to show. */
  params: StoreParams;
}

/** What the store shows now. For a diagnostics build. */
export interface StoreSnapshot {
  view: StoreView;
  /** The key of the category selected on Discover, or null. */
  category: string | null;
  /** The slug of the app whose details are on screen, or null. */
  app: string | null;
  query: string;
  installed: number;
  pendingUpdates: number;
  /** What the store says of its last action, or null. */
  notice: string | null;
}

export interface Store {
  /** The catalog, as merged so far. */
  catalog: StoreCatalog;
  /** Merge the list again with the package and the chain. */
  refresh(): Promise<void>;
  /** Stop listening to the SDK. */
  destroy(): void;
  snapshot(): StoreSnapshot;
}

interface Notice {
  kind: 'ok' | 'warn' | 'info';
  text: string;
}

/** What the client's storefront says at the top of each view. */
const HEADINGS: Record<StoreView, { title: string; text: string }> = {
  discover: {
    title: 'Discover',
    text: 'Every app below runs with 0 databases, 0 backend servers & 0 web hosts — UI bundles load straight from chain.',
  },
  installed: {
    title: 'Installed Apps',
    text: 'Pinned in your Personal App Container with locally cached keccak256-verified UI bundles for instant offline launch.',
  },
  updates: {
    title: 'Software Updates',
    text: 'Installed UIs stay cryptographically pinned to your approved UI & HFS hashes until you explicitly tap Update.',
  },
};

/** The two cards the client's storefront shows above its list. They lead to the details of their app. */
const HEROES: ReadonlyArray<{ slug: string; className: string; eyebrow: string; title: string; text: string; foot: string }> = [
  {
    slug: 'telephony',
    className: 'hero-lexicall',
    eyebrow: 'Featured Release • Social & E2EE Comms',
    title: 'LexiComm — Social, E2EE Groups & Calls',
    text: 'News Feed, mutual RF proximity connections, Discord-style AES-256-GCM group servers, 1:1 E2EE DMs & DTLS-SRTP calls.',
    foot: 'messaging + webrtc_signal • E2EE',
  },
  {
    slug: 'accounting',
    className: 'hero-ifrs',
    eyebrow: 'Essential Suite • Enterprise ZK',
    title: 'Confidential IFRS & Zero-MEV DEX',
    text: 'Double-entry IAS/IFRS financial statements with homomorphic ElGamal & Bulletproofs privacy at $0 gas.',
    foot: 'confidential_ledger.wasm • 66 KB UI',
  },
];

/** Mount the store in `host`: the list at once, the records of the chain merged afterwards by `refresh`. */
export function mountStore(host: HTMLElement, options: StoreOptions): Store {
  const { rpcUrl } = options;
  const catalog = new StoreCatalog(rpcUrl());
  const state = {
    view: options.params.view,
    category: options.params.category,
    app: options.params.app,
    query: '',
    /** The slugs whose GET or UPDATE is running. */
    busy: new Set<string>(),
    updatingAll: false,
    notice: null as Notice | null,
  };

  host.classList.add('store');
  host.replaceChildren();

  // --- the parts of the screen -------------------------------------------------------------------
  const search = node('div', 'store-search');
  const glyph = node('span', 'store-search-icon', '🔍');
  glyph.setAttribute('aria-hidden', 'true');
  const input = node('input', 'store-search-input');
  input.type = 'search';
  input.placeholder = 'Search apps…';
  input.setAttribute('aria-label', 'Search apps');
  input.autocomplete = 'off';
  input.inputMode = 'search';
  input.enterKeyHint = 'search';
  input.addEventListener('input', () => {
    state.query = input.value;
    // Only the list changes while the search is typed: the field keeps its place and its caret.
    renderBody();
  });
  search.append(glyph, input);

  const chips = node('nav', 'store-chips');
  chips.setAttribute('aria-label', 'Categories');
  const notices = node('div', 'store-notices');
  notices.setAttribute('role', 'status');
  const body = node('div', 'store-body');
  host.append(search, chips, notices, body);

  const tabBar = mountTabBar(host, {
    active: state.view,
    onSelect: (tab) => {
      if (tab === 'settings') return false;
      show({ view: tab, app: null });
      return true;
    },
  });

  // --- the actions of the store --------------------------------------------------------------------
  /** How long a message that needs no answer stays: one of success or information. A failure stays until it is dismissed. */
  const NOTICE_MS = 5000;
  let noticeTimer = 0;

  function say(kind: Notice['kind'], text: string): void {
    state.notice = { kind, text };
    window.clearTimeout(noticeTimer);
    if (kind !== 'warn') noticeTimer = window.setTimeout(() => dismiss(), NOTICE_MS);
  }

  /** The message goes; what it said is still true of the store. */
  function dismiss(): void {
    window.clearTimeout(noticeTimer);
    state.notice = null;
    renderNotice();
  }

  const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error)) || String(error);

  /** The node of the profile, set before the SDK reads the chain: it can have changed. */
  function client(): StoreCatalog['storeClient'] {
    catalog.storeClient.rpcUrl = rpcUrl();
    return catalog.storeClient;
  }

  /** GET: the bundle comes from the node's store, is checked, kept, and the app is recorded as installed. */
  async function install(app: SdkAppRecord): Promise<void> {
    if (state.busy.has(app.slug)) return;
    state.busy.add(app.slug);
    render();
    try {
      await SlxPersonalAppContainer.installApp(app, { storeClient: client() });
      say('ok', `✓ Installed "${cleanTitle(app.title)}"`);
    } catch (error) {
      say('warn', `⚠ ${messageOf(error)}`);
    } finally {
      state.busy.delete(app.slug);
      render();
    }
  }

  /** UPDATE: on an explicit tap only (never automatic), as the client's storefront does it. */
  async function updateOne(app: SdkAppRecord): Promise<void> {
    if (state.busy.has(app.slug)) return;
    state.busy.add(app.slug);
    render();
    try {
      const result = await SlxPersonalAppContainer.updateApp(app.slug, { latestMeta: app, storeClient: client() });
      const record = result?.app ?? { title: app.title, version: app.version };
      say('ok', `✓ Updated "${cleanTitle(record.title || app.slug)}" to v${record.version || 'latest'}`);
    } catch (error) {
      say('warn', `⚠ ${messageOf(error)}`);
    } finally {
      state.busy.delete(app.slug);
      render();
    }
  }

  async function updateAll(): Promise<void> {
    if (state.updatingAll) return;
    state.updatingAll = true;
    render();
    try {
      const updated = await SlxPersonalAppContainer.updateAllApps({ storeClient: client() });
      const count = Array.isArray(updated) ? updated.length : 0;
      say('ok', `✓ Updated ${count} app${count === 1 ? '' : 's'}`);
    } catch (error) {
      say('warn', `⚠ ${messageOf(error)}`);
    } finally {
      state.updatingAll = false;
      render();
    }
  }

  /** Read the records of the chain again, and say how many installed apps have an update. */
  async function checkUpdates(): Promise<void> {
    await catalog.merge(rpcUrl());
    const count = SlxPersonalAppContainer.countPendingUpdates();
    say(count > 0 ? 'info' : 'ok', count > 0 ? `🔄 ${count} update${count === 1 ? '' : 's'} available` : '✓ All apps up to date');
    render();
  }

  /** Remove: the app is forgotten on this device. Its bundle stays in the cache, as in the client. */
  async function remove(app: SdkAppRecord): Promise<void> {
    await SlxPersonalAppContainer.uninstallApp(app.slug);
    say('info', `Removed "${cleanTitle(app.title)}" from this device`);
    back();
  }

  // --- what the page shows ------------------------------------------------------------------------
  const detailsAddress = (slug: string): string => `/apps.html?app=${encodeURIComponent(slug)}`;

  /**
   * The address of the page for what the store shows. The back button of a browser and the links
   * of the wallet header use it. What the address says otherwise, the subnet the SDK names in it,
   * is kept.
   */
  function addressOf(): string {
    const params = new URLSearchParams(location.search);
    params.delete('view');
    params.delete('cat');
    params.delete('app');
    if (state.app) params.set('app', state.app);
    else {
      if (state.view !== 'discover') params.set('view', state.view);
      if (state.view === 'discover' && state.category && categoryByKey(state.category)) params.set('cat', state.category);
    }
    const query = params.toString();
    return query ? `${location.pathname || '/'}?${query}` : location.pathname || '/';
  }

  /** Show another view, another category or the details of an app, and say it in the address. */
  function show(next: Partial<{ view: StoreView; category: string | null; app: string | null }>): void {
    Object.assign(state, next);
    dismiss();
    if (state.app) history.pushState({ slxStore: 'details' }, '', addressOf());
    else history.replaceState(history.state, '', addressOf());
    render();
    window.scrollTo(0, 0);
  }

  /** Leave the details for the list that was there. The details came from the address itself: go to the store. */
  function back(): void {
    if (history.state?.slxStore === 'details') history.back();
    else location.assign('/');
  }

  function readAddress(): void {
    const route = storeRoute(location.pathname, location.search);
    if (route.kind !== 'store') {
      location.assign('/');
      return;
    }
    Object.assign(state, storeParams(location.search));
    render();
  }

  function matches(app: SdkAppRecord, query: string): boolean {
    if (!query) return true;
    return [app.title, app.slug, app.summary, categoryOf(app).label].some((part) => String(part ?? '').toLowerCase().includes(query));
  }

  /** One card for an app. */
  function card(view: AppView): HTMLElement {
    const { app, installed, pending } = view;
    const busy = state.busy.has(app.slug) || (state.updatingAll && Boolean(pending));
    const article = node('article', 'app-card');
    article.dataset.slug = app.slug;
    if (pending) article.classList.add('has-update');

    // The card itself leads to the details of the app; what can be pressed on it is outside that link.
    const main = link('app-card-main', detailsAddress(app.slug), '');
    main.title = app.title || app.slug;
    main.addEventListener('click', (event) => {
      event.preventDefault();
      show({ app: app.slug });
    });
    const title = node('div', 'app-card-title-row');
    title.append(node('span', 'app-card-title', cleanTitle(app.title)), markOf(app));
    const facts = node('div', 'app-card-facts');
    if (pending && installed) facts.append(node('span', 'app-card-update', `🔄 v${installed.version || '1.0.0'} → v${pending.version || 'next'}`), node('span', 'app-card-dot', '•'));
    facts.append(
      node('span', '', categoryOf(app).shortLabel || categoryOf(app).label),
      node('span', 'app-card-dot', '•'),
      node('span', '', sizeLabel(app)),
    );
    if (view.cached) facts.append(node('span', 'app-card-dot', '•'), node('span', 'app-cached', '⚡ Cached'));
    const text = node('div', 'app-card-text');
    text.append(title, node('div', 'app-card-summary', app.summary || ''), facts);
    main.append(iconOf(app), text);

    const actions = node('div', 'app-card-actions');
    if (pending) {
      const update = button('pill pill-update', busy ? 'UPDATING…' : 'UPDATE', () => void updateOne(app));
      update.disabled = busy;
      update.dataset.edUpdate = app.slug;
      update.title = `Verify & upgrade from v${installed?.version || '1.0.0'} to v${pending.version || 'next'} (${updateScope(pending)})`;
      actions.append(update);
    } else if (installed) {
      actions.append(link('pill pill-open slx-pill-open', appHref(app), 'OPEN'));
    } else {
      const get = button('pill pill-get slx-pill-get', busy ? 'INSTALLING…' : 'GET', () => void install(app));
      get.disabled = busy;
      get.dataset.edInstall = app.slug;
      get.title = 'Retrieve the compressed UI archive from the validator node (0x0101) and install it on this device';
      actions.append(get);
    }
    // What comes with the action: the version of an installed app, the way to its pinned version
    // when an update waits, and the Spec where the SDK has one.
    const second = node('div', 'app-card-second');
    if (pending && installed) {
      const pinned = link('pill-text', appHref(app), 'Open');
      pinned.title = `Open the version that is installed, v${installed.version || '1.0.0'}`;
      second.append(pinned);
    }
    second.append(
      node('span', installed ? 'app-card-version' : 'app-card-state', installed ? `✓ v${installed.version || '1.0.0'}` : busy ? 'Caching from node…' : 'Not installed'),
    );
    if (hasSpec(app.slug)) {
      const spec = button('pill-text', 'Spec', () => openSpec(app.slug));
      spec.title = 'Architecture & HFS Spec';
      second.append(spec);
    }
    actions.append(second);
    article.append(main, actions);
    return article;
  }

  function section(category: AppCategory, items: SdkAppRecord[]): HTMLElement {
    const block = node('section', 'store-section');
    block.dataset.category = category.key;
    const head = node('div', 'store-section-head');
    const all = button('pill-text', `See all (${items.length})`, () => show({ category: category.key }));
    all.title = `Only the ${category.label} apps`;
    head.append(node('h2', '', `${category.icon ?? ''} ${category.label}`.trim()), all);
    const list = node('div', 'store-cards');
    for (const item of items) list.append(card(viewOf(item)));
    block.append(head, list);
    return block;
  }

  function heroes(): HTMLElement {
    const row = node('div', 'store-heroes');
    for (const hero of HEROES) {
      const app = catalog.app(hero.slug);
      if (!app) continue;
      const featured = link(`hero ${hero.className}`, detailsAddress(hero.slug), '');
      featured.addEventListener('click', (event) => {
        event.preventDefault();
        show({ app: hero.slug });
      });
      const words = node('div', 'hero-words');
      words.append(node('div', 'hero-eyebrow', hero.eyebrow), node('div', 'hero-title', hero.title), node('div', 'hero-text', hero.text));
      const foot = node('div', 'hero-foot');
      const side = node('div', 'hero-side');
      const icon = iconOf(app);
      icon.classList.add('app-icon-small');
      side.append(icon, node('span', '', hero.foot));
      foot.append(side, node('span', 'hero-pill', SlxPersonalAppContainer.isInstalled(hero.slug) ? 'OPEN' : 'GET'));
      featured.append(words, foot);
      row.append(featured);
    }
    return row;
  }

  function emptyState(icon: string, title: string, text: string, actionLabel: string, action: () => void): HTMLElement {
    const box = node('section', 'store-empty-state');
    box.append(node('div', 'store-empty-icon', icon), node('h2', '', title), node('p', '', text), button('pill pill-open', actionLabel, action));
    return box;
  }

  function details(slug: string): HTMLElement {
    const app = catalog.app(slug);
    if (!app) return emptyState('🔍', 'This app is not in the store', 'Its name is not in the list: it may have been retired.', '← Back to the store', back);
    return detailsScreen(viewOf(app), {
      isBusy: (slugOf) => state.busy.has(slugOf),
      install: (appOf) => void install(appOf),
      update: (appOf) => void updateOne(appOf),
      remove: (appOf) => void remove(appOf),
      back,
    });
  }

  /** The heading of a view, with what goes beside it: Update All on Updates. */
  function heading(category: AppCategory | null, pending: SdkAppRecord[]): HTMLElement {
    const block = node('div', 'store-heading');
    const words = node('div', 'store-heading-words');
    if (category) {
      words.append(node('h1', '', `${category.icon ?? ''} ${category.label}`.trim()), node('p', '', category.description || ''));
    } else {
      words.append(node('h1', '', HEADINGS[state.view].title), node('p', '', HEADINGS[state.view].text));
    }
    block.append(words);
    if (state.view === 'updates' && pending.length > 0) {
      const all = button('pill pill-update', state.updatingAll ? 'Updating…' : `🔄 Update All (${pending.length})`, () => void updateAll());
      all.disabled = state.updatingAll;
      all.title = `Verify & upgrade all ${pending.length} outdated installed UIs`;
      block.append(all);
    }
    return block;
  }

  function renderBody(): void {
    if (state.app) {
      body.replaceChildren(details(state.app));
      return;
    }
    if (!catalog.apps.length) {
      body.replaceChildren(node('div', 'store-empty', 'Loading on-chain App Store…'));
      return;
    }
    const installed = SlxPersonalAppContainer.listInstalled();
    const pending = SlxPersonalAppContainer.listPendingUpdates();
    const category = state.view === 'discover' && state.category ? categoryByKey(state.category) : null;
    const query = state.query.trim().toLowerCase();

    if (state.view === 'installed' && !installed.length && !query) {
      body.replaceChildren(
        emptyState(
          '📦',
          'Your Personal App Container is Empty',
          'Tap GET on any app to verify and cache its compressed on-chain UI bundle locally for instant, offline-ready launching.',
          'Browse Apps',
          () => show({ view: 'discover' }),
        ),
      );
      return;
    }
    if (state.view === 'updates' && !pending.length && !query) {
      body.replaceChildren(
        emptyState(
          '✅',
          'All Installed Apps Are Up to Date',
          'Your pinned UI archives and HFS subroutine bindings match the latest releases published on the chain.',
          '🔎 Check On-Chain Registry',
          () => void checkUpdates(),
        ),
      );
      return;
    }

    // An installed app is drawn from what the list says of it, and from its own record when the list has let it go.
    const source = (
      state.view === 'installed'
        ? installed.map((record) => catalog.app(record.slug) ?? record)
        : state.view === 'updates'
          ? pending.map((record) => catalog.app(record.slug) ?? record)
          : catalog.apps
    ).filter((app) => (!category || categoryOf(app).id === category.id) && matches(app, query));

    const parts: HTMLElement[] = [heading(category, pending)];
    if (state.view === 'discover' && !query && !category) {
      parts.push(heroes());
      for (const categoryOfAll of categories) {
        const items = source.filter((app) => categoryOf(app).id === categoryOfAll.id);
        if (items.length) parts.push(section(categoryOfAll, items));
      }
    } else if (source.length) {
      const list = node('div', 'store-cards');
      for (const app of source) list.append(card(viewOf(app)));
      parts.push(list);
    } else {
      parts.push(node('div', 'store-empty', `No apps matching “${state.query.trim()}”.`));
    }
    // The document of the store itself, which the client keeps in the box of its sidebar.
    if (state.view === 'discover' && !query) {
      const about = node('div', 'store-about');
      about.append(button('pill-text', 'About the App Store', () => openSpec('apps')));
      parts.push(about);
    }
    body.replaceChildren(...parts);
  }

  function renderChips(): void {
    const counts = new Map<number, number>();
    for (const app of catalog.apps) {
      const id = categoryOf(app).id;
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    chips.replaceChildren();
    for (const category of categories) {
      const chosen = category.key === state.category;
      // A chip chooses its category; pressed again, it gives all the apps back.
      const chip = button('chip', '', () => show({ category: chosen ? null : category.key }));
      chip.setAttribute('aria-pressed', String(chosen));
      chip.append(
        node('span', 'chip-icon', category.icon ?? ''),
        // The name the cards use for the category.
        node('span', 'chip-label', category.shortLabel || category.label),
        node('span', 'chip-count', String(counts.get(category.id) ?? 0)),
      );
      chips.append(chip);
    }
  }

  function renderNotice(): void {
    notices.replaceChildren();
    if (!state.notice) return;
    const notice = node('div', `store-notice is-${state.notice.kind}`);
    const close = button('store-notice-close', '×', dismiss);
    close.setAttribute('aria-label', 'Dismiss');
    notice.append(node('span', 'store-notice-text', state.notice.text), close);
    notices.append(notice);
  }

  function render(): void {
    tabBar.setCounts({
      installed: SlxPersonalAppContainer.countInstalled(),
      updates: SlxPersonalAppContainer.countPendingUpdates(),
    });
    tabBar.setActive(state.view);
    const listing = !state.app;
    search.hidden = !listing;
    chips.hidden = !listing || state.view !== 'discover';
    if (listing) {
      // Only when they differ: setting the value would move the caret to the end of the search.
      if (input.value !== state.query) input.value = state.query;
      renderChips();
    }
    renderNotice();
    renderBody();
  }

  window.addEventListener('popstate', readAddress);
  const stopCatalog = catalog.onChange(() => render());
  const stopSdk = SlxPersonalAppContainer.onChange(() => render());
  render();

  return {
    catalog,
    refresh: () => catalog.merge(rpcUrl()),
    destroy(): void {
      stopCatalog();
      stopSdk();
      window.clearTimeout(noticeTimer);
      window.removeEventListener('popstate', readAddress);
    },
    snapshot(): StoreSnapshot {
      return {
        view: state.view,
        category: state.category,
        app: state.app,
        query: state.query,
        installed: SlxPersonalAppContainer.countInstalled(),
        pendingUpdates: SlxPersonalAppContainer.countPendingUpdates(),
        notice: state.notice?.text ?? null,
      };
    },
  };
}
