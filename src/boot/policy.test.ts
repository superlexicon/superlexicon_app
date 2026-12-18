import { describe, expect, it } from 'vitest';
import { refusedByPolicy, refusalsAsText, type Refusal } from './policy';

/**
 * What the content security policy refused in a document (TD-004_spec.md, D18), as the
 * diagnostics report it.
 */
describe('refusalsAsText', () => {
  it('says nothing when nothing was refused', () => {
    expect(refusalsAsText([])).toBe('nothing');
  });

  it('names the directive, the address and the time of each, in order', () => {
    const refusals: Refusal[] = [
      { directive: 'script-src', address: 'inline', at: 12 },
      { directive: 'connect-src', address: 'https://outside.invalid/x', at: 20 },
    ];
    expect(refusalsAsText(refusals)).toBe('script-src inline at 12 ms, connect-src https://outside.invalid/x at 20 ms');
  });

  it('says when the browser did not tell the address', () => {
    expect(refusalsAsText([{ directive: 'script-src', address: '', at: 3 }])).toBe('script-src (address not told) at 3 ms');
  });
});

describe('refusedByPolicy', () => {
  it('gives a copy each time, so that a reader cannot change what is kept', () => {
    const first = refusedByPolicy();
    first.push({ directive: 'script-src', address: 'x', at: 1 });
    expect(refusedByPolicy()).not.toBe(first);
    expect(refusedByPolicy()).toHaveLength(first.length - 1);
  });
});
