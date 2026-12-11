// Base defences (the Roblox edition's Services/Defenses, and Factory.stepSpecial's Watchtower): buildings with a
// `turret` or `shield` table fight hostiles near them. They work while powered (fire rate scales with power
// satisfaction; the EMP mine needs no power):
//
//   watchtower             a staffed tower shoots the nearest hostile within 90 studs every 1.5 s
//   tesla_coil_tower       arcs to the nearest hostile and chains on; every 3rd discharge is an EMP (robots stun)
//   coilgun_turret         a long-range slug with splash; 1 coil_slug a shot
//   sonic_emitter          an area pulse (sonic: x2 against stone armour)
//   emp_mine               a one-shot EMP blast when a hostile steps close; re-arms after 30 s with a battery
//   shield_dome_generator  a dome that soaks part of every hit on a player inside it and breaks stone pulses
//
// Port: ammo and batteries come from the defence's own input slots first (inserters and drones fill them: the
// buildings accept them), then from the world's storehouse as in the source.
import type { BuildingDef } from '../data/types';
import { TOWER_DAMAGE, TOWER_EVERY, TOWER_RANGE } from './combatdefs';
import { centerOf } from './buildings';
import { cs, damageCreature, distCells, hostilesNear, secs, studs } from './combat';
import { bagTake, storeCount, storeTake } from './inventory';
import { mod } from './mods';
import type { BuildingState, CreatureState, DefenseState, Result } from './types';
import { def, emit, homeWorld, type World } from './world';

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = (error: string): Result<never> => ({ ok: false, error });

type Turret = Record<string, number | string | boolean>;
const num = (t: Turret, k: string, d: number): number => (typeof t[k] === 'number' ? (t[k] as number) : d);
const str = (t: Turret, k: string): string | undefined => (typeof t[k] === 'string' ? (t[k] as string) : undefined);

export function isDefense(d: BuildingDef): boolean {
  return d.turret !== undefined || d.shield !== undefined;
}

function stateOf(w: World, b: BuildingState): DefenseState {
  const c = cs(w);
  let s = c.defs[b.uid];
  if (!s) {
    s = { next: 0, shots: 0, attr: 'ready' };
    const sh = def(w, b).shield;
    if (sh) s.pool = sh['absorb'] ?? 0;
    c.defs[b.uid] = s;
  }
  return s;
}

function powered(w: World, b: BuildingState): number {
  if ((def(w, b).power ?? 0) <= 0) return 1;
  return Math.min(1, Math.max(0, b.sat));
}

function dmgMult(w: World): number {
  return 1 + mod(w, 'combat') + mod(w, 'mech_dmg');
}

function center(w: World, b: BuildingState): [number, number] {
  return centerOf(def(w, b), b.cx, b.cz, b.rot);
}

/** The muzzle height in cells (the renderer draws shots from it): 0.85 x the building's height. */
function muzzleH(w: World, b: BuildingState): number {
  return ((def(w, b).h ?? 6) * 0.85) / w.db.data.config.CELL;
}

/** Takes one of `item` for a defence: its own input slots first (inserters / drones), then the world's store. */
function takeAmmo(w: World, b: BuildingState, item: string): boolean {
  const have = b.inp[item] ?? 0;
  if (have > 0) {
    if (have <= 1) delete b.inp[item];
    else b.inp[item] = have - 1;
    return true;
  }
  return storeTake(w, b.world, item, 1);
}

/** Ammo a defence can reach (its slots + the store). */
export function ammoFor(w: World, b: BuildingState): number {
  const t = def(w, b).turret;
  const item = t ? (str(t, 'ammoItem') ?? str(t, 'rearmItem')) : undefined;
  if (!item) return 0;
  return (b.inp[item] ?? 0) + storeCount(w, b.world, item);
}

/** How many of an ammo item a defence's slots take (Factory accepts): 20 slugs, 2 batteries. */
export function defenseAccepts(w: World, b: BuildingState, item: string): number {
  const t = def(w, b).turret;
  if (!t) return 0;
  if (str(t, 'ammoItem') === item) return Math.max(0, 20 - (b.inp[item] ?? 0));
  if (str(t, 'rearmItem') === item) return Math.max(0, 2 - (b.inp[item] ?? 0));
  return 0;
}

function nearest(list: CreatureState[], x: number, z: number, skip?: Set<number>): CreatureState | undefined {
  let best: CreatureState | undefined;
  let bd = Infinity;
  for (const h of list) {
    if (skip?.has(h.id) || h.hp <= 0) continue;
    const d = distCells(h.x, h.z, x, z);
    if (d < bd) {
      bd = d;
      best = h;
    }
  }
  return best;
}

// ------------------------------------------------------------------------------------------------ turrets
function aim(w: World, s: DefenseState, x: number, z: number): void {
  s.aim = [x, z];
  s.firedAt = w.state.tick;
}

function tesla(w: World, b: BuildingState, s: DefenseState, t: Turret, list: CreatureState[]): boolean {
  const [x, z] = center(w, b);
  const first = nearest(list, x, z);
  if (!first) return false;
  s.shots += 1;
  const every = num(t, 'stunEvery', 0);
  const dtype = every > 0 && s.shots % every === 0 ? 'emp' : (str(t, 'dtype') ?? 'energy');
  const hit = new Set<number>();
  const dmg = num(t, 'damage', 0) * dmgMult(w);
  const chain = num(t, 'chain', 1);
  const chainR = num(t, 'chainRange', 25);
  let cur: CreatureState | undefined = first;
  let from: [number, number] = [x, z];
  let h = muzzleH(w, b);
  for (let i = 1; cur && i <= chain; i++) {
    hit.add(cur.id);
    const at: [number, number] = [cur.x, cur.z];
    emit(w, { type: 'shot', from, to: at, style: dtype === 'emp' ? 'emp_zap' : 'zap', h });
    damageCreature(w, cur, dmg * 0.7 ** (i - 1), 'turret', dtype, [x, z]);
    if (i === chain) break;
    from = at;
    h = 0.4;
    cur = nearest(hostilesNear(w, at[0], at[1], chainR, b.world), at[0], at[1], hit);
  }
  aim(w, s, first.x, first.z);
  return true;
}

function coilgun(w: World, b: BuildingState, s: DefenseState, t: Turret, list: CreatureState[]): boolean {
  const [x, z] = center(w, b);
  const target = nearest(list, x, z);
  if (!target) return false;
  const ammo = str(t, 'ammoItem');
  if (ammo && !takeAmmo(w, b, ammo)) {
    s.attr = 'no_ammo';
    return false;
  }
  const dmg = num(t, 'damage', 0) * dmgMult(w);
  const dtype = str(t, 'dtype') ?? 'kinetic';
  const tx = target.x;
  const tz = target.z;
  emit(w, { type: 'shot', from: [x, z], to: [tx, tz], style: 'slug', h: muzzleH(w, b) });
  damageCreature(w, target, dmg, 'turret', dtype, [x, z]);
  const radius = num(t, 'radius', 0);
  if (radius > 0) {
    for (const h of hostilesNear(w, tx, tz, radius, b.world)) if (h !== target) damageCreature(w, h, dmg * 0.5, 'turret', dtype, [x, z]);
    emit(w, { type: 'blast', x: tx, z: tz, r: studs(w, radius), style: 'explode' });
  }
  aim(w, s, tx, tz);
  return true;
}

function sonic(w: World, b: BuildingState, s: DefenseState, t: Turret, list: CreatureState[]): boolean {
  if (list.length === 0) return false;
  const [x, z] = center(w, b);
  const dmg = num(t, 'damage', 0) * dmgMult(w);
  const r = num(t, 'radius', num(t, 'range', 30));
  let n = 0;
  for (const h of hostilesNear(w, x, z, r, b.world)) {
    damageCreature(w, h, dmg, 'turret', str(t, 'dtype') ?? 'sonic', [x, z]);
    n++;
  }
  if (n === 0) return false;
  emit(w, { type: 'blast', x, z, r: studs(w, r), style: 'sonic' });
  const f = nearest(list, x, z);
  if (f) aim(w, s, f.x, f.z);
  return true;
}

function mine(w: World, b: BuildingState, s: DefenseState, t: Turret, list: CreatureState[]): boolean {
  const tick = w.state.tick;
  if (s.spent) {
    if (tick < (s.rearmAt ?? 0)) return false;
    const item = str(t, 'rearmItem');
    if (item && !takeAmmo(w, b, item)) {
      s.attr = 'no_battery';
      return false;
    }
    s.spent = false;
    s.attr = 'ready';
    return false;
  }
  const [x, z] = center(w, b);
  if (!nearest(list, x, z)) return false;
  const dmg = num(t, 'damage', 0) * dmgMult(w);
  const r = num(t, 'radius', 18);
  for (const h of hostilesNear(w, x, z, r, b.world)) damageCreature(w, h, dmg, 'turret', str(t, 'dtype') ?? 'emp', [x, z]);
  emit(w, { type: 'blast', x, z, r: studs(w, r), style: 'emp' });
  s.spent = true;
  s.rearmAt = tick + secs(w, num(t, 'rearm', 30));
  s.attr = 'spent';
  return true;
}

const FIRE: Record<string, (w: World, b: BuildingState, s: DefenseState, t: Turret, list: CreatureState[]) => boolean> = {
  tesla_coil_tower: tesla,
  coilgun_turret: coilgun,
  sonic_emitter: sonic,
  emp_mine: mine,
};

// ------------------------------------------------------------------------------------------------ domes
function domeStep(w: World, b: BuildingState, s: DefenseState): void {
  const sh = def(w, b).shield!;
  const pw = powered(w, b);
  const max = (sh['absorb'] ?? 0) * (1 + mod(w, 'mech_hp'));
  s.max = max;
  if (pw > 0) s.pool = Math.min(max, (s.pool ?? 0) + (sh['regen'] ?? 40) * pw * w.db.dt);
  s.on = pw > 0 && (s.pool ?? 0) > 1;
  s.attr = pw > 0 ? 'ready' : 'no_power';
}

function domesAt(w: World, x: number, z: number): { b: BuildingState; s: DefenseState }[] {
  const c = w.state.combat;
  if (!c) return [];
  const out: { b: BuildingState; s: DefenseState }[] = [];
  const C = w.db.data.config.CELL;
  for (const uid of Object.keys(c.defs).sort()) {
    const s = c.defs[uid]!;
    if (!s.on) continue;
    const b = w.rt.byUid.get(uid);
    const sh = b ? def(w, b).shield : undefined;
    if (!b || !sh || b.world !== w.state.player.world) continue;
    const [bx, bz] = center(w, b);
    if (distCells(bx, bz, x, z) * C <= (sh['radius'] ?? 0)) out.push({ b, s });
  }
  return out;
}

/** Defenses.absorbAt: domes covering a point soak part of a hit; returns the damage that still lands. */
export function domeSoak(w: World, x: number, z: number, n: number): number {
  for (const { b, s } of domesAt(w, x, z)) {
    const mult = def(w, b).shield!['mult'] ?? 0.4;
    const soak = Math.min(n * (1 - mult), s.pool ?? 0);
    s.pool = (s.pool ?? 0) - soak;
    n -= soak;
    if (n <= 0) return 0;
  }
  return n;
}

/** Defenses.blockStone: a dome with `stonePulse` left in its pool breaks a stone pulse reaching a point. */
export function domeBlocksStone(w: World, x: number, z: number): boolean {
  for (const { b, s } of domesAt(w, x, z)) {
    const cost = def(w, b).shield!['stonePulse'] ?? 150;
    if ((s.pool ?? 0) >= cost) {
      s.pool = (s.pool ?? 0) - cost;
      return true;
    }
  }
  return false;
}

// ------------------------------------------------------------------------------------------------ the step
/** Defenses.step, every tick: domes charge, turrets pick targets and fire. Removed buildings are forgotten. */
export function stepDefenses(w: World): void {
  const c = cs(w);
  const tick = w.state.tick;
  for (const b of w.state.buildings) {
    const d = def(w, b);
    if (!isDefense(d)) continue;
    const s = stateOf(w, b);
    if (d.shield) {
      domeStep(w, b, s);
      continue;
    }
    // turrets fire on the player's area: the creatures elsewhere wait (frozen) where they are, out of the fight
    if (b.world !== w.state.player.world) continue;
    const t = d.turret!;
    const pw = powered(w, b);
    if (pw <= 0) {
      s.attr = 'no_power';
      continue;
    }
    if (tick < s.next && !s.spent) continue;
    const fire = FIRE[b.id];
    if (!fire) continue;
    const [x, z] = center(w, b);
    const list = hostilesNear(w, x, z, num(t, 'range', 30) + 4, b.world);
    if (fire(w, b, s, t, list)) {
      s.next = tick + secs(w, num(t, 'cd', 1) / Math.max(pw, 0.25));
      if (!s.spent) s.attr = 'ready';
    } else if (!s.spent && s.attr !== 'no_ammo') {
      s.attr = 'ready';
    }
    const ammo = str(t, 'ammoItem');
    if (s.attr === 'no_ammo' && ammo && ammoFor(w, b) > 0) s.attr = 'ready';
  }
  for (const uid of Object.keys(c.defs)) if (!w.rt.byUid.has(uid)) delete c.defs[uid];
}

/**
 * The Watchtower (Factory.stepSpecial, called every tick while staffed): every 1.5 s it shoots the nearest hostile
 * within 90 studs of its top (14 studs up) for 25 x (1 + worker bonus + mods.combat).
 */
export function towerStep(w: World, b: BuildingState, bonus: number): void {
  b.acc += w.db.dt;
  if (b.acc + 1e-9 < TOWER_EVERY) return;
  b.acc = 0;
  if (!w.state.combat || w.state.settings.combat === false) return;
  const [x, z] = center(w, b);
  const C = w.db.data.config.CELL;
  let best: CreatureState | undefined;
  let bd = TOWER_RANGE;
  for (const cr of w.state.combat.creatures) {
    if (!cr.hostile || cr.hp <= 0 || cr.world !== b.world) continue;
    const flat = distCells(cr.x, cr.z, x, z) * C;
    const d = Math.hypot(flat, 14 - 3);
    if (d < bd) {
      bd = d;
      best = cr;
    }
  }
  if (!best) return;
  const s = stateOf(w, b);
  emit(w, { type: 'shot', from: [x, z], to: [best.x, best.z], style: 'tower', h: 14 / C });
  aim(w, s, best.x, best.z);
  damageCreature(w, best, TOWER_DAMAGE * (1 + bonus + mod(w, 'combat')), 'tower', 'kinetic', [x, z]);
}

/** Defenses.request "rearm": a spent EMP mine re-armed by hand with a battery from the backpack. */
export function rearm(w: World, uid: string): Result<null> {
  const b = w.rt.byUid.get(uid);
  const t = b ? def(w, b).turret : undefined;
  if (!b || !t) return fail('Not a defence');
  const s = stateOf(w, b);
  if (!s.spent) return fail("It's already armed");
  const item = str(t, 'rearmItem');
  if (item && !bagTake(w, item, 1)) return fail('You need a battery');
  s.spent = false;
  s.rearmAt = 0;
  s.attr = 'ready';
  return ok(null);
}

/** Defenses view(b): what the machine panel shows for a defence. */
export function defenseView(w: World, uid: string): { attr: string; ammo?: number; ammoItem?: string; pool?: number; max?: number; on?: boolean; spent?: boolean; rearmIn?: number } | undefined {
  const b = w.rt.byUid.get(uid);
  if (!b) return undefined;
  const d = def(w, b);
  if (!isDefense(d) && b.id !== 'watchtower') return undefined;
  const s = w.state.combat?.defs[uid];
  const out: { attr: string; ammo?: number; ammoItem?: string; pool?: number; max?: number; on?: boolean; spent?: boolean; rearmIn?: number } = {
    attr: s?.attr ?? (powered(w, b) > 0 ? 'ready' : 'no_power'),
  };
  const t = d.turret;
  const item = t ? (str(t, 'ammoItem') ?? str(t, 'rearmItem')) : undefined;
  if (item) {
    out.ammoItem = item;
    out.ammo = ammoFor(w, b);
  }
  if (d.shield) {
    out.pool = Math.floor(s?.pool ?? d.shield['absorb'] ?? 0);
    out.max = Math.floor(s?.max ?? d.shield['absorb'] ?? 0);
    out.on = s?.on === true;
  }
  if (s?.spent) {
    out.spent = true;
    out.rearmIn = Math.max(0, Math.ceil(((s.rearmAt ?? 0) - w.state.tick) / w.db.hz));
  }
  return out;
}

export { homeWorld };
