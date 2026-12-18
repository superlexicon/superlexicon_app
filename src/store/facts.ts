/**
 * What the store says of an app, and where it opens it: the facts of a card and of the details
 * screen, read through the SDK as the client's own storefront reads them
 * (client/src/embedded-app-directory.js).
 *
 * Every function here is a read. Nothing sends a transaction.
 */

import {
  APP_CATEGORIES,
  APP_EXEC_MODE,
  normalizeDynamicAppRoute,
  SlxPersonalAppContainer,
  SlxUiBundleCache,
  type AppCategory,
  type AvailableUpdate,
  type InstalledAppRecord,
  type SdkAppRecord,
} from '@superlexicon/sdk';
import { openSlxUseCaseDescription, USECASE_DESCRIPTIONS } from '@superlexicon/sdk/ui';

/** The gradients behind the icons, those of the client's storefront. An app not named gets the last one. */
const ICON_GRADIENTS: Record<string, string> = {
  telephony: 'linear-gradient(145deg, #38bdf8 0%, #2563eb 55%, #4f46e5 100%)',
  persona: 'linear-gradient(145deg, #38bdf8 0%, #0ea5e9 50%, #0f766e 100%)',
  accounting: 'linear-gradient(145deg, #34d399 0%, #059669 55%, #0f766e 100%)',
  charter: 'linear-gradient(145deg, #818cf8 0%, #4f46e5 58%, #312e81 100%)',
  dex: 'linear-gradient(145deg, #a78bfa 0%, #7c3aed 56%, #4c1d95 100%)',
  commerce: 'linear-gradient(145deg, #fbbf24 0%, #d97706 58%, #9a3412 100%)',
  crowdfunding: 'linear-gradient(145deg, #fb7185 0%, #e11d48 58%, #9f1239 100%)',
  ballot: 'linear-gradient(145deg, #2dd4bf 0%, #0d9488 58%, #115e59 100%)',
  social: 'linear-gradient(145deg, #22d3ee 0%, #0284c7 58%, #075985 100%)',
  battleship: 'linear-gradient(145deg, #38bdf8 0%, #0369a1 54%, #0f172a 100%)',
  'cipher-noir': 'linear-gradient(145deg, #c084fc 0%, #7e22ce 55%, #1e1b4b 100%)',
  hegemony: 'linear-gradient(145deg, #f43f5e 0%, #be123c 55%, #4c0519 100%)',
  'volatile-voles': 'linear-gradient(145deg, #fb923c 0%, #e11d48 55%, #881337 100%)',
  jones: 'linear-gradient(145deg, #fde047 0%, #f59e0b 52%, #0284c7 100%)',
  'haltfree-ecosystem': 'linear-gradient(145deg, #34d399 0%, #10b981 52%, #0369a1 100%)',
  'hfs-ide': 'linear-gradient(145deg, #38bdf8 0%, #0284c7 52%, #4f46e5 100%)',
  'code-auditor': 'linear-gradient(145deg, #10b981 0%, #0d9488 52%, #1e3a8a 100%)',
  rides: 'linear-gradient(145deg, #fbbf24 0%, #059669 55%, #064e3b 100%)',
  'weather-insurance': 'linear-gradient(145deg, #0ea5e9 0%, #0284c7 48%, #0f766e 100%)',
  'super-oracle': 'linear-gradient(145deg, #38bdf8 0%, #2563eb 50%, #4338ca 100%)',
  'lexi-world-cup': 'linear-gradient(145deg, #10b981 0%, #059669 48%, #f59e0b 100%)',
  vault: 'linear-gradient(145deg, #a855f7 0%, #6366f1 52%, #0f172a 100%)',
};
const DEFAULT_GRADIENT = 'linear-gradient(145deg, #38bdf8 0%, #6366f1 100%)';

/** The category the client's storefront falls back to when an app names none. */
const DEFAULT_CATEGORY = 6;

/** The categories of the apps, in their order. */
export const categories: AppCategory[] = Object.values(APP_CATEGORIES);

/** The category of an app: the one it names, or the one the client's storefront falls back to. */
export function categoryOf(app: SdkAppRecord): AppCategory {
  return APP_CATEGORIES[Number(app.category) || DEFAULT_CATEGORY] ?? APP_CATEGORIES[DEFAULT_CATEGORY];
}

/** The category a page of the website names in an address (`/apps.html?cat=<key>`), or null. */
export function categoryByKey(key: string): AppCategory | null {
  const wanted = key.trim().toLowerCase();
  return categories.find((category) => category.key.toLowerCase() === wanted || category.label.toLowerCase() === wanted) ?? null;
}

/** Whether the app takes over the host document, as the 22 apps of the catalog do, or runs in a sandbox. */
export function isVerifiedHost(app: SdkAppRecord): boolean {
  return app.execMode === APP_EXEC_MODE.VERIFIED_HOST || Boolean(app.isSystemCore);
}

/** Where the client's code opens an app. */
export function appHref(app: SdkAppRecord): string {
  return normalizeDynamicAppRoute(app.route || '', app.slug, isVerifiedHost(app));
}

/** The name of an app before its dash: what a card shows. */
export function cleanTitle(title: string | undefined): string {
  const full = String(title ?? '');
  return full.includes('—') ? full.split('—')[0].trim() : full;
}

/** A size as the client's storefront says it. */
export function sizeLabel(app: SdkAppRecord): string {
  return app.compressedLen ? `${Math.max(1, Math.round(app.compressedLen / 1024))} KB on-chain` : 'On-chain UI';
}

/** What an update brings: new UI, a new program, a new instance of it on the chain. */
export function updateScope(update: AvailableUpdate): string {
  return (
    [update.hasNewUi ? 'UI' : '', update.hasNewWasm ? 'WASM' : '', update.hasNewHfsInstance ? 'HFS' : ''].filter(Boolean).join('+') || 'Release'
  );
}

/** Whether the SDK holds the document ("the Spec") of an app: 16 of the 22 apps of the catalog have one. */
export function hasSpec(slug: string): boolean {
  return Boolean(USECASE_DESCRIPTIONS[slug]);
}

/** Open the document of an app in the SDK's own window; `'apps'` is the document of the store itself. */
export function openSpec(slug: string): void {
  openSlxUseCaseDescription(slug, 'codification', { currentPageAppId: 'apps' });
}

/** An app as a card shows it: what the list says of it, what is installed, and the update that waits. */
export interface AppView {
  app: SdkAppRecord;
  installed: InstalledAppRecord | null;
  pending: AvailableUpdate | null;
  /** Whether the bundle the app would run is in the cache of the device. */
  cached: boolean;
}

export function viewOf(app: SdkAppRecord): AppView {
  const installed = SlxPersonalAppContainer.getInstalled(app.slug);
  return {
    app,
    installed,
    pending: installed?.availableUpdate ?? null,
    cached: SlxUiBundleCache.isCachedSync(installed?.uiHash || app.uiHash || ''),
  };
}

/** The icon of an app, as the client's storefront draws it. */
export function iconOf(app: SdkAppRecord): HTMLElement {
  const icon = document.createElement('div');
  icon.className = 'app-icon';
  icon.setAttribute('aria-hidden', 'true');
  icon.style.background = ICON_GRADIENTS[app.slug] ?? DEFAULT_GRADIENT;
  icon.textContent = app.icon || '🧩';
  return icon;
}

/** The mark of an app: a check for one the chain has pinned by its code hash, a tag for a sandboxed one. */
export function markOf(app: SdkAppRecord): HTMLElement {
  if (app.execMode === APP_EXEC_MODE.SANDBOX_IFRAME && !app.isSystemCore) {
    const tag = document.createElement('span');
    tag.className = 'app-tag';
    tag.textContent = 'Sandbox';
    return tag;
  }
  const mark = document.createElement('span');
  mark.className = 'app-verified';
  mark.title = 'Code-Hash Pinned Halt-Free Subroutine';
  mark.textContent = '✓';
  return mark;
}
