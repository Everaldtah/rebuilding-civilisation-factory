// The storage interface the Versus server flows run on (the Roblox edition's VersusStore / AllianceStore `io`), so
// the same code runs against the in-memory store (tests, tools/versus-local.mjs: memio.ts) and Zenith.net (Supabase
// Postgres for docs + rankings, Upstash Redis for the short-lived maps, locks and the live relay: docs/ZENITH_VERSUS.md).
//
// Rules every implementation keeps:
// - `update` runs `fn` on the CURRENT value inside one transaction (Postgres: SELECT .. FOR UPDATE in an rpc; memio: a
//   deep copy). `fn` may run more than once (a retry), so it must only edit the doc it is given; values the caller
//   needs are captured in closure variables that every run reassigns. `fn` returning undefined = no write.
// - docs are plain JSON: copied in and out (no shared references).
// - every call reports storage failure as ok = false (never throws): flows answer "try again" and change nothing.
// - unix seconds come from `now()` (one clock: tests drive it).

export type Json = unknown;

export interface OrderedRow {
  key: string;
  value: number;
}

export interface DirRow {
  key: string;
  sort: number;
  value: Json;
}

/** Moves `n` random items of a list to its front (a partial Fisher-Yates) and returns them. */
export function sample<T>(list: T[], n: number): T[] {
  const m = Math.min(n, list.length);
  for (let i = 0; i < m; i++) {
    const j = i + Math.floor(Math.random() * (list.length - i));
    [list[i], list[j]] = [list[j]!, list[i]!];
  }
  return list.slice(0, m);
}

export interface Io {
  now(): number;
  /** docs (Postgres table versus_docs): ledger l_<vid>, snapshot s_<vid>, raid r_<raidId>, alliance a_<aid> ... */
  get(key: string): Promise<[boolean, Json]>;
  update(key: string, fn: (old: Json) => Json | undefined): Promise<boolean>;
  /** short-lived map (Redis, TTL seconds): war tallies, raid points, live tickets */
  mget(key: string): Promise<[boolean, Json]>;
  mupdate(key: string, fn: (old: Json) => Json | undefined, ttl: number): Promise<boolean>;
  /** every map value with lo < key < hi (lexical), key order */
  mrange(lo: string, hi: string): Promise<[boolean, Json[]]>;
  /** a lock (Redis SET NX EX): true when `owner` holds it now (also when it already did) */
  lock(name: string, owner: string, ttl: number): Promise<boolean>;
  unlock(name: string, owner: string): Promise<void>;
  /** rankings (Postgres table versus_rank): highest first */
  setOrdered(store: string, key: string, value: number): Promise<boolean>;
  topOrdered(store: string, n: number): Promise<[boolean, OrderedRow[]]>;
  /** 1-based rank of a key in a ranking (undefined = not ranked) */
  rankOf(store: string, key: string): Promise<[boolean, number | undefined]>;
  /** directories with a numeric sort key and a TTL (Redis ZSET + hash): the Versus galaxy (power), the alliance list */
  dirPut(ns: string, key: string, sort: number, value: Json, ttl: number): Promise<boolean>;
  dirDel(ns: string, key: string): Promise<boolean>;
  /** rows with lo <= sort <= hi, nearest to `mid` first, at most `limit` */
  dirRange(ns: string, lo: number, hi: number, mid: number, limit: number): Promise<[boolean, DirRow[]]>;
  /** at most `limit` rows with lo <= sort <= hi, picked at random (every row in the range has the same chance) */
  dirSample(ns: string, lo: number, hi: number, limit: number): Promise<[boolean, DirRow[]]>;
  /**
   * An append-only queue with a TTL (Redis list / stream): the live raid relay. Appends the values in order, all or
   * none, and returns the new length (0 = failed). The TTL counts from the first push or later, never from before it.
   */
  qpush(key: string, values: Json[], ttl: number): Promise<number>;
  /** values from index `from` (0-based) on */
  qread(key: string, from: number): Promise<[boolean, Json[]]>;
  /** best-effort fan-out (Supabase Realtime broadcast in production; memio keeps a list) */
  publish(topic: string, msg: Json): void;
  /** best-effort anti-cheat audit row (Postgres table versus_audit): raid results, replay mismatches, refused snapshots */
  audit?(kind: string, row: Json): void;
}
