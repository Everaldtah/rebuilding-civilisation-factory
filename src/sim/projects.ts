// Project sites (Services/Projects): the Lunar Slipway builds a ship design from parts the terraform bots bring.
//
// A slipway has a design (Projects.SLIPWAY: cargo_ship, transfer_rocket, bulk_freighter), and goes idle -> gathering
// -> assembling: while gathering, terraform bots carry the design's needs from the world's store (HEAVY_LOAD 5 heavy
// items or LIGHT_LOAD 25 others a trip), then the gantry assembles for `secs` and the ship goes to the store; it
// repeats (default on). The terraform pool of a world is min(terraform_bot in its store, the docking slots of its
// powered Terraform Bays: botSlots 6 + 2 per level); a bay reaches 60 cells (square).
//
// Port: a bot's trip is timed, not flown (2 x the bay -> slipway distance / BOT_SPEED + WORK_SECS per load), and all
// of a world's bots serve its sites in placement order. The Transit Tube Terminal (the other project kind) gathers
// its link's tube segments the same way (tubes.ts: links, the network, routes and pods).
import { projects as projectsData } from '../data/index';
import { storeAdd, storeCount, storeTake } from './inventory';
import { storyEvent } from './story';
import type { BuildingState, ProjectState, Result } from './types';
import { def, emit, notify, setStatus, type World } from './world';
import { getBuilding } from './buildings';
import { stepTubes, tubeDeliver, tubeNeeds } from './tubes';

export interface Design {
  id: string;
  name: string;
  needs: Record<string, number>;
  out: Record<string, number>;
  secs: number;
}

export const DESIGNS: readonly Design[] = (projectsData as unknown as { SLIPWAY: Design[] }).SLIPWAY;
const BOT_SPEED = 10; // studs/s (Logistics terraform bots)
const WORK_SECS = 0.6;
const HEAVY_LOAD = 5;
const LIGHT_LOAD = 25;

export function projectOf(b: BuildingState): ProjectState {
  b.project ??= { got: {}, phase: 'idle', t: 0, repeat: true, built: 0 };
  return b.project;
}

export function setDesign(w: World, uid: string, design: string | null, repeat?: boolean): Result<null> {
  const b = getBuilding(w, uid);
  if (!b || def(w, b).project !== 'slipway') return { ok: false, error: 'Not a slipway' };
  const P = projectOf(b);
  if (repeat !== undefined) P.repeat = repeat;
  if (design === null) {
    // parts already brought go back to the store
    for (const [id, n] of Object.entries(P.got)) storeAdd(w, b.world, id, n);
    P.got = {};
    delete P.design;
    P.phase = 'idle';
    P.t = 0;
    return { ok: true, value: null };
  }
  if (!DESIGNS.some((d) => d.id === design)) return { ok: false, error: 'Unknown design' };
  if (P.design !== design) {
    for (const [id, n] of Object.entries(P.got)) storeAdd(w, b.world, id, n);
    P.got = {};
  }
  P.design = design;
  P.phase = 'gathering';
  P.t = 0;
  return { ok: true, value: null };
}

/** Terraform bots a world can fly: min(bots in its store, docking slots of its powered bays). */
export function terraformPool(w: World, world: string): { bots: number; bays: BuildingState[] } {
  const bays = w.state.buildings.filter((b) => b.world === world && def(w, b).kind === 'tbay' && b.sat > 0);
  let slots = 0;
  for (const b of bays) slots += (def(w, b).botSlots ?? 6) + 2 * (b.lvl - 1);
  return { bots: Math.min(storeCount(w, world, 'terraform_bot'), slots), bays };
}

function heavy(w: World, id: string): boolean {
  return w.db.items.get(id)?.heavy === true;
}

/** studs from the nearest powered Terraform Bay whose reach (60 cells, square) covers the site; Infinity: none. */
function bayDist(w: World, b: BuildingState, bays: BuildingState[]): number {
  const [bx, bz] = [b.cx + 3, b.cz + 3];
  let dist = Infinity;
  for (const bay of bays) {
    const reach = def(w, bay).conRange ?? 60;
    const dx = Math.abs(bay.cx + 3 - bx);
    const dz = Math.abs(bay.cz + 3 - bz);
    if (Math.max(dx, dz) <= reach) dist = Math.min(dist, Math.hypot(dx, dz) * w.db.data.config.CELL);
  }
  return dist;
}

/** A Transit Tube Terminal: its bots lay the link's tube segments from the store (Projects needs / deliver). */
function gatherTube(w: World, b: BuildingState, world: string, bays: BuildingState[], free: number): number {
  const P = projectOf(b);
  const need = tubeNeeds(w, b)['tube_segment'] ?? 0;
  if (!P.link) {
    setStatus(b, 'idle', 'Link it to another world');
    return free;
  }
  if (need <= 0) {
    setStatus(b, 'working');
    return free;
  }
  const dist = bayDist(w, b, bays);
  if (dist === Infinity || free <= 0) {
    setStatus(b, 'no_input', dist === Infinity ? 'Needs a powered Terraform Bay within 60 cells' : 'Needs terraform bots (in the storehouse)');
    return free;
  }
  const trip = (2 * dist) / BOT_SPEED + WORK_SECS;
  const bots = Math.min(free, 4);
  P.t += bots / Math.max(trip, 1);
  let moved = false;
  while (P.t >= 1) {
    P.t -= 1;
    const left = tubeNeeds(w, b)['tube_segment'] ?? 0;
    const load = Math.min(heavy(w, 'tube_segment') ? HEAVY_LOAD : LIGHT_LOAD, left, storeCount(w, world, 'tube_segment'));
    if (load <= 0) break;
    if (storeTake(w, world, 'tube_segment', load)) {
      tubeDeliver(w, b, load);
      moved = true;
    }
  }
  if (!moved && storeCount(w, world, 'tube_segment') <= 0) {
    P.t = 0;
    setStatus(b, 'no_input', `Waiting for ${need} Tube Segment in the storehouse`);
  } else {
    setStatus(b, 'working');
  }
  return free - bots;
}

/** Once a second: every slipway and tube terminal on every world, then the tube network. */
export function projectsSecond(w: World): void {
  const byWorld = new Map<string, BuildingState[]>();
  for (const b of w.state.buildings) {
    const kind = def(w, b).project;
    if (kind !== 'slipway' && kind !== 'tube') continue;
    if (!byWorld.has(b.world)) byWorld.set(b.world, []);
    byWorld.get(b.world)!.push(b);
  }
  for (const [world, list] of byWorld) {
    const pool = terraformPool(w, world);
    let free = pool.bots;
    for (const b of list) {
      const P = projectOf(b);
      if (def(w, b).project === 'tube') {
        free = gatherTube(w, b, world, pool.bays, free);
        continue;
      }
      const d = DESIGNS.find((x) => x.id === P.design);
      if (!d || P.phase === 'idle') {
        setStatus(b, 'idle');
        continue;
      }
      if (P.phase === 'assembling') {
        P.t += 1;
        setStatus(b, 'working');
        if (P.t >= d.secs) {
          for (const [id, n] of Object.entries(d.out)) storeAdd(w, world, id, n);
          P.built += 1;
          P.got = {};
          P.t = 0;
          P.phase = P.repeat ? 'gathering' : 'idle';
          emit(w, { type: 'project', id: d.id, uid: b.uid });
          notify(w, `The Lunar Slipway launched a ${d.name}!`, 'good');
          storyEvent(w, 'project', d.id, 1);
        }
        continue;
      }
      // gathering: the nearest powered bay in reach sends bots
      const dist = bayDist(w, b, pool.bays);
      const missing = Object.entries(d.needs).filter(([id, n]) => (P.got[id] ?? 0) < n);
      if (missing.length === 0) {
        P.phase = 'assembling';
        P.t = 0;
        setStatus(b, 'working');
        continue;
      }
      if (dist === Infinity || free <= 0) {
        setStatus(b, 'no_input', dist === Infinity ? 'Needs a powered Terraform Bay within 60 cells' : 'Needs terraform bots (in the storehouse)');
        continue;
      }
      // one trip per bot takes this long; a second's worth of trips (fractional, carried in P.t)
      const trip = (2 * dist) / BOT_SPEED + WORK_SECS;
      const bots = Math.min(free, 4);
      free -= bots;
      P.t += bots / Math.max(trip, 1);
      let waiting = true;
      while (P.t >= 1) {
        P.t -= 1;
        const next = missing.find(([id]) => storeCount(w, world, id) > 0 && (P.got[id] ?? 0) < (d.needs[id] ?? 0));
        if (!next) break;
        const [id, n] = next;
        const load = Math.min(heavy(w, id) ? HEAVY_LOAD : LIGHT_LOAD, n - (P.got[id] ?? 0), storeCount(w, world, id));
        if (load > 0 && storeTake(w, world, id, load)) {
          P.got[id] = (P.got[id] ?? 0) + load;
          waiting = false;
        }
      }
      if (waiting && !missing.some(([id]) => storeCount(w, world, id) > 0)) {
        P.t = 0;
        setStatus(b, 'no_input', `Waiting for ${missing.map(([id, n]) => `${n - (P.got[id] ?? 0)} ${w.db.items.get(id)?.name ?? id}`).join(', ')} in the storehouse`);
      } else {
        setStatus(b, 'working');
      }
    }
  }
  stepTubes(w);
}
