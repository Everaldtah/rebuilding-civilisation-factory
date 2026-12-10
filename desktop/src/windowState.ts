// Remembers the window between runs: windowed bounds, maximized, fullscreen. First run: fullscreen.
import { screen, type BrowserWindow, type Rectangle } from 'electron';
import fs from 'node:fs';

export interface WindowState {
  /** windowed (normal) bounds; x/y undefined = centred */
  x?: number;
  y?: number;
  width: number;
  height: number;
  maximized: boolean;
  fullscreen: boolean;
}

export const MIN_W = 1024;
export const MIN_H = 640;
const DEFAULTS: WindowState = { width: 1600, height: 900, maximized: false, fullscreen: true };

function visible(r: Rectangle): boolean {
  // at least a 160 x 120 corner of the title-bar area must be on some display
  return screen.getAllDisplays().some(({ workArea: a }) => {
    const w = Math.min(r.x + r.width, a.x + a.width) - Math.max(r.x, a.x);
    const h = Math.min(r.y + 120, a.y + a.height) - Math.max(r.y, a.y);
    return w >= 160 && h >= 60;
  });
}

export function loadWindowState(file: string): WindowState {
  let s: WindowState = { ...DEFAULTS };
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<WindowState>;
    s = {
      width: Number.isFinite(raw.width) ? Math.max(MIN_W, Math.round(raw.width!)) : DEFAULTS.width,
      height: Number.isFinite(raw.height) ? Math.max(MIN_H, Math.round(raw.height!)) : DEFAULTS.height,
      maximized: raw.maximized === true,
      fullscreen: raw.fullscreen === true,
    };
    if (Number.isFinite(raw.x) && Number.isFinite(raw.y)) {
      const r = { x: Math.round(raw.x!), y: Math.round(raw.y!), width: s.width, height: s.height };
      if (visible(r)) Object.assign(s, { x: r.x, y: r.y });
    }
  } catch {
    // first run or unreadable: defaults
  }
  // never larger than the display it opens on
  const wa = screen.getPrimaryDisplay().workAreaSize;
  if (s.x === undefined) {
    s.width = Math.min(s.width, wa.width);
    s.height = Math.min(s.height, wa.height);
  }
  return s;
}

export function captureWindowState(win: BrowserWindow): WindowState {
  const b = win.getNormalBounds();
  return { x: b.x, y: b.y, width: b.width, height: b.height, maximized: win.isMaximized(), fullscreen: win.isFullScreen() };
}

export function saveWindowState(file: string, s: WindowState): void {
  try {
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(s, null, 2));
    fs.renameSync(`${file}.tmp`, file);
  } catch {
    // not worth failing anything over
  }
}
