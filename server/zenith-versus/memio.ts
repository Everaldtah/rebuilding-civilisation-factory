// The in-memory Io (the Roblox edition's VersusStore / AllianceStore mocks): docs are deep-copied in and out, update
// runs the transform TWICE (the first result is thrown away) to catch transforms with side effects, map entries and
// locks expire on the injected clock, and failures can be injected per operation. Used by the tests and by the local
// Versus node (tools/versus-local.mjs, optionally saved to a JSON file).
import { sample, type DirRow, type Io, type Json, type OrderedRow } from './io';

const copy = <T>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T));

export interface MemData {
  docs: Record<string, Json>;
  map: Record<string, { v: Json; exp: number }>;
  locks: Record<string, { owner: string; exp: number }>;
  ordered: Record<string, Record<string, number>>;
  dirs: Record<string, Record<string, { sort: number; v: Json; exp: number }>>;
  queues: Record<string, { list: Json[]; exp: number }>;
}

export interface MemIo extends Io {
  data: MemData;
  /** published messages (tests read them) */
  published: { topic: string; msg: Json }[];
  /** audit rows (tests read them) */
  audited: { kind: string; row: Json }[];
  /** the clock (unix seconds); tests move it */
  clock: { t: number };
  /** failure injection: an op name ('get', 'update', ...) fails while its counter is > 0 (each call takes one) */
  fail: Record<string, number>;
  /** called after every write (the local node saves its file) */
  onWrite?: () => void;
}

export function newMemData(): MemData {
  return { docs: {}, map: {}, locks: {}, ordered: {}, dirs: {}, queues: {} };
}

export function memIo(start = 1_800_000_000, data: MemData = newMemData()): MemIo {
  const io: MemIo = {
    data,
    published: [],
    audited: [],
    clock: { t: start },
    fail: {},
    now: () => io.clock.t,
    async get(key) {
      if (bad('get')) return [false, undefined];
      return [true, copy(data.docs[key])];
    },
    async update(key, fn) {
      if (bad('update')) return false;
      fn(copy(data.docs[key])); // the first run is discarded (a retry)
      const v = fn(copy(data.docs[key]));
      if (v !== undefined) {
        data.docs[key] = copy(v);
        wrote();
      }
      return true;
    },
    async mget(key) {
      if (bad('mget')) return [false, undefined];
      const e = data.map[key];
      if (!e || e.exp <= io.clock.t) return [true, undefined];
      return [true, copy(e.v)];
    },
    async mupdate(key, fn, ttl) {
      if (bad('mupdate')) return false;
      const e = data.map[key];
      const old = e && e.exp > io.clock.t ? e.v : undefined;
      fn(copy(old));
      const v = fn(copy(old));
      if (v !== undefined) {
        data.map[key] = { v: copy(v), exp: io.clock.t + ttl };
        wrote();
      }
      return true;
    },
    async mrange(lo, hi) {
      if (bad('mrange')) return [false, []];
      const out: Json[] = [];
      for (const k of Object.keys(data.map).sort()) {
        const e = data.map[k]!;
        if (k > lo && k < hi && e.exp > io.clock.t) out.push(copy(e.v));
      }
      return [true, out];
    },
    async lock(name, owner, ttl) {
      if (bad('lock')) return false;
      const l = data.locks[name];
      if (l && l.exp > io.clock.t && l.owner !== owner) return false;
      data.locks[name] = { owner, exp: io.clock.t + ttl };
      return true;
    },
    async unlock(name, owner) {
      const l = data.locks[name];
      if (l && l.owner === owner) delete data.locks[name];
    },
    async setOrdered(store, key, value) {
      if (bad('setOrdered')) return false;
      (data.ordered[store] ??= {})[key] = value;
      wrote();
      return true;
    },
    async topOrdered(store, n) {
      if (bad('topOrdered')) return [false, []];
      return [true, sorted(store).slice(0, n)];
    },
    async rankOf(store, key) {
      if (bad('rankOf')) return [false, undefined];
      const i = sorted(store).findIndex((r) => r.key === key);
      return [true, i >= 0 ? i + 1 : undefined];
    },
    async dirPut(ns, key, sort, value, ttl) {
      if (bad('dirPut')) return false;
      (data.dirs[ns] ??= {})[key] = { sort, v: copy(value), exp: io.clock.t + ttl };
      wrote();
      return true;
    },
    async dirDel(ns, key) {
      if (bad('dirDel')) return false;
      delete data.dirs[ns]?.[key];
      wrote();
      return true;
    },
    async dirRange(ns, lo, hi, mid, limit) {
      if (bad('dirRange')) return [false, []];
      const rows: DirRow[] = [];
      for (const [key, e] of Object.entries(data.dirs[ns] ?? {})) {
        if (e.exp > io.clock.t && e.sort >= lo && e.sort <= hi) rows.push({ key, sort: e.sort, value: copy(e.v) });
      }
      rows.sort((a, b) => Math.abs(a.sort - mid) - Math.abs(b.sort - mid) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
      return [true, rows.slice(0, limit)];
    },
    async dirSample(ns, lo, hi, limit) {
      if (bad('dirSample')) return [false, []];
      const rows = Object.entries(data.dirs[ns] ?? {}).filter(([, e]) => e.exp > io.clock.t && e.sort >= lo && e.sort <= hi);
      return [true, sample(rows, limit).map(([key, e]) => ({ key, sort: e.sort, value: copy(e.v) }))];
    },
    async qpush(key, values, ttl) {
      if (bad('qpush')) return 0;
      let q = data.queues[key];
      if (!q || q.exp <= io.clock.t) q = data.queues[key] = { list: [], exp: 0 };
      for (const v of values) q.list.push(copy(v));
      q.exp = io.clock.t + ttl;
      return q.list.length;
    },
    async qread(key, from) {
      if (bad('qread')) return [false, []];
      const q = data.queues[key];
      if (!q || q.exp <= io.clock.t) return [true, []];
      return [true, copy(q.list.slice(Math.max(0, from)))];
    },
    publish(topic, msg) {
      io.published.push({ topic, msg: copy(msg) });
      if (io.published.length > 500) io.published.splice(0, io.published.length - 500);
    },
    audit(kind, row) {
      io.audited.push({ kind, row: copy(row) });
      if (io.audited.length > 500) io.audited.shift();
    },
  };
  function bad(op: string): boolean {
    const n = io.fail[op] ?? 0;
    if (n > 0) {
      io.fail[op] = n - 1;
      return true;
    }
    return false;
  }
  function wrote(): void {
    io.onWrite?.();
  }
  function sorted(store: string): OrderedRow[] {
    return Object.entries(data.ordered[store] ?? {})
      .map(([key, value]) => ({ key, value }))
      .sort((a, b) => b.value - a.value || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  }
  return io;
}
