// Render interpolation between two sim snapshots (the sim ticks at 5 Hz, the screen at display rate). Items carry a
// stable token, so the same item is matched between ticks whether it rides a belt or an inserter hand:
//   belt -> belt: straight lerp; belt -> hand: it waits on the belt while the open hand comes down to it, then rises
//   from that spot into the swing; hand -> belt: lerp from the hand to the drop point; hand -> machine: fades at the
//   hand; belt -> machine (end of line): slides on and fades; new items (machine outputs, unloaders): fade in.
// The held item's position (heldItemPos) is the one model both this file and the arm rig (armrig.ts) use, so the
// item never jumps between the belt, the hand and the drop.
import type { ArmView, BeltItemView, BuildingView } from '../sim/index';
import { BELT_ITEM_H, DIR, HAND_H } from './projection';

export interface Snap {
  tick: number;
  belts: BeltItemView[];
  arms: ArmView[];
  buildings: BuildingView[];
}

export interface ItemDraw {
  item: string;
  x: number;
  z: number;
  h: number;
  a: number;
}

export interface ArmDraw {
  uid: string;
  cx: number;
  cz: number;
  rot: number;
  reach: number;
  angle: number;
  status: string;
  /** item in the hand at this frame (with its opacity) */
  item?: string;
  itemA: number;
  /** the spot the held item was picked from (a belt), pulling the hand there near the pick-up end; see heldItemPos */
  pick?: PickPoint;
}

/** Where a held item was picked up (cells; h = height) and how strongly the hand is pulled there (0..1). */
export interface PickPoint {
  x: number;
  z: number;
  h: number;
  w: number;
}

interface Pos {
  x: number;
  z: number;
  h: number;
  hand: boolean;
  /** belt direction for extrapolating items that leave the belts */
  dx: number;
  dz: number;
}

/** Arm angle at a snapshot: 0 = over the pick-up cell, PI = over the drop cell; the return plays over `ticks`. */
export function armAngle(a: ArmView): number {
  if (a.holding !== undefined) return Math.PI * a.progress;
  if (a.sinceDrop !== undefined && a.sinceDrop < a.ticks) return Math.PI * (1 - a.sinceDrop / a.ticks);
  return 0;
}

/** Hand position (cells, ground plane) of an arm at `angle`: a half circle over the inserter's right side. */
export function handPos(cx: number, cz: number, rot: number, reach: number, angle: number): [number, number] {
  const [dx, dz] = DIR[rot]!;
  const [rx, rz] = DIR[(rot + 1) % 4]!;
  const L = reach * 0.92;
  const vx = -dx * Math.cos(angle) + rx * Math.sin(angle);
  const vz = -dz * Math.cos(angle) + rz * Math.sin(angle);
  return [cx + 0.5 + vx * L, cz + 0.5 + vz * L];
}

/** cells of height the held item rises mid-swing above HAND_H */
export const HAND_ARC = 0.1;
/** radians of swing over which a picked item eases from its pick-up spot onto the swing path */
const PICK_EASE = 1.0;

const smooth01 = (u: number) => {
  const v = Math.max(0, Math.min(1, u));
  return v * v * (3 - 2 * v);
};

/** Height (cells) of a held item along the swing: HAND_H at both ends, a little higher mid-swing. */
export function handHeight(angle: number): number {
  return HAND_H + HAND_ARC * Math.sin(Math.max(0, Math.min(Math.PI, angle)));
}

/**
 * The held item's position for an arm at `angle` (cells: ground x, z and height h): the swing path, pulled towards
 * the spot the item was picked from near the pick-up end (`pick`, weight `pick.w`), so an item lifted off a belt
 * starts exactly where the belt left it. The arm rig puts the hand here; Interp uses it for items leaving the hand.
 */
export function heldItemPos(cx: number, cz: number, rot: number, reach: number, angle: number, pick?: PickPoint): [number, number, number] {
  const [hx, hz] = handPos(cx, cz, rot, reach, angle);
  const h = handHeight(angle);
  if (!pick || !(pick.w > 0)) return [hx, hz, h];
  const f = Math.min(1, pick.w) * (1 - smooth01(angle / PICK_EASE));
  if (f <= 0) return [hx, hz, h];
  return [hx + (pick.x - hx) * f, hz + (pick.z - hz) * f, h + (pick.h - h) * f];
}

export class Interp {
  prev: Snap | undefined;
  cur: Snap | undefined;
  private prevPos = new Map<number, Pos>();
  private curTok = new Set<number>();
  private prevArms = new Map<string, ArmView>();
  private beltDir = new Map<string, [number, number]>();
  /** per arm: the spot its held item was picked from (a belt) and the item's token, while it holds that item */
  private picks = new Map<string, { tok: number; x: number; z: number; h: number }>();
  /** building views of the current snapshot by uid */
  byUid = new Map<string, BuildingView>();

  push(s: Snap): void {
    this.prev = this.cur;
    this.cur = s;
    this.byUid = new Map(s.buildings.map((b) => [b.uid, b]));
    for (const b of s.buildings) if (b.kind === 'belt' || b.kind === 'underground' || b.kind === 'splitter' || b.kind === 'unloader') this.beltDir.set(b.uid, [DIR[b.rot]![0], DIR[b.rot]![1]]);
    this.prevPos.clear();
    this.prevArms.clear();
    this.curTok.clear();
    for (const b of s.belts) this.curTok.add(b.tok);
    for (const a of s.arms) if (a.tok !== undefined) this.curTok.add(a.tok);
    const p = this.prev;
    if (!p) {
      this.picks.clear();
      return;
    }
    for (const b of p.belts) {
      const d = this.beltDir.get(b.uid) ?? [0, 0];
      this.prevPos.set(b.tok, { x: b.x, z: b.z, h: BELT_ITEM_H, hand: false, dx: d[0], dz: d[1] });
    }
    for (const a of p.arms) {
      this.prevArms.set(a.uid, a);
      if (a.tok !== undefined && a.holding !== undefined) {
        // where the hand held it (the same path the rig draws), so a drop starts from the hand
        const pk = this.picks.get(a.uid);
        const pick = pk && pk.tok === a.tok ? { x: pk.x, z: pk.z, h: pk.h, w: 1 } : undefined;
        const [hx, hz, hh] = heldItemPos(a.cx, a.cz, a.rot, a.reach, armAngle(a), pick);
        this.prevPos.set(a.tok, { x: hx, z: hz, h: hh, hand: true, dx: 0, dz: 0 });
      }
    }
    // pick-up spots: an arm that now holds an item that sat on a belt last tick keeps that spot while it holds it
    const picks = new Map<string, { tok: number; x: number; z: number; h: number }>();
    for (const a of s.arms) {
      if (a.holding === undefined || a.tok === undefined) continue;
      const old = this.picks.get(a.uid);
      if (old && old.tok === a.tok) {
        picks.set(a.uid, old);
        continue;
      }
      const from = this.prevPos.get(a.tok);
      if (from && !from.hand) picks.set(a.uid, { tok: a.tok, x: from.x, z: from.z, h: from.h });
    }
    this.picks = picks;
  }

  /** Replace the building list (after a command changed buildings between ticks). */
  setBuildings(list: BuildingView[]): void {
    if (!this.cur) return;
    this.cur = { ...this.cur, buildings: list };
    this.byUid = new Map(list.map((b) => [b.uid, b]));
  }

  /** Items on belts and in flight between belts and hands, at blend `t` (0 = previous tick, 1 = current tick). */
  items(t: number, out: ItemDraw[]): ItemDraw[] {
    out.length = 0;
    const cur = this.cur;
    if (!cur) return out;
    for (const b of cur.belts) {
      const p = this.prevPos.get(b.tok);
      if (!p) {
        out.push({ item: b.item, x: b.x, z: b.z, h: BELT_ITEM_H, a: Math.min(1, t * 1.5) });
      } else {
        out.push({ item: b.item, x: p.x + (b.x - p.x) * t, z: p.z + (b.z - p.z) * t, h: p.h + (BELT_ITEM_H - p.h) * t, a: 1 });
      }
    }
    // items that left the belts (into a machine / chest at the end of a line, or picked by an inserter this tick)
    for (const [tok, p] of this.prevPos) {
      if (this.curTok.has(tok) || p.hand) continue;
      const item = this.prevItem(tok);
      if (!item) continue;
      out.push({ item, x: p.x + p.dx * 0.5 * t, z: p.z + p.dz * 0.5 * t, h: p.h, a: 1 - t });
    }
    return out;
  }

  private prevItemCache = new Map<number, string>();
  private prevItemTick = -1;
  private prevItem(tok: number): string | undefined {
    const p = this.prev;
    if (!p) return undefined;
    if (this.prevItemTick !== p.tick) {
      this.prevItemCache.clear();
      for (const b of p.belts) this.prevItemCache.set(b.tok, b.item);
      for (const a of p.arms) if (a.tok !== undefined && a.holding) this.prevItemCache.set(a.tok, a.holding);
      this.prevItemTick = p.tick;
    }
    return this.prevItemCache.get(tok);
  }

  /** Inserter arms at blend `t`, with the item each holds (and items still waiting to be picked up, drawn by items()). */
  arms(t: number, out: ArmDraw[], pickups: ItemDraw[]): ArmDraw[] {
    out.length = 0;
    pickups.length = 0;
    const cur = this.cur;
    if (!cur) return out;
    for (const a of cur.arms) {
      const pa = this.prevArms.get(a.uid);
      const a1 = armAngle(a);
      const a0 = pa && pa.rot === a.rot ? armAngle(pa) : a1;
      const angle = a0 + (a1 - a0) * t;
      const d: ArmDraw = { uid: a.uid, cx: a.cx, cz: a.cz, rot: a.rot, reach: a.reach, angle, status: a.status, itemA: 0 };
      const pk = this.picks.get(a.uid);
      if (a.holding !== undefined) {
        const heldBefore = pa?.tok !== undefined && pa.tok === a.tok && pa.holding !== undefined;
        if (heldBefore) {
          d.item = a.holding;
          d.itemA = 1;
          if (pk && pk.tok === a.tok) d.pick = { x: pk.x, z: pk.z, h: pk.h, w: 1 };
        } else {
          // just picked up: the item waits where it was while the open hand comes down to it (reaching it at the end
          // of the tick, where the next tick starts it in the hand)
          const p = a.tok !== undefined ? this.prevPos.get(a.tok) : undefined;
          if (p && !p.hand) {
            pickups.push({ item: a.holding, x: p.x, z: p.z, h: p.h, a: 1 });
            if (pk && pk.tok === a.tok) d.pick = { x: pk.x, z: pk.z, h: pk.h, w: smooth01(t / 0.8) };
          } else if (t > 0.85) {
            d.item = a.holding;
            d.itemA = (t - 0.85) / 0.15;
          }
        }
      } else if (pa?.holding !== undefined && pa.tok !== undefined && !this.curTok.has(pa.tok)) {
        // dropped into a building this tick: fade out in the hand
        d.item = pa.holding;
        d.itemA = 1 - t;
      }
      out.push(d);
    }
    return out;
  }
}
