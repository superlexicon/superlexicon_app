/**
 * What the content security policy of the shell refuses in this document (TD-004_spec.md, D18).
 *
 * The browser reports each refusal as an event on the document. They are kept here from the
 * start of the document, for the diagnostics: a refusal is the sign that the policy is in the
 * way of something the client or an app tried to do. Import it early, in every document.
 */

export interface Refusal {
  /** The part of the policy that refused, as `script-src` or `connect-src`. */
  directive: string;
  /** What was refused: the address, or `inline` for a snippet. Empty when the browser does not tell. */
  address: string;
  /** Milliseconds since the page began. */
  at: number;
}

const kept: Refusal[] = [];
/** Enough to see a pattern by; a page that goes on refusing is read from the first ones. */
const MOST_KEPT = 100;

if (typeof document !== 'undefined') {
  document.addEventListener('securitypolicyviolation', (event) => {
    if (kept.length < MOST_KEPT) kept.push({ directive: event.effectiveDirective, address: event.blockedURI, at: Math.round(performance.now()) });
  });
}

/** What the policy refused in this document so far. */
export function refusedByPolicy(): Refusal[] {
  return kept.map((refusal) => ({ ...refusal }));
}

/** The same, as one line for a report. */
export function refusalsAsText(refusals: Refusal[]): string {
  return refusals.length === 0 ? 'nothing' : refusals.map((refusal) => `${refusal.directive} ${refusal.address || '(address not told)'} at ${refusal.at} ms`).join(', ');
}
