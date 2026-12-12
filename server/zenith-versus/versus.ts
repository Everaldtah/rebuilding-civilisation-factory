// The Versus service (draft for Zenith.net; also the local node's core: tools/versus-local.mjs). Every cross-player
// write happens here, over the storage interface in io.ts: ledger docs (versuslogic transforms), snapshots, raids,
// the galaxy directory, season rankings, rate limits and the live raid relay. Raids are VERIFIED: the service builds
// the raid plan from the defender's stored snapshot and the attacker's validated kit, and replays the input log the
// game sends (src/sim/raid.ts RaidSim.replay) before any loot moves; the replay's outcome is the result.
//
// Identity: an account (Zenith.net user, resolved from the bearer token by the caller) gets an opaque Versus id
// (vid = HMAC(secret, uid)); other players only ever see vids inside signed, expiring galaxy tokens.
// Routes and their bodies: docs/ZENITH_VERSUS.md "API". Nothing here is paid; nothing paid reaches a raid or a score.
import type { GameDb } from '../../src/sim/db';
import { RaidSim, clampKit, sanitizeInput, type RaidKit, type RaidOutcome, type RaidPlan } from '../../src/sim/raid';
import { fleetUnit, tierCp, CAPS as FLEET_CAPS, ORDER as FLEET_ORDER } from '../../src/sim/fleet';
import type { World } from '../../src/sim/world';
import {
  ACCOUNT_AGE_DAYS, BAND, CP, LIMITS, LIVE, LOOT, RAID, REWARD_TIERS, SHIELD, TRIBUTE, UNLOCK_CHAPTER, cosmeticById, upgradeById,
} from '../../src/sim/versusdefs';
import * as VL from '../../src/sim/versuslogic';
import type { Counts, LedgerDoc, LedgerEntry, VersusCard } from '../../src/sim/versuslogic';
import { hmacSha256, safeEqual, toHex } from './hmac';
import type { Io } from './io';

// ------------------------------------------------------------------------------------------------ context
export interface Account {
  /** the Zenith.net user id (never leaves the service) */
  uid: string;
  name: string;
  /** account age in days */
  ageDays: number;
  /** Zenith.net friends (uids): raids between friends take 5% and give no CP */
  friends?: string[];
}

/** Optional Alliance Wars hooks (server/zenith-versus/alliance.ts). */
export interface AllianceHooks {
  tagOf(io: Io, vid: string): Promise<string | undefined>;
  warFor(io: Io, atkVid: string, defVid: string, now: number, liberation: boolean): Promise<unknown>;
  award(io: Io, war: unknown, res: { raidId: string; atkVid: string; atkName: string; result: string; breached: number; total: number; repeated: boolean }, now: number): Promise<unknown>;
  request(ctx: { io: Io; me: { vid: string; name: string; power: number }; tok(vid: string): string; untok(t: string): string | undefined; filter?(text: string): string; dev?: boolean },
    action: string, args: unknown[]): Promise<{ ok: boolean; error?: string; value?: unknown }>;
  tick?(io: Io, now: number, owner: string): Promise<unknown>;
  /** Alliance Wars cosmetics this player earned (they may show on the card) */
  rewards?(io: Io, vid: string): Promise<string[]>;
}

export interface Ctx {
  io: Io;
  db: GameDb;
  /** HMAC secret for vids, galaxy tokens and raid seeds */
  secret: string;
  account: Account;
  /** names other players see go through this (Zenith.net moderation in production) */
  filter?: (text: string) => string;
  alliance?: AllianceHooks;
  /** dev tools (practice rivals) */
  dev?: boolean;
}

export type Reply = { ok: true; value: unknown } | { ok: false; error: string; status?: number };
const ok = (value: unknown): Reply => ({ ok: true, value });
const fail = (error: string, status = 400): Reply => ({ ok: false, error, status });
const DOWN = "Versus isn't reachable right now; try again";
/** a relay message's size cap (JSON chars) */
const MSG_MAX = 16000;
/** a live host may not sit on a raider's message longer than this (seconds) before its last frame */
const DISPUTE_LAG = 15;
/**
 * The host's liveness stamp (hostT) is written at most this often (seconds), not on every frame batch: each write is a
 * compare-and-swap on the raid record, and a host streaming frames would otherwise keep the record busy and starve the
 * settle's last write (seen on staging over a real network). Well inside DISPUTE_LAG.
 */
const HOST_T_EVERY = 2;

// ------------------------------------------------------------------------------------------------ hashing and tokens
/**
 * The service's keyed hash: HMAC-SHA256(secret, text), first 96 bits as hex. It makes vids (so Versus data can't be
 * joined to accounts without the secret), signs galaxy and dev tokens, and seeds raids. It was FNV-1a before
 * 2026-12-11; that is invertible step by step, so one known token gave away a secret-equivalent state.
 */
export function keyed(secret: string, text: string): string {
  return toHex(hmacSha256(secret, text)).slice(0, 24);
}

export function vidOf(secret: string, uid: string): string {
  return `v${keyed(secret, `vid:${uid}`)}`;
}

const b64 = (s: string): string => {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  for (const x of bytes) bin += String.fromCharCode(x);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const unb64 = (s: string): string | undefined => {
  try {
    const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
    return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
  } catch {
    return undefined;
  }
};

/** A galaxy token: the target's vid for this viewer, signed, 15 minutes. */
export function tokenFor(secret: string, viewer: string, target: string, now: number): string {
  const body = b64(JSON.stringify([target, viewer, Math.floor(now)]));
  return `${body}.${keyed(secret, `tok:${body}`)}`;
}

export function untoken(secret: string, viewer: string, tok: unknown, now: number): string | undefined {
  if (typeof tok !== 'string' || tok.length > 400) return undefined;
  const [body, sig] = tok.split('.');
  if (!body || !sig || !safeEqual(keyed(secret, `tok:${body}`), sig)) return undefined;
  const raw = unb64(body);
  if (!raw) return undefined;
  try {
    const [target, v, t] = JSON.parse(raw) as [string, string, number];
    if (v !== viewer || typeof target !== 'string' || !(now - t < 900)) return undefined;
    return target;
  } catch {
    return undefined;
  }
}

function seedOf(secret: string, raid: string): number {
  return parseInt(keyed(secret, `seed:${raid}`).slice(0, 6), 36) >>> 0;
}

// ------------------------------------------------------------------------------------------------ docs
const LKEY = (vid: string) => `l_${vid}`;
const SKEY = (vid: string) => `s_${vid}`;
const PKEY = (vid: string) => `p_${vid}`;
const RKEY = (raid: string) => `r_${raid}`;
const DIR = 'vs';
/** open raids (sort = launch time) */
const RAIDS_DIR = 'vsraids';

/**
 * The service's own per-player record (never sent whole to anyone). Keyed by vid; it does NOT hold the Zenith.net
 * user id, so Versus data can't be joined to accounts without the service secret (docs/ZENITH_VERSUS.md "Auth").
 */
export interface Profile {
  v: 1;
  name: string;
  kname: string;
  power: number;
  season: { id: string; base: number; cp: number; raids: number; wins: number };
  launches: { day: number; n: number };
  /** cosmetics the service granted (cards may only show these) */
  owned: Record<string, true>;
  claimed: Record<string, true>;
  joined: number;
  snapAt: number;
  syncAt: number;
  /** tribute payouts seen (seq -> t), for the 600 s pace */
  trib: { seq: number; t: number };
  /** the last CP bookings (raid id + side): a retried finish never books twice */
  booked: string[];
}

function newProfile(name: string): Profile {
  return {
    v: 1, name, kname: name, power: 0, season: { id: '', base: 0, cp: 0, raids: 0, wins: 0 }, launches: { day: 0, n: 0 }, owned: {},
    claimed: {}, joined: 0, snapAt: 0, syncAt: 0, trib: { seq: 0, t: 0 }, booked: [],
  };
}

function normProfile(p: unknown, name: string): Profile {
  const o = (typeof p === 'object' && p !== null ? p : newProfile(name)) as Profile;
  const base = newProfile(name) as unknown as Record<string, unknown>;
  for (const [k, v] of Object.entries(base)) if ((o as unknown as Record<string, unknown>)[k] === undefined) (o as unknown as Record<string, unknown>)[k] = v;
  // drafts before the staging run stored the account id here: never keep it
  delete (o as unknown as Record<string, unknown>)['uid'];
  return o;
}

/** The season rolls on the profile (base = power at the first touch of the month). */
function rollSeason(p: Profile, now: number): void {
  const sid = VL.seasonId(now);
  if (p.season.id !== sid) p.season = { id: sid, base: p.power, cp: 0, raids: 0, wins: 0 };
}

const scoreOf = (p: Profile): number => VL.seasonScore(p.power, p.season.base, p.season.cp);

/** A raid the service keeps until it settles (r_<raid>). */
export interface RaidRecord {
  v: 1;
  id: string;
  atk: string;
  def: string;
  atkName: string;
  defName: string;
  t0: number;
  live: boolean;
  status: 'running' | 'lobby' | 'done' | 'cancelled';
  plan: RaidPlan;
  /** the defender's store at launch (the loot source) */
  store: Counts;
  ctx: { friend: boolean; revenge: boolean; repeated: boolean; upset: boolean; conquer: boolean; liberation: boolean };
  war?: unknown;
  outcome?: RaidOutcome;
  mismatch?: boolean;
  loot?: Counts;
  lootPct?: number;
  settled?: { kind: string; conquered?: boolean; liberated?: boolean };
  /** live: every raider message relayed to the host (queue index, service time, inputs): the host's log must hold
   *  the inputs of every message it acknowledged, and it may not sit on messages for long */
  relayed?: { i: number; t: number; ins: unknown[] }[];
  /** live: raider messages the host says it applied (its frames carry `ack`), and when it last sent frames */
  hostAck?: number;
  hostT?: number;
  accepted?: boolean;
  crew?: string[];
}

// ------------------------------------------------------------------------------------------------ helpers
async function getDoc(io: Io, vid: string): Promise<[boolean, LedgerDoc]> {
  const [okG, raw] = await io.get(LKEY(vid));
  return [okG, VL.normalize(VL.copy(raw))];
}

async function rateLimit(io: Io, key: string, secs: number): Promise<boolean> {
  if (secs <= 0) return true;
  const [okG, v] = await io.mget(`rl:${key}`);
  if (!okG) return false;
  if (v !== undefined) return false;
  return io.mupdate(`rl:${key}`, () => 1, secs);
}

function cleanName(ctx: Ctx, s: unknown, d: string): string {
  let t = typeof s === 'string' ? s.replace(/[\u0000-\u001f]/g, '').trim().slice(0, 32) : '';
  if (!t) t = d;
  if (ctx.filter) {
    const f = ctx.filter(t);
    if (f !== t) return d;
  }
  return t;
}

const num = (v: unknown, lo: number, hi: number, d = 0): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const int = (v: unknown, lo: number, hi: number, d = 0): number => Math.floor(num(v, lo, hi, d));

/** The card as others see it: names filtered, numbers clamped, cosmetics only those the service granted. */
function cleanCard(ctx: Ctx, c: unknown, p: Profile, now: number, tag?: string): VersusCard {
  const o = (typeof c === 'object' && c !== null ? c : {}) as Record<string, unknown>;
  const d = (o.def ?? {}) as Record<string, unknown>;
  const owned = (id: unknown) => (typeof id === 'string' && p.owned[id] ? id : undefined);
  const card: VersusCard = {
    on: o.on === true, name: p.name, kname: cleanName(ctx, o.kname, p.name), power: p.power, score: scoreOf(p), season: p.season.id,
    def: { turrets: int(d.turrets, 0, 99), domes: int(d.domes, 0, 99), mines: int(d.mines, 0, 99), towers: int(d.towers, 0, 99), mechs: int(d.mechs, 0, 2),
      drones: int(d.drones, 0, 8) },
    worlds: {}, t: Math.floor(now),
  };
  const worlds = (o.worlds ?? {}) as Record<string, unknown>;
  for (const [k, v] of Object.entries(worlds).slice(0, 30)) if (/^[a-z0-9_]{1,24}$/.test(k)) card.worlds[k] = int(v, 0, 1e5);
  const title = owned(o.title);
  const star = owned(o.star);
  const banner = owned(o.banner);
  if (title) card.title = title;
  if (star) card.star = star;
  if (banner) card.banner = banner;
  if (o.private === true) card.private = true;
  if (tag) card.atag = tag;
  return card;
}

// ------------------------------------------------------------------------------------------------ snapshots
export interface CheckedSnapshot {
  power: number;
  snap: {
    v: 1; t: number; arena: RaidPlan['arena']; store: Counts; upgrades: Record<string, number>; fleet: { tier: number; stock: Record<string, number> };
    sails: number; kname: string;
  };
}

/**
 * Validates a defender snapshot (the anti-cheat gate): known ids, levels within each building's max, sane counts and
 * coordinates, research prerequisites met, the unlock chapter done, upgrades within their max; the service computes
 * the power itself. Returns the cleaned snapshot or why it was refused.
 */
export function checkSnapshot(db: GameDb, s: unknown, now: number): [CheckedSnapshot | undefined, string | undefined] {
  if (typeof s !== 'object' || s === null) return [undefined, 'no snapshot'];
  const o = s as Record<string, unknown>;
  const chapters = Array.isArray(o.chapters) ? o.chapters : [];
  if (!chapters.includes(UNLOCK_CHAPTER)) return [undefined, 'the Sun track is not done'];
  const techs = Array.isArray(o.techs) ? o.techs.filter((t): t is string => typeof t === 'string') : [];
  if (techs.length > db.techs.size) return [undefined, 'too many techs'];
  const done = new Set(techs);
  const techRows: { arc?: number }[] = [];
  for (const id of done) {
    const t = db.techs.get(id);
    if (!t) return [undefined, `unknown tech ${id}`];
    for (const pre of t.pre ?? []) if (db.techs.has(pre) && !done.has(pre)) return [undefined, `tech ${id} before ${pre}`];
    techRows.push({ arc: t.arc });
  }
  const levels = Array.isArray(o.levels) ? o.levels : [];
  if (levels.length > 20000) return [undefined, 'too many buildings'];
  const lv: number[] = [];
  for (const l of levels) {
    if (typeof l !== 'number' || !Number.isInteger(l) || l < 1 || l > 10) return [undefined, 'bad building level'];
    lv.push(l);
  }
  const ar = (o.arena ?? {}) as Record<string, unknown>;
  const blist = Array.isArray(ar.buildings) ? ar.buildings : [];
  if (blist.length > 5000) return [undefined, 'too many buildings'];
  const buildings: RaidPlan['arena']['buildings'] = [];
  for (const b of blist) {
    const x = (b ?? {}) as Record<string, unknown>;
    const def = typeof x.id === 'string' ? db.buildings.get(x.id) : undefined;
    if (!def) return [undefined, 'unknown building'];
    const l = int(x.l, 1, def.maxLevel ?? 1, 1);
    if (typeof x.x !== 'number' || typeof x.z !== 'number' || !Number.isFinite(x.x) || !Number.isFinite(x.z) || Math.abs(x.x) > 4000 || Math.abs(x.z) > 4000) {
      return [undefined, 'bad position'];
    }
    buildings.push({ id: def.id, x: x.x, z: x.z, r: int(x.r, 0, 3), l, ...(x.m ? { m: 1 as const } : {}) });
  }
  const mechs = (Array.isArray(ar.mechs) ? ar.mechs : []).filter((m): m is string => typeof m === 'string' && !!db.data.machines?.vehicles.some((v) => v.id === m)).slice(0, 8);
  const upgrades: Record<string, number> = {};
  for (const [id, n] of Object.entries((o.upgrades ?? {}) as Record<string, unknown>)) {
    const u = upgradeById.get(id);
    if (u) upgrades[id] = int(n, 0, u.max);
  }
  const store: Counts = {};
  let types = 0;
  for (const [id, n] of Object.entries((o.store ?? {}) as Record<string, unknown>)) {
    if (!db.items.has(id) || typeof n !== 'number' || !Number.isFinite(n) || n < 0) continue;
    if (++types > 3000) break;
    store[id] = Math.min(Math.floor(n), 10_000_000);
  }
  const suitO = o.suit as Record<string, unknown> | undefined;
  const suit = suitO ? { tier: int(suitO.tier, 0, 5), modules: int(suitO.modules, 0, 200) } : undefined;
  const power = VL.power({ techs: techRows, levels: lv, upgrades, ...(suit ? { suit } : {}) });
  const fl = (o.fleet ?? {}) as Record<string, unknown>;
  const stock: Record<string, number> = {};
  for (const [id, n] of Object.entries((fl.stock ?? {}) as Record<string, unknown>)) if ((FLEET_ORDER as readonly string[]).includes(id)) stock[id] = int(n, 0, 999);
  const card = (o.card ?? {}) as Record<string, unknown>;
  return [{
    power,
    snap: {
      v: 1, t: Math.floor(now), arena: { v: 1, world: 'earth', buildings, mechs, sails: int(ar.sails, 0, 4000) }, store, upgrades,
      fleet: { tier: int(fl.tier, 0, 3), stock }, sails: int(o.sails, 0, 4000), kname: typeof card.kname === 'string' ? card.kname.slice(0, 32) : '',
    },
  }, undefined];
}

/** The attacker's fleet ticket against what their snapshot can fly. */
export function checkFleet(db: GameDb, f: unknown, snapFleet: { tier: number; stock: Record<string, number> } | undefined): RaidPlan['fleet'] | undefined {
  if (!f || typeof f !== 'object' || !snapFleet || snapFleet.tier <= 0) return undefined;
  const o = f as Record<string, unknown>;
  const tier = Math.min(int(o.tier, 0, 3), snapFleet.tier);
  if (tier <= 0) return undefined;
  const stub = { db } as unknown as World;
  const units: { id: string; hp: number }[] = [];
  const per: Record<string, number> = {};
  let cp = 0;
  for (const u of Array.isArray(o.units) ? o.units : []) {
    const x = (u ?? {}) as Record<string, unknown>;
    const id = typeof x.id === 'string' ? x.id : '';
    const def = fleetUnit(stub, id);
    if (!def) continue;
    if ((per[id] ?? 0) + 1 > (snapFleet.stock[id] ?? 0) || (per[id] ?? 0) + 1 > FLEET_CAPS.perId) continue;
    if (def.minTier && tier < def.minTier) continue;
    if (cp + def.cp > tierCp(tier) || units.length >= FLEET_CAPS.entities) continue;
    per[id] = (per[id] ?? 0) + 1;
    cp += def.cp;
    units.push({ id, hp: num(x.hp, 0.05, 1, 1) });
  }
  return units.length > 0 ? { tier, units } : undefined;
}

// ------------------------------------------------------------------------------------------------ the service
export class VersusService {
  constructor(readonly ctx: Ctx) {}

  get io(): Io {
    return this.ctx.io;
  }

  get vid(): string {
    return vidOf(this.ctx.secret, this.ctx.account.uid);
  }

  private now(): number {
    return Math.floor(this.io.now());
  }

  private async profile(vid = this.vid, name = this.ctx.account.name): Promise<Profile | undefined> {
    const [okG, raw] = await this.io.get(PKEY(vid));
    if (!okG) return undefined;
    return normProfile(VL.copy(raw), name);
  }

  private async editProfile(fn: (p: Profile) => boolean | void, vid = this.vid): Promise<Profile | undefined> {
    let out: Profile | undefined;
    const acc = this.ctx.account;
    const okU = await this.io.update(PKEY(vid), (old) => {
      const p = normProfile(old, vid === this.vid ? acc.name : '');
      if (vid === this.vid) p.name = cleanName(this.ctx, acc.name, 'Dawnhold');
      rollSeason(p, this.now());
      const r = fn(p);
      out = p;
      return r === false ? undefined : p;
    });
    return okU ? out : undefined;
  }

  private async editDoc(vid: string, fn: (d: LedgerDoc) => boolean | void): Promise<boolean> {
    return this.io.update(LKEY(vid), (old) => {
      const d = VL.normalize(old);
      return fn(d) === false ? undefined : d;
    });
  }

  private async rank(sid: string, vid: string, score: number): Promise<void> {
    await this.io.setOrdered(VL.seasonStore(sid), vid, score);
  }

  /** Adds CP to someone's season (the attacker's raid, a defence) and their ranking row. */
  private async addCp(vid: string, n: number, f?: (p: Profile) => void, key?: string): Promise<void> {
    const p = await this.editProfile((x) => {
      if (key) {
        if (x.booked.includes(key)) return false;
        x.booked.push(key);
        if (x.booked.length > 64) x.booked.splice(0, x.booked.length - 64);
      }
      x.season.cp += Math.max(0, n);
      f?.(x);
    }, vid);
    if (p) await this.rank(p.season.id, vid, scoreOf(p));
  }

  // ---------------------------------------------------------------------------------------------- session + sync
  async session(): Promise<Reply> {
    const now = this.now();
    const p = await this.editProfile(() => true);
    if (!p) return fail(DOWN, 503);
    const [s0, s1] = VL.seasonBounds(VL.seasonId(now));
    return ok({ vid: this.vid, name: p.name, now, season: { id: VL.seasonId(now), starts: s0, ends: s1 }, ageOk: this.ctx.account.ageDays >= ACCOUNT_AGE_DAYS });
  }

  /**
   * One ledger round: claim `live` and read the entries in ONE transform; drop entries the game has saved as applied;
   * keep the card (directory) and the snapshot current; tell the game about live raids coming in.
   */
  async sync(body: Record<string, unknown>): Promise<Reply> {
    const now = this.now();
    const vid = this.vid;
    if (!(await rateLimit(this.io, `sync:${vid}`, 1))) return fail('Too many requests', 429);
    const job = typeof body.job === 'string' ? body.job.slice(0, 40) : 'game';
    const removed = new Set((Array.isArray(body.removed) ? body.removed : []).filter((x): x is string => typeof x === 'string').slice(0, 400));
    let checked: CheckedSnapshot | undefined;
    let snapWhy: string | undefined;
    if (body.snapshot !== undefined) [checked, snapWhy] = checkSnapshot(this.ctx.db, body.snapshot, now);
    if (snapWhy) this.io.audit?.('snapshot', { vid, why: snapWhy });
    const p = await this.editProfile((x) => {
      if (checked) {
        x.power = checked.power;
        x.snapAt = now;
        if (checked.snap.kname) x.kname = cleanName(this.ctx, checked.snap.kname, x.name);
      }
      x.syncAt = now;
    });
    if (!p) return fail(DOWN, 503);
    if (checked) {
      const okS = await this.io.update(SKEY(vid), () => checked!.snap);
      if (!okS) return fail(DOWN, 503);
      await this.rank(p.season.id, vid, scoreOf(p));
    }
    // Alliance Wars rewards count as earned cosmetics (cards may show them)
    if (this.ctx.alliance?.rewards) {
      const own = await this.ctx.alliance.rewards(this.io, vid).catch(() => [] as string[]);
      const add = own.filter((id) => cosmeticById.has(id) && !p.owned[id]);
      if (add.length > 0) {
        await this.editProfile((x) => {
          for (const id of add) x.owned[id] = true;
        });
        for (const id of add) p.owned[id] = true;
      }
    }
    const wantOn = body.on === true && this.ctx.account.ageDays >= ACCOUNT_AGE_DAYS;
    const tag = this.ctx.alliance ? await this.ctx.alliance.tagOf(this.io, vid).catch(() => undefined) : undefined;
    const card = body.card !== undefined ? cleanCard(this.ctx, { ...(body.card as object), on: wantOn }, p, now, tag) : undefined;
    if (card && body.liveOk === true) card.liveOk = true;
    let got: LedgerEntry[] = [];
    let summary: Record<string, unknown> = {};
    let revenge: [string, { name: string; t: number }][] = [];
    const okU = await this.editDoc(vid, (d) => {
      if (removed.size > 0) VL.removeEntries(d, removed);
      got = VL.claimLoad(d, job, now)[0];
      if (card) {
        // the first time in: the new-player shield
        if (card.on && !d.card?.on && !d.newUntil) d.newUntil = now + SHIELD.newPlayer;
        d.card = card;
      }
      summary = { shieldUntil: d.shieldUntil, newUntil: d.newUntil, ...(d.lord ? { lord: VL.copy(d.lord) } : {}), vassals: VL.copy(d.vassals),
        raidsIn: VL.copy(d.raidsIn) };
      revenge = VL.revengeOpen(d, now);
    });
    if (!okU) return fail(DOWN, 503);
    if (card) {
      if (card.on && !card.private) await this.io.dirPut(DIR, vid, p.power, { card, kname: p.kname }, 3 * 86400);
      else await this.io.dirDel(DIR, vid);
    }
    // live raids coming in for us (the defend window)
    const [okI, inc] = await this.io.mget(`inc:${vid}`);
    const incoming = okI && Array.isArray(inc) ? (inc as { raid: string; name: string; t0: number }[]).filter((r) => now - r.t0 < LIVE.arriveBy) : [];
    const [okR, rk] = await this.io.rankOf(VL.seasonStore(p.season.id), vid);
    return ok({
      now, entries: got, doc: summary, season: { id: p.season.id, cp: p.season.cp, score: scoreOf(p), base: p.season.base, rank: okR ? rk : undefined },
      power: p.power, incoming, ...(snapWhy ? { snapshot: snapWhy } : {}), revenge: revenge.map(([, r]) => r.name),
      owned: Object.keys(p.owned).sort(),
    });
  }

  // ---------------------------------------------------------------------------------------------- the galaxy
  async browse(body: Record<string, unknown>): Promise<Reply> {
    const now = this.now();
    const vid = this.vid;
    if (!(await rateLimit(this.io, `browse:${vid}`, LIMITS.browseCd))) return fail('Wait a moment before searching again', 429);
    const p = await this.profile();
    if (!p) return fail(DOWN, 503);
    const [okD, mine] = await getDoc(this.io, vid);
    if (!okD) return fail(DOWN, 503);
    const [okS, snapRaw] = await this.io.get(SKEY(vid));
    const scanner = okS && snapRaw ? VL.upgradeLvl((snapRaw as CheckedSnapshot['snap']).upgrades, 'long_range_scanners') : 0;
    const rows: { vid: string; card: VersusCard; revenge: boolean }[] = [];
    const seen = new Set<string>([vid]);
    // our lord is always listed, whatever its power (raiding it is how a vassal frees itself); then the revenge targets (48 h)
    const lord = VL.lordActive(mine, now) ? mine.lord!.id : undefined;
    const revenge = [...VL.revengeOpen(mine, now)].map(([rv]) => rv);
    for (const rv of lord ? [lord, ...revenge] : revenge) {
      if (seen.has(rv)) continue;
      const [okR, d] = await getDoc(this.io, rv);
      if (okR && d.card?.on) {
        rows.push({ vid: rv, card: d.card, revenge: revenge.includes(rv) });
        seen.add(rv);
      }
    }
    let wide = false;
    for (const pass of [false, true]) {
      const [lo, hi] = VL.band(p.power, pass, scanner);
      // a random pick from the band: nearest-first would show everyone the same few systems (new players all have power 0)
      const [okR, found] = await this.io.dirSample(DIR, lo, hi, BAND.candidates * 3);
      if (!okR) return fail(DOWN, 503);
      for (const r of found) {
        if (seen.has(r.key)) continue;
        const v = r.value as { card?: VersusCard };
        if (!v.card?.on) continue;
        rows.push({ vid: r.key, card: v.card, revenge: false });
        seen.add(r.key);
      }
      if (rows.length >= BAND.minResults || pass) break;
      wide = true;
    }
    type Out = { card: VersusCard; raidable: boolean; vassal: boolean; revenge: boolean } & Record<string, unknown>;
    const out: Out[] = [];
    for (const r of rows.slice(0, BAND.candidates + 4)) {
      const [okR, d] = await getDoc(this.io, r.vid);
      if (!okR) continue;
      const [can, why, repeat] = VL.checkRaidable(d, now, vid);
      out.push({
        tok: tokenFor(this.ctx.secret, vid, r.vid, now), card: r.card, raidable: can, why: why ?? null, repeat, revenge: r.revenge,
        vassal: VL.isVassal(d, vid, now), shieldUntil: VL.shieldUntil(d), live: VL.isLive(d, now) && d.card?.liveOk === true,
        friend: this.isFriend(r.vid), upset: r.card.power > p.power * CP.upsetRatio,
      });
    }
    // raidable ones first, then the lord and revenge, then the nearest in power
    const far = (t: Out) => Math.abs(t.card.power - p.power);
    out.sort((a, b) => Number(b.raidable) - Number(a.raidable) || Number(b.vassal) - Number(a.vassal) || Number(b.revenge) - Number(a.revenge) || far(a) - far(b));
    return ok({ targets: out, wide, power: p.power });
  }

  private friendVids?: Set<string>;
  private isFriend(vid: string): boolean {
    if (!this.friendVids) this.friendVids = new Set((this.ctx.account.friends ?? []).map((u) => vidOf(this.ctx.secret, u)));
    return this.friendVids.has(vid);
  }

  async scout(body: Record<string, unknown>): Promise<Reply> {
    const now = this.now();
    const vid = this.vid;
    const target = untoken(this.ctx.secret, vid, body.tok, now);
    if (!target) return fail('That rival is out of date: search again');
    if (!(await rateLimit(this.io, `scout:${vid}`, LIMITS.scoutCd))) return fail('Wait a moment before scouting again', 429);
    const [okS, raw] = await this.io.get(SKEY(target));
    const [okD, d] = await getDoc(this.io, target);
    if (!okS || !okD) return fail(DOWN, 503);
    if (!raw || !d.card?.on) return fail("That system isn't in Versus");
    const snap = raw as CheckedSnapshot['snap'];
    const defs: Record<string, number> = {};
    for (const b of snap.arena.buildings) if (['tesla_coil_tower', 'coilgun_turret', 'sonic_emitter', 'emp_mine', 'shield_dome_generator', 'watchtower'].includes(b.id)) defs[b.id] = (defs[b.id] ?? 0) + 1;
    const cap = VL.lootCap(snap.upgrades, this.isFriend(target));
    const [, est] = VL.lootPlan(snap.store, d.pending?.earth, cap, (id) => this.ctx.db.items.get(id)?.cat);
    const vaults = Math.min(RAID.vaults, snap.arena.buildings.filter((b) => this.ctx.db.buildings.get(b.id)?.kind === 'storehouse').length) || 1;
    return ok({ card: d.card, defences: defs, mechs: Math.min(2, snap.arena.mechs.length), sails: snap.arena.sails, upgrades: snap.upgrades,
      lootCap: cap, lootEstimate: est, vaults, live: VL.isLive(d, now) && d.card.liveOk === true });
  }

  // ---------------------------------------------------------------------------------------------- launch
  async launch(body: Record<string, unknown>): Promise<Reply> {
    const now = this.now();
    const vid = this.vid;
    const acc = this.ctx.account;
    const db = this.ctx.db;
    if (acc.ageDays < ACCOUNT_AGE_DAYS) return fail(`Your Zenith.net account must be ${ACCOUNT_AGE_DAYS} days old to raid`);
    const raidId = typeof body.raid === 'string' && /^[A-Za-z0-9_-]{6,48}$/.test(body.raid) ? body.raid : undefined;
    if (!raidId) return fail('Bad raid id');
    const target = untoken(this.ctx.secret, vid, body.tok, now);
    if (!target) return fail('That rival is out of date: search again');
    if (target === vid) return fail("You can't raid yourself");
    const live = body.live === true;
    const [okE, existing] = await this.io.get(RKEY(raidId));
    if (!okE) return fail(DOWN, 503);
    if (existing) {
      const r = existing as RaidRecord;
      return r.atk === vid ? ok({ plan: r.plan, live: r.live, status: r.status }) : fail('Bad raid id');
    }
    const [okA, mine] = await getDoc(this.io, vid);
    const [okSA, atkSnapRaw] = await this.io.get(SKEY(vid));
    const [okSD, defSnapRaw] = await this.io.get(SKEY(target));
    if (!okA || !okSA || !okSD) return fail(DOWN, 503);
    if (!mine.card?.on) return fail('Enter Versus first');
    if (!atkSnapRaw) return fail('Sync your system first');
    if (!defSnapRaw) return fail("That system isn't in Versus");
    const atkSnap = atkSnapRaw as CheckedSnapshot['snap'];
    const defSnap = defSnapRaw as CheckedSnapshot['snap'];
    // launches a day (the service's count)
    let over = false;
    const p = await this.editProfile((x) => {
      const day = VL.dayKey(now);
      if (x.launches.day !== day) x.launches = { day, n: 0 };
      over = x.launches.n >= LIMITS.launchesPerDay;
      if (over) return false;
      x.launches.n++;
    });
    if (!p) return fail(DOWN, 503);
    if (over) return fail(`You can launch ${LIMITS.launchesPerDay} raids a day`);
    const unlaunch = () => this.editProfile((x) => {
      if (x.launches.n > 0) x.launches.n--;
    });
    // the target's doc: raidable? mark the launch (one transform)
    let why: string | undefined;
    let repeated = false;
    let liberation = false;
    let liveNow = false;
    let defCard: VersusCard | undefined;
    let pending: Counts | undefined;
    const okD = await this.editDoc(target, (d) => {
      const [can, w, rep] = VL.checkRaidable(d, now, vid);
      why = w;
      repeated = rep;
      if (!can) return false;
      liveNow = VL.isLive(d, now) && d.card?.liveOk === true;
      if (live && !liveNow) {
        why = "That player isn't online for a live raid";
        return false;
      }
      liberation = VL.isVassal(d, vid, now);
      defCard = VL.copy(d.card);
      pending = VL.copy(d.pending?.earth);
      VL.markLaunch(d, raidId, vid, now);
    });
    if (!okD || why) {
      await unlaunch();
      return fail(okD ? why! : DOWN, okD ? 400 : 503);
    }
    const friend = this.isFriend(target);
    const kit = clampKit(db, body.kit);
    kit.name = p.name;
    const fleet = checkFleet(db, body.fleet, atkSnap.fleet);
    const plan: RaidPlan = {
      v: 1, id: raidId, seed: seedOf(this.ctx.secret, raidId), live, attacker: { name: p.name, power: p.power },
      defender: { name: defCard?.name ?? 'Rival', kname: defCard?.kname ?? 'Rival', power: defCard?.power ?? 0 }, world: 'earth', arena: defSnap.arena,
      atkUpgrades: atkSnap.upgrades, defUpgrades: defSnap.upgrades, online: liveNow, atkSails: Math.min(int(body.sails, 0, 4000), atkSnap.sails),
      ...(fleet ? { fleet } : {}), raiders: [kit], defenders: [],
    };
    const revenge = VL.revengeOpen(mine, now).some(([rv]) => rv === target);
    const war = this.ctx.alliance ? await this.ctx.alliance.warFor(this.io, vid, target, now, liberation).catch(() => undefined) : undefined;
    const rec: RaidRecord = {
      v: 1, id: raidId, atk: vid, def: target, atkName: p.name, defName: defCard?.kname ?? 'Rival', t0: now, live, status: live ? 'lobby' : 'running',
      plan, store: defSnap.store, ctx: { friend, revenge, repeated, upset: (defCard?.power ?? 0) > p.power * CP.upsetRatio, conquer: body.conquer === true, liberation },
      ...(war ? { war } : {}), ...(live ? { relayed: [] } : {}),
    };
    // the defender's pending losses are subtracted from the loot source at the finish (in the transform); keep the hint
    void pending;
    const okR = await this.io.update(RKEY(raidId), (old) => (old ? undefined : rec));
    if (!okR) {
      await this.editDoc(target, (d) => VL.unmarkLaunch(d, raidId, vid, now));
      await unlaunch();
      return fail(DOWN, 503);
    }
    // the open-raid index (upkeep closes raids nobody finished)
    await this.io.dirPut(RAIDS_DIR, raidId, now, { t0: now, live }, RAID.limit + LIVE.lobby + RAID.lockPad + 86400);
    if (live) {
      await this.io.mupdate(`inc:${target}`, (old) => {
        const list = Array.isArray(old) ? (old as { raid: string }[]) : [];
        return [...list.filter((x) => x.raid !== raidId), { raid: raidId, name: p.name, t0: now }].slice(-4);
      }, LIVE.arriveBy + 30);
      this.io.publish(`vs:${target}`, { kind: 'incoming', raid: raidId, name: p.name, t0: now });
    }
    return ok({ plan, live, status: rec.status, lock: RAID.limit + RAID.lockPad });
  }

  // ---------------------------------------------------------------------------------------------- finish (replay + settle)
  /**
   * The raid's input log arrives (async: the attacker; live: the defender's game, the frame host): the service
   * replays it, then settles both ledgers. Idempotent: a second finish answers with the first outcome.
   */
  async finish(body: Record<string, unknown>): Promise<Reply> {
    const now = this.now();
    const vid = this.vid;
    const raidId = typeof body.raid === 'string' ? body.raid : '';
    const [okR, raw] = await this.io.get(RKEY(raidId));
    if (!okR) return fail(DOWN, 503);
    if (!raw) return fail('Unknown raid');
    const rec = raw as RaidRecord;
    const host = rec.live ? rec.def : rec.atk;
    if (vid !== host) return fail('Not your raid to report');
    if (rec.status === 'done' || rec.status === 'cancelled') return ok(this.finishView(rec));
    const log = Array.isArray(body.log) ? body.log.slice(0, 40000) : [];
    return this.settle(rec, log, body.claim, now);
  }

  private finishView(rec: RaidRecord): unknown {
    return { raid: rec.id, status: rec.status, outcome: rec.outcome, loot: rec.loot ?? {}, lootPct: rec.lootPct ?? 0, settled: rec.settled ?? null,
      mismatch: rec.mismatch === true };
  }

  /** Replays and settles a raid (also used to close abandoned raids with what the service has). */
  async settle(rec: RaidRecord, log: unknown[], claim: unknown, now: number): Promise<Reply> {
    const db = this.ctx.db;
    // live: the host's log must contain every raider input it acknowledged, and it may not have sat on raider
    // messages (relayed more than DISPUTE_LAG seconds before its last frame, never acknowledged)
    let disputed = false;
    if (rec.live && Array.isArray(rec.relayed) && rec.relayed.length > 0) {
      const have = new Set(log.map((x) => JSON.stringify((sanitizeInput(x) ?? []).slice(1))));
      const ack = rec.hostAck ?? 0;
      const lastT = rec.hostT ?? now;
      for (const m of rec.relayed) {
        if (m.i >= ack) {
          if (lastT - m.t > DISPUTE_LAG && m.ins.length > 0) disputed = true;
        } else {
          for (const raw of m.ins) {
            const i = sanitizeInput(raw);
            if (i && i[1] === 0 && !have.has(JSON.stringify(i.slice(1)))) disputed = true;
          }
        }
        if (disputed) break;
      }
    }
    const sim = RaidSim.replay(db, rec.plan, log);
    const out = sim.outcome!;
    const c = (claim ?? {}) as Record<string, unknown>;
    const mismatch = typeof c.hash === 'number' && c.hash !== out.hash;
    this.io.audit?.('raid', { raid: rec.id, atk: rec.atk, def: rec.def, live: rec.live, result: out.result, reason: out.reason, breached: out.breached,
      total: out.total, ticks: out.ticks, hash: out.hash, claim: typeof c.hash === 'number' ? c.hash : null, mismatch, disputed, log: log.length });
    if (out.cancelled || disputed) {
      await this.editDoc(rec.def, (d) => VL.unmarkLaunch(d, rec.id, rec.atk, rec.t0));
      await this.editProfile((x) => {
        if (x.launches.day === VL.dayKey(rec.t0) && x.launches.n > 0) x.launches.n--;
      }, rec.atk);
      const doneRec = await this.saveRecord(rec.id, (r) => {
        r.status = 'cancelled';
        r.outcome = { ...out, cancelled: true };
        if (disputed) r.mismatch = true;
      });
      if (!doneRec) return fail(DOWN, 503); // see below: the client retries, every step is idempotent
      // the attacker hears it was called off (their fuel and fleet come home)
      await this.editDoc(rec.atk, (d) => {
        VL.append(d, { id: `${rec.id}:done`, kind: 'raid_done', raid: rec.id, result: 'fail', settle: 'cancelled', from: rec.def, fromName: rec.defName,
          kname: rec.defName, live: rec.live, t: now });
      });
      return ok(this.finishView(doneRec ?? rec));
    }
    const result = out.result;
    const frac = result === 'fail' ? 0 : VL.lootCap(rec.plan.defUpgrades, rec.ctx.friend) * (out.breached / Math.max(1, out.total));
    const lootPct = Math.floor(frac * 1000 + 0.5) / 10;
    // conquest: reserve a vassal slot on the attacker's doc first
    let reserved = false;
    if (result === 'win' && rec.ctx.conquer && !rec.ctx.friend) {
      await this.editDoc(rec.atk, (d) => {
        reserved = VL.reserveVassal(d, rec.def, rec.defName, now);
        return reserved;
      });
    }
    let stored: LedgerEntry | undefined;
    let items: Counts = {};
    const okP = await this.editDoc(rec.def, (d) => {
      [items] = VL.lootPlan(rec.store, d.pending?.earth, frac, (id) => db.items.get(id)?.cat);
      const entry: LedgerEntry = {
        id: `${rec.id}:res`, kind: 'result', raid: rec.id, world: 'earth', items, from: rec.atk, fromName: rec.atkName, result, conquer: reserved,
        lootPct, t: now, ...(rec.live ? { live: true } : {}),
      };
      stored = VL.postResult(d, entry, now)[0];
    });
    if (!okP || !stored) return fail(DOWN, 503);
    const st = stored as LedgerEntry;
    if (reserved && !st.conquered) await this.editDoc(rec.atk, (d) => VL.dropVassal(d, rec.def));
    if (st.liberated) {
      await this.editDoc(rec.atk, (d) => {
        if (d.lord && d.lord.id === rec.def) delete d.lord;
        d.shieldUntil = Math.max(d.shieldUntil || 0, now + SHIELD.liberated);
      });
    }
    // CP (the service's season ranking): the attacker's raid, the defender's defence
    const cp = VL.raidCp({ result, lootPct, upset: rec.ctx.upset, revenge: rec.ctx.revenge, repeated: rec.ctx.repeated, friend: rec.ctx.friend,
      conquered: st.conquered, liberated: st.liberated });
    await this.addCp(rec.atk, cp, (x) => {
      x.season.raids++;
      if (result === 'win') x.season.wins++;
    }, `${rec.id}:a`);
    if (result === 'fail') await this.addCp(rec.def, rec.live ? CP.liveDefend : CP.defend, undefined, `${rec.id}:d`);
    // the attacker's raid_done (their game credits an offline loss's loot, books CP / XP, brings a live fleet home)
    await this.editDoc(rec.atk, (d) => {
      VL.append(d, {
        id: `${rec.id}:done`, kind: 'raid_done', raid: rec.id, world: 'earth', result, lootPct, settle: st.kind as 'loss' | 'loss_settle' | 'defended',
        ...(st.kind === 'loss' && st.items ? { items: VL.copy(st.items) } : {}), ...(st.conquered ? { conquered: true } : {}),
        ...(st.liberated ? { liberated: true } : {}), from: rec.def, fromName: rec.defName, kname: rec.defName, upset: rec.ctx.upset,
        revenge: rec.ctx.revenge, repeated: rec.ctx.repeated, friend: rec.ctx.friend, reserved, t: now, ...(rec.live ? { live: true } : {}),
        ...(out.fleet ? { fleet: out.fleet } : {}), structures: out.structures,
      });
    });
    if (this.ctx.alliance && rec.war) {
      await this.ctx.alliance.award(this.io, rec.war, { raidId: rec.id, atkVid: rec.atk, atkName: rec.atkName, result, breached: out.breached, total: out.total,
        repeated: rec.ctx.repeated }, now).catch(() => undefined);
    }
    const doneRec = await this.saveRecord(rec.id, (r) => {
      r.status = 'done';
      r.outcome = out;
      r.loot = st.kind === 'defended' ? {} : items;
      r.lootPct = lootPct;
      r.settled = { kind: st.kind, ...(st.conquered ? { conquered: true } : {}), ...(st.liberated ? { liberated: true } : {}) };
      if (mismatch) r.mismatch = true;
    });
    // the record turns done last: if that write didn't land, say so (503), so the game retries the finish (each step
    // above is idempotent) instead of the raid staying "running" until upkeep closes it a second time
    if (!doneRec) return fail(DOWN, 503);
    this.io.publish(`vs:${rec.atk}`, { kind: 'inbox' });
    this.io.publish(`vs:${rec.def}`, { kind: 'inbox' });
    return ok(this.finishView(doneRec ?? rec));
  }

  private async saveRecord(id: string, fn: (r: RaidRecord) => void): Promise<RaidRecord | undefined> {
    let out: RaidRecord | undefined;
    const okU = await this.io.update(RKEY(id), (old) => {
      if (!old) return undefined;
      const r = old as RaidRecord;
      fn(r);
      out = r;
      return r;
    });
    if (okU && out && (out.status === 'done' || out.status === 'cancelled')) await this.io.dirDel(RAIDS_DIR, id);
    return okU ? out : undefined;
  }

  /** The defender's game debited a loss_settle: what it really took goes to the attacker as "gain" (clamped to the plan). */
  async settleLoot(body: Record<string, unknown>): Promise<Reply> {
    const vid = this.vid;
    const now = this.now();
    const raidId = typeof body.raid === 'string' ? body.raid : '';
    const [okR, raw] = await this.io.get(RKEY(raidId));
    if (!okR) return fail(DOWN, 503);
    const rec = raw as RaidRecord | undefined;
    if (!rec || rec.def !== vid || rec.status !== 'done') return fail('Unknown raid');
    const planned = rec.loot ?? {};
    const items: Counts = {};
    for (const [id, n] of Object.entries((body.items ?? {}) as Record<string, unknown>)) {
      const cap = planned[id] ?? 0;
      const k = int(n, 0, cap);
      if (k > 0) items[id] = k;
    }
    const okA = await this.editDoc(rec.atk, (d) => {
      VL.append(d, { id: `${rec.id}:gain`, kind: 'gain', raid: rec.id, items, planned: Object.values(planned).reduce((a, b) => a + b, 0), from: vid,
        fromName: rec.defName, t: now });
    });
    if (!okA) return fail(DOWN, 503);
    this.io.publish(`vs:${rec.atk}`, { kind: 'inbox' });
    return ok({ raid: rec.id, items });
  }

  /** A vassal's tribute payout: to the lord's ledger, clamped (2% of each stack of the last snapshot, every 600 s). */
  async tribute(body: Record<string, unknown>): Promise<Reply> {
    const vid = this.vid;
    const now = this.now();
    const seq = int(body.seq, 1, 1e9, 0);
    const [okD, d] = await getDoc(this.io, vid);
    const [okS, snapRaw] = await this.io.get(SKEY(vid));
    if (!okD || !okS) return fail(DOWN, 503);
    if (!d.lord || !(d.lord.untilT > now - 3600)) return ok({ dropped: true });
    const snap = snapRaw as CheckedSnapshot['snap'] | undefined;
    const items: Counts = {};
    for (const [id, n] of Object.entries((body.items ?? {}) as Record<string, unknown>)) {
      const it = this.ctx.db.items.get(id);
      if (!it || LOOT.excludeCats[it.cat]) continue;
      const cap = Math.max(1, Math.floor((snap?.store[id] ?? 0) * TRIBUTE.perPayoutCap * 1.5));
      const k = int(n, 0, cap);
      if (k > 0) items[id] = k;
    }
    let tooSoon = false;
    const p = await this.editProfile((x) => {
      if (seq <= x.trib.seq) {
        tooSoon = true;
        return false;
      }
      if (now - x.trib.t < TRIBUTE.every * 0.8) {
        tooSoon = true;
        return false;
      }
      x.trib = { seq, t: now };
    });
    if (!p) return fail(DOWN, 503);
    if (tooSoon) return ok({ dropped: true });
    const lord = d.lord;
    const okL = await this.editDoc(lord.id, (ld) => {
      VL.append(ld, { id: `${vid}:t${seq}:${lord.untilT}`, kind: 'tribute_in', items, from: vid, fromName: p.name, t: now });
    });
    if (!okL) return fail(DOWN, 503);
    // the lord's CP for tribute is booked by the lord's own game (capped per vassal); the service mirrors it
    await this.addCp(lord.id, CP.tribute);
    return ok({ items });
  }

  // ---------------------------------------------------------------------------------------------- seasons
  async board(body: Record<string, unknown>): Promise<Reply> {
    const vid = this.vid;
    const now = this.now();
    if (!(await rateLimit(this.io, `board:${vid}`, LIMITS.boardCd))) return fail('Wait a moment', 429);
    const sid = typeof body.season === 'string' && /^\d{4}-\d{2}$/.test(body.season) ? body.season : VL.seasonId(now);
    const [okT, top] = await this.io.topOrdered(VL.seasonStore(sid), 100);
    if (!okT) return fail(DOWN, 503);
    const rows: unknown[] = [];
    let i = 0;
    for (const r of top) {
      i++;
      const p = await this.profile(r.key, '');
      rows.push({ rank: i, name: p?.name ?? 'Dawnhold', kname: p?.kname ?? '', score: r.value, me: r.key === vid });
    }
    const [okR, rk] = await this.io.rankOf(VL.seasonStore(sid), vid);
    return ok({ season: sid, rows, me: okR ? rk ?? null : null });
  }

  /** Rewards for a FINISHED season (rank + score -> cosmetic tiers), once. */
  async claim(body: Record<string, unknown>): Promise<Reply> {
    const vid = this.vid;
    const now = this.now();
    const sid = typeof body.season === 'string' && /^\d{4}-\d{2}$/.test(body.season) ? body.season : '';
    if (!sid || VL.seasonBounds(sid)[1] > now) return fail('That season is not over yet');
    const [okR, rk] = await this.io.rankOf(VL.seasonStore(sid), vid);
    const [okT, top] = await this.io.topOrdered(VL.seasonStore(sid), 100000);
    if (!okR || !okT) return fail(DOWN, 503);
    const score = top.find((r) => r.key === vid)?.value ?? 0;
    const tiers = VL.rewardTiers(rk !== undefined && rk <= 100 ? rk : undefined, score);
    const grants = [...new Set(tiers.flatMap((t) => t.grants))].filter((g) => cosmeticById.has(g));
    let already = false;
    const p = await this.editProfile((x) => {
      if (x.claimed[sid]) {
        already = true;
        return false;
      }
      x.claimed[sid] = true;
      for (const g of grants) x.owned[g] = true;
    });
    if (!p) return fail(DOWN, 503);
    return ok({ season: sid, rank: rk ?? null, score, tiers: tiers.map((t) => t.id), grants: already ? [] : grants, already });
  }

  // ---------------------------------------------------------------------------------------------- live raids
  /** The defender's game takes the live raid: its kit joins the plan; its game becomes the frame host. */
  async liveAccept(body: Record<string, unknown>): Promise<Reply> {
    const vid = this.vid;
    const now = this.now();
    const raidId = typeof body.raid === 'string' ? body.raid : '';
    const kit = clampKit(this.ctx.db, body.kit);
    const p = await this.profile();
    kit.name = p?.name ?? kit.name;
    let why: string | undefined;
    const rec = await this.saveRecord(raidId, (r) => {
      if (r.def !== vid || !r.live) {
        why = 'Not your raid';
        return;
      }
      if (now - r.t0 > LIVE.arriveBy) {
        why = 'Too late';
        return;
      }
      if (!r.accepted) {
        r.accepted = true;
        r.plan.defenders = [kit];
        r.status = 'running';
      }
    });
    if (!rec) return fail(DOWN, 503);
    if (why) return fail(why);
    await this.io.mupdate(`inc:${vid}`, (old) => (Array.isArray(old) ? (old as { raid: string }[]).filter((x) => x.raid !== raidId) : undefined), 60);
    this.io.publish(`vs:${rec.atk}`, { kind: 'accepted', raid: raidId });
    return ok({ plan: rec.plan, host: true });
  }

  /** The attacker waits for the defender's game to take the raid (or the window to pass). */
  async livePoll(body: Record<string, unknown>): Promise<Reply> {
    const vid = this.vid;
    const now = this.now();
    const raidId = typeof body.raid === 'string' ? body.raid : '';
    const [okR, raw] = await this.io.get(RKEY(raidId));
    if (!okR) return fail(DOWN, 503);
    const rec = raw as RaidRecord | undefined;
    if (!rec || (rec.atk !== vid && rec.def !== vid)) return fail('Unknown raid');
    if (!rec.accepted && now - rec.t0 > LIVE.abortAfter && rec.status === 'lobby') {
      // the defender's game never took it: called off, nothing happens
      await this.settle(rec, [], undefined, now);
      return ok({ status: 'cancelled' });
    }
    return ok({ status: rec.status, ...(rec.accepted ? { plan: rec.plan } : {}), t0: rec.t0, outcome: rec.outcome ?? null });
  }

  /** Relay: messages to the other side of a live raid (raiders -> host, host -> raiders). */
  async liveSend(body: Record<string, unknown>): Promise<Reply> {
    const vid = this.vid;
    const raidId = typeof body.raid === 'string' ? body.raid : '';
    const msgs = Array.isArray(body.msgs) ? body.msgs.slice(0, 64) : [];
    const [okR, raw] = await this.io.get(RKEY(raidId));
    if (!okR) return fail(DOWN, 503);
    const rec = raw as RaidRecord | undefined;
    if (!rec || !rec.live || (rec.atk !== vid && rec.def !== vid)) return fail('Unknown raid');
    const toHost = vid !== rec.def;
    // after the finish nothing more goes to the host; the host's last frames can still land after its own finish
    // (two requests racing over a real network), and they go on to the raider's mirror, which needs them to end too
    const over = rec.status === 'done' || rec.status === 'cancelled';
    if (over && (toHost || rec.status === 'cancelled')) return ok({ n: 0, over: true });
    const box = `lv:${raidId}:${toHost ? 'h' : 'r'}`;
    if (msgs.some((m) => JSON.stringify(m).length > MSG_MAX)) return fail('Message too large: split it');
    const now = this.now();
    const n = msgs.length > 0 ? await this.io.qpush(box, msgs, RAID.limit + LIVE.lobby + 300) : 0;
    // nothing was relayed: say so, and the game sends the same messages again
    if (msgs.length > 0 && n === 0) return fail(DOWN, 503);
    const kept: { i: number; t: number; ins: unknown[] }[] = [];
    let ack = -1;
    msgs.forEach((m, j) => {
      const o = (m && typeof m === 'object' ? m : {}) as { ins?: unknown; ack?: unknown };
      // the service keeps every raider message it relays (see settle: the host's log must hold them)
      if (toHost) kept.push({ i: n - msgs.length + j, t: now, ins: Array.isArray(o.ins) ? o.ins.slice(0, 64) : [] });
      else if (typeof o.ack === 'number' && Number.isFinite(o.ack)) ack = Math.max(ack, Math.floor(o.ack));
    });
    if (over) return ok({ n, over: true });
    const hostDue = !toHost && (ack > (rec.hostAck ?? -1) || now - (rec.hostT ?? 0) >= HOST_T_EVERY);
    if (kept.length > 0 || hostDue) {
      await this.saveRecord(raidId, (r) => {
        if (kept.length > 0) r.relayed = [...(r.relayed ?? []), ...kept].slice(-20000);
        if (!toHost) {
          r.hostT = now;
          if (ack >= 0) r.hostAck = Math.max(r.hostAck ?? 0, ack);
        }
      });
    }
    return ok({ n });
  }

  /** Relay: messages for me from index `from` (the local node long-polls this; production: Realtime / WebRTC first). */
  async liveRecv(body: Record<string, unknown>): Promise<Reply> {
    const vid = this.vid;
    const raidId = typeof body.raid === 'string' ? body.raid : '';
    const from = int(body.from, 0, 1e7);
    const [okR, raw] = await this.io.get(RKEY(raidId));
    if (!okR) return fail(DOWN, 503);
    const rec = raw as RaidRecord | undefined;
    if (!rec || !rec.live || (rec.atk !== vid && rec.def !== vid)) return fail('Unknown raid');
    this.recvFrom = { box: `lv:${raidId}:${vid === rec.def ? 'h' : 'r'}`, from, status: rec.status };
    return this.liveRecvMore();
  }

  /** What this request's liveRecv checked and reads (one service per request). */
  private recvFrom?: { box: string; from: number; status: string };

  /**
   * The long-poll's re-check after liveRecv in the same request: only the relay list (Redis), not the raid record
   * (Postgres). The status is the one liveRecv saw, so the caller runs liveRecv again now and then.
   */
  async liveRecvMore(): Promise<Reply> {
    const q = this.recvFrom;
    if (!q) return fail('Unknown raid');
    const [okQ, list] = await this.io.qread(q.box, q.from);
    if (!okQ) return fail(DOWN, 503);
    return ok({ msgs: list, next: q.from + list.length, status: q.status });
  }

  // ---------------------------------------------------------------------------------------------- upkeep
  /** Abandoned raids (no finish within the lock) are closed: async with an empty log (the leader never moved), live called off. */
  async closeAbandoned(raidId: string): Promise<Reply> {
    const now = this.now();
    const [okR, raw] = await this.io.get(RKEY(raidId));
    if (!okR || !raw) return fail('Unknown raid');
    const rec = raw as RaidRecord;
    if (rec.status === 'done' || rec.status === 'cancelled') return ok(this.finishView(rec));
    const limit = rec.t0 + (rec.live ? LIVE.lobby : RAID.approach) + RAID.limit + RAID.lockPad;
    if (now < limit) return fail('Still running');
    return this.settle(rec, [], undefined, now);
  }

  async alliance(body: Record<string, unknown>): Promise<Reply> {
    const al = this.ctx.alliance;
    if (!al) return fail('Alliance Wars are not on this server');
    const p = await this.profile();
    if (!p) return fail(DOWN, 503);
    const vid = this.vid;
    const now = this.now();
    const action = typeof body.action === 'string' ? body.action : '';
    let args = Array.isArray(body.args) ? body.args : [];
    if (action === 'invite') {
      // the game names a galaxy target by its token; the alliance layer wants the vid and the card's name
      const target = untoken(this.ctx.secret, vid, args[0], now);
      if (!target) return fail('That rival is out of date: search again');
      const [okD, d] = await getDoc(this.io, target);
      if (!okD) return fail(DOWN, 503);
      if (!d.card?.on) return fail("That system isn't in Versus");
      args = [{ vid: target, name: d.card.name }];
    }
    const r = await al.request({
      io: this.io, me: { vid, name: p.name, power: p.power }, tok: (t) => tokenFor(this.ctx.secret, vid, t, now),
      untok: (t) => untoken(this.ctx.secret, vid, t, now), ...(this.ctx.filter ? { filter: this.ctx.filter } : {}), ...(this.ctx.dev ? { dev: true } : {}),
    }, action, args);
    return r.ok ? ok(r.value) : fail(r.error ?? 'Failed');
  }
}

/**
 * Upkeep (a cron every few minutes in production; a timer on the local node): closes raids nobody finished once
 * their lock is over (async: an empty log, a failed raid; live: called off), and runs the Alliance Wars round.
 */
export async function upkeep(o: { io: Io; db: GameDb; secret: string; alliance?: AllianceHooks; owner: string }): Promise<{ closed: string[]; alliance?: unknown }> {
  const now = Math.floor(o.io.now());
  const svc = new VersusService({ io: o.io, db: o.db, secret: o.secret, account: { uid: 'system:upkeep', name: 'Upkeep', ageDays: 0 },
    ...(o.alliance ? { alliance: o.alliance } : {}) });
  const closed: string[] = [];
  const [okR, rows] = await o.io.dirRange(RAIDS_DIR, 0, now - (RAID.approach + RAID.limit + RAID.lockPad), 0, 200);
  if (okR) {
    for (const r of rows) {
      const res = await svc.closeAbandoned(r.key);
      if (res.ok) closed.push(r.key);
      else if (res.error === 'Unknown raid') await o.io.dirDel(RAIDS_DIR, r.key);
    }
  }
  const alliance = o.alliance?.tick ? await o.alliance.tick(o.io, now, o.owner).catch(() => undefined) : undefined;
  return { closed, ...(alliance !== undefined ? { alliance } : {}) };
}

/** Route table: path -> handler (POST JSON bodies). */
export const ROUTES: Record<string, (s: VersusService, body: Record<string, unknown>) => Promise<Reply>> = {
  session: (s) => s.session(),
  sync: (s, b) => s.sync(b),
  browse: (s, b) => s.browse(b),
  scout: (s, b) => s.scout(b),
  launch: (s, b) => s.launch(b),
  finish: (s, b) => s.finish(b),
  settle: (s, b) => s.settleLoot(b),
  tribute: (s, b) => s.tribute(b),
  board: (s, b) => s.board(b),
  claim: (s, b) => s.claim(b),
  'live/accept': (s, b) => s.liveAccept(b),
  'live/poll': (s, b) => s.livePoll(b),
  'live/send': (s, b) => s.liveSend(b),
  'live/recv': (s, b) => s.liveRecv(b),
  close: (s, b) => s.closeAbandoned(typeof b.raid === 'string' ? b.raid : ''),
  alliance: (s, b) => s.alliance(b),
};

export { REWARD_TIERS, LIMITS, type RaidKit };
