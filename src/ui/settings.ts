/**
 * The Settings screen (TD-004_spec.md, AC7): the network, the storage, and the versions.
 *
 * It is written against the page as the client's own storefront is, with no library (D2). The
 * facts come from src/core/settings.ts, which reads them through the SDK.
 *
 * A diagnostics build walks the screen by itself, so that it is checked the same way on every
 * system (src/boot/settings-walk.ts). For that, each control of the network says which network it
 * chooses, and the screen gives back what it shows.
 */

import './settings.css';
import {
  buildFacts,
  chooseNetwork,
  clearBundleCache,
  networkFacts,
  storageFacts,
  type NetworkFacts,
  type StorageFacts,
} from '../core/settings';
import type { CatalogManifest } from '../core/catalog';
import { networkProfiles, type NetworkName, type NetworkProfile } from '../boot/network-profile';

export interface SettingsOptions {
  /** The profile the document runs with. */
  profile: NetworkProfile;
  /** The address of the local node, as built into the app. */
  localHost: string;
  catalog: CatalogManifest;
}

export interface SettingsScreen {
  /** The screen: all of it, in the mount it was given. */
  element: HTMLElement;
  /** The network the app is on, as the screen says. */
  active: NetworkName;
  /** What the screen says of the network, from its last read. Null before the first. */
  network: () => NetworkFacts | null;
  /** What the screen says of the storage, from its last read. Null before the first. */
  storage: () => StorageFacts | null;
}

/** A size as people read it. */
function size(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10240 ? 1 : 0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

/** One line of a card: a name and its value. */
function row(list: HTMLElement, label: string, value: string): HTMLElement {
  const line = document.createElement('div');
  line.className = 'settings-row';
  const name = document.createElement('dt');
  name.textContent = label;
  const data = document.createElement('dd');
  data.textContent = value;
  line.append(name, data);
  list.append(line);
  return data;
}

/** A card of the screen, with its list of lines and a note under them. */
function card(screen: HTMLElement, className: string, title: string): { list: HTMLElement; note: HTMLElement } {
  const section = document.createElement('section');
  section.className = `settings-card ${className}`;
  const heading = document.createElement('h2');
  heading.textContent = title;
  const list = document.createElement('dl');
  const note = document.createElement('p');
  note.className = 'settings-note';
  section.append(heading, list, note);
  screen.append(section);
  return { list, note };
}

function button(label: string, onClick: () => void): HTMLButtonElement {
  const control = document.createElement('button');
  control.type = 'button';
  control.className = 'settings-button';
  control.textContent = label;
  control.addEventListener('click', onClick);
  return control;
}

/** The sentence of the connection: what Settings says of the node. */
function connection(facts: NetworkFacts): string {
  return facts.blockHeight === null ? 'The node does not answer' : `Connected · block ${facts.blockHeight.toLocaleString('en-US')}`;
}

/** Mount the Settings screen in `host`, and read it once. */
export async function mountSettings(host: HTMLElement, options: SettingsOptions): Promise<SettingsScreen> {
  const { profile, localHost, catalog } = options;
  const profiles = networkProfiles(localHost);

  const screen = document.createElement('div');
  screen.className = 'settings';
  screen.id = 'settings';
  screen.dataset.active = profile.name;

  const top = document.createElement('div');
  top.className = 'settings-top';
  const back = document.createElement('a');
  back.href = '/';
  back.textContent = '← Back to the store';
  const title = document.createElement('h1');
  title.textContent = 'Settings';
  top.append(back, title);
  screen.append(top);

  // --- the network -------------------------------------------------------------------------------
  const network = card(screen, 'settings-network', 'Network');
  const choice = document.createElement('div');
  choice.className = 'settings-choice';
  choice.setAttribute('role', 'radiogroup');
  choice.setAttribute('aria-label', 'Network');
  network.list.append(choice);
  const note = network.note;
  for (const name of ['local', 'public'] as const) {
    const option = button(profiles[name].label, () => switchNetwork(name));
    option.dataset.network = name;
    option.classList.add('settings-option');
    option.setAttribute('role', 'radio');
    option.setAttribute('aria-checked', String(name === profile.name));
    // The network the app is on is already chosen: there is nothing to do with it.
    option.disabled = name === profile.name;
    choice.append(option);
  }
  note.textContent =
    `A choice is kept by the app and takes effect at once, with no new build. Without one, a debug ` +
    `build starts with ${profiles.local.label} and a release build with ${profiles.public.label}.`;

  let lastNetwork: NetworkFacts | null = null;
  const node = row(network.list, 'Node', '…');
  const pubsub = row(network.list, 'Pub/sub', '…');
  const status = row(network.list, 'Connection', 'Checking…');
  const store = row(network.list, 'AppStore', '…');
  async function readNetwork(): Promise<void> {
    status.textContent = 'Checking…';
    lastNetwork = await networkFacts(profile);
    // The address the SDK resolved is the one its calls go to; it is said when it is not the one of the profile.
    node.textContent = lastNetwork.resolvedNodeUrl === lastNetwork.nodeUrl ? lastNetwork.resolvedNodeUrl : `${lastNetwork.resolvedNodeUrl} (the profile names ${lastNetwork.nodeUrl})`;
    pubsub.textContent = lastNetwork.resolvedPubsubUrls.join(', ') || lastNetwork.pubsubUrl;
    status.textContent = connection(lastNetwork);
    store.textContent =
      lastNetwork.appStoreAddress === null
        ? 'Not found'
        : lastNetwork.appStoreSource === 'deployments data'
          ? `${lastNetwork.appStoreAddress} (from the deployments data; not checked against the node)`
          : lastNetwork.appStoreAddress;
    status.classList.toggle('is-offline', lastNetwork.blockHeight === null);
  }
  network.list.append(button('Check again', () => void readNetwork()));

  /** What a tap on the other network does: keep the choice, and start the page again on it. */
  function switchNetwork(name: NetworkName): void {
    if (name === profile.name) return;
    if (!chooseNetwork(name)) {
      note.textContent = 'The choice could not be kept: storage is not available. The build starts with its own network.';
      return;
    }
    location.reload();
  }

  // --- the storage -------------------------------------------------------------------------------
  const storage = card(screen, 'settings-storage', 'Storage');
  let lastStorage: StorageFacts | null = null;
  const use = row(storage.list, 'In use', '…');
  const installed = row(storage.list, 'Apps installed', '…');
  const cached = row(storage.list, 'Bundles in the cache', '…');
  async function readStorage(): Promise<void> {
    lastStorage = await storageFacts();
    use.textContent = lastStorage.usageBytes === null ? 'Not reported' : `${size(lastStorage.usageBytes)}${lastStorage.quotaBytes === null ? '' : ` of ${size(lastStorage.quotaBytes)}`}`;
    installed.textContent = String(lastStorage.installedApps);
    cached.textContent = `${lastStorage.cachedBundles} (${size(lastStorage.cachedBytes)})`;
  }
  const CLEAR_LABEL = 'Clear the cache of bundles';
  let armed = false;
  const clear = button(CLEAR_LABEL, () => void clearCache());
  async function clearCache(): Promise<void> {
    // Two taps: the first says what will happen, the second does it. No dialog of the system.
    if (!armed) {
      armed = true;
      clear.textContent = 'Tap again to clear: an installed app stays installed, and gets its bundle again when opened';
      window.setTimeout(() => {
        armed = false;
        clear.textContent = CLEAR_LABEL;
      }, 6000);
      return;
    }
    armed = false;
    clear.disabled = true;
    clear.textContent = 'Clearing…';
    try {
      await clearBundleCache();
      clear.textContent = CLEAR_LABEL;
    } catch {
      clear.textContent = `${CLEAR_LABEL} (it could not be cleared)`;
    }
    clear.disabled = false;
    await readStorage();
  }
  storage.list.append(clear);
  storage.note.textContent = 'The cache holds the bundles of the apps, as they came from the node or from the package.';

  // --- the versions ------------------------------------------------------------------------------
  const versions = card(screen, 'settings-versions', 'Versions');
  const build = buildFacts(catalog);
  row(versions.list, 'App', `${build.app} (${build.buildType} build)`);
  row(versions.list, 'Client', build.client);
  row(versions.list, 'SDK', build.sdk);
  row(versions.list, 'Shell (Tauri)', build.tauri);
  row(versions.list, 'Catalog', `${build.catalogApps} apps`);
  versions.note.remove();

  host.replaceChildren(screen);
  await Promise.all([readNetwork(), readStorage()]);
  return { element: screen, active: profile.name, network: () => lastNetwork, storage: () => lastStorage };
}
