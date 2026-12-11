// Versus pure logic (the Roblox edition's Shared/VersusLogic): seasons, power and season score, bands, conquest points,
// loot plans, clamped debits, and the ledger-doc transforms the server applies inside one transaction per doc. No I/O,
// no clock, no randomness: every function edits only the doc it is given (a transaction may run a transform more than
// once) and returns what the caller acts on AFTER the write commits. Shared by the game (src/sim/versus.ts), the local
// Versus node (tools/versus-local.mjs) and the Zenith.net server draft (server/zenith-versus).
//
// Port: player ids are opaque Versus ids (strings, `vid`), never account ids; times are unix seconds.
import {
  BAND, CP, LIMITS, LIVE, LOOT, POWER, PVP, RAID, REWARD_TIERS, SHIELD, TRIBUTE, UPGRADE_GROWTH, upgradeById, type RewardTier,
} from './versusdefs';

export type Counts = Record<string, number>;

export function copy<T>(t: T): T {
  return t === undefined ? t : (JSON.parse(JSON.stringify(t)) as T);
}

// ------------------------------------------------------------------------------------------------ calendar (UTC)
/** days since 1970-01-01 for a civil date (Howard Hinnant's algorithm) */
export function daysFromCivil(y: number, m: number, d: number): number {
  y = m <= 2 ? y - 1 : y;
  const era = Math.floor((y >= 0 ? y : y - 399) / 400);
  const yoe = y - era * 400;
  const mp = (m + 9) % 12;
  const doy = Math.floor((153 * mp + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

export function civilFromDays(z: number): [number, number, number] {
  z += 719468;
  const era = Math.floor((z >= 0 ? z : z - 146096) / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const y = yoe + era * 400;
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  return [m <= 2 ? y + 1 : y, m, d];
}

export const dayKey = (t: number): number => Math.floor(t / 86400);
export const endOfDay = (t: number): number => (Math.floor(t / 86400) + 1) * 86400;

/** Season id = the UTC month: "2026-12". */
export function seasonId(t: number): string {
  const [y, m] = civilFromDays(Math.floor(t / 86400));
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}`;
}

/** [starts, ends) of a season, unix seconds. */
export function seasonBounds(id: string): [number, number] {
  const mt = /^(\d+)-(\d+)$/.exec(id);
  const yy = mt ? Number(mt[1]) : 1970;
  const mm = mt ? Number(mt[2]) : 1;
  const starts = daysFromCivil(yy, mm, 1) * 86400;
  const ny = mm === 12 ? yy + 1 : yy;
  const nm = mm === 12 ? 1 : mm + 1;
  return [starts, daysFromCivil(ny, nm, 1) * 86400];
}

/** The ranking key of a season ("VS_Season_2026_12"). */
export function seasonStore(id: string): string {
  return `VS_Season_${id.replace(/-/g, '_')}`;
}

// ------------------------------------------------------------------------------------------------ power and score
export interface PowerArgs {
  /** completed techs with their arc */
  techs: { arc?: number }[];
  /** building levels */
  levels: number[];
  upgrades?: Record<string, number>;
  suit?: { tier: number; modules: number };
}

/** VersusLogic.power: 5 + min(arc, 20) per tech, 3 per building level above 1 (cap 900), 25 per upgrade level, the suit. */
export function power(args: PowerArgs): number {
  let p = 0;
  for (const t of args.techs) p += POWER.techBase + Math.min(typeof t.arc === 'number' ? t.arc : 1, POWER.arcCap);
  let lv = 0;
  for (const l of args.levels) if (typeof l === 'number' && l > 1) lv += (l - 1) * POWER.perBuildingLvl;
  p += Math.min(lv, POWER.buildingCap);
  for (const [id, n] of Object.entries(args.upgrades ?? {})) {
    if (upgradeById.has(id) && typeof n === 'number') p += Math.max(0, n) * POWER.perUpgrade;
  }
  const s = args.suit;
  if (s) p += (s.tier || 0) * POWER.suitTier + (s.modules || 0) * POWER.suitModule;
  return Math.floor(p);
}

export function seasonScore(powerNow: number, base: number, cp: number): number {
  return Math.floor(Math.max(0, powerNow - base) + Math.max(0, cp));
}

/** The power band [lo, hi] for matchmaking (wide when too few rivals; Long-Range Scanners widen it). */
export function band(p: number, wide = false, scannerLvl = 0): [number, number] {
  const extra = (scannerLvl || 0) * (upgradeById.get('long_range_scanners')?.per ?? 0);
  const lo = (wide ? BAND.wideLo : BAND.lo) - extra;
  const hi = (wide ? BAND.wideHi : BAND.hi) + extra;
  return [Math.max(0, Math.floor(p * lo)), Math.ceil(p * hi + 1)];
}

export interface RaidCpCtx {
  result: 'win' | 'partial' | 'fail';
  lootPct?: number;
  upset?: boolean;
  revenge?: boolean;
  repeated?: boolean;
  friend?: boolean;
  conquered?: boolean;
  liberated?: boolean;
}

/** Conquest points for a finished raid. */
export function raidCp(ctx: RaidCpCtx): number {
  if (ctx.friend || ctx.result === 'fail') return 0;
  let cp = ctx.result === 'win' ? CP.win : CP.partial;
  if (ctx.upset) cp += CP.upset;
  cp += Math.min(CP.lootMax, Math.floor((ctx.lootPct ?? 0) / 2) * CP.lootPer2pct);
  if (ctx.revenge) cp += CP.revenge;
  if (ctx.conquered) cp += CP.conquer;
  if (ctx.liberated) cp += CP.liberate;
  if (ctx.repeated) cp = Math.floor(cp * CP.repeatMult);
  return cp;
}

/** Reward tiers reached: rank (undefined = not in the top page) and final score. */
export function rewardTiers(rank: number | undefined, score: number): RewardTier[] {
  return REWARD_TIERS.filter((t) => (t.rank !== undefined && rank !== undefined && rank <= t.rank) || (t.score !== undefined && score >= t.score));
}

// ------------------------------------------------------------------------------------------------ upgrades
export function upgradeCost(id: string, level: number): Counts | undefined {
  const u = upgradeById.get(id);
  if (!u || level >= u.max) return undefined;
  const out: Counts = {};
  for (const [item, n] of Object.entries(u.cost)) out[item] = Math.ceil(n * UPGRADE_GROWTH ** level);
  return out;
}

/** An upgrade level from a levels table, clamped to the upgrade's range. */
export function upgradeLvl(t: Record<string, number> | undefined, id: string): number {
  const n = t && typeof t[id] === 'number' ? t[id]! : 0;
  const u = upgradeById.get(id);
  return Math.min(Math.max(Math.floor(Number.isFinite(n) ? n : 0), 0), u ? u.max : 0);
}

/** The loot cap against a defender (their Vault Seals level), or the friends' cap. */
export function lootCap(defUpgrades: Record<string, number> | undefined, friend = false): number {
  if (friend) return LOOT.friendCap;
  const seals = upgradeLvl(defUpgrades, 'vault_seals');
  return Math.max(LOOT.minCap, LOOT.cap - seals * (upgradeById.get('vault_seals')?.per ?? 0));
}

export type PvpKind = 'melee' | 'throw' | 'area' | 'suit';

/** Live raids: damage one player does to a rival player (0 for a bad kind or side). */
export function pvpDamage(base: number, kind: PvpKind, side: 'raid' | 'def', atkUp?: Record<string, number>, defUp?: Record<string, number>): number {
  const k = PVP[kind];
  if (typeof k !== 'number' || !(base > 0)) return 0;
  let n = base * PVP.scale * k;
  const per = (id: string) => upgradeById.get(id)?.per ?? 0;
  if (side === 'raid') {
    n *= (1 + upgradeLvl(atkUp, 'strike_doctrine') * per('strike_doctrine')) / (1 + upgradeLvl(defUp, 'bulwark_plating') * per('bulwark_plating'));
  } else if (side === 'def') {
    n *= 1 + upgradeLvl(defUp, 'turret_calibration') * per('turret_calibration');
  } else {
    return 0;
  }
  return n;
}

// ------------------------------------------------------------------------------------------------ loot and debits
/**
 * VersusLogic.lootPlan: the per-item floor of frac x (stored - pending), stacks under minStack skipped, excluded
 * categories never taken, at most maxTypes item types (biggest first, then id). `cats` gives an item's category
 * (undefined = unknown item: never taken).
 */
export function lootPlan(store: Counts, pending: Counts | undefined, frac: number, cats: (id: string) => string | undefined): [Counts, number] {
  const rows: { id: string; n: number }[] = [];
  if (frac > 0) {
    for (const id of Object.keys(store).sort()) {
      const n = store[id];
      const cat = cats(id);
      if (typeof n !== 'number' || cat === undefined || LOOT.excludeCats[cat]) continue;
      const have = n - (pending?.[id] ?? 0);
      if (have >= LOOT.minStack) {
        const take = Math.floor(have * frac);
        if (take > 0) rows.push({ id, n: take });
      }
    }
  }
  rows.sort((a, b) => (a.n !== b.n ? b.n - a.n : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const out: Counts = {};
  let total = 0;
  for (let i = 0; i < rows.length && i < LOOT.maxTypes; i++) {
    out[rows[i]!.id] = rows[i]!.n;
    total += rows[i]!.n;
  }
  return [out, total];
}

/** Debits planned items from a live store, clamped at what is there. Returns the applied amounts and planned / applied totals. */
export function applyDebit(store: Counts, items: Counts): [Counts, number, number] {
  const applied: Counts = {};
  let planned = 0;
  let got = 0;
  for (const id of Object.keys(items).sort()) {
    const n = items[id]!;
    if (typeof n !== 'number' || !(n > 0)) continue;
    planned += n;
    const take = Math.min(n, store[id] ?? 0);
    if (take > 0) {
      store[id] = (store[id] ?? 0) - take;
      if (store[id]! <= 0) delete store[id];
      applied[id] = take;
      got += take;
    }
  }
  return [applied, planned, got];
}

// ------------------------------------------------------------------------------------------------ the ledger doc
export type EntryKind = 'result' | 'loss' | 'loss_settle' | 'defended' | 'gain' | 'raid_done' | 'tribute_in';

/** A ledger entry (on a doc: what the owner's game applies to its Dawnhold). */
export interface LedgerEntry {
  id: string;
  kind: EntryKind;
  raid?: string;
  world?: string;
  items?: Counts;
  /** the poster's Versus id (opaque) and display name */
  from: string;
  fromName: string;
  t?: number;
  result?: 'win' | 'partial' | 'fail';
  lootPct?: number;
  conquer?: boolean;
  conquered?: boolean;
  liberated?: boolean;
  planned?: number;
  live?: boolean;
  /** raid_done: how the defender's side settled (loss = credited now, loss_settle = loot comes as a gain; cancelled = a
   *  live raid nobody arrived for, or a disputed one: nothing happened, the fuel and fleet come home) */
  settle?: 'loss' | 'loss_settle' | 'defended' | 'cancelled';
  /** raid_done: the defender's kingdom name and the CP context */
  kname?: string;
  upset?: boolean;
  revenge?: boolean;
  repeated?: boolean;
  friend?: boolean;
  reserved?: boolean;
  /** raid_done: the fleet report (fleet.ts FleetReport) */
  fleet?: unknown;
  /** raid_done: the raid's structures destroyed and season XP for the log */
  structures?: number;
}

/** The public galaxy card. */
export interface VersusCard {
  on: boolean;
  name: string;
  kname: string;
  power: number;
  score: number;
  season: string;
  def: { turrets: number; domes: number; mines: number; towers: number; mechs: number; drones: number };
  worlds: Record<string, number>;
  title?: string;
  star?: string;
  banner?: string;
  t: number;
  /** Alliance Wars tag */
  atag?: string;
  /** hidden from the Observatory */
  private?: boolean;
  /** this game takes live raids now (online, in Versus, not busy) */
  liveOk?: boolean;
}

export interface LedgerDoc {
  v: 1;
  card?: VersusCard;
  live?: { job: string; t: number };
  shieldUntil: number;
  newUntil: number;
  pending: Record<string, Counts>;
  entries: LedgerEntry[];
  lord?: { id: string; name: string; untilT: number };
  vassals: Record<string, { name: string; untilT: number }>;
  conqueredAt: Record<string, number>;
  recent: Record<string, number[]>;
  raidsIn: { day: number; n: number };
  raid?: { id: string; by: string; t: number };
  posted?: Record<string, { kind: EntryKind; t: number; items?: Counts; conquered?: boolean; liberated?: boolean }>;
  /** port: revenge targets live on the doc (the source kept them in the kingdom save): vid -> {name, t} */
  revenge?: Record<string, { name: string; t: number }>;
}

export function newDoc(): LedgerDoc {
  return { v: 1, shieldUntil: 0, newUntil: 0, pending: {}, entries: [], vassals: {}, conqueredAt: {}, recent: {}, raidsIn: { day: 0, n: 0 } };
}

export function normalize(doc: unknown): LedgerDoc {
  if (typeof doc !== 'object' || doc === null) return newDoc();
  const d = doc as Partial<LedgerDoc>;
  const base = newDoc() as unknown as Record<string, unknown>;
  for (const [k, v] of Object.entries(base)) if ((d as Record<string, unknown>)[k] === undefined) (d as Record<string, unknown>)[k] = v;
  return d as LedgerDoc;
}

export function isLive(doc: LedgerDoc | undefined, now: number): boolean {
  const l = doc?.live;
  return !!l && typeof l.t === 'number' && now - l.t < LIMITS.liveFresh;
}

export function shieldUntil(doc: LedgerDoc): number {
  return Math.max(doc.shieldUntil || 0, doc.newUntil || 0);
}

export function lordActive(doc: LedgerDoc, now: number): boolean {
  return !!doc.lord && (doc.lord.untilT || 0) > now;
}

/** `id` is this system's CURRENT vassal: it may raid this lord through any shield and the received-per-day cap. */
export function isVassal(doc: LedgerDoc, id: string, now: number): boolean {
  const v = doc.vassals?.[id];
  return !!v && (v.untilT || 0) > now;
}

export function vassalCount(doc: LedgerDoc, now: number): number {
  let n = 0;
  for (const v of Object.values(doc.vassals ?? {})) if ((v.untilT || 0) > now) n++;
  return n;
}

export function hasEntry(doc: LedgerDoc, id: string): LedgerEntry | undefined {
  return (doc.entries ?? []).find((e) => e.id === id);
}

/** Idempotent append; false when the id is already there. */
export function append(doc: LedgerDoc, entry: LedgerEntry): boolean {
  if (hasEntry(doc, entry.id)) return false;
  doc.entries.push(entry);
  return true;
}

export function addPending(doc: LedgerDoc, world: string, items: Counts, sign: number): void {
  doc.pending ??= {};
  const w = doc.pending[world] ?? {};
  for (const id of Object.keys(items).sort()) {
    const v = (w[id] ?? 0) + items[id]! * sign;
    if (v > 0) w[id] = v;
    else delete w[id];
  }
  if (Object.keys(w).length > 0) doc.pending[world] = w;
  else delete doc.pending[world];
}

/** The owner's game on load and on every sync: claims `live` and reads the entries in the same transaction. */
export function claimLoad(doc: LedgerDoc, job: string, now: number): [LedgerEntry[], Record<string, Counts>] {
  doc.live = { job, t: now };
  return [copy(doc.entries ?? []), copy(doc.pending ?? {})];
}

export function releaseLive(doc: LedgerDoc, job: string): boolean {
  if (doc.live && doc.live.job === job) {
    delete doc.live;
    return true;
  }
  return false;
}

/** Removes applied entries; a removed "loss" stops counting in `pending`. */
export function removeEntries(doc: LedgerDoc, ids: Set<string>): number {
  const keep: LedgerEntry[] = [];
  let n = 0;
  for (const e of doc.entries ?? []) {
    if (ids.has(e.id)) {
      n++;
      if (e.kind === 'loss' && typeof e.world === 'string' && e.items) addPending(doc, e.world, e.items, -1);
    } else {
      keep.push(e);
    }
  }
  doc.entries = keep;
  return n;
}

function recentList(doc: LedgerDoc, attackerId: string, now: number): number[] {
  doc.recent ??= {};
  const out = (doc.recent[attackerId] ?? []).filter((t) => now - t < 86400);
  if (out.length > 0) doc.recent[attackerId] = out;
  else delete doc.recent[attackerId];
  return out;
}

/** Can `attackerId` launch on this doc now? [ok, reason, repeated] */
export function checkRaidable(doc: LedgerDoc, now: number, attackerId: string): [boolean, string | undefined, boolean] {
  const card = doc.card;
  if (!card || !card.on) return [false, "That system isn't in Versus", false];
  const liberating = isVassal(doc, attackerId, now);
  if (!liberating && shieldUntil(doc) > now) return [false, 'That system is shielded', false];
  const ri = doc.raidsIn ?? { day: 0, n: 0 };
  if (!liberating && ri.day === dayKey(now) && (ri.n || 0) >= LIMITS.receivedPerDay) return [false, 'That system has been raided enough today', false];
  const r = doc.raid;
  if (r && r.by !== attackerId && now - (r.t || 0) < RAID.limit + RAID.lockPad) return [false, 'Someone else is raiding that system', false];
  const recent = recentList(doc, attackerId, now);
  if (recent.length >= LIMITS.perTarget24h) return [false, 'You raided that system twice in the last 24 hours', false];
  return [true, undefined, recent.length >= 1];
}

export function markLaunch(doc: LedgerDoc, raidId: string, attackerId: string, now: number): void {
  doc.raid = { id: raidId, by: attackerId, t: now };
  const list = recentList(doc, attackerId, now);
  list.push(now);
  doc.recent[attackerId] = list;
}

/** Undoes markLaunch (a launch that never started): no raid mark, and it does not count towards the 24 h limit. */
export function unmarkLaunch(doc: LedgerDoc, raidId: string, attackerId: string, markT: number): void {
  if (doc.raid && doc.raid.id === raidId) delete doc.raid;
  const list = doc.recent?.[attackerId];
  if (list) {
    const i = list.indexOf(markT);
    if (i >= 0) list.splice(i, 1);
    if (list.length === 0) delete doc.recent[attackerId];
  }
}

const MAX_POSTED = 40;
const MAX_ENTRIES = 60;

/**
 * VersusLogic.postResult: a raid result on the DEFENDER's doc. The kind is decided here from the committed `live`:
 * live -> "loss_settle" (the defender's game debits and sends the actual amounts back), offline -> "loss" (added to
 * pending, the attacker is credited at once). A failed raid posts "defended". Idempotent (also after removal, through
 * `posted`). Returns the entry as stored and whether it was already there.
 */
export function postResult(doc: LedgerDoc, entry: LedgerEntry, now: number): [LedgerEntry, boolean] {
  const old = hasEntry(doc, entry.id);
  if (old) return [old, true];
  doc.posted ??= {};
  const was = doc.posted[entry.id];
  if (was) {
    const again = copy(entry);
    again.kind = was.kind;
    if (was.items) again.items = copy(was.items);
    else delete again.items;
    if (was.conquered) again.conquered = true;
    else delete again.conquered;
    if (was.liberated) again.liberated = true;
    else delete again.liberated;
    delete again.conquer;
    return [again, true];
  }
  const e = copy(entry);
  if (e.result === 'fail') {
    e.kind = 'defended';
    delete e.items;
    doc.shieldUntil = Math.max(doc.shieldUntil || 0, now + SHIELD.afterFail);
  } else {
    e.kind = isLive(doc, now) ? 'loss_settle' : 'loss';
    if (e.kind === 'loss' && typeof e.world === 'string' && e.items) addPending(doc, e.world, e.items, 1);
    doc.shieldUntil = Math.max(doc.shieldUntil || 0, now + SHIELD.afterLoot);
  }
  // raids received today (3 = a shield until the end of the UTC day)
  const day = dayKey(now);
  let ri = doc.raidsIn ?? { day, n: 0 };
  if (ri.day !== day) ri = { day, n: 0 };
  ri.n += 1;
  doc.raidsIn = ri;
  if (ri.n >= LIMITS.receivedPerDay) doc.shieldUntil = Math.max(doc.shieldUntil, endOfDay(now));
  // conquest (a win on a system without an active lord; the attacker reserved a vassal slot first)
  if (e.conquer && e.result === 'win' && !lordActive(doc, now)) {
    doc.lord = { id: e.from, name: e.fromName, untilT: now + TRIBUTE.hours * 3600 };
    e.conquered = true;
  }
  delete e.conquer;
  // liberation: the raider was this system's vassal
  if (e.result !== 'fail' && doc.vassals?.[e.from]) {
    delete doc.vassals[e.from];
    e.liberated = true;
  }
  // port: revenge is kept on the doc (48 h)
  doc.revenge ??= {};
  doc.revenge[e.from] = { name: e.fromName, t: now };
  if (doc.raid && doc.raid.id === e.raid) delete doc.raid;
  e.t ??= now;
  doc.entries.push(e);
  doc.posted[e.id] = { kind: e.kind, t: now, ...(e.kind === 'loss' && e.items ? { items: copy(e.items) } : {}),
    ...(e.conquered ? { conquered: true } : {}), ...(e.liberated ? { liberated: true } : {}) };
  const ids = Object.keys(doc.posted);
  if (ids.length > MAX_POSTED) {
    let oldest: string | undefined;
    let oldT = Infinity;
    for (const id of ids.sort()) {
      const t = doc.posted[id]!.t || 0;
      if (t < oldT) {
        oldest = id;
        oldT = t;
      }
    }
    if (oldest) delete doc.posted[oldest];
  }
  while (doc.entries.length > MAX_ENTRIES) {
    // never drop an unapplied loss: the oldest other entry goes first
    const drop = doc.entries.findIndex((x) => x.kind !== 'loss' && x.kind !== 'loss_settle');
    if (drop < 0) break;
    doc.entries.splice(drop, 1);
  }
  return [e, false];
}

/** On the attacker's own doc before a conquest: reserve a vassal slot (max 3 active, not the same system within 7 days). */
export function reserveVassal(doc: LedgerDoc, vassalId: string, name: string, now: number): boolean {
  doc.vassals ??= {};
  doc.conqueredAt ??= {};
  const last = doc.conqueredAt[vassalId] ?? 0;
  if (now - last < LIMITS.reconquerDays * 86400) return false;
  if (vassalCount(doc, now) >= LIMITS.vassals) return false;
  doc.vassals[vassalId] = { name, untilT: now + TRIBUTE.hours * 3600 };
  doc.conqueredAt[vassalId] = now;
  return true;
}

export function dropVassal(doc: LedgerDoc, vassalId: string, keepHistory = false): void {
  delete doc.vassals?.[vassalId];
  if (!keepHistory) delete doc.conqueredAt?.[vassalId];
}

/** Revenge targets still open (48 h), as the doc keeps them. */
export function revengeOpen(doc: LedgerDoc, now: number): [string, { name: string; t: number }][] {
  return Object.entries(doc.revenge ?? {}).filter(([, r]) => now - r.t < BAND.revengeHours * 3600).sort((a, b) => (a[0] < b[0] ? -1 : 1));
}

/** Live raids: is this raid plan still in time for its defender? */
export function liveInTime(t0: number, now: number): boolean {
  return now - t0 <= LIVE.arriveBy;
}

/**
 * VersusLogic.liveCheck, the defender's game: is this raid plan for us, still in time, and held by its attacker's
 * lock? (The source's liveRoute picked a Roblox server; here the defender's own game is the lockstep host.)
 */
export function liveCheck(rp: { raid?: string; by?: string; def?: string; t0?: number } | undefined,
  lock: { raid?: string; by?: string } | undefined, ownId: string, now: number): [boolean, string | undefined] {
  if (!rp || typeof rp.raid !== 'string') return [false, 'no raid plan'];
  if (rp.def !== ownId) return [false, 'not our raid'];
  if (now - (rp.t0 ?? 0) > LIVE.arriveBy) return [false, 'too late'];
  if (!lock || lock.raid !== rp.raid || lock.by !== rp.by) return [false, 'the raid lock is gone'];
  return [true, undefined];
}
