// The raid fleet (the Roblox edition's Defs/Fleet, Shared/FleetLogic, Services/Fleet and Services/FleetSim): the
// Hangar's loadout of Strike Squads, mechs and the Dawnhold Colossus for a Versus raid, the rocket tiers (Command
// Points), the hard caps, taking a fleet out of the Dawnhold and bringing it home (losses come back damaged; repair =
// a quarter of the recipe), and the light unit sim that fights a raid arena (spatial hash, counters, EMP stuns,
// staggered drops, piloting, the report).
//
// The source's fleet flies only with a Versus raid (another player's system), which this single-player edition does
// not have: the Hangar (view / load / repair / seen) and the stock rules are live; embark / disembark / settleHome and
// FleetRun are the raid's side, ported whole and driven by tests (a synthetic arena) until Versus exists.
//
// State: state.space.fleet (FleetState). Squads and spare mechs are items in Earth's store; docked mechs are Mech
// Bay hangar entries (state.combat.hangar). The sim is arena studs (x, z), not cells, and has no random draws.
import { cs } from './combat';
import { notify, homeWorld, type World } from './world';
import { storeAdd, storeCount, storeTake } from './inventory';
import { vehicleDef } from './mechs';
import { sp } from './space';
import type { FleetOut, FleetState, FleetUnitRef, HangarEntry, Result } from './types';

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = (error: string): Result<never> => ({ ok: false, error });

// ------------------------------------------------------------------------------------------------ Defs/Fleet
/** The flight is a cutscene in the source; the fleet is "in transit" this long before units drop. */
export const TRAVEL = { secs: 14, streakSecs: 5 };

/** Rocket tier = fleet capacity in Command Points; each tier is a late tech. Tier 3 alone lifts a Colossus. */
export const TIERS = [
  { tier: 1, cp: 4, tech: 'fleet_drop_pods', name: 'Drop Pod Rocket' },
  { tier: 2, cp: 8, tech: 'fleet_heavy_lift', name: 'Heavy-Lift Carrier' },
  { tier: 3, cp: 12, tech: 'fleet_titan_lift', name: 'Titan Lifter' },
] as const;

/** Hard per-raid caps whatever CP says. */
export const CAPS = { entities: 24, mechs: 2, colossus: 1, perId: 12, liveFactor: 0.6 };

export type UnitClass = 'squad' | 'mech' | 'colossus';

export interface FleetUnitDef {
  id: string;
  cls: UnitClass;
  cp: number;
  name: string;
  hp: number;
  armor: number;
  speed: number;
  range: number;
  aggro: number;
  dmg: number;
  cd: number;
  dtype: string;
  radius: number;
  bots?: number;
  minTier?: number;
  look: string;
  /** aim height above the deck (studs) */
  h: number;
}

type BaseUnit = Omit<FleetUnitDef, 'id' | 'name' | 'hp' | 'armor' | 'look' | 'h'> & { name?: string; hp?: number; armor?: number };

const BASE: Record<string, BaseUnit> = {
  strike_squad: { cls: 'squad', cp: 2, name: 'Strike Squad', bots: 5, hp: 1400, armor: 0.15, speed: 16, range: 45, aggro: 80, dmg: 24, cd: 1.0, dtype: 'kinetic', radius: 7 },
  atlas_frame: { cls: 'mech', cp: 4, speed: 12, range: 70, aggro: 110, dmg: 40, cd: 1.0, dtype: 'kinetic', radius: 9 },
  titan_ward: { cls: 'mech', cp: 4, speed: 10, range: 80, aggro: 115, dmg: 70, cd: 1.4, dtype: 'heat', radius: 11 },
  grapple_strider: { cls: 'mech', cp: 4, speed: 14, range: 75, aggro: 115, dmg: 55, cd: 1.1, dtype: 'kinetic', radius: 13 },
  tidebreaker: { cls: 'mech', cp: 4, speed: 12, range: 80, aggro: 115, dmg: 60, cd: 1.2, dtype: 'kinetic', radius: 12 },
  kingdom_colossus: { cls: 'colossus', cp: 12, minTier: 3, speed: 9, range: 110, aggro: 140, dmg: 160, cd: 1.6, dtype: 'kinetic', radius: 20 },
};

/** Deploy order (biggest first). */
export const ORDER = ['kingdom_colossus', 'titan_ward', 'tidebreaker', 'grapple_strider', 'atlas_frame', 'strike_squad'] as const;
/** AI mechs and the Colossus: this share of the machine's integrity. */
export const MECH_HP = 0.8;
const FALLBACK: Record<string, { hp: number; armor: number }> = { mech: { hp: 3000, armor: 0.35 }, colossus: { hp: 20000, armor: 0.5 } };
export const HEIGHT: Record<UnitClass, number> = { squad: 3, mech: 9, colossus: 22 };

/** A defence's damage type against a unit class. */
export const COUNTERS: Record<string, Record<UnitClass, number>> = {
  energy: { squad: 1.8, mech: 0.6, colossus: 0.5 },
  kinetic: { squad: 0.6, mech: 1.6, colossus: 2.0 },
  sonic: { squad: 1.5, mech: 0.8, colossus: 0.6 },
  emp: { squad: 1.0, mech: 1.0, colossus: 0.8 },
  heat: { squad: 1.0, mech: 1.0, colossus: 1.0 },
};
/** Seconds an EMP hit freezes a unit. */
export const STUN: Record<UnitClass, number> = { squad: 4, mech: 2, colossus: 1 };
export const VS = { turretVsUnit: 1.0, guardVsUnit: 1.0, unitVsPlayer: 0.3 };

export const SIM = {
  ticks: [0.15, 0.2, 0.3, 0.5], retarget: 1.0, cell: 64, maxNeighbors: 8, maxCandidates: 32, dropGap: 3, viewRadius: 1300,
  interp: 0.25, hitboxStep: 1.5, applyEvery: 0.45, recipientsEvery: 1,
};

/** The load governor's per-level share of the deploy cap and its texts (this edition's level is always 0). */
export const GOV = {
  concurrency: [1.0, 0.5, 0.34, 0],
  text: ['Server ready', 'Server busy: reinforcements staggered', 'Server strained: reinforcements staggered', 'Server at its limit: fleets stay home'],
};

/** A destroyed unit comes home damaged: repair = this share of its build recipe (no science kits or vehicles). */
export const REPAIR = 0.25;
/** A fleet whose raid never reported comes home intact after this many seconds. */
export const RECALL_AFTER = 7200;

const defCache = new WeakMap<object, Map<string, FleetUnitDef>>();

/** The units with their machine stats (Defs/Fleet: hp = machine hp x MECH_HP; armour, name and look from the machine). */
export function fleetUnits(w: World): Map<string, FleetUnitDef> {
  let m = defCache.get(w.db);
  if (m) return m;
  m = new Map();
  for (const id of ORDER) {
    const b = BASE[id]!;
    let name: string = b.name ?? id;
    let hp = b.hp ?? 0;
    let armor = b.armor ?? 0;
    let look: string = id;
    if (b.cls !== 'squad') {
      const v = vehicleDef(w, id);
      const fb = FALLBACK[b.cls]!;
      name = b.name ?? v?.name ?? id;
      hp = Math.floor((v?.hp ?? fb.hp) * MECH_HP);
      armor = v?.armor ?? fb.armor;
      look = v?.look ?? id;
    }
    m.set(id, { ...b, id, name, hp, armor, look, h: HEIGHT[b.cls] });
  }
  defCache.set(w.db, m);
  return m;
}

export function fleetUnit(w: World, id: string): FleetUnitDef | undefined {
  return fleetUnits(w).get(id);
}

// ------------------------------------------------------------------------------------------------ state
/** Services/Fleet fd(): the fleet's saved data (created on first use). */
export function fleetState(w: World): FleetState {
  const s = sp(w);
  const f = (s.fleet ??= { loadout: {}, damaged: {}, out: {} });
  f.loadout ??= {};
  f.damaged ??= {};
  f.out ??= {};
  return f;
}

function int(n: unknown, lo: number, hi: number): number {
  if (typeof n !== 'number' || Number.isNaN(n)) return lo;
  return Math.min(Math.max(Math.floor(n), lo), hi);
}

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

const simSecs = (w: World) => w.state.tick / w.db.hz;

// ------------------------------------------------------------------------------------------------ capacity
/** FleetLogic.tier: the highest fleet tier whose tech is done (0 = no fleet), its CP and its def. */
export function fleetTier(w: World): { tier: number; cp: number; def?: (typeof TIERS)[number] } {
  let best = 0;
  let cp = 0;
  let def: (typeof TIERS)[number] | undefined;
  for (const t of TIERS) {
    if (w.state.research.done[t.tech] && t.tier > best) {
      best = t.tier;
      cp = t.cp;
      def = t;
    }
  }
  return def ? { tier: best, cp, def } : { tier: best, cp };
}

export function tierCp(tier: number): number {
  return TIERS.find((t) => t.tier === tier)?.cp ?? 0;
}

// ------------------------------------------------------------------------------------------------ stock
export type FleetStock = Record<string, { store: number; hangar: number; total: number }>;

/** FleetLogic.stock: per unit, Earth's store plus ready hangar entries (docked in any Mech Bay: not out, not damaged). */
export function fleetStock(w: World): FleetStock {
  const home = homeWorld(w);
  const out: FleetStock = {};
  for (const id of ORDER) out[id] = { store: Math.max(0, Math.floor(storeCount(w, home, id))), hangar: 0, total: 0 };
  for (const list of Object.values(w.state.combat?.hangar ?? {})) {
    for (const e of list) {
      const o = out[e.id];
      if (o && !e.out && !e.damaged) o.hangar += 1;
    }
  }
  for (const o of Object.values(out)) o.total = o.store + o.hangar;
  return out;
}

export interface Validated {
  clean: Record<string, number>;
  cp: number;
  n: number;
  notes: string[];
}

/** FleetLogic.validate: a manifest { unit: n } cleaned against the tier, the hard caps and (optionally) stock. */
export function validate(w: World, manifest: unknown, stock: FleetStock | undefined, tier: number): Validated {
  const clean: Record<string, number> = {};
  const notes: string[] = [];
  const cpMax = tierCp(tier);
  let cp = 0;
  let n = 0;
  let mechs = 0;
  let colossus = 0;
  if (typeof manifest !== 'object' || manifest === null) return { clean, cp: 0, n: 0, notes };
  const m = manifest as Record<string, unknown>;
  const units = fleetUnits(w);
  for (const k of Object.keys(m)) if (!units.has(k)) notes.push(`unknown unit ${k}`);
  for (const id of ORDER) {
    const def = units.get(id)!;
    let want = int(m[id], 0, CAPS.perId);
    if (want > 0 && def.minTier && tier < def.minTier) {
      notes.push(`${def.name} needs fleet tier ${def.minTier}`);
      want = 0;
    }
    if (want > 0 && stock) {
      const have = stock[id]?.total ?? 0;
      if (have < want) {
        notes.push(`only ${have} ${def.name} ready`);
        want = have;
      }
    }
    let got = 0;
    for (let i = 0; i < want; i++) {
      if (n >= CAPS.entities) {
        notes.push('unit cap reached');
        break;
      }
      if (def.cls === 'colossus' && colossus >= CAPS.colossus) {
        notes.push('one Colossus per raid');
        break;
      }
      if (def.cls === 'mech' && mechs >= CAPS.mechs) {
        notes.push(`at most ${CAPS.mechs} mechs per raid`);
        break;
      }
      if (cp + def.cp > cpMax) {
        notes.push(`over the ${cpMax} CP of your rocket`);
        break;
      }
      cp += def.cp;
      n += 1;
      got += 1;
      if (def.cls === 'mech') mechs += 1;
      if (def.cls === 'colossus') colossus += 1;
    }
    if (got > 0) clean[id] = got;
  }
  return { clean, cp, n, notes };
}

/** FleetLogic.take: a clean manifest out of the Dawnhold, store items first, then ready hangar entries (fullest first). */
export function take(w: World, clean: Record<string, number>): FleetUnitRef[] {
  const home = homeWorld(w);
  const units: FleetUnitRef[] = [];
  const hangar = w.state.combat?.hangar;
  for (const id of ORDER) {
    let need = clean[id] ?? 0;
    while (need > 0 && storeCount(w, home, id) > 0) {
      storeTake(w, home, id, 1);
      units.push({ id, src: 'store', hp: 1 });
      need--;
    }
    if (need > 0 && hangar) {
      const pick: { bay: string; e: HangarEntry; hp: number; i: number }[] = [];
      for (const [bay, list] of Object.entries(hangar)) {
        list.forEach((e, i) => {
          if (e.id === id && !e.out && !e.damaged) pick.push({ bay, e, hp: e.hp ?? 1, i: i + 1 });
        });
      }
      pick.sort((a, b) => {
        if (a.hp !== b.hp) return b.hp - a.hp;
        const ka = `${a.bay}${a.i}`;
        const kb = `${b.bay}${b.i}`;
        return ka < kb ? -1 : ka > kb ? 1 : 0;
      });
      for (const x of pick) {
        if (need <= 0) break;
        const list = hangar[x.bay]!;
        const at = list.indexOf(x.e);
        if (at >= 0) {
          list.splice(at, 1);
          units.push({ id, src: 'hangar', bay: x.bay, world: x.e.world, hp: clamp(x.hp, 0.05, 1) });
          need--;
        }
      }
    }
  }
  return units;
}

/**
 * FleetLogic.restore: units home. lost (manifest indexes, 0-based) -> damaged (repair in the Hangar); the others go back
 * where they came from (store items to Earth's store, docked mechs to their bay with the hp they have left).
 */
export function restore(w: World, units: FleetUnitRef[], lost?: Set<number>, hp?: Map<number, number>): { back: number; gone: number } {
  const home = homeWorld(w);
  const f = fleetState(w);
  const known = fleetUnits(w);
  let back = 0;
  let gone = 0;
  units.forEach((u, i) => {
    if (!known.has(u.id)) return;
    if (lost?.has(i)) {
      f.damaged[u.id] = (f.damaged[u.id] ?? 0) + 1;
      gone++;
    } else if (u.src === 'hangar' && u.bay !== undefined) {
      const list = (cs(w).hangar[u.bay] ??= []);
      const left = hp?.get(i) ?? 1;
      list.push({ id: u.id, hp: clamp(Math.min(left, u.hp ?? 1), 0.05, 1), world: u.world ?? home });
      back++;
    } else {
      storeAdd(w, home, u.id, 1);
      back++;
    }
  });
  return { back, gone };
}

/** FleetLogic.repairCost: REPAIR of the unit's build recipe, without science kits or other vehicles. */
export function fleetRepairCost(w: World, id: string): Record<string, number> {
  const out: Record<string, number> = {};
  const r = w.db.data.recipes.find((x) => x.id === id);
  if (!r) return out;
  for (const [item, n] of Object.entries(r.ins)) {
    const cat = w.db.items.get(item)?.cat;
    if (cat !== 'science' && cat !== 'vehicle') out[item] = Math.max(1, Math.ceil(n * REPAIR));
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ the ticket + reports
export interface FleetTicket {
  v: 1;
  tier: number;
  owner: number;
  units: { id: string; hp: number }[];
}

/** FleetLogic.wire: the manifest a raid carries. */
export function wire(units: { id: string; hp?: number }[], tier: number, owner: number): FleetTicket {
  return { v: 1, tier, owner, units: units.map((u) => ({ id: u.id, hp: Math.floor(clamp(u.hp ?? 1, 0.05, 1) * 1000) / 1000 })) };
}

/** FleetLogic.sanitize: the defender's re-check of a ticket (known units, hp in range, the tier's CP and the caps). */
export function sanitize(w: World, t: unknown): { units?: { id: string; hp: number }[]; why?: string } {
  const x = t as Partial<FleetTicket> | null;
  if (typeof x !== 'object' || x === null || x.v !== 1 || !Array.isArray(x.units)) return { why: 'no manifest' };
  const tier = int(x.tier, 0, TIERS.length);
  const cpMax = tierCp(tier);
  const out: { id: string; hp: number }[] = [];
  let cp = 0;
  let mechs = 0;
  let colossus = 0;
  for (let i = 0; i < x.units.length; i++) {
    if (i + 1 > CAPS.entities) return { why: 'too many units' };
    const u = x.units[i] as { id?: unknown; hp?: unknown } | undefined;
    const def = typeof u?.id === 'string' ? fleetUnit(w, u.id) : undefined;
    if (!def) return { why: 'unknown unit' };
    if (def.minTier && tier < def.minTier) return { why: 'tier too low' };
    cp += def.cp;
    if (def.cls === 'mech') mechs++;
    if (def.cls === 'colossus') colossus++;
    let hp = typeof u!.hp === 'number' ? u!.hp : 1;
    if (Number.isNaN(hp)) hp = 1;
    out.push({ id: def.id, hp: clamp(hp, 0.05, 1) });
  }
  if (cp > cpMax) return { why: "over the tier's CP" };
  if (mechs > CAPS.mechs || colossus > CAPS.colossus) return { why: 'over the unit caps' };
  return { units: out };
}

/** FleetLogic.matchOut: the out-record holds every unit the ticket claims (same ids, in order). */
export function matchOut(units: { id: string }[], rec: FleetOut | undefined): boolean {
  if (!rec || rec.units.length !== units.length) return false;
  return units.every((u, i) => rec.units[i]?.id === u.id);
}

export interface FleetReport {
  v: 1;
  /** manifest indexes (0-based) lost */
  lost: number[];
  /** [index, hp fraction] of the damaged survivors */
  hp: [number, number][];
}

/** FleetLogic.report: a raid's fleet result, small and JSON-safe. */
export function report(lost: Set<number>, hp?: Map<number, number>): FleetReport {
  const l = [...lost].sort((a, b) => a - b);
  const h: [number, number][] = [];
  for (const [i, f] of hp ?? []) if (!lost.has(i) && f < 0.999) h.push([i, Math.floor(clamp(f, 0.05, 1) * 1000) / 1000]);
  h.sort((a, b) => a[0] - b[0]);
  return { v: 1, lost: l, hp: h };
}

/** FleetLogic.readReport. */
export function readReport(rep: unknown, n: number): { lost: Set<number>; hp: Map<number, number> } {
  const lost = new Set<number>();
  const hp = new Map<number, number>();
  const r = rep as Partial<FleetReport> | null;
  if (typeof r !== 'object' || r === null || r.v !== 1) return { lost, hp };
  for (const i of Array.isArray(r.lost) ? r.lost : []) {
    if (typeof i === 'number' && i >= 0 && i < n && i === Math.floor(i)) lost.add(i);
  }
  for (const e of Array.isArray(r.hp) ? r.hp : []) {
    if (Array.isArray(e) && typeof e[0] === 'number' && typeof e[1] === 'number' && e[0] >= 0 && e[0] < n) hp.set(Math.floor(e[0]), clamp(e[1], 0.05, 1));
  }
  return { lost, hp };
}

// ------------------------------------------------------------------------------------------------ deploy caps
export interface DeployCap {
  cp: number;
  entities: number;
  mechs: number;
  colossus: number;
  share: number;
}

/** FleetLogic.deployCap: how much of a fleet may be down at once (live raids get liveFactor; the governor scales it). */
export function deployCap(level: number, live: boolean, cp: number): DeployCap {
  const share = GOV.concurrency[clamp(level, 0, 3)]!;
  const f = live ? CAPS.liveFactor : 1;
  return {
    cp: Math.ceil(cp * f * share),
    entities: Math.floor(CAPS.entities * f * share),
    mechs: Math.floor(CAPS.mechs * f * share + 0.5),
    colossus: share > 0 ? CAPS.colossus : 0,
    share,
  };
}

/** FleetLogic.canDeploy: an empty deck always takes the next unit unless the governor refuses everything. */
export function canDeploy(cap: DeployCap, on: { n: number; cp: number; mechs: number; colossus: number }, def: FleetUnitDef): boolean {
  if (cap.share <= 0) return false;
  if (on.n <= 0) return true;
  if (on.n + 1 > Math.max(1, cap.entities)) return false;
  if (on.cp + def.cp > cap.cp) return false;
  if (def.cls === 'mech' && on.mechs + 1 > Math.max(1, cap.mechs)) return false;
  if (def.cls === 'colossus' && on.colossus + 1 > cap.colossus) return false;
  return true;
}

// ------------------------------------------------------------------------------------------------ spatial hash
interface Hash<T> {
  cell: number;
  b: Map<number, T[]>;
  used: number[];
  ops: number;
}

function hashNew<T>(cell: number): Hash<T> {
  return { cell, b: new Map(), used: [], ops: 0 };
}

const hkey = (cx: number, cz: number) => (cx + 32768) * 65536 + (cz + 32768);

function hashClear<T>(h: Hash<T>): void {
  for (const k of h.used) h.b.get(k)!.length = 0;
  h.used.length = 0;
}

function hashAdd<T>(h: Hash<T>, o: T, x: number, z: number): void {
  const k = hkey(Math.floor(x / h.cell), Math.floor(z / h.cell));
  let b = h.b.get(k);
  if (!b) {
    b = [];
    h.b.set(k, b);
  }
  if (b.length === 0) h.used.push(k);
  b.push(o);
}

/** FleetLogic.hashQuery: objects in the cells overlapping the square of half-size r round (x, z), at most `max`. */
function hashQuery<T>(h: Hash<T>, x: number, z: number, r: number, max: number, out: T[]): number {
  const c = h.cell;
  const x0 = Math.floor((x - r) / c);
  const x1 = Math.floor((x + r) / c);
  const z0 = Math.floor((z - r) / c);
  const z1 = Math.floor((z + r) / c);
  let n = 0;
  for (let cx = x0; cx <= x1; cx++) {
    for (let cz = z0; cz <= z1; cz++) {
      const b = h.b.get(hkey(cx, cz));
      if (!b) continue;
      for (const o of b) {
        out[n++] = o;
        if (n >= max) {
          h.ops += n;
          return n;
        }
      }
    }
  }
  h.ops += n;
  return n;
}

// ------------------------------------------------------------------------------------------------ the unit sim
export type TargetKind = 'vault' | 'turret' | 'defence' | 'guard' | 'player';

/** A thing in the raid arena units fight (the same object from tick to tick). */
export interface FleetTarget {
  key: string;
  kind: TargetKind;
  x: number;
  z: number;
  y?: number;
  r?: number;
  alive?: boolean;
}

/** A defender's guard: shoots the nearest unit when no raider is in its reach. */
export interface FleetGuard extends FleetTarget {
  range: number;
  cd?: number;
  dmg: number;
  dtype?: string;
  busy?: boolean;
  stunned?: boolean;
}

export interface FleetFrame {
  ready: boolean;
  targets: FleetTarget[];
  vaults?: FleetTarget[];
  guards?: FleetGuard[];
}

export interface SimUnit {
  id: number;
  idx: number;
  kind: string;
  def: FleetUnitDef;
  cls: UnitClass;
  x: number;
  z: number;
  hx: number;
  hz: number;
  hp: number;
  hpMax: number;
  next: number;
  target: FleetTarget | undefined;
  retarget: number;
  stunUntil: number;
  firing: boolean;
  tx: number;
  tz: number;
  ty: number;
  hitAt: number;
  piloted?: boolean;
  dead?: boolean;
}

export interface FleetSim {
  t: number;
  units: SimUnit[];
  byId: Map<number, SimUnit>;
  hashU: Hash<SimUnit>;
  hashT: Hash<FleetTarget>;
  ops: number;
  nextId: number;
  bound: number;
  scratchU: SimUnit[];
  scratchT: FleetTarget[];
}

export interface FleetShot {
  u: SimUnit;
  t: FleetTarget;
  dmg: number;
  dtype: string;
}

export function simNew(bound = 680): FleetSim {
  return {
    t: 0, units: [], byId: new Map(), hashU: hashNew(SIM.cell), hashT: hashNew(SIM.cell), ops: 0, nextId: 1, bound, scratchU: [], scratchT: [],
  };
}

/** Target preference by class (studs taken off the distance). */
const BONUS: Record<UnitClass, Record<TargetKind, number>> = {
  squad: { player: 30, guard: 25, turret: 15, defence: 10, vault: 0 },
  mech: { player: 25, guard: 20, turret: 20, defence: 10, vault: 0 },
  colossus: { player: 0, guard: 0, turret: 10, defence: 0, vault: 40 },
};

/** FleetLogic.simAdd: a unit enters the sim (idx = its manifest index; id = reuse an id). */
export function simAdd(w: World, sim: FleetSim, kind: string, x: number, z: number, hpFrac = 1, idx = 0, id?: number): SimUnit {
  const def = fleetUnit(w, kind)!;
  const uid = id ?? sim.nextId;
  if (id === undefined) sim.nextId = (sim.nextId % 250) + 1;
  const hpMax = def.hp;
  const u: SimUnit = {
    id: uid, idx, kind, def, cls: def.cls, x, z, hx: 0, hz: -1, hp: hpMax * clamp(hpFrac, 0.05, 1), hpMax, next: 0, target: undefined,
    retarget: 0, stunUntil: 0, firing: false, tx: 0, tz: 0, ty: 0, hitAt: -1,
  };
  sim.units.push(u);
  sim.byId.set(uid, u);
  return u;
}

export function simRemove(sim: FleetSim, u: SimUnit): void {
  const i = sim.units.indexOf(u);
  if (i >= 0) sim.units.splice(i, 1);
  if (sim.byId.get(u.id) === u) sim.byId.delete(u.id);
  u.dead = true;
}

export function counter(dtype: string | undefined, cls: UnitClass): number {
  return COUNTERS[dtype ?? 'kinetic']?.[cls] ?? 1;
}

/** FleetLogic.hitUnit: a defence's hit (its own scale): the class counter, the armour, an EMP stun. */
export function hitUnit(sim: FleetSim, u: SimUnit, n: number, dtype?: string): { dealt: number; died: boolean } {
  if (u.dead || u.hp <= 0 || !(n > 0)) return { dealt: 0, died: false };
  const dealt = n * counter(dtype, u.cls) * (1 - clamp(u.def.armor, 0, 0.9));
  u.hp -= dealt;
  u.hitAt = sim.t;
  if (dtype === 'emp') u.stunUntil = Math.max(u.stunUntil, sim.t + (STUN[u.cls] ?? 2));
  return { dealt, died: u.hp <= 0 };
}

/** FleetLogic.alive: the share of a squad's bots still standing (pooled hp); 1 for everything else. */
export function alive(u: SimUnit): number {
  if (u.cls !== 'squad') return 1;
  const bots = u.def.bots ?? 5;
  return Math.ceil(clamp(u.hp / u.hpMax, 0, 1) * bots) / bots;
}

const valid = (t: FleetTarget | undefined): t is FleetTarget => t !== undefined && t.alive !== false;

/** FleetLogic.simStep: target, move (separation, structures solid), fire. Returns the shots for the caller to apply. */
export function simStep(sim: FleetSim, dt: number, frame: FleetFrame): FleetShot[] {
  sim.t += dt;
  const now = sim.t;
  const hu = sim.hashU;
  const ht = sim.hashT;
  hashClear(hu);
  hashClear(ht);
  hu.ops = 0;
  ht.ops = 0;
  for (const t of frame.targets) hashAdd(ht, t, t.x, t.z);
  const units = sim.units;
  for (const u of units) hashAdd(hu, u, u.x, u.z);
  const shots: FleetShot[] = [];
  const B = sim.bound;
  const bufT = sim.scratchT;
  const bufU = sim.scratchU;
  for (const u of units) {
    sim.ops++;
    u.firing = false;
    const def = u.def;
    if (u.piloted || now < u.stunUntil) continue;
    const ux = u.x;
    const uz = u.z;
    let t = u.target;
    if (!valid(t) || now >= u.retarget) {
      u.retarget = now + SIM.retarget * (0.85 + ((u.id * 37) % 30) / 100);
      let best: FleetTarget | undefined;
      let bs = Infinity;
      const bonus = BONUS[u.cls] ?? BONUS.squad;
      const reach = def.aggro;
      const n = hashQuery(ht, ux, uz, reach + 20, SIM.maxCandidates, bufT);
      for (let i = 0; i < n; i++) {
        const c = bufT[i]!;
        if (c.alive === false) continue;
        const d = Math.hypot(c.x - ux, c.z - uz) - (c.r ?? 0);
        if (d <= reach) {
          const sc = d - (bonus[c.kind] ?? 0);
          if (sc < bs) {
            best = c;
            bs = sc;
          }
        }
      }
      if (!best) {
        for (const v of frame.vaults ?? []) {
          sim.ops++;
          if (v.alive === false) continue;
          const sc = (v.x - ux) ** 2 + (v.z - uz) ** 2;
          if (sc < bs) {
            best = v;
            bs = sc;
          }
        }
      }
      t = best;
      u.target = best;
    }
    // move: toward the target until in range; apart from nearby units; out of structures
    let mx = 0;
    let mz = 0;
    if (t) {
      const dx = t.x - ux;
      const dz = t.z - uz;
      const dist = Math.hypot(dx, dz);
      const stop = def.range * 0.85 + (t.r ?? 0);
      if (dist > stop && dist > 0.01) {
        mx = dx / dist;
        mz = dz / dist;
      }
      if (dist > 0.01) {
        u.hx = dx / dist;
        u.hz = dz / dist;
      }
    }
    let sx = 0;
    let sz = 0;
    const rad = def.radius;
    const nn = hashQuery(hu, ux, uz, rad * 2, SIM.maxNeighbors, bufU);
    for (let i = 0; i < nn; i++) {
      const o = bufU[i]!;
      if (o === u) continue;
      const dx = ux - o.x;
      const dz = uz - o.z;
      const want = rad + o.def.radius;
      const d2 = dx * dx + dz * dz;
      if (d2 > 1e-6) {
        if (d2 < want * want) {
          const d = Math.sqrt(d2);
          const push = (want - d) / want;
          sx += (dx / d) * push;
          sz += (dz / d) * push;
        }
      } else {
        sx += ((u.id % 7) - 3) * 0.1;
        sz += ((u.id % 5) - 2) * 0.1;
      }
    }
    const vx = mx + sx * 1.5;
    const vz = mz + sz * 1.5;
    const vl = Math.hypot(vx, vz);
    if (vl > 1e-3) {
      const step = def.speed * dt * Math.min(1, vl);
      let nx = ux + (vx / vl) * step;
      let nz = uz + (vz / vl) * step;
      const m = hashQuery(ht, nx, nz, rad + 16, 8, bufT);
      for (let i = 0; i < m; i++) {
        const c = bufT[i]!;
        if (c.kind === 'player' || c.kind === 'guard' || c.alive === false) continue;
        const dx = nx - c.x;
        const dz = nz - c.z;
        const want = rad * 0.6 + (c.r ?? 0);
        const d2 = dx * dx + dz * dz;
        if (d2 < want * want && d2 > 1e-6) {
          const d = Math.sqrt(d2);
          nx = c.x + (dx / d) * want;
          nz = c.z + (dz / d) * want;
        }
      }
      u.x = clamp(nx, -B, B);
      u.z = clamp(nz, -B, B);
    }
    if (t && now >= u.next) {
      const d = Math.hypot(t.x - u.x, t.z - u.z);
      if (d <= def.range + (t.r ?? 0)) {
        u.next = now + def.cd;
        u.firing = true;
        u.tx = t.x;
        u.tz = t.z;
        u.ty = t.y ?? 3;
        shots.push({ u, t, dmg: def.dmg * alive(u), dtype: def.dtype });
      }
    }
  }
  sim.ops += hu.ops + ht.ops;
  return shots;
}

// ------------------------------------------------------------------------------------------------ FleetSim: one raid's fleet
export interface FleetEnv {
  /** monotonic seconds */
  now(): number;
  /** the load governor's level 0..3 */
  level(): number;
  world(run: FleetRun): FleetFrame;
  /** apply n (players: already x VS.unitVsPlayer) to a target */
  shoot(t: FleetTarget, n: number, dtype: string, x: number, z: number): void;
}

export interface FleetRunOpts {
  live?: boolean;
  tier?: number;
  /** env.now() time the first drop may happen */
  startAt?: number;
  /** the drop pod (arena studs) */
  pod?: [number, number];
  bound?: number;
}

/**
 * Services/FleetSim Run: a raid's fleet, deployed from its pod a unit at a time (the first queued unit that fits the
 * deploy cap, SIM.dropGap apart), fighting through simStep, its damage summed per target and flushed every
 * SIM.applyEvery, guards with no raider in reach shooting the nearest unit, and a report at the end.
 */
export class FleetRun {
  readonly live: boolean;
  readonly tier: number;
  cp: number;
  readonly queue: number[] = [];
  readonly sim: FleetSim;
  readonly deployed = new Map<number, SimUnit>();
  readonly lost = new Set<number>();
  readonly hpLeft = new Map<number, number>();
  readonly startAt: number;
  nextDrop: number;
  readonly pod: [number, number];
  drops = 0;
  level = 0;
  held = false;
  ended = false;
  result: FleetReport | undefined;
  private readonly gnext = new Map<string, number>();
  private readonly pending = new Map<FleetTarget, Map<string, { n: number; x: number; z: number }>>();
  private nextFlush = 0;
  readonly stats = { ticks: 0, shots: 0, ops: 0, maxOps: 0, deployed: 0, refused: 0 };

  constructor(private readonly w: World, private readonly env: FleetEnv, readonly id: string, readonly units: { id: string; hp: number }[], opts: FleetRunOpts = {}) {
    this.live = opts.live === true;
    this.tier = opts.tier ?? 0;
    this.cp = tierCp(this.tier);
    units.forEach((u, i) => {
      this.queue.push(i);
      this.hpLeft.set(i, u.hp);
    });
    this.sim = simNew(opts.bound);
    this.startAt = opts.startAt ?? env.now();
    this.nextDrop = this.startAt;
    this.pod = opts.pod ?? [0, 560];
  }

  counts(): { n: number; cp: number; mechs: number; colossus: number; queued: number } {
    let n = 0;
    let cp = 0;
    let mechs = 0;
    let colossus = 0;
    for (const u of this.sim.units) {
      n++;
      cp += u.def.cp;
      if (u.cls === 'mech') mechs++;
      if (u.cls === 'colossus') colossus++;
    }
    return { n, cp, mechs, colossus, queued: this.queue.length };
  }

  /** A hit already scaled (a live raid's hitbox took it). */
  hurtRaw(u: SimUnit, n: number, stunFor?: number): void {
    if (this.ended || u.dead || !(n > 0)) return;
    u.hp -= n;
    u.hitAt = this.sim.t;
    if (stunFor && stunFor > 0) u.stunUntil = Math.max(u.stunUntil, this.sim.t + stunFor);
  }

  /** A defence's hit (its own scale: the counters and the armour apply). */
  hurt(u: SimUnit, n: number, dtype?: string): void {
    if (this.ended || u.dead) return;
    hitUnit(this.sim, u, n, dtype);
  }

  /** Units within r of (x, z) (a turret's candidates), from the last step's hash. */
  near(x: number, z: number, r: number, out: SimUnit[] = []): SimUnit[] {
    if (this.ended) return out;
    const buf = this.sim.scratchU;
    const n = hashQuery(this.sim.hashU, x, z, r + 24, SIM.maxCandidates, buf);
    for (let i = 0; i < n; i++) {
      const u = buf[i]!;
      if (u.dead || u.hp <= 0 || u.piloted) continue;
      const rr = r + u.def.radius;
      if ((u.x - x) ** 2 + (u.z - z) ** 2 <= rr * rr) out.push(u);
    }
    return out;
  }

  private dropSpot(): [number, number] {
    const k = this.drops++;
    const ring = 1 + Math.floor(k / 8);
    const a = ((k % 8) / 8) * 2 * Math.PI + ring * 0.4;
    return [this.pod[0] + Math.cos(a) * 14 * ring, this.pod[1] - 46 + Math.sin(a) * 10 * ring];
  }

  deploy(now: number, lvl: number): void {
    if (this.queue.length === 0 || now < this.nextDrop) return;
    const cap = deployCap(lvl, this.live, this.cp);
    if (cap.share <= 0) {
      if (!this.held) this.stats.refused++;
      this.held = true;
      return;
    }
    this.held = false;
    const c = this.counts();
    const qi = this.queue.findIndex((ix) => canDeploy(cap, c, fleetUnit(this.w, this.units[ix]!.id)!));
    if (qi < 0) return;
    const idx = this.queue.splice(qi, 1)[0]!;
    const m = this.units[idx]!;
    const [x, z] = this.dropSpot();
    const u = simAdd(this.w, this.sim, m.id, x, z, m.hp, idx);
    this.deployed.set(idx, u);
    this.stats.deployed++;
    this.nextDrop = now + SIM.dropGap * (lvl >= 1 ? 2 : 1);
  }

  /** A raider takes the controls of a mech: the sim stops driving it. */
  pilot(u: SimUnit): boolean {
    if (this.ended || u.dead || u.hp <= 0 || u.piloted || u.cls !== 'mech') return false;
    u.piloted = true;
    u.target = undefined;
    u.firing = false;
    return true;
  }

  /** Back to the AI where the machine stands, with the machine's hp (0 = wrecked: lost). */
  release(u: SimUnit, hpFrac: number, x?: number, z?: number): void {
    if (!u.piloted) return;
    u.piloted = false;
    u.target = undefined;
    u.retarget = 0;
    if (this.ended || u.dead) return;
    const b = this.sim.bound;
    if (typeof x === 'number' && typeof z === 'number' && !Number.isNaN(x) && !Number.isNaN(z)) {
      u.x = clamp(x, -b, b);
      u.z = clamp(z, -b, b);
    }
    const f = typeof hpFrac === 'number' && !Number.isNaN(hpFrac) ? clamp(hpFrac, 0, 1) : 0;
    u.hp = u.hpMax * f;
    if (u.hp <= 0) u.dead = true;
  }

  reap(): void {
    const sim = this.sim;
    for (let i = sim.units.length - 1; i >= 0; i--) {
      const u = sim.units[i]!;
      if (u.hp <= 0 || u.dead) {
        simRemove(sim, u);
        this.lost.add(u.idx);
        this.hpLeft.delete(u.idx);
        this.deployed.delete(u.idx);
      }
    }
  }

  private flush(): void {
    for (const [t, byType] of this.pending) {
      for (const [dtype, e] of byType) if (t.alive !== false) this.env.shoot(t, e.n, dtype, e.x, e.z);
    }
    this.pending.clear();
  }

  step(dt: number): void {
    if (this.ended) return;
    const env = this.env;
    const now = env.now();
    const lvl = env.level();
    this.level = lvl;
    const frame = env.world(this);
    this.reap();
    if (frame.ready && now >= this.startAt) this.deploy(now, lvl);
    const sim = this.sim;
    const before = sim.ops;
    for (const s of simStep(sim, dt, frame)) {
      const t = s.t;
      let n = s.dmg;
      if (t.kind === 'player') n *= VS.unitVsPlayer;
      let byType = this.pending.get(t);
      if (!byType) {
        byType = new Map();
        this.pending.set(t, byType);
      }
      const e = byType.get(s.dtype);
      if (e) e.n += n;
      else byType.set(s.dtype, { n, x: s.u.x, z: s.u.z });
      this.stats.shots++;
    }
    if (now >= this.nextFlush) {
      this.flush();
      this.nextFlush = now + SIM.applyEvery;
    }
    for (const g of frame.guards ?? []) {
      if (g.alive === false || g.busy || g.stunned || sim.t < (this.gnext.get(g.key) ?? 0)) continue;
      let best: SimUnit | undefined;
      let bd = Infinity;
      const buf = sim.scratchU;
      const n = hashQuery(sim.hashU, g.x, g.z, g.range + 20, SIM.maxCandidates, buf);
      for (let i = 0; i < n; i++) {
        const u = buf[i]!;
        if (u.dead || u.hp <= 0 || u.piloted) continue;
        const d = Math.hypot(u.x - g.x, u.z - g.z) - u.def.radius;
        if (d <= g.range && d < bd) {
          best = u;
          bd = d;
        }
      }
      if (best) {
        hitUnit(sim, best, g.dmg * VS.guardVsUnit, g.dtype);
        this.gnext.set(g.key, sim.t + Math.max(g.cd ?? 1, 0.5));
      }
    }
    this.reap();
    const ops = sim.ops - before;
    this.stats.ops = ops;
    this.stats.maxOps = Math.max(this.stats.maxOps, ops);
    this.stats.ticks++;
  }

  lostCount(): number {
    return this.lost.size;
  }

  /** Ends it once: units that fell are lost, the rest report their hp. */
  finish(): FleetReport {
    if (this.ended) return this.result!;
    this.reap();
    this.ended = true;
    for (const u of this.sim.units) {
      this.hpLeft.set(u.idx, clamp(u.hp / u.hpMax, 0.05, 1));
      u.dead = true;
    }
    this.flush();
    this.result = report(this.lost, this.hpLeft);
    this.sim.units.length = 0;
    this.sim.byId.clear();
    hashClear(this.sim.hashU);
    hashClear(this.sim.hashT);
    this.queue.length = 0;
    this.deployed.clear();
    this.gnext.clear();
    return this.result;
  }
}

// ------------------------------------------------------------------------------------------------ the raid's side
/**
 * Fleet.embark (the attacker's launch): the saved loadout, clamped to stock, tier and caps, taken out of the Dawnhold
 * into `out[raidId]`. Returns the ticket, or undefined (the raid launches without a fleet; never fails it).
 */
export function embark(w: World, raidId: string): FleetTicket | undefined {
  const { tier } = fleetTier(w);
  if (tier <= 0) return undefined;
  const f = fleetState(w);
  if (Object.keys(f.loadout).length === 0) return undefined;
  const { clean, n } = validate(w, f.loadout, fleetStock(w), tier);
  if (n <= 0) {
    notify(w, 'Your Hangar loadout has nothing ready to fly: the raid launches without a fleet.', 'info');
    return undefined;
  }
  const units = take(w, clean);
  if (units.length === 0) return undefined;
  f.out[raidId] = { units, t: simSecs(w), tier };
  return wire(units, tier, 0);
}

/**
 * Fleet settleHome: a raid's fleet home (rep = report, or undefined = all home intact). Consumes the out-record, so a
 * second call does nothing.
 */
export function settleHome(w: World, raidId: string, rep?: FleetReport): boolean {
  const f = fleetState(w);
  const rec = f.out[raidId];
  if (!rec) return false;
  delete f.out[raidId];
  const { lost, hp } = readReport(rep, rec.units.length);
  const { back, gone } = restore(w, rec.units, lost, hp);
  if (gone > 0) notify(w, `Your raid fleet is home: ${back} back, ${gone} destroyed. Repair them in the Hangar (Versus).`, 'bad');
  else if (back > 0 && rep !== undefined) notify(w, `Your raid fleet is home: all ${back} units back.`, 'good');
  return true;
}

/** Fleet.disembark: the launch failed or the trip was called off: everything goes back, untouched. */
export function disembark(w: World, raidId: string): void {
  settleHome(w, raidId, undefined);
}

/** Fleet upkeep (once a minute): fleets whose raid never reported come home intact after RECALL_AFTER. */
export function fleetUpkeep(w: World): void {
  const f = w.state.space?.fleet;
  if (!f?.out) return;
  const t = simSecs(w);
  for (const [id, rec] of Object.entries(f.out)) {
    if (t - (rec.t ?? 0) >= RECALL_AFTER) settleHome(w, id, undefined);
  }
}

// ------------------------------------------------------------------------------------------------ the Hangar (requests)
export interface FleetUnitRow {
  id: string;
  name: string;
  cls: UnitClass;
  cp: number;
  minTier?: number;
  hp: number;
  armor: number;
  bots?: number;
  ready: number;
  store: number;
  docked: number;
  damaged: number;
  repair: Record<string, number>;
  look: string;
}

export interface FleetView {
  tier: number;
  cp: number;
  tierName?: string;
  next?: { tier: number; cp: number; name: string; tech: string; techName: string };
  units: FleetUnitRow[];
  loadout: Record<string, number>;
  /** the loadout clamped to stock now */
  ready: Record<string, number>;
  used: number;
  count: number;
  out: number;
  owner: boolean;
  caps: { entities: number; mechs: number; colossus: number; live: number };
  liveCap: DeployCap;
  gov: { level: number; text: string; reason: string };
  repairShare: number;
  travel: number;
  seen: boolean;
  notes?: string[];
}

function unitRows(w: World): FleetUnitRow[] {
  const stock = fleetStock(w);
  const f = fleetState(w);
  return ORDER.map((id) => {
    const u = fleetUnit(w, id)!;
    const s = stock[id]!;
    return {
      id, name: u.name, cls: u.cls, cp: u.cp, ...(u.minTier ? { minTier: u.minTier } : {}), hp: u.hp, armor: u.armor,
      ...(u.bots ? { bots: u.bots } : {}), ready: s.total, store: s.store, docked: s.hangar, damaged: f.damaged[id] ?? 0,
      repair: fleetRepairCost(w, id), look: u.look,
    };
  });
}

/** Fleet view: the Hangar. */
export function fleetView(w: World): FleetView {
  const { tier, cp, def } = fleetTier(w);
  const f = fleetState(w);
  const { clean, cp: used, n } = validate(w, f.loadout, fleetStock(w), tier);
  const nxt = TIERS.find((t) => t.tier === tier + 1);
  return {
    tier, cp, ...(def ? { tierName: def.name } : {}),
    ...(nxt ? { next: { tier: nxt.tier, cp: nxt.cp, name: nxt.name, tech: nxt.tech, techName: w.db.techs.get(nxt.tech)?.name ?? nxt.tech } } : {}),
    units: unitRows(w), loadout: { ...f.loadout }, ready: clean, used, count: n, out: Object.keys(f.out).length, owner: true,
    caps: { entities: CAPS.entities, mechs: CAPS.mechs, colossus: CAPS.colossus, live: CAPS.liveFactor },
    liveCap: deployCap(0, true, cp), gov: { level: 0, text: GOV.text[0]!, reason: '' }, repairShare: REPAIR, travel: TRAVEL.secs,
    seen: f.seen === true,
  };
}

/** Fleet load: save the loadout (a plan, clamped to the tier and the caps now, to stock at launch). */
export function fleetLoad(w: World, manifest: unknown): Result<FleetView> {
  if (typeof manifest !== 'object' || manifest === null || Array.isArray(manifest)) return fail('Bad loadout');
  const { tier } = fleetTier(w);
  if (tier <= 0) return fail('Research Orbital Drop Pods to fly a fleet');
  const { clean, notes } = validate(w, manifest, undefined, tier);
  fleetState(w).loadout = clean;
  const v = fleetView(w);
  v.notes = notes;
  return ok(v);
}

/** Fleet repair: a destroyed unit back in Earth's store for a quarter of its recipe from Earth's store. */
export function fleetRepair(w: World, id: string): Result<FleetView> {
  const u = typeof id === 'string' ? fleetUnit(w, id) : undefined;
  if (!u) return fail('Unknown unit');
  const f = fleetState(w);
  if ((f.damaged[id] ?? 0) <= 0) return fail('Nothing to repair');
  const home = homeWorld(w);
  const cost = fleetRepairCost(w, id);
  for (const [item, n] of Object.entries(cost)) {
    if (storeCount(w, home, item) < n) return fail(`Needs ${n} ${w.db.items.get(item)?.name ?? item} in Earth's storehouse`);
  }
  for (const [item, n] of Object.entries(cost)) storeTake(w, home, item, n);
  f.damaged[id]! -= 1;
  if (f.damaged[id]! <= 0) delete f.damaged[id];
  storeAdd(w, home, id, 1);
  notify(w, `${u.name} repaired: back in Earth's storehouse.`, 'good');
  return ok(fleetView(w));
}

/** Fleet seen: the Hangar was opened. */
export function fleetSeen(w: World): Result<null> {
  fleetState(w).seen = true;
  return ok(null);
}
