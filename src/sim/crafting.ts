// The player's hands: the hand-crafting queue (Services/Crafting), gathering from nodes and filling water jars
// (Services/World). Ingredients are taken when a craft is queued; science kits made by hand go straight into the
// world store, where labs draw them.
import { recipeUnlocked } from './buildings';
import { bagAdd, itemName, storeAdd, storeCount, takeSet } from './inventory';
import { mod } from './mods';
import { perkCraft } from './perks';
import { discover } from './research';
import { rand } from './rng';
import { stat } from './stats';
import { storyEvent } from './story';
import type { NodeState, Result } from './types';
import { emit, isWater, notify, type World } from './world';

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = (error: string): Result<never> => ({ ok: false, error });

/** Crafting.craft: queue n crafts (1..100) of a hand recipe; returns how many were queued. */
export function craft(w: World, rid: string, n = 1): Result<number> {
  const r = w.db.recipes.get(rid);
  if (!r) return fail('Unknown recipe');
  if (!r.cats.includes('hand')) return fail('This needs a machine');
  if (!recipeUnlocked(w, r)) return fail('Not researched yet');
  const want = Math.min(Math.max(Math.floor(Number.isFinite(n) ? n : 1), 1), 100);
  let made = 0;
  for (let i = 0; i < want; i++) {
    const t = takeSet(w, r.ins);
    if (!t.ok) {
      if (made === 0) return fail(`Missing ${itemName(w, t.missing)}`);
      break;
    }
    made++;
  }
  const q = w.state.player.craft;
  const time = r.time / (1 + mod(w, 'craft'));
  const last = q[q.length - 1];
  if (last && last.recipe === rid) last.n += made;
  else q.push({ recipe: rid, n: made, t: 0, time });
  return ok(made);
}

/** Crafting.cancel: refunds the whole entry to the backpack. index is 0-based. */
export function cancelCraft(w: World, index: number): Result<null> {
  const q = w.state.player.craft;
  const e = q[index];
  if (!e) return fail('Nothing there');
  const r = w.db.recipes.get(e.recipe);
  for (const [item, n] of Object.entries(r?.ins ?? {})) bagAdd(w, item, n * e.n, true);
  q.splice(index, 1);
  return ok(null);
}

export function stepCrafting(w: World): void {
  const q = w.state.player.craft;
  const e = q[0];
  if (!e) return;
  // Perfect Stitch: the next crafts finish at once (Crafting: instantCrafts)
  if ((w.state.instantCrafts ?? 0) > 0 && e.t === 0) {
    w.state.instantCrafts! -= 1;
    e.t = e.time;
  }
  e.t += w.db.dt * perkCraft(w); // the Workshop Boost (perks.ts; off in Versus)
  if (e.t + 1e-9 < e.time) return;
  e.t = 0;
  e.n -= 1;
  const r = w.db.recipes.get(e.recipe);
  for (const [item, n] of Object.entries(r?.out ?? {})) {
    if (w.db.items.get(item)?.cat === 'science') {
      const world = w.state.player.world;
      storeAdd(w, world, item, n);
      if (e.n <= 0) notify(w, `${itemName(w, item)} went straight to research (Storehouse: ${storeCount(w, world, item)}).`, 'good');
    } else {
      bagAdd(w, item, n);
    }
    stat(w, 'prod', item, n);
    storyEvent(w, 'craft', item, n);
  }
  emit(w, { type: 'craft_done', recipe: e.recipe });
  if (e.n <= 0) q.shift();
}

// ------------------------------------------------------------------------------------------ gathering
/** The best tool tier of a kind in the backpack (World.bestTool). */
export function bestTool(w: World, kind: string): number {
  let tier = 0;
  for (const [id, n] of Object.entries(w.state.player.bag)) {
    const tool = w.db.items.get(id)?.tool;
    if (n > 0 && tool && tool.kind === kind && tool.tier > tier) tier = tool.tier;
  }
  return tier;
}

const TOOL_NAME: Record<string, string> = { axe: 'axe', pick: 'pickaxe', weapon: 'spear' };

/** What one gather gives: 1 + tool tier + the gather modifier (its fraction as a chance), into the backpack. */
function reward(w: World, kind: string, item: string, tier: number): number {
  let n = 1 + tier;
  const g = mod(w, 'gather');
  if (g > 0 && rand(w.state) < g % 1) n += 1;
  n += Math.floor(g);
  bagAdd(w, item, n);
  stat(w, 'prod', item, n);
  storyEvent(w, 'gather', item, n);
  if (!w.state.disc[item]) discover(w, item);
  void kind;
  return n;
}

const INTERACT_STUDS = 14 + 10;

function nodeById(w: World, id: number): NodeState | undefined {
  return w.state.nodes.find((n) => n.id === id);
}

/** World.gather: one gather from a node (the client holds the prompt; the server rule is instant). */
export function gather(w: World, nodeId: number): Result<number> {
  const body = w.state.combat;
  if (body && (body.deadUntil !== undefined || (body.stoneUntil ?? 0) > w.state.tick)) return fail(body.deadUntil !== undefined ? 'You blacked out' : 'You are stone');
  const node = nodeById(w, nodeId);
  if (!node) return fail('Nothing to gather there');
  if (node.kind === 'relay_wreck') return fail('Construction bots clear the relay wreckage: Build mode > Deconstruct');
  if (node.left <= 0) return fail('Already picked clean; it grows back soon');
  const p = w.state.player;
  if (w.state.settings.enforceReach && Math.hypot(node.cx + 0.5 - p.x, node.cz + 0.5 - p.z) > INTERACT_STUDS / w.db.data.config.CELL) {
    return fail('Too far away');
  }
  const rule = w.db.nodeTool[node.kind];
  let tier = 0;
  if (rule && rule[0] !== '') {
    tier = bestTool(w, rule[0]);
    if (tier < rule[1]) {
      const tn = TOOL_NAME[rule[0]] ?? rule[0];
      return fail(`You need a ${rule[1] >= 2 ? 'better ' : ''}${tn} to gather ${itemName(w, node.item)}`);
    }
  }
  if (node.kind !== 'water') {
    node.left -= 1;
    if (node.left <= 0) {
      const respawn = w.db.difficulty[w.state.difficulty]?.respawn ?? w.db.data.config.NODE_RESPAWN;
      node.regrowAt = w.state.tick + Math.round(respawn * w.db.hz);
    }
  }
  const n = reward(w, node.kind, node.item, tier);
  emit(w, { type: 'gather', node: node.id, item: node.item, n });
  return ok(n);
}

/** The node standing on a cell, if any. */
export function nodeAtCell(w: World, cx: number, cz: number): NodeState | undefined {
  return w.rt.nodeAt.get(cz * w.state.map.width + cx);
}

/** World.fillWater: a water jar from the edge of any water (within reach of the player when enforceReach is on). */
export function fillWater(w: World, cx?: number, cz?: number): Result<number> {
  const p = w.state.player;
  const x = cx ?? Math.floor(p.x);
  const z = cz ?? Math.floor(p.z);
  const range = Math.ceil(w.db.data.config.INTERACT_RANGE / w.db.data.config.CELL);
  let near = false;
  for (let dz = -range; dz <= range && !near; dz++) for (let dx = -range; dx <= range && !near; dx++) near = isWater(w, x + dx, z + dz);
  if (!near) return fail('Walk right up to the water\'s edge to fill a jar');
  if (w.state.settings.enforceReach && Math.hypot(x + 0.5 - p.x, z + 0.5 - p.z) > INTERACT_STUDS / w.db.data.config.CELL) {
    return fail('Too far away');
  }
  return ok(reward(w, 'water', 'water', 0));
}

/** Emptied nodes grow back after the difficulty's respawn time. */
export function stepNodes(w: World): void {
  const now = w.state.tick;
  const regrow = (list: NodeState[]) => {
    for (const n of list) {
      if (n.regrowAt !== undefined && now >= n.regrowAt) {
        n.left = n.max;
        delete n.regrowAt;
      }
    }
  };
  regrow(w.state.nodes);
  // the areas the player is not in grow back too (areas.ts)
  if (w.state.areas && now % w.db.hz === 0) for (const k of Object.keys(w.state.areas).sort()) regrow(w.state.areas[k]!.nodes);
}
