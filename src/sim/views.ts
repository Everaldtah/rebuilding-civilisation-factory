// Read-only views for UIs and renderers. They return fresh plain objects (safe to keep, never mutate the world).
// Renderers interpolate between two consecutive ticks: belt items and held items carry a stable `tok`, so the same
// item can be matched in both snapshots; `x/z` are continuous cell coordinates (cell (cx, cz) spans [cx, cx+1)).
import { hubDrones, hubRange, isDroneHub, servedBy } from './drones';
import { crateInfo } from './ghosts';
import { isPort, portInfo } from './robots';
import type { Counts } from '../data/types';
import { canPlace, centerOf, getBuilding, upgradeCost } from './buildings';
import { nodeAtCell } from './crafting';
import { charLevel, footprint } from './db';
import { bagSlots, bagUsed, store } from './inventory';
import { mods } from './mods';
import { governedItem } from './production';
import { costMult, missingFor, researchRate, revealedTechs, techState, techUnits, type TechNodeState } from './research';
import { activeChapters, awayChars } from './story';
import type { BuildingState, NodeState, Result, Rot, Status } from './types';
import { at, BELTISH, def, dir, homeWorld, tagsAt, type StatsView, type World } from './world';

export interface BuildingView {
  uid: string;
  id: string;
  kind: string;
  cx: number;
  cz: number;
  rot: Rot;
  /** footprint after rotation */
  w: number;
  d: number;
  lvl: number;
  status: Status;
  note?: string;
  recipe?: string;
  filter?: string;
  worker?: string;
  /** 0..1: craft progress, lab unit, inserter swing, belt item travel */
  progress: number;
  powered: boolean;
  /** a turret's head: where it last aimed (cells) */
  aim?: [number, number];
  /** an EMP mine has fired and waits to re-arm */
  spent?: true;
}

function progressOf(w: World, b: BuildingState): number {
  const d = def(w, b);
  if (d.kind === 'lab') return b.unit ?? 0;
  if (d.kind === 'inserter') return Math.min(Math.max(b.t / (d.ticks ?? 3), 0), 1);
  if (BELTISH[d.kind]) return b.item === undefined ? 0 : Math.min(b.t / (d.kind === 'unloader' ? 1 : d.ticks ?? 2), 1);
  return b.prog;
}

/** The buildings on the area the player is in (the renderer draws one map at a time: areas.ts). */
export function buildingViews(w: World): BuildingView[] {
  const here = w.state.player.world;
  return w.state.buildings.filter((b) => b.world === here).map((b) => {
    const d = def(w, b);
    const [fw, fd] = footprint(d, b.rot);
    const v: BuildingView = {
      uid: b.uid, id: b.id, kind: d.kind, cx: b.cx, cz: b.cz, rot: b.rot, w: fw, d: fd, lvl: b.lvl, status: b.status,
      progress: progressOf(w, b), powered: (d.power ?? 0) <= 0 || b.sat > 0,
    };
    if (b.note) v.note = b.note;
    if (b.recipe) v.recipe = b.recipe;
    if (b.filter) v.filter = b.filter;
    if (b.worker) v.worker = b.worker;
    const ds = w.state.combat?.defs[b.uid];
    if (ds?.aim) v.aim = [ds.aim[0], ds.aim[1]];
    if (ds?.spent) v.spent = true;
    return v;
  });
}

/** The building panel (Factory.info): inventories, power, upgrade cost, limit, inserter arm. */
export function machineInfo(w: World, uid: string) {
  const b = getBuilding(w, uid);
  if (!b) return undefined;
  const d = def(w, b);
  // power: the building's own draw plus a Roboport's busy charging pads (Factory powerOf)
  const need = (d.power ?? 0) > 0 ? (d.power ?? 0) + (b.extra ?? 0) : 0;
  let arm: { from?: string; to?: string; holding?: string } | undefined;
  if (d.kind === 'inserter') {
    const [dx, dz] = dir(b.rot);
    const r = d.reach ?? 1;
    const src = at(w, b.world, b.cx - dx * r, b.cz - dz * r);
    const dst = at(w, b.world, b.cx + dx * r, b.cz + dz * r);
    arm = {};
    if (src) arm.from = src.id;
    if (dst) arm.to = dst.id;
    if (b.item) arm.holding = b.item;
  }
  return {
    id: b.id, uid, kind: d.kind, name: d.name, lvl: b.lvl, maxLvl: d.maxLevel, recipe: b.recipe, status: b.status,
    note: b.note, progress: progressOf(w, b),
    inv: { input: { ...b.inp }, output: { ...b.out }, fuel: { ...b.fuel } },
    power: { need, sat: need > 0 ? b.sat : 1 },
    worker: b.worker, upgrade: upgradeCost(w, b), filter: b.filter, item: b.item,
    storeItems: d.kind === 'chest' ? { ...b.inp } : undefined,
    limit: b.limit ? { n: b.limit.n, item: governedItem(w, b) } : undefined,
    deposit: b.deposit,
    arm,
    // logistics (Factory.info): the crate's network, the hub serving it, the Roboport's docks, the Drone Hub's reach
    crate: d.bot ? crateInfo(w, uid) : undefined,
    served: servedBy(w, uid),
    port: isPort(w, b) ? portInfo(w, uid) : undefined,
    hub: isDroneHub(d) ? { drones: hubDrones(w, b), range: hubRange(w, b), serving: w.state.logistics?.hubServed[uid]?.length ?? 0 } : undefined,
    decon: w.state.logistics?.decon[uid] === true,
  };
}

export interface BeltItemView {
  tok: number;
  item: string;
  /** the belt-like building carrying it */
  uid: string;
  /** continuous cell position at this tick */
  x: number;
  z: number;
  /** 0..1 along the cell (entry edge -> centre -> exit edge) */
  progress: number;
}

/** Position on a belt cell: entry edge -> centre -> exit edge (a curve when the item entered from the side). */
function beltPos(b: BuildingState, p: number): [number, number] {
  const cx = b.cx + 0.5;
  const cz = b.cz + 0.5;
  const [ex, ez] = dir(b.rot);
  const from = b.from ?? -1;
  const [fx, fz] = from >= 0 && !b.tele ? dir(from) : [0, 0];
  if (p < 0.5) {
    const k = p / 0.5;
    return [cx - fx * 0.5 * (1 - k), cz - fz * 0.5 * (1 - k)];
  }
  const k = (p - 0.5) / 0.5;
  return [cx + ex * 0.5 * k, cz + ez * 0.5 * k];
}

/** Every item on belts, splitters, undergrounds and unloaders, with its position. */
export function beltItems(w: World): BeltItemView[] {
  const out: BeltItemView[] = [];
  for (const b of w.state.buildings) {
    if (b.world !== w.state.player.world) continue;
    if (b.item === undefined || !BELTISH[def(w, b).kind]) continue;
    const p = progressOf(w, b);
    const [x, z] = beltPos(b, p);
    out.push({ tok: b.tok ?? 0, item: b.item, uid: b.uid, x, z, progress: p });
  }
  return out;
}

export interface ArmView {
  uid: string;
  cx: number;
  cz: number;
  rot: Rot;
  reach: number;
  status: Status;
  holding?: string;
  tok?: number;
  /** swing progress 0..1 while holding (pick-up side -> drop side) */
  progress: number;
  /** arm angle in radians: 0 = over the pick-up cell, PI = over the drop cell */
  angle: number;
  /** the hand (and held item) position, continuous cells: a half-circle swing over the inserter's right side */
  handX: number;
  handZ: number;
  /** ticks since the last drop (renderers animate the return swing over the next `ticks`) */
  sinceDrop?: number;
  ticks: number;
}

export function inserterArms(w: World): ArmView[] {
  const out: ArmView[] = [];
  for (const b of w.state.buildings) {
    if (b.world !== w.state.player.world) continue;
    const d = def(w, b);
    if (d.kind !== 'inserter') continue;
    const ticks = d.ticks ?? 3;
    const reach = d.reach ?? 1;
    const p = b.item !== undefined ? Math.min(Math.max(b.t / ticks, 0), 1) : 0;
    const angle = Math.PI * p;
    const [dx, dz] = dir(b.rot);
    const [rx, rz] = dir((b.rot + 1) % 4);
    const v: ArmView = {
      uid: b.uid, cx: b.cx, cz: b.cz, rot: b.rot, reach, status: b.status, progress: p, angle, ticks,
      handX: b.cx + 0.5 + reach * (-dx * Math.cos(angle) + rx * Math.sin(angle) * 0.5),
      handZ: b.cz + 0.5 + reach * (-dz * Math.cos(angle) + rz * Math.sin(angle) * 0.5),
    };
    if (b.item !== undefined) v.holding = b.item;
    if (b.tok !== undefined && b.item !== undefined) v.tok = b.tok;
    if (b.dropAt !== undefined) v.sinceDrop = w.state.tick - b.dropAt;
    out.push(v);
  }
  return out;
}

/** What a renderer needs each tick. */
export function renderSnapshot(w: World) {
  return { tick: w.state.tick, hz: w.db.hz, belts: beltItems(w), arms: inserterArms(w), buildings: buildingViews(w) };
}

export interface TechView {
  done: Record<string, true>;
  progress: Record<string, number>;
  current?: string;
  queue: string[];
  revealed: string[];
  states: Record<string, TechNodeState>;
  /** units each revealed tech needs at this difficulty */
  units: Record<string, number>;
  costMult: number;
  rate: number;
  labs: number;
}

export function techView(w: World): TechView {
  const rv = revealedTechs(w);
  const states: Record<string, TechNodeState> = {};
  const units: Record<string, number> = {};
  for (const id of rv) {
    states[id] = techState(w, id, rv);
    units[id] = techUnits(w, id);
  }
  const { rate, labs } = researchRate(w);
  const R = w.state.research;
  const v: TechView = {
    done: { ...R.done }, progress: { ...R.progress }, queue: [...R.queue], revealed: [...rv].sort(), states, units,
    costMult: costMult(w), rate, labs,
  };
  if (R.current) v.current = R.current;
  return v;
}

export function techMissing(w: World, id: string) {
  return missingFor(w, id);
}

/** A world's store (default: the player's: every Earth region shares the Earth store, the Moon has its own). */
export function storeView(w: World, world: string = w.state.player.world): Counts {
  return { ...store(w, world) };
}

export function bagView(w: World): { items: Counts; slots: number; used: number } {
  return { items: { ...w.state.player.bag }, slots: bagSlots(w), used: bagUsed(w) };
}

export function craftView(w: World) {
  return w.state.player.craft.map((e) => ({ ...e }));
}

export function statsView(w: World): StatsView {
  return JSON.parse(JSON.stringify(w.rt.stats.view)) as StatsView;
}

export function powerView(w: World) {
  return w.rt.nets.map((n) => ({
    gen: n.gen, use: n.use, sat: n.sat, generators: n.gens.map((g) => g.uid), consumers: n.users.map((u) => u.uid),
  }));
}

export function storyView(w: World) {
  const S = w.state.story;
  return {
    arc: w.state.arc,
    tracks: JSON.parse(JSON.stringify(S.tracks)) as typeof S.tracks,
    done: { ...S.done },
    flags: { ...S.flags },
    active: activeChapters(w).map(({ track, ch }) => ({
      track, id: ch.id, title: ch.title,
      objectives: ch.objectives.map((o, i) => ({ ...o, prog: S.tracks[track]?.prog[i] ?? 0 })),
    })),
  };
}

export function charsView(w: World) {
  const away = awayChars(w);
  return Object.keys(w.state.chars).sort().map((id) => {
    const st = w.state.chars[id]!;
    const lvl = charLevel(w.db, st.xp);
    const L = w.db.data.characters.LEVEL_XP;
    return {
      id, xp: st.xp, lvl, at: st.at, recruited: st.recruited === true, away: away.has(id),
      /** XP of this level and the next (undefined at the top level) */
      lvlXp: L[lvl - 1] ?? 0, nextXp: L[lvl] as number | undefined,
      /** seconds until the active ability is ready (0 = ready) */
      readyIn: Math.max(0, ((st.ready ?? 0) - w.state.tick) / w.db.hz),
      bought: st.bought === true,
    };
  });
}

export function modsView(w: World) {
  return { ...mods(w) };
}

export function nodesView(w: World): NodeState[] {
  return w.state.nodes.map((n) => ({ ...n }));
}

export interface CellView {
  cx: number;
  cz: number;
  tags: readonly string[];
  building?: string;
  node?: number;
}

export function cellInfo(w: World, cx: number, cz: number): CellView {
  const v: CellView = { cx, cz, tags: [...tagsAt(w, cx, cz)] };
  const b = at(w, homeWorld(w), cx, cz);
  if (b) v.building = b.uid;
  const n = nodeAtCell(w, cx, cz);
  if (n) v.node = n.id;
  return v;
}

/** For a build ghost: can this building go here (no cost check)? */
export function previewPlace(w: World, id: string, cx: number, cz: number, rot: number): Result<null> {
  return canPlace(w, w.state.player.world, id, cx, cz, rot, true);
}

export function buildingCenter(w: World, uid: string): [number, number] | undefined {
  const b = getBuilding(w, uid);
  return b ? centerOf(def(w, b), b.cx, b.cz, b.rot) : undefined;
}

/** Drains the notifications and fx collected since the last call. */
export function drainEvents(w: World) {
  const e = w.events;
  w.events = [];
  return e;
}
