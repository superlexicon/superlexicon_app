/**
 * Entry of the host document, the page a verified app takes over (TD-004_spec.md).
 *
 * The client's website has one module that boots every verified app:
 * client/src/app-host-boot.js. It runs as soon as it is loaded. It opens the app the address
 * asks for at once from the local cache when the app is installed, and otherwise offers to
 * retrieve its bundle from the node, to verify it and to pin it. The app loads that module as
 * it is, after its own checks, and adds what the page of an app lacks: the way back to the
 * store, on every app, and the notice for a link that leaves the app (D25).
 */

// 1. The network profile, as in every document.
import { network } from '../boot/apply-network-profile';
// What the content security policy refuses in this document, kept from its start.
import '../boot/policy';

// 2. Everything else. The client's host page loads both stylesheets of the SDK.
import '@superlexicon/sdk/ui/wallet.css';
import '@superlexicon/sdk/ui/inst.css';
import '../ui/scaffold.css';
import '../ui/host.css';
import { loadBundledCatalog } from '../core/catalog';
import { diagnosticsRequested, requestedSlug, runHostDiagnostics } from '../boot/diagnostics';
import { appsWalkInProgress, hostStepOfTheWalk } from '../boot/apps-walk';
import { installStoreButton } from './store-button';
import { installOutsideLinks } from '../boot/outside-links';

// From the start of the page: a link that leaves the app gets a notice (D25). It stays when the
// app takes the page over, as the page is not replaced.
installOutsideLinks();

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

  installStoreButton();
  // The client's module boots the app by itself when it is loaded. It is loaded here and not
  // imported at the top of this file: a static import would run before the checks above.
  await import('../../client/src/app-host-boot.js');

  // The checks of the page, unless the walk of the apps is going through it: the walk reads the
  // page its own way, and presses "← Store" (src/boot/apps-walk.ts).
  const catalog = await loadBundledCatalog();
  if (appsWalkInProgress()) void hostStepOfTheWalk(catalog, requestedSlug());
  else if (diagnosticsRequested()) void runHostDiagnostics({ profile: network.profile, catalog });
}

boot().catch((error: unknown) => stop(`The app could not start: ${error instanceof Error ? error.message : String(error)}`));
