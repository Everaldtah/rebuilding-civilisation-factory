// The production Io for Zenith.net. Docs and rankings in Supabase Postgres (tables + rpcs from migration.sql, called
// through PostgREST with the service-role key), maps / locks / directories / the live relay in Redis. Plain fetch, no
// new dependencies. The in-memory twin is memio.ts; the flows are tested against that, and this file was first run
// against a real Postgres + Redis on the staging copy (docs/ZENITH_VERSUS.md "Deploy").
//
// Redis: ONE command layer (the command arrays below) over a thin transport. Production uses Upstash's REST API
// (upstashRest); a plain Redis server over TCP (staging: Redis Cloud) goes through a client's raw command call
// (sendCommandTransport). Both see exactly the same commands; tests/versus_pgio.test.ts pins the REST request shape.
import { sample, type DirRow, type Io, type Json, type OrderedRow } from './io';

/** A Redis command as an array (the same arrays for every transport). */
export type RedisCmd = (string | number)[];

/** How the commands reach Redis. Never throws: ok = false on any failure. */
export interface RedisTransport {
  /** one command: its reply */
  cmd(c: RedisCmd): Promise<[boolean, unknown]>;
  /** several commands in one round trip (a pipeline, not a transaction): the replies in order; ok = false if any failed */
  pipe(cs: RedisCmd[]): Promise<[boolean, unknown[]]>;
}

/**
 * Upstash's REST API (https://upstash.com/docs/redis/features/restapi): POST <url> with the command as a JSON array;
 * POST <url>/pipeline with a JSON array of commands; `Authorization: Bearer <token>`. A command answers
 * `{ result }` or `{ error }`; a pipeline answers an array of those.
 */
export function upstashRest(url: string, token: string, fetchFn: typeof fetch = fetch): RedisTransport {
  const base = url.replace(/\/+$/, '');
  const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
  return {
    async cmd(c) {
      try {
        const r = await fetchFn(base, { method: 'POST', headers, body: JSON.stringify(c) });
        if (!r.ok) return [false, undefined];
        const j = (await r.json()) as { result?: unknown; error?: string };
        return j.error ? [false, undefined] : [true, j.result];
      } catch {
        return [false, undefined];
      }
    },
    async pipe(cs) {
      try {
        const r = await fetchFn(`${base}/pipeline`, { method: 'POST', headers, body: JSON.stringify(cs) });
        if (!r.ok) return [false, []];
        const j = (await r.json()) as { result?: unknown; error?: string }[];
        if (!Array.isArray(j) || j.length !== cs.length || j.some((x) => x.error)) return [false, []];
        return [true, j.map((x) => x.result)];
      } catch {
        return [false, []];
      }
    },
  };
}

/**
 * A Redis server over TCP through a client's raw command call, e.g. node-redis `(args) => client.sendCommand(args)`.
 * Arguments go as strings. A pipeline is the commands issued together (node-redis pipelines commands sent in the same
 * tick); like Upstash's /pipeline it is not atomic.
 */
export function sendCommandTransport(send: (args: string[]) => Promise<unknown>): RedisTransport {
  const one = async (c: RedisCmd): Promise<[boolean, unknown]> => {
    try {
      return [true, await send(c.map(String))];
    } catch {
      return [false, undefined];
    }
  };
  return {
    cmd: one,
    async pipe(cs) {
      const all = await Promise.all(cs.map(one));
      return all.every(([ok]) => ok) ? [true, all.map(([, v]) => v)] : [false, []];
    },
  };
}

export interface PgIoOpts {
  supabaseUrl: string;
  /** the service-role key: server side only, never in the game */
  serviceKey: string;
  /** Redis: a transport, or Upstash REST credentials (production) */
  redis?: RedisTransport;
  redisUrl?: string;
  redisToken?: string;
  /** Redis key prefix (one Redis database may serve several games) */
  prefix?: string;
  fetch?: typeof fetch;
  now?: () => number;
  /** CAS retries for update / mupdate */
  retries?: number;
}

/** a relay list's TTL is set again every this many messages (see qpush) */
const TTL_EVERY = 64;

/** map keys mrange can read: `w<warId>:...` (alliancelogic itemKey / itemRange) */
const RANGED = /^(w[^:#;]+):/;

const copy = <T>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T));

export function pgIo(o: PgIoOpts): Io {
  const f = o.fetch ?? fetch;
  const P = o.prefix ?? 'rcvs:';
  const tries = o.retries ?? 6;
  const sb = o.supabaseUrl.replace(/\/+$/, '');
  const hdr = { apikey: o.serviceKey, authorization: `Bearer ${o.serviceKey}`, 'content-type': 'application/json' };
  const rt = o.redis ?? (o.redisUrl && o.redisToken ? upstashRest(o.redisUrl, o.redisToken, f) : undefined);
  if (!rt) throw new Error('pgIo: no Redis (pass `redis`, or `redisUrl` + `redisToken`)');

  async function rest<T>(path: string, init?: RequestInit): Promise<[boolean, T | undefined]> {
    try {
      const r = await f(`${sb}/rest/v1/${path}`, { ...init, headers: { ...hdr, ...(init?.headers ?? {}) } });
      if (!r.ok) return [false, undefined];
      const t = await r.text();
      return [true, t ? (JSON.parse(t) as T) : undefined];
    } catch {
      return [false, undefined];
    }
  }
  const rpc = <T>(fn: string, args: Record<string, unknown>) => rest<T>(`rpc/${fn}`, { method: 'POST', body: JSON.stringify(args) });

  const redis = <T>(cmd: RedisCmd) => rt.cmd(cmd) as Promise<[boolean, T | undefined]>;
  const pipe = (cmds: RedisCmd[]) => rt.pipe(cmds);
  const parse = (s: unknown): Json => (typeof s === 'string' ? JSON.parse(s) : undefined);
  // compare-and-set on a Redis string (old raw value or '' for none), with a TTL
  const CAS = "local c = redis.call('GET', KEYS[1]) or '' if c == ARGV[1] then if ARGV[2] == '' then redis.call('DEL', KEYS[1]) else redis.call('SET', KEYS[1], ARGV[2], 'EX', ARGV[3]) end return 1 end return 0";
  const UNLOCK = "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end return 0";
  const LOCK = "local c = redis.call('GET', KEYS[1]) if c == ARGV[1] then redis.call('EXPIRE', KEYS[1], ARGV[2]) return 1 end if not c then redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[2]) return 1 end return 0";

  type Pair = { key: string; sort: number };
  /** a directory's keys in a band (the first 1000 by sort), after dropping the expired rows (the expiry ZSET) */
  async function dirPairs(ns: string, lo: number, hi: number): Promise<[boolean, Pair[]]> {
    const [okE, dead] = await redis<string[]>(['ZRANGEBYSCORE', `${P}de:${ns}`, '-inf', io.now()]);
    if (okE && dead && dead.length > 0) {
      await pipe([['ZREM', `${P}d:${ns}`, ...dead], ['HDEL', `${P}dv:${ns}`, ...dead], ['ZREM', `${P}de:${ns}`, ...dead]]);
    }
    const [ok, flat] = await redis<string[]>(['ZRANGEBYSCORE', `${P}d:${ns}`, lo, hi, 'WITHSCORES', 'LIMIT', 0, 1000]);
    if (!ok) return [false, []];
    const pairs: Pair[] = [];
    for (let i = 0; i + 1 < (flat ?? []).length; i += 2) pairs.push({ key: flat![i]!, sort: Number(flat![i + 1]) });
    return [true, pairs];
  }
  async function dirValues(ns: string, pick: Pair[]): Promise<[boolean, DirRow[]]> {
    if (pick.length === 0) return [true, []];
    const [ok, vals] = await redis<(string | null)[]>(['HMGET', `${P}dv:${ns}`, ...pick.map((p) => p.key)]);
    if (!ok) return [false, []];
    const rows: DirRow[] = [];
    pick.forEach((p, i) => {
      const v = vals?.[i];
      if (v != null) rows.push({ key: p.key, sort: p.sort, value: parse(v) });
    });
    return [true, rows];
  }

  const io: Io = {
    now: o.now ?? (() => Math.floor(Date.now() / 1000)),
    async get(key) {
      const [ok, rows] = await rest<{ doc: Json }[]>(`versus_docs?key=eq.${encodeURIComponent(key)}&select=doc`);
      return ok ? [true, copy(rows?.[0]?.doc)] : [false, undefined];
    },
    async update(key, fn) {
      for (let i = 0; i < tries; i++) {
        const [ok, rows] = await rest<{ doc: Json; ver: number }[]>(`versus_docs?key=eq.${encodeURIComponent(key)}&select=doc,ver`);
        if (!ok) return false;
        const cur = rows?.[0];
        const next = fn(copy(cur?.doc));
        if (next === undefined) return true;
        const [okW, wrote] = await rpc<boolean>('versus_cas', { p_key: key, p_ver: cur?.ver ?? 0, p_doc: next });
        if (!okW) return false;
        if (wrote) return true;
      }
      return false;
    },
    async mget(key) {
      const [ok, v] = await redis<string | null>(['GET', `${P}m:${key}`]);
      return ok ? [true, parse(v)] : [false, undefined];
    },
    async mupdate(key, fn, ttl) {
      const k = `${P}m:${key}`;
      for (let i = 0; i < tries; i++) {
        const [ok, raw] = await redis<string | null>(['GET', k]);
        if (!ok) return false;
        const next = fn(parse(raw));
        if (next === undefined) return true;
        const [okW, n] = await redis<number>(['EVAL', CAS, 1, k, raw ?? '', JSON.stringify(next), Math.max(1, Math.ceil(ttl))]);
        if (!okW) return false;
        if (n === 1) {
          // the lexical index for mrange: only war items (`w<war>:r<raid>`, the one mrange user) in a per-war ZSET
          // that lives as long as its items; expired members are dropped on read
          const ix = RANGED.exec(key);
          if (ix) await pipe([['ZADD', `${P}mk:${ix[1]}`, 0, key], ['EXPIRE', `${P}mk:${ix[1]}`, Math.max(1, Math.ceil(ttl))]]);
          return true;
        }
      }
      return false;
    },
    async mrange(lo, hi) {
      const ix = RANGED.exec(lo);
      if (!ix) return [false, []];
      const zkey = `${P}mk:${ix[1]}`;
      const [ok, keys] = await redis<string[]>(['ZRANGEBYLEX', zkey, `(${lo}`, `(${hi}`]);
      if (!ok) return [false, []];
      if (!keys || keys.length === 0) return [true, []];
      const [okV, vals] = await redis<(string | null)[]>(['MGET', ...keys.map((k) => `${P}m:${k}`)]);
      if (!okV) return [false, []];
      const gone = keys.filter((_, i) => vals?.[i] == null);
      if (gone.length > 0) void redis(['ZREM', zkey, ...gone]);
      return [true, (vals ?? []).filter((v) => v != null).map(parse)];
    },
    async lock(name, owner, ttl) {
      const [ok, n] = await redis<number>(['EVAL', LOCK, 1, `${P}lk:${name}`, owner, Math.max(1, Math.ceil(ttl))]);
      return ok && n === 1;
    },
    async unlock(name, owner) {
      await redis(['EVAL', UNLOCK, 1, `${P}lk:${name}`, owner]);
    },
    async setOrdered(store, key, value) {
      const [ok] = await rpc('versus_rank_set', { p_store: store, p_key: key, p_value: value });
      return ok;
    },
    async topOrdered(store, n) {
      const [ok, rows] = await rest<OrderedRow[]>(`versus_rank?store=eq.${encodeURIComponent(store)}&select=key,value&order=value.desc,key.asc&limit=${Math.max(1, Math.min(1000, n))}`);
      return ok ? [true, rows ?? []] : [false, []];
    },
    async rankOf(store, key) {
      const [ok, r] = await rpc<number | null>('versus_rank_of', { p_store: store, p_key: key });
      return ok ? [true, typeof r === 'number' ? r : undefined] : [false, undefined];
    },
    async dirPut(ns, key, sort, value, ttl) {
      const exp = io.now() + ttl;
      const [ok] = await pipe([
        ['ZADD', `${P}d:${ns}`, sort, key],
        ['HSET', `${P}dv:${ns}`, key, JSON.stringify(value)],
        ['ZADD', `${P}de:${ns}`, exp, key],
      ]);
      return ok;
    },
    async dirDel(ns, key) {
      const [ok] = await pipe([['ZREM', `${P}d:${ns}`, key], ['HDEL', `${P}dv:${ns}`, key], ['ZREM', `${P}de:${ns}`, key]]);
      return ok;
    },
    async dirRange(ns, lo, hi, mid, limit) {
      const [ok, pairs] = await dirPairs(ns, lo, hi);
      if (!ok) return [false, []];
      pairs.sort((a, b) => Math.abs(a.sort - mid) - Math.abs(b.sort - mid) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
      return dirValues(ns, pairs.slice(0, limit));
    },
    async dirSample(ns, lo, hi, limit) {
      const [ok, pairs] = await dirPairs(ns, lo, hi);
      return ok ? dirValues(ns, sample(pairs, limit)) : [false, []];
    },
    async qpush(key, values, ttl) {
      // the live relay is the busiest Redis user (a live raid pushes ~10 times a second) and Redis plans count commands:
      // one RPUSH for the whole request, and the TTL only when the list is new or passes a multiple of TTL_EVERY (which
      // also repairs a lost EXPIRE)
      if (values.length === 0) return 0;
      const k = `${P}q:${key}`;
      const [ok, n] = await redis<number>(['RPUSH', k, ...values.map((v) => JSON.stringify(v))]);
      if (!ok || typeof n !== 'number') return 0;
      const before = n - values.length;
      if (before <= 0 || Math.floor(n / TTL_EVERY) !== Math.floor(before / TTL_EVERY)) await redis(['EXPIRE', k, Math.max(1, Math.ceil(ttl))]);
      return n;
    },
    async qread(key, from) {
      const [ok, list] = await redis<string[]>(['LRANGE', `${P}q:${key}`, Math.max(0, from), -1]);
      return ok ? [true, (list ?? []).map(parse)] : [false, []];
    },
    publish(topic, msg) {
      // Supabase Realtime broadcast (best effort): the game may listen on channel `topic` instead of polling
      void f(`${sb}/realtime/v1/api/broadcast`, { method: 'POST', headers: hdr, body: JSON.stringify({ messages: [{ topic, event: 'versus', payload: msg }] }) }).catch(() => undefined);
    },
    audit(kind, row) {
      void rpc('versus_audit_add', { p_kind: kind, p_row: row });
    },
  };
  return io;
}
