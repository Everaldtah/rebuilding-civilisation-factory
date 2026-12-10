// Shared bits of the logistics layer (drones.ts, robots.ts, ghosts.ts): the saved state, the sim clock in seconds and
// positions in studs (the source flies drones and robots in studs, so batteries and flight times match it).
import { centerOf } from './buildings';
import type { BuildingState, LogisticsState, Vec3 } from './types';
import { def, type World } from './world';

/** state.logistics, created on first use (old saves have none). */
export function lstate(w: World): LogisticsState {
  let L = w.state.logistics;
  if (!L) {
    L = {
      blueprints: {}, ghosts: {}, nextGhost: 1, decon: {}, deconNodes: {}, portTargets: {}, served: {}, hubServed: {}, swept: -1,
      lastScan: -1e9, moves: 0, movesPerMin: 0, movesT: 0,
      ports: {}, jobs: [], nextBot: 1, launches: 0, launchesPerMin: 0, launchT: 0,
      busy: {}, claimed: {}, reqInbound: {}, lcarry: {}, netRr: {},
    };
    w.state.logistics = L;
  }
  return L;
}

/** Sim seconds since the world began (the source's os.clock for these services). */
export function now(w: World): number {
  return w.state.tick * w.db.dt;
}

export function cellStuds(w: World): number {
  return w.db.data.config.CELL;
}

/** Factory.worldPos: the footprint centre in studs (the ground is flat here: y = 0). */
export function worldPos(w: World, b: BuildingState): Vec3 {
  const [x, z] = centerOf(def(w, b), b.cx, b.cz, b.rot);
  const C = cellStuds(w);
  return { x: x * C, y: 0, z: z * C };
}

export function vadd(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

export function vdist(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

/** distance on the ground (Roboports flat) */
export function flat(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

/** numeric order of "b12" / "7" style ids (the source walks hash tables; the port walks these in a fixed order) */
export function idOrder(a: string, b: string): number {
  const na = Number(a.replace(/^\D+/, ''));
  const nb = Number(b.replace(/^\D+/, ''));
  if (na !== nb && Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
  return a < b ? -1 : a > b ? 1 : 0;
}

export function sortedIds(rec: Record<string, unknown>): string[] {
  return Object.keys(rec).sort(idOrder);
}
