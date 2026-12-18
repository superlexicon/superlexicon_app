/**
 * The client's storefront as the app's own code reads it: which card is an app's, and what the
 * storefront says of its last action (TD-004_spec.md, D24).
 *
 * Read through the names the client's code puts on its own elements
 * (client/src/embedded-app-directory.js, at 7af89f3; the same file at 0ef0470 and at cfeb386).
 * It changes them as it likes, as it is the client's; when it does, these are the three places to
 * read again. Nothing here is pressed.
 */

/**
 * The card of an app, wherever the storefront shows it. Null when the card is not on screen: the
 * storefront lists every app on Discover, and one category at a time elsewhere.
 */
export function cardOf(slug: string): HTMLElement | null {
  const mount = document.getElementById('store');
  return (
    [...(mount?.querySelectorAll<HTMLElement>('article') ?? [])].find((card) =>
      card.querySelector(
        `[data-ed-install="${slug}"], [data-ed-uninstall="${slug}"], [data-ed-update="${slug}"], a.slx-pill-open[href="/app/${slug}"]`,
      ),
    ) ?? null
  );
}

/**
 * Where the card of an app opens the app that is installed: OPEN, or, when the storefront holds
 * an update for it, the small "Open" beside UPDATE, which opens the version that is installed.
 * Null when the card offers neither.
 */
export function openLinkOf(slug: string): HTMLAnchorElement | null {
  const card = cardOf(slug);
  if (!card) return null;
  return card.querySelector<HTMLAnchorElement>('a.slx-pill-open') ?? card.querySelector<HTMLAnchorElement>(`a.slx-subact-btn[href="/app/${slug}"]`);
}

/** The slug of a card: read from what the client's code names on it. Empty when it names none. */
export function slugOfCard(card: HTMLElement): string {
  const hook = card.querySelector<HTMLElement>('[data-ed-install], [data-ed-uninstall], [data-ed-update]');
  if (hook) return hook.dataset.edInstall ?? hook.dataset.edUninstall ?? hook.dataset.edUpdate ?? '';
  const open = card.querySelector<HTMLAnchorElement>('a.slx-pill-open');
  return /^\/app\/([a-z0-9_-]+)\/?$/i.exec(open?.getAttribute('href') ?? '')?.[1]?.toLowerCase() ?? '';
}

/**
 * What the storefront says of its last action, where it says it: a message in its dock. The dock
 * is drawn only once an app is installed, so on a fresh install a GET that fails says nothing
 * (F80), and the card's button is simply GET again.
 */
export function storeNotice(): string {
  return (document.querySelector('#store .slx-store-dock > div:nth-child(2) > span')?.textContent ?? '').trim();
}
