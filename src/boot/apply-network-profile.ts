/**
 * The first import of every document (development plan §3.5, risk R3).
 *
 * A module's body runs only after all of its imports have been evaluated, so the network
 * profile cannot be applied in the body of an entry module before other SDK modules load.
 * It is applied here instead: this module loads nothing beyond the SDK's rpc module, and it
 * applies the profile while it is being evaluated. Every entry module imports it first.
 *
 * If the profile cannot be applied, the document must not go on: the SDK would then choose
 * its nodes from the page address, which are LAN validators inside the app. The error is
 * kept in `network.error` for the entry module to show.
 */

import {
  activeNetwork,
  applyNetworkProfiles,
  networkProfiles,
  storedNetwork,
  type NetworkProfile,
} from './network-profile';

export interface AppliedNetwork {
  profile: NetworkProfile | null;
  /** The key the SDK knows the profile by. */
  key: string | null;
  error: Error | null;
}

function apply(): AppliedNetwork {
  const localHost = import.meta.env.SLX_LOCAL_HOST || '127.0.0.1';
  const name = activeNetwork(import.meta.env.SLX_NETWORK, storedNetwork());
  try {
    const { profile, key } = applyNetworkProfiles(networkProfiles(localHost), name);
    return { profile, key, error: null };
  } catch (error) {
    return {
      profile: null,
      key: null,
      error: new Error(`The app could not apply its ${name} network profile: ${String(error)}`),
    };
  }
}

export const network = apply();
