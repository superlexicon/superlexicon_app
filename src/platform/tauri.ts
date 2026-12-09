/**
 * The native shell (Tauri 2).
 *
 * The first release grants the web content no native capability beyond what the store
 * window needs (development plan §3.7). The scaffold has one command, `ping`, for the proof
 * that a call works through the isolation pattern (spike S2).
 *
 * This is the only file that talks to the shell, and it does so through `call`.
 */

export function isTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

/**
 * With the isolation pattern, the frame that forwards a call to the shell tells calls from
 * answers by their shape alone: an answer is an object whose `payload` holds only keys named
 * `nonce`, `payload` or `contentType`. A call whose arguments have only such key names is
 * taken for an answer, and is dropped without a word (Tauri 2.13.0,
 * tauri-utils/src/pattern/isolation.js; found by spike S2 on 2026-12-09).
 */
const ANSWER_KEYS = new Set(['nonce', 'payload', 'contentType']);

/** Call a command of the shell. `args` are its arguments, by the names the shell declares. */
async function call<T>(command: string, args: Record<string, unknown>): Promise<T> {
  const keys = Object.keys(args);
  if (keys.length > 0 && keys.every((key) => ANSWER_KEYS.has(key))) {
    throw new Error(
      `The arguments of the shell's "${command}" command have only keys named nonce, payload or contentType. ` +
        'The isolation frame would take that for an answer and drop the call; give the arguments other names.',
    );
  }
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(command, args);
}

/** Call the shell's `ping` command; it answers with the text it was given. */
export function tauriPing(text: string): Promise<string> {
  return call<string>('ping', { text });
}
