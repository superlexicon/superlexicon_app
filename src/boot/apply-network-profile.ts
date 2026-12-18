/**
 * The first import of every document (TD-004_spec.md, the network setting; risk R3).
 *
 * A module's body runs only after all of its imports have been evaluated, so the network
 * profile cannot be applied in the body of an entry module before other SDK modules load.
 * It is applied here instead: this module loads nothing beyond the refusal of the LAN
 * validators and the SDK's rpc module, and it applies the profile while it is being evaluated.
 * Every entry module imports it first.
 *
 * If the profile cannot be applied, the document must not go on: the SDK would then choose
 * its nodes from the page address, which are LAN validators inside the app. The error is
 * kept in `network.error` for the entry module to show.
 */

// Before the SDK's modules load: no socket and no fetch of this document reaches a LAN validator.
import './refuse-lan-validators';
import {
  activeNetwork,
  applyNetworkProfiles,
  networkProfiles,
  storedNetwork,
  type NetworkName,
  type NetworkProfile,
} from './network-profile';

export interface AppliedNetwork {
  profile: NetworkProfile | null;
  /** The key the SDK knows the profile by. */
  key: string | null;
  error: Error | null;
}

/**
 * The network a build starts with when no choice was kept: a release build starts with the
 * public Subnet 1, any other with the local testnet (TD-004_spec.md, the network setting). The
 * web build is given `SLX_BUILD_TYPE=release` for a release, or `SLX_NETWORK` for either.
 */
function buildDefault(): NetworkName {
  const given = import.meta.env.SLX_NETWORK;
  if (given === 'public' || given === 'local') return given;
  return import.meta.env.SLX_BUILD_TYPE === 'release' ? 'public' : 'local';
}

function apply(): AppliedNetwork {
  const localHost = import.meta.env.SLX_LOCAL_HOST || '127.0.0.1';
  // A choice kept in Settings comes before the default of the build.
  const name = activeNetwork(buildDefault(), storedNetwork());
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
