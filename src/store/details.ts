/**
 * The details screen of an app (M5): what a card says, at length, and everything one can do with
 * the app: GET, OPEN, UPDATE, Remove, and its Spec. Mounted nowhere since 2026-12-17 (D24), as
 * the screens it belongs to (src/store/store.ts). The client's storefront has no screen of the
 * kind; a tap on a card there opens the app (F80).
 *
 * Remove asks a second tap, as the Settings screen does for its cache: no dialog of the system.
 * In the client's storefront the small "✓ vX.Y.Z" under OPEN removes the app at one tap.
 *
 * The version is on this screen for an installed app, as AC1 says since D14. The Spec of the SDK
 * is a document the client wrote; it carries no version, so this screen is where the version is
 * read, next to the way to the Spec.
 */

import type { SdkAppRecord } from '@superlexicon/sdk';
import { button, fact, link, node } from '../ui/dom';
import { appHref, categoryOf, cleanTitle, hasSpec, iconOf, markOf, openSpec, sizeLabel, updateScope, type AppView } from './facts';

export interface DetailsActions {
  /** Whether GET or UPDATE is running on an app: its button then waits. */
  isBusy(slug: string): boolean;
  install(app: SdkAppRecord): void;
  update(app: SdkAppRecord): void;
  remove(app: SdkAppRecord): void;
  /** Leave the details for the list the store was on. */
  back(): void;
}

const REMOVE_LABEL = 'Remove from this device';

export function detailsScreen(view: AppView, actions: DetailsActions): HTMLElement {
  const { app, installed, pending } = view;
  const busy = actions.isBusy(app.slug);
  const screen = node('div', 'details');
  screen.dataset.slug = app.slug;

  const back = link('details-back', '/', '← Store');
  back.addEventListener('click', (event) => {
    event.preventDefault();
    actions.back();
  });
  screen.append(back);

  // --- what the app is --------------------------------------------------------------------------
  const head = node('section', 'details-card details-head');
  const icon = iconOf(app);
  icon.classList.add('app-icon-large');
  const title = node('h1', 'details-title-row');
  title.append(node('span', 'details-title', app.title || app.slug), markOf(app));
  const names = node('div', 'details-names');
  names.append(title, node('p', 'details-summary', app.summary || ''));
  head.append(icon, names);
  screen.append(head);

  // --- the facts of the app -----------------------------------------------------------------------
  const facts = node('section', 'details-card');
  const list = node('dl', 'details-facts');
  fact(list, 'Category', categoryOf(app).label);
  fact(list, 'Size', sizeLabel(app));
  fact(list, 'Version', versionOf(view));
  fact(list, 'Bundle', view.cached ? 'In the cache of this device' : 'Not on this device yet');
  facts.append(node('h2', '', 'About this app'), list);
  screen.append(facts);

  // --- what can be done with it ------------------------------------------------------------------
  const controls = node('div', 'details-actions');
  if (pending) {
    const update = button('pill pill-update pill-wide', busy ? 'UPDATING…' : 'UPDATE', () => actions.update(app));
    update.disabled = busy;
    update.title = `Verify & upgrade from v${installed?.version || '1.0.0'} to v${pending.version || 'next'} (${updateScope(pending)})`;
    controls.append(update);
  } else if (installed) {
    controls.append(link('pill pill-open pill-wide', appHref(app), 'OPEN'));
  } else {
    const get = button('pill pill-get pill-wide', busy ? 'INSTALLING…' : 'GET', () => actions.install(app));
    get.disabled = busy;
    get.title = 'Retrieve the compressed UI archive from the validator node (0x0101) and install it on this device';
    controls.append(get);
  }

  const second = node('div', 'details-actions-second');
  if (pending && installed) {
    const open = link('pill pill-quiet', appHref(app), `Open v${installed.version || '1.0.0'}`);
    open.title = 'Open the version that is installed';
    second.append(open);
  }
  if (hasSpec(app.slug)) {
    const spec = button('pill pill-quiet', 'Spec', () => openSpec(app.slug));
    spec.title = 'Architecture & HFS Spec';
    second.append(spec);
  }
  if (installed) {
    let armed = false;
    const remove = button('pill pill-danger', REMOVE_LABEL, () => {
      // Two taps: the first says what will happen, the second does it.
      if (!armed) {
        armed = true;
        remove.textContent = `Tap again to remove "${cleanTitle(app.title)}"`;
        window.setTimeout(() => {
          armed = false;
          remove.textContent = REMOVE_LABEL;
        }, 6000);
        return;
      }
      remove.disabled = true;
      remove.textContent = 'Removing…';
      actions.remove(app);
    });
    second.append(remove);
  }
  controls.append(second);
  screen.append(controls);
  return screen;
}

/** What the screen says of the version: the one installed, the one that waits, or none. */
function versionOf(view: AppView): string {
  const { installed, pending } = view;
  if (!installed) return 'Not installed';
  const current = `v${installed.version || '1.0.0'}`;
  return pending ? `${current} → v${pending.version || 'next'} (${updateScope(pending)})` : current;
}
