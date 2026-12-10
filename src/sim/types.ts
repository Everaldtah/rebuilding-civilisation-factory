// Simulation state types. Everything in WorldState is plain JSON (save = JSON.stringify(state)); derived caches live
// in World.rt and are rebuilt on load. Coordinates are grid cells: cell (cx, cz) covers [cx, cx+1) x [cz, cz+1);
// rot 0..3 = facing +Z, +X, -Z, -X (the source's convention; a top-down renderer draws +X right and +Z down).
import type { Counts } from '../data/types';

export type Rot = 0 | 1 | 2 | 3;

/** Building status, as the source's `Status` attribute (stats count machines by it). */
export type Status = 'idle' | 'working' | 'no_input' | 'blocked' | 'no_power' | 'no_worker' | 'limited';

export interface Limit {
  n: number;
  item?: string;
}

export interface BuildingState {
  uid: string;
  id: string;
  world: string;
  cx: number;
  cz: number;
  rot: Rot;
  lvl: number;
  recipe?: string;
  filter?: string;
  /** Stock Governor (Relay Logic) */
  limit?: Limit;
  /** machine inputs, chest contents, lab kits */
  inp: Counts;
  /** machine / extractor outputs */
  out: Counts;
  /** generator fuel */
  fuel: Counts;
  /** machine craft progress 0..1 */
  prog: number;
  /** belts / inserters: ticks the carried item has spent in this cell / swing */
  t: number;
  /** extractor / unloader / special accumulator */
  acc: number;
  /** generator: seconds of full output left in the burning fuel item */
  burn: number;
  /** round-robin cursor (outputs, splitter) */
  rr: number;
  status: Status;
  /** extra status detail the source keeps in the model attribute: tier_too_low | waiting_storm */
  note?: string;
  /** belt / splitter / underground / unloader / inserter: the item it carries */
  item?: string;
  /** render token of the carried item (stable while the item travels belt to belt) */
  tok?: number;
  /** belts: direction (rot 0..3) the item was moving when it entered this cell; -1 = put down onto the belt */
  from?: number;
  /** underground: the item came through the tunnel (an exit does not teleport it again) */
  tele?: boolean;
  /** labs: progress of the current unit 0..1, the tech it is for, and whether its kits were taken */
  unit?: number;
  unitFor?: string;
  loaded?: boolean;
  /** extractors without a fixed `out` (mining drill): the deposit under the footprint */
  deposit?: string;
  /** "villager" or a character id */
  worker?: string;
  /** power satisfaction 0..1 last applied */
  sat: number;
  /** drew power this tick (counted as load by the next power step, as in the source) */
  wants: boolean;
  /** inserters: tick of the last drop (renderers animate the return swing from it) */
  dropAt?: number;
  /** extra power draw this tick (a Roboport's busy charging pads, Roboports stepCharge) */
  extra?: number;
  /** Drone Hub: round-robin position in its served list (Logistics hub.lrr) */
  lrr?: number;
}

// ------------------------------------------------------------------------------------------------ logistics
/** A blueprint entry (Shared/Blueprint Entry): a building at an anchor offset in the blueprint. */
export interface BlueprintEntry {
  id: string;
  dx: number;
  dz: number;
  rot: number;
  recipe?: string;
  filter?: string;
  limit?: Limit;
}

/** A blueprint body: size in cells and its buildings (the Dawnhold library keeps these; the logbook keeps codes). */
export interface Blueprint {
  name?: string;
  w: number;
  d: number;
  list: BlueprintEntry[];
  /** the world it was captured on */
  world?: string;
  /** the book (chapter) it is filed in */
  book?: string;
}

/** A personal logbook page: the share code, its book and when it was saved (sim tick; the source keeps os.time()). */
export interface LogbookPage {
  c: string;
  b?: string;
  t: number;
}

/** A ghost: a building waiting to be built (by hand or by construction bots). */
export interface GhostState {
  gid: string;
  id: string;
  world: string;
  cx: number;
  cz: number;
  rot: number;
  recipe?: string;
  filter?: string;
  limit?: Limit;
  /** why the last bot build failed (the spot was blocked) */
  err?: string;
  /** sim seconds until bots try again after a blocked build (Logistics ghostFail) */
  failUntil?: number;
}

/** A robot (Roboports Bot): battery 0..1, the roboport that owns it, when it last worked (sim seconds). */
export interface BotState {
  /** stable id (render token) */
  id: number;
  kind: 'construction' | 'logistic';
  e: number;
  owner: string;
  idle: number;
  /** charging at a roboport it does not belong to, mid-job */
  visitor?: boolean;
}

/** One leg of a robot flight: a point in studs, x/z = ground (cells x Config.CELL), y = height. */
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/**
 * What a robot does when it reaches a leg (the source keeps closures; the port keeps data so a save resumes the flight):
 * build a ghost from the item it carries, build from the store, deconstruct a building or a node, drop a load in a
 * crate (or the store), fill a Request Crate.
 */
export type LegAct =
  | { a: 'ghost_crate'; gid: string; id: string; crate: string }
  | { a: 'ghost_store'; gid: string; id: string }
  | { a: 'decon'; uid: string; crate?: string }
  | { a: 'decon_node'; node: number; crate?: string }
  | { a: 'fill'; uid: string; item: string; n: number };

export interface Leg {
  pos: Vec3;
  work?: boolean;
  carry?: boolean;
  act?: LegAct;
}

/** What to release when a job's legs are over (Logistics claims): busy targets, claimed store items, request inbound. */
export interface JobDone {
  busy?: string;
  /** "world|item" */
  claim?: string;
  req?: { uid: string; n: number };
}

/** A robot flight (Roboports job): legs in order, then home to the nearest roboport of its network with room. */
export interface JobState {
  kind: 'construction' | 'logistic';
  world: string;
  net: string;
  bot: BotState;
  legs: Leg[];
  /** current leg (0-based) */
  li: number;
  pos: Vec3;
  item?: string;
  homeCarry?: boolean;
  done?: JobDone;
  phase: 'start' | 'leg' | 'tocharge' | 'charge' | 'home' | 'lost';
  /** sim seconds the current flight / work ends */
  t1: number;
  /** the current flight (render): from, to, start, flight seconds, hover seconds after it, carried item */
  fly?: { from: Vec3; to: Vec3; t0: number; secs: number; hover: number; item?: string };
  /** roboport uid it charges at / flies to */
  at?: string;
  home?: string;
  charged?: boolean;
}

/** A roboport's docks (Roboports Port, the parts that are not derived from the building). */
export interface PortState {
  dock: { construction: BotState[]; logistic: BotState[] };
  flying: { construction: number; logistic: number };
  inbound: { construction: number; logistic: number };
  /** bot ids queued for a charging pad, in order */
  queue: number[];
  /** bot ids on a charging pad this step (Roboports padSet) */
  pad: number[];
  /** pads busy last step */
  charging: number;
}

export interface LogisticsState {
  /** the Dawnhold library ("kingdom") */
  blueprints: Record<string, Blueprint>;
  ghosts: Record<string, GhostState>;
  nextGhost: number;
  /** buildings marked for deconstruction (uid) */
  decon: Record<string, true>;
  /** gather nodes marked for deconstruction (node id -> world) */
  deconNodes: Record<string, string>;
  /** Roboport dock targets: uid -> { construction?, logistic? } (undefined = every slot) */
  portTargets: Record<string, { construction?: number; logistic?: number }>;
  /** building uid -> the hub (uid, or "net:<root>" for a Roboport network) that serves it (Logistics servedBy) */
  served: Record<string, string>;
  /** hub key -> the buildings it serves, in scan order (Logistics hubServed) */
  hubServed: Record<string, string[]>;
  /** nextUid at the last ghost sweep (Logistics sweptUid; -1 = not yet) */
  swept: number;
  /** sim seconds of the last network scan */
  lastScan: number;
  /** item moves in the current minute, and the last full minute's count */
  moves: number;
  movesPerMin: number;
  movesT: number;
  /** robot runtime (Services/Roboports): docks per roboport, flights, launches per minute */
  ports: Record<string, PortState>;
  jobs: JobState[];
  nextBot: number;
  /** robot launches in the current minute, the last full minute's count and when the minute began */
  launches: number;
  launchesPerMin: number;
  launchT: number;
  /** busy targets ("g<gid>", "b<uid>", "n<node>") and items promised to robots ("world|item" -> n) */
  busy: Record<string, true>;
  claimed: Record<string, number>;
  /** Request Crate uid -> items on the way */
  reqInbound: Record<string, number>;
  /** Roboport network ids whose logistic robots served machines, with their kept fraction (hub.lcarry) */
  lcarry: Record<string, number>;
  /** round-robin positions of Roboport networks' stand-in hubs (netHubs[key].lrr) */
  netRr: Record<string, number>;
}

export interface NodeState {
  id: number;
  /** tree | rock | fiber | berries | grapes | clay | sand | shells | guano | sulfur | malachite | iron_sand | salt | wolframite | fish | cotton | oil */
  kind: string;
  item: string;
  cx: number;
  cz: number;
  left: number;
  max: number;
  /** the node's capacity before the difficulty multiplier */
  base: number;
  /** tick when an emptied node grows back */
  regrowAt?: number;
}

export interface MapState {
  width: number;
  height: number;
  /** distinct cell types: comma-joined tags, the first is the terrain ("ground" | "water") */
  tileTypes: string[];
  /** width * height indices into tileTypes, row-major (index = cz * width + cx) */
  tiles: number[];
}

export interface CraftEntry {
  recipe: string;
  /** crafts left */
  n: number;
  /** seconds spent on the current craft */
  t: number;
  /** seconds per craft (recipe time / (1 + mods.craft), fixed when queued, as in the source) */
  time: number;
}

export interface PlayerState {
  world: string;
  /** position in cells (continuous); only checked when settings.enforceReach is on */
  x: number;
  z: number;
  bag: Counts;
  craft: CraftEntry[];
  sols: number;
  /**
   * My logbook (the source keeps it in the player's profile so it follows them to every Dawnhold; the game layer
   * mirrors it to local storage and seeds new worlds with it).
   */
  logbook?: Record<string, LogbookPage>;
}

export interface CharState {
  xp: number;
  /** uid of the building the character works at */
  at?: string;
  recruited?: boolean;
  /** brought to the Dawnhold from the Shop with Sols (Requests.buy_char) */
  bought?: boolean;
  /** tick when the active ability is ready again (People.ability cooldown) */
  ready?: number;
}

/** A timed boost (a character's active ability): its modifiers apply until `until` (tick). */
export interface BoostState {
  char: string;
  name: string;
  until: number;
  mods: Record<string, number>;
}

export interface TrackState {
  ch?: string;
  prog: number[];
  done: boolean;
}

export interface StoryState {
  tracks: Record<string, TrackState>;
  done: Record<string, true>;
  flags: Record<string, true>;
  /** characters revived (statues) */
  revived: Record<string, true>;
  /** cutscenes played (Story playCine marks them; a load never replays them) */
  seen?: Record<string, true>;
}

export interface ResearchState {
  done: Record<string, true>;
  /** units finished per tech */
  progress: Record<string, number>;
  current?: string;
  queue: string[];
}

export interface EnvState {
  /** time of day in hours (Config.DAY_SECONDS per day) */
  clock: number;
  day: number;
  storm: boolean;
  /** tick the next storm starts / the current one ends */
  stormAt: number;
}

export type WorkerMode = 'optional' | 'required';

export interface SimSettings {
  /**
   * optional (default): nothing needs a worker; machines run unstaffed at base speed and an assigned worker adds the
   * source's bonus. required: the crank generator and the worker-run specials (expedition camp, clinic, watchtower)
   * stop without a worker, as in the source.
   */
  workers: WorkerMode;
  /** check the player's distance for place / gather / experiment (the source's 70-stud build reach etc.). Default off. */
  enforceReach: boolean;
  /** the storehouse is always in reach (the source: anywhere in the same region; wave 1 maps are one region). Default on. */
  storeAlwaysNear: boolean;
  /** run the story tracks (arcs follow chapters). Default on. */
  story: boolean;
  /**
   * objective kinds the sim cannot observe (reach, revive, deliver, defeat, travel, land, launch, wake, route,
   * botbuild, deconstruct, project): auto = they count as done when their chapter starts; manual = they wait for the
   * completeObjective command (an extension point for later waves).
   */
  externalObjectives: 'auto' | 'manual';
  /** thunderstorms (lightning rods only run during one). Default on. */
  storms: boolean;
}

export interface WorldState {
  version: 1;
  tick: number;
  /** mulberry32 state */
  rng: number;
  settings: SimSettings;
  difficulty: string;
  arc: number;
  map: MapState;
  nodes: NodeState[];
  nextNode: number;
  /** in placement order: the order buildings are stepped in */
  buildings: BuildingState[];
  nextUid: number;
  /** next render token */
  nextTok: number;
  /** storehouse contents per world */
  stores: Record<string, Counts>;
  player: PlayerState;
  research: ResearchState;
  /** discoveries: experiment ids and raw items found */
  disc: Record<string, true>;
  chars: Record<string, CharState>;
  /** anonymous revived workers */
  villagers: number;
  /** active timed boosts (character abilities) */
  boosts?: BoostState[];
  /** hand crafts left that finish instantly (Nadia's Perfect Stitch) */
  instantCrafts?: number;
  story: StoryState;
  env: EnvState;
  /** drones, blueprints, ghosts, deconstruction and robots (Services/Logistics + Roboports); created on first use */
  logistics?: LogisticsState;
}

export type Result<T = unknown> = { ok: true; value: T } | { ok: false; error: string };

/** Things that happened during a step or command (notifications, fx) for the UI. Drain with drainEvents(). */
export type SimEvent =
  | { type: 'notify'; text: string; kind: 'info' | 'good' | 'bad' | 'discovery' | 'recruit' | 'quest' }
  | { type: 'tech'; id: string }
  | { type: 'discover'; id: string }
  | { type: 'chapter'; id: string; track: string; started: boolean }
  | { type: 'recruit'; id: string; how?: 'story' | 'shop' }
  /** a cutscene plays (chapter intro / outro, discovery short): the UI shows its dialogue */
  | { type: 'cine'; id: string }
  /** a character reached a new level */
  | { type: 'level'; id: string; lvl: number }
  /** a character's active ability was used */
  | { type: 'ability'; id: string; name: string }
  | { type: 'craft_done'; recipe: string }
  | { type: 'build'; id: string; uid: string }
  | { type: 'remove'; id: string; uid: string }
  | { type: 'gather'; node: number; item: string; n: number }
  | { type: 'storm'; on: boolean }
  /**
   * a logistics drone (or a Roboport network's logistic robot, style "logistic") carried `item` from -> to (cell
   * coordinates, footprint centres): the game draws a drone flying the hop (Logistics droneFx, <= 12 a second a world)
   */
  | { type: 'drone'; world: string; from: [number, number]; to: [number, number]; item: string; style?: 'logistic' }
  /** ghosts were added or removed (render / UI refresh) */
  | { type: 'ghosts' }
  /** a construction robot built a ghost / took down a building or a node */
  | { type: 'botbuild'; id: string; uid: string }
  | { type: 'deconstruct'; id: string }
  /** an item was sold at a Market */
  | { type: 'sell'; item: string; n: number; sols: number }
  /** a Clinic healed the player standing near it (health itself is not simulated in this edition) */
  | { type: 'heal'; uid: string; n: number };
