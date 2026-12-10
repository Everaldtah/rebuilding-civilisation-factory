// Types for data/*.json (exported 1:1 from the source game's Luau Defs by tools/export_data.luau).
// Field names are the Luau field names. data/SCHEMA.md documents every file; keep both in step.

/** Item id -> count (Luau `{ [string]: number }`). */
export type Counts = Record<string, number>;

/** Shared/Modifiers keys (gather, craft, research, machine, extract, power, ...) plus `research_<DISC>` keys. */
export type Mods = Record<string, number>;

// ------------------------------------------------------------------------------------------ buildings.json
export type BuildingKind =
  | 'storehouse' | 'machine' | 'lab' | 'chest' | 'belt' | 'inserter' | 'extractor' | 'special' | 'block'
  | 'splitter' | 'underground' | 'unloader' | 'generator' | 'pole' | 'lamp' | 'hub' | 'tbay' | 'platform' | 'project';

export interface BuildingDef {
  id: string;
  name: string;
  kind: BuildingKind;
  /** [w, d] in cells before rotation */
  size: [number, number];
  /** model height in studs (3D source); a renderer hint only */
  h: number;
  arc: number;
  maxLevel: number;
  desc?: string;
  /** recipe categories a machine runs */
  cats?: string[];
  speed?: number;
  /** kW drawn while working */
  power?: number;
  /** kW produced (generators) */
  gen?: number;
  fuelled?: boolean;
  /** has a character slot (a bonus; required only for the crank generator and some specials in the source) */
  worker?: boolean;
  facility?: string;
  /** placement requirement: forest | brush | water | deposit:<item> | deposit:any */
  needs?: string;
  /** extractor output item (absent = the deposit under it, e.g. the mining drill) */
  out?: string;
  /** extractor items/s, unloader items/s */
  rate?: number;
  /** chest capacity (items) */
  cap?: number;
  /** belts: sim ticks per cell; inserters: sim ticks per swing */
  ticks?: number;
  /** labs: highest tier kit (Techs.PACKS index) accepted */
  tier?: number;
  /** poles: network reach (cells); inserters: cells behind/ahead; underground: max gap */
  reach?: number;
  /** poles: cells around the pole whose buildings it powers */
  supply?: number;
  block?: boolean;
  protected?: boolean;
  discBonus?: Record<string, number>;
  allWorlds?: boolean;
  onlyOn?: string;
  worlds?: string[];
  // expansion / later-wave fields (kept, not simulated in wave 1)
  drones?: number;
  range?: number;
  conRange?: number;
  botSlots?: number;
  logSlots?: number;
  pads?: number;
  bot?: 'store' | 'request';
  project?: string;
  sunScaled?: boolean;
  launch?: boolean;
  dispatch?: boolean;
  shelter?: boolean;
  bay?: Record<string, number>;
  turret?: Record<string, number | string | boolean>;
  shield?: Record<string, number>;
}

// ------------------------------------------------------------------------------------------ items.json
export interface ItemTool {
  kind: string;
  tier: number;
  damage?: number;
  dtype?: string;
  stun?: number;
  decoy?: number;
}

export interface ItemDef {
  id: string;
  name: string;
  /** raw | material | intermediate | science | story | weapon | food | medicine | tool | component | block | building | vehicle */
  cat: string;
  stack: number;
  /** hex colour without # */
  color: string;
  arc: number;
  desc: string;
  /** 1-based position in Items.list (the source's compact network id) */
  idx: number;
  value: number;
  /** kJ when burned */
  fuel?: number;
  food?: number;
  heal?: number;
  tool?: ItemTool;
  /** building id this item places */
  place?: string;
  wear?: Record<string, unknown>;
  protects?: string[];
  heavy?: boolean;
  resist?: Record<string, number>;
  vehicle?: boolean;
  suit?: string;
}

// ------------------------------------------------------------------------------------------ recipes.json
export interface RecipeDef {
  id: string;
  name: string;
  out: Counts;
  ins: Counts;
  /** seconds at crafting speed 1 */
  time: number;
  /** hand | craft | campfire | kiln | smelt | ... (a machine runs it when its Buildings.cats share one) */
  cats: string[];
  /** known from the start (otherwise unlocked by exactly one tech: techs.json recipeTech) */
  start?: boolean;
}

// ------------------------------------------------------------------------------------------ techs.json
export interface TechCost {
  /** research units (before the difficulty's cost multiplier) */
  n: number;
  /** seconds per unit at lab speed 1 */
  t: number;
  /** science items, one of each per unit */
  p: string[];
}

export interface TechDef {
  id: string;
  name: string;
  disc: string;
  arc: number;
  pre: string[];
  cost: TechCost;
  unlocks: { recipes?: string[]; mods?: Mods; flags?: string[] };
  desc: string;
  /** characters the Dawnhold must have to research it */
  chars?: string[];
  /** characters whose ownership reveals it early */
  by?: string[];
  /** discoveries (experiment ids or raw item ids) required */
  disc_?: string[];
  /** the only lab id that may research it */
  lab?: string;
  /** appended from an expansion module */
  _ext?: boolean;
}

export interface Discipline { key: string; name: string; color: string }
export interface Experiment { id: string; a: string; b: string; name: string; desc: string }

export interface TechsFile {
  list: TechDef[];
  DISCIPLINES: Discipline[];
  /** tier kits in tier order (index + 1 = tier) */
  PACKS: string[];
  /** discipline packs */
  DPACKS: string[];
  DPACK: Record<string, boolean>;
  /** PACKS then DPACKS: every item a lab may hold */
  ALL_PACKS: string[];
  EXPERIMENTS: Experiment[];
  packOfDisc: Record<string, string>;
  packTechs: Record<string, string[]>;
  /** recipe id -> the tech that unlocks it */
  recipeTech: Record<string, string>;
  children: Record<string, string[]>;
  ICON: Record<string, string>;
}

// ------------------------------------------------------------------------------------------ sciencepacks.json
export interface SciencePackDef {
  disc: string;
  id: string;
  name: string;
  color: string;
  arc: number;
  anchor: string;
  ins: Counts;
  time: number;
  desc: string;
}
export interface SciencePacksFile { UNITS: number; MAX_TIER: number; list: SciencePackDef[] }

// ------------------------------------------------------------------------------------------ story.json
export type ObjectiveKind =
  | 'gather' | 'craft' | 'have' | 'research' | 'build' | 'experiment' | 'discover' | 'revive' | 'deliver' | 'assign'
  | 'reach' | 'defeat' | 'travel' | 'wake' | 'launch' | 'land' | 'route' | 'botbuild' | 'deconstruct' | 'project';

export interface Objective {
  kind: ObjectiveKind | string;
  id?: string;
  n?: number;
  text: string;
  hint?: string;
  /** deliver: landmark id */
  to?: string;
  at?: string;
  by?: string;
  keep?: boolean;
}

export interface Chapter {
  id: string;
  arc: number;
  title: string;
  region: string;
  track: string;
  summary: string;
  objectives: Objective[];
  rewards: { sols?: number; items?: Counts };
  intro?: string;
  outro?: string;
  recruit?: string[];
  recruitStart?: string[];
  away?: string[];
  unaway?: string[];
  restone?: string[];
  flags?: string[];
  statues?: string[];
  boss?: string;
  requires?: { techs?: string[]; flags?: string[]; chapters?: string[] };
  wakeStatues?: { landmark: string; n: number };
}

export interface Arc { n: number; name: string; tag: string; region: string }

export interface StoryFile {
  ARCS: Arc[];
  chapters: Chapter[];
  FIRST: string;
  /** chapter id -> next chapter id on the same track */
  nextOf: Record<string, string>;
  /** track -> first chapter id */
  trackFirst: Record<string, string>;
}

// ------------------------------------------------------------------------------------------ characters.json
export interface CharacterDef {
  id: string;
  name: string;
  title: string;
  rarity: string;
  arc: number;
  color: string;
  /** false = never sold; {} = sold; { after } = sold after that chapter */
  shop?: false | { after?: string };
  facilities: Record<string, number>;
  passive: Mods;
  /** level -> mods (keys are level numbers as strings) */
  perks: Record<string, Mods>;
  active: { id: string; name: string; desc: string; cd: number; dur?: number; [k: string]: unknown };
  bio: string;
  personality: string;
  relations: string[];
  combat?: boolean;
}

export interface Synergy { id: string; name: string; members: string[]; mods: Mods }

export interface CharactersFile {
  list: CharacterDef[];
  RARITY: Record<string, { name: string; color: string; sols: number; robux: number }>;
  /** xp needed for levels 1..5 */
  LEVEL_XP: number[];
  FACILITIES: Record<string, string>;
  SYNERGIES: Synergy[];
  ROBUX_PRODUCTS: Record<string, number>;
}

// ------------------------------------------------------------------------------------------ difficulty.json
export interface DifficultyDef {
  id: string;
  name: string;
  color: string;
  tagline: string;
  points: string[];
  mods: Mods;
  nodeMult: number;
  respawn: number;
  food: number;
  extra: boolean;
  regionMult: Record<string, number>;
  guide: boolean;
  /** research cost multiplier (TechLogic.units) */
  research: number;
}

export interface DifficultyFile {
  ORDER: string[];
  DEFAULT: string;
  byId: Record<string, DifficultyDef>;
  EXTRA: { kind: string; n: number; where: string; r?: number; min?: number }[];
  EXTRA_SEED: number;
}

// ------------------------------------------------------------------------------------------ config.json
export interface ConfigFile {
  CELL: number;
  SIM_HZ: number;
  BELT_SEND_HZ: number;
  STATS_EVERY: number;
  AUTOSAVE: number;
  MAX_PLAYERS: number;
  BAG_SLOTS: number;
  SATCHEL_SLOTS: number;
  STORE_RANGE: number;
  INTERACT_RANGE: number;
  GATHER_HOLD: number;
  NODE_RESPAWN: number;
  DAY_SECONDS: number;
  STORM_EVERY: [number, number];
  STORM_LENGTH: number;
  HUNGER_DRAIN: number;
  START_HP: number;
  DATASTORE: string;
  PERMS: Record<string, number>;
  PERM_NAMES: Record<string, string>;
  PERM_NEED: Record<string, number>;
  WORLD: string;
  /** constants that live in server code, read as text by the exporter */
  _source: {
    /** gather node kind -> item */
    NODE_ITEM: Record<string, string>;
    /** gather node kind -> items per node (Medium) */
    NODE_AMOUNT: Record<string, number>;
    /** gather node kind -> [tool kind ("" = none), required tier] */
    NODE_TOOL: Record<string, [string, number]>;
    NODE_VERB: Record<string, string>;
    MODIFIER_KEYS: string[];
    /** rot 0..3 -> [dx, dz] */
    FACTORY_DIRS: [number, number][];
    FACTORY_BELTISH: Record<string, boolean>;
  };
}

// ------------------------------------------------------------------------------------------ guide.json
/** A Guide check (Defs/Guide step `done`): all must hold / any may hold. */
export type GuideCheck =
  | { tech: string }
  | { building: string; n?: number }
  | { recipe: string }
  | { have: string; n?: number }
  | { all: GuideCheck[] }
  | { any: GuideCheck[] };
/** What a Guide step's "Show me" marks: a hand-gather node of an item, an ore patch, one of your buildings. */
export type GuideFind = { node: string } | { deposit: string } | { building: string } | { landmark: string }
  | { statue: string } | { enemy: string };
export interface GuideLineStep {
  text: string;
  how: string;
  done: GuideCheck;
  find?: GuideFind;
  /** crafting | techtree | buildmenu */
  open?: string;
}
/** A science-production walkthrough (Guide.SCIENCE, or generated from the recipe data by Guide.generate). */
export interface GuideLine {
  id: string;
  name: string;
  /** the kit or discipline pack it makes */
  pack: string;
  arc: number;
  flow: string;
  steps: GuideLineStep[];
  tips: string[];
  generated?: boolean;
}
export interface GuideFile {
  /** the handbook: one card per action */
  ACTIONS: { id: string; key?: string; name: string; steps: string[]; tip?: string }[];
  /** how to use a building, by kind */
  BUILDING: Record<string, string>;
  /** how to use one building, by id (instead of its kind's text) */
  BUILDING_ID: Record<string, string>;
  /** the hand-written science lines */
  SCIENCE: GuideLine[];
  /** every kit's line in tier order (Guide.lines: hand-written + generated), evaluated by the exporter */
  LINES: GuideLine[];
  /** where a raw material grows, for the guide's sentences (client Guide SOURCE) */
  SOURCE: Record<string, string>;
  /** panel id -> its key in the source game */
  PANEL_KEY: Record<string, string>;
}

// ------------------------------------------------------------------------------------------ cinematics.json
/** One text beat of a cutscene, in order: a line of dialogue, a caption, or a title card. */
export type CineBeat =
  | { k: 'say'; s: string; t: string; e?: string }
  | { k: 'caption'; t: string }
  | { k: 'title'; t: string; sub?: string };
export interface CinematicDef {
  id: string;
  title: string;
  /** 0 = a discovery short */
  arc: number;
  set: string;
  beats: CineBeat[];
}
export interface CinematicsFile {
  /** arc number (as a string key) -> arc name in capitals */
  ARCS: Record<string, string>;
  /** speakers that are not playable characters */
  NAMES: Record<string, string>;
  /** tech id -> discovery short played when it completes (Services/Story) */
  DISCOVERY_SHORT: Record<string, string>;
  list: CinematicDef[];
}

// ------------------------------------------------------------------------------------------ regions / sea / space
/** A named place in a region or on a world: pos in the region's local studs ([x, y, z], centre = 0, 0). */
export interface RegionLandmark {
  id: string;
  name: string;
  pos: [number, number, number];
  radius: number;
}

/** An extractor deposit (Regions deposits): `count` patches of `size` studs, near a landmark or `spread` from the centre. */
export interface RegionDeposit {
  item: string;
  count: number;
  size: number;
  spread?: number;
  near?: string;
  color: string;
  richness?: number;
}

/** Hand-gather nodes of a region (Regions nodes): `n` of `look`, near a landmark when given. */
export interface RegionNodes {
  item: string;
  kind?: string;
  look: string;
  n: number;
  near?: string;
  spread?: number;
}

/** An Earth region (Defs/Regions list): a separate settlement map on the home world. */
export interface RegionDef {
  id: string;
  name: string;
  kind: string;
  world: string;
  /** half the square's side, studs */
  half: number;
  /** the square's centre in the sea's world studs (Geo: +X east, -Z north) */
  offset: [number, number, number];
  /** harbour (Japan, Amazon) / shipping dock ([x, z, yaw]) in local studs */
  port?: [number, number, number];
  dock?: [number, number, number];
  spawn?: [number, number];
  travel: { by: string; always?: boolean; sea?: boolean; text: string; needs?: { flags?: string[]; items?: string[] } };
  deposits: RegionDeposit[];
  nodes: RegionNodes[];
  landmarks: RegionLandmark[];
  /** the land on the sea chart: rects [x0, z0, x1, z1] and isles [x, z, r], local studs */
  chart?: { land?: [number, number, number, number][]; isles?: [number, number, number][] };
  statues?: { char: string; x: number; z: number; yaw: number }[];
  biome?: string;
  water?: { color: string; transparency: number };
  grade?: { contrast: number; sat: number; tint: string };
}

/** regions.json: Earth regions, the Moon and the worlds' map geography. */
export interface RegionsFile {
  list: RegionDef[];
  ORDER: string[];
  HOPS: string[];
  MOON: {
    id: string;
    name: string;
    offset: [number, number, number];
    landmarks: RegionLandmark[];
    deposits: RegionDeposit[];
    terrain: Record<string, string>;
    gravity: number;
    hazards: unknown[];
    [k: string]: unknown;
  };
  WORLDS: Record<string, { half?: number; nodes?: RegionNodes[]; colors?: Record<string, string>; apron?: { x: number; z: number; w: number; d: number }; [k: string]: unknown }>;
  Geo: { K: number; LAT0: number; LON0: number };
}

/** sea.json: the sailing chart (Defs/Voyage, Shared/SeaMask, Defs/MapSites, ShipLooks.SPEC). World studs. */
export interface SeaFile {
  NEAR: number;
  OWN: number;
  LANE_W: number;
  MARGIN: number;
  BOUNDS: { x0: number; x1: number; z0: number; z1: number };
  PORTS: Record<string, { id: string; region: string; name: string; x: number; z: number; note?: string }>;
  PORT_NOTES: Record<string, string>;
  LANES: { id: string; a: string; b: string; name: string; len: number; pts: { x: number; z: number; name?: string; port?: string }[] }[];
  /** game land per 0.5-degree cell after the lane carving ('#' land): row 1 = LAT_N, column 1 = LON_W, east across 180 */
  mask?: { SOURCE: string; LICENCE: string; RES: number; LON_W: number; LAT_N: number; W: number; H: number; rows: string[] };
  ship: Record<string, ShipSpec>;
  sites: { KINGDOM: string; list: { id: string; name: string; lat: number; lon: number; region?: string; note?: string; fictional?: boolean }[] };
}

/** ShipLooks.SPEC: a hull's handling (maxSpeed studs/s, turn deg/s at full rudder and speed, accel studs/s^2). */
export interface ShipSpec {
  name: string;
  length: number;
  beam: number;
  draft: number;
  maxSpeed: number;
  turn: number;
  accel: number;
  orders: number[];
  orderNames: string[];
  /** 1-based index of STOP in orders */
  stopOrder: number;
}

export interface PlanetsFile {
  list: Record<string, unknown>[];
  HOME: Record<string, Record<string, unknown>>;
  IMPORTS: Record<string, unknown>;
  PROPULSION: Record<string, unknown>[];
  SOURCES: unknown[];
  _derived: {
    worlds: string[];
    travel: Record<string, Record<string, number>>;
    routeTier: Record<string, Record<string, number>>;
    gravityOf: Record<string, number>;
  };
}

export interface SpaceTechsFile {
  packs: string[];
  disciplines: Discipline[];
  experiments: Experiment[];
  techs: TechDef[];
}

/** Loosely typed module dump (suit_modules.json, projects.json, voyages.json, ...). */
export type ModuleDump = Record<string, unknown>;

// ------------------------------------------------------------------------------------------ bosses.json
/** A boss attack (Defs/Space/Bosses, and Survival's BASE_BOSSES): telegraphed, then it lands. */
export interface BossAttack {
  kind: 'slam' | 'charge' | 'beam' | 'projectile' | 'hazard' | 'summon' | 'pull' | 'stone_pulse' | string;
  damage?: number;
  dtype?: string;
  /** seconds before it can be used again */
  cd?: number;
  /** studs: slam / hazard / stone pulse ring */
  radius?: number;
  /** studs: charge / beam reach */
  range?: number;
  /** seconds of warning before it lands */
  telegraph?: number;
  text?: string;
  /** summons: [unit id, count] */
  adds?: [string, number][];
  /** stone pulse: seconds a person stays stone */
  petrify?: number;
}

export interface BossPhase {
  /** starts when hp / max drops to this fraction */
  at: number;
  attacks: string[];
  shield?: { breakWith?: string; text?: string };
  adds?: [string, number][];
}

/** A boss or a minion unit (Defs/Space/Bosses `list`, CONTRACTS "Combat"). */
export interface BossDef {
  id: string;
  name: string;
  title?: string;
  /** a character body (CharacterModels id) */
  char?: string;
  look?: string;
  landmark?: string;
  /** a planet id, "any" or absent */
  world?: string;
  hp: number;
  hpPerPlayer?: number;
  size?: number;
  speed?: number;
  // minions
  minion?: boolean;
  damage?: number;
  /** studs */
  range?: number;
  cd?: number;
  dtype?: string;
  /** "stone_pulse": the unit's attack petrifies */
  attack?: string;
  petrify?: number;
  mechStone?: number;
  traits?: string[];
  resist?: Record<string, number>;
  stunSecs?: number;
  calls?: { id: string; n?: number; every?: number };
  steals?: { n?: number; every?: number };
  flees?: number;
  targets?: string;
  drops?: Counts;
  text?: string;
  lore?: string;
  front?: string;
  pilot?: string;
  // bosses
  phases?: BossPhase[];
  attacks?: Record<string, BossAttack>;
  weakness?: { item?: string; mult?: number; text?: string };
}

export interface BossesFile {
  FRONTS: { world: string; units: string[]; bosses: string[]; counter?: string; council?: string }[];
  list: BossDef[];
}

// ------------------------------------------------------------------------------------------ machines.json
export interface VehicleWeapon {
  id: string;
  name: string;
  /** melee | projectile | beam | lance | cone | sonic | emp | grapple */
  kind: string;
  damage: number;
  dtype?: string;
  cd: number;
  /** studs */
  range: number;
  radius?: number;
  seat: string;
  color?: string;
  ammo?: number;
  ammoItem?: string;
  arc?: number;
  needsSun?: boolean;
}

export interface VehicleAbility {
  id: string;
  name: string;
  /** double_jump | slam | stomp | boost | shield | grapple | sonar | dive | repair | scan */
  kind: string;
  cd: number;
  seat: string;
  desc?: string;
  damage?: number;
  dtype?: string;
  radius?: number;
  range?: number;
  dur?: number;
  mult?: number;
  absorb?: number;
  heal?: number;
}

/** A machine the Mech Bay builds (Defs/Space/Machines `vehicles`). */
export interface VehicleDef {
  id: string;
  name: string;
  /** exo | rover | mech | drone_swarm | colossus | ... */
  class: string;
  arc: number;
  hp: number;
  armor?: number;
  cladding?: boolean;
  /** studs */
  size?: number;
  /** studs / s */
  speed?: number;
  turn?: number;
  jump?: number;
  mag?: number;
  carry?: number;
  seats: string[];
  weapons: VehicleWeapon[];
  abilities: VehicleAbility[];
  look?: string;
  desc?: string;
  worlds?: string[];
}

export interface MachinesFile {
  AMMO: string;
  MOD_KEYS: string[];
  buildings: BuildingDef[];
  items: ItemDef[];
  recipes: RecipeDef[];
  techs: TechDef[];
  vehicles: VehicleDef[];
}

/** Everything the simulation needs. */
export interface GameData {
  buildings: BuildingDef[];
  items: ItemDef[];
  recipes: RecipeDef[];
  techs: TechsFile;
  sciencepacks: SciencePacksFile;
  story: StoryFile;
  characters: CharactersFile;
  difficulty: DifficultyFile;
  config: ConfigFile;
  /** the Guide (handbook, building help, science walkthroughs) */
  guide: GuideFile;
  /** cutscene text (story dialogue) */
  cinematics: CinematicsFile;
  /** expansion bosses and minion units (combat; absent = no expansion units) */
  bosses?: BossesFile;
  /** the Kingdom's machines: Mech Bay vehicles, defences, coil slugs (combat; absent = no machines) */
  machines?: MachinesFile;
}
