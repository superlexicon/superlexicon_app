/**
 * Names of the SDK that its index.d.ts does not declare, or declares without the member the app
 * uses. The diagnostics, the Settings screen and the store use them (TD-004). Checked at
 * lexicon-js-sdk 616b1d5, again at e6ab97b and again at 529aae1, where the app points since
 * 2026-12-18; the file is the same at the last two: src/app-store.js, APP_CATEGORIES at line 98,
 * SlxUiBundleCache at line 515, SlxPersonalAppContainer at line 2064, AppStoreClient at line 993.
 */
export {};

declare module '@superlexicon/sdk' {
  /**
   * An app as the store reads it: a record of the catalog, one the chain holds, or one of the
   * installed apps. The SDK's own records have more fields than these.
   */
  export interface SdkAppRecord {
    slug: string;
    slugId?: string;
    appId?: number;
    title?: string;
    summary?: string;
    icon?: string;
    version?: string;
    category?: number | string;
    execMode?: number;
    isSystemCore?: boolean;
    route?: string;
    bundleUrl?: string;
    uiHash?: string;
    compressedLen?: number;
    uncompressedLen?: number;
    wasmCodeHash?: string;
    defaultHfsAddr?: string;
    [field: string]: unknown;
  }

  export interface AppStoreClient {
    /** The node the client reads from. Set again before each use. */
    rpcUrl: string;
    /** The address of the AppStore of the chain the client is on (TD-004_spec.md, F32). */
    resolveStoreAddress(): Promise<string>;
    /** The records of the apps the chain holds. A read. */
    fetchOnChainApps(): Promise<SdkAppRecord[]>;
  }

  /** An update the SDK found for an installed app, by the hashes (F31), never by the version. */
  export interface AvailableUpdate {
    version?: string;
    hasNewUi?: boolean;
    hasNewWasm?: boolean;
    hasNewHfsInstance?: boolean;
    [field: string]: unknown;
  }

  /** An app as the SDK keeps it in its list of installed apps. */
  export interface InstalledAppRecord extends SdkAppRecord {
    uiHash: string;
    version?: string;
    availableUpdate?: AvailableUpdate | null;
    [field: string]: unknown;
  }

  /** A bundle the SDK verified, as it caches it. */
  export interface VerifiedBundleEntry {
    html: string;
    uiHash?: string;
    [field: string]: unknown;
  }

  /** One of the seven categories of the apps. */
  export interface AppCategory {
    id: number;
    key: string;
    label: string;
    shortLabel?: string;
    icon?: string;
    description?: string;
  }

  export const APP_EXEC_MODE: {
    SANDBOX_IFRAME: 0;
    VERIFIED_HOST: 1;
  };

  /** The categories of the apps, by their number. */
  export const APP_CATEGORIES: Record<number, AppCategory>;

  /** The address an app is opened at: `/app/<slug>` for a verified app, the sandbox page for another. */
  export function normalizeDynamicAppRoute(route: string | undefined, slug: string, isVerified: boolean): string;

  /** The apps published from the website's publisher on this device. This app has no publisher. */
  export function loadLocalPublishedApps(): SdkAppRecord[];

  /** Keeps the catalog of the store for the next start of the page. */
  export function cacheCatalogManifestLocal(manifest: { apps: SdkAppRecord[] }): void;

  /** The catalog the last start kept, or null on the first one. */
  export function getCachedCatalogManifestLocal(): { apps: SdkAppRecord[] } | null;

  /** Whether the SDK has retired an app: the store does not list it. */
  export function isRetiredApp(app: { slug?: string; appId?: number; [field: string]: unknown }): boolean;

  export const SlxPersonalAppContainer: {
    listInstalled(): InstalledAppRecord[];
    countInstalled(): number;
    isInstalled(slug: string): boolean;
    getInstalled(slug: string): InstalledAppRecord | null;
    /** The installed apps that have an update. */
    listPendingUpdates(): InstalledAppRecord[];
    countPendingUpdates(): number;
    /** Tells the SDK the latest records; it marks each installed app that has an update. */
    syncCatalogMetadata(apps: SdkAppRecord[]): void;
    /**
     * Fetches the bundle of an app from the node's store, checks it against its hash, keeps it,
     * and records the app as installed. A read on the node; nothing goes to the chain.
     */
    installApp(appMeta: SdkAppRecord, options?: { storeClient?: AppStoreClient }): Promise<unknown>;
    /** Forgets an app. Its cached bundle stays unless `evictCache` is set. Nothing reaches the chain. */
    uninstallApp(slug: string, options?: { evictCache?: boolean }): Promise<unknown>;
    /** Installs the latest record over the installed one. Returns the app as it is now. */
    updateApp(
      slug: string,
      options: { latestMeta: SdkAppRecord; storeClient?: AppStoreClient },
    ): Promise<{ app?: InstalledAppRecord; updated?: boolean; previousUiHash?: string; previousVersion?: string }>;
    /** The same for every installed app that has an update. Returns what they are now. */
    updateAllApps(options?: { storeClient?: AppStoreClient }): Promise<unknown[]>;
    /** Calls `listener` when the installed apps or the cache change. Returns what stops it. */
    onChange(listener: () => void): () => void;
  };

  export const SlxUiBundleCache: {
    isCachedSync(uiHash: string): boolean;
    /** The HTML of a bundle, when the cache holds it. */
    getVerifiedHtml(uiHash: string): Promise<VerifiedBundleEntry | null>;
    /** The bundle as it was stored, gzip bytes and all, when the cache holds it. */
    getRawBundle(uiHash: string): Promise<{ bytes: Uint8Array; [field: string]: unknown } | null>;
    /** What the cache holds, counted from its index. */
    getCacheStats(): { count: number; totalCompressedBytes: number; totalUncompressedBytes: number };
    /** Removes every bundle whose hash is not kept; returns how many went. */
    clearUnusedCache(keepUiHashes?: string[]): Promise<number>;
  };
}
