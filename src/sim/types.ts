// Simulation state types. Everything in WorldState is plain JSON (save = JSON.stringify(state)); derived caches live
// in World.rt and are rebuilt on load. Coordinates are grid cells: cell (cx, cz) covers [cx, cx+1) x [cz, cz+1);
// rot 0..3 = facing +Z, +X, -Z, -X (the source's convention; a top-down renderer draws +X right and +Z down).
import type { Counts } from '../data/types';
import type { StorePerks } from './perks';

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
  /** the area (map) it stands on: the home world, an Earth region or the Moon (areas.ts) */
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
  /** project sites (projects.ts) */
  project?: ProjectState;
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
  /** recruited characters the story turned back to stone (chapter `restone`): away until revived again */
  restone?: Record<string, true>;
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

// ------------------------------------------------------------------------------------------------ combat
/** A telegraphed attack about to land (Survival bossAct / a stone pulse charging): the UI draws its ring. */
export interface TelegraphState {
  /** the creature that makes it */
  from: number;
  /** attack id (boss attacks) or "stone_pulse" */
  id: string;
  /** slam | charge | beam | projectile | hazard | summon | pull | stone_pulse */
  kind: string;
  /** where it lands (cells) and its radius (cells) */
  x: number;
  z: number;
  r: number;
  /** tick it was announced and tick it lands */
  t0: number;
  at: number;
  text?: string;
}

/** A creature (Survival `creatures`): wildlife, raiders, expansion units (minions) and bosses. Cell coordinates. */
export interface CreatureState {
  id: number;
  /** deer | boar | lion | raider | drone | a minion id (Defs/Space/Bosses) | boss */
  kind: string;
  /** the boss id (kind "boss") or the minion's def id */
  def?: string;
  boss?: boolean;
  minion?: boolean;
  world: string;
  x: number;
  z: number;
  /** radians clockwise from north (screen up), like the player */
  facing: number;
  hp: number;
  max: number;
  hostile: boolean;
  /** where it spawned (wanders round it, goes back to it) */
  home: [number, number];
  /** tick of its next attack / wander decision (Survival data.next) */
  next: number;
  /** melee / shot damage (raiders 8, wildlife 12, minions def.damage) */
  damage?: number;
  /** what the player who struck last takes (null: none, e.g. a lion slipping away at dawn) */
  drops?: Counts | null;
  stunUntil?: number;
  fleeUntil?: number;
  /** the player struck it last (Survival data.lastHit) */
  hitByPlayer?: boolean;
  /** tick of the last hit (render flash) */
  hitAt?: number;
  /** tick its last attack landed (render: the sheet's attack anim) */
  atkAt?: number;
  /** moved this tick (render walk cycle) */
  moving?: boolean;
  /** where it is walking (wander goal, flee point) */
  goal?: [number, number];
  // bosses
  phase?: number;
  shield?: { breakWith?: string; text?: string } | null;
  /** attack id -> tick it can be used again */
  cds?: Record<string, number>;
  /** port: waiting at its arena until the player comes near (combatdefs ARENA_WAKE) */
  waiting?: boolean;
  // minions
  loot?: Counts;
  summoned?: boolean;
  nextCall?: number;
  nextSteal?: number;
  warned?: boolean;
  /** spawned for an open "defeat raider" objective */
  raid?: boolean;
}

/** A statue: a person stilled by the Grey Morning (WorldGen statues, Story wakeStatues, World.restone). */
export interface StatueState {
  /** the character id for a story statue, else "s<n>" (anonymous) or "w<chapter>_<n>" (a wake statue) */
  id: string;
  char?: string;
  x: number;
  z: number;
  facing: number;
  /** revived (it stays in the list so a load never brings it back) */
  revived?: boolean;
}

/** A defence's runtime (Defenses `st`): next shot, discharges, an EMP mine's re-arm, a shield dome's pool. */
export interface DefenseState {
  /** tick of the next shot */
  next: number;
  shots: number;
  spent?: boolean;
  rearmAt?: number;
  pool?: number;
  max?: number;
  on?: boolean;
  /** ready | no_power | no_ammo | spent | no_battery | no_worker */
  attr: string;
  /** where its head points (cells) and the tick it last fired (render) */
  aim?: [number, number];
  firedAt?: number;
}

/** A Mech Bay hangar entry (Vehicles K.data.hangar[bayUid]): hp 0..1; out = the vid while deployed. */
export interface HangarEntry {
  id: string;
  hp: number;
  world: string;
  damaged?: boolean;
  salvaged?: boolean;
  out?: string;
}

/** A machine out in the world (Vehicles `active`): cell coordinates; the pilot drives it in the game layer. */
export interface VehicleState {
  vid: string;
  id: string;
  bay: string;
  world: string;
  x: number;
  z: number;
  facing: number;
  hp: number;
  maxHp: number;
  ammo: number;
  /** ticks */
  warmUntil: number;
  stoneUntil: number;
  wreckUntil?: number;
  wreck?: boolean;
  /** weapon / ability id -> tick it is ready */
  cds: Record<string, number>;
  /** the player is in the pilot seat */
  piloted?: boolean;
  /** where the last shot went (render) */
  aim?: [number, number];
  /** worn like a suit (the Pathfinder Exo): no apron, it goes back to its bay when taken off */
  exo?: boolean;
  /** a projected shield dome (Titan Ward): ticks, absorb pool, radius in studs, share of a hit that gets through */
  dome?: { until: number; absorb: number; radius: number; mult: number };
  /** field repair: until (tick), hp per second */
  healUntil?: number;
  healRate?: number;
  boostUntil?: number;
  boostMult?: number;
  scanUntil?: number;
  scanMult?: number;
}

/**
 * Survival, Defenses, statues and machines (Services/Survival, Defenses, World statues, Vehicles), created on first
 * use. Times are ticks. Its own random stream keeps the factory's draws (storms, expeditions) where they were.
 */
export interface CombatState {
  rng: number;
  /** the player's vitals (Kingdom profile hp / hunger, 0..100 hunger) */
  hp: number;
  hunger: number;
  /** the outfit worn (Survival.wear; it stays in the backpack) */
  wear?: string;
  /** blacked out: back at the clearing at this tick */
  deadUntil?: number;
  /** petrified (a stone pulse) until this tick */
  stoneUntil?: number;
  /** People actives: Spear Wall halves hits; Silver Tongue / Infiltrate makes hostiles ignore the player */
  guardUntil?: number;
  calmUntil?: number;
  /** tick of the player's last swing */
  lastAttack: number;
  creatures: CreatureState[];
  nextId: number;
  tele: TelegraphState[];
  /** decoy beacons (cells): robots chase these instead of the player; world = the area (absent: the home area) */
  decoys: { x: number; z: number; until: number; world?: string }[];
  /** places on this edition's map for things the source puts at landmarks: boss arenas, the raid camp (cells) */
  sites: Record<string, [number, number]>;
  statues: StatueState[];
  nextStatue: number;
  /** defences by building uid */
  defs: Record<string, DefenseState>;
  /** Mech Bay hangars by bay uid, machines in the field */
  hangar: Record<string, HangarEntry[]>;
  vehicles: VehicleState[];
  nextVid: number;
  /** creatures killed, by kind (stats) */
  killed: Record<string, number>;
  /** chapters whose wake statues are out (Story wakeStatues) */
  woke?: Record<string, true>;
  /** characters re-stoned while the player was off the home area: their statues go up when the player is home */
  restoneLater?: string[];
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
  /**
   * survival and combat (combat.ts, creatures.ts, ...): health and hunger, wildlife, raids, bosses, defences, statues
   * and machines. Default on; with it on, the story's defeat / revive / wake objectives on the home world are played
   * (not completed by themselves). Off = the wave-1 factory game without them.
   */
  combat: boolean;
}

export interface WorldState {
  version: 1 | 2 | 3 | 4 | 5;
  tick: number;
  /** mulberry32 state */
  rng: number;
  settings: SimSettings;
  difficulty: string;
  arc: number;
  /** the map of the area the player is in (player.world); the other visited areas wait in `areas` */
  map: MapState;
  nodes: NodeState[];
  nextNode: number;
  /** visited areas the player is not in (areas.ts): Earth regions and the Moon, generated on the first visit */
  areas?: Record<string, { map: MapState; nodes: NodeState[] }>;
  /** travel: charted sea routes, the ship at sea, a space voyage (travel.ts, sea.ts, voyage.ts) */
  travel?: TravelState;
  sea?: SeaState;
  voyage?: VoyageState;
  /** space part 2: rockets on pads, the Warpship, hazards, the suit, cargo, the Dyson swarm (created on first use) */
  space?: SpaceState;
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
  /** survival, creatures, defences, statues and machines; created on first use */
  combat?: CombatState;
  /** Versus (versus.ts): opt-in, upgrades, cosmetics, the ledger ring and outbox, a raid in progress; created on first use */
  versus?: VersusState;
  /** store perks set from the account's purchases (perks.ts, the `perks` command); off in Versus; absent = none */
  perks?: StorePerks;
}

/** How a projectile / beam / arc looks (the renderer draws it from `shot` events). */
export type ShotStyle = 'tower' | 'gun' | 'slug' | 'zap' | 'emp_zap' | 'beam' | 'bolt' | 'throw';
/** A ring / burst on the ground (the renderer draws it from `blast` events). */
export type BlastStyle = 'explode' | 'pulse' | 'emp' | 'sonic' | 'stomp' | 'slam' | 'revive' | 'stone' | 'heal' | 'decoy';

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
  /** sailing (sea.ts): the Lodestar launched / made landfall / put back */
  | { type: 'sea'; what: 'launch' | 'landfall' | 'back'; area: string }
  /** the player arrived in another area or world (travel.ts, sea.ts, voyage.ts) */
  | { type: 'travel'; to: string; by: 'sail' | 'air' | 'launch' | 'rocket' | 'balloon' }
  /** rocket flights (voyage.ts) */
  | { type: 'hazard'; id: string; dps: number }
  | { type: 'voyage'; what: 'countdown' | 'launch' | 'gate' | 'hit' | 'land' | 'turned' | 'built'; to: string; n?: number }
  /** a project site finished (projects.ts) */
  | { type: 'project'; id: string; uid: string }
  | { type: 'deconstruct'; id: string }
  /** an item was sold at a Market */
  | { type: 'sell'; item: string; n: number; sols: number }
  /** a Clinic healed the player standing near it (n = the heal it gives; health is in state.combat) */
  | { type: 'heal'; uid: string; n: number }
  // ---- combat (combat.ts, creatures.ts, defenses.ts, statues.ts, mechs.ts)
  /** the player took n damage (after armour, guard, domes, a machine) */
  | { type: 'hurt'; n: number; dtype: string }
  /** the player blacked out / woke up back at the clearing */
  | { type: 'died' }
  | { type: 'respawn'; x: number; z: number }
  /** a creature took a hit (by: who struck it) */
  | { type: 'hit'; id: number; n: number; x: number; z: number; by: 'player' | 'tower' | 'turret' | 'mech' | 'ally' }
  /** a creature died (or slipped away: fled = true) */
  | { type: 'kill'; id: number; kind: string; x: number; z: number; fled?: boolean }
  /** a shot / beam / arc / thrown bomb from -> to (cells; h = muzzle height in cells) */
  | { type: 'shot'; from: [number, number]; to: [number, number]; style: ShotStyle; h?: number }
  /** a burst on the ground (cells) */
  | { type: 'blast'; x: number; z: number; r: number; style: BlastStyle }
  /** a telegraphed attack was announced (its ring is in combat.tele until it lands) */
  | { type: 'telegraph'; from: number; kind: string; x: number; z: number; r: number; secs: number; text?: string }
  /** a boss appeared / was defeated */
  | { type: 'boss'; id: string; name: string; on: boolean }
  /** raiders are coming (n this wave) */
  | { type: 'raid'; n: number; x: number; z: number }
  /** the player was turned to stone / freed */
  | { type: 'stone'; on: boolean }
  /** a statue (or a stilled machine) was revived with Dawnwater */
  | { type: 'revive'; who: string; x: number; z: number }
  /** a machine was deployed, boarded, left, wrecked, recalled or stone-disabled */
  | { type: 'mech'; vid: string; what: 'deploy' | 'enter' | 'exit' | 'wreck' | 'recall' | 'stone' | 'repair' };

// ------------------------------------------------------------------------------------------------ travel
export interface TravelState {
  /** regions reached by sea with the Lodestar at least once (Sea: space.sailed): fast sail opens */
  sailed: Record<string, boolean>;
  /** worlds landed on at least once (Voyage: flown) */
  flown: Record<string, boolean>;
  /** the Lodestar is laid up at this area's harbour (the area it last made landfall at); unset = the home harbour */
  shipAt?: string;
  /** travel in progress (fast travel / a flight): arrives at `t` seconds of sim time left */
  going?: { to: string; by: 'sail' | 'air' | 'balloon' | 'launch' | 'home'; left: number; secs: number };
  /** relay wrecks salvaged on the Moon (index into WRECK_LOOT) */
  wrecks?: number;
}

/** The Lodestar at sea (Services/Sea + Client/Sailing): world studs, heading radians (0 = north, -Z; +pi/2 = east). */
export interface SeaState {
  from: string;
  x: number;
  z: number;
  heading: number;
  speed: number;
  /** telegraph order, 0-based into ShipSpec.orders */
  order: number;
  /** -1 port, 0 amidships, 1 starboard */
  rudder: number;
  /** seconds at sea */
  t: number;
  /** left the launch harbour's square: landfall there counts again */
  away: boolean;
  /** the harbour the course is set for (a region id) */
  dest?: string;
  /** the plotted course to `dest` (route waypoints, world studs) and the leg being sailed (index into it) */
  course?: { x: number; z: number; name?: string; port?: string }[];
  leg?: number;
}

/** A rocket flight (Services/Voyage): lane coordinates, studs; x right, y up, d along the lane. */
export interface VoyageState {
  from: string;
  to: string;
  tier: number;
  /** the ship's position and heading (yaw right, pitch up; radians) in lane coordinates */
  x: number;
  y: number;
  d: number;
  yaw: number;
  pitch: number;
  /** steering input -1..1 */
  steerX: number;
  steerY: number;
  hull: number;
  hullMax: number;
  /** next gate (0-based) */
  gate: number;
  /** rocks already hit (indices into the lane's rocks) */
  hit: number[];
  t: number;
  phase: 'countdown' | 'flight' | 'arrived' | 'turned';
  /** seconds left in countdown / arrival fade */
  wait: number;
  /** the Warpship's flight home (Voyages.WARP) */
  warp?: true;
}

/**
 * Space part 2 (Services/Voyage rockets + warp, Survival hazards, Suit, SpaceOps, Dyson, Observatory, Fleet): one
 * record, created on first use (space.ts `sp(w)`). Modules own their sub-records.
 */
export interface SpaceState {
  /** a leg's rocket standing on this world's Launch Pad, built from the world's store (Voyage.build) */
  rockets: Record<string, { tier: number; to: string; pad: string }>;
  /** the Warpship at Pluto's Warp Cradle: parts installed per kind, finished, flown home */
  warp: { parts: Record<string, number>; done: boolean; flown: boolean };
  /** hazard toasts: hazard id -> sim second of the last one (Survival hazardNote, at most one per 30 s) */
  note: Record<string, number>;
  /** the Starward Suit (suit.ts) */
  suit?: SuitState;
  /** cargo rockets, routes and dispatch (spaceops.ts) */
  ops?: SpaceOpsState;
  /** the Dyson swarm (dyson.ts) */
  dyson?: DysonState;
  /** Observatory visits (observatory.ts) */
  obs?: ObservatoryState;
  /** the raid fleet: Hangar, squads, the Colossus (fleet.ts) */
  fleet?: FleetState;
  /** transit tubes (tubes.ts) */
  tubes?: TubesState;
}

/** A module fitted on the suit's grid: cell (x, y) from the top-left, 0-based; r = 1 turns it a quarter (w and h swap). */
export interface SuitEntry {
  m: string;
  x: number;
  y: number;
  r: 0 | 1;
}

/** The Starward Suit's flight states (Services/Suit SuitFly): thrusting, gliding, 3-axis open-space flight, falling. */
export type SuitFly = 'thrust' | 'glide' | 'void' | 'fall';

/**
 * The Starward Suit (suit.ts; Services/Suit prof.suit + its live record). Saved fields first (the source's profile),
 * then the source's transient per-player state, kept in the save so a load continues tick for tick. Times are sim
 * seconds (tick / SIM_HZ); positions are cells; heights are studs above the ground / deck line.
 */
export interface SuitState {
  v: 1;
  /** the frame worn (a chassis id); unset = no suit */
  chassis?: string;
  grid: SuitEntry[];
  /** kJ in the shared buffer */
  energy: number;
  /** deflector points */
  shield: number;
  /** modules switched off (by module id) */
  off: Record<string, true>;
  /** Void Life Support air, seconds */
  o2: number;
  /** the first air tank came full */
  o2Init?: true;
  /** sim second when the Lifeline Burner is charged again */
  lifeAt: number;
  /** bumps on every grid / frame / switch change (derived stats cache) */
  rev: number;
  /** the suit's own random stream (drone shot timing) */
  rng: number;
  // ---- live (Services/Suit `live[p]`)
  fly?: SuitFly;
  flyT: number;
  /** the thrust control is held (the client's held jump): void flight only ends over solid ground once let go */
  held?: boolean;
  /** height above the ground / deck line (studs) and vertical speed (studs/s) while flying */
  alt: number;
  vy: number;
  lockUntil: number;
  dashUntil: number;
  /** action cooldown ends (dash, pulse, ping, recall) */
  cd: Record<string, number>;
  /** next shot per automatic weapon (d1.., l1.., coil, lance, rack, screen) */
  next: Record<string, number>;
  lastHit: number;
  engaged: boolean;
  powered: boolean;
  filtersOn: boolean;
  filterOffAt?: number;
  gen: number;
  draw: number;
  /** a Recall Beacon channel: started at t0 standing at (x, z) */
  recall?: { t0: number; x: number; z: number };
  /** a manual Lifeline burn channel started at this second */
  lifeChannel?: number;
  spawnGrace: number;
  lastTopUp: number;
  refillAt: number;
  refill: boolean;
  shade: boolean;
  /** air is the suit's own (Void Life Support is the only seal right now) */
  relied: boolean;
  warned: Record<string, true>;
  o2Warned: Record<string, true>;
  /** studs/s over the last tick (servos, the Heliostat Wing's tracking, the Vector Drive's hold) */
  speed: number;
  /** the way the player last moved (cells, unit length): a dash with no direction goes this way */
  face?: [number, number];
  px?: number;
  pz?: number;
  /** the area the suit last stepped on (a change resets flight and the refill check) */
  world?: string;
  /** the player was blacked out last tick (a respawn tops the suit up) */
  wasDead?: true;
  /** Bot Cradle jobs in flight: target key, what, done at `at`, the bot home at `back` */
  bots: { key: string; kind: 'ghost' | 'decon' | 'node'; ref: string; at: number; back: number; done?: true }[];
  botScan: number;
  failUntil: Record<string, number>;
  ammoNote: number;
  /** the last sounder ping's marks (cells), shown until `until` */
  marks?: { until: number; list: { x: number; z: number; label: string }[] };
}
/**
 * Interplanetary logistics (spaceops.ts, Services/SpaceOps; the source's Kingdom.data.space routes / flights /
 * requests). Times are sim seconds (tick / SIM_HZ).
 */
export interface SpaceOpsState {
  /** one-off cargo rockets (launch) and Orbital Dispatch ships in flight */
  flights: CargoFlight[];
  routes: CargoRoute[];
  /** the source's D.nextFlight (the first flight is "f2") and D.nextRoute ("r1") */
  nextFlight: number;
  nextRoute: number;
  /** interplanetary requests: world -> item -> minimum stock (the Orbital Dispatch's list; the Dyson logistics swarm reads it too) */
  requests: Record<string, Record<string, number>>;
  /** sim second of the last dispatch round (the source's lastDispatch; unset: the first round runs at once) */
  lastDispatch?: number;
  /** world -> sim second of the last "Interceptors are raiding cargo" note (at most one per 20 s) */
  raidNote: Record<string, number>;
}

export interface CargoFlight {
  id: string;
  kind: 'rocket' | 'dispatch';
  from: string;
  to: string;
  depart: number;
  arrive: number;
  cargo: Record<string, number>;
  label: string;
}

/** A cargo route (SpaceOps.routeCreate): ship i departs at t0 + i x 2T/S + k x 2T, loads then, delivers T later. */
export interface CargoRoute {
  id: string;
  from: string;
  to: string;
  item: string;
  perTrip: number;
  ships: number;
  ship: 'cargo_ship' | 'bulk_freighter';
  /** one-way travel time T (Planets.travel), seconds */
  travel: number;
  t0: number;
  /** the sim second the timetable was last stepped */
  last: number;
  inflight: { dep: number; arrive: number; n: number; ship: number }[];
  delivered?: number;
}

/** The Dyson swarm (dyson.ts, Services/Dyson; the source's Kingdom.data.space.swarm + swarmMoved / swarmBuilt). */
export interface DysonState {
  /** percent per category, steps of 5 summing to 100 (default 60 / 20 / 20) */
  alloc: { energy: number; defense: number; logistics: number };
  /** items the logistics swarm has beamed (space.swarmMoved) */
  moved: number;
  /** collectors the Swarm Builder Bots set in the swarm (space.swarmBuilt) */
  built: number;
  /** seconds since the last builder round / logistics round */
  buildAcc: number;
  logAcc: number;
  /** sim second the defence sails may strike next (the source's raid clock c.swarmNext) */
  strikeAt?: number;
  /** the swarm's own random stream (which hostiles a strike picks) */
  rng: number;
}

/** The Stellar Observatory (observatory.ts, Services/Observatory with the source's Studio rivals). */
export interface ObservatoryState {
  /** seeds the rival systems (fixed for the save, so they stay the same systems) */
  seed: number;
  /** the owner hid this system from the Observatory (space.obsPrivate) */
  private?: boolean;
}
/**
 * The raid fleet (Services/Fleet `K.data.fleet`, fleet.ts). Squads and spare mechs are items in Earth's store, docked
 * mechs are Mech Bay hangar entries; taking a fleet out moves them into `out` until the raid reports.
 */
export interface FleetState {
  /** the Hangar's saved loadout { unitId: n }: clamped to the tier and caps when saved, to stock at launch */
  loadout: Record<string, number>;
  /** destroyed units waiting for a repair in the Hangar, by unit id */
  damaged: Record<string, number>;
  /** fleets out on a raid: raid id -> the units taken and when (sim seconds) */
  out: Record<string, FleetOut>;
  /** the Hangar has been opened once (profile.fleetSeen) */
  seen?: boolean;
}

/** One fleet in flight (Services/Fleet f.out[raidId]). */
export interface FleetOut {
  units: FleetUnitRef[];
  /** sim seconds when it left */
  t: number;
  tier: number;
}

/** A unit taken out of the Dawnhold (FleetLogic.take): from Earth's store or a Mech Bay's hangar; hp 0.05..1. */
export interface FleetUnitRef {
  id: string;
  src: 'store' | 'hangar';
  bay?: string;
  world?: string;
  hp: number;
}

/** A project site's progress (projects.ts: the Lunar Slipway), kept on its building. */
export interface ProjectState {
  design?: string;
  got: Record<string, number>;
  phase: 'idle' | 'gathering' | 'assembling';
  /** seconds of the current assembly / fraction of the bots' next trip */
  t: number;
  repeat: boolean;
  built: number;
  /** a Transit Tube Terminal's link (tubes.ts: the key of state.space.tubes.links) */
  link?: string;
}

/** Transit tubes (Services/Projects tube network): links between worlds' terminals, routes and pods in flight. */
export interface TubesState {
  /** "a|b" (sorted) -> segments needed / delivered, finished */
  links: Record<string, { a: string; b: string; need: number; have: number; built: boolean }>;
  routes: { id: string; from: string; to: string; item: string; rate: number; moved: number }[];
  /** times in sim seconds; `deliver`: the last hop hands the items to that world's store */
  pods: { from: string; to: string; depart: number; arrive: number; item: string; n: number; deliver?: string }[];
  nextRoute: number;
  /** seconds since the last pod window */
  acc: number;
  /** link capacity used in this window: link key -> items */
  used?: Record<string, number>;
}

// ------------------------------------------------------------------------------------------------ Versus (versus.ts)
/** Something this game sends to the Versus service, saved BEFORE it is sent and re-sent until acknowledged. */
export type VersusOutbox =
  | { kind: 'finish'; raid: string; log: unknown[]; claim: { hash: number; result: string; breached: number; total: number; ticks: number }; t: number }
  | { kind: 'settle'; raid: string; entry: string; items: Counts; planned: number; t: number }
  | { kind: 'tribute'; seq: number; items: Counts; untilT: number; t: number };

export interface VersusLogRow {
  t: number;
  kind: 'raid' | 'raided' | 'defended' | 'loot' | 'tribute_in' | 'tribute_out' | 'upgrade' | 'season' | 'optin' | 'optout' | 'live';
  who?: string;
  result?: string;
  loot?: number;
  planned?: number;
  cp?: number;
  conquered?: boolean;
  liberated?: boolean;
  text?: string;
}

/** A raid this game launched (or defends live), until its result is sent. */
export interface VersusRaidState {
  id: string;
  live: boolean;
  side: 'raid' | 'def';
  /** unix seconds of the launch */
  t0: number;
  target: string;
  /** the player's body is in the arena (not targetable at home; body commands wait) */
  away: boolean;
  /** fuel and fleet were taken for this raid (refunded if the launch fails) */
  fuel?: string;
  fleet?: boolean;
}

export interface VersusState {
  v: 1;
  on: boolean;
  entered: boolean;
  /** the display name the galaxy shows (the Zenith.net user name) */
  dname?: string;
  joinedAt: number;
  /** leaves Versus at this unix time (opt-out pending) */
  optOutAt?: number;
  /** entry ids applied to this save (a ring of 200): a crash never applies anything twice */
  applied: string[];
  /** raid id -> unix time the loot of an offline loss was credited */
  credited: Record<string, number>;
  outbox: Record<string, VersusOutbox>;
  upgrades: Record<string, number>;
  season: { id: string; base: number; cp: number; raids: number; wins: number; structures: number; xp: number };
  history: { id: string; cp: number; raids: number; wins: number; score?: number; rank?: number }[];
  claimed: Record<string, true>;
  cosmetics: { owned: Record<string, true>; equip: Record<string, string> };
  launches: { day: number; n: number };
  log: VersusLogRow[];
  lifetime: { cp: number; wins: number; defends: number; conquests: number };
  tribute: { seq: number; cpFrom: Record<string, number>; acc: number };
  /** xp keys already counted (a ring) */
  xpKeys: string[];
  raid?: VersusRaidState;
  /** the last synced ledger summary (shields, lord, vassals) and when (unix + the tick it arrived on) */
  doc?: { shieldUntil: number; newUntil: number; lord?: { id: string; name: string; untilT: number };
    vassals: Record<string, { name: string; untilT: number }>; raidsIn: { day: number; n: number } };
  syncT: number;
  syncTick: number;
}
