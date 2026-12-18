/**
 * The LAN validators are refused at the socket and at `fetch`, in every document (TD-004_spec.md,
 * F16 and risk R3).
 *
 * On a page that is not `https:` the unmodified SDK names the LAN validators (`192.168.50.x`) in
 * its own fallbacks: the discovery probe it runs at the start of every document, the lookup of a
 * bundle it finds nowhere else, pub/sub, and its built-in Subnet 1. The app never uses them, and
 * nothing built here may be pointed at them.
 *
 * Left alone they also cost time. Where such a validator does not answer, the socket to it is
 * not refused: it waits for the system's own limit, 42 seconds on this Mac, and everything that
 * waits on the probe waits with it. The first GET of a document did: it stayed on "Caching from
 * node…" until the probe gave up.
 *
 * So each is refused here before a packet leaves, as a content security policy would refuse it.
 * A refused call fails at once, and the SDK goes on as with a node that cannot be reached: on the
 * node of the network profile. The SDK's sources are not touched.
 *
 * This is the first import of the network profile (apply-network-profile.ts), which every
 * document imports first, so it is in place before a document mounts anything. No module of the
 * SDK opens a connection while it loads.
 */

/** The LAN validators. A port may follow, and anything after it. */
const LAN_VALIDATOR = /^(wss?|https?):\/\/192\.168\.50\.\d+(?::\d+)?(?:[/?#]|$)/i;

/**
 * What the SDK guesses for the same probe on Windows, where the shell serves the documents of
 * the app from `http://tauri.localhost` (TD-004_spec.md, F17). Its rules name `localhost` and
 * `127.0.0.1` as the hosts of a local page; `tauri.localhost` is neither, so it guesses
 * `ws://<page host>:8545`, the port of a node that may be running on that machine. That node is
 * not the chain of the app, which listens on 18545. Read in `rpc.js`; seen on no Windows machine.
 * A name that ends in `.localhost` is the loopback of the machine in the engines of the shell.
 */
const SDK_GUESS_ON_WINDOWS = /^(wss?|https?):\/\/(?:[a-z0-9-]+\.)+localhost:8545(?:[/?#]|$)/i;

/** Every address refused so far, as it was given: the diagnostics show them. */
export const refused: string[] = [];

/**
 * When each address of this document was first fetched, in milliseconds since the page began.
 * The diagnostics read from it when the start of a page was no longer held up: the page keeps
 * no times of its own on the app's origin.
 */
export const firstFetchAt = new Map<string, number>();

/** Why the app refuses an address, or null when it does not. Nothing is recorded here. */
export function refusalOf(address: string): string | null {
  if (LAN_VALIDATOR.test(address)) return `${address} is a LAN validator`;
  if (SDK_GUESS_ON_WINDOWS.test(address)) return `${address} is not the node of the app (the SDK's guess on Windows)`;
  return null;
}

function addressOf(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  return input instanceof URL ? input.href : input.url;
}

export function refuseLanValidators(): void {
  // A guarded socket is a socket of the page to all code, the SDK's included.
  class GuardedSocket extends WebSocket {
    constructor(url: string | URL, protocols?: string | string[]) {
      const address = addressOf(url);
      const why = refusalOf(address);
      // As a browser refuses a socket its content security policy names: at once.
      if (why) {
        refused.push(address);
        throw new DOMException(`Refused by the app: ${why}`, 'SecurityError');
      }
      super(url, protocols);
    }
  }
  globalThis.WebSocket = GuardedSocket;

  const pageFetch = globalThis.fetch;
  globalThis.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const address = addressOf(input);
    const why = refusalOf(address);
    // As a browser answers a request its policy blocks: with a failure to fetch.
    if (why) {
      refused.push(address);
      return Promise.reject(new TypeError('Failed to fetch'));
    }
    if (!firstFetchAt.has(address)) firstFetchAt.set(address, performance.now());
    return pageFetch(input, init);
  };
}

refuseLanValidators();
