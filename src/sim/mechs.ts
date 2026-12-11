// The Kingdom's machines (the Roblox edition's Services/Vehicles): Mech Bays build machine items (a "machine"
// building with the mechbay recipes); deploy parks one on the bay's apron (from the bay's output, the world's store,
// the backpack, or a docked one in the hangar), the player boards it and drives it (the game moves the pilot at the
// machine's speed; the sim keeps the machine under them), fires its weapons and uses its abilities. A crewed machine
// takes hits for its pilot, anti-stone cladding shrugs off stone pulses (else the machine is disabled until
// Dawnwater), 0 hp wrecks it for 90 s before a crew recovers it to its bay as damaged; repair costs a quarter of the
// build parts. Docked machines mend in a powered bay; machines near a bay or the storehouse reload coil slugs.
//
// One player: the pilot mans every station (the source seats a gunner, engineer and scientist on the big ones).
// The Hornet Swarm (autonomous drones) and the grapple / sonar / dive / scan abilities are space-wave extension
// points: they answer "Not available in this version yet".
import type { VehicleDef, VehicleWeapon } from '../data/types';
import { centerOf } from './buildings';
import {
  BAY_REACH, MECH_BLEED, MECH_MAX_ACTIVE, MECH_MAX_PER_PLAYER, MECH_WARMUP, MECH_WRECK_SECS, RESUPPLY_BAY, RESUPPLY_STORE,
} from './combatdefs';
import { combatOn, cs, damageCreature, distCells, hostilesNear, isDead, isStone, secs, studs, type DType } from './combat';
import { footprint } from './db';
import { bagCount, bagTake, storeAdd, storeCount, storeTake } from './inventory';
import { hasFlag, mod } from './mods';
import type { BuildingState, HangarEntry, Result, VehicleState } from './types';
import { def, DIRS, emit, notify, type World } from './world';

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = (error: string): Result<never> => ({ ok: false, error });
const LATER = 'Not available in this version yet';

/** Machines data (data/machines.json vehicles). */
export function vehicleDef(w: World, id: string): VehicleDef | undefined {
  return w.db.data.machines?.vehicles.find((v) => v.id === id);
}

function ammoItem(w: World): string {
  return (w.db.data.machines?.AMMO as unknown as string | undefined) ?? 'coil_slug';
}

/** The machine the player pilots (undefined: on foot). */
export function piloted(w: World): VehicleState | undefined {
  return w.state.combat?.vehicles.find((v) => v.piloted && !v.wreck);
}

function hasCladding(w: World, v: VehicleState): boolean {
  return vehicleDef(w, v.id)?.cladding === true || hasFlag(w, 'mech_cladding');
}

function maxHpOf(w: World, d: VehicleDef): number {
  return Math.floor(d.hp * (1 + mod(w, 'mech_hp')));
}

/** Vehicles sunOK: the Solar Lance fires on the Sun, or anywhere once the Dyson swarm is online. */
export function sunOK(w: World, v: VehicleState): boolean {
  return v.world === 'sun' || hasFlag(w, 'dyson_online') || hasFlag(w, 'dyson_complete');
}

/**
 * Vehicles stationOf for one player: a weapon of the pilot's seat at full damage; any other station's weapon is
 * manned by the pilot standing in (CrewStandIn: Single Player, the Colossus included) at half damage.
 */
export function standIn(wp: VehicleWeapon): number {
  return wp.seat === 'pilot' ? 1 : 0.5;
}

function dmgMult(w: World, v: VehicleState): number {
  let m = 1 + mod(w, 'mech_dmg');
  if ((v.scanUntil ?? 0) > w.state.tick) m *= v.scanMult ?? 1.5;
  return m;
}


// ------------------------------------------------------------------------------------------------ hooks for Survival
/** Vehicles damageVehicle: armour, half from stone with cladding; 0 hp = a wreck. */
export function damageVehicle(w: World, v: VehicleState, n: number, dtype: string): void {
  if (v.wreck || n <= 0) return;
  const d = vehicleDef(w, v.id);
  if (dtype === 'stone' && hasCladding(w, v)) n *= 0.5;
  n *= 1 - Math.min(Math.max(d?.armor ?? 0, 0), 0.9);
  v.hp -= n;
  if (v.hp <= 0) wreckVehicle(w, v);
}

/** Vehicles wreck: the crew climbs out; a recovery crew collects it in 90 s (an exo goes straight back). */
export function wreckVehicle(w: World, v: VehicleState): void {
  if (v.wreck) return;
  v.hp = 0;
  v.wreck = true;
  delete v.piloted;
  const d = vehicleDef(w, v.id);
  emit(w, { type: 'blast', x: v.x, z: v.z, r: studs(w, d?.size ?? 6), style: 'explode' });
  emit(w, { type: 'mech', vid: v.vid, what: 'wreck' });
  if (v.exo) {
    notify(w, `${d?.name ?? 'Your machine'} is wrecked! It went back to the Mech Bay for repairs.`, 'bad');
    finish(w, v, 'wreck');
    return;
  }
  v.wreckUntil = w.state.tick + secs(w, MECH_WRECK_SECS);
  notify(w, `${d?.name ?? 'Your machine'} is wrecked! A recovery crew collects it in ${MECH_WRECK_SECS} s.`, 'bad');
}

/** A machine's projected shield dome (Titan Ward) soaks part of a hit on a player inside it. */
export function vehicleDomeSoak(w: World, x: number, z: number, n: number): number {
  const c = w.state.combat;
  if (!c) return n;
  const C = w.db.data.config.CELL;
  for (const v of c.vehicles) {
    const dm = v.dome;
    if (!dm || dm.absorb <= 0 || v.world !== w.state.player.world || distCells(v.x, v.z, x, z) * C > dm.radius) continue;
    const soak = Math.min(n * (1 - dm.mult), dm.absorb);
    dm.absorb -= soak;
    n -= soak;
    if (dm.absorb <= 0) delete v.dome;
    if (n <= 0) return 0;
  }
  return n;
}

/** Vehicles.absorb: a crewed machine takes the hit; returns what still reaches the pilot (open seats bleed some). */
export function mechAbsorb(w: World, n: number, dtype: string): number {
  const v = piloted(w);
  if (!v) return n;
  const bleed = MECH_BLEED[vehicleDef(w, v.id)?.class ?? ''] ?? 0;
  damageVehicle(w, v, n * (1 - bleed), dtype);
  return n * bleed;
}

/** Vehicles.stone: cladding shrugs a stone pulse off; otherwise the crewed machine is disabled (>= 3 s) and the
 * pilot is safe inside. A worn exo leaves its wearer exposed. */
export function mechStone(w: World, s: number): boolean {
  const v = piloted(w);
  if (!v) return false;
  const d = vehicleDef(w, v.id);
  if (hasCladding(w, v)) {
    notify(w, 'Anti-stone cladding dissolved the stone pulse.', 'good');
    return true;
  }
  if (v.exo) return false; // the wearer is exposed
  const tick = w.state.tick;
  if (v.stoneUntil > tick) return true;
  v.stoneUntil = tick + secs(w, Math.max(s, 3));
  notify(w, `${d?.name ?? 'Your machine'} is STONE-DISABLED! Dawnwater frees it.`, 'bad');
  emit(w, { type: 'mech', vid: v.vid, what: 'stone' });
  return true;
}

/** The pilot blacked out: they leave the seat (an exo goes back to its bay). */
export function dropCrew(w: World): void {
  const v = piloted(w);
  if (!v) return;
  if (v.exo) finish(w, v, 'recall');
  else delete v.piloted;
}

// ------------------------------------------------------------------------------------------------ hangar
function bayOf(w: World, uid: string): BuildingState | undefined {
  const b = w.rt.byUid.get(uid);
  return b && b.id === 'mech_bay' ? b : undefined;
}

function bayPowered(w: World, b: BuildingState): boolean {
  return (def(w, b).power ?? 0) <= 0 || b.sat > 0;
}

export function hangarOf(w: World, uid: string): HangarEntry[] {
  const c = cs(w);
  return (c.hangar[uid] ??= []);
}

/** The parts a repair costs: a quarter of the build recipe (an eighth after a tow), never kits or machines. */
export function repairCost(w: World, id: string, salvaged = false): Record<string, number> {
  const out: Record<string, number> = {};
  const r = w.db.data.recipes.find((x) => x.out[id] !== undefined && x.cats.includes('mechbay'));
  for (const [item, n] of Object.entries(r?.ins ?? {})) {
    const it = w.db.items.get(item);
    if (it && it.cat !== 'science' && it.cat !== 'vehicle') out[item] = Math.max(1, Math.ceil(n * (salvaged ? 0.125 : 0.25)));
  }
  return out;
}

/** Vehicles hangarView: what a bay holds (docked, out, damaged) and what it could deploy from its output / the store. */
export function hangarView(w: World, uid: string) {
  const b = bayOf(w, uid);
  if (!b) return undefined;
  const slots = def(w, b).bay?.['slots'] ?? 6;
  const list = (w.state.combat?.hangar[uid] ?? []).map((e, i) => ({ index: i, ...e, name: vehicleDef(w, e.id)?.name ?? e.id,
    repair: e.damaged ? repairCost(w, e.id, e.salvaged) : undefined }));
  const ready: Record<string, number> = {};
  for (const v of w.db.data.machines?.vehicles ?? []) {
    const n = (b.out[v.id] ?? 0) + storeCount(w, b.world, v.id) + bagCount(w, v.id);
    if (n > 0) ready[v.id] = n;
  }
  return { uid, slots, list, ready, powered: bayPowered(w, b) };
}

function countOut(w: World): number {
  return (w.state.combat?.vehicles ?? []).length;
}

/** Vehicles.deploy: a machine onto the bay's apron (3 s warm-up). An exo is worn at once. */
export function deploy(w: World, bayUid: string, vehicleId: string, index?: number): Result<string> {
  if (!combatOn(w)) return fail('Machines are off in this world');
  const b = bayOf(w, bayUid);
  if (!b) return fail('No Mech Bay');
  const d = vehicleDef(w, vehicleId);
  if (!d) return fail('Unknown machine');
  if (w.state.player.world !== b.world) return fail('That bay is on another world');
  if (isDead(w) || isStone(w)) return fail('You can’t right now');
  const [bx, bz] = centerOf(def(w, b), b.cx, b.cz, b.rot);
  const C = w.db.data.config.CELL;
  if (distCells(bx, bz, w.state.player.x, w.state.player.z) * C > BAY_REACH) return fail('Go to the Mech Bay');
  if (d.worlds && !d.worlds.includes(b.world)) return fail(`${d.name} can't operate on this world`);
  if (d.class === 'drone_swarm') return fail(LATER);
  if (countOut(w) >= MECH_MAX_PER_PLAYER) return fail(`You already have ${MECH_MAX_PER_PLAYER} machines out`);
  if (countOut(w) >= MECH_MAX_ACTIVE) return fail('Too many machines out: recall one first');
  if (d.class === 'exo' && piloted(w)) return fail('You are already in a machine');
  const list = hangarOf(w, b.uid);
  const usable = (x: HangarEntry) => x.id === d.id && !x.out && !x.damaged;
  let e: HangarEntry | undefined = index !== undefined && list[index] && usable(list[index]!) ? list[index] : list.find(usable);
  if (!e && list.length >= (def(w, b).bay?.['slots'] ?? 6)) return fail('Hangar full: stow a docked machine first');
  if (!e) {
    let src = false;
    if ((b.out[d.id] ?? 0) > 0) {
      b.out[d.id]! -= 1;
      if (b.out[d.id]! <= 0) delete b.out[d.id];
      src = true;
    } else if (storeTake(w, b.world, d.id, 1) || bagTake(w, d.id, 1)) {
      src = true;
    }
    if (!src) {
      if (list.some((x) => x.id === d.id && x.damaged)) return fail(`${d.name} needs repair first`);
      return fail(`No ${d.name} here: build one in the Mech Bay`);
    }
    e = { id: d.id, hp: 1, world: b.world };
    list.push(e);
  }
  const c = cs(w);
  const vid = `v${c.nextVid++}`;
  const [fx, fz] = DIRS[((b.rot % 4) + 4) % 4]!;
  const [fw, fd] = footprint(def(w, b), b.rot);
  const half = (b.rot % 2 === 0 ? fd : fw) / 2;
  const nOut = c.vehicles.filter((o) => o.bay === b.uid && !o.wreck).length;
  const side = ((nOut % 3) - 1) * studs(w, (d.size ?? 6) * 2 + 4);
  const dist = half + studs(w, (d.size ?? 6) + 6);
  const maxHp = maxHpOf(w, d);
  const v: VehicleState = {
    vid, id: d.id, bay: b.uid, world: b.world, x: bx + fx * dist + fz * side, z: bz + fz * dist - fx * side, facing: Math.atan2(fx, -fz),
    hp: maxHp * Math.min(1, Math.max(0.05, e.hp ?? 1)), maxHp, ammo: 0, warmUntil: w.state.tick + secs(w, MECH_WARMUP), stoneUntil: 0, cds: {},
  };
  v.x = Math.min(Math.max(v.x, 0.5), w.state.map.width - 0.5);
  v.z = Math.min(Math.max(v.z, 0.5), w.state.map.height - 0.5);
  loadAmmo(w, v, b.world);
  e.out = vid;
  c.vehicles.push(v);
  if (d.class === 'exo') {
    // the exo is worn (Vehicles equipExo): no apron, no warm-up seat
    v.exo = true;
    v.x = w.state.player.x;
    v.z = w.state.player.z;
    v.piloted = true;
  }
  notify(w, `${d.name} deployed${d.class === 'exo' ? '.' : ' on the bay apron: board it.'}`, 'good');
  emit(w, { type: 'mech', vid, what: 'deploy' });
  return ok(vid);
}

function loadAmmo(w: World, v: VehicleState, from: string): number {
  const mag = vehicleDef(w, v.id)?.mag ?? 0;
  const want = mag - v.ammo;
  if (want <= 0) return 0;
  const n = Math.min(want, storeCount(w, from, ammoItem(w)));
  if (n > 0 && storeTake(w, from, ammoItem(w), n)) {
    v.ammo += n;
    return n;
  }
  return 0;
}

/** Vehicles finish: back into its bay's hangar (recall keeps its health; a wreck comes back damaged). */
function finish(w: World, v: VehicleState, how: 'recall' | 'wreck'): void {
  const c = cs(w);
  c.vehicles = c.vehicles.filter((x) => x !== v);
  const list = hangarOf(w, v.bay);
  let e = list.find((x) => x.out === v.vid);
  if (!e) {
    e = { id: v.id, hp: 1, world: v.world };
    list.push(e);
  }
  delete e.out;
  if (how === 'recall') {
    e.hp = Math.min(1, Math.max(0.05, v.hp / v.maxHp));
  } else {
    e.hp = 0;
    e.damaged = true;
  }
  if (v.ammo > 0) storeAdd(w, v.world, ammoItem(w), v.ammo);
  emit(w, { type: 'mech', vid: v.vid, what: 'recall' });
}

// ------------------------------------------------------------------------------------------------ requests
/** Vehicles.enter: board a machine within reach (the pilot seat). */
export function enter(w: World, vid: string): Result<string> {
  const v = w.state.combat?.vehicles.find((x) => x.vid === vid);
  if (!v || v.exo) return fail('No such machine');
  if (v.wreck) return fail("It's a wreck");
  if (piloted(w)) return fail("You're already aboard");
  if (isDead(w)) return fail('No character');
  if (isStone(w)) return fail('You are stone');
  if (v.world !== w.state.player.world) return fail('Wrong world');
  const d = vehicleDef(w, v.id);
  if (distCells(v.x, v.z, w.state.player.x, w.state.player.z) * w.db.data.config.CELL > (d?.size ?? 6) + 30) return fail('Get closer');
  v.piloted = true;
  w.state.player.x = v.x;
  w.state.player.z = v.z;
  emit(w, { type: 'mech', vid, what: 'enter' });
  return ok('pilot');
}

/** Vehicles.exit: climb out beside it (an exo goes back to its bay). */
export function exitMech(w: World): Result<null> {
  const v = piloted(w);
  if (!v) return fail('Not in a machine');
  if (v.exo) {
    finish(w, v, 'recall');
    notify(w, 'Exo returned to the Mech Bay.', 'info');
    return ok(null);
  }
  delete v.piloted;
  const d = vehicleDef(w, v.id);
  const off = studs(w, (d?.size ?? 6) / 2 + 4);
  w.state.player.x = Math.min(Math.max(v.x + off, 0.5), w.state.map.width - 0.5);
  w.state.player.z = v.z;
  emit(w, { type: 'mech', vid: v.vid, what: 'exit' });
  return ok(null);
}

function blocked(w: World, v: VehicleState): string | undefined {
  const t = w.state.tick;
  if (v.wreck) return 'Wrecked';
  if (v.warmUntil > t) return 'Systems warming up';
  if (v.stoneUntil > t) return 'STONE-DISABLED';
  return undefined;
}

function area(w: World, x: number, z: number, radius: number, dmg: number, dtype: DType, skip?: number, world = w.state.player.world): number {
  let n = 0;
  for (const h of hostilesNear(w, x, z, radius, world)) {
    if (h.id === skip) continue;
    damageCreature(w, h, dmg, 'mech', dtype, [x, z]);
    n++;
  }
  return n;
}

/** Unit vector from the machine towards the aim (its facing when the aim is on top of it). */
function flatDir(v: VehicleState, ax: number, az: number): [number, number] {
  const dx = ax - v.x;
  const dz = az - v.z;
  const l = Math.hypot(dx, dz);
  if (l < 0.05) return [Math.sin(v.facing), -Math.cos(v.facing)];
  return [dx / l, dz / l];
}

function applyWeapon(w: World, v: VehicleState, wp: VehicleWeapon, ax: number, az: number, dmg: number): void {
  const d = vehicleDef(w, v.id)!;
  const dtype = (wp.dtype ?? 'kinetic') as DType;
  const [fx, fz] = flatDir(v, ax, az);
  v.facing = Math.atan2(fx, -fz);
  v.aim = [ax, az];
  const h = studs(w, (d.size ?? 6) * 0.6);
  if (wp.kind === 'melee') {
    const r = studs(w, wp.range * 0.5);
    const cx = v.x + fx * r;
    const cz = v.z + fz * r;
    area(w, cx, cz, wp.radius ?? wp.range * 0.5, dmg, dtype, undefined, v.world);
    emit(w, { type: 'blast', x: cx, z: cz, r: studs(w, wp.radius ?? 6), style: 'stomp' });
  } else if (wp.kind === 'projectile' || wp.kind === 'beam') {
    const range = studs(w, wp.range + (d.size ?? 0));
    let tx = ax;
    let tz = az;
    const dist = Math.hypot(ax - v.x, az - v.z);
    if (dist > range) {
      tx = v.x + fx * range;
      tz = v.z + fz * range;
    }
    // forgiving aim: the nearest hostile to the impact point
    const near = hostilesNear(w, tx, tz, Math.max(wp.radius ?? 0, 4) + 2, v.world);
    const direct = near[0];
    if (direct) {
      tx = direct.x;
      tz = direct.z;
      damageCreature(w, direct, dmg, 'mech', dtype, [v.x, v.z]);
    }
    if ((wp.radius ?? 0) > 0) area(w, tx, tz, wp.radius!, dmg * 0.6, dtype, direct?.id, v.world);
    emit(w, { type: 'shot', from: [v.x, v.z], to: [tx, tz], style: wp.kind === 'beam' ? 'beam' : 'slug', h });
  } else if (wp.kind === 'lance') {
    const len = studs(w, wp.range);
    const tx = v.x + fx * len;
    const tz = v.z + fz * len;
    const r = studs(w, wp.radius ?? 3);
    for (const c of hostilesNear(w, (v.x + tx) / 2, (v.z + tz) / 2, wp.range / 2 + (wp.radius ?? 3) + 10, v.world)) {
      // distance from the segment
      const t = Math.max(0, Math.min(1, ((c.x - v.x) * (tx - v.x) + (c.z - v.z) * (tz - v.z)) / (len * len)));
      const sd = Math.hypot(c.x - (v.x + (tx - v.x) * t), c.z - (v.z + (tz - v.z) * t));
      if (sd <= r + studs(w, c.boss ? 10 : 2)) damageCreature(w, c, dmg, 'mech', dtype, [v.x, v.z]);
    }
    emit(w, { type: 'shot', from: [v.x, v.z], to: [tx, tz], style: 'beam', h });
  } else if (wp.kind === 'cone' || wp.kind === 'sonic') {
    const cosA = Math.cos(((wp.arc ?? 60) * Math.PI) / 180);
    for (const c of hostilesNear(w, v.x, v.z, wp.range, v.world)) {
      const dx = c.x - v.x;
      const dz = c.z - v.z;
      const l = Math.hypot(dx, dz);
      if (l * w.db.data.config.CELL < 1 || (dx * fx + dz * fz) / l >= cosA) damageCreature(w, c, dmg, 'mech', dtype, [v.x, v.z]);
    }
    emit(w, { type: 'blast', x: v.x + fx * studs(w, wp.range / 2), z: v.z + fz * studs(w, wp.range / 2), r: studs(w, wp.range / 2), style: 'sonic' });
  } else if (wp.kind === 'emp') {
    area(w, v.x, v.z, wp.radius ?? wp.range, dmg, (wp.dtype ?? 'emp') as DType, undefined, v.world);
    emit(w, { type: 'blast', x: v.x, z: v.z, r: studs(w, wp.radius ?? wp.range), style: 'emp' });
  }
}

/** Vehicles.fire: a weapon of the machine the player pilots, at a point (cells). */
export function fire(w: World, weaponId: string, ax: number, az: number): Result<null> {
  if (!Number.isFinite(ax) || !Number.isFinite(az)) return fail('Bad shot');
  const v = piloted(w);
  if (!v) return fail('Not in a machine');
  const d = vehicleDef(w, v.id)!;
  const wp = d.weapons.find((x) => x.id === weaponId);
  if (!wp) return fail('Not your station');
  const why = blocked(w, v);
  if (why) return fail(why);
  if (wp.kind === 'grapple') return fail(LATER);
  if (wp.needsSun && !sunOK(w, v)) return fail('The Solar Lance needs the Sun or the Dyson swarm online');
  const t = w.state.tick;
  if ((v.cds[wp.id] ?? 0) > t) return fail('Cooling down');
  if (wp.ammoItem) {
    const need = wp.ammo ?? 1;
    if (v.ammo < need) {
      // the crew's own pockets
      if (bagTake(w, wp.ammoItem, need)) v.ammo += need;
      else return fail('Out of coil slugs (stock the storehouse and return to a bay)');
    }
    v.ammo -= need;
  }
  v.cds[wp.id] = t + secs(w, wp.cd);
  applyWeapon(w, v, wp, ax, az, wp.damage * standIn(wp) * dmgMult(w, v));
  return ok(null);
}

/** Vehicles.ability: stomp / slam, boost, a shield dome, a field repair (the rest: later waves). */
export function mechAbility(w: World, abilityId: string): Result<null> {
  const v = piloted(w);
  if (!v) return fail('Not in a machine');
  const d = vehicleDef(w, v.id)!;
  const a = d.abilities.find((x) => x.id === abilityId);
  if (!a) return fail('Not your station');
  const why = blocked(w, v);
  if (why) return fail(why);
  const t = w.state.tick;
  if ((v.cds[a.id] ?? 0) > t) return fail('Cooling down');
  if (a.kind === 'double_jump') return ok(null); // the game's jump
  if (a.kind === 'slam' || a.kind === 'stomp') {
    area(w, v.x, v.z, a.radius ?? 20, (a.damage ?? 0) * dmgMult(w, v), (a.dtype ?? 'kinetic') as DType, undefined, v.world);
    emit(w, { type: 'blast', x: v.x, z: v.z, r: studs(w, a.radius ?? 20), style: 'stomp' });
  } else if (a.kind === 'boost') {
    v.boostUntil = t + secs(w, a.dur ?? 3);
    v.boostMult = a.mult ?? 1.8;
  } else if (a.kind === 'shield') {
    v.dome = { until: t + secs(w, a.dur ?? 10), absorb: (a.absorb ?? 1000) * (1 + mod(w, 'mech_hp')), radius: a.radius ?? 30, mult: a.mult ?? 0.3 };
    emit(w, { type: 'blast', x: v.x, z: v.z, r: studs(w, a.radius ?? 30), style: 'pulse' });
  } else if (a.kind === 'repair') {
    const dur = a.dur ?? 6;
    v.healUntil = t + secs(w, dur);
    v.healRate = (v.maxHp * (a.heal ?? 0.1)) / dur;
  } else if (a.kind === 'scan') {
    // Weak-Point Scan: every weapon of the machine deals mult x for dur s; the crew sees what is within 250 studs
    v.scanUntil = t + secs(w, a.dur ?? 15);
    v.scanMult = a.mult ?? 1.5;
    emit(w, { type: 'blast', x: v.x, z: v.z, r: studs(w, 60), style: 'pulse' });
  } else {
    return fail(LATER);
  }
  v.cds[a.id] = t + secs(w, a.cd ?? 5);
  return ok(null);
}

/** Vehicles.recall: back to its bay's hangar (a wreck waits for its crew). */
export function recall(w: World, vid?: string): Result<null> {
  const c = w.state.combat;
  const v = vid ? c?.vehicles.find((x) => x.vid === vid) : piloted(w);
  if (!v) return fail('No machine to recall');
  if (v.wreck) return fail('Wrecks are recovered by crews (or towed)');
  if (v.piloted) delete v.piloted;
  finish(w, v, 'recall');
  notify(w, `${vehicleDef(w, v.id)?.name ?? 'It'} returned to the Mech Bay.`, 'info');
  return ok(null);
}

/** Vehicles.repair: a damaged docked machine, with a quarter of its parts (store first, then the backpack). */
export function repairMech(w: World, bayUid: string, index: number): Result<null> {
  const b = bayOf(w, bayUid);
  if (!b) return fail('No Mech Bay');
  if (!bayPowered(w, b)) return fail('The Mech Bay has no power');
  const e = hangarOf(w, b.uid)[index];
  if (!e || e.out || !e.damaged) return fail('Nothing to repair');
  const cost = repairCost(w, e.id, e.salvaged);
  for (const [item, n] of Object.entries(cost)) {
    if (storeCount(w, b.world, item) + bagCount(w, item) < n) return fail(`Needs ${n} ${w.db.items.get(item)?.name ?? item}`);
  }
  for (const [item, n] of Object.entries(cost)) {
    const fromStore = Math.min(n, storeCount(w, b.world, item));
    if (fromStore > 0) storeTake(w, b.world, item, fromStore);
    if (n - fromStore > 0) bagTake(w, item, n - fromStore);
  }
  delete e.damaged;
  delete e.salvaged;
  e.hp = 1;
  const [x, z] = centerOf(def(w, b), b.cx, b.cz, b.rot);
  emit(w, { type: 'blast', x, z, r: studs(w, 14), style: 'pulse' });
  return ok(null);
}

/** Vehicles.stow: a fully repaired docked machine back to the store as an item. */
export function stowMech(w: World, bayUid: string, index: number): Result<null> {
  const b = bayOf(w, bayUid);
  if (!b) return fail('No Mech Bay');
  const list = hangarOf(w, b.uid);
  const e = list[index];
  if (!e || e.out) return fail('Nothing docked there');
  if (e.damaged || (e.hp ?? 1) < 0.999) return fail('Repair it fully first');
  list.splice(index, 1);
  storeAdd(w, b.world, e.id, 1);
  return ok(null);
}

/** Vehicles.cure: Dawnwater frees a stone-disabled machine (from inside, or within reach). */
export function cureMech(w: World, vid?: string): Result<null> {
  const v = vid ? w.state.combat?.vehicles.find((x) => x.vid === vid) : piloted(w);
  if (!v) return fail('No machine');
  if (v.stoneUntil <= w.state.tick) return fail("It isn't stone-disabled");
  const d = vehicleDef(w, v.id);
  if (!v.piloted && distCells(v.x, v.z, w.state.player.x, w.state.player.z) * w.db.data.config.CELL > (d?.size ?? 6) + 14) return fail('Get closer');
  if (!bagTake(w, 'dawnwater', 1)) return fail('You need Dawnwater');
  v.stoneUntil = 0;
  emit(w, { type: 'blast', x: v.x, z: v.z, r: studs(w, d?.size ?? 6), style: 'revive' });
  return ok(null);
}

/** Why the piloted machine can't move or fire right now (warming up, stone, wrecked); undefined when it can. */
export function mechBlocked(w: World): string | undefined {
  const v = piloted(w);
  return v ? blocked(w, v) : undefined;
}

/** Walk speed a piloted machine gives the game (studs / s, boost included); undefined on foot. */
export function mechSpeed(w: World): number | undefined {
  const v = piloted(w);
  if (!v) return undefined;
  if (blocked(w, v)) return 0;
  const s = vehicleDef(w, v.id)?.speed ?? 16;
  return (v.boostUntil ?? 0) > w.state.tick ? s * (v.boostMult ?? 1.8) : s;
}

// ------------------------------------------------------------------------------------------------ step
/** Vehicles' loops: the machine stays under its pilot, wrecks are recovered, domes and repairs run out; once a second
 * machines near a bay or the storehouse reload and docked ones mend in powered bays. */
export function stepMechs(w: World): void {
  const c = w.state.combat;
  if (!c) return;
  const t = w.state.tick;
  const p = w.state.player;
  for (const v of [...c.vehicles]) {
    if (v.wreck) {
      if (t >= (v.wreckUntil ?? 0)) finish(w, v, 'wreck');
      continue;
    }
    if (v.piloted) {
      if (v.world !== p.world || isDead(w)) delete v.piloted;
      else if (v.stoneUntil <= t && v.warmUntil <= t) {
        const dx = p.x - v.x;
        const dz = p.z - v.z;
        if (Math.hypot(dx, dz) > 1e-6) v.facing = Math.atan2(dx, -dz);
        v.x = p.x;
        v.z = p.z;
      } else {
        // warming up / stone: the machine doesn't move, nor does its pilot
        p.x = v.x;
        p.z = v.z;
      }
    }
    if (v.dome && t >= v.dome.until) delete v.dome;
    if ((v.healUntil ?? 0) > t) v.hp = Math.min(v.maxHp, v.hp + (v.healRate ?? 0) * w.db.dt);
  }
  if (t % w.db.hz !== 0) return;
  const C = w.db.data.config.CELL;
  for (const v of c.vehicles) {
    const mag = vehicleDef(w, v.id)?.mag ?? 0;
    if (v.wreck || mag <= 0 || v.ammo >= mag) continue;
    const near = w.state.buildings.some((b) => {
      if (b.world !== v.world || (b.id !== 'mech_bay' && def(w, b).kind !== 'storehouse')) return false;
      const [x, z] = centerOf(def(w, b), b.cx, b.cz, b.rot);
      return distCells(x, z, v.x, v.z) * C <= (b.id === 'mech_bay' ? RESUPPLY_BAY : RESUPPLY_STORE);
    });
    if (near) {
      const n = loadAmmo(w, v, v.world);
      if (n > 0 && v.piloted) notify(w, `Rearmed: +${n} coil slugs`, 'info');
    }
  }
  for (const uid of Object.keys(c.hangar).sort()) {
    const b = w.rt.byUid.get(uid);
    if (!b || b.id !== 'mech_bay' || !bayPowered(w, b)) continue;
    const regen = (def(w, b).bay?.['regen'] ?? 0.02) * Math.min(1, Math.max(0, (def(w, b).power ?? 0) > 0 ? b.sat : 1));
    for (const e of c.hangar[uid]!) if (!e.out && !e.damaged && (e.hp ?? 1) < 1) e.hp = Math.min(1, (e.hp ?? 1) + regen);
  }
}

