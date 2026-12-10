// Public API of the headless simulation (no DOM). See docs/SIM.md.
//
//   const w = createWorld({ seed: 7 });              // or { map: [...ascii rows] }
//   place(w, 'workbench', 40, 50, 0); setRecipe(w, uid, 'primitive_notes');
//   step(w);                                          // one tick = 1 / SIM_HZ s
//   renderSnapshot(w)                                 // belt items + inserter arms for interpolation
//   const save = saveToJson(w); const w2 = loadFromJson(save);

export { createWorld, deserialize, loadFromJson, saveToJson, serialize, type SaveFile } from './create';
export { step, stepSeconds } from './step';
export { apply, debug, movePlayer, setDifficulty, storePut, storeTakeCmd as storeTake, type Command } from './commands';
export {
  canPlace, getBuilding, insert, place, remove, rotate, setFilter, setLimit, setRecipe, take, upgrade, upgradeCost,
  accepts, countBuilt, recipeUnlocked,
} from './buildings';
export { cancelCraft, craft, fillWater, gather, nodeAtCell } from './crafting';
export {
  chooseResearch as startResearch, unqueueResearch, experiment, techState, techUnits, revealedTechs, missingFor,
  costMult, discover,
} from './research';
export {
  abilityBlock, assign, bonusAt, buyBlock, buyChar, charPrice, recruit, useAbility,
} from './people';
export {
  checkGuide, compass, currentLine, extractorFor, factorySummary, findLabel, findTarget, firstOpenObjective, guideOn, hiddenByTree, landRegion,
  haveAll, lineState, makeRecipe, nextStep, plan as guidePlan, talkLine, techHow, whereText, EDITION,
  type GuideAct, type GuideMode, type GuidePanel, type GuideStep, type GuideTarget, type PlanStep,
} from './guide';
export { activeChapters, awayChars, chapterWorld, COMBAT_KINDS, completeObjective, OBSERVABLE_KINDS, tracked } from './story';
export {
  attack, armorOf, bestWeapon, combatOn, damageCreature, damagePlayer, healPlayer, hostilesNear, isDead, isStone, maxHp,
  petrify, reachFor, spawnPoint, throwItem, useItem, wear, walkBonus,
} from './combat';
export { bossAlive, defeatHere, enemyDef, populate, solidCell, spawnRaid } from './creatures';
export { ammoFor, defenseView, isDefense, rearm } from './defenses';
export { revive, reviveBlock, standingStatues, statueFor, statueOpen } from './statues';
export { combatView, enemyName, type CombatView, type CreatureView } from './combatview';
export { cureMech, deploy, enter, exitMech, fire, hangarOf, hangarView, mechAbility, mechBlocked, mechSpeed, piloted, recall, repairCost, repairMech, stowMech, vehicleDef } from './mechs';
export * as CombatDefs from './combatdefs';
export { mods, hasFlag, workerBonus } from './mods';
export { available, bagCount, storeCount } from './inventory';
export {
  bagView, beltItems, buildingCenter, buildingViews, cellInfo, charsView, craftView, drainEvents, inserterArms,
  machineInfo, modsView, nodesView, powerView, previewPlace, renderSnapshot, statsView, storeView, storyView, techMissing,
  techView, type ArmView, type BeltItemView, type BuildingView, type CellView, type TechView,
} from './views';
export {
  bpList, bpOn, crateInfo, getBp, ghostAt, ghostIdAt, ghostPos, MAX_GHOSTS, NEAR_RANGE, type BpListEntry, type CopyResult,
  type ImportResult, type Lib, type NearResult, type PlaceResult,
} from './ghosts';
export { hubDrones, hubRange, isDroneHub, servedBy } from './drones';
export {
  isPort, netsView, portInfo, robotsView, targetOf, MAX_CHARGE, MIN_CHARGE, type BotKind, type NetSummary, type PortInfo,
  type RobotView,
} from './robots';
export {
  deconView, ghostsView, isNight, lightsView, logisticsView, nightLevel, portsView, rangeOf, rangesView,
  type GhostView, type LogisticsView, type RangeView,
} from './logiview';
export { nearKind, sell, sellPrice } from './specials';
export { beginUndoGroup, endUndoGroup, undo, undoCount } from './undo';
export * as Blueprint from './blueprint';
export { generateMap, mapFromAscii, DEFAULT_LEGEND, type MapSpec, type LegendEntry, type GenerateOptions } from './map';
export { charLevel, footprint, techTier, type GameDb } from './db';
export { DEFAULT_SETTINGS, DIRS, isWater, type CreateWorldOptions, type World, type StatsView } from './world';
export type * from './types';
// sailing + space part 1
export {
  AREA_CELLS, areaInfo, areaInfos, areaLandmarks, areaMap, areaNodes, areaOfRegion, arrivalCell, enterArea, ensureArea, MOON,
  regionOfArea, visitedAreas, WRECK_KIND, WRECK_LOOT, type AreaInfo, type AreaLandmark,
} from './areas';
export {
  bearing, chartLand, harbourOf, helm, launchSite, LANDFALL, lodestar, maskLand, nextWaypoint, noGo, point16, portOf, putBack, regionNear,
  route, sail, sailGate, seaView, toLatLon, toWorld, travelState, type Waypoint,
} from './sea';
export { travel, travelOptions, worldSeconds, type TravelOption } from './travel';
export { abortFlight, launch, launchGate, laneOf, legOf, rocketOf, steer, voyageView, type Lane, type LegSpec, type RocketSpec } from './voyage';
export { DESIGNS, projectOf, setDesign, terraformPool, type Design } from './projects';
export { mapOf, planetOf } from './world';
export { SAVE_VERSION, migrate } from './create';
