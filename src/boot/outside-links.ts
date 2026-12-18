/**
 * A link that leaves the app is answered with a notice (TD-004_spec.md, D25).
 *
 * The shell keeps the window from going to any address outside the app (F69), and the window has
 * no way to open the browser of the system. So a link to GitHub, in the wallet header, in the
 * storefront and in the Spec documents, and one in a store app, did nothing when it was clicked.
 * The app's own code answers it now: it listens for a click on a link of another origin, stops
 * it, and shows a notice with the address. Nothing native is asked for: the notice is an element
 * of the page, and the capability of the window is as it was.
 *
 * What it covers: a link that is clicked in this document, which is the store, the Settings
 * screen, and the page of a store app, before and after the app takes it over. A link inside a
 * frame of a store app is clicked in that frame, and is not seen here. A page that sends the
 * window away by its code is still stopped by the shell, without a word.
 */

import '../ui/outside-links.css';

const NOTICE_ID = 'slx-outside-link-notice';

/** How long the notice stays when nothing closes it. */
const HOW_LONG_MS = 8000;

let timer: ReturnType<typeof setTimeout> | undefined;

/**
 * Whether a link leads out of the app: to an `http:` or `https:` address of another origin. A
 * page of the app does not, nor a document the page makes itself (`blob:`, `data:`), nor
 * `about:blank`, nor what is not an address at all (`javascript:`). Anything else is left alone,
 * as the shell decides of it.
 */
export function leavesTheApp(link: HTMLAnchorElement): boolean {
  if (!/^https?:$/i.test(link.protocol)) return false;
  return link.origin !== location.origin;
}

/** The notice, while it is on the page. */
function noticeOnThePage(): HTMLElement | null {
  const notice = document.getElementById(NOTICE_ID);
  return notice instanceof HTMLElement ? notice : null;
}

function hide(): void {
  clearTimeout(timer);
  noticeOnThePage()?.remove();
}

function show(address: string): void {
  hide();
  const notice = document.createElement('div');
  notice.id = NOTICE_ID;
  notice.setAttribute('role', 'status');
  const text = document.createElement('span');
  text.className = 'slx-outside-link-text';
  text.textContent = 'This app does not open addresses outside it.';
  const shown = document.createElement('code');
  shown.className = 'slx-outside-link-address';
  shown.textContent = address;
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'slx-outside-link-close';
  close.setAttribute('aria-label', 'Close');
  close.textContent = '×';
  close.addEventListener('click', hide);
  notice.append(text, shown, close);
  (document.body ?? document.documentElement).append(notice);
  timer = setTimeout(hide, HOW_LONG_MS);
}

function onClick(event: MouseEvent): void {
  // Stopped by something that ran before: the page answered it its own way.
  if (event.defaultPrevented || event.button !== 0) return;
  // Read through open shadow roots too: an app may keep its links in one.
  const link = event.composedPath().find((node): node is HTMLAnchorElement => node instanceof HTMLAnchorElement);
  if (!link || !link.hasAttribute('href') || !leavesTheApp(link)) return;
  event.preventDefault();
  show(link.href);
}

/** Listen from now on: a link of another origin that is clicked in this document gets the notice. */
export function installOutsideLinks(): void {
  // On the window, on the way down: before any handler of the page or of an app.
  window.addEventListener('click', onClick, true);
}

/**
 * For the checks (src/boot/diagnostics.ts, src/boot/apps-walk.ts): click a link that leaves the
 * app, to an address that does not exist, and read the notice. Null when nothing answered. The
 * notice is gone again afterwards, and so is the link. The click is one the page itself makes:
 * were nobody to stop it, it would still send the window nowhere.
 */
export function outsideLinkNotice(): string | null {
  const link = document.createElement('a');
  link.href = 'https://outside-link-check.invalid/';
  link.textContent = 'a link that leaves the app';
  link.hidden = true;
  (document.body ?? document.documentElement).append(link);
  link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
  const address = noticeOnThePage()?.querySelector('.slx-outside-link-address')?.textContent ?? null;
  link.remove();
  hide();
  return address;
}
