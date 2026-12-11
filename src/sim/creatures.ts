// Creatures (the Roblox edition's Services/Survival creature loop): wildlife, raiders, the expansion's minion units
// (data/bosses.json) and bosses (Survival BASE_BOSSES + bosses.json), with telegraphed attacks, phases and shields.
// Every 0.2 s tick each creature thinks and walks; populate() runs every 6 s like Survival.populate.
//
// Every creature carries its area (`world`). Only the creatures on the player's area act (the others wait where they
// are: their map is not loaded); bosses wait at their landmark on their own area (bossArena: the Moon's Custodian at
// moon_base, a planet boss at its planet's landmark, Corve and Halden at their Earth regions' landmarks, the home
// fights at statues.ts's sites) and appear when the player reaches that area (the source's pendingBosses).
//
// Movement is a straight walk with axis sliding (like Humanoid:MoveTo: no path-finding), so walls and buildings
// stop raiders; flying units cross them. Positions are cells; speeds and reaches are studs (combatdefs.ts), at the
// home scale (Config.CELL) on every area, as the player's walk is.
import { regions } from '../data/index';
import type { BossAttack, BossDef } from '../data/types';
import { areaInfo, areaInfos, areaLandmarks, type AreaLandmark } from './areas';
import {
  ANIMALS, ARENA_LEASH, ARENA_WAKE, BASE_BOSSES, BOSS_GAP, BOSS_SIGHT, CALL_MAX, DECOY_PULL, ESCAPE_DIST, FLEE_DIST,
  FLEE_SECS, HOME_LEASH, HOSTILE_CD, HOSTILE_DAMAGE, HOSTILE_RANGE, HOSTILE_SIGHT, HUSH_DRONE, LION_CAMP_MIN, LION_MAX,
  LION_SIGHT, LION_SPAWN_DIST, MINION_SPAWN_DIST, PREY_MAX, PREY_SHY, RAID_DIST, RAID_MAX, RAID_WAVE, RAIDER,
  STEAL_REACH, WANDER_R,
} from './combatdefs';
import { camp, cs, damagePlayer, distCells, petrify, playerStuds, secs, studs, takeDrops, targetable } from './combat';
import { centerOf } from './buildings';
import { storeAdd, storeKey, storeTake } from './inventory';
import { SITES } from './statues';
import { isNight } from './logiview';
import { rand, randInt } from './rng';
import { activeChapters, storyEvent } from './story';
import type { CreatureState, TelegraphState } from './types';
import { def, emit, floorOf, homeWorld, inBounds, isWater, notify, planetOf, type World } from './world';

// ------------------------------------------------------------------------------------------------ defs
const bossCache = new WeakMap<object, Map<string, BossDef>>();

/** Survival.bossDef: the base campaign's bosses, then the expansion's (data/bosses.json). */
export function enemyDef(w: World, id: string | undefined): BossDef | undefined {
  if (!id) return undefined;
  const base = BASE_BOSSES[id];
  if (base) return base;
  const list = w.db.data.bosses?.list;
  if (!list) return undefined;
  let m = bossCache.get(list);
  if (!m) {
    m = new Map(list.map((b) => [b.id, b]));
    bossCache.set(list, m);
  }
  return m.get(id);
}

/** The def behind a creature (a boss's or a minion's); undefined for wildlife and raiders. */
export function bossDef(w: World, c: CreatureState): BossDef | undefined {
  return c.boss || c.minion ? enemyDef(w, c.def) : undefined;
}

export function hasTrait(w: World, c: CreatureState, t: string): boolean {
  return bossDef(w, c)?.traits?.includes(t) === true;
}

/** The world a region (or planet) id belongs to: Earth's regions are the home world. */
export function worldOfRegion(w: World, region: string | undefined): string {
  if (!region) return homeWorld(w);
  const r = regions.list.find((x) => x['id'] === region);
  return typeof r?.['world'] === 'string' ? r['world'] : region;
}

/** A world (planet) id this edition has areas for: earth, the Moon, the planets and the Sun's yard. */
function knownWorld(w: World, world: string): boolean {
  return world === homeWorld(w) || areaInfo(w, world) !== undefined;
}

/**
 * Can this "defeat" objective be fought (and counted) by the sim? Raiders on a chapter on Earth (they march on the
 * home camp); expansion units on any world this edition has (they come to the player on the chapter's world:
 * Survival.populate); every boss (it waits at its landmark on its own area: bossArena).
 */
export function defeatHere(w: World, chWorld: string, id: string | undefined): boolean {
  if (!id) return false;
  if (id === 'raider') return chWorld === homeWorld(w);
  const d = enemyDef(w, id);
  if (!d) return false;
  if (d.minion) return knownWorld(w, chWorld);
  const a = bossArena(w, d);
  if (a) return true;
  const bw = bossWorldOf(w, d);
  return bw === undefined || knownWorld(w, bw);
}

const lmCache = new WeakMap<object, Map<string, AreaLandmark & { area: string }>>();

/** Every landmark of the areas other than the home area (Earth regions, the Moon, the planets), by id. */
function landmarkIndex(w: World): Map<string, AreaLandmark & { area: string }> {
  let m = lmCache.get(w.db);
  if (!m) {
    m = new Map();
    const home = homeWorld(w);
    for (const a of areaInfos(home).values()) {
      if (a.id === home) continue;
      for (const l of areaLandmarks(w, a.id)) if (!m.has(l.id)) m.set(l.id, { ...l, area: a.id });
    }
    lmCache.set(w.db, m);
  }
  return m;
}

/**
 * Where a boss waits (Survival.spawnBoss landmarkPos, Regions.ensureLandmark): its landmark on its own area (cells on
 * that area's map), or on the home area the stand-in site statues.ts gives the source's home landmarks. Undefined: no
 * landmark (it comes to the player).
 */
export function bossArena(w: World, d: BossDef | undefined): { area: string; at: [number, number] } | undefined {
  if (!d?.landmark) return undefined;
  const lm = landmarkIndex(w).get(d.landmark);
  if (lm) return { area: lm.area, at: [lm.cx, lm.cz] };
  const s = w.state.combat?.sites[d.landmark];
  if (s) return { area: homeWorld(w), at: [s[0], s[1]] };
  if (SITES[d.landmark]) return { area: homeWorld(w), at: camp(w) }; // the sites are made when the player is home
  return undefined;
}

/** The area a boss without a landmark is bound to (Survival bw: its `world`, "any" = none). */
function bossWorldOf(w: World, d: BossDef): string | undefined {
  if (!d.world || d.world === 'any') return undefined;
  const wr = worldOfRegion(w, d.world);
  return wr === 'earth' ? homeWorld(w) : wr;
}

/** Where a boss fights (the area it waits on), for the Guide and the UI; undefined = wherever the player is. */
export function bossWhere(w: World, id: string): { area: string; at?: [number, number] } | undefined {
  const d = enemyDef(w, id);
  if (!d || d.minion) return undefined;
  const a = bossArena(w, d);
  if (a) return a;
  const bw = bossWorldOf(w, d);
  return bw ? { area: bw } : undefined;
}

// ------------------------------------------------------------------------------------------------ the ground
const R = 0.3;

/**
 * A cell a walker can't enter (on the player's area): off the map, water or open space (unless a Colony Platform
 * floors it), or a building that isn't a flat belt (the game's rule).
 */
export function solidCell(w: World, cx: number, cz: number, flying = false): boolean {
  if (!inBounds(w, cx, cz)) return true;
  if (flying) return false;
  const k = cz * w.state.map.width + cx;
  if (isWater(w, cx, cz) && !(w.rt.floors && floorOf(w, w.state.player.world).has(k))) return true;
  const b = w.rt.grid.get(k);
  return b !== undefined && def(w, b).kind !== 'belt';
}

function freeAt(w: World, x: number, z: number, flying: boolean): boolean {
  for (const [ox, oz] of [[-R, -R], [R, -R], [-R, R], [R, R]] as const) {
    if (solidCell(w, Math.floor(x + ox), Math.floor(z + oz), flying)) return false;
  }
  return true;
}

/** The free cell centre nearest (x, z) within `r` cells (a spiral; undefined when none). */
export function freeSpotNear(w: World, x: number, z: number, r = 8, flying = false): [number, number] | undefined {
  const fx = Math.floor(x);
  const fz = Math.floor(z);
  for (let k = 0; k <= r; k++) {
    let best: [number, number] | undefined;
    let bd = Infinity;
    for (let dz = -k; dz <= k; dz++) {
      for (let dx = -k; dx <= k; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== k) continue;
        const cx = fx + dx;
        const cz = fz + dz;
        if (!freeAt(w, cx + 0.5, cz + 0.5, flying)) continue;
        const d = Math.hypot(cx + 0.5 - x, cz + 0.5 - z);
        if (d < bd) {
          bd = d;
          best = [cx + 0.5, cz + 0.5];
        }
      }
    }
    if (best) return best;
  }
  return undefined;
}

function flying(w: World, c: CreatureState): boolean {
  return hasTrait(w, c, 'flying');
}

/** studs / s */
function speedOf(w: World, c: CreatureState): number {
  if (c.kind === 'raider') return RAIDER.speed;
  if (c.kind === 'drone') return HUSH_DRONE.speed;
  const a = ANIMALS[c.kind];
  if (a) return a.speed;
  return bossDef(w, c)?.speed ?? 16;
}

/** One tick of Humanoid:MoveTo towards the creature's goal: straight, sliding along walls, sub-steps of 0.4 cells. */
function walk(w: World, c: CreatureState): void {
  c.moving = false;
  const g = c.goal;
  if (!g) return;
  const dx = g[0] - c.x;
  const dz = g[1] - c.z;
  const d = Math.hypot(dx, dz);
  if (d < 0.15) {
    delete c.goal;
    return;
  }
  const fly = flying(w, c);
  const total = Math.min(d, speedOf(w, c) / w.db.data.config.CELL / w.db.hz);
  const n = Math.max(1, Math.ceil(total / 0.4));
  const sx = (dx / d) * (total / n);
  const sz = (dz / d) * (total / n);
  c.facing = Math.atan2(dx, -dz);
  const x0 = c.x;
  const z0 = c.z;
  const inside = !freeAt(w, c.x, c.z, fly);
  for (let i = 0; i < n; i++) {
    if (inside || freeAt(w, c.x + sx, c.z, fly)) c.x += sx;
    if (inside || freeAt(w, c.x, c.z + sz, fly)) c.z += sz;
  }
  c.moving = Math.abs(c.x - x0) + Math.abs(c.z - z0) > 1e-6;
  if (!c.moving) delete c.goal; // stuck against something: Humanoid:MoveTo gives up too
}

function face(c: CreatureState, x: number, z: number): void {
  if (Math.hypot(x - c.x, z - c.z) > 1e-6) c.facing = Math.atan2(x - c.x, -(z - c.z));
}

// ------------------------------------------------------------------------------------------------ spawning
function add(w: World, init: Omit<CreatureState, 'id' | 'world' | 'facing' | 'max' | 'next' | 'home'> & { home?: [number, number]; world?: string }): CreatureState {
  const c = cs(w);
  const cr: CreatureState = {
    id: c.nextId++, world: init.world ?? homeWorld(w), facing: Math.PI, max: init.hp, next: w.state.tick, home: init.home ?? [init.x, init.z],
    ...init,
  } as CreatureState;
  cr.max = init.hp;
  c.creatures.push(cr);
  return cr;
}

/** Survival.spawnAnimal: a deer, boar or lion. */
export function spawnAnimal(w: World, kind: string, x: number, z: number, world = homeWorld(w)): CreatureState | undefined {
  const a = ANIMALS[kind];
  if (!a) return undefined;
  return add(w, { kind, x, z, hp: a.hp, hostile: a.hostile, drops: { ...a.drops }, world });
}

/** Survival.spawnRaider. `home`: where it goes back to (a raid marches on the camp). */
export function spawnRaider(w: World, x: number, z: number, home?: [number, number], raid = false, world = homeWorld(w)): CreatureState {
  const cr = add(w, { kind: 'raider', x, z, hp: RAIDER.hp, hostile: true, damage: RAIDER.damage, drops: { ...RAIDER.drops }, ...(home ? { home } : {}), world });
  if (raid) cr.raid = true;
  return cr;
}

/** Survival.spawnMinion: an expansion unit (hp + hpPerPlayer x (players - 1): one player here). */
export function spawnMinion(w: World, id: string, x: number, z: number, world = homeWorld(w)): CreatureState | undefined {
  const d = enemyDef(w, id);
  if (!d) return undefined;
  const cr = add(w, { kind: id, def: id, minion: true, x, z, hp: d.hp ?? 100, hostile: true, damage: d.damage ?? 10, world });
  if (d.drops) cr.drops = { ...d.drops };
  return cr;
}

/** Survival spawnNear: a unit `distStuds` (x 0.8..1.2) from a point of the player's area, on that area. */
function spawnNear(w: World, id: string, ax: number, az: number, distStuds: number, world = homeWorld(w)): CreatureState | undefined {
  const c = cs(w);
  const a = rand(c) * Math.PI * 2;
  const r = studs(w, distStuds) * (0.8 + rand(c) * 0.4);
  const d = enemyDef(w, id);
  const fly = d?.traits?.includes('flying') === true;
  const p = freeSpotNear(w, ax + Math.cos(a) * r, az + Math.sin(a) * r, 6, fly);
  if (!p) return undefined;
  return spawnMinion(w, id, p[0], p[1], world);
}

/** The place a boss waits on its own area's map (bossArena), or undefined (it comes to the player). */
function arenaOf(w: World, d: BossDef, area: string): [number, number] | undefined {
  const a = bossArena(w, d);
  return a && a.area === area ? a.at : undefined;
}

export function bossAlive(w: World, id: string): CreatureState | undefined {
  return w.state.combat?.creatures.find((c) => c.boss && c.def === id && c.hp > 0);
}

/**
 * Survival.spawnBoss: raiders' waves round the home camp, or the boss at its landmark (once: a living boss is not
 * doubled). A boss whose area the player is not on waits until they arrive (pendingBosses: populate brings it).
 */
export function spawnBossFor(w: World, id: string): void {
  const p = w.state.player;
  const home = homeWorld(w);
  if (id === 'raider') {
    if (p.world === home) spawnRaid(w);
    return;
  }
  if (bossAlive(w, id)) return;
  const d = enemyDef(w, id);
  if (!d || d.minion) return;
  const arena = bossArena(w, d);
  const bw = arena?.area ?? bossWorldOf(w, d);
  if (bw !== undefined && p.world !== bw) return;
  const site = arena?.at;
  const fly = d.traits?.includes('flying') === true;
  const at = site ?? [p.x + studs(w, 40), p.z];
  // a landmark off the home area may stand in a lake or open space: the nearest dry spot within 40 cells
  const spot = freeSpotNear(w, at[0], at[1], 12, fly) ?? (site && p.world !== home ? freeSpotNear(w, at[0], at[1], 40, fly) : undefined)
    ?? freeSpotNear(w, p.x, p.z, 12, fly);
  if (!spot) return;
  const cr = add(w, { kind: 'boss', boss: true, def: id, x: spot[0], z: spot[1], hp: d.hp, hostile: true, phase: 1, cds: {}, shield: null, world: p.world });
  if (site) cr.waiting = true;
  notify(w, `${d.name} — ${d.title ?? ''} appears!`, 'bad');
  emit(w, { type: 'boss', id, name: d.name, on: true });
}

/**
 * Old saves (space part 1): a boss that waited at a stand-in site on the home area whose landmark now lies on another
 * area (Corve's Island Keep in Cinderkeep, Halden's Seed Vault in the Amazon) leaves the home map quietly; its open
 * chapter brings it back at its landmark when the player gets there (with full health).
 */
function relocateBosses(w: World): void {
  const st = cs(w);
  for (const c of [...st.creatures]) {
    if (!c.boss || !c.def || c.hp <= 0) continue;
    const a = bossArena(w, enemyDef(w, c.def));
    if (!a || a.area === c.world) continue;
    st.creatures.splice(st.creatures.indexOf(c), 1);
    st.tele = st.tele.filter((t) => t.from !== c.id);
  }
}

/**
 * Survival.spawnBoss("raider"): three raiders 60 studs round the village (the port: round the camp, pushed out past
 * the buildings so a wall ring stands between), marching on it (their home is the camp).
 */
export function spawnRaid(w: World): void {
  const [hx, hz] = camp(w);
  let n = 0;
  let sx = 0;
  let sz = 0;
  for (let i = 1; i <= RAID_WAVE; i++) {
    const a = i * 2.1;
    const p = raidSpot(w, hx, hz, a);
    if (!p) continue;
    spawnRaider(w, p[0], p[1], [hx, hz], true);
    sx += p[0];
    sz += p[1];
    n++;
  }
  if (n > 0) {
    notify(w, 'Raiders are coming!', 'bad');
    emit(w, { type: 'raid', n, x: sx / n, z: sz / n });
  }
}

function nearBuilding(w: World, cx: number, cz: number, r: number): boolean {
  for (let dz = -r; dz <= r; dz++) {
    for (let dx = -r; dx <= r; dx++) {
      if (!inBounds(w, cx + dx, cz + dz)) continue;
      if (w.rt.grid.has((cz + dz) * w.state.map.width + cx + dx)) return true;
    }
  }
  return false;
}

function raidSpot(w: World, hx: number, hz: number, a: number): [number, number] | undefined {
  const r0 = studs(w, RAID_DIST);
  const maxR = Math.max(w.state.map.width, w.state.map.height);
  let first: [number, number] | undefined;
  for (let r = r0; r < maxR; r += 1) {
    const x = hx + Math.cos(a) * r;
    const z = hz + Math.sin(a) * r;
    if (!inBounds(w, Math.floor(x), Math.floor(z))) break;
    if (!freeAt(w, x, z, false)) continue;
    first ??= [x, z];
    if (!nearBuilding(w, Math.floor(x), Math.floor(z), 2)) return [x, z];
  }
  return first ?? freeSpotNear(w, hx + Math.cos(a) * r0, hz + Math.sin(a) * r0, 10);
}

// ------------------------------------------------------------------------------------------------ dying
/**
 * Humanoid.Died for a creature: the player who struck last takes the drops; a boss / unit / raider counts for
 * "defeat" objectives (Survival's onDeath; the port counts raiders too, see docs/SIM.md); stolen loot goes back.
 */
export function killCreature(w: World, t: CreatureState, fled = false): void {
  const c = cs(w);
  t.hp = 0;
  const i = c.creatures.indexOf(t);
  if (i >= 0) c.creatures.splice(i, 1);
  c.tele = c.tele.filter((x) => x.from !== t.id);
  c.killed[t.kind] = (c.killed[t.kind] ?? 0) + 1;
  emit(w, { type: 'kill', id: t.id, kind: t.kind, x: t.x, z: t.z, ...(fled ? { fled: true } : {}) });
  if (!fled && t.drops && t.hitByPlayer) takeDrops(w, t.drops);
  if (t.boss && t.def) {
    const d = enemyDef(w, t.def);
    notify(w, `${d?.name ?? t.def} is defeated!`, 'quest');
    emit(w, { type: 'boss', id: t.def, name: d?.name ?? t.def, on: false });
    storyEvent(w, 'defeat', t.def, 1);
  } else if (t.minion && t.def) {
    storyEvent(w, 'defeat', t.def, 1);
    if (t.loot) {
      let back = 0;
      for (const [item, n] of Object.entries(t.loot).sort()) {
        storeAdd(w, t.world, item, n);
        back += n;
      }
      if (back > 0) notify(w, `Recovered ${back} stolen items.`, 'good');
    }
  } else if (t.kind === 'raider') {
    storyEvent(w, 'defeat', 'raider', 1);
  }
}

// ------------------------------------------------------------------------------------------------ telegraphs
function announce(w: World, from: CreatureState, id: string, a: Pick<BossAttack, 'kind' | 'radius' | 'telegraph' | 'text'>, x: number, z: number): void {
  const c = cs(w);
  const secsT = a.telegraph ?? 1;
  const r = studs(w, a.radius ?? 8);
  const t: TelegraphState = { from: from.id, id, kind: a.kind, x, z, r, t0: w.state.tick, at: w.state.tick + secs(w, secsT) };
  if (a.text) t.text = a.text;
  c.tele.push(t);
  emit(w, { type: 'telegraph', from: from.id, kind: a.kind, x, z, r, secs: secsT, ...(a.text ? { text: a.text } : {}) });
}

/** The player is on `world` and within `radiusStuds` of a point of it. */
function playerWithin(w: World, world: string, x: number, z: number, radiusStuds: number): boolean {
  return w.state.player.world === world && playerStuds(w, x, z) <= radiusStuds;
}

/**
 * Telegraphs land (Survival bossAct's task.delay, and a minion's stone pulse). A slam's ring follows the boss. One
 * whose maker is not on the player's area fizzles (the player left: nobody there to hit).
 */
export function stepTelegraphs(w: World): void {
  const c = cs(w);
  if (c.tele.length === 0) return;
  const tick = w.state.tick;
  const here = w.state.player.world;
  const due: TelegraphState[] = [];
  const keep: TelegraphState[] = [];
  for (const t of c.tele) {
    const src = c.creatures.find((x) => x.id === t.from && x.hp > 0);
    if (!src || src.world !== here) continue;
    if (t.kind === 'slam') {
      t.x = src.x;
      t.z = src.z;
    }
    (t.at <= tick ? due : keep).push(t);
  }
  c.tele = keep;
  for (const t of due) {
    const src = c.creatures.find((x) => x.id === t.from && x.hp > 0);
    if (!src) continue;
    if (t.id === 'stone_pulse' && src.minion) {
      // a minion's stone pulse: whoever is still in its reach turns to stone
      const d = bossDef(w, src);
      const range = d?.range ?? HOSTILE_RANGE;
      emit(w, { type: 'blast', x: src.x, z: src.z, r: studs(w, range), style: 'stone' });
      if (targetable(w) && playerWithin(w, src.world, src.x, src.z, range + 4)) petrify(w, d?.petrify ?? 4, d?.mechStone);
      continue;
    }
    const d = bossDef(w, src);
    const a = d?.attacks?.[t.id];
    if (!a) continue;
    landAttack(w, src, a, t);
  }
}

function landAttack(w: World, src: CreatureState, a: BossAttack, t: TelegraphState): void {
  const ox = src.x;
  const oz = src.z;
  src.atkAt = w.state.tick;
  if (a.kind === 'slam' || a.kind === 'hazard') {
    const cx = a.kind === 'slam' ? ox : t.x;
    const cz = a.kind === 'slam' ? oz : t.z;
    emit(w, { type: 'blast', x: cx, z: cz, r: studs(w, a.radius ?? 10), style: a.kind === 'slam' ? 'slam' : 'pulse' });
    if (playerWithin(w, src.world, cx, cz, a.radius ?? 10)) damagePlayer(w, a.damage ?? 10, a.dtype ?? 'kinetic');
  } else if (a.kind === 'stone_pulse') {
    emit(w, { type: 'blast', x: t.x, z: t.z, r: studs(w, a.radius ?? 10), style: 'stone' });
    if (playerWithin(w, src.world, t.x, t.z, a.radius ?? 10)) {
      if ((a.damage ?? 0) > 0) damagePlayer(w, a.damage!, 'stone');
      petrify(w, a.petrify ?? 4);
    }
  } else if (a.kind === 'beam' || a.kind === 'projectile') {
    emit(w, { type: 'shot', from: [ox, oz], to: [t.x, t.z], style: a.kind === 'beam' ? 'beam' : 'bolt', h: 0.5 });
    if (playerWithin(w, src.world, t.x, t.z, a.radius ?? 6)) damagePlayer(w, a.damage ?? 10, a.dtype ?? 'kinetic');
  } else if (a.kind === 'charge' || a.kind === 'pull') {
    const dx = t.x - ox;
    const dz = t.z - oz;
    const len = Math.hypot(dx, dz);
    if (len * w.db.data.config.CELL > 1) {
      const want = Math.min(len, studs(w, a.range ?? 30));
      // PivotTo along the line: the port stops at the last free point (no charging through walls or into the sea)
      const fly = flying(w, src);
      let k = 0;
      for (let s = 0.25; s <= want + 1e-9; s += 0.25) {
        if (!freeAt(w, ox + (dx / len) * s, oz + (dz / len) * s, fly)) break;
        k = s;
      }
      src.x = ox + (dx / len) * k;
      src.z = oz + (dz / len) * k;
      src.facing = Math.atan2(dx, -dz);
      delete src.goal;
      emit(w, { type: 'blast', x: src.x, z: src.z, r: studs(w, 8), style: 'slam' });
      if (playerWithin(w, src.world, src.x, src.z, 8)) damagePlayer(w, a.damage ?? 10, a.dtype ?? 'kinetic');
    }
  } else if (a.kind === 'summon') {
    for (const [id, n] of a.adds ?? []) {
      for (let i = 1; i <= (n ?? 1); i++) {
        const ang = i * 1.7;
        const p = freeSpotNear(w, ox + Math.cos(ang) * studs(w, 12), oz + Math.sin(ang) * studs(w, 12), 4);
        if (!p) continue;
        const md = enemyDef(w, id);
        if (md?.minion) spawnMinion(w, id, p[0], p[1], src.world);
        else if (id === 'hush_drone' || id === 'drone') add(w, { kind: 'drone', x: p[0], z: p[1], hp: HUSH_DRONE.hp, hostile: true, damage: HUSH_DRONE.damage, world: src.world });
        else spawnRaider(w, p[0], p[1], undefined, false, src.world);
      }
    }
  }
}

// ------------------------------------------------------------------------------------------------ AI
/** Survival.nearestPlayer for the one player: in range (studs), alive, not stone, not calmed, on the same world. */
function seesPlayer(w: World, c: CreatureState, range: number): boolean {
  if (!targetable(w) || w.state.player.world !== c.world) return false;
  return playerStuds(w, c.x, c.z) < range;
}

function bossAct(w: World, c: CreatureState): void {
  const d = bossDef(w, c);
  if (!d?.phases) return;
  const tick = w.state.tick;
  const frac = c.hp / c.max;
  for (let i = d.phases.length - 1; i >= 0; i--) {
    if (frac <= d.phases[i]!.at && (c.phase ?? 1) < i + 1) {
      c.phase = i + 1;
      c.shield = d.phases[i]!.shield ?? null;
      if (c.shield) notify(w, c.shield.text ?? `${d.name} raises a shield!`, 'bad');
      break;
    }
  }
  const p = w.state.player;
  const C = w.db.data.config.CELL;
  // the port's arena rule (combatdefs ARENA_WAKE / ARENA_LEASH)
  const site = arenaOf(w, d, c.world);
  if (site) {
    const fromArena = Math.hypot(p.x - site[0], p.z - site[1]) * C;
    if (c.waiting) {
      if (!seesPlayer(w, c, ARENA_WAKE)) return;
      c.waiting = false;
    } else if (!targetable(w) || p.world !== c.world || fromArena > ARENA_LEASH) {
      if (Math.hypot(c.x - site[0], c.z - site[1]) * C > 6) c.goal = [site[0], site[1]];
      else {
        c.waiting = true;
        delete c.goal;
      }
      return;
    }
  }
  const phase = d.phases[(c.phase ?? 1) - 1] ?? d.phases[0]!;
  if (!seesPlayer(w, c, BOSS_SIGHT)) return;
  c.goal = [p.x, p.z];
  if (tick < c.next) return;
  const ids = phase.attacks;
  if (ids.length === 0) return;
  const aid = ids[randInt(cs(w), 0, ids.length - 1)]!;
  const a = d.attacks?.[aid];
  c.cds ??= {};
  if (!a || (c.cds[aid] ?? 0) > tick) return;
  c.cds[aid] = tick + secs(w, a.cd ?? 5);
  c.next = tick + secs(w, BOSS_GAP);
  face(c, p.x, p.z);
  announce(w, c, aid, a, a.kind === 'slam' ? c.x : p.x, a.kind === 'slam' ? c.z : p.z);
}

/** Survival minionSpecial: decoys pull robots, thieves strip the storehouse, the hurt flee. True = handled. */
function minionSpecial(w: World, c: CreatureState): boolean {
  const d = bossDef(w, c);
  if (!d) return false;
  const st = cs(w);
  const tick = w.state.tick;
  const C = w.db.data.config.CELL;
  if (hasTrait(w, c, 'robot')) {
    for (const dc of st.decoys) {
      if (dc.until > tick && (dc.world ?? homeWorld(w)) === c.world && Math.hypot(dc.x - c.x, dc.z - c.z) * C < DECOY_PULL) {
        c.goal = [dc.x, dc.z];
        return true;
      }
    }
  }
  if (d.flees !== undefined && c.hp < c.max * d.flees) {
    const p = w.state.player;
    const near = seesPlayer(w, c, 120);
    const from: [number, number] = near ? [p.x, p.z] : c.home;
    const ax = c.x - from[0];
    const az = c.z - from[1];
    const len = Math.hypot(ax, az);
    if (len * C > 0.1) c.goal = [c.x + (ax / len) * studs(w, 40), c.z + (az / len) * studs(w, 40)];
    if (c.loot && Object.keys(c.loot).length > 0 && Math.hypot(c.x - c.home[0], c.z - c.home[1]) * C > ESCAPE_DIST) {
      notify(w, `${d.name ?? 'A thief'} escaped with its loot!`, 'bad');
      delete c.loot;
      killCreature(w, c, true); // Survival: the escape kills the unit, and its onDeath still counts it
    }
    return true;
  }
  if (d.steals) {
    let target: [number, number] | undefined;
    let best = Infinity;
    for (const b of w.state.buildings) {
      if (b.world !== c.world) continue;
      const bd = def(w, b);
      if (bd.kind !== 'storehouse' && b.id !== 'cargo_port') continue;
      const [x, z] = centerOf(bd, b.cx, b.cz, b.rot);
      const dist = Math.hypot(x - c.x, z - c.z) * C;
      if (dist < best) {
        best = dist;
        target = [x, z];
      }
    }
    if (target) {
      if (seesPlayer(w, c, STEAL_REACH)) return false; // a player in its face: it fights back normally
      if (best > STEAL_REACH) {
        c.goal = target;
      } else if (tick >= (c.nextSteal ?? 0)) {
        c.nextSteal = tick + secs(w, d.steals.every ?? 4);
        const s = w.state.stores[storeKey(w, c.world)] ?? {};
        let item: string | undefined;
        let most = 0;
        for (const id of Object.keys(s).sort()) {
          const n = s[id]!;
          if (n > most && w.db.items.has(id) && w.db.items.get(id)!.cat !== 'story') {
            item = id;
            most = n;
          }
        }
        if (item) {
          const n = Math.min(d.steals.n ?? 10, most);
          if (storeTake(w, c.world, item, n)) {
            c.loot ??= {};
            c.loot[item] = (c.loot[item] ?? 0) + n;
            if (!c.warned) {
              c.warned = true;
              notify(w, `${d.name ?? 'Something'} is stripping the storehouse!`, 'bad');
            }
          }
        }
      }
      return true;
    }
  }
  return false;
}

/**
 * Survival.countMinions: live hostile units of a kind (any: undefined) on a world (a planet id, or an area: its planet;
 * every Earth region is "earth" as in the source), optionally only those whose def `targets` matches (cargo raiders,
 * for SpaceOps).
 */
export function countMinions(w: World, id: string | undefined, world?: string, targets?: string): number {
  let n = 0;
  const pw = world === undefined ? undefined : planetOf(w, world);
  for (const c of w.state.combat?.creatures ?? []) {
    if (c.minion && c.hp > 0 && (!id || c.kind === id) && (pw === undefined || planetOf(w, c.world) === pw)
      && (!targets || enemyDef(w, c.def)?.targets === targets)) n++;
  }
  return n;
}

function hostileAct(w: World, c: CreatureState): void {
  const d = bossDef(w, c);
  const tick = w.state.tick;
  const p = w.state.player;
  const sees = seesPlayer(w, c, c.kind === 'lion' ? LION_SIGHT : HOSTILE_SIGHT);
  if (sees && d?.calls && !c.summoned && tick >= (c.nextCall ?? 0)) {
    // only units that weren't themselves summoned call for help (no chain reactions)
    const call = d.calls;
    c.nextCall = tick + secs(w, call.every ?? 20);
    if (countMinions(w, call.id, c.world) + (call.n ?? 1) <= CALL_MAX) {
      for (let i = 0; i < (call.n ?? 1); i++) {
        const m = spawnNear(w, call.id, c.x, c.z, 30, c.world);
        if (m) m.summoned = true;
      }
      notify(w, `${d.name ?? 'It'} calls for reinforcements!`, 'bad');
    }
  }
  if (sees) {
    const range = d?.range ?? HOSTILE_RANGE;
    const dist = playerStuds(w, c.x, c.z);
    if (dist > range * 0.8) c.goal = [p.x, p.z];
    else delete c.goal;
    if (dist < range && tick >= c.next) {
      c.next = tick + secs(w, d?.cd ?? HOSTILE_CD);
      face(c, p.x, p.z);
      c.atkAt = tick;
      if (d?.attack === 'stone_pulse') {
        announce(w, c, 'stone_pulse', { kind: 'stone_pulse', radius: 6, telegraph: 1, text: `${d.name ?? 'It'} charges a stone pulse!` }, p.x, p.z);
      } else {
        if (range > 10) emit(w, { type: 'shot', from: [c.x, c.z], to: [p.x, p.z], style: d?.dtype === 'energy' ? 'zap' : 'bolt', h: 0.4 });
        damagePlayer(w, c.damage ?? HOSTILE_DAMAGE, d?.dtype ?? 'kinetic');
      }
    }
  } else if (Math.hypot(c.x - c.home[0], c.z - c.home[1]) * w.db.data.config.CELL > HOME_LEASH) {
    c.goal = [c.home[0], c.home[1]];
  }
}

function preyAct(w: World, c: CreatureState): void {
  const tick = w.state.tick;
  const p = w.state.player;
  const near = seesPlayer(w, c, PREY_SHY);
  if ((c.fleeUntil ?? 0) > tick || near) {
    const from: [number, number] = near ? [p.x, p.z] : [c.x - 1, c.z];
    const ax = c.x - from[0];
    const az = c.z - from[1];
    const len = Math.hypot(ax, az);
    if (len > 0.025) c.goal = [c.x + (ax / len) * studs(w, FLEE_DIST), c.z + (az / len) * studs(w, FLEE_DIST)];
  } else if (tick >= c.next) {
    const st = cs(w);
    c.next = tick + secs(w, randInt(st, 4, 9));
    const a = rand(st) * Math.PI * 2;
    c.goal = [c.home[0] + Math.cos(a) * studs(w, WANDER_R), c.home[1] + Math.sin(a) * studs(w, WANDER_R)];
  }
}

/** Survival.step: every creature thinks, then walks. */
export function stepCreatures(w: World): void {
  const st = cs(w);
  const tick = w.state.tick;
  const here = w.state.player.world;
  for (const c of [...st.creatures]) {
    if (c.hp <= 0) continue;
    if (c.world !== here) continue; // another area's map is not loaded: they wait where they are
    c.moving = false;
    if ((c.stunUntil ?? 0) > tick) {
      delete c.goal;
      continue;
    }
    if (c.boss) bossAct(w, c);
    else if (c.hostile && c.minion && minionSpecial(w, c)) {
      // handled (decoy chase, theft, flight)
    } else if (c.hostile) hostileAct(w, c);
    else preyAct(w, c);
    if (c.hp > 0 && st.creatures.includes(c)) walk(w, c);
  }
  void FLEE_SECS;
}

// ------------------------------------------------------------------------------------------------ populate
function randomLand(w: World): [number, number] | undefined {
  const st = cs(w);
  const M = w.state.map;
  for (let i = 0; i < 8; i++) {
    const cx = randInt(st, 0, M.width - 1);
    const cz = randInt(st, 0, M.height - 1);
    if (freeAt(w, cx + 0.5, cz + 0.5, false)) return [cx + 0.5, cz + 0.5];
  }
  return undefined;
}

/**
 * Survival.populate (every 6 s): prey round the home island, lions at night near a player on Earth far from the camp
 * (gone at dawn), bosses still owed by an open chapter (they appear at their landmark once the player is on its area),
 * expansion units near the player while their objective is open and the player is on the chapter's world, and raid
 * waves round the home camp while a raid is open.
 */
export function populate(w: World): void {
  const st = cs(w);
  const home = homeWorld(w);
  const counts: Record<string, number> = {};
  for (const c of st.creatures) counts[c.kind] = (counts[c.kind] ?? 0) + 1;
  const night = isNight(w);
  const p = w.state.player;
  const atHome = p.world === home;
  // Survival: prey spawn at x -600..450, z -600..600: the home island (randomLand reads the player's map)
  if (atHome && (counts['deer'] ?? 0) + (counts['boar'] ?? 0) < PREY_MAX) {
    const at = randomLand(w);
    if (at) spawnAnimal(w, rand(st) < 0.6 ? 'deer' : 'boar', at[0], at[1]);
  }
  if (night && (counts['lion'] ?? 0) < LION_MAX) {
    const [hx, hz] = camp(w);
    // K.worldOf(p) == "earth" and 120+ studs from the origin: every other Earth region lies far from the camp
    const far = atHome ? Math.hypot(p.x - hx, p.z - hz) * w.db.data.config.CELL > LION_CAMP_MIN : planetOf(w, p.world) === home;
    if (far && st.deadUntil === undefined) {
      const a = rand(st) * Math.PI * 2;
      const r = studs(w, LION_SPAWN_DIST);
      const spot = freeSpotNear(w, p.x + Math.cos(a) * r, p.z + Math.sin(a) * r, 3);
      if (spot) spawnAnimal(w, 'lion', spot[0], spot[1], p.world);
    }
  } else if (!night) {
    for (const c of [...st.creatures]) {
      if (c.kind !== 'lion') continue;
      if (c.world !== p.world) {
        st.creatures.splice(st.creatures.indexOf(c), 1); // gone from an area nobody is watching
        continue;
      }
      c.drops = null; // slipping away at dawn is not a kill: no meat or fur
      killCreature(w, c, true);
    }
  }
  if (!w.state.settings.story) return;
  relocateBosses(w);
  const here = planetOf(w, p.world);
  for (const { ch, track } of activeChapters(w)) {
    const chWorld = worldOfRegion(w, ch.region ?? (track !== 'main' ? track : undefined));
    const tr = w.state.story.tracks[track]!;
    // a boss its chapter still waits for (a load, or a chapter started before the player reached its area)
    if (ch.boss && ch.boss !== 'raider') {
      const oi = ch.objectives.findIndex((o) => o.kind === 'defeat' && o.id === ch.boss);
      if (oi >= 0 && (tr.prog[oi] ?? 0) < (ch.objectives[oi]!.n ?? 1) && defeatHere(w, chWorld, ch.boss)) spawnBossFor(w, ch.boss);
    }
    ch.objectives.forEach((o, i) => {
      if (o.kind !== 'defeat' || !defeatHere(w, chWorld, o.id)) return;
      const left = (o.n ?? 1) - (tr.prog[i] ?? 0);
      if (left <= 0) return;
      const d = enemyDef(w, o.id);
      if (d?.minion) {
        // near the player on the chapter's world (every Earth region is "earth"), one player: at most 2 + 1 alive
        if (here === chWorld && st.deadUntil === undefined && countMinions(w, o.id, chWorld) < Math.min(left, 2 + 1)) {
          spawnNear(w, o.id!, p.x, p.z, MINION_SPAWN_DIST, p.world);
        }
      } else if (o.id === 'raider' && atHome && (counts['raider'] ?? 0) < RAID_MAX) {
        spawnRaid(w);
        counts['raider'] = (counts['raider'] ?? 0) + RAID_WAVE;
      }
    });
  }
}

/** Debug / tests: a creature of any kind at a cell of the player's area (deer | boar | lion | raider | unit | boss). */
export function spawnAt(w: World, kind: string, x: number, z: number): CreatureState | undefined {
  const world = w.state.player.world;
  if (ANIMALS[kind]) return spawnAnimal(w, kind, x, z, world);
  if (kind === 'raider') return spawnRaider(w, x, z, undefined, false, world);
  const d = enemyDef(w, kind);
  if (d?.minion) return spawnMinion(w, kind, x, z, world);
  if (d) {
    const cr = add(w, { kind: 'boss', boss: true, def: kind, x, z, hp: d.hp, hostile: true, phase: 1, cds: {}, shield: null, world });
    emit(w, { type: 'boss', id: kind, name: d.name, on: true });
    return cr;
  }
  return undefined;
}

export { distCells };
