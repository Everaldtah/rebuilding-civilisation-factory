// Interplanetary logistics (Services/SpaceOps): one-off cargo rockets from a Launch Pad, scheduled cargo routes
// between two Cargo Ports, and the Orbital Dispatch's interplanetary requests. Everything lives in
// state.space.ops (created on first use) and steps once a sim second, like the source's 1 s loop.
//
// - Capacity of a launch or a dispatch ship: floor((200 + 100 (tier - 1)) x (1 + mods.cargo)), tier =
//   Planets.routeTier (the drive the two worlds need); a cargo ship on a route carries that x (1 + mods.routeCargo),
//   a Bulk Freighter three times as much.
// - launch(pad, to, cargo): one Transfer Rocket and the cargo from the pad world's store; it lands after
//   Planets.travel / (1 + mods.cargoBoost) s and its cargo goes to the destination's store.
// - Routes (a Cargo Port on both worlds, 1-20 ships): ship i departs at t0 + i x 2T/S + k x 2T (T = one-way travel,
//   S = ships), loads what the source store has up to the trip size then, and delivers T later.
// - Dispatch (an Orbital Dispatch anywhere): every 10 / (1 + mods.dispatchRate) s, every request whose world holds
//   less than its minimum (store + in flight + in tube pods) gets one ship from the visited world with the shortest
//   trip that holds more than its own minimum + 100 and isn't tube-connected to it; at most 2 + 2 x dispatches ships
//   at once. After the finale (flag orrery_rewritten) at least 4 dispatches count and every world also requests 200
//   of each input its machines consume. The tubes serve requests first (Services/Projects: `tubeRequests` here,
//   every TUBE_WINDOW s, keeping 50 above the source's own minimum).
// - Interceptors (Grey Tide units whose `targets` is "cargo") alive on a world cut what lands there by 25%.
//
// Port: sim seconds instead of the server clock; requests, worlds and items iterate in a fixed order (world order,
// then item id) where the source walked hash tables; messages name worlds instead of printing their ids.
import { getBuilding, countBuilt } from './buildings';
import { enemyDef } from './creatures';
import { storeAdd, storeCount, storeKey, storeTake } from './inventory';
import { hasFlag, mod } from './mods';
import { isPlanet, PLANET_IDS, reachable, routeTier, travelTime, worldName } from './planets';
import { sp } from './space';
import { storyCheck, storyEvent } from './story';
import { regionOfArea, visitedAreas } from './areas';
import { tubeInTransit, tubePath, tubeRoom, tubeSend } from './tubes';
import type { CargoFlight, CargoRoute, Result, SpaceOpsState } from './types';
import { def, homeWorld, notify, planetOf, type World } from './world';

export const ROCKET_ITEM = 'transfer_rocket';
export const SHIP_ITEM = 'cargo_ship';
export const BULK_ITEM = 'bulk_freighter';
/** SpaceOps DISPATCH_EVERY (s) */
export const DISPATCH_EVERY = 10;
/** what a source world keeps above its own request (SpaceOps stepDispatch) */
export const DISPATCH_RESERVE = 100;
/** the tubes keep this much above a source's own request (Projects step) */
export const TUBE_RESERVE = 50;
/** ORRERY's automatic request per consumed input */
export const ORRERY_REQUEST = 200;
export const MAX_SHIPS = 20;
/** a Bulk Freighter carries three cargo ships' payload */
export const BULK_MULT = 3;
/** what Interceptors leave of a delivery */
export const RAID_KEEP = 0.75;

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = (error: string): Result<never> => ({ ok: false, error });

/** The ops record (a save without it gets one on first use). */
export function ops(w: World): SpaceOpsState {
  const s = sp(w);
  s.ops ??= { flights: [], routes: [], nextFlight: 1, nextRoute: 1, requests: {}, raidNote: {} };
  return s.ops;
}

/** The source's server clock: sim seconds. */
function now(w: World): number {
  return w.state.tick / w.db.hz;
}

function itemName(w: World, id: string): string {
  return w.db.items.get(id)?.name ?? id;
}

/** Planets.byId or Planets.HOME. */
export function isWorld(w: World, id: unknown): id is string {
  return typeof id === 'string' && (id === homeWorld(w) || id === 'moon' || isPlanet(id));
}

/** Every world in the game's order: Earth, the Moon, then the planets (Mars ... Pluto, the Sun's yard). */
export function allWorlds(w: World): string[] {
  return [homeWorld(w), 'moon', ...PLANET_IDS];
}

const order = (w: World): Map<string, number> => new Map(allWorlds(w).map((id, i) => [id, i]));

/** Sorts world ids into the game's order (in place). */
export function sortWorlds(w: World, list: string[]): string[] {
  const o = order(w);
  return list.sort((a, b) => (o.get(a) ?? 999) - (o.get(b) ?? 999) || (a < b ? -1 : a > b ? 1 : 0));
}

/** The source's space.visited: the home world and every world the Dawnhold has been to (its map exists). */
export function visitedWorlds(w: World): string[] {
  const set = new Set<string>([homeWorld(w)]);
  for (const a of visitedAreas(w)) set.add(planetOf(w, a));
  for (const [id, f] of Object.entries(w.state.travel?.flown ?? {})) if (f) set.add(id);
  return sortWorlds(w, [...set].filter((id) => isWorld(w, id)));
}

/** Worlds the panels offer (Client/UI/Logistics L.worlds): home, visited, with a store, or reachable by rocket. */
export function cargoWorlds(w: World): string[] {
  const set = new Set<string>(visitedWorlds(w));
  for (const k of Object.keys(w.state.stores)) if (isWorld(w, k)) set.add(k);
  for (const id of allWorlds(w)) if (reachable(w, id)) set.add(id);
  return sortWorlds(w, [...set]);
}

/** Launch / dispatch payload (driver_freight, superconducting_freight: mods.cargo). */
export function cargoCapacity(w: World, from: string, to: string): number {
  return Math.floor((200 + 100 * (routeTier(from, to) - 1)) * (1 + mod(w, 'cargo')));
}

/** A cargo ship's payload per trip on a route (bulk_freighters, superconducting_freight: mods.routeCargo). */
export function routeCapacity(w: World, from: string, to: string): number {
  return Math.floor(cargoCapacity(w, from, to) * (1 + mod(w, 'routeCargo')));
}

/** The most a route's ship kind may carry per trip. */
export function tripCapacity(w: World, from: string, to: string, ship: string): number {
  return routeCapacity(w, from, to) * (ship === BULK_ITEM ? BULK_MULT : 1);
}

/** Planets.travel: one-way seconds (0 to itself). */
export function cargoTravel(from: string, to: string): number {
  return from === to ? 0 : travelTime(from, to);
}

// ------------------------------------------------------------------------------------------------ interceptors
/** Survival.countMinions(nil, world, "cargo"): Interceptors alive on a world. */
export function interceptorsOn(w: World, world: string): number {
  let n = 0;
  for (const c of w.state.combat?.creatures ?? []) {
    if (c.minion && c.hp > 0 && planetOf(w, c.world) === world && enemyDef(w, c.def)?.targets === 'cargo') n++;
  }
  return n;
}

/** SpaceOps raided: Interceptors on the destination take a quarter of what arrives (a note at most every 20 s). */
function raided(w: World, world: string, n: number): number {
  if (interceptorsOn(w, world) === 0) return n;
  const kept = Math.floor(n * RAID_KEEP);
  const O = ops(w);
  const t = now(w);
  if (t - (O.raidNote[world] ?? -1e9) > 20) {
    O.raidNote[world] = t;
    notify(w, `Interceptors are raiding cargo bound for ${worldName(w, world)}! Shoot them down.`, 'bad');
  }
  return kept;
}

// ------------------------------------------------------------------------------------------------ launches
/** SpaceOps.launch: one Transfer Rocket from the pad world's store carries `cargo` (item -> n) to another world. */
export function launchCargo(w: World, padUid: string, to: string, cargo: Record<string, number> | undefined): Result<{ arrive: number; capacity: number }> {
  const pad = typeof padUid === 'string' ? getBuilding(w, padUid) : undefined;
  if (!pad || !def(w, pad).launch) return fail('Pick a Launch Pad');
  const from = planetOf(w, pad.world);
  if (!isWorld(w, to) || to === from) return fail('Pick another world');
  if (!reachable(w, to)) return fail("Your rockets can't reach that world yet");
  if (storeCount(w, from, ROCKET_ITEM) < 1) return fail(`Needs a ${itemName(w, ROCKET_ITEM)} in the storehouse`);
  const list = cargo && typeof cargo === 'object' ? cargo : {};
  const cap = cargoCapacity(w, from, to);
  let total = 0;
  const clean: Record<string, number> = {};
  for (const item of Object.keys(list).sort()) {
    let n = list[item];
    if (!w.db.items.has(item) || typeof n !== 'number' || !Number.isFinite(n) || n < 1) return fail('Bad cargo');
    n = Math.floor(n);
    if (storeCount(w, from, item) < n) return fail(`Not enough ${itemName(w, item)}`);
    total += n;
    clean[item] = n;
  }
  if (total > cap) return fail(`Too heavy: ${total} / ${cap}`);
  storeTake(w, from, ROCKET_ITEM, 1);
  for (const [item, n] of Object.entries(clean)) storeTake(w, from, item, n);
  const t = now(w);
  const O = ops(w);
  O.nextFlight += 1;
  const tt = cargoTravel(from, to) / (1 + mod(w, 'cargoBoost'));
  O.flights.push({ id: `f${O.nextFlight}`, kind: 'rocket', from, to, depart: t, arrive: t + tt, cargo: clean,
    label: total > 0 ? `${total} items` : 'empty' });
  storyEvent(w, 'launch', to, 1, undefined, regionOfArea(w, pad.world));
  notify(w, `A rocket lifts off for ${worldName(w, to)} carrying ${total} items.`, 'good');
  return ok({ arrive: t + tt, capacity: cap });
}

// ------------------------------------------------------------------------------------------------ routes
function findRoute(w: World, id: string): [CargoRoute, number] | undefined {
  const R = w.state.space?.ops?.routes ?? [];
  const i = R.findIndex((r) => r.id === id);
  return i >= 0 ? [R[i]!, i] : undefined;
}

/** SpaceOps.routeCreate: a standing cargo route (ships taken from the source world's store). */
export function routeCreate(w: World, from: string, to: string, item: string, perTrip?: number, ships?: number, shipKind?: string): Result<string> {
  if (!isWorld(w, from) || !isWorld(w, to) || from === to) return fail('Pick two different worlds');
  if (!reachable(w, from) || !reachable(w, to)) return fail("Your ships can't reach both worlds yet");
  if (countBuiltOn(w, 'cargo_port', from) === 0 || countBuiltOn(w, 'cargo_port', to) === 0) return fail('Both worlds need a Cargo Port');
  if (typeof item !== 'string' || !w.db.items.has(item)) return fail('Pick an item');
  const n = Math.floor(Number.isFinite(ships) ? ships! : 1);
  let per = Math.floor(Number.isFinite(perTrip) ? perTrip! : 100);
  if (n < 1 || n > MAX_SHIPS) return fail('1-20 ships');
  const ship: CargoRoute['ship'] = shipKind === BULK_ITEM ? BULK_ITEM : SHIP_ITEM;
  per = Math.min(Math.max(per, 1), tripCapacity(w, from, to, ship));
  if (storeCount(w, from, ship) < n) return fail(`Needs ${n} ${itemName(w, ship)} in ${worldName(w, from)}'s storehouse`);
  storeTake(w, from, ship, n);
  const O = ops(w);
  const t = now(w);
  const r: CargoRoute = { id: `r${O.nextRoute}`, from, to, item, perTrip: per, ships: n, ship, travel: cargoTravel(from, to), t0: t, last: t, inflight: [] };
  O.nextRoute += 1;
  O.routes.push(r);
  notify(w, `Cargo route opened: ${worldName(w, from)} → ${worldName(w, to)}, ${itemName(w, item)} x${per} per trip, ${n} ship(s).`, 'good');
  storyCheck(w);
  return ok(r.id);
}

/** SpaceOps.routeEdit: trip size and ship count (ships come from / go back to the source store; the timetable restarts). */
export function routeEdit(w: World, id: string, perTrip?: number | null, ships?: number | null): Result<string> {
  const f = findRoute(w, id);
  if (!f) return fail('No such route');
  const r = f[0];
  if (perTrip !== undefined && perTrip !== null) {
    const v = Math.floor(Number.isFinite(perTrip) ? perTrip : r.perTrip);
    r.perTrip = Math.min(Math.max(v, 1), tripCapacity(w, r.from, r.to, r.ship));
  }
  if (ships !== undefined && ships !== null) {
    const n = Math.min(Math.max(Math.floor(Number.isFinite(ships) ? ships : r.ships), 1), MAX_SHIPS);
    const diff = n - r.ships;
    if (diff > 0) {
      if (storeCount(w, r.from, r.ship) < diff) return fail(`Not enough ${itemName(w, r.ship)}s`);
      storeTake(w, r.from, r.ship, diff);
    } else if (diff < 0) {
      storeAdd(w, r.from, r.ship, -diff);
    }
    // re-anchor the timetable so ships don't jump
    r.ships = n;
    r.t0 = now(w);
    r.last = r.t0;
  }
  return ok(r.id);
}

/** SpaceOps.routeDelete: the ships go back to the source store; cargo already in flight still arrives (now). */
export function routeDelete(w: World, id: string): Result<null> {
  const f = findRoute(w, id);
  if (!f) return fail('No such route');
  const [r, i] = f;
  for (const x of r.inflight) storeAdd(w, r.to, r.item, x.n);
  storeAdd(w, r.from, r.ship, r.ships);
  ops(w).routes.splice(i, 1);
  storyCheck(w);
  return ok(null);
}

/** countBuilt on a world: buildings on any area of that planet. */
function countBuiltOn(w: World, id: string, world: string): number {
  let n = 0;
  for (const b of w.state.buildings) if (b.id === id && planetOf(w, b.world) === world) n++;
  return n;
}

/** Departures of ship i: t0 + i x (2T/S) + k x 2T. Load at departure, deliver T later. */
function stepRoutes(w: World, t: number): void {
  const boost = 1 + mod(w, 'cargoBoost');
  for (const r of ops(w).routes) {
    r.ships = Math.max(1, r.ships);
    const T = r.travel;
    const period = 2 * T;
    if (period > 0) {
      for (let i = 0; i < r.ships; i++) {
        const offset = r.t0 + (i * period) / r.ships;
        // first departure index after r.last
        let k = Math.floor((r.last - offset) / period) + 1;
        if (k < 0) k = 0;
        let dep = offset + k * period;
        while (dep <= t) {
          if (dep > r.last) {
            const n = Math.min(Math.floor(r.perTrip * boost), storeCount(w, r.from, r.item));
            if (n > 0 && storeTake(w, r.from, r.item, n)) r.inflight.push({ dep, arrive: dep + T, n, ship: i });
          }
          k += 1;
          dep = offset + k * period;
        }
      }
    }
    r.last = t;
    for (let j = r.inflight.length - 1; j >= 0; j--) {
      const f = r.inflight[j]!;
      if (f.arrive <= t) {
        const got = raided(w, r.to, f.n);
        storeAdd(w, r.to, r.item, got);
        r.delivered = (r.delivered ?? 0) + got;
        r.inflight.splice(j, 1);
      }
    }
  }
}

// ------------------------------------------------------------------------------------------------ requests
/** SpaceOps.setRequest: a world keeps at least `min` of an item (null / undefined removes the request). */
export function setRequest(w: World, world: string, item: string, min: number | null | undefined): Result<number | null> {
  if (countBuilt(w, 'orbital_dispatch') === 0) return fail('Build an Orbital Dispatch first');
  if (!isWorld(w, world)) return fail('Pick a world');
  if (typeof item !== 'string' || !w.db.items.has(item)) return fail('Pick an item');
  const R = ops(w).requests;
  const list = (R[world] ??= {});
  if (min === null || min === undefined) {
    delete list[item];
    if (Object.keys(list).length === 0) delete R[world];
    return ok(null);
  }
  const v = Math.floor(Number.isFinite(min) ? min : 0);
  list[item] = Math.min(Math.max(v, 1), 1e6);
  return ok(list[item]!);
}

/** Items already on their way to a world: rockets, dispatch ships and route ships. */
export function inflightTo(w: World, world: string, item: string): number {
  let n = 0;
  const O = w.state.space?.ops;
  if (!O) return 0;
  for (const f of O.flights) if (f.to === world) n += f.cargo[item] ?? 0;
  for (const r of O.routes) if (r.to === world && r.item === item) for (const f of r.inflight) n += f.n;
  return n;
}

/** ORRERY (the finale): every world also requests 200 of each input its machines consume. */
function orreryRequests(w: World, explicit: Record<string, Record<string, number>>): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {};
  for (const [world, list] of Object.entries(explicit)) out[world] = { ...list };
  for (const b of w.state.buildings) {
    if (def(w, b).kind !== 'machine' || !b.recipe) continue;
    const r = w.db.recipes.get(b.recipe);
    if (!r) continue;
    const world = planetOf(w, b.world);
    const list = (out[world] ??= {});
    for (const item of Object.keys(r.ins)) if (list[item] === undefined) list[item] = ORRERY_REQUEST;
  }
  return out;
}

/** The requests in force (explicit, plus ORRERY's after the finale), in a fixed order. */
export function activeRequests(w: World): [string, [string, number][]][] {
  const explicit = w.state.space?.ops?.requests ?? {};
  const all = hasFlag(w, 'orrery_rewritten') ? orreryRequests(w, explicit) : explicit;
  return sortWorlds(w, Object.keys(all)).map((world) => [world, Object.entries(all[world]!).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))]);
}

/** Orbital Dispatches counting (at least 4 after the finale). */
export function dispatchCount(w: World): number {
  const n = countBuilt(w, 'orbital_dispatch');
  return hasFlag(w, 'orrery_rewritten') ? Math.max(n, 4) : n;
}

/** The Sun's yard keeps Mercury's store: a "trip" between the two would move nothing. */
function sameStore(w: World, a: string, b: string): boolean {
  return storeKey(w, a) === storeKey(w, b);
}

function stepDispatch(w: World, t: number): void {
  const dispatches = dispatchCount(w);
  if (dispatches === 0) return;
  const O = ops(w);
  const list = activeRequests(w);
  const reqOf = (world: string, item: string): number => list.find((e) => e[0] === world)?.[1].find((e) => e[0] === item)?.[1] ?? 0;
  let busy = O.flights.filter((f) => f.kind === 'dispatch').length;
  const maxBusy = 2 + 2 * dispatches;
  const visited = visitedWorlds(w);
  const boost = 1 + mod(w, 'cargoBoost');
  for (const [world, items] of list) {
    for (const [item, min] of items) {
      if (busy >= maxBusy) return;
      const have = storeCount(w, world, item) + inflightTo(w, world, item) + tubeInTransit(w, world, item);
      if (have >= min) continue;
      let best: string | undefined;
      let bestT = Infinity;
      for (const src of visited) {
        if (src === world || sameStore(w, src, world) || !reachable(w, src) || !reachable(w, world) || tubePath(w, src, world)) continue;
        const reserve = reqOf(src, item) + DISPATCH_RESERVE;
        if (storeCount(w, src, item) > reserve) {
          const tt = cargoTravel(src, world);
          if (tt < bestT) {
            best = src;
            bestT = tt;
          }
        }
      }
      if (!best) continue;
      const reserve = reqOf(best, item) + DISPATCH_RESERVE;
      const n = Math.min(cargoCapacity(w, best, world) + mod(w, 'dispatchCap'), storeCount(w, best, item) - reserve, min - have);
      if (n > 0 && storeTake(w, best, item, n)) {
        O.nextFlight += 1;
        O.flights.push({ id: `f${O.nextFlight}`, kind: 'dispatch', from: best, to: world, depart: t, arrive: t + bestT / boost,
          cargo: { [item]: n }, label: `${itemName(w, item)} x${n}` });
        busy += 1;
      }
    }
  }
}

/** Services/Projects: Orbital Dispatch requests through the tubes first (every TUBE_WINDOW s, after the tube routes). */
export function tubeRequests(w: World): void {
  const T = w.state.space?.tubes;
  if (!T || Object.keys(T.links).length === 0) return;
  const list = activeRequests(w);
  if (list.length === 0) return;
  const reqOf = (world: string, item: string): number => list.find((e) => e[0] === world)?.[1].find((e) => e[0] === item)?.[1] ?? 0;
  const stores = sortWorlds(w, Object.keys(w.state.stores).filter((k) => isWorld(w, k)));
  for (const [world, items] of list) {
    for (const [item, min] of items) {
      let have = storeCount(w, world, item) + tubeInTransit(w, world, item);
      if (have >= min) continue;
      for (const src of stores) {
        if (src !== world) {
          const route = tubePath(w, src, world);
          if (route) {
            const reserve = reqOf(src, item) + TUBE_RESERVE;
            const n = Math.min(min - have, storeCount(w, src, item) - reserve, tubeRoom(w, route));
            if (n > 0 && storeTake(w, src, item, n)) {
              tubeSend(w, route, item, n);
              have += n;
            }
          }
        }
        if (have >= min) break;
      }
    }
  }
}

// ------------------------------------------------------------------------------------------------ flights
function stepFlights(w: World, t: number): void {
  const O = ops(w);
  for (let i = O.flights.length - 1; i >= 0; i--) {
    const f = O.flights[i]!;
    if (f.arrive > t) continue;
    for (const item of Object.keys(f.cargo).sort()) storeAdd(w, f.to, item, raided(w, f.to, f.cargo[item]!));
    O.flights.splice(i, 1);
    if (f.kind === 'rocket') notify(w, `Rocket cargo landed on ${worldName(w, f.to)}.`, 'good');
  }
}

/**
 * Once a sim second (SpaceOps' loop): flights land, routes depart and deliver, a dispatch round when due; and, right
 * after the tube network's window (projects.ts stepTubes ran earlier this tick), the tubes serve requests first.
 */
export function stepSpaceOps(w: World): void {
  const T = w.state.space?.tubes;
  if (T && T.acc === 0 && w.state.tick > 0) tubeRequests(w);
  const O = w.state.space?.ops;
  if (!O && dispatchCount(w) === 0) return;
  const t = now(w);
  stepFlights(w, t);
  stepRoutes(w, t);
  const D = ops(w);
  if (D.lastDispatch === undefined || t - D.lastDispatch >= DISPATCH_EVERY / (1 + mod(w, 'dispatchRate'))) {
    D.lastDispatch = t;
    stepDispatch(w, t);
  }
}

// ------------------------------------------------------------------------------------------------ views
export interface CargoRouteView extends CargoRoute {
  fromName: string;
  toName: string;
  /** seconds to the next landing (undefined: nothing in flight) */
  next?: number;
  /** the most a trip may carry */
  cap: number;
}

export interface CargoView {
  flights: (CargoFlight & { fromName: string; toName: string; left: number })[];
  routes: CargoRouteView[];
  /** explicit requests (world -> [item, min]) and ORRERY's on top after the finale */
  requests: { world: string; name: string; item: string; min: number; have: number; auto: boolean }[];
  dispatches: number;
  maxBusy: number;
  busy: number;
  /** seconds between dispatch rounds */
  every: number;
  orrery: boolean;
  worlds: { id: string; name: string; reachable: boolean; port: boolean; pad: boolean }[];
}

/** The Cargo window: flights in the air, routes with their next landing, the requests and the worlds to pick from. */
export function cargoView(w: World): CargoView {
  const t = now(w);
  const O = w.state.space?.ops;
  const flights = (O?.flights ?? []).filter((f) => f.arrive > t).map((f) => ({ ...f, cargo: { ...f.cargo }, fromName: worldName(w, f.from),
    toName: worldName(w, f.to), left: Math.max(0, f.arrive - t) })).sort((a, b) => a.arrive - b.arrive);
  const routes = (O?.routes ?? []).map((r) => {
    let next: number | undefined;
    for (const f of r.inflight) if (next === undefined || f.arrive - t < next) next = Math.max(0, f.arrive - t);
    return { ...r, inflight: r.inflight.map((x) => ({ ...x })), fromName: worldName(w, r.from), toName: worldName(w, r.to),
      ...(next !== undefined ? { next } : {}), cap: tripCapacity(w, r.from, r.to, r.ship) };
  });
  const explicit = O?.requests ?? {};
  const requests: CargoView['requests'] = [];
  for (const [world, items] of activeRequests(w)) {
    for (const [item, min] of items) {
      requests.push({ world, name: worldName(w, world), item, min, have: storeCount(w, world, item), auto: explicit[world]?.[item] === undefined });
    }
  }
  const dispatches = dispatchCount(w);
  return {
    flights, routes, requests, dispatches, maxBusy: dispatches > 0 ? 2 + 2 * dispatches : 0,
    busy: (O?.flights ?? []).filter((f) => f.kind === 'dispatch').length,
    every: DISPATCH_EVERY / (1 + mod(w, 'dispatchRate')), orrery: hasFlag(w, 'orrery_rewritten'),
    worlds: cargoWorlds(w).map((id) => ({ id, name: worldName(w, id), reachable: reachable(w, id), port: countBuiltOn(w, 'cargo_port', id) > 0,
      pad: countBuiltOn(w, 'launch_pad', id) > 0 })),
  };
}
