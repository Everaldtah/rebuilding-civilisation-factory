// The Stellar Observatory (Services/Observatory): look across the galaxy at the other Dawnholds' solar systems. In the
// source it reads the Versus power list and the systems' published scopes and outlines; with no other players (Studio)
// it runs on VersusStore's mocks and Services/VersusSim's twelve rival systems, made from THIS kingdom: copies named
// Defs/Versus SIM_NAMES, 0-30% of the research dropped, stores scaled x0.3..1.5, random Stellar Upgrades, rival 1
// "online". This edition keeps that single-player path for the Observatory (other players' systems are found in the
// Versus window's Galaxy, K: versus.ts), deterministic:
//   galaxy(w)            every system, most powerful first: name ("Commander <first word>"), Dawnhold name, power
//                        (VersusLogic.power: 5 + min(arc, 20) per tech, 3 per building level above 1 up to 900, 25 per
//                        Stellar Upgrade level), worlds, crew online, status; your own system first-class ("mine")
//   scope(w, token, at?) one system on one world: its base outline (buildings as blocks coloured by kind, at most 300),
//                        its crew, worlds to switch between, status and activity
//   setObsPrivacy(w, on) hide your system from the Observatory
// Port: the rivals are drawn from a seed kept in the save and re-derived from the kingdom on every look (each tech and
// building is kept or dropped by a hash, so they grow with you instead of being snapshots); their base outlines are the
// kept buildings (the source's Studio rivals publish none); visiting a system in person is "Later" (the source
// teleports to that system's live server as a spectator).
import { footprint } from './db';
import { seedRng } from './rng';
import { sp } from './space';
import { sortWorlds } from './spaceops';
import type { ObservatoryState, Result } from './types';
import { def, planetOf, type World } from './world';
import { worldName } from './planets';

/** Defs/Versus SIM_NAMES: the simulated rival systems (original names) */
export const SIM_NAMES = [
  'Cinder Reach', 'Vela Drift', 'Hollow Lantern', 'Quartz Meridian', 'Ember Coil', 'Tidelock Expanse',
  'Pale Gate', 'Saltglass Rim', 'North Ember Arc', 'Glimmerfold', 'Basalt Choir', 'Lumen Shoal',
] as const;
/** Defs/Versus POWER */
const POWER = { techBase: 5, arcCap: 20, perBuildingLvl: 3, buildingCap: 900, perUpgrade: 25 };
/** Defs/Versus UPGRADES (id, max): rivals roll random levels (VersusSim seed) */
const UPGRADES: readonly [string, number][] = [
  ['turret_calibration', 10], ['bulwark_plating', 10], ['vault_seals', 10], ['strike_doctrine', 10], ['sentinel_bay', 6], ['long_range_scanners', 6],
];
/** Observatory CODE: outline colours by building kind */
const CODE: Record<string, number> = { machine: 1, generator: 2, belt: 3, special: 4, lab: 5, storehouse: 6, platform: 7, extractor: 8, hub: 9, chest: 10 };
const MAX_OUTLINE = 300;

export type ObsStatus = 'under attack' | 'raiding' | 'in space' | 'building' | 'online' | 'offline';

export interface SystemRow {
  token: string;
  name: string;
  kname: string;
  power: number;
  worlds: number;
  online: boolean;
  players: number;
  status: ObsStatus;
  act: string[];
  mine: boolean;
  /** visiting in person: a later update */
  visit: false;
}

export interface ScopeView {
  token: string;
  name: string;
  kname: string;
  power: number;
  world: string;
  worldName: string;
  worlds: string[];
  /** crew on this world (cells) */
  players: [number, number][];
  crew: number;
  act: string[];
  online: boolean;
  /** [cx, cz, w, d, code] per building (code: Observatory CODE by kind) */
  buildings: [number, number, number, number, number][];
  status: ObsStatus;
  mine: boolean;
  visit: false;
}

export function obsState(w: World): ObservatoryState {
  const s = sp(w);
  s.obs ??= { seed: seedRng((w.state.rng ^ 0x1b873593) >>> 0) };
  return s.obs;
}

/** A uniform number in [0, 1) from the seed and a key (FNV-1a + a mulberry32 finish). */
function hash01(seed: number, key: string): number {
  let h = (0x811c9dc5 ^ seed) >>> 0;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 0x01000193) >>> 0;
  let t = (h + 0x6d2b79f5) >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

interface Rival {
  i: number;
  name: string;
  drop: number;
  scale: number;
  upgrades: number;
}

function rival(w: World, i: number): Rival {
  const seed = obsState(w).seed;
  const r = (k: string) => hash01(seed, `${i}:${k}`);
  let upgrades = 0;
  for (const [id, max] of UPGRADES) if (r(`up:${id}`) < 0.5) upgrades += 1 + Math.floor(r(`lv:${id}`) * Math.min(max, 5));
  return { i, name: SIM_NAMES[i - 1]!, drop: r('drop') * 0.3, scale: 0.3 + r('scale') * 1.2, upgrades };
}

/** VersusLogic.power over a kept set of techs and buildings. */
function powerOf(w: World, techs: string[], levels: number[], upgrades: number): number {
  let p = 0;
  for (const id of techs) {
    const t = w.db.techs.get(id);
    if (t) p += POWER.techBase + Math.min(t.arc ?? 1, POWER.arcCap);
  }
  let lv = 0;
  for (const l of levels) if (l > 1) lv += (l - 1) * POWER.perBuildingLvl;
  p += Math.min(lv, POWER.buildingCap);
  p += upgrades * POWER.perUpgrade;
  return Math.floor(p);
}

function keptTechs(w: World, rv?: Rival): string[] {
  const seed = obsState(w).seed;
  return Object.keys(w.state.research.done).sort().filter((id) => !rv || hash01(seed, `${rv.i}:t:${id}`) >= rv.drop);
}

function keptBuildings(w: World, rv?: Rival): typeof w.state.buildings {
  const seed = obsState(w).seed;
  return w.state.buildings.filter((b) => !rv || hash01(seed, `${rv.i}:b:${b.uid}`) >= rv.drop);
}

/** card.worlds: store worlds holding something (scaled for a rival). */
function worldsOf(w: World, rv?: Rival): string[] {
  const out: string[] = [];
  for (const [k, st] of Object.entries(w.state.stores)) {
    let n = 0;
    for (const c of Object.values(st)) n += rv ? Math.max(0, Math.floor(c * rv.scale)) : c;
    if (n > 0) out.push(k);
  }
  return sortWorlds(w, out);
}

function myActivity(w: World): string[] {
  return w.state.voyage ? ['in space'] : [];
}

function myStatus(w: World): ObsStatus {
  return w.state.voyage ? 'in space' : 'online';
}

function myName(): string {
  return 'Your Dawnhold';
}

function row(w: World, rv?: Rival): SystemRow {
  const kept = keptBuildings(w, rv);
  const power = powerOf(w, keptTechs(w, rv), kept.map((b) => b.lvl), rv?.upgrades ?? 0);
  if (!rv) {
    return { token: 'me', name: 'You', kname: myName(), power, worlds: worldsOf(w).length, online: true, players: 1, status: myStatus(w),
      act: myActivity(w), mine: true, visit: false };
  }
  const online = rv.i === 1;
  return { token: `sys${rv.i}`, name: `Commander ${rv.name.split(' ')[0]}`, kname: rv.name, power, worlds: worldsOf(w, rv).length, online,
    players: 0, status: online ? 'online' : 'offline', act: [], mine: false, visit: false };
}

/** Observatory "galaxy": every visible system, most powerful first (VS_Power_v1 order). */
export function galaxy(w: World): { rows: SystemRow[]; private: boolean } {
  const rows = [row(w)];
  for (let i = 1; i <= SIM_NAMES.length; i++) rows.push(row(w, rival(w, i)));
  rows.sort((a, b) => b.power - a.power || (a.token < b.token ? -1 : a.token > b.token ? 1 : 0));
  return { rows, private: w.state.space?.obs?.private === true };
}

/** Observatory "scope": a system's base outline on one world (default: where its crew is, else its first world). */
export function scope(w: World, token: string, at?: string): Result<ScopeView> {
  let rv: Rival | undefined;
  if (token !== 'me') {
    const i = /^sys(\d+)$/.exec(token) ? Number(token.slice(3)) : NaN;
    if (!(i >= 1 && i <= SIM_NAMES.length)) return { ok: false, error: 'Pick a system from the galaxy map again' };
    rv = rival(w, i);
  }
  const r = row(w, rv);
  const worlds = worldsOf(w, rv);
  let world = at && worlds.includes(at) ? at : undefined;
  const here = planetOf(w, w.state.player.world);
  if (!world && !rv) world = here;
  world ??= worlds[0] ?? w.db.data.config.WORLD;
  if (!worlds.includes(world)) worlds.unshift(world);
  const buildings: ScopeView['buildings'] = [];
  for (const b of keptBuildings(w, rv)) {
    if (planetOf(w, b.world) !== world || buildings.length >= MAX_OUTLINE) continue;
    const d = def(w, b);
    const [fw, fd] = footprint(d, b.rot);
    buildings.push([b.cx, b.cz, fw, fd, CODE[d.kind] ?? 0]);
  }
  const players: [number, number][] = !rv && here === world ? [[Math.floor(w.state.player.x), Math.floor(w.state.player.z)]] : [];
  return {
    ok: true,
    value: { token: r.token, name: r.name, kname: r.kname, power: r.power, world, worldName: worldName(w, world), worlds, players, crew: r.players,
      act: r.act, online: r.online, buildings, status: r.status, mine: r.mine, visit: false },
  };
}

/** Observatory "privacy": hide this system from every Observatory (single player: the owner is the player). */
export function setObsPrivacy(w: World, on: boolean): Result<boolean> {
  obsState(w).private = on === true;
  return { ok: true, value: on === true };
}
