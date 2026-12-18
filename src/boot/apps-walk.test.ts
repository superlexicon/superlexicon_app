import { afterEach, describe, expect, it, vi } from 'vitest';
import { appsWalkInProgress, placeGoesOn } from './apps-walk';

/**
 * The place of the walk of the apps (TD-004_spec.md, F95): it is gone on with in the opening of
 * the window that began it, while its last page handed over a moment ago. A walk that was cut
 * short leaves its place behind: an app started again does not go on with it.
 */

const NOW = 1_800_000_000_000;
/** The place of a walk that began in the opening of the window named "run-a", on its sixth app. */
const place = { startedAt: NOW - 20_000, lastAt: NOW - 2_000, run: 'run-a', next: 5, storeRefusals: 0, sightings: [] };
/** When the last page of that place handed over. */
const handed = place.lastAt;

describe('placeGoesOn', () => {
  it('is true for the place of a walk of this opening of the window, handed over a moment ago', () => {
    expect(placeGoesOn(place, 'run-a', NOW)).toBe(true);
    expect(placeGoesOn(place, 'run-a', handed + 90_000)).toBe(true);
  });

  it('is false for the place of a walk that was cut short, when the app is started again', () => {
    // A new opening of the window has no name yet, or one of a walk of its own.
    expect(placeGoesOn(place, null, NOW)).toBe(false);
    expect(placeGoesOn(place, 'run-b', NOW)).toBe(false);
  });

  it('is false for a place whose last page is older than a handover', () => {
    expect(placeGoesOn(place, 'run-a', handed + 90_001)).toBe(false);
    expect(placeGoesOn({ ...place, lastAt: 'yesterday' }, 'run-a', NOW)).toBe(false);
  });

  it('is false for what is not the place of a walk', () => {
    expect(placeGoesOn(null, 'run-a', NOW)).toBe(false);
    expect(placeGoesOn('walk', 'run-a', NOW)).toBe(false);
    expect(placeGoesOn({ run: 'run-a', lastAt: NOW }, 'run-a', NOW)).toBe(false);
    expect(placeGoesOn({ ...place, sightings: 'nothing' }, 'run-a', NOW)).toBe(false);
  });
});

describe('appsWalkInProgress', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reads the place from localStorage and the name of this opening of the window from sessionStorage', () => {
    vi.stubGlobal('localStorage', { getItem: (key: string) => (key === 'slx-app.apps-walk' ? JSON.stringify(place) : null) });
    vi.stubGlobal('sessionStorage', { getItem: () => 'run-a' });
    expect(appsWalkInProgress()).toBe(true);
    // The app was started again within the 90 seconds: this opening of the window has a name of its own.
    vi.stubGlobal('sessionStorage', { getItem: () => 'run-b' });
    expect(appsWalkInProgress()).toBe(false);
  });

  it('is false when the page has no place, or cannot read it', () => {
    vi.stubGlobal('sessionStorage', { getItem: () => 'run-a' });
    vi.stubGlobal('localStorage', { getItem: () => null });
    expect(appsWalkInProgress()).toBe(false);
    vi.stubGlobal('localStorage', { getItem: () => '{' });
    expect(appsWalkInProgress()).toBe(false);
  });
});
