// The World: plain-JSON state + static data lookups + derived runtime caches.
import { gameData as defaultData } from '../data/index';
import type { BuildingDef, Counts, GameData, Mods } from '../data/types';
import { buildDb, type GameDb } from './db';
import { encodeMap, generateMap, mapFromAscii, type GenerateOptions, type MapSpec } from './map';
import { seedRng } from './rng';
import type {
  Blueprint, BuildingState, NodeState, PortState, SimEvent, SimSettings, Status, Vec3, WorldState,
} from './types';

export interface PowerNet {
  gens: BuildingState[];
  users: BuildingState[];
  gen: number;
  use: number;
  sat: number;
}

export interface StatsRuntime {
  bucket: { prod: Counts; cons: Counts };
  buckets: { prod: Counts; cons: Counts }[];
  /** seconds into the current 5 s bucket */
  t: number;
  /** last published stats (every Config.STATS_EVERY seconds) */
  view: StatsView;
}

export interface StatsView {
  /** items per minute over the last minute */
  prod: Counts;
  cons: Counts;
  power: { gen: number; use: number; sat: number }[];
  machines: Record<string, number>;
}

export interface Runtime {
  byUid: Map<string, BuildingState>;
  /** home-world occupancy: cell index -> building */
  grid: Map<number, BuildingState>;
  /** tags per tile type */
  tileTags: string[][];
  /** cell index -> node */
  nodeAt: Map<number, NodeState>;
  topoDirty: boolean;
  topoV: number;
  beltOrder: BuildingState[];
  inserters: BuildingState[];
  outs: Map<string, { v: number; list: BuildingState[] }>;
  powerDirty: boolean;
  nets: PowerNet[];
  netOf: Map<string, PowerNet>;
  mods: Mods;
  modsDirty: boolean;
  stats: StatsRuntime;
  /** ticks at which research units finished (last 30 s), for the research rate */
  unitTicks: number[];
  /** land regions of the home map (guide.ts landRegion), built on first use: tiles never change */
  land?: Int32Array;
  /** Roboport networks (robots.ts), rebuilt on first use after a building change */
  robo?: RoboRuntime;
  roboDirty: boolean;
  /** ghost cell index (ghosts.ts): world -> cell key -> ghost id; rebuilt on first use */
  gcells?: Map<string, Map<string, string>>;
  /** decoded logbook codes (ghosts.ts) */
  decoded?: Map<string, Blueprint | false>;
  /** the player's clipboard: this session only, as the source keeps it in server memory */
  clip?: Blueprint;
  /** the player's last build actions, newest last (undo.ts), and the group being recorded */
  undo?: UndoEntry[];
  undoOpen?: { list: UndoEntry[]; label: string };
  /** drone fx sent this second, per world (Logistics fxBudget) */
  fxBudget?: Map<string, number>;
  /** every bot crate and the Roboport network whose construction area covers it (ghosts.ts refreshCrates) */
  crates?: { list: BuildingState[]; covered: Map<string, string> };
}

/** A roboport as the network code sees it (Roboports Port: derived parts + the saved docks in `st`). */
export interface PortRt {
  uid: string;
  b: BuildingState;
  world: string;
  /** footprint centre, cells */
  cx: number;
  cz: number;
  /** studs (ground) and the pad top */
  pos: Vec3;
  top: Vec3;
  net: string;
  st: PortState;
}

export interface RoboRuntime {
  /** the droneRange modifier the logistic squares were built with */
  dr: number;
  ports: Map<string, PortRt>;
  nets: Map<string, { id: string; world: string; ports: PortRt[] }>;
  byWorld: Map<string, PortRt[]>;
}

/** One undoable build action (undo.ts). */
export type UndoEntry =
  | { k: 'place'; uid: string; id: string; cx: number; cz: number; rot: number }
  | { k: 'remove'; id: string; cx: number; cz: number; rot: number; recipe?: string; filter?: string; limit?: { n: number; item?: string } }
  | { k: 'rotate'; uid: string; turns: number }
  | { k: 'ghosts'; gids: string[] }
  | { k: 'decon'; uids: string[]; nodes: number[] }
  | { k: 'group'; list: UndoEntry[]; label: string };

export interface World {
  state: WorldState;
  db: GameDb;
  rt: Runtime;
  /** notifications and fx since the last drainEvents() */
  events: SimEvent[];
}

export const DEFAULT_SETTINGS: SimSettings = {
  workers: 'optional',
  enforceReach: false,
  storeAlwaysNear: true,
  story: true,
  externalObjectives: 'auto',
  storms: true,
  combat: true,
};

/** rot 0..3 -> [dx, dz] (Factory DIRS: +Z, +X, -Z, -X) */
export const DIRS: readonly (readonly [number, number])[] = [[0, 1], [1, 0], [0, -1], [-1, 0]];
export const dir = (rot: number): readonly [number, number] => DIRS[((rot % 4) + 4) % 4]!;

/** belt-like kinds (Factory BELTISH): they hold one item in `item` and are stepped in belt order */
export const BELTISH: Readonly<Record<string, boolean>> = { belt: true, splitter: true, underground: true, unloader: true };

export function def(w: World, b: BuildingState): BuildingDef {
  const d = w.db.buildings.get(b.id);
  if (!d) throw new Error(`unknown building ${b.id}`);
  return d;
}

export function cellIndex(w: World, cx: number, cz: number): number {
  return cz * w.state.map.width + cx;
}

export function inBounds(w: World, cx: number, cz: number): boolean {
  return cx >= 0 && cz >= 0 && cx < w.state.map.width && cz < w.state.map.height;
}

/** Tags of a cell (terrain first); out of bounds = []. */
export function tagsAt(w: World, cx: number, cz: number): readonly string[] {
  if (!inBounds(w, cx, cz)) return [];
  const t = w.state.map.tiles[cellIndex(w, cx, cz)] ?? 0;
  return w.rt.tileTags[t] ?? [];
}

export function isWater(w: World, cx: number, cz: number): boolean {
  return tagsAt(w, cx, cz)[0] === 'water';
}

/** Factory `at`: the building covering a cell of the home world. */
export function at(w: World, world: string, cx: number, cz: number): BuildingState | undefined {
  if (world !== homeWorld(w) || !inBounds(w, cx, cz)) return undefined;
  return w.rt.grid.get(cellIndex(w, cx, cz));
}

export function homeWorld(w: World): string {
  return w.db.data.config.WORLD;
}

export function emit(w: World, e: SimEvent): void {
  w.events.push(e);
}

export function notify(w: World, text: string, kind: Extract<SimEvent, { type: 'notify' }>['kind'] = 'info'): void {
  w.events.push({ type: 'notify', text, kind });
}

export function setStatus(b: BuildingState, st: Status, note?: string): void {
  b.status = st;
  if (note) b.note = note;
  else delete b.note;
}

export function newRuntime(state: WorldState): Runtime {
  const tileTags = state.map.tileTypes.map((s) => s.split(','));
  const nodeAt = new Map<number, NodeState>();
  for (const n of state.nodes) nodeAt.set(n.cz * state.map.width + n.cx, n);
  return {
    byUid: new Map(),
    grid: new Map(),
    tileTags,
    nodeAt,
    topoDirty: true,
    topoV: 0,
    beltOrder: [],
    inserters: [],
    outs: new Map(),
    powerDirty: true,
    nets: [],
    netOf: new Map(),
    mods: {},
    modsDirty: true,
    stats: {
      bucket: { prod: {}, cons: {} },
      buckets: [],
      t: 0,
      view: { prod: {}, cons: {}, power: [], machines: {} },
    },
    unitTicks: [],
    roboDirty: true,
  };
}

export interface CreateWorldOptions {
  /** defaults to the exported game data */
  data?: GameData;
  /** a map spec, or ASCII rows (map.ts DEFAULT_LEGEND); default: generateMap(generate) */
  map?: MapSpec | string[];
  generate?: GenerateOptions;
  /** rng seed (gathering luck, expedition finds, storms) */
  seed?: number;
  difficulty?: string;
  settings?: Partial<SimSettings>;
  /** storehouse anchor; false = none. Default: the map's anchor, else the centre. */
  storehouse?: [number, number] | false;
  /** starting backpack / storehouse contents (sandbox, tests) */
  bag?: Counts;
  store?: Counts;
  /** arc to start at when the story is off (default 1) */
  arc?: number;
}

/** The state a new world starts with (no runtime). Use createWorld. */
export function initialState(db: GameDb, spec: MapSpec, opts: CreateWorldOptions): WorldState {
  const difficulty = opts.difficulty ?? db.data.difficulty.DEFAULT;
  const diff = db.difficulty[difficulty];
  if (!diff) throw new Error(`unknown difficulty ${difficulty}`);
  const nodes: NodeState[] = spec.nodes.map((n, i) => {
    const base = db.nodeAmount[n.kind] ?? 1;
    const max = n.kind === 'water' ? base : Math.max(1, Math.floor(base * diff.nodeMult + 0.5));
    const item = db.nodeItem[n.kind];
    if (!item) throw new Error(`unknown node kind ${n.kind}`);
    return { id: i + 1, kind: n.kind, item, cx: n.cx, cz: n.cz, left: max, max, base };
  });
  const settings: SimSettings = { ...DEFAULT_SETTINGS, ...opts.settings };
  const home = db.data.config.WORLD;
  return {
    version: 1,
    tick: 0,
    rng: seedRng(opts.seed ?? 1),
    settings,
    difficulty,
    arc: opts.arc ?? 1,
    map: encodeMap(spec),
    nodes,
    nextNode: nodes.length + 1,
    buildings: [],
    nextUid: 1,
    nextTok: 1,
    stores: { [home]: { ...(opts.store ?? {}) } },
    player: {
      world: home,
      x: (spec.storehouse?.[0] ?? spec.width / 2) + 1.5,
      z: (spec.storehouse?.[1] ?? spec.height / 2) + 4.5,
      bag: { ...(opts.bag ?? {}) },
      craft: [],
      sols: 0,
    },
    research: { done: {}, progress: {}, queue: [] },
    disc: {},
    chars: {},
    villagers: 0,
    story: { tracks: {}, done: {}, flags: {}, revived: {} },
    env: { clock: 8, day: 1, storm: false, stormAt: 0 },
  };
}

export function resolveMap(opts: CreateWorldOptions): MapSpec {
  if (Array.isArray(opts.map)) return mapFromAscii(opts.map);
  if (opts.map) return opts.map;
  return generateMap({ ...opts.generate, seed: opts.generate?.seed ?? opts.seed ?? 1 });
}

export { defaultData };
