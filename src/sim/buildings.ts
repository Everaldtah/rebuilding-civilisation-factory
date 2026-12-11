// Buildings: placement on the grid (Factory.canPlace / place / remove / rotate), the per-building requests
// (set_recipe, set_filter, set_limit, upgrade, insert, take) and what a building accepts from belts and inserters.
import type { BuildingDef, Counts, RecipeDef } from '../data/types';
import { footprint } from './db';
import { defenseAccepts } from './defenses';
import {
  bagAdd, bagCount, bagTake, itemName, nearStore, storeAdd, storeCount, takeSet,
} from './inventory';
import { hasFlag } from './mods';
import { unassignAt } from './people';
import { isPort, portAccepts, takeDocked } from './robots';
import { storyEvent } from './story';
import type { BuildingState, Limit, Result, Rot } from './types';
import {
  at, BELTISH, cellIndex, def, dir, emit, floorOf, gridOf, homeWorld, inBounds, isWater, mapOf, planetOf, tagsAt, type World,
} from './world';

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = (error: string): Result<never> => ({ ok: false, error });

export function cellsOf(d: BuildingDef, cx: number, cz: number, rot: number): [number, number][] {
  const [fw, fd] = footprint(d, rot);
  const out: [number, number][] = [];
  for (let x = cx; x < cx + fw; x++) for (let z = cz; z < cz + fd; z++) out.push([x, z]);
  return out;
}

/** Footprint centre in cells (Factory.centerOf / CELL). */
export function centerOf(d: BuildingDef, cx: number, cz: number, rot: number): [number, number] {
  const [fw, fd] = footprint(d, rot);
  return [cx + fw / 2, cz + fd / 2];
}

export function recipeUnlocked(w: World, r: RecipeDef): boolean {
  if (r.start) return true;
  const t = w.db.recipeTech[r.id];
  return t !== undefined && w.state.research.done[t] === true;
}

export function recipeFits(d: BuildingDef, r: RecipeDef): boolean {
  return r.cats.some((c) => d.cats?.includes(c) ?? false);
}

export function distToStorehouse(w: World, world: string, x: number, z: number): number {
  let best = Infinity;
  for (const b of w.state.buildings) {
    if (b.world !== world || def(w, b).kind !== 'storehouse') continue;
    const [sx, sz] = centerOf(def(w, b), b.cx, b.cz, b.rot);
    best = Math.min(best, Math.hypot(sx - x, sz - z));
  }
  return best;
}

function planetName(w: World, area: string): string {
  const p = planetOf(w, area);
  return p === homeWorld(w) ? 'Earth' : `${p[0]!.toUpperCase()}${p.slice(1)}`;
}

// ------------------------------------------------------------------------------------------ registry
function depositUnder(w: World, d: BuildingDef, cx: number, cz: number, rot: number, want?: string, area?: string): string | undefined {
  const count = new Map<string, number>();
  for (const [x, z] of cellsOf(d, cx, cz, rot)) {
    for (const t of tagsAt(w, x, z, area)) {
      if (!t.startsWith('deposit:')) continue;
      const item = t.slice(8);
      if (want && item !== want) continue;
      count.set(item, (count.get(item) ?? 0) + 1);
    }
  }
  let best: string | undefined;
  let bn = 0;
  for (const [item, n] of [...count].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    if (n > bn) [best, bn] = [item, n];
  }
  return best;
}

export function register(w: World, b: BuildingState): void {
  const d = def(w, b);
  w.rt.byUid.set(b.uid, b);
  if (d.kind === 'extractor' && !d.out && !b.deposit) {
    const need = d.needs?.startsWith('deposit:') ? d.needs.slice(8) : undefined;
    const dep = depositUnder(w, d, b.cx, b.cz, b.rot, need && need !== 'any' ? need : undefined, b.world);
    if (dep) b.deposit = dep;
  }
  if (mapOf(w, b.world)) {
    // Colony Platforms are a floor layer of their own: buildings stand on them (Factory floors)
    const g = d.kind === 'platform' ? floorOf(w, b.world) : gridOf(w, b.world);
    for (const [x, z] of cellsOf(d, b.cx, b.cz, b.rot)) g.set(cellIndex(w, x, z, b.world), b);
  }
  w.rt.topoDirty = true;
  w.rt.powerDirty = true;
  w.rt.roboDirty = true;
  w.rt.crates = undefined;
}

export function unregister(w: World, b: BuildingState): void {
  const d = def(w, b);
  const g = d.kind === 'platform' ? floorOf(w, b.world) : gridOf(w, b.world);
  for (const [x, z] of cellsOf(d, b.cx, b.cz, b.rot)) {
    const k = cellIndex(w, x, z, b.world);
    if (g.get(k) === b) g.delete(k);
  }
  w.rt.byUid.delete(b.uid);
  w.rt.outs.delete(b.uid);
  const i = w.state.buildings.indexOf(b);
  if (i >= 0) w.state.buildings.splice(i, 1);
  w.rt.topoDirty = true;
  w.rt.powerDirty = true;
  w.rt.roboDirty = true;
  w.rt.crates = undefined;
}

function newB(w: World, id: string, world: string, cx: number, cz: number, rot: Rot): BuildingState {
  const uid = `b${w.state.nextUid}`;
  w.state.nextUid += 1;
  return {
    uid, id, world, cx, cz, rot, lvl: 1, inp: {}, out: {}, fuel: {}, prog: 0, status: 'idle', t: 0, acc: 0, burn: 0,
    rr: 0, sat: 0, wants: false,
  };
}

export function getBuilding(w: World, uid: string): BuildingState | undefined {
  return w.rt.byUid.get(uid);
}

// ------------------------------------------------------------------------------------------ placement
const BUILD_REACH_STUDS = 70;

function countTagged(w: World, tag: string, x0: number, z0: number, radius: number, area?: string): number {
  let n = 0;
  for (let z = Math.floor(z0 - radius - 1); z <= z0 + radius + 1; z++) {
    for (let x = Math.floor(x0 - radius - 1); x <= x0 + radius + 1; x++) {
      if (Math.hypot(x + 0.5 - x0, z + 0.5 - z0) <= radius && tagsAt(w, x, z, area).includes(tag)) n++;
    }
  }
  return n;
}

function waterNear(w: World, x0: number, z0: number, half: number, area?: string): boolean {
  for (let z = Math.floor(z0 - half); z < z0 + half; z++) {
    for (let x = Math.floor(x0 - half); x < x0 + half; x++) if (isWater(w, x, z, area)) return true;
  }
  return false;
}

/**
 * Factory.canPlace on the grid. `byPlayer` adds the reach check when settings.enforceReach is on.
 * Needs (source radii in studs / Config.CELL): forest = 3 forest cells within 7 cells of the footprint centre,
 * brush = 2 brush cells within 6, water = a water cell within the 4-cell square around the centre,
 * deposit:<item> = a footprint cell on that deposit (deposit:any = any deposit).
 */
export function canPlace(w: World, world: string, id: string, cx: number, cz: number, rot: number, byPlayer = false): Result<null> {
  const d = w.db.buildings.get(id);
  if (!d) return fail('Unknown building');
  // the project sites simulated (projects.ts): the Lunar Slipway and the Transit Tube Terminal
  if (d.kind === 'project' && d.project !== 'slipway' && d.project !== 'tube') return fail('Not available in this version');
  if (d.kind === 'platform') return platformPlace(w, world, d, cx, cz, rot, byPlayer);
  if (d.onlyOn && d.onlyOn !== planetOf(w, world)) return fail(`Only on ${d.onlyOn[0]!.toUpperCase()}${d.onlyOn.slice(1)}`);
  if (!mapOf(w, world)) return fail('Nobody has been there yet');
  if (d.worlds && !d.worlds.includes(planetOf(w, world))) return fail(`Not on ${planetName(w, world)}`);
  if (d.id === 'storehouse' && world !== homeWorld(w) && w.state.buildings.some((b) => b.id === 'storehouse')) return fail('The Storehouse stays at the home camp');
  if (d.launch && w.state.buildings.some((b) => b.id === id && b.world === world)) return fail('One per world');
  const cells = cellsOf(d, cx, cz, rot);
  for (const [x, z] of cells) if (!inBounds(w, x, z, world)) return fail('Outside the map');
  for (const [x, z] of cells) if (at(w, world, x, z)) return fail('Something is already there');
  const cfg = w.db.data.config;
  const [x0, z0] = centerOf(d, cx, cz, rot);
  if (byPlayer && w.state.settings.enforceReach) {
    const p = w.state.player;
    if (Math.hypot(x0 - p.x, z0 - p.z) > BUILD_REACH_STUDS / cfg.CELL) return fail('Too far away');
  }
  const floor = floorOf(w, world);
  for (const [x, z] of cells) {
    if (isWater(w, x, z, world) && !floor.has(cellIndex(w, x, z, world))) return fail("Can't build on water or empty space");
  }
  const need = d.needs;
  if (need) {
    if (need === 'forest' && countTagged(w, 'forest', x0, z0, 28 / cfg.CELL, world) < 3) return fail('Needs at least 3 trees nearby');
    if (need === 'brush' && countTagged(w, 'brush', x0, z0, 24 / cfg.CELL, world) < 2) return fail('Needs grass or vines nearby');
    if (need === 'water' && !waterNear(w, x0, z0, Math.ceil(14 / cfg.CELL), world)) return fail('Must be next to water');
    if (need.startsWith('deposit:')) {
      const item = need.slice(8);
      if (!depositUnder(w, d, cx, cz, rot, item === 'any' ? undefined : item, world)) {
        return fail(`Must stand on a ${item === 'any' ? 'mineral' : itemName(w, item)} deposit`);
      }
    }
  }
  return ok(null);
}

/**
 * Factory platformPlace: a Colony Platform never goes over a building or another platform, nor over trees and rocks;
 * the first one is laid where some ground or water lies under it (not wholly over empty space); after that a platform that touches another (edge or
 * corner) may reach out over empty space, so a deck grows in every direction.
 */
function platformPlace(w: World, world: string, d: BuildingDef, cx: number, cz: number, rot: number, byPlayer: boolean): Result<null> {
  if (!mapOf(w, world)) return fail('Nobody has been there yet');
  const cells = cellsOf(d, cx, cz, rot);
  const floor = floorOf(w, world);
  const grid = gridOf(w, world);
  for (const [x, z] of cells) if (!inBounds(w, x, z, world)) return fail("That's past the edge of this world's map");
  for (const [x, z] of cells) {
    const k = cellIndex(w, x, z, world);
    if (floor.has(k)) return fail('A platform is already there');
    if (grid.has(k)) return fail('Clear the buildings here first, then lay the platform');
    const n = world === w.state.player.world ? w.rt.nodeAt.get(k) : undefined;
    if (n && n.left > 0) return fail('Clear the trees and rocks here first (or mark them for the construction bots)');
  }
  if (byPlayer && w.state.settings.enforceReach) {
    const [x0, z0] = centerOf(d, cx, cz, rot);
    const p = w.state.player;
    if (Math.hypot(x0 - p.x, z0 - p.z) > BUILD_REACH_STUDS / w.db.data.config.CELL) return fail('Too far away');
  }
  const [fw, fd] = footprint(d, rot);
  let joins = false;
  for (let i = -1; i <= fw && !joins; i++) {
    for (let j = -1; j <= fd && !joins; j++) {
      if (i !== -1 && j !== -1 && i !== fw && j !== fd) continue;
      if (inBounds(w, cx + i, cz + j, world) && floor.has(cellIndex(w, cx + i, cz + j, world))) joins = true;
    }
  }
  // a first platform sits on the highest ground or water under it: some of its footprint must be something
  if (!joins && cells.every(([x, z]) => tagsAt(w, x, z, world).includes('void'))) {
    return fail('Lay the first platform on solid ground, then build out from it');
  }
  return ok(null);
}

/** Place a building with no player and no payment (the storehouse, sandbox setups, later: construction bots). */
export function placeAuto(
  w: World, world: string, id: string, cx: number, cz: number, rot: number,
  opts: { recipe?: string; filter?: string; limit?: Limit } = {},
): Result<string> {
  const r = canPlace(w, world, id, cx, cz, rot, false);
  if (!r.ok) return r;
  const b = newB(w, id, world, Math.floor(cx), Math.floor(cz), (Math.floor(rot) % 4) as Rot);
  if (opts.recipe) b.recipe = opts.recipe;
  if (opts.filter) b.filter = opts.filter;
  if (opts.limit) b.limit = opts.limit;
  w.state.buildings.push(b);
  register(w, b);
  emit(w, { type: 'build', id, uid: b.uid });
  storyEvent(w, 'build', id, 1);
  return ok(b.uid);
}

/** F.place: costs the building item (backpack, then the storehouse when near it). */
export function place(w: World, id: string, cx: number, cz: number, rot: number): Result<string> {
  const d = w.db.buildings.get(id);
  if (!d || !w.db.items.has(id)) return fail('Unknown building');
  if (![cx, cz, rot].every((v) => typeof v === 'number' && Number.isFinite(v))) return fail('Bad cell');
  cx = Math.floor(cx);
  cz = Math.floor(cz);
  rot = ((Math.floor(rot) % 4) + 4) % 4;
  const world = w.state.player.world;
  const r = canPlace(w, world, id, cx, cz, rot, true);
  if (!r.ok) return r;
  if (!takeSet(w, { [id]: 1 }).ok) return fail(`You need a ${itemName(w, id)} (craft it first)`);
  const b = newB(w, id, world, cx, cz, rot as Rot);
  w.state.buildings.push(b);
  register(w, b);
  emit(w, { type: 'build', id, uid: b.uid });
  storyEvent(w, 'build', id, 1);
  return ok(b.uid);
}

/**
 * F.remove: the building item and its contents go back to the backpack (overflow to the store). `sink` (construction
 * robots, ghosts.ts): no player; the building and its contents go there instead (a Bot Crate, else the store).
 */
export function remove(w: World, uid: string, sink?: (item: string, n: number) => void): Result<null> {
  const b = getBuilding(w, uid);
  if (!b) return fail('Not found');
  const d = def(w, b);
  if (d.protected) return fail("The storehouse can't be removed");
  if (b.id === 'storehouse') return fail('Protected');
  if (d.kind === 'platform') {
    const g = gridOf(w, b.world);
    for (const [x, z] of cellsOf(d, b.cx, b.cz, b.rot)) {
      if (g.has(cellIndex(w, x, z, b.world))) return fail('Take the buildings off this platform first');
    }
  }
  const give: Counts = { [b.id]: 1 };
  for (const inv of [b.inp, b.out, b.fuel]) for (const [item, n] of Object.entries(inv)) give[item] = (give[item] ?? 0) + n;
  if (b.item) give[b.item] = (give[b.item] ?? 0) + 1;
  for (const [item, n] of Object.entries(give)) {
    if (n <= 0) continue;
    if (sink) sink(item, n);
    else bagAdd(w, item, n, true);
  }
  if (b.worker) unassignAt(w, uid);
  unregister(w, b);
  emit(w, { type: 'remove', id: b.id, uid });
  return ok(null);
}

/** F.rotate: only square buildings turn in place; the worker stays. */
export function rotate(w: World, uid: string): Result<Rot> {
  const b = getBuilding(w, uid);
  if (!b) return fail('Not found');
  const [fw, fd] = footprint(def(w, b), b.rot);
  if (fw !== fd) return fail('Only square buildings rotate in place');
  const d = def(w, b);
  const g = d.kind === 'platform' ? floorOf(w, b.world) : gridOf(w, b.world);
  for (const [x, z] of cellsOf(d, b.cx, b.cz, b.rot)) g.delete(cellIndex(w, x, z, b.world));
  b.rot = ((b.rot + 1) % 4) as Rot;
  for (const [x, z] of cellsOf(d, b.cx, b.cz, b.rot)) g.set(cellIndex(w, x, z, b.world), b);
  w.rt.topoDirty = true;
  w.rt.powerDirty = true;
  return ok(b.rot);
}

// ------------------------------------------------------------------------------------------ requests
export function setRecipe(w: World, uid: string, rid: string | null | undefined): Result<null> {
  const b = getBuilding(w, uid);
  if (!b || def(w, b).kind !== 'machine') return fail('Not a machine');
  if (rid == null) {
    delete b.recipe;
  } else {
    const r = w.db.recipes.get(rid);
    if (!r || !recipeFits(def(w, b), r)) return fail("This machine can't make that");
    if (!recipeUnlocked(w, r)) return fail('Not researched yet');
    if (b.recipe !== rid) {
      // buffered inputs the new recipe doesn't use go to the store
      for (const item of Object.keys(b.inp).sort()) {
        if (r.ins[item] === undefined) {
          storeAdd(w, b.world, item, b.inp[item] ?? 0);
          delete b.inp[item];
        }
      }
    }
    b.recipe = rid;
  }
  b.prog = 0;
  return ok(null);
}

export function setFilter(w: World, uid: string, item: string | null | undefined): Result<null> {
  const b = getBuilding(w, uid);
  const d = b && def(w, b);
  if (!b || !d || !(d.kind === 'unloader' || d.kind === 'splitter' || d.kind === 'inserter' || d.bot !== undefined)) {
    return fail('No filter here');
  }
  if (item != null) {
    const it = w.db.items.get(item);
    if (!it) return fail('Unknown item');
    if (d.bot && it.heavy) return fail('Heavy cargo only rides terraform bots');
    b.filter = item;
  } else {
    delete b.filter;
  }
  return ok(null);
}

/** F.setLimit: the Stock Governor (flag stock_governor from Relay Logic), machines and extractors. */
export function setLimit(w: World, uid: string, n: number | null | undefined, item?: string): Result<Limit | null> {
  const b = getBuilding(w, uid);
  if (!b) return fail('Not found');
  const d = def(w, b);
  if (d.bot === 'request') {
    if (n == null) delete b.limit;
    else if (!Number.isFinite(n)) return fail('Bad number');
    else b.limit = { n: Math.min(Math.max(Math.floor(n), 1), d.cap ?? 400) };
    return ok(b.limit ?? null);
  }
  if (!hasFlag(w, 'stock_governor')) return fail('Research Relay Logic first');
  if (d.kind !== 'machine' && d.kind !== 'extractor') return fail('Only machines and extractors take a stock limit');
  if (n == null) {
    delete b.limit;
  } else {
    if (!Number.isFinite(n)) return fail('Bad number');
    if (item != null && !w.db.items.has(item)) return fail('Unknown item');
    b.limit = { n: Math.min(Math.max(Math.floor(n), 1), 1e6) };
    if (item != null) b.limit.item = item;
  }
  return ok(b.limit ?? null);
}

/** Upgrade cost: the building's own recipe inputs x its current level (null at max level). */
export function upgradeCost(w: World, b: BuildingState): Counts | null {
  if (b.lvl >= def(w, b).maxLevel) return null;
  const r = w.db.recipes.get(b.id);
  if (!r) return null;
  const cost: Counts = {};
  for (const [item, n] of Object.entries(r.ins)) cost[item] = n * b.lvl;
  return cost;
}

export function upgrade(w: World, uid: string): Result<number> {
  const b = getBuilding(w, uid);
  if (!b) return fail('Not found');
  const cost = upgradeCost(w, b);
  if (!cost) return fail('Already at max level');
  const t = takeSet(w, cost);
  if (!t.ok) return fail(`Missing ${itemName(w, t.missing)}`);
  b.lvl += 1;
  w.rt.powerDirty = true;
  w.rt.roboDirty = true;
  return ok(b.lvl);
}

// ------------------------------------------------------------------------------------------ accepts / insertInto
/** How many of `item` b can take right now (Factory accepts). */
export function accepts(w: World, b: BuildingState, item: string): number {
  const d = def(w, b);
  const kind = d.kind;
  if (kind === 'storehouse') return 1e9;
  if (kind === 'hub') return portAccepts(w, b, item); // a Roboport docks construction and logistic bots
  if (kind === 'chest') {
    let total = 0;
    for (const n of Object.values(b.inp)) total += n;
    return Math.max(0, (d.cap ?? 400) - total);
  }
  if (kind === 'machine') {
    const r = b.recipe ? w.db.recipes.get(b.recipe) : undefined;
    const need = r?.ins[item];
    if (need === undefined) return 0;
    return Math.max(0, Math.max(need * 2, 4) - (b.inp[item] ?? 0));
  }
  if (kind === 'lab') {
    if (item === 'camera' || item === 'computer') return Math.max(0, 1 - (b.inp[item] ?? 0));
    if (!w.db.dpack.has(item)) {
      const tier = w.db.tierOf.get(item);
      if (tier === undefined || tier > (d.tier ?? 1)) return 0;
    }
    return Math.max(0, 10 - (b.inp[item] ?? 0));
  }
  if (kind === 'special' && d.turret) return defenseAccepts(w, b, item); // coil slugs, batteries (defenses.ts)
  if (kind === 'generator' && d.fuelled) {
    if (!w.db.items.get(item)?.fuel) return 0;
    let total = 0;
    for (const n of Object.values(b.fuel)) total += n;
    return Math.max(0, 10 - total);
  }
  return 0;
}

export function insertInto(w: World, b: BuildingState, item: string, n: number): void {
  const kind = def(w, b).kind;
  if (kind === 'storehouse') storeAdd(w, b.world, item, n);
  else if (kind === 'generator') b.fuel[item] = (b.fuel[item] ?? 0) + n;
  else b.inp[item] = (b.inp[item] ?? 0) + n;
}

function storable(w: World, id: string, chest: boolean): boolean {
  const it = w.db.items.get(id);
  if (!it) return false;
  return !(it.tool || (chest && it.wear) || it.food || it.heal || it.cat === 'building' || it.cat === 'block');
}

/** F.insert: from the backpack into a building. item = undefined: everything that building takes. */
export function insert(w: World, uid: string, item?: string | null, n?: number | null): Result<number> {
  const b = getBuilding(w, uid);
  if (!b) return fail('Not found');
  const d = def(w, b);
  if (d.kind === 'storehouse' && !(b.world === w.state.player.world && nearStore(w))) {
    return fail('Walk up to the Storehouse to deposit');
  }
  let moved = 0;
  const put = (it: string, want: number) => {
    const k = Math.min(accepts(w, b, it), bagCount(w, it), want);
    if (k > 0) {
      bagTake(w, it, k);
      insertInto(w, b, it, k);
      moved += k;
    }
  };
  const bagIds = () => Object.keys(w.state.player.bag).filter((id) => (w.state.player.bag[id] ?? 0) > 0).sort();
  if (item != null) {
    put(item, n ?? 1e9);
  } else if (d.kind === 'machine' && b.recipe) {
    for (const it of Object.keys(w.db.recipes.get(b.recipe)?.ins ?? {})) put(it, 1e9);
  } else if (d.kind === 'lab') {
    for (const it of w.db.allPacks) put(it, 1e9);
  } else if (d.kind === 'storehouse') {
    for (const it of bagIds()) if (storable(w, it, false)) put(it, 1e9);
  } else if (d.kind === 'generator') {
    for (const it of bagIds()) if (w.db.items.get(it)?.fuel) put(it, 1e9);
  } else if (d.kind === 'hub' && d.conRange !== undefined) {
    // a Roboport: every construction and logistic bot in the backpack, up to its free slots
    put('construction_bot', 1e9);
    put('logistic_bot', 1e9);
  } else if (d.bot) {
    // a bot crate set to an item takes that item; an unset Bot Crate takes building items, blocks and materials
    // (what construction bots build with and Request Crates draw on), never tools, clothes, food or medicine
    if (b.filter) {
      put(b.filter, 1e9);
    } else if (d.bot === 'store') {
      for (const it of bagIds()) {
        const x = w.db.items.get(it);
        if (x && !(x.tool || x.wear || x.food || x.heal)) put(it, 1e9);
      }
    }
  } else if (d.kind === 'chest') {
    for (const it of bagIds()) if (storable(w, it, true)) put(it, 1e9);
  }
  if (moved === 0) {
    if (d.kind === 'chest' && accepts(w, b, item ?? '') <= 0) return fail('This chest is full');
    if (d.kind === 'chest' && d.bot === 'request' && !b.filter && item == null) return fail('Pick the item this crate requests first');
    if (d.kind === 'machine' && !b.recipe) return fail('Choose a recipe first');
    if (d.kind === 'machine' && item == null) {
      const r = w.db.recipes.get(b.recipe!)!;
      const full = Object.keys(r.ins).every((it) => accepts(w, b, it) <= 0);
      return fail(full ? 'Its inputs are already full' : "Your backpack has none of this recipe's ingredients");
    }
    if (d.kind === 'lab' && item == null) return fail('Your backpack has no science kits this lab takes');
    if (d.kind === 'generator' && item == null) {
      return fail(d.fuelled ? 'Your backpack has nothing that burns (or the generator is full)' : 'This generator needs no fuel');
    }
    if (item != null && accepts(w, b, item) <= 0) return fail(`${d.name} does not take ${itemName(w, item)} right now`);
    return fail('Nothing to insert');
  }
  return ok(moved);
}

/** F.take: a building's outputs (a chest's contents) into the backpack. */
export function take(w: World, uid: string, only?: string | null): Result<number> {
  const b = getBuilding(w, uid);
  if (!b) return fail('Not found');
  let got = 0;
  if (isPort(w, b)) {
    // a Roboport: its docked bots (the ones out flying stay with it)
    for (const [item, n] of Object.entries(takeDocked(w, b))) {
      bagAdd(w, item, n, true);
      got += n;
    }
    if (got === 0) return fail('No bots docked here');
    return ok(got);
  }
  const src = def(w, b).kind === 'chest' ? b.inp : b.out;
  const ids = only != null ? [only] : Object.keys(src).sort();
  for (const it of ids) {
    const n = src[it] ?? 0;
    if (n > 0) {
      bagAdd(w, it, n, true);
      got += n;
    }
    delete src[it];
  }
  if (got === 0) return fail('Empty');
  return ok(got);
}

export function countBuilt(w: World, id: string, world?: string): number {
  let n = 0;
  for (const b of w.state.buildings) if (b.id === id && (!world || b.world === world)) n++;
  return n;
}

/** The building a belt-like/inserter cell faces, `k` cells ahead (negative = behind). */
export function ahead(w: World, b: BuildingState, k: number): BuildingState | undefined {
  const [dx, dz] = dir(b.rot);
  return at(w, b.world, b.cx + dx * k, b.cz + dz * k);
}

export function isBeltish(w: World, b: BuildingState): boolean {
  return BELTISH[def(w, b).kind] === true;
}

export { storeCount };
