/**
 * The way back to the store, on every app (TD-004_spec.md, AC3).
 *
 * A verified app takes over the page: the client's host runtime replaces the content of the
 * body with the app's (client/src/app-host-runtime.js), and an app may do so again while it
 * runs. So the button is put back each time it goes: the body is watched, and nothing else is
 * touched. The button sits above what the app draws.
 */

const BUTTON_ID = 'slx-store-button';

function ensureButton(): void {
  const body = document.body;
  if (!body) return;
  const existing = document.getElementById(BUTTON_ID);
  if (existing?.isConnected) return;
  const button = existing instanceof HTMLAnchorElement ? existing : document.createElement('a');
  button.id = BUTTON_ID;
  button.href = '/';
  button.setAttribute('aria-label', 'Back to the store');
  button.textContent = '← Store';
  body.append(button);
}

/** Put the button on the page, and keep it there. */
export function installStoreButton(): void {
  ensureButton();
  // Only the children of the body and of the html element are watched: an app that redraws
  // its own content does not wake this.
  if (document.body) new MutationObserver(ensureButton).observe(document.body, { childList: true });
  new MutationObserver(ensureButton).observe(document.documentElement, { childList: true });
}
