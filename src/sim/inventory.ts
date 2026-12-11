// The player's backpack and the per-world storehouse (Kingdom bag* / store* functions).
import type { Counts } from '../data/types';
import { distToStorehouse } from './buildings';
import { mods } from './mods';
import { storeWorldOf } from './planets';
import { suitExtraSlots } from './suit';
import { perkBag } from './perks';
import { radioReach } from './specials';
import { homeWorld, planetOf, type World } from './world';

/**
 * The store a world or area draws on: every Earth region shares the Earth store (Kingdom stores are per world); the
 * Sun's Dyson yard keeps Mercury's (Planets storeAt).
 */
export function storeKey(w: World, area: string): string {
  return storeWorldOf(planetOf(w, area));
}

export function store(w: World, world: string): Counts {
  const key = storeKey(w, world);
  let s = w.state.stores[key];
  if (!s) {
    s = {};
    w.state.stores[key] = s;
  }
  return s;
}

export function storeCount(w: World, world: string, item: string): number {
  return store(w, world)[item] ?? 0;
}

export function storeAdd(w: World, world: string, item: string, n: number): void {
  if (n === 0) return;
  const s = store(w, world);
  const v = (s[item] ?? 0) + n;
  if (v <= 0) delete s[item];
  else s[item] = v;
}

export function storeTake(w: World, world: string, item: string, n: number): boolean {
  if (storeCount(w, world, item) < n) return false;
  storeAdd(w, world, item, -n);
  return true;
}

/**
 * Kingdom.nearStore: in wave 1 the whole map is one region, so the store is in reach (settings.storeAlwaysNear). A
 * Radio Tower with Telephone's remote_store reaches it from anywhere on its world.
 */
export function nearStore(w: World): boolean {
  if (w.state.sea || w.state.voyage) return false; // aboard: the backpack only
  const world = w.state.player.world;
  // off Earth there is no Storehouse: a Radio Tower with Telephone's remote_store reaches the world's store
  if (planetOf(w, world) !== homeWorld(w)) return radioReach(w);
  if (w.state.settings.storeAlwaysNear) return true;
  if (radioReach(w)) return true;
  const range = w.db.data.config.STORE_RANGE / w.db.data.config.CELL;
  return distToStorehouse(w, w.state.player.world, w.state.player.x, w.state.player.z) <= range;
}

export function bagSlots(w: World): number {
  const cfg = w.db.data.config;
  const extra = (w.state.player.bag['satchel'] ?? 0) > 0 ? cfg.SATCHEL_SLOTS : 0;
  return cfg.BAG_SLOTS + extra + (mods(w)['backpack'] ?? 0) + suitExtraSlots(w) + perkBag(w);
}

export function bagUsed(w: World): number {
  let used = 0;
  for (const [id, n] of Object.entries(w.state.player.bag)) {
    used += Math.ceil(n / (w.db.items.get(id)?.stack ?? 100));
  }
  return used;
}

export function bagCount(w: World, item: string): number {
  return w.state.player.bag[item] ?? 0;
}

/** How many of an item still fit in the bag (free stacks plus the top-up of its last stack). */
export function bagRoom(w: World, item: string): number {
  const stack = w.db.items.get(item)?.stack ?? 100;
  const have = bagCount(w, item);
  return Math.max(0, (bagSlots(w) - bagUsed(w)) * stack + ((stack - (have % stack)) % stack));
}

/** Adds to the bag; what doesn't fit goes to the player's world store. Returns the amount that fit. */
export function bagAdd(w: World, item: string, n: number, quiet = false): number {
  if (n <= 0) return 0;
  const free = bagRoom(w, item);
  const fit = Math.min(n, Math.max(free, 0));
  if (fit > 0) w.state.player.bag[item] = bagCount(w, item) + fit;
  if (fit < n) {
    storeAdd(w, w.state.player.world, item, n - fit);
    if (!quiet) {
      const name = w.db.items.get(item)?.name ?? item;
      w.events.push({ type: 'notify', text: `Backpack full: ${n - fit} ${name} sent to the storehouse`, kind: 'info' });
    }
  }
  return fit;
}

export function bagTake(w: World, item: string, n: number): boolean {
  const have = bagCount(w, item);
  if (have < n) return false;
  if (have - n <= 0) delete w.state.player.bag[item];
  else w.state.player.bag[item] = have - n;
  return true;
}

/** What the player can draw on: bag, plus the world store when near it. */
export function available(w: World, item: string): number {
  let n = bagCount(w, item);
  if (nearStore(w)) n += storeCount(w, w.state.player.world, item);
  return n;
}

/** Kingdom.takeSet: atomically takes a set of items (bag first, then the store when near). Returns the missing item. */
export function takeSet(w: World, ins: Counts, mult = 1): { ok: true } | { ok: false; missing: string } {
  const near = nearStore(w);
  const world = w.state.player.world;
  for (const [item, need] of Object.entries(ins)) {
    const have = bagCount(w, item) + (near ? storeCount(w, world, item) : 0);
    if (have < need * mult) return { ok: false, missing: item };
  }
  for (const [item, need] of Object.entries(ins)) {
    let left = need * mult;
    const fromBag = Math.min(left, bagCount(w, item));
    if (fromBag > 0) bagTake(w, item, fromBag);
    left -= fromBag;
    if (left > 0) storeTake(w, world, item, left);
  }
  return { ok: true };
}

export function itemName(w: World, id: string): string {
  return w.db.items.get(id)?.name ?? id;
}
