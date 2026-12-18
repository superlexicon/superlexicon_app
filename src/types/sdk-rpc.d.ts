/**
 * Names of the SDK's rpc module that its index.d.ts does not declare.
 * Checked against lexicon-client-web b5f3035 (lexicon-js-sdk 9a21c02), again at 7af89f3
 * (lexicon-js-sdk 616b1d5), again at 0ef0470 (lexicon-js-sdk e6ab97b), and again at cfeb386
 * (lexicon-js-sdk 529aae1), where the app points since 2026-12-18. The module is the same at the
 * last three.
 */
declare module '@superlexicon/sdk/rpc' {
  /** A custom subnet as `SlxSubnetManager` stores it in the browser. */
  export interface StoredSubnet {
    /** Built from the clock when the subnet is added, so it changes when it is added again. */
    key: string;
    name: string;
    shortLabel: string;
    rpcUrl: string;
    /** Empty when the subnet was added without one. */
    pubsubWsUrl: string;
    manifestUrl: string;
    [field: string]: unknown;
  }

  /** A subnet as `SlxSubnetManager` lists it: the pub/sub addresses are a list. */
  export interface SubnetProfile {
    key: string;
    name: string;
    rpcUrl: string;
    /** The addresses the SDK tries for pub/sub, in its order. */
    pubsubWsUrls: string[];
    manifestUrl: string;
    [field: string]: unknown;
  }

  export const PUBLIC_SUBNET1_WSS_RPC_NODES: string[];

  export function getDefaultNodeWsUrl(): string;

  /** One JSON-RPC call to a node. */
  export function slxNodeRpc(
    endpointUrl: string,
    method: string,
    params?: unknown[],
    timeoutMs?: number,
    opts?: { allowFailover?: boolean },
  ): Promise<unknown>;

  export const SlxSubnetManager: {
    /** The subnets added by this app or by the user, as stored in the browser. */
    getCustomSubnets(): StoredSubnet[];
    /** Registers a subnet and stores it; returns the key the SDK gives it. */
    addCustomSubnet(opts: { name?: string; rpcUrl: string; pubsubWsUrl?: string; manifestUrl?: string }): string;
    /** Removes it from the stored list. Removing the active one reloads the page. */
    removeCustomSubnet(key: string): void;
    getActiveSubnetKey(): string;
    getActiveSubnetProfile(): SubnetProfile | undefined;
    /** Makes a subnet the active one: stores the choice and names it in the page's address. */
    setActiveSubnetKey(key: string, opts?: { reload?: boolean }): SubnetProfile | null;
    /**
     * The discovery probe (TD-004_spec.md, F16): asks a seed node what subnets exist. Without
     * an argument the seed is the SDK's own choice: on a page that is not `https:` a LAN
     * validator, whatever subnet is active. The SDK wallet header calls it at every start.
     */
    refreshDiscoveryMetadata(seedRpcOverride?: string): Promise<SubnetProfile | null>;
  };
}
