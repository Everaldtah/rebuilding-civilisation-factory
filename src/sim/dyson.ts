// The Dyson swarm (Services/Dyson + Projects.dysonView). Every collector launched by a Mass Driver is a `swarm_unit` in
// a world store; all of them, in every store, are the swarm (out of DYSON_TOTAL). The Swarm Control Hub splits it into
// three categories (state.space.dyson.alloc, percents in steps of 5 summing to 100; default 60 / 20 / 20):
//   energy     beams power to every Power Receiver on every world: a receiver gives 25% of its rating on its own and
//              its share of KW_PER kW per energy sail (shared between all receivers) on top, up to 100% (power.ts calls
//              receiverGen in place of the rating)
//   defense    the defence sails (plus 10 per Sentinel Bot, up to 100 bots) strike up to 3 hostile units every
//              STRIKE_EVERY s for 12 + 0.03 x sails damage (max 90)
//   logistics  beams items between worlds for the interplanetary requests (spaceops.ts, the Orbital Dispatch's list):
//              every LOG_EVERY s up to sails / 5 items, from the world with the most to spare (its own minimum + 100)
// Dyson bots (techs swarm_builders / swarm_sentinels) work from any world's store: every BUILD_EVERY s each Swarm
// Builder Bot (up to 50) lifts one Dyson Collector out of a store and sets it in the swarm as a swarm_unit (it counts as
// crafting one, like the Mass Driver's launch); each Sentinel Bot (up to 100) adds 10 defence sails.
// The swarm is complete with the flag dyson_complete (the research The Dyson Swarm, and the story's sun.5 finale).
//
// Port: the source's swarm defends against Versus raiders (and flies with the player's raids); those strikes run inside
// the raid arena (raid.ts: the defender's sails and the raider's attack swarm). At home the defence sails also strike
// the raiders and Grey Tide units on the player's area (creatures elsewhere are frozen; never wildlife or bosses). The loop runs
// once a sim second (logistics every 5 s and builders every 10 s exactly; the source's 2 s loop made its logistics run
// every 6 s), and receivers read the swarm every tick (the source refreshed its cache every 2 s).
import { damageCreature } from './combat';
import { countBuilt } from './buildings';
import { storeAdd, storeCount, storeKey, storeTake } from './inventory';
import { hasFlag } from './mods';
import { rand, seedRng } from './rng';
import { reachedWorld, sp } from './space';
import { sortWorlds, visitedWorlds } from './spaceops';
import { storyEvent } from './story';
import type { BuildingState, CreatureState, DysonState, Result } from './types';
import { def, emit, homeWorld, type World } from './world';

/** Projects DYSON_TOTAL: collectors in a full swarm */
export const DYSON_TOTAL = 4000;
export const KW_PER = 40;
export const STRIKE_EVERY = 5;
export const LOG_EVERY = 5;
export const BUILD_EVERY = 10;
export const MAX_BUILDERS = 50;
export const MAX_SENTINELS = 100;
export const SENTINEL_SAILS = 10;
export const RECEIVER_ITEM = 'power_receiver';
export const DEFAULT_ALLOC = { energy: 60, defense: 20, logistics: 20 } as const;
/** what a source world keeps above its own request (Dyson stepLogistics) */
const LOG_RESERVE = 100;

export interface DysonView {
  /** collectors in orbit (swarm_unit in every store counts), and the cap */
  units: number;
  max: number;
  /** units / max, 0..1 */
  pct: number;
  /** percent per category (energy + defense + logistics = 100) */
  alloc: { energy: number; defense: number; logistics: number };
  /** the swarm is complete (Dyson Completion) */
  complete: boolean;
  /** sails per category (defense includes the Sentinel Bots' sails) */
  energy: number;
  defense: number;
  logistics: number;
  /** Power Receivers built on every world, the energy beam and each receiver's share and output (kW) */
  receivers: number;
  beamKW: number;
  perReceiver: number;
  receiverKW: number;
  /** a defence strike's damage, and the logistics swarm's items per round */
  strike: number;
  perCycle: number;
  /** items beamed so far; Swarm Builder Bots working and collectors they placed; Sentinel Bots counting */
  moved: number;
  builders: number;
  built: number;
  sentinels: number;
}

/** The swarm record (created on first use). */
export function dysonState(w: World): DysonState {
  const s = sp(w);
  s.dyson ??= { alloc: { ...DEFAULT_ALLOC }, moved: 0, built: 0, buildAcc: 0, logAcc: 0, rng: seedRng((w.state.rng ^ 0x5d7a2c31) >>> 0) };
  return s.dyson;
}

function countItem(w: World, item: string): number {
  let n = 0;
  for (const st of Object.values(w.state.stores)) n += st[item] ?? 0;
  return n;
}

/** Projects.dysonView: swarm_unit in every store. */
export function swarmUnits(w: World): number {
  return countItem(w, 'swarm_unit');
}

function split(total: number, alloc: DysonState['alloc']): [number, number, number] {
  const e = Math.floor((total * alloc.energy) / 100);
  const d = Math.floor((total * alloc.defense) / 100);
  return [e, d, Math.max(0, total - e - d)];
}

interface Counts {
  total: number;
  energy: number;
  defense: number;
  logistics: number;
  receivers: number;
  builders: number;
  sentinels: number;
  alloc: DysonState['alloc'];
}

/** Dyson refresh: the categories, the bots and the receivers. */
export function swarmCounts(w: World): Counts {
  const alloc = w.state.space?.dyson?.alloc ?? DEFAULT_ALLOC;
  const total = swarmUnits(w);
  const [e, d, l] = split(total, alloc);
  const sentinels = Math.min(MAX_SENTINELS, countItem(w, 'dyson_defence_bot'));
  return {
    total, energy: e, defense: d + sentinels * SENTINEL_SAILS, logistics: l, receivers: countBuilt(w, RECEIVER_ITEM),
    builders: Math.min(MAX_BUILDERS, countItem(w, 'dyson_builder_bot')), sentinels, alloc: { ...alloc },
  };
}

/** The receivers' snapshot of the swarm, taken once a tick (the power step runs first in a tick). */
const beam = new WeakMap<World, { tick: number; c: Counts }>();

function beamCounts(w: World): Counts {
  const hit = beam.get(w);
  if (hit && hit.tick === w.state.tick) return hit.c;
  const c = swarmCounts(w);
  beam.set(w, { tick: w.state.tick, c });
  return c;
}

// ------------------------------------------------------------------------------------------------ energy
/** Dyson.receiverGen: a Power Receiver's output (kW): 25% of its rating always, plus its share of the energy beam. */
export function receiverGen(w: World, b: BuildingState): number {
  const base = def(w, b).gen ?? 20000;
  const c = beamCounts(w);
  const share = (c.energy * KW_PER) / Math.max(1, c.receivers);
  return Math.min(base, base * 0.25 + share);
}

// ------------------------------------------------------------------------------------------------ alloc
/** Dyson request "alloc": three percentages in steps of 5 that add up to 100. */
export function setAlloc(w: World, energy: number, defense: number, logistics: number): Result<DysonState['alloc']> {
  if (![energy, defense, logistics].every((v) => typeof v === 'number' && Number.isFinite(v))) return { ok: false, error: 'Three percentages' };
  const v = [Math.floor(energy), Math.floor(defense), Math.floor(logistics)] as const;
  for (const x of v) if (x < 0 || x > 100 || x % 5 !== 0) return { ok: false, error: 'Steps of 5, from 0 to 100' };
  if (v[0] + v[1] + v[2] !== 100) return { ok: false, error: 'The three must add up to 100' };
  const D = dysonState(w);
  D.alloc = { energy: v[0], defense: v[1], logistics: v[2] };
  return { ok: true, value: { ...D.alloc } };
}

// ------------------------------------------------------------------------------------------------ defence
/** Hostile units the defence sails may strike: raiders and Grey Tide units (never wildlife or bosses). */
function strikeTargets(w: World): CreatureState[] {
  // (only the player's area runs: creatures elsewhere are frozen, creatures.ts)
  const here = w.state.player.world;
  return (w.state.combat?.creatures ?? []).filter((c) => c.hp > 0 && c.hostile && !c.boss && (c.minion || c.kind === 'raider') && (c.world ?? here) === here);
}

/** Dyson.raidStrike: when due, up to 3 random targets take min(90, 12 + 0.03 x sails) energy damage. */
function strike(w: World, sails: number): number {
  if (sails <= 0 || w.state.settings.combat === false) return 0;
  const pool = strikeTargets(w);
  if (pool.length === 0) return 0;
  const D = dysonState(w);
  const t = w.state.tick / w.db.hz;
  if (t < (D.strikeAt ?? -1e9)) return 0;
  D.strikeAt = t + STRIKE_EVERY;
  const dmg = Math.min(90, 12 + sails * 0.03);
  let hits = 0;
  const n = Math.min(3, pool.length);
  for (let k = 0; k < n; k++) {
    const i = Math.floor(rand(D) * pool.length);
    const c = pool.splice(i, 1)[0]!;
    emit(w, { type: 'shot', from: [c.x, c.z - 3], to: [c.x, c.z], style: 'beam', h: 12 });
    damageCreature(w, c, dmg, 'turret', 'energy');
    hits++;
  }
  return hits;
}

// ------------------------------------------------------------------------------------------------ logistics
/** Dyson stepLogistics: up to sails / 5 items a round, to requests below their minimum, from the world with most to spare. */
function stepLogistics(w: World, sails: number): number {
  if (sails <= 0) return 0;
  const requests = w.state.space?.ops?.requests;
  if (!requests) return 0;
  let cap = Math.floor(sails / 5);
  let moved = 0;
  const srcs = visitedWorlds(w); // the source: { earth } + space.visited
  const want = (world: string, item: string): number => requests[world]?.[item] ?? 0;
  for (const world of sortWorlds(w, Object.keys(requests))) {
    const list = requests[world];
    if (!list) continue;
    for (const item of Object.keys(list).sort()) {
      if (cap <= 0) break;
      const min = list[item]!;
      const have = storeCount(w, world, item);
      if (have >= min) continue;
      let best: string | undefined;
      let bestN = 0;
      for (const src of srcs) {
        if (src === world || storeKey(w, src) === storeKey(w, world)) continue;
        const spare = storeCount(w, src, item) - (want(src, item) + LOG_RESERVE);
        if (spare > bestN) {
          best = src;
          bestN = spare;
        }
      }
      if (!best) continue;
      const n = Math.min(cap, bestN, min - have);
      if (n > 0 && storeTake(w, best, item, n)) {
        storeAdd(w, world, item, n);
        cap -= n;
        moved += n;
      }
    }
  }
  if (moved > 0) dysonState(w).moved += moved;
  return moved;
}

// ------------------------------------------------------------------------------------------------ builder bots
/** Dyson stepBuilders: each Swarm Builder Bot sets one Dyson Collector from any world's store into the swarm. */
function stepBuilders(w: World, bots: number): number {
  if (bots <= 0) return 0;
  let left = Math.min(bots, DYSON_TOTAL - swarmUnits(w));
  if (left <= 0) return 0;
  let placed = 0;
  for (const key of Object.keys(w.state.stores).sort()) {
    if (left <= 0) break;
    const n = Math.min(left, w.state.stores[key]?.['dyson_collector'] ?? 0);
    if (n > 0 && storeTake(w, key, 'dyson_collector', n)) {
      left -= n;
      placed += n;
    }
  }
  if (placed > 0) {
    // the source: the Sun's store once it exists, else Earth's
    storeAdd(w, reachedWorld(w, 'sun') ? 'sun' : homeWorld(w), 'swarm_unit', placed);
    dysonState(w).built += placed;
    storyEvent(w, 'craft', 'swarm_unit', placed);
  }
  return placed;
}

/** The swarm's loop, once a sim second: builders every 10 s, logistics every 5 s, defence strikes when due. */
export function stepDyson(w: World): void {
  const c = swarmCounts(w);
  if (!w.state.space?.dyson && c.total === 0 && c.builders === 0 && c.sentinels === 0) return;
  const D = dysonState(w);
  D.buildAcc += 1;
  D.logAcc += 1;
  if (D.buildAcc >= BUILD_EVERY) {
    D.buildAcc = 0;
    stepBuilders(w, c.builders);
  }
  if (D.logAcc >= LOG_EVERY) {
    D.logAcc = 0;
    stepLogistics(w, c.logistics);
  }
  strike(w, swarmCounts(w).defense);
}

// ------------------------------------------------------------------------------------------------ view
/** Dyson status (and Projects.dysonView): what the renderer's sky and the Swarm Control Hub's panel show. */
export function dysonView(w: World): DysonView {
  const c = swarmCounts(w);
  const D = w.state.space?.dyson;
  const perReceiver = Math.floor((c.energy * KW_PER) / Math.max(1, c.receivers));
  return {
    units: c.total, max: DYSON_TOTAL, pct: Math.min(1, c.total / DYSON_TOTAL), alloc: { ...c.alloc }, complete: hasFlag(w, 'dyson_complete'),
    energy: c.energy, defense: c.defense, logistics: c.logistics, receivers: c.receivers, beamKW: c.energy * KW_PER, perReceiver,
    receiverKW: Math.min(20000, 5000 + perReceiver), strike: Math.floor(Math.min(90, 12 + c.defense * 0.03)), perCycle: Math.floor(c.logistics / 5),
    moved: D?.moved ?? 0, builders: c.builders, built: D?.built ?? 0, sentinels: c.sentinels,
  };
}
