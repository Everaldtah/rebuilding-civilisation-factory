// The Versus service, the game's side of the wire: a typed client over one transport (HTTP to Zenith.net or the
// local node at tools/versus-local.mjs; in-process in tests). Every call is POST <base>/v1/versus/<route> with a JSON
// body and the bearer token, answering { ok, value } | { ok: false, error }. The routes and bodies are the ones in
// server/zenith-versus/versus.ts (ROUTES) and docs/ZENITH_VERSUS.md "API".
import type { LedgerEntry, VersusCard } from '../sim/versuslogic';
import type { RaidKit, RaidOutcome, RaidPlan } from '../sim/raid';
import type { SyncDoc, VersusSnapshot } from '../sim/versus';
import type { Counts } from '../data/types';

export type NetReply<T> = { ok: true; value: T } | { ok: false; error: string; status?: number };
export type Transport = (route: string, body: unknown) => Promise<NetReply<unknown>>;

/** POST JSON over fetch. `token()` is read on every call (the launcher may refresh it). */
export function httpTransport(base: string, token: () => string, fetchFn: typeof fetch = fetch): Transport {
  const root = base.replace(/\/+$/, '');
  return async (route, body) => {
    try {
      const r = await fetchFn(`${root}/v1/versus/${route}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token()}` },
        body: JSON.stringify(body ?? {}),
      });
      const j = (await r.json().catch(() => ({ ok: false, error: `HTTP ${r.status}` }))) as NetReply<unknown>;
      if (!j || typeof j !== 'object') return { ok: false, error: `HTTP ${r.status}`, status: r.status };
      return j.ok ? j : { ok: false, error: j.error ?? `HTTP ${r.status}`, status: r.status };
    } catch (e) {
      return { ok: false, error: `Versus is unreachable (${String((e as Error)?.message ?? e).slice(0, 80)})`, status: 0 };
    }
  };
}

export interface SessionInfo {
  vid: string;
  name: string;
  now: number;
  season: { id: string; starts: number; ends: number };
  ageOk: boolean;
}

export interface SyncReply {
  now: number;
  entries: LedgerEntry[];
  doc: SyncDoc;
  season: { id: string; cp: number; score: number; base: number; rank?: number };
  power: number;
  incoming: { raid: string; name: string; t0: number }[];
  snapshot?: string;
  revenge: string[];
  owned: string[];
}

export interface Target {
  tok: string;
  card: VersusCard;
  raidable: boolean;
  why: string | null;
  repeat: boolean;
  revenge: boolean;
  vassal: boolean;
  shieldUntil: number;
  live: boolean;
  friend: boolean;
  upset: boolean;
}

export interface ScoutReply {
  card: VersusCard;
  defences: Record<string, number>;
  mechs: number;
  sails: number;
  upgrades: Record<string, number>;
  lootCap: number;
  lootEstimate: number;
  vaults: number;
  live: boolean;
}

export interface LaunchReply {
  plan: RaidPlan;
  live: boolean;
  status: string;
  lock?: number;
}

export interface FinishReply {
  raid: string;
  status: 'running' | 'lobby' | 'done' | 'cancelled';
  outcome?: RaidOutcome;
  loot: Counts;
  lootPct: number;
  settled: { kind: string; conquered?: boolean; liberated?: boolean } | null;
  mismatch: boolean;
}

export interface BoardReply {
  season: string;
  rows: { rank: number; name: string; kname: string; score: number; me: boolean }[];
  me: number | null;
}

export class VersusClient {
  constructor(readonly t: Transport) {}

  private call<T>(route: string, body: unknown = {}): Promise<NetReply<T>> {
    return this.t(route, body) as Promise<NetReply<T>>;
  }

  session() {
    return this.call<SessionInfo>('session');
  }
  sync(body: { job: string; on: boolean; card?: VersusCard; snapshot?: VersusSnapshot; removed?: string[]; liveOk?: boolean }) {
    return this.call<SyncReply>('sync', body);
  }
  browse(revenge = false) {
    return this.call<{ targets: Target[]; wide: boolean; power: number }>('browse', { revenge });
  }
  scout(tok: string) {
    return this.call<ScoutReply>('scout', { tok });
  }
  launch(body: { tok: string; raid: string; kit: RaidKit; fleet?: { tier: number; units: { id: string; hp: number }[] }; sails: number; live?: boolean; conquer?: boolean }) {
    return this.call<LaunchReply>('launch', body);
  }
  finish(body: { raid: string; log: unknown[]; claim: unknown }) {
    return this.call<FinishReply>('finish', body);
  }
  settle(body: { raid: string; entry: string; items: Counts; planned: number }) {
    return this.call<{ raid: string; items: Counts }>('settle', body);
  }
  tribute(body: { seq: number; items: Counts; untilT: number }) {
    return this.call<{ items?: Counts; dropped?: boolean }>('tribute', body);
  }
  board(season?: string) {
    return this.call<BoardReply>('board', season ? { season } : {});
  }
  claim(season: string) {
    return this.call<{ season: string; rank: number | null; score: number; tiers: string[]; grants: string[]; already: boolean }>('claim', { season });
  }
  liveAccept(raid: string, kit: RaidKit) {
    return this.call<{ plan: RaidPlan; host: boolean }>('live/accept', { raid, kit });
  }
  livePoll(raid: string) {
    return this.call<{ status: string; plan?: RaidPlan; t0?: number; outcome?: RaidOutcome | null }>('live/poll', { raid });
  }
  liveSend(raid: string, msgs: unknown[]) {
    return this.call<{ n: number; over?: boolean }>('live/send', { raid, msgs });
  }
  liveRecv(raid: string, from: number, wait = 0) {
    return this.call<{ msgs: unknown[]; next: number; status: string }>('live/recv', { raid, from, wait });
  }
  close(raid: string) {
    return this.call<FinishReply>('close', { raid });
  }
  alliance(action: string, args: unknown[] = []) {
    return this.call<unknown>('alliance', { action, args });
  }
}
