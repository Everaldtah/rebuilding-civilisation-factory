// Survival and the player's side of combat (the Roblox edition's Services/Survival): health and hunger, eating and
// healing, outfits, damage types, blacking out and waking at the clearing, the stone pulse (petrify / Dawnwater),
// swings, throws and area hits. Creatures, defences, statues and machines live in creatures.ts, defenses.ts,
// statues.ts and mechs.ts; the per-tick order is stepCombat (below).
//
// Positions are cells (state.player.x/z, creature x/z); the source's distances are studs (combatdefs.ts) and are
// divided by Config.CELL where compared. Times are ticks. The combat state has its own random stream (CombatState.rng),
// so adding it moved none of the factory's draws.
import { suitAbsorb, suitResist } from './suit';
import type { Counts } from '../data/types';
import {
  ATTACK_GAP, ATTACK_REACH, DEATH_HUNGER, FIST, REGEN_ABOVE, REGEN_HPS, RESPAWN_SECS, STARVE_DPS, STONE_NOTE, THROW_DAMAGE,
  THROW_RADIUS, THROW_RANGE,
} from './combatdefs';
import { centerOf } from './buildings';
import {
  bossDef, hasTrait, killCreature, populate, spawnBossFor, stepCreatures, stepTelegraphs,
} from './creatures';
import { stepDefenses, domeSoak, domeBlocksStone } from './defenses';
import { bagAdd, bagCount, bagTake } from './inventory';
import { dropCrew, mechAbsorb, mechStone, stepMechs, vehicleDomeSoak } from './mechs';
import { mod } from './mods';
import { seedRng } from './rng';
import { computeSites, placeRestone, placeStatues, stepStatues } from './statues';
import { storyEvent } from './story';
import type { CombatState, CreatureState, Result } from './types';
import { def, emit, homeWorld, notify, planetOf, type World } from './world';
import { arrivalCell } from './areas';
import { fleetUpkeep } from './fleet';

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = (error: string): Result<never> => ({ ok: false, error });

/** Damage types (CONTRACTS "Combat"): kinetic (default) | energy | heat | sonic | emp | stone | hazard. */
export type DType = 'kinetic' | 'energy' | 'heat' | 'sonic' | 'emp' | 'stone' | 'hazard' | string;

export function combatOn(w: World): boolean {
  return w.state.settings.combat !== false;
}

/** studs -> cells */
export function studs(w: World, n: number): number {
  return n / w.db.data.config.CELL;
}

export function secs(w: World, s: number): number {
  return Math.round(s * w.db.hz);
}

/** Kingdom.maxHp: Config.START_HP + mods.health. */
export function maxHp(w: World): number {
  return w.db.data.config.START_HP + mod(w, 'health');
}

/** The combat state, created on first use (sites, statues and the random stream are fixed then). */
export function cs(w: World): CombatState {
  let c = w.state.combat;
  if (!c) {
    c = {
      rng: seedRng((w.state.rng ^ 0x2c0b7a11) >>> 0),
      hp: maxHp(w),
      hunger: 100,
      lastAttack: -1e9,
      creatures: [],
      nextId: 1,
      tele: [],
      decoys: [],
      sites: {},
      statues: [],
      nextStatue: 1,
      defs: {},
      hangar: {},
      vehicles: [],
      nextVid: 1,
      killed: {},
    };
    w.state.combat = c;
    // the sites and statues stand on the home map: made when the player is there (stepCombat: homeSites)
    if (w.state.player.world === homeWorld(w)) homeSites(w, c);
  }
  return c;
}

/** The home area's landmark sites and statues (WorldGen), once; and statues re-stoned while the player was away. */
function homeSites(w: World, c: CombatState): void {
  if (!c.sites['camp']) {
    c.sites = computeSites(w);
    placeStatues(w);
  }
  if (c.restoneLater?.length) {
    const ids = c.restoneLater;
    delete c.restoneLater;
    for (const id of ids) placeRestone(w, id);
  }
}

/** The camp: the home storehouse's centre (the source's clearing at the world origin), cells. */
export function camp(w: World): [number, number] {
  const home = homeWorld(w);
  const sh = w.state.buildings.find((b) => b.id === 'storehouse' && b.world === home);
  if (sh) return centerOf(def(w, sh), sh.cx, sh.cz, sh.rot);
  return [w.state.map.width / 2, w.state.map.height / 2];
}

/** Where a player wakes up after blacking out (in front of the storehouse, as a new world starts). */
export function spawnPoint(w: World): [number, number] {
  const home = homeWorld(w);
  const sh = w.state.buildings.find((b) => b.id === 'storehouse' && b.world === home);
  if (sh) return [sh.cx + 1.5, sh.cz + 4.5];
  return [w.state.map.width / 2, w.state.map.height / 2];
}

export function isDead(w: World): boolean {
  return w.state.combat?.deadUntil !== undefined;
}

export function isStone(w: World): boolean {
  const c = w.state.combat;
  return c !== undefined && (c.stoneUntil ?? 0) > w.state.tick;
}

/** The player can be seen / hit by creatures: alive, not stone, not calmed (Survival nearestPlayer). */
export function targetable(w: World): boolean {
  const c = w.state.combat;
  if (!c || c.deadUntil !== undefined) return false;
  if (w.state.versus?.raid?.away) return false; // in a Versus raid arena (versus.ts)
  if ((c.stoneUntil ?? 0) > w.state.tick) return false;
  if ((c.calmUntil ?? 0) > w.state.tick) return false;
  return true;
}

export function distCells(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(ax - bx, az - bz);
}

/** The player's distance to a point, studs. */
export function playerStuds(w: World, x: number, z: number): number {
  const p = w.state.player;
  return distCells(p.x, p.z, x, z) * w.db.data.config.CELL;
}

// ------------------------------------------------------------------------------------------------ vitals
/**
 * Survival.damagePlayer: domes and a crewed machine soak first, Spear Wall halves, carried suits resist their damage
 * type, a worn outfit softens kinetic hits (never heat, cold, stone or hazards). Nothing hurts a person of stone.
 */
export function damagePlayer(w: World, n: number, dtype: DType = 'kinetic'): number {
  const c = cs(w);
  if (c.deadUntil !== undefined || n <= 0) return 0;
  if ((c.stoneUntil ?? 0) > w.state.tick) return 0;
  n = vehicleDomeSoak(w, w.state.player.x, w.state.player.z, n);
  if (n <= 0) return 0;
  n = domeSoak(w, w.state.player.x, w.state.player.z, n);
  if (n <= 0) return 0;
  n = mechAbsorb(w, n, dtype);
  if (n <= 0) return 0;
  n = suitAbsorb(w, n, dtype); // the Starward Suit's deflector (suit.ts); never hazards or stone
  if (n <= 0) return 0;
  if ((c.guardUntil ?? 0) > w.state.tick) n *= 0.5;
  {
    // carried suits (resist = { heat = 0.5 } ...): the best one applies
    let best = 1;
    for (const [id, k] of Object.entries(w.state.player.bag)) {
      const r = w.db.items.get(id)?.resist?.[dtype];
      if (k > 0 && r !== undefined) best = Math.min(best, r);
    }
    best = Math.min(best, suitResist(w, dtype)); // the powered suit's filters
    n *= best;
  }
  if (c.wear && dtype === 'kinetic') {
    const armor = Number((w.db.items.get(c.wear)?.wear as { armor?: number } | undefined)?.armor ?? 0);
    if (bagCount(w, c.wear) > 0) n *= 1 - armor;
  }
  if (n <= 0) return 0;
  c.hp -= n;
  emit(w, { type: 'hurt', n, dtype });
  if (c.hp <= 0) blackOut(w);
  return n;
}

/** Survival setupCharacter Died: hunger back up to 50, a note, and the clearing after Players.RespawnTime. */
function blackOut(w: World): void {
  const c = cs(w);
  c.hp = 0;
  c.hunger = Math.max(c.hunger, DEATH_HUNGER);
  c.deadUntil = w.state.tick + secs(w, RESPAWN_SECS);
  delete c.stoneUntil;
  dropCrew(w);
  notify(w, 'You blacked out. You wake up back at the clearing.', 'bad');
  emit(w, { type: 'died' });
}

/**
 * Travel.respawnPoint: you wake on the area you blacked out on. The home area: the clearing (spawnPoint); another Earth
 * region: its spawn; the Moon or a planet: beside the first shelter there (habitats are respawn points: size[2] x 2 + 6
 * studs in front of it), else the landing site.
 */
export function respawnPoint(w: World): [number, number] {
  const area = w.state.player.world;
  const home = homeWorld(w);
  if (area === home) return spawnPoint(w);
  if (planetOf(w, area) !== home) {
    const C = w.db.data.config.CELL;
    const M = w.state.map;
    for (const b of w.state.buildings) {
      if (b.world !== area) continue;
      const d = def(w, b);
      if (!d.shelter) continue;
      const [x, z] = centerOf(d, b.cx, b.cz, b.rot);
      return [Math.min(Math.max(x, 0.5), M.width - 0.5), Math.min(Math.max(z + (d.size[1] * 2 + 6) / C, 0.5), M.height - 0.5)];
    }
  }
  return arrivalCell(w, area, 'land');
}

function respawn(w: World): void {
  const c = cs(w);
  delete c.deadUntil;
  c.hp = maxHp(w);
  const [x, z] = respawnPoint(w);
  w.state.player.x = x;
  w.state.player.z = z;
  emit(w, { type: 'respawn', x, z });
}

/** Survival.healNear for the one player: up to max health. Returns the hp gained. */
export function healPlayer(w: World, n: number): number {
  const c = cs(w);
  if (c.deadUntil !== undefined || n <= 0) return 0;
  const before = c.hp;
  c.hp = Math.min(maxHp(w), c.hp + n);
  return c.hp - before;
}

/**
 * Survival without the creature loop (kept for callers of space part 1): blacking out and waking, stone wearing off
 * and the vitals. Since space part 2 step.ts runs stepCombat on every area, which does all of this too.
 */
export function stepSurvivalAbroad(w: World): void {
  if (!combatOn(w)) return;
  const c = cs(w);
  const tick = w.state.tick;
  if (c.deadUntil !== undefined && tick >= c.deadUntil) respawn(w);
  if (c.stoneUntil !== undefined && tick >= c.stoneUntil) unpetrify(w);
  if (tick % w.db.hz === 0) stepVitals(w);
}

/** The vitals loop (Survival.start, once a second): hunger drains, starving hurts, a full belly heals. */
function stepVitals(w: World): void {
  const c = cs(w);
  const drain = w.db.data.config.HUNGER_DRAIN / (1 + mod(w, 'hunger'));
  c.hunger = Math.max(0, c.hunger - drain);
  if (c.deadUntil !== undefined) return;
  const max = maxHp(w);
  if (c.hp > max) c.hp = max;
  if (c.hunger <= 0) {
    c.hp -= STARVE_DPS;
    if (c.hp <= 0) blackOut(w);
  } else if (c.hunger > REGEN_ABOVE && c.hp < max) {
    c.hp = Math.min(max, c.hp + REGEN_HPS);
  }
}

/** Survival.use: eat food (Easy fills 50% more) or apply medicine; Cola: +6 walk speed for 20 s. */
export function useItem(w: World, item: string): Result<{ food: number; heal: number }> {
  if (!combatOn(w)) return fail('Survival is off in this world');
  const it = w.db.items.get(item);
  if (!it) return fail('Unknown item');
  if (!(it.food || it.heal)) return fail("You can't use that directly");
  const c = cs(w);
  if (c.deadUntil !== undefined) return fail('You blacked out');
  if (!bagTake(w, item, 1)) return fail('You have none');
  let food = 0;
  if (it.food) {
    const mult = w.db.difficulty[w.state.difficulty]?.food ?? 1;
    const before = c.hunger;
    c.hunger = Math.min(100, c.hunger + it.food * mult);
    food = c.hunger - before;
  }
  const heal = it.heal ? healPlayer(w, it.heal) : 0;
  if (item === 'cola') colaUntil(w, w.state.tick + secs(w, 20));
  if (heal > 0) emit(w, { type: 'blast', x: w.state.player.x, z: w.state.player.z, r: 0.8, style: 'heal' });
  return ok({ food, heal });
}

function colaUntil(w: World, t: number): void {
  (w.state.combat as CombatState & { colaUntil?: number }).colaUntil = t;
}

/** Walk speed bonus (studs/s) the game adds while Cola works (Survival.use: WalkSpeed += 6 for 20 s). */
export function walkBonus(w: World): number {
  const t = (w.state.combat as (CombatState & { colaUntil?: number }) | undefined)?.colaUntil ?? 0;
  return t > w.state.tick ? 6 : 0;
}

/** Survival.wear: wear an outfit from the backpack (it stays there); null takes it off. */
export function wear(w: World, item: string | null): Result<string | null> {
  if (!combatOn(w)) return fail('Survival is off in this world');
  const c = cs(w);
  if (item !== null) {
    const it = w.db.items.get(item);
    if (!it || !it.wear) return fail("You can't wear that");
    if (bagCount(w, item) < 1) return fail('You have none');
    c.wear = item;
  } else {
    delete c.wear;
  }
  return ok(item);
}

/** The armour the worn outfit gives right now (0..1; it must still be in the backpack). */
export function armorOf(w: World): number {
  const c = w.state.combat;
  if (!c?.wear || bagCount(w, c.wear) < 1) return 0;
  return Number((w.db.items.get(c.wear)?.wear as { armor?: number } | undefined)?.armor ?? 0);
}

// ------------------------------------------------------------------------------------------------ stone
/**
 * Survival.petrify: the player stands as a statue for `s` seconds (or until an ally pours Dawnwater; alone, you
 * wait). A crewed machine without anti-stone cladding is disabled instead, cladding shrugs it off, and a shield
 * dome breaks the pulse. Returns true when the player turned to stone.
 */
export function petrify(w: World, s: number, mechSecs?: number): boolean {
  const c = cs(w);
  if (c.deadUntil !== undefined || (c.stoneUntil ?? 0) > w.state.tick) return false;
  if (mechStone(w, mechSecs ?? s)) return false;
  if (domeBlocksStone(w, w.state.player.x, w.state.player.z)) {
    notify(w, 'The shield dome broke the stone pulse.', 'good');
    return false;
  }
  c.stoneUntil = w.state.tick + secs(w, s);
  notify(w, STONE_NOTE, 'bad');
  emit(w, { type: 'stone', on: true });
  emit(w, { type: 'blast', x: w.state.player.x, z: w.state.player.z, r: 1.2, style: 'stone' });
  return true;
}

function unpetrify(w: World): void {
  const c = cs(w);
  if (c.stoneUntil === undefined) return;
  delete c.stoneUntil;
  emit(w, { type: 'stone', on: false });
}

// ------------------------------------------------------------------------------------------------ weapons
/** Survival.bestWeapon: the carried weapon (weapon / axe / gun) that hits this creature hardest. */
export function bestWeapon(w: World, target?: CreatureState): { dmg: number; dtype: DType; stun?: number; item?: string } {
  const d = target ? bossDef(w, target) : undefined;
  const effective = (dmg: number, dtype: DType): number => {
    let m = 1;
    const r = d?.resist?.[dtype];
    if (r !== undefined) m *= r;
    if (target && dtype === 'sonic' && hasTrait(w, target, 'stone_armor')) m *= 2;
    if (target && dtype === 'emp' && hasTrait(w, target, 'robot')) m *= 1.15; // the stun is worth something
    return dmg * m;
  };
  let best: { dmg: number; dtype: DType; stun?: number; item?: string } = { dmg: FIST, dtype: 'kinetic' };
  let bestEff = effective(FIST, 'kinetic');
  for (const id of Object.keys(w.state.player.bag).sort()) {
    const n = w.state.player.bag[id] ?? 0;
    const t = w.db.items.get(id)?.tool;
    if (n <= 0 || !t || !(t.kind === 'weapon' || t.kind === 'axe' || t.kind === 'gun')) continue;
    const dtype = (t.dtype as DType | undefined) ?? 'kinetic';
    const e = effective(t.damage ?? 0, dtype);
    if (e > bestEff) {
      bestEff = e;
      best = { dmg: t.damage ?? 0, dtype, item: id };
      if (t.stun !== undefined) best.stun = t.stun;
    }
  }
  best.dmg *= 1 + mod(w, 'combat');
  return best;
}

/** The attack reach for a creature, studs (Survival.attack: 9, + 4 x size for a boss). */
export function reachFor(w: World, c: CreatureState): number {
  return ATTACK_REACH + (c.boss ? 4 * (bossDef(w, c)?.size ?? 1) : 0);
}

function busyBody(w: World): string | undefined {
  const c = cs(w);
  if (c.deadUntil !== undefined) return 'You blacked out';
  if ((c.stoneUntil ?? 0) > w.state.tick) return 'You are stone';
  if (w.state.versus?.raid?.away) return 'You are away on a Versus raid';
  return undefined;
}

/**
 * Survival.attack: strike a creature in reach with the best carried weapon (0.55 s between swings). Guns strike at
 * the same reach in the source; a stun weapon (taser) stuns robots.
 */
export function attack(w: World, id: number): Result<{ dmg: number; item?: string; killed: boolean }> {
  if (!combatOn(w)) return fail('Survival is off in this world');
  const why = busyBody(w);
  if (why) return fail(why);
  const c = cs(w);
  const t = c.creatures.find((x) => x.id === id && x.hp > 0);
  if (!t || t.world !== w.state.player.world) return fail('Not a target');
  if (playerStuds(w, t.x, t.z) > reachFor(w, t)) return fail('Too far');
  if ((w.state.tick - c.lastAttack) / w.db.hz < ATTACK_GAP - 1e-9) return fail('Too fast');
  c.lastAttack = w.state.tick;
  const b = bestWeapon(w, t);
  const p = w.state.player;
  if (b.item && w.db.items.get(b.item)?.tool?.kind === 'gun') emit(w, { type: 'shot', from: [p.x, p.z], to: [t.x, t.z], style: 'gun', h: 0.35 });
  damageCreature(w, t, b.dmg, 'player', b.dtype, [p.x, p.z]);
  if (b.stun !== undefined) stunCreature(w, t, b.stun);
  const out: { dmg: number; item?: string; killed: boolean } = { dmg: b.dmg, killed: t.hp <= 0 };
  if (b.item) out.item = b.item;
  return ok(out);
}

/** Survival.throw: a bomb / dynamite / decoy beacon at a point within 60 studs; it hits everything within 12. */
export function throwItem(w: World, item: string, x: number, z: number): Result<number> {
  if (!combatOn(w)) return fail('Survival is off in this world');
  const why = busyBody(w);
  if (why) return fail(why);
  const tool = w.db.items.get(item)?.tool;
  if (!tool || tool.kind !== 'throw') return fail("Can't throw that");
  if (!Number.isFinite(x) || !Number.isFinite(z) || playerStuds(w, x, z) > THROW_RANGE) return fail('Too far');
  if (!bagTake(w, item, 1)) return fail('You have none');
  const c = cs(w);
  const p = w.state.player;
  emit(w, { type: 'shot', from: [p.x, p.z], to: [x, z], style: 'throw', h: 0.4 });
  if (tool.decoy) {
    c.decoys.push({ x, z, until: w.state.tick + secs(w, tool.decoy), ...(p.world !== homeWorld(w) ? { world: p.world } : {}) });
    emit(w, { type: 'blast', x, z, r: studs(w, 6), style: 'decoy' });
    notify(w, 'A decoy beacon chirps!', 'info');
  } else {
    emit(w, { type: 'blast', x, z, r: studs(w, THROW_RADIUS), style: 'explode' });
  }
  const dmg = (tool.damage ?? THROW_DAMAGE) * (1 + mod(w, 'combat'));
  let hits = 0;
  for (const t of [...c.creatures]) {
    if (t.hp <= 0 || t.world !== p.world || distCells(t.x, t.z, x, z) * w.db.data.config.CELL > THROW_RADIUS) continue;
    if (dmg > 0) damageCreature(w, t, dmg, 'player', (tool.dtype as DType | undefined) ?? 'kinetic', [x, z], item);
    if (tool.stun !== undefined) stunCreature(w, t, tool.stun);
    hits++;
  }
  return ok(hits);
}

/** Survival.areaDamage: hostiles (and bosses) within a radius (studs) of a point of an area (default: the player's). */
export function areaDamage(w: World, x: number, z: number, radius: number, dmg: number, dtype: DType = 'kinetic',
  by: 'player' | 'tower' | 'turret' | 'mech' | 'ally' = 'player', skip?: number, world = w.state.player.world): number {
  const c = cs(w);
  let hits = 0;
  for (const t of [...c.creatures]) {
    if (t.hp <= 0 || t.id === skip || t.world !== world || !(t.hostile || t.boss)) continue;
    if (distCells(t.x, t.z, x, z) * w.db.data.config.CELL > radius) continue;
    damageCreature(w, t, dmg, by, dtype, [x, z]);
    hits++;
  }
  return hits;
}

/** Hostile creatures within `radius` studs of a point, nearest first (Survival.hostilesNear). */
export function hostilesNear(w: World, x: number, z: number, radius: number, world = homeWorld(w)): CreatureState[] {
  const C = w.db.data.config.CELL;
  const out: { c: CreatureState; d: number }[] = [];
  for (const t of cs(w).creatures) {
    if (t.hp <= 0 || t.world !== world || !(t.hostile || t.boss)) continue;
    const d = distCells(t.x, t.z, x, z) * C;
    if (d <= radius) out.push({ c: t, d });
  }
  out.sort((a, b) => a.d - b.d || a.c.id - b.c.id);
  return out.map((o) => o.c);
}

/** Survival stun: robots only, never a boss. */
export function stunCreature(w: World, t: CreatureState, s: number): void {
  if (!hasTrait(w, t, 'robot') || t.boss) return;
  t.stunUntil = Math.max(t.stunUntil ?? 0, w.state.tick + secs(w, s));
}

/**
 * Survival.damageCreature: resistances, EMP stuns robots, sonic cracks stone armour (x2), a front shield takes 20%
 * from the front unless stunned; a boss's shield takes 15% until someone carrying its `breakWith` item strikes it
 * (it is used up), and its weakness item in the striker's backpack multiplies the hit. Prey flee for 4 s.
 */
export function damageCreature(w: World, t: CreatureState, n: number, by: 'player' | 'tower' | 'turret' | 'mech' | 'ally',
  dtype: DType = 'kinetic', from?: [number, number], _item?: string): void {
  if (t.hp <= 0 || n <= 0) return;
  const d = bossDef(w, t);
  const tick = w.state.tick;
  if (d) {
    const r = d.resist?.[dtype];
    if (r !== undefined) n *= r;
    if (dtype === 'emp' && hasTrait(w, t, 'robot')) t.stunUntil = tick + secs(w, d.stunSecs ?? 3);
    if (dtype === 'sonic' && hasTrait(w, t, 'stone_armor')) n *= 2;
    if (hasTrait(w, t, 'front_shield') && dtype !== 'emp' && from && !((t.stunUntil ?? 0) > tick)) {
      const dx = from[0] - t.x;
      const dz = from[1] - t.z;
      const len = Math.hypot(dx, dz);
      // facing: clockwise from north (-z); look vector = (sin f, -cos f)
      if (len > 0.025 && (Math.sin(t.facing) * dx - Math.cos(t.facing) * dz) / len > 0.45) n *= 0.2;
    }
  }
  const player = by === 'player';
  if (t.boss && d) {
    if (t.shield) {
      const brk = t.shield.breakWith;
      if (player && brk && bagCount(w, brk) > 0) {
        bagTake(w, brk, 1);
        t.shield = null;
        notify(w, `${d.name}'s guard is broken!`, 'good');
      } else {
        n *= 0.15;
      }
    }
    const wk = d.weakness;
    if (wk?.item && player && bagCount(w, wk.item) > 0) n *= wk.mult ?? 1.5;
  }
  if (player) t.hitByPlayer = true;
  t.hp -= n;
  t.hitAt = tick;
  emit(w, { type: 'hit', id: t.id, n, x: t.x, z: t.z, by });
  if (!t.hostile && t.kind !== 'raider') t.fleeUntil = tick + secs(w, 4);
  if (t.hp <= 0) killCreature(w, t);
}

// ------------------------------------------------------------------------------------------------ allies' tools
/** Survival.healNear for People actives / the Clinic: the player within `radius` studs of a point. */
export function healNear(w: World, x: number, z: number, radius: number, n: number): number {
  if (playerStuds(w, x, z) > radius) return 0;
  return healPlayer(w, n);
}

/** Survival.stunNear (People actives): hostiles within radius studs (on the player's area). */
export function stunNear(w: World, x: number, z: number, radius: number, s: number): number {
  let n = 0;
  for (const t of hostilesNear(w, x, z, radius, w.state.player.world)) {
    stunCreature(w, t, s);
    n++;
  }
  return n;
}

/** Survival.cureNear (People actives): frees a petrified player within radius studs. */
export function cureNear(w: World, x: number, z: number, radius: number): number {
  if (!isStone(w) || playerStuds(w, x, z) > radius) return 0;
  unpetrify(w);
  return 1;
}

/** Hostile drops into the player's backpack (the hunt) with a note, counted for gather objectives. */
export function takeDrops(w: World, drops: Counts): void {
  const got: string[] = [];
  for (const [item, n] of Object.entries(drops).sort()) {
    if (!w.db.items.has(item) || n <= 0) continue;
    bagAdd(w, item, n, true);
    storyEvent(w, 'gather', item, n);
    got.push(`+${n} ${w.db.items.get(item)?.name ?? item}`);
  }
  if (got.length > 0) notify(w, got.join(', '), 'good');
}

// ------------------------------------------------------------------------------------------------ the step
/**
 * One tick of combat on whatever area the player is in (after the factory and logistics, before the story check):
 * telegraphs land, the creatures on the player's area act (Survival.step), defences fire on every world
 * (Defenses.step), machines tick (Vehicles), the vitals once a second, wildlife / raids / expansion units / owed
 * bosses every 6 s (Survival.populate), the home area's statues settle; the raid fleet's upkeep once a minute.
 */
export function stepCombat(w: World): void {
  const tick = w.state.tick;
  if (tick % (60 * w.db.hz) === 0) fleetUpkeep(w); // not combat: fleets come home with survival off too
  if (!combatOn(w)) return;
  const c = cs(w);
  const home = homeWorld(w);
  const here = w.state.player.world;
  if (c.deadUntil !== undefined && tick >= c.deadUntil) respawn(w);
  if (c.stoneUntil !== undefined && tick >= c.stoneUntil) unpetrify(w);
  // a decoy beacon chirps on its own area only (it is gone when the player leaves)
  if (c.decoys.length > 0) c.decoys = c.decoys.filter((d) => d.until > tick && (d.world ?? home) === here);
  stepTelegraphs(w);
  stepCreatures(w);
  stepDefenses(w);
  stepMechs(w);
  if (here === home && (!c.sites['camp'] || c.restoneLater)) homeSites(w, c);
  if (tick % w.db.hz === 0) {
    stepVitals(w);
    if (here === home) stepStatues(w);
  }
  if (tick % (6 * w.db.hz) === 0) populate(w);
}

/** A chapter with a boss started (Story.startChapter -> Survival.spawnBoss). */
export function onChapterBoss(w: World, boss: string): void {
  if (!combatOn(w)) return;
  spawnBossFor(w, boss);
}
