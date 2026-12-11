// Areas: the settlement maps the player can be on. The home area (Config.WORLD, "earth") is the Dawnhold's map
// (state.map); every other Earth region (Defs/Regions list) and the Moon (Regions.MOON + WORLDS.moon) gets its own map,
// generated on the first visit from the region's data (seeded, deterministic) and kept in the save.
//
// The planets (Defs/Space/Planets) are areas too, each its own world (planetmap.ts generates them).
//
// Invariant: state.map / state.nodes are the map of the area the player is in (player.world). The others wait in
// state.areas. Buildings carry their area in `world`; stores are per planet (storeKey): every Earth region shares the
// Earth store as in the source, the Moon has its own.
//
// Port scale: a region's square (2 x half studs, 1280-2000) is drawn on AREA_CELLS cells, so its landmarks, deposits
// and node fields sit where the source puts them, closer together (docs/SIM.md "Areas").
import { regions as regionsData } from '../data/index';
import type { RegionDef, RegionDeposit, RegionLandmark, RegionNodes } from '../data/types';
import { encodeMap, type MapSpec } from './map';
import { generatePlanetMap } from './planetmap';
import { isPlanet, PLANETS, worldExtras } from './planets';
import { rand, seedRng } from './rng';
import type { BuildingState, MapState, NodeState } from './types';
import { homeWorld, type World } from './world';

export const AREA_CELLS = 128;
/** the Moon: its id as a world and an area */
export const MOON = 'moon';

/** salvage left by the Custodian's relays on the Moon (Services/Projects WRECK_LOOT, in order) */
export const WRECK_LOOT: readonly Record<string, number>[] = [
  { aluminium: 24 }, { steel_plate: 20 }, { integrated_circuit: 6 }, { electronic_circuit: 12 }, { battery: 6 },
  { aluminium: 18 }, { steel_plate: 16 }, { integrated_circuit: 4 },
];
export const WRECK_KIND = 'relay_wreck';

export interface AreaInfo {
  id: string;
  name: string;
  /** the planet (store, launch, sky): earth | moon */
  planet: string;
  /** Regions id ('japan' for the home area) */
  region: string;
  /** half the square, studs (cell scale = 2 * half / AREA_CELLS) */
  half: number;
  /** the square's centre in sea studs (Earth) */
  offset: [number, number, number];
  def?: RegionDef;
}

export interface AreaLandmark {
  id: string;
  name: string;
  cx: number;
  cz: number;
  /** cells */
  r: number;
}

let infoCache: Map<string, AreaInfo> | undefined;

/** Every area: the home area first, then the Earth regions in Regions.ORDER, then the Moon. */
export function areaInfos(home = 'earth'): Map<string, AreaInfo> {
  if (infoCache && infoCache.has(home)) return infoCache;
  const m = new Map<string, AreaInfo>();
  for (const id of regionsData.ORDER) {
    const def = regionsData.list.find((r) => r.id === id);
    if (!def) continue;
    const aid = id === 'japan' ? home : id;
    m.set(aid, { id: aid, name: def.name, planet: home, region: id, half: def.half, offset: def.offset, def });
  }
  const M = regionsData.MOON;
  m.set(MOON, { id: MOON, name: M.name, planet: MOON, region: MOON, half: Number(regionsData.WORLDS[MOON]?.half ?? 1000), offset: M.offset });
  // the planets and the Sun's yard (Defs/Space/Planets + Regions WORLDS): each its own world and store
  for (const p of PLANETS) {
    const wx = worldExtras(p.id);
    if (wx) m.set(p.id, { id: p.id, name: p.name, planet: p.id, region: p.id, half: wx.half, offset: p.offset });
  }
  infoCache = m;
  return m;
}

export function areaInfo(w: World, id: string): AreaInfo | undefined {
  return areaInfos(homeWorld(w)).get(id);
}

/** The area a Regions id is (japan -> the home area). */
export function areaOfRegion(w: World, region: string): string {
  return region === 'japan' ? homeWorld(w) : region;
}

/** The Regions id of an area (the home area -> japan). */
export function regionOfArea(w: World, area: string): string {
  return area === homeWorld(w) ? 'japan' : area;
}

/** rt.areaPlanet for planetOf (world.ts): Earth regions are on the home world. */
export function initAreaPlanets(w: World): void {
  const m = new Map<string, string>();
  for (const a of areaInfos(homeWorld(w)).values()) m.set(a.id, a.planet);
  w.rt.areaPlanet = m;
}

// ------------------------------------------------------------------------------------------------ maps
/** The map of an area (undefined: never visited, not generated yet). */
export function areaMap(w: World, area: string): MapState | undefined {
  if (area === w.state.player.world) return w.state.map;
  return w.state.areas?.[area]?.map;
}

export function areaNodes(w: World, area: string): NodeState[] {
  if (area === w.state.player.world) return w.state.nodes;
  return w.state.areas?.[area]?.nodes ?? [];
}

/**
 * Port addition (the Guide): the areas where an item can be gathered, in areaInfos order: a visited area with a node of
 * it left (the home area too), else an unvisited one whose node lists (Regions / WORLDS) have it.
 */
export function areasWithItem(w: World, item: string): string[] {
  const out: string[] = [];
  const home = homeWorld(w);
  for (const a of areaInfos(home).values()) {
    if (a.id === home || areaMap(w, a.id)) {
      if (areaNodes(w, a.id).some((n) => n.item === item && n.left > 0)) out.push(a.id);
      continue;
    }
    const specs = isPlanet(a.id) ? worldExtras(a.id)?.nodes ?? [] : a.id === MOON ? regionsData.WORLDS[MOON]?.nodes ?? [] : a.def?.nodes ?? [];
    if (specs.some((sp) => sp.item === item)) out.push(a.id);
  }
  return out;
}

/** Cell <-> local studs of an area (the square spans AREA_CELLS cells; the home map keeps its own size). */
export function studsPerCell(w: World, area: string): number {
  const a = areaInfo(w, area);
  if (!a || area === homeWorld(w)) return w.db.data.config.CELL;
  return (2 * a.half) / AREA_CELLS;
}

export function localToCell(w: World, area: string, x: number, z: number): [number, number] {
  const a = areaInfo(w, area)!;
  const k = AREA_CELLS / (2 * a.half);
  return [Math.floor((x + a.half) * k), Math.floor((z + a.half) * k)];
}

/** Landmarks of an area in its cells (the home area keeps the combat stand-in sites: statues.ts). */
export function areaLandmarks(w: World, area: string): AreaLandmark[] {
  const a = areaInfo(w, area);
  if (!a || area === homeWorld(w)) return [];
  const list: RegionLandmark[] = landmarkList(area, a);
  const k = AREA_CELLS / (2 * a.half);
  return list.map((l) => {
    const [cx, cz] = localToCell(w, area, l.pos[0], l.pos[2]);
    return { id: l.id, name: l.name, cx: cx + 0.5, cz: cz + 0.5, r: Math.max(3, (l.radius ?? 45) * k) };
  });
}

function landmarkList(area: string, a: AreaInfo): RegionLandmark[] {
  if (area === MOON) return regionsData.MOON.landmarks;
  if (isPlanet(area)) return PLANETS.find((p) => p.id === area)?.landmarks ?? [];
  return a.def?.landmarks ?? [];
}

/** Where a traveller arrives: the dock / port (by sea), else the spawn point, on land. Cells. */
export function arrivalCell(w: World, area: string, by: 'sea' | 'land' = 'land'): [number, number] {
  const M = areaMap(w, area);
  if (area === homeWorld(w) || !M) {
    // the home map: by the storehouse (the harbour is the sea along the east edge)
    const st = w.state.buildings.find((b) => b.world === area && b.id === 'storehouse');
    if (st) return [st.cx + 1.5, st.cz + 4.5];
    return [(M?.width ?? 96) / 2, (M?.height ?? 96) / 2];
  }
  const a = areaInfo(w, area)!;
  let p: [number, number] = [0, 0];
  if (area === MOON) {
    p = [0, 0];
  } else if (isPlanet(area)) {
    // the landing site (the platform worlds: the hub deck's spawn, 50 studs south of its centre)
    p = worldExtras(area)?.platforms ? [0, 50] : [0, 0];
  } else if (by === 'sea' && (a.def?.dock || a.def?.port)) {
    const d = (a.def.dock ?? a.def.port)!;
    p = [d[0], d[1]];
  } else if (a.def?.spawn) {
    p = a.def.spawn;
  }
  const [cx, cz] = localToCell(w, area, p[0], p[1]);
  return nearestLand(M, cx, cz);
}

function nearestLand(M: MapState, cx: number, cz: number): [number, number] {
  const water = (x: number, z: number) => (M.tileTypes[M.tiles[z * M.width + x] ?? 0] ?? 'water').startsWith('water');
  for (let r = 0; r < Math.max(M.width, M.height); r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const x = Math.min(Math.max(cx + dx, 1), M.width - 2);
        const z = Math.min(Math.max(cz + dz, 1), M.height - 2);
        if (!water(x, z)) return [x + 0.5, z + 0.5];
      }
    }
  }
  return [M.width / 2, M.height / 2];
}

/** Node kinds the area maps add (Regions node specs): kind -> item, amount per node. */
const NODE_AMOUNT: Record<string, number> = {
  tree: 6, rock: 6, fiber: 4, berries: 5, grapes: 5, clay: 8, sand: 8, shells: 5, fish: 4, sulfur: 5, salt: 6, cotton: 5,
  corn: 5, rubber: 5, bauxite: 6, quartz: 4, titanium: 5, platinum: 4, iron_sand: 8, boulder: 8, blacksand: 6, ice: 6,
};

function nodeKindOf(spec: RegionNodes): string {
  if (spec.kind) return spec.kind;
  return spec.look; // the Moon's lists name the look only (boulder, blacksand, ice)
}

/** A region's map, seeded from the world's seed and the area id. */
export function generateArea(w: World, area: string): { spec: MapSpec; amounts: Map<number, number>; items?: Map<number, string> } {
  const a = areaInfo(w, area);
  if (!a) throw new Error(`unknown area ${area}`);
  if (isPlanet(area)) return generatePlanetMap(area, AREA_CELLS);
  const N = AREA_CELLS;
  let seed = 7;
  for (const ch of area) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
  const st = { rng: seedRng(seed) };
  const r = () => rand(st);
  const k = N / (2 * a.half);
  const toCell = (x: number, z: number): [number, number] => [(x + a.half) * k, (z + a.half) * k];
  const cells: string[][] = [];
  const moon = area === MOON;
  const chart = a.def?.chart;
  const landAt = (cx: number, cz: number): boolean => {
    if (moon || !chart) return true;
    const x = (cx + 0.5) / k - a.half;
    const z = (cz + 0.5) / k - a.half;
    for (const [x0, z0, x1, z1] of chart.land ?? []) if (x >= x0 && x <= x1 && z >= z0 && z <= z1) return true;
    for (const [ix, iz, ir] of chart.isles ?? []) {
      // isles: a wobbly coast so the island is not a perfect disc
      const ang = Math.atan2(z - iz, x - ix);
      const wob = 1 + 0.06 * Math.sin(ang * 5 + seed) + 0.04 * Math.sin(ang * 9 + seed * 0.3);
      if (Math.hypot(x - ix, z - iz) <= ir * wob) return true;
    }
    return false;
  };
  for (let cz = 0; cz < N; cz++) for (let cx = 0; cx < N; cx++) cells.push([landAt(cx, cz) ? 'ground' : 'water']);
  const tags = (cx: number, cz: number) => cells[cz * N + cx]!;
  const inside = (cx: number, cz: number) => cx >= 0 && cz >= 0 && cx < N && cz < N;
  const isLand = (cx: number, cz: number) => inside(cx, cz) && tags(cx, cz)[0] === 'ground';
  const lm = new Map<string, [number, number]>();
  const lmList: RegionLandmark[] = moon ? regionsData.MOON.landmarks : a.def?.landmarks ?? [];
  for (const l of lmList) lm.set(l.id, toCell(l.pos[0], l.pos[2]));
  const centre = (near: string | undefined, spread: number | undefined): [number, number] => {
    const base = near ? lm.get(near) : undefined;
    const sp = Math.max(4, (spread ?? (base ? 60 : a.half * 0.7)) * k);
    const [bx, bz] = base ?? [N / 2, N / 2];
    for (let tries = 0; tries < 40; tries++) {
      const x = Math.floor(bx + (r() * 2 - 1) * sp);
      const z = Math.floor(bz + (r() * 2 - 1) * sp);
      if (isLand(x, z)) return [x, z];
    }
    return [Math.floor(bx), Math.floor(bz)];
  };
  // forest and brush patches (trees and fibre stand on them, extractors that need forest / brush find them)
  for (let i = 0; i < 10; i++) {
    const [x0, z0] = centre(undefined, undefined);
    const rad = 3 + r() * 5;
    const tag = i % 3 === 2 ? 'brush' : 'forest';
    if (moon) break;
    for (let cz = Math.floor(z0 - rad); cz <= z0 + rad; cz++) {
      for (let cx = Math.floor(x0 - rad); cx <= x0 + rad; cx++) {
        if (isLand(cx, cz) && Math.hypot(cx - x0, cz - z0) <= rad && tags(cx, cz).length === 1) tags(cx, cz).push(tag);
      }
    }
  }
  // deposits (extractor patches)
  const deposits: RegionDeposit[] = moon ? regionsData.MOON.deposits : a.def?.deposits ?? [];
  const depNear = moon ? (regionsData.WORLDS[MOON]?.['depositNear'] as Record<string, string> | undefined) : undefined;
  for (const d of deposits) {
    for (let i = 0; i < d.count; i++) {
      const [x0, z0] = centre(d.near ?? depNear?.[d.item], d.spread || undefined);
      const rad = Math.max(2.5, Math.min(5, (d.size / 4) * 0.45));
      for (let cz = Math.floor(z0 - rad - 1); cz <= z0 + rad + 1; cz++) {
        for (let cx = Math.floor(x0 - rad - 1); cx <= x0 + rad + 1; cx++) {
          if (!isLand(cx, cz) || Math.hypot(cx - x0, cz - z0) > rad + (r() - 0.5)) continue;
          const t = tags(cx, cz);
          if (!t.some((x) => x.startsWith('deposit:'))) t.push(`deposit:${d.item}`);
        }
      }
    }
  }
  // nodes
  const nodes: MapSpec['nodes'] = [];
  const amounts = new Map<number, number>();
  const taken = new Set<number>();
  const place = (kind: string, x: number, z: number, amount: number): boolean => {
    if (!inside(x, z) || taken.has(z * N + x)) return false;
    const water = tags(x, z)[0] === 'water';
    if (water !== (kind === 'fish')) return false;
    if (kind === 'fish') {
      // fish: water next to land
      let shore = false;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) if (isLand(x + dx, z + dz)) shore = true;
      if (!shore) return false;
    }
    taken.add(z * N + x);
    amounts.set(nodes.length, amount);
    nodes.push({ kind, cx: x, cz: z });
    return true;
  };
  const specs: RegionNodes[] = moon ? (regionsData.WORLDS[MOON]?.nodes ?? []) : a.def?.nodes ?? [];
  for (const s of specs) {
    const kind = nodeKindOf(s);
    if (kind === 'water' && !moon) continue; // water is drawn from any shore (Fill Water)
    const n = Math.max(2, Math.round(s.n * 0.6));
    let placed = 0;
    for (let tries = 0; tries < n * 30 && placed < n; tries++) {
      let x: number;
      let z: number;
      if (kind === 'fish') {
        x = Math.floor(r() * N);
        z = Math.floor(r() * N);
      } else {
        [x, z] = centre(s.near, s.spread);
        // trees prefer forest, fibre brush
        if (kind === 'tree' && !tags(x, z).includes('forest') && r() < 0.5) continue;
      }
      if (place(kind, x, z, NODE_AMOUNT[kind] ?? 5)) placed++;
    }
  }
  if (moon) {
    // the Custodian's relay wreckage round the landing site (Services/Projects: 8 wrecks, 70-145 studs, i*45+20 deg)
    const [sx, sz] = toCell(0, 0);
    for (let i = 0; i < WRECK_LOOT.length; i++) {
      const ang = ((i * 45 + 20) * Math.PI) / 180;
      const d = (70 + (75 * ((i * 37) % 8)) / 7) * k;
      let x = Math.floor(sx + Math.cos(ang) * d);
      let z = Math.floor(sz + Math.sin(ang) * d);
      for (let tries = 0; tries < 8 && !place(WRECK_KIND, x, z, 1); tries++) {
        x += 1;
        z += tries % 2;
      }
    }
  }
  const [hx, hz] = toCell(0, 0);
  return { spec: { width: N, height: N, cells, nodes, storehouse: [Math.floor(hx), Math.floor(hz)] }, amounts };
}

/** Item a node kind yields (the base table, then the region specs). */
export function nodeItemOf(w: World, kind: string): string {
  if (kind === WRECK_KIND) return 'aluminium';
  const base = w.db.nodeItem[kind];
  if (base) return base;
  for (const a of areaInfos(homeWorld(w)).values()) {
    const specs = a.id === MOON ? regionsData.WORLDS[MOON]?.nodes ?? [] : a.def?.nodes ?? [];
    for (const s of specs) if (nodeKindOf(s) === kind) return s.item;
  }
  return kind;
}

/** Generates an area's map + nodes into state.areas (first visit). */
export function ensureArea(w: World, area: string): void {
  if (areaMap(w, area)) return;
  const { spec, amounts, items } = generateArea(w, area);
  const diff = w.db.difficulty[w.state.difficulty];
  const nodes: NodeState[] = spec.nodes.map((n, i) => {
    const base = amounts.get(i) ?? 5;
    const max = n.kind === WRECK_KIND ? 1 : Math.max(1, Math.floor(base * (diff?.nodeMult ?? 1) + 0.5));
    const id = w.state.nextNode++;
    return { id, kind: n.kind, item: items?.get(i) ?? nodeItemOf(w, n.kind), cx: n.cx, cz: n.cz, left: max, max, base };
  });
  w.state.areas ??= {};
  w.state.areas[area] = { map: encodeMap(spec), nodes };
}

// ------------------------------------------------------------------------------------------------ runtime
/**
 * Moves the player to another area: the current map goes back to state.areas, the destination's comes out (generated
 * on the first visit), the runtime grids swap. x / z: arrival cell (default: arrivalCell).
 */
export function enterArea(w: World, to: string, by: 'sea' | 'land' = 'land', x?: number, z?: number): void {
  const S = w.state;
  const from = S.player.world;
  if (from !== to) {
    ensureArea(w, to);
    S.areas ??= {};
    S.areas[from] = { map: S.map, nodes: S.nodes };
    const next = S.areas[to]!;
    delete S.areas[to];
    S.map = next.map;
    S.nodes = next.nodes;
    // runtime: park the old grid, bring the new one forward
    w.rt.grids ??= new Map();
    w.rt.areaTags ??= new Map();
    w.rt.grids.set(from, w.rt.grid);
    w.rt.areaTags.set(from, w.rt.tileTags);
    w.rt.grid = w.rt.grids.get(to) ?? new Map();
    w.rt.grids.delete(to);
    w.rt.areaTags.delete(to);
    w.rt.tileTags = S.map.tileTypes.map((s) => s.split(','));
    w.rt.nodeAt = new Map();
    for (const n of S.nodes) w.rt.nodeAt.set(n.cz * S.map.width + n.cx, n);
    w.rt.land = undefined;
    w.rt.gcells = undefined;
    S.player.world = to;
  }
  const [ax, az] = x !== undefined && z !== undefined ? [x, z] : arrivalCell(w, to, by);
  S.player.x = ax;
  S.player.z = az;
}

/** Areas the player has been to (their maps exist), the current one included. */
export function visitedAreas(w: World): string[] {
  return [w.state.player.world, ...Object.keys(w.state.areas ?? {}).sort()];
}
