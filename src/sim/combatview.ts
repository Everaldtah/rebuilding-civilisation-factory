// Read-only views of survival and combat for the renderer and the UI (the source's model attributes: Creature,
// Boss, Phase, Shield, Stunned, Stoned, Defense, AimAt, DomeOn ... and the Kingdom profile's vitals).
import { armorOf, bestWeapon, isStone, maxHp, walkBonus } from './combat';
import { BASE_BOSSES } from './combatdefs';
import { enemyDef } from './creatures';
import { defenseView } from './defenses';
import { reviveBlock, standingStatues } from './statues';
import type { CreatureState, StatueState, TelegraphState, VehicleState } from './types';
import { homeWorld, type World } from './world';

export interface CreatureView {
  id: number;
  kind: string;
  /** boss / minion def id */
  def?: string;
  name: string;
  x: number;
  z: number;
  facing: number;
  hp: number;
  max: number;
  hostile: boolean;
  boss: boolean;
  moving: boolean;
  stunned: boolean;
  /** ticks since the last hit (undefined: never hit) */
  hitAgo?: number;
  /** ticks since its last attack landed (undefined: none lately) */
  atkAgo?: number;
  /** body size multiplier (bosses' and units' `size`) */
  size: number;
  /** a character's look for a human boss (orrin / soren / halden ...) */
  char?: string;
  /** machine look id (minions) */
  look?: string;
  flying: boolean;
  phase?: number;
  phases?: number;
  shield?: string;
  waiting?: boolean;
}

export interface CombatView {
  on: boolean;
  hp: number;
  maxHp: number;
  hunger: number;
  wear?: string;
  armor: number;
  /** seconds until waking at the clearing (blacked out) */
  dead?: number;
  /** seconds of stone left */
  stone?: number;
  guard: boolean;
  calm: boolean;
  /** studs / s the game adds to the walk (Cola) */
  walkBonus: number;
  /** the weapon a swing uses right now (undefined: fists) */
  weapon?: string;
  weaponDmg: number;
  creatures: CreatureView[];
  tele: (TelegraphState & { left: number; total: number })[];
  statues: (StatueState & { open: boolean })[];
  decoys: { x: number; z: number }[];
  vehicles: VehicleState[];
  /** the boss a bar shows: the nearest awake one on the player's world */
  boss?: { id: string; name: string; title?: string; hp: number; max: number; phase: number; phases: number; shield?: string };
}

function creatureView(w: World, c: CreatureState): CreatureView {
  const d = c.boss || c.minion ? enemyDef(w, c.def) : undefined;
  const tick = w.state.tick;
  const v: CreatureView = {
    id: c.id, kind: c.kind, name: d?.name ?? (c.kind === 'raider' ? 'Raider' : c.kind === 'drone' ? 'Hush Drone' : c.kind[0]!.toUpperCase() + c.kind.slice(1)),
    x: c.x, z: c.z, facing: c.facing, hp: Math.max(0, c.hp), max: c.max, hostile: c.hostile, boss: c.boss === true, moving: c.moving === true,
    stunned: (c.stunUntil ?? 0) > tick, size: d?.size ?? 1, flying: d?.traits?.includes('flying') === true,
  };
  if (c.def) v.def = c.def;
  if (c.hitAt !== undefined) v.hitAgo = tick - c.hitAt;
  if (c.atkAt !== undefined && tick - c.atkAt < w.db.hz * 2) v.atkAgo = tick - c.atkAt;
  if (d?.char) v.char = d.char;
  if (d?.look) v.look = d.look;
  else if (c.minion && c.def) v.look = c.def;
  if (c.boss && d?.phases) {
    v.phase = c.phase ?? 1;
    v.phases = d.phases.length;
    if (c.shield) v.shield = c.shield.text ?? 'Shielded';
    if (c.waiting) v.waiting = true;
  }
  return v;
}

/** Everything the HUD and the renderer need about survival and fights this frame. */
export function combatView(w: World): CombatView {
  const c = w.state.combat;
  const on = w.state.settings.combat !== false && c !== undefined;
  const tick = w.state.tick;
  const world = w.state.player.world;
  const out: CombatView = {
    on, hp: c?.hp ?? maxHp(w), maxHp: maxHp(w), hunger: c?.hunger ?? 100, armor: armorOf(w), guard: (c?.guardUntil ?? 0) > tick,
    calm: (c?.calmUntil ?? 0) > tick, walkBonus: walkBonus(w), weaponDmg: 0, creatures: [], tele: [], statues: [], decoys: [], vehicles: [],
  };
  if (!c || !on) return out;
  if (c.wear) out.wear = c.wear;
  if (c.deadUntil !== undefined) out.dead = Math.max(0, (c.deadUntil - tick) / w.db.hz);
  if (isStone(w)) out.stone = ((c.stoneUntil ?? 0) - tick) / w.db.hz;
  const bw = bestWeapon(w);
  if (bw.item) out.weapon = bw.item;
  out.weaponDmg = bw.dmg;
  const p = w.state.player;
  let bd = Infinity;
  for (const cr of c.creatures) {
    if (cr.world !== world || cr.hp <= 0) continue;
    const v = creatureView(w, cr);
    out.creatures.push(v);
    if (cr.boss && cr.def && !cr.waiting) {
      const d = Math.hypot(cr.x - p.x, cr.z - p.z);
      if (d < bd) {
        bd = d;
        const def = enemyDef(w, cr.def);
        out.boss = { id: cr.def, name: def?.name ?? cr.def, hp: Math.max(0, cr.hp), max: cr.max, phase: cr.phase ?? 1, phases: def?.phases?.length ?? 1 };
        if (def?.title) out.boss.title = def.title;
        if (cr.shield) out.boss.shield = cr.shield.text ?? 'Shielded';
      }
    }
  }
  for (const t of c.tele) out.tele.push({ ...t, left: Math.max(0, (t.at - tick) / w.db.hz), total: (t.at - t.t0) / w.db.hz });
  if (world === homeWorld(w)) {
    for (const s of standingStatues(w)) out.statues.push({ ...s, open: reviveBlock(w, s) === undefined });
  }
  for (const d of c.decoys) out.decoys.push({ x: d.x, z: d.z });
  out.vehicles = c.vehicles.filter((v) => v.world === world);
  return out;
}

/** The name a "defeat" objective's enemy goes by (the Guide's EARTH_ENEMY / Bosses data). */
export function enemyName(w: World, id: string): string {
  if (id === 'raider') return 'Raiders';
  return enemyDef(w, id)?.name ?? BASE_BOSSES[id]?.name ?? id;
}

export { defenseView };
