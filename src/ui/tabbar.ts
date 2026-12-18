/**
 * The bar at the bottom of the app's own screens: the four places of the app (M5).
 *
 * Mounted nowhere since 2026-12-17: the store is the client's own storefront, whose navigation
 * is its sidebar (TD-004_spec.md, D24), and the Settings screen has its own way back. It stays
 * with the app's own screens of the store (src/store/), for a layout of those screens in a
 * desktop window, if that is wanted (D24 in TD-004_spec.md: option C of Q1.1).
 *
 * A tab is a link. On the store, Discover, Installed and Updates are shown where the page is: the
 * store says so from `onSelect`, and the link is not followed.
 */

import { node } from './dom';
import './tabbar.css';

export type Tab = 'discover' | 'installed' | 'updates' | 'settings';

const TABS: ReadonlyArray<{ tab: Tab; label: string; icon: string; href: string }> = [
  { tab: 'discover', label: 'Discover', icon: '✨', href: '/' },
  { tab: 'installed', label: 'Installed', icon: '📦', href: '/apps.html?view=installed' },
  { tab: 'updates', label: 'Updates', icon: '🔄', href: '/apps.html?view=updates' },
  { tab: 'settings', label: 'Settings', icon: '⚙️', href: '/settings' },
];

export interface TabBar {
  /** The bar. */
  element: HTMLElement;
  /** Say which place is on screen. */
  setActive(tab: Tab): void;
  /** Say how many apps are installed, and how many have an update. A zero is not shown. */
  setCounts(counts: { installed: number; updates: number }): void;
}

export interface TabBarOptions {
  active: Tab;
  installed?: number;
  updates?: number;
  /** What a tap on a tab does. It returns true when the tab was shown where the page is. */
  onSelect?: (tab: Tab) => boolean;
}

/** Mount the bar in `host`. It is at the bottom of the window whatever the page scrolls to. */
export function mountTabBar(host: HTMLElement, options: TabBarOptions): TabBar {
  const nav = node('nav', 'tab-bar');
  nav.setAttribute('aria-label', 'App');
  const inner = node('div', 'tab-bar-inner');
  nav.append(inner);

  const links = new Map<Tab, HTMLAnchorElement>();
  const counts: Partial<Record<'installed' | 'updates', HTMLElement>> = {};
  for (const { tab, label, icon, href } of TABS) {
    const link = node('a', 'tab');
    link.dataset.tab = tab;
    link.href = href;
    const glyph = node('span', 'tab-icon', icon);
    glyph.setAttribute('aria-hidden', 'true');
    link.append(glyph, node('span', 'tab-label', label));
    if (tab === 'installed' || tab === 'updates') {
      const count = node('span', 'tab-count');
      count.hidden = true;
      counts[tab] = count;
      link.append(count);
    }
    link.addEventListener('click', (event) => {
      if (options.onSelect?.(tab)) event.preventDefault();
    });
    links.set(tab, link);
    inner.append(link);
  }
  host.append(nav);

  const bar: TabBar = {
    element: nav,
    setActive(tab: Tab): void {
      for (const [name, link] of links) {
        if (name === tab) link.setAttribute('aria-current', 'page');
        else link.removeAttribute('aria-current');
      }
    },
    setCounts(next: { installed: number; updates: number }): void {
      for (const tab of ['installed', 'updates'] as const) {
        const count = counts[tab];
        if (!count) continue;
        count.textContent = String(next[tab]);
        count.hidden = next[tab] === 0;
      }
    },
  };
  bar.setActive(options.active);
  bar.setCounts({ installed: options.installed ?? 0, updates: options.updates ?? 0 });
  return bar;
}
