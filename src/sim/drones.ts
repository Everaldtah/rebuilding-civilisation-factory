// Drone Hubs (the Roblox edition's Services/Logistics, docs/AUTOMATION.md section 5) and the logistics layer's
// once-a-second step.
//
//   Coverage  every machine, extractor, generator and lab is served by the nearest powered-or-not Drone Hub whose
//             range (Chebyshev, cells between footprint centres) covers it, or by a Roboport network's logistic
//             robots when its nearest roboport is nearer (hub key "net:<root>"). Rescanned every 5 s, and on the
//             next second after a building is placed or taken down by a robot or a ghost.
//   Service   every second each powered hub makes drones x 1.5 x (1 + droneSpeed) x satisfaction item moves (a
//             network: its ready logistic robots x 1.5, keeping the fraction), round-robin over what it serves:
//             outputs to the storehouse first (never heavy cargo), then inputs from it: a machine's recipe inputs
//             up to 2 crafts, a lab's kits for the current research up to 4 each, a fuelled generator's best-stocked
//             fuel. Needs flag `logistics` (Logistics Drones, Arc 8).
//
// The source does not simulate drone positions: it sends a "drone" fx per move (at most 12 a second per world)
// and the client flies a drone between the two buildings. The port emits the same as a `drone` SimEvent and the
// game layer flies it (src/game/drones.ts).
import type { BuildingDef } from '../data/types';
import { accepts, getBuilding, insertInto } from './buildings';
import { storeAdd, storeCount, storeTake } from './inventory';
import { dispatchBots, sweepCovered } from './ghosts';
import { lstate, now, worldPos } from './logstate';
import { hasFlag, mod } from './mods';
import {
  hasPorts, logiSession, logiUse, netAt, portPos, refreshRobots, type LogiSession,
} from './robots';
import type { BuildingState, SimEvent, Vec3 } from './types';
import { def, emit, type World } from './world';

const MOVES_PER_DRONE = 1.5;
const SERVE: Readonly<Record<string, boolean>> = { machine: true, extractor: true, generator: true, lab: true };
/** seconds between coverage scans */
const SCAN_EVERY = 5;
/** drone fx a second per world */
const FX_PER_SEC = 12;

/** heavy cargo (hull sections, tube segments...) only moves by terraform bot */
export function isHeavy(w: World, item: string): boolean {
  return w.db.items.get(item)?.heavy === true;
}

/** a Drone Hub (a hub without a construction range; Roboports have one) */
export function isDroneHub(d: BuildingDef): boolean {
  return d.kind === 'hub' && d.conRange === undefined;
}

export function hubDrones(w: World, b: BuildingState): number {
  return (def(w, b).drones ?? 8) + 4 * (b.lvl - 1) + mod(w, 'drones');
}

export function hubRange(w: World, b: BuildingState): number {
  return (def(w, b).range ?? 24) + 4 * (b.lvl - 1) + mod(w, 'droneRange');
}

/** the next second rescans coverage (Logistics lastScan = 0) */
export function markRescan(w: World): void {
  if (w.state.logistics) w.state.logistics.lastScan = -1e9;
}

function centreCells(w: World, b: BuildingState): [number, number] {
  const C = w.db.data.config.CELL;
  const p = worldPos(w, b);
  return [p.x / C, p.z / C];
}

// ------------------------------------------------------------------------------------------------ fx
function droneFx(w: World, world: string, from: Vec3, to: Vec3, item: string, style?: 'logistic'): void {
  const fx = (w.rt.fxBudget ??= new Map());
  const n = fx.get(world) ?? 0;
  if (n >= FX_PER_SEC) return;
  fx.set(world, n + 1);
  const C = w.db.data.config.CELL;
  const e: Extract<SimEvent, { type: 'drone' }> = {
    type: 'drone', world, from: [from.x / C, from.z / C], to: [to.x / C, to.z / C], item,
  };
  if (style) e.style = style;
  emit(w, e);
}

interface Hub {
  key: string;
  b?: BuildingState;
  sat: number;
  rnet: boolean;
}

/** where the drones serving building b come from: a network's nearest roboport, else the hub */
function hubPos(w: World, hub: Hub, b: BuildingState): Vec3 {
  if (hub.rnet) return portPos(w, hub.key, worldPos(w, b)) ?? worldPos(w, b);
  return worldPos(w, hub.b!);
}

// ------------------------------------------------------------------------------------------------ coverage
export function rescan(w: World): void {
  const L = lstate(w);
  L.served = {};
  L.hubServed = {};
  const hubs = w.state.buildings.filter((b) => isDroneHub(def(w, b)));
  const ports = hasPorts(w);
  if (hubs.length === 0 && !ports) return;
  for (const b of w.state.buildings) {
    if (!SERVE[def(w, b).kind]) continue;
    const [bx, bz] = centreCells(w, b);
    let best: string | undefined;
    let bd = Infinity;
    for (const h of hubs) {
      if (h.world !== b.world) continue;
      const [hx, hz] = centreCells(w, h);
      const d = Math.max(Math.abs(hx - bx), Math.abs(hz - bz));
      if (d <= hubRange(w, h) && d < bd) {
        best = h.uid;
        bd = d;
      }
    }
    // a Roboport network's logistic area: the nearer of its roboport and the nearest Drone Hub serves
    if (ports) {
      const hit = netAt(w, b.world, worldPos(w, b), 'log');
      if (hit) {
        const d = Math.max(Math.abs(hit[1].cx - bx), Math.abs(hit[1].cz - bz));
        if (d < bd) {
          best = hit[0];
          bd = d;
        }
      }
    }
    if (best !== undefined) {
      L.served[b.uid] = best;
      (L.hubServed[best] ??= []).push(b.uid);
    }
  }
}

/** the hub (uid, or "net:<root>") serving a building, if any */
export function servedBy(w: World, uid: string): string | undefined {
  return w.state.logistics?.served[uid];
}

// ------------------------------------------------------------------------------------------------ service
function moveOut(w: World, hub: Hub, b: BuildingState, budget: number): number {
  let used = 0;
  for (const item of Object.keys(b.out).sort()) {
    if (used >= budget) break;
    if (isHeavy(w, item)) continue;
    const n = b.out[item] ?? 0;
    const m = Math.min(n, budget - used);
    if (m > 0) {
      if (n - m <= 0) delete b.out[item];
      else b.out[item] = n - m;
      storeAdd(w, b.world, item, m);
      used += m;
      droneFx(w, b.world, worldPos(w, b), hubPos(w, hub, b), item, hub.rnet ? 'logistic' : undefined);
    }
  }
  return used;
}

function moveIn(w: World, hub: Hub, b: BuildingState, budget: number): number {
  let used = 0;
  const d = def(w, b);
  const k = d.kind;
  const style = hub.rnet ? 'logistic' : undefined;
  const fill = (item: string, want: number): void => {
    if (want <= 0) return;
    const take = Math.min(want, storeCount(w, b.world, item), budget - used);
    if (take > 0 && storeTake(w, b.world, item, take)) {
      insertInto(w, b, item, take);
      used += take;
      droneFx(w, b.world, hubPos(w, hub, b), worldPos(w, b), item, style);
    }
  };
  if (k === 'machine') {
    const r = b.recipe ? w.db.recipes.get(b.recipe) : undefined;
    if (!r) return 0;
    for (const [item, need] of Object.entries(r.ins)) {
      if (used >= budget) break;
      if (isHeavy(w, item)) continue;
      fill(item, Math.min(accepts(w, b, item), need * 2 - (b.inp[item] ?? 0)));
    }
  } else if (k === 'lab') {
    // the kits and packs of the technology being researched, flown from the store into the lab's own slots
    const cur = w.state.research.current;
    const t = cur ? w.db.techs.get(cur) : undefined;
    if (!t) return 0;
    for (const item of t.cost.p) {
      if (used >= budget) break;
      fill(item, Math.min(accepts(w, b, item), 4 - (b.inp[item] ?? 0)));
    }
  } else if (k === 'special' && d.turret) {
    // defences: coil slugs for a coilgun, a battery for a spent EMP mine (defenses.ts)
    for (const key of ['ammoItem', 'rearmItem']) {
      const item = d.turret[key];
      if (typeof item === 'string' && used < budget) fill(item, accepts(w, b, item));
    }
  } else if (k === 'generator' && d.fuelled) {
    // keep the best-stocked fuel topped up
    let bestItem: string | undefined;
    let bestN = 0;
    for (const it of w.db.data.items) {
      if (!it.fuel) continue;
      const n = storeCount(w, b.world, it.id);
      if (n > bestN) {
        bestItem = it.id;
        bestN = n;
      }
    }
    if (bestItem) {
      const want = Math.min(accepts(w, b, bestItem), budget);
      const n = Math.min(want, bestN);
      if (want > 0 && storeTake(w, b.world, bestItem, n)) {
        insertInto(w, b, bestItem, n);
        used += n;
      }
    }
  }
  return used;
}

function stepHubs(w: World): void {
  if (!hasFlag(w, 'logistics')) return;
  const L = lstate(w);
  let moved = 0;
  const hubs: Hub[] = [];
  for (const b of w.state.buildings) {
    if (isDroneHub(def(w, b)) && b.sat > 0) hubs.push({ key: b.uid, b, sat: b.sat, rnet: false });
  }
  // Roboport networks: their docked logistic robots (flying needs no power, only charging does)
  const keys = Object.keys(L.hubServed).filter((k) => k.startsWith('net:')).sort();
  for (const key of keys) hubs.push({ key, sat: 1, rnet: true });
  for (const key of Object.keys(L.netRr)) if (!L.hubServed[key]) delete L.netRr[key];
  for (const key of Object.keys(L.lcarry)) if (!L.hubServed[key]) delete L.lcarry[key];
  for (const hub of hubs) {
    const list = L.hubServed[hub.key];
    if (!list || list.length === 0) continue;
    const sess: LogiSession | undefined = hub.rnet ? logiSession(w, hub.key) : undefined;
    const perSec = sess ? sess.budget : hubDrones(w, hub.b!) * MOVES_PER_DRONE * (1 + mod(w, 'droneSpeed'));
    const raw = perSec * hub.sat + (hub.rnet ? L.lcarry[hub.key] ?? 0 : 0);
    let budget = Math.floor(raw);
    if (sess) L.lcarry[hub.key] = Math.min(raw - budget, 1); // logistic robots: keep the fraction
    const n = list.length;
    const prev = hub.rnet ? L.netRr[hub.key] ?? 0 : hub.b!.lrr ?? 0;
    const start = (prev % n) + 1; // 1-based, as the source keeps it
    if (hub.rnet) L.netRr[hub.key] = start;
    else hub.b!.lrr = start;
    let i = start;
    do {
      const b = getBuilding(w, list[i - 1]!);
      if (b) {
        const u = moveOut(w, hub, b, budget);
        budget -= u;
        moved += u;
        let v = 0;
        if (budget > 0) {
          v = moveIn(w, hub, b, budget);
          budget -= v;
          moved += v;
        }
        if (sess && u + v > 0) logiUse(w, sess, worldPos(w, b), u + v);
      }
      i = (i % n) + 1;
    } while (i !== start && budget > 0);
  }
  L.moves += moved;
}

/** Does this world need the logistics layer at all yet? (keeps old and early saves free of its state) */
function wanted(w: World): boolean {
  if (w.state.logistics) return true;
  return w.state.buildings.some((b) => {
    const d = def(w, b);
    return d.kind === 'hub' || d.bot !== undefined;
  });
}

/**
 * Once a second (the source's Logistics loop): drone fx budget, coverage scan, hub service, the Roboports refresh,
 * robots' jobs, ghosts covered by new buildings, the moves-per-minute window.
 */
export function logisticsSecond(w: World): void {
  if (!wanted(w)) return;
  const L = lstate(w);
  w.rt.fxBudget?.clear();
  const t = now(w);
  if (t - L.lastScan >= SCAN_EVERY) {
    L.lastScan = t;
    rescan(w);
  }
  stepHubs(w);
  refreshRobots(w);
  dispatchBots(w);
  sweepCovered(w);
  if (t - L.movesT >= 60) {
    L.movesPerMin = L.moves;
    L.moves = 0;
    L.movesT = t;
  }
}

