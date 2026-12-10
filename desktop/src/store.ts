// File-backed key/value store for the game's `rc-factory:*` localStorage keys (see src/platform/desktop.ts).
// Layout under the store root (the app's userData folder):
//   saves/autosave.json          rc-factory:save:v1        (previous version kept as autosave.json.bak)
//   saves/slot-N.json            rc-factory:slot:N         (previous version kept as slot-N.json.bak)
//   saves/slot-N.meta.json       rc-factory:slotmeta:N
//   settings/ui.json             rc-factory:ui:v1
//   store/k-<name>.txt           any other rc-factory:<name> key (':' and capitals escaped as ~xx, case-safe on NTFS)
//   store.json                   bookkeeping (the one-time localStorage import)
// Writes are atomic (temp file, fsync, rename). If a save file is missing but its .bak exists (a crash between the two
// renames), the .bak is served.
import fs from 'node:fs';
import path from 'node:path';
import type { DesktopSaveFile, StorageResult } from '../../src/platform/types';

export const PREFIX = 'rc-factory:';
const KEY_RE = /^rc-factory:[A-Za-z0-9:_.-]{1,120}$/;
/** characters; far above any real save, low enough that a runaway value can't fill the disk in one call */
const MAX_VALUE = 200 * 1024 * 1024;
const DIRS = ['saves', 'settings', 'store'] as const;

type Kind = DesktopSaveFile['kind'];
interface Target {
  rel: string;
  kind: Kind;
  /** keep the previous version as <file>.bak */
  keep: boolean;
}

const enc = (s: string) => s.replace(/[^a-z0-9._-]/g, (c) => `~${c.charCodeAt(0).toString(16).padStart(2, '0')}`);
const dec = (s: string) => s.replace(/~([0-9a-f]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));

export function targetFor(key: string): Target {
  let m: RegExpExecArray | null;
  if (key === 'rc-factory:save:v1') return { rel: 'saves/autosave.json', kind: 'autosave', keep: true };
  if ((m = /^rc-factory:slot:(\d{1,3})$/.exec(key))) return { rel: `saves/slot-${m[1]}.json`, kind: 'slot', keep: true };
  if ((m = /^rc-factory:slotmeta:(\d{1,3})$/.exec(key))) return { rel: `saves/slot-${m[1]}.meta.json`, kind: 'slotmeta', keep: false };
  if (key === 'rc-factory:ui:v1') return { rel: 'settings/ui.json', kind: 'settings', keep: false };
  return { rel: `store/k-${enc(key.slice(PREFIX.length))}.txt`, kind: 'other', keep: false };
}

export function keyFor(rel: string): { key: string; kind: Kind } | undefined {
  let m: RegExpExecArray | null;
  if (rel === 'saves/autosave.json') return { key: 'rc-factory:save:v1', kind: 'autosave' };
  if ((m = /^saves\/slot-(\d{1,3})\.json$/.exec(rel))) return { key: `rc-factory:slot:${m[1]}`, kind: 'slot' };
  if ((m = /^saves\/slot-(\d{1,3})\.meta\.json$/.exec(rel))) return { key: `rc-factory:slotmeta:${m[1]}`, kind: 'slotmeta' };
  if (rel === 'settings/ui.json') return { key: 'rc-factory:ui:v1', kind: 'settings' };
  if ((m = /^store\/k-([a-z0-9._~-]+)\.txt$/.exec(rel))) {
    const key = PREFIX + dec(m[1]!);
    return KEY_RE.test(key) ? { key, kind: 'other' } : undefined;
  }
  return undefined;
}

function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** rename with retries: antivirus and indexers briefly lock fresh files on Windows */
function renameRetry(from: string, to: string): void {
  for (let i = 0; ; i++) {
    try {
      fs.renameSync(from, to);
      return;
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (i >= 20 || (code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES')) throw e;
      sleepSync(50);
    }
  }
}

function writeDurable(file: string, text: string): void {
  const fd = fs.openSync(file, 'w');
  try {
    fs.writeSync(fd, text, null, 'utf8');
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

interface Manifest {
  format: 1;
  localStorageImport?: { at: string; keys: string[] };
}

export class FileStore {
  constructor(readonly root: string) {
    for (const d of DIRS) fs.mkdirSync(path.join(root, d), { recursive: true });
    // a temp file left by a crash mid-write is never the newest complete copy we can trust: drop it
    for (const d of DIRS) {
      for (const f of fs.readdirSync(path.join(root, d))) if (f.endsWith('.tmp')) fs.rmSync(path.join(root, d, f), { force: true });
    }
  }

  private manifest(): Manifest {
    try {
      const m = JSON.parse(fs.readFileSync(path.join(this.root, 'store.json'), 'utf8')) as Manifest;
      return m && m.format === 1 ? m : { format: 1 };
    } catch {
      return { format: 1 };
    }
  }

  /** every stored entry; also whether the one-time localStorage import has run */
  snapshot(): { entries: Record<string, string>; imported: boolean } {
    const entries: Record<string, string> = {};
    for (const d of DIRS) {
      const names = fs.readdirSync(path.join(this.root, d));
      const set = new Set(names);
      for (const n of names) {
        let rel = `${d}/${n}`;
        let file = n;
        if (n.endsWith('.bak')) {
          // recovery: serve the backup only when the file itself is gone
          if (set.has(n.slice(0, -4))) continue;
          rel = rel.slice(0, -4);
          file = n.slice(0, -4);
        }
        const k = keyFor(rel);
        if (!k) continue;
        try {
          entries[k.key] = fs.readFileSync(path.join(this.root, d, n), 'utf8');
          if (file !== n) console.warn(`[store] ${rel} was missing, using ${n}`);
        } catch (e) {
          console.warn(`[store] could not read ${rel}:`, e);
        }
      }
    }
    return { entries, imported: this.manifest().localStorageImport !== undefined };
  }

  set(key: unknown, value: unknown): StorageResult {
    if (typeof key !== 'string' || !KEY_RE.test(key)) return { ok: false, error: 'invalid key' };
    if (typeof value !== 'string') return { ok: false, error: 'value must be a string' };
    if (value.length > MAX_VALUE) return { ok: false, error: 'value too large' };
    const t = targetFor(key);
    const abs = path.join(this.root, t.rel);
    const tmp = `${abs}.tmp`;
    try {
      writeDurable(tmp, value);
      if (t.keep && fs.existsSync(abs)) renameRetry(abs, `${abs}.bak`);
      renameRetry(tmp, abs);
      return { ok: true };
    } catch (e) {
      fs.rmSync(tmp, { force: true });
      return { ok: false, error: `could not write ${t.rel}: ${(e as Error).message}` };
    }
  }

  remove(key: unknown): StorageResult {
    if (typeof key !== 'string' || !KEY_RE.test(key)) return { ok: false, error: 'invalid key' };
    const abs = path.join(this.root, targetFor(key).rel);
    try {
      // the .bak goes too, or the recovery rule would bring a deleted slot back
      fs.rmSync(abs, { force: true });
      fs.rmSync(`${abs}.bak`, { force: true });
      return { ok: true };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  }

  markImported(keys: unknown): void {
    const list = Array.isArray(keys) ? keys.filter((k): k is string => typeof k === 'string' && KEY_RE.test(k)) : [];
    const m = this.manifest();
    m.localStorageImport = { at: new Date().toISOString(), keys: list };
    const file = path.join(this.root, 'store.json');
    writeDurable(`${file}.tmp`, JSON.stringify(m, null, 2));
    renameRetry(`${file}.tmp`, file);
  }

  list(): DesktopSaveFile[] {
    const out: DesktopSaveFile[] = [];
    for (const d of DIRS) {
      for (const n of fs.readdirSync(path.join(this.root, d))) {
        const k = keyFor(`${d}/${n}`);
        if (!k) continue;
        try {
          const st = fs.statSync(path.join(this.root, d, n));
          out.push({ key: k.key, file: `${d}/${n}`, kind: k.kind, bytes: st.size, modified: st.mtimeMs });
        } catch {
          // deleted while listing
        }
      }
    }
    return out.sort((a, b) => a.file.localeCompare(b.file));
  }

  /** absolute path of the file that backs a key (tests, smoke) */
  pathOf(key: string): string {
    return path.join(this.root, targetFor(key).rel);
  }
}
