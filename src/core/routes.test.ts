import { describe, expect, it } from 'vitest';
import { storeParams, storeRoute } from './routes';

/**
 * The URL contract (TD-004_spec.md, "The URL contract"): what the store document reads from the
 * address it is opened at.
 */
describe('storeRoute', () => {
  it('answers the store for the root and for the alias the client uses', () => {
    expect(storeRoute('/', '')).toEqual({ kind: 'store' });
    expect(storeRoute('/apps.html', '')).toEqual({ kind: 'store' });
    expect(storeRoute('/index.html', '?cat=Personal')).toEqual({ kind: 'store' });
  });

  it('answers Settings for /settings, with or without a trailing slash, whatever the case', () => {
    expect(storeRoute('/settings', '')).toEqual({ kind: 'settings' });
    expect(storeRoute('/settings/', '')).toEqual({ kind: 'settings' });
    expect(storeRoute('/Settings', '?diag')).toEqual({ kind: 'settings' });
  });

  it('sends /app/<slug> on to the host document, with the slug in lower case', () => {
    expect(storeRoute('/app/persona', '')).toEqual({ kind: 'app-path', slug: 'persona' });
    expect(storeRoute('/app/LexiComm/', '')).toEqual({ kind: 'app-path', slug: 'lexicomm' });
    expect(storeRoute('/app/cipher-noir_2', '?x=1')).toEqual({ kind: 'app-path', slug: 'cipher-noir_2' });
  });

  it('is the store for what is not a slug: only plain characters make one', () => {
    for (const pathname of ['/app/', '/app/a/b', '/app/has%20space', '/app/x?y', '/application/persona', '/apps']) {
      expect(storeRoute(pathname, ''), pathname).toEqual({ kind: 'store' });
    }
  });

  it('names the pages of the website that this app does not have (risk R9)', () => {
    expect(storeRoute('/apps.html', '?create=1')).toEqual({ kind: 'not-here', page: 'create' });
    expect(storeRoute('/', '?edit=5')).toEqual({ kind: 'not-here', page: 'edit' });
  });

  it('names a community app that runs in a sandbox', () => {
    expect(storeRoute('/apps.html', '?run=Foo-Bar')).toEqual({ kind: 'sandbox', slug: 'foo-bar' });
    expect(storeRoute('/apps.html', '?run=lexicomm&cat=Personal')).toEqual({ kind: 'sandbox', slug: 'lexicomm' });
  });

  it('reads the path before the address asks anything, and a page of the website before a sandbox', () => {
    expect(storeRoute('/settings', '?create=1')).toEqual({ kind: 'settings' });
    expect(storeRoute('/app/persona', '?run=other')).toEqual({ kind: 'app-path', slug: 'persona' });
    expect(storeRoute('/apps.html', '?create=1&run=x')).toEqual({ kind: 'not-here', page: 'create' });
  });
});

describe('storeParams', () => {
  it('is Discover, no category and no app when the address asks nothing', () => {
    expect(storeParams('')).toEqual({ view: 'discover', category: null, app: null });
    expect(storeParams('?subnet=custom_mxr639rk')).toEqual({ view: 'discover', category: null, app: null });
  });

  it('reads the view, and is Discover for any other word', () => {
    expect(storeParams('?view=installed').view).toBe('installed');
    expect(storeParams('?view=updates').view).toBe('updates');
    expect(storeParams('?view=Discover').view).toBe('discover');
    expect(storeParams('?view=').view).toBe('discover');
  });

  it('reads the category as the links of the wallet header write it, and the app in lower case', () => {
    expect(storeParams('?cat=Personal').category).toBe('Personal');
    expect(storeParams('?cat=%20%20').category).toBeNull();
    expect(storeParams('?app=LexiComm').app).toBe('lexicomm');
    expect(storeParams('?app=%20').app).toBeNull();
  });
});
