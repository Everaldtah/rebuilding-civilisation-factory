// Versus, the game's side (the Roblox edition's Services/Versus, the parts that touch the kingdom save): opting in and
// out, the public card and the defender snapshot the Versus service keeps, power and the season, Stellar Upgrades
// (bought with items from Earth's storehouse only), cosmetics, the raider's kit, launching (fuel, the Hangar fleet)
// and finishing a raid, applying ledger entries (losses, loot, results, tribute) exactly once, tribute while
// conquered, the season XP log and the OUTBOX: everything sent to the service is saved here first and re-sent until
// acknowledged (posts are idempotent by id). The network is src/net/versus.ts; the raid itself is raid.ts.
//
// Port: the source's game server held the save lock and wrote other players' ledgers itself; here every save is a
// player's own file, so the Versus service (Zenith.net, server/zenith-versus) does all cross-player writes and
// replays raids to verify them. This module never reads the clock: commands carry `now` (unix seconds), and the time
// between syncs is counted in sim ticks (vsNow). No paid items: nothing here is sold, nothing paid counts.
import type { Counts } from '../data/types';
import { embark, disembark, fleetTier, settleHome, type FleetReport } from './fleet';
import { bagCount, bagSlots, bagTake, storeAdd, storeCount, storeTake, itemName, store as storeOf } from './inventory';
import { kitCap, perkBag } from './perks';
import { maxHp, armorOf, bestWeapon } from './combat';
import { mod } from './mods';
import { suitView } from './suit';
import { swarmCounts } from './dyson';
import { arenaFromBuildings, clampKit, type ArenaSnap, type RaidKit, type RaidOutcome, type RaidPlan } from './raid';
import {
  ACCOUNT_AGE_DAYS, CP, HOME_WORLD, LIMITS, LOOT, RAID, RAID_FUEL, SHIELD, TRIBUTE, UNLOCK_CHAPTER, UPGRADES, XP, cosmeticById, upgradeById,
} from './versusdefs';
import * as VL from './versuslogic';
import type { LedgerEntry, VersusCard } from './versuslogic';
import { notify, type World } from './world';
import type { Result, VersusLogRow, VersusOutbox, VersusState } from './types';

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = (error: string): Result<never> => ({ ok: false, error });
const APPLIED_RING = 200;
const LOG_MAX = 40;
const XP_RING = 200;

// ------------------------------------------------------------------------------------------------ state
export function newVersusState(): VersusState {
  return {
    v: 1, on: false, entered: false, joinedAt: 0, applied: [], credited: {}, outbox: {}, upgrades: {},
    season: { id: '', base: 0, cp: 0, raids: 0, wins: 0, structures: 0, xp: 0 }, history: [], claimed: {},
    cosmetics: { owned: {}, equip: {} }, launches: { day: 0, n: 0 }, log: [], lifetime: { cp: 0, wins: 0, defends: 0, conquests: 0 },
    tribute: { seq: 0, cpFrom: {}, acc: 0 }, xpKeys: [], syncT: 0, syncTick: 0,
  };
}

/** The Versus record, created on first use. */
export function vs(w: World): VersusState {
  let v = w.state.versus;
  if (!v) {
    v = newVersusState();
    w.state.versus = v;
  }
  return v;
}

/** Unix seconds now, as far as the sim knows: the last sync's time plus the sim seconds since. */
export function vsNow(w: World): number {
  const v = w.state.versus;
  if (!v || !v.syncT) return 0;
  return v.syncT + Math.max(0, w.state.tick - v.syncTick) / w.db.hz;
}

export function versusUnlocked(w: World): boolean {
  return w.state.story.done[UNLOCK_CHAPTER] === true;
}

/** In Versus now (opted in, and an opt-out not yet due). */
export function vsActive(w: World, now: number): boolean {
  const v = w.state.versus;
  return !!v && v.on && !(v.optOutAt !== undefined && now >= v.optOutAt);
}

function log(w: World, row: Omit<VersusLogRow, 't'>, now: number): void {
  const v = vs(w);
  v.log.unshift({ t: Math.floor(now), ...row });
  if (v.log.length > LOG_MAX) v.log.length = LOG_MAX;
}

/** A season XP event (once per key). This edition sells no pass: XP only feeds the season log and the card. */
export function vsXp(w: World, event: string, key: string): number {
  const v = vs(w);
  const n = XP[event] ?? 0;
  if (n <= 0 || v.xpKeys.includes(key)) return 0;
  v.xpKeys.push(key);
  if (v.xpKeys.length > XP_RING) v.xpKeys.splice(0, v.xpKeys.length - XP_RING);
  v.season.xp += n;
  return n;
}

function markApplied(w: World, id: string): void {
  const v = vs(w);
  if (v.applied.includes(id)) return;
  v.applied.push(id);
  if (v.applied.length > APPLIED_RING) v.applied.splice(0, v.applied.length - APPLIED_RING);
}

function home(w: World): string {
  return w.db.data.config.WORLD ?? HOME_WORLD;
}

function itemsText(w: World, items: Counts | undefined): string {
  const rows = Object.entries(items ?? {}).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  if (rows.length === 0) return 'nothing';
  const head = rows.slice(0, 4).map(([id, n]) => `${n} ${itemName(w, id)}`).join(', ');
  return rows.length > 4 ? `${head} and ${rows.length - 4} more` : head;
}

const sumItems = (t: Counts | undefined) => Object.values(t ?? {}).reduce((a, b) => a + (b > 0 ? b : 0), 0);

// ------------------------------------------------------------------------------------------------ season
/** A new UTC month: the season rolls (history row, fresh counters, base = power now). */
export function vsSeasonRoll(w: World, now: number): boolean {
  const v = vs(w);
  const sid = VL.seasonId(now);
  if (v.season.id === sid) return false;
  if (v.season.id) {
    v.history.unshift({ id: v.season.id, cp: v.season.cp, raids: v.season.raids, wins: v.season.wins });
    if (v.history.length > 12) v.history.length = 12;
  }
  v.season = { id: sid, base: vsPower(w), cp: 0, raids: 0, wins: 0, structures: 0, xp: 0 };
  return true;
}

function addCp(w: World, n: number): void {
  if (!(n > 0)) return;
  const v = vs(w);
  v.season.cp += n;
  v.lifetime.cp += n;
}

// ------------------------------------------------------------------------------------------------ power, card, snapshot
/** Lifetime power (matchmaking): research, building levels, Stellar Upgrades, the suit. Never anything paid. */
export function vsPower(w: World): number {
  const techs: { arc?: number }[] = [];
  for (const id of Object.keys(w.state.research.done)) {
    const t = w.db.techs.get(id);
    if (t) techs.push({ arc: t.arc });
  }
  const levels = w.state.buildings.map((b) => b.lvl);
  let suit: { tier: number; modules: number } | undefined;
  if (w.state.space?.suit?.chassis) {
    const sv = suitView(w);
    suit = { tier: sv.tier, modules: sv.grid.length };
  }
  return VL.power({ techs, levels, upgrades: w.state.versus?.upgrades ?? {}, ...(suit ? { suit } : {}) });
}

export function vsScore(w: World): number {
  const v = vs(w);
  return VL.seasonScore(vsPower(w), v.season.base, v.season.cp);
}

const TURRETS = new Set(['tesla_coil_tower', 'coilgun_turret', 'sonic_emitter']);

/** Hangar mechs on the home world able to guard a raid (vehicle ids, not damaged, not out). */
function guardMechs(w: World): string[] {
  const out: string[] = [];
  const hw = home(w);
  for (const bay of Object.keys(w.state.combat?.hangar ?? {}).sort()) {
    for (const e of w.state.combat!.hangar[bay] ?? []) {
      if (!e.damaged && !e.out && (e.world ?? hw) === hw) out.push(e.id);
    }
  }
  return out;
}

/** The arena-relevant part of this Dawnhold (the home area). */
export function vsArena(w: World): ArenaSnap {
  const hw = home(w);
  const need = w.state.settings.workers === 'required';
  const list = w.state.buildings.filter((b) => b.world === hw).map((b) => ({
    id: b.id, world: b.world, cx: b.cx, cz: b.cz, rot: b.rot, lvl: b.lvl, worker: b.id === 'watchtower' && (b.worker !== undefined || !need) ? 'y' : null,
  }));
  return arenaFromBuildings(w.db, hw, list, guardMechs(w), swarmCounts(w).defense ?? 0);
}

/** The public galaxy card. */
export function vsCard(w: World, now: number, kname?: string): VersusCard {
  const v = vs(w);
  const arena = vsArena(w);
  const def = { turrets: 0, domes: 0, mines: 0, towers: 0, mechs: Math.min(2, arena.mechs.length), drones: 2 + VL.upgradeLvl(v.upgrades, 'sentinel_bay') };
  for (const b of arena.buildings) {
    if (TURRETS.has(b.id)) def.turrets++;
    else if (b.id === 'shield_dome_generator') def.domes++;
    else if (b.id === 'emp_mine') def.mines++;
    else if (b.id === 'watchtower' && b.m) def.towers++;
  }
  def.drones = Math.min(8, def.drones);
  const worlds: Record<string, number> = {};
  for (const b of w.state.buildings) worlds[b.world] = (worlds[b.world] ?? 0) + 1;
  const eq = v.cosmetics.equip;
  return {
    on: vsActive(w, now), name: v.dname ?? 'Dawnhold', kname: kname ?? v.dname ?? 'Dawnhold', power: vsPower(w), score: vsScore(w),
    season: v.season.id, def, worlds, ...(eq.title ? { title: eq.title } : {}), ...(eq.star ? { star: eq.star } : {}),
    ...(eq.banner ? { banner: eq.banner } : {}), t: Math.floor(now), ...(w.state.space?.obs?.private ? { private: true } : {}),
  };
}

/** What the Versus service keeps for raids on this system (validated there; docs/ZENITH_VERSUS.md "Snapshots"). */
export interface VersusSnapshot {
  v: 1;
  t: number;
  power: number;
  arena: ArenaSnap;
  /** Earth's storehouse: the loot plan's source */
  store: Counts;
  upgrades: Record<string, number>;
  /** for the service's power check */
  techs: string[];
  levels: number[];
  chapters: string[];
  suit?: { tier: number; modules: number };
  /** the raid fleet this system could fly (the service clamps a launch's fleet to it) */
  fleet: { tier: number; stock: Record<string, number> };
  sails: number;
  card: VersusCard;
}

export function vsSnapshot(w: World, now: number, kname?: string): VersusSnapshot {
  const v = vs(w);
  const st: Counts = {};
  for (const [id, n] of Object.entries(storeOf(w, home(w)))) if (n > 0) st[id] = n;
  const stock: Record<string, number> = {};
  for (const [id, n] of Object.entries(st)) if (FLEET_IDS.has(id)) stock[id] = n;
  for (const id of guardMechs(w)) if (FLEET_IDS.has(id)) stock[id] = (stock[id] ?? 0) + 1;
  let suit: { tier: number; modules: number } | undefined;
  if (w.state.space?.suit?.chassis) {
    const sv = suitView(w);
    suit = { tier: sv.tier, modules: sv.grid.length };
  }
  return {
    v: 1, t: Math.floor(now), power: vsPower(w), arena: vsArena(w), store: st, upgrades: { ...v.upgrades },
    techs: Object.keys(w.state.research.done).sort(), levels: w.state.buildings.map((b) => b.lvl),
    chapters: Object.keys(w.state.story.done).sort(), ...(suit ? { suit } : {}), fleet: { tier: fleetTier(w).tier, stock },
    sails: swarmCounts(w).defense ?? 0, card: vsCard(w, now, kname),
  };
}

const FLEET_IDS = new Set(['strike_squad', 'atlas_frame', 'grapple_strider', 'tidebreaker', 'titan_ward', 'kingdom_colossus']);

/** The raider's (or a live defender's) kit, snapshotted at launch: health, armour, the best weapon, throws, heals, the deflector. */
export function vsKit(w: World, name: string): RaidKit {
  const k = 1 + mod(w, 'combat');
  const best = bestWeapon(w);
  const bag = w.state.player.bag;
  let throwable: RaidKit['throwable'];
  let heal: RaidKit['heal'];
  for (const id of Object.keys(bag).sort()) {
    const n = bag[id] ?? 0;
    const it = w.db.items.get(id);
    if (n <= 0 || !it) continue;
    const t = it.tool;
    if (t && t.kind === 'throw' && Number(t.damage ?? 0) > 0 && (!throwable || Number(t.damage) > throwable.dmg / k)) {
      throwable = { item: id, n, dmg: Number(t.damage) * k, dtype: String(t.dtype ?? 'kinetic') };
    }
    if (typeof it.heal === 'number' && it.heal > 0 && (!heal || it.heal > heal.heal)) heal = { item: id, n, heal: it.heal };
  }
  // nothing paid in Versus: the throws and heals together fit the base bag (no Haversack slots; perks.ts kitCap)
  const capped = kitCap(w, bagSlots(w) - perkBag(w), throwable, heal);
  throwable = capped.throwable;
  heal = capped.heal;
  const resist: Record<string, number> = {};
  for (const [id, n] of Object.entries(bag)) {
    const r = w.db.items.get(id)?.resist;
    if (n > 0 && r) for (const [dt, m] of Object.entries(r)) resist[dt] = Math.min(resist[dt] ?? 1, m);
  }
  const sv = w.state.space?.suit?.chassis ? suitView(w) : undefined;
  return clampKit(w.db, {
    name, hpMax: maxHp(w), armor: armorOf(w), resist, weapon: { dmg: best.dmg * k, dtype: best.dtype, ...(best.item ? { item: best.item } : {}) },
    ...(throwable ? { throwable } : {}), ...(heal ? { heal } : {}), shield: sv?.shieldMax ?? 0, shieldRegen: sv && sv.shieldMax > 0 ? sv.shieldMax / 20 : 0,
  });
}

// ------------------------------------------------------------------------------------------------ opt in / out
export function vsOptIn(w: World, now: number, name: string, accountDays = ACCOUNT_AGE_DAYS): Result<null> {
  if (!versusUnlocked(w)) return fail('Finish the Sun track (the Dyson swarm) to enter Versus');
  if (accountDays < ACCOUNT_AGE_DAYS) return fail(`Your Zenith.net account must be ${ACCOUNT_AGE_DAYS} days old to enter Versus`);
  const v = vs(w);
  if (v.on && v.optOutAt === undefined) return fail('Your system is already in Versus');
  if (v.on && v.optOutAt !== undefined) {
    delete v.optOutAt;
    notify(w, 'You stay in Versus.', 'info');
    return ok(null);
  }
  v.on = true;
  v.dname = name.slice(0, 40);
  v.joinedAt = Math.floor(now);
  vsSeasonRoll(w, now);
  if (!v.entered) {
    v.entered = true;
    vsXp(w, 'vs_enter', 'enter');
  }
  log(w, { kind: 'optin' }, now);
  notify(w, `Your system entered Versus: a ${SHIELD.newPlayer / 3600}-hour new-player shield protects it.`, 'good');
  return ok(null);
}

export function vsOptOut(w: World, now: number, cancel = false): Result<null> {
  const v = vs(w);
  if (!v.on) return fail("Your system isn't in Versus");
  if (cancel) {
    delete v.optOutAt;
    return ok(null);
  }
  const d = v.doc;
  if (d && ((d.lord && d.lord.untilT > now) || Object.values(d.vassals ?? {}).some((x) => x.untilT > now))) {
    return fail('Not while your system pays or receives tribute');
  }
  if (v.raid) return fail('Not during a raid');
  v.optOutAt = Math.floor(now) + LIMITS.optOutHours * 3600;
  log(w, { kind: 'optout' }, now);
  notify(w, `Your system leaves Versus in ${LIMITS.optOutHours} hours (it stays raidable until then).`, 'info');
  return ok(null);
}

/** An opt-out that came due: off (the card goes private on the next sync). */
export function vsOptOutDue(w: World, now: number): boolean {
  const v = w.state.versus;
  if (!v?.on || v.optOutAt === undefined || now < v.optOutAt) return false;
  v.on = false;
  delete v.optOutAt;
  return true;
}

// ------------------------------------------------------------------------------------------------ upgrades and cosmetics
export function vsUpgrade(w: World, id: string, now: number): Result<number> {
  const v = vs(w);
  if (!v.on) return fail('Enter Versus first');
  const u = upgradeById.get(id);
  if (!u) return fail('Unknown upgrade');
  const lvl = VL.upgradeLvl(v.upgrades, id);
  const cost = VL.upgradeCost(id, lvl);
  if (!cost) return fail(`${u.name} is at its highest level`);
  const hw = home(w);
  for (const [item, n] of Object.entries(cost)) {
    if (storeCount(w, hw, item) < n) return fail(`Needs ${n} ${itemName(w, item)} in Earth's storehouse`);
  }
  for (const [item, n] of Object.entries(cost)) storeTake(w, hw, item, n);
  v.upgrades[id] = lvl + 1;
  vsXp(w, 'upgrade', `upgrade:${id}:${lvl + 1}`);
  log(w, { kind: 'upgrade', text: `${u.name} ${lvl + 1}` }, now);
  notify(w, `${u.name} is now level ${lvl + 1}.`, 'good');
  return ok(lvl + 1);
}

export function vsEquip(w: World, kind: string, id?: string): Result<null> {
  const v = vs(w);
  if (!['title', 'banner', 'star', 'trail'].includes(kind)) return fail('Unknown kind');
  if (id === undefined || id === '') {
    delete v.cosmetics.equip[kind];
    return ok(null);
  }
  const c = cosmeticById.get(id);
  if (!c || c.kind !== kind) return fail('Unknown cosmetic');
  if (!v.cosmetics.owned[id]) return fail("You haven't earned that yet");
  v.cosmetics.equip[kind] = id;
  return ok(null);
}

/** Cosmetics earned (season rewards from the service, Alliance Wars rewards). */
export function vsGrant(w: World, ids: string[], seasonId?: string): string[] {
  const v = vs(w);
  const got: string[] = [];
  for (const id of ids) {
    if (cosmeticById.has(id) && !v.cosmetics.owned[id]) {
      v.cosmetics.owned[id] = true;
      got.push(id);
    }
  }
  if (seasonId) v.claimed[seasonId] = true;
  if (got.length > 0) notify(w, `Season rewards: ${got.map((id) => cosmeticById.get(id)!.name).join(', ')}.`, 'good');
  return got;
}

// ------------------------------------------------------------------------------------------------ the ledger (sync)
export interface SyncDoc {
  shieldUntil: number;
  newUntil: number;
  lord?: { id: string; name: string; untilT: number };
  vassals: Record<string, { name: string; untilT: number }>;
  raidsIn: { day: number; n: number };
}

/**
 * One ledger round's result (the service's /sync answer): apply every new entry exactly once (the applied ring),
 * remember the doc summary and the time. Returns the ids the service may now remove (applied in an earlier round
 * AND this save has them; the caller sends them after the save is written).
 */
export function vsSync(w: World, now: number, entries: LedgerEntry[], doc: SyncDoc | undefined): { fresh: string[]; removable: string[] } {
  const v = vs(w);
  v.syncT = Math.floor(now);
  v.syncTick = w.state.tick;
  if (doc) v.doc = VL.copy(doc);
  vsSeasonRoll(w, now);
  const fresh: string[] = [];
  const removable: string[] = [];
  for (const e of entries) {
    if (!e || typeof e.id !== 'string') continue;
    if (v.applied.includes(e.id)) {
      removable.push(e.id);
      continue;
    }
    applyEntry(w, e, now);
    markApplied(w, e.id);
    fresh.push(e.id);
  }
  return { fresh, removable };
}

/** Ids applied (all of them: the caller sends them for removal once the save holding them is written). */
export function vsApplied(w: World): string[] {
  return [...(w.state.versus?.applied ?? [])];
}

function applyEntry(w: World, e: LedgerEntry, now: number): void {
  const v = vs(w);
  const who = String(e.fromName || 'A rival');
  const hw = home(w);
  if (e.kind === 'loss' || e.kind === 'loss_settle') {
    const world = typeof e.world === 'string' ? e.world : hw;
    const st = storeOf(w, world);
    const [applied, planned, got] = VL.applyDebit(st, e.items ?? {});
    log(w, { kind: 'raided', who, result: e.result, planned, loot: got, conquered: e.conquered, liberated: e.liberated }, now);
    notify(w, `${who} raided your system and took ${itemsText(w, applied)} (${planned} planned, ${got} taken). Revenge is open for 48 hours.`, 'bad');
    if (e.conquered) {
      notify(w, `${who} conquered your system: ${Math.floor(TRIBUTE.rate * 100)}% of your production goes to them for ${TRIBUTE.hours} hours, unless you beat them in a raid.`, 'bad');
    }
    if (e.liberated) notify(w, `${who} broke free of your rule.`, 'info');
    if (e.kind === 'loss_settle' && e.raid) {
      v.outbox[`settle:${e.raid}`] = { kind: 'settle', raid: e.raid, entry: e.id, items: applied, planned, t: Math.floor(now) };
    }
  } else if (e.kind === 'defended') {
    addCp(w, CP.defend + (e.live ? CP.liveDefend - CP.defend : 0));
    v.lifetime.defends++;
    vsXp(w, 'defend', `defend:${e.raid}`);
    log(w, { kind: 'defended', who, cp: e.live ? CP.liveDefend : CP.defend }, now);
    notify(w, `Your defences beat off a raid by ${who}! +${e.live ? CP.liveDefend : CP.defend} conquest points.`, 'good');
  } else if (e.kind === 'gain') {
    let n = 0;
    for (const [id, c] of Object.entries(e.items ?? {})) {
      if (w.db.items.has(id) && c > 0) {
        storeAdd(w, hw, id, c);
        n += c;
      }
    }
    log(w, { kind: 'loot', who, loot: n, planned: e.planned }, now);
    notify(w, `Raid loot from ${who} arrived in Earth's storehouse: ${itemsText(w, e.items)}.`, 'good');
  } else if (e.kind === 'raid_done') {
    settleRaid(w, e, now);
  } else if (e.kind === 'tribute_in') {
    let n = 0;
    for (const [id, c] of Object.entries(e.items ?? {})) {
      if (w.db.items.has(id) && c > 0) {
        storeAdd(w, hw, id, c);
        n += c;
      }
    }
    const fk = String(e.from);
    const got = v.tribute.cpFrom[fk] ?? 0;
    if (got < TRIBUTE.maxCpPerVassal) {
      v.tribute.cpFrom[fk] = got + CP.tribute;
      addCp(w, CP.tribute);
    }
    vsXp(w, 'tribute_in', `tribute:${e.id}`);
    log(w, { kind: 'tribute_in', who, loot: n }, now);
  }
  // the raid this entry settles is over on this game too (a game that closed mid-raid gets its body back here)
  const r = v.raid;
  if (r && e.raid === r.id && (e.kind === 'raid_done' || e.kind === 'loss' || e.kind === 'loss_settle' || e.kind === 'defended')) {
    if (r.side === 'raid' && r.fleet && w.state.space?.fleet?.out?.[r.id]) disembark(w, r.id);
    delete v.raid;
  }
}

/** One of OUR raids was settled on the defender's side (the service's raid_done): loot of an offline loss, CP, the fleet home. */
function settleRaid(w: World, e: LedgerEntry, now: number): void {
  const v = vs(w);
  const hw = home(w);
  const raid = e.raid ?? '';
  const def = String(e.kname ?? e.fromName ?? 'a rival');
  if (e.settle === 'cancelled') {
    // called off (nobody arrived, or a disputed live raid): nothing happened; fuel and fleet come home
    if (v.raid && v.raid.id === raid) vsLaunchFailed(w, raid);
    else if (raid && w.state.space?.fleet?.out?.[raid]) disembark(w, raid);
    log(w, { kind: 'raid', who: def, result: 'cancelled' }, now);
    notify(w, `The raid on ${def} was called off: nothing happened.`, 'info');
    return;
  }
  if (e.settle === 'loss' && raid && !v.credited[raid]) {
    for (const [id, n] of Object.entries(e.items ?? {})) if (w.db.items.has(id) && n > 0) storeAdd(w, hw, id, n);
    v.credited[raid] = Math.floor(now);
    const keys = Object.keys(v.credited);
    if (keys.length > 60) {
      keys.sort((a, b) => v.credited[a]! - v.credited[b]!);
      for (const k of keys.slice(0, keys.length - 60)) delete v.credited[k];
    }
  }
  const cp = VL.raidCp({ result: e.result ?? 'fail', lootPct: e.lootPct ?? 0, upset: e.upset, revenge: e.revenge, repeated: e.repeated,
    friend: e.friend, conquered: e.conquered, liberated: e.liberated });
  addCp(w, cp);
  if (e.result === 'win') {
    v.season.wins++;
    v.lifetime.wins++;
  }
  v.season.raids++;
  v.season.structures += e.structures ?? 0;
  if (e.conquered) v.lifetime.conquests++;
  if (!e.friend) {
    if (e.result === 'win') vsXp(w, 'raid_win', `raid:${raid}`);
    else if (e.result === 'partial') vsXp(w, 'raid_partial', `raid:${raid}`);
    if (e.conquered) vsXp(w, 'conquer', `raid:${raid}:conquer`);
    if (e.liberated) vsXp(w, 'liberate', `raid:${raid}:liberate`);
  }
  // the Raid Fleet comes home (a live raid's losses ride this entry; async raids settled at the end already)
  if (raid && w.state.space?.fleet?.out?.[raid]) settleHome(w, raid, e.fleet as FleetReport | undefined);
  const got = sumItems(e.items);
  log(w, { kind: 'raid', who: def, result: e.result, loot: got, cp, conquered: e.conquered, liberated: e.liberated }, now);
  const what = e.live ? 'Live raid' : 'Raid';
  let msg: string;
  if (e.result === 'fail') msg = `The ${what.toLowerCase()} on ${def} failed: no vault was breached.`;
  else if (e.settle === 'loss') msg = `${what} on ${def}: ${e.result === 'win' ? 'every vault breached' : 'partial'}. Loot in Earth's storehouse: ${itemsText(w, e.items)}. +${cp} conquest points.`;
  else msg = `${what} on ${def}: ${e.result === 'win' ? 'every vault breached' : 'partial'}. Their game sends the loot to Earth's storehouse once it is counted. +${cp} conquest points.`;
  notify(w, msg, e.result === 'fail' ? 'bad' : 'good');
  if (e.conquered) notify(w, `You conquered ${def}: they pay you ${Math.floor(TRIBUTE.rate * 100)}% of their production for ${TRIBUTE.hours} hours.`, 'good');
  if (e.liberated) notify(w, 'Your system is free again! A 24-hour shield protects it.', 'good');
}

/** The service acknowledged an outbox item: drop it. */
export function vsAck(w: World, key: string): boolean {
  const v = w.state.versus;
  if (!v?.outbox[key]) return false;
  delete v.outbox[key];
  return true;
}

// ------------------------------------------------------------------------------------------------ tribute (vassal side)
/** Once a sim second (step.ts): a conquered system pays its lord every 600 s of play, 10% of production. */
export function stepVersus(w: World): void {
  const v = w.state.versus;
  if (!v?.on) return;
  const now = vsNow(w);
  const lord = v.doc?.lord;
  if (!lord || !(lord.untilT > now)) {
    v.tribute.acc = 0;
    return;
  }
  v.tribute.acc++;
  if (v.tribute.acc < TRIBUTE.every) return;
  v.tribute.acc = 0;
  const prod = w.rt.stats.view?.prod ?? {};
  const hw = home(w);
  const items: Counts = {};
  let n = 0;
  for (const id of Object.keys(prod).sort()) {
    const perMin = prod[id]!;
    const it = w.db.items.get(id);
    if (!it || LOOT.excludeCats[it.cat] || !(perMin > 0)) continue;
    const want = Math.floor(((perMin * TRIBUTE.every) / 60) * TRIBUTE.rate);
    const cap = Math.floor(storeCount(w, hw, id) * TRIBUTE.perPayoutCap);
    const take = Math.min(want, cap);
    if (take > 0 && storeTake(w, hw, id, take)) {
      items[id] = take;
      n += take;
    }
  }
  if (n === 0) return;
  v.tribute.seq++;
  v.outbox[`trib:${v.tribute.seq}`] = { kind: 'tribute', seq: v.tribute.seq, items, untilT: lord.untilT, t: Math.floor(now) };
  log(w, { kind: 'tribute_out', who: lord.name, loot: n }, now);
}

// ------------------------------------------------------------------------------------------------ raids
/** Launch checks before asking the service (the service checks the target). */
export function vsCanLaunch(w: World, now: number): string | undefined {
  const v = vs(w);
  if (!vsActive(w, now)) return 'Enter Versus first';
  if (v.raid) return 'A raid is already under way';
  const day = VL.dayKey(now);
  if (v.launches.day === day && v.launches.n >= LIMITS.launchesPerDay) return `You can launch ${LIMITS.launchesPerDay} raids a day`;
  if (storeCount(w, home(w), RAID_FUEL) < 1 && bagCount(w, RAID_FUEL) < 1) return `A raid needs a ${itemName(w, RAID_FUEL)} (Earth's storehouse or your backpack)`;
  if (w.state.sea || w.state.voyage) return 'Not while you are travelling';
  return undefined;
}

export interface LaunchPrep {
  id: string;
  kit: RaidKit;
  fleet?: { tier: number; units: { id: string; hp: number }[] };
  sails: number;
}

/**
 * The raider's side of a launch: the fuel and the Hangar fleet leave the Dawnhold now (refunded by vsLaunchFailed),
 * the kit is snapshotted. `id` is this game's raid id (the service keeps it).
 */
export function vsPrepareLaunch(w: World, id: string, now: number, target: string, live: boolean): Result<LaunchPrep> {
  const why = vsCanLaunch(w, now);
  if (why) return fail(why);
  const v = vs(w);
  const hw = home(w);
  let fuel: string;
  if (storeTake(w, hw, RAID_FUEL, 1)) fuel = 'store';
  else if (bagTake(w, RAID_FUEL, 1)) fuel = 'bag';
  else return fail(`A raid needs a ${itemName(w, RAID_FUEL)}`);
  const ticket = embark(w, id);
  v.raid = { id, live, side: 'raid', t0: Math.floor(now), target, away: false, fuel, ...(ticket ? { fleet: true } : {}) };
  return ok({
    id, kit: vsKit(w, v.dname ?? 'Raider'), ...(ticket ? { fleet: { tier: ticket.tier, units: ticket.units } } : {}),
    sails: swarmCounts(w).defense ?? 0,
  });
}

/** The service refused the launch (or it was called off): fuel and fleet come back, nothing counts. */
export function vsLaunchFailed(w: World, id: string): void {
  const v = vs(w);
  const r = v.raid;
  if (!r || r.id !== id) return;
  if (r.fuel === 'store') storeAdd(w, home(w), RAID_FUEL, 1);
  else if (r.fuel === 'bag') w.state.player.bag[RAID_FUEL] = (w.state.player.bag[RAID_FUEL] ?? 0) + 1;
  if (r.fleet) disembark(w, id);
  delete v.raid;
}

/** The service accepted: the raid counts towards today's launches; the player's body goes to the arena. */
export function vsRaidStarted(w: World, plan: RaidPlan, now: number): void {
  const v = vs(w);
  const day = VL.dayKey(now);
  if (v.launches.day !== day) v.launches = { day, n: 0 };
  v.launches.n++;
  if (v.raid && v.raid.id === plan.id) v.raid.away = true;
  vsXp(w, 'raid_launch', `launch:${plan.id}`);
  if (v.launches.n === 1) vsXp(w, 'daily_first_raid', `first:${day}`);
}

/** A live defence starts on this game (the defender's side): the body goes to the arena. */
export function vsDefendStarted(w: World, raidId: string, now: number, attacker: string): void {
  const v = vs(w);
  v.raid = { id: raidId, live: true, side: 'def', t0: Math.floor(now), target: attacker, away: true };
  log(w, { kind: 'live', who: attacker, text: 'live raid' }, now);
}

/**
 * The raid ended on this game: items used in the arena leave the backpack (clamped), an async raid's fleet comes home
 * with its report, the result goes into the outbox (the service replays the log and settles both ledgers).
 */
export function vsRaidEnded(w: World, outcome: RaidOutcome, log2: unknown[], now: number, slot = 0, host = true): void {
  const v = vs(w);
  const r = v.raid;
  if (!r) return;
  const side = r.side;
  const mine = outcome.used.find((u) => u.side === side && u.slot === slot);
  for (const [id, n] of Object.entries(mine?.items ?? {})) bagTake(w, id, Math.min(n, bagCount(w, id)));
  if (r.side === 'raid' && r.fleet) {
    // the fleet's losses: async raids book them now (Phase 1); a live raid's come with raid_done
    if (!r.live) settleHome(w, r.id, outcome.fleet);
  }
  if (host) {
    v.outbox[`finish:${r.id}`] = {
      kind: 'finish', raid: r.id, log: log2, claim: { hash: outcome.hash, result: outcome.result, breached: outcome.breached, total: outcome.total, ticks: outcome.ticks },
      t: Math.floor(now),
    };
  }
  if (outcome.cancelled && r.side === 'raid') {
    // a live raid nobody arrived for: the fuel and fleet come back
    vsLaunchFailed(w, r.id);
    return;
  }
  delete v.raid;
}

// ------------------------------------------------------------------------------------------------ the view
export interface VersusUpgradeRow {
  id: string;
  name: string;
  desc: string;
  lvl: number;
  max: number;
  cost: { item: string; name: string; n: number; have: number }[];
  afford: boolean;
}

export interface VersusView {
  unlocked: boolean;
  on: boolean;
  entered: boolean;
  optOutAt?: number;
  name?: string;
  power: number;
  score: number;
  season: VersusState['season'] & { ends: number };
  shieldUntil: number;
  lord?: { id: string; name: string; untilT: number };
  vassals: { id: string; name: string; untilT: number }[];
  upgrades: VersusUpgradeRow[];
  cosmetics: { owned: string[]; equip: Record<string, string> };
  log: VersusLogRow[];
  launchesLeft: number;
  fuel: number;
  outbox: number;
  raid?: VersusState['raid'];
  lifetime: VersusState['lifetime'];
  history: VersusState['history'];
  rules: { lootCap: number; tribute: number; tributeHours: number; shieldNew: number; raidLimit: number; party: number };
  now: number;
}

export function vsView(w: World, now: number): VersusView {
  const v = vs(w);
  const hw = home(w);
  const upgrades = UPGRADES.map((u) => {
    const lvl = VL.upgradeLvl(v.upgrades, u.id);
    const cost = VL.upgradeCost(u.id, lvl);
    let afford = cost !== undefined;
    const rows = Object.entries(cost ?? {}).sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([item, n]) => {
      const have = storeCount(w, hw, item);
      if (have < n) afford = false;
      return { item, name: itemName(w, item), n, have };
    });
    return { id: u.id, name: u.name, desc: u.desc, lvl, max: u.max, cost: rows, afford };
  });
  const day = VL.dayKey(now);
  const used = v.launches.day === day ? v.launches.n : 0;
  const d = v.doc;
  return {
    unlocked: versusUnlocked(w), on: v.on, entered: v.entered, ...(v.optOutAt !== undefined ? { optOutAt: v.optOutAt } : {}),
    ...(v.dname ? { name: v.dname } : {}), power: vsPower(w), score: vsScore(w),
    season: { ...v.season, ends: v.season.id ? VL.seasonBounds(v.season.id)[1] : 0 },
    shieldUntil: d ? Math.max(d.shieldUntil, d.newUntil) : 0, ...(d?.lord && d.lord.untilT > now ? { lord: d.lord } : {}),
    vassals: Object.entries(d?.vassals ?? {}).filter(([, x]) => x.untilT > now).map(([id, x]) => ({ id, ...x })),
    upgrades, cosmetics: { owned: Object.keys(v.cosmetics.owned).sort(), equip: { ...v.cosmetics.equip } }, log: v.log.slice(0, 20),
    launchesLeft: Math.max(0, LIMITS.launchesPerDay - used), fuel: storeCount(w, hw, RAID_FUEL) + bagCount(w, RAID_FUEL),
    outbox: Object.keys(v.outbox).length, ...(v.raid ? { raid: { ...v.raid } } : {}), lifetime: { ...v.lifetime }, history: v.history.slice(0, 6),
    rules: {
      lootCap: Math.floor(LOOT.cap * 100), tribute: Math.floor(TRIBUTE.rate * 100), tributeHours: TRIBUTE.hours, shieldNew: SHIELD.newPlayer / 3600,
      raidLimit: RAID.limit, party: RAID.party,
    },
    now,
  };
}

/** The player's body is in a raid arena (combat.ts targetable / busyBody; body commands wait). */
export function vsAway(w: World): boolean {
  return w.state.versus?.raid?.away === true;
}

export type { VersusOutbox };
