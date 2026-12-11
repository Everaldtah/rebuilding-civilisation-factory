// Headless smoke test of the packaged app. Active ONLY when the process is started with
//   RC_DESKTOP_SMOKE=1  RC_DESKTOP_SMOKE_OUT=<result.json>  [RC_DESKTOP_SMOKE_DIR=<scratch userData>]
// (desktop/scripts/smoke.mjs does that). In smoke mode the window is created hidden and never shown, it is kept off
// the taskbar, fullscreen requests are ignored, the profile (saves, window state, single-instance lock) lives in the
// scratch folder instead of the player's, and the app exits by itself after writing the result. No input is synthesised:
// the game is driven through its own debug API (window.rc / window.rcUi) and the preload bridge.
import { app, type BrowserWindow } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ZenithLaunch } from '../../src/platform/types';
import type { FileStore } from './store';
import { redactZenith } from './zenith';

export interface SmokeConfig {
  out: string;
  userData: string;
  timeoutMs: number;
}

export function smokeConfig(): SmokeConfig | null {
  if (process.env.RC_DESKTOP_SMOKE !== '1' || !process.env.RC_DESKTOP_SMOKE_OUT) return null;
  return {
    out: path.resolve(process.env.RC_DESKTOP_SMOKE_OUT),
    userData: path.resolve(process.env.RC_DESKTOP_SMOKE_DIR || path.join(os.tmpdir(), `rc-desktop-smoke-${process.pid}`)),
    timeoutMs: Math.max(30_000, Number(process.env.RC_DESKTOP_SMOKE_TIMEOUT_MS) || 180_000),
  };
}

interface Step {
  name: string;
  ok: boolean;
  ms: number;
  detail?: unknown;
  error?: string;
}

export interface SmokeContext {
  cfg: SmokeConfig;
  win: BrowserWindow;
  store: FileStore;
  origin: string;
  zenith: ZenithLaunch;
  version: string;
}

/** a page that only exists in smoke mode: same origin as the game, no game script (used to seed localStorage) */
export const SMOKE_SEED_PATH = '/__smoke_seed.html';
export const SMOKE_SEED_HTML = '<!doctype html><meta charset="utf-8"><title>smoke seed</title>';

const LEGACY: Record<string, string> = {
  'rc-factory:smoke:legacy': 'legacy-ok',
  'rc-factory:slot:4': '{"smoke":4}',
  'rc-factory:slotmeta:4': JSON.stringify({ slot: 4, name: 'Smoke import', at: 0, arc: 1, chapter: '', difficulty: 'normal', played: 0, bytes: 12 }),
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function runSmoke(ctx: SmokeContext): void {
  const { cfg, win, store, origin } = ctx;
  const started = Date.now();
  const steps: Step[] = [];
  const consoleLog: { level: string; message: string; source?: string }[] = [];
  let finished = false;
  let autosaveBeforeQuit: { mtimeMs: number; size: number } | undefined;
  let shown = false;
  win.on('show', () => {
    shown = true;
  });

  const wc = win.webContents;
  wc.setFrameRate(30); // offscreen rendering (see main.ts): enough to see the game loop run, light on the CPU
  let paints = 0;
  wc.on('paint', () => {
    paints++;
  });
  wc.on('console-message', (...args: unknown[]) => {
    // Electron 35+: (event{level,message,sourceId}); older: (event, level, message, line, sourceId)
    const e = args[0] as { level?: string | number; message?: string; sourceId?: string };
    const level = String(e.level ?? args[1] ?? '');
    const message = String(e.message ?? args[2] ?? '');
    if (consoleLog.length < 200) consoleLog.push({ level, message: message.slice(0, 500), source: String(e.sourceId ?? args[4] ?? '') });
  });
  wc.on('render-process-gone', (_e, d) => finish(false, `renderer gone: ${d.reason}`));

  const finish = (ok: boolean, error?: string) => {
    if (finished) return;
    finished = true;
    const csp = consoleLog.filter((c) => /Content Security Policy/i.test(c.message));
    const errors = consoleLog.filter((c) => c.level === 'error' || c.level === '3');
    const result = {
      ok: ok && csp.length === 0 && !shown,
      error: error ?? (csp.length ? 'CSP violations' : shown ? 'window was shown' : undefined),
      version: ctx.version,
      exe: process.execPath,
      packaged: app.isPackaged,
      electron: process.versions.electron,
      chrome: process.versions.chrome,
      userData: cfg.userData,
      zenith: redactZenith(ctx.zenith),
      windowShown: shown,
      rendering: 'offscreen (window never shown)',
      durationMs: Date.now() - started,
      steps,
      cspViolations: csp,
      consoleErrors: errors,
      console: consoleLog.slice(0, 60),
      files: store.list(),
    };
    try {
      fs.mkdirSync(path.dirname(cfg.out), { recursive: true });
      fs.writeFileSync(cfg.out, JSON.stringify(result, null, 2));
    } catch (e) {
      console.error('[smoke] could not write the result:', e);
    }
    app.exit(result.ok ? 0 : 1);
  };

  const watchdog = setTimeout(() => finish(false, `timed out after ${cfg.timeoutMs} ms`), cfg.timeoutMs);
  watchdog.unref();

  const js = <T>(code: string): Promise<T> => wc.executeJavaScript(code, true) as Promise<T>;
  const waitFor = async (code: string, ms: number): Promise<void> => {
    const end = Date.now() + ms;
    for (;;) {
      if (await js<boolean>(code).catch(() => false)) return;
      if (Date.now() > end) throw new Error(`waited ${ms} ms for: ${code}`);
      await sleep(250);
    }
  };
  const step = async (name: string, fn: () => Promise<unknown>) => {
    const t = Date.now();
    try {
      const detail = await fn();
      steps.push({ name, ok: true, ms: Date.now() - t, detail });
    } catch (e) {
      steps.push({ name, ok: false, ms: Date.now() - t, error: e instanceof Error ? e.message : String(e) });
      throw e;
    }
  };
  const fileInfo = (key: string) => {
    const st = fs.statSync(store.pathOf(key));
    return { mtimeMs: st.mtimeMs, size: st.size };
  };
  const expect = (cond: unknown, msg: string) => {
    if (!cond) throw new Error(msg);
  };

  // Quit path: the window closes, the game autosaves in beforeunload (sync IPC to the file store), then will-quit.
  app.once('will-quit', (e) => {
    e.preventDefault();
    const t = Date.now();
    try {
      const after = fileInfo('rc-factory:save:v1');
      const ok = !!autosaveBeforeQuit && after.mtimeMs > autosaveBeforeQuit.mtimeMs && JSON.parse(fs.readFileSync(store.pathOf('rc-factory:save:v1'), 'utf8')) !== null;
      steps.push({ name: 'autosave-on-quit', ok, ms: Date.now() - t, detail: { before: autosaveBeforeQuit, after } });
      finish(steps.every((s) => s.ok), ok ? undefined : 'autosave on quit not written');
    } catch (err) {
      steps.push({ name: 'autosave-on-quit', ok: false, ms: Date.now() - t, error: String(err) });
      finish(false, 'autosave on quit failed');
    }
  });

  (async () => {
    // 1. an older build's localStorage saves (written on a same-origin page without the game) ...
    await step('seed-localstorage', async () => {
      await win.loadURL(origin + SMOKE_SEED_PATH);
      return js(`(() => { const d = ${JSON.stringify(LEGACY)}; for (const k in d) localStorage.setItem(k, d[k]); return Object.keys(d).length; })()`);
    });
    // 2. the game
    await step('load', async () => {
      await win.loadURL(`${origin}/index.html`);
      return { url: wc.getURL() };
    });
    await step('ready', async () => {
      await waitFor('window.rcReady === true && !!window.rc && !!window.rcUi', 90_000);
      const raf = await js<number>('new Promise((res) => { let n = 0; const f = () => { n++; requestAnimationFrame(f); }; requestAnimationFrame(f); setTimeout(() => res(n), 1000); })');
      const page = await js<object>('({ visibility: document.visibilityState, hidden: document.hidden, fps: window.rc.stats()?.fps ?? null, tick: window.rc.world.state.tick })');
      return { ...page, rafPerSecond: raf, painting: wc.isPainting(), frameRate: wc.getFrameRate(), paints };
    });
    await step('title-screen', async () => {
      const r = await js<{ visible: boolean; dom: boolean; text: string }>(`(() => {
        const el = document.querySelector('.title-screen');
        return { visible: window.rcUi.title.visible === true, dom: !!el && getComputedStyle(el).display !== 'none',
                 text: el ? el.innerText.replace(/\\s+/g, ' ').trim().slice(0, 160) : '' };
      })()`);
      expect(r.visible && r.dom, 'title screen not mounted');
      expect(/Civilisation/.test(r.text), 'title screen has no wordmark');
      return r;
    });
    await step('desktop-bridge', async () => {
      const r = await js<{ has: boolean; version: string; zenith: ZenithLaunch; node: boolean }>(
        '({ has: !!window.rcDesktop, version: window.rcDesktop?.version, zenith: window.rcDesktop?.zenith, node: typeof require !== "undefined" || typeof process !== "undefined" })');
      expect(r.has && r.version === ctx.version, 'preload bridge missing or wrong version');
      expect(!r.node, 'Node globals leaked into the page');
      return { ...r, zenith: r.zenith ? redactZenith(r.zenith) : r.zenith }; // the report never holds a token
    });
    // ... were imported into files once, and are served from them
    await step('localstorage-import', async () => {
      const page = await js<Record<string, string | null>>(`(() => { const o = {}; for (const k of ${JSON.stringify(Object.keys(LEGACY))}) o[k] = localStorage.getItem(k); return o; })()`);
      for (const [k, v] of Object.entries(LEGACY)) {
        expect(page[k] === v, `${k} not served after import`);
        expect(fs.readFileSync(store.pathOf(k), 'utf8') === v, `${k} not imported into ${store.pathOf(k)}`);
      }
      const manifest = JSON.parse(fs.readFileSync(path.join(store.root, 'store.json'), 'utf8')) as { localStorageImport?: { keys: string[] } };
      expect(manifest.localStorageImport?.keys.length === Object.keys(LEGACY).length, 'import not recorded');
      return { imported: manifest.localStorageImport?.keys };
    });
    await step('new-game', () => js(`(() => {
      window.__rcSmoke = { frames: 0, ticks: 0 };
      window.rc.on('frame', () => window.__rcSmoke.frames++);
      window.rc.on('tick', () => window.__rcSmoke.ticks++);
      window.rc.newGame(4242);
      window.rcUi.title.hide();
      window.rc.paused = false;
      return { tick: window.rc.world.state.tick, titleVisible: window.rcUi.title.visible, paused: window.rc.paused };
    })()`));
    // a new game opens with its story intro, which pauses the world: skip it the way Esc does (StoryDirector.skip)
    await step('skip-intro', () => js(`new Promise((resolve) => {
      const story = window.rcUi.story;
      let skipped = 0, calm = 0;
      const end = performance.now() + 20000;
      const poll = () => {
        if (story.active()) { story.skip(); skipped++; calm = 0; } else calm++;
        if ((calm >= 6 && !window.rc.paused) || performance.now() > end) return resolve({ skipped, paused: window.rc.paused, storyActive: story.active() });
        setTimeout(poll, 200);
      };
      poll();
    })`).then((r) => {
      const v = r as { paused: boolean; storyActive: boolean };
      expect(!v.paused && !v.storyActive, 'world still paused after skipping the intro');
      return r;
    }));
    await step('sim-stepping', async () => {
      const a = await js<{ tick: number; frames: number; ticks: number }>('({ tick: window.rc.world.state.tick, ...window.__rcSmoke })');
      await sleep(4000);
      const b = await js<{ tick: number; frames: number; ticks: number; fps: number | null }>('({ tick: window.rc.world.state.tick, ...window.__rcSmoke, fps: window.rc.stats()?.fps ?? null })');
      const r = { ticks: b.tick - a.tick, frames: b.frames - a.frames, fps: b.fps, tick: b.tick };
      expect(r.ticks >= 5, `sim advanced only ${r.ticks} ticks in 4 s`);
      expect(r.frames >= 10, `only ${r.frames} frames rendered in 4 s`);
      return r;
    });
    await step('save-to-file', async () => {
      const r = await js<{ ok: boolean; value?: number; error?: string; ms: number }>(
        '(() => { const t = performance.now(); const r = window.rc.save(); return { ...r, ms: Math.round((performance.now() - t) * 10) / 10 }; })()');
      expect(r.ok, `rc.save() failed: ${r.error}`);
      const text = fs.readFileSync(store.pathOf('rc-factory:save:v1'), 'utf8');
      expect(text.length === r.value, 'autosave file size differs from what the game wrote');
      JSON.parse(text);
      autosaveBeforeQuit = fileInfo('rc-factory:save:v1');
      return { bytes: r.value, ms: r.ms, file: store.pathOf('rc-factory:save:v1') };
    });
    await step('storage-roundtrip', async () => {
      const r = await js<{ get: string | null; after: string | null; session: string | null }>(`(() => {
        localStorage.setItem('rc-factory:smoke:probe', 'probe-42');
        const get = localStorage.getItem('rc-factory:smoke:probe');
        sessionStorage.setItem('rc-factory:smoke:session', 's');
        return { get, after: null, session: sessionStorage.getItem('rc-factory:smoke:session') };
      })()`);
      expect(r.get === 'probe-42', 'probe not read back');
      expect(fs.readFileSync(store.pathOf('rc-factory:smoke:probe'), 'utf8') === 'probe-42', 'probe not on disk');
      expect(!fs.existsSync(store.pathOf('rc-factory:smoke:session')), 'sessionStorage leaked into files');
      const after = await js<string | null>(`(() => { localStorage.removeItem('rc-factory:smoke:probe'); return localStorage.getItem('rc-factory:smoke:probe'); })()`);
      expect(after === null && !fs.existsSync(store.pathOf('rc-factory:smoke:probe')), 'probe not deleted');
      const list = await js<{ key: string }[]>('window.rcDesktop.saves.list()');
      return { listed: list.map((f) => f.key) };
    });
    await step('display-api', async () => {
      const full = await js<boolean>('window.rcDesktop.display.isFullscreen()');
      expect(full === false, 'hidden smoke window reports fullscreen');
      expect(!win.isVisible() && !shown, 'smoke window became visible');
      return { fullscreen: full, visible: win.isVisible() };
    });
    await step('quit-request', async () => {
      // let the sim move on so the unload autosave differs from the one above
      await sleep(1200);
      // fire and forget: the page is torn down while this runs; will-quit (above) finishes the test
      void js('window.rcDesktop.quit(), true').catch(() => undefined);
      return true;
    });
  })().catch((e) => finish(false, e instanceof Error ? e.message : String(e)));
}
