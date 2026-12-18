/**
 * The app's network profile (TD-004_spec.md, the network setting).
 *
 * The SDK chooses its node from the page's address. Inside the app the page is served from
 * `tauri://localhost`, which makes the SDK pick LAN validators, two of which are live. The app
 * therefore never relies on the SDK's choice: at the start of every document it registers
 * the profile as an SDK custom subnet and makes it the active one, before any other SDK
 * call (see apply-network-profile.ts).
 *
 * Port 18545 is chosen so that no rule of the SDK matches it: 8545 on a loopback host is
 * silently rewritten to a live validator.
 */

import {
  getDefaultNodeWsUrl,
  PUBLIC_SUBNET1_WSS_RPC_NODES,
  SlxSubnetManager,
  type StoredSubnet,
} from '@superlexicon/sdk/rpc';

export type NetworkName = 'local' | 'public';

export interface NetworkProfile {
  name: NetworkName;
  /** The name under which the SDK stores the subnet. */
  label: string;
  rpcUrl: string;
  pubsubWsUrl: string;
  manifestUrl: string;
}

export type NetworkProfiles = Record<NetworkName, NetworkProfile>;

/** Key of the network choice made in Settings (TD-004). */
export const NETWORK_PREF_KEY = 'slx-app.network';
/** Key of the list that says which entry of the SDK's subnet list is whose. */
const REGISTERED_KEYS = 'slx-app.registered-subnets';

const LOCAL_RPC_PORT = 18545;
const LOCAL_PUBSUB_PORT = 18546;

/**
 * The two profiles. `<host>` is the address of the local node: 127.0.0.1, as the app and the
 * chain run on the same computer. A build can name another one (SLX_LOCAL_HOST).
 *
 * The deployments data of the local profile is the data of the chain for the app, which
 * `hps.sh init-app-store` writes and the build copies as local-deployments.json (TD-004_spec.md,
 * D12, and scripts/stage-client-assets.mjs). A build that was not given that file holds the
 * committed data there, as before.
 *
 * A label is kept to 16 characters: the SDK shows the first 16 of a custom subnet's name,
 * in capitals, as its short label in the header.
 */
export function networkProfiles(localHost: string): NetworkProfiles {
  return {
    local: {
      name: 'local',
      label: 'Local testnet',
      rpcUrl: `ws://${localHost}:${LOCAL_RPC_PORT}`,
      pubsubWsUrl: `ws://${localHost}:${LOCAL_PUBSUB_PORT}`,
      manifestUrl: '/contracts/local-deployments.json',
    },
    public: {
      name: 'public',
      label: 'Public Subnet 1',
      rpcUrl: PUBLIC_SUBNET1_WSS_RPC_NODES[0],
      pubsubWsUrl: 'wss://node1.superlexicon.com',
      manifestUrl: '/contracts/subnet1-deployments.json',
    },
  };
}

/** The network chosen in Settings, when one was stored. Storage can be unavailable. */
export function storedNetwork(): string | null {
  try {
    return localStorage.getItem(NETWORK_PREF_KEY);
  } catch {
    return null;
  }
}

/** The network in use: the stored choice, else the build-time default. */
export function activeNetwork(buildDefault: string, stored: string | null): NetworkName {
  if (stored === 'local' || stored === 'public') return stored;
  return buildDefault === 'public' ? 'public' : 'local';
}

function sameSubnet(subnet: StoredSubnet, profile: NetworkProfile): boolean {
  return subnet.name === profile.label && subnet.rpcUrl === profile.rpcUrl && subnet.pubsubWsUrl === profile.pubsubWsUrl;
}

/** The millisecond the SDK built a subnet's key from: `custom_` and the clock in base 36. */
function keyMillis(key: string): number {
  const millis = parseInt(key.replace(/^custom_/, ''), 36);
  return Number.isFinite(millis) ? millis : 0;
}

/**
 * Add the profile to the SDK's stored list.
 *
 * The SDK builds the key of a new subnet from the clock, in milliseconds, so two subnets added
 * in the same millisecond share a key, and activating or removing one acts on the other. After an
 * add, the clock is made to turn past the millisecond the SDK used, which the key it returned
 * names. (Reading the clock here before and after is not enough: the millisecond can turn
 * between such a reading and the SDK's own.)
 */
function addSubnet(profile: NetworkProfile): string {
  const key = SlxSubnetManager.addCustomSubnet({
    name: profile.label,
    rpcUrl: profile.rpcUrl,
    pubsubWsUrl: profile.pubsubWsUrl,
    manifestUrl: profile.manifestUrl,
  });
  while (Date.now() <= keyMillis(key)) {
    /* wait for the next millisecond */
  }
  return key;
}

/** For each profile, the key of the entry the app added for it, as recorded at the last start. */
type RegisteredKeys = Partial<Record<NetworkName, string>>;

function registeredKeys(): RegisteredKeys {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(REGISTERED_KEYS) ?? '{}');
    return stored && typeof stored === 'object' ? (stored as RegisteredKeys) : {};
  } catch {
    return {};
  }
}

/**
 * Bring the SDK's subnet list in line with the app's profiles, and make one of them the
 * active subnet.
 *
 * The SDK adds a subnet to its stored list on every call, and gives it a new key each time,
 * so the app records which key it got for which profile. A profile keeps its entry while its
 * label and addresses stay the same; when they change (another label, another address of the
 * local node) the entry is replaced. Two profiles must never share a key: the SDK takes the
 * first of the two for both. Where a start finds such a list, both profiles are added again
 * and the shared key is given up. The SDK's list may also hold subnets from elsewhere: only
 * the recorded entries are ever removed.
 *
 * @returns the active profile and the key the SDK knows it by.
 */
export function applyNetworkProfiles(profiles: NetworkProfiles, active: NetworkName): { profile: NetworkProfile; key: string } {
  const customs = SlxSubnetManager.getCustomSubnets();
  const recorded = registeredKeys();
  const names = Object.keys(profiles) as NetworkName[];

  // What each profile still has: its recorded entry, when that is the same subnet.
  const kept: RegisteredKeys = {};
  for (const name of names) {
    const recordedKey = recorded[name];
    kept[name] = recordedKey
      ? customs.find((subnet) => subnet.key === recordedKey && sameSubnet(subnet, profiles[name]))?.key
      : undefined;
  }

  const current: RegisteredKeys = {};
  for (const name of names) {
    const key = kept[name];
    const shared = key !== undefined && names.some((other) => other !== name && kept[other] === key);
    current[name] = key !== undefined && !shared ? key : addSubnet(profiles[name]);
  }
  const keys = Object.values(current) as string[];
  const key = current[active] as string;
  try {
    localStorage.setItem(REGISTERED_KEYS, JSON.stringify(current));
  } catch {
    /* the entries are then not recognised at the next start, and are added again */
  }

  SlxSubnetManager.setActiveSubnetKey(key, { reload: false });
  // Only after the activation: removing the active entry makes the SDK reload the page.
  // Every entry of a key goes when the key goes, the shared key's two with it.
  const stale = new Set<string>([...Object.values(recorded), ...Object.values(kept)].filter((item): item is string => Boolean(item) && !keys.includes(item as string)));
  for (const staleKey of stale) SlxSubnetManager.removeCustomSubnet(staleKey);
  return { profile: profiles[active], key };
}

/** The RPC and pub/sub addresses the SDK itself resolves for a profile, once it is applied. */
export function resolvedEndpoints(profiles: NetworkProfiles, name: NetworkName): { rpcUrl: string; pubsubWsUrls: string[] } {
  applyNetworkProfiles(profiles, name);
  return {
    rpcUrl: getDefaultNodeWsUrl(),
    pubsubWsUrls: SlxSubnetManager.getActiveSubnetProfile()?.pubsubWsUrls ?? [],
  };
}
