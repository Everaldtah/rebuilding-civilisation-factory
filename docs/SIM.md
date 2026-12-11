# The simulation (src/sim)

A deterministic, headless factory simulation of the source game's rules (Services/Factory, Research, Crafting,
Kingdom, World, Story, People and Shared/TechLogic, Modifiers in the Roblox edition repo (local path in `.rc-source`)). No DOM, no wall clock, no
`Math.random`: the same world and the same commands always give the same state (`tests/headless.test.ts` guards this).
All rules read the exported data in `data/` (see `data/SCHEMA.md`); nothing is hard-coded per building except where
the source does so by id (water wheel, expedition camp, clinic, watchtower, storehouse).

## Quick start

```ts
import {
  createWorld, step, stepSeconds, place, setRecipe, startResearch, craft, gather,
  renderSnapshot, techView, drainEvents, saveToJson, loadFromJson, apply,
} from './src/sim';

const w = createWorld({ seed: 41 });                 // generated island + storehouse, story at chapter 1.1
const tree = w.state.nodes.find((n) => n.kind === 'tree')!;
gather(w, tree.id);                                  // +1 wood in the backpack
craft(w, 'rope', 2);                                 // queued; ingredients taken now
stepSeconds(w, 5);                                   // 25 ticks at SIM_HZ = 5
apply(w, { type: 'place', id: 'research_bench', cx: 40, cz: 50, rot: 0 });
startResearch(w, 'stone_tools');
const snap = renderSnapshot(w);                      // { tick, hz, belts, arms, buildings }
const events = drainEvents(w);                       // notifications, tech / chapter / build events
const save = saveToJson(w); const again = loadFromJson(save);
```

## Time

One `step(w)` is one tick of `1 / Config.SIM_HZ` s (SIM_HZ = 5, so 0.2 s). Each tick runs, in this order (the
source's Factory order, then the other services):

1. day clock and thunderstorms (`step.ts stepEnv`)
2. rebuild belt topology / power networks if anything was placed, removed or rotated
3. power: generators burn fuel, every network computes `sat = min(1, gen / use)` from last tick's demand
4. every building in placement order: machines, extractors, labs, unloaders, inserters, specials, hubs
5. belts, splitters and undergrounds from the end of each line backwards (`rt.beltOrder`)
6. production stats (12 buckets x 5 s), the hand-craft queue, node regrowth, character XP (every 10 s)
7. the story check (once a second; it also runs on every relevant event)
8. logistics (`robots.ts stepRobots`, every tick like the source's 0.2 s robot loop): charging pads, then robot
   jobs (flights land, leg actions run, robots dock). Once a second (`tick % SIM_HZ == 0`, `drones.ts
   logisticsSecond`): the fx budget resets, Drone Hub coverage is rescanned when 5 s have passed or something changed,
   the hubs move items, the Roboports reconcile their robots with the storehouse, construction and request jobs are
   dispatched, ghosts covered by buildings are swept, and the moves / launches per minute windows roll

## Modules

| file | what |
| --- | --- |
| `src/sim/index.ts` | the public API (everything below is re-exported) |
| `create.ts` | `createWorld(opts)`, `serialize`, `deserialize`, `saveToJson`, `loadFromJson` |
| `step.ts` | `step(w, n = 1)`, `stepSeconds(w, s)` |
| `commands.ts` | the `Command` union and `apply(w, cmd)`; `storePut`, `storeTake`, `movePlayer`, `setDifficulty`; `debug` helpers |
| `buildings.ts` | `canPlace`, `place`, `remove`, `rotate`, `setRecipe`, `setFilter`, `setLimit`, `upgrade`, `upgradeCost`, `insert`, `take`, `accepts`, `recipeUnlocked`, `countBuilt` |
| `logistics.ts` | belts, splitters, undergrounds, unloaders, inserters, pushing outputs onto belts |
| `power.ts` | power networks (poles, generators, consumers), fuel burn, brown-out |
| `production.ts` | machines, extractors, labs, specials, the Stock Governor |
| `research.ts` | `startResearch` (Research.choose), `unqueueResearch`, `techState`, `techUnits`, `revealedTechs`, `missingFor`, `experiment`, `discover` |
| `crafting.ts` | `craft`, `cancelCraft`, `gather`, `fillWater`, node regrowth |
| `people.ts` | `recruit`, `buyChar` / `charPrice` / `buyBlock` (the Shop), `assign` (characters / villagers to buildings), `releaseAway`, XP and levels, `bonusAt`, actives (`useAbility`, `abilityBlock`) |
| `story.ts` | story tracks, chapters, objectives, `completeObjective`; cutscene events (`playCine`, `discoveryShort`) |
| `guide.ts` | the Guide (read-only): `nextStep`, `plan`, `findTarget`, `whereText`, `findLabel`, science lines (`lineState`, `currentLine`, `factorySummary`), `guideOn`, `talkLine` |
| `mods.ts` | modifiers: techs + characters (passive, perks by level, synergies) + difficulty; `workerBonus`, `levelMult` |
| `inventory.ts` | the storehouse store per world, the backpack (slots, stacks, overflow to the store) |
| `views.ts` | read-only views (below) |
| `map.ts` | `mapFromAscii`, `generateMap`, `DEFAULT_LEGEND` |
| `world.ts` | `World`, runtime caches, `CreateWorldOptions`, `DEFAULT_SETTINGS` |
| `db.ts` | `buildDb(data)`: indexed data (Maps by id, tech tiers / depths); `footprint(def, rot)` |
| `types.ts` | `WorldState` and everything in it (the save format), `SimEvent`, `Result` |
| `rng.ts` | seeded mulberry32 whose state lives in `WorldState.rng` |
| `blueprint.ts` | Shared/Blueprint: the `DSBP1:` share-code codec (encode / decode / sanitize), rotate + mirror transform, size, bill of materials (`Blueprint.*` in the index) |
| `ghosts.ts` | Logistics' blueprint side: libraries (Dawnhold, my logbook, clipboard), copy / cut / save / stamp, ghosts (by hand, by robots), the deconstruction planner, Bot Crates, construction and request dispatch |
| `drones.ts` | Drone Hubs (Logistics hubs, `hub.rnet`), coverage rescan, the per-second step, the `drone` fx events |
| `robots.ts` | Services/Roboports: networks, docks, pads and charging, robot jobs kept as data (`state.logistics.jobs`), targets |
| `logstate.ts` | `state.logistics` defaults and stud / cell helpers |
| `logiview.ts` | logistics views: `logisticsView`, `ghostsView`, `deconView`, `rangesView`, `portsView`, `lightsView`, `nightLevel` |
| `specials.ts` | Market `sell` / `sellPrice`, the Radio Tower's remote store, the Clinic's heal hook, `nearKind` |
| `undo.ts` | undo of the last build actions (a port addition, below) |
| `combat.ts` | survival and the player's side of combat (Services/Survival): health, hunger, eating, healing, outfits, damage types, blacking out, the stone pulse, swings, throws; `stepCombat` (the per-tick order) |
| `combatdefs.ts` | combat constants ported from the source's server code with the line each mirrors (wildlife, raiders, base bosses, reaches, timings) |
| `creatures.ts` | wildlife, raiders, Grey Tide units (`data/bosses.json`) and bosses: thinking, walking, telegraphed attacks, phases, shields, `populate`, raids |
| `statues.ts` | stilled people round the camp, revival with Dawnwater, story statues, restone, wake statues; the map's boss arenas |
| `defenses.ts` | Watchtower, Tesla tower, coilgun turret, sonic emitter, EMP mine, shield dome (Services/Defenses + Factory.stepSpecial) |
| `mechs.ts` | the Mech Bay and machines (Services/Vehicles): hangar, deploy, board, fire, abilities, wrecks, repair, stow |
| `fleet.ts` | the raid fleet (Defs/Fleet, FleetLogic, Services/Fleet, Services/FleetSim): rocket tiers, the Hangar (`fleetView`, `fleetLoad`, `fleetRepair`, `fleetSeen`), stock / take / restore, `embark` / `disembark` / `settleHome`, the unit sim (`FleetRun`) |
| `combatview.ts` | read-only views for the renderer and UI: `combatView`, `enemyName` |
| `spaceops.ts` | Services/SpaceOps: cargo rockets (`launchCargo`), cargo routes (`routeCreate` / `routeEdit` / `routeDelete`), the Orbital Dispatch's requests (`setRequest`, `activeRequests`, ORRERY's), Interceptors' cut, `cargoView` |
| `suit.ts` | Services/Suit + Defs/Space/SuitModules: the Starward Suit (frames, the module grid, power, air, flight, deflector, filters, weapons, Bot Cradle, Recall, Lifeline), its hooks (`suitAbsorb`, `suitResist`, `suitProtects`, `suitExtraSlots`, `suitCanCross`, `stepSuit`) and `suitView` |
| `dyson.ts` | Services/Dyson: the swarm (`swarmUnits`, `swarmCounts`, `setAlloc`), Power Receivers (`receiverGen`), defence strikes, the logistics beam, Swarm Builder and Sentinel Bots, `dysonView` |
| `observatory.ts` | Services/Observatory's single-player path: twelve seeded rival systems (`galaxy`, `scope`), `setObsPrivacy` |
| `versusdefs.ts` | Defs/Versus: raid, live, loot, shield, limit, band, tribute, CP and XP tunables; Stellar Upgrades; cosmetics |
| `versuslogic.ts` | Shared/VersusLogic: seasons, power, bands, CP, loot plans, the ledger-doc transforms (shared with the Versus service) |
| `versus.ts` | Services/Versus, the save's side: opt in / out, card + snapshot, upgrades, cosmetics, the kit, launch / finish, ledger entries applied once, tribute, the outbox (`versus` command ops) |
| `raid.ts` | Services/Raid: `RaidSim`, the deterministic raid arena from an input log (`RaidSim.replay` is the service's check), `botInputs`, `clampKit`, `arenaFromBuildings` |
| `alliancedefs.ts`, `alliancelogic.ts` | Alliance Wars tunables and pure logic (used by the Versus service) |

## API

### Creating a world

```ts
createWorld(opts?: CreateWorldOptions): World
interface CreateWorldOptions {
  data?: GameData;                 // default: data/*.json
  map?: string[] | MapSpec;        // ASCII rows (see DEFAULT_LEGEND) or a MapSpec
  generate?: GenerateOptions;      // or the seeded island generator (the default when no map is given)
  seed?: number;                   // RNG seed (and the generator's)
  difficulty?: string;             // 'easy' | 'medium' (default) | 'hard'
  settings?: Partial<SimSettings>;
  storehouse?: [number, number] | false;  // where the storehouse goes (default: the map's '@' or its centre)
  bag?: Counts; store?: Counts; arc?: number;
}
```

A `World` is `{ state: WorldState, db: GameDb, rt: Runtime, events: SimEvent[] }`. `state` is plain JSON and is the
whole save; `rt` holds caches rebuilt from it (grid index, belt order, power networks, modifier cache, stats).

ASCII legend (`DEFAULT_LEGEND`): `.` ground, `~` water, `F` water with fish, `T` forest with a tree node, `f` forest,
`,` brush with a fiber node, `b` brush, `R` rock node, `S I L M U O` stone / iron sand / salt / malachite / sulfur /
crude oil deposits, `c s h g e u m i a G w n` clay, sand, shells, grapes, berries, sulfur, malachite, iron sand, salt,
guano, wolframite and cotton nodes, `@` the storehouse anchor.

### Commands

Every command returns `Result<T> = { ok: true, value } | { ok: false, error }` with the source's player-facing
error text. As functions or as `apply(w, cmd)` with:

```ts
type Command =
  | { type: 'place'; id; cx; cz; rot }           // takes the building item from the backpack
  | { type: 'remove'; uid }                      // refunds building + contents to the backpack
  | { type: 'rotate'; uid }                      // square footprints only (as the source)
  | { type: 'setRecipe'; uid; recipe | null } | { type: 'setFilter'; uid; item | null }
  | { type: 'setLimit'; uid; n | null; item? }   // Stock Governor (needs the stock_governor flag)
  | { type: 'upgrade'; uid }                     // cost = the building's recipe x current level
  | { type: 'insert'; uid; item?; n? } | { type: 'take'; uid; only? }
  | { type: 'startResearch'; tech } | { type: 'unqueueResearch'; tech }
  | { type: 'craft'; recipe; n? } | { type: 'cancelCraft'; index }
  | { type: 'gather'; node } | { type: 'fillWater'; cx?; cz? } | { type: 'experiment'; a; b }
  | { type: 'storePut'; item; n } | { type: 'storeTake'; item; n }
  | { type: 'assign'; who /* character id | 'villager' */; uid | null }
  | { type: 'buyChar'; id }                      // the Shop: Sols, once the character's `shop.after` chapter is done
  | { type: 'ability'; id }                      // a recruited character's active
  | { type: 'movePlayer'; x; z } | { type: 'setDifficulty'; id }
  | { type: 'completeObjective'; chapter; index }
  // survival and combat (settings.combat; each refuses with the source's text when it is off)
  | { type: 'attack'; id }                       // swing the best weapon carried at creature `id` (reach 9 studs + 4 x boss size)
  | { type: 'throw'; item; x; z }                // a bomb / grenade at a point up to 60 studs away
  | { type: 'use'; item } | { type: 'wear'; item | null }   // eat / heal; put an outfit on or take it off
  | { type: 'revive'; statue }                   // Dawnwater on a statue within 14 studs
  | { type: 'rearm'; uid }                       // an EMP mine with a battery
  | { type: 'deploy'; bay; vehicle; index? } | { type: 'board'; vid } | { type: 'unboard' }
  | { type: 'fire'; weapon; x; z } | { type: 'mechAbility'; id } | { type: 'recall'; vid? }
  | { type: 'repairMech'; bay; index } | { type: 'stowMech'; bay; index } | { type: 'cureMech'; vid? }
  | { type: 'fleetLoad'; manifest } | { type: 'fleetRepair'; unit } | { type: 'fleetSeen' };  // the Hangar (fleet.ts)
```

`debug` (tests / sandbox only): `give`, `addToStore`, `putOnBelt`, `research` (complete a tech), `recruit`,
`setArc`, and for combat `spawn` (a creature or boss at a cell), `chapter` (jump the story to a chapter), `vitals`
(health / hunger), `hurt`, `petrify`, `setClock` (hour of day).

### Views (read-only, fresh objects)

| view | returns |
| --- | --- |
| `renderSnapshot(w)` | `{ tick, hz, belts: BeltItemView[], arms: ArmView[], buildings: BuildingView[] }` |
| `beltItems(w)` | every item on a belt-like cell: `{ tok, item, uid, x, z, progress }`; `x/z` are continuous cell coordinates (entry edge -> centre -> exit edge, curving when it came in from the side) and `tok` is stable while the item travels, so a renderer can match it between two ticks and interpolate |
| `inserterArms(w)` | `{ uid, cx, cz, rot, reach, holding?, tok?, progress, angle (0 = pick-up side, PI = drop side), handX, handZ, sinceDrop?, ticks }` |
| `buildingViews(w)` | id, kind, cell, rotated footprint, level, status, note, recipe, filter, worker, progress 0..1, powered |
| `machineInfo(w, uid)` | the building panel: inventories, power need / satisfaction, upgrade cost, limit, inserter source / target |
| `techView(w)` | done, progress, current, queue, revealed, per-tech state (`complete researching available locked hidden`), units at this difficulty, cost multiplier, research rate over the last 30 s, labs working |
| `storyView(w)` | arc, tracks, done chapters, flags, active chapters with objective progress |
| `storeView`, `bagView`, `craftView`, `statsView`, `powerView`, `charsView`, `modsView`, `nodesView`, `cellInfo`, `previewPlace`, `buildingCenter`, `techMissing` | as named |
| `drainEvents(w)` | `SimEvent[]` since the last call: `notify`, `tech`, `discover`, `chapter`, `recruit` (`how`: story / shop / debug), `craft_done`, `build`, `remove`, `gather`, `storm`, `cine` (a cutscene to show), `level` (a character levelled up), `ability`; combat: `heal`, `hurt`, `died`, `respawn`, `hit`, `kill`, `shot`, `blast`, `telegraph`, `boss`, `raid`, `stone`, `revive`, `mech` |
| `combatView(w)` | vitals (hp, max, hunger, armour, weapon, outfit), stone / blacked-out timers, creatures (position, facing, size, hp, flying, boss, stunned, shield), telegraph rings, statues (open or not), decoys, vehicles, the boss bar |
| `defenseView(w, uid)` / `hangarView(w, uid)` | a defence's state, ammo, pool and re-arm time / a Mech Bay's slots, machines, repair costs, built machines ready to deploy, power |

Statuses: `idle working no_input blocked no_power no_worker limited`; `note` adds `tier_too_low` (lab kits above its
tier) and `waiting_storm` (lightning recipes).

### Save / load

`saveToJson(w)` writes `{ format: 'rc-factory-save', version: SAVE_VERSION (5), state }`; versions 1-4 migrate on load (create.ts `migrate`). `loadFromJson(json)` rebuilds the runtime
caches. Transient values (belt item progress, power satisfaction, fuel burn, machine progress, RNG state) are saved,
so a loaded world continues tick-for-tick identically to the original (`tests/save.test.ts`). Buildings whose id no
longer exists in the data are dropped on load.

## Rules implemented (from the source)

- **Grid**: 1 cell = `Config.CELL` (4) studs. `rot` 0..3 faces +Z, +X, -Z, -X. A footprint `[w, d]` swaps on odd
  rotations. Placement checks: home world only, inside the map, free cells, not on water, `needs` (below), the
  building item in the backpack.
- **`needs`** (read from cell tags): `forest` = 3+ forest cells within 28 studs; `brush` = 2+ brush cells within
  24 studs; `water` = water within 14 studs; `deposit:<item>` / `deposit:any` = the deposit under the footprint (an
  extractor with no `out` produces the deposit under it, e.g. the mining drill).
- **Belts**: one item per cell; it moves on when it has waited `ticks` (log 3, iron 2, fast 1; unloader 1), so a
  full line delivers `SIM_HZ / ticks` items/s (1.67, 2.5, 5). Lines step from the end backwards, so a full
  compressed line moves as one. A belt never pushes into a belt facing back at it; heavy items never ride belts.
  Splitters round-robin over forward / left / right, or with a filter send the filtered item forward and the rest
  left / right. Undergrounds teleport to the next exit with the same rotation within `reach + 1` cells. Machines and
  extractors push outputs onto adjacent belts that don't face into them, round-robin.
- **Inserters**: pick from the cell `reach` behind, drop into the cell `reach` ahead; only pick what the target
  accepts (a machine's recipe inputs up to `max(2 x need, 4)`, a lab's kits up to its tier, 10 of each, a fuelled
  generator's fuel up to 10, a chest's capacity, belts, the storehouse). One swing takes `ticks` (scaled by power
  satisfaction for powered ones) plus one tick to pick up. From the storehouse they take what the target needs, or
  the filter item (a chest in front needs a filter).
- **Unloaders**: `rate x (1 + 0.25 (level - 1))` items/s out of a chest, or out of the storehouse (filter required).
- **Machines**: a recipe whose `cats` share one with the machine's, unlocked by research. Inputs are checked when a
  craft starts and consumed when it completes; blocked when an output reaches `max(3 n, 10)`. Speed =
  `speed x levelMult x (1 + mods.machine + workerBonus) x powerSat`, `levelMult = 1 + 0.25 (level - 1)`.
- **Extractors**: `rate x (1 + mods.extract + workerBonus) x powerSat` items/s, blocked at 20 output.
- **Power**: poles (`reach`, `supply`) and generators (reach 4, supply 3) join networks by reach; a consumer joins the
  first node whose supply area covers its footprint. Demand is the power of consumers that wanted to work last tick;
  `sat = min(1, gen / use)` scales every consumer (brown-out), 0 = `no_power`. Fuelled generators burn `fuel kJ /
  gen` seconds per item, slower under light load (`load = use / gen`, at least 5%). Output scales with
  `1 + mods.power`, level and worker bonus.
- **Labs / research**: one tech at a time; choosing a tech queues its unresearched prerequisites (ordered by
  dependency depth). A lab loads one of each kit per unit (its own buffer first, then the store; `allWorlds` labs any
  world's store), refuses techs above its tier or belonging to another named lab, and adds units at
  `speed x levelMult x (1 + mods.research + mods.research_<DISC> + discBonus + workerBonus + camera 0.1 +
  computer 0.25) x powerSat / cost.t`. A tech needs `max(1, ceil(cost.n x difficulty.research))` units. Techs are
  revealed up to the current arc (or early by an owned character in `by`), with their ancestors; `chars` and `disc_`
  must also be met. Completing a tech applies its recipes, mods and flags.
- **Experiments**: two items at a lab (any lab on the map unless `enforceReach`) make a discovery.
- **Hand crafting**: `hand` recipes only; ingredients taken when queued (backpack, then the store when near it);
  time `recipe.time / (1 + mods.craft)`; science kits go straight to the store, everything else to the backpack
  (overflow to the store).
- **Gathering**: one gather gives `1 + tool tier + floor(mods.gather)` plus the fraction as a chance; node tool
  rules from `config._source.NODE_TOOL`; node size `NODE_AMOUNT x difficulty.nodeMult`; empty nodes regrow after
  `difficulty.respawn` s. First pick of an item is a discovery.
- **Characters**: recruited characters add their passive, perks by level (`LEVEL_XP`), and synergies when every
  member is recruited and assigned to a building; characters away in the story add nothing. Assigned to a building with `worker`, they add
  `facilities[facility]` (else 0.05) x `(1 + 0.15 (level - 1))`; a villager adds 0.1. Assigned characters gain 10 XP
  every 10 s while their building works.
- **Story**: tracks of chapters; `gather` / `craft` objectives count events, `research` / `build` / `have` /
  `experiment` / `discover` / `assign` read the state. Completing a chapter applies flags, Sols and item rewards,
  recruits, and starts the next chapter; the arc follows the furthest chapter started. Other tracks open when their
  `requires` are met.
- **Difficulty**: research cost multiplier, mods, node sizes, respawn time. Changing it rescales nodes and completes
  research that is already paid for (as `Research.recheck`).
- **Storms**: every `STORM_EVERY` s for `STORM_LENGTH` s; lightning recipes only run during one.

## People (characters)

- **Recruiting**: chapters recruit (`recruit`, `recruitStart`, a `revive` objective) as the source's Services/Story;
  the Shop (`buyChar`) sells characters whose `shop` is an object for `RARITY[rarity].sols x (1 - shop mod)` Sols,
  once `shop.after` is done (`buyBlock` gives the refusal text: "Not for sale", "Available after chapter 3.6", "Needs
  N Sols"). Characters a chapter sends `away` can't be assigned and leave their building; `unaway` / the next
  chapter brings them back (`releaseAway`).
- **Assignment** (`assign`): to a building with a `worker` slot; one person per building, a person in one place.
  The bonus is `workerBonus`: the character's `facilities[def.facility]` (else 0.05) x `levelMult` (1 + 0.15 per level
  above 1); a villager gives 0.1. `bonusAt(w, id, buildingId)` is the number the roster shows. Synergies count only
  when every member is recruited, assigned and not away.
- **XP**: 10 every 10 s while the building they work at is `working`; levels by the source's XP table (`charLevel`)
  (`level` event); perks apply by level.
- **Actives** (`ability`): the boosts that act on the factory run (timed `boosts` on the state, added to the
  modifiers: research / machine / extract / gather speed; Perfect Stitch = the next hand crafts are instant; Field
  Notes and Debug = research units added to the current technology; cooldown `active.cd`). With survival on, the
  fighting and healing actives work too (damage actives, Feast, Triage, Spear Wall, Hope, Silver Tongue, Infiltrate:
  combat.ts); scouting, shop and travel actives answer "Not available in this version yet".

## The Guide (src/sim/guide.ts)

A port of the source's Client/UI/Guide.luau resolver, headless and read-only (it never changes the world; the UI
dispatches the do-its). `guideOn(w, mode)` follows the difficulty (`difficulty.guide`: Easy and Medium on, Hard off)
unless the player forces it.

- `nextStep(w, at)` is the first open objective of the main track (then side tracks): title with progress, how, what
  to mark (`find`), which panel helps, a one-click `act` and, for an objective that needs items, a `plan`.
- `plan(w, item, n)` expands the item's tree deepest first: tools a hand-gather needs, gathers (with where the
  material grows), technologies to research, buildings to place, Storehouse takes (Insert uses the backpack only),
  crafts already in the hand queue ("Crafting 2 Rope": wait, don't gather again), finished products waiting in a
  machine ("Take 2 X from the Kiln"), a machine already making it ("The Kiln is making 2 X"), and the craft or machine
  step. What the backpack and the Storehouse hold counts once.
- Acts: `craft`, `research`, `place`, `open`, `machine` (set the recipe + Insert), `take`, `assign`, `experiment`,
  `storeTake`.
- `findTarget(w, find, at)` picks the nearest node / deposit / building / water edge deterministically (distance, then
  id); a low node with a tree on one of the two cells south of it (its crown covers it in the oblique view,
  `hiddenByTree`) counts 14 cells further, so a visible one is marked when there is one, and a node or shore the
  player cannot walk to (no cell of their own land region within gathering reach, `landRegion`: 4-neighbour flood
  fill of non-water cells, cached in `rt.land` since tiles never change) only when nothing reachable is left. `whereText` turns it into
  "Wood: 7 cells west (marked).". The game also lets the marked node win the mouse hover on its own cell.
- Science walkthroughs: `lineState(w, line)` evaluates a `GuideLine`'s `done` checks (tech / built / has / made /
  feeding) and `currentLine(w)` is the first line of the player's arc with an open step.
- Story texts written for the Roblox controls ("Hold the prompt on X", "press E") are rewritten for this edition's
  mouse controls (`editionText`).

`tests/guide.test.ts` resolves a step for every arc 1-2 main objective, checks plan order, the do-its, deterministic
targets and difficulty rules, and runs `tests/guidebot.ts`: a bot that does only what the Guide says (its act, else
walk to and gather the marked target) from a new game; it reaches chapter 2.1 (the end of arc 1) on seed 41 in about
1360 sim seconds, identically on two runs.

## Characters in the world (src/game/crowd.ts, not the sim)

People walk the map in the **game layer** (`src/game/crowd.ts`), not in the sim. Assigned characters walk to their
building's work spot (front edge first) and play their work animation there; recruited, unassigned ones and up to 12
villagers idle around the Storehouse. Paths are 8-way A* on the cell grid (no corner cutting, ties broken by f, then h,
then insertion order), so they are deterministic for the same world, and the crowd ticks with the sim's fixed steps.

Why not the sim: walking is presentation. In the source, characters never walk to work either (assignment is a
relation and the bonus applies at once), so moving them in the sim would change nothing it computes, cost CPU per
tick, and add pathing state to every save. The crowd rebuilds from `state.chars` / `state.buildings` at any time (it is
not saved), never writes to the world, and is covered by `tests/crowd.test.ts` (paths around walls, determinism,
unreachable goals, same history gives the same positions).

## Workers (the wave-1 decision)

`settings.workers`:

- **`'optional'` (default)**: nothing needs a worker. Every building runs unstaffed at its base speed; a character or
  villager assigned to a building with a `worker` slot adds the source's bonus (above). This keeps wave 1 playable
  without characters walking the map.
- **`'required'`**: the source's rule: the crank generator (any non-fuelled worker generator except the water wheel)
  and the worker-run specials (expedition camp, clinic, watchtower) stop with `no_worker` until someone is assigned.

Characters exist as data and state (`state.chars`: xp, assignment, recruited); their bodies walk in the game layer
(above), so `'required'` is a rule on the assignment, not on someone arriving.

## Survival and combat (combat.ts, creatures.ts, statues.ts, defenses.ts, mechs.ts)

On by default (`settings.combat`); off, the combat objectives fall back to deviation 4 and nothing spawns. The
combat state (`state.combat`) has its own random stream, so turning it on moves none of the factory's draws. Source
numbers are studs and seconds (`combatdefs.ts`, each with the source line it mirrors); positions are cells.

- **Vitals** (Survival.start, every 1 s): hunger drains by difficulty, starving costs 1 hp/s, above 60 hunger you heal
  0.5 hp/s. Food (`item.food`) and medicine (`item.heal`) are `use`d; outfits (`item.wear`) give armour by damage type.
  At 0 hp you black out, drop nothing, and wake after 5 s with hunger back to at least 50, on the area you fell on
  (Travel.respawnPoint): at the storehouse at home, at the landing site of another Earth region, and on the Moon or a
  planet beside the first shelter there (a habitat: its depth x 2 + 6 studs in front of it), else at the landing site.
- **Fighting**: `attack` uses the best weapon anywhere in the backpack (`bestWeapon`; a fist does 6), 0.55 s between
  swings; `throw` hits everything within 12 studs of the point. Damage types meet each enemy's `resist`.
- **Every world** (space part 2): the combat loop runs on whatever area the player is in (not at sea or in flight).
  Every creature carries its area (`world`); only those on the player's area act, telegraph and get hit, the others
  wait where they are. Bosses wait at their landmark on their own area (`bossArena`): Corve at the Island Keep in
  Cinderkeep, Halden at the Seed Vault in the Amazon, the Custodian at moon_base on the Moon, each planet's bosses at
  their landmarks (marineris_rim, ligeia_mare, stillness_engine...); Orrin and Soren at their home sites. A boss whose
  chapter opens while the player is elsewhere appears when they reach its area (the source's pendingBosses); one with
  no landmark comes to the player wherever they are (Wynn's airship). A chapter's units come to the player while
  their `defeat` objective is open and the player is on the chapter's world (every Earth region is "earth"), at most
  min(left, 2 + 1) alive, 80 studs out. Prey spawn on the home area, raids march on the home camp, lions come out at
  night on any Earth area (far from the camp at home) and leave every area at dawn. A decoy beacon works on the area it
  was thrown on. Turrets fire on the player's area. Planets' bosses and units use the home scale (Config.CELL studs a
  cell) like the player's walk.
- **Creatures**: prey (deer, boar) wander and flee, lions come out at night far from the camp and go at dawn,
  `populate` every 6 s. Grey Tide units and bosses use their `data/bosses.json` / base boss tables: telegraphed
  attacks (`state.combat.tele`, red rings), phases, shields broken by a named item, summons, calls for help,
  thieves, decoys and stuns. Movement is a straight walk with axis sliding: walls and buildings stop walkers, flyers
  cross them.
- **The Clinic** heals players within 40 studs by 4 x (1 + worker bonus) every 2 s; the **Watchtower** with a guard
  shoots the nearest hostile within 90 studs every 1.5 s for 25 x (1 + worker bonus + combat mod).
- **Defences** (Services/Defenses): Tesla tower (chains, every 3rd arc an EMP), coilgun turret (1 coil slug a
  shot, splash), sonic emitter, EMP mine (re-armed with a battery), shield dome (soaks hits on players inside and
  breaks stone pulses). They fire while powered, faster with power satisfaction.
- **Stone and revival**: stone pulses turn the player to stone (no moving or acting) until they wear off or Dawnwater is
  used; statues round the camp are revived with Dawnwater once the story opens them (an anonymous statue gives a
  villager and 25 Sols, a story statue recruits its character). Restone and wake chapters place their statues.
- **Machines** (Services/Vehicles, `data/machines.json`): a Mech Bay hangar (`state.combat.hangar`) holds machines
  built there or in the store; `deploy` puts one on the apron with its magazine loaded from the store, `board`
  makes the player its pilot (exo suits are worn at once), `fire` / `mechAbility` use its weapons and abilities.
  Armour, bleed-through to the pilot, stone cladding, wrecks (recovered damaged after 90 s), repair costs (a quarter
  of the recipe, an eighth if salvaged), stowing and resupply near a Mech Bay or the storehouse follow the source.
  Alone, the pilot stands in at every other station at half damage (Vehicles stationOf, CrewStandIn), the Dawnhold
  Colossus included; the Solar Lance fires on the Sun or once `dyson_online` / `dyson_complete` is set ("The Solar
  Lance needs the Sun or the Dyson swarm online"); the Weak-Point Scan gives every weapon x1.5 for 15 s.
- **The raid fleet** (`fleet.ts`, Hangar window: O): the rocket tier is the best of Orbital Drop Pods / Heavy-Lift
  Carriers / Titan Lifters done (4 / 8 / 12 Command Points). A loadout of Strike Squads (one entity of 5 bots, pooled
  1400 hp), mechs (Atlas Frame, Titan Ward, Grapple Strider, Tidebreaker: 80% of the machine's integrity) and the
  Dawnhold Colossus (tier 3) is saved clamped to the tier and the caps (24 units, 2 mechs, 1 Colossus, 12 of a kind;
  the notes say why); stock is Earth's store plus ready docked mechs. A raid takes the units out (store first, then the
  fullest hangar entries); home, the fallen come back damaged (repair: a quarter of the recipe without kits, from
  Earth's store, back into the store) and docked mechs return to their bay with the hp they kept; a raid that never
  reports is recalled after 2 hours. `FleetRun` is a raid's fleet: one drop every 3 s (the first queued unit that
  fits the deploy cap; live raids 60%), targets by class bonus (squads go for players and guards, the Colossus for
  vaults), separation, structures solid, class counters (energy shreds squads, kinetic cracks mechs and the Colossus),
  EMP stuns, damage summed and applied every 0.45 s, guards shooting the nearest unit, piloting, the report.
- **Story objectives**: `defeat`, `revive` and `wake` are tracked (`COMBAT_KINDS`; `defeat` on every world, `revive`
  and `wake` on chapters on the home area): bosses wait at their arena until the chapter's fight, a kill counts toward `defeat`, a revival toward `revive` / `wake`. The Guide plans them
  (Dawnwater first, then the statue; a boss: where it waits, its weak point).
- **Raids** (Survival.spawnBoss "raider"): while a raid objective is open, waves of 3 raiders 60 studs out (at most
  3 alive).

## Areas, sailing and space part 1 (areas.ts, sea.ts, travel.ts, voyage.ts, projects.ts)

**Areas.** An area is a map: `earth` (the Dawnhold's cape, the wave-1 map), the four other Earth regions
(`cinderkeep`, `america`, `amazon`, `india`: Defs/Regions list) and `moon` (Regions.MOON + WORLDS.moon). Buildings and
the player carry the area in `world`. `state.map` / `state.nodes` are always the player's area; every other visited
area sits in `state.areas[id] = { map, nodes }` and `enterArea(w, to, by)` swaps them (and the runtime grids:
`rt.grid` is the current area, `rt.grids` the others). A region map is generated on first visit from its data (128 x 128
cells: land rects and isles of its chart, deposits, nodes, landmarks; seeded by the world seed and the area id only) and
saved with the world. Stores are per **planet** (`planetOf`): every Earth region shares the Earth store, the Moon has
its own; off Earth the store is reached with a Radio Tower on that planet (`radioReach`), not by standing at a
storehouse. Power networks are per building `world` (already in wave 1).

**Sailing** (Services/Sea, Client/Sailing, Defs/Voyage, Defs/Geo): `sail(dest?)` launches the Lodestar from a harbour
of the area you are in (the home harbour, a Shipping Dock or a Shipyard; gates: Shipbuilding, the Lodestar in the
store or a backpack, not at sea / in flight). The sea is in world studs (Geo: K = 120 studs per degree, Mercator); land
is `data/sea.json` mask (0.5 degree cells after the lane carving) outside the region squares and each square's chart
land inside. `helm(order, rudder, dest)`: the telegraph (ASTERN .. FULL AHEAD), the rudder (-1..1) and the course.
Every tick the speed eases toward `orders[order] x maxSpeed` at `accel`, the heading turns at
`turn x (0.3 + 0.7 x speed fraction)`; shoal water stops the ship. The course is the shortest way along the charted
lanes (Dijkstra over the lane points; off-lane water costs 1.5x). Entering a region's square + 64 studs is landfall:
the crew goes ashore at that region's dock (`enterArea`), the first landfall charts the route (`travel.sailed`) and
quick trips (fast sail) open. `putBack` returns to the harbour you left.

**Travel** (Services/Travel): `travelOptions(w)` is the picker (why not, per destination); `travel(w, id)` is a quick
trip (home always; sea regions once sailed; air regions by their research; the Moon once flown, from a Launch Pad with
a Transfer Rocket; Earth from the Moon always). Deliveries (`deliver` objectives) count when you enter the landmark's
circle with the items.

**Voyage** (Services/Voyage, Defs/Space/Voyages): `launch(w, to)` from a Launch Pad on this world (one per world) with
the leg's rocket (the first Moon flight: the Firstlight from the Moon Rocket). A countdown (5 s), then the lane: length
`9000 + 1500 (tier - 1)`, `6 + tier` gates of radius GATE_R, rock clusters between gates, all from the leg's own seeded
RNG (the same every time). `steer(x, y)` turns yaw and pitch at the rocket's turn rate (max 70 degrees); a gate counts
within `r + 4` studs, a missed gate turns the ship back to it, a rock costs `8 + 1.5 r` hull. The end of the lane is the
landing (`land`): first Moon landing discovers lunar regolith. The rocket item is not used up.

**The Moon** (first part): its own map (regolith, titanium ore, ice, the eight relay wrecks of the Custodian's relay
round the landing site, salvaged by construction bots through the deconstruction planner: `WRECK_LOOT` in order, never
growing back), store and power; Moon construction is ordinary placement (`worlds` / `onlyOn` checked by planet). The
**Lunar Slipway** (`project: 'slipway'`) builds its designs (projects.json SLIPWAY): pick one with `setDesign`, it
draws the parts from the Moon store, assembles for `secs` and sends the result to the store (`repeat`). Terraform bays
count their pool (store bots x powered bay slots); trips are timed. The story objectives `travel`, `launch`, `land`,
`deliver`, `deconstruct relay_wreck`, `botbuild` and `project` are counted by the sim (`storyEvent(w, kind, id, n, by,
at)`; `build ... at=<region>` counts that area only), and the Guide has steps for them (sail / travel / launch /
design acts).

**Saves**: version 2 (`areas`, `travel`, `sea`, `voyage`, building `project`); `migrate` lifts version 1 saves (no
structural change: a v1 world is all on `earth`).

**Part 2** (below) fills the extension points part 1 left: the other legs, platforms, the Warpship, tubes, hazards, the
suit, cargo, the Dyson swarm, the Observatory and the space fights.

## Space part 2: the planets, rocket legs, hazards, platforms and tubes (planets.ts, planetmap.ts, voyage.ts, travel.ts, hazards.ts, buildings.ts, tubes.ts)

**The planets as areas.** Every body of Defs/Space/Planets (`mars`, `venus`, `ceres`, `jupiter` = Europa, `mercury`,
`saturn` = Titan, `uranus` = Miranda, `neptune` = Triton, `pluto`, and `sun` = the Dyson yard) is an area and a world
of its own (`planetOf(area) === area`), generated on the first landing by `planetmap.ts` from planets.json
(landmarks, deposits) and Regions WORLDS (half, nodes, depositNear, plumes / vents, terminator, safeX, platforms):
128 x 128 cells over the world's square, seeded by the planet id. Deposits follow Regions planPlacements (the first
patch of each 120-320 studs from the landing site; near their WORLDS landmark; Titan's methane on a lake's shore band;
Mercury's kept on the safe strip); a third of each node type lies near the landing site. Terrain height is not
simulated: the source's PLAN features become tags (`mat:<WORLDS mats key>`, `crater`, `vent`), Titan's lakes are
`water,lake`; Venus' cloud sea and the yard's open space are `water,void` with the decks (`ground,deck`: a hub deck on
the first landmark, a deck on every other landmark, a 2-cell walkway from the hub to each). Node kinds on planets are
their looks (`ice`, `pile`, `crystals`, `pebbles`, `boulder`) and each node carries its item. `planets.ts` has the
lookups (gravity, distance, `travelTime` = the compressed Hohmann 30..300 s, `routeTier`, `propulsionOf`,
`reachable`, hazards, names). Stores are per planet; the yard draws on Mercury's (`storeAt`).

**Rocket legs** (Services/Voyage, Defs/Space/Voyages): `LEGS` Earth > Mars > Venus > Ceres > Jupiter > Mercury > Saturn >
Uranus > Neptune > Pluto. `legStatus(w, area)` is the next leg from that world (`nextLeg`: the first whose target is
not reached yet); `buildRocket(w, padUid)` builds its rocket (ROCKETS tier 1-5: Pathfinder ... Daybreak) at a Launch
Pad when the target's propulsion is researched, paying the leg's `cost` from the pad world's store (the rocket stands
on the pad: `state.space.rockets[world]`); `launch` flies it (the lane of that leg, tier-scaled); landing marks the
world flown, spends the rocket and opens Transfer Rocket trips there. The Moon leg is part 1's (the Firstlight from
the Moon Rocket). **The Warpship** (Voyages.WARP): a Warp Cradle on Pluto; `warpInstall` moves every missing part
(nine kinds made on eight worlds, 26 parts) from Pluto's store; when all are in, `launch(w, 'earth')` from Pluto flies
the tier 6 lane home; landing sets `space.warp.flown`, which opens the Sun's yard (`firstTripReason`).

**World trips** (Travel.evaluate): the Moon from arc 9 (or once visited), the planets with the Stellar Map flag / arc 10
(or once visited). A planet needs its propulsion researched, then its first trip flown; afterwards a quick trip needs a
Launch Pad on the world you leave and uses **one Transfer Rocket** (the backpack first, else that world's store), as
the source's `pay` does; going home to Earth is always open and uses one when there is one. Fades are
`worldSeconds(travelTime(from, to))`. **Balloon hops** (Travel `hop:<landmark>`, Regions.HOPS, flag `balloon` + a Hot
Air Balloon): quick hops across the home area to its camp, village, oil / malachite / sulfur deposits, beach and lake.

**Planetary hazards** (Survival stepHazards): once a second on a planet each hazard whose zone holds the player hurts
`dps x (1 - mods.hazard)` (damage type `hazard`, which the deflector and outfits never soften) unless the player carries
its protect item, has its protect tech, the Starward Suit covers it (`suitProtects`), an ability's hazard shield covers
the spot, or the player pilots a machine. Zones: `everywhere`, `storm` (with `periodic {every, length}` on the sim
clock), `outdoors` (a shelter building's footprint + 4 cells is indoors), `below_deck` (Venus: standing over the cloud
sea with no platform under you), `day_side` / `night_side` (Mercury: local x > 150 / < -150 studs), `vents` (within
size / 2 + 30 studs of a geyser plume or a geyser deposit). A toast at most every 30 s per hazard says what keeps it
off. `hazardView(w)` is the HUD list (a chip on the vitals plate, and the Travel window). Survival runs on every area:
blacking out on a planet wakes you on that world (Travel.respawnPoint: a shelter there, else its landing site).

**Colony Platforms** (Factory floors): `colony_platform` (4 x 4) and `colony_platform_xl` (8 x 8) are a floor layer
(`rt.floors`, not the occupancy grid): never over a building, another platform or a standing node; the first one where
some ground or water lies under it, then any platform touching another (edge or corner) may reach out over empty
space. Buildings stand on platforms over water or the void; a platform with buildings on it can't be removed. The
player walks on platforms (sim `crossable`, which the client's walking asks; the suit's thrusters cross the yard's void).

**Transit tubes** (Services/Projects tube network): a Transit Tube Terminal (`project: 'tube'`) on two worlds links them
(`tubeLink`, Transit Tubes research; segments: 30 Earth-Moon, else 40 + 25 per AU apart, 40..400); the terraform bots
of either end lay the `tube_segment`s from that world's store like a slipway's parts; a finished link carries 30 items
a second while both worlds keep a terminal. Tube routes (`tubeRoute` from, to, item, rate 1..30) send one pod per hop
along the shortest path of finished links every 3 s; a hop takes max(8, 0.15 x the rocket trip) s; the last hop hands
the items to the destination's store. `tubePath` / `tubeRoom` / `tubeSend` / `tubeInTransit` serve the Orbital
Dispatch's requests (spaceops.ts).

**Story and Guide**: `launch` / `land` objectives count on every world, `reach` counts on entering an area landmark's
circle (Earth regions, the Moon, the planets; the home island's landmarks stay external). The Guide walks a planet's
first trip (research the drive, put carried parts in the store, fill it with the leg's cost, build the rocket at the
pad, launch), the Warpship (Pluto, the cradle, the parts, the flight home) and cargo `route` objectives (a Cargo Port
on both worlds, a Cargo Ship in the source store, then the route, carrying what the destination imports). Port
additions that serve every chapter: a gather step for a node this area lacks gives way to a later one that can be
gathered here, else offers the quick trip to an area that has it (`areasWithItem`); a `reach` landmark, a boss
(`bossWhere`) or a planet chapter's fight in another area sends the player there first; a building waiting in the
Storehouse is taken out before it is placed, and a tool waiting there before its node is gathered (gathering counts
the backpack only); a full backpack puts its bulkiest load away before a take, and a machine's take stops at what
fits; away from the base (the area of the planet with the most buildings) a step that needs a building or places one
sends the player back to it; research goes back to the labs when they are on another world; a dry world sends the
Water Jars home to be filled; a rocket's parts already in the store are left there while the plan for its next part
is made (and that plan counts the store, so it is planned for the whole need); a Launch Pad in another area of the
planet is used rather than built twice; a trip that waits on a Transfer Rocket plans one (the reason stays in front
of each step); a building that went to the Storehouse (full backpack) comes out before it is placed; a tech that
waits on a material to be found plans one gathered by hand; an emptied node here is waited for (it grows back);
plans keep up to 16 open steps (ticked-off ones no longer push them off the end); plans follow
ingredients 16
levels deep (bounded at 600 expansions) so space-age chains reach their raw materials, and the first generator on a
world is one built without electricity and never from what the unpowered machine makes. Do-its added: `rocket`,
`warp`, `storePut`, `route`. `GUIDEBOT_SPACE=1 npx vitest run tests/guidebot_far.test.ts` plays the Guide bot from
mars.1 (main track finished, arcs 1-10 researched, no factory: every part by hand) and prints where it stops;
`GUIDEBOT_STOCK=1` adds every leg's parts to the stores. The bot counts a state it has seen since the last milestone
as no progress (a Guide flipping between two steps is stuck) and lets a second pass after 40 zero-time actions.

**Saves**: version 3 adds `state.space` (created on first use: rockets on pads, the Warpship, hazard notes, the suit,
cargo, the Dyson swarm, tubes, the fleet) and the planet areas; `migrate` lifts v1 / v2 saves with nothing to move.

## Space part 2: interplanetary logistics and the endgame (spaceops.ts, dyson.ts, observatory.ts)

All of it lives under `state.space` (`ops`, `dyson`, `obs`, created on first use) and steps once a sim second, right
after `projectsSecond` (step.ts: `stepSpaceOps`, then `stepDyson`).

**Cargo rockets** (SpaceOps.launch, command `cargoLaunch {pad, to, cargo}`): a Launch Pad, a reachable world other
than the pad's, one Transfer Rocket and the cargo from the pad world's store. Capacity = floor((200 + 100 x (tier - 1))
x (1 + mods.cargo)), tier = `routeTier` of the two worlds; the flight lands `travelTime` s later (/ (1 + mods.cargoBoost),
which no data sets yet) and its cargo goes into the destination's store. Counts a `launch` story event.

**Cargo routes** (`routeCreate {from, to, item, perTrip?, ships?, ship?}`, `routeEdit`, `routeDelete`): a Cargo Port on
both worlds, both reachable, 1-20 Cargo Ships (or Bulk Freighters, x3 payload) taken from the source store. A trip
carries up to floor(capacity x (1 + mods.routeCargo)) (x3 for freighters; `perTrip` is clamped to it). Ship i departs
at t0 + i x 2T/S + k x 2T (T = one-way travel, S = ships: ship 0 leaves first at t0 + 2T), loads what the source store
has then and delivers T later. Editing the ships takes or returns ships and restarts the timetable; deleting returns
the ships and lands the cargo in flight at once. Route ids are `r1`, `r2`, ...; the story's `route` objectives count the
routes into a world (story.ts `stateValue('route', world)`).

**The Orbital Dispatch** (`setRequest {world, item, min | null}`, needs one built anywhere): every 10 s each request
whose world holds less than its minimum (store + dispatch ships and tube pods on their way) gets one ship from the
visited world with the shortest trip that holds more than its own request + 100 and is not tube-connected to it:
min(capacity + mods.dispatchCap, spare, still missing). At most 2 + 2 x dispatches ships fly at once. The Transit
Tubes serve requests first (`tubeRequests`, right after each 3 s tube window, keeping 50 above the source world's own
request). After the finale (flag `orrery_rewritten`) at least 4 dispatches count and every world also asks for 200 of
each input its machines' recipes use. **Interceptors** (Grey Tide units whose `targets` is `cargo`) alive on a world
take 25% of every delivery landing there (rockets, routes, dispatch ships), with a toast at most every 20 s.

**The Dyson swarm** (Services/Dyson): every `swarm_unit` in every store is a collector in orbit (out of 4,000). The
Swarm Control Hub's split (`dysonAlloc {energy, defense, logistics}`: steps of 5 from 0 to 100, summing to 100; 60 /
20 / 20 to start) gives:
- *Energy*: a **Power Receiver** gives min(20,000, 5,000 + its share of 40 kW per energy sail) kW (power.ts asks
  `receiverGen` for its output).
- *Defence* (plus 10 sails per Sentinel Bot in a store, up to 100 bots): every 5 s it strikes up to 3 hostile raiders
  or Grey Tide units (never wildlife or bosses) for min(90, 12 + 0.03 x sails) energy damage (a `shot` beam event).
- *Logistics*: every 5 s it beams up to sails / 5 items for the requests, from the visited world with the most spare.

Swarm Builder Bots (up to 50, in any store) each lift one Dyson Collector from any store into the swarm every 10 s,
into the Sun's yard store once reached (else Earth's), counted as crafting a `swarm_unit`. The swarm is complete with
the flag `dyson_complete` (the research The Dyson Swarm, or chapter sun.5). `dysonView(w)` has the numbers for the
Swarm Control Hub's window.

**The Convergence Lab** (`allWorlds: true`, production.ts `stepLab`): draws each kit from its own world's store first,
then from any other world's store; technologies with `lab: 'convergence_lab'` (Dyson Science) research only there.

**The Stellar Observatory** (Services/Observatory): it keeps the source's single-player (Studio) path (Versus rivals are
found in the Versus window's Galaxy instead, see "Versus"):
twelve rival systems (Defs/Versus SIM_NAMES) made from this kingdom, each dropping 0-30% of its techs and buildings
(per id, by a hash of the save's `obs.seed`), its stores scaled x0.3..1.5 and random Stellar Upgrade levels; power is
VersusLogic.power (5 + min(arc, 20) per tech, 3 per building level above 1 up to 900, 25 per upgrade level). Rival 1 is
online. `galaxy(w)` lists them and you, most powerful first; `scope(w, token, world?)` is a system's base outline on one
world (at most 300 buildings, coloured by kind) with its crew; `obsPrivacy {on}` hides yours.

## Space part 2: the Starward Suit (suit.ts)

The source's Services/Suit and Defs/Space/SuitModules (`data/suit_modules.json`: 3 frames, 42 modules; their items,
recipes and techs are in the main tables, research Starward Suit on Mars). `state.space.suit` (`SuitState`, created
on first use; a save without it has no suit) holds the source's profile (`chassis`, `grid` of `{m, x, y, r}`,
`energy` kJ, `shield`, `off`, `o2`, `lifeAt`) and its live record (flight, height, cooldowns, channels, timers, Bot
Cradle jobs, the last ping), so a load continues tick for tick. One kJ is one kW for a second.

**Commands** (the source's `("suit", action, ...)` requests, same refusal texts): `suitWear {id}` (a frame from the
backpack; swapping keeps the modules if they fit the new frame and its tier; a first frame comes charged),
`suitUnwear` (frame and modules to the backpack, the store when full), `suitPlace {m, x, y, r?}`, `suitMove {i, x, y,
r?}`, `suitTake {i}` (grid indices are 0-based), `suitToggle {m, on}` (not cells or pods), `suitThrust {on}`,
`suitDash {dx?, dz?}`, `suitPulse`, `suitPing`, `suitRecall`, `suitLifeline`. Busy (blacked out, stone, in a machine,
on a voyage) refuses the active ones.

**The grid** (SM.fits): inside the frame (`r` = 1 swaps w and h), no overlap, Mk III modules (`minTier` 3) only on the
Mk III frame, at most `cap` per cap key (both thruster packs share one key; a filter's key is the carried suit it
stands for; cells, pods, reactors, Sun Film and deflectors 99, filters 1, the rest 1 unless the data says). Cargo
pods add `slots` to the backpack (`bagSlots`) and can't come out while the backpack needs them.

**Power** (each tick, per-second rates): in = Sun Film x clamp(1 / AU^2, 0.02, 3) + reactors + Heliostat Wing x
clamp(1 / AU^2, 0, 8) (x (1 + tracking) while you keep still, nothing in shade: a habitat, Mercury's night side).
Out = hazard filters only on worlds with a hazard they cover, Void Life Support where a Pressure Suit is needed or in
void flight, the Void Shell where it covers or blocks something, thrust `thrustKW` x gfac / glide `glideKW` x gfac
(gfac = clamp(sqrt(g / 9.81), 0.35, 1.1)), void flight 45 kW moving / 6 kW holding, Mag Clamps on low-gravity worlds,
the Debris Screen, Stride Servos while walking, the Headlamp, escort drones (kW engaged, idle kW otherwise). Powered =
energy > 0.5 or net >= 0; filters work while powered or while generation covers them, and `GRACE` 5 s after they fail
("Suit power is out: hazard filters fail in 5 s"); notes at 20% and 5%.

**Hooks**: `suitAbsorb` (damagePlayer: the deflector soaks blows first, never hazards or stone; hazards do nothing for
5 s after a suited respawn and 3 s after a Lifeline landing), `suitResist` (powered filters: Heat Sink Array and Void
Shell halve heat), `suitProtects` (hazards.ts `hazardSafe`: a filter stands in for its carried suit while on; Void
Life Support for the Pressure Suit while it has air; the Void Shell for the Radiation, Sunside and Deep-Cold suits;
the Void Shell and Debris Screen block micrometeoroids), `suitExtraSlots`, `suitCanCross` (walk.ts: a flier crosses
open space), `stepSuit` (step.ts, every tick).

**Air** (Void Life Support, 300 s + 60 s reserve; the first tank comes full): drains 1 a second while it is the only
seal an active hazard has (no carried Pressure Suit, tech or filter) or in void flight; refills 20 a second at a
habitat, within 40 studs of a Launch Pad or on the yard's hub deck, 5 a second anywhere with air. Notes at 50%, the
reserve and 10 s.

**Flight** (Client/Suit stepFlight as a height): thrust climbs at `climb` to the `ceiling` (studs over the ground or
the deck line), letting go glides down at `fall` (the pack still draws `glideKW`), out of power it falls at the world's
gravity (g x 20 studs/s^2). In open space (the Sun's yard, worlds under 0.5 m/s^2) a Vector Drive flies 3-axis at 110
studs/s and holds station when you stop; letting go over a deck lands you. `suitSpeed` gives the game the pace (flight
studs/s, servo bonus). On a deck world a player over open space with no flight falls; past the fall line (60 studs on
Venus, 120 in the yard) a charged Lifeline Burner fires by itself.

**Abilities**: Blink Jets (60 kJ, 36 studs, 2.5 s), Arc Collar (80 kJ, 50 EMP within 14 studs, 6 s), Deposit Sounder /
Void Scanner (marks deposits, rare nodes, statues; the scanner also hostiles and landmarks), Recall Beacon (300 kJ,
stand still 3 s within 8 studs and unhurt, then to this world's Launch Pad front or landing site; 90 s), Lifeline
Burner (its own charge: 1.5 s channel, 120 s recharge; to a habitat > the Launch Pad > the nearest deck (not when out of
air) > the landing site, pushed clear of buildings; automatic on a fall, out of air, or a flat suit falling in open
space). **Weapons** (one target scan a tick, hostiles within the longest range + 10): drones (nearest, every x 0.9-1.1),
lenses (nearest), the coilgun (toughest, a Coilgun Slug from the backpack a shot, splash), the lance (toughest, x
bossMult on bosses), the Swarm Rack (one missile per target, toughest first, splash), the Debris Screen (nearest
non-boss). **Bot Cradle**: every 0.5 s (1.5 s when idle) a free bot takes the nearest ghost you can pay for, else a
building or a tree / rock marked for deconstruction, within range: 15 kJ, the job lands after the flight. **Respawn**:
flight, recall and burns end; energy back to at least 25% and the air tank full, at most once every 120 s.

**Views**: `suitView` (everything the window and the HUD card show), `suitFits` (the ghost preview), `suitSpeed`,
`suitHas`, `suitUnlocked` (the tech, or a frame owned or worn), `sunFactor` / `wingFactor` / `gfac` / `suitGeo`.

**UI** (`src/ui/windows/suit.ts`): the Suit window (U, or the grid button with the tools): the frame and its
readouts, the grid (pick a backpack module, click a cell; click a fitted module for Move / Turn (R) / Switch / Take out
(Delete)), the backpack's frames and modules, the last ping. The HUD card over the vitals: energy, deflector, air, the
state line and ability buttons with cooldowns. Keys (game.ts): hold Shift alone to fly, Q dash, V pulse (the mech's
ability while piloting), N ping, Y Lifeline burn.

## Versus (versusdefs.ts, versuslogic.ts, versus.ts, raid.ts, alliancedefs.ts, alliancelogic.ts)

The endgame PvP mode (the source's Services/Versus, Services/Raid, Shared/VersusLogic and Alliance Wars). The service
side, the API and the deploy are in docs/ZENITH_VERSUS.md. Versus unlocks with the Sun track's last chapter
(`sun.5`) and a Zenith.net account at least 30 days old.

**The save's side** (`state.versus`, created on first use):
- `versus` commands (`optin`, `optout` with a 24 h notice, `upgrade` (Stellar Upgrades bought with items from Earth's
  storehouse only), `equip` (cosmetics)).
- `vsCard` / `vsSnapshot` (the public card, and the defender snapshot the service keeps: the arena from the home area's
  buildings within the raid radius, the store, techs, levels, upgrades, fleet stock, sails), `vsPower` / `vsScore`.
- `vsKit`: the raider's kit, from max HP, armour worn, the best weapon, the best throw and heal in the bag, and the suit's
  deflector.
- Launching (`vsPrepareLaunch`: one Transfer Rocket and the Hangar's loadout are taken and refunded if the launch
  fails, `vsRaidStarted`, `vsRaidEnded`) and the ledger (`vsSync` applies each entry id once: a ring of 200 ids,
  saved before the service may drop them).
- Tribute while conquered (paced on the vassal's own play time) and the season / XP log.
- Everything the save sends (finishes, settles, tribute) waits in `versus.outbox` until the service acknowledges it.
- The sim never reads the clock: commands carry `now` (unix seconds) and `vsNow` counts sim ticks since the last sync.

**The raid** (`RaidSim`): a self-contained, deterministic state machine stepped at 5 Hz from an input log
(`[tick, side, slot, code, a?, b?]`; codes MOVE, FIRE, THROW, HEAL, PILOT, RETREAT, JOIN, LEAVE).
- **Arena.** Studs, the core storehouse at (0, 0), the drop pod at z = +560, a 450-stud radius. It holds up to 3 vaults
  (the core + 2 storehouses), up to 40 defences (Watchtower if manned, Tesla, coilgun, sonic, EMP mine, shield dome,
  firing at 12% of their creature damage, +25% when the defender is online), Sentry Drones (2 + Sentinel Bay) and up
  to 2 hangar mechs as guards, the defender's defence sails striking from the sky, and up to 120 props.
- **Raiders.** 2 lives each, respawning at the pod. The raider's Hangar fleet (`FleetRun`) drops from the pod and the
  attack swarm strikes back.
- **Phases.** A 14 s approach (live: a 60 s `lobby` while the defender gets ready), then up to 480 s.
- **Result.** Win (every vault breached), partial, or fail (wiped / retreated / timed out); the result carries a
  state hash every second.
- **Live raids.** The defender plays too (3 lives at the core; PvP damage x0.5).
- **Replay.** `RaidSim.replay(db, plan, log)` gives the same outcome and hash anywhere: the raider's game, a live
  raid's other side in lockstep (src/game/versus.ts), and the Versus service's check. `botInputs` is the assist
  (key B) and the test bot.

**Versus deviations from the source:**
- V1. **Every save is the player's own file**, so the service does every cross-player write (ledger entries) and
  replays each raid; the source's game server wrote other players' data directly under its save lock.
- V2. **The arena is a separate 2D state machine** (not the home map): raids never damage the defender's buildings
  (the source's raids didn't either; they were in a rebuilt copy) and the raider's body is "away" during a raid.
- V3. **Raids are on the home area (Earth) only**: loot, tribute and upgrade costs use Earth's store, as in the
  source.
- V4. **Live raids are 1-v-1**: the defender's game accepts automatically when live defence is on and hosts the
  lockstep; crews (`RAID.party` 4) are in the sim, not in the game's launch flow.
- V5. **Disputes**: a live host that drops the raider's inputs has its raid called off and refunded (the source's
  server was trusted).
- V6. **Abandoned raids** (a game closed mid-raid) are closed by the service after the lock with an empty log: a
  failed async raid or a called-off live raid; the ledger entry that settles it brings the body and the fleet home.
- V7. **The phase before a live fight** is named `lobby` (the source's "window").

## Store perks (perks.ts)

What the account's purchases do in the sim. The source's Services/Store hooks were `St.extraSlots`, `St.craftMult`,
`St.modBonus` and `St.logbookPages`. The store itself is docs/STORE.md. The sim never sees money, receipts or accounts.

- **Where they come from.** `state.perks` (absent = none) is set by the game with the `perks` command
  (`{ type: 'perks', perks: StorePerks | null }`). The game's store link (src/game/store.ts) sends it from the
  signed-in account's entitlements on start, on every new or loaded world, and whenever the entitlements change.
  `setPerks` clamps every field.
- **`bag`** (Explorer's Haversack): +8 backpack slots (`bagSlots`).
- **`boost` / `craft`** (Workshop Boost):
  - hand-crafting progress x1.5 while `boost` (ticks) runs;
  - `stepPerks` counts it down one per tick and says when it runs out.
- **`research`** (Starward Guild): +0.10, added to a lab's speed like the research modifier.
- **`pages`** (Blueprint Logbook+ 250; Guild +100): the personal logbook's page cap (base 60). The character budget
  is `pages x 5000` or the old 300 000, whichever is larger. Pages over a lapsed cap are kept.
- **Versus-off** (`perksOff`: `versus.on` or a raid in progress):
  - `bag`, `boost` and `research` are off. The boost clock pauses.
  - The bag is never emptied: an over-full bag just takes no new stacks.
  - `vsKit` cuts the throws and heals to what the base bag holds (`kitCap`).
  - Power, score, card and snapshot read nothing here.
  - tests/store_versus.test.ts checks that power, score, card, snapshot and kit are identical with and without
    purchases.
- **Save version 5.** It adds `perks`. A version 4 save loads with none; the game sets them on load. Nothing moves.
- **Determinism.** Perks only change through the command, and `stepPerks` is plain tick counting.

## Deliberate deviations from the source

1. **Workers optional by default** (above). `workers: 'required'` restores the source.
2. **Reach is not enforced by default** (`enforceReach: false`): the source checks a 70-stud build reach, the
   interact range for gathering and 24 studs for experiments. With it on, the same distances are checked against
   `state.player.x/z` (cells; move with `movePlayer`).
3. **The storehouse is always near** (`storeAlwaysNear: true`): the source lets you use the store anywhere in the
   same region; a wave-1 map is one region. With it off, `Config.STORE_RANGE` from the storehouse applies.
4. **Objectives the sim can't observe** (reach a landmark, revive, defeat, wake) complete when their chapter
   starts (`externalObjectives: 'auto'`; a `revive` recruits the character, a `wake` adds villagers). `'manual'`
   leaves them to `completeObjective`. Since space part 1 the sim counts `travel`, `launch`, `land`, `deliver`,
   `botbuild`, `deconstruct` and `project` itself, and since space part 2 `route` (the cargo routes into a world, as
   the source's Story stateValue: a route objective goes back down when its route is closed).
5. **Deterministic order**: buildings step in placement order, and wherever the source iterated a Luau hash table
   (fuel items, output round-robin, characters, tracks, stores) the sim iterates sorted keys. The source's order there
   is unspecified, so behaviour within a tick can differ in ties; throughput is unchanged.
6. **Seeded RNG** in the state (mulberry32) instead of `math.random`; storms and expedition finds are drawn from it,
   and storms are scheduled on the tick counter, not `os.clock()`.
7. **Terrain is cell tags**, not Roblox terrain and instances: `needs` counts tagged cells (forest / brush / water /
   deposit) instead of trees and bushes around the site, and there is no ground-height or slope check.
8. **Maps**: one home world (`Config.WORLD` = earth) on a grid from ASCII or from an original seeded island
   generator, not the source's hand-built regions and WorldGen landmarks. Node amounts and tool rules are the
   source's. Easy's extra nodes (`difficulty.EXTRA`) are not spawned.
9. **Saves keep transient values** (belt progress, power satisfaction, fuel burn, machine / lab progress) so a load
   continues identically; the source resets some of them on load. Render-only fields were added to buildings:
   `tok` (stable item token), `from` (entry side), `tele` (came through an underground), `dropAt` (inserter drop
   tick).
10. **Gathering is instant** per command (the source's `GATHER_HOLD` is a client prompt hold).
11. **Experiments use up only the first item** (`a`), as the source does; kept on purpose and noted here.
12. **`tier_too_low` / `waiting_storm`** are a `note` on an `idle` status rather than separate statuses.
13. **The story check** runs once a second and on every counted event, instead of on the source's service signals.
14. **Cutscenes are text**: the sim emits `cine` for a chapter's intro / outro and discovery shorts (marked in
    `story.seen`); the UI plays their say / caption / title beats as a dialogue box. No camera rigs, actors or voice;
    the UI emits typed audio hooks (`GameApi` `audio` event) where sound would go.
15. **Actives**: the ones that act on the factory, and with survival on the fighting and healing ones, are
    implemented (above); scouting, shop and travel actives refuse.
16. **Bosses wait at their arena** (the map's places for the source's landmarks) until their chapter's fight and walk
    back there if led away; raiders march on the camp (so palisades and towers meet them) rather than wandering
    round the village, and every raider killed counts toward a `defeat raider` objective.
17. **Defences load from their own slots first**: inserters and drones fill a turret's ammo or a mine's battery;
    only then does it draw from the storehouse (the source draws from the store).
18. **One machine pilot**: the pilot mans every station of a machine, the other seats' weapons at half damage (the
    source's CrewStandIn for a lone player). Hornet swarms, grapples, sonar and dives answer "Not available in this
    version yet"; an exo suit gives no extra carry slots. A machine's speed scales the edition's walk relative to the
    source's 16 studs/s. The Weak-Point Scan's 250-stud reveal markers are not drawn (its x1.5 damage is).
19. **Respawn** is 5 s (Roblox's default respawn time) at Travel.respawnPoint's place on the area the player fell on.
20. **No intro cine wait** before a boss fight, a charge stops at walls, and the restone statue stands near the camp.
21. **Combat off the home area** (space part 2): creatures on an area the player is not on are frozen (the source runs
    every world at once; here only the player's area's map is loaded), their telegraphs fizzle and turrets there hold
    fire; a decoy beacon is gone when the player leaves its area; raid waves and prey spawn only while the player is on
    the home area, and lions left on an area the player is not on are gone at dawn without a word. Distances and speeds use the home scale on every
    area (as the player's walk does), so a planet's 20-stud cells make fights there look smaller. A boss of an old save
    standing at a home stand-in site whose landmark is now on another area (Corve, Halden) leaves the home map and
    waits at its real landmark with full health. A landmark in a lake or open space puts its boss on the nearest dry
    cell within 40. Statues and their sites are made, and re-stoned statues put up, when the player is on the home
    area. The raid fleet's load governor is fixed at level 0 (no server load to measure) and its wire buffer and
    hitboxes are not ported; it flies in Versus raids (`raid.ts` runs `FleetRun` inside the arena, see "Versus"), a
    fleet's upkeep runs on sim seconds without the source's 300 s ledger wait, and report indexes are 0-based.
22. **Region maps are 128 x 128 cells** (4 studs per cell at the home scale; the regions' squares are 1280-2000 studs,
    so a region cell covers 10-16 studs) and node counts are 0.6x the region lists; the home area keeps its wave-1
    map. Raids march on the home camp; combat runs on every area (deviation 21) and pauses at sea and in flight.
23. **The helm and the stick are sim commands** stepped at the tick rate (the source moves the ship and the rocket on
    the pilot's client and the server checks them). One pilot: the crew roles (Navigator, Engineer, Gunner) are not
    split. The voyage lane has its own seeded RNG; a missed gate puts the ship back before the gate.
24. **Quick trips are instant** (the fade is the UI's); balloon hops land on this edition's home map (its camp, deposits,
    coast and lake stand for the source island's landmarks); deliveries
    count on entering the landmark circle with the items; Shipping Dock harbours sail from the area's own harbour
    point. Cargo by rocket is not in part 1: the Moon store fills by radio, bots and the slipway (space part 2 ports it:
    spaceops.ts).
25. **Terraform trips are timed**, not flown by visible bots.
26. **Planet maps are 128 x 128 cells** too (a planet's square is 2520-2920 studs, so a cell covers about 20 studs) with
    no terrain height: craters, scarps, dunes and maria are material tags; Venus' and the yard's decks keep at least
    16 cells (hub) / 8 cells (others) so there is room to build at this scale; deposits ignore `richness`.
27. **World trips use up a Transfer Rocket** as the source's Travel does (part 1 did not take one for the Moon).
28. **Hazards tick once a second** with dt = 1 (the source's heartbeat dt sums the same); the toast clock is sim time.
29. **Cargo, routes and the Orbital Dispatch run on sim seconds** (the source: the server clock); requests, worlds and
    items iterate in a fixed order (world order, then item id). "Visited" worlds (the dispatch's and the logistics
    beam's sources) are home, the planets of every visited area and every flown world. The Sun's yard shares Mercury's
    store, so the dispatch and the beam never serve one of the two from the other.
30. **The Dyson swarm's defence strikes the raiders and Grey Tide units on the player's area**, the only area whose
    creatures move (in a Versus raid the defender's defence sails and the raider's attack swarm strike inside the arena
    instead: `raid.ts`). Its logistics run every 5 s exactly (the
    source's 2 s loop made it every 6 s); Power Receivers read the swarm every tick (the source cached it for 2 s).
    The swarm's strikes draw from their own seeded stream (`space.dyson.rng`).
31. **The Observatory is single player**: the rival systems are derived from this kingdom on every look (each tech and
    building kept or dropped by a hash of `space.obs.seed`), so they grow with the player; their outlines are their
    kept buildings (the source's Studio rivals publish none); "Visits" and visiting in person are not ported (Versus
    raids are the way to another player's base), and the crew is only the player.
32. **ORRERY's logistics** (the finale's every-building logistics without hubs: Services/Logistics ORRERY_MOVES) are not
    ported yet; its automatic Orbital Dispatch requests are.
33. **The Starward Suit steps every sim tick** (5 Hz) where the source's loop runs at 4 Hz, with the same per-second
    rates; its clocks are sim seconds.
34. **Suit flight is a height over the flat map**: thrust, glide and falls change a number (studs over the ground or
    the deck line) the way the source's client flight moves the character; the game walks the player at the pack's
    speed (fly / 16 x the walk). A flier crosses the open space of the deck worlds but not water, buildings or the map
    edge, and can't drift out of the world (the Lifeline's "drifting out" never fires). Falling with no charged
    Lifeline Burner ends 500 studs down (Roblox's destroy height): a black-out, or back at the landing site with
    survival off. The below-deck zone (Venus' furnace) is a height in the source: a flier no more than 20 studs under
    the deck line is above it; a walker on an open-space cell is in it.
35. **No flight anti-cheat**: the source's server sampler, strikes and thruster lock (`lockUntil`) are not needed in a
    single-player sim (the field exists, nothing sets it).
36. **Void Life Support's "asked" mark**: the source drains the air after Survival asked the suit for a Pressure Suit in
    the last 2.5 s; here `suitProtects` is a pure question (views call it) and `stepSuit` checks the same condition
    itself (an active damaging hazard the life support covers, with no carried suit, tech, filter or block for it).
37. **Suit distances**: buildings and creatures at Config.CELL studs per cell (the combat scale); the deck line, the
    yard's hub deck and the sounder at the area's studs per cell.
38. **Suit weapons fire from the player** (escort drones are not separate bodies: `shot` events from the player); drone
    timing uses the suit's own seeded stream (`space.suit.rng`). The Bot Cradle's jobs use `ghostBuild` (backpack, or
    the store when near), refund removed buildings to the backpack and put harvested nodes there.
39. **Blink Jets move the player in the sim** (up to 36 studs, stopping before water, solid buildings and the map edge;
    open space only while flying); with no direction the dash goes the way you last moved.
40. **The sounder's marks** are listed in the Suit window for 60 s (no minimap markers yet); its toast is a sim note.
    Mag Clamps and the Headlamp only draw power (nothing floats away at this scale; no night light yet); the suit's
    look, its EVA layer, drones and flames are not drawn yet. Cinematics are not a busy reason; Versus raids run in
    their own arena, where the suit adds its deflector to the raider's kit. Flight is Shift held on its own (the source's held jump; Space pauses here); Recall is a button, as in the
    source.
41. **Planet terrain is drawn flat** (render only): the source's planet heights are painted. `mat:<key>` patches use
    the world's material colours (WORLDS colors, then the terrain pair, then the home WorldGen or engine defaults; land
    capped at 45% saturation by the art direction). Crater bowls are shaded (near wall dark, far wall and rim lit) and
    Mercury's night and day sides are tinted either side of the terminator.
42. **The sky past the map edge** (render only): the Moon and the planets fade into their sky (the haze at the
    horizon, stars, the body from Planets `sky.inSky` hung past the north edge) instead of the source's skybox; the
    Moon's edge was dark water in part 1. Venus' decks and the yard float over the void: Venus' cloud sea drifting far
    below, and open space with the Sun's glare, are drawn under them. The minimap shows the same sky past the edge.
43. **Colony Platforms draw as one floor**: touching platforms join into one deck with the trim round its outline
    (the source places a deck part per platform); the platform sprite is only the build ghost. Platforms are kept out
    of the building sort and the occupancy grid, and are picked after buildings.
44. **The Dyson swarm is a picture**: glints on orbits round the yard's Sun, 8 to 520 of them as `units / max` grows,
    coloured by the allocation; a complete swarm is a shell. Other skies show a faint band once `units > 0`. The
    source builds 3D collectors.
45. **Rockets per tier** in the launch and lane views are drawn from ROCKETS (shell, glow, trim; the scale capped at
    1.5x on screen); the Warpship gets its warp ring and warp streaks; the destination grows in its own colours.
46. **Plumes and ambience are particles** (render only): Europa's vapour, Triton's geysers (erupting in the vents
    hazard's window of the sim-seconds cycle, as the hazard does), Mars' dust (thicker during the storm hazard),
    Venus' acid, Titan's haze; thinned when reduce motion is on.

## Logistics: Drone Hubs, Roboports, blueprints, ghosts (the source's Services/Logistics and Services/Roboports)

- **Drone Hub** (flag `logistics`, arc 8): `drones = (def.drones or 8) + 4 x (lvl - 1) + mods.drones`, reach
  `(def.range or 24) + 4 x (lvl - 1) + mods.droneRange` cells (Chebyshev, footprint centre to centre). A building is
  served by the hub that reaches it first in sorted order, or by a Roboport network (`hub.rnet`, key `net:<root>`)
  when that network's nearest port is nearer. Each second a hub has `floor(drones x 1.5 x (1 + droneSpeed) x sat +
  carry)` moves, shared round its list (1-based round robin): outputs to the store (heavy items stay), machine inputs
  up to `min(accepts, 2 x need - have)`, lab kits of the current research up to 4, the best-stocked fuel into fuelled
  generators. At most 12 `drone` fx events a second a world.
- **Roboports** (flag `construction`, arc 10): networks are Roboports on one world whose logistic squares touch
  (union-find, root = lowest uid); robots dock in their roboport (`construction_bot` / `logistic_bot` items put in,
  or pulled from the store up to the target at 5 a second), fly jobs whose legs are data (`ghost_crate`,
  `ghost_store`, `decon`, `decon_node`, `fill`), charge on pads (4 + level - 1, 30 kW each while charging, added to
  the port's power draw) and land back. Speeds 16 / 14 studs/s, battery range 1200 studs, minimum charge 0.2.
  Construction robots build ghosts from the store or a covered Bot Crate and take marked buildings / nodes down into a
  Bot Crate or the store; logistic robots keep Request Crates stocked and fill machines a network serves.
- **Blueprints** (flag from the Blueprint Logbook, arc 2, or Construction Bots): copy / cut an area to the clipboard,
  save it to the Dawnhold library (40 pages) or my logbook (60 pages, 300,000 characters), stamp with 4 turns and a
  mirror, rename, books, duplicate, export / import `DSBP1:` share codes (the source's checksum and error texts),
  at most 400 buildings a blueprint and 4000 ghosts. Ghosts keep recipes (if researched and the machine runs them),
  filters and limits. A ghost is built by hand from the backpack (click it, or Shift+E for every ghost within 40
  studs) or by construction robots; a building placed over a ghost fulfils it.
- **Specials**: Market `sell(item, n)` pays `floor(value x n x (1 + mods.market))` Sols (Felix, Marlow, Tamar,
  Capitalism and Cola add to `market`); the Expedition Camp (production.ts); the Radio Tower makes the store near
  anywhere on its world once Telephone (`remote_store`) is researched; the Clinic heals every 2 s within 40 studs
  (`heal` event); lamps draw power, and `lightsView` / `nightLevel` give the game what it needs to light them; the
  Lightning Rod's recipes run during storms (production.ts). The Shipping Dock is the source's travel board (Sea /
  Travel): sailing is out of scope, so it only reports a power status.

Logistics deviations:

1. **Undo** (`apply(w, { type: 'undo' })`, Ctrl+Z in the game) is a port addition: the last 50 build actions (place,
   pick up, rotate, ghosts, stamps, cut, decon marks, hand-built ghosts) are reverted in reverse order; it refuses
   ("Couldn't undo X: something changed there") when the world moved on.
2. **Drones are presentation**: as in the source, the sim only emits `drone` events; the game flies them on sim time
   (`src/game/logistics.ts`), and draws robots from their flights in the state (`robotsView`), so both are
   deterministic. Robots and their jobs live in the save, so a load continues tick-identically mid-flight.
3. **Construction is unreachable on Earth** in normal play: `construction_drones` is arc 10 and needs space techs;
   the tests reach it with `debug.research`.
4. **Desc-only bonuses** ("+20% trader" on the Market, "+10% belts" and similar) are not modifiers in the source
   either; only `mods.market` counts. Terraforming, projects and the orrery are space content and stay out.
5. **Text filtering, SharePolicy, permissions and rate limits** (blueprint names, share codes) are skipped: one
   local player.
6. **Market reach** is checked only with `enforceReach: true` (like every reach in this port); otherwise a Market
   anywhere on the player's world will do.
7. **Networks are rebuilt when something changes** (placement, removal, upgrade, range research) instead of on the
   source's 1 s lag; the hub coverage rescan runs every 5 s (`>=`) or at once after a change.
8. **No logistic-bot grant migration** (old Roblox saves only).
9. **Night lighting is a hook**: the game's night grade and lamp light are off by default (ART_DIRECTION 11 only
   grades night if a day-night cycle ships); `?night=1` or `api.logistics.nightLighting = true` turns them on.

## Not simulated in wave 1 (data kept, extension points marked in code)

- **Terraform bots** (`tbay`): they draw power and show `working` / `no_power`; terraforming is space content.
- **Space part 2**: the planets beyond the Moon, platforms (`platform` kind refuses placement with "Not available in
  this version"), the other `project` kinds (the Lunar Slipway is ported), the Warpship. (The Starward Suit is ported: see "Space part 2: the Starward Suit". The Dyson
  swarm, Power Receivers, cargo and the Observatory are ported: see "Space part 2: interplanetary logistics".)
  `state.stores` is keyed by world and every building carries `world`, ready for more worlds.
- **Versus** is ported (see "Versus"), but it needs the Versus service: the local node for development, Zenith.net
  once the lead deploys it (docs/ZENITH_VERSUS.md). Raid crews (up to 4 raiders) are in `RaidSim` but the game only
  launches solo raids and 1-v-1 live raids. Combat on every world is ported (see "Survival and combat").
  Buildings take no damage (the source's home-world combat never damages them either).
- **Economy**: Sols are earned from chapters and the Market and buy Shop characters; no Robux products or paid boosts.
- **Landmarks and regions**: reaching a landmark is external (deviation 4); the home area's statues and boss sites are
  placed by `statues.ts`; elsewhere bosses wait at their area's landmarks (`bossArena`).
- **Multiplayer permissions** (`Config.PERMS`): one player.

## Tests

`npm test` (vitest, headless): belts (`tests/belts.test.ts`: throughput per tier equals `SIM_HZ / ticks`, travel
time, item tokens / positions, unloaders, splitters, undergrounds, extractors), inserters (`inserters.test.ts`:
chest -> inserter -> workbench -> inserter -> chest, swing timing and arm angle, belt pick-up of accepted items only,
storehouse sources and filters, lab and generator limits), power (`power.test.ts`: unpowered, poles + fuelled engine,
fuel lasting `kJ / gen / load`, brown-out scaling, removal, required workers), research (`research.test.ts`: kits from
the store, units and timing, unlocks, prerequisite queue, two labs, hidden / locked / discoveries, tier limits,
difficulty recheck), save / load (`save.test.ts`: round trip and identical continuation), the arc 1 start scenario
(`scenario.test.ts`: empty generated map -> gather -> rope -> Research Bench -> Primitive Notes -> Stone Tools, story
chapters 1.1 and 1.2, determinism), placement / terrain / crafting / manual objectives (`placement.test.ts`), the
headless guard (`headless.test.ts`), people (`people.test.ts`: bonuses by facility and level, villagers, refusals,
synergies, the Shop, away chapters, XP and levels, actives, cutscene events), the Guide (`guide.test.ts`, above),
the crowd's pathing (`crowd.test.ts`) and logistics (`logistics.test.ts`: the share-code codec and transform, the
Blueprint Logbook flow (copy, paste, rotate, hand-build, sweep, cut + undo, libraries), Drone Hub moves, reach,
power and labs, Roboports docking, building ghosts from the store, deconstruction into a Bot Crate, Request Crates,
charging power, a save mid-flight continuing tick-identically, the Market, the Radio Tower, the Clinic, undo, and
cancelling a merged craft entry), combat (`combat.test.ts`: vitals and eating, weapons and armour, blacking out,
lions at night, prey, the Clinic, combat actives, palisades, the Watchtower, EMP mines, coilgun ammo, raids, Orrin
and Søren, statues, the stone pulse and the dome, wardens and decoys, the Atlas, the Lancer rover and the exo,
determinism and a save round trip), combat on every world (`combat_space.test.ts`: the Custodian at moon_base and
its defeat, a planet boss on its planet only, Corve in Cinderkeep and an old save's stand-in, Wynn coming to the
player, a planet chapter's units on its planet with every kill counted, nothing hostile at home from a planet chapter,
lions on the other Earth regions, hits, blacking out and waking on Mars and in India, decoys, save round trips and
determinism), the raid fleet (`fleet.test.ts`: unit stats and tiers, the validate notes and caps, stock / take /
restore, repairs, embark / settleHome / recall, reports, a save round trip, counters and stuns, deploy caps, drops,
marching and guards, piloting and the report, determinism, the Colossus's stand-in damage, Solar Lance and scan),
interplanetary logistics (`spaceops.test.ts`: rocket capacity and landing time,
a route's timetable, editing and closing routes, story route counting, the Orbital Dispatch and its reserve, ORRERY's
requests, the Interceptors' cut, a save round trip) and the endgame (`dyson.test.ts`: the allocation rules, collectors
counted from every store, Power Receivers on the beam, defence strikes, the logistics beam, Swarm Builder Bots,
completion, a save round trip, the Convergence Lab drawing kits from another world, the Observatory's rivals)
and the Starward Suit (`suit.test.ts`: frames and swaps, grid rules, Sun Film by distance, reactors and cells, air
and refills, the deflector, filters and the EVA kit on Mars and Ceres, cargo pods, thrust, glide and void flight,
the dash, drones and the collar, Recall and the Lifeline Burner, the Bot Cradle, the sounder, a save round trip),
and Versus (`versus.test.ts`: logic, power and bands, loot plans, ledger transforms, opt in / out, upgrades, entries
applied once; `raid.test.ts`: the arena from a snapshot, defences, guards, vaults and results, the fleet and swarms,
domes, live PvP and no-shows, replay determinism; `versus_game.test.ts`: launch / finish / settle on the save;
`versus_server.test.ts`: the service's flows on the in-memory store and HTTP on 127.0.0.1; `versus_link.test.ts`:
the game's link; `alliance.test.ts`: Alliance Wars). `node tools/versus-e2e.mjs` runs two headless games against a
local node (an async raid and a live raid).
`GUIDEBOT_FAR=1 npx vitest run tests/guidebot_far.test.ts` plays the Guide bot
past 2.1 and prints where it stops.
