import { describe, expect, it } from 'vitest';
import { firstFetchAt, refused, refusalOf } from './refuse-lan-validators';

/**
 * The LAN validators are refused before a packet leaves (TD-004_spec.md, F16 and risk R3), and
 * so is the address the SDK guesses on Windows (F17). The module installs its guards when it is
 * imported, as it does in every document.
 */
describe('refusalOf', () => {
  it('names every address of the LAN validators, with a port or without, and whatever follows', () => {
    for (const address of [
      'ws://192.168.50.91:8545',
      'wss://192.168.50.4:8545',
      'http://192.168.50.92:8555/x',
      'https://192.168.50.1',
      'WS://192.168.50.250:8546/?x=1#y',
    ]) {
      expect(refusalOf(address), address).toBe(`${address} is a LAN validator`);
    }
  });

  it('names the socket the SDK guesses on Windows, on that port only', () => {
    for (const address of ['ws://tauri.localhost:8545', 'wss://tauri.localhost:8545/', 'ws://x.tauri.localhost:8545?y']) {
      expect(refusalOf(address), address).toBe(`${address} is not the node of the app (the SDK's guess on Windows)`);
    }
  });

  it('refuses nothing else: the node of the app, a public node, a name that begins like the LAN', () => {
    for (const address of [
      'ws://127.0.0.1:18545',
      'ws://127.0.0.1:18546',
      'ws://localhost:18545',
      'http://127.0.0.1:18545',
      'ws://tauri.localhost:18545',
      'ws://tauri.localhost',
      'wss://node1.superlexicon.com/rpc',
      'https://192.168.50.91.example.com/',
      'ws://192.168.51.91:8545',
      '/app-bundles/manifest.json',
    ]) {
      expect(refusalOf(address), address).toBeNull();
    }
  });
});

describe('the guards of the module', () => {
  it('fails a fetch to a LAN validator at once, and keeps the address for the diagnostics', async () => {
    const before = refused.length;
    await expect(fetch('wss://192.168.50.91:8545')).rejects.toThrow('Failed to fetch');
    expect(refused.slice(before)).toEqual(['wss://192.168.50.91:8545']);
  });

  it('refuses a socket to a LAN validator as a browser refuses one its policy names', () => {
    let thrown: unknown = null;
    try {
      new WebSocket('ws://192.168.50.4:8545');
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(DOMException);
    expect((thrown as DOMException).name).toBe('SecurityError');
    expect((thrown as DOMException).message).toContain('is a LAN validator');
  });

  it('refuses the socket the SDK would guess on Windows', () => {
    let thrown: unknown = null;
    try {
      new WebSocket('ws://tauri.localhost:8545');
    } catch (error) {
      thrown = error;
    }
    expect((thrown as DOMException).message).toContain("the SDK's guess on Windows");
  });

  it('lets any other address through to the page, and notes when it was first fetched', async () => {
    firstFetchAt.delete('data:text/plain,ok');
    const response = await fetch('data:text/plain,ok');
    expect(await response.text()).toBe('ok');
    expect(firstFetchAt.has('data:text/plain,ok')).toBe(true);
    const at = firstFetchAt.get('data:text/plain,ok');
    await fetch('data:text/plain,again');
    expect(firstFetchAt.get('data:text/plain,ok')).toBe(at);
  });
});
