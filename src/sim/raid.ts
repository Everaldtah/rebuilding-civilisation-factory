// The Versus raid (the Roblox edition's Services/Raid, with Services/Fleet's raid side and Dyson.raidStrike /
// attackStrike): a self-contained, deterministic fight in an arena rebuilt from the defender's snapshot. Vaults (the
// core storehouse + up to 2 more) to breach, the defender's turrets / shield domes / EMP mines / manned watchtowers
// firing on their own, Sentry Drones (2 + Sentinel Bay) and up to 2 hangar mechs guarding, the defender's Dyson
// defence sails striking from the sky, the raider's attack swarm striking back, and the raider's Hangar fleet
// (fleet.ts FleetRun: Strike Squads, mechs, the Colossus) dropping from the pod. Live raids add the defenders as
// players (PvP through versuslogic.pvpDamage).
//
// Port: the source ran the arena on a Roblox server in real time. Here RaidSim is a pure state machine stepped at the
// game's 5 Hz from an input log (RaidInput), so the SAME plan + log gives the same result anywhere: the raider's game
// runs it live, a live raid's other side follows it in lockstep (src/game/versus.ts), and the server replays the log to
// verify the result (server/zenith-versus). No clock, no Math.random: the plan's seed drives every draw.
//
// Units: arena studs (x, z), the core at (0, 0), the drop pod at RAID.podOffset (z = +560). Times: sim seconds since
// the launch (t = tick / 5).
import type { GameDb } from './db';
import { footprint } from './db';
import type { World } from './world';
import { FleetRun, VS as FLEET_VS, type FleetEnv, type FleetFrame, type FleetGuard, type FleetReport, type FleetTarget, type SimUnit } from './fleet';
import { DEFENCE_IDS, GUARDS, LIVE, PVP, RAID, STRUCT, upgradeById } from './versusdefs';
import { pvpDamage, upgradeLvl } from './versuslogic';
import { rand, seedRng } from './rng';
import { ATTACK_GAP, ATTACK_REACH, RESPAWN_SECS, THROW_DAMAGE, THROW_RADIUS, THROW_RANGE } from './combatdefs';

export const RAID_HZ = 5;
export const DT = 1 / RAID_HZ;
/** Walk speed in the arena (the game's 6 cells/s) */
export const RAIDER_SPEED = 24;
/** Dyson strikes (dyson.ts STRIKE_EVERY): every 5 s, up to 3 targets, min(90, 12 + 0.03 x sails) */
export const STRIKE = { every: 5, targets: 3, base: 12, per: 0.03, max: 90 };
/** Default Humanoid regen: 1% of max health a second */
export const REGEN = 0.01;
/** A raider may take the controls of a fleet mech within this many studs */
export const PILOT_REACH = 20;
/** After the last vault falls the raid ends this much later (the source's 2.5 s delay) */
export const WIN_DELAY = 2.5;

// ------------------------------------------------------------------------------------------------ the plan
/** One building of the defender's home area (cells: its footprint centre). m = 1: a worker mans it (watchtowers). */
export interface SnapBuilding {
  id: string;
  x: number;
  z: number;
  r: number;
  l: number;
  m?: 1;
}

/** The part of a defender's snapshot the arena is built from. */
export interface ArenaSnap {
  v: 1;
  world: string;
  buildings: SnapBuilding[];
  /** hangar mechs (vehicle ids) docked on this world, not damaged: up to GUARDS.mech.max guard */
  mechs: string[];
  /** the Dyson defence sails */
  sails: number;
}

/** A fighter's kit, snapshotted at launch (the raider's or a live defender's game; clamped by clampKit). */
export interface RaidKit {
  name: string;
  hpMax: number;
  /** kinetic armour from the worn outfit (0..0.9) */
  armor: number;
  /** best damage multiplier per dtype (carried suits, the suit's filters) */
  resist: Record<string, number>;
  weapon: { dmg: number; dtype: string; item?: string };
  throwable?: { item: string; n: number; dmg: number; dtype: string };
  heal?: { item: string; n: number; heal: number };
  /** the suit's deflector: hp it soaks, and its recharge a second */
  shield: number;
  shieldRegen: number;
}

export interface RaidPlan {
  v: 1;
  id: string;
  seed: number;
  live: boolean;
  attacker: { name: string; power: number };
  defender: { name: string; kname: string; power: number };
  world: string;
  arena: ArenaSnap;
  atkUpgrades: Record<string, number>;
  defUpgrades: Record<string, number>;
  /** the defender is in their game ("at the controls"): +25% defence damage */
  online: boolean;
  /** the raider's defence sails: the attack swarm */
  atkSails: number;
  fleet?: { tier: number; units: { id: string; hp: number }[] };
  /** slot 0 = the leader; crew kits are appended as they join (the server keeps the list) */
  raiders: RaidKit[];
  /** live raids: the defenders' kits (slot 0 = the owner) */
  defenders: RaidKit[];
}

// ------------------------------------------------------------------------------------------------ inputs
/** [tick, side (0 raider / 1 defender), slot, code, a, b] */
export type RaidInput = [number, number, number, number, number?, number?];

export const IN = {
  /** a, b = held move direction, integers -8..8 (0, 0 = stop) */
  MOVE: 0,
  /** a = 1 attack the nearest enemy in reach on every swing, 0 = stop */
  FIRE: 1,
  /** throw one throwable at the nearest enemy within 60 studs */
  THROW: 2,
  /** use one heal item */
  HEAL: 3,
  /** take / leave the controls of a fleet mech (raiders) */
  PILOT: 4,
  /** the leader ends the raid */
  RETREAT: 5,
  /** a fighter arrives (crew within the join time; live raiders; defenders) */
  JOIN: 6,
  /** a fighter leaves (disconnect) */
  LEAVE: 7,
} as const;

export function sanitizeInput(x: unknown): RaidInput | undefined {
  if (!Array.isArray(x) || x.length < 4 || x.length > 6) return undefined;
  const v = x.map((n) => (typeof n === 'number' && Number.isFinite(n) ? Math.trunc(n) : NaN));
  if (v.some((n) => Number.isNaN(n))) return undefined;
  const [tick, side, slot, code] = v as [number, number, number, number];
  if (tick < 0 || tick > 1e6 || (side !== 0 && side !== 1) || slot < 0 || slot >= RAID.party || code < 0 || code > 7) return undefined;
  const out: RaidInput = [tick, side, slot, code];
  if (code === IN.MOVE) {
    out.push(clamp(v[4] ?? 0, -8, 8), clamp(v[5] ?? 0, -8, 8));
  } else if (code === IN.FIRE) {
    out.push(v[4] ? 1 : 0);
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ runtime
export type StructKind = 'core' | 'vault' | 'defence';

export interface RaidStruct {
  key: string;
  id: string;
  kind: StructKind;
  name: string;
  x: number;
  z: number;
  /** footprint half-size (studs) */
  r: number;
  h: number;
  rot: number;
  hp: number;
  hpMax: number;
  vault: boolean;
  turret?: Record<string, number | string | boolean>;
  shield?: { absorb: number; mult: number; radius: number; regen: number };
  dome?: { pool: number; max: number };
  domedBy?: RaidStruct;
  next: number;
  spentUntil: number;
  dead: boolean;
  aimX?: number;
  aimZ?: number;
  firedAt?: number;
}

export interface RaidProp {
  id: string;
  x: number;
  z: number;
  rot: number;
  l: number;
}

export interface RaidGuard {
  key: string;
  kind: 'drone' | 'mech';
  id: string;
  name: string;
  x: number;
  z: number;
  homeX: number;
  homeZ: number;
  hp: number;
  hpMax: number;
  /** player-scale damage (x guardMult x guardVsPlayer) and unit-scale damage (x guardMult) */
  dmg: number;
  dmgUnit: number;
  cd: number;
  range: number;
  speed: number;
  dtype: string;
  next: number;
  stunUntil: number;
  dead: boolean;
  busy: boolean;
  firedAt?: number;
  aimX?: number;
  aimZ?: number;
}

export type Side = 'raid' | 'def';

export interface RaidFighter {
  key: string;
  side: Side;
  slot: number;
  kit: RaidKit;
  name: string;
  joined: boolean;
  out: boolean;
  x: number;
  z: number;
  hx: number;
  hz: number;
  hp: number;
  hpMax: number;
  shield: number;
  lives: number;
  /** sim t of the respawn while down, else -1 */
  deadUntil: number;
  mx: number;
  mz: number;
  fire: boolean;
  nextAtk: number;
  throws: number;
  heals: number;
  pilot?: SimUnit;
  hitAt: number;
  firedAt?: number;
  aimX?: number;
  aimZ?: number;
  downs: number;
  dealt: number;
}

export type RaidFx =
  | { type: 'shot'; from: [number, number]; to: [number, number]; style: 'gun' | 'beam' | 'slug' | 'bolt' | 'melee' | 'throw'; side?: Side }
  | { type: 'zap'; pts: [number, number][] }
  | { type: 'pulse'; x: number; z: number; r: number; color: string }
  | { type: 'blast'; x: number; z: number; r: number }
  | { type: 'strike'; x: number; z: number; side: Side }
  | { type: 'breach'; key: string; name: string; n: number; total: number }
  | { type: 'down'; key: string; name: string; side: Side }
  | { type: 'hurt'; key: string; n: number }
  | { type: 'note'; text: string; kind: 'good' | 'bad' | 'info' };

export type RaidReason = 'win' | 'time' | 'wiped' | 'retreat' | 'noshow';

export interface RaidOutcome {
  result: 'win' | 'partial' | 'fail';
  reason: RaidReason;
  /** a live raid nobody arrived for: nothing happens (no result, no shield) */
  cancelled: boolean;
  breached: number;
  total: number;
  /** non-vault structures destroyed */
  structures: number;
  ticks: number;
  hash: number;
  fleet?: FleetReport;
  /** items used per fighter (debited from that player's backpack after the raid) */
  used: { side: Side; slot: number; items: Record<string, number> }[];
  downs: { raid: number; def: number };
}

// ------------------------------------------------------------------------------------------------ helpers
function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

const num = (t: Record<string, unknown> | undefined, k: string, d: number): number => {
  const v = t?.[k];
  return typeof v === 'number' && Number.isFinite(v) ? v : d;
};
const str = (t: Record<string, unknown> | undefined, k: string, d: string): string => {
  const v = t?.[k];
  return typeof v === 'string' ? v : d;
};

/** FNV-1a over 32-bit ints */
function mix(h: number, v: number): number {
  h ^= v & 0xffff;
  h = Math.imul(h, 16777619) >>> 0;
  h ^= (v >>> 16) & 0xffff;
  return Math.imul(h, 16777619) >>> 0;
}
const q = (v: number): number => Math.round(v * 8) | 0;

/** The plausibility caps for a kit (server anti-cheat and the client alike): what the game's data allows at most. */
export function kitCaps(db: GameDb): { hp: number; weapon: number; throwDmg: number; heal: number; n: number; shield: number } {
  let weapon = 6;
  let throwDmg = THROW_DAMAGE;
  let heal = 0;
  for (const it of db.items.values()) {
    const t = it.tool;
    if (t && (t.kind === 'weapon' || t.kind === 'axe' || t.kind === 'gun')) weapon = Math.max(weapon, Number(t.damage ?? 0));
    if (t && t.kind === 'throw') throwDmg = Math.max(throwDmg, Number(t.damage ?? 0));
    if (typeof it.heal === 'number') heal = Math.max(heal, it.heal);
  }
  const start = db.data.config.START_HP;
  // mods (health, combat) come from research, characters and difficulty: generous plausibility bounds
  return { hp: start * 8, weapon: weapon * 3, throwDmg: throwDmg * 3, heal, n: 999, shield: 4000 };
}

/** Clamps a kit to the caps (bad numbers become safe values). */
export function clampKit(db: GameDb, k: unknown): RaidKit {
  const c = kitCaps(db);
  const o = (typeof k === 'object' && k !== null ? k : {}) as Record<string, unknown>;
  const n = (v: unknown, lo: number, hi: number, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : d);
  const w = (o.weapon ?? {}) as Record<string, unknown>;
  const resist: Record<string, number> = {};
  for (const [dt, v] of Object.entries((o.resist ?? {}) as Record<string, unknown>)) {
    if (typeof v === 'number' && Number.isFinite(v) && dt.length < 16) resist[dt] = clamp(v, 0.2, 1);
  }
  const kit: RaidKit = {
    name: typeof o.name === 'string' ? o.name.slice(0, 40) : 'Raider',
    hpMax: Math.floor(n(o.hpMax, 1, c.hp, 100)),
    armor: n(o.armor, 0, 0.9, 0),
    resist,
    weapon: { dmg: n(w.dmg, 0, c.weapon, 6), dtype: typeof w.dtype === 'string' ? w.dtype.slice(0, 16) : 'kinetic',
      ...(typeof w.item === 'string' ? { item: w.item } : {}) },
    shield: n(o.shield, 0, c.shield, 0),
    shieldRegen: n(o.shieldRegen, 0, 200, 0),
  };
  const th = o.throwable as Record<string, unknown> | undefined;
  if (th && typeof th.item === 'string' && db.items.get(th.item)?.tool?.kind === 'throw') {
    kit.throwable = { item: th.item, n: Math.floor(n(th.n, 0, c.n, 0)), dmg: n(th.dmg, 0, c.throwDmg, THROW_DAMAGE),
      dtype: typeof th.dtype === 'string' ? th.dtype.slice(0, 16) : 'kinetic' };
  }
  const hl = o.heal as Record<string, unknown> | undefined;
  if (hl && typeof hl.item === 'string' && typeof db.items.get(hl.item)?.heal === 'number') {
    kit.heal = { item: hl.item, n: Math.floor(n(hl.n, 0, c.n, 0)), heal: n(hl.heal, 0, c.heal, 0) };
  }
  return kit;
}

/** The core: the first storehouse in the snapshot (else the middle of the base), in cells. */
function arenaCentre(db: GameDb, list: SnapBuilding[]): [number, number, SnapBuilding | undefined] {
  for (const b of list) if (db.buildings.get(b.id)?.kind === 'storehouse') return [b.x, b.z, b];
  if (list.length === 0) return [0, 0, undefined];
  let x = 0;
  let z = 0;
  for (const b of list) {
    x += b.x;
    z += b.z;
  }
  return [x / list.length, z / list.length, undefined];
}

// ------------------------------------------------------------------------------------------------ the sim
export class RaidSim {
  readonly plan: RaidPlan;
  readonly db: GameDb;
  tick = 0;
  t = 0;
  readonly rng: { rng: number };
  readonly structs: RaidStruct[] = [];
  readonly props: RaidProp[] = [];
  readonly guards: RaidGuard[] = [];
  readonly fighters: RaidFighter[] = [];
  readonly fleet: FleetRun | undefined;
  readonly pod: [number, number] = [RAID.podOffset[0], RAID.podOffset[2]];
  breached = 0;
  total = 0;
  destroyed = 0;
  readonly startsAt: number;
  readonly endsAt: number;
  readonly arriveBy: number;
  readonly joinUntil: number;
  readonly hpMult: number;
  readonly strike: number;
  readonly guardMult: number;
  readonly turretMult: number;
  readonly swarmDef: number;
  readonly swarmAtk: number;
  arrived = false;
  winAt = -1;
  swarmNext = 0;
  swarmAtkNext = 0;
  hash = 2166136261;
  outcome: RaidOutcome | undefined;
  fx: RaidFx[] = [];
  /** the inputs applied so far (the replay log) */
  readonly log: RaidInput[] = [];
  private readonly env: FleetEnv;

  constructor(db: GameDb, plan: RaidPlan) {
    this.db = db;
    this.plan = plan;
    this.rng = { rng: seedRng(plan.seed >>> 0) };
    this.hash = mix(2166136261, plan.seed >>> 0);
    this.startsAt = plan.live ? LIVE.lobby : RAID.approach;
    this.endsAt = this.startsAt + RAID.limit;
    this.arriveBy = LIVE.arriveBy;
    this.joinUntil = plan.live ? 0 : RAID.joinWindow;
    const per = (id: string) => upgradeById.get(id)?.per ?? 0;
    this.hpMult = 1 + upgradeLvl(plan.defUpgrades, 'bulwark_plating') * per('bulwark_plating');
    this.strike = 1 + upgradeLvl(plan.atkUpgrades, 'strike_doctrine') * per('strike_doctrine');
    this.guardMult = (1 + upgradeLvl(plan.defUpgrades, 'turret_calibration') * per('turret_calibration')) * (plan.online ? 1 + RAID.onlineBonus : 1);
    this.turretMult = RAID.turretVsPlayer * this.guardMult;
    this.swarmDef = Math.max(0, Math.floor(plan.arena.sails || 0));
    this.swarmAtk = Math.max(0, Math.floor(plan.atkSails || 0));
    this.buildArena();
    // fighters: every raider / defender kit gets a slot; slot 0 raider is in from the launch (async), the owner defends
    plan.raiders.slice(0, RAID.party).forEach((k, i) => this.fighters.push(this.newFighter('raid', i, k)));
    plan.defenders.slice(0, RAID.party).forEach((k, i) => this.fighters.push(this.newFighter('def', i, k)));
    if (!plan.live) {
      const lead = this.fighterOf('raid', 0);
      if (lead) this.join(lead);
    } else {
      const own = this.fighterOf('def', 0);
      if (own) this.join(own);
    }
    this.env = {
      now: () => this.t,
      level: () => 0,
      world: () => this.frame(),
      shoot: (t, n, dtype, x, z) => this.fleetShot(t, n, dtype, x, z),
    };
    if (plan.fleet && plan.fleet.units.length > 0) {
      const stub = { db } as unknown as World;
      this.fleet = new FleetRun(stub, this.env, plan.id, plan.fleet.units, {
        live: plan.live, tier: plan.fleet.tier, startAt: this.startsAt, pod: this.pod, bound: RAID.bounds,
      });
    }
  }

  // ---------------------------------------------------------------------------------------------- arena
  private buildArena(): void {
    const db = this.db;
    const C = db.data.config.CELL;
    const snap = this.plan.arena;
    const list = (snap.buildings ?? []).filter((b) => {
      const d = db.buildings.get(b.id);
      return d && d.kind !== 'belt';
    });
    const [cx, cz, core] = arenaCentre(db, list);
    const rows = list.map((b) => ({ b, d: Math.hypot(b.x - cx, b.z - cz) * C }));
    rows.sort((a, b) => a.d - b.d || (a.b.id < b.b.id ? -1 : a.b.id > b.b.id ? 1 : 0));
    let vaults = 0;
    let defs = 0;
    let props = 0;
    let k = 0;
    for (const { b, d } of rows) {
      if (d > RAID.radius) break;
      const def = db.buildings.get(b.id)!;
      const x = (b.x - cx) * C;
      const z = (b.z - cz) * C;
      const [fw, fd] = footprint(def, b.r || 0);
      const r = (Math.max(fw, fd) * C) / 2;
      if (def.kind === 'storehouse' && vaults < RAID.vaults) {
        vaults++;
        const info = b === core ? STRUCT.core! : STRUCT.vault!;
        this.addStruct(`s${k++}`, b.id, b === core ? 'core' : 'vault', info.name ?? def.name, x, z, r, def.h ?? 8, b.r || 0, info.hp, true);
      } else if (DEFENCE_IDS[b.id] && defs < RAID.maxDefences) {
        const st = STRUCT[b.id];
        let turret = def.turret ? { ...def.turret } : undefined;
        if (b.id === 'watchtower') turret = b.m ? { ...st!.turret! } : undefined;
        defs++;
        const s = this.addStruct(`s${k++}`, b.id, 'defence', def.name, x, z, r, def.h ?? 8, b.r || 0, st?.hp ?? 500, false, turret);
        if (def.shield) {
          s.shield = { absorb: num(def.shield, 'absorb', 800), mult: num(def.shield, 'mult', 0.4), radius: num(def.shield, 'radius', 40),
            regen: num(def.shield, 'regen', 40) };
          s.dome = { pool: s.shield.absorb, max: s.shield.absorb };
        }
      } else if (!DEFENCE_IDS[b.id] && def.kind !== 'storehouse' && props < RAID.maxProps) {
        props++;
        this.props.push({ id: b.id, x, z, rot: b.r || 0, l: b.l || 1 });
      }
    }
    if (vaults === 0) {
      const def = db.buildings.get('storehouse');
      this.addStruct(`s${k++}`, 'storehouse', 'core', STRUCT.core!.name ?? 'Vault Core', 0, 0, def ? (def.size[0] * C) / 2 : 6, def?.h ?? 10, 0,
        STRUCT.core!.hp, true);
      vaults = 1;
    }
    this.total = vaults;
    // guards: Sentry Drones round the core, up to 2 hangar mechs
    const du = upgradeLvl(this.plan.defUpgrades, 'sentinel_bay');
    const drones = Math.min(GUARDS.drone.max, GUARDS.drone.base + du);
    const g = GUARDS.drone;
    for (let i = 1; i <= drones; i++) {
      const a = (i / drones) * Math.PI * 2;
      const x = Math.cos(a) * 34;
      const z = Math.sin(a) * 34;
      const hp = Math.floor(g.hp * this.hpMult);
      this.guards.push({
        key: `g${i}`, kind: 'drone', id: 'sentry_drone', name: g.name, x, z, homeX: x, homeZ: z, hp, hpMax: hp,
        dmg: g.damage * this.guardMult * RAID.guardVsPlayer, dmgUnit: g.damage * this.guardMult, cd: g.cd, range: g.range, speed: g.speed,
        dtype: g.dtype, next: 0, stunUntil: 0, dead: false, busy: false,
      });
    }
    const vehicles = db.data.machines?.vehicles ?? [];
    let mechs = 0;
    for (const vid of snap.mechs ?? []) {
      if (mechs >= GUARDS.mech.max) break;
      const v = vehicles.find((x) => x.id === vid);
      if (!v || v.class === 'exo' || v.class === 'drone_swarm' || v.class === 'swarm') continue;
      const wpn = (v.weapons?.[0] ?? {}) as unknown as Record<string, unknown>;
      const a = mechs * Math.PI + 0.8;
      const x = Math.cos(a) * 60;
      const z = Math.sin(a) * 60;
      const hp = Math.floor((v.hp ?? 1000) * GUARDS.mech.hpMult * this.hpMult);
      const dmg = num(wpn, 'damage', 30);
      this.guards.push({
        key: `m${mechs + 1}`, kind: 'mech', id: v.id, name: v.name, x, z, homeX: x, homeZ: z, hp, hpMax: hp,
        dmg: dmg * this.guardMult * RAID.guardVsPlayer, dmgUnit: dmg * this.guardMult, cd: Math.max(num(wpn, 'cd', 1.5), 0.8),
        range: Math.min(num(wpn, 'range', 40), GUARDS.mech.maxRange), speed: GUARDS.mech.speed, dtype: str(wpn, 'dtype', 'kinetic'), next: 0,
        stunUntil: 0, dead: false, busy: false,
      });
      mechs++;
    }
  }

  private addStruct(key: string, id: string, kind: StructKind, name: string, x: number, z: number, r: number, h: number, rot: number,
    hp: number, vault: boolean, turret?: Record<string, number | string | boolean>): RaidStruct {
    const hpm = Math.floor(hp * this.hpMult);
    const s: RaidStruct = { key, id, kind, name, x, z, r, h, rot, hp: hpm, hpMax: hpm, vault, ...(turret ? { turret } : {}), next: 0, spentUntil: 0, dead: false };
    this.structs.push(s);
    return s;
  }

  private newFighter(side: Side, slot: number, kit: RaidKit): RaidFighter {
    return {
      key: `${side === 'raid' ? 'r' : 'd'}${slot}`, side, slot, kit, name: kit.name, joined: false, out: false, x: 0, z: 0, hx: 0, hz: -1,
      hp: kit.hpMax, hpMax: kit.hpMax, shield: kit.shield, lives: side === 'raid' ? RAID.lives : LIVE.defLives, deadUntil: -1, mx: 0, mz: 0,
      fire: false, nextAtk: 0, throws: 0, heals: 0, hitAt: -1, downs: 0, dealt: 0,
    };
  }

  fighterOf(side: Side, slot: number): RaidFighter | undefined {
    return this.fighters.find((f) => f.side === side && f.slot === slot);
  }

  private spawnAt(f: RaidFighter): [number, number] {
    if (f.side === 'raid') return [this.pod[0] + (f.slot - 1.5) * 6, this.pod[1] - 6];
    const core = this.structs.find((s) => s.kind === 'core' && !s.dead) ?? this.structs.find((s) => s.vault && !s.dead);
    const [x, z] = core ? [core.x, core.z] : [0, 0];
    return [x + (f.slot - 1.5) * 6, z + (core ? core.r + 6 : 8)];
  }

  private join(f: RaidFighter): void {
    if (f.joined || f.out) return;
    f.joined = true;
    [f.x, f.z] = this.spawnAt(f);
    if (f.side === 'raid' && this.plan.live) this.arrived = true;
  }

  started(): boolean {
    return this.t >= this.startsAt;
  }

  // ---------------------------------------------------------------------------------------------- inputs
  private input(i: RaidInput): void {
    const [, sideN, slot, code, a, b] = i;
    const f = this.fighterOf(sideN === 1 ? 'def' : 'raid', slot);
    if (!f) return;
    if (code === IN.JOIN) {
      // crew joins within the join time (async); live raiders until arriveBy; defenders any time
      if (f.side === 'raid' && !this.plan.live && f.slot > 0 && this.t > this.joinUntil) return;
      if (f.side === 'raid' && this.plan.live && this.t > this.arriveBy) return;
      this.join(f);
      return;
    }
    if (!f.joined || f.out) return;
    if (code === IN.LEAVE) {
      this.release(f);
      f.out = true;
      f.fire = false;
      f.mx = 0;
      f.mz = 0;
      return;
    }
    if (code === IN.MOVE) {
      f.mx = clamp(a ?? 0, -8, 8) / 8;
      f.mz = clamp(b ?? 0, -8, 8) / 8;
      return;
    }
    if (code === IN.FIRE) {
      f.fire = !!a;
      return;
    }
    if (f.deadUntil >= 0) return;
    if (code === IN.THROW) this.throwAt(f);
    else if (code === IN.HEAL) this.heal(f);
    else if (code === IN.PILOT) this.togglePilot(f);
    else if (code === IN.RETREAT && f.side === 'raid' && f.slot === 0 && !this.outcome) this.end('retreat');
  }

  // ---------------------------------------------------------------------------------------------- the step
  /** One tick with this tick's inputs (any order; they are applied in the order given, as the log keeps them). */
  step(inputs: readonly RaidInput[] = []): void {
    if (this.outcome) return;
    for (const raw of inputs) {
      const i = sanitizeInput(raw);
      if (!i) continue;
      i[0] = this.tick;
      this.log.push(i);
      this.input(i);
      if (this.outcome) return;
    }
    this.tick++;
    this.t = this.tick * DT;
    const fight = this.started();
    this.stepFighters(fight);
    this.stepDomes();
    if (fight) {
      this.stepTurrets();
      this.stepGuards();
      this.stepSwarms();
    }
    if (this.fleet) {
      this.fleet.step(DT);
      for (const f of this.fighters) {
        if (f.pilot && (f.pilot.dead || f.pilot.hp <= 0)) {
          f.x = f.pilot.x;
          f.z = f.pilot.z;
          delete f.pilot;
        }
      }
    }
    this.checkEnd();
    if (this.tick % RAID_HZ === 0 || this.outcome) this.hashState();
  }

  /** Runs to the end with a log (the server's replay; tests). Inputs are grouped by their tick. */
  static replay(db: GameDb, plan: RaidPlan, log: readonly unknown[], maxTicks = (LIVE.lobby + RAID.limit + 10) * RAID_HZ): RaidSim {
    const sim = new RaidSim(db, plan);
    const byTick = new Map<number, RaidInput[]>();
    for (const raw of log) {
      const i = sanitizeInput(raw);
      if (!i) continue;
      const list = byTick.get(i[0]) ?? [];
      list.push(i);
      byTick.set(i[0], list);
    }
    while (!sim.outcome && sim.tick < maxTicks) sim.step(byTick.get(sim.tick) ?? []);
    if (!sim.outcome) sim.end('time');
    sim.fx.length = 0;
    return sim;
  }

  // ---------------------------------------------------------------------------------------------- fighters
  private enemiesOf(f: RaidFighter): RaidFighter[] {
    return this.fighters.filter((o) => o.side !== f.side && o.joined && !o.out && o.deadUntil < 0);
  }

  private stepFighters(fight: boolean): void {
    for (const f of this.fighters) {
      if (!f.joined || f.out) continue;
      if (f.deadUntil >= 0) {
        if (this.t >= f.deadUntil) {
          f.deadUntil = -1;
          f.hp = f.hpMax;
          f.shield = f.kit.shield;
          [f.x, f.z] = this.spawnAt(f);
        }
        continue;
      }
      // regen 1%/s, the deflector recharges
      if (f.hp < f.hpMax) f.hp = Math.min(f.hpMax, f.hp + f.hpMax * REGEN * DT);
      if (f.shield < f.kit.shield && this.t - f.hitAt > 3) f.shield = Math.min(f.kit.shield, f.shield + f.kit.shieldRegen * DT);
      // move (raiders hold at the pod during the approach; inside the pod ring during a live lobby)
      const canMove = f.side === 'def' || fight || this.plan.live;
      const ml = Math.hypot(f.mx, f.mz);
      if (canMove && ml > 0.01) {
        const sp = f.pilot ? f.pilot.def.speed : RAIDER_SPEED;
        const k = Math.min(1, ml);
        let nx = f.x + (f.mx / ml) * sp * k * DT;
        let nz = f.z + (f.mz / ml) * sp * k * DT;
        f.hx = f.mx / ml;
        f.hz = f.mz / ml;
        // structures are solid
        for (const s of this.structs) {
          if (s.dead) continue;
          const dx = nx - s.x;
          const dz = nz - s.z;
          const want = s.r + 1.5;
          const d2 = dx * dx + dz * dz;
          if (d2 < want * want && d2 > 1e-6) {
            const d = Math.sqrt(d2);
            nx = s.x + (dx / d) * want;
            nz = s.z + (dz / d) * want;
          }
        }
        f.x = nx;
        f.z = nz;
        if (f.pilot) {
          f.pilot.x = nx;
          f.pilot.z = nz;
          f.pilot.hx = f.hx;
          f.pilot.hz = f.hz;
        }
      }
      // off the platform: raiders back to the pod (during a live lobby: off the pod ring), defenders to the core
      const flat = Math.hypot(f.x, f.z);
      if (flat > RAID.bounds || (f.side === 'raid' && !fight && Math.hypot(f.x - this.pod[0], f.z - this.pod[1]) > LIVE.podHold)) {
        if (f.side === 'raid' && !fight) {
          const dx = f.x - this.pod[0];
          const dz = f.z - this.pod[1];
          const d = Math.hypot(dx, dz) || 1;
          f.x = this.pod[0] + (dx / d) * LIVE.podHold;
          f.z = this.pod[1] + (dz / d) * LIVE.podHold;
        } else {
          [f.x, f.z] = this.spawnAt(f);
        }
        if (f.pilot) {
          f.pilot.x = f.x;
          f.pilot.z = f.z;
        }
      }
      if (f.fire && (fight || f.side === 'def') && this.t >= f.nextAtk) this.swing(f, fight);
    }
  }

  /** The nearest enemy within reach of a fighter: structures, guards, rival fighters, fleet units (defenders). */
  private nearestFoe(f: RaidFighter, reach: number, fight: boolean): { x: number; z: number; hit: (n: number, dtype: string, kind: 'melee' | 'throw') => void } | undefined {
    let best: { x: number; z: number; hit: (n: number, dtype: string, kind: 'melee' | 'throw') => void } | undefined;
    let bd = Infinity;
    const consider = (x: number, z: number, r: number, hit: (n: number, dtype: string, kind: 'melee' | 'throw') => void) => {
      const d = Math.hypot(x - f.x, z - f.z) - r;
      if (d <= reach && d < bd) {
        bd = d;
        best = { x, z, hit };
      }
    };
    if (f.side === 'raid') {
      if (!fight) return undefined;
      for (const s of this.structs) if (!s.dead) consider(s.x, s.z, s.r, (n, dt) => this.hitStruct(s, n, dt));
      for (const g of this.guards) if (!g.dead) consider(g.x, g.z, 2, (n) => this.hitGuard(g, n));
      for (const o of this.enemiesOf(f)) {
        consider(o.x, o.z, 1.5, (n, dt, kind) => this.hurtFighter(o, pvpDamage(n, kind, 'raid', this.plan.atkUpgrades, this.plan.defUpgrades), n * PVP.scale, dt, f));
      }
    } else {
      for (const o of this.enemiesOf(f)) {
        consider(o.x, o.z, 1.5, (n, dt, kind) => this.hurtFighter(o, pvpDamage(n, kind, 'def', this.plan.atkUpgrades, this.plan.defUpgrades), n * PVP.scale, dt, f));
      }
      if (this.fleet) {
        for (const u of this.fleet.sim.units) {
          if (u.dead || u.hp <= 0 || u.piloted) continue;
          consider(u.x, u.z, u.def.radius, (n, dt) => this.fleet!.hurt(u, n * PVP.scale, dt));
        }
      }
    }
    return best;
  }

  private swing(f: RaidFighter, fight: boolean): void {
    const u = f.pilot;
    const reach = u ? u.def.range : ATTACK_REACH;
    const foe = this.nearestFoe(f, reach, fight);
    if (!foe) return;
    const dmg = u ? u.def.dmg : f.kit.weapon.dmg;
    const dtype = u ? u.def.dtype : f.kit.weapon.dtype;
    f.nextAtk = this.t + (u ? u.def.cd : ATTACK_GAP);
    f.firedAt = this.t;
    f.aimX = foe.x;
    f.aimZ = foe.z;
    f.dealt += dmg;
    this.fx.push({ type: 'shot', from: [f.x, f.z], to: [foe.x, foe.z], style: u ? 'slug' : f.kit.weapon.item && this.db.items.get(f.kit.weapon.item)?.tool?.kind === 'gun' ? 'gun' : 'melee', side: f.side });
    foe.hit(dmg, dtype, 'melee');
  }

  private throwAt(f: RaidFighter): void {
    const th = f.kit.throwable;
    if (!th || f.throws >= th.n || f.pilot) return;
    const fight = this.started();
    const foe = this.nearestFoe(f, THROW_RANGE, fight);
    if (!foe) return;
    f.throws++;
    const [x, z] = [foe.x, foe.z];
    this.fx.push({ type: 'shot', from: [f.x, f.z], to: [x, z], style: 'throw', side: f.side });
    this.fx.push({ type: 'blast', x, z, r: THROW_RADIUS });
    const inR = (px: number, pz: number, r: number) => Math.hypot(px - x, pz - z) - r <= THROW_RADIUS;
    if (f.side === 'raid') {
      for (const s of this.structs) if (!s.dead && inR(s.x, s.z, s.r)) this.hitStruct(s, th.dmg, th.dtype);
      for (const g of this.guards) if (!g.dead && inR(g.x, g.z, 2)) this.hitGuard(g, th.dmg);
      for (const o of this.enemiesOf(f)) {
        if (inR(o.x, o.z, 1.5)) this.hurtFighter(o, pvpDamage(th.dmg, 'throw', 'raid', this.plan.atkUpgrades, this.plan.defUpgrades), th.dmg * PVP.scale, th.dtype, f);
      }
    } else {
      for (const o of this.enemiesOf(f)) {
        if (inR(o.x, o.z, 1.5)) this.hurtFighter(o, pvpDamage(th.dmg, 'throw', 'def', this.plan.atkUpgrades, this.plan.defUpgrades), th.dmg * PVP.scale, th.dtype, f);
      }
      if (this.fleet) {
        for (const u of [...this.fleet.sim.units]) if (!u.dead && !u.piloted && inR(u.x, u.z, u.def.radius)) this.fleet.hurt(u, th.dmg * PVP.scale * PVP.throw, th.dtype);
      }
    }
  }

  private heal(f: RaidFighter): void {
    const h = f.kit.heal;
    if (!h || f.heals >= h.n || f.hp >= f.hpMax) return;
    f.heals++;
    f.hp = Math.min(f.hpMax, f.hp + h.heal);
    this.fx.push({ type: 'pulse', x: f.x, z: f.z, r: 3, color: '7cf29a' });
  }

  private togglePilot(f: RaidFighter): void {
    const run = this.fleet;
    if (!run || f.side !== 'raid') return;
    if (f.pilot) {
      this.release(f);
      return;
    }
    let best: SimUnit | undefined;
    let bd = PILOT_REACH;
    for (const u of run.sim.units) {
      if (u.cls !== 'mech' || u.dead || u.hp <= 0 || u.piloted) continue;
      const d = Math.hypot(u.x - f.x, u.z - f.z) - u.def.radius;
      if (d <= bd) {
        best = u;
        bd = d;
      }
    }
    if (best && run.pilot(best)) {
      f.pilot = best;
      f.x = best.x;
      f.z = best.z;
      this.fx.push({ type: 'note', text: `${f.name} takes the controls of a ${best.def.name}`, kind: 'info' });
    }
  }

  private release(f: RaidFighter): void {
    const u = f.pilot;
    if (!u || !this.fleet) return;
    delete f.pilot;
    this.fleet.release(u, u.hp / u.hpMax, u.x, u.z);
    f.x = u.x + 4;
    f.z = u.z + 4;
  }

  /** A hit on a fighter: n at the player scale, nUnit at the fleet-unit scale (a piloted mech takes that one). */
  private hurtFighter(f: RaidFighter, n: number, nUnit: number, dtype: string, by?: RaidFighter): void {
    if (!f.joined || f.out || f.deadUntil >= 0 || !(n > 0)) return;
    if (f.pilot && this.fleet) {
      this.fleet.hurt(f.pilot, nUnit, dtype);
      return;
    }
    f.hitAt = this.t;
    if (f.shield > 0) {
      const soak = Math.min(f.shield, n);
      f.shield -= soak;
      n -= soak;
      if (n <= 0) return;
    }
    n *= f.kit.resist[dtype] ?? 1;
    if (dtype === 'kinetic') n *= 1 - f.kit.armor;
    if (!(n > 0)) return;
    f.hp -= n;
    this.fx.push({ type: 'hurt', key: f.key, n });
    if (f.hp <= 0) this.down(f, by);
  }

  private down(f: RaidFighter, by?: RaidFighter): void {
    f.hp = 0;
    f.lives -= 1;
    f.downs += 1;
    f.fire = false;
    this.release(f);
    this.fx.push({ type: 'down', key: f.key, name: f.name, side: f.side });
    if (by) this.fx.push({ type: 'note', text: `${by.name} took down ${f.name}`, kind: f.side === 'raid' ? 'bad' : 'good' });
    if (f.lives <= 0) {
      f.out = true;
      f.deadUntil = -1;
    } else {
      f.deadUntil = this.t + (f.side === 'raid' ? RAID.respawnDelay + RESPAWN_SECS : RESPAWN_SECS);
    }
  }

  // ---------------------------------------------------------------------------------------------- structures
  private domeMult(s: RaidStruct): number {
    const d = s.domedBy;
    return d && !d.dead && d.dome && d.dome.pool > 0 && d.shield ? d.shield.mult : 1;
  }

  /** Damage to a structure (raiders, the fleet, the attack swarm): x Strike Doctrine, x its dome's share. */
  hitStruct(s: RaidStruct, n: number, _dtype: string): void {
    if (s.dead || this.outcome || !(n > 0)) return;
    const mult = this.domeMult(s);
    const dealt = n * this.strike * mult;
    s.hp -= dealt;
    const d = s.domedBy;
    if (mult < 1 && d && d.dome) {
      d.dome.pool -= (dealt * (1 - mult)) / mult;
      if (d.dome.pool <= 0) this.fx.push({ type: 'pulse', x: d.x, z: d.z, r: d.shield?.radius ?? 40, color: '4fc3f7' });
    }
    if (s.hp <= 0) this.structDown(s);
  }

  private structDown(s: RaidStruct): void {
    s.dead = true;
    s.hp = 0;
    this.fx.push({ type: 'blast', x: s.x, z: s.z, r: s.r + 4 });
    if (s.vault) {
      this.breached++;
      this.fx.push({ type: 'breach', key: s.key, name: s.name, n: this.breached, total: this.total });
      if (this.breached >= this.total && this.winAt < 0) this.winAt = this.t + WIN_DELAY;
    } else {
      this.destroyed++;
    }
  }

  private stepDomes(): void {
    const domes: RaidStruct[] = [];
    for (const s of this.structs) {
      if (s.dome && !s.dead && s.shield) {
        s.dome.pool = Math.min(s.dome.max, s.dome.pool + s.shield.regen * DT);
        if (s.dome.pool > 0) domes.push(s);
      }
    }
    for (const s of this.structs) {
      if (s.dead) continue;
      let by: RaidStruct | undefined;
      for (const d of domes) {
        if (d !== s && Math.hypot(d.x - s.x, d.z - s.z) <= (d.shield?.radius ?? 40)) {
          by = d;
          break;
        }
      }
      if (by) s.domedBy = by;
      else delete s.domedBy;
    }
  }

  /** Turret targets: raiders in play, plus fleet units in reach (their hits are turned back to the unit scale). */
  private turretTargets(x: number, z: number, range: number): { x: number; z: number; f?: RaidFighter; u?: SimUnit }[] {
    const out: { x: number; z: number; f?: RaidFighter; u?: SimUnit }[] = [];
    for (const f of this.fighters) if (f.side === 'raid' && f.joined && !f.out && f.deadUntil < 0) out.push({ x: f.x, z: f.z, f });
    if (this.fleet) for (const u of this.fleet.near(x, z, range)) out.push({ x: u.x, z: u.z, u });
    return out;
  }

  /** A turret's hit (n = the turret's damage x turretMult, the player scale). */
  private turretHit(t: { f?: RaidFighter; u?: SimUnit }, n: number, dtype: string): void {
    if (t.f) this.hurtFighter(t.f, n, (n / RAID.turretVsPlayer) * FLEET_VS.turretVsUnit, dtype);
    else if (t.u && this.fleet) this.fleet.hurt(t.u, (n / RAID.turretVsPlayer) * FLEET_VS.turretVsUnit, dtype);
  }

  private stepTurrets(): void {
    for (const s of this.structs) {
      const tr = s.turret;
      if (s.dead || !tr || this.t < s.next) continue;
      const range = num(tr, 'range', 40);
      const list = this.turretTargets(s.x, s.z, Math.max(range, num(tr, 'radius', 0)));
      if (list.length === 0) continue;
      if (this.fire(s, tr, list, range)) s.next = this.t + Math.max(num(tr, 'cd', 1), 0.25);
    }
  }

  private fire(s: RaidStruct, tr: Record<string, number | string | boolean>, list: { x: number; z: number; f?: RaidFighter; u?: SimUnit }[], range: number): boolean {
    const k = this.turretMult;
    const dmg = num(tr, 'damage', 10);
    const nearest = (fx: number, fz: number, r: number, skip?: Set<unknown>) => {
      let best: (typeof list)[number] | undefined;
      let bd = r;
      for (const t of list) {
        if (skip?.has(t)) continue;
        const d = Math.hypot(t.x - fx, t.z - fz);
        if (d <= bd) {
          best = t;
          bd = d;
        }
      }
      return best;
    };
    if (s.id === 'tesla_coil_tower') {
      const first = nearest(s.x, s.z, range);
      if (!first) return false;
      const hit = new Set<unknown>();
      const pts: [number, number][] = [[s.x, s.z]];
      let at = first;
      for (let i = 1; i <= num(tr, 'chain', 1); i++) {
        hit.add(at);
        pts.push([at.x, at.z]);
        this.turretHit(at, dmg * k * 0.7 ** (i - 1), 'energy');
        const nxt = nearest(at.x, at.z, num(tr, 'chainRange', 25), hit);
        if (!nxt) break;
        at = nxt;
      }
      this.fx.push({ type: 'zap', pts });
      this.aim(s, first.x, first.z);
    } else if (s.id === 'coilgun_turret') {
      const t = nearest(s.x, s.z, range);
      if (!t) return false;
      this.turretHit(t, dmg * k, 'kinetic');
      for (const o of list) if (o !== t && Math.hypot(o.x - t.x, o.z - t.z) <= num(tr, 'radius', 4)) this.turretHit(o, dmg * k * 0.5, 'kinetic');
      this.fx.push({ type: 'shot', from: [s.x, s.z], to: [t.x, t.z], style: 'slug' });
      this.aim(s, t.x, t.z);
    } else if (s.id === 'sonic_emitter') {
      const r = num(tr, 'radius', range);
      let n = 0;
      for (const o of list) {
        if (Math.hypot(o.x - s.x, o.z - s.z) <= r) {
          this.turretHit(o, dmg * k, 'sonic');
          n++;
        }
      }
      if (n === 0) return false;
      this.fx.push({ type: 'pulse', x: s.x, z: s.z, r, color: '7fd3ff' });
    } else if (s.id === 'emp_mine') {
      if (this.t < s.spentUntil) return false;
      if (!nearest(s.x, s.z, range)) return false;
      const r = num(tr, 'radius', 18);
      for (const o of list) if (Math.hypot(o.x - s.x, o.z - s.z) <= r) this.turretHit(o, dmg * k, 'emp');
      this.fx.push({ type: 'pulse', x: s.x, z: s.z, r, color: '8fe9ff' });
      this.fx.push({ type: 'blast', x: s.x, z: s.z, r: 4 });
      s.spentUntil = this.t + num(tr, 'rearm', 30);
    } else if (s.id === 'watchtower') {
      const t = nearest(s.x, s.z, range);
      if (!t) return false;
      this.turretHit(t, dmg * k, str(tr, 'dtype', 'kinetic'));
      this.fx.push({ type: 'shot', from: [s.x, s.z], to: [t.x, t.z], style: 'gun' });
      this.aim(s, t.x, t.z);
    } else {
      return false;
    }
    return true;
  }

  private aim(s: RaidStruct, x: number, z: number): void {
    s.aimX = x;
    s.aimZ = z;
    s.firedAt = this.t;
  }

  // ---------------------------------------------------------------------------------------------- guards
  hitGuard(g: RaidGuard, n: number): void {
    if (g.dead || !(n > 0)) return;
    g.hp -= n;
    if (g.hp <= 0) {
      g.hp = 0;
      g.dead = true;
      this.fx.push({ type: 'blast', x: g.x, z: g.z, r: 5 });
    }
  }

  /** Survival's standard hostile AI for a guard: the nearest raider within its aggro, never far from home. */
  private stepGuards(): void {
    const raiders = this.fighters.filter((f) => f.side === 'raid' && f.joined && !f.out && f.deadUntil < 0);
    for (const g of this.guards) {
      g.busy = false;
      if (g.dead || this.t < g.stunUntil) continue;
      const aggro = g.range + 60;
      let best: RaidFighter | undefined;
      let bd = Infinity;
      for (const f of raiders) {
        const d = Math.hypot(f.x - g.x, f.z - g.z);
        if (d <= aggro && Math.hypot(f.x - g.homeX, f.z - g.homeZ) <= aggro + 120 && d < bd) {
          best = f;
          bd = d;
        }
      }
      let tx = g.homeX;
      let tz = g.homeZ;
      let stop = 1;
      if (best) {
        tx = best.x;
        tz = best.z;
        stop = g.range * 0.8;
        g.busy = true;
      }
      const dx = tx - g.x;
      const dz = tz - g.z;
      const d = Math.hypot(dx, dz);
      if (d > stop && d > 0.01) {
        const sp = Math.min(g.speed * DT, d - stop);
        g.x += (dx / d) * sp;
        g.z += (dz / d) * sp;
      }
      if (best && bd <= g.range && this.t >= g.next) {
        g.next = this.t + g.cd;
        g.firedAt = this.t;
        g.aimX = best.x;
        g.aimZ = best.z;
        this.fx.push({ type: 'shot', from: [g.x, g.z], to: [best.x, best.z], style: g.kind === 'mech' ? 'slug' : 'bolt' });
        this.hurtFighter(best, g.dmg, g.dmgUnit * FLEET_VS.guardVsUnit, g.dtype);
      }
    }
  }

  // ---------------------------------------------------------------------------------------------- the Dyson swarms
  private strikeDmg(sails: number): number {
    return Math.min(STRIKE.max, STRIKE.base + sails * STRIKE.per);
  }

  private stepSwarms(): void {
    // the defender's defence sails strike up to 3 raiders (Dyson.raidStrike)
    if (this.swarmDef > 0 && this.t >= this.swarmNext) {
      const pool = this.fighters.filter((f) => f.side === 'raid' && f.joined && !f.out && f.deadUntil < 0);
      if (pool.length > 0) {
        this.swarmNext = this.t + STRIKE.every;
        const dmg = this.strikeDmg(this.swarmDef);
        for (let i = 0; i < STRIKE.targets && pool.length > 0; i++) {
          const f = pool.splice(Math.floor(rand(this.rng) * pool.length), 1)[0]!;
          this.fx.push({ type: 'strike', x: f.x, z: f.z, side: 'def' });
          this.hurtFighter(f, dmg, dmg, 'energy');
        }
      }
    }
    // the raider's attack swarm strikes up to 3 standing defences (turrets and domes first; never the vaults)
    if (this.swarmAtk > 0 && this.t >= this.swarmAtkNext) {
      const first = this.structs.filter((s) => !s.dead && !s.vault && (s.turret || s.dome));
      const rest = this.structs.filter((s) => !s.dead && !s.vault && !(s.turret || s.dome));
      const pool = first.length > 0 ? first : rest;
      if (pool.length > 0) {
        this.swarmAtkNext = this.t + STRIKE.every;
        const dmg = this.strikeDmg(this.swarmAtk);
        for (let i = 0; i < STRIKE.targets && pool.length > 0; i++) {
          const s = pool.splice(Math.floor(rand(this.rng) * pool.length), 1)[0]!;
          this.fx.push({ type: 'strike', x: s.x, z: s.z, side: 'raid' });
          // Survival.damageCreature on the structure: its resist (Strike Doctrine x dome) applies
          this.hitStruct(s, dmg, 'energy');
        }
      }
    }
  }

  // ---------------------------------------------------------------------------------------------- the fleet
  private frameCache: FleetFrame | undefined;
  private frameTick = -1;
  private readonly targetOf = new Map<string, RaidStruct | RaidGuard | RaidFighter>();

  /** The arena as the fleet sees it (FleetEnv.world). */
  private frame(): FleetFrame {
    if (this.frameCache && this.frameTick === this.tick) return this.frameCache;
    const targets: FleetTarget[] = [];
    const vaults: FleetTarget[] = [];
    const guards: FleetGuard[] = [];
    this.targetOf.clear();
    for (const s of this.structs) {
      const t: FleetTarget = { key: s.key, kind: s.vault ? 'vault' : s.turret ? 'turret' : 'defence', x: s.x, z: s.z, y: s.h / 2, r: s.r, alive: !s.dead };
      this.targetOf.set(s.key, s);
      if (!s.dead) targets.push(t);
      if (s.vault) vaults.push(t);
    }
    for (const g of this.guards) {
      this.targetOf.set(g.key, g);
      if (g.dead) continue;
      const t: FleetGuard = { key: g.key, kind: 'guard', x: g.x, z: g.z, y: 3, r: 2, alive: true, range: g.range, cd: g.cd, dmg: g.dmgUnit,
        dtype: g.dtype, busy: g.busy, stunned: this.t < g.stunUntil };
      targets.push(t);
      guards.push(t);
    }
    for (const f of this.fighters) {
      if (f.side !== 'def' || !f.joined || f.out || f.deadUntil >= 0) continue;
      this.targetOf.set(f.key, f);
      targets.push({ key: f.key, kind: 'player', x: f.x, z: f.z, y: 3, r: 1.5, alive: true });
    }
    this.frameCache = { ready: this.started(), targets, vaults, guards };
    this.frameTick = this.tick;
    return this.frameCache;
  }

  private fleetShot(t: FleetTarget, n: number, dtype: string, _x: number, _z: number): void {
    const o = this.targetOf.get(t.key);
    if (!o) return;
    if ('vault' in o) this.hitStruct(o, n, dtype);
    else if ('homeX' in o) this.hitGuard(o, n);
    else this.hurtFighter(o, n, n, dtype);
  }

  // ---------------------------------------------------------------------------------------------- the end
  private checkEnd(): void {
    if (this.outcome) return;
    if (this.winAt >= 0 && this.t >= this.winAt) return this.end('win');
    if (this.t >= this.endsAt) return this.end('time');
    const raiders = this.fighters.filter((f) => f.side === 'raid');
    const inPlay = raiders.some((f) => f.joined && !f.out);
    if (this.plan.live) {
      if (!this.arrived && this.t >= this.arriveBy) return this.end('noshow');
      if (this.arrived && !inPlay) return this.end('wiped');
    } else if (!inPlay && this.t > 3) {
      return this.end('wiped');
    }
  }

  end(reason: RaidReason): void {
    if (this.outcome) return;
    const fleet = this.fleet ? this.fleet.finish() : undefined;
    for (const f of this.fighters) delete f.pilot;
    const result = this.breached >= this.total ? 'win' : this.breached > 0 ? 'partial' : 'fail';
    const used: RaidOutcome['used'] = [];
    let dr = 0;
    let dd = 0;
    for (const f of this.fighters) {
      if (f.side === 'raid') dr += f.downs;
      else dd += f.downs;
      const items: Record<string, number> = {};
      if (f.throws > 0 && f.kit.throwable) items[f.kit.throwable.item] = f.throws;
      if (f.heals > 0 && f.kit.heal) items[f.kit.heal.item] = (items[f.kit.heal.item] ?? 0) + f.heals;
      if (Object.keys(items).length > 0) used.push({ side: f.side, slot: f.slot, items });
    }
    this.hashState();
    this.outcome = {
      result, reason, cancelled: reason === 'noshow', breached: this.breached, total: this.total, structures: this.destroyed, ticks: this.tick,
      hash: this.hash, ...(fleet ? { fleet } : {}), used, downs: { raid: dr, def: dd },
    };
    this.fx.push({ type: 'note', text: reason === 'noshow' ? 'The raid was called off: nobody arrived.' : result === 'win' ? 'Every vault breached!'
      : result === 'partial' ? `${this.breached} of ${this.total} vaults breached.` : 'The vaults held.', kind: result === 'fail' ? 'bad' : 'good' });
  }

  private hashState(): void {
    let h = mix(this.hash, this.tick);
    for (const s of this.structs) h = mix(h, q(s.hp));
    for (const g of this.guards) {
      h = mix(h, q(g.x));
      h = mix(h, q(g.z));
      h = mix(h, q(g.hp));
    }
    for (const f of this.fighters) {
      h = mix(h, q(f.x));
      h = mix(h, q(f.z));
      h = mix(h, q(f.hp));
      h = mix(h, f.lives);
    }
    if (this.fleet) {
      for (const u of this.fleet.sim.units) {
        h = mix(h, u.idx);
        h = mix(h, q(u.x));
        h = mix(h, q(u.z));
        h = mix(h, q(u.hp));
      }
    }
    h = mix(h, this.breached);
    this.hash = h >>> 0;
  }

  // ---------------------------------------------------------------------------------------------- view
  phase(): 'approach' | 'lobby' | 'fight' | 'over' {
    if (this.outcome) return 'over';
    if (this.started()) return 'fight';
    return this.plan.live ? 'lobby' : 'approach';
  }

  drainFx(): RaidFx[] {
    const out = this.fx;
    this.fx = [];
    return out;
  }
}

/**
 * A simple fighter bot (tests, the headless e2e and the "auto" raid assist): raiders walk to the nearest standing
 * vault (taking down whatever stands in reach on the way), defenders go for the nearest raider; FIRE stays on, a heal
 * when low. Returns this tick's inputs, only what changed (the log stays sparse).
 */
export function botInputs(sim: RaidSim, side: Side, slot: number): RaidInput[] {
  const f = sim.fighterOf(side, slot);
  const sn = side === 'raid' ? 0 : 1;
  if (!f || !f.joined || f.out || sim.outcome) return [];
  const out: RaidInput[] = [];
  if (!f.fire) out.push([sim.tick, sn, slot, IN.FIRE, 1]);
  if (f.deadUntil >= 0) return out;
  if (f.kit.heal && f.heals < f.kit.heal.n && f.hp < f.hpMax * 0.35) out.push([sim.tick, sn, slot, IN.HEAL]);
  let tx: number | undefined;
  let tz: number | undefined;
  let stop = 0;
  if (side === 'raid') {
    let bd = Infinity;
    for (const s of sim.structs) {
      if (s.dead || !s.vault) continue;
      const d = Math.hypot(s.x - f.x, s.z - f.z);
      if (d < bd) {
        bd = d;
        tx = s.x;
        tz = s.z;
        stop = s.r + ATTACK_REACH * 0.6;
      }
    }
  } else {
    let bd = Infinity;
    for (const o of sim.fighters) {
      if (o.side === 'def' || !o.joined || o.out || o.deadUntil >= 0) continue;
      const d = Math.hypot(o.x - f.x, o.z - f.z);
      if (d < bd) {
        bd = d;
        tx = o.x;
        tz = o.z;
        stop = ATTACK_REACH * 0.6;
      }
    }
  }
  let mx = 0;
  let mz = 0;
  if (tx !== undefined && tz !== undefined) {
    const dx = tx - f.x;
    const dz = tz - f.z;
    const d = Math.hypot(dx, dz);
    if (d > stop) {
      mx = Math.round((dx / d) * 8);
      mz = Math.round((dz / d) * 8);
    }
  }
  if (mx !== Math.round(f.mx * 8) || mz !== Math.round(f.mz * 8)) out.push([sim.tick, sn, slot, IN.MOVE, mx, mz]);
  return out;
}

/** The arena-relevant part of a defender's home area, from its buildings (cells; watchtowers manned by a worker). */
export function arenaFromBuildings(db: GameDb, world: string, buildings: { id: string; world?: string; cx: number; cz: number; rot: number; lvl?: number; worker?: string | null }[],
  mechs: string[], sails: number): ArenaSnap {
  const out: SnapBuilding[] = [];
  for (const b of buildings) {
    const def = db.buildings.get(b.id);
    if (!def || def.kind === 'belt' || (b.world ?? world) !== world) continue;
    const [fw, fd] = footprint(def, b.rot);
    out.push({ id: b.id, x: b.cx + fw / 2, z: b.cz + fd / 2, r: b.rot, l: b.lvl ?? 1, ...(b.worker ? { m: 1 as const } : {}) });
  }
  return { v: 1, world, buildings: out, mechs: mechs.slice(0, 8), sails: Math.max(0, Math.floor(sails)) };
}
