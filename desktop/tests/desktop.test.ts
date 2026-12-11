// Unit tests for the desktop save store, the localStorage shim and the Zenith argument parser (plain Node, no Electron).
//   npm run desktop:test
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { installDesktopStorage } from '../../src/platform/desktop';
import type { DesktopApi } from '../../src/platform/types';
import { FileStore, keyFor, targetFor } from '../src/store';
import { nextZenith, parseZenith, redactZenith } from '../src/zenith';

const dirs: string[] = [];
const tmp = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'rc-store-'));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

describe('FileStore', () => {
  it('maps keys to files and back', () => {
    for (const k of ['rc-factory:save:v1', 'rc-factory:slot:3', 'rc-factory:slotmeta:3', 'rc-factory:ui:v1', 'rc-factory:Guide:Seen.v2', 'rc-factory:con']) {
      const t = targetFor(k);
      expect(keyFor(t.rel)?.key).toBe(k);
    }
    expect(targetFor('rc-factory:save:v1').rel).toBe('saves/autosave.json');
    expect(targetFor('rc-factory:slot:2').rel).toBe('saves/slot-2.json');
    // case-safe on NTFS: different keys never share a file
    expect(targetFor('rc-factory:Abc').rel).not.toBe(targetFor('rc-factory:abc').rel);
  });

  it('writes atomically, keeps a backup of saves and recovers from it', () => {
    const root = tmp();
    const s = new FileStore(root);
    expect(s.set('rc-factory:slot:1', 'one')).toEqual({ ok: true });
    expect(s.set('rc-factory:slot:1', 'two')).toEqual({ ok: true });
    expect(fs.readFileSync(path.join(root, 'saves/slot-1.json'), 'utf8')).toBe('two');
    expect(fs.readFileSync(path.join(root, 'saves/slot-1.json.bak'), 'utf8')).toBe('one');
    // crash between the two renames: the file is gone, the backup is served
    fs.rmSync(path.join(root, 'saves/slot-1.json'));
    expect(new FileStore(root).snapshot().entries['rc-factory:slot:1']).toBe('one');
    // deleting removes the backup too (no resurrection)
    expect(s.remove('rc-factory:slot:1')).toEqual({ ok: true });
    expect(new FileStore(root).snapshot().entries['rc-factory:slot:1']).toBeUndefined();
  });

  it('rejects bad keys and values, drops stale temp files', () => {
    const root = tmp();
    fs.mkdirSync(path.join(root, 'saves'), { recursive: true });
    fs.writeFileSync(path.join(root, 'saves/autosave.json.tmp'), 'half');
    const s = new FileStore(root);
    expect(fs.existsSync(path.join(root, 'saves/autosave.json.tmp'))).toBe(false);
    expect(s.set('other:key', 'x').ok).toBe(false);
    expect(s.set('rc-factory:../../evil', 'x').ok).toBe(false);
    expect(s.set('rc-factory:slot:1', 42).ok).toBe(false);
    expect(s.snapshot()).toEqual({ entries: {}, imported: false });
    s.markImported(['rc-factory:slot:1', 'bogus']);
    expect(s.snapshot().imported).toBe(true);
  });
});

class FakeStorage {
  m = new Map<string, string>();
  get length() {
    return this.m.size;
  }
  key(i: number) {
    return [...this.m.keys()][i] ?? null;
  }
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, String(v));
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
  clear() {
    this.m.clear();
  }
}

function fakeApi(store: FileStore): DesktopApi {
  return {
    platform: 'electron', version: '0.0.0', versions: { electron: '', chrome: '' }, zenith: parseZenith([]),
    storage: { snapshot: () => store.snapshot(), set: (k, v) => store.set(k, v), remove: (k) => store.remove(k), markImported: (k) => store.markImported(k) },
    saves: { list: async () => store.list(), openFolder: async () => undefined },
    display: { isFullscreen: async () => false, setFullscreen: async () => false, toggleFullscreen: async () => false, onFullscreenChange: () => () => undefined },
    onZenithLaunch: () => () => undefined,
    quit: () => undefined,
  };
}

describe('localStorage shim', () => {
  it('imports old entries once, then routes rc-factory keys to files only', () => {
    const root = tmp();
    const store = new FileStore(root);
    // fresh class per test: the shim patches the prototype
    class S extends FakeStorage {}
    const ls = new S();
    const other = new S(); // stands in for sessionStorage
    ls.setItem('rc-factory:save:v1', '{"old":1}');
    ls.setItem('someone-else', 'x');
    const info = installDesktopStorage(fakeApi(store), ls as unknown as Storage, S.prototype as unknown as Storage);
    expect(info.imported).toEqual(['rc-factory:save:v1']);
    expect(fs.readFileSync(path.join(root, 'saves/autosave.json'), 'utf8')).toBe('{"old":1}');

    ls.setItem('rc-factory:slot:2', 'S2');
    expect(fs.readFileSync(path.join(root, 'saves/slot-2.json'), 'utf8')).toBe('S2');
    expect(ls.getItem('rc-factory:slot:2')).toBe('S2');
    ls.removeItem('rc-factory:slot:2');
    expect(ls.getItem('rc-factory:slot:2')).toBeNull();
    expect(fs.existsSync(path.join(root, 'saves/slot-2.json'))).toBe(false);

    ls.setItem('someone-else', 'y');
    expect(ls.getItem('someone-else')).toBe('y');
    other.setItem('rc-factory:slot:3', 'session');
    expect(fs.existsSync(path.join(root, 'saves/slot-3.json'))).toBe(false);

    // second start: files are the truth, nothing is imported again
    class S2 extends FakeStorage {}
    const ls2 = new S2();
    ls2.setItem('rc-factory:slot:5', 'stale');
    const info2 = installDesktopStorage(fakeApi(store), ls2 as unknown as Storage, S2.prototype as unknown as Storage);
    expect(info2.imported).toEqual([]);
    expect(ls2.getItem('rc-factory:save:v1')).toBe('{"old":1}');
    expect(ls2.getItem('rc-factory:slot:5')).toBeNull();
  });

  it('turns a failed write into the QuotaExceededError the game already handles', () => {
    const store = new FileStore(tmp());
    class S extends FakeStorage {}
    const ls = new S();
    const api = fakeApi(store);
    const failing: DesktopApi = { ...api, storage: { ...api.storage, set: () => ({ ok: false, error: 'disk full' }) } };
    installDesktopStorage(failing, ls as unknown as Storage, S.prototype as unknown as Storage);
    expect(() => ls.setItem('rc-factory:save:v1', 'x')).toThrowError(/disk full/);
  });
});

describe('Zenith launch arguments', () => {
  it('parses what the launcher passes', () => {
    expect(parseZenith(['x.exe', '--zenith-user=Ada_99#1234', '--zenith-party=3F2A9C1E-8B7D-4E6F-9A0B-1C2D3E4F5A6B:12', '--zenith-role=member', '--zenith-launcher=1'])).toEqual({
      launcher: true, user: { tag: 'Ada_99#1234', name: 'Ada_99', discriminator: '1234' },
      party: { id: '3f2a9c1e-8b7d-4e6f-9a0b-1c2d3e4f5a6b', seq: 12 }, role: 'member',
    });
  });
  it('drops anything malformed', () => {
    expect(parseZenith(['--zenith-user=<script>#1', '--zenith-party=nope:1', '--zenith-role=admin', '--zenith-user', 'Bob#1234'])).toEqual({
      launcher: false, user: null, party: null, role: null,
    });
  });
  const JWT = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ4IiwiZXhwIjoxfQ.c2lnbmF0dXJlc2ln';
  const JWT2 = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ5IiwiZXhwIjoyfQ.c2lnbmF0dXJlc2ln';
  it('the game token: the environment first, then --zenith-token; junk is dropped; never in the log line', () => {
    expect(parseZenith(['--zenith-user=Ada#1'], { ZENITH_TOKEN: JWT }).token).toBe(JWT);
    expect(parseZenith([`--zenith-token=${JWT2}`], { ZENITH_TOKEN: JWT }).token).toBe(JWT);
    expect(parseZenith([`--zenith-token=${JWT2}`]).token).toBe(JWT2);
    expect(parseZenith(['--zenith-token=a.b.c', '--zenith-token=x'], { ZENITH_TOKEN: 'nope' }).token).toBeUndefined();
    expect(JSON.stringify(redactZenith(parseZenith([], { ZENITH_TOKEN: JWT })))).not.toContain(JWT);
  });
  it('a later token-only launch refreshes the token and keeps the player; a new launch replaces it all', () => {
    const first = parseZenith(['--zenith-user=Ada#1234', '--zenith-launcher=1'], { ZENITH_TOKEN: JWT });
    const kept = nextZenith(first, parseZenith([`--zenith-token=${JWT2}`]));
    expect(kept).toEqual({ ...first, token: JWT2 });
    const party = parseZenith(['--zenith-user=Ada#1234', '--zenith-party=3f2a9c1e-8b7d-4e6f-9a0b-1c2d3e4f5a6b:3', '--zenith-role=member']);
    expect(nextZenith(first, party)).toEqual(party);
  });
});
