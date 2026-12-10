// Player commands (the source's State.req actions) as plain objects, so a UI, a replay or a network layer can send
// them: apply(world, cmd) -> Result. Every command is also exported as a function (index.ts).
import {
  getBuilding, insert, place, remove, rotate, setFilter, setLimit, setRecipe, take, upgrade,
} from './buildings';
import { cancelCraft, craft, fillWater, gather } from './crafting';
import { bagAdd, bagCount, bagRoom, bagTake, nearStore, storeAdd, storeCount, storeTake } from './inventory';
import { markModsDirty } from './mods';
import { assign, buyChar, recruit, useAbility } from './people';
import { chooseResearch, completeTech, experiment, recheckResearch, unqueueResearch } from './research';
import { setBeltItem } from './logistics';
import { completeObjective, storyCheck } from './story';
import type { Result } from './types';
import { BELTISH, def, notify, type World } from './world';

export type Command =
  | { type: 'place'; id: string; cx: number; cz: number; rot: number }
  | { type: 'remove'; uid: string }
  | { type: 'rotate'; uid: string }
  | { type: 'setRecipe'; uid: string; recipe: string | null }
  | { type: 'setFilter'; uid: string; item: string | null }
  | { type: 'setLimit'; uid: string; n: number | null; item?: string }
  | { type: 'upgrade'; uid: string }
  | { type: 'insert'; uid: string; item?: string | null; n?: number | null }
  | { type: 'take'; uid: string; only?: string | null }
  | { type: 'startResearch'; tech: string }
  | { type: 'unqueueResearch'; tech: string }
  | { type: 'craft'; recipe: string; n?: number }
  | { type: 'cancelCraft'; index: number }
  | { type: 'gather'; node: number }
  | { type: 'fillWater'; cx?: number; cz?: number }
  | { type: 'experiment'; a: string; b: string }
  | { type: 'storePut'; item: string; n: number }
  | { type: 'storeTake'; item: string; n: number }
  | { type: 'assign'; who: string; uid: string | null }
  | { type: 'buyChar'; id: string }
  | { type: 'ability'; id: string }
  | { type: 'movePlayer'; x: number; z: number }
  | { type: 'setDifficulty'; id: string }
  | { type: 'completeObjective'; chapter: string; index: number };

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = (error: string): Result<never> => ({ ok: false, error });

/** Requests store_put: backpack -> storehouse. */
export function storePut(w: World, item: string, n: number): Result<number> {
  if (typeof item !== 'string' || !Number.isFinite(n) || n < 1) return fail('Bad args');
  if (!nearStore(w)) return fail('Go back to the area of your Dawnhold Storehouse to store items');
  const k = Math.min(Math.floor(n), bagCount(w, item));
  if (k <= 0 || !bagTake(w, item, k)) return fail('You have none');
  storeAdd(w, w.state.player.world, item, k);
  return ok(k);
}

/** Requests store_take: storehouse -> backpack (only what fits). */
export function storeTakeCmd(w: World, item: string, n: number): Result<number> {
  if (typeof item !== 'string' || !Number.isFinite(n) || n < 1) return fail('Bad args');
  if (!nearStore(w)) return fail('Go back to the area of your Dawnhold Storehouse to take items');
  const world = w.state.player.world;
  let k = Math.min(Math.floor(n), storeCount(w, world, item));
  if (k <= 0) return fail('None in store');
  k = Math.min(k, bagRoom(w, item));
  if (k <= 0) return fail('Backpack full: store or use something first');
  if (!storeTake(w, world, item, k)) return fail('None in store');
  bagAdd(w, item, k);
  return ok(k);
}

export function movePlayer(w: World, x: number, z: number): Result<null> {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return fail('Bad position');
  w.state.player.x = Math.min(Math.max(x, 0), w.state.map.width);
  w.state.player.z = Math.min(Math.max(z, 0), w.state.map.height);
  return ok(null);
}

/** Difficulty.set: mods, node sizes (capacity = base x nodeMult) and research already paid for at the new cost. */
export function setDifficulty(w: World, id: string): Result<string> {
  const d = w.db.difficulty[id];
  if (!d) return fail('Unknown difficulty');
  w.state.difficulty = id;
  for (const n of w.state.nodes) {
    if (n.kind === 'water') continue;
    const cap = Math.max(1, Math.floor(n.base * d.nodeMult + 0.5));
    if (cap === n.max) continue;
    if (n.left >= n.max) {
      if (n.left > 0) n.left = cap;
    } else {
      n.left = Math.min(n.left, cap);
    }
    n.max = cap;
  }
  markModsDirty(w);
  w.rt.powerDirty = true;
  recheckResearch(w);
  notify(w, `Difficulty: ${d.name}`, 'info');
  return ok(id);
}

export function apply(w: World, c: Command): Result<unknown> {
  switch (c.type) {
    case 'place': return place(w, c.id, c.cx, c.cz, c.rot);
    case 'remove': return remove(w, c.uid);
    case 'rotate': return rotate(w, c.uid);
    case 'setRecipe': return setRecipe(w, c.uid, c.recipe);
    case 'setFilter': return setFilter(w, c.uid, c.item);
    case 'setLimit': return setLimit(w, c.uid, c.n, c.item);
    case 'upgrade': return upgrade(w, c.uid);
    case 'insert': return insert(w, c.uid, c.item, c.n);
    case 'take': return take(w, c.uid, c.only);
    case 'startResearch': return chooseResearch(w, c.tech);
    case 'unqueueResearch': return unqueueResearch(w, c.tech);
    case 'craft': return craft(w, c.recipe, c.n);
    case 'cancelCraft': return cancelCraft(w, c.index);
    case 'gather': return gather(w, c.node);
    case 'fillWater': return fillWater(w, c.cx, c.cz);
    case 'experiment': return experiment(w, c.a, c.b);
    case 'storePut': return storePut(w, c.item, c.n);
    case 'storeTake': return storeTakeCmd(w, c.item, c.n);
    case 'assign': return assign(w, c.who, c.uid);
    case 'buyChar': return buyChar(w, c.id);
    case 'ability': return useAbility(w, c.id);
    case 'movePlayer': return movePlayer(w, c.x, c.z);
    case 'setDifficulty': return setDifficulty(w, c.id);
    case 'completeObjective': return completeObjective(w, c.chapter, c.index);
    default: {
      const never: never = c;
      return fail(`Unknown command ${(never as { type: string }).type}`);
    }
  }
}

/** Sandbox / test helpers (not player actions). */
export const debug = {
  /** puts an item on an empty belt-like cell */
  putOnBelt(w: World, uid: string, item: string): Result<null> {
    const b = getBuilding(w, uid);
    if (!b || !BELTISH[def(w, b).kind]) return fail('Not a belt');
    if (b.item !== undefined) return fail('Occupied');
    setBeltItem(w, b, item, -1);
    return ok(null);
  },
  give(w: World, item: string, n: number): void {
    w.state.player.bag[item] = (w.state.player.bag[item] ?? 0) + n;
  },
  addToStore(w: World, item: string, n: number, world = w.state.player.world): void {
    storeAdd(w, world, item, n);
  },
  research(w: World, id: string): void {
    completeTech(w, id);
  },
  recruit(w: World, id: string): Result<null> {
    const r = recruit(w, id);
    storyCheck(w);
    return r;
  },
  setArc(w: World, arc: number): void {
    w.state.arc = arc;
  },
};
