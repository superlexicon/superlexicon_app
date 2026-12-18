/**
 * The bar of the app's own on the store document: the way to the app's Settings screen (AC7).
 *
 * The store is the client's own storefront, unchanged (TD-004_spec.md, D24). Its navigation is
 * its sidebar, and none of it leads to what is the app's own. The bar holds that one link, above
 * the storefront, and adds nothing else.
 */

import { link, node } from './dom';
import './app-bar.css';

/** Mount the bar at the top of `host`. It holds one link, to Settings. */
export function mountAppBar(host: HTMLElement): HTMLElement {
  const bar = node('nav', 'app-bar');
  bar.setAttribute('aria-label', 'SuperLexicon app');
  const settings = link('app-bar-link', '/settings', '⚙ Settings');
  settings.dataset.app = 'settings';
  bar.append(settings);
  host.prepend(bar);
  return bar;
}
