// Desktop (Electron) platform shim. In the browser this module does nothing.
//
// In the desktop app the preload exposes `window.rcDesktop` (src/platform/types.ts). The game keeps its saves, slots
// and preferences under `rc-factory:*` localStorage keys (src/game/save.ts, src/ui/prefs.ts); here those keys are
// redirected to files in the user's app-data folder (saves/autosave.json, saves/slot-N.json, settings/ui.json, ...),
// so the game code needs no changes and saves survive a Chromium profile reset, can be backed up, and have no quota.
// On the first desktop run, any `rc-factory:*` keys already in this profile's localStorage are copied into files once.
//
// main.ts imports this module first, so the redirect is in place before anything reads a save.
import type { DesktopApi } from './types';

export type { DesktopApi, DesktopSaveFile, ZenithLaunch } from './types';

export const STORAGE_PREFIX = 'rc-factory:';

/** The desktop bridge, or undefined in the browser. */
export function desktop(): DesktopApi | undefined {
  return (globalThis as { rcDesktop?: DesktopApi }).rcDesktop;
}

export function isDesktop(): boolean {
  return desktop() !== undefined;
}

export interface DesktopStorageInfo {
  /** keys served from files */
  keys: number;
  /** keys copied from localStorage by the one-time import (this run only) */
  imported: string[];
}

/**
 * Routes `rc-factory:*` keys of `ls` (window.localStorage) to the desktop file store by patching `proto`
 * (Storage.prototype). Other keys and sessionStorage are untouched. Exported for tests (fake storage + api).
 */
export function installDesktopStorage(api: DesktopApi, ls: Storage, proto: Storage): DesktopStorageInfo {
  const native = { getItem: proto.getItem, setItem: proto.setItem, removeItem: proto.removeItem, clear: proto.clear };
  const snap = api.storage.snapshot();
  const mem = new Map<string, string>(Object.entries(snap.entries));
  const imported: string[] = [];

  if (!snap.imported) {
    // one-time import: keys this profile's localStorage already holds (an older build, a dev run) become files
    const found: string[] = [];
    for (let i = 0; i < ls.length; i++) {
      const k = ls.key(i);
      if (k !== null && k.startsWith(STORAGE_PREFIX) && !mem.has(k)) found.push(k);
    }
    for (const k of found) {
      const v = native.getItem.call(ls, k);
      if (v === null) continue;
      const r = api.storage.set(k, v);
      if (r.ok) {
        mem.set(k, v);
        imported.push(k);
      } else console.warn(`[desktop] could not import ${k}: ${r.error}`);
    }
    api.storage.markImported(imported);
  }

  const ours = (s: Storage, key: unknown): boolean => s === ls && String(key).startsWith(STORAGE_PREFIX);

  proto.getItem = function getItem(this: Storage, key: string): string | null {
    if (ours(this, key)) return mem.get(String(key)) ?? null;
    return native.getItem.call(this, key);
  };
  proto.setItem = function setItem(this: Storage, key: string, value: string): void {
    if (!ours(this, key)) return native.setItem.call(this, key, value);
    const k = String(key);
    const v = String(value);
    const r = api.storage.set(k, v);
    // same failure shape as a full localStorage, which the game's save code already catches and reports
    if (!r.ok) throw new DOMException(r.error, 'QuotaExceededError');
    mem.set(k, v);
  };
  proto.removeItem = function removeItem(this: Storage, key: string): void {
    if (!ours(this, key)) return native.removeItem.call(this, key);
    const k = String(key);
    const r = api.storage.remove(k);
    if (!r.ok) console.warn(`[desktop] could not delete ${k}: ${r.error}`);
    mem.delete(k);
  };
  proto.clear = function clear(this: Storage): void {
    if (this === ls) {
      for (const k of [...mem.keys()]) api.storage.remove(k);
      mem.clear();
    }
    native.clear.call(this);
  };
  return { keys: mem.size, imported };
}

function boot(): void {
  const api = desktop();
  if (!api || typeof window === 'undefined') return;
  let ls: Storage;
  try {
    ls = window.localStorage;
  } catch (e) {
    console.warn('[desktop] localStorage unavailable, saves stay in memory:', e);
    return;
  }
  const info = installDesktopStorage(api, ls, Storage.prototype);
  if (info.imported.length) console.info(`[desktop] imported ${info.imported.length} save entries from localStorage into files`);
}

boot();
