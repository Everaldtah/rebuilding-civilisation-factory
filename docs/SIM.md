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
| `combatview.ts` | read-only views for the renderer and UI: `combatView`, `enemyName` |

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
  | { type: 'repairMech'; bay; index } | { type: 'stowMech'; bay; index } | { type: 'cureMech'; vid? };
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

`saveToJson(w)` writes `{ format: 'rc-factory-save', version: 1, state }`. `loadFromJson(json)` rebuilds the runtime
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
  At 0 hp you black out, drop nothing, and wake after 5 s at the storehouse with hunger back to at least 50.
- **Fighting**: `attack` uses the best weapon anywhere in the backpack (`bestWeapon`; a fist does 6), 0.55 s between
  swings; `throw` hits everything within 12 studs of the point. Damage types meet each enemy's `resist`.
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
- **Story objectives**: `defeat`, `revive` and `wake` are tracked (`COMBAT_KINDS`): bosses wait at their arena
  until the chapter's fight, a kill counts toward `defeat`, a revival toward `revive` / `wake`. The Guide plans them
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

**Extension points for part 2** (typed, refused with "Later: that course opens in a later update" /
"Not available in this version"): the other planets' legs in `launchGate`, platforms (`platform` kind), the Warpship,
the Dyson swarm categories, the Observatory, tube terminals, cargo rockets, suit modules (the Starward Suit grid is
an arc 11 / Mars tech) and per-planet hazards (`Regions.MOON.hazards` is empty: the Moon needs no carried suit).

## Deliberate deviations from the source

1. **Workers optional by default** (above). `workers: 'required'` restores the source.
2. **Reach is not enforced by default** (`enforceReach: false`): the source checks a 70-stud build reach, the
   interact range for gathering and 24 studs for experiments. With it on, the same distances are checked against
   `state.player.x/z` (cells; move with `movePlayer`).
3. **The storehouse is always near** (`storeAlwaysNear: true`): the source lets you use the store anywhere in the
   same region; a wave-1 map is one region. With it off, `Config.STORE_RANGE` from the storehouse applies.
4. **Objectives the sim can't observe** (reach a landmark, revive, defeat, wake, route) complete when their chapter
   starts (`externalObjectives: 'auto'`; a `revive` recruits the character, a `wake` adds villagers). `'manual'`
   leaves them to `completeObjective`. Since space part 1 the sim counts `travel`, `launch`, `land`, `deliver`,
   `botbuild`, `deconstruct` and `project` itself.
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
18. **One machine pilot**: the pilot mans every station of a machine. Hornet swarms, grapples, sonar, dives, scans and
    the solar lance answer "Not available in this version yet"; an exo suit gives no extra carry slots. A machine's
    speed scales the edition's walk relative to the source's 16 studs/s.
19. **Respawn** is 5 s at the storehouse (Roblox's default respawn time at the camp's spawn).
20. **No intro cine wait** before a boss fight, a charge stops at walls, and the restone statue stands near the camp.
21. **Off-world bosses** (the Custodian on the Moon, the planet bosses) and the space raid fleet are typed extension
    points only: their chapters stay external (deviation 4).
22. **Region maps are 128 x 128 cells** (4 studs per cell at the home scale; the regions' squares are 1280-2000 studs,
    so a region cell covers 10-16 studs) and node counts are 0.6x the region lists; the home area keeps its wave-1
    map. Combat, raids and bosses stay on the home area (combat pauses abroad, at sea and in flight).
23. **The helm and the stick are sim commands** stepped at the tick rate (the source moves the ship and the rocket on
    the pilot's client and the server checks them). One pilot: the crew roles (Navigator, Engineer, Gunner) are not
    split. The voyage lane has its own seeded RNG; a missed gate puts the ship back before the gate.
24. **Quick trips are instant** (the fade is the UI's); balloon hops and the tube terminal are not ported; deliveries
    count on entering the landmark circle with the items; Shipping Dock harbours sail from the area's own harbour
    point. Cargo by rocket is not in part 1: the Moon store fills by radio, bots and the slipway.
25. **Terraform trips are timed**, not flown by visible bots.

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
  this version"), the other `project` kinds (the Lunar Slipway is ported), the Dyson swarm (power receivers produce
  their nominal output), the Warpship, the Observatory, suit modules.
  `state.stores` is keyed by world and every building carries `world`, ready for more worlds.
- **Off-world combat**: the Custodian and planet bosses, the space raid fleet, Versus raids (combat is paused away from
  the home area; sailing and the Moon are ported: see "Areas, sailing and space part 1").
  Buildings take no damage (the source's home-world combat never damages them either).
- **Economy**: Sols are earned from chapters and the Market and buy Shop characters; no Robux products or paid boosts.
- **Landmarks and regions**: reaching a landmark is external (deviation 4); statues and boss arenas are placed by
  `statues.ts`.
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
determinism and a save round trip). `GUIDEBOT_FAR=1 npx vitest run tests/guidebot_far.test.ts` plays the Guide bot
past 2.1 and prints where it stops.
