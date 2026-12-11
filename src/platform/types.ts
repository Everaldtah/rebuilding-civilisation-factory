// The desktop (Electron) bridge: what desktop/src/preload.ts exposes as `window.rcDesktop`. Types only, shared by the
// game (src/platform/desktop.ts) and the Electron shell (desktop/src). In the browser build `window.rcDesktop` is absent.

/**
 * Zenith.net launcher arguments, parsed by the main process:
 *   --zenith-user=Name#1234  --zenith-party=<party uuid>:<launch seq>  --zenith-role=host|member  --zenith-launcher=1
 * Anything malformed is dropped (null), never passed through raw.
 */
export interface ZenithLaunch {
  /** started by the Zenith.net launcher */
  launcher: boolean;
  /** the signed-in player: tag = "Name#1234" */
  user: { tag: string; name: string; discriminator: string } | null;
  /** the party everyone was launched into; seq bumps on every party launch */
  party: { id: string; seq: number } | null;
  role: 'host' | 'member' | null;
  /**
   * The Zenith.net account token (a short-lived JWT the launcher mints: docs/ZENITH_VERSUS.md "Auth"), from the
   * ZENITH_TOKEN environment variable or --zenith-token. Kept in memory only: never logged or written to disk; the game
   * sends it as the Bearer to the Zenith.net API (Versus, the store). Absent until the launcher passes one.
   */
  token?: string;
}

export type StorageResult = { ok: true } | { ok: false; error: string };

/** A file in the desktop save store (userData). */
export interface DesktopSaveFile {
  /** the localStorage key it backs, e.g. rc-factory:slot:2 */
  key: string;
  /** path relative to the store root, e.g. saves/slot-2.json */
  file: string;
  kind: 'autosave' | 'slot' | 'slotmeta' | 'settings' | 'other';
  bytes: number;
  /** epoch ms */
  modified: number;
}

export interface DesktopApi {
  readonly platform: 'electron';
  /** app version (= package.json version of the game) */
  readonly version: string;
  /** Electron / Chromium versions, for bug reports */
  readonly versions: { electron: string; chrome: string };
  /** launch arguments from the Zenith.net launcher (all null when started normally) */
  readonly zenith: ZenithLaunch;

  /**
   * File-backed key/value store in the user's app-data folder; src/platform/desktop.ts routes the game's
   * `rc-factory:*` localStorage keys through it. Synchronous on purpose: a save must be on disk before the window
   * closes (the game autosaves in `beforeunload`).
   */
  readonly storage: {
    /** everything stored, plus whether the one-time import of old localStorage saves has run */
    snapshot(): { entries: Record<string, string>; imported: boolean };
    set(key: string, value: string): StorageResult;
    remove(key: string): StorageResult;
    /** records that the one-time localStorage import ran (and which keys it copied) */
    markImported(keys: string[]): void;
  };

  readonly saves: {
    /** the save files on disk */
    list(): Promise<DesktopSaveFile[]>;
    /** opens the saves folder in Explorer */
    openFolder(): Promise<void>;
  };

  readonly display: {
    isFullscreen(): Promise<boolean>;
    setFullscreen(on: boolean): Promise<boolean>;
    /** same as F11 / Alt+Enter; resolves with the new state */
    toggleFullscreen(): Promise<boolean>;
    /** called after every change (F11, Alt+Enter, the API); returns an unsubscribe function */
    onFullscreenChange(cb: (on: boolean) => void): () => void;
  };

  /** A second launch while running (for example a new party launch from Zenith.net) delivers its arguments here. */
  onZenithLaunch(cb: (z: ZenithLaunch) => void): () => void;

  /** Closes the game (the game's own autosave on unload still runs). */
  quit(): void;
}
