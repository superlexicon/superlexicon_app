/**
 * What the Settings screen shows (TD-004_spec.md, AC7), read through the SDK.
 *
 * Settings is a screen of the app's own. It reads, and it changes two things, each on a tap: the
 * network the app starts with, and the cache of app bundles. Nothing of it sends a transaction:
 * the connection check asks a node for the height of its chain and for the address of the
 * AppStore, which are reads.
 */

import { AppStoreClient, SlxPersonalAppContainer, SlxUiBundleCache } from '@superlexicon/sdk';
import { getDefaultNodeWsUrl, slxNodeRpc, SlxSubnetManager } from '@superlexicon/sdk/rpc';
import { NETWORK_PREF_KEY, type NetworkName, type NetworkProfile } from '../boot/network-profile';
import type { CatalogManifest } from './catalog';

/** How long the connection check waits for an answer. */
const NODE_TIMEOUT_MS = 5000;

function isAddress(value: unknown): value is string {
  return typeof value === 'string' && /^0x[0-9a-fA-F]{40}$/.test(value);
}

function within<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([promise, new Promise<never>((resolve, reject) => setTimeout(() => reject(new Error('no answer')), ms))]);
}

export interface NetworkFacts {
  name: NetworkName;
  label: string;
  /** The node the app's profile names, and the address of its pub/sub. */
  nodeUrl: string;
  pubsubUrl: string;
  /** The addresses the SDK resolved for the network: the ones its calls go to. */
  resolvedNodeUrl: string;
  resolvedPubsubUrls: string[];
  /** The height of the chain at that node. Null when the node does not answer. */
  blockHeight: number | null;
  /**
   * The address of the AppStore on that chain, and where it was found: asked of the node, or
   * read from the deployments data of the profile, a file of the app. Null when neither has it.
   */
  appStoreAddress: string | null;
  appStoreSource: 'node' | 'deployments data' | null;
}

/**
 * The AppStore address as the deployments data of the profile names it. The SDK takes the same
 * field from it (TD-004_spec.md, F32).
 */
async function appStoreFromDeploymentsData(profile: NetworkProfile): Promise<string | null> {
  try {
    const response = await fetch(profile.manifestUrl, { cache: 'no-store' });
    if (!response.ok) return null;
    const manifest = (await response.json()) as { appStore?: unknown; contracts?: { appStore?: unknown } };
    const named = typeof manifest.appStore === 'string' ? manifest.appStore : (manifest.contracts?.appStore ?? manifest.appStore);
    return isAddress(named) ? named : null;
  } catch {
    return null;
  }
}

/**
 * Read the facts of a network: the connection check of the Settings screen.
 *
 * The address of the AppStore is asked of the node only when the node answers. When it does not,
 * the deployments data of the profile is read instead, and nothing more is asked of the network.
 */
export async function networkFacts(profile: NetworkProfile): Promise<NetworkFacts> {
  const blockHeight = await slxNodeRpc(profile.rpcUrl, 'eth_blockNumber', [], NODE_TIMEOUT_MS)
    .then((height) => Number.parseInt(String(height), 16), () => null);
  let appStoreAddress: string | null = null;
  let appStoreSource: NetworkFacts['appStoreSource'] = null;
  if (blockHeight !== null) {
    try {
      // The SDK's constructor takes { rpcUrl }; its declaration file says otherwise.
      const store = new AppStoreClient({ rpcUrl: profile.rpcUrl } as never);
      const found = await within(store.resolveStoreAddress(), NODE_TIMEOUT_MS);
      if (isAddress(found)) {
        appStoreAddress = found;
        appStoreSource = 'node';
      }
    } catch {
      /* then the deployments data of the profile */
    }
  }
  if (appStoreAddress === null) {
    appStoreAddress = await appStoreFromDeploymentsData(profile);
    if (appStoreAddress !== null) appStoreSource = 'deployments data';
  }
  return {
    name: profile.name,
    label: profile.label,
    nodeUrl: profile.rpcUrl,
    pubsubUrl: profile.pubsubWsUrl,
    resolvedNodeUrl: getDefaultNodeWsUrl(),
    resolvedPubsubUrls: SlxSubnetManager.getActiveSubnetProfile()?.pubsubWsUrls ?? [],
    blockHeight,
    appStoreAddress,
    appStoreSource,
  };
}

export interface StorageFacts {
  /** What the app's storage holds, as the browser estimates it. Null when the browser does not say. */
  usageBytes: number | null;
  quotaBytes: number | null;
  installedApps: number;
  /** The app bundles in the cache of the SDK, and their size as stored. */
  cachedBundles: number;
  cachedBytes: number;
}

export async function storageFacts(): Promise<StorageFacts> {
  let usageBytes: number | null = null;
  let quotaBytes: number | null = null;
  try {
    const estimate = await navigator.storage.estimate();
    usageBytes = estimate.usage ?? null;
    quotaBytes = estimate.quota ?? null;
  } catch {
    /* the browser does not say */
  }
  const cache = SlxUiBundleCache.getCacheStats();
  return {
    usageBytes,
    quotaBytes,
    installedApps: SlxPersonalAppContainer.countInstalled(),
    cachedBundles: cache.count,
    cachedBytes: cache.totalCompressedBytes,
  };
}

/**
 * Empty the cache of app bundles. An app that is installed stays installed: its bundle is
 * retrieved again when it is opened. Returns how many bundles went.
 */
export function clearBundleCache(): Promise<number> {
  return SlxUiBundleCache.clearUnusedCache([]);
}

/**
 * Keep the network the app is to start with, or forget the choice (`null`). It is applied at
 * the start of the next document.
 *
 * @returns false when the choice could not be kept: storage can be unavailable, and the build
 *   then starts with its own default.
 */
export function chooseNetwork(name: NetworkName | null): boolean {
  try {
    if (name === null) localStorage.removeItem(NETWORK_PREF_KEY);
    else localStorage.setItem(NETWORK_PREF_KEY, name);
    return true;
  } catch {
    return false;
  }
}

/** What the Settings screen says of this build. The commits are read when the web build is made. */
export interface BuildFacts {
  app: string;
  client: string;
  sdk: string;
  /** The version of Tauri, the shell's framework. */
  tauri: string;
  catalogApps: number;
  /** `release` when the web build was made for a release, `debug` otherwise: what decides the network the app starts with. */
  buildType: 'release' | 'debug';
}

export function buildFacts(catalog: CatalogManifest): BuildFacts {
  return {
    ...__SLX_BUILD__,
    catalogApps: catalog.apps.length,
    buildType: import.meta.env.SLX_BUILD_TYPE === 'release' ? 'release' : 'debug',
  };
}
