// Roboport networks (the Roblox edition's Services/Roboports, docs/AUTOMATION.md section 8): networks, docking,
// batteries, charging and flights. ghosts.ts owns the jobs (what to build, deconstruct, carry).
//
//   Networks  Roboports on one world whose logistic squares (`range` cells from the centre) touch or overlap form one
//             network (union-find, root = the lowest uid). Its construction area is the union of its construction
//             squares (`conRange`). A robot serves its own network only. Coverage needs no power; charging does.
//   Docking   b.inp.construction_bot / b.inp.logistic_bot = the robots a roboport owns (docked + out flying). A
//             roboport docks robots from its world's storehouse up to its dock target (default: every slot), 5 a
//             second, and sends extras back.
//   Batteries Flying drains 1 / range per stud, work WORK_COST. A docked robot under MIN_CHARGE, or an idle one
//             under full for IDLE_TOPUP seconds, queues for a charging pad (PADS + 1 per level). A pad charges
//             CHARGE_RATE a second at full power and draws CHARGE_POWER kW. A robot whose battery would fall under
//             MIN_CHARGE on its next leg first flies to the nearest powered roboport, charges to MAX_CHARGE, goes on.
//   Flights   send(kind, net, legs, opts): the nearest roboport with a robot able to make the trip launches it; it
//             flies every leg, then docks at the nearest roboport of its network with room.
//
// The source keeps robots and flights in server memory; the port keeps them in state.logistics (ports, jobs) with
// the leg actions as data, so a save resumes every flight tick-identically.
import { getBuilding } from './buildings';
import { storeAdd, storeCount, storeTake } from './inventory';
import { flat, lstate, now, vadd, vdist, worldPos } from './logstate';
import { mod } from './mods';
import { runAct } from './ghosts';
import type {
  BotState, BuildingState, JobDone, JobState, Leg, PortState, Result, Vec3,
} from './types';
import { def, type PortRt, type RoboRuntime, type World } from './world';

export type BotKind = 'construction' | 'logistic';
export const KINDS: readonly BotKind[] = ['construction', 'logistic'];
export const SPEC: Readonly<Record<BotKind, { item: string; speed: number; range: number; slots: 'botSlots' | 'logSlots' }>> = {
  construction: { item: 'construction_bot', speed: 16, range: 1200, slots: 'botSlots' },
  logistic: { item: 'logistic_bot', speed: 14, range: 1200, slots: 'logSlots' },
};
export const ITEM_KIND: Readonly<Record<string, BotKind>> = { construction_bot: 'construction', logistic_bot: 'logistic' };
export const MIN_CHARGE = 0.2;
export const MAX_CHARGE = 0.95;
const EMPTY_SPEED = 0.2;
export const CHARGE_RATE = 0.25;
export const CHARGE_POWER = 30;
const PADS = 4;
const SLOT_STEP = 5;
export const WORK_SECS = 0.6;
const WORK_COST = 0.01;
const IDLE_TOPUP = 2;
const PULL_PER_SEC = 5;
const MOVES_PER_BOT = 1.5;
const CARRY = 4;
const PAD_LIFT: Vec3 = { x: 0, y: 6, z: 0 };
const TARGET_LIFT: Vec3 = { x: 0, y: 3, z: 0 };

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = (error: string): Result<never> => ({ ok: false, error });

// ------------------------------------------------------------------------------------------------ building rules
export function isPort(w: World, b: BuildingState | undefined): boolean {
  if (!b) return false;
  const d = def(w, b);
  return d.kind === 'hub' && d.conRange !== undefined;
}
/** cells, centre to edge */
export function logRange(w: World, b: BuildingState): number {
  return (def(w, b).range ?? 24) + 4 * (b.lvl - 1) + mod(w, 'droneRange');
}
export function conRange(w: World, b: BuildingState): number {
  return (def(w, b).conRange ?? 48) + 4 * (b.lvl - 1);
}
export function padsOf(w: World, b: BuildingState): number {
  return (def(w, b).pads ?? PADS) + (b.lvl - 1);
}
export function slotsOf(w: World, b: BuildingState, kind: BotKind): number {
  return (def(w, b)[SPEC[kind].slots] ?? 25) + SLOT_STEP * (b.lvl - 1);
}
function speedOf(w: World, kind: BotKind): number {
  let v = SPEC[kind].speed * (1 + mod(w, 'droneSpeed'));
  if (kind === 'construction') v *= 1 + mod(w, 'buildSpeed');
  return v;
}

// ------------------------------------------------------------------------------------------------ networks
function newPortState(): PortState {
  return {
    dock: { construction: [], logistic: [] }, flying: { construction: 0, logistic: 0 },
    inbound: { construction: 0, logistic: 0 }, queue: [], pad: [], charging: 0,
  };
}

function rebuild(w: World): RoboRuntime {
  const L = lstate(w);
  const C = w.db.data.config.CELL;
  const ports = new Map<string, PortRt>();
  for (const b of w.state.buildings) {
    if (!isPort(w, b)) continue;
    const st = (L.ports[b.uid] ??= newPortState());
    const p = worldPos(w, b);
    ports.set(b.uid, { uid: b.uid, b, world: b.world, cx: p.x / C, cz: p.z / C, pos: p, top: vadd(p, PAD_LIFT), net: b.uid, st });
  }
  // picked up: its robots were refunded with it
  for (const uid of Object.keys(L.ports)) if (!ports.has(uid)) delete L.ports[uid];
  for (const uid of Object.keys(L.portTargets)) if (!ports.has(uid)) delete L.portTargets[uid];
  const byWorld = new Map<string, PortRt[]>();
  for (const p of ports.values()) {
    let list = byWorld.get(p.world);
    if (!list) byWorld.set(p.world, (list = []));
    list.push(p);
  }
  // union-find over touching logistic squares, per world (string order like the source's uid compare)
  const parent = new Map<string, string>();
  const find = (u: string): string => {
    while (parent.get(u) !== u) {
      parent.set(u, parent.get(parent.get(u)!)!);
      u = parent.get(u)!;
    }
    return u;
  };
  const nets = new Map<string, { id: string; world: string; ports: PortRt[] }>();
  for (const world of [...byWorld.keys()].sort()) {
    const list = byWorld.get(world)!;
    list.sort((a, b) => (a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : 0));
    for (const p of list) parent.set(p.uid, p.uid);
    for (let i = 0; i < list.length; i++) {
      const a = list[i]!;
      const ra = logRange(w, a.b);
      for (let j = i + 1; j < list.length; j++) {
        const c = list[j]!;
        const r = ra + logRange(w, c.b);
        if (Math.abs(a.cx - c.cx) <= r && Math.abs(a.cz - c.cz) <= r) {
          const x = find(a.uid);
          const y = find(c.uid);
          if (x !== y) {
            if (x < y) parent.set(y, x);
            else parent.set(x, y);
          }
        }
      }
    }
    for (const p of list) {
      p.net = `net:${find(p.uid)}`;
      let n = nets.get(p.net);
      if (!n) nets.set(p.net, (n = { id: p.net, world, ports: [] }));
      n.ports.push(p);
    }
  }
  return { dr: mod(w, 'droneRange'), ports, nets, byWorld };
}

/** The Roboport runtime, rebuilt whenever a building changed (or the droneRange modifier did). */
export function robo(w: World): RoboRuntime {
  let R = w.rt.robo;
  if (!R || w.rt.roboDirty || R.dr !== mod(w, 'droneRange')) {
    R = rebuild(w);
    w.rt.robo = R;
    w.rt.roboDirty = false;
  }
  return R;
}

export function hasPorts(w: World): boolean {
  return robo(w).ports.size > 0;
}

function portOf(w: World, uid: string | undefined): PortRt | undefined {
  return uid === undefined ? undefined : robo(w).ports.get(uid);
}

/** The network whose area ("con" | "log") covers pos (studs), and its nearest roboport covering it. */
export function netAt(w: World, world: string, pos: Vec3, area: 'con' | 'log'): [string, PortRt] | undefined {
  const C = w.db.data.config.CELL;
  let best: PortRt | undefined;
  let bd = Infinity;
  for (const p of robo(w).byWorld.get(world) ?? []) {
    const r = (area === 'log' ? logRange(w, p.b) : conRange(w, p.b)) * C;
    const dx = Math.abs(pos.x - p.pos.x);
    const dz = Math.abs(pos.z - p.pos.z);
    if (dx <= r && dz <= r && dx + dz < bd) {
      best = p;
      bd = dx + dz;
    }
  }
  return best ? [best.net, best] : undefined;
}

export function nearestPort(w: World, netId: string, pos: Vec3): PortRt | undefined {
  let best: PortRt | undefined;
  let bd = Infinity;
  for (const p of robo(w).nets.get(netId)?.ports ?? []) {
    const d = flat(p.pos, pos);
    if (d < bd) {
      best = p;
      bd = d;
    }
  }
  return best;
}

export function netOf(w: World, uid: string): string | undefined {
  return portOf(w, uid)?.net;
}

// ------------------------------------------------------------------------------------------------ docks
function addOwned(b: BuildingState, item: string, n: number): void {
  const v = (b.inp[item] ?? 0) + n;
  if (v > 0) b.inp[item] = v;
  else delete b.inp[item];
}

function newBot(w: World, kind: BotKind, owner: string): BotState {
  const L = lstate(w);
  const bot: BotState = { id: L.nextBot, kind, e: 1, owner, idle: now(w) };
  L.nextBot += 1;
  return bot;
}

function enqueue(st: PortState, bot: BotState): void {
  if (!st.queue.includes(bot.id)) st.queue.push(bot.id);
}

function dequeue(st: PortState, id: number): void {
  const i = st.queue.indexOf(id);
  if (i >= 0) st.queue.splice(i, 1);
  const k = st.pad.indexOf(id);
  if (k >= 0) st.pad.splice(k, 1);
}

/** the dock list matches what the roboport owns minus what is out flying (hands, belts and saves change b.inp) */
function reconcile(w: World, p: PortRt): void {
  for (const kind of KINDS) {
    const want = Math.max(0, (p.b.inp[SPEC[kind].item] ?? 0) - p.st.flying[kind]);
    const list = p.st.dock[kind];
    while (list.length < want) list.push(newBot(w, kind, p.uid));
    while (list.length > want) dequeue(p.st, list.pop()!.id);
  }
}

/** How many robots of `kind` a roboport keeps docked from the storehouse (portTargets; default every slot). */
export function targetOf(w: World, b: BuildingState, kind: BotKind): number {
  const n = lstate(w).portTargets[b.uid]?.[kind];
  const slots = slotsOf(w, b, kind);
  return typeof n === 'number' ? Math.min(Math.max(Math.floor(n), 0), slots) : slots;
}

/** Logistics.portTarget / Roboports.setTarget: n = null back to every slot. */
export function setPortTarget(w: World, uid: string, kind: string, n: number | null | undefined): Result<number> {
  const b = getBuilding(w, uid);
  if (!b || !isPort(w, b)) return fail('Not a Roboport');
  if (b.world !== w.state.player.world) return fail("Stand on that Roboport's world to change it");
  if (kind !== 'construction' && kind !== 'logistic') return fail('Unknown robot');
  const T = lstate(w).portTargets;
  const t = (T[uid] ??= {});
  if (n == null) delete t[kind];
  else if (typeof n === 'number' && Number.isFinite(n)) t[kind] = Math.min(Math.max(Math.floor(n), 0), slotsOf(w, b, kind));
  else return fail('Bad amount');
  if (t.construction === undefined && t.logistic === undefined) delete T[uid];
  return ok(targetOf(w, b, kind));
}

function syncStore(w: World, p: PortRt): void {
  for (const kind of KINDS) {
    const item = SPEC[kind].item;
    const owned = p.b.inp[item] ?? 0;
    const target = targetOf(w, p.b, kind);
    const short = target - owned - p.st.inbound[kind];
    if (short > 0) {
      const n = Math.min(short, storeCount(w, p.world, item), PULL_PER_SEC);
      if (n > 0 && storeTake(w, p.world, item, n)) addOwned(p.b, item, n);
    } else if (owned > target) {
      // extras go back to the storehouse: idle docked robots only, the fullest first
      const list = p.st.dock[kind];
      const n = Math.min(owned - target, list.length, PULL_PER_SEC);
      if (n > 0) {
        list.sort((a, b) => a.e - b.e);
        for (let i = 0; i < n; i++) dequeue(p.st, list.pop()!.id);
        addOwned(p.b, item, -n);
        storeAdd(w, p.world, item, n);
      }
    }
    reconcile(w, p);
  }
}

// ------------------------------------------------------------------------------------------------ flights
function homeFor(w: World, j: JobState): PortRt | undefined {
  // the nearest roboport of the robot's network with room; its owner always has room (it counts the robot)
  const owner = portOf(w, j.bot.owner);
  const netId = owner?.net ?? j.net;
  let best: PortRt | undefined;
  let bd = Infinity;
  for (const p of robo(w).byWorld.get(j.world) ?? []) {
    if (p.net !== netId) continue;
    const room = p === owner || slotsOf(w, p.b, j.kind) - (p.b.inp[SPEC[j.kind].item] ?? 0) - p.st.inbound[j.kind] > 0;
    const d = flat(p.pos, j.pos);
    if (room && d < bd) {
      best = p;
      bd = d;
    }
  }
  return best;
}

function fly(w: World, j: JobState, to: Vec3, item: string | undefined, hover: number | undefined): void {
  const spec = SPEC[j.kind];
  const d = vdist(to, j.pos);
  const v = speedOf(w, j.kind);
  const powered = Math.min(d, j.bot.e * spec.range);
  const secs = Math.max(0.3, powered / v + (d - powered) / (v * EMPTY_SPEED));
  j.bot.e = Math.max(0, j.bot.e - d / spec.range);
  const t = now(w);
  j.fly = { from: j.pos, to, t0: t, secs, hover: hover ?? 0 };
  if (item !== undefined) j.fly.item = item;
  j.pos = to;
  j.t1 = t + secs;
}

/** nearest powered roboport of the robot's network to charge at */
function chargeStop(w: World, j: JobState): PortRt | undefined {
  let best: PortRt | undefined;
  let bd = Infinity;
  for (const p of robo(w).byWorld.get(j.world) ?? []) {
    if (p.net === j.net && p.b.sat > 0) {
      const d = flat(p.pos, j.pos);
      if (d < bd) {
        best = p;
        bd = d;
      }
    }
  }
  return best;
}

function startLeg(w: World, j: JobState): void {
  const leg = j.legs[j.li];
  if (!leg) {
    startHome(w, j);
    return;
  }
  const target = vadd(leg.pos, TARGET_LIFT);
  const need = vdist(target, j.pos) / SPEC[j.kind].range + (leg.work ? WORK_COST : 0);
  if (!j.charged && j.bot.e < MAX_CHARGE && j.bot.e - need < MIN_CHARGE) {
    const c = chargeStop(w, j);
    if (c && flat(c.pos, j.pos) > 1) {
      j.phase = 'tocharge';
      j.at = c.uid;
      fly(w, j, c.top, leg.carry ? j.item : undefined, undefined);
      return;
    } else if (c) {
      j.phase = 'charge'; // already over the pad
      j.at = c.uid;
      j.bot.visitor = true;
      enqueue(c.st, j.bot);
      return;
    }
  }
  j.charged = false;
  j.phase = 'leg';
  fly(w, j, target, leg.carry ? j.item : undefined, leg.work ? WORK_SECS : undefined);
}

/** A job's legs are over (or it gave up): release what it held (Logistics' done callbacks, kept as data). */
function release(w: World, done: JobDone): void {
  const L = lstate(w);
  if (done.busy) delete L.busy[done.busy];
  if (done.claim) {
    const left = (L.claimed[done.claim] ?? 0) - 1;
    if (left > 0) L.claimed[done.claim] = left;
    else delete L.claimed[done.claim];
  }
  if (done.req) {
    const left = (L.reqInbound[done.req.uid] ?? 0) - done.req.n;
    if (left > 0) L.reqInbound[done.req.uid] = left;
    else delete L.reqInbound[done.req.uid];
  }
}

function startHome(w: World, j: JobState): void {
  if (j.done) {
    const d = j.done;
    delete j.done;
    release(w, d);
  }
  const h = homeFor(w, j);
  if (!h) {
    // no roboport left on this world: the robot lands in the storehouse
    j.phase = 'lost';
    j.t1 = now(w);
    delete j.fly;
    return;
  }
  if (h.uid !== j.bot.owner) h.st.inbound[j.kind] += 1;
  j.home = h.uid;
  j.phase = 'home';
  fly(w, j, h.top, j.homeCarry ? j.item : undefined, undefined);
}

function dock(w: World, j: JobState): void {
  const kind = j.kind;
  const item = SPEC[kind].item;
  const owner = portOf(w, j.bot.owner);
  const home = portOf(w, j.home);
  if (home && home !== owner) home.st.inbound[kind] = Math.max(0, home.st.inbound[kind] - 1);
  if (!owner) return; // its roboport was picked up and refunded it
  owner.st.flying[kind] = Math.max(0, owner.st.flying[kind] - 1);
  if (home) {
    if (home !== owner) {
      addOwned(owner.b, item, -1);
      addOwned(home.b, item, 1);
      j.bot.owner = home.uid;
    }
    delete j.bot.visitor;
    j.bot.idle = now(w);
    home.st.dock[kind].push(j.bot);
    if (j.bot.e < MIN_CHARGE) enqueue(home.st, j.bot);
  } else {
    addOwned(owner.b, item, -1);
    storeAdd(w, j.world, item, 1);
  }
}

/**
 * Launch a robot of `kind` from network `netId` to fly `legs` in order, then dock. A leg's act runs on arrival;
 * returning false skips the remaining legs. Picks the roboport nearest the first leg that has a robot charged
 * enough for the whole trip (the fullest robot there). false = none ready.
 */
export function send(
  w: World, kind: BotKind, netId: string | undefined, legs: Leg[],
  opts: { item?: string; homeCarry?: boolean; done?: JobDone } = {},
): boolean {
  const R = robo(w);
  const n = netId !== undefined ? R.nets.get(netId) : undefined;
  if (!n || legs.length === 0) return false;
  const first = legs[0]!.pos;
  const range = SPEC[kind].range;
  let tail = 0;
  for (let i = 1; i < legs.length; i++) tail += vdist(legs[i]!.pos, legs[i - 1]!.pos);
  for (const l of legs) if (l.work) tail += WORK_COST * range;
  const last = legs[legs.length - 1]!.pos;
  const back = nearestPort(w, n.id, last);
  tail += back ? vdist(back.pos, last) : 0;
  let bestP: PortRt | undefined;
  let bestBot: BotState | undefined;
  let bestI = 0;
  let bd = Infinity;
  for (const p of n.ports) {
    const d = flat(p.pos, first);
    if (d < bd && p.st.dock[kind].length > 0) {
      const need = (vdist(first, p.top) + tail) / range;
      p.st.dock[kind].forEach((bot, i) => {
        const good = bot.e >= MAX_CHARGE || (!p.st.pad.includes(bot.id) && bot.e >= need + MIN_CHARGE);
        if (good && (bestP !== p || bot.e > bestBot!.e)) {
          bestP = p;
          bestBot = bot;
          bestI = i;
          bd = d;
        }
      });
    }
  }
  if (!bestP || !bestBot) return false;
  const p = bestP as PortRt;
  const pick = bestBot as BotState;
  p.st.dock[kind].splice(bestI, 1);
  dequeue(p.st, pick.id);
  p.st.flying[kind] += 1;
  pick.owner = p.uid;
  const j: JobState = { kind, world: p.world, net: n.id, bot: pick, legs, li: 0, pos: p.top, phase: 'start', t1: 0 };
  if (opts.item !== undefined) j.item = opts.item;
  if (opts.homeCarry) j.homeCarry = true;
  if (opts.done) j.done = opts.done;
  const L = lstate(w);
  L.jobs.push(j);
  L.launches += 1;
  startLeg(w, j);
  return true;
}

/** robots of `kind` in network netId docked and able to fly at least a short trip */
export function ready(w: World, netId: string | undefined, kind: BotKind): number {
  const n = netId !== undefined ? robo(w).nets.get(netId) : undefined;
  if (!n) return 0;
  let c = 0;
  for (const p of n.ports) {
    for (const bot of p.st.dock[kind]) {
      if (bot.e >= MAX_CHARGE || (!p.st.pad.includes(bot.id) && bot.e >= MIN_CHARGE + 0.05)) c++;
    }
  }
  return c;
}

function stepJobs(w: World): void {
  const L = lstate(w);
  const t = now(w);
  for (let i = L.jobs.length - 1; i >= 0; i--) {
    const j = L.jobs[i]!;
    if (j.phase === 'charge') {
      const c = portOf(w, j.at);
      if (j.bot.e >= MAX_CHARGE || !c || c.b.sat <= 0) {
        if (c) dequeue(c.st, j.bot.id);
        delete j.bot.visitor;
        j.charged = true;
        startLeg(w, j);
      }
    } else if (t >= j.t1 - 1e-9) {
      if (j.phase === 'leg') {
        const leg = j.legs[j.li]!;
        let go = true;
        if (leg.act && runAct(w, j, leg.act) === false) go = false;
        if (leg.work) j.bot.e = Math.max(0, j.bot.e - WORK_COST);
        if (go) {
          j.li += 1;
          startLeg(w, j);
        } else {
          startHome(w, j);
        }
      } else if (j.phase === 'tocharge') {
        const c = portOf(w, j.at);
        if (c && c.b.sat > 0) {
          j.phase = 'charge';
          j.bot.visitor = true;
          enqueue(c.st, j.bot);
        } else {
          j.charged = true;
          startLeg(w, j);
        }
      } else if (j.phase === 'home') {
        L.jobs.splice(i, 1);
        dock(w, j);
      } else if (j.phase === 'lost') {
        L.jobs.splice(i, 1);
        const owner = portOf(w, j.bot.owner);
        if (owner) {
          owner.st.flying[j.kind] = Math.max(0, owner.st.flying[j.kind] - 1);
          addOwned(owner.b, SPEC[j.kind].item, -1);
          storeAdd(w, j.world, SPEC[j.kind].item, 1);
        }
      }
    }
  }
}

// ------------------------------------------------------------------------------------------------ charging
function stepCharge(w: World, dt: number): void {
  const t = now(w);
  const L = lstate(w);
  // every robot a queue can name: docked ones and visitors charging mid-job
  const bots = new Map<number, BotState>();
  for (const p of robo(w).ports.values()) for (const kind of KINDS) for (const bot of p.st.dock[kind]) bots.set(bot.id, bot);
  for (const j of L.jobs) bots.set(j.bot.id, j.bot);
  for (const p of robo(w).ports.values()) {
    const st = p.st;
    st.queue = st.queue.filter((id) => bots.has(id));
    for (const kind of KINDS) {
      for (const bot of st.dock[kind]) {
        if (!st.queue.includes(bot.id) && bot.e < 1 && (bot.e < MIN_CHARGE || t - bot.idle >= IDLE_TOPUP)) enqueue(st, bot);
      }
    }
    // an unpowered roboport charges nothing, so its queued robots stay free to fly on what they have
    const sat = p.b.sat;
    const pads = padsOf(w, p.b);
    st.pad = [];
    let active = 0;
    const done: number[] = [];
    if (sat > 0) {
      for (let i = 0; i < Math.min(pads, st.queue.length); i++) {
        const bot = bots.get(st.queue[i]!)!;
        st.pad.push(bot.id);
        active++;
        bot.e = Math.min(1, bot.e + CHARGE_RATE * sat * dt);
        if (!bot.visitor && bot.e >= 1) done.push(bot.id);
      }
    }
    for (const id of done) dequeue(st, id);
    st.charging = active;
    p.b.extra = active * CHARGE_POWER;
  }
}

// ------------------------------------------------------------------------------------------------ logistic service
export interface LogiSession {
  net: string;
  list: { bot: BotState; left: number }[];
  i: number;
  budget: number;
}

/**
 * Logistics' machine service in a network's logistic area: logistic robots docked anywhere in the network each make
 * MOVES_PER_BOT item moves a second; a move drains the round trip to the nearest roboport / CARRY items.
 */
export function logiSession(w: World, netId: string): LogiSession {
  const n = robo(w).nets.get(netId);
  const list: LogiSession['list'] = [];
  const per = MOVES_PER_BOT * (1 + mod(w, 'droneSpeed'));
  for (const p of n?.ports ?? []) {
    for (const bot of p.st.dock.logistic) {
      if (bot.e >= MAX_CHARGE || (!p.st.pad.includes(bot.id) && bot.e >= MIN_CHARGE)) list.push({ bot, left: per });
    }
  }
  return { net: netId, list, i: 0, budget: list.length * per };
}

export function logiUse(w: World, sess: LogiSession, pos: Vec3, moves: number): void {
  if (moves <= 0) return;
  const p = nearestPort(w, sess.net, pos);
  const cost = ((p ? 2 * vdist(p.top, pos) : 60) + 8) / SPEC.logistic.range / CARRY;
  const t = now(w);
  while (moves > 0 && sess.i < sess.list.length) {
    const s = sess.list[sess.i]!;
    const k = Math.min(moves, s.left);
    s.left -= k;
    moves -= k;
    s.bot.e = Math.max(0, s.bot.e - k * cost);
    s.bot.idle = t;
    if (s.left <= 1e-6 || s.bot.e < MIN_CHARGE) sess.i += 1;
  }
}

/** where the logistic robots serving pos come from: the network's nearest roboport pad */
export function portPos(w: World, netId: string, pos: Vec3): Vec3 | undefined {
  return nearestPort(w, netId, pos)?.top;
}

// ------------------------------------------------------------------------------------------------ hands, belts, inserters
/** how many robots of `item` the roboport takes right now (Factory.accepts) */
export function portAccepts(w: World, b: BuildingState, item: string): number {
  const kind = ITEM_KIND[item];
  if (!kind || !isPort(w, b)) return 0;
  const p = portOf(w, b.uid);
  return Math.max(0, slotsOf(w, b, kind) - (b.inp[item] ?? 0) - (p ? p.st.inbound[kind] : 0));
}

/** take the docked robots out (Factory.take); robots out flying stay with the roboport */
export function takeDocked(w: World, b: BuildingState): Record<string, number> {
  const p = portOf(w, b.uid);
  const got: Record<string, number> = {};
  if (!p) return got;
  for (const kind of KINDS) {
    const list = p.st.dock[kind];
    const n = list.length;
    if (n > 0) {
      for (const bot of list) dequeue(p.st, bot.id);
      list.length = 0;
      addOwned(b, SPEC[kind].item, -n);
      got[SPEC[kind].item] = n;
    }
  }
  return got;
}

// ------------------------------------------------------------------------------------------------ lifecycle
/** every second: networks, dock targets, the storehouse (before ghosts.ts dispatches jobs) */
export function refreshRobots(w: World): void {
  const L = lstate(w);
  for (const p of robo(w).ports.values()) {
    reconcile(w, p);
    syncStore(w, p);
  }
  const t = now(w);
  if (t - L.launchT >= 60) {
    L.launchesPerMin = L.launches;
    L.launches = 0;
    L.launchT = t;
  }
}

/** every tick (0.2 s, the source's robot loop): batteries and flights */
export function stepRobots(w: World): void {
  // nothing to do until the logistics state exists (the per-second step creates it once a roboport stands)
  if (!w.state.logistics) return;
  stepCharge(w, w.db.dt);
  stepJobs(w);
}

// ------------------------------------------------------------------------------------------------ views
export interface BotCounts {
  total: number;
  ready: number;
  flying: number;
  docked: number;
  slots: number;
}

export interface NetSummary {
  id: string;
  world: string;
  ports: number;
  charging: number;
  queue: number;
  pads: number;
  powered: number;
  construction: BotCounts;
  logistic: BotCounts;
}

function netSummary(w: World, n: { id: string; world: string; ports: PortRt[] }): NetSummary {
  const out: NetSummary = {
    id: n.id, world: n.world, ports: n.ports.length, charging: 0, queue: 0, pads: 0, powered: 0,
    construction: { total: 0, ready: 0, flying: 0, docked: 0, slots: 0 },
    logistic: { total: 0, ready: 0, flying: 0, docked: 0, slots: 0 },
  };
  for (const kind of KINDS) {
    const q = out[kind];
    for (const p of n.ports) {
      q.total += p.b.inp[SPEC[kind].item] ?? 0;
      q.flying += p.st.flying[kind];
      q.docked += p.st.dock[kind].length;
      q.slots += slotsOf(w, p.b, kind);
    }
    q.ready = ready(w, n.id, kind);
  }
  for (const p of n.ports) {
    out.charging += p.st.charging;
    out.queue += Math.max(0, p.st.queue.length - padsOf(w, p.b));
    out.pads += padsOf(w, p.b);
    if (p.b.sat > 0) out.powered += 1;
  }
  return out;
}

export function netsView(w: World): NetSummary[] {
  return [...robo(w).nets.values()].map((n) => netSummary(w, n)).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

export interface PortInfo {
  net: string;
  network?: NetSummary;
  pads: number;
  charging: number;
  queue: number;
  logRange: number;
  conRange: number;
  bots: Record<BotKind, { owned: number; docked: number; flying: number; slots: number; target: number; charge: number; custom: boolean }>;
  chargeRate: number;
  chargePower: number;
  minCharge: number;
}

/** the Roboport's panel (Factory.info(uid).port) */
export function portInfo(w: World, uid: string): PortInfo | undefined {
  const p = portOf(w, uid);
  if (!p) return undefined;
  const n = robo(w).nets.get(p.net);
  const avg = (list: BotState[]): number => (list.length === 0 ? 1 : list.reduce((s, b) => s + b.e, 0) / list.length);
  const T = lstate(w).portTargets[uid];
  const bots = {} as PortInfo['bots'];
  for (const kind of KINDS) {
    bots[kind] = {
      owned: p.b.inp[SPEC[kind].item] ?? 0, docked: p.st.dock[kind].length, flying: p.st.flying[kind],
      slots: slotsOf(w, p.b, kind), target: targetOf(w, p.b, kind), charge: avg(p.st.dock[kind]), custom: T?.[kind] !== undefined,
    };
  }
  const out: PortInfo = {
    net: p.net, pads: padsOf(w, p.b), charging: p.st.charging, queue: Math.max(0, p.st.queue.length - padsOf(w, p.b)),
    logRange: logRange(w, p.b), conRange: conRange(w, p.b), bots, chargeRate: CHARGE_RATE, chargePower: CHARGE_POWER, minCharge: MIN_CHARGE,
  };
  if (n) out.network = netSummary(w, n);
  return out;
}

/** A robot in the air (render): the flight it is on, its battery and load. */
export interface RobotView {
  id: number;
  kind: BotKind;
  world: string;
  from: Vec3;
  to: Vec3;
  t0: number;
  secs: number;
  hover: number;
  item?: string;
  e: number;
  /** charging on a pad mid-job (drawn over the pad) */
  charging: boolean;
}

export function robotsView(w: World): RobotView[] {
  const out: RobotView[] = [];
  for (const j of w.state.logistics?.jobs ?? []) {
    if (!j.fly) continue;
    const v: RobotView = {
      id: j.bot.id, kind: j.kind, world: j.world, from: j.fly.from, to: j.fly.to, t0: j.fly.t0, secs: j.fly.secs,
      hover: j.fly.hover, e: j.bot.e, charging: j.phase === 'charge',
    };
    if (j.fly.item !== undefined) v.item = j.fly.item;
    out.push(v);
  }
  return out;
}
