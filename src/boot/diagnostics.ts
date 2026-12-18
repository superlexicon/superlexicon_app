import { keccak256Hex } from '@superlexicon/sdk';
import { slxNodeRpc, SlxSubnetManager } from '@superlexicon/sdk/rpc';
import type { CatalogApp, CatalogManifest } from '../core/catalog';
import { isTauri, tauriPing } from '../platform/tauri';
import { firstFetchAt, refusalOf, refused } from './refuse-lan-validators';
import { refusalsAsText, refusedByPolicy } from './policy';
import { cardOf, slugOfCard, storeNotice } from './storefront';
import { leavesTheApp, outsideLinkNotice } from './outside-links';
import {
  applyNetworkProfiles,
  resolvedEndpoints,
  networkProfiles,
  type NetworkProfile,
} from './network-profile';

/**
 * The checks the app runs on request, on the device it is on: those of spike S2 (TD-003_spec.md),
 * and, on the store and in an app, those of TD-004 (AC1 to AC5).
 *
 * The app runs them on request (`?diag` in the address, or built with SLX_DIAGNOSTICS) and shows
 * the answers on the page, one as soon as it is in. They read, and they write to the app's own
 * storage; none of them sends a transaction. The two that change something press GET and UPDATE,
 * as a user does.
 */

export interface Diagnostic {
  id: string;
  question: string;
  result: string;
  /** True when the answer is what the plan expects, false when it is not, null when it is a fact. */
  ok: boolean | null;
}

/** `keccak256("totalApps()")[:4]`: asks the AppStore how many apps it holds. */
const TOTAL_APPS = '0xc97c4622';

/** A check that has no answer after this long is reported as failed, instead of hanging. */
const CHECK_TIMEOUT_MS = 20000;

/** How long a call to the shell may take before it counts as unanswered. */
const PING_TIMEOUT_MS = 8000;

/**
 * How long the start of a page may wait on the SDK's discovery probe. The SDK gives the probe
 * itself 3.5 seconds at the most.
 */
const PROBE_LIMIT_MS = 4000;

/**
 * How long the check of the store waits for its cards. The list comes from the package at once,
 * and from the chain afterwards, so the cards are there before this is over; a start that shows
 * none is a failure, and not a race with the check.
 */
const CARDS_WAIT_MS = 3000;

/**
 * How long the check of the update waits for a card that offers UPDATE. The storefront draws its
 * cards from the package at once and learns what the chain holds afterwards, so UPDATE comes some
 * time after the cards are there.
 */
const UPDATE_WAIT_MS = 6000;

// --- what the isolation frame says ---------------------------------------------------------------
// The frame that alone talks to the shell (src-tauri/isolation/) cannot be seen from here.
// It posts one description of itself (hook.js), and every call it forwards is an object whose
// `payload` has the keys `nonce`, `payload` and `contentType`. Both are kept for the check of
// the isolation pattern, which needs to tell why a call does not get through.

const isolationProbes: string[] = [];
const isolationPosted: string[] = [];

if (isTauri()) {
  window.addEventListener('message', (event: MessageEvent<unknown>) => {
    const data = event.data;
    if (data && typeof data === 'object' && 'slxIsolationProbe' in data) {
      isolationProbes.push(JSON.stringify(data.slxIsolationProbe));
    } else if (typeof data === 'string') {
      isolationPosted.push(`the text "${data}"`);
    } else if (data && typeof data === 'object') {
      isolationPosted.push(`an object with the keys ${Object.keys(data).join(', ') || '(none)'}`);
    }
  });
}

// --- storage the checks write and read back on a later launch ------------------------------
const DB_NAME = 'slx-app-checks';
const STORE = 'pairs';
const CACHE_NAME = 'slx-app-checks';
const MARKER_KEY = 'launch';

function indexedDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB could not be opened'));
  });
}

async function indexedDbGet(key: string): Promise<string | undefined> {
  const db = await indexedDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE, 'readonly').objectStore(STORE).get(key);
    request.onsuccess = () => resolve(request.result as string | undefined);
    request.onerror = () => reject(request.error);
  });
}

async function indexedDbPut(key: string, value: string): Promise<void> {
  const db = await indexedDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function cacheStorageGet(key: string): Promise<string | null> {
  if (!('caches' in globalThis)) return null;
  const cache = await caches.open(CACHE_NAME);
  const response = await cache.match(`/${CACHE_NAME}/${key}`);
  return response ? response.text() : null;
}

async function cacheStoragePut(key: string, value: string): Promise<void> {
  const cache = await caches.open(CACHE_NAME);
  await cache.put(`/${CACHE_NAME}/${key}`, new Response(value, { headers: { 'Content-Type': 'text/plain' } }));
}

// --- the checks -------------------------------------------------------------------------------

/** An answer: a plain fact, or a fact with a verdict (null: the plan expects nothing specific). */
type Answer = string | { result: string; ok: boolean | null };
type Check = () => Answer | Promise<Answer>;

async function answer(id: string, question: string, check: Check): Promise<Diagnostic> {
  try {
    const reply = await check();
    if (typeof reply === 'string') return { id, question, result: reply, ok: null };
    return { id, question, result: reply.result, ok: reply.ok };
  } catch (error) {
    return { id, question, result: `FAILED: ${error instanceof Error ? error.message : String(error)}`, ok: false };
  }
}

function run(id: string, question: string, check: Check): Promise<Diagnostic> {
  const tooLate = new Promise<Diagnostic>((resolve) => {
    setTimeout(
      () => resolve({ id, question, result: `FAILED: no answer within ${CHECK_TIMEOUT_MS / 1000} seconds`, ok: false }),
      CHECK_TIMEOUT_MS,
    );
  });
  return Promise.race([answer(id, question, check), tooLate]);
}

/** Write the marker when it is missing; say whether it was found from an earlier launch. */
async function storageCheck(label: string, get: () => Promise<string | null | undefined>, put: () => Promise<void>) {
  const found = await get();
  if (found) return { result: `persisted from an earlier launch ("${found}")`, ok: true };
  await put();
  return { result: 'written now; relaunch to see whether it persists', ok: null };
}

export interface DiagnosticsOptions {
  /** The profile the document is running with. */
  profile: NetworkProfile;
  /** The address of the local node, as built into the app. */
  localHost: string;
  catalog: CatalogManifest;
  /** Milliseconds since navigation start when the catalog was shown. */
  catalogShownAtMs: number;
  /** Called after every check, with the answers so far. */
  onProgress?: (results: Diagnostic[]) => void;
}

export async function runDiagnostics(options: DiagnosticsOptions): Promise<Diagnostic[]> {
  const { profile, localHost, catalog, catalogShownAtMs, onProgress } = options;
  const profiles = networkProfiles(localHost);
  const firstVerified = catalog.apps.find((app) => app.execMode === 1) as CatalogApp | undefined;
  const secondVerified = appOfTheStoreChecks(catalog);
  const appStore = '0xd64156efc916f4544ac4bc571f4a2563661619ce';

  const checks: [string, string, Check][] = [
    [
      '1-origin',
      'What page origin does the app have, and is it a secure context?',
      () => {
        const secure = window.isSecureContext;
        const subtle = typeof crypto !== 'undefined' && typeof crypto.subtle === 'object';
        return { result: `${location.href} · secure context: ${secure} · crypto.subtle: ${subtle}`, ok: secure && subtle };
      },
    ],
    [
      '2-endpoints',
      'Which RPC and pub/sub address does the SDK resolve for each profile?',
      () => {
        const lines: string[] = [];
        let clean = true;
        for (const name of ['local', 'public'] as const) {
          const { rpcUrl, pubsubWsUrls } = resolvedEndpoints(profiles, name);
          lines.push(`${name}: rpc ${rpcUrl} · pub/sub ${pubsubWsUrls.join(', ') || '(none)'}`);
          // No address may be one of the LAN validators, which the SDK picks by itself in some contexts.
          if ([rpcUrl, ...pubsubWsUrls].some((url) => url.includes('192.168.50.'))) clean = false;
          if (rpcUrl !== profiles[name].rpcUrl || !pubsubWsUrls.includes(profiles[name].pubsubWsUrl)) clean = false;
        }
        applyNetworkProfiles(profiles, profile.name); // back to the profile this document runs with
        // The SDK stores a subnet on every registration: the profiles must not pile up in its list.
        // Entries from elsewhere are none of the app's business and are only counted.
        const stored = SlxSubnetManager.getCustomSubnets();
        const own = stored.filter((subnet) => Object.values(profiles).some((item) => item.label === subnet.name));
        lines.push(`the SDK's subnet list holds ${stored.length} entries, ${own.length} of the app's`);
        if (own.length !== Object.keys(profiles).length) clean = false;
        return { result: lines.join(' | '), ok: clean };
      },
    ],
    [
      '3-node',
      'Does a call reach the local node at ws://<host>:18545?',
      async () => {
        const height = await slxNodeRpc(profiles.local.rpcUrl, 'eth_blockNumber', [], 6000);
        let apps = 'no answer';
        try {
          apps = String(parseInt(String(await slxNodeRpc(profiles.local.rpcUrl, 'eth_call', [{ to: appStore, data: TOTAL_APPS }, 'latest'], 6000)), 16));
        } catch {
          /* the AppStore does not answer on this chain */
        }
        return { result: `block ${parseInt(String(height), 16)} · AppStore at ${appStore} holds ${apps} app(s) · ${profiles.local.rpcUrl}`, ok: true };
      },
    ],
    [
      '4-idb',
      'Does IndexedDB persist between launches?',
      () => storageCheck('IndexedDB', () => indexedDbGet(MARKER_KEY), () => indexedDbPut(MARKER_KEY, new Date().toISOString())),
    ],
    [
      '4-cache',
      'Does CacheStorage persist between launches?',
      () => storageCheck('CacheStorage', () => cacheStorageGet(MARKER_KEY), () => cacheStoragePut(MARKER_KEY, new Date().toISOString())),
    ],
    [
      '5-blob',
      'Does a blob URL module import work?',
      async () => {
        const url = URL.createObjectURL(new Blob(['export const answer = 42;'], { type: 'text/javascript' }));
        try {
          const module = (await import(/* @vite-ignore */ url)) as { answer?: number };
          return { result: `imported; module answered ${module.answer}`, ok: module.answer === 42 };
        } finally {
          URL.revokeObjectURL(url);
        }
      },
    ],
  ];

  if (firstVerified) {
    checks.push([
      '6-bundle',
      `Does the SDK verify and gunzip a bundle (${firstVerified.slug})?`,
      async () => {
        const { AppStoreClient } = await import('@superlexicon/sdk');
        // The SDK's constructor takes { rpcUrl }; its declaration file says otherwise.
        const store = new AppStoreClient({ rpcUrl: profile.rpcUrl } as never);
        const bundle = await store.fetchVerifiedBundleHtml({
          uiHash: firstVerified.uiHash,
          fallbackBundleUrl: firstVerified.bundleUrl,
          slug: firstVerified.slug,
          title: firstVerified.title,
          forceRevalidate: true,
        });
        const response = await fetch(firstVerified.bundleUrl, { cache: 'no-store' });
        const gzip = new Uint8Array(await response.arrayBuffer());
        const hash = keccak256Hex(gzip);
        const bytes = new TextEncoder().encode(bundle.html).length;
        const ok =
          hash.toLowerCase() === firstVerified.uiHash.toLowerCase() &&
          bundle.html.trimStart().startsWith('<') &&
          bytes === firstVerified.uncompressedLen;
        return {
          result: `loaded from ${bundle.loadedFrom} · keccak256 of the gzip = ${hash.slice(0, 12)}… (catalog ${firstVerified.uiHash.slice(0, 12)}…) · ${bytes} bytes of HTML, catalog says ${firstVerified.uncompressedLen}`,
          ok,
        };
      },
    ]);
  }

  checks.push(
    [
      '7-isolation',
      'Does a call reach the native shell through the isolation pattern?',
      async () => {
        if (!isTauri()) return { result: 'not in the Tauri shell: no native call on this page', ok: null };
        const reply = await Promise.race([
          tauriPing('s2'),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), PING_TIMEOUT_MS)),
        ]);
        const element = document.querySelector<HTMLIFrameElement>('iframe#__tauri_isolation__');
        const frame = [
          isolationProbes.length ? `the isolation frame says: ${isolationProbes.join(' · ')}` : 'the isolation frame said nothing about itself',
          isolationPosted.length ? `it posted ${isolationPosted.join(', ')}` : 'it posted nothing',
          `the frame element here: src ${element?.getAttribute('src') ?? '(none)'}${element?.contentWindow ? '' : ', no window'}`,
        ].join(' · ');
        if (reply === null) {
          return { result: `no answer within ${PING_TIMEOUT_MS / 1000} seconds · ${frame}`, ok: false };
        }
        return { result: `the shell answered "${reply}" · ${frame}`, ok: reply.includes('s2') };
      },
    ],
    [
      '8-route',
      'How is an extension-less path (/app/probe) served?',
      async () => {
        const response = await fetch('/app/probe', { cache: 'no-store', redirect: 'manual' } as RequestInit);
        let served = '';
        if (response.type === 'basic') {
          const text = await response.text();
          const doc = /data-doc="([a-z]+)"/.exec(text)?.[1];
          served = ` · the "${doc ?? 'unknown'}" document answered (${text.length} characters)`;
        }
        return `status ${response.status} · type ${response.type} · redirected ${response.redirected} · address ${response.url}${served}`;
      },
    ],
    [
      '11-store',
      'Does the store list the bundled catalog, each app with its category and its size (AC1)? The version is a fact here: AC1 asks for it on an installed card and on the details of the app',
      async () => {
        const mount = document.querySelector('#store');
        // The cards are the client's storefront's (client/src/embedded-app-directory.js): an article
        // for an app, with its category and its size under its description.
        let cards = [...(mount?.querySelectorAll<HTMLElement>('article') ?? [])];
        const until = performance.now() + CARDS_WAIT_MS;
        while (cards.length < catalog.apps.length && performance.now() < until) {
          await new Promise((resolve) => setTimeout(resolve, 50));
          cards = [...(mount?.querySelectorAll<HTMLElement>('article') ?? [])];
        }
        const seenAt = Math.round(performance.now());
        const shown = new Set(cards.map(slugOfCard));
        const missing = catalog.apps.filter((app) => !shown.has(app.slug)).map((app) => app.slug);
        // The categories are the entries of the storefront's sidebar, each with its name and its
        // count. A name is the second span of an entry, after its icon.
        const categories = [...(mount?.querySelectorAll<HTMLElement>('[data-ed="catNav"] .slx-store-nav-btn') ?? [])]
          .map((entry) => ({ label: entry.firstElementChild?.lastElementChild?.textContent?.trim() ?? '', count: Number(entry.querySelector('.slx-store-nav-cnt')?.textContent ?? '0') }))
          .filter(({ label }) => label);
        const facts = cards.map((card) => (card.querySelector('.slx-app-submeta')?.textContent ?? '').replace(/\s+/g, ' '));
        const texts = cards.map((card) => (card.textContent ?? '').replace(/\s+/g, ' '));
        const withCategory = facts.filter((text) => categories.some(({ label }) => text.includes(label))).length;
        const withSize = facts.filter((text) => /\d+(\.\d+)?\s?(KB|MB|bytes)\b/i.test(text)).length;
        const withVersion = texts.filter((text) => /v\d+\.\d+\.\d+/.test(text)).length;
        const result = [
          `${cards.length} cards for ${catalog.apps.length} apps in the catalog${cards.length ? `, seen at ${seenAt} ms after the page began` : ''}${missing.length ? ` · missing: ${missing.join(', ')}` : ''}`,
          `a category on ${withCategory} (${categories.map(({ label, count }) => `${label} ${count}`).join(', ')})`,
          `a size on ${withSize}`,
          `a version on ${withVersion} card(s): the installed ones. AC1 asks for the category and the size, as the store of superlexicon-slides does (D14); the version is on an installed card and on the details of the app`,
        ].join(' · ');
        return {
          result,
          ok: cards.length === catalog.apps.length && missing.length === 0 && withCategory === cards.length && withSize === cards.length,
        };
      },
    ],
    [
      '12-get',
      `Does GET install an app from the node's 0x0101 store, verified against the catalog and cached (AC2)? It presses GET on "${secondVerified?.slug ?? '(none)'}"`,
      async () => {
        if (!secondVerified) return { result: 'no verified app in the catalog', ok: false };
        const { SlxPersonalAppContainer, SlxUiBundleCache } = await import('@superlexicon/sdk');
        const { slug, uiHash, compressedLen, uncompressedLen } = secondVerified;
        // The storefront draws its card again at each step, so the card is looked up again each time.
        const cardState = () => [...(cardOf(slug)?.querySelectorAll('button, a.slx-pill-open') ?? [])].map((el) => el.textContent?.trim()).join(' | ');
        // What the storefront says of its last action, where it says it (src/boot/storefront.ts).
        const toast = storeNotice;
        const cachedBefore = Boolean((await SlxUiBundleCache.getVerifiedHtml(uiHash))?.html);
        const button = [...(cardOf(slug)?.querySelectorAll('button') ?? [])].find((el) => el.textContent?.trim() === 'GET');
        if (!button) return { result: `"${slug}" has no GET button: it is installed already (${cardState()})`, ok: null };
        // The storefront answers a press on the button, as it does a tap.
        const started = performance.now();
        button.click();
        let state = '';
        let note = '';
        let sawInstalling = false;
        for (let i = 0; i < 400; i += 1) {
          await new Promise((resolve) => setTimeout(resolve, 50));
          state = cardState();
          note = toast();
          if (/OPEN/.test(state) || /^⚠/.test(note)) break;
          // A GET that fails before any app is installed leaves no message (F80): the button says
          // INSTALLING, then GET again.
          if (/INSTALLING/.test(state)) sawInstalling = true;
          else if (sawInstalling) break;
        }
        const ms = Math.round(performance.now() - started);
        if (!/OPEN/.test(state) && !note && !/INSTALLING/.test(state)) note = '(the storefront says nothing: no app was installed before)';
        const record = SlxPersonalAppContainer.getInstalled(slug);
        const raw = await SlxUiBundleCache.getRawBundle(uiHash);
        const hash = raw?.bytes?.length ? keccak256Hex(new Uint8Array(raw.bytes)) : '';
        const html = (await SlxUiBundleCache.getVerifiedHtml(record?.uiHash || uiHash))?.html ?? '';
        const bytes = new TextEncoder().encode(html).length;
        const same = (a: string | undefined, b: string) => String(a ?? '').toLowerCase() === b.toLowerCase();
        const facts = [
          `${ms} ms · the card says "${state}"${note ? ` · the notice "${note}"` : ''}`,
          `the gzip in the local cache: ${raw?.bytes?.length ?? 0} bytes (catalog ${compressedLen}), keccak256 ${hash.slice(0, 12)}… (catalog ${uiHash.slice(0, 12)}…)`,
          `${bytes} bytes of HTML (catalog ${uncompressedLen})`,
          `the cache held this bundle before the press: ${cachedBefore ? 'yes' : 'no'}`,
        ].join(' · ');
        return {
          result: facts,
          ok: /OPEN/.test(state) && same(record?.uiHash, uiHash) && same(hash, uiHash) && bytes === uncompressedLen,
        };
      },
    ],
    [
      '12-update',
      'When a new release of an installed app is on the chain, does the store show UPDATE for that app, and does choosing it fetch, verify and cache the new bundle (AC5, recipe R3)? It presses UPDATE on the first card that offers it',
      async () => {
        const { AppStoreClient, SlxPersonalAppContainer, SlxUiBundleCache } = await import('@superlexicon/sdk');
        // The SDK's constructor takes { rpcUrl }; its declaration file says otherwise.
        const store = new AppStoreClient({ rpcUrl: profile.rpcUrl } as never);
        const lower = (value: unknown) => String(value ?? '').toLowerCase();
        /** What a record says of a release: the three fields the SDK compares when it looks for an update. */
        type Release = { slug?: string; slugId?: string; uiHash?: string; wasmCodeHash?: string; defaultHfsAddr?: string };
        const installed = catalog.apps.flatMap((app) => {
          const record = SlxPersonalAppContainer.getInstalled(app.slug) as Release | null;
          return record ? [{ app, record }] : [];
        });
        if (installed.length === 0) {
          return { result: 'no app of the catalog is installed on this start: not asked, as AC5 is about an app that is', ok: null };
        }
        // Whether a record is another release than the one installed. As the SDK compares (F31): a
        // zero is no value, and no difference.
        const zeroHash = `0x${'00'.repeat(32)}`;
        const zeroAddress = `0x${'00'.repeat(20)}`;
        const isAnotherRelease = (latest: Partial<Release> | undefined, record: Release): boolean => {
          if (!latest) return false;
          const ui = lower(latest.uiHash);
          const wasm = lower(latest.wasmCodeHash);
          const address = lower(latest.defaultHfsAddr);
          return (
            (ui !== zeroHash && lower(record.uiHash) !== zeroHash && ui !== lower(record.uiHash)) ||
            (wasm !== zeroHash && wasm !== lower(record.wasmCodeHash)) ||
            (address !== zeroAddress && address !== lower(record.defaultHfsAddr))
          );
        };
        // Where the storefront can learn of a new release of an installed app: on the chain, which
        // it merges into its list after the cards are drawn, and in the catalog of this build.
        const newReleases = async (): Promise<{ chain: string[] | null; catalog: string[] }> => {
          const inTheCatalog = installed.filter(({ app, record }) => isAnotherRelease(app, record)).map(({ app }) => app.slug);
          let reachable = true;
          await slxNodeRpc(profiles.local.rpcUrl, 'eth_blockNumber', [], 4000).catch(() => {
            reachable = false;
          });
          if (!reachable) return { chain: null, catalog: inTheCatalog };
          const onChain: Array<Record<string, unknown>> = await store.fetchOnChainApps();
          const onTheChain = installed
            .filter(({ app, record }) => isAnotherRelease(onChain.find((item) => lower(item.slugId) === lower(record.slugId ?? app.slugId)), record))
            .map(({ app }) => app.slug);
          return { chain: onTheChain, catalog: inTheCatalog };
        };
        const buttons = () => [...document.querySelectorAll<HTMLButtonElement>('#store button[data-ed-update]')];
        const started = performance.now();
        let waiting = buttons();
        let newer: { chain: string[] | null; catalog: string[] } | null = null;
        if (waiting.length === 0) {
          newer = await newReleases();
          // It waits for UPDATE only where one can come from: what the storefront merges when the node answers, else the catalog.
          const source = newer.chain === null ? newer.catalog : newer.chain;
          while (waiting.length === 0 && source.length > 0 && performance.now() - started < UPDATE_WAIT_MS) {
            await new Promise((resolve) => setTimeout(resolve, 100));
            waiting = buttons();
          }
        }
        const waited = Math.round(performance.now() - started);
        if (waiting.length === 0) {
          // What the store had to show is said too: a store that shows no UPDATE where one waits is not one with nothing to show.
          const { chain, catalog: inTheCatalog } = newer!;
          const said = [
            chain === null
              ? 'the node did not answer'
              : chain.length > 0
                ? `the chain holds a new release of ${chain.join(', ')}`
                : `the chain holds the release installed of each of the ${installed.length} installed`,
            inTheCatalog.length > 0 ? `the catalog of this build holds another release of ${inTheCatalog.join(', ')}` : '',
          ]
            .filter(Boolean)
            .join(' · ');
          if (chain !== null && chain.length > 0) return { result: `no card offers UPDATE, ${waited} ms after this check began: ${said}`, ok: false };
          return { result: `no card offers UPDATE: ${said}. Not asked: a new release of an installed app is published on the chain first (recipe R3)`, ok: null };
        }
        const button = waiting[0] as HTMLButtonElement;
        const slug = button.getAttribute('data-ed-update') ?? '';
        const offered = waiting.map((item) => item.getAttribute('data-ed-update') ?? '');
        const before = SlxPersonalAppContainer.getInstalled(slug);
        const inTheCatalog = catalog.apps.find((app) => app.slug === slug);
        // The storefront draws the card again at each step, so the card is looked up again each time.
        const cardState = () => [...(cardOf(slug)?.querySelectorAll('button, a.slx-pill-open') ?? [])].map((el) => el.textContent?.trim()).join(' | ');
        const metaOf = () => (cardOf(slug)?.querySelector('.slx-app-submeta')?.textContent ?? '').replace(/\s+/g, ' ').trim();
        const readBefore = metaOf();
        const noteBefore = storeNotice();
        // Whether the storefront tells of a failure since the press: it says so in its dock, where it shows one.
        const failedNow = () => {
          const note = storeNotice();
          return note.startsWith('⚠') && note !== noteBefore;
        };
        const pressed = performance.now();
        button.click();
        let state = '';
        // The card says UPDATING… while the storefront updates, and once more when it is done: OPEN, or UPDATE again after a failure.
        for (let i = 0; i < 200; i += 1) {
          await new Promise((resolve) => setTimeout(resolve, 50));
          state = cardState();
          if (cardOf(slug)?.querySelector('[data-ed-update]') === null || failedNow()) break;
        }
        const ms = Math.round(performance.now() - pressed);
        const after = SlxPersonalAppContainer.getInstalled(slug);
        const newHash = lower(after?.uiHash);
        const oldHash = lower(before?.uiHash);
        const raw = newHash ? await SlxUiBundleCache.getRawBundle(newHash) : null;
        const hash = raw?.bytes?.length ? keccak256Hex(new Uint8Array(raw.bytes)) : '';
        const html = newHash ? (await SlxUiBundleCache.getVerifiedHtml(newHash))?.html ?? '' : '';
        const bytes = new TextEncoder().encode(html).length;
        // The SDK puts the release before out of the cache when no other app uses it (updateApp).
        const oldLeft = oldHash && oldHash !== newHash ? Boolean((await SlxUiBundleCache.getRawBundle(oldHash))?.bytes?.length) : null;
        const recordAfter: { version?: string; compressedLen?: number; uncompressedLen?: number } | null = after ?? null;
        const catalogApp = inTheCatalog ?? null;
        const catalogHasIt = catalogApp !== null && lower(catalogApp.uiHash) === newHash;
        // What the sizes are to be: what the record says, else what the catalog says when it has this bundle.
        const positive = (value: unknown): value is number => typeof value === 'number' && value > 0;
        const gzipExpected = positive(recordAfter?.compressedLen) ? recordAfter.compressedLen : catalogHasIt ? catalogApp.compressedLen : undefined;
        const htmlExpected = positive(recordAfter?.uncompressedLen) ? recordAfter.uncompressedLen : catalogHasIt ? catalogApp.uncompressedLen : undefined;
        const stillOffered = buttons().filter((item) => item.getAttribute('data-ed-update') !== slug).length;
        const facts = [
          `UPDATE on ${offered.length} card(s) of ${installed.length} installed, ${waited} ms after this check began: ${offered.join(', ')} · the card read "${readBefore}"`,
          `before: v${before?.version ?? '?'} at ${oldHash.slice(0, 12)}…`,
          `pressed: ${ms} ms · the card says "${state}" · the notice "${storeNotice() || '(none)'}"`,
          `after: v${recordAfter?.version ?? '?'} at ${newHash.slice(0, 12)}… · the gzip in the local cache: ${raw?.bytes?.length ?? 0} bytes (expected ${gzipExpected ?? 'nothing known'}), keccak256 ${hash.slice(0, 12)}… (the record ${newHash.slice(0, 12)}…) · ${bytes} bytes of HTML (expected ${htmlExpected ?? 'nothing known'})`,
          catalogApp
            ? `the catalog of this build: v${catalogApp.version}, ${catalogHasIt ? 'the same bundle' : 'the release before'}`
            : 'the app is not in the catalog of this build',
          `the release before is ${oldLeft === null ? 'the same bundle' : oldLeft ? 'still' : 'no longer'} in the cache`,
          `${stillOffered} other card(s) offer UPDATE`,
        ].join(' · ');
        const updated = cardOf(slug)?.querySelector('[data-ed-update]') === null && /OPEN/.test(state);
        return {
          result: facts,
          ok:
            Boolean(after && before) &&
            oldHash !== newHash &&
            lower(hash) === newHash &&
            (gzipExpected === undefined || raw?.bytes?.length === gzipExpected) &&
            (htmlExpected === undefined || bytes === htmlExpected) &&
            updated &&
            !failedNow(),
        };
      },
    ],
    [
      '13-offline',
      'With the node unreachable, is an installed app still in the local cache, ready to open (AC4)? The answer is a verdict only with the node stopped (recipe R2)',
      async () => {
        const { SlxPersonalAppContainer, SlxUiBundleCache } = await import('@superlexicon/sdk');
        let reachable = true;
        await slxNodeRpc(profiles.local.rpcUrl, 'eth_blockNumber', [], 4000).catch(() => {
          reachable = false;
        });
        const installed = catalog.apps.flatMap((app) => {
          const record = SlxPersonalAppContainer.getInstalled(app.slug);
          return record ? [{ app, record }] : [];
        });
        let cached = 0;
        let bytes = 0;
        for (const { record } of installed) {
          const html = (await SlxUiBundleCache.getVerifiedHtml(record.uiHash))?.html;
          if (html) {
            cached += 1;
            bytes = new TextEncoder().encode(html).length;
          }
        }
        // What the cards of the installed apps offer, where the store is on screen (src/boot/storefront.ts).
        const openOn = installed.filter(({ app }) => cardOf(app.slug)?.querySelector('a.slx-pill-open, a.slx-subact-btn[href^="/app/"]')).length;
        const updateOn = installed.filter(({ app }) => cardOf(app.slug)?.querySelector('[data-ed-update]')).length;
        const result = `node reachable: ${reachable} · installed: ${installed.length} (${installed.map(({ app }) => app.slug).join(', ') || 'none'}) · with the verified HTML in the local cache: ${cached}${installed.length ? ` · the last: ${bytes} bytes, catalog says ${installed.at(-1)?.app.uncompressedLen}` : ''} · their cards: OPEN on ${openOn}${updateOn ? `, UPDATE on ${updateOn}, each with a way to open the version installed` : ''}`;
        if (reachable) return { result: `${result} · the client's host document opens an installed app from this cache, node or no node`, ok: null };
        return { result, ok: installed.length > 0 && cached === installed.length };
      },
    ],
    [
      '14-navigation',
      'Does the shell keep the window from going to an address outside the app (AC8)? The check tries two: a host that does not exist, and a page of this computer',
      async () => {
        if (!isTauri()) return { result: 'not in the Tauri shell: a browser goes where a page says', ok: null };
        // A mark on this page: a window that went away is no longer this page, and its mark is gone with it.
        const try_ = async (address: string): Promise<boolean> => {
          const mark = `check-${Date.now()}`;
          document.documentElement.dataset.navigationCheck = mark;
          location.assign(address);
          await new Promise((resolve) => setTimeout(resolve, 1500));
          const stayed = document.documentElement.dataset.navigationCheck === mark;
          delete document.documentElement.dataset.navigationCheck;
          return stayed;
        };
        const outside = 'https://navigation-check.invalid/';
        const outsideDenied = await try_(outside);
        // While the app is developed, its page is the dev server's own: the loopback is allowed there on purpose.
        const developed = location.hostname === 'localhost' && location.port === '1420';
        const loopback = 'http://127.0.0.1:18545/';
        const loopbackDenied = developed ? null : await try_(loopback);
        return {
          result: [
            outsideDenied
              ? `denied: the window is still on the app after it tried ${outside}. The shell's log says "navigation denied: ${outside}"`
              : `not denied: the window left the app for ${outside}`,
            loopbackDenied === null
              ? `${loopback}: not tried, as this page is the dev server's`
              : loopbackDenied
                ? `denied: the window is still on the app after it tried ${loopback}, a page of this computer. The shell's log says "navigation denied: ${loopback}"`
                : `not denied: the window went to ${loopback}, a page of this computer`,
          ].join(' · '),
          ok: outsideDenied && loopbackDenied !== false,
        };
      },
    ],
    [
      '10-probe',
      `How long does the SDK's discovery probe hold up the start of the page (F16)? It asks the seed the SDK picks by itself, which this app refuses at the socket`,
      async () => {
        // The wallet header runs the probe at the start, and the first read of the deployments
        // data waits on it: when that read happened says how long the start was held up. Left to
        // the SDK alone, on a network where the validator does not answer, that was 42 seconds.
        // (The time comes from the app's own fetch, as the page keeps no resource times on the
        // app's origin.)
        const readAt = firstFetchAt.get(profile.manifestUrl);
        const counts = new Map<string, number>();
        for (const address of refused) counts.set(address, (counts.get(address) ?? 0) + 1);
        const refusedSoFar = [...counts].map(([address, times]) => `${address} (${times}×)`).join(', ') || 'nothing';
        // The SDK keeps the probe of the start as the answer of every later call, so this measures nothing new.
        const started = performance.now();
        await SlxSubnetManager.refreshDiscoveryMetadata().catch(() => null);
        const ok = readAt !== undefined && readAt < PROBE_LIMIT_MS;
        return {
          result: `the deployments data was first read at ${readAt === undefined ? 'no' : Math.round(readAt)} ms after the page began · refused so far: ${refusedSoFar} · a further probe answered in ${Math.round(performance.now() - started)} ms`,
          ok,
        };
      },
    ],
    [
      '10-windows-seed',
      `Does the app refuse the address the SDK would guess on Windows (F17)? Read here, as this is not a Windows machine: the rule is asked for the address itself`,
      () => {
        const guess = 'ws://tauri.localhost:8545';
        const why = refusalOf(guess);
        const own = refusalOf(profile.rpcUrl);
        return {
          result: why === null ? `${guess}: not refused` : `${guess}: refused (${why}) · the node of the profile, ${profile.rpcUrl}: ${own === null ? 'not refused, as it must be' : `REFUSED (${own})`}`,
          ok: why !== null && own === null,
        };
      },
    ],
    [
      '16-csp',
      'Is the content security policy in force, as decided (AC8, D18)? It tries a script from an outside address, a connection, an inline snippet, an inline handler, an inline style, a blob module, WebAssembly and eval',
      () => policyCheck(),
    ],
    [
      '16-refusals',
      'Did the content security policy refuse anything else on this page (AC8, D18)? A refusal is the policy in the way of something the app tried',
      () => {
        // The check above refuses a script on purpose: its own probes are left out.
        const others = refusedByPolicy().filter((refusal) => !/^https:\/\/csp-/.test(refusal.address));
        return { result: others.length === 0 ? 'nothing else was refused' : `refused: ${refusalsAsText(others)}`, ok: others.length === 0 };
      },
    ],
    [
      '18-links',
      'Is a link that leaves the app answered with a notice (D25)? It clicks one, to an address that does not exist, and reads the rule for three links',
      () => {
        const { leaves, notice } = outsideLinkAnswer();
        return { result: `${notice ? `yes: a notice names the address (${notice})` : 'no: nothing answered the click'} · the rule: ${leaves}`, ok: notice !== null && /a page of the app stays.*github\.com leaves.*javascript: stays/.test(leaves) };
      },
    ],
  );

  const results: Diagnostic[] = [];
  for (const [id, question, check] of checks) {
    results.push(await run(id, question, check));
    onProgress?.(results);
  }

  const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
  const storeShown = performance.getEntriesByName('slx:store-shown')[0]?.startTime;
  results.push({
    id: '9-baseline',
    question: 'Baseline numbers',
    result:
      `catalog shown at ${Math.round(catalogShownAtMs)} ms · DOM content loaded at ${Math.round(navigation?.domContentLoadedEventEnd ?? 0)} ms · ` +
      `page loaded at ${Math.round(navigation?.loadEventEnd ?? 0)} ms · checks ended at ${Math.round(performance.now())} ms · ` +
      `memory: ${'memory' in performance ? 'available' : 'not reported by WebKit'}` +
      (storeShown === undefined ? '' : ` · storefront mounted at ${Math.round(storeShown)} ms`),
    ok: null,
  });
  onProgress?.(results);

  return results;
}

/**
 * Click a link that leaves the app, as the checks do, and read the rule for three links: a page
 * of the app, GitHub, and what is not an address (D25, src/boot/outside-links.ts).
 */
function outsideLinkAnswer(): { notice: string | null; leaves: string } {
  const notice = outsideLinkNotice();
  const leaves = (href: string) => {
    const link = document.createElement('a');
    link.href = href;
    return leavesTheApp(link) ? 'leaves' : 'stays';
  };
  return { notice, leaves: `a page of the app ${leaves('/apps.html')}, github.com ${leaves('https://github.com/superlexicon')}, javascript: ${leaves('javascript:void(0)')}` };
}

/** The check of the content security policy (D18). */

/** How long the check of the policy gives the browser to answer, or to run something. */
const POLICY_WAIT_MS = 700;

/**
 * The check of the content security policy (AC8, D18): what this document can do under it.
 *
 * Each refusal is an event the browser sends. The check listens for them while it tries one
 * thing of each kind the policy decides on. Where no policy is in force, it says so: that is a
 * failure in the shell, which has to set it, and a plain fact in a desktop browser that is not
 * served with the policy.
 */
async function policyCheck(): Promise<Answer> {
  type Seen = { directive: string; address: string };
  const seen: Seen[] = [];
  const listen = (event: SecurityPolicyViolationEvent) => seen.push({ directive: event.effectiveDirective, address: event.blockedURI });
  document.addEventListener('securitypolicyviolation', listen);
  const wait = () => new Promise<void>((resolve) => setTimeout(resolve, POLICY_WAIT_MS));
  const refusedSince = (before: number, directive: string) => seen.slice(before).filter((item) => item.directive.startsWith(directive));
  const page = window as unknown as Record<string, unknown>;
  const lines: string[] = [];
  let asDecided = true;
  /** Say of one thing whether the policy let it pass. `whenGood` names what the decided policy does with it. */
  const say = (part: string, passes: boolean, whenGood: 'allowed' | 'refused' = 'allowed') => {
    const good = passes === (whenGood === 'allowed');
    lines.push(`${part}: ${passes ? 'allowed' : 'refused'}${good ? '' : ' (not as decided)'}`);
    if (!good) asDecided = false;
  };

  try {
    // 1. A script from an address outside the app: what the policy is for.
    const outside = 'https://csp-check.invalid/slx-policy-check.js';
    let before = seen.length;
    const script = document.createElement('script');
    script.src = outside;
    document.body.append(script);
    await wait();
    const refusal = refusedSince(before, 'script-src')[0];
    script.remove();
    if (!refusal) {
      const where = isTauri()
        ? 'in the shell, which sets it'
        : document.querySelector('meta[http-equiv="Content-Security-Policy" i]')
          ? 'although the page names one in a meta tag'
          : 'in a desktop browser that is not served with it';
      return { result: `no content security policy is in force in this document (${where})`, ok: isTauri() ? false : null };
    }
    lines.push(`a script from an outside address: refused by ${refusal.directive}`);

    // 2. A connection to an address outside the app: left open (D18). The address does not exist,
    //    so the request fails on its own; what matters is that the policy does not refuse it.
    before = seen.length;
    void fetch('https://csp-connect-check.invalid/', { mode: 'no-cors' }).catch(() => null);
    await wait();
    say('a connection to an outside address', refusedSince(before, 'connect-src').length === 0);

    // 3. A short inline snippet, as the client's wallet header and the store apps use them.
    const snippet = document.createElement('script');
    snippet.textContent = 'window.__slxPolicySnippet = 1;';
    document.body.append(snippet);
    snippet.remove();
    say('an inline snippet', page.__slxPolicySnippet === 1);
    delete page.__slxPolicySnippet;

    // 4. An inline handler, as `onclick="event.stopPropagation()"` on the notices of apps.
    const image = document.createElement('img');
    image.setAttribute('onerror', 'window.__slxPolicyHandler = 1;');
    image.src = '/slx-policy-check-missing.png';
    document.body.append(image);
    await wait();
    image.remove();
    say('an inline handler', page.__slxPolicyHandler === 1);
    delete page.__slxPolicyHandler;

    // 5. An inline style, as a style sheet of the SDK and a `style` attribute of a screen.
    const probe = document.createElement('div');
    probe.id = 'slx-policy-check';
    probe.style.backgroundColor = 'rgb(4, 5, 6)';
    const style = document.createElement('style');
    style.textContent = '#slx-policy-check { color: rgb(1, 2, 3); }';
    document.body.append(probe, style);
    const view = getComputedStyle(probe);
    const styled = view.color === 'rgb(1, 2, 3)' && view.backgroundColor === 'rgb(4, 5, 6)';
    probe.remove();
    style.remove();
    say('an inline style', styled);

    // 6. A module made on the device: the way the client's host runtime runs a store app.
    const url = URL.createObjectURL(new Blob(['export const answer = 16;'], { type: 'text/javascript' }));
    let imported = false;
    try {
      imported = (await import(/* @vite-ignore */ url)).answer === 16;
    } catch {
      /* refused */
    } finally {
      URL.revokeObjectURL(url);
    }
    say('a module from a blob', imported);

    // 7. WebAssembly, for the contracts of the SDK.
    if (typeof WebAssembly === 'undefined') lines.push('WebAssembly: not on this device');
    else {
      let compiled = true;
      try {
        new WebAssembly.Module(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]));
      } catch {
        compiled = false;
      }
      say('WebAssembly', compiled);
    }

    // 8. Code built from text: refused, as the policy leaves `eval` out.
    let evaluated = false;
    try {
      (0, eval)('1 + 1');
      evaluated = true;
    } catch {
      /* refused */
    }
    say('eval', evaluated, 'refused');
    let built = false;
    try {
      new Function('return 1')();
      built = true;
    } catch {
      /* refused */
    }
    say('new Function', built, 'refused');
  } finally {
    document.removeEventListener('securitypolicyviolation', listen);
  }
  return { result: lines.join(' · '), ok: asDecided };
}

/** Whether the checks run at the start of a document: built with SLX_DIAGNOSTICS, or `?diag` in the address. */
export function diagnosticsRequested(): boolean {
  if (import.meta.env.SLX_DIAGNOSTICS) return true;
  return new URLSearchParams(window.location.search).has('diag');
}

/**
 * Whether the app walks the Settings screen: built with SLX_DIAGNOSTICS=settings. The store
 * presses its link to Settings; the screen reads itself, presses the other network and back, and
 * reads itself again (src/boot/settings-walk.ts). So the screen is checked the same way on every
 * system: AC7.
 */
export function diagnosticsWalksSettings(): boolean {
  return import.meta.env.SLX_DIAGNOSTICS === 'settings';
}

/**
 * Whether the app is asked to walk its apps: built with SLX_DIAGNOSTICS=apps, or `?diag=apps` in
 * the address of the store. The store then presses GET and OPEN on each app of the catalog, and
 * the page of each app presses "← Store" after reading itself
 * (src/boot/apps-walk.ts). So the apps are checked the same way on every system, under the
 * content security policy.
 */
export function diagnosticsWalksApps(): boolean {
  return import.meta.env.SLX_DIAGNOSTICS === 'apps' || new URLSearchParams(window.location.search).get('diag') === 'apps';
}

/**
 * Whether the store, its checks done, opens an app: built with SLX_DIAGNOSTICS=open. The host
 * document then runs its own checks (runHostDiagnostics). So the way from the store into an app
 * is walked the same way on every system.
 */
export function diagnosticsOpensApp(): boolean {
  return import.meta.env.SLX_DIAGNOSTICS === 'open';
}

/**
 * The app the store checks work with: the GET check installs it, and a build that opens an app
 * (diagnosticsOpensApp) opens it. It is another one than the first, whose bundle the bundle check
 * puts in the cache.
 */
export function appOfTheStoreChecks(catalog: CatalogManifest): CatalogApp | undefined {
  return catalog.apps.filter((app) => app.execMode === 1)[1];
}

// --- the checks of the host document -----------------------------------------------------------

/** How long the host document waits for the app to take over the page. */
const TAKEOVER_TIMEOUT_MS = 20000;

/** What the host document shows of the app it opened: one block of text, above the app. */
function showHostDiagnostics(text: string): void {
  let section = document.getElementById('diagnostics');
  if (!section) {
    section = document.createElement('section');
    section.id = 'diagnostics';
    section.className = 'host-diagnostics';
    const title = document.createElement('h2');
    title.textContent = 'Diagnostics';
    section.append(title, document.createElement('pre'));
    document.body.append(section);
  }
  section.querySelector('pre')!.textContent = text;
}

/** What the page of an app looks like to the host document. */
export type AppState = 'loading' | 'gate' | 'error' | 'mounted';

/** The text of the page, as one line. */
export function pageText(): string {
  return (document.body.textContent ?? '').replace(/\s+/g, ' ').trim();
}

/**
 * Read what the client's host boot put on the page. An installed app takes the page at once;
 * one that is not installed gets its install gate (a title that starts with "⬇ Install"); an
 * app the node does not have gets an error card (text that starts with "⚠").
 * (client/src/app-host-boot.js, client/src/app-host-runtime.js)
 */
export function appStateOfThePage(): AppState {
  const title = document.title.trim();
  const text = pageText();
  const others = [...document.body.children].filter((el) => el.id !== 'slx-store-button' && el.id !== 'diagnostics');
  if (others.length === 0 || text.length <= 40 || /^SuperLexicon$/.test(title) || /^📡|Querying Validator Node/.test(text)) return 'loading';
  if (/^⬇ Install/.test(title)) return 'gate';
  if (/^⚠/.test(text)) return 'error';
  return 'mounted';
}

/** Wait until the app is on screen, or its gate or an error card is, or for as long as the host document waits. */
export async function waitForTheApp(): Promise<{ state: AppState; at: number }> {
  const started = performance.now();
  let state: AppState = 'loading';
  let at = Math.round(performance.now());
  while (state === 'loading' && performance.now() - started < TAKEOVER_TIMEOUT_MS) {
    state = appStateOfThePage();
    at = Math.round(performance.now());
    if (state === 'loading') await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return { state, at };
}

/** The app the address of the host document asks for: `/app/<slug>`, or `?app=<slug>`. */
export function requestedSlug(): string {
  return /\/app\/([a-z0-9_-]+)/.exec(location.pathname)?.[1] ?? new URLSearchParams(location.search).get('app') ?? '';
}

/**
 * The checks of the host document, the page an app takes over (AC3 and AC4): did the app take
 * over the page, how soon, is it the installed one, and was the node reachable.
 */
export async function runHostDiagnostics(options: { profile: NetworkProfile; catalog: CatalogManifest }): Promise<Diagnostic[]> {
  const { profile, catalog } = options;
  const slug = requestedSlug();
  const app = catalog.apps.find((item) => item.slug === slug);

  const { state, at } = await waitForTheApp();

  const results: Diagnostic[] = [];
  const onScreen = pageText().slice(0, 160);
  const title = document.title.slice(0, 60);
  results.push({
    id: 'H1-app',
    question: `Does the app the address asks for ("${slug}") take over the page?`,
    result:
      state === 'mounted'
        ? `yes: the app is on screen ${at} ms after the page began · "${title}" · on screen: "${onScreen}"`
        : state === 'gate'
          ? `no: its install gate is on screen, ${at} ms after the page began. The app is not installed; the gate offers to retrieve its bundle from the node. · "${title}"`
          : state === 'error'
            ? `no: an error card is on screen, ${at} ms after the page began · "${onScreen}"`
            : `no: nothing took over the page within ${TAKEOVER_TIMEOUT_MS / 1000} seconds · on screen: "${onScreen}"`,
    ok: state === 'mounted' ? true : state === 'gate' ? null : false,
  });

  let installed = 'no record of it';
  let cache = 'no HTML in the local cache';
  try {
    const { SlxPersonalAppContainer, SlxUiBundleCache } = await import('@superlexicon/sdk');
    const record = slug ? SlxPersonalAppContainer.getInstalled(slug) : null;
    if (record) {
      installed = `installed as v${record.version ?? '?'} at ${String(record.uiHash ?? '').slice(0, 12)}…`;
      const html = (await SlxUiBundleCache.getVerifiedHtml(record.uiHash))?.html ?? '';
      if (html) cache = `${new TextEncoder().encode(html).length} bytes of HTML in the local cache${app ? ` (catalog ${app.uncompressedLen})` : ''}`;
    }
  } catch (error) {
    installed = `the SDK did not answer: ${error instanceof Error ? error.message : String(error)}`;
  }
  results.push({ id: 'H2-installed', question: 'Is the app installed, and is its verified bundle in the local cache?', result: `${installed} · ${cache}`, ok: null });

  let reachable = true;
  await slxNodeRpc(profile.rpcUrl, 'eth_blockNumber', [], 4000).catch(() => {
    reachable = false;
  });
  results.push({
    id: 'H3-node',
    question: 'With the app on screen: is the node reachable?',
    result: `${reachable ? 'yes' : 'no'} · ${profile.rpcUrl} · ${state === 'mounted' ? 'the app is on screen' : 'the app is not on screen'}`,
    ok: null,
  });

  // What the policy refused on this page, from its start: a refusal is the policy in the way of
  // something the client or the app tried. (src/boot/policy.ts keeps them; it is imported first.)
  const refusals = refusedByPolicy();
  results.push({
    id: 'H4-policy',
    question: 'Did the content security policy refuse anything on this page (AC8, D18)?',
    result: refusals.length === 0 ? 'the policy refused nothing' : `the policy refused ${refusals.length} thing(s): ${refusalsAsText(refusals)}`,
    ok: refusals.length === 0,
  });

  {
    // On the page of an app too: a link that leaves the app gets the notice (D25).
    const { leaves, notice } = outsideLinkAnswer();
    results.push({
      id: 'H5-links',
      question: 'Is a link that leaves the app answered with a notice on this page (D25)?',
      result: `${notice ? `yes: a notice names the address (${notice})` : 'no: nothing answered the click'} · the rule: ${leaves}`,
      ok: notice !== null && /a page of the app stays.*github\.com leaves.*javascript: stays/.test(leaves),
    });
  }

  showHostDiagnostics(formatDiagnostics(results));
  // Last, and not waited for: the page has its answers whatever the shell does.
  void reportDiagnostics(results, 'host diagnostics');
  return results;
}

/** Plain text, one line per check, for the page and for the log. */
export function formatDiagnostics(results: Diagnostic[]): string {
  return results
    .map((result) => {
      const mark = result.ok === null ? '·' : result.ok ? 'ok' : 'FAILED';
      return `[${mark}] ${result.id} ${result.question}\n       ${result.result}`;
    })
    .join('\n');
}

/**
 * Hand the answers to the page's console and, when there is one, to the shell: its `ping`
 * command writes what it is given to the app's log. So the answers are on record whether or not
 * anyone is at the window.
 */
export async function reportDiagnostics(results: Diagnostic[], label = 'S2 diagnostics'): Promise<string> {
  const text = `${label}\n${formatDiagnostics(results)}`;
  console.info(text);
  // The shell takes the report when it can be reached. In the page of an app it cannot: the
  // frame that forwards a call is gone once the app took the page over
  // (client/src/app-host-runtime.js replaces the content of the body). The screen then is the report.
  if (isTauri()) await tauriPing(text).catch(() => null);
  return text;
}
