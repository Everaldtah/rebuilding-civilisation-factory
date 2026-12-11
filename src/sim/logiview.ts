// Read-only views of the logistics layer for the UI and the renderer (the Roblox edition's Logistics.view plus what
// its client reads off models: ghosts, deconstruction marks, ranges, robots in the air, lit lamps).
import { centerOf } from './buildings';
import { hubRange, isDroneHub } from './drones';
import {
  bpOn, crateStock, ghostList, ghostMissing, MAX_BLUEPRINTS, MAX_BP_SIZE, MAX_GHOSTS, MAX_PERSONAL, NEAR_RANGE,
} from './ghosts';
import { hasFlag } from './mods';
import { logbookPages } from './perks';
import { conRange, isPort, logRange, netsView, robo, SPEC, KINDS, slotsOf, type NetSummary } from './robots';
import { storeCount } from './inventory';
import type { GhostState } from './types';
import { def, type World } from './world';

export interface LogisticsView {
  /** flag logistics (Logistics Drones) */
  enabled: boolean;
  /** flag construction (Construction Bots) */
  construction: boolean;
  /** the blueprint tools (Blueprint Logbook or Construction Bots) */
  logbook: boolean;
  governor: boolean;
  limits: { kingdom: number; personal: number; size: number; ghosts: number; near: number };
  /** Drone Hubs (Roboports count in roboports / networks) */
  hubs: number;
  served: number;
  movesPerMin: number;
  blueprints: { name: string; count: number; w: number; d: number; book?: string }[];
  ghosts: number;
  bots: Record<'construction' | 'logistic', { total: number; busy: number; slots: number }>;
  roboports: number;
  networks: NetSummary[];
  launchesPerMin: number;
  /** buildings and nodes marked for deconstruction */
  decon: number;
  /** building id -> ghosts waiting for one (none in the store or a covered Bot Crate) */
  missing: Record<string, number>;
  jobs: number;
  crates: { store: number; request: number; idle: number };
}

export function logisticsView(w: World): LogisticsView {
  const L = w.state.logistics;
  let hubs = 0;
  let roboports = 0;
  const bots: LogisticsView['bots'] = { construction: { total: 0, busy: 0, slots: 0 }, logistic: { total: 0, busy: 0, slots: 0 } };
  for (const b of w.state.buildings) {
    const d = def(w, b);
    if (isDroneHub(d)) hubs++;
    if (isPort(w, b)) {
      roboports++;
      const st = L?.ports[b.uid];
      for (const kind of KINDS) {
        bots[kind].total += b.inp[SPEC[kind].item] ?? 0;
        bots[kind].busy += st?.flying[kind] ?? 0;
        bots[kind].slots += slotsOf(w, b, kind);
      }
    }
  }
  const blueprints = Object.entries(L?.blueprints ?? {}).map(([name, bp]) => {
    const e: LogisticsView['blueprints'][number] = { name, count: bp.list.length, w: bp.w, d: bp.d };
    if (bp.book !== undefined) e.book = bp.book;
    return e;
  }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const missing: Record<string, number> = {};
  for (const g of ghostList(w)) if (ghostMissing(w, g)) missing[g.id] = (missing[g.id] ?? 0) + 1;
  const crates = { store: 0, request: 0, idle: 0 };
  const covered = w.rt.crates?.covered;
  for (const b of w.state.buildings) {
    const bot = def(w, b).bot;
    if (!bot) continue;
    if (bot === 'store') crates.store++;
    else if (bot === 'request') crates.request++;
    if (!covered?.has(b.uid)) crates.idle++;
  }
  return {
    enabled: hasFlag(w, 'logistics'), construction: hasFlag(w, 'construction'), logbook: bpOn(w),
    governor: hasFlag(w, 'stock_governor'),
    limits: { kingdom: MAX_BLUEPRINTS, personal: Math.max(MAX_PERSONAL, logbookPages(w)), size: MAX_BP_SIZE, ghosts: MAX_GHOSTS, near: NEAR_RANGE },
    hubs, served: Object.keys(L?.served ?? {}).length, movesPerMin: L?.movesPerMin ?? 0, blueprints,
    ghosts: Object.keys(L?.ghosts ?? {}).length, bots, roboports, networks: L ? netsView(w) : [],
    launchesPerMin: L?.launchesPerMin ?? 0,
    decon: Object.keys(L?.decon ?? {}).length + Object.keys(L?.deconNodes ?? {}).length,
    missing, jobs: L?.jobs.length ?? 0, crates,
  };
}

export interface GhostView extends GhostState {
  /** neither in the store nor in a covered Bot Crate: the "missing materials" badge */
  missing: boolean;
  /** footprint centre in cells */
  x: number;
  z: number;
  /** a robot is on its way */
  busy: boolean;
}

/** Ghosts on a world (default: the player's), in id order. */
export function ghostsView(w: World, world = w.state.player.world): GhostView[] {
  const L = w.state.logistics;
  return ghostList(w, world).map((g) => {
    const d = w.db.buildings.get(g.id);
    const [x, z] = d ? centerOf(d, g.cx, g.cz, g.rot) : [g.cx + 0.5, g.cz + 0.5];
    return { ...g, missing: storeCount(w, g.world, g.id) < 1 && crateStock(w, g.world, g.id) < 1, x, z, busy: L?.busy[`g${g.gid}`] === true };
  });
}

/** What is marked for deconstruction: building uids and node ids. */
export function deconView(w: World): { uids: string[]; nodes: number[] } {
  const L = w.state.logistics;
  return {
    uids: Object.keys(L?.decon ?? {}),
    nodes: Object.keys(L?.deconNodes ?? {}).map(Number),
  };
}

/** A Drone Hub's or Roboport's reach (cells from the footprint centre; squares), for the range overlay. */
export interface RangeView {
  uid: string;
  x: number;
  z: number;
  /** drone / logistic square half-size */
  log: number;
  /** construction square half-size (Roboports) */
  con?: number;
  /** the Roboport network it belongs to */
  net?: string;
}

export function rangeOf(w: World, uid: string): RangeView | undefined {
  const b = w.rt.byUid.get(uid);
  if (!b) return undefined;
  const d = def(w, b);
  const [x, z] = centerOf(d, b.cx, b.cz, b.rot);
  if (isDroneHub(d)) return { uid, x, z, log: hubRange(w, b) };
  if (isPort(w, b)) {
    const out: RangeView = { uid, x, z, log: logRange(w, b), con: conRange(w, b) };
    const net = robo(w).ports.get(uid)?.net;
    if (net) out.net = net;
    return out;
  }
  return undefined;
}

/** Every range on the player's world (the construction / logistics overlay while a ghost or decon tool is out). */
export function rangesView(w: World): RangeView[] {
  const out: RangeView[] = [];
  for (const b of w.state.buildings) {
    if (b.world !== w.state.player.world) continue;
    const r = rangeOf(w, b.uid);
    if (r) out.push(r);
  }
  return out;
}

/** Roboport pads: docked robots and busy pads (WorldFx lights the busy pads). */
export function portsView(w: World): { uid: string; docked: number; charging: number; queue: number }[] {
  const L = w.state.logistics;
  if (!L) return [];
  return Object.entries(L.ports).map(([uid, st]) => ({
    uid, docked: st.dock.construction.length + st.dock.logistic.length, charging: st.charging,
    queue: Math.max(0, st.queue.length - st.charging),
  }));
}

/** Lamps that are lit (powered) on the player's world: centre in cells (the game draws their glow at night). */
export function lightsView(w: World): { uid: string; x: number; z: number }[] {
  const out: { uid: string; x: number; z: number }[] = [];
  for (const b of w.state.buildings) {
    const d = def(w, b);
    if (d.kind !== 'lamp' || b.world !== w.state.player.world || b.status !== 'working') continue;
    const [x, z] = centerOf(d, b.cx, b.cz, b.rot);
    out.push({ uid: b.uid, x, z });
  }
  return out;
}

/** Night as Survival reckons it (clock < 5.5 or > 19.5): lamps glow, the ground darkens. */
export function isNight(w: World): boolean {
  const c = w.state.env.clock;
  return c < 5.5 || c > 19.5;
}

/** 0 (day) .. 1 (deep night), easing over the hour around dusk and dawn, for the game's night tint and lamp glow. */
export function nightLevel(w: World): number {
  const c = w.state.env.clock;
  if (c >= 6.5 && c <= 18.5) return 0;
  if (c > 20.5 || c < 4.5) return 1;
  if (c > 18.5) return (c - 18.5) / 2;
  return (6.5 - c) / 2;
}
