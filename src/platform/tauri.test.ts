import { afterEach, describe, expect, it, vi } from 'vitest';
import { isTauri } from './tauri';

describe('isTauri', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('is false outside the shell: a browser has no window with the internals of Tauri', () => {
    expect(isTauri()).toBe(false);
    vi.stubGlobal('window', { other: true });
    expect(isTauri()).toBe(false);
  });

  it('is true in a page the shell loaded', () => {
    vi.stubGlobal('window', { __TAURI_INTERNALS__: {} });
    expect(isTauri()).toBe(true);
  });
});
