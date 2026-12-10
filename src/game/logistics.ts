// Logistics in the game shell: the blueprint / deconstruction tool state and the picture of the logistics layer
// (ghosts, decon marks, reach squares, the stamp preview, drones and robots in the air, night lamps).
//
// Presentation is deterministic. The sim only says that a hub drone carried an item from A to B (the `drone` event,
// as the Roblox edition's Logistics sends droneFx to WorldFx); the game flies it on sim time ((tick - 1 + blend) * dt),
// with WorldFx's shape: smoothstep along the line, an arc 3 + clamp(dist * 0.25, 4, 14) studs high, clamp(dist / 28,
// 0.8, 4) s, at most 24 hub drones at once; a Roboport network's logistic robot (style "logistic") flies level 3 studs
// up for clamp(dist / 14, 0.8, 4) s. Construction and logistic robots on jobs come straight from the sim's flights
// (robotsView: from, to, t0, secs), so a paused game freezes them and a reloaded save shows them where they were.
import {
  Blueprint, deconView, footprint, getBp, ghostsView, hasFlag, lightsView, nightLevel, previewPlace, rangeOf, rangesView, robotsView,
  type Lib, type SimEvent, type World,
} from '../sim/index';
import type { FlyerDraw, LogisticsDraw, StampCellDraw } from '../render/logistics';

export type LogiMode = 'copy' | 'cut' | 'save' | 'decon' | 'stamp';

/** The blueprint / deconstruction tool in hand (the build tool's other modes). */
export interface LogiTool {
  mode: LogiMode;
  /** stamp: which blueprint; save: the name and library to save under */
  lib?: Lib;
  name?: string;
  /** stamp: quarter turns and the left-right mirror */
  rot: number;
  flip: boolean;
  /** decon: unmark instead of mark (Shift does the same) */
  unmark?: boolean;
}

interface Hop {
  world: string;
  fx: number;
  fz: number;
  tx: number;
  tz: number;
  t0: number;
  dur: number;
  lift: number;
  item: string;
  logistic: boolean;
}

const MAX_HOPS = 24;
/** stamp previews check placement for this many buildings (the rest draw as valid) */
const PREVIEW_CHECKS = 240;

const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));

export class LogiFx {
  private hops: Hop[] = [];

  clear(): void {
    this.hops.length = 0;
  }

  /** A sim event of this tick (t = sim time the tick began). */
  onEvent(w: World, e: SimEvent, t: number): void {
    if (e.type !== 'drone') return;
    const C = w.db.data.config.CELL;
    const dist = Math.hypot(e.to[0] - e.from[0], e.to[1] - e.from[1]) * C;
    const logistic = e.style === 'logistic';
    if (!logistic) {
      let live = 0;
      for (const h of this.hops) if (!h.logistic && t < h.t0 + h.dur) live++;
      if (live >= MAX_HOPS) return;
    }
    this.hops.push({
      world: e.world, fx: e.from[0], fz: e.from[1], tx: e.to[0], tz: e.to[1], t0: t, item: e.item, logistic,
      dur: clamp(dist / (logistic ? 14 : 28), 0.8, 4), lift: logistic ? 0 : clamp(dist * 0.25, 4, 14),
    });
  }

  /** Everything in the air on the player's world at sim time t. */
  flyers(w: World, t: number): FlyerDraw[] {
    const C = w.db.data.config.CELL;
    const world = w.state.player.world;
    const out: FlyerDraw[] = [];
    this.hops = this.hops.filter((h) => t < h.t0 + h.dur);
    for (const h of this.hops) {
      if (h.world !== world || t < h.t0) continue;
      const p = clamp((t - h.t0) / h.dur, 0, 1);
      const e = h.logistic ? p : p * p * (3 - 2 * p);
      out.push({
        kind: h.logistic ? 'logistic' : 'drone', x: h.fx + (h.tx - h.fx) * e, z: h.fz + (h.tz - h.fz) * e,
        h: (3 + h.lift * Math.sin(Math.PI * p)) / C, heading: Math.atan2(h.tz - h.fz, h.tx - h.fx), item: h.item,
      });
    }
    for (const r of robotsView(w)) {
      if (r.world !== world) continue;
      const p = r.secs > 0 ? clamp((t - r.t0) / r.secs, 0, 1) : 1;
      const f: FlyerDraw = {
        kind: r.kind, x: (r.from.x + (r.to.x - r.from.x) * p) / C, z: (r.from.z + (r.to.z - r.from.z) * p) / C,
        h: Math.max(0.4, (r.from.y + (r.to.y - r.from.y) * p) / C), heading: Math.atan2(r.to.z - r.from.z, r.to.x - r.from.x),
        e: r.e, charging: r.charging,
      };
      if (r.item !== undefined) f.item = r.item;
      out.push(f);
    }
    return out;
  }
}

/** Ghost placement instead of a real building: Construction Bots researched and ghost mode, Shift, or none in the bag. */
export function ghostPlacing(w: World, id: string, ghostMode: boolean, shift: boolean): boolean {
  if (!hasFlag(w, 'construction')) return false;
  return ghostMode || shift || (w.state.player.bag[id] ?? 0) <= 0;
}

export interface StampPreview {
  cells: StampCellDraw[];
  /** anchor (top-left) cell bpPlace takes */
  cx: number;
  cz: number;
  label: string;
  reason?: string;
}

/** The blueprint under the cursor, centred on it, with each building's placement checked. */
export function stampPreview(w: World, t: LogiTool, cell: [number, number]): StampPreview {
  const lib = t.lib ?? 'kingdom';
  const got = getBp(w, lib, t.name);
  const label = `${lib === 'clip' ? 'Clipboard' : t.name ?? 'Blueprint'}${t.flip ? ' (mirrored)' : ''}`;
  if (!got.ok) return { cells: [], cx: cell[0], cz: cell[1], label, reason: got.error };
  const bp = got.value;
  const [sw, sd] = Blueprint.size(bp, t.rot);
  const cx = cell[0] - Math.floor(sw / 2);
  const cz = cell[1] - Math.floor(sd / 2);
  const cells: StampCellDraw[] = [];
  let bad = 0;
  for (const pl of Blueprint.transform(w.db, bp, t.rot, t.flip)) {
    if (pl.def.protected || pl.def.kind === 'storehouse') continue;
    const x = cx + pl.ax;
    const z = cz + pl.az;
    const ok = cells.length >= PREVIEW_CHECKS || previewPlace(w, pl.e.id, x, z, pl.rot).ok;
    if (!ok) bad++;
    cells.push({ id: pl.e.id, cx: x, cz: z, rot: pl.rot, ok });
  }
  const out: StampPreview = { cells, cx, cz, label: `${label}  ${cells.length - bad}/${cells.length}` };
  if (cells.length > 0 && bad === cells.length) out.reason = 'Nothing fits there';
  return out;
}

/** Footprints marked for deconstruction on the player's world. */
export function deconRects(w: World): [number, number, number, number][] {
  const out: [number, number, number, number][] = [];
  const dv = deconView(w);
  const world = w.state.player.world;
  for (const uid of dv.uids) {
    const b = w.rt.byUid.get(uid);
    if (!b || b.world !== world) continue;
    const d = w.db.buildings.get(b.id);
    if (!d) continue;
    const [fw, fd] = footprint(d, b.rot);
    out.push([b.cx, b.cz, fw, fd]);
  }
  if (dv.nodes.length > 0) {
    const want = new Set(dv.nodes);
    // gather nodes live on the home world only
    for (const n of w.state.nodes) if (want.has(n.id)) out.push([n.cx, n.cz, 1, 1]);
  }
  return out;
}

/** The world part of the logistics layer (cached per tick by the caller): ghosts, decon marks, lamps. */
export function logisticsStatic(w: World, night: boolean): Omit<LogisticsDraw, 'flyers'> {
  const d: Omit<LogisticsDraw, 'flyers'> = {
    ghosts: w.state.logistics ? ghostsView(w).map((g) => ({ id: g.id, cx: g.cx, cz: g.cz, rot: g.rot, missing: g.missing, busy: g.busy })) : [],
    decon: w.state.logistics ? deconRects(w) : [],
  };
  if (night) {
    const n = nightLevel(w);
    if (n > 0) {
      d.night = n;
      d.lights = lightsView(w);
    }
  }
  return d;
}

/** Reach squares: every hub and roboport while a logistics tool (or one of them) is in hand, else the selected one's. */
export function rangesFor(w: World, all: boolean, selected: string | undefined): LogisticsDraw['ranges'] {
  const list = all ? rangesView(w) : selected ? [rangeOf(w, selected)].filter((r) => r !== undefined) : [];
  if (list.length === 0) return undefined;
  return list.map((r) => {
    const o: NonNullable<LogisticsDraw['ranges']>[number] = { x: r.x, z: r.z, log: r.log, hub: r.con === undefined };
    if (r.con !== undefined) o.con = r.con;
    return o;
  });
}
