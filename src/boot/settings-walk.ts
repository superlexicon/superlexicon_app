/**
 * The Settings screen, walked by a diagnostics build (TD-004_spec.md, AC7 and recipe R4).
 *
 * The walk goes by itself, so that it is the same on every system. Built with
 * SLX_DIAGNOSTICS=settings, the app walks the screen itself. The store presses its link to
 * Settings. The screen reads the network it is on, presses
 * the other network as a tap would, which starts the page again on that network; it reads it
 * there, presses the first one back, and reads it a third time. The readings and the verdicts go
 * to the page and to the log of the shell (reportDiagnostics).
 *
 * One page of the walk can hand nothing to the next but through storage: the readings are kept in
 * the app's localStorage between the starts of the page, and removed at the end. The choice of
 * network is left as the walk found it.
 */

import { chooseNetwork, type NetworkFacts } from '../core/settings';
import type { SettingsOptions, SettingsScreen } from '../ui/settings';
import { reportDiagnostics, type Diagnostic } from './diagnostics';
import { storedNetwork, type NetworkName } from './network-profile';

/** Key of the readings of the walk, between the starts of the page. */
const WALK_KEY = 'slx-app.settings-walk';

/** A walk takes seconds. A list older than this is of a walk that did not end, and is dropped. */
const WALK_LIFETIME_MS = 120_000;

/** How long the page waits for the shell to take a report. */
const REPORT_TIMEOUT_MS = 5000;

/** How long the last report stays on the screen, for whoever is at the window. */
const SCREEN_READ_MS = 10_000;

interface Reading {
  /** When it was taken. */
  at: number;
  /** The choice of network kept before the walk began: null when there was none. */
  storedChoice: string | null;
  network: NetworkName;
  /** The node address the screen shows: the one the SDK resolved. */
  node: string;
  /** The node address of the profile. */
  profileNode: string;
  pubsub: string;
  /** The height of the chain, or `none` when the node does not answer. */
  blockHeight: string;
  /** The address of the AppStore, or `none`. */
  appStore: string;
  appStoreSource: string;
}

function readings(): Reading[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(WALK_KEY) ?? '[]');
    if (!Array.isArray(stored)) return [];
    const first = stored[0] as Partial<Reading> | undefined;
    if (stored.length >= 3 || Date.now() - (first?.at ?? 0) > WALK_LIFETIME_MS) return [];
    return stored as Reading[];
  } catch {
    return [];
  }
}

function keep(list: Reading[]): void {
  try {
    localStorage.setItem(WALK_KEY, JSON.stringify(list));
  } catch {
    /* without storage the walk starts over at every start of the page, and stops after its first reading */
  }
}

/** Forget the readings of an earlier walk: the store calls it when it starts one. */
export function startSettingsWalk(): void {
  try {
    localStorage.removeItem(WALK_KEY);
  } catch {
    /* see keep */
  }
}

function toReading(facts: NetworkFacts, storedChoice: string | null): Reading {
  return {
    at: Date.now(),
    storedChoice,
    network: facts.name,
    node: facts.resolvedNodeUrl,
    profileNode: facts.nodeUrl,
    pubsub: facts.resolvedPubsubUrls.join(', ') || facts.pubsubUrl,
    blockHeight: facts.blockHeight === null ? 'none' : String(facts.blockHeight),
    appStore: facts.appStoreAddress ?? 'none',
    appStoreSource: facts.appStoreSource ?? 'none',
  };
}

/**
 * What AC7 asks of the node address a network shows: the local node of the profile for the local
 * testnet, a public `wss://` node for the other, and never a LAN validator.
 */
function nodeAsAsked(reading: Reading, localHost: string): boolean {
  if (reading.node.includes('192.168.50.')) return false;
  return reading.network === 'local' ? reading.node === `ws://${localHost}:18545` : reading.node.startsWith('wss://');
}

function readingDiagnostic(reading: Reading, index: number, localHost: string): Diagnostic {
  const nodeOk = nodeAsAsked(reading, localHost);
  const answered = reading.blockHeight !== 'none';
  const storeOk = reading.appStore !== 'none';
  const facts = [
    `${reading.network}: node ${reading.node}${reading.node === reading.profileNode ? '' : ` (the profile names ${reading.profileNode})`}`,
    `pub/sub ${reading.pubsub}`,
    answered ? `block ${reading.blockHeight}` : 'the node does not answer, and the screen says so',
    storeOk
      ? `AppStore ${reading.appStore}${reading.appStoreSource === 'node' ? ', as the node answered' : ', from the deployments data; not checked against the node'}`
      : 'AppStore: not found',
  ].join(' · ');
  return {
    id: '15-settings',
    question: `Does Settings show the active network, the node address it resolved to, the block height and the AppStore address (AC7)? Reading ${index}`,
    result: `${nodeOk && storeOk ? '' : 'not as asked: '}${facts}`,
    ok: nodeOk && storeOk,
  };
}

/** The verdict on the switch, from the readings so far: the second says whether the first press worked, the third whether the second did. */
function switchDiagnostic(list: Reading[]): Diagnostic {
  const [first, second, third] = list as [Reading, Reading, Reading?];
  const went = second.network !== first.network;
  const back = third !== undefined && third.network === first.network;
  return {
    id: '15-switch',
    question: 'Does switching between local testnet and public Subnet 1 need no rebuild (AC7)?',
    result: !went
      ? `no: the press on the other network left the app on ${second.network}`
      : `yes: from ${first.network} to ${second.network}, by a press on the screen${back ? `, and back to ${first.network}` : third ? `, but not back: it is on ${third.network}` : ''}; one build`,
    ok: went && (third === undefined || back),
  };
}

/** Plain text for the screen: one line per answer. */
function compact(results: Diagnostic[]): string {
  return results
    .map((result) => `[${result.ok === null ? '·' : result.ok ? 'ok' : 'FAILED'}] ${result.id} ${result.result}`)
    .join('\n');
}

/** What the walk shows of itself on the screen: above the screen, whatever was scrolled. */
function panel(screen: SettingsScreen, text: string): void {
  let section = screen.element.querySelector<HTMLElement>('section#diagnostics');
  if (!section) {
    section = document.createElement('section');
    section.id = 'diagnostics';
    section.className = 'settings-walk';
    const title = document.createElement('h2');
    title.textContent = 'Diagnostics · the walk of Settings';
    section.append(title, document.createElement('pre'));
    screen.element.prepend(section);
  }
  section.querySelector('pre')!.textContent = text;
}

/** Press the control of a network, as a tap does. The page starts again on that network. */
function press(screen: SettingsScreen, name: NetworkName): void {
  const control = screen.element.querySelector<HTMLButtonElement>(`.settings-option[data-network="${name}"]`);
  if (!control) throw new Error(`The screen has no control for the ${name} network`);
  control.click();
}

/** Walk the screen from where its page is: the first, the second or the third reading. */
export async function walkSettings(screen: SettingsScreen, options: SettingsOptions): Promise<void> {
  const { localHost } = options;
  const facts = screen.network();
  if (!facts) return;

  const list = readings();
  list.push(toReading(facts, list.length === 0 ? storedNetwork() : (list[0]?.storedChoice ?? null)));
  keep(list);
  const other = (name: NetworkName): NetworkName => (name === 'local' ? 'public' : 'local');

  try {
    if (list.length === 1) {
      const results = [readingDiagnostic(list[0]!, 1, localHost)];
      panel(screen, `reading 1 of 3 · going over to the ${other(screen.active)} network…\n\n${compact(results)}`);
      await Promise.race([reportDiagnostics(results, 'settings diagnostics'), new Promise((resolve) => setTimeout(resolve, REPORT_TIMEOUT_MS))]);
      press(screen, other(screen.active));
      return;
    }
    if (list.length === 2) {
      // The second reading, and what it says of the first press.
      const results = [readingDiagnostic(list[1]!, 2, localHost), switchDiagnostic(list)];
      panel(screen, `reading 2 of 3 · going back to the ${other(screen.active)} network…\n\n${compact(results)}`);
      await Promise.race([reportDiagnostics(results, 'settings diagnostics'), new Promise((resolve) => setTimeout(resolve, REPORT_TIMEOUT_MS))]);
      press(screen, other(screen.active));
      return;
    }

    // The third reading: the walk is over. The readings go, and a choice there was none of goes too.
    // The last report says all three readings: the log of the shell is the record.
    startSettingsWalk();
    if (list[0]!.storedChoice === null) chooseNetwork(null);
    const each = list.map((reading, index) => readingDiagnostic(reading, index + 1, localHost));
    const results = [...each, switchDiagnostic(list)];
    panel(screen, `reading 3 of 3 · the walk is over\n\n${compact(results)}`);
    await Promise.race([reportDiagnostics(results, 'settings diagnostics'), new Promise((resolve) => setTimeout(resolve, REPORT_TIMEOUT_MS))]);
    document.documentElement.dataset.diagnostics = 'done';
    // The report stays a while, then the screen is left as a user sees it.
    await new Promise((resolve) => setTimeout(resolve, SCREEN_READ_MS));
    screen.element.querySelector('section#diagnostics')?.remove();
  } catch (error) {
    const failure: Diagnostic = { id: '15-settings', question: 'Does the walk of the Settings screen go on?', result: `FAILED: ${error instanceof Error ? error.message : String(error)}`, ok: false };
    panel(screen, compact([failure]));
    await Promise.race([reportDiagnostics([failure], 'settings diagnostics'), new Promise((resolve) => setTimeout(resolve, REPORT_TIMEOUT_MS))]);
  }
}
