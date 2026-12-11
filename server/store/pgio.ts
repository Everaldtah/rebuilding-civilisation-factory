// DRAFT (not run against a real database): the store's production storage on Zenith.net's Supabase Postgres, through
// PostgREST with the service-role key (tables + rpcs from server/store/migration.sql). The same optimistic
// compare-and-set as the Versus draft (server/zenith-versus/pgio.ts) but its own tables: the store never reads or
// writes a Versus table. Plain fetch, no dependencies. The flows are tested against the in-memory twin (memio.ts).
import type { Json, StoreIo } from './io';

export interface StorePgIoOpts {
  supabaseUrl: string;
  /** the service-role key: server side only, never in the game */
  serviceKey: string;
  fetch?: typeof fetch;
  now?: () => number;
  retries?: number;
}

const copy = <T>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T));

export function storePgIo(o: StorePgIoOpts): StoreIo {
  const f = o.fetch ?? fetch;
  const tries = o.retries ?? 6;
  const sb = o.supabaseUrl.replace(/\/+$/, '');
  const hdr = { apikey: o.serviceKey, authorization: `Bearer ${o.serviceKey}`, 'content-type': 'application/json' };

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

  return {
    now: o.now ?? (() => Math.floor(Date.now() / 1000)),
    async get(key) {
      const [ok, rows] = await rest<{ doc: Json }[]>(`store_docs?key=eq.${encodeURIComponent(key)}&select=doc`);
      return ok ? [true, copy(rows?.[0]?.doc)] : [false, undefined];
    },
    async update(key, fn) {
      for (let i = 0; i < tries; i++) {
        const [ok, rows] = await rest<{ doc: Json; ver: number }[]>(`store_docs?key=eq.${encodeURIComponent(key)}&select=doc,ver`);
        if (!ok) return false;
        const cur = rows?.[0];
        const next = fn(copy(cur?.doc));
        if (next === undefined) return true;
        const [okW, wrote] = await rpc<boolean>('store_cas', { p_key: key, p_ver: cur?.ver ?? 0, p_doc: next });
        if (!okW) return false;
        if (wrote) return true;
      }
      return false;
    },
    audit(kind, row) {
      void rpc('store_audit_add', { p_kind: kind, p_row: row });
    },
  };
}
