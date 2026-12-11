// The Guide (the source's Client/UI/Guide.luau, ported as a headless, deterministic resolver): the story's next open
// objective, how to do it, where the nearest thing it needs is, a do-it action and, for objectives that need an item,
// the step-by-step plan (every gather, research, building and craft it takes, deepest first). Plus the science
// walkthroughs' step checks (Guide.lineState). Read-only: it never changes the world.
//
// The sentences are the source's (Defs/Guide and the client Guide), with the controls of this edition where the
// source names Roblox controls (see EDITION below and docs/SIM.md "Guide"). Distances are in cells, not studs.
import type { BuildingDef, Chapter, GuideCheck, GuideFind, GuideLine, RecipeDef } from '../data/types';
import { footprint, techTier } from './db';
import { recipeUnlocked } from './buildings';
import { bestTool, nodeAtCell } from './crafting';
import { bonusAt } from './people';
import { bossWhere, enemyDef } from './creatures';
import { statueFor, standingStatues } from './statues';
import { awayChars } from './story';
import { available, bagCount, bagRoom, nearStore, storeKey } from './inventory';
import { missingFor, techUnits } from './research';
import type { BuildingState, NodeState } from './types';
import { def, homeWorld, isWater, planetOf, type World } from './world';
import { generatorNeedsWorker, rebuildPower } from './power';
import { areaInfos, areaLandmarks, areaOfRegion, areasWithItem, MOON, regionOfArea, WRECK_KIND } from './areas';
import { lodestar, nextWaypoint, point16, bearing, sailGate, travelState } from './sea';
import { travelOptions } from './travel';
import { launchGate, legStatus, legTo, warpStatus, WARP } from './voyage';
import { IMPORTS, isPlanet as isPlanetId, propulsionOf, reachable as worldReachable, worldName } from './planets';
import { cargoWorlds, ops, SHIP_ITEM } from './spaceops';
import { sp } from './space';
import { DESIGNS, projectOf } from './projects';

/** Panels a step opens (the source's panel ids). */
export type GuidePanel = 'crafting' | 'techtree' | 'buildmenu' | 'roster' | 'inventory' | 'journal' | 'storehouse' | 'travel';

/** A do-it action: the UI runs it when the player presses the button (only offered when it can work right now). */
export type GuideAct =
  | { kind: 'craft'; label: string; recipe: string; n: number }
  | { kind: 'research'; label: string; tech: string }
  /** near: where it should go (cells; a generator beside the machine it powers, a pole between) */
  | { kind: 'place'; label: string; building: string; near?: [number, number] }
  /** Insert one item from the backpack (fuel into a generator) */
  | { kind: 'insert'; label: string; uid: string; item: string }
  /** sailing + space part 1: launch the Lodestar for a harbour / a quick trip from the Travel picker / a rocket launch /
   *  a slipway design */
  | { kind: 'sail'; label: string; dest: string }
  | { kind: 'travel'; label: string; to: string }
  | { kind: 'launch'; label: string; to: string }
  | { kind: 'design'; label: string; uid: string; design: string }
  /** space part 2: build the leg's rocket at this Launch Pad / install the Warpship's parts at the Warp Cradle */
  | { kind: 'rocket'; label: string; uid: string }
  | { kind: 'warp'; label: string; uid: string }
  | { kind: 'open'; label: string; uid: string }
  /** set the machine to the recipe (if it isn't) and Insert what the backpack holds for it */
  | { kind: 'machine'; label: string; uid: string; recipe: string }
  /** Take all from a building's outputs */
  | { kind: 'take'; label: string; uid: string }
  | { kind: 'assign'; label: string; who: string; uid: string }
  | { kind: 'experiment'; label: string; a: string; b: string }
  | { kind: 'storeTake'; label: string; item: string; n: number }
  /** space part 2: put carried items into this world's Storehouse (a rocket is built from the store) */
  | { kind: 'storePut'; label: string; item: string; n: number }
  /** open a cargo route (SpaceOps routeCreate: one Cargo Ship from the source store) */
  | { kind: 'route'; label: string; from: string; to: string; item: string };

export interface PlanStep {
  text: string;
  how: string;
  done: boolean;
  find?: GuideFind;
  label?: string;
  act?: GuideAct;
  panel?: GuidePanel;
  item?: string;
  n?: number;
}

export interface GuideStep {
  /** "1.2  The Dawnhold Pact" */
  chapter: string;
  chapterId: string;
  track: string;
  /** index of the objective in its chapter */
  index: number;
  kind: string;
  id?: string;
  title: string;
  how: string;
  find?: GuideFind;
  label?: string;
  panel?: GuidePanel;
  act?: GuideAct;
  plan?: PlanStep[];
}

/** A resolved "find": what to mark in the world (cells), and what it is. */
export interface GuideTarget {
  kind: 'node' | 'building' | 'deposit' | 'statue' | 'enemy' | 'landmark';
  /** footprint top-left cell and size */
  x: number;
  z: number;
  w: number;
  d: number;
  /** node id or building uid */
  node?: number;
  uid?: string;
  /** statue id / creature id (combat) */
  statue?: string;
  creature?: number;
  /** distance in cells from the point asked about */
  dist: number;
}

// ------------------------------------------------------------------------------------------------ edition texts
/**
 * Where this edition's controls differ from the Roblox game's, the guide says so. Everything else is the source's text.
 * (Gathering is a click on the node here, not a held prompt; the Storehouse is used by clicking it.)
 */
export const EDITION = {
  gatherVerb: 'click it (hold the mouse button to keep gathering)',
  fillWater: 'Walk to the edge of any river, lake or the sea and click the water: each click fills one jar.',
  carryToStore: (n: number, name: string) => `You carry ${n} ${name}: click the Storehouse and press Store all to put them in.`,
  takeFromStore: (n: number, name: string) => `${n} ${name} ${n === 1 ? 'is' : 'are'} in the Storehouse: click the Storehouse and click ${name} in the store to take ${n === 1 ? 'it' : 'them'} to your backpack.`,
  craftAtStore: 'Part of it is in the Storehouse: hand crafting uses the store when you stand next to it, so walk up to the Storehouse (marked) first.',
  machine: (machine: string, item: string) => `Walk to the ${machine} (follow the arrows). Click it, pick ${item} as its recipe, then press Insert. When it's done, press Take all.`,
  experiment: (a: string, b: string) => `Click a Research Bench: under Experiment, pick ${a} + ${b} and press Experiment (stand next to it).`,
  fight: 'Click the enemy to hit it with your best weapon (you walk up to it; hold to keep swinging), X throws a bomb at the cursor, and step out of the red rings before they land. Eat to heal.',
};

/** The source's hints, with this edition's controls where the Roblox game's differ. */
export function editionText(s: string): string {
  return s
    .replace(/Hold the prompt on ([a-z ]+)\./gi, (_m, what: string) => `Click ${what} to gather.`)
    .replace(/\(E at (an? [A-Z][\w ]+)\)/g, '(click $1)')
    .replace(/hold F on its Revive prompt/gi, 'click the statue')
    .replace(/press E/g, 'click it');
}

// ------------------------------------------------------------------------------------------------ helpers
const COMPASS = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'];

/** Compass word from one point to another (+X east, -Z north), as the source's compass(). */
export function compass(fx: number, fz: number, tx: number, tz: number): string {
  const a = (Math.atan2(tz - fz, tx - fx) * 180) / Math.PI;
  return COMPASS[Math.floor((((a % 360) + 360) % 360 + 22.5) / 45) % 8]!;
}

function nm(w: World, id: string): string {
  return w.db.items.get(id)?.name ?? w.db.buildings.get(id)?.name ?? id;
}

function storeOf(w: World): Record<string, number> {
  return w.state.stores[storeKey(w, w.state.player.world)] ?? {};
}

/** Backpack + this world's Storehouse (the source's haveAll). */
export function haveAll(w: World, id: string): number {
  return bagCount(w, id) + (storeOf(w)[id] ?? 0);
}

/**
 * Port addition: Storehouse items another build already counts on (a rocket's other parts) while a plan is made for
 * one of its parts; the plan leaves them in the store instead of taking them out (then putting them back).
 */
let reserved: Record<string, number> | undefined;
function storeFree(w: World, id: string): number {
  return Math.max(0, (storeOf(w)[id] ?? 0) - (reserved?.[id] ?? 0));
}

/** Cells a hidden node may be marked further away than a visible one. */
const HIDDEN_PENALTY = 14;
/** A target the player cannot walk to counts this much further: any reachable one wins. */
const FAR_SHORE = 100000;

/**
 * Land region of a home-map cell: cells joined through 4-neighbour non-water cells share a label (the game's walker
 * never cuts corners, so 4-neighbours are exactly what it can walk); water and outside the map are -1. Buildings are
 * left out (they move; the walker goes round them). Tiles never change, so it is labelled once per world.
 */
export function landRegion(w: World, cx: number, cz: number): number {
  const M = w.state.map;
  if (cx < 0 || cz < 0 || cx >= M.width || cz >= M.height) return -1;
  if (!w.rt.land) {
    const lab = new Int32Array(M.width * M.height).fill(-1);
    let next = 0;
    const stack: number[] = [];
    for (let i = 0; i < lab.length; i++) {
      if (lab[i] !== -1 || isWater(w, i % M.width, Math.floor(i / M.width))) continue;
      lab[i] = next;
      stack.push(i);
      while (stack.length > 0) {
        const c = stack.pop()!;
        const x = c % M.width;
        const z = (c - x) / M.width;
        for (const [nx, nz] of [[x + 1, z], [x - 1, z], [x, z + 1], [x, z - 1]] as const) {
          if (nx < 0 || nz < 0 || nx >= M.width || nz >= M.height) continue;
          const j = nz * M.width + nx;
          if (lab[j] !== -1 || isWater(w, nx, nz)) continue;
          lab[j] = next;
          stack.push(j);
        }
      }
      next++;
    }
    w.rt.land = lab;
  }
  return w.rt.land[cz * M.width + cx]!;
}

/** True when some cell of region `home` lies within `r` cells of (cx, cz): the player can stand there and reach it. */
function reachable(w: World, home: number, cx: number, cz: number, r: number): boolean {
  for (let dz = -r; dz <= r; dz++) {
    for (let dx = -r; dx <= r; dx++) {
      if (dx * dx + dz * dz > r * r + 0.5) continue;
      if (landRegion(w, cx + dx, cz + dz) === home) return true;
    }
  }
  return false;
}

/** A low node (rock, bush, fiber...) with a tree on one of the two cells south of it: the crown covers it. */
export function hiddenByTree(w: World, n: NodeState): boolean {
  if (n.kind === 'tree') return false;
  for (const dz of [1, 2]) if (nodeAtCell(w, n.cx, n.cz + dz)?.kind === 'tree') return true;
  return false;
}

/** How many of an item the hand-craft queue will still make (ingredients are already taken). */
export function queuedCount(w: World, id: string): number {
  let n = 0;
  for (const e of w.state.player.craft) n += (w.db.recipes.get(e.recipe)?.out[id] ?? 0) * e.n;
  return n;
}

function sortedKeys(t: Record<string, number>): string[] {
  return Object.keys(t).sort();
}

function isRaw(w: World, id: string): boolean {
  return w.db.items.get(id)?.cat === 'raw';
}

interface GuideCache {
  makers: Map<string, RecipeDef[]>;
  /** items a hand-gather node gives */
  grows: Set<string>;
  /** items with a deposit (on this map, or in the source's region data) */
  lodes: Set<string>;
  mapSig: number;
}
const caches = new WeakMap<object, GuideCache>();

function cache(w: World): GuideCache {
  let c = caches.get(w.db);
  const sig = w.state.map.tileTypes.length;
  if (c && c.mapSig === sig) return c;
  const makers = new Map<string, RecipeDef[]>();
  for (const r of w.db.data.recipes) {
    for (const out of Object.keys(r.out)) {
      let l = makers.get(out);
      if (!l) makers.set(out, (l = []));
      l.push(r);
    }
  }
  const grows = new Set(Object.values(w.db.nodeItem));
  const lodes = new Set<string>();
  for (const t of w.state.map.tileTypes) for (const tag of t.split(',')) if (tag.startsWith('deposit:')) lodes.add(tag.slice(8));
  c = { makers, grows, lodes, mapSig: sig };
  caches.set(w.db, c);
  return c;
}

function source(w: World, item: string): string {
  const s = w.db.data.guide.SOURCE[item];
  if (s) return s;
  if (cache(w).grows.has(item)) return `the ${nm(w, item)} nodes`;
  return nm(w, item);
}

function handGathered(w: World, item: string): boolean {
  return w.db.data.guide.SOURCE[item] !== undefined || cache(w).grows.has(item);
}

/** The building that produces a raw item by itself: one made for it, else a drill on a deposit of it (earliest arc). */
export function extractorFor(w: World, item: string): BuildingDef | undefined {
  let own: BuildingDef | undefined;
  let drill: BuildingDef | undefined;
  const lodes = cache(w).lodes;
  for (const b of w.db.data.buildings) {
    if (b.kind !== 'extractor') continue;
    if (b.out === item) {
      if (!own || (b.arc ?? 1) < (own.arc ?? 1)) own = b;
    } else if (b.needs === 'deposit:any' && b.out === undefined && lodes.has(item)) {
      if (!drill || (b.arc ?? 1) < (drill.arc ?? 1)) drill = b;
    }
  }
  return own ?? drill;
}

const SITE: Record<string, string> = { forest: 'beside 3 or more trees', brush: 'in tall grass', water: "at the water's edge" };

function siteText(w: World, b: BuildingDef, item: string): string {
  const needs = b.needs;
  if (needs?.startsWith('deposit:')) return `on a ${nm(w, item)} deposit (the coloured patch on the ground)`;
  if (needs && SITE[needs]) return SITE[needs]!;
  return 'where it shows green';
}

/** A raw material no hand can gather: [what to do, how, the extractor], or undefined. */
function extractHow(w: World, item: string, n: number): [string, string, BuildingDef] | undefined {
  if (handGathered(w, item)) return undefined;
  const b = extractorFor(w, item);
  if (!b) return undefined;
  const kw = (b.power ?? 0) > 0 ? `; it needs ${b.power} kW` : '';
  return [`Collect ${n} ${nm(w, item)} from a ${b.name}`,
    `${nm(w, item)} isn't gathered by hand. Craft a ${b.name} and place it ${siteText(w, b, item)} (Build, B: the ghost turns green where it works)${kw}. It makes ${nm(w, item)} by itself: press Take all in its panel, or lead a belt or an inserter away from it.`,
    b];
}

/**
 * The recipe the guide sends the player to for an item: none for a raw material that grows in the world; otherwise an
 * unlocked recipe before a locked one, by hand before a machine, then the earliest in the list.
 */
export function makeRecipe(w: World, item: string): RecipeDef | undefined {
  if (isRaw(w, item) && w.db.data.guide.SOURCE[item]) return undefined;
  let best: RecipeDef | undefined;
  let bestScore = Infinity;
  (cache(w).makers.get(item) ?? []).forEach((r, i) => {
    const score = i + (recipeUnlocked(w, r) ? 0 : 2000) + (r.cats.includes('hand') ? 0 : 1000);
    if (score < bestScore) {
      best = r;
      bestScore = score;
    }
  });
  return best;
}

function recipeTechName(w: World, rid: string): string | undefined {
  const t = w.db.recipeTech[rid];
  return t ? w.db.techs.get(t)?.name : undefined;
}

/** "3 Plant Fiber (have 2), 1 Wood (have 5)" and the first ingredient short of what `times` crafts need. */
function needsText(w: World, r: RecipeDef, times: number): [string, string | undefined, number] {
  const parts: string[] = [];
  let missing: string | undefined;
  let short = 0;
  for (const item of sortedKeys(r.ins)) {
    const n = r.ins[item]! * times;
    const have = haveAll(w, item);
    parts.push(`${n} ${nm(w, item)} (have ${have})`);
    if (have < n && !missing) {
      missing = item;
      short = n - have;
    }
  }
  return [parts.join(', '), missing, short];
}

/** How to make n of an item: [text, find?] where find points at the raw material still missing. */
function craftHow(w: World, item: string, n: number, quiet = false): [string, GuideFind | undefined] {
  const r = makeRecipe(w, item);
  if (!r) {
    const ex = extractHow(w, item, n);
    if (ex) return [ex[1], { building: ex[2].id }];
    return [`Find ${source(w, item)}.`, { node: item }];
  }
  if (!recipeUnlocked(w, r)) {
    return [`${nm(w, item)} isn't unlocked yet: research ${recipeTechName(w, r.id) ?? 'its technology'} in the Tech Tree (T).`, undefined];
  }
  const outN = r.out[item] ?? 1;
  const times = Math.max(1, Math.ceil(n / outN));
  const [needs, missing, short] = needsText(w, r, times);
  const made = outN > 1 ? times * outN : n;
  const text = `${made > 1 ? `${made} ` : ''}${nm(w, item)} needs ${needs}.`;
  if (missing) {
    if (isRaw(w, missing) && !makeRecipe(w, missing)) {
      const ex = extractHow(w, missing, short);
      if (ex) return [`${text} ${ex[1]}`, { building: ex[2].id }];
      return [`${text} Gather ${short} more ${nm(w, missing)} from ${source(w, missing)} first.`, { node: missing }];
    }
    if (makeRecipe(w, missing)) return [`${text} Make ${short} more ${nm(w, missing)} first.`, undefined];
    return [text, undefined];
  }
  if (quiet) return [text, undefined];
  if (r.cats.includes('hand')) return [`${text} You have it all: craft it in Crafting (C).`, undefined];
  return [`${text} Set a machine to it: click the building and pick the recipe.`, undefined];
}

function craftAct(w: World, item: string, n: number): GuideAct | undefined {
  const r = makeRecipe(w, item);
  if (!r || !r.cats.includes('hand') || !recipeUnlocked(w, r)) return undefined;
  for (const [x, k] of Object.entries(r.ins)) if (available(w, x) < k) return undefined;
  const times = Math.max(1, Math.ceil(n / (r.out[item] ?? 1)));
  return { kind: 'craft', label: `Craft ${nm(w, item)}`, recipe: r.id, n: times };
}

function placeAct(w: World, id: string, near?: [number, number]): GuideAct | undefined {
  if (bagCount(w, id) <= 0) return undefined;
  const a: GuideAct = { kind: 'place', label: `Place ${w.db.buildings.get(id)?.name ?? nm(w, id)}`, building: id };
  if (near) a.near = near;
  return a;
}

// ------------------------------------------------------------------------------------------------ power
/** Is a placed building that needs electricity on a network that makes some (Factory power: sat > 0 possible)? */
export function poweredNow(w: World, b: BuildingState): boolean {
  if ((def(w, b).power ?? 0) <= 0) return true;
  if (w.rt.powerDirty) rebuildPower(w); // a cache rebuild (the runtime, not the save)
  const net = w.rt.netOf.get(b.uid);
  if (!net || net.gens.length === 0) return false;
  return net.gens.some((g) => {
    const d = def(w, g);
    if (generatorNeedsWorker(w, g) && !g.worker) return false;
    return !d.fuelled || g.burn > 0 || Object.values(g.fuel).some((n) => n > 0);
  });
}

/** The generator the Guide suggests for `kw` of demand: the earliest unlocked one that covers it, else the strongest. */
/** Does making `item` need one of `outs` (its recipe's ingredients, a few levels down)? */
function madeFrom(w: World, item: string, outs: ReadonlySet<string>, depth = 3): boolean {
  if (outs.has(item)) return true;
  if (depth <= 0) return false;
  const r = makeRecipe(w, item);
  return !!r && Object.keys(r.ins).some((x) => madeFrom(w, x, outs, depth - 1));
}

/** Is `item` (or an ingredient a few levels down) made only in a machine that needs electricity? */
function needsPower(w: World, item: string, depth = 3): boolean {
  const r = makeRecipe(w, item);
  if (!r) return false;
  if (!r.cats.includes('hand')) {
    const [m] = makerOf(w, r, [0, 0]);
    if (m && (m.power ?? 0) > 0) return true;
  }
  return depth > 0 && Object.keys(r.ins).some((x) => needsPower(w, x, depth - 1));
}

function generatorFor(w: World, kw: number, world: string, avoid?: ReadonlySet<string>): { d: BuildingDef; n: number } | undefined {
  const ok: BuildingDef[] = [];
  // port: the first generator on a world is one built without electricity (cranks and wheels before steam)
  const first = !w.state.buildings.some((x) => x.world === world && def(w, x).kind === 'generator');
  for (const d of w.db.data.buildings) {
    if (d.kind !== 'generator' || (d.gen ?? 0) <= 0 || d.needs || d.onlyOn || (d.worlds && !d.worlds.includes(planetOf(w, world)))) continue;
    if (d.id === 'power_receiver') continue; // the Dyson swarm's: not a first generator
    // port: never a generator built from what the unpowered machine itself makes (a Steam Engine's steel plates for
    // the Blast Furnace's first steel)
    if (avoid && avoid.size > 0 && bagCount(w, d.id) <= 0 && madeFrom(w, d.id, avoid)) continue;
    if (first && bagCount(w, d.id) <= 0 && needsPower(w, d.id)) continue;
    const r = makeRecipe(w, d.id);
    if (bagCount(w, d.id) <= 0 && !(r && recipeUnlocked(w, r))) continue;
    if (generatorNeedsWorkerDef(w, d)) continue;
    ok.push(d);
  }
  if (ok.length === 0) return undefined;
  const covers = ok.filter((d) => (d.gen ?? 0) >= kw).sort((a, b) => a.arc - b.arc || (a.gen ?? 0) - (b.gen ?? 0) || (a.id < b.id ? -1 : 1));
  if (covers[0]) return { d: covers[0], n: 1 };
  const best = ok.sort((a, b) => (b.gen ?? 0) - (a.gen ?? 0) || a.arc - b.arc || (a.id < b.id ? -1 : 1))[0]!;
  return { d: best, n: Math.min(4, Math.ceil(kw / Math.max(1, best.gen ?? 1))) };
}

function generatorNeedsWorkerDef(w: World, d: BuildingDef): boolean {
  return w.state.settings.workers === 'required' && d.worker === true && !d.fuelled && d.id !== 'water_wheel';
}

/** The fuel the Guide puts in a generator: the best one in the backpack, then the store, then wood. */
function fuelFor(w: World): string {
  let best: string | undefined;
  let bv = -1;
  for (const [id, n] of Object.entries(w.state.player.bag).sort()) {
    const f = w.db.items.get(id)?.fuel ?? 0;
    if (n > 0 && f > bv && !w.db.items.get(id)?.place) {
      best = id;
      bv = f;
    }
  }
  if (best) return best;
  for (const id of ['coal', 'charcoal', 'wood']) if ((storeOf(w)[id] ?? 0) > 0) return id;
  return 'wood';
}

/**
 * Port addition (the source only says "join it to a generator with power poles"): the steps that get a placed,
 * unpowered building running: a generator beside it (enough for its demand), fuel for a fuelled one, or Wooden Power
 * Poles toward a generator that already stands. Empty when it has power.
 */
let powerDepth = 0;
export function powerSteps(w: World, b: BuildingState, at: [number, number]): PlanStep[] {
  const d = def(w, b);
  const kw = d.power ?? 0;
  if (kw <= 0 || poweredNow(w, b)) return [];
  if (powerDepth > 0) return []; // the outer power steps already get it running
  powerDepth++;
  try {
    return powerStepsInner(w, b, at, d, kw);
  } finally {
    powerDepth--;
  }
}

function powerStepsInner(w: World, b: BuildingState, at: [number, number], d: BuildingDef, kw: number): PlanStep[] {
  const out: PlanStep[] = [];
  const [mx, mz] = centre(w, b);
  const net = w.rt.netOf.get(b.uid);
  // generators on its network that only lack fuel
  for (const g of net?.gens ?? []) {
    const gd = def(w, g);
    if (!gd.fuelled || g.burn > 0 || Object.values(g.fuel).some((n) => n > 0)) continue;
    const fuel = fuelFor(w);
    const k = 10;
    if (bagCount(w, fuel) < 1) {
      const inStore = storeFree(w, fuel);
      if (inStore > 0) {
        const n = Math.min(k, inStore);
        const st: PlanStep = { text: `Take ${n} ${nm(w, fuel)} from the Storehouse`, how: EDITION.takeFromStore(n, nm(w, fuel)), done: false,
          find: { building: 'storehouse' }, label: 'Storehouse', panel: 'storehouse', item: fuel, n };
        if (nearStore(w)) st.act = { kind: 'storeTake', label: `Take ${n} ${nm(w, fuel)}`, item: fuel, n };
        out.push(st);
      } else {
        out.push(...plan(w, fuel, k, true, at));
      }
    }
    const st: PlanStep = { text: `Fuel the ${gd.name}`, done: false, find: { building: gd.id }, label: gd.name,
      how: `The ${gd.name} burns fuel: click it and insert ${nm(w, fuel)} (or anything that burns) from your backpack.` };
    if (bagCount(w, fuel) > 0) st.act = { kind: 'insert', label: `Fuel the ${gd.name}`, uid: g.uid, item: fuel };
    out.push(st);
    return out;
  }
  // a generator that makes power stands on this world but isn't joined: poles toward the nearest one
  let near: BuildingState | undefined;
  let nd = Infinity;
  for (const o of w.state.buildings) {
    if (o.world !== b.world) continue;
    const od = def(w, o);
    if (od.kind !== 'generator' && od.kind !== 'pole') continue;
    const onet = w.rt.netOf.get(o.uid);
    if (!onet || onet === net || onet.gen <= 0) continue;
    const [ox, oz] = centre(w, o);
    const dd = Math.hypot(ox - mx, oz - mz);
    if (dd < nd) {
      near = o;
      nd = dd;
    }
  }
  const pole = w.db.buildings.get('wooden_pole');
  if (near && pole && nd <= 40) {
    const r = makeRecipe(w, pole.id);
    if (bagCount(w, pole.id) > 0 || (r && recipeUnlocked(w, r))) {
      const [ox, oz] = centre(w, near);
      const reach = Math.max(def(w, near).reach ?? 4, pole.reach ?? 7) - 1;
      const t = Math.min(1, reach / Math.max(1, nd));
      const spot: [number, number] = [ox + (mx - ox) * t, oz + (mz - oz) * t];
      const left = Math.max(1, Math.ceil((nd - (pole.supply ?? 2) - 1) / Math.max(1, reach)));
      if (bagCount(w, pole.id) <= 0) out.push(...plan(w, pole.id, left, false, at));
      const st: PlanStep = { text: `Join the ${d.name} to the ${def(w, near).name} with ${pole.name}s`, done: false, panel: 'buildmenu',
        find: { building: near.id }, label: def(w, near).name,
        how: `Build (B) > ${pole.name}: place a line of them from the ${def(w, near).name} to the ${d.name} (each reaches ${pole.reach ?? 7} cells to the next and powers ${pole.supply ?? 2} cells round it).` };
      const a = placeAct(w, pole.id, spot);
      if (a) st.act = a;
      out.push(st);
      return out;
    }
  }
  // no generator: build one beside it
  const rec = b.recipe ? w.db.recipes.get(b.recipe) : undefined;
  const pick = generatorFor(w, kw - (net?.gen ?? 0), b.world, new Set(Object.keys(rec?.out ?? {})));
  if (!pick) {
    out.push({ text: `Power for the ${d.name}`, done: false, panel: 'techtree',
      how: `It needs ${kw} kW of electricity: research a generator (Tech Tree, T), then join it with power poles.` });
    return out;
  }
  const g = pick.d;
  const has = w.state.buildings.filter((x) => x.world === b.world && x.id === g.id && w.rt.netOf.get(x.uid) === net && net).length;
  const want = Math.max(1, pick.n - has);
  if (bagCount(w, g.id) <= 0) out.push(...plan(w, g.id, 1, false, at));
  const st: PlanStep = { text: `Place a ${g.name} beside the ${d.name}${pick.n > 1 ? ` (${has + 1} of ${pick.n})` : ''}`, done: false, panel: 'buildmenu',
    find: { building: d.id }, label: d.name,
    how: `The ${d.name} needs ${kw} kW. Build (B) > ${g.name} (${g.gen} kW${g.fuelled ? ', burns fuel' : ''}) and place it right beside it: a generator powers 3 cells round it. Further away, join them with Wooden Power Poles.` };
  const a = placeAct(w, g.id, [mx, mz]);
  if (a) st.act = a;
  out.push(st);
  void want;
  return out;
}

/** The buildings of the area the player is in (the Guide works where you stand). */
function homeBuildings(w: World): BuildingState[] {
  const here = w.state.player.world;
  return w.state.buildings.filter((b) => b.world === here);
}

function catsMeet(a: readonly string[] | undefined, b: readonly string[] | undefined): boolean {
  if (!a || !b) return false;
  return a.some((x) => b.includes(x));
}

function centre(w: World, b: BuildingState): [number, number] {
  const [fw, fd] = footprint(def(w, b), b.rot);
  return [b.cx + fw / 2, b.cz + fd / 2];
}

/** The building that runs recipe r: the nearest placed one, else the earliest that can. */
function makerOf(w: World, r: RecipeDef, from: [number, number]): [BuildingDef | undefined, BuildingState | undefined] {
  let best: BuildingState | undefined;
  let bestD = Infinity;
  for (const b of homeBuildings(w)) {
    const d = def(w, b);
    if (d.kind !== 'machine' || !catsMeet(d.cats, r.cats)) continue;
    const [x, z] = centre(w, b);
    // port: a machine without power counts far away, so one that runs now is used first
    const dist = Math.hypot(x - from[0], z - from[1]) + (poweredNow(w, b) ? 0 : 1000);
    if (dist < bestD) {
      best = b;
      bestD = dist;
    }
  }
  if (best) return [def(w, best), best];
  let pick: BuildingDef | undefined;
  for (const b of w.db.data.buildings) {
    if (b.kind === 'machine' && catsMeet(b.cats, r.cats) && (!pick || b.arc < pick.arc)) pick = b;
  }
  return [pick, undefined];
}

function gatherHow(w: World, id: string, n: number): [string, string] {
  if (id === 'water') return [`Fill ${n} Water Jar${n > 1 ? 's' : ''}`, EDITION.fillWater];
  let how = `Walk up to ${source(w, id)} and ${EDITION.gatherVerb}.`;
  const ext = n >= 30 ? extractorFor(w, id) : undefined;
  if (ext) how += ` That is a lot by hand: a ${ext.name} placed ${siteText(w, ext, id)} brings ${nm(w, id)} in by itself.`;
  return [`Gather ${n} ${nm(w, id)}`, how];
}

/** The tool item a hand-gather of `item` needs and the player lacks (World TOOL rules), if any. */
export function toolNeeded(w: World, item: string): string | undefined {
  const kinds = Object.entries(w.db.nodeItem).filter(([, it]) => it === item).map(([k]) => k).sort();
  for (const k of kinds) {
    const rule = w.db.nodeTool[k];
    if (!rule || rule[0] === '' || rule[1] <= 0) continue;
    if (bestTool(w, rule[0]) >= rule[1]) continue;
    let best: { id: string; tier: number; arc: number } | undefined;
    for (const it of w.db.data.items) {
      const t = it.tool;
      if (!t || t.kind !== rule[0] || t.tier < rule[1]) continue;
      if (!best || t.tier < best.tier || (t.tier === best.tier && it.arc < best.arc)) best = { id: it.id, tier: t.tier, arc: it.arc };
    }
    return best?.id;
  }
  return undefined;
}

// ------------------------------------------------------------------------------------------------ the plan
/**
 * With the Guide on, an objective that needs an item becomes a checklist: every gather, research, building and craft
 * it takes, deepest first, each with how, where (find) and a do-it. What the backpack and the store hold counts once.
 */
/**
 * How deep plan() follows ingredients (space-age chains, a rocket's aluminium down to the campfire's charcoal, run a
 * dozen levels deep), and how many items it expands at most (the plan shows 16 steps; this bounds the work).
 */
const PLAN_DEPTH = 16;
const PLAN_CALLS = 600;

export function plan(w: World, item: string, n: number, fresh = false, from?: [number, number]): PlanStep[] {
  const at = from ?? [w.state.player.x, w.state.player.z];
  const steps: PlanStep[] = [];
  const avail = new Map<string, number>();
  const placing = new Set<string>();
  const gathers = new Map<string, PlanStep>();
  const haves = new Map<string, PlanStep>();
  const queued = new Map<string, number>();
  const have = (id: string): number => {
    if (!avail.has(id)) avail.set(id, bagCount(w, id) + storeFree(w, id));
    return avail.get(id)!;
  };
  // up to 16 open steps (port: ticked-off ones do not use up the room, or a long plan's open steps fall off its end)
  let open = 0;
  const add = (st: PlanStep) => {
    if (st.done ? steps.length < 32 : open < 16) {
      steps.push(st);
      if (!st.done) open++;
    }
  };
  const built = new Set(homeBuildings(w).map((b) => b.id));
  let calls = 0;
  const deeper = (depth: number) => depth < PLAN_DEPTH && calls < PLAN_CALLS;
  const expand = (id: string, need: number, depth: number, force = false): void => {
    calls++;
    const hv0 = force ? 0 : Math.min(have(id), need);
    avail.set(id, have(id) - hv0);
    let short = need - hv0;
    if (hv0 > 0) {
      const hv = haves.get(id);
      if (hv) {
        hv.n = (hv.n ?? 0) + hv0;
        hv.text = `${hv.n} ${nm(w, id)}`;
      } else {
        const st: PlanStep = { text: `${hv0} ${nm(w, id)}`, how: '', done: true, item: id, n: hv0 };
        haves.set(id, st);
        add(st);
      }
    }
    if (short <= 0) return;
    // already in the hand-craft queue: wait for it (its ingredients are gone from the backpack)
    if (!queued.has(id)) queued.set(id, queuedCount(w, id));
    const inQ = Math.min(short, queued.get(id)!);
    if (inQ > 0) {
      queued.set(id, queued.get(id)! - inQ);
      add({ text: `Crafting ${inQ} ${nm(w, id)}`, how: `${inQ > 1 ? 'They are' : 'It is'} in the craft queue above the quickbar: a moment.`, done: false, item: id, n: inQ });
      short -= inQ;
      if (short <= 0) return;
    }
    // finished products waiting in a machine are one Take all away
    for (const b of homeBuildings(w)) {
      const k = Math.min(short, b.out[id] ?? 0);
      if (k <= 0 || def(w, b).kind === 'storehouse') continue;
      const d = def(w, b);
      add({ text: `Take ${k} ${nm(w, id)} from the ${d.name}`, how: `The ${d.name} has made ${nm(w, id)}: click it and press Take all.`, done: false,
        find: { building: d.id }, label: d.name, act: { kind: 'take', label: `Take ${nm(w, id)}`, uid: b.uid }, item: id, n: k });
      short -= k;
      if (short <= 0) return;
    }
    const r = makeRecipe(w, id);
    if (!r) {
      const ex = extractHow(w, id, short);
      if (ex) {
        const ext = ex[2];
        if (!built.has(ext.id) && !placing.has(ext.id)) {
          placing.add(ext.id);
          if (deeper(depth)) expand(ext.id, 1, depth + 1);
          if (inStoreOnly(w, ext.id)) add(takeStep(w, ext.id, ext.name));
          const st: PlanStep = { text: `Place the ${ext.name}`, done: false, panel: 'buildmenu',
            how: `Build (B) > ${ext.name}, then click ${siteText(w, ext, id)} (R rotates).` };
          const a = placeAct(w, ext.id);
          if (a) st.act = a;
          add(st);
        } else {
          // a placed extractor that needs electricity and has none
          const eb = homeBuildings(w).find((b) => b.id === ext.id);
          if (eb) for (const ps of powerSteps(w, eb, at)) add(ps);
        }
        const g = gathers.get(id);
        if (g) {
          g.n = (g.n ?? 0) + short;
          g.text = extractHow(w, id, g.n)![0];
        } else {
          const st: PlanStep = { text: ex[0], how: ex[1], done: false, find: { building: ext.id }, label: ext.name, item: id, n: short };
          gathers.set(id, st);
          add(st);
        }
        return;
      }
      const g = gathers.get(id);
      if (g) {
        g.n = (g.n ?? 0) + short;
        [g.text, g.how] = gatherHow(w, id, g.n);
      } else {
        const tool = toolNeeded(w, id);
        if (tool && !placing.has(`tool:${tool}`)) {
          placing.add(`tool:${tool}`);
          // port: a tool in the Storehouse counts as owned, but gathering wants it in the backpack
          const stored = storedTool(w, id);
          if (stored) add(takeStep(w, stored));
          else if (deeper(depth)) expand(tool, 1, depth + 1);
        }
        const [text, how] = gatherHow(w, id, short);
        const st: PlanStep = { text, how, done: false, find: { node: id }, label: nm(w, id), item: id, n: short };
        gathers.set(id, st);
        add(st);
      }
      return;
    }
    if (!recipeUnlocked(w, r)) {
      const tn = recipeTechName(w, r.id) ?? 'its technology';
      const tid = w.db.data.techs.recipeTech[r.id];
      // port: the research it waits on, as a checklist (lab, kits, the do-it) when it can start now
      const sub = tid && researchDepth < 2 && !placing.has(`tech:${tid}`) && !w.state.research.done[tid] && missingFor(w, tid).length === 0
        ? (placing.add(`tech:${tid}`), nestedResearch(w, tid, at)) : undefined;
      if (sub && sub.length > 0) {
        for (const st of sub) add(st);
      } else {
        const st: PlanStep = { text: `Research ${tn}`, done: false, panel: 'techtree',
          how: `${nm(w, id)} isn't unlocked yet: Tech Tree (T) > ${tn} > Research.` };
        if (tid && !w.state.research.done[tid] && w.state.research.current !== tid && missingFor(w, tid).length === 0) {
          st.act = { kind: 'research', label: `Research ${tn}`, tech: tid };
        }
        add(st);
      }
      return;
    }
    const outN = r.out[id] ?? 1;
    let times = Math.max(1, Math.ceil(short / outN));
    // a machine already set to it with the ingredients inside is making it now
    if (!r.cats.includes('hand')) {
      for (const b of homeBuildings(w)) {
        if (b.recipe !== r.id || times <= 0) continue;
        let k = Infinity;
        for (const [x, q] of Object.entries(r.ins)) k = Math.min(k, Math.floor((b.inp[x] ?? 0) / q));
        k = Math.min(k === Infinity ? 0 : k, times);
        if (k <= 0) continue;
        const d = def(w, b);
        for (const ps of powerSteps(w, b, at)) add(ps);
        add({ text: `The ${d.name} is making ${k * outN} ${nm(w, id)}`, done: false, find: { building: d.id }, label: d.name,
          how: `It has the ingredients${b.status === 'working' ? ' and is working' : ''}: wait, then click it and press Take all.${(d.power ?? 0) > 0 && b.status === 'no_power' ? ' It has no power: join it to a generator with power poles.' : ''}`,
          act: { kind: 'open', label: `Open the ${d.name}`, uid: b.uid } });
        times -= k;
      }
      if (times <= 0) return;
    }
    if (deeper(depth)) for (const x of sortedKeys(r.ins)) expand(x, r.ins[x]! * times, depth + 1);
    const made = times * outN;
    if (r.cats.includes('hand')) {
      const st: PlanStep = { text: `Craft ${made} ${nm(w, id)}`, done: false, panel: 'crafting',
        how: `Open Crafting (C), pick ${nm(w, id)} and press Craft (or press the button below).` };
      const a = craftAct(w, id, made);
      if (a) st.act = a;
      else if (!nearStore(w) && Object.entries(r.ins).some(([x, k]) => bagCount(w, x) < k && haveAll(w, x) >= k)) {
        st.how = `${EDITION.craftAtStore} ${st.how}`;
        st.find = { building: 'storehouse' };
        st.label = 'Storehouse';
      }
      add(st);
      return;
    }
    const [mdef, placed] = makerOf(w, r, at);
    if (!mdef) {
      add({ text: `Make ${made} ${nm(w, id)}`, done: false, how: 'Click a machine that makes it and pick the recipe.' });
      return;
    }
    if (!placed && !placing.has(mdef.id)) {
      placing.add(mdef.id);
      if (deeper(depth)) expand(mdef.id, 1, depth + 1);
      if (inStoreOnly(w, mdef.id)) add(takeStep(w, mdef.id, mdef.name));
      const st: PlanStep = { text: `Place the ${mdef.name}`, done: false, panel: 'buildmenu',
        how: `Build (B) > ${mdef.name}, then click the ground to place it (R rotates).` };
      const a = placeAct(w, mdef.id);
      if (a) st.act = a;
      add(st);
    }
    // Insert takes from the backpack only: what sits in the Storehouse has to come out first
    for (const x of sortedKeys(r.ins)) {
      const want = r.ins[x]! * times;
      const inBag = bagCount(w, x);
      const inStore = storeFree(w, x);
      // a backpack full of it already: the machine works through that first
      // (a stack at a time: the machine only takes a few runs' worth, and the backpack keeps room for the rest)
      const room = bagRoom(w, x);
      const stack = w.db.items.get(x)?.stack ?? 100;
      if (inBag >= want || inStore <= 0 || (inBag > 0 && room <= 0) || inBag >= stack) continue;
      const k = Math.min(want - inBag, inStore, Math.max(1, room), stack - inBag);
      const st: PlanStep = { text: `Take ${k} ${nm(w, x)} from the Storehouse`, how: EDITION.takeFromStore(k, nm(w, x)), done: false,
        find: { building: 'storehouse' }, label: 'Storehouse', panel: 'storehouse', item: x, n: k };
      if (nearStore(w)) st.act = { kind: 'storeTake', label: `Take ${k} ${nm(w, x)}`, item: x, n: k };
      add(st);
    }
    let how = EDITION.machine(mdef.name, nm(w, id));
    if ((mdef.power ?? 0) > 0 && !(placed && poweredNow(w, placed))) how += ' It needs electricity: join it to a generator with power poles.';
    if (placed) for (const ps of powerSteps(w, placed, at)) add(ps);
    const st: PlanStep = { text: `Make ${made} ${nm(w, id)} at the ${mdef.name}`, how, done: false, find: { building: mdef.id }, label: mdef.name };
    if (placed) st.act = { kind: 'machine', label: `Make ${nm(w, id)}`, uid: placed.uid, recipe: r.id };
    add(st);
  };
  expand(item, n, 0, fresh);
  return steps;
}

// ------------------------------------------------------------------------------------------------ objectives
/** The first unfinished objective: the main track first, then the others (in track-name order). */
export function firstOpenObjective(w: World): { ch: Chapter; track: string; index: number; prog: number } | undefined {
  const tracks = Object.keys(w.state.story.tracks).sort();
  for (let pass = 1; pass <= 2; pass++) {
    for (const track of tracks) {
      if ((pass === 1) !== (track === 'main')) continue;
      const st = w.state.story.tracks[track]!;
      const ch = st.ch ? w.db.chapters.get(st.ch) : undefined;
      if (!ch || st.done) continue;
      for (let i = 0; i < ch.objectives.length; i++) {
        const need = ch.objectives[i]!.n ?? 1;
        const p = st.prog[i] ?? 0;
        if (p < need) return { ch, track, index: i, prog: p };
      }
    }
  }
  return undefined;
}

function hasLabFor(w: World, tier: number): boolean {
  return homeBuildings(w).some((b) => {
    const d = def(w, b);
    return d.kind === 'lab' && (d.tier ?? 1) >= tier;
  });
}

/** How to research a tech: [text, find?]. */
export function techHow(w: World, id: string): [string, GuideFind | undefined] {
  const t = w.db.techs.get(id);
  if (!t) return ['Research it in the Tech Tree (T).', undefined];
  const R = w.state.research;
  if (R.done[id]) return [`${t.name} is done.`, undefined];
  const bits: string[] = [];
  for (const m of missingFor(w, id)) {
    if (m.kind === 'pre') bits.push(`research ${w.db.techs.get(m.id)?.name ?? m.id} first`);
    else if (m.kind === 'char') bits.push(`${w.db.characters.get(m.id)?.name ?? m.id} must be in your Dawnhold`);
    else bits.push(discHow(w, m.id));
  }
  if (bits.length > 0) return [`Tech Tree (T) > ${t.name}: ${bits.join('; ')}.`, undefined];
  const left = Math.max(0, techUnits(w, id) - Math.floor(R.progress[id] ?? 0));
  const store = storeOf(w);
  const packs: string[] = [];
  let carry: string | undefined;
  let short: string | undefined;
  for (const p of t.cost.p) {
    const inStore = store[p] ?? 0;
    packs.push(`${left} ${nm(w, p)} (in store: ${inStore})`);
    if (inStore < left && bagCount(w, p) > 0 && !carry) carry = EDITION.carryToStore(bagCount(w, p), nm(w, p));
    if (inStore < left && !short) short = p;
  }
  const lead = R.current === id ? `Researching ${t.name} now` : `Tech Tree (T) > pick ${t.name} and press Research`;
  let text = `${lead}. It still needs ${packs.join(', ')}; your labs take them from the Storehouse.`;
  const tier = techTier(w.db, id);
  const only = t.lab ? w.db.buildings.get(t.lab) : undefined;
  if (only) {
    const stands = homeBuildings(w).some((b) => b.id === only.id);
    if (!stands) text = `Only the ${only.name} can research this: build one first (this world has none). ${text}`;
    else if (only.allWorlds) text += ` The ${only.name} draws kits from every world's Storehouse.`;
  } else if (!hasLabFor(w, tier)) {
    let need: BuildingDef | undefined;
    for (const b of w.db.data.buildings) {
      if (b.kind === 'lab' && (b.tier ?? 1) >= tier && (!need || (b.arc ?? 1) < (need.arc ?? 1))) need = b;
    }
    const name = need?.name ?? 'lab';
    text = (tier <= 2 ? 'You need a lab first: craft a Research Bench (C) and place it (B). '
      : `You need a ${name} on this world for these kits: craft one (C) and place it (B)${need && (need.power ?? 0) > 0 ? `, with ${need.power} kW of power` : ''}. `) + text;
  }
  if (carry) return [`${text} ${carry}`, { building: 'storehouse' }];
  if (short) {
    const r = makeRecipe(w, short);
    if (r && r.cats.includes('hand') && recipeUnlocked(w, r)) text += ` Craft ${nm(w, short)} by hand (C): they go straight to research.`;
  }
  return [text, undefined];
}

/** What a missing discovery needs (Data.discName's how): an experiment's two items, or finding a material. */
function discHow(w: World, id: string): string {
  const e = w.db.experiments.find((x) => x.id === id);
  if (e) return `experiment at a Research Bench: ${nm(w, e.a)} + ${nm(w, e.b)}`;
  return `find ${nm(w, id)} (${source(w, id)})`;
}

/**
 * What a research objective still needs once the tech can start (this edition's addition to the source's text: the
 * same facts as a checklist with do-its): a lab that takes its kits, the tech picked, and the kits it still lacks in the
 * Storehouse, made by hand when they can be. Undefined when nothing is missing (the labs are working on it).
 */
let researchDepth = 0;
function nestedResearch(w: World, id: string, at: [number, number]): PlanStep[] | undefined {
  researchDepth++;
  try {
    const out = researchPlan(w, id, at);
    if (!out) return undefined;
    // the research is running: wait for the labs (the step stays open until the tech is done)
    out.push({ text: `Researching ${w.db.techs.get(id)?.name ?? id}`, done: false, panel: 'techtree',
      how: `Your labs are researching ${w.db.techs.get(id)?.name ?? id}: keep the Storehouse stocked with its kits.` });
    return out;
  } finally {
    researchDepth--;
  }
}

function researchPlan(w: World, id: string, at: [number, number]): PlanStep[] | undefined {
  const t = w.db.techs.get(id);
  if (!t) return undefined;
  const out: PlanStep[] = [];
  const tier = techTier(w.db, id);
  if (!t.lab && !hasLabFor(w, tier)) {
    // port addition: labs in another area (the factory at home) research for every world: go there, not build anew
    // (another area of this planet: the kits are made from the same store, so the plan goes on without a new lab)
    const here = w.state.player.world;
    const labs = w.state.buildings.filter((b) => b.world !== here && def(w, b).kind === 'lab' && (def(w, b).tier ?? 1) >= tier);
    const samePlanet = labs.some((b) => planetOf(w, b.world) === planetOf(w, here));
    const there = labs.length > 0 ? (baseArea(w, planetOf(w, labs[0]!.world)) ?? labs[0]!.world) : undefined;
    const to = there && labs.some((b) => b.world === there) ? there : labs[0]?.world;
    const g = to && !samePlanet ? goToWorld(w, to, `Your labs are in ${areaName(w, to)}.`, '') : undefined;
    if (g?.act) return [{ text: `Go to ${areaName(w, to!)} (your labs)`, how: g.how, done: false, act: g.act, panel: g.panel }];
    let need: BuildingDef | undefined;
    if (!samePlanet) for (const b of w.db.data.buildings) {
      if (b.kind === 'lab' && (b.tier ?? 1) >= tier && (!need || (b.arc ?? 1) < (need.arc ?? 1))) need = b;
    }
    if (need) {
      if (inStoreOnly(w, need.id)) out.push(takeStep(w, need.id, need.name));
      else if (bagCount(w, need.id) <= 0) out.push(...plan(w, need.id, 1, false, at));
      const st: PlanStep = { text: `Place the ${need.name}`, done: false, panel: 'buildmenu',
        how: `Build (B) > ${need.name}, then click the ground to place it (R rotates).${(need.power ?? 0) > 0 ? ` It needs ${need.power} kW: join it to a generator with power poles.` : ''}` };
      const a = placeAct(w, need.id);
      if (a) st.act = a;
      out.push(st);
    }
  }
  // labs that need electricity and have none
  for (const b of homeBuildings(w)) {
    const d = def(w, b);
    if (d.kind === 'lab' && (d.tier ?? 1) >= tier && (d.power ?? 0) > 0 && !poweredNow(w, b)
      && !homeBuildings(w).some((o) => def(w, o).kind === 'lab' && (def(w, o).tier ?? 1) >= tier && ((def(w, o).power ?? 0) <= 0 || poweredNow(w, o)))) {
      out.push(...powerSteps(w, b, at));
      break;
    }
  }
  const R = w.state.research;
  if (R.current !== id && !R.queue.includes(id)) {
    out.push({ text: `Research ${t.name}`, done: false, panel: 'techtree', how: `Tech Tree (T) > pick ${t.name} and press Research.`,
      act: { kind: 'research', label: `Research ${t.name}`, tech: id } });
  }
  const left = Math.max(0, techUnits(w, id) - Math.floor(R.progress[id] ?? 0));
  const store = storeOf(w);
  for (const p of t.cost.p) {
    const short = left - (store[p] ?? 0);
    if (short <= 0) continue;
    const carry = bagCount(w, p);
    if (carry > 0) {
      out.push({ text: `Put ${Math.min(carry, short)} ${nm(w, p)} in the Storehouse`, how: EDITION.carryToStore(carry, nm(w, p)), done: false,
        find: { building: 'storehouse' }, label: 'Storehouse', panel: 'storehouse' });
      continue;
    }
    const r = makeRecipe(w, p);
    if (r && r.cats.includes('hand') && recipeUnlocked(w, r)) {
      const steps = plan(w, p, short, true, at);
      for (const st of steps) {
        if (st.text.startsWith('Craft ') && st.item === undefined && st.act?.kind === 'craft' && st.act.recipe === r.id) {
          st.how += ' Kits you craft by hand go straight to research.';
        }
      }
      out.push(...steps);
    } else {
      out.push(...plan(w, p, short, true, at));
    }
  }
  return out.some((st) => !st.done) ? out : undefined;
}

// Who a "defeat" objective is about (the source Guide's EARTH_PLACE / EARTH_ENEMY, then the Bosses data).
const EARTH_PLACE: Record<string, string> = {
  arena: 'the trial ground in the village square', halcyon_village: 'Halcyon village', island_palace: 'the Island Keep',
  seedvault: 'the Seed Vault', moon_base: 'the Moon base',
};
const EARTH_WEAK: Record<string, string> = {
  soren: 'Electricity breaks his guard: use a taser when he parries.',
  corve: 'Jam his orders with a radio set.',
  custodian: 'Resonance codes: science talks back.',
};

export function enemyInfo(w: World, id: string): { name: string; minion: boolean; landmark?: string; weak?: string; air: boolean } | undefined {
  if (id === 'raider') return { name: 'Raiders', minion: true, air: false };
  const b = enemyDef(w, id);
  if (!b) return undefined;
  const out: { name: string; minion: boolean; landmark?: string; weak?: string; air: boolean } = { name: b.name, minion: b.minion === true, air: id === 'wynn_air' };
  if (b.landmark) out.landmark = b.landmark;
  const weak = EARTH_WEAK[id] ?? b.weakness?.text ?? b.text;
  if (weak) out.weak = weak;
  return out;
}

/** The first missing prerequisite of a tech (depth first, in data order) that can be researched right now. */
function researchableRoot(w: World, id: string, seen: Set<string>): string | undefined {
  if (seen.has(id)) return undefined;
  seen.add(id);
  for (const m of missingFor(w, id)) {
    if (m.kind !== 'pre') continue;
    if (missingFor(w, m.id).length === 0) return m.id;
    const deeper = researchableRoot(w, m.id, seen);
    if (deeper) return deeper;
  }
  return undefined;
}

/** The Guide's next step for the story's first open objective (G.nextStep). `from` = the player's cell position. */
export function nextStep(w: World, from?: [number, number]): GuideStep | undefined {
  const open = firstOpenObjective(w);
  if (!open) return undefined;
  const at = from ?? [w.state.player.x, w.state.player.z];
  const { ch, track, index, prog } = open;
  const o = ch.objectives[index]!;
  const need = o.n ?? 1;
  let title = o.text || o.kind;
  if (need > 1) title += `  (${Math.min(prog, need)}/${need})`;
  const hint = o.hint !== undefined ? editionText(o.hint) : undefined;
  let how = hint ?? '';
  let find: GuideFind | undefined;
  let label: string | undefined;
  let panel: GuidePanel | undefined;
  let act: GuideAct | undefined;
  const kind = o.kind;
  const hintPre = hint ? `${hint} ` : '';
  let planned: PlanStep[] | undefined;
  /** why the plan is made, when it serves something else (the Transfer Rocket a trip waits on) */
  let planWhy: string | undefined;
  let tool: string | undefined;
  if ((kind === 'gather' || kind === 'discover') && o.id) {
    find = { node: o.id };
    label = nm(w, o.id);
    how = o.id === 'water' ? hintPre + EDITION.fillWater : `${hintPre}Walk up to ${source(w, o.id)} and ${EDITION.gatherVerb}.`;
    // a node that needs a tool you don't carry: make the tool first (the world's prompt says so in the source)
    tool = toolNeeded(w, o.id);
    if (tool) how = `${nm(w, o.id)} needs a ${nm(w, tool)} in your backpack. ${how}`;
  } else if (kind === 'craft' && o.id) {
    [how, find] = craftHow(w, o.id, Math.max(1, need - prog), hint !== undefined);
    label = find && 'node' in find ? nm(w, find.node) : undefined;
    panel = 'crafting';
    if (hint) how = `${hint} ${how}`;
    act = craftAct(w, o.id, Math.max(1, need - prog));
  } else if (kind === 'build' && o.id && o.at && areaOfRegion(w, o.at) !== w.state.player.world) {
    // a building for another region (9.1 Japan, 9.2 Cinderkeep): go there first
    const to = areaOfRegion(w, o.at);
    const t = travelOptions(w).find((x) => x.to === to);
    how = `${hintPre}It goes up in ${areaName(w, o.at)}: travel there first${t?.ok ? '' : ` (${t?.reason ?? 'not open yet'})`}.`;
    if (t?.ok) act = { kind: 'travel', label: `Travel: ${t.name}`, to: t.id };
    else if (t && t.reason?.startsWith('Sail there first')) act = { kind: 'sail', label: `Sail for ${areaName(w, o.at)}`, dest: o.at };
  } else if (kind === 'build' && o.id) {
    const b = w.db.buildings.get(o.id);
    const name = b?.name ?? nm(w, o.id);
    if (bagCount(w, o.id) > 0) {
      how = hint ?? `Build (B) > ${name}, then click the ground to place it (R rotates).`;
      panel = 'buildmenu';
      act = { kind: 'place', label: `Place ${name}`, building: o.id };
    } else {
      let text: string;
      [text, find] = craftHow(w, o.id, 1, true);
      how = `Craft it first: ${text} Then place it with Build (B).`;
      if (hint) how = `${hint} ${how}`;
      panel = 'crafting';
      act = craftAct(w, o.id, 1);
    }
    label = find && 'node' in find ? nm(w, find.node) : undefined;
  } else if (kind === 'research' && o.id) {
    [how, find] = techHow(w, o.id);
    label = find ? 'Storehouse' : undefined;
    panel = 'techtree';
    const t = w.db.techs.get(o.id);
    const R = w.state.research;
    if (t && !R.done[o.id] && R.current !== o.id && missingFor(w, o.id).length === 0) act = { kind: 'research', label: `Research ${t.name}`, tech: o.id };
  } else if (kind === 'experiment') {
    const e = w.db.experiments.find((x) => x.id === o.id);
    if (e) how = EDITION.experiment(nm(w, e.a), nm(w, e.b));
    find = { building: 'research_bench' };
    label = 'Research Bench';
    const bench = findTarget(w, find, at);
    if (bench?.uid) act = { kind: 'open', label: 'Open the bench', uid: bench.uid };
    if (e && bench && haveAll(w, e.a) >= (e.a === e.b ? 2 : 1) && haveAll(w, e.b) >= 1) {
      act = { kind: 'experiment', label: `Experiment: ${nm(w, e.a)} + ${nm(w, e.b)}`, a: e.a, b: e.b };
    }
  } else if (kind === 'reach') {
    // the landmark's area (port addition: a landmark in another area sends the player there first)
    const lmId = o.id ?? '';
    const here = w.state.player.world;
    let where: string | undefined;
    for (const a of [here, ...areaInfos(homeWorld(w)).keys()]) {
      if (areaLandmarks(w, a).some((l) => l.id === lmId)) {
        where = a;
        break;
      }
    }
    label = (where ? areaLandmarks(w, where).find((l) => l.id === lmId)?.name : undefined) ?? lmId;
    find = { landmark: lmId };
    how = `${hintPre}Walk to ${label}: the gold marker and the arrows on the ground point the way, and the Area map shows it.`;
    if (where && where !== here) {
      const g = goToWorld(w, where, `${label} is on ${worldName(w, where)}.`, hintPre);
      how = g.how;
      panel = g.panel;
      if (g.act) act = g.act;
      if (g.plan) {
        planned = g.plan;
        planWhy = g.how;
      }
    }
  } else if (kind === 'land' || kind === 'launch' || kind === 'travel' || kind === 'deconstruct' || kind === 'project' || kind === 'route') {
    const t = travelStep(w, kind, o, at);
    how = t.how;
    if (t.find) find = t.find;
    if (t.label !== undefined) label = t.label;
    if (t.act) act = t.act;
    if (t.panel) panel = t.panel;
    if (t.plan) planned = t.plan;
  } else if (kind === 'revive' || (kind === 'wake' && w.state.combat)) {
    const c = kind === 'revive' && o.id ? w.db.characters.get(o.id) : undefined;
    label = kind === 'revive' ? `${c?.name ?? o.id}'s statue` : 'A stilled villager';
    find = { statue: kind === 'revive' ? (o.id ?? '') : '' };
    how = kind === 'revive' ? `${hintPre}Carry Dawnwater to the statue and click it to revive.` : `${hintPre}Carry Dawnwater to a stilled villager's statue and click it to revive.`;
    // port: no Dawnwater to hand: the plan makes one first (the source leaves that to the player)
    if (haveAll(w, 'dawnwater') < 1 && w.db.items.has('dawnwater')) {
      const pl = plan(w, 'dawnwater', 1, false, at);
      pl.push({ text: kind === 'revive' ? `Revive ${c?.name ?? o.id}` : 'Revive a villager', how, done: false, find, label });
      planned = pl;
    }
  } else if (kind === 'have' && o.id) {
    how = `${hintPre}Keep ${need} ${nm(w, o.id)} in the Storehouse and backpacks (you have ${haveAll(w, o.id)}).`;
    if (isRaw(w, o.id)) {
      find = { node: o.id };
      label = nm(w, o.id);
    }
  } else if (kind === 'deliver' && o.id) {
    how = `${hintPre}Bring ${need} ${nm(w, o.id)} (you have ${bagCount(w, o.id)}).`;
    if (o.to) find = { landmark: o.to };
  } else if (kind === 'assign') {
    how = `${hintPre}People (P): assign a character to that building.`;
    panel = 'roster';
    const fac = o.id && o.id !== 'any' ? o.id : undefined;
    const site = homeBuildings(w).find((b) => {
      const d = def(w, b);
      return d.worker && (!fac || d.facility === fac);
    });
    if (site) {
      find = { building: site.id };
      label = def(w, site).name;
      // the best free character for it (or a villager): the do-it assigns them
      const away = awayChars(w);
      let who: string | undefined;
      let bv = -1;
      for (const id of Object.keys(w.state.chars).sort()) {
        const st = w.state.chars[id]!;
        if (!st.recruited || away.has(id) || st.at) continue;
        const v = bonusAt(w, id, site.id);
        if (v > bv) {
          who = id;
          bv = v;
        }
      }
      if (!who && w.state.villagers > w.state.buildings.filter((b) => b.worker === 'villager').length) who = 'villager';
      if (who && !site.worker) {
        const name = who === 'villager' ? 'a villager' : w.db.characters.get(who)?.name ?? who;
        act = { kind: 'assign', label: `Assign ${name}`, who, uid: site.uid };
      }
    }
  } else if (kind === 'defeat') {
    const e = o.id ? enemyInfo(w, o.id) : undefined;
    let bossAway: string | undefined;
    const bits: string[] = [];
    if (hint) bits.push(hint);
    if (e) {
      if (e.minion) {
        bits.push(`They come to you while this objective is open: stay out in the open and they find you (${e.name}).`);
      } else if (e.landmark) {
        // the boss waits at its landmark on its own area (creatures.ts bossWhere): go there first
        const bw = o.id ? bossWhere(w, o.id) : undefined;
        const lm = bw ? areaLandmarks(w, bw.area).find((l) => l.id === e.landmark) : undefined;
        bits.push(`${e.name} waits at ${EARTH_PLACE[e.landmark] ?? lm?.name ?? 'the marked place'}${bw && bw.area !== w.state.player.world ? ` (${areaName(w, regionOfArea(w, bw.area))})` : ''}.`);
        if (bw && bw.area !== w.state.player.world) bossAway = bw.area;
        else if (w.state.combat?.sites[e.landmark] || lm) find = { landmark: e.landmark };
      }
      if (e.weak) bits.push(`${e.minion ? '' : 'Weak point: '}${e.weak}`);
    }
    bits.push(e?.air ? 'Board your Airplane and fight from the air; keep moving, and break off to eat when your health is low.'
      : EDITION.fight);
    how = bits.join(' ');
    if (o.id && findTarget(w, { enemy: o.id }, at)) find = { enemy: o.id };
    if (e) label = e.name;
    // port addition: a planet chapter's fight is on that world (its track is the planet), a boss at its own area: go
    // there first
    const away = bossAway ?? (track !== 'main' && isPlanetId(track) && planetOf(w, w.state.player.world) !== track ? track : undefined);
    if (away) {
      const g = goToWorld(w, away, `The fight is ${isPlanetId(away) ? `on ${worldName(w, away)}` : `in ${areaName(w, regionOfArea(w, away))}`}.`, '');
      how = `${g.how} ${how}`;
      panel = g.panel;
      find = undefined;
      if (g.act) act = g.act;
      if (g.plan) {
        planned = g.plan;
        planWhy = g.how;
      }
    }
  } else if (kind === 'wake' || kind === 'botbuild') {
    how = hint ?? '';
  }
  if (how === '') how = o.text ?? '';
  // the step-by-step plan for objectives that need an item: its first open step is what to do now
  let pl: PlanStep[] | undefined = planned;
  if (pl) {
    // (revive / wake: Dawnwater first)
  } else if (tool && kind !== 'craft') {
    pl = plan(w, tool, 1, false, at);
    const st: PlanStep = { text: (kind === 'discover' ? 'Find ' : 'Gather ') + nm(w, o.id!), how: `Walk up to ${source(w, o.id!)} and ${EDITION.gatherVerb}.`,
      done: false, find: { node: o.id! }, label: nm(w, o.id!) };
    pl.push(st);
  } else if (kind === 'research' && o.id && !w.state.research.done[o.id]) {
    // port: a tech that waits on other research plans that research first (the deepest one that can start now)
    const target = missingFor(w, o.id).length === 0 ? o.id : researchableRoot(w, o.id, new Set());
    if (target) pl = researchPlan(w, target, at);
    else {
      // port addition: a material still to be found (Martian Regolith): gather one (the trip there when it is abroad)
      // (by hand: one gathered is the sample; an extractor's plan would build a whole mine first)
      const d = missingFor(w, o.id).find((m) => m.kind === 'disc' && !w.db.experiments.some((x) => x.id === m.id) && w.db.items.has(m.id));
      if (d && (w.state.nodes.some((n) => n.item === d.id) || areasWithItem(w, d.id).length > 0)) {
        const [text, gh] = gatherHow(w, d.id, 1);
        pl = [{ text, how: gh, done: false, find: { node: d.id }, label: nm(w, d.id), item: d.id, n: 1 }];
      } else if (d) pl = plan(w, d.id, 1, true, at);
    }
  } else if (kind === 'experiment') {
    const e = w.db.experiments.find((x) => x.id === o.id);
    if (e && !findTarget(w, { building: 'research_bench' }, at)) {
      pl = plan(w, 'research_bench', 1, false, at);
      pl.push({ text: 'Place the Research Bench', done: false, panel: 'buildmenu', how: 'Build (B) > Research Bench, then click the ground to place it (R rotates).',
        ...(bagCount(w, 'research_bench') > 0 ? { act: { kind: 'place', label: 'Place Research Bench', building: 'research_bench' } as GuideAct } : {}) });
    } else if (e && (haveAll(w, e.a) < (e.a === e.b ? 2 : 1) || haveAll(w, e.b) < 1)) {
      pl = [];
      for (const x of e.a === e.b ? [e.a] : [e.a, e.b]) pl.push(...plan(w, x, e.a === e.b ? 2 : 1, false, at));
      pl.push({ text: `Experiment: ${nm(w, e.a)} + ${nm(w, e.b)}`, how, done: false, find: { building: 'research_bench' }, label: 'Research Bench' });
    }
  } else if (o.id && w.db.items.has(o.id)) {
    if (kind === 'craft') {
      pl = plan(w, o.id, Math.max(1, need - prog), true, at);
    } else if (kind === 'build' && bagCount(w, o.id) <= 0) {
      pl = plan(w, o.id, 1, false, at);
      const name = w.db.buildings.get(o.id)?.name ?? nm(w, o.id);
      if (inStoreOnly(w, o.id)) pl.push(takeStep(w, o.id, name));
      const st: PlanStep = { text: `Place the ${name}`, done: false, panel: 'buildmenu',
        how: `Build (B) > ${name}, then click the ground to place it (R rotates).` };
      const a = placeAct(w, o.id);
      if (a) st.act = a;
      pl.push(st);
    } else if (kind === 'have' || kind === 'deliver') {
      pl = plan(w, o.id, need, false, at);
      if (kind === 'deliver') {
        const st: PlanStep = { text: 'Bring them', done: false, how };
        if (o.to) st.find = { landmark: o.to };
        pl.push(st);
      }
    }
  }
  if (pl) {
    let i = pl.findIndex((st) => !st.done);
    // port addition: a gather step whose node this area lacks waits while a later one can be gathered right here
    // (the trip to the other area comes when nothing here is left to do)
    const absent = (st: PlanStep) => !!st.find && 'node' in st.find && st.find.node !== 'water' && st.find.node !== WRECK_KIND && !findTarget(w, st.find, at);
    if (i >= 0 && absent(pl[i]!)) {
      const j = pl.findIndex((st, k) => k > i && !st.done && !!st.find && 'node' in st.find && !absent(st) && !toolNeeded(w, st.find.node));
      if (j >= 0) i = j;
    }
    if (i >= 0) {
      const st = pl[i]!;
      how = st.how;
      if (hint && kind !== 'deliver' && i === pl.length - 1) how = `${hint} ${how}`;
      if (planWhy) how = `${planWhy} ${how}`;
      find = st.find;
      label = st.label;
      act = st.act;
      panel = st.panel ?? panel;
      // port addition: away from the base on a gathering trip, a step that needs a building (or places one) is done
      // back at the base, where the factory stands, rather than with a second one here
      const here = w.state.player.world;
      const atBuilding = !!st.find && 'building' in st.find && !findTarget(w, st.find, at);
      if (atBuilding || /^Place the /.test(st.text)) {
        const base = baseArea(w);
        if (base && base !== here) {
          const g = goToWorld(w, base, `That is done at your base in ${areaName(w, base)}.`, '');
          if (g.act) {
            how = `${g.how} ${how}`;
            act = g.act;
            panel = g.panel;
          }
        }
      }
    }
  }
  // port addition: a node this area has none of (bauxite abroad, a planet's ice): the quick trip to an area that has it
  // (an emptied one here grows back soon: wait for it rather than leave)
  const node = find && 'node' in find ? find.node : undefined;
  if (node && node !== 'water' && node !== WRECK_KIND && !act && !findTarget(w, find!, at) && w.state.nodes.some((n) => n.item === node && n.regrowAt !== undefined)) {
    how = `The ${nm(w, node)} here has been gathered: it grows back in a moment. ${how}`;
  } else if (find && 'node' in find && find.node !== 'water' && find.node !== WRECK_KIND && !act && !findTarget(w, find, at)) {
    const opts = travelOptions(w);
    for (const a of areasWithItem(w, find.node)) {
      const t = opts.find((x) => x.to === a && x.ok && !x.here);
      if (!t) continue;
      how = `There is no ${nm(w, find.node)} here: travel to ${t.name}. ${how}`;
      act = { kind: 'travel', label: `Travel: ${t.name}`, to: t.id };
      panel = 'travel';
      break;
    }
  }
  // ... and open water (a dry planet before its ice is melted): the jars are filled at home
  if (find && 'node' in find && find.node === 'water' && !act && !findTarget(w, find, at) && w.state.player.world !== homeWorld(w)) {
    const g = goToWorld(w, homeWorld(w), 'There is no open water here.', '');
    if (g.act) {
      how = `${g.how} ${how}`;
      act = g.act;
      panel = g.panel;
    }
  }
  // port addition: a full backpack takes nothing out of the Storehouse; the bulkiest load goes in first
  const taking = act?.kind === 'storeTake' ? act.item : undefined;
  if (taking !== undefined && bagRoom(w, taking) <= 0) {
    const bag = w.state.player.bag;
    const stacks = (id: string) => Math.ceil((bag[id] ?? 0) / (w.db.items.get(id)?.stack ?? 100));
    // what the plan still takes out is kept back when anything else can go in
    const wanted = new Set((pl ?? []).filter((st) => !st.done && st.act?.kind === 'storeTake').map((st) => st.item));
    const cand = Object.keys(bag).filter((id) => id !== taking && (bag[id] ?? 0) > 0 && !w.db.items.get(id)?.tool)
      .sort((a, b) => stacks(b) - stacks(a) || (a < b ? -1 : 1));
    const out = cand.find((id) => !wanted.has(id)) ?? cand[0];
    if (out) {
      const n = bag[out]!;
      how = `Your backpack is full: put the ${n} ${nm(w, out)} in the Storehouse first. ${how}`;
      act = { kind: 'storePut', label: `Store ${n} ${nm(w, out)}`, item: out, n };
    }
  }
  const step: GuideStep = { chapter: `${ch.id}  ${ch.title}`, chapterId: ch.id, track, index, kind, title, how };
  if (o.id !== undefined) step.id = o.id;
  if (find) step.find = find;
  if (label !== undefined) step.label = label;
  if (panel) step.panel = panel;
  if (act) step.act = act;
  if (pl) step.plan = pl;
  return step;
}

// ------------------------------------------------------------------------------------------------ targets
/**
 * The nearest thing a `find` names, from a cell position (deterministic: ties go to the lower node id / earlier
 * building / lower cell index). Landmarks, statues and enemies have no place on this edition's map (undefined).
 */
export function findTarget(w: World, find: GuideFind | undefined, from: [number, number]): GuideTarget | undefined {
  if (!find) return undefined;
  const [fx, fz] = from;
  // the player walks round water (no swimming): mark what is on their own shore when there is one
  const home = landRegion(w, Math.floor(fx), Math.floor(fz));
  if ('node' in find && find.node === 'water') {
    // water jars come from the edge of any water: the nearest water cell next to land
    const M = w.state.map;
    let bi = -1;
    let bd = Infinity;
    let bdist = Infinity;
    for (let cz = 0; cz < M.height; cz++) {
      for (let cx = 0; cx < M.width; cx++) {
        if (!isWater(w, cx, cz)) continue;
        if (isWater(w, cx + 1, cz) && isWater(w, cx - 1, cz) && isWater(w, cx, cz + 1) && isWater(w, cx, cz - 1)) continue;
        const dist = Math.hypot(cx + 0.5 - fx, cz + 0.5 - fz);
        const d = dist + (home >= 0 && !reachable(w, home, cx, cz, 1) ? FAR_SHORE : 0);
        if (d < bd) {
          bd = d;
          bdist = dist;
          bi = cz * M.width + cx;
        }
      }
    }
    if (bi < 0) return undefined;
    return { kind: 'deposit', x: bi % M.width, z: Math.floor(bi / M.width), w: 1, d: 1, dist: bdist };
  }
  if ('node' in find) {
    let best: NodeState | undefined;
    let bd = Infinity;
    let bdist = Infinity;
    for (const n of w.state.nodes) {
      if ((find.node === WRECK_KIND ? n.kind !== WRECK_KIND : n.item !== find.node || n.kind === WRECK_KIND) || n.left <= 0) continue;
      const dist = Math.hypot(n.cx + 0.5 - fx, n.cz + 0.5 - fz);
      // a low node right behind a tree (seen from the south) is hidden by its crown: mark a visible one when there is;
      // one across water (nothing on the player's shore within gathering reach of it) only when nothing else is left
      const d = dist + (hiddenByTree(w, n) ? HIDDEN_PENALTY : 0) + (home >= 0 && !reachable(w, home, n.cx, n.cz, 3) ? FAR_SHORE : 0);
      if (d < bd) {
        best = n;
        bd = d;
        bdist = dist;
      }
    }
    return best ? { kind: 'node', x: best.cx, z: best.cz, w: 1, d: 1, node: best.id, dist: bdist } : undefined;
  }
  if ('building' in find) {
    let best: BuildingState | undefined;
    let bd = Infinity;
    for (const b of homeBuildings(w)) {
      if (b.id !== find.building) continue;
      const [x, z] = centre(w, b);
      const d = Math.hypot(x - fx, z - fz);
      if (d < bd) {
        best = b;
        bd = d;
      }
    }
    if (!best) return undefined;
    const [fw, fd] = footprint(def(w, best), best.rot);
    return { kind: 'building', x: best.cx, z: best.cz, w: fw, d: fd, uid: best.uid, dist: bd };
  }
  if ('statue' in find) {
    // the statue the story names, or (an empty id) the nearest anonymous one
    let best: { id: string; x: number; z: number } | undefined;
    let bd = Infinity;
    for (const s of standingStatues(w)) {
      if (find.statue ? s.char !== find.statue : s.char !== undefined) continue;
      const d = Math.hypot(s.x - fx, s.z - fz);
      if (d < bd) {
        bd = d;
        best = s;
      }
    }
    void statueFor;
    if (!best) return undefined;
    return { kind: 'statue', x: Math.floor(best.x), z: Math.floor(best.z), w: 1, d: 1, statue: best.id, dist: bd };
  }
  if ('enemy' in find) {
    let best: { id: number; x: number; z: number } | undefined;
    let bd = Infinity;
    for (const c of w.state.combat?.creatures ?? []) {
      if (c.hp <= 0 || c.world !== w.state.player.world || !(c.def === find.enemy || c.kind === find.enemy)) continue;
      const d = Math.hypot(c.x - fx, c.z - fz);
      if (d < bd) {
        bd = d;
        best = c;
      }
    }
    if (!best) return undefined;
    return { kind: 'enemy', x: Math.floor(best.x), z: Math.floor(best.z), w: 1, d: 1, creature: best.id, dist: bd };
  }
  if ('landmark' in find) {
    const lm = areaLandmarks(w, w.state.player.world).find((l) => l.id === find.landmark);
    if (lm) {
      const r = Math.max(1, Math.round(lm.r * 0.6));
      return { kind: 'landmark', x: Math.floor(lm.cx) - r, z: Math.floor(lm.cz) - r, w: 2 * r + 1, d: 2 * r + 1, dist: Math.hypot(lm.cx - fx, lm.cz - fz) };
    }
    const s = w.state.combat?.sites[find.landmark];
    if (!s) return undefined;
    return { kind: 'landmark', x: Math.floor(s[0]) - 1, z: Math.floor(s[1]) - 1, w: 3, d: 3, dist: Math.hypot(s[0] - fx, s[1] - fz) };
  }
  if ('deposit' in find) {
    const want = `deposit:${find.deposit}`;
    const M = w.state.map;
    let bi = -1;
    let bd = Infinity;
    for (let i = 0; i < M.tiles.length; i++) {
      const tags = w.rt.tileTags[M.tiles[i]!];
      if (!tags?.includes(want)) continue;
      const cx = i % M.width;
      const cz = Math.floor(i / M.width);
      const d = Math.hypot(cx + 0.5 - fx, cz + 0.5 - fz);
      if (d < bd) {
        bi = i;
        bd = d;
      }
    }
    if (bi < 0) return undefined;
    return { kind: 'deposit', x: bi % M.width, z: Math.floor(bi / M.width), w: 1, d: 1, dist: bd };
  }
  return undefined;
}

/** "Wood: 12 cells north-east (marked)." (the source's whereText, in cells) */
export function whereText(t: GuideTarget, label: string | undefined, from: [number, number]): string {
  const name = label ?? 'It';
  const tx = t.x + t.w / 2;
  const tz = t.z + t.d / 2;
  const d = Math.hypot(tx - from[0], tz - from[1]);
  if (d < 3) return `${name} is right here (marked).`;
  return `${name}: ${Math.round(d)} cells ${compass(from[0], from[1], tx, tz)} (marked).`;
}

/** The label a "Show me" button uses for a find (the source's findLabel). */
export function findLabel(w: World, find: GuideFind | undefined): string {
  if (!find) return 'it';
  if ('node' in find) return nm(w, find.node);
  if ('deposit' in find) return `${nm(w, find.deposit)} patch`;
  if ('building' in find) return w.db.buildings.get(find.building)?.name ?? find.building;
  if ('statue' in find) return find.statue ? `${w.db.characters.get(find.statue)?.name ?? find.statue}'s statue` : 'a statue';
  if ('enemy' in find) return enemyInfo(w, find.enemy)?.name ?? find.enemy;
  if ('landmark' in find) return EARTH_PLACE[find.landmark] ?? areaLandmarks(w, w.state.player.world).find((l) => l.id === find.landmark)?.name ?? find.landmark;
  return 'it';
}

// ------------------------------------------------------------------------------------------------ science lines
interface FactorySummary {
  b: Map<string, number>;
  r: Set<string>;
}

/** One pass over this world's buildings: how many of each, and which recipes some machine is set to. */
export function factorySummary(w: World): FactorySummary {
  const s: FactorySummary = { b: new Map(), r: new Set() };
  for (const b of homeBuildings(w)) {
    s.b.set(b.id, (s.b.get(b.id) ?? 0) + 1);
    if (b.recipe) s.r.add(b.recipe);
  }
  return s;
}

export function checkGuide(w: World, c: GuideCheck, sum: FactorySummary): boolean {
  if ('tech' in c) return w.state.research.done[c.tech] === true;
  if ('building' in c) return (sum.b.get(c.building) ?? 0) >= (c.n ?? 1);
  if ('recipe' in c) return sum.r.has(c.recipe);
  if ('have' in c) return haveAll(w, c.have) >= (c.n ?? 1);
  if ('all' in c) return c.all.every((x) => checkGuide(w, x, sum));
  if ('any' in c) return c.any.some((x) => checkGuide(w, x, sum));
  return false;
}

/** { done per step, current = index of the first open step (steps.length when all are done) } (G.lineState) */
export function lineState(w: World, line: GuideLine, sum = factorySummary(w)): { done: boolean[]; current: number } {
  const done = line.steps.map((st) => checkGuide(w, st.done, sum));
  const cur = done.indexOf(false);
  return { done, current: cur < 0 ? line.steps.length : cur };
}

/** The science line the player is on: the first line their arc has reached with an open step. */
export function currentLine(w: World, sum = factorySummary(w)): GuideLine | undefined {
  for (const line of w.db.data.guide.LINES) {
    if (line.arc <= w.state.arc && lineState(w, line, sum).current < line.steps.length) return line;
  }
  return undefined;
}

// ------------------------------------------------------------------------------------------------ on / off
export type GuideMode = 'auto' | 'on' | 'off';

/** The Guide shows when the mode is on, or auto and the difficulty turns it on (Easy and Medium in the source). */
export function guideOn(w: World, mode: GuideMode = 'auto'): boolean {
  if (mode === 'on') return true;
  if (mode === 'off') return false;
  return w.db.difficulty[w.state.difficulty]?.guide === true;
}

/** A character's line when the player talks to them (People talkLine): Teo gives the next step. */
export function talkLine(w: World, id: string): string {
  const c = w.db.characters.get(id);
  if (!c) return '...';
  if (id === 'teo') {
    const open = firstOpenObjective(w);
    if (open && open.track === 'main') {
      const o = open.ch.objectives[open.index]!;
      return `Next step: ${o.text}${o.hint ? `. ${editionText(o.hint)}` : ''}`;
    }
    return "Every problem is just an experiment we haven't run yet.";
  }
  let best: string | undefined;
  let bv = 0;
  for (const [f, v] of Object.entries(c.facilities).sort()) {
    if (v > bv) {
      best = f;
      bv = v;
    }
  }
  const where = best ? (w.db.data.characters.FACILITIES[best] ?? best) : 'anything';
  let s = `Put me to work at ${where.toLowerCase()}: +${Math.round(bv * 100)}% speed there.`;
  const st = w.state.chars[id];
  if (st?.at) s = `Working hard here. ${s}`;
  return s;
}


// ------------------------------------------------------------------------------------------------ travel and space
/**
 * Port addition: the Guide for the sailing and space objectives (the source shows the objective's hint and the
 * Travel picker / helm / pad prompts): what to build, where to go, the do-it.
 */
function travelStep(w: World, kind: string, o: Chapter['objectives'][number], at: [number, number]): {
  how: string; find?: GuideFind; label?: string; act?: GuideAct; panel?: GuidePanel; plan?: PlanStep[];
} {
  const hint = o.hint !== undefined ? `${editionText(o.hint)} ` : '';
  const here = w.state.player.world;
  const regionName = (id: string) => areaName(w, id);
  if (kind === 'travel' && o.id) {
    const dest = o.id;
    const s = w.state.sea;
    if (s) {
      // at the helm: steer for the course's next waypoint
      const wp = nextWaypoint(w);
      if (s.dest !== dest) return { how: `${hint}Set the course for ${regionName(dest)} on the sea chart (Travel, J).`, act: { kind: 'sail', label: `Course: ${regionName(dest)}`, dest } };
      const brg = wp ? bearing(s.x, s.z, wp.x, wp.z) : 0;
      const order = lodestar().orderNames[s.order] ?? '';
      return { how: `${hint}At the helm (${order}): steer ${point16(brg)} (${Math.round(brg)} deg) for ${wp?.name ?? 'the next lane mark'}; W / S telegraph, A / D rudder. Landfall comes when you reach ${regionName(dest)}'s waters.` };
    }
    if (regionOfArea(w, here) === dest && o.by !== 'sea') return { how: `${hint}You are in ${regionName(dest)}.` };
    const quick = travelOptions(w).find((x) => x.to !== here && regionOfArea(w, x.to) === dest && x.ok);
    if (quick && o.by !== 'sea') return { how: `${hint}Open Travel (J) and pick ${quick.name}.`, act: { kind: 'travel', label: `Travel: ${quick.name}`, to: quick.id }, panel: 'travel' };
    // sail: Shipbuilding, the Lodestar, a harbour
    const why = sailGate(w);
    if (why === 'Research Shipbuilding first') {
      const pl = researchPlan(w, 'shipbuilding', at);
      if (pl) return { how: `${hint}The Lodestar needs Shipbuilding.`, plan: pl };
      return { how: `${hint}Research Shipbuilding (Tech Tree, T).`, panel: 'techtree' };
    }
    if (why?.startsWith('Build the Lodestar')) {
      const pl = plan(w, 'lodestar', 1, false, at);
      return { how: `${hint}Build the Lodestar at a Shipyard.`, plan: pl };
    }
    if (why === 'No harbour here: build a Shipping Dock' || why === 'The Lodestar sails on Earth') {
      return { how: `${hint}Go to a harbour: the quick trip home (Travel, J) or a Shipping Dock.`, act: { kind: 'travel', label: 'Travel: home', to: 'earth' } };
    }
    if (o.by === 'sea' && regionOfArea(w, here) === dest) {
      const other = Object.keys(travelState(w).sailed).find((r) => r !== dest) ?? 'cinderkeep';
      return { how: `${hint}Sail out to ${regionName(other)} and back.`, act: { kind: 'sail', label: `Sail for ${regionName(other)}`, dest: other } };
    }
    return { how: `${hint}Launch the Lodestar at the harbour and set course for ${regionName(dest)}: the chart shows the lane, the Guide the heading.`,
      act: { kind: 'sail', label: `Sail for ${regionName(dest)}`, dest } };
  }
  if (kind === 'launch' && o.id) {
    const why = launchGate(w, o.id);
    const atRegion = o.at;
    if (atRegion && regionOfArea(w, here) !== atRegion) {
      const t = travelOptions(w).find((x) => regionOfArea(w, x.to) === atRegion);
      return { how: `${hint}Go to ${regionName(atRegion)}.`, ...(t?.ok ? { act: { kind: 'travel', label: `Travel: ${t.name}`, to: t.id } as GuideAct } : {}) };
    }
    if (why === 'Build a Launch Pad here first') return { how: `${hint}Build a Launch Pad here.`, plan: buildSteps(w, 'launch_pad', at) };
    if (why?.startsWith('Needs')) return { how: `${hint}${why}.`, plan: plan(w, 'moon_rocket', 1, false, at) };
    if (why) return { how: `${hint}${why}.` };
    return { how: `${hint}Board at the Launch Pad and launch.`, find: { building: 'launch_pad' }, label: 'Launch Pad', act: { kind: 'launch', label: 'Launch', to: o.id } };
  }
  if (kind === 'land' && o.id) {
    if (here === o.id) return { how: `${hint}You are on ${o.id === MOON ? 'the Moon' : worldName(w, o.id)}.` };
    const t = travelOptions(w).find((x) => x.to === o.id);
    if (t?.ok) return { how: `${hint}Travel (J) > ${t.name}.`, act: { kind: 'travel', label: `Travel: ${t.name}`, to: t.id } };
    if (o.id !== MOON) return spaceLegStep(w, o.id, hint, at);
    const why = launchGate(w, o.id);
    if (!why) return { how: `${hint}Launch from this pad and fly the course gates.`, find: { building: 'launch_pad' }, label: 'Launch Pad', act: { kind: 'launch', label: 'Launch', to: o.id } };
    if (why === 'Build a Launch Pad here first') return { how: `${hint}${why}.`, plan: buildSteps(w, 'launch_pad', at) };
    return { how: `${hint}${why}.` };
  }
  if (kind === 'route' && o.id) return routeStep(w, o.id, hint, at);
  if (kind === 'deconstruct') {
    const wreck = w.state.nodes.find((n) => n.kind === WRECK_KIND && n.left > 0);
    return { how: `${hint}Construction bots clear it: Build mode > Deconstruct, then drag over the wreckage near a Roboport.`,
      ...(wreck ? { find: { node: WRECK_KIND } as GuideFind, label: 'Relay wreckage' } : {}) };
  }
  if (kind === 'project' && o.id) {
    const slip = w.state.buildings.find((b) => b.world === here && def(w, b).project === 'slipway');
    const d = DESIGNS.find((x) => x.id === o.id);
    if (!slip) return { how: `${hint}Build a Lunar Slipway.`, plan: buildSteps(w, 'lunar_slipway', at) };
    const P = projectOf(slip);
    if (P.design !== o.id && d) return { how: `${hint}Click the Slipway and pick ${d.name}.`, find: { building: 'lunar_slipway' }, label: 'Lunar Slipway', act: { kind: 'design', label: `Build a ${d.name}`, uid: slip.uid, design: d.id } };
    const need = d ? Object.entries(d.needs).filter(([id, n]) => (P.got[id] ?? 0) < n) : [];
    return { how: `${hint}${need.length ? `Terraform bots bring ${need.map(([id, n]) => `${n - (P.got[id] ?? 0)} ${nm(w, id)}`).join(', ')} from the storehouse (a powered Terraform Bay in reach, terraform bots in the store).` : 'The gantry is assembling: a moment.'}`,
      find: { building: 'lunar_slipway' }, label: 'Lunar Slipway' };
  }
  return { how: o.text };
}

/**
 * Port addition: the first trip to a planet (Voyage: build the leg's rocket at a Launch Pad on the world it leaves from,
 * from that world's store, then fly it) and to the Sun's yard (the Warpship home from Pluto first).
 */
function spaceLegStep(w: World, dest: string, hint: string, at: [number, number]): {
  how: string; find?: GuideFind; label?: string; act?: GuideAct; panel?: GuidePanel; plan?: PlanStep[];
} {
  const here = w.state.player.world;
  const hereP = planetOf(w, here);
  const goTo = (world: string, why: string) => {
    const t = travelOptions(w).find((x) => x.to === world);
    return { how: `${hint}${why} Go to ${worldName(w, world)}${t?.ok ? '' : `: ${t?.reason ?? 'not yet'}`}.`,
      ...(t?.ok ? { act: { kind: 'travel', label: `Travel: ${t.name}`, to: t.id } as GuideAct } : {}), panel: 'travel' as GuidePanel };
  };
  if (dest === 'sun' && !sp(w).warp.flown) {
    // the Warpship: a Warp Cradle on Pluto, its parts from eight worlds, then the flight home
    if (hereP !== WARP.from) return goTo(WARP.from, 'The Warpship is built at a Warp Cradle on Pluto.');
    const ws = warpStatus(w);
    if (!ws.cradle) return { how: `${hint}Build a Warp Cradle on Pluto.`, plan: buildSteps(w, WARP.cradle, at) };
    const cradle = w.state.buildings.find((b) => b.id === WARP.cradle && planetOf(w, b.world) === WARP.from)!;
    if (!ws.done) {
      const missing = ws.parts.filter((p) => p.installed < p.need);
      const ready = missing.some((p) => p.have > 0);
      const list = missing.map((p) => `${p.need - p.installed} ${nm(w, p.item)} (made on ${worldName(w, p.world)})`).join(', ');
      return { how: `${hint}The Warpship still needs ${list}: bring them to Pluto's storehouse, then install them at the Warp Cradle.`,
        find: { building: WARP.cradle }, label: 'Warp Cradle', ...(ready ? { act: { kind: 'warp', label: 'Install the parts', uid: cradle.uid } as GuideAct } : {}) };
    }
    return { how: `${hint}The Warpship is finished: board it at the Warp Cradle and fly everyone home.`, find: { building: WARP.cradle }, label: 'Warp Cradle',
      act: { kind: 'launch', label: 'Fly the Warpship home', to: WARP.to } };
  }
  const leg = legTo(dest);
  if (!leg) return { how: `${hint}No course is charted to ${worldName(w, dest)}.` };
  if (hereP !== leg.from) return goTo(leg.from, `The course to ${worldName(w, dest)} leaves from ${worldName(w, leg.from)}.`);
  const st = legStatus(w, here);
  if (!st || st.to !== dest) return { how: `${hint}${launchGate(w, dest) ?? 'Launch from the pad.'}` };
  if (!st.researched) {
    const tech = propulsionOf(dest)?.tech;
    const pl = tech ? researchPlan(w, tech, at) : undefined;
    if (pl) return { how: `${hint}The ${st.rocket} needs ${st.propulsion ?? 'its drive'}.`, plan: pl };
    return { how: `${hint}Research ${st.propulsion ?? 'the drive'} (Tech Tree, T).`, panel: 'techtree' };
  }
  const pad = w.state.buildings.find((b) => b.world === here && b.id === 'launch_pad');
  // port: a pad in another area of this planet serves (the parts come from the planet's store); go there to use it
  const padThere = pad ? undefined : w.state.buildings.find((b) => b.id === 'launch_pad' && b.world !== here && planetOf(w, b.world) === hereP);
  if (!pad && !padThere) return { how: `${hint}Build a Launch Pad here.`, plan: buildSteps(w, 'launch_pad', at) };
  const toPad = () => padThere && goToWorld(w, padThere.world, `Your Launch Pad is in ${areaName(w, padThere.world)}.`, hint);
  if (!st.built) {
    const missing = st.cost.filter((c) => c.have < c.need);
    // carried parts go into the store first (the rocket is built from it)
    const carried = missing.find((c) => !c.keep && bagCount(w, c.item) > 0);
    if (carried) {
      const n = Math.min(bagCount(w, carried.item), carried.need - carried.have);
      return { how: `${hint}You carry ${n} ${nm(w, carried.item)} for the ${st.rocket}: put them in the Storehouse.`, panel: 'storehouse',
        act: { kind: 'storePut', label: `Store ${n} ${nm(w, carried.item)}`, item: carried.item, n } };
    }
    if (missing.length > 0) {
      const first = missing[0]!;
      const list = missing.map((c) => `${c.need - c.have} ${nm(w, c.item)}`).join(', ');
      // the parts already in the store stay there for the rocket (the plan for this one does not take them out)
      reserved = Object.fromEntries(st.cost.filter((c) => !c.keep && c.item !== first.item).map((c) => [c.item, Math.min(c.have, c.need)]));
      let pl: PlanStep[];
      try {
        pl = plan(w, first.item, first.need, false, at);
      } finally {
        reserved = undefined;
      }
      return { how: `${hint}The ${st.rocket} is built from ${worldName(w, st.from)}'s storehouse: it still needs ${list}.`,
        plan: pl, panel: 'storehouse' };
    }
    if (!pad) return toPad()!;
    return { how: `${hint}Build the ${st.rocket} at the Launch Pad.`, find: { building: 'launch_pad' }, label: 'Launch Pad',
      act: { kind: 'rocket', label: `Build the ${st.rocket}`, uid: pad.uid } };
  }
  if (!pad) return toPad()!;
  return { how: `${hint}Board the ${st.rocket} at the Launch Pad and fly the course gates to ${worldName(w, dest)}.`, find: { building: 'launch_pad' },
    label: 'Launch Pad', act: { kind: 'launch', label: 'Launch', to: dest } };
}

/** The area of a planet (the player's) with the most buildings: its base. */
function baseArea(w: World, planet?: string): string | undefined {
  const p = planet ?? planetOf(w, w.state.player.world);
  const count = new Map<string, number>();
  for (const b of w.state.buildings) if (planetOf(w, b.world) === p) count.set(b.world, (count.get(b.world) ?? 0) + 1);
  let best: string | undefined;
  let n = 0;
  for (const [a, k] of [...count].sort((x, y) => (x[0] < y[0] ? -1 : 1))) if (k > n) {
    best = a;
    n = k;
  }
  return best;
}

/** Go to a world (the quick trip when there is one). */
function goToWorld(w: World, world: string, why: string, hint: string): { how: string; act?: GuideAct; panel: GuidePanel; plan?: PlanStep[] } {
  const t = travelOptions(w).find((x) => x.to === world);
  const out: { how: string; act?: GuideAct; panel: GuidePanel; plan?: PlanStep[] } = {
    how: `${hint}${why} Go to ${worldName(w, world)}${t?.ok ? '' : `: ${t?.reason ?? 'not yet'}`}.`,
    ...(t?.ok ? { act: { kind: 'travel', label: `Travel: ${t.name}`, to: t.id } as GuideAct } : {}), panel: 'travel' };
  // port addition: the trip waits on a Transfer Rocket: its plan (made from this world's store); on a Launch Pad: the
  // planet's pad in another area (the quick trip there), else one to build here
  const at: [number, number] = [w.state.player.x, w.state.player.z];
  if (t && !t.ok && /Transfer Rocket/.test(t.reason ?? '') && w.db.items.has('transfer_rocket')) {
    out.plan = plan(w, 'transfer_rocket', 1, false, at);
  } else if (t && !t.ok && /Launch Pad/.test(t.reason ?? '')) {
    const here = w.state.player.world;
    const pad = w.state.buildings.find((b) => b.id === 'launch_pad' && b.world !== here && planetOf(w, b.world) === planetOf(w, here));
    // (the Transfer Rocket first, made wherever its plan leads; then the pad)
    const rocket = !w.db.items.has('transfer_rocket') || haveAll(w, 'transfer_rocket') > 0 ? [] : plan(w, 'transfer_rocket', 1, false, at);
    const g = pad && rocket.length === 0 ? goToWorld(w, pad.world, `Your Launch Pad is in ${areaName(w, pad.world)}.`, '') : undefined;
    if (g?.act) {
      out.how = `${out.how} ${g.how}`;
      out.act = g.act;
    } else if (rocket.length > 0 || !pad) out.plan = [...rocket, ...(pad ? [] : buildSteps(w, 'launch_pad', at))];
  }
  return out;
}

/**
 * Port addition: a `route` objective (SpaceOps cargo routes into a world): a Cargo Port on both worlds, a Cargo Ship
 * in the source world's store, then the route, carrying what the destination imports from there (Planets.IMPORTS) or
 * the source's most plentiful item. The source is the world the rocket leg leaves from (the Sun's yard: any visited
 * world but Mercury, whose store it shares), one route per source and item.
 */
function routeStep(w: World, dest: string, hint: string, at: [number, number]): {
  how: string; find?: GuideFind; label?: string; act?: GuideAct; panel?: GuidePanel; plan?: PlanStep[];
} {
  const here = planetOf(w, w.state.player.world);
  const used = new Set(ops(w).routes.filter((r) => r.to === dest).map((r) => `${r.from}|${r.item}`));
  const worlds = cargoWorlds(w).filter((x) => x !== dest && x !== 'sun' && !(dest === 'sun' && x === 'mercury') && worldReachable(w, x));
  const leg = legTo(dest);
  const sources = [...(leg && worlds.includes(leg.from) ? [leg.from] : []), ...worlds.filter((x) => x !== leg?.from)];
  let src: string | undefined;
  let item: string | undefined;
  for (const x of sources) {
    const imp = ((IMPORTS as Record<string, { from: string[]; item: string }[]>)[dest] ?? []).find((i) => i.from.includes(x) && !used.has(`${x}|${i.item}`));
    const store = w.state.stores[storeKey(w, x)] ?? {};
    const most = Object.keys(store).filter((k) => (store[k] ?? 0) > 0 && k !== SHIP_ITEM && !used.has(`${x}|${k}`)).sort((a, b) => (store[b] ?? 0) - (store[a] ?? 0) || (a < b ? -1 : 1))[0];
    const pick = imp?.item ?? most;
    if (pick) {
      src = x;
      item = pick;
      break;
    }
  }
  if (!src || !item) return { how: `${hint}Open a cargo route into ${worldName(w, dest)} from another world you have reached (click a Cargo Port).` };
  const port = (x: string) => w.state.buildings.find((b) => b.id === 'cargo_port' && planetOf(w, b.world) === x);
  for (const x of [src, dest]) {
    if (port(x)) continue;
    if (here !== x) return goToWorld(w, x, `The route needs a Cargo Port on ${worldName(w, x)}.`, hint);
    return { how: `${hint}Build a Cargo Port here.`, plan: buildSteps(w, 'cargo_port', at) };
  }
  if ((w.state.stores[storeKey(w, src)]?.[SHIP_ITEM] ?? 0) < 1) {
    if (here !== src) return goToWorld(w, src, `A Cargo Ship for the route waits in ${worldName(w, src)}'s storehouse.`, hint);
    const carried = bagCount(w, SHIP_ITEM);
    if (carried > 0) return { how: `${hint}Put the Cargo Ship in the Storehouse.`, panel: 'storehouse', act: { kind: 'storePut', label: 'Store the Cargo Ship', item: SHIP_ITEM, n: 1 } };
    return { how: `${hint}Make a Cargo Ship for the route.`, plan: plan(w, SHIP_ITEM, 1, false, at) };
  }
  const p = port(src)!;
  return { how: `${hint}Click the Cargo Port and open a route: ${worldName(w, src)} to ${worldName(w, dest)}, ${nm(w, item)}.`, find: { building: 'cargo_port' }, label: 'Cargo Port',
    act: { kind: 'route', label: `Route: ${nm(w, item)} to ${worldName(w, dest)}`, from: src, to: dest, item }, ...(here === planetOf(w, p.world) ? {} : { panel: 'travel' as GuidePanel }) };
}

/**
 * Make (or fetch) a building and place it: one waiting in the backpack is placed; one in this world's Storehouse comes
 * out first (Place takes from the backpack); else its plan.
 */
function buildSteps(w: World, id: string, at: [number, number]): PlanStep[] {
  if (bagCount(w, id) > 0) return [placeStep(w, id)];
  if ((storeOf(w)[id] ?? 0) > 0) return [takeStep(w, id, w.db.buildings.get(id)?.name ?? nm(w, id)), placeStep(w, id)];
  return [...plan(w, id, 1, false, at), placeStep(w, id)];
}

/** A building made but sent to the Storehouse (a full backpack): Place takes from the backpack only. */
function inStoreOnly(w: World, id: string): boolean {
  return bagCount(w, id) <= 0 && (storeOf(w)[id] ?? 0) > 0;
}

/** Take one of an item out of this world's Storehouse into the backpack. */
function takeStep(w: World, id: string, name = nm(w, id)): PlanStep {
  const take: PlanStep = { text: `Take the ${name} from the Storehouse`, how: EDITION.takeFromStore(1, name), done: false,
    find: { building: 'storehouse' }, label: 'Storehouse', panel: 'storehouse', item: id, n: 1 };
  if (nearStore(w)) take.act = { kind: 'storeTake', label: `Take ${name}`, item: id, n: 1 };
  return take;
}

/** A tool good enough for an item's nodes waiting in this world's Storehouse (gathering only counts the backpack). */
function storedTool(w: World, item: string): string | undefined {
  const need = toolNeeded(w, item);
  const t = need ? w.db.items.get(need)?.tool : undefined;
  if (!t) return undefined;
  const store = storeOf(w);
  return Object.keys(store).sort().find((id) => {
    const u = (store[id] ?? 0) > 0 ? w.db.items.get(id)?.tool : undefined;
    return !!u && u.kind === t.kind && u.tier >= t.tier;
  });
}

function placeStep(w: World, id: string): PlanStep {
  const name = w.db.buildings.get(id)?.name ?? nm(w, id);
  const st: PlanStep = { text: `Place the ${name}`, done: false, panel: 'buildmenu', how: `Build (B) > ${name}, then click the ground to place it (R rotates).` };
  const a = placeAct(w, id);
  if (a) st.act = a;
  return st;
}

function areaName(w: World, region: string): string {
  const names: Record<string, string> = { japan: 'Japan', cinderkeep: 'Cinderkeep', america: 'North America', amazon: 'South America', india: 'India', moon: 'the Moon' };
  return names[region] ?? worldName(w, region);
}
