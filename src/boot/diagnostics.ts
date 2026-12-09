import { keccak256Hex } from '@superlexicon/sdk';
import { slxNodeRpc, SlxSubnetManager } from '@superlexicon/sdk/rpc';
import type { CatalogApp, CatalogManifest } from '../core/catalog';
import { isTauri, tauriPing } from '../platform/tauri';
import {
  applyNetworkProfiles,
  resolvedEndpoints,
  networkProfiles,
  type NetworkProfile,
} from './network-profile';

/**
 * The checks of spike S2 (app_scaffolding_plan.md §10), run on the device the app is on.
 *
 * The scaffold runs them on request (`?diag` in the address, or built with
 * SLX_DIAGNOSTICS=1) and shows the answers on the page, one as soon as it is in. They read,
 * and they write to the app's own storage; none of them sends a transaction.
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
const DB_NAME = 'slx-mobile-spa-checks';
const STORE = 'pairs';
const CACHE_NAME = 'slx-mobile-spa-checks';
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
  );

  const results: Diagnostic[] = [];
  for (const [id, question, check] of checks) {
    results.push(await run(id, question, check));
    onProgress?.(results);
  }

  const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
  results.push({
    id: '9-baseline',
    question: 'Baseline numbers',
    result:
      `catalog shown at ${Math.round(catalogShownAtMs)} ms · DOM content loaded at ${Math.round(navigation?.domContentLoadedEventEnd ?? 0)} ms · ` +
      `page loaded at ${Math.round(navigation?.loadEventEnd ?? 0)} ms · checks ended at ${Math.round(performance.now())} ms · ` +
      `memory: ${'memory' in performance ? 'available' : 'not reported by WebKit'}`,
    ok: null,
  });
  onProgress?.(results);

  return results;
}

/** Whether the checks run on this launch: asked for in the address, or built into the app. */
export function diagnosticsRequested(): boolean {
  if (import.meta.env.SLX_DIAGNOSTICS === '1') return true;
  return new URLSearchParams(window.location.search).has('diag');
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
 * command writes what it is given to the app's log. That is the only way the answers leave
 * a simulator, where nobody reads the console.
 */
export async function reportDiagnostics(results: Diagnostic[], label = 'S2 diagnostics'): Promise<string> {
  const text = `${label}\n${formatDiagnostics(results)}`;
  console.info(text);
  if (isTauri()) await tauriPing(text);
  return text;
}
