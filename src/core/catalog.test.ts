import { afterEach, describe, expect, it, vi } from 'vitest';
import { CATALOG_SCHEMA, EXEC_MODE, loadBundledCatalog } from './catalog';

/** The bundled catalog as the client's packer writes it, with one app. */
const manifest = {
  schema: CATALOG_SCHEMA,
  apps: [
    {
      appId: 1,
      slug: 'persona',
      title: 'Persona',
      version: '2.0.0',
      execMode: EXEC_MODE.VERIFIED_HOST,
      category: 1,
      uiHash: '0x01',
      compressedLen: 2769,
      uncompressedLen: 7026,
      bundleUrl: '/app-bundles/persona.html.gz',
      route: '/app/persona',
    },
  ],
  uiBundleStoreAddress: '0x0000000000000000000000000000000000000101',
  appStoreCodeHash: '0x02',
  chunkSizeBytes: 40960,
};

/** What `fetch` answers from now on. */
function answerWith(response: Response): void {
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(response)));
}

describe('loadBundledCatalog', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('gives the catalog of the package, read without the cache', async () => {
    answerWith(new Response(JSON.stringify(manifest), { status: 200 }));
    expect(await loadBundledCatalog()).toEqual(manifest);
    expect(fetch).toHaveBeenCalledWith('/app-bundles/manifest.json', { cache: 'no-store' });
  });

  it('fails when the file is not there', async () => {
    answerWith(new Response('', { status: 404, statusText: 'Not Found' }));
    await expect(loadBundledCatalog()).rejects.toThrow('could not read the catalog (404 Not Found)');
  });

  it('fails on a catalog of another schema, and on one without apps', async () => {
    answerWith(new Response(JSON.stringify({ ...manifest, schema: 'SuperLexicon-HFS-AppStore-Catalog-v1' })));
    await expect(loadBundledCatalog()).rejects.toThrow('the catalog is not of schema');
    answerWith(new Response(JSON.stringify({ ...manifest, apps: 'none' })));
    await expect(loadBundledCatalog()).rejects.toThrow('the catalog has no apps');
  });
});
