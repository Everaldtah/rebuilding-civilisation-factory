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
import { enemyDef } from './creatures';
import { statueFor, standingStatues } from './statues';
import { awayChars } from './story';
import { available, bagCount, nearStore } from './inventory';
import { missingFor, techUnits } from './research';
import type { BuildingState, NodeState } from './types';
import { def, homeWorld, isWater, type World } from './world';

/** Panels a step opens (the source's panel ids). */
export type GuidePanel = 'crafting' | 'techtree' | 'buildmenu' | 'roster' | 'inventory' | 'journal' | 'storehouse';

/** A do-it action: the UI runs it when the player presses the button (only offered when it can work right now). */
export type GuideAct =
  | { kind: 'craft'; label: string; recipe: string; n: number }
  | { kind: 'research'; label: string; tech: string }
  | { kind: 'place'; label: string; building: string }
  | { kind: 'open'; label: string; uid: string }
  /** set the machine to the recipe (if it isn't) and Insert what the backpack holds for it */
  | { kind: 'machine'; label: string; uid: string; recipe: string }
  /** Take all from a building's outputs */
  | { kind: 'take'; label: string; uid: string }
  | { kind: 'assign'; label: string; who: string; uid: string }
  | { kind: 'experiment'; label: string; a: string; b: string }
  | { kind: 'storeTake'; label: string; item: string; n: number };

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
  return w.state.stores[homeWorld(w)] ?? {};
}

/** Backpack + this world's Storehouse (the source's haveAll). */
export function haveAll(w: World, id: string): number {
  return bagCount(w, id) + (storeOf(w)[id] ?? 0);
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

function placeAct(w: World, id: string): GuideAct | undefined {
  if (bagCount(w, id) <= 0) return undefined;
  return { kind: 'place', label: `Place ${w.db.buildings.get(id)?.name ?? nm(w, id)}`, building: id };
}

function homeBuildings(w: World): BuildingState[] {
  const home = homeWorld(w);
  return w.state.buildings.filter((b) => b.world === home);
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
    const dist = Math.hypot(x - from[0], z - from[1]);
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
export function plan(w: World, item: string, n: number, fresh = false, from?: [number, number]): PlanStep[] {
  const at = from ?? [w.state.player.x, w.state.player.z];
  const steps: PlanStep[] = [];
  const avail = new Map<string, number>();
  const placing = new Set<string>();
  const gathers = new Map<string, PlanStep>();
  const haves = new Map<string, PlanStep>();
  const queued = new Map<string, number>();
  const have = (id: string): number => {
    if (!avail.has(id)) avail.set(id, haveAll(w, id));
    return avail.get(id)!;
  };
  const add = (st: PlanStep) => {
    if (steps.length < 16) steps.push(st);
  };
  const built = new Set(homeBuildings(w).map((b) => b.id));
  const expand = (id: string, need: number, depth: number, force = false): void => {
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
          if (depth < 6) expand(ext.id, 1, depth + 1);
          const st: PlanStep = { text: `Place the ${ext.name}`, done: false, panel: 'buildmenu',
            how: `Build (B) > ${ext.name}, then click ${siteText(w, ext, id)} (R rotates).` };
          const a = placeAct(w, ext.id);
          if (a) st.act = a;
          add(st);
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
          if (depth < 6) expand(tool, 1, depth + 1);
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
      add({ text: `Research ${tn}`, done: false, panel: 'techtree',
        how: `${nm(w, id)} isn't unlocked yet: Tech Tree (T) > ${tn} > Research.` });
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
        add({ text: `The ${d.name} is making ${k * outN} ${nm(w, id)}`, done: false, find: { building: d.id }, label: d.name,
          how: `It has the ingredients${b.status === 'working' ? ' and is working' : ''}: wait, then click it and press Take all.${(d.power ?? 0) > 0 && b.status === 'no_power' ? ' It has no power: join it to a generator with power poles.' : ''}`,
          act: { kind: 'open', label: `Open the ${d.name}`, uid: b.uid } });
        times -= k;
      }
      if (times <= 0) return;
    }
    if (depth < 6) for (const x of sortedKeys(r.ins)) expand(x, r.ins[x]! * times, depth + 1);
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
      if (depth < 6) expand(mdef.id, 1, depth + 1);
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
      const inStore = storeOf(w)[x] ?? 0;
      if (inBag >= want || inStore <= 0) continue;
      const k = Math.min(want - inBag, inStore);
      const st: PlanStep = { text: `Take ${k} ${nm(w, x)} from the Storehouse`, how: EDITION.takeFromStore(k, nm(w, x)), done: false,
        find: { building: 'storehouse' }, label: 'Storehouse', panel: 'storehouse', item: x, n: k };
      if (nearStore(w)) st.act = { kind: 'storeTake', label: `Take ${k} ${nm(w, x)}`, item: x, n: k };
      add(st);
    }
    let how = EDITION.machine(mdef.name, nm(w, id));
    if ((mdef.power ?? 0) > 0) how += ' It needs electricity: join it to a generator with power poles.';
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
function researchPlan(w: World, id: string, at: [number, number]): PlanStep[] | undefined {
  const t = w.db.techs.get(id);
  if (!t) return undefined;
  const out: PlanStep[] = [];
  const tier = techTier(w.db, id);
  if (!t.lab && !hasLabFor(w, tier)) {
    let need: BuildingDef | undefined;
    for (const b of w.db.data.buildings) {
      if (b.kind === 'lab' && (b.tier ?? 1) >= tier && (!need || (b.arc ?? 1) < (need.arc ?? 1))) need = b;
    }
    if (need) {
      if (bagCount(w, need.id) <= 0) out.push(...plan(w, need.id, 1, false, at));
      const st: PlanStep = { text: `Place the ${need.name}`, done: false, panel: 'buildmenu',
        how: `Build (B) > ${need.name}, then click the ground to place it (R rotates).${(need.power ?? 0) > 0 ? ` It needs ${need.power} kW: join it to a generator with power poles.` : ''}` };
      const a = placeAct(w, need.id);
      if (a) st.act = a;
      out.push(st);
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
    label = o.id ?? '';
    find = { landmark: o.id ?? '' };
    how = `${hintPre}Walk to ${label}: the gold marker and the arrows on the ground point the way, and the Area map shows it.`;
  } else if (kind === 'land') {
    how = hint ?? 'Go to a Launch Pad and click it: the Travel picker flies you there.';
    find = { building: 'launch_pad' };
    label = 'Launch Pad';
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
    const bits: string[] = [];
    if (hint) bits.push(hint);
    if (e) {
      if (e.minion) {
        bits.push(`They come to you while this objective is open: stay out in the open and they find you (${e.name}).`);
      } else if (e.landmark) {
        bits.push(`${e.name} waits at ${EARTH_PLACE[e.landmark] ?? 'the marked place'}.`);
        if (w.state.combat?.sites[e.landmark]) find = { landmark: e.landmark };
      }
      if (e.weak) bits.push(`${e.minion ? '' : 'Weak point: '}${e.weak}`);
    }
    bits.push(e?.air ? 'Board your Airplane and fight from the air; keep moving, and break off to eat when your health is low.'
      : EDITION.fight);
    how = bits.join(' ');
    if (o.id && findTarget(w, { enemy: o.id }, at)) find = { enemy: o.id };
    if (e) label = e.name;
  } else if (kind === 'launch' || kind === 'project' || kind === 'wake' || kind === 'botbuild' || kind === 'deconstruct' || kind === 'travel' || kind === 'route') {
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
    const i = pl.findIndex((st) => !st.done);
    if (i >= 0) {
      const st = pl[i]!;
      how = st.how;
      if (hint && kind !== 'deliver' && i === pl.length - 1) how = `${hint} ${how}`;
      find = st.find;
      label = st.label;
      act = st.act;
      panel = st.panel ?? panel;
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
      if (n.item !== find.node || n.left <= 0) continue;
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
      if (c.hp <= 0 || c.world !== homeWorld(w) || !(c.def === find.enemy || c.kind === find.enemy)) continue;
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
  if ('landmark' in find) return EARTH_PLACE[find.landmark] ?? find.landmark;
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

