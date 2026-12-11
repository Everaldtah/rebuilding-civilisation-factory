// The Starward Suit (the Roblox edition's Services/Suit + Defs/Space/SuitModules): a wearable equipment grid on a back
// frame. Fitted modules run from one shared charge (kJ; 1 kW drains 1 kJ a second): Sun Film and reactors make power,
// cells store it, cargo pods add backpack slots, thruster packs fly, servos speed the walk, Blink Jets dash, drones /
// lenses / the coilgun / the lance / the swarm rack / the debris screen shoot hostiles, the deflector weave soaks hits,
// the medic loop heals, the Bot Cradle builds ghosts near you, the sounder pings deposits, the Recall Beacon and the
// Lifeline Burner bring you back, hazard filters (and the Mk III EVA kit) stand in for the carried suits.
//
//   state     state.space.suit (types.ts SuitState): the source's prof.suit { v, chassis, grid {m,x,y,r}, energy,
//             shield, off, o2, lifeAt } plus its live record (flight, cooldowns, timers), saved so a load continues
//             tick for tick. Created on first use (a save without it loads as "no suit").
//   commands  suitWear | suitUnwear | suitPlace | suitMove | suitTake | suitToggle | suitThrust | suitDash | suitPulse
//             | suitPing | suitRecall | suitLifeline (commands.ts), the source's ("suit", action, ...) requests.
//   hooks     suitAbsorb + suitResist (combat.ts damagePlayer), suitExtraSlots (inventory.ts bagSlots),
//             suitProtects (hazards.ts hazardSafe), stepSuit (step.ts, every tick), suitCanCross (walk.ts crossable).
//
// The source runs its loop at 4 Hz (TICK 0.25); here it runs every sim tick (1 / SIM_HZ) with the same per-second
// rates. Flight is a height over the ground / deck line (studs), stepped like the source's client flight; the game moves
// the player at the pack's speed (suitSpeed). Distances to buildings and creatures are studs at Config.CELL per cell
// (the building / combat scale, like combat.ts); terrain-scale distances (the deck line, the yard's hub deck, sounder
// radii) use the area's studs per cell. docs/SIM.md "Starward Suit" lists what differs from the source and why.
import { suitModules } from '../data/index';
import { areaLandmarks, arrivalCell, localToCell, studsPerCell, WRECK_KIND } from './areas';
import { centerOf, getBuilding, remove } from './buildings';
import { combatOn, cs, damageCreature, damagePlayer, healPlayer, hostilesNear, isDead, isStone, maxHp } from './combat';
import { markRescan } from './drones';
import { ghostBuild } from './ghosts';
import { hazardActive, sheltered } from './hazards';
import { available, bagAdd, bagCount, bagSlots, bagTake, bagUsed, itemName } from './inventory';
import { lstate } from './logstate';
import { piloted, vehicleDef } from './mechs';
import { distanceAU, gravityOf, hazardsOf, planetDef, worldExtras, type PlanetHazard } from './planets';
import { discover } from './research';
import { rand, seedRng } from './rng';
import { sp } from './space';
import { stat } from './stats';
import { standingStatues } from './statues';
import { storyEvent } from './story';
import type { BuildingState, CreatureState, NodeState, Result, SuitEntry, SuitFly, SuitState } from './types';
import { def, emit, floorOf, gridOf, homeWorld, notify, planetOf, tagsAt, type World } from './world';

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = (error: string): Result<never> => ({ ok: false, error });

// ------------------------------------------------------------------------------------------------ the source's numbers
const GRACE = 5; // s of hazard cover after the filters lose power
const SPAWN_GRACE = 5; // s without hazard damage after a suited respawn
const TOPUP_EVERY = 120; // s between respawn top-ups (no free charge from a death loop)
const O2_REFILL = 20; // air /s at a refill point
const O2_AIR = 5; // air /s anywhere with air to breathe
const GRID_MAX = 80;
const RARE = new Set(['malachite', 'sulfur', 'wolframite', 'iron_sand', 'salt', 'guano']);
const LIFE_WHY: Record<string, string> = { manual: 'burn', fall: 'lost footing', drift: 'drifting out', air: 'out of air', power: 'suit flat' };
/** how long the sounder's marks stay on the map (the source's client reveal fx) */
const MARK_SECS = 60;

// ------------------------------------------------------------------------------------------------ Defs/Space/SuitModules
export interface SuitChassisDef {
  id: string;
  name: string;
  w: number;
  h: number;
  /** kJ the frame itself stores (a new frame comes charged) */
  buffer: number;
  tier: number;
}

/** A module (SuitModules Mod): `kind` decides which fields apply (units: kW, kJ, studs, seconds). */
export interface SuitModuleDef {
  id: string;
  name: string;
  kind: string;
  w: number;
  h: number;
  tag?: string;
  color?: string;
  stat?: string;
  /** how many of this cap key one suit may carry (SM.capOf) */
  cap?: number;
  /** needs this frame tier (the Mk III EVA kit) */
  minTier?: number;
  kw?: number;
  kj?: number;
  slots?: number;
  uncapped?: boolean;
  tracking?: number;
  fly?: number;
  climb?: number;
  ceiling?: number;
  fall?: number;
  thrustKW?: number;
  glideKW?: number;
  void?: { speed: number; holdKW: number; kw: number };
  speed?: number;
  dist?: number;
  cd?: number;
  drones?: number;
  dmg?: number;
  every?: number;
  range?: number;
  dtype?: string;
  idleKW?: number;
  shotKJ?: number;
  pts?: number;
  regen?: number;
  kjPerPt?: number;
  delay?: number;
  radius?: number;
  splash?: number;
  ammo?: string;
  bots?: number;
  scan?: string;
  hps?: number;
  kjPerHp?: number;
  channel?: number;
  recharge?: number;
  protect?: string;
  resist?: Record<string, number>;
  o2?: number;
  reserve?: number;
  covers?: Record<string, boolean>;
  blocks?: Record<string, boolean>;
  missiles?: number;
  bosses?: boolean;
  bossMult?: number;
}

const SMD = suitModules as unknown as { chassis: Record<string, SuitChassisDef>; list: SuitModuleDef[] };
export const SUIT_CHASSIS: Readonly<Record<string, SuitChassisDef>> = SMD.chassis;
/** Every module in the source's order (SM.list). */
export const SUIT_MODULES: readonly SuitModuleDef[] = SMD.list;
const MODS = new Map(SMD.list.map((m) => [m.id, m]));
const CAP_DEFAULT: Record<string, number> = { solar: 99, reactor: 99, battery: 99, cargo: 99, shield: 99, filter: 1 };

export function suitModule(id: string): SuitModuleDef | undefined {
  return MODS.get(id);
}

/** SM.footprint: (w, h) of a module turned r (1 = a quarter turn). */
export function suitFootprint(m: SuitModuleDef, r: number): [number, number] {
  return r === 1 ? [m.h, m.w] : [m.w, m.h];
}

/** SM.capKey: modules of the same key share one limit (both thruster packs: one; filters: one per protected suit). */
function capKey(m: SuitModuleDef): string {
  return m.kind === 'filter' ? `filter:${m.protect}` : m.kind;
}

function capOf(m: SuitModuleDef): number {
  return m.cap ?? CAP_DEFAULT[m.kind] ?? 1;
}

/** SM.fits: can module `mid` sit at (x, y, r) in chassis `cid` with this grid (entry `skip` ignored, for moves)? */
export function suitFits(cid: string, grid: readonly SuitEntry[], mid: string, x: number, y: number, r: number, skip?: number): Result<null> {
  const c = SUIT_CHASSIS[cid];
  const m = MODS.get(mid);
  if (!c || !m) return fail('Unknown module');
  if (m.minTier && (c.tier || 1) < m.minTier) return fail('That module needs the Mk III frame');
  const [w, h] = suitFootprint(m, r);
  if (x < 0 || y < 0 || x + w > c.w || y + h > c.h) return fail("It doesn't fit there");
  const key = capKey(m);
  let count = 0;
  for (let i = 0; i < grid.length; i++) {
    if (i === skip) continue;
    const e = grid[i]!;
    const o = MODS.get(e.m);
    if (!o) continue;
    const [ow, oh] = suitFootprint(o, e.r);
    if (x < e.x + ow && e.x < x + w && y < e.y + oh && e.y < y + h) return fail('Another module is in the way');
    if (capKey(o) === key) count++;
  }
  if (count >= capOf(m)) return fail(capOf(m) === 1 ? 'Only one of those per suit' : `At most ${capOf(m)} of those per suit`);
  return ok(null);
}

// ------------------------------------------------------------------------------------------------ derived stats
/** Services/Suit derive: the fitted, switched-on modules' totals. */
export interface SuitDerived {
  cap: number;
  solar: number;
  reactor: number;
  slots: number;
  pack?: SuitModuleDef;
  servo: number;
  servoKW: number;
  dash?: SuitModuleDef;
  bays: SuitModuleDef[];
  drones: number;
  droneHex: string;
  shieldMax: number;
  shieldRegen: number;
  shieldCost: number;
  shieldDelay: number;
  collar?: SuitModuleDef;
  lenses: SuitModuleDef[];
  coilgun?: SuitModuleDef;
  bots?: SuitModuleDef;
  sounder?: SuitModuleDef;
  lamp?: SuitModuleDef;
  medic?: SuitModuleDef;
  recall?: SuitModuleDef;
  /** hazard filters by the carried suit they stand in for */
  filters: Map<string, SuitModuleDef>;
  resist: Record<string, number>;
  wing: number;
  tracking: number;
  life?: SuitModuleDef;
  clamps?: SuitModuleDef;
  lifeline?: SuitModuleDef;
  shell?: SuitModuleDef;
  lance?: SuitModuleDef;
  rack?: SuitModuleDef;
  screen?: SuitModuleDef;
  /** carried-suit items the EVA kit (Void Life Support, Void Shell) covers */
  cover: Map<string, SuitModuleDef>;
  /** hazard ids blocked outright (micrometeoroids) */
  blocks: Set<string>;
}

function emptyDerived(): SuitDerived {
  return {
    cap: 0, solar: 0, reactor: 0, slots: 0, servo: 0, servoKW: 0, bays: [], drones: 0, droneHex: '9fd8ff', shieldMax: 0, shieldRegen: 0,
    shieldCost: 1.5, shieldDelay: 3, lenses: [], filters: new Map(), resist: {}, wing: 0, tracking: 0, cover: new Map(), blocks: new Set(),
  };
}

function derive(s: SuitState): SuitDerived {
  const c = emptyDerived();
  const ch = s.chassis ? SUIT_CHASSIS[s.chassis] : undefined;
  if (!ch) return c;
  c.cap = ch.buffer;
  const resist = (r: Record<string, number> | undefined) => {
    for (const [dt, f] of Object.entries(r ?? {})) c.resist[dt] = Math.min(c.resist[dt] ?? 1, f);
  };
  for (const e of s.grid) {
    const m = MODS.get(e.m);
    if (!m) continue;
    const k = m.kind;
    if (k === 'battery') {
      c.cap += m.kj ?? 0;
    } else if (k === 'cargo') {
      c.slots += m.slots ?? 0;
    } else if (!s.off[m.id]) {
      if (k === 'solar' && m.uncapped) {
        c.wing += m.kw ?? 0;
        c.tracking = Math.max(c.tracking, m.tracking ?? 0);
      } else if (k === 'solar') c.solar += m.kw ?? 0;
      else if (k === 'reactor') c.reactor += m.kw ?? 0;
      else if (k === 'thrust') c.pack = m;
      else if (k === 'servo') {
        c.servo += m.speed ?? 0;
        c.servoKW += m.kw ?? 0;
      } else if (k === 'dash') c.dash = m;
      else if (k === 'drones') {
        c.bays.push(m);
        c.drones += m.drones ?? 0;
        c.droneHex = m.color ?? c.droneHex;
      } else if (k === 'shield') {
        c.shieldMax += m.pts ?? 0;
        c.shieldRegen += m.regen ?? 0;
        c.shieldCost = Math.min(c.shieldCost, m.kjPerPt ?? 1.5);
        c.shieldDelay = Math.min(c.shieldDelay, m.delay ?? 3);
      } else if (k === 'collar') c.collar = m;
      else if (k === 'lens') c.lenses.push(m);
      else if (k === 'coilgun') c.coilgun = m;
      else if (k === 'bots') c.bots = m;
      else if (k === 'sounder') c.sounder = m;
      else if (k === 'lamp') c.lamp = m;
      else if (k === 'medic') c.medic = m;
      else if (k === 'recall') c.recall = m;
      else if (k === 'filter') {
        if (m.protect) c.filters.set(m.protect, m);
        resist(m.resist);
      } else if (k === 'life' || k === 'shell') {
        if (k === 'life') c.life = m;
        else c.shell = m;
        for (const item of Object.keys(m.covers ?? {})) c.cover.set(item, m);
        resist(m.resist);
        for (const id of Object.keys(m.blocks ?? {})) c.blocks.add(id);
      } else if (k === 'clamps') c.clamps = m;
      else if (k === 'lifeline') c.lifeline = m;
      else if (k === 'lance') c.lance = m;
      else if (k === 'rack') c.rack = m;
      else if (k === 'screen') {
        c.screen = m;
        for (const id of Object.keys(m.blocks ?? {})) c.blocks.add(id);
      }
    }
  }
  return c;
}

const cache = new WeakMap<SuitState, { rev: number; c: SuitDerived }>();

/** The derived stats of a suit (cached until its grid, frame or switches change). */
export function suitDerived(s: SuitState): SuitDerived {
  const hit = cache.get(s);
  if (hit && hit.rev === s.rev) return hit.c;
  const c = derive(s);
  cache.set(s, { rev: s.rev, c });
  return c;
}

// ------------------------------------------------------------------------------------------------ state
function newSuit(w: World): SuitState {
  return {
    v: 1, grid: [], energy: 0, shield: 0, off: {}, o2: 0, lifeAt: 0, rev: 0, rng: seedRng((w.state.rng ^ 0x5017a3c1) >>> 0),
    flyT: 0, alt: 0, vy: 0, lockUntil: 0, dashUntil: 0, cd: {}, next: {}, lastHit: -1e9, engaged: false, powered: true, filtersOn: true,
    gen: 0, draw: 0, spawnGrace: 0, lastTopUp: -1e9, refillAt: 0, refill: false, shade: false, relied: false, warned: {}, o2Warned: {},
    speed: 0, bots: [], botScan: 0, failUntil: {}, ammoNote: 0,
  };
}

/** The suit record, created on first use (the source's suitOf). */
export function suitState(w: World): SuitState {
  const s = sp(w);
  if (!s.suit) s.suit = newSuit(w);
  return s.suit;
}

/** The worn suit (undefined: none). Never creates state: the hooks and the step run every tick for everyone. */
function worn(w: World): SuitState | undefined {
  const s = w.state.space?.suit;
  return s?.chassis && SUIT_CHASSIS[s.chassis] ? s : undefined;
}

/** Sim seconds (the source's os.clock for this service). */
function now(w: World): number {
  return w.state.tick * w.db.dt;
}

function cellStuds(w: World): number {
  return w.db.data.config.CELL;
}

// ------------------------------------------------------------------------------------------------ world numbers
/** Sun Film output relative to Earth: 1 / AU^2, clamped (Mercury x3, the outer worlds a trickle). */
export function sunFactor(planet: string): number {
  const au = distanceAU(planet);
  return Math.min(3, Math.max(0.02, 1 / (au * au)));
}

/** Heliostat Wing output relative to Earth: 1 / AU^2 with no x3 cap (the Sun yard gives x6.7). */
export function wingFactor(planet: string): number {
  const au = distanceAU(planet);
  return Math.min(8, Math.max(0, 1 / (au * au)));
}

/** Thrust power scales with sqrt(g / Earth g): cheap hops on the Moon, dear on heavy worlds. */
export function gfac(planet: string): number {
  return Math.min(1.1, Math.max(0.35, Math.sqrt(gravityOf(planet) / 9.81)));
}

/** A world's shape for flight: open space (void flight: the Sun yard, or under 0.5 m/s^2), low gravity (< 2), decks. */
export function suitGeo(planet: string): { void: boolean; lowG: boolean; yard: boolean; platforms: boolean; fallLine: number } {
  const g = gravityOf(planet);
  const yard = planetDef(planet)?.kind === 'yard';
  return {
    void: yard || g < 0.5,
    lowG: yard || g < 2,
    yard,
    platforms: worldExtras(planet)?.platforms === true,
    // how far under the line a fall counts as lost (Venus: the below-deck furnace starts 60 under the deck line)
    fallLine: planet === 'venus' ? 60 : 120,
  };
}

/** Items that protect from this world's damaging hazards (a filter only draws power where it is needed). */
function hazardItems(planet: string): Set<string> {
  const out = new Set<string>();
  for (const h of hazardsOf(planet)) {
    const pr = Array.isArray(h.protect) ? {} : h.protect;
    if (pr.item && (h.dps ?? 0) > 0) out.add(pr.item);
  }
  return out;
}

function hazardIdSet(planet: string): Set<string> {
  return new Set(hazardsOf(planet).filter((h) => (h.dps ?? 0) > 0).map((h) => h.id));
}

/** The player's cell is open space with nothing under it (a void tile, no Colony Platform floor). */
function overVoid(w: World): boolean {
  const p = w.state.player;
  const cx = Math.floor(p.x);
  const cz = Math.floor(p.z);
  if (!tagsAt(w, cx, cz).includes('void')) return false;
  return !floorOf(w, p.world).has(cz * w.state.map.width + cx);
}

// ------------------------------------------------------------------------------------------------ busy, flight
/** Why the suit's active functions can't run right now (undefined = they can). */
function busyReason(w: World): string | undefined {
  if (combatOn(w) && isDead(w)) return 'No character';
  if (combatOn(w) && isStone(w)) return "You're turned to stone";
  const v = piloted(w);
  if (v) return vehicleDef(w, v.id)?.class === 'exo' ? 'Not while you wear the exoskeleton' : "Not while you're in a seat or vehicle";
  if (w.state.voyage) return "Not while you're in a seat or vehicle";
  return undefined;
}

function alive(w: World): boolean {
  return !combatOn(w) || !isDead(w);
}

function setFly(s: SuitState, t: number, state: SuitFly | undefined): void {
  s.fly = state;
  s.flyT = t;
  if (!state) {
    s.alt = 0;
    s.vy = 0;
  }
}

/** After thrust ends: glide if the pack still has power, else a plain fall. */
function afterThrust(s: SuitState, c: SuitDerived, t: number): void {
  if (c.pack && s.energy > 1 && s.powered) setFly(s, t, 'glide');
  else setFly(s, t, 'fall');
}

/**
 * The flight's height (Client/Suit stepFlight): thrust climbs at `climb` up to the ceiling (over a gap measured from
 * the deck line), glide falls freely until the glide speed and is pinned there, a fall is free fall at the world's
 * gravity (Planets.workspaceGravity = g x 20 studs/s^2); void flight holds its height (no gravity to fight). Landing
 * ends a glide or a fall on solid ground; over open space there is nothing to land on.
 */
function stepHeight(w: World, s: SuitState, c: SuitDerived, t: number, dt: number, planet: string, onVoid: boolean): void {
  const pack = c.pack;
  const G = gravityOf(planet) * 20;
  if (s.fly === 'thrust' && pack) {
    const ceiling = pack.ceiling ?? 60;
    const climb = pack.climb ?? 28;
    let vy = climb;
    if (s.alt > ceiling) vy = -Math.min((pack.fall ?? 10) * 2, (s.alt - ceiling) * 2);
    else if (s.alt > ceiling - 6) vy = (climb * Math.max(0, ceiling - s.alt)) / 6;
    s.vy = vy;
    s.alt += vy * dt;
  } else if (s.fly === 'glide') {
    s.vy = Math.max(Math.min(s.vy, 0) - G * dt, -(pack?.fall ?? 10));
    s.alt += s.vy * dt;
  } else if (s.fly === 'fall') {
    s.vy -= G * dt;
    s.alt += s.vy * dt;
  } else if (s.fly === 'void') {
    s.vy = 0;
  }
  if ((s.fly === 'glide' || s.fly === 'fall') && !onVoid && s.alt <= 0) setFly(s, t, undefined);
  void w;
}

// ------------------------------------------------------------------------------------------------ refresh
/** Recompute after any change (Services/Suit refresh): clamps, flight without a pack, recall / lifeline without theirs. */
function refresh(w: World, s: SuitState): void {
  s.rev += 1;
  const t = now(w);
  if (!s.chassis) {
    if (s.fly) setFly(s, t, undefined);
    delete s.recall;
    delete s.lifeChannel;
    s.bots = [];
    return;
  }
  const c = suitDerived(s);
  s.energy = Math.min(Math.max(s.energy, 0), c.cap);
  s.shield = Math.min(Math.max(s.shield, 0), c.shieldMax);
  if (!c.pack && s.fly) setFly(s, t, undefined);
  if (!c.recall) delete s.recall;
  if (!c.lifeline) delete s.lifeChannel;
  if (c.life) s.o2 = Math.min(s.o2, (c.life.o2 ?? 0) + (c.life.reserve ?? 0));
  if (!c.bots) s.bots = [];
}

// ------------------------------------------------------------------------------------------------ hooks
/** Suit.absorb (Survival.damagePlayer): the deflector soaks a hit first (never hazards or stone). Returns what reaches the body. */
export function suitAbsorb(w: World, n: number, dtype: string): number {
  const s = worn(w);
  if (!s) return n;
  const t = now(w);
  // hazards do nothing for SPAWN_GRACE s after a suited respawn (3 s after a Lifeline landing): no death loop
  if (dtype === 'hazard') return t < s.spawnGrace ? 0 : n;
  s.lastHit = t;
  if (dtype === 'stone') return n;
  if (s.shield <= 0) return n;
  const soak = Math.min(s.shield, n);
  s.shield -= soak;
  return n - soak;
}

/** Suit.resist: the powered suit's filters, a damage multiplier for this type (Heat Sink Array: heat x0.5; 1 = none). */
export function suitResist(w: World, dtype: string): number {
  const s = worn(w);
  if (!s || !s.filtersOn) return 1;
  return suitDerived(s).resist[dtype] ?? 1;
}

/** Suit.extraSlots: backpack slots the suit's cargo pods add. */
export function suitExtraSlots(w: World): number {
  const s = worn(w);
  return s ? suitDerived(s).slots : 0;
}

/**
 * Suit.protects (Survival.stepHazards): a fitted filter (or the EVA kit's Void Life Support / Void Shell) counts as the
 * carried suit while powered, and GRACE s after power fails; the Void Shell and the Debris Screen block some hazards by
 * id (micrometeoroids); the Void Life Support also needs air. `item`: the hazard's protect item.
 * The source's below-deck zone is a height (more than 20 studs under the deck line): aloft on the thrusters you are
 * above it, so a flying suit keeps the Venus furnace off here (the tile map has no height).
 */
export function suitProtects(w: World, item: string | undefined, h: PlanetHazard): boolean {
  const s = worn(w);
  if (!s) return false;
  if (h.zone === 'below_deck' && s.fly && s.alt >= -20) return true;
  const c = suitDerived(s);
  const on = s.filtersOn || (s.filterOffAt !== undefined && now(w) - s.filterOffAt < GRACE);
  if (c.blocks.has(h.id)) return on;
  if (!item) return false;
  if (c.filters.has(item)) return on;
  const cov = c.cover.get(item);
  if (!cov) return false;
  if (cov.kind === 'life') return on && s.o2 > 0;
  return on;
}

/** Can the player cross this open-space cell on the suit (thrusting, gliding or in void flight)? Cheap: walking asks often. */
export function suitCanCross(w: World, cx: number, cz: number): boolean {
  void cx;
  void cz;
  const f = w.state.space?.suit?.fly;
  return (f === 'thrust' || f === 'glide' || f === 'void') && !!w.state.space?.suit?.chassis;
}

/**
 * How the suit moves the player (the game sets the walk speed from it): `fly` = flight speed in studs/s (thrust: the
 * pack's fly speed, glide 80% of it, void flight the drive's open-space speed), `servo` = Stride Servos' walk bonus
 * (studs/s) while powered. undefined = no suit effect.
 */
export function suitSpeed(w: World): { fly?: number; servo: number } | undefined {
  const s = worn(w);
  if (!s) return undefined;
  const c = suitDerived(s);
  const pack = c.pack;
  if (pack && s.fly === 'thrust') return { fly: pack.fly ?? 50, servo: 0 };
  if (pack && s.fly === 'glide') return { fly: (pack.fly ?? 50) * 0.8, servo: 0 };
  if (pack && s.fly === 'void') return { fly: pack.void?.speed ?? pack.fly ?? 50, servo: 0 };
  const servo = c.servo > 0 && s.powered && !busyReason(w) ? c.servo : 0;
  return servo > 0 ? { servo } : undefined;
}

/** A thruster pack is fitted and switched on (the game only sends thrust while there is one). */
export function suitHasPack(w: World): boolean {
  const s = worn(w);
  return !!s && !!suitDerived(s).pack;
}

/** The current flight state (undefined: on foot or no suit). */
export function suitFly(w: World): SuitFly | undefined {
  return worn(w)?.fly;
}

/** A fitted, switched-on module of this kind is worn (dash, collar, sounder, recall, lifeline, thrust ...): the game's keys ask. */
export function suitHas(w: World, kind: string): boolean {
  const s = worn(w);
  return !!s && s.grid.some((e) => MODS.get(e.m)?.kind === kind && !s.off[e.m]);
}

// ------------------------------------------------------------------------------------------------ places
interface Spot {
  x: number;
  z: number;
}

function centre(w: World, b: BuildingState): [number, number] {
  return centerOf(def(w, b), b.cx, b.cz, b.rot);
}

function footprintOf(w: World, b: BuildingState): [number, number] {
  const d = def(w, b);
  return b.rot % 2 === 0 ? [d.size[0], d.size[1]] : [d.size[1], d.size[0]];
}

/** Travel's arrival spot by a building: in front of it (the source: size[2] x 2 + 6 studs south of its centre). */
function frontOf(w: World, b: BuildingState): Spot {
  const [x, z] = centre(w, b);
  const [, d] = footprintOf(w, b);
  return { x, z: z + d / 2 + 1.5 };
}

/** Push a landing spot out of every building's footprint on this area (never inside anyone's building). */
function clearOfBuildings(w: World, area: string, pos: Spot): Spot {
  let p = { ...pos };
  for (let i = 0; i < 4; i++) {
    let moved = false;
    for (const b of w.state.buildings) {
      if (b.world !== area) continue;
      const [cx, cz] = centre(w, b);
      const d = def(w, b);
      const half = Math.max(d.size[0], d.size[1]) / 2 + 0.5; // 4-stud cells; either rotation
      if (Math.abs(p.x - cx) <= half && Math.abs(p.z - cz) <= half) {
        p = { x: p.x, z: cz + half + 1 };
        moved = true;
      }
    }
    if (!moved) break;
  }
  const M = w.state.map;
  return { x: Math.min(Math.max(p.x, 0.5), M.width - 0.5), z: Math.min(Math.max(p.z, 0.5), M.height - 0.5) };
}

/** The Recall Beacon's landing: in front of this world's Launch Pad, else the world's landing site. */
function recallPoint(w: World, area: string): Spot {
  const pad = w.state.buildings.find((b) => b.world === area && b.id === 'launch_pad');
  if (pad) return frontOf(w, pad);
  const [x, z] = arrivalCell(w, area);
  return { x, z };
}

/** The deck nearest to the player, 1 cell in from its edge (Regions' Deck_ parts: the edge you fell from). */
function deckPoint(w: World, area: string): Spot | undefined {
  const M = w.state.map;
  const p = w.state.player;
  const solid = (x: number, z: number) => {
    if (x < 0 || z < 0 || x >= M.width || z >= M.height) return false;
    const t = tagsAt(w, x, z, area);
    return t[0] !== 'water' && !gridOf(w, area).has(z * M.width + x);
  };
  const px = Math.floor(p.x);
  const pz = Math.floor(p.z);
  for (let r = 0; r < 48; r++) {
    let best: Spot | undefined;
    let bd = Infinity;
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const x = px + dx;
        const z = pz + dz;
        if (!solid(x, z) || !solid(x + 1, z) || !solid(x - 1, z) || !solid(x, z + 1) || !solid(x, z - 1)) continue;
        const d = Math.hypot(x + 0.5 - p.x, z + 0.5 - p.z);
        if (d < bd) {
          bd = d;
          best = { x: x + 0.5, z: z + 0.5 };
        }
      }
    }
    if (best) return best;
  }
  return undefined;
}

/**
 * Where a Lifeline burn lands: beside a habitat > beside a Launch Pad > the nearest deck > the world's landing site.
 * Out of air it skips the decks (no air there).
 */
function lifelinePoint(w: World, area: string, why: string): { at: Spot; label: string } {
  const p = w.state.player;
  let shelter: Spot | undefined;
  let pad: Spot | undefined;
  let sd = Infinity;
  let pd = Infinity;
  for (const b of w.state.buildings) {
    if (b.world !== area) continue;
    const d = def(w, b);
    if (!d.shelter && b.id !== 'launch_pad') continue;
    const [cx, cz] = centre(w, b);
    const dist = Math.hypot(cx - p.x, cz - p.z);
    if (d.shelter && dist < sd) {
      shelter = frontOf(w, b);
      sd = dist;
    } else if (!d.shelter && dist < pd) {
      pad = frontOf(w, b);
      pd = dist;
    }
  }
  let at = shelter;
  let label = 'a habitat';
  if (!at) {
    at = pad;
    label = 'the Launch Pad';
  }
  if (!at && why !== 'air') {
    const dp = deckPoint(w, area);
    // already on it (within 12 studs): the landing site
    if (dp && Math.hypot(dp.x - p.x, dp.z - p.z) * studsPerCell(w, area) > 12) {
      at = dp;
      label = 'the nearest deck';
    }
  }
  if (!at) {
    const [x, z] = arrivalCell(w, area);
    at = { x, z };
    label = 'the landing site';
  }
  return { at: clearOfBuildings(w, area, at), label };
}

function teleport(w: World, s: SuitState, at: Spot): void {
  w.state.player.x = at.x;
  w.state.player.z = at.z;
  s.px = at.x;
  s.pz = at.z;
}

/** Once a second: at an air refill point (a habitat, a Launch Pad, the yard's hub deck), and in shade (a habitat, Mercury's night side)? */
function refillCheck(w: World, area: string, planet: string, s: SuitState): { refill: boolean; shade: boolean } {
  const p = w.state.player;
  let refill = false;
  let shade = false;
  if (sheltered(w, area, p.x, p.z)) {
    refill = true;
    shade = true;
  }
  if (!refill) {
    const C = cellStuds(w);
    for (const b of w.state.buildings) {
      if (b.world !== area || b.id !== 'launch_pad') continue;
      const [cx, cz] = centre(w, b);
      if (Math.hypot(p.x - cx, p.z - cz) * C <= 40) refill = true;
    }
  }
  const g = suitGeo(planet);
  if (g.yard && area !== homeWorld(w)) {
    // the hub deck's air lines: 110 studs round the yard's centre, within 25 studs of the deck line
    const [hx, hz] = localToCell(w, area, 0, 0);
    const k = studsPerCell(w, area);
    if (Math.abs(p.x - (hx + 0.5)) * k <= 110 && Math.abs(p.z - (hz + 0.5)) * k <= 110 && Math.abs(s.alt) <= 25) refill = true;
  }
  const term = worldExtras(planet)?.terminator;
  if (term && area !== homeWorld(w)) {
    // Regions.side: the night side lies past the terminator band
    const k = studsPerCell(w, area);
    const half = (w.state.map.width * k) / 2;
    const v = (term.axis === 'x' ? p.x * k - half : p.z * k - half) - term.at;
    if (v < -term.band) shade = true;
  }
  return { refill, shade };
}

/**
 * Survival asked the suit for a seal this second: an active hazard here wants a carried suit the Void Life Support
 * covers, and nothing else keeps it off (the carried suit, its tech, a filter for it, a block by id). This replaces the
 * source's "asked in the last 2.5 s" mark (Suit.protects is a pure question here, so views can call it).
 */
function lifeAsked(w: World, s: SuitState, c: SuitDerived, area: string, planet: string): boolean {
  if (!c.life || !combatOn(w) || w.state.sea || w.state.voyage || isDead(w) || piloted(w)) return false;
  const p = w.state.player;
  for (const h of hazardsOf(planet)) {
    if ((h.dps ?? 0) <= 0) continue;
    const pr = Array.isArray(h.protect) ? {} : h.protect;
    if (!pr.item || c.blocks.has(h.id) || c.filters.has(pr.item)) continue;
    if (c.cover.get(pr.item)?.kind !== 'life') continue;
    if (bagCount(w, pr.item) > 0 || (pr.tech && w.state.research.done[pr.tech])) continue;
    if (hazardActive(w, h, area, p.x, p.z)) return true;
  }
  void s;
  return false;
}

// ------------------------------------------------------------------------------------------------ weapons
type Target = CreatureState;

function hit(w: World, h: Target, n: number, dtype: string, from: [number, number]): void {
  if (h.hp <= 0) return;
  damageCreature(w, h, n, 'player', dtype, from);
}

/** Suit.targets: hostile creatures and bosses within `range` studs of the player (Survival.hostilesNear). */
export function suitTargets(w: World, range: number): Target[] {
  if (!combatOn(w) || !w.state.combat) return [];
  const p = w.state.player;
  return hostilesNear(w, p.x, p.z, range, p.world);
}

function weapons(w: World, s: SuitState, c: SuitDerived, t: number): void {
  let reach = 0;
  for (const m of c.bays) reach = Math.max(reach, m.range ?? 0);
  for (const m of c.lenses) reach = Math.max(reach, m.range ?? 0);
  for (const m of [c.coilgun, c.lance, c.rack, c.screen]) if (m) reach = Math.max(reach, m.range ?? 0);
  if (reach <= 0) {
    s.engaged = false;
    return;
  }
  const hs = suitTargets(w, reach + 10);
  s.engaged = hs.length > 0;
  if (hs.length === 0) return;
  const p = w.state.player;
  const C = cellStuds(w);
  const from: [number, number] = [p.x, p.z];
  const dist = (h: Target) => Math.hypot(h.x - p.x, h.z - p.z) * C;
  const inReach = (h: Target, r: number) => h.hp > 0 && (dist(h) <= r || (!!h.boss && dist(h) <= r + 10));
  const nearest = (r: number) => hs.find((h) => inReach(h, r)); // hostilesNear is nearest first
  const weight = (h: Target) => h.hp + (h.boss ? 1e6 : 0);
  const toughest = (r: number) => {
    let best: Target | undefined;
    let bh = -1;
    for (const h of hs) {
      if (inReach(h, r) && weight(h) > bh) {
        best = h;
        bh = weight(h);
      }
    }
    return best;
  };
  const shot = (h: Target, style: 'gun' | 'beam' | 'slug' | 'bolt', hh = 0.6) =>
    emit(w, { type: 'shot', from: [p.x, p.z], to: [h.x, h.z], style, h: hh });
  // escort drones: each picks the nearest hostile, one shot every `every` s (x 0.9..1.1)
  let di = 0;
  for (const m of c.bays) {
    for (let i = 0; i < (m.drones ?? 0); i++) {
      di += 1;
      const key = `d${di}`;
      if (t < (s.next[key] ?? 0)) continue;
      const h = nearest(m.range ?? 0);
      if (h && s.energy >= (m.shotKJ ?? 0)) {
        s.energy -= m.shotKJ ?? 0;
        s.next[key] = t + (m.every ?? 1) * (0.9 + 0.2 * rand(s));
        hit(w, h, m.dmg ?? 0, m.dtype ?? 'kinetic', from);
        shot(h, 'bolt', 1.1);
      }
    }
  }
  // point-defence lenses: the nearest hostile
  c.lenses.forEach((m, li) => {
    const key = `l${li + 1}`;
    if (t < (s.next[key] ?? 0)) return;
    const h = nearest(m.range ?? 0);
    if (h && s.energy >= (m.kj ?? 0)) {
      s.energy -= m.kj ?? 0;
      s.next[key] = t + (m.every ?? 1);
      hit(w, h, m.dmg ?? 0, m.dtype ?? 'heat', from);
      shot(h, 'beam');
    }
  });
  // Shoulder Coilgun: the toughest hostile, one slug from the backpack a shot, splash round the target
  const g = c.coilgun;
  if (g && t >= (s.next['coil'] ?? 0)) {
    const h = toughest(g.range ?? 0);
    if (h && s.energy >= (g.kj ?? 0)) {
      const ammo = g.ammo ?? 'coil_slug';
      if (bagTake(w, ammo, 1)) {
        s.energy -= g.kj ?? 0;
        s.next['coil'] = t + (g.every ?? 1);
        const at: [number, number] = [h.x, h.z];
        hit(w, h, g.dmg ?? 0, g.dtype ?? 'kinetic', from);
        for (const o of hs) {
          if (o !== h && o.hp > 0 && Math.hypot(o.x - at[0], o.z - at[1]) * C <= (g.radius ?? 0)) hit(w, o, (g.dmg ?? 0) * (g.splash ?? 0), g.dtype ?? 'kinetic', at);
        }
        shot(h, 'slug', 0.9);
      } else if (t >= s.ammoNote) {
        s.ammoNote = t + 30;
        s.next['coil'] = t + 5;
        notify(w, `Shoulder Coilgun: no ${itemName(w, ammo)} in your backpack`, 'info');
      }
    }
  }
  // Lance Projector: the toughest target in range
  const ln = c.lance;
  if (ln && t >= (s.next['lance'] ?? 0)) {
    const h = toughest(ln.range ?? 0);
    if (h && s.energy >= (ln.kj ?? 0)) {
      s.energy -= ln.kj ?? 0;
      s.next['lance'] = t + (ln.every ?? 1);
      hit(w, h, (ln.dmg ?? 0) * (h.boss ? ln.bossMult ?? 1 : 1), ln.dtype ?? 'heat', from);
      shot(h, 'beam', 0.5);
    }
  }
  // Swarm Rack: one missile per target, toughest first, spare missiles go round again; each splashes its neighbours
  const rk = c.rack;
  if (rk && t >= (s.next['rack'] ?? 0)) {
    const inR = hs.filter((h) => inReach(h, rk.range ?? 0));
    if (inR.length > 0 && s.energy >= (rk.kj ?? 0)) {
      s.energy -= rk.kj ?? 0;
      s.next['rack'] = t + (rk.every ?? 1);
      inR.sort((a, b) => weight(b) - weight(a));
      const missiles = rk.missiles ?? 1;
      const n = Math.min(inR.length, missiles);
      for (let i = 0; i < missiles; i++) {
        const h = inR[i % n]!;
        const at: [number, number] = [h.x, h.z];
        hit(w, h, rk.dmg ?? 0, rk.dtype ?? 'kinetic', from);
        for (const o of hs) {
          if (o !== h && o.hp > 0 && Math.hypot(o.x - at[0], o.z - at[1]) * C <= (rk.radius ?? 0)) hit(w, o, (rk.dmg ?? 0) * (rk.splash ?? 0), rk.dtype ?? 'kinetic', at);
        }
        if (i < n) shot(h, 'slug', 1.2);
      }
    }
  }
  // Debris Screen: the nearest small target (it leaves bosses alone); its power is its draw
  const sc = c.screen;
  if (sc && t >= (s.next['screen'] ?? 0)) {
    const best = hs.find((h) => !(h.boss && sc.bosses === false) && inReach(h, sc.range ?? 0));
    if (best) {
      s.next['screen'] = t + (sc.every ?? 0.5);
      hit(w, best, sc.dmg ?? 0, sc.dtype ?? 'energy', from);
      shot(best, 'beam', 1);
    }
  }
}

// ------------------------------------------------------------------------------------------------ personal bots
function nodeHere(w: World, id: number): NodeState | undefined {
  return w.state.nodes.find((n) => n.id === id);
}

/** World.harvestNode: the whole node at once; it grows back like a gathered-out node. */
function harvest(w: World, n: NodeState): [string | undefined, number] {
  if (n.left <= 0 || n.kind === 'water') return [undefined, 0];
  const left = n.left;
  n.left = 0;
  const respawn = w.db.difficulty[w.state.difficulty]?.respawn ?? w.db.data.config.NODE_RESPAWN;
  n.regrowAt = w.state.tick + Math.round(respawn * w.db.hz);
  if (!w.state.disc[n.item]) discover(w, n.item);
  return [n.item, left];
}

/** The nearest job for the Bot Cradle: a ghost the player can pay for, a marked building, else a marked tree / rock. */
function findJob(w: World, s: SuitState, range: number, t: number): { key: string; kind: 'ghost' | 'decon' | 'node'; ref: string; x: number; z: number; item: string } | undefined {
  const L = w.state.logistics;
  if (!L) return undefined;
  const p = w.state.player;
  const area = p.world;
  const C = cellStuds(w);
  const claimed = new Set(s.bots.map((b) => b.key));
  const free = (key: string) => !claimed.has(key) && !L.busy[key] && (s.failUntil[key] ?? 0) < t;
  let best: ReturnType<typeof findJob>;
  let bd = Infinity;
  for (const gid of Object.keys(L.ghosts).sort()) {
    const g = L.ghosts[gid]!;
    const key = `g${gid}`;
    const d = w.db.buildings.get(g.id);
    if (g.world !== area || !d || !free(key)) continue;
    const [x, z] = centerOf(d, g.cx, g.cz, g.rot);
    const dist = Math.hypot(x - p.x, z - p.z) * C;
    if (dist <= range && dist < bd && available(w, g.id) >= 1) {
      best = { key, kind: 'ghost', ref: gid, x, z, item: g.id };
      bd = dist;
    }
  }
  for (const uid of Object.keys(L.decon).sort()) {
    const key = `b${uid}`;
    const b = getBuilding(w, uid);
    if (!b || b.world !== area || !free(key)) continue;
    const [x, z] = centre(w, b);
    const dist = Math.hypot(x - p.x, z - p.z) * C;
    if (dist <= range && dist < bd) {
      best = { key, kind: 'decon', ref: uid, x, z, item: b.id };
      bd = dist;
    }
  }
  if (!best) {
    for (const id of Object.keys(L.deconNodes).sort((a, b) => Number(a) - Number(b))) {
      if (L.deconNodes[id] !== area) continue;
      const key = `n${id}`;
      const n = nodeHere(w, Number(id));
      if (!n || n.kind === WRECK_KIND || n.kind === 'water' || n.left <= 0 || !free(key)) continue;
      const dist = Math.hypot(n.cx + 0.5 - p.x, n.cz + 0.5 - p.z) * C;
      if (dist <= range && dist < bd) {
        best = { key, kind: 'node', ref: id, x: n.cx + 0.5, z: n.cz + 0.5, item: n.item };
        bd = dist;
      }
    }
  }
  return best;
}

function doJob(w: World, s: SuitState, job: SuitState['bots'][number], t: number): void {
  const L = lstate(w);
  if (job.kind === 'ghost') {
    if (L.ghosts[job.ref] && !ghostBuild(w, job.ref).ok) s.failUntil[job.key] = t + 10;
  } else if (job.kind === 'decon') {
    const cur = getBuilding(w, job.ref);
    if (cur && L.decon[job.ref]) {
      const id = cur.id;
      delete L.decon[job.ref];
      if (remove(w, job.ref).ok) {
        // refunded into the backpack (the store when it is full)
        emit(w, { type: 'deconstruct', id });
        storyEvent(w, 'deconstruct', id, 1);
        markRescan(w);
      } else if (getBuilding(w, job.ref)) {
        L.decon[job.ref] = true; // could not remove: leave it marked for the roboports
      }
    }
  } else {
    const n = nodeHere(w, Number(job.ref));
    if (n && L.deconNodes[job.ref] !== undefined && n.left > 0) {
      delete L.deconNodes[job.ref];
      const [item, k] = harvest(w, n);
      if (item && k > 0) {
        bagAdd(w, item, k, true);
        stat(w, 'prod', item, k);
        emit(w, { type: 'deconstruct', id: item });
        storyEvent(w, 'deconstruct', item, 1);
      }
    }
  }
}

function botsStep(w: World, s: SuitState, c: SuitDerived, t: number): void {
  // jobs land, bots come home
  for (const b of s.bots) {
    if (!b.done && t >= b.at) {
      b.done = true;
      doJob(w, s, b, t);
    }
  }
  s.bots = s.bots.filter((b) => t < b.back);
  const m = c.bots;
  if (!m || s.bots.length >= (m.bots ?? 0) || t < s.botScan || s.energy < (m.kj ?? 0)) return;
  s.botScan = t + 0.5;
  const job = findJob(w, s, m.range ?? 0, t);
  if (!job) {
    s.botScan = t + 1.5;
    return;
  }
  const p = w.state.player;
  s.energy -= m.kj ?? 0;
  const secs = Math.min(3, Math.max(0.4, (Math.hypot(job.x - p.x, job.z - p.z) * cellStuds(w)) / (m.speed ?? 24)));
  s.bots.push({ key: job.key, kind: job.kind, ref: job.ref, at: t + secs + 0.3, back: t + secs * 2 + 0.6 });
  emit(w, { type: 'drone', world: p.world, from: [p.x, p.z], to: [job.x, job.z], item: job.item });
}

// ------------------------------------------------------------------------------------------------ recall, lifeline
function recallStep(w: World, s: SuitState, c: SuitDerived, t: number): void {
  const r = s.recall;
  if (!r) return;
  const m = c.recall;
  const p = w.state.player;
  const movedStuds = Math.hypot(p.x - r.x, p.z - r.z) * cellStuds(w);
  if (!m || busyReason(w) || s.lastHit > r.t0 || movedStuds > 8 || !s.powered) {
    delete s.recall;
    notify(w, 'Recall interrupted', 'info');
    return;
  }
  if (t < r.t0 + (m.channel ?? 3)) return;
  delete s.recall;
  if (s.energy < (m.kj ?? 0)) {
    notify(w, 'Recall Beacon: not enough suit energy', 'bad');
    return;
  }
  const dest = recallPoint(w, p.world);
  if (s.fly) setFly(s, t, undefined);
  teleport(w, s, dest);
  s.energy -= m.kj ?? 0;
  s.cd['recall'] = t + (m.cd ?? 90);
  emit(w, { type: 'blast', x: dest.x, z: dest.z, r: 10 / cellStuds(w), style: 'pulse' });
  notify(w, 'Recall Beacon: home', 'good');
}

/** Fire the Lifeline Burner: its own charge (works on a flat suit), then `recharge` s to charge again. */
function burn(w: World, s: SuitState, c: SuitDerived, t: number, why: string): void {
  const m = c.lifeline!;
  delete s.lifeChannel;
  s.lifeAt = t + (m.recharge ?? 120);
  const p = w.state.player;
  const from = { x: p.x, z: p.z };
  const { at, label } = lifelinePoint(w, p.world, why);
  if (s.fly) setFly(s, t, undefined);
  s.spawnGrace = Math.max(s.spawnGrace, t + 3); // the landing is never instant hazard damage
  emit(w, { type: 'blast', x: from.x, z: from.z, r: 8 / cellStuds(w), style: 'pulse' });
  teleport(w, s, at);
  emit(w, { type: 'blast', x: at.x, z: at.z, r: 10 / cellStuds(w), style: 'pulse' });
  notify(w, `Lifeline Burner (${LIFE_WHY[why] ?? why}): back to ${label}`, 'good');
}

function onRespawn(w: World, s: SuitState, c: SuitDerived, t: number): void {
  // Services/Suit onCharacter: flight, recall and burns end; SPAWN_GRACE s without hazard damage; energy topped up to
  // 25% and the air tank refilled, at most once every TOPUP_EVERY s (a hazardous spawn can't be farmed for charge)
  setFly(s, t, undefined);
  delete s.recall;
  delete s.lifeChannel;
  s.spawnGrace = t + SPAWN_GRACE;
  if (t - s.lastTopUp >= TOPUP_EVERY) {
    s.lastTopUp = t;
    s.energy = Math.max(s.energy, c.cap * 0.25);
    if (c.life) s.o2 = (c.life.o2 ?? 0) + (c.life.reserve ?? 0);
  }
}

// ------------------------------------------------------------------------------------------------ the step
/** The suit's loop (Services/Suit stepPlayer): power in and out, filters, flight, air, the Lifeline, deflector, medic, weapons, bots, recall. */
export function stepSuit(w: World): void {
  const s = worn(w);
  if (!s) return;
  const c = suitDerived(s);
  const t = now(w);
  const dt = w.db.dt;
  const p = w.state.player;
  const area = p.world;
  const planet = planetOf(w, area);
  const g = suitGeo(planet);
  // a respawn after blacking out
  const dead = combatOn(w) && isDead(w);
  if (s.wasDead && !dead) onRespawn(w, s, c, t);
  if (dead) s.wasDead = true;
  else delete s.wasDead;
  // travelled: a trip lands you (flight and the recall end), the refill check runs again
  if (s.world !== area) {
    s.world = area;
    s.refillAt = 0;
    if (s.fly) setFly(s, t, undefined);
    delete s.recall;
    s.px = p.x;
    s.pz = p.z;
  }
  const moved = s.px === undefined || s.pz === undefined ? 0 : Math.hypot(p.x - s.px, p.z - s.pz) * cellStuds(w);
  s.speed = moved / dt;
  if (moved > 0.05 && s.px !== undefined && s.pz !== undefined) {
    const k = cellStuds(w) / moved;
    s.face = [(p.x - s.px) * k, (p.z - s.pz) * k];
  }
  s.px = p.x;
  s.pz = p.z;
  const isAlive = alive(w);
  const suspended = !isAlive || busyReason(w) !== undefined;
  if (t >= s.refillAt) {
    s.refillAt = t + 1;
    const r = refillCheck(w, area, planet, s);
    s.refill = r.refill;
    s.shade = r.shade;
  }
  const onVoid = overVoid(w);
  if (s.fly === 'void' && !g.void) setFly(s, t, undefined); // travelled off an open-space world
  if (s.fly === 'void' && !s.held && !onVoid) setFly(s, t, undefined); // let go over a deck: landed
  // power in (Heliostat Wing: no cap closer in, + tracking while you keep still, nothing in shade)
  let gen = c.solar * sunFactor(planet) + c.reactor;
  if (c.wing > 0 && !s.shade) {
    let wg = c.wing * wingFactor(planet);
    if (s.speed < 2) wg *= 1 + c.tracking;
    gen += wg;
  }
  // power out: hazard filters first (only where this world needs them), then the rest
  const need = hazardItems(planet);
  let fd = 0;
  for (const [item, m] of c.filters) if (need.has(item)) fd += m.kw ?? 0;
  if (c.life && (need.has('pressure_suit') || s.fly === 'void')) fd += c.life.kw ?? 0;
  if (c.shell) {
    let want = Object.keys(c.shell.covers ?? {}).some((item) => need.has(item));
    const ids = hazardIdSet(planet);
    if (Object.keys(c.shell.blocks ?? {}).some((id) => ids.has(id))) want = true;
    if (want) fd += c.shell.kw ?? 0;
  }
  let od = 0;
  const gf = gfac(planet);
  const pack = c.pack;
  if (pack && s.fly === 'thrust') od += (pack.thrustKW ?? 0) * gf;
  else if (pack && s.fly === 'glide') od += (pack.glideKW ?? 0) * gf;
  else if (pack && pack.void && s.fly === 'void') od += s.speed > 6 ? pack.void.kw : pack.void.holdKW; // no gravity to fight
  if (c.clamps && g.lowG && !suspended) od += c.clamps.kw ?? 0;
  if (c.screen && !suspended) od += c.screen.kw ?? 0;
  if (c.servo > 0 && isAlive && !suspended && !s.fly && s.speed > 2) od += c.servoKW;
  if (c.lamp) od += c.lamp.kw ?? 0;
  if (!suspended) for (const m of c.bays) od += (m.drones ?? 0) * (s.engaged ? m.kw ?? 0 : m.idleKW ?? 0);
  const net = gen - fd - od;
  s.energy = Math.min(Math.max(s.energy + net * dt, 0), c.cap);
  const powered = s.energy > 0.5 || net >= 0;
  s.powered = powered;
  s.gen = gen;
  s.draw = fd + od;
  const filtersOn = powered || gen >= fd;
  if (filtersOn !== s.filtersOn) {
    s.filtersOn = filtersOn;
    if (!filtersOn) {
      s.filterOffAt = t;
      for (const item of c.filters.keys()) {
        if (need.has(item)) {
          notify(w, `Suit power is out: hazard filters fail in ${GRACE} s`, 'bad');
          break;
        }
      }
    } else {
      delete s.filterOffAt;
    }
  }
  // low-power warnings (20% and 5%) while draining
  const frac = c.cap > 0 ? s.energy / c.cap : 1;
  if (net < 0 && c.cap > 0) {
    if (frac <= 0.05 && !s.warned['5']) {
      s.warned['5'] = true;
      s.warned['20'] = true;
      notify(w, 'Suit energy 5%: find power or shed load', 'bad');
    } else if (frac <= 0.2 && !s.warned['20']) {
      s.warned['20'] = true;
      notify(w, 'Suit energy 20%', 'info');
    }
  }
  if (frac >= 0.3) s.warned = {};
  // flight stops without power (or while busy: a machine, stone, blacked out)
  if (s.fly === 'thrust' && (!powered || suspended)) {
    if (suspended) setFly(s, t, undefined);
    else afterThrust(s, c, t);
  } else if (s.fly === 'glide' && (!powered || suspended)) {
    setFly(s, t, suspended ? undefined : 'fall');
  } else if (s.fly === 'void' && (!powered || suspended)) {
    setFly(s, t, suspended ? undefined : 'fall');
    if (!suspended) notify(w, 'Vector Drive: no power, the dampers are off', 'bad');
  }
  // standing on nothing (a platform taken away, a trip or a burn onto open space): you fall
  if (g.platforms && onVoid && !s.fly && isAlive && !suspended) setFly(s, t, 'fall');
  stepHeight(w, s, c, t, dt, planet, onVoid);
  // Void Life Support: air drains while it is your only seal (Survival asks it for a pressure suit, or you are in open
  // flight with no other seal); refills fast at a refill point, slowly wherever there is air
  if (c.life) {
    const omax = (c.life.o2 ?? 0) + (c.life.reserve ?? 0);
    const reserve = c.life.reserve ?? 0;
    const otherSeal = bagCount(w, 'pressure_suit') > 0 || (c.filters.has('pressure_suit') && s.filtersOn);
    const relied = lifeAsked(w, s, c, area, planet) || (s.fly === 'void' && !otherSeal);
    s.relied = relied;
    if (s.refill) s.o2 = Math.min(omax, s.o2 + O2_REFILL * dt);
    else if (relied && isAlive && !suspended && s.filtersOn) s.o2 = Math.max(0, s.o2 - dt);
    else if (!need.has('pressure_suit') && s.fly !== 'void') s.o2 = Math.min(omax, s.o2 + O2_AIR * dt);
    if (relied && !s.refill) {
      const ow = s.o2Warned;
      if (s.o2 <= 10 && !ow['10']) {
        ow['10'] = ow['res'] = ow['50'] = true;
        notify(w, 'Suit air: 10 s left. Get to a habitat or a Launch Pad', 'bad');
      } else if (s.o2 <= reserve && !ow['res']) {
        ow['res'] = ow['50'] = true;
        notify(w, `Suit air on reserve: ${Math.floor(s.o2)} s`, 'bad');
      } else if (s.o2 <= reserve + (c.life.o2 ?? 0) * 0.5 && !ow['50']) {
        ow['50'] = true;
        notify(w, 'Suit air 50%', 'info');
      }
    }
    if (s.o2 > reserve + (c.life.o2 ?? 0) * 0.6) s.o2Warned = {};
  }
  // Lifeline Burner: a manual burn once its channel ends, or an automatic one when you are lost
  const ll = c.lifeline;
  if (ll && s.lifeChannel !== undefined && (s.lastHit > s.lifeChannel || suspended)) {
    delete s.lifeChannel;
    notify(w, 'Lifeline burn interrupted', 'info');
  }
  // lost in open space: fallen past the deck line
  const fallen = g.platforms && onVoid && s.fly !== undefined && s.alt < -g.fallLine;
  if (ll && isAlive && !suspended) {
    let why: string | undefined = s.lifeChannel !== undefined && t >= s.lifeChannel + (ll.channel ?? 1.5) ? 'manual' : undefined;
    if (!why && s.lifeAt <= t) {
      if (fallen) why = 'fall';
      else if (c.life && s.relied && s.o2 <= 0) why = 'air';
      else if (g.void && s.fly === 'fall' && s.energy <= 0.5) why = 'power';
    }
    if (why) burn(w, s, c, t, why);
  }
  // no burner (or it is recharging): the fall goes on to the world's floor (Roblox's FallenPartsDestroyHeight, 500 studs
  // down; Venus' furnace usually gets you first): you black out; with survival off you are put back at the landing site
  if (s.fly === 'fall' && onVoid && s.alt < -500) {
    setFly(s, t, undefined);
    if (combatOn(w)) {
      if (!isDead(w)) damagePlayer(w, (cs(w).hp + s.shield + 1) * 4, 'fall');
    } else {
      const [x, z] = arrivalCell(w, area);
      teleport(w, s, { x, z });
    }
  }
  // deflector recharge
  if (c.shieldMax > 0 && s.shield < c.shieldMax && powered && t - s.lastHit >= c.shieldDelay) {
    const add = Math.min(c.shieldRegen * dt, c.shieldMax - s.shield, s.energy / c.shieldCost);
    if (add > 0) {
      s.energy -= add * c.shieldCost;
      s.shield += add;
    }
  }
  // medic loop
  const med = c.medic;
  if (med && combatOn(w) && isAlive && powered && t - s.lastHit >= (med.delay ?? 4)) {
    const hp = cs(w).hp;
    const max = maxHp(w);
    if (hp < max) {
      const heal = Math.min((med.hps ?? 0) * dt, max - hp, s.energy / (med.kjPerHp ?? 5));
      if (heal > 0) {
        s.energy -= heal * (med.kjPerHp ?? 5);
        healPlayer(w, heal);
      }
    }
  }
  if (isAlive && !suspended && powered) {
    weapons(w, s, c, t);
    if (c.bots || s.bots.length > 0) botsStep(w, s, c, t);
  } else {
    s.engaged = false;
  }
  recallStep(w, s, c, t);
  // sounder marks fade
  if (s.marks && t >= s.marks.until) delete s.marks;
}

// ------------------------------------------------------------------------------------------------ requests
function needSuit(w: World): Result<SuitState> {
  const s = worn(w);
  return s ? ok(s) : fail('Wear the suit first');
}

function bagRoomWithout(w: World, lose: number): boolean {
  return bagUsed(w) <= bagSlots(w) - lose;
}

/** wear(chassisId): put a frame on from the backpack (swap: the modules move across if they fit). */
export function suitWear(w: World, cid: string): Result<SuitView> {
  const ch = typeof cid === 'string' ? SUIT_CHASSIS[cid] : undefined;
  if (!ch) return fail("That isn't a suit");
  const why = busyReason(w);
  if (why) return fail(why);
  const s = suitState(w);
  if (s.chassis === cid) return fail("You're already wearing it");
  if (bagCount(w, cid) < 1) return fail(`You need a ${itemName(w, cid)} in your backpack`);
  for (const e of s.grid) {
    const m = MODS.get(e.m);
    if (!m) continue;
    const [mw, mh] = suitFootprint(m, e.r);
    if (e.x + mw > ch.w || e.y + mh > ch.h) return fail("Some modules don't fit that frame: take them out first");
    if (m.minTier && (ch.tier || 1) < m.minTier) return fail(`${m.name} needs the Mk III frame: take it out first`);
  }
  bagTake(w, cid, 1);
  const old = s.chassis;
  s.chassis = cid;
  if (old) bagAdd(w, old, 1);
  if (!old && s.energy <= 0) s.energy = ch.buffer; // a new frame comes with its buffer charged
  if (!old) {
    s.world = w.state.player.world;
    s.px = w.state.player.x;
    s.pz = w.state.player.z;
  }
  refresh(w, s);
  notify(w, `Suit on: ${ch.name}`, 'good');
  return ok(suitView(w));
}

/** unwear: the frame and every module back to the backpack (the store when it is full). */
export function suitUnwear(w: World): Result<SuitView> {
  const s = w.state.space?.suit;
  if (!s?.chassis) return fail("You aren't wearing a suit");
  const why = busyReason(w);
  if (why) return fail(why);
  const c = suitDerived(s);
  if (c.slots > 0 && !bagRoomWithout(w, c.slots)) return fail(`Your cargo pods hold ${c.slots} slots: empty your backpack a little first`);
  if (s.fly) return fail('Land first');
  const cid = s.chassis;
  const grid = s.grid;
  s.grid = [];
  delete s.chassis;
  s.shield = 0;
  refresh(w, s);
  let stored = 0;
  for (const e of grid) stored += 1 - bagAdd(w, e.m, 1, true);
  stored += 1 - bagAdd(w, cid, 1, true);
  if (stored > 0) notify(w, `Backpack full: ${stored} suit part${stored === 1 ? '' : 's'} sent to the storehouse`, 'info');
  return ok(suitView(w));
}

function cellArgs(x: unknown, y: unknown, r: unknown): [number, number, 0 | 1] | undefined {
  if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) return undefined;
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  if (xi < 0 || yi < 0 || xi > 20 || yi > 20) return undefined;
  return [xi, yi, r === 1 ? 1 : 0];
}

/** place(m, x, y, r): fit a module from the backpack at cell (x, y), turned r. */
export function suitPlace(w: World, mid: string, x: number, y: number, r: number): Result<SuitView> {
  const sr = needSuit(w);
  if (!sr.ok) return sr;
  const s = sr.value;
  const m = typeof mid === 'string' ? MODS.get(mid) : undefined;
  if (!m) return fail("That isn't a suit module");
  const cell = cellArgs(x, y, r);
  if (!cell) return fail('Bad cell');
  const why = busyReason(w);
  if (why) return fail(why);
  if (bagCount(w, mid) < 1) return fail('You need one in your backpack');
  if (s.grid.length >= GRID_MAX) return fail('The grid is full');
  const fit = suitFits(s.chassis!, s.grid, mid, cell[0], cell[1], cell[2]);
  if (!fit.ok) return fit;
  bagTake(w, mid, 1);
  s.grid.push({ m: mid, x: cell[0], y: cell[1], r: cell[2] });
  if (m.kind === 'life' && !s.o2Init) {
    // the first air tank comes full (like a new frame's buffer)
    s.o2Init = true;
    s.o2 = (m.o2 ?? 0) + (m.reserve ?? 0);
  }
  refresh(w, s);
  return ok(suitView(w));
}

/** move(i, x, y, r): move or turn fitted module i (0-based). */
export function suitMove(w: World, i: number, x: number, y: number, r: number): Result<SuitView> {
  const sr = needSuit(w);
  if (!sr.ok) return sr;
  const s = sr.value;
  const idx = typeof i === 'number' && Number.isFinite(i) ? Math.floor(i) : -1;
  const e = s.grid[idx];
  if (!e) return fail('Nothing there');
  const cell = cellArgs(x, y, r);
  if (!cell) return fail('Bad cell');
  const fit = suitFits(s.chassis!, s.grid, e.m, cell[0], cell[1], cell[2], idx);
  if (!fit.ok) return fit;
  e.x = cell[0];
  e.y = cell[1];
  e.r = cell[2];
  s.rev += 1;
  return ok(suitView(w));
}

/** take(i): fitted module i (0-based) back to the backpack. */
export function suitTake(w: World, i: number): Result<SuitView> {
  const sr = needSuit(w);
  if (!sr.ok) return sr;
  const s = sr.value;
  const idx = typeof i === 'number' && Number.isFinite(i) ? Math.floor(i) : -1;
  const e = s.grid[idx];
  if (!e) return fail('Nothing there');
  const why = busyReason(w);
  if (why) return fail(why);
  const m = MODS.get(e.m);
  if (m?.kind === 'cargo' && !bagRoomWithout(w, m.slots ?? 0)) return fail(`That pod holds ${m.slots ?? 0} slots: empty your backpack a little first`);
  if (m?.kind === 'thrust' && s.fly) return fail('Land first');
  s.grid.splice(idx, 1);
  refresh(w, s);
  bagAdd(w, e.m, 1);
  return ok(suitView(w));
}

/** toggle(m, on): switch every fitted module of this id on or off (cells and pods can't be switched off). */
export function suitToggle(w: World, mid: string, on: boolean): Result<SuitView> {
  const s = suitState(w);
  const m = typeof mid === 'string' ? MODS.get(mid) : undefined;
  if (!m) return fail("That isn't a suit module");
  if (m.kind === 'cargo' || m.kind === 'battery') return fail("That one can't be switched off");
  if (on === false) s.off[mid] = true;
  else delete s.off[mid];
  refresh(w, s);
  return ok(suitView(w));
}

/** thrust(on): fly on the pack (hold), let go to glide; in open space with a Vector Drive, 3-axis void flight. */
export function suitThrust(w: World, on: boolean): Result<{ fly?: number; climb?: number; ceiling?: number; fall?: number; void?: number } | null> {
  const s = worn(w);
  if (!s) return fail('Wear the suit first');
  const c = suitDerived(s);
  const t = now(w);
  if (on !== true) {
    s.held = false;
    if (s.fly === 'thrust') afterThrust(s, c, t);
    else if (s.fly === 'void' && !overVoid(w)) setFly(s, t, undefined); // void flight ends on a deck; mid-space the dampers hold you
    return ok(null);
  }
  const pack = c.pack;
  if (!pack) return fail('Fit a thruster pack');
  if (s.fly === 'thrust' || s.fly === 'void') {
    s.held = true;
    return ok(null);
  }
  if (t < s.lockUntil) return fail('Thrusters are cooling');
  const why = busyReason(w);
  if (why) return fail(why);
  if (w.state.sea) return fail('Not aboard the ship');
  const planet = planetOf(w, w.state.player.world);
  if (pack.void && suitGeo(planet).void) {
    if (s.energy < pack.void.kw * 0.25 || !s.powered) return fail('Not enough suit energy');
    s.held = true;
    setFly(s, t, 'void');
    return ok({ void: pack.void.speed });
  }
  const need = (pack.thrustKW ?? 0) * gfac(planet) * 0.25;
  if (s.energy < need || !s.powered) return fail('Not enough suit energy');
  s.held = true;
  const wasUp = s.fly === 'glide' || s.fly === 'fall';
  setFly(s, t, 'thrust');
  if (!wasUp) s.alt = 0;
  return ok({ fly: pack.fly ?? 50, climb: pack.climb ?? 28, ceiling: pack.ceiling ?? 60, fall: pack.fall ?? 10 });
}

/** Can the player stand at this cell after a dash (walkable terrain, no solid building)? */
function dashFree(w: World, s: SuitState, x: number, z: number): boolean {
  const M = w.state.map;
  const cx = Math.floor(x);
  const cz = Math.floor(z);
  if (cx < 0 || cz < 0 || cx >= M.width || cz >= M.height) return false;
  const k = cz * M.width + cx;
  const tags = w.rt.tileTags[M.tiles[k] ?? 0];
  if (tags?.[0] === 'water') {
    const floor = floorOf(w, w.state.player.world).has(k);
    const voidOk = tags.includes('void') && (s.fly === 'thrust' || s.fly === 'glide' || s.fly === 'void');
    if (!floor && !voidOk) return false;
  }
  const b = w.rt.grid.get(k);
  if (b) {
    const kind = def(w, b).kind;
    if (kind !== 'belt' && kind !== 'splitter' && kind !== 'underground') return false;
  }
  return true;
}

/** dash(dx, dz): Blink Jets, a short dash the way you move (dx, dz: a direction in cells; none: the way you last moved). */
export function suitDash(w: World, dx: number, dz: number): Result<{ dir: [number, number]; dist: number; cd: number; x: number; z: number }> {
  const s = worn(w);
  const m = s ? suitDerived(s).dash : undefined;
  if (!s || !m) return fail('Fit Blink Jets');
  const t = now(w);
  if (t < (s.cd['dash'] ?? 0)) return fail('Recharging');
  if (t < s.lockUntil) return fail('Thrusters are cooling');
  const why = busyReason(w);
  if (why) return fail(why);
  if (s.energy < (m.kj ?? 0)) return fail('Not enough suit energy');
  let ux = Number.isFinite(dx) ? dx : 0;
  let uz = Number.isFinite(dz) ? dz : 0;
  let len = Math.hypot(ux, uz);
  if (len < 0.1) {
    // no direction given: the way you last moved (facing south before that)
    [ux, uz] = s.face ?? [0, 1];
    len = Math.hypot(ux, uz) || 1;
  }
  ux /= len;
  uz /= len;
  s.energy -= m.kj ?? 0;
  s.cd['dash'] = t + (m.cd ?? 2.5);
  s.dashUntil = t + 0.6;
  // the dash itself: up to `dist` studs along the way, stopping short of anything solid (the client's impulse)
  const p = w.state.player;
  const cells = (m.dist ?? 36) / cellStuds(w);
  let x = p.x;
  let z = p.z;
  for (let d = 0.25; d <= cells + 1e-9; d += 0.25) {
    const nx = p.x + ux * d;
    const nz = p.z + uz * d;
    if (!dashFree(w, s, nx, nz)) break;
    x = nx;
    z = nz;
  }
  emit(w, { type: 'blast', x: p.x, z: p.z, r: 4 / cellStuds(w), style: 'pulse' });
  teleport(w, s, { x, z });
  return ok({ dir: [ux, uz], dist: m.dist ?? 36, cd: m.cd ?? 2.5, x, z });
}

/** pulse: the Arc Collar's EMP ring round you (stuns robots). */
export function suitPulse(w: World): Result<{ hit: number; cd: number }> {
  const s = worn(w);
  const m = s ? suitDerived(s).collar : undefined;
  if (!s || !m) return fail('Fit an Arc Collar');
  const t = now(w);
  if (t < (s.cd['pulse'] ?? 0)) return fail('Recharging');
  const why = busyReason(w);
  if (why) return fail(why);
  if (s.energy < (m.kj ?? 0)) return fail('Not enough suit energy');
  s.energy -= m.kj ?? 0;
  s.cd['pulse'] = t + (m.cd ?? 6);
  const p = w.state.player;
  const C = cellStuds(w);
  const radius = m.radius ?? 14;
  let n = 0;
  for (const h of suitTargets(w, radius + 10)) {
    const d = Math.hypot(h.x - p.x, h.z - p.z) * C;
    if (h.hp > 0 && (d <= radius || (h.boss && d <= radius + 10))) {
      hit(w, h, m.dmg ?? 0, m.dtype ?? 'emp', [p.x, p.z]);
      n++;
      if (n <= 8) emit(w, { type: 'shot', from: [p.x, p.z], to: [h.x, h.z], style: 'emp_zap', h: 0.5 });
    }
  }
  emit(w, { type: 'blast', x: p.x, z: p.z, r: radius / C, style: 'emp' });
  return ok({ hit: n, cd: m.cd ?? 6 });
}

/** The sounder's survey (Survival.revealList "survey"; the Void Scanner adds creatures and landmarks). */
function survey(w: World, radius: number, scan: string | undefined): { x: number; z: number; label: string }[] {
  const p = w.state.player;
  const area = p.world;
  const k = studsPerCell(w, area);
  const R = radius / k;
  const out: { x: number; z: number; label: string }[] = [];
  const near = (x: number, z: number) => Math.hypot(x - p.x, z - p.z) <= R;
  if (area === homeWorld(w)) {
    for (const st of standingStatues(w)) if (near(st.x, st.z)) out.push({ x: st.x, z: st.z, label: 'Statue' });
  }
  // deposits: one mark per patch (4-connected cells of one deposit item) with a cell in range
  const M = w.state.map;
  const seen = new Set<number>();
  const x0 = Math.max(0, Math.floor(p.x - R));
  const x1 = Math.min(M.width - 1, Math.ceil(p.x + R));
  const z0 = Math.max(0, Math.floor(p.z - R));
  const z1 = Math.min(M.height - 1, Math.ceil(p.z + R));
  const depositOf = (x: number, z: number) => tagsAt(w, x, z).find((t) => t.startsWith('deposit:'))?.slice(8);
  for (let z = z0; z <= z1; z++) {
    for (let x = x0; x <= x1; x++) {
      const i = z * M.width + x;
      if (seen.has(i) || !near(x + 0.5, z + 0.5)) continue;
      const item = depositOf(x, z);
      if (!item || item.includes('geyser')) continue;
      let sx = 0;
      let sz = 0;
      let n = 0;
      const stack = [i];
      seen.add(i);
      while (stack.length > 0 && n < 4000) {
        const j = stack.pop()!;
        const jx = j % M.width;
        const jz = (j - jx) / M.width;
        sx += jx + 0.5;
        sz += jz + 0.5;
        n++;
        for (const [ax, az] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const nx = jx + ax;
          const nz = jz + az;
          if (nx < 0 || nz < 0 || nx >= M.width || nz >= M.height) continue;
          const ni = nz * M.width + nx;
          if (!seen.has(ni) && depositOf(nx, nz) === item) {
            seen.add(ni);
            stack.push(ni);
          }
        }
      }
      out.push({ x: sx / n, z: sz / n, label: `${itemName(w, item)} deposit` });
    }
  }
  for (const n of w.state.nodes) {
    if (RARE.has(n.kind) && n.left > 0 && near(n.cx + 0.5, n.cz + 0.5)) out.push({ x: n.cx + 0.5, z: n.cz + 0.5, label: itemName(w, n.item) });
  }
  if (scan === 'void') {
    for (const cr of w.state.combat?.creatures ?? []) {
      if (cr.hp > 0 && cr.world === area && near(cr.x, cr.z)) out.push({ x: cr.x, z: cr.z, label: cr.boss && cr.def ? w.db.data.bosses?.list.find((b) => b.id === cr.def)?.name ?? cr.kind : cr.def ?? cr.kind });
    }
    for (const lm of areaLandmarks(w, area)) if (near(lm.cx, lm.cz)) out.push({ x: lm.cx, z: lm.cz, label: lm.name ?? lm.id });
  }
  return out;
}

/** ping: the Deposit Sounder (Void Scanner) marks deposits, rare finds and statues (and hostiles, landmarks) in range. */
export function suitPing(w: World): Result<{ found: number; cd: number; marks: { x: number; z: number; label: string }[] }> {
  const s = worn(w);
  const m = s ? suitDerived(s).sounder : undefined;
  if (!s || !m) return fail('Fit a Deposit Sounder');
  const t = now(w);
  if (t < (s.cd['ping'] ?? 0)) return fail('Recharging');
  const why = busyReason(w);
  if (why) return fail(why);
  if (s.energy < (m.kj ?? 0)) return fail('Not enough suit energy');
  s.energy -= m.kj ?? 0;
  s.cd['ping'] = t + (m.cd ?? 12);
  const list = survey(w, m.radius ?? 220, m.scan);
  s.marks = { until: t + MARK_SECS, list };
  notify(w, `${m.name}: ${list.length} marked on your map`, 'good'); // the source's client toast
  const p = w.state.player;
  emit(w, { type: 'blast', x: p.x, z: p.z, r: 24 / cellStuds(w), style: 'pulse' });
  return ok({ found: list.length, cd: m.cd ?? 12, marks: list });
}

/** recall: stand still `channel` s, then back to this world's Launch Pad (or its landing site). */
export function suitRecall(w: World): Result<{ channel: number }> {
  const s = worn(w);
  const m = s ? suitDerived(s).recall : undefined;
  if (!s || !m) return fail('Fit a Recall Beacon');
  const t = now(w);
  if (s.recall) return fail('Already recalling');
  if (t < (s.cd['recall'] ?? 0)) return fail(`Recharging: ${Math.ceil(s.cd['recall']! - t)} s`);
  const why = busyReason(w);
  if (why) return fail(why);
  if (s.fly) return fail('Land first');
  if (w.state.sea) return fail('Not aboard the ship');
  if (s.energy < (m.kj ?? 0)) return fail(`Needs ${m.kj ?? 0} kJ of suit energy`);
  const p = w.state.player;
  s.recall = { t0: t, x: p.x, z: p.z };
  return ok({ channel: m.channel ?? 3 });
}

/** lifeline (Y): a Lifeline burn after a short channel (a hit cancels it). Its own charge: works on a flat suit. */
export function suitLifeline(w: World): Result<{ channel: number; cd: number }> {
  const s = worn(w);
  const m = s ? suitDerived(s).lifeline : undefined;
  if (!s || !m) return fail('Fit a Lifeline Burner');
  if (s.lifeChannel !== undefined) return fail('Already burning');
  const t = now(w);
  const wait = Math.ceil(s.lifeAt - t);
  if (wait > 0) return fail(`Lifeline Burner recharging: ${wait} s`);
  const why = busyReason(w);
  if (why) return fail(why);
  if (w.state.sea) return fail('Not aboard the ship');
  s.lifeChannel = t;
  return ok({ channel: m.channel ?? 1.5, cd: (m.channel ?? 1.5) + 0.5 });
}

// ------------------------------------------------------------------------------------------------ view
export interface SuitAbility {
  id: 'dash' | 'pulse' | 'ping' | 'recall' | 'lifeline';
  label: string;
  /** this edition's key ('' = button only) */
  key: string;
  /** the fitted module that gives it */
  module?: string;
  /** seconds until it is ready (0 = ready) */
  left: number;
}

/** Everything the Suit window and the HUD card show (the source's viewOf + the HUD attributes). */
export interface SuitView {
  /** the panel is open to the player: the tech is researched, or a frame is owned or worn */
  unlocked: boolean;
  chassis?: string;
  name?: string;
  w: number;
  h: number;
  tier: number;
  grid: SuitEntry[];
  off: Record<string, true>;
  cap: number;
  energy: number;
  gen: number;
  draw: number;
  shield: number;
  shieldMax: number;
  o2?: number;
  o2Max: number;
  o2Reserve: number;
  slots: number;
  drones: number;
  pack?: string;
  /** Sun Film output here relative to Earth */
  sun: number;
  gfac: number;
  void: boolean;
  lowG: boolean;
  fly?: SuitFly;
  alt: number;
  powered: boolean;
  filtersOn: boolean;
  relied: boolean;
  refill: boolean;
  /** seconds left of a Recall / Lifeline channel */
  recall?: number;
  lifeline?: number;
  abilities: SuitAbility[];
  marks: { x: number; z: number; label: string }[];
  /** frames and modules in the backpack */
  bagChassis: { id: string; n: number }[];
  bagModules: { id: string; n: number }[];
}

const ABILITIES: { id: SuitAbility['id']; kind: string; label: string; key: string }[] = [
  { id: 'dash', kind: 'dash', label: 'Dash', key: 'Q' },
  { id: 'pulse', kind: 'collar', label: 'Pulse', key: 'V' },
  { id: 'ping', kind: 'sounder', label: 'Ping', key: 'N' },
  { id: 'recall', kind: 'recall', label: 'Recall', key: '' },
  { id: 'lifeline', kind: 'lifeline', label: 'Lifeline', key: 'Y' },
];

/** The suit tech is researched, or a frame is owned or worn (Client/Suit CS.unlocked). */
export function suitUnlocked(w: World): boolean {
  if (worn(w)) return true;
  if (w.state.research.done['starward_suit']) return true;
  return Object.keys(SUIT_CHASSIS).some((id) => bagCount(w, id) > 0);
}

export function suitView(w: World): SuitView {
  const s = w.state.space?.suit;
  const area = w.state.player.world;
  const planet = planetOf(w, area);
  const g = suitGeo(planet);
  const t = now(w);
  const bagChassis = Object.keys(SUIT_CHASSIS).filter((id) => bagCount(w, id) > 0).map((id) => ({ id, n: bagCount(w, id) }));
  const bagModules = SUIT_MODULES.filter((m) => bagCount(w, m.id) > 0).map((m) => ({ id: m.id, n: bagCount(w, m.id) }));
  const base: SuitView = {
    unlocked: suitUnlocked(w), w: 0, h: 0, tier: 0, grid: [], off: {}, cap: 0, energy: 0, gen: 0, draw: 0, shield: 0, shieldMax: 0, o2Max: 0,
    o2Reserve: 0, slots: 0, drones: 0, sun: sunFactor(planet), gfac: gfac(planet), void: g.void, lowG: g.lowG, alt: 0, powered: true,
    filtersOn: true, relied: false, refill: false, abilities: [], marks: [], bagChassis, bagModules,
  };
  if (!s?.chassis || !SUIT_CHASSIS[s.chassis]) return base;
  const ch = SUIT_CHASSIS[s.chassis]!;
  const c = suitDerived(s);
  const has: Record<string, SuitModuleDef | undefined> = {
    dash: c.dash, collar: c.collar, sounder: c.sounder, recall: c.recall, lifeline: c.lifeline,
  };
  const abilities: SuitAbility[] = [];
  for (const a of ABILITIES) {
    const m = has[a.kind];
    if (!m) continue;
    let left = Math.max(0, (s.cd[a.id] ?? 0) - t);
    if (a.id === 'lifeline') left = Math.max(0, s.lifeAt - t);
    abilities.push({ id: a.id, label: a.label, key: a.key, module: m.id, left });
  }
  const v: SuitView = {
    ...base,
    chassis: s.chassis, name: ch.name, w: ch.w, h: ch.h, tier: ch.tier, grid: s.grid.map((e) => ({ ...e })), off: { ...s.off }, cap: c.cap,
    energy: s.energy, gen: s.gen, draw: s.draw, shield: s.shield, shieldMax: c.shieldMax, o2Max: c.life ? (c.life.o2 ?? 0) + (c.life.reserve ?? 0) : 0,
    o2Reserve: c.life?.reserve ?? 0, slots: c.slots, drones: c.drones, alt: s.alt, powered: s.powered, filtersOn: s.filtersOn,
    relied: s.relied, refill: s.refill, abilities, marks: s.marks?.list ?? [],
  };
  if (c.pack) v.pack = c.pack.id;
  if (c.life) v.o2 = s.o2;
  if (s.fly) v.fly = s.fly;
  if (s.recall && c.recall) v.recall = Math.max(0, s.recall.t0 + (c.recall.channel ?? 3) - t);
  if (s.lifeChannel !== undefined && c.lifeline) v.lifeline = Math.max(0, s.lifeChannel + (c.lifeline.channel ?? 1.5) - t);
  return v;
}
