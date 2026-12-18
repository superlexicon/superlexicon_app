import { afterEach, describe, expect, it, vi } from 'vitest';
import { leavesTheApp } from './outside-links';

/**
 * The rule for a link that leaves the app (TD-004_spec.md, D25): an `http:` or `https:` address
 * of another origin leaves; a page of the app does not, nor a document the page makes itself,
 * nor what is not an address.
 */

/** What an anchor says of its address on a page of the given origin: the two properties the rule reads. */
function link(href: string, origin: string): HTMLAnchorElement {
  return new URL(href, `${origin}/`) as unknown as HTMLAnchorElement;
}

/** The page is on this origin from now on, as `location.origin` tells the rule. */
function pageOn(origin: string): void {
  vi.stubGlobal('location', new URL(`${origin}/?subnet=x`));
}

describe('leavesTheApp', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('is true for an http: or https: address of another origin', () => {
    const origin = 'http://localhost:1420';
    pageOn(origin);
    expect(leavesTheApp(link('https://github.com/superlexicon', origin))).toBe(true);
    expect(leavesTheApp(link('HTTP://GITHUB.COM/x', origin))).toBe(true);
    expect(leavesTheApp(link('http://localhost:1421/', origin))).toBe(true);
    expect(leavesTheApp(link('https://localhost:1420/', origin))).toBe(true);
  });

  it('is false for a page of the app', () => {
    const origin = 'http://localhost:1420';
    pageOn(origin);
    expect(leavesTheApp(link('/apps.html', origin))).toBe(false);
    expect(leavesTheApp(link('/app/telephony', origin))).toBe(false);
    expect(leavesTheApp(link('#top', origin))).toBe(false);
    expect(leavesTheApp(link('http://localhost:1420/settings', origin))).toBe(false);
  });

  it('is false for what is not an http: or https: address', () => {
    const origin = 'http://localhost:1420';
    pageOn(origin);
    for (const href of ['javascript:void(0)', 'blob:http://localhost:1420/8c5f', 'data:text/html,hi', 'about:blank', 'mailto:a@b.c', 'tauri://localhost/x']) {
      expect(leavesTheApp(link(href, origin)), href).toBe(false);
    }
  });

  it('is the same rule on Windows, where the app is served from http://tauri.localhost (F84)', () => {
    const origin = 'http://tauri.localhost';
    pageOn(origin);
    expect(leavesTheApp(link('/apps.html', origin))).toBe(false);
    expect(leavesTheApp(link('http://tauri.localhost/app/probe', origin))).toBe(false);
    expect(leavesTheApp(link('https://github.com/superlexicon', origin))).toBe(true);
    expect(leavesTheApp(link('http://localhost:1420/', origin))).toBe(true);
    // The address the SDK guesses there is a socket, not a page: not for this rule (refuse-lan-validators.ts decides of it).
    expect(leavesTheApp(link('ws://tauri.localhost:8545', origin))).toBe(false);
  });
});
