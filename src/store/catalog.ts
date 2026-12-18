/**
 * The catalog of the store: the apps, where the list comes from, and how it is kept.
 *
 * This is what the client's own storefront does to its list (client/src/embedded-app-directory.js,
 * `hydrateCatalog`), written for the screens of this app (M5) on the same SDK functions:
 *  - the list is on screen at once from what the last start kept, the SDK's own copy of the catalog;
 *  - the catalog of the package is merged with the apps the website's publisher kept on this
 *    device, then with the records the chain holds, which win where they have a value;
 *  - an app the SDK has retired is left out; the list is kept for the next start, and the SDK is
 *    told of it, which is how an update is found: by the hashes, never by the version (F31).
 * Every call here is a read.
 */

import {
  APP_EXEC_MODE,
  AppStoreClient,
  cacheCatalogManifestLocal,
  getCachedCatalogManifestLocal,
  isRetiredApp,
  loadLocalPublishedApps,
  SlxPersonalAppContainer,
  type SdkAppRecord,
} from '@superlexicon/sdk';
import { loadBundledCatalog } from '../core/catalog';

export class StoreCatalog {
  /** The client the SDK reads the chain with. Its node is set again before each use. */
  readonly storeClient: AppStoreClient;

  private listeners = new Set<() => void>();
  /** How many merges began. One that began later makes an earlier one keep its hands off the list. */
  private merges = 0;
  private list: SdkAppRecord[] = (getCachedCatalogManifestLocal()?.apps ?? []).filter((app) => !isRetiredApp(app));

  /** `rpcUrl`: the node the store reads the chain with, as the page starts. */
  constructor(rpcUrl: string) {
    // The SDK's type file describes another constructor (F80): the call is the client's own.
    this.storeClient = new AppStoreClient({ rpcUrl } as never);
  }

  /** The apps the store lists, in the order of the catalog; those only the chain knows come last. */
  get apps(): SdkAppRecord[] {
    return this.list;
  }

  /** The app of a slug, as the store lists it; null for a slug it does not know. */
  app(slug: string): SdkAppRecord | null {
    return this.list.find((app) => app.slug.toLowerCase() === slug.toLowerCase()) ?? null;
  }

  /** Call `listener` when the list has changed. Returns what stops it. */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * Merge the list with the package, the device and the chain. A failure keeps the list as it is:
   * the page then shows what it had, as the client's storefront does. Nothing here is thrown on.
   *
   * In two parts. The package and the device come first, and go on screen at once: nothing is
   * asked of a node for them. The chain is asked afterwards. Until 2026-12-17 the list was set
   * once, at the end, so on a first start with no node reachable the store showed nothing until
   * the SDK had given up on the node.
   */
  async merge(rpcUrl: string): Promise<void> {
    const merge = ++this.merges;
    const bySlug = new Map<string, SdkAppRecord>();
    const bySlugId = new Map<string, SdkAppRecord>();
    try {
      const genesis = await loadBundledCatalog();
      for (const app of genesis.apps) {
        const entry: SdkAppRecord = { ...app, source: 'genesis-cas' };
        bySlug.set(app.slug, entry);
        if (app.slugId) bySlugId.set(app.slugId.toLowerCase(), entry);
      }
      for (const local of loadLocalPublishedApps()) {
        const key = String(local.slug ?? '').toLowerCase();
        const merged = { ...bySlug.get(key), ...local };
        bySlug.set(key, merged);
        if (merged.slugId) bySlugId.set(merged.slugId.toLowerCase(), merged);
      }
      // An app that only the chain knows, and that the last start kept, stays listed until the
      // chain is read again.
      for (const kept of this.list) {
        if (bySlug.has(kept.slug)) continue;
        bySlug.set(kept.slug, kept);
        if (kept.slugId) bySlugId.set(kept.slugId.toLowerCase(), kept);
      }
      this.adopt(bySlug);
    } catch {
      /* the list stays what it was */
    }
    // A merge that began while this one ran tells of the list itself.
    if (merge !== this.merges) return;
    this.changed();
    try {
      this.storeClient.rpcUrl = rpcUrl;
      const storeAddress = await this.storeClient.resolveStoreAddress().catch(() => '');
      if (storeAddress) {
        const onChain = await this.storeClient.fetchOnChainApps().catch(() => []);
        for (const record of onChain) {
          const known = bySlugId.get(String(record.slugId ?? '').toLowerCase());
          if (known) {
            Object.assign(known, {
              appId: record.appId,
              title: record.title || known.title,
              summary: record.summary || known.summary,
              icon: record.icon || known.icon,
              version: record.version || known.version,
              category: record.category || known.category,
              // The hash of the bundle is the chain's word, always.
              uiHash: record.uiHash,
              wasmCodeHash: record.wasmCodeHash || known.wasmCodeHash,
              defaultHfsAddr: record.defaultHfsAddr || known.defaultHfsAddr,
              source: 'onchain',
            });
          } else {
            // An app the chain holds and the catalog does not: it is listed under a name of its own.
            const slug = `app-${record.appId}`;
            const route = record.execMode === APP_EXEC_MODE.VERIFIED_HOST ? `/app/${slug}` : `/apps.html?run=${slug}`;
            bySlug.set(slug, { ...record, slug, route, source: 'onchain' });
          }
        }
      }
      this.adopt(bySlug);
      cacheCatalogManifestLocal({ apps: this.list });
      SlxPersonalAppContainer.syncCatalogMetadata(this.list);
    } catch {
      /* the list stays what it was */
    }
    if (merge === this.merges) this.changed();
  }

  /** The list is what the map holds, without the apps the SDK has retired. */
  private adopt(bySlug: Map<string, SdkAppRecord>): void {
    this.list = Array.from(bySlug.values()).filter((app) => !isRetiredApp(app));
  }

  private changed(): void {
    for (const listener of this.listeners) listener();
  }
}
