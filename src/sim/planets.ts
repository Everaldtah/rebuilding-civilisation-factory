// The planets (Defs/Space/Planets): the nine bodies past the Moon and the Sun's Dyson yard, their gravity, hazards,
// propulsion and the compressed Hohmann travel times (data/planets.json `_derived`). The home worlds (Earth, the Moon)
// are Planets.HOME. Pure lookups: no state.
import { planets as planetsData, regions as regionsData } from '../data/index';
import type { RegionDeposit, RegionLandmark, RegionNodes } from '../data/types';
import type { World } from './world';

export interface PlanetHazard {
  id: string;
  name: string;
  /** damage per second */
  dps: number;
  zone: 'everywhere' | 'storm' | 'outdoors' | 'below_deck' | 'day_side' | 'night_side' | 'vents';
  /** carrying the item, or having the tech, keeps it off (an empty list in the data: nothing does) */
  protect: { item?: string; tech?: string } | [];
  /** storms: active for `length` s of every `every` s of the world clock */
  periodic?: { every: number; length: number };
  text: string;
}

export interface PlanetDef {
  id: string;
  name: string;
  body: string;
  kind: 'planet' | 'dwarf_planet' | 'moon_surface' | 'yard';
  arc: number;
  order: number;
  /** 1-based index into PROPULSION */
  propulsion: number;
  gravity: number;
  boss?: string;
  kit?: string;
  /** the store this world draws on (the Sun's yard keeps Mercury's) */
  storeAt?: string;
  offset: [number, number, number];
  landmarks: RegionLandmark[];
  deposits: RegionDeposit[];
  hazards: PlanetHazard[];
  terrain?: Record<string, unknown>;
  sky?: Record<string, unknown>;
  real?: { distanceAU?: number; [k: string]: unknown };
  story?: string;
  track?: string;
}

export interface Propulsion {
  id: string;
  name: string;
  tech: string;
  tier: number;
  engine: string;
  note?: string;
}

/** Defs/Regions WORLDS[id]: the generator's extras for a world. */
export interface WorldExtras {
  half: number;
  nodes: RegionNodes[];
  depositNear?: Record<string, string | { near: string; shore?: boolean }>;
  /** [x, z] local studs: geyser / vent plumes */
  plumes?: [number, number][];
  vents?: { item: string; size: number; color: string };
  terminator?: { at: number; axis: 'x' | 'z'; band: number };
  /** Mercury: deposits and node fields kept on the safe strip |x| < safeX */
  safeX?: number;
  /** platform worlds (Venus' cloud deck, the Sun's yard): decks over the void */
  platforms?: boolean;
  deck?: number;
  ambience?: string;
  colors?: Record<string, string> | [];
  mats?: Record<string, string> | [];
  apron?: { x: number; z: number; w: number; d: number };
}

const P = planetsData as unknown as {
  list: PlanetDef[];
  HOME: Record<string, { id: string; name: string; gravity: number; distanceAU: number; offset?: [number, number, number] }>;
  PROPULSION: Propulsion[];
  IMPORTS: Record<string, { from: string[]; item: string; use: string }[]>;
  _derived: { travel: Record<string, Record<string, number>>; routeTier: Record<string, Record<string, number>>; gravityOf: Record<string, number> };
};

/** The planets in order (Mars ... Pluto, then the Sun's yard). */
export const PLANETS: readonly PlanetDef[] = P.list;
export const PLANET_IDS: readonly string[] = P.list.map((p) => p.id);
export const PROPULSION: readonly Propulsion[] = P.PROPULSION;
export const IMPORTS = P.IMPORTS;
const byId = new Map(P.list.map((p) => [p.id, p]));

export function planetDef(id: string): PlanetDef | undefined {
  return byId.get(id);
}

export function isPlanet(id: string): boolean {
  return byId.has(id);
}

export function worldExtras(id: string): WorldExtras | undefined {
  return regionsData.WORLDS[id] as unknown as WorldExtras | undefined;
}

/** Earth | The Moon | a planet's name; else the id. */
export function worldName(w: World, id: string): string {
  if (id === w.db.data.config.WORLD) return 'Earth';
  const h = P.HOME[id];
  if (h) return h.name;
  return byId.get(id)?.name ?? id;
}

/** m/s^2 (Planets gravityOf; Earth 9.81). */
export function gravityOf(id: string): number {
  return P._derived.gravityOf[id] ?? 9.81;
}

/** AU from the Sun (Planets real.distanceAU; Earth and the Moon 1). */
export function distanceAU(id: string): number {
  const h = P.HOME[id];
  if (h) return h.distanceAU;
  return byId.get(id)?.real?.distanceAU ?? 1;
}

/** Planets.travel: the compressed Hohmann transfer, 30..300 s. */
export function travelTime(from: string, to: string): number {
  return P._derived.travel[from]?.[to] ?? 60;
}

/** Planets.routeTier: the drive a route between two worlds needs (the higher of the two). */
export function routeTier(a: string, b: string): number {
  return P._derived.routeTier[a]?.[b] ?? 1;
}

export function propulsionOf(id: string): Propulsion | undefined {
  const p = byId.get(id);
  return p ? P.PROPULSION[p.propulsion - 1] : undefined;
}

/** Planets.reachable: the home worlds always; a planet once its propulsion tech is researched. */
export function reachable(w: World, id: string): boolean {
  if (P.HOME[id] || id === w.db.data.config.WORLD) return true;
  const pr = propulsionOf(id);
  return !!pr && w.state.research.done[pr.tech] === true;
}

/** Planets storeAt: the store a world draws on. */
export function storeWorldOf(id: string): string {
  return byId.get(id)?.storeAt ?? id;
}

export function hazardsOf(id: string): readonly PlanetHazard[] {
  return byId.get(id)?.hazards ?? [];
}
