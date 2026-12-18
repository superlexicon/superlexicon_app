/**
 * The catalog as the client's packer writes it (client/public/app-bundles/manifest.json).
 * Only the fields the app reads are listed.
 */

export const CATALOG_SCHEMA = 'SuperLexicon-HFS-AppStore-Catalog-v2';

export const EXEC_MODE = {
  /** Runs in a sandboxed iframe of the store document. */
  SANDBOX_IFRAME: 0,
  /** Takes over the host document. */
  VERIFIED_HOST: 1,
} as const;

export interface CatalogApp {
  appId: number;
  slug: string;
  /** The slug as the chain holds it: how a record of the chain is matched to its catalog entry. */
  slugId?: string;
  title: string;
  version: string;
  execMode: number;
  category: number | string;
  icon?: string;
  summary?: string;
  uiHash: string;
  compressedLen: number;
  uncompressedLen: number;
  bundleUrl: string;
  route: string;
  assets?: unknown[];
}

export interface CatalogManifest {
  schema: string;
  apps: CatalogApp[];
  uiBundleStoreAddress: string;
  appStoreCodeHash: string;
  chunkSizeBytes: number;
}

/** Read the bundled catalog. The app has no server: the file is part of the package. */
export async function loadBundledCatalog(url = '/app-bundles/manifest.json'): Promise<CatalogManifest> {
  const response = await fetch(url, { cache: 'no-store' });
  if (!response.ok) throw new Error(`could not read the catalog (${response.status} ${response.statusText})`);
  const manifest = (await response.json()) as CatalogManifest;
  if (manifest.schema !== CATALOG_SCHEMA) throw new Error(`the catalog is not of schema ${CATALOG_SCHEMA}`);
  if (!Array.isArray(manifest.apps)) throw new Error('the catalog has no apps');
  return manifest;
}
