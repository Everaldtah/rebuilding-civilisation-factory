# data/ schema

Every file here is generated. Do not edit by hand: run `npm run export-data` (it runs
`tools/export-data.mjs`, which calls `lune run tools/export_data.luau` against the source game's Luau Defs in
the Roblox edition repo (local path in `.rc-source`), or `$RC_SOURCE`). `_meta.json` records the source commit, counts, and every value the exporter
dropped or converted. The exporter reads the source working tree; when the Defs or server files it reads have
uncommitted edits, `_meta.json.source.commit` ends in `+dirty` and the export prints the files.

The TypeScript types live in `src/data/types.ts`. `src/data/index.ts` imports every file typed and exports them
(`buildings`, `items`, `recipes`, `techs`, `sciencepacks`, `story`, `characters`, `difficulty`, `config`, `regions`,
`guide`, `cinematics`, `planets`, `spaceBuildings`, `spaceItems`, `spaceRecipes`, `spaceTechs`, `spaceStory`, `spaceCharacters`,
`machines`, `suitModules`, `bosses`, `projects`, `voyages`, `meta`, plus `gameData: GameData` and
`indexById(list)`).

## Export rules

- **Field names are the Luau field names**, unchanged (`disc_`, `ins`, `out`, `cats`, `maxLevel` ...). Values are the
  values the Defs modules hold *after they finish loading*: the base lists already contain everything the space
  expansion, Machines, SuitModules, the Fleet and the discipline packs append, and Techs has added its implied
  prerequisites. The raw expansion modules are also written as they are before merging (`space_*.json`, ...).
- **Arrays vs objects.** A Luau array becomes a JSON array; any other table becomes an object. An empty table is
  ambiguous in Luau; it is written as `{}` when its key is a known map key (`out`, `ins`, `unlocks`, `mods`, `items`,
  `passive`, `perks`, `facilities`, `regionMult`, `discBonus`, `rewards`, `requires`, `needs`, `byId`, `prog`,
  `recipeTech`, `packOfDisc`, `packTechs`, `children`, `ICON`, `DPACK`, `nextOf`, `trackFirst`, `ROBUX_PRODUCTS`,
  `stores`, `cost`, `shop`, `give`, `take`, `price`, `ammo`, `caps`, `mult`) and as `[]` otherwise. `_meta.json`
  `emptyTables` lists which.
- **Keys are sorted** and numbers use the shortest round-trip form, so a re-export of the same source commit is
  byte-identical.
- **Functions are dropped** (e.g. `Techs.get`, `Planets.travel`, `Guide.generate`), listed in
  `_meta.json.droppedFunctionsAndCycles`. Where the sim needs a function's results they are evaluated by the exporter
  instead (`planets.json._derived`).
- **Index tables are dropped** when they only alias records of a list in the same module (`Techs.byId`,
  `Story.byId`, `Planets.mars`, `Regions.Planets` ...): `_meta.json.droppedIndexAliases`. Rebuild them with
  `indexById(list)`.
- **Cycles** would be dropped and noted; there are none. **Roblox values** (Color3, Vector3, CFrame, EnumItem ...)
  would be converted to plain objects and noted; the Defs hold none (colours are hex strings). **Non-finite
  numbers** would be written as strings and noted; there are none.
- `config.json._source` holds constants that live in server code rather than Shared (gather node items and amounts,
  tool rules, Modifier keys, factory directions): the exporter reads those tables from the server `.luau` text and
  evaluates the literal.

Current export (source commit in `_meta.json.source.commit`): 129 buildings, 474 items, 429 recipes, 250 techs,
13 discipline science packs + 18 tier kits (31 lab items), 97 story chapters in 20 arcs, 61 characters,
41 synergies, 9 experiments, 3 difficulty levels (easy, medium, hard).

## Files used by the wave-1 simulation

### buildings.json: `BuildingDef[]` (Buildings.list)

```ts
type BuildingKind = 'storehouse' | 'machine' | 'lab' | 'chest' | 'belt' | 'inserter' | 'extractor' | 'special'
  | 'block' | 'splitter' | 'underground' | 'unloader' | 'generator' | 'pole' | 'lamp' | 'hub' | 'tbay'
  | 'platform' | 'project';
interface BuildingDef {
  id: string; name: string; kind: BuildingKind;
  size: [number, number];   // [w, d] cells before rotation (1 cell = config.CELL studs)
  h: number;                // model height in studs (renderer hint)
  arc: number; maxLevel: number; desc?: string;
  cats?: string[];          // recipe categories a machine runs
  speed?: number;           // machine / lab speed
  power?: number;           // kW drawn while working
  gen?: number; fuelled?: boolean;   // generators
  worker?: boolean; facility?: string;
  needs?: string;           // forest | brush | water | deposit:<item> | deposit:any
  out?: string; rate?: number;       // extractor item and items/s; unloader items/s
  cap?: number;             // chest capacity
  ticks?: number;           // belts: sim ticks per cell; inserters: ticks per swing
  tier?: number;            // labs: highest tier kit (techs.PACKS index + 1)
  reach?: number; supply?: number;   // poles / inserters / undergrounds
  block?: boolean; protected?: boolean; discBonus?: Record<string, number>;
  allWorlds?: boolean; onlyOn?: string; worlds?: string[];
  // later waves (kept, not simulated): drones, range, conRange, botSlots, logSlots, pads, bot, project,
  // sunScaled, launch, dispatch, shelter, bay, turret, shield
}
```

### items.json: `ItemDef[]` (Items.list)

```ts
interface ItemDef {
  id: string; name: string;
  cat: string;      // raw | material | intermediate | science | story | weapon | food | medicine | tool | ...
  stack: number; color: string /* hex, no # */; arc: number; desc: string;
  idx: number;      // 1-based position in Items.list (the source's compact network id)
  value: number;
  fuel?: number;    // kJ when burned
  food?: number; heal?: number;
  tool?: { kind: string; tier: number; damage?: number; dtype?: string; stun?: number; decoy?: number };
  place?: string;   // building id this item places
  wear?: Record<string, unknown>; protects?: string[]; heavy?: boolean /* never rides belts */;
  resist?: Record<string, number>; vehicle?: boolean; suit?: string;
}
```

### recipes.json: `RecipeDef[]` (Recipes.list)

```ts
interface RecipeDef {
  id: string; name: string;
  ins: Record<string, number>; out: Record<string, number>;
  time: number;      // seconds at speed 1
  cats: string[];    // 'hand' = craftable by the player; machines run recipes sharing one of their cats
  start?: boolean;   // known from the start; otherwise techs.recipeTech[id] unlocks it
}
```

### techs.json: `TechsFile`

```ts
interface TechsFile {
  list: TechDef[];
  DISCIPLINES: { key: string; name: string; color: string }[];
  PACKS: string[];          // tier kits in tier order (index + 1 = tier)
  DPACKS: string[];         // discipline packs
  DPACK: Record<string, boolean>;
  ALL_PACKS: string[];      // PACKS then DPACKS
  EXPERIMENTS: { id: string; a: string; b: string; name: string; desc: string }[];
  packOfDisc: Record<string, string>; packTechs: Record<string, string[]>;
  recipeTech: Record<string, string>;   // recipe id -> tech that unlocks it
  children: Record<string, string[]>;   // tech id -> techs listing it in `pre`
  ICON: Record<string, string>;
}
interface TechDef {
  id: string; name: string; disc: string; arc: number; pre: string[]; desc: string;
  cost: { n: number /* units before the difficulty multiplier */; t: number /* s per unit */; p: string[] };
  unlocks: { recipes?: string[]; mods?: Record<string, number>; flags?: string[] };
  chars?: string[];   // characters required
  by?: string[];      // characters that reveal it early
  disc_?: string[];   // discoveries required (experiment ids or item ids)
  lab?: string;       // the only lab that may research it
  _ext?: boolean;
}
```

### sciencepacks.json: `SciencePacksFile`

```ts
interface SciencePacksFile {
  UNITS: number; MAX_TIER: number;
  list: { disc: string; id: string; name: string; color: string; arc: number; anchor: string;
          ins: Record<string, number>; time: number; desc: string }[];
}
```

### story.json: `StoryFile` (base + space chapters)

```ts
interface StoryFile {
  ARCS: { n: number; name: string; tag: string; region: string }[];
  chapters: Chapter[];
  FIRST: string;                       // "1.1"
  nextOf: Record<string, string>;      // chapter -> next chapter on its track
  trackFirst: Record<string, string>;  // track -> first chapter
}
interface Chapter {
  id: string; arc: number; title: string; region: string; track: string; summary: string;
  objectives: { kind: string; id?: string; n?: number; text: string; hint?: string; to?: string; at?: string;
                by?: string; keep?: boolean }[];
  rewards: { sols?: number; items?: Record<string, number> };
  intro?: string; outro?: string; recruit?: string[]; recruitStart?: string[]; away?: string[]; unaway?: string[];
  restone?: string[]; flags?: string[]; statues?: string[]; boss?: string;
  requires?: { techs?: string[]; flags?: string[]; chapters?: string[] };
  wakeStatues?: { landmark: string; n: number };
}
```

Objective kinds: `gather craft have research build experiment discover assign` are observed by the wave-1 sim;
`revive deliver reach defeat travel wake launch land route botbuild deconstruct project` belong to later waves
(`route {id: world, n}` counts the cargo routes delivering to that world since space part 2: src/sim/spaceops.ts).

### characters.json: `CharactersFile`

```ts
interface CharactersFile {
  list: { id: string; name: string; title: string; rarity: string; arc: number; color: string;
          shop?: false | { after?: string }; facilities: Record<string, number>;
          passive: Record<string, number>; perks: Record<string /* level */, Record<string, number>>;
          active: { id: string; name: string; desc: string; cd: number; dur?: number; [k: string]: unknown };
          bio: string; personality: string; relations: string[]; combat?: boolean }[];
  RARITY: Record<string, { name: string; color: string; sols: number; robux: number }>;
  LEVEL_XP: number[];   // [0, 300, 900, 2000, 4000]
  FACILITIES: Record<string, string>;
  SYNERGIES: { id: string; name: string; members: string[]; mods: Record<string, number> }[];
  ROBUX_PRODUCTS: Record<string, number>;
}
```

### difficulty.json: `DifficultyFile`

```ts
interface DifficultyFile {
  ORDER: string[]; DEFAULT: string;    // "medium"
  byId: Record<string, { id: string; name: string; color: string; tagline: string; points: string[];
    mods: Record<string, number>; nodeMult: number; respawn: number; food: number; extra: boolean;
    regionMult: Record<string, number>; guide: boolean; research: number /* tech cost multiplier */ }>;
  EXTRA: { kind: string; n: number; where: string; r?: number; min?: number }[]; EXTRA_SEED: number;
}
```

### config.json: `ConfigFile` (Shared/Config + `_source`)

```ts
interface ConfigFile {
  CELL: number; SIM_HZ: number; BELT_SEND_HZ: number; STATS_EVERY: number; AUTOSAVE: number; MAX_PLAYERS: number;
  BAG_SLOTS: number; SATCHEL_SLOTS: number; STORE_RANGE: number; INTERACT_RANGE: number; GATHER_HOLD: number;
  NODE_RESPAWN: number; DAY_SECONDS: number; STORM_EVERY: [number, number]; STORM_LENGTH: number;
  HUNGER_DRAIN: number; START_HP: number; DATASTORE: string; WORLD: string;
  PERMS: Record<string, number>; PERM_NAMES: Record<string, string>; PERM_NEED: Record<string, number>;
  _source: {
    NODE_ITEM: Record<string, string>;            // gather node kind -> item
    NODE_AMOUNT: Record<string, number>;          // node kind -> items per node (Medium)
    NODE_TOOL: Record<string, [string, number]>;  // node kind -> [tool kind or "", tier]
    NODE_VERB: Record<string, string>;
    MODIFIER_KEYS: string[];
    FACTORY_DIRS: [number, number][];             // rot 0..3 -> [dx, dz]
    FACTORY_BELTISH: Record<string, boolean>;
  };
}
```

### guide.json: `GuideFile` (data only, Defs/Guide + client Guide)

```ts
interface GuideFile {
  ACTIONS: { id: string; key?: string; name: string; steps: string[]; tip?: string }[];  // the Handbook, one card per action
  BUILDING: Record<string, string>;     // how to use a building, by kind
  BUILDING_ID: Record<string, string>;  // ... by building id (instead of its kind's text)
  SCIENCE: GuideLine[];                 // the hand-written science walkthroughs
  LINES: GuideLine[];                   // every kit's line in tier order (hand-written + generated by Guide.generate), evaluated
  SOURCE: Record<string, string>;       // where a raw material grows ("trees", "grey stone patches"), for the Guide's sentences
  PANEL_KEY: Record<string, string>;    // panel id -> its key in the source game
}
interface GuideLine { id; name; pack /* kit or pack item */; arc; flow; steps: GuideLineStep[]; tips: string[]; generated? }
interface GuideLineStep { text; how; done: GuideCheck; find?: GuideFind; open?: 'crafting' | 'techtree' | 'buildmenu' }
type GuideCheck = { tech } | { built; n? } | { has; n? } | { made; n? } | { feeding: [from, to] } | { all: GuideCheck[] } | { any: GuideCheck[] };
type GuideFind = { node } | { deposit } | { building } | { landmark } | { statue } | { enemy };
```

The step / plan resolver that reads these is `src/sim/guide.ts` (docs/SIM.md, "The Guide"). The Roblox control
wording in ACTIONS (hold E, F on statues, I for the bag) is replaced in the UI by `src/ui/handbook_text.ts`; the
data stays as exported.

### cinematics.json: `CinematicsFile` (Defs/Cinematics, text beats only)

```ts
interface CinematicsFile {
  ARCS: Record<string, string>;            // "1" -> "FIRST LIGHT"
  NAMES: Record<string, string>;           // speakers that are not playable characters ("passerby" -> "Passer-by")
  DISCOVERY_SHORT: Record<string, string>; // tech id -> discovery short played when it completes
  list: { id: string; title: string; arc: number /* 0 = discovery short */; set: string; beats: CineBeat[] }[];
}
type CineBeat = { k: 'say'; s: string /* speaker: character id or NAMES key */; t: string; e?: string /* emotion */ }
  | { k: 'caption'; t: string } | { k: 'title'; t: string; sub?: string };
```

Camera, actor and VFX beats of the source are dropped by the exporter: this edition plays the text beats as a
dialogue box, captions and title cards (`src/ui/story.ts`). Chapters name their cutscenes with `intro` / `outro`
(story.json).

### sea.json: `SeaFile` (Defs/Voyage + ShipLooks, Natural Earth mask; tools/export_data.luau "Sailing")

```ts
interface SeaFile {
  NEAR: number; OWN: number; LANE_W: number; MARGIN: number;          // Voyage constants (studs)
  BOUNDS: { x0: number; x1: number; z0: number; z1: number };         // the sailable chart, world studs
  PORTS: Record<string, { id; region; name; x; z; note? }>;          // Regions.portOf per region (original names)
  PORT_NOTES: Record<string, string>;
  LANES: { id; a; b; name; len; pts: { x; z; name?; port? }[] }[];   // the charted lanes, world studs
  mask?: { SOURCE; LICENCE; RES; LON_W; LAT_N; W; H; rows: string[] }; // game land ('#') per RES-degree cell
  ship: Record<string, ShipSpec>;                                     // ShipLooks.SPEC (lodestar)
  sites: { KINGDOM: string; list: { id; name; lat; lon; region?; note?; fictional? }[] };
}
interface ShipSpec { name; length; beam; draft; maxSpeed; turn; accel; orders: number[]; orderNames: string[]; stopOrder; ... }
```

Used by `src/sim/sea.ts` (geo, chart land, routes, the helm) and `src/render/journey.ts` (the chart). Since space part 1
`regions.json` (now `RegionsFile` with `RegionDef` / `RegionLandmark` / `RegionDeposit` / `RegionNodes`), the
`voyages.json` legs, rockets and gate constants, and `projects.json` SLIPWAY are read by the sim too.

### products.json: `SourceProducts` (Defs/Products; tools/export_data.luau "the store")

```ts
interface SourceProducts {
  list: SourceProduct[];                     // 20: passes + products, in the source's order
  WORKSHOP: { secs: 900; craftMult: 1.5 };   // the Workshop Boost
  LOGBOOK: { base: 60; plus: 250; guild: 100; charsPerPage: 5000 };
  HAVERSACK_SLOTS: 8;
  GUILD: { key; name; desc; contents: string[]; pages: 100; research: 0.1; priceText; robux: 449 };
  PATRON: { name; desc; own: string[] };     // Roblox Premium only: not ported
  SLOTS, ADS, PRIVATE_SERVER, DATASTORE, ENT_PREFIX, LEDGER_PREFIX, SLOT_PREFIX: Roblox-only tunables (reference)
}
interface SourceProduct {
  key: string; kind: 'pass' | 'product'; id: number /* Roblox id, 0 until published */; price: number /* Robux */;
  name: string; desc: string; contents: string[] /* exactly what it gives */; tab: 'featured' | 'looks' | 'passes' | 'season';
  order: number; listed: boolean; campaignOnly?: true;
  grant: { own?: string[] /* cosmetic ids */; workshop?: number /* s */; season?: true; slots?: number; pages?: number; bag?: number };
}
```

The file stays 1:1 with the source. Real-money prices, what is on sale here and the card art are this edition's
overlay in `src/store/catalogue.ts` (docs/STORE.md "Catalogue").

### cosmetics.json: `SourceCosmetics` (Shared/Cosmetics; loaded with lune's roblox datatypes)

```ts
interface SourceCosmetics {
  list: CosmeticDef[];                                   // 46
  SLOTS: ['suit', 'livery', 'theme', 'title', 'trail'];
  SLOT_NAMES: Record<slot, string>;
  GUILD_MONTHS: Record<'YYYY-MM', string>;               // the Starward Guild paint of each month (else paint_guild_classic)
  MATCLASS: Record<string, string>;                      // Roblox material classes (reference)
}
interface CosmeticDef {
  id: string; slot: 'suit' | 'livery' | 'theme' | 'title' | 'trail'; name: string;
  source: 'store' | 'founder' | 'guild' | 'patron' | 'season' | 'alliance';  // the store gives store / founder / guild only
  paint?: { shell; trim; dark; glow };                   // suit paints, colours "rrggbb"
  pal?: Record<string, string>;                          // ship liveries
  theme?: Record<string, { tint: string; amount?: number; mat?: string }>;  // building themes
  text?: string; color?: string;                         // titles
  c0?: string; c1?: string; width?: number; life?: number; light?: number;  // trails
}
```

## Files kept for later waves (loosely typed)

| file | shape | from |
| --- | --- | --- |
| regions.json | `RegionsFile { list[5], ORDER, HOPS, MOON, WORLDS, Geo }` | Defs/Regions |
| planets.json | `PlanetsFile { list[10], HOME, IMPORTS, PROPULSION, SOURCES, _derived { worlds, travel, routeTier, gravityOf } }` | Defs/Space/Planets (+ evaluated functions) |
| space_buildings.json | `BuildingDef[]` (54, raw) | Defs/Space/SpaceBuildings |
| space_items.json | `ItemDef[]` (185, raw) | Defs/Space/SpaceItems |
| space_recipes.json | `RecipeDef[]` (166, raw) | Defs/Space/SpaceRecipes |
| space_techs.json | `SpaceTechsFile { packs, disciplines, experiments, techs }` | Defs/Space/SpaceTechs (before implied prerequisites) |
| space_story.json | `{ arcs[11], chapters[50] }` | Defs/Space/SpaceStory |
| space_characters.json | `{ characters[22], synergies[20] }` | Defs/Space/SpaceCharacters |
| machines.json | `MachinesFile { AMMO, MOD_KEYS, buildings, items, recipes, techs, vehicles: VehicleDef[] }` (typed, below) | Defs/Space/Machines |
| suit_modules.json | `{ chassis, items, list[42], recipes, techs }` | Defs/Space/SuitModules |
| bosses.json | `BossesFile { FRONTS, list: BossDef[30] }` (typed, below) | Defs/Space/Bosses |
| projects.json | `{ BULK_MULT, SLIPWAY, TUBE_CAPACITY }` | Defs/Space/Projects |
| voyages.json | `{ GATE_R, LEGS, MOONSHIP, ORIGIN_Y, ROCKETS, ROLES, ROLE_TEXT, SEATS, SHIP_R, WARP }` | Defs/Space/Voyages |

These are `ModuleDump = Record<string, unknown>` (or the list types above) in `src/data/types.ts`; type them
properly when a wave starts simulating them. The combat wave typed two of them:

```ts
// bosses.json: Grey Tide units (minion: true) and the planet bosses. Distances are studs, times seconds.
interface BossDef {
  id: string; name: string; title?: string;
  char?: string; look?: string;          // a person body (CharacterModels id) / a machine look id
  landmark?: string; world?: string;     // where it waits; a planet id, "any" or absent
  hp: number; hpPerPlayer?: number; size?: number; speed?: number;
  // units
  minion?: boolean; damage?: number; range?: number; cd?: number; dtype?: string;
  attack?: string /* "stone_pulse" */; petrify?: number; mechStone?: number; traits?: string[] /* flying, stone_armor */;
  resist?: Record<string, number>; stunSecs?: number;
  calls?: { id: string; n?: number; every?: number }; steals?: { n?: number; every?: number }; flees?: number;
  targets?: string; drops?: Counts; text?: string; lore?: string; front?: string; pilot?: string;
  // bosses
  phases?: { at: number; attacks: string[]; shield?: { breakWith: string; text?: string } }[];
  attacks?: Record<string, BossAttack>;  // kind: slam | charge | beam | projectile | hazard | summon | pull | stone_pulse
  weakness?: { item?: string; mult?: number; text?: string };
}
interface BossesFile { FRONTS: { world; units: string[]; bosses: string[]; counter?; council? }[]; list: BossDef[] }

// machines.json vehicles: what the Mech Bay builds (VehicleWeapon.kind: melee | projectile | beam | lance | cone |
// sonic | emp | grapple; VehicleAbility.kind: double_jump | slam | stomp | boost | shield | grapple | sonar | dive |
// repair | scan)
interface VehicleDef {
  id: string; name: string; class: string /* exo | rover | mech | drone_swarm | colossus ... */; arc: number;
  hp: number; armor?: number; cladding?: boolean; size?: number /* studs */; speed?: number /* studs/s */;
  turn?: number; jump?: number; mag?: number; carry?: number; seats: string[];
  weapons: VehicleWeapon[]; abilities: VehicleAbility[]; look?: string; desc?: string; worlds?: string[];
}
```

The base campaign's bosses (Orrin, Søren, Corve, Halden, the air duel, the Custodian), wildlife and raiders live in
the source's server code, not its Defs, so they are ported by hand in `src/sim/combatdefs.ts` (same `BossDef`
schema) rather than exported here.

## _meta.json

```ts
interface Meta {
  source: { repo: string; commit: string /* HEAD sha, + "+dirty" when the working tree differs */; defs: string };
  counts: { buildings: number; items: number; recipes: number; techs: number; chapters: number;
            characters: number; sciencepacks: number; tierKits: number; disciplinePacks: number; products: number; cosmetics: number };
  files: { file: string; from: string; count?: number; bytes: number }[];
  droppedFunctionsAndCycles: Record<string, string[]>;
  droppedIndexAliases: Record<string, string[]>;
  convertedRobloxValues: Record<string, string[]>;   // Color3 -> "rrggbb" (cosmetics.json only)
  nonFiniteNumbers: Record<string, string[]>;        // empty
  emptyTables: Record<string, { map: number; array: number }>;   // empty tables written as {} / []
}
```
