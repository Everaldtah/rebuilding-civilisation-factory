// Player commands (the source's State.req actions) as plain objects, so a UI, a replay or a network layer can send
// them: apply(world, cmd) -> Result. Every command is also exported as a function (index.ts).
import {
  getBuilding, insert, place, remove, rotate, setFilter, setLimit, setRecipe, take, upgrade,
} from './buildings';
import { attack, combatOn, cs, damagePlayer, isDead, isStone, petrify, throwItem, useItem, wear } from './combat';
import { cancelCraft, craft, fillWater, gather } from './crafting';
import { spawnAt } from './creatures';
import { rearm } from './defenses';
import { bagAdd, bagCount, bagRoom, bagTake, nearStore, storeAdd, storeCount, storeTake } from './inventory';
import { cureMech, deploy, enter, exitMech, fire, mechAbility, mechBlocked, recall, repairMech, stowMech } from './mechs';
import { fleetLoad, fleetRepair, fleetSeen } from './fleet';
import { markModsDirty } from './mods';
import { assign, buyChar, recruit, useAbility } from './people';
import { chooseResearch, completeTech, experiment, recheckResearch, unqueueResearch } from './research';
import { setBeltItem } from './logistics';
import {
  bpCancel, bpClipSave, bpCopy, bpDelete, bpDup, bpExport, bpImport, bpPlace, bpRename, bpBook, bpSave, deconCancel,
  deconMark, ghostBuild, ghostBuildNear, placeGhost, type Lib,
} from './ghosts';
import { setPortTarget } from './robots';
import { revive } from './statues';
import { sell } from './specials';
import { completeObjective, jumpToChapter, storyCheck } from './story';
import { pushUndo, undo } from './undo';
import { setDesign } from './projects';
import { helm, putBack, sail } from './sea';
import { travel } from './travel';
import { tubeLink, tubeRoute, tubeRouteDelete, tubeRouteEdit, tubeUnlink } from './tubes';
import { abortFlight, buildRocket, launch, steer, warpInstall } from './voyage';
import { suitDash, suitLifeline, suitMove, suitPing, suitPlace, suitPulse, suitRecall, suitTake, suitThrust, suitToggle, suitUnwear, suitWear } from './suit';
import { launchCargo, routeCreate, routeDelete, routeEdit, setRequest } from './spaceops';
import { setAlloc } from './dyson';
import { setObsPrivacy } from './observatory';
import { vsAway, vsEquip, vsOptIn, vsOptOut, vsUpgrade } from './versus';
import { setPerks, type StorePerks } from './perks';
import type { Result } from './types';
import { BELTISH, def, notify, type UndoEntry, type World } from './world';

export type Command =
  | { type: 'place'; id: string; cx: number; cz: number; rot: number }
  | { type: 'remove'; uid: string }
  | { type: 'rotate'; uid: string }
  | { type: 'setRecipe'; uid: string; recipe: string | null }
  | { type: 'setFilter'; uid: string; item: string | null }
  | { type: 'setLimit'; uid: string; n: number | null; item?: string }
  | { type: 'upgrade'; uid: string }
  | { type: 'insert'; uid: string; item?: string | null; n?: number | null }
  | { type: 'take'; uid: string; only?: string | null }
  | { type: 'startResearch'; tech: string }
  | { type: 'unqueueResearch'; tech: string }
  | { type: 'craft'; recipe: string; n?: number }
  | { type: 'cancelCraft'; index: number }
  | { type: 'gather'; node: number }
  | { type: 'fillWater'; cx?: number; cz?: number }
  | { type: 'experiment'; a: string; b: string }
  | { type: 'storePut'; item: string; n: number }
  | { type: 'storeTake'; item: string; n: number }
  | { type: 'assign'; who: string; uid: string | null }
  | { type: 'buyChar'; id: string }
  | { type: 'ability'; id: string }
  | { type: 'movePlayer'; x: number; z: number }
  | { type: 'setDifficulty'; id: string }
  | { type: 'completeObjective'; chapter: string; index: number }
  // ---- logistics (drones.ts, robots.ts, ghosts.ts), the Market, undo
  | { type: 'sell'; item: string; n: number }
  | { type: 'ghost'; id: string; cx: number; cz: number; rot: number }
  | { type: 'ghostBuild'; gid: string }
  | { type: 'ghostBuildNear'; radius?: number }
  | { type: 'bpCopy'; x1: number; z1: number; x2: number; z2: number; cut?: boolean }
  | { type: 'bpSave'; name: string; x1: number; z1: number; x2: number; z2: number; lib?: Lib }
  | { type: 'bpClipSave'; name: string; lib?: Lib }
  | { type: 'bpPlace'; name?: string; lib?: Lib; cx: number; cz: number; rot: number; flip?: boolean }
  | { type: 'bpCancel'; gid?: string }
  | { type: 'bpDelete'; name?: string; lib?: Lib }
  | { type: 'bpRename'; lib: Lib; name: string; to: string }
  | { type: 'bpDup'; lib: Lib; name?: string; toLib?: Lib; newName?: string }
  | { type: 'bpBook'; lib: Lib; name: string; book: string }
  | { type: 'bpExport'; lib: Lib; name?: string }
  | { type: 'bpImport'; code: string; lib?: Lib; name?: string }
  | { type: 'deconMark'; x1: number; z1: number; x2: number; z2: number }
  | { type: 'deconCancel'; x1?: number; z1?: number; x2?: number; z2?: number }
  | { type: 'portTarget'; uid: string; kind: 'construction' | 'logistic'; n: number | null }
  | { type: 'undo' }
  // survival and combat (combat.ts, statues.ts, defenses.ts)
  /** swing the best carried weapon at a creature in reach */
  | { type: 'attack'; id: number }
  /** throw a bomb / dynamite / decoy beacon at a point (cells) */
  | { type: 'throw'; item: string; x: number; z: number }
  /** eat food or apply medicine from the backpack */
  | { type: 'use'; item: string }
  /** wear an outfit from the backpack (null: take it off) */
  | { type: 'wear'; item: string | null }
  /** pour Dawnwater on a statue in reach */
  | { type: 'revive'; statue: string }
  /** re-arm a spent EMP mine with a battery from the backpack */
  | { type: 'rearm'; uid: string }
  // machines (mechs.ts)
  | { type: 'deploy'; bay: string; vehicle: string; index?: number }
  | { type: 'board'; vid: string }
  | { type: 'unboard' }
  | { type: 'fire'; weapon: string; x: number; z: number }
  | { type: 'mechAbility'; id: string }
  | { type: 'recall'; vid?: string }
  | { type: 'repairMech'; bay: string; index: number }
  | { type: 'stowMech'; bay: string; index: number }
  | { type: 'cureMech'; vid?: string }
  // Versus (versus.ts): opt in / out, a Stellar Upgrade, a cosmetic; `now` = unix seconds (the sim never reads the clock)
  | { type: 'versus'; op: 'optin'; now: number; name: string; days?: number }
  | { type: 'versus'; op: 'optout'; now: number; cancel?: boolean }
  | { type: 'versus'; op: 'upgrade'; now: number; id: string }
  | { type: 'versus'; op: 'equip'; kind: string; id?: string }
  // store perks from the account's purchases (perks.ts; set by the game's store link, src/game/store.ts; null = none)
  | { type: 'perks'; perks: StorePerks | null }
  // the raid fleet's Hangar (fleet.ts): a loadout { unit: n }, a repair, the Hangar opened
  | { type: 'fleetLoad'; manifest: Record<string, number> }
  | { type: 'fleetRepair'; unit: string }
  | { type: 'fleetSeen' }
  // sailing + space part 1 (sea.ts, travel.ts, voyage.ts, projects.ts)
  | { type: 'sail'; dest?: string }
  | { type: 'helm'; order?: number; rudder?: number; dest?: string | null }
  | { type: 'putBack' }
  | { type: 'travel'; to: string }
  | { type: 'launch'; to: string }
  | { type: 'steer'; x: number; y: number }
  | { type: 'abortFlight' }
  | { type: 'setDesign'; uid: string; design: string | null; repeat?: boolean }
  // space part 2 (voyage.ts rockets + the Warpship)
  | { type: 'buildRocket'; uid: string }
  | { type: 'warpInstall'; uid: string }
  // the Starward Suit (suit.ts; the source's ("suit", action, ...) requests; grid indices are 0-based)
  | { type: 'suitWear'; id: string }
  | { type: 'suitUnwear' }
  | { type: 'suitPlace'; m: string; x: number; y: number; r?: number }
  | { type: 'suitMove'; i: number; x: number; y: number; r?: number }
  | { type: 'suitTake'; i: number }
  | { type: 'suitToggle'; m: string; on: boolean }
  | { type: 'suitThrust'; on: boolean }
  | { type: 'suitDash'; dx?: number; dz?: number }
  | { type: 'suitPulse' }
  | { type: 'suitPing' }
  | { type: 'suitRecall' }
  | { type: 'suitLifeline' }
  // transit tubes (tubes.ts)
  | { type: 'tubeLink'; uid: string; world: string }
  | { type: 'tubeUnlink'; uid: string }
  | { type: 'tubeRoute'; from: string; to: string; item: string; rate: number }
  | { type: 'tubeRouteEdit'; id: string; rate: number }
  | { type: 'tubeRouteDelete'; id: string }
  // interplanetary logistics, the Dyson swarm, the Observatory (spaceops.ts, dyson.ts, observatory.ts)
  | { type: 'cargoLaunch'; pad: string; to: string; cargo: Record<string, number> }
  | { type: 'routeCreate'; from: string; to: string; item: string; perTrip?: number; ships?: number; ship?: string }
  | { type: 'routeEdit'; id: string; perTrip?: number | null; ships?: number | null }
  | { type: 'routeDelete'; id: string }
  | { type: 'setRequest'; world: string; item: string; min: number | null }
  | { type: 'dysonAlloc'; energy: number; defense: number; logistics: number }
  | { type: 'obsPrivacy'; on: boolean };

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = (error: string): Result<never> => ({ ok: false, error });

/** Requests store_put: backpack -> storehouse. */
export function storePut(w: World, item: string, n: number): Result<number> {
  if (typeof item !== 'string' || !Number.isFinite(n) || n < 1) return fail('Bad args');
  if (!nearStore(w)) return fail('Go back to the area of your Dawnhold Storehouse to store items');
  const k = Math.min(Math.floor(n), bagCount(w, item));
  if (k <= 0 || !bagTake(w, item, k)) return fail('You have none');
  storeAdd(w, w.state.player.world, item, k);
  return ok(k);
}

/** Requests store_take: storehouse -> backpack (only what fits). */
export function storeTakeCmd(w: World, item: string, n: number): Result<number> {
  if (typeof item !== 'string' || !Number.isFinite(n) || n < 1) return fail('Bad args');
  if (!nearStore(w)) return fail('Go back to the area of your Dawnhold Storehouse to take items');
  const world = w.state.player.world;
  let k = Math.min(Math.floor(n), storeCount(w, world, item));
  if (k <= 0) return fail('None in store');
  k = Math.min(k, bagRoom(w, item));
  if (k <= 0) return fail('Backpack full: store or use something first');
  if (!storeTake(w, world, item, k)) return fail('None in store');
  bagAdd(w, item, k);
  return ok(k);
}

export function movePlayer(w: World, x: number, z: number): Result<null> {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return fail('Bad position');
  if (isDead(w)) return fail('You blacked out');
  if (isStone(w)) return fail('You are stone');
  const held = mechBlocked(w);
  if (held) return fail(held);
  w.state.player.x = Math.min(Math.max(x, 0), w.state.map.width);
  w.state.player.z = Math.min(Math.max(z, 0), w.state.map.height);
  return ok(null);
}

/** Difficulty.set: mods, node sizes (capacity = base x nodeMult) and research already paid for at the new cost. */
export function setDifficulty(w: World, id: string): Result<string> {
  const d = w.db.difficulty[id];
  if (!d) return fail('Unknown difficulty');
  w.state.difficulty = id;
  for (const n of w.state.nodes) {
    if (n.kind === 'water') continue;
    const cap = Math.max(1, Math.floor(n.base * d.nodeMult + 0.5));
    if (cap === n.max) continue;
    if (n.left >= n.max) {
      if (n.left > 0) n.left = cap;
    } else {
      n.left = Math.min(n.left, cap);
    }
    n.max = cap;
  }
  markModsDirty(w);
  w.rt.powerDirty = true;
  recheckResearch(w);
  notify(w, `Difficulty: ${d.name}`, 'info');
  return ok(id);
}

/** The build commands record what Ctrl+Z needs (undo.ts) when they succeed. */
function recorded(w: World, c: Command): Result<unknown> | undefined {
  switch (c.type) {
    case 'place': {
      const r = place(w, c.id, c.cx, c.cz, c.rot);
      if (r.ok) {
        const b = getBuilding(w, r.value)!;
        pushUndo(w, { k: 'place', uid: b.uid, id: b.id, cx: b.cx, cz: b.cz, rot: b.rot });
      }
      return r;
    }
    case 'remove': {
      const b = getBuilding(w, c.uid);
      const e: UndoEntry | undefined = b ? { k: 'remove', id: b.id, cx: b.cx, cz: b.cz, rot: b.rot } : undefined;
      if (b && e && e.k === 'remove') {
        if (b.recipe) e.recipe = b.recipe;
        if (b.filter) e.filter = b.filter;
        if (b.limit) e.limit = { ...b.limit };
      }
      const r = remove(w, c.uid);
      if (r.ok && e) pushUndo(w, e);
      return r;
    }
    case 'rotate': {
      const r = rotate(w, c.uid);
      if (r.ok) pushUndo(w, { k: 'rotate', uid: c.uid, turns: 1 });
      return r;
    }
    case 'ghost': {
      const r = placeGhost(w, c.id, c.cx, c.cz, c.rot);
      if (r.ok) pushUndo(w, { k: 'ghosts', gids: [r.value] });
      return r;
    }
    case 'bpPlace': {
      const r = bpPlace(w, c.name, c.cx, c.cz, c.rot, c.lib, c.flip);
      if (r.ok) pushUndo(w, { k: 'ghosts', gids: r.value.gids });
      return r;
    }
    case 'ghostBuild': {
      const r = ghostBuild(w, c.gid);
      if (r.ok) {
        const b = getBuilding(w, r.value);
        if (b) pushUndo(w, { k: 'place', uid: b.uid, id: b.id, cx: b.cx, cz: b.cz, rot: b.rot });
      }
      return r;
    }
    case 'ghostBuildNear': {
      const r = ghostBuildNear(w, c.radius);
      if (r.ok && r.value.uids.length > 0) {
        const list: UndoEntry[] = [];
        for (const uid of r.value.uids) {
          const b = getBuilding(w, uid);
          if (b) list.push({ k: 'place', uid, id: b.id, cx: b.cx, cz: b.cz, rot: b.rot });
        }
        pushUndo(w, { k: 'group', list, label: `build ${list.length} ghosts` });
      }
      return r;
    }
    case 'deconMark': {
      const r = deconMark(w, c.x1, c.z1, c.x2, c.z2);
      if (r.ok) pushUndo(w, { k: 'decon', uids: r.value.uids, nodes: r.value.nodeIds });
      return r;
    }
    case 'bpCopy': {
      // a cut picks buildings up (undo puts them back) or marks them (undo unmarks)
      const before = c.cut ? capturedRemovals(w, c) : [];
      const r = bpCopy(w, c.x1, c.z1, c.x2, c.z2, c.cut);
      if (r.ok && c.cut && r.value.cut > 0) {
        if (r.value.how === 'marked') {
          pushUndo(w, { k: 'decon', uids: before.map((e) => e.uid), nodes: [] });
        } else {
          pushUndo(w, { k: 'group', list: before.filter((e) => !getBuilding(w, e.uid)).map((e) => e.e), label: 'cut' });
        }
      }
      return r;
    }
    default:
      return undefined;
  }
}

/** the buildings a cut would take, as undo entries (captured before the cut changes them) */
function capturedRemovals(w: World, c: Extract<Command, { type: 'bpCopy' }>): { uid: string; e: UndoEntry }[] {
  const x1 = Math.floor(Math.min(c.x1, c.x2));
  const x2 = Math.floor(Math.max(c.x1, c.x2));
  const z1 = Math.floor(Math.min(c.z1, c.z2));
  const z2 = Math.floor(Math.max(c.z1, c.z2));
  const out: { uid: string; e: UndoEntry }[] = [];
  for (const b of w.state.buildings) {
    const d = def(w, b);
    if (b.world !== w.state.player.world || d.protected || d.kind === 'storehouse' || b.cx < x1 || b.cx > x2 || b.cz < z1 || b.cz > z2) continue;
    const e: UndoEntry = { k: 'remove', id: b.id, cx: b.cx, cz: b.cz, rot: b.rot };
    if (b.recipe) e.recipe = b.recipe;
    if (b.filter) e.filter = b.filter;
    if (b.limit) e.limit = { ...b.limit };
    out.push({ uid: b.uid, e });
  }
  return out;
}

/** Commands that need the player's body, which waits while it is away in a Versus raid arena. */
const BODY = new Set<Command['type']>([
  'movePlayer', 'gather', 'fillWater', 'attack', 'throw', 'revive', 'travel', 'sail', 'launch', 'board', 'unboard', 'deploy', 'fire',
  'suitDash', 'suitThrust',
]);

export function apply(w: World, c: Command): Result<unknown> {
  if (BODY.has(c.type) && vsAway(w)) return fail('You are away on a Versus raid');
  const rec = recorded(w, c);
  if (rec) return rec;
  switch (c.type) {
    case 'place':
    case 'remove':
    case 'rotate':
    case 'ghost':
    case 'bpPlace':
    case 'ghostBuild':
    case 'ghostBuildNear':
    case 'deconMark':
    case 'bpCopy':
      return fail('Unhandled'); // recorded() handles these
    case 'setRecipe': return setRecipe(w, c.uid, c.recipe);
    case 'setFilter': return setFilter(w, c.uid, c.item);
    case 'setLimit': return setLimit(w, c.uid, c.n, c.item);
    case 'upgrade': return upgrade(w, c.uid);
    case 'insert': return insert(w, c.uid, c.item, c.n);
    case 'take': return take(w, c.uid, c.only);
    case 'startResearch': return chooseResearch(w, c.tech);
    case 'unqueueResearch': return unqueueResearch(w, c.tech);
    case 'craft': return craft(w, c.recipe, c.n);
    case 'cancelCraft': return cancelCraft(w, c.index);
    case 'gather': return gather(w, c.node);
    case 'fillWater': return fillWater(w, c.cx, c.cz);
    case 'experiment': return experiment(w, c.a, c.b);
    case 'storePut': return storePut(w, c.item, c.n);
    case 'storeTake': return storeTakeCmd(w, c.item, c.n);
    case 'assign': return assign(w, c.who, c.uid);
    case 'buyChar': return buyChar(w, c.id);
    case 'ability': return useAbility(w, c.id);
    case 'movePlayer': return movePlayer(w, c.x, c.z);
    case 'setDifficulty': return setDifficulty(w, c.id);
    case 'completeObjective': return completeObjective(w, c.chapter, c.index);
    case 'sell': return sell(w, c.item, c.n);
    case 'bpSave': return bpSave(w, c.name, c.x1, c.z1, c.x2, c.z2, c.lib);
    case 'bpClipSave': return bpClipSave(w, c.name, c.lib);
    case 'bpCancel': return bpCancel(w, c.gid);
    case 'bpDelete': return bpDelete(w, c.name, c.lib);
    case 'bpRename': return bpRename(w, c.lib, c.name, c.to);
    case 'bpDup': return bpDup(w, c.lib, c.name, c.toLib, c.newName);
    case 'bpBook': return bpBook(w, c.lib, c.name, c.book);
    case 'bpExport': return bpExport(w, c.lib, c.name);
    case 'bpImport': return bpImport(w, c.code, c.lib, c.name);
    case 'deconCancel': return deconCancel(w, c.x1, c.z1, c.x2, c.z2);
    case 'portTarget': return setPortTarget(w, c.uid, c.kind, c.n);
    case 'undo': return undo(w);
    case 'attack': return attack(w, c.id);
    case 'throw': return throwItem(w, c.item, c.x, c.z);
    case 'use': return useItem(w, c.item);
    case 'wear': return wear(w, c.item);
    case 'revive': return revive(w, c.statue);
    case 'rearm': return rearm(w, c.uid);
    case 'deploy': return deploy(w, c.bay, c.vehicle, c.index);
    case 'board': return enter(w, c.vid);
    case 'unboard': return exitMech(w);
    case 'fire': return fire(w, c.weapon, c.x, c.z);
    case 'mechAbility': return mechAbility(w, c.id);
    case 'recall': return recall(w, c.vid);
    case 'repairMech': return repairMech(w, c.bay, c.index);
    case 'stowMech': return stowMech(w, c.bay, c.index);
    case 'cureMech': return cureMech(w, c.vid);
    case 'versus':
      if (c.op === 'optin') return vsOptIn(w, c.now, c.name, c.days);
      if (c.op === 'optout') return vsOptOut(w, c.now, c.cancel);
      if (c.op === 'upgrade') return vsUpgrade(w, c.id, c.now);
      return vsEquip(w, c.kind, c.id);
    case 'perks': return setPerks(w, c.perks);
    case 'fleetLoad': return fleetLoad(w, c.manifest);
    case 'fleetRepair': return fleetRepair(w, c.unit);
    case 'fleetSeen': return fleetSeen(w);
    case 'sail': return sail(w, c.dest);
    case 'helm': return helm(w, c.order, c.rudder, c.dest);
    case 'putBack': return putBack(w);
    case 'travel': return travel(w, c.to);
    case 'launch': return launch(w, c.to);
    case 'steer': return steer(w, c.x, c.y);
    case 'abortFlight': return abortFlight(w);
    case 'setDesign': return setDesign(w, c.uid, c.design, c.repeat);
    case 'buildRocket': return buildRocket(w, c.uid);
    case 'warpInstall': return warpInstall(w, c.uid);
    case 'suitWear': return suitWear(w, c.id);
    case 'suitUnwear': return suitUnwear(w);
    case 'suitPlace': return suitPlace(w, c.m, c.x, c.y, c.r ?? 0);
    case 'suitMove': return suitMove(w, c.i, c.x, c.y, c.r ?? 0);
    case 'suitTake': return suitTake(w, c.i);
    case 'suitToggle': return suitToggle(w, c.m, c.on);
    case 'suitThrust': return suitThrust(w, c.on);
    case 'suitDash': return suitDash(w, c.dx ?? 0, c.dz ?? 0);
    case 'suitPulse': return suitPulse(w);
    case 'suitPing': return suitPing(w);
    case 'suitRecall': return suitRecall(w);
    case 'suitLifeline': return suitLifeline(w);
    case 'tubeLink': return tubeLink(w, c.uid, c.world);
    case 'tubeUnlink': return tubeUnlink(w, c.uid);
    case 'tubeRoute': return tubeRoute(w, c.from, c.to, c.item, c.rate);
    case 'tubeRouteEdit': return tubeRouteEdit(w, c.id, c.rate);
    case 'tubeRouteDelete': return tubeRouteDelete(w, c.id);
    case 'cargoLaunch': return launchCargo(w, c.pad, c.to, c.cargo);
    case 'routeCreate': return routeCreate(w, c.from, c.to, c.item, c.perTrip, c.ships, c.ship);
    case 'routeEdit': return routeEdit(w, c.id, c.perTrip, c.ships);
    case 'routeDelete': return routeDelete(w, c.id);
    case 'setRequest': return setRequest(w, c.world, c.item, c.min);
    case 'dysonAlloc': return setAlloc(w, c.energy, c.defense, c.logistics);
    case 'obsPrivacy': return setObsPrivacy(w, c.on);
    default: {
      const never: never = c;
      return fail(`Unknown command ${(never as { type: string }).type}`);
    }
  }
}

/** Sandbox / test helpers (not player actions). */
export const debug = {
  /** puts an item on an empty belt-like cell */
  putOnBelt(w: World, uid: string, item: string): Result<null> {
    const b = getBuilding(w, uid);
    if (!b || !BELTISH[def(w, b).kind]) return fail('Not a belt');
    if (b.item !== undefined) return fail('Occupied');
    setBeltItem(w, b, item, -1);
    return ok(null);
  },
  give(w: World, item: string, n: number): void {
    w.state.player.bag[item] = (w.state.player.bag[item] ?? 0) + n;
  },
  addToStore(w: World, item: string, n: number, world = w.state.player.world): void {
    storeAdd(w, world, item, n);
  },
  research(w: World, id: string): void {
    completeTech(w, id);
  },
  recruit(w: World, id: string): Result<null> {
    const r = recruit(w, id);
    storyCheck(w);
    return r;
  },
  setArc(w: World, arc: number): void {
    w.state.arc = arc;
  },
  /** a creature at a cell: deer | boar | lion | raider | a unit or boss id (Studio debug "animal" / "boss") */
  spawn(w: World, kind: string, x: number, z: number): Result<number> {
    if (!combatOn(w)) return fail('Survival is off in this world');
    const c = spawnAt(w, kind, x, z);
    return c ? ok(c.id) : fail('Unknown creature');
  },
  /** the story jumps to a chapter (its track starts it now: bosses, restone, auto objectives) */
  chapter(w: World, id: string): Result<null> {
    return jumpToChapter(w, id);
  },
  /** sets the player's health / hunger */
  vitals(w: World, hp?: number, hunger?: number): void {
    const c = cs(w);
    if (hp !== undefined) c.hp = hp;
    if (hunger !== undefined) c.hunger = hunger;
  },
  hurt(w: World, n: number, dtype = 'kinetic'): number {
    return damagePlayer(w, n, dtype);
  },
  petrify(w: World, s: number): boolean {
    return petrify(w, s);
  },
  setClock(w: World, hours: number): void {
    w.state.env.clock = ((hours % 24) + 24) % 24;
  },
};
