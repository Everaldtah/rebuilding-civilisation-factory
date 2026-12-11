// Rebuilding Civilisation: Factory Edition - Windows desktop shell (Electron main process).
//
// Loads the Vite build (packaged as ./game inside app.asar) from the private app://rc/ origin with a strict CSP; the
// page gets no Node access (contextIsolation + sandbox), only the small bridge in preload.ts. Saves are files in
// %APPDATA%\RebuildingCivilisation (store.ts). One instance at a time; a second launch (e.g. a Zenith.net party launch)
// hands its arguments to the running game. No auto-update: the Zenith.net launcher or the website installer updates.
import { app, BrowserWindow, dialog, ipcMain, Menu, protocol, session, shell, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import type { ZenithLaunch } from '../../src/platform/types';
import { runSmoke, smokeConfig, SMOKE_SEED_HTML, SMOKE_SEED_PATH } from './smoke';
import { FileStore } from './store';
import { captureWindowState, loadWindowState, MIN_H, MIN_W, saveWindowState } from './windowState';
import { hasZenith, nextZenith, parseZenith, redactZenith } from './zenith';
import { allowRequest, connectSrc } from './online';

const APP_ID = 'com.everaldtah.rebuildingcivilisation';
const PRODUCT = 'Rebuilding Civilisation';
const SCHEME = 'app';
const ORIGIN = `${SCHEME}://rc`;
const GAME_ROOT = path.join(__dirname, 'game');
const SMOKE = smokeConfig();

/**
 * Everything the page may load comes from app://rc/. Inline styles are needed (index.html <style>, UI style
 * attributes); data:/blob: images are the game's own generated icons. Remote hosts come only from ./online.ts (empty
 * today): the deployed Zenith.net API origin goes there, which widens connect-src and the request filter together.
 */
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  connectSrc(),
  "media-src 'self' data: blob:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-src 'none'",
  "frame-ancestors 'none'",
].join('; ');

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf',
  '.otf': 'font/otf', '.wasm': 'application/wasm', '.ogg': 'audio/ogg', '.opus': 'audio/ogg', '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.glb': 'model/gltf-binary',
};

// ------------------------------------------------------------------------------------------------ before ready
// Own profile folder (no spaces, stable across renames); the smoke test uses a scratch folder instead, so it never
// touches the player's saves or collides with a running copy's single-instance lock.
app.setName(PRODUCT);
app.setPath('userData', SMOKE ? SMOKE.userData : path.join(app.getPath('appData'), 'RebuildingCivilisation'));
app.setAppUserModelId(APP_ID);
app.enableSandbox();
app.commandLine.appendSwitch('force_high_performance_gpu');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
protocol.registerSchemesAsPrivileged([
  { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, codeCache: true } },
]);

const LOG = path.join(app.getPath('userData'), 'logs', 'main.log');
function log(...parts: unknown[]): void {
  try {
    fs.mkdirSync(path.dirname(LOG), { recursive: true });
    if (fs.existsSync(LOG) && fs.statSync(LOG).size > 1_000_000) fs.renameSync(LOG, `${LOG}.1`);
    fs.appendFileSync(LOG, `${new Date().toISOString()} ${parts.map((p) => (p instanceof Error ? p.stack : typeof p === 'string' ? p : JSON.stringify(p))).join(' ')}\n`);
  } catch {
    // logging must never break the game
  }
}

let zenith: ZenithLaunch = parseZenith(process.argv, process.env);
let win: BrowserWindow | null = null;
let store: FileStore;

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => {
    // a later launch passes a fresh token as --zenith-token (its env is not forwarded); a token alone keeps the player
    const z = parseZenith(argv);
    if (hasZenith(z)) {
      zenith = nextZenith(zenith, z);
      win?.webContents.send('rc:zenith', zenith);
    }
    if (win && !SMOKE) {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    }
  });
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(start).catch((e) => {
    log('startup failed', e);
    if (!SMOKE) dialog.showErrorBox(PRODUCT, `The game could not start.\n\n${e instanceof Error ? e.message : String(e)}`);
    app.exit(1);
  });
}

// ------------------------------------------------------------------------------------------------ security
function isOurUrl(url: string): boolean {
  return url === ORIGIN || url.startsWith(`${ORIGIN}/`);
}

/** IPC only from our own page in our own window */
function trusted(e: IpcMainEvent | IpcMainInvokeEvent): boolean {
  return !!win && e.sender === win.webContents && !!e.senderFrame && isOurUrl(e.senderFrame.url);
}

function harden(): void {
  const ses = session.defaultSession;
  ses.setSpellCheckerEnabled(false); // would otherwise download dictionaries
  const allowed = new Set(['fullscreen', 'pointerLock', 'clipboard-sanitized-write']);
  ses.setPermissionRequestHandler((_wc, permission, cb, details) => cb(allowed.has(permission) && isOurUrl(details.requestingUrl)));
  ses.setPermissionCheckHandler((_wc, permission, origin) => allowed.has(permission) && isOurUrl(origin));
  ses.setDevicePermissionHandler(() => false);
  // offline except the allowlisted Zenith.net API (./online.ts, empty today): nothing else leaves the machine
  ses.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*', 'ftp://*/*'] }, (d, cb) => cb({ cancel: !allowRequest(d.url) }));
  app.on('web-contents-created', (_e, contents) => {
    contents.on('will-navigate', (ev, url) => {
      if (!isOurUrl(url)) ev.preventDefault();
    });
    contents.on('will-redirect', (ev, url) => {
      if (!isOurUrl(url)) ev.preventDefault();
    });
    contents.on('will-attach-webview', (ev) => ev.preventDefault());
    contents.setWindowOpenHandler(({ url }) => {
      if (/^https:\/\//i.test(url) && !SMOKE) void shell.openExternal(url);
      return { action: 'deny' };
    });
  });
}

async function serve(req: Request): Promise<Response> {
  const u = new URL(req.url);
  if (u.host !== 'rc') return new Response('Not found', { status: 404 });
  if (SMOKE && u.pathname === SMOKE_SEED_PATH) {
    return new Response(SMOKE_SEED_HTML, { headers: { 'content-type': MIME['.html']!, 'content-security-policy': CSP } });
  }
  let rel: string;
  try {
    rel = decodeURIComponent(u.pathname);
  } catch {
    return new Response('Bad request', { status: 400 });
  }
  if (rel === '/' || rel === '') rel = '/index.html';
  const file = path.normalize(path.join(GAME_ROOT, rel));
  if (!file.startsWith(GAME_ROOT + path.sep)) return new Response('Forbidden', { status: 403 });
  try {
    const data = await fs.promises.readFile(file);
    return new Response(data, {
      headers: {
        'content-type': MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
        'content-security-policy': CSP,
        'x-content-type-options': 'nosniff',
        'cache-control': 'no-cache',
      },
    });
  } catch {
    return new Response('Not found', { status: 404 });
  }
}

// ------------------------------------------------------------------------------------------------ IPC
function ipc(): void {
  const deny = { ok: false, error: 'denied' } as const;
  ipcMain.on('rc:init', (e) => {
    e.returnValue = trusted(e)
      ? { version: app.getVersion(), versions: { electron: process.versions.electron, chrome: process.versions.chrome }, zenith }
      : null;
  });
  ipcMain.on('rc:storage:snapshot', (e) => {
    e.returnValue = trusted(e) ? store.snapshot() : { entries: {}, imported: true };
  });
  ipcMain.on('rc:storage:set', (e, key: unknown, value: unknown) => {
    e.returnValue = trusted(e) ? store.set(key, value) : deny;
  });
  ipcMain.on('rc:storage:remove', (e, key: unknown) => {
    e.returnValue = trusted(e) ? store.remove(key) : deny;
  });
  ipcMain.on('rc:storage:markImported', (e, keys: unknown) => {
    if (trusted(e)) store.markImported(keys);
    e.returnValue = null;
  });
  ipcMain.handle('rc:saves:list', (e) => (trusted(e) ? store.list() : []));
  ipcMain.handle('rc:saves:openFolder', async (e) => {
    if (trusted(e) && !SMOKE) await shell.openPath(path.join(store.root, 'saves'));
  });
  ipcMain.handle('rc:display:get', (e) => trusted(e) && !!win?.isFullScreen());
  ipcMain.handle('rc:display:set', (e, on: unknown) => (trusted(e) ? setFullscreen(on === true) : false));
  ipcMain.handle('rc:display:toggle', (e) => (trusted(e) ? setFullscreen(!win?.isFullScreen()) : false));
  ipcMain.on('rc:quit', (e) => {
    if (trusted(e)) app.quit();
  });
}

function setFullscreen(on: boolean): boolean {
  if (!win || SMOKE) return !!win?.isFullScreen(); // a hidden smoke window must never go fullscreen (that would show it)
  win.setFullScreen(on);
  return on;
}

// ------------------------------------------------------------------------------------------------ window
async function start(): Promise<void> {
  Menu.setApplicationMenu(null);
  store = new FileStore(app.getPath('userData'));
  harden();
  protocol.handle(SCHEME, serve);
  ipc();
  log(`start ${app.getVersion()} electron ${process.versions.electron}${SMOKE ? ' (smoke)' : ''}`, redactZenith(zenith));

  const stateFile = path.join(app.getPath('userData'), 'window-state.json');
  const state = SMOKE ? { width: 1600, height: 900, maximized: false, fullscreen: false } : loadWindowState(stateFile);
  const devTools = !app.isPackaged || process.argv.includes('--rc-devtools');
  win = new BrowserWindow({
    ...(state.x !== undefined ? { x: state.x, y: state.y } : {}),
    width: state.width,
    height: state.height,
    minWidth: MIN_W,
    minHeight: MIN_H,
    show: false,
    skipTaskbar: !!SMOKE,
    fullscreen: !SMOKE && state.fullscreen,
    title: PRODUCT,
    backgroundColor: '#14171C',
    icon: path.join(__dirname, 'icon.ico'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      nodeIntegrationInSubFrames: false,
      webviewTag: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      experimentalFeatures: false,
      navigateOnDragDrop: false,
      spellcheck: false,
      safeDialogs: true,
      devTools,
      // the smoke window is never shown: Chromium draws no frames for a hidden window, so it renders offscreen
      // (no surface on screen at all) with frames and timers unthrottled
      backgroundThrottling: !SMOKE,
      ...(SMOKE ? { offscreen: true } : {}),
    },
  });
  win.on('page-title-updated', (e) => e.preventDefault());
  win.on('enter-full-screen', () => win?.webContents.send('rc:display:changed', true));
  win.on('leave-full-screen', () => win?.webContents.send('rc:display:changed', false));
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    const f11 = input.key === 'F11' && !input.alt && !input.control && !input.meta;
    const altEnter = input.key === 'Enter' && input.alt && !input.control && !input.meta;
    if (!f11 && !altEnter) return;
    e.preventDefault();
    if (!input.isAutoRepeat && win) setFullscreen(!win.isFullScreen());
  });
  win.webContents.on('render-process-gone', (_e, d) => {
    log('renderer gone', d);
    if (SMOKE || d.reason === 'clean-exit' || !win) return;
    const choice = dialog.showMessageBoxSync(win, {
      type: 'error', title: PRODUCT, buttons: ['Restart', 'Quit'], defaultId: 0, cancelId: 1,
      message: 'The game stopped unexpectedly.', detail: `Your last autosave is kept. (${d.reason})`,
    });
    if (choice === 0) win.webContents.reload();
    else app.quit();
  });
  win.on('closed', () => {
    win = null;
  });

  if (SMOKE) {
    runSmoke({ cfg: SMOKE, win, store, origin: ORIGIN, zenith, version: app.getVersion() });
    return;
  }

  // remember the window (debounced while moving, and once more on close)
  let t: NodeJS.Timeout | undefined;
  const remember = () => {
    clearTimeout(t);
    t = setTimeout(() => win && !win.isDestroyed() && saveWindowState(stateFile, captureWindowState(win)), 500);
  };
  for (const ev of ['resize', 'move', 'maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen'] as const) win.on(ev as 'resize', remember);
  win.on('close', () => {
    clearTimeout(t);
    if (win) saveWindowState(stateFile, captureWindowState(win));
  });
  win.once('ready-to-show', () => {
    if (!win) return;
    if (state.maximized && !state.fullscreen) win.maximize();
    win.show();
  });
  await win.loadURL(`${ORIGIN}/index.html`);
}
