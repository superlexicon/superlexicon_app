/**
 * Entry of the store document.
 *
 * The scaffold proves that the SDK is usable through the two submodules (scaffolding plan,
 * step 5): the wallet header mounts and the catalog is listed. The store itself is
 * development plan M2.
 */

// 1. The network profile. It has to be the first import of the document: a module's body
//    runs after all of its imports, so only an import can act before other SDK modules.
import { network } from './apply-network-profile';

// 2. Everything else.
import { SlxWalletManager } from '@superlexicon/sdk';
import { mountSlxUnifiedHeader } from '@superlexicon/sdk/ui';
import '@superlexicon/sdk/ui/wallet.css';
import '../ui/scaffold.css';
import { EXEC_MODE, loadBundledCatalog } from '../core/catalog';
import { diagnosticsRequested, formatDiagnostics, reportDiagnostics, runDiagnostics } from './diagnostics';

const mount = document.getElementById('app') as HTMLElement;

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

function showCatalog(catalog: Awaited<ReturnType<typeof loadBundledCatalog>>): void {
  const section = document.createElement('section');
  section.append(
    element('h2', '', `Catalog: ${catalog.apps.length} apps, bundled`),
    element('p', 'note', 'Read from the bundled /app-bundles/manifest.json. The store is built in milestone M2.'),
  );
  const list = element('ul', 'catalog', '');
  for (const app of catalog.apps) {
    const item = document.createElement('li');
    item.append(
      element('span', 'icon', app.icon ?? ''),
      element('span', 'title', `${app.title}  (${app.slug})`),
      element('span', 'facts', `v${app.version} · ${(app.compressedLen / 1024).toFixed(1)} KB · ${app.execMode === EXEC_MODE.VERIFIED_HOST ? 'verified' : 'sandbox'}`),
    );
    list.append(item);
  }
  section.append(list);
  mount.replaceChildren(section);
}

async function showDiagnostics(catalogShownAtMs: number): Promise<void> {
  if (!network.profile) return;
  // At the top of the page: on a simulator, the screen may be all there is to see.
  const section = document.createElement('section');
  section.id = 'diagnostics';
  section.append(element('h2', '', 'Diagnostics (spike S2)'));
  const pre = element('pre', 'diagnostics', 'The checks are running…');
  section.append(pre);
  mount.prepend(section);

  const results = await runDiagnostics({
    profile: network.profile,
    localHost: import.meta.env.SLX_LOCAL_HOST || '127.0.0.1',
    catalog: await loadBundledCatalog(),
    catalogShownAtMs,
    onProgress: (answers) => {
      pre.textContent = `${formatDiagnostics(answers)}\n[·] … running`;
    },
  });
  pre.textContent = formatDiagnostics(results);
  document.documentElement.dataset.diagnostics = 'done';
  window.dispatchEvent(new CustomEvent('slx:diagnostics-done'));
  // Last, and not waited for: the page has its answers whatever the shell does.
  void reportDiagnostics(results);
}

async function boot(): Promise<void> {
  // Without DecompressionStream the SDK would hand a compressed bundle to the page as text,
  // and the hash check would still pass (development plan F15).
  if (typeof DecompressionStream === 'undefined') {
    stop('This device cannot run the app: its browser lacks DecompressionStream, which needs iOS 16.4 or later.');
    return;
  }
  if (network.error || !network.profile) {
    stop(network.error?.message ?? 'The app could not apply its network profile.');
    return;
  }
  const profile = network.profile;

  // The SDK wallet header, mounted as the client mounts it (client/src/client-header.js).
  const wallet = new SlxWalletManager();
  const header = mountSlxUnifiedHeader({
    mountContainer: document.getElementById('slxUnifiedHeaderMount'),
    wallet,
    title: 'SuperLexicon',
    subtitle: 'App Store',
    rpcUrlFn: () => profile.rpcUrl,
    onWalletSwitch: async () => {
      await wallet.resolveVerifiedIdentity(profile.rpcUrl).catch(() => null);
      (header as { refresh?: () => void }).refresh?.();
    },
  });

  // The bundled catalog first, so the list shows at once; chain data merges afterwards.
  mount.append(element('p', 'note', 'Loading the catalog…'));
  const catalog = await loadBundledCatalog();
  showCatalog(catalog);
  const catalogShownAtMs = performance.now();

  if (diagnosticsRequested()) await showDiagnostics(catalogShownAtMs);
}

boot().catch((error: unknown) => stop(`The app could not start: ${error instanceof Error ? error.message : String(error)}`));
