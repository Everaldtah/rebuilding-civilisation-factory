// Item transport: belt topology and movement, splitters, undergrounds, unloaders, inserters, machine output onto belts
// (Factory rebuildTopo / stepBelt / tryMoveInto / stepUnloader / stepInserter / pushOutputs, rule for rule).
import { footprint } from './db';
import { accepts, insertInto } from './buildings';
import { storeCount, storeTake } from './inventory';
import type { BuildingState } from './types';
import { at, BELTISH, def, dir, setStatus, type World } from './world';

// ------------------------------------------------------------------------------------------ topology
/** Belts sorted so the ones nearest the end of a line move first (Factory rebuildTopo). */
export function rebuildTopo(w: World): void {
  w.rt.topoV += 1;
  const depth = new Map<string, number>();
  const belts: BuildingState[] = [];
  const ins: BuildingState[] = [];
  for (const b of w.state.buildings) {
    const k = def(w, b).kind;
    if (BELTISH[k]) belts.push(b);
    if (k === 'inserter') ins.push(b);
  }
  const depthOf = (b: BuildingState, guard: number): number => {
    const hit = depth.get(b.uid);
    if (hit !== undefined) return hit;
    if (guard > 400) return 0;
    const [dx, dz] = dir(b.rot);
    const nb = at(w, b.world, b.cx + dx, b.cz + dz);
    let dd = 0;
    if (nb && BELTISH[def(w, nb).kind] && nb !== b) {
      depth.set(b.uid, 1e6); // cycle guard
      dd = depthOf(nb, guard + 1) + 1;
    }
    depth.set(b.uid, dd);
    return dd;
  };
  for (const b of belts) depthOf(b, 0);
  belts.sort((a, c) => (depth.get(a.uid) ?? 0) - (depth.get(c.uid) ?? 0)); // stable: ties keep placement order
  w.rt.beltOrder = belts;
  w.rt.inserters = ins;
  w.rt.topoDirty = false;
}

/** Neighbouring belts (belt, underground, splitter) that do not point into b: where b pushes its outputs. */
export function outBelts(w: World, b: BuildingState): BuildingState[] {
  const hit = w.rt.outs.get(b.uid);
  if (hit && hit.v === w.rt.topoV) return hit.list;
  const [fw, fd] = footprint(def(w, b), b.rot);
  const cand: [number, number][] = [];
  for (let x = b.cx; x < b.cx + fw; x++) cand.push([x, b.cz - 1], [x, b.cz + fd]);
  for (let z = b.cz; z < b.cz + fd; z++) cand.push([b.cx - 1, z], [b.cx + fw, z]);
  const list: BuildingState[] = [];
  for (const [x, z] of cand) {
    const nb = at(w, b.world, x, z);
    if (!nb) continue;
    const k = def(w, nb).kind;
    if (k === 'belt' || k === 'underground' || k === 'splitter') {
      const [dx, dz] = dir(nb.rot);
      if (at(w, b.world, x + dx, z + dz) !== b) list.push(nb);
    }
  }
  w.rt.outs.set(b.uid, { v: w.rt.topoV, list });
  return list;
}

/** The direction (rot) from building b's footprint to an adjacent cell. */
function sideOf(w: World, b: BuildingState, x: number, z: number): number {
  const [fw, fd] = footprint(def(w, b), b.rot);
  if (z >= b.cz + fd) return 0;
  if (x >= b.cx + fw) return 1;
  if (z < b.cz) return 2;
  return 3;
}

function newTok(w: World): number {
  const t = w.state.nextTok;
  w.state.nextTok += 1;
  return t;
}

/** Put an item into a belt-like cell (it must be empty). `from` = direction it was moving, -1 = put down. */
export function setBeltItem(w: World, belt: BuildingState, item: string, from: number, tok?: number, tele = false): void {
  belt.item = item;
  belt.t = 0;
  belt.tok = tok ?? newTok(w);
  belt.from = from;
  if (tele) belt.tele = true;
  else delete belt.tele;
}

export function clearBeltItem(belt: BuildingState): void {
  delete belt.item;
  delete belt.tok;
  delete belt.from;
  delete belt.tele;
}

/** Factory pushOutputs: each empty output belt takes one output item, round-robin over the sorted output items. */
export function pushOutputs(w: World, b: BuildingState): void {
  const outs = outBelts(w, b);
  if (outs.length === 0) return;
  for (const belt of outs) {
    if (belt.item !== undefined) continue;
    const items = Object.keys(b.out).filter((k) => (b.out[k] ?? 0) > 0).sort();
    if (items.length === 0) return;
    b.rr = (b.rr % items.length) + 1;
    const item = items[b.rr - 1]!;
    const left = (b.out[item] ?? 0) - 1;
    if (left <= 0) delete b.out[item];
    else b.out[item] = left;
    setBeltItem(w, belt, item, sideOf(w, b, belt.cx, belt.cz));
  }
}

// ------------------------------------------------------------------------------------------ belts
function heavy(w: World, item: string): boolean {
  return w.db.items.get(item)?.heavy === true;
}

/** Factory tryMoveInto: `rot` is the direction the item moves. */
function tryMoveInto(w: World, rot: number, target: BuildingState | undefined, item: string, tok: number | undefined): boolean {
  if (!target) return false;
  if (heavy(w, item)) return false; // heavy cargo: terraform bots only
  const k = def(w, target).kind;
  if (BELTISH[k]) {
    if (target.item !== undefined) return false;
    if (k === 'unloader') return false;
    if ((target.rot + 2) % 4 === rot && k !== 'splitter') return false; // never into a belt facing back at us
    setBeltItem(w, target, item, rot, tok);
    return true;
  }
  if (accepts(w, target, item) >= 1) {
    insertInto(w, target, item, 1);
    return true;
  }
  return false;
}

export function stepBelt(w: World, b: BuildingState): void {
  if (b.item === undefined) return;
  const d = def(w, b);
  const ticks = d.kind === 'unloader' ? 1 : d.ticks ?? 2;
  b.t += 1;
  if (b.t < ticks) return;
  const item = b.item;
  const tok = b.tok;
  // underground entrance: teleport to the matching exit within reach
  if (d.kind === 'underground' && !b.tele) {
    const [dx, dz] = dir(b.rot);
    for (let i = 1; i <= (d.reach ?? 4) + 1; i++) {
      const o = at(w, b.world, b.cx + dx * i, b.cz + dz * i);
      if (o && o.id === b.id && o.rot === b.rot) {
        if (o.item === undefined) {
          setBeltItem(w, o, item, b.rot, tok, true);
          clearBeltItem(b);
        }
        return;
      }
    }
  }
  if (d.kind === 'splitter') {
    const fwd = b.rot;
    const l = (b.rot + 3) % 4;
    const r = (b.rot + 1) % 4;
    const order = b.filter ? (item === b.filter ? [fwd] : [l, r]) : [fwd, l, r];
    for (let i = 0; i < order.length; i++) {
      b.rr = (b.rr % order.length) + 1;
      const rot = order[b.rr - 1]!;
      const [dx, dz] = dir(rot);
      const target = at(w, b.world, b.cx + dx, b.cz + dz);
      if (target && target !== b && tryMoveInto(w, rot, target, item, tok)) {
        clearBeltItem(b);
        return;
      }
    }
    return;
  }
  const [dx, dz] = dir(b.rot);
  const target = at(w, b.world, b.cx + dx, b.cz + dz);
  if (target && target !== b && tryMoveInto(w, b.rot, target, item, tok)) clearBeltItem(b);
}

// ------------------------------------------------------------------------------------------ unloaders
export function stepUnloader(w: World, b: BuildingState): void {
  if (b.item !== undefined) return;
  const d = def(w, b);
  b.acc += w.db.dt * (d.rate ?? 2) * (1 + 0.25 * (b.lvl - 1));
  if (b.acc < 1) return;
  b.acc = 0;
  const [dx, dz] = dir(b.rot);
  const src = at(w, b.world, b.cx - dx, b.cz - dz);
  if (!src) {
    setStatus(b, 'no_input');
    return;
  }
  const filter = b.filter;
  const sk = def(w, src).kind;
  if (sk === 'storehouse') {
    if (!filter) {
      setStatus(b, 'idle');
      return;
    }
    if (storeTake(w, b.world, filter, 1)) {
      setBeltItem(w, b, filter, b.rot);
      setStatus(b, 'working');
    } else {
      setStatus(b, 'no_input');
    }
  } else if (sk === 'chest' || sk === 'machine' || sk === 'extractor') {
    const inv = sk === 'chest' ? src.inp : src.out;
    for (const item of Object.keys(inv).sort()) {
      const n = inv[item] ?? 0;
      if (n > 0 && (!filter || item === filter)) {
        if (n - 1 <= 0) delete inv[item];
        else inv[item] = n - 1;
        setBeltItem(w, b, item, b.rot);
        setStatus(b, 'working');
        return;
      }
    }
    setStatus(b, 'no_input');
  }
}

// ------------------------------------------------------------------------------------------ inserters
/** What the front cell can use: belts take anything (not unloaders), buildings what `accepts` allows. */
function frontWants(w: World, dst: BuildingState, item: string, filter: string | undefined): boolean {
  if (filter && item !== filter) return false;
  if (heavy(w, item)) return false;
  const k = def(w, dst).kind;
  if (BELTISH[k]) return k !== 'unloader';
  return accepts(w, dst, item) >= 1;
}

function sortedItems(inv: Record<string, number>): string[] {
  return Object.keys(inv).filter((k) => (inv[k] ?? 0) > 0).sort();
}

/** Picks one item from src that dst wants; returns [item, token] or undefined. */
function pickFrom(w: World, src: BuildingState, dst: BuildingState, filter: string | undefined): [string, number | undefined] | undefined {
  const k = def(w, src).kind;
  if (BELTISH[k]) {
    const item = src.item;
    if (item !== undefined && frontWants(w, dst, item, filter)) {
      const tok = src.tok;
      clearBeltItem(src);
      return [item, tok];
    }
    return undefined;
  }
  if (k === 'storehouse') {
    let cands: string[];
    const dk = def(w, dst).kind;
    const r = dst.recipe ? w.db.recipes.get(dst.recipe) : undefined;
    if (filter) cands = [filter];
    else if (dk === 'machine' && r) cands = Object.keys(r.ins).sort();
    else if (dk === 'lab') cands = w.db.allPacks;
    else return undefined;
    for (const item of cands) {
      if (storeCount(w, src.world, item) >= 1 && frontWants(w, dst, item, filter)) {
        storeTake(w, src.world, item, 1);
        return [item, undefined];
      }
    }
    return undefined;
  }
  const inv = k === 'chest' ? src.inp : k === 'machine' || k === 'extractor' ? src.out : undefined;
  if (!inv) return undefined;
  for (const item of sortedItems(inv)) {
    if (frontWants(w, dst, item, filter)) {
      const n = (inv[item] ?? 0) - 1;
      if (n <= 0) delete inv[item];
      else inv[item] = n;
      return [item, undefined];
    }
  }
  return undefined;
}

function dropInto(w: World, ins: BuildingState, dst: BuildingState, item: string): boolean {
  const k = def(w, dst).kind;
  if (BELTISH[k]) {
    if (k === 'unloader' || dst.item !== undefined) return false;
    setBeltItem(w, dst, item, ins.rot, ins.tok);
    return true;
  }
  if (accepts(w, dst, item) >= 1) {
    insertInto(w, dst, item, 1);
    return true;
  }
  return false;
}

/**
 * Factory stepInserter: empty-handed it picks from the cell `reach` behind (only what the front can take); holding an
 * item it swings for `ticks` (sped by power satisfaction), then drops into the cell `reach` in front.
 */
export function stepInserter(w: World, b: BuildingState): void {
  const d = def(w, b);
  const [dx, dz] = dir(b.rot);
  const r = d.reach ?? 1;
  const src = at(w, b.world, b.cx - dx * r, b.cz - dz * r);
  const dst = at(w, b.world, b.cx + dx * r, b.cz + dz * r);
  b.wants = false;
  let sat = 1;
  if ((d.power ?? 0) > 0) {
    b.wants = true;
    sat = b.sat;
    if (sat <= 0) {
      setStatus(b, 'no_power');
      return;
    }
  }
  const ticks = d.ticks ?? 3;
  if (b.item !== undefined) {
    if (b.t < ticks) {
      b.t = Math.min(ticks, b.t + sat);
      if (b.t < ticks) {
        setStatus(b, 'working');
        return;
      }
    }
    if (dst && dst !== b && dropInto(w, b, dst, b.item)) {
      delete b.item;
      delete b.tok;
      b.t = 0;
      b.dropAt = w.state.tick;
      setStatus(b, 'working');
    } else {
      setStatus(b, 'blocked');
    }
    return;
  }
  if (!dst || dst === b) {
    setStatus(b, 'idle');
    return;
  }
  if (!src || src === b) {
    setStatus(b, 'no_input');
    return;
  }
  const got = pickFrom(w, src, dst, b.filter);
  if (got) {
    b.item = got[0];
    b.tok = got[1] ?? newTok(w);
    b.t = 0;
    setStatus(b, 'working');
  } else {
    setStatus(b, 'no_input');
  }
}
