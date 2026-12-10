// Research (Services/Research + Shared/TechLogic): node states, the research queue, units from labs, experiments and
// discoveries. One tech is researched at a time; choosing a tech queues its unresearched prerequisites first.
import { centerOf } from './buildings';
import { techDepth } from './db';
import { available, takeSet } from './inventory';
import { markModsDirty, recruited } from './mods';
import { discoveryShort, storyCheck, storyEvent } from './story';
import type { Result } from './types';
import { def, emit, notify, type World } from './world';

export type TechNodeState = 'complete' | 'researching' | 'available' | 'locked' | 'hidden';
export interface Missing { kind: 'pre' | 'char' | 'disc'; id: string }

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = (error: string): Result<never> => ({ ok: false, error });

function ownedChars(w: World): Set<string> {
  return new Set(recruited(w));
}

/** TechLogic.revealed: techs of arcs reached, done ones, and those a character reveals early, with their ancestors. */
export function revealedTechs(w: World): Set<string> {
  const r = new Set<string>();
  const chars = ownedChars(w);
  const addAncestors = (id: string) => {
    for (const p of w.db.techs.get(id)?.pre ?? []) {
      if (!r.has(p)) {
        r.add(p);
        addAncestors(p);
      }
    }
  };
  for (const t of w.db.techList) {
    let show = t.arc <= w.state.arc || w.state.research.done[t.id] === true;
    if (!show && t.by) show = t.by.some((c) => chars.has(c));
    if (show && !r.has(t.id)) {
      r.add(t.id);
      addAncestors(t.id);
    }
  }
  return r;
}

/** TechLogic.missing: what still blocks research of a tech. */
export function missingFor(w: World, id: string): Missing[] {
  const t = w.db.techs.get(id);
  const out: Missing[] = [];
  if (!t) return out;
  const chars = ownedChars(w);
  for (const p of t.pre) if (!w.state.research.done[p]) out.push({ kind: 'pre', id: p });
  for (const c of t.chars ?? []) if (!chars.has(c)) out.push({ kind: 'char', id: c });
  for (const d of t.disc_ ?? []) if (!w.state.disc[d]) out.push({ kind: 'disc', id: d });
  return out;
}

export function techState(w: World, id: string, rv?: Set<string>): TechNodeState {
  if (w.state.research.done[id]) return 'complete';
  if (!(rv ?? revealedTechs(w)).has(id)) return 'hidden';
  if (missingFor(w, id).length > 0) return 'locked';
  if (w.state.research.current === id) return 'researching';
  return 'available';
}

/** The difficulty's research cost multiplier (Difficulty `research`). */
export function costMult(w: World): number {
  const m = w.db.difficulty[w.state.difficulty]?.research ?? 1;
  return m > 0 ? m : 1;
}

/** TechLogic.units: cost.n x costMult, rounded up, at least 1. */
export function techUnits(w: World, id: string): number {
  const t = w.db.techs.get(id);
  if (!t) return 1;
  return Math.max(1, Math.ceil(t.cost.n * costMult(w) - 1e-9));
}

function startNext(w: World): void {
  const R = w.state.research;
  R.queue = R.queue.filter((id) => !R.done[id]);
  for (let i = 0; i < R.queue.length; i++) {
    const id = R.queue[i]!;
    if (missingFor(w, id).length === 0) {
      R.queue.splice(i, 1);
      R.current = id;
      return;
    }
  }
  delete R.current;
}

export function completeTech(w: World, id: string): void {
  const R = w.state.research;
  const t = w.db.techs.get(id);
  if (!t || R.done[id]) return;
  R.done[id] = true;
  delete R.progress[id];
  if (R.current === id) startNext(w);
  markModsDirty(w);
  w.rt.powerDirty = true; // mods.power
  notify(w, `Research complete: ${t.name}`, 'discovery');
  if (id === 'blueprint_logbook') {
    // Logistics: the blueprint tools appear the moment their tech completes, with a hint
    notify(w, 'Blueprint Logbook unlocked! Ctrl+C copies an area, Ctrl+V pastes it as ghosts, E builds a ghost, L opens the logbook (on touch / gamepad: Build menu > Logbook).', 'good');
  }
  emit(w, { type: 'tech', id });
  discoveryShort(w, id);
  storyEvent(w, 'research', id, 1);
}

export function addUnits(w: World, id: string, n: number): void {
  const R = w.state.research;
  if (!w.db.techs.has(id) || R.done[id]) return;
  R.progress[id] = (R.progress[id] ?? 0) + n;
  w.rt.unitTicks.push(w.state.tick);
  if ((R.progress[id] ?? 0) >= techUnits(w, id)) completeTech(w, id);
}

/** After the research cost changes (difficulty): finish anything already paid for. */
export function recheckResearch(w: World): void {
  const R = w.state.research;
  const ids = Object.keys(R.progress).filter((id) => !R.done[id] && w.db.techs.has(id) && (R.progress[id] ?? 0) >= techUnits(w, id)).sort();
  for (const id of ids) completeTech(w, id);
}

/** Research.choose: starts the tech if nothing runs, otherwise queues it, prerequisites first. */
export function chooseResearch(w: World, id: string): Result<string> {
  const R = w.state.research;
  const t = w.db.techs.get(id);
  if (!t) return fail('Unknown technology');
  if (R.done[id]) return fail('Already researched');
  if (!revealedTechs(w).has(id)) return fail('Not discovered yet');
  const order: string[] = [];
  const seen = new Set<string>();
  let blocked: string | undefined;
  const visit = (tid: string) => {
    if (seen.has(tid) || R.done[tid] || blocked) return;
    seen.add(tid);
    for (const m of missingFor(w, tid)) {
      if (m.kind === 'pre') {
        visit(m.id);
      } else if (!blocked) {
        if (m.kind === 'char') blocked = `Requires ${w.db.characters.get(m.id)?.name ?? m.id} in your Dawnhold`;
        else blocked = `Requires a discovery: ${w.db.items.get(m.id)?.name ?? m.id}`;
        if (tid !== id) blocked += ` (for ${w.db.techs.get(tid)?.name ?? tid})`;
      }
    }
    order.push(tid);
  };
  visit(id);
  if (blocked) return fail(blocked);
  for (const tid of order) {
    if (R.current === undefined) R.current = tid;
    else if (R.current !== tid && !R.queue.includes(tid)) R.queue.push(tid);
  }
  // a tech queued earlier may now sit before its own prerequisite: re-sort by dependency depth (stable)
  R.queue.sort((a, b) => techDepth(w.db, a) - techDepth(w.db, b));
  if (R.current === id) return ok('researching');
  return ok(order.length > 1 ? `queued with ${order.length - 1} prerequisites` : 'queued');
}

export function unqueueResearch(w: World, id: string): Result<null> {
  const R = w.state.research;
  const i = R.queue.indexOf(id);
  if (i >= 0) R.queue.splice(i, 1);
  else if (R.current === id) startNext(w);
  else return fail('Not queued');
  return ok(null);
}

/** Research units per second over the last 30 s, and labs working (the `techs` view's rate / labs). */
export function researchRate(w: World): { rate: number; labs: number } {
  const span = 30 * w.db.hz;
  w.rt.unitTicks = w.rt.unitTicks.filter((t) => w.state.tick - t <= span);
  let labs = 0;
  for (const b of w.state.buildings) if (def(w, b).kind === 'lab' && b.status === 'working') labs++;
  return { rate: Math.floor((w.rt.unitTicks.length / 30) * 100) / 100, labs };
}

// ------------------------------------------------------------------------------------------ discoveries / experiments
export function discover(w: World, id: string): void {
  if (w.state.disc[id]) return;
  w.state.disc[id] = true;
  const exp = w.db.experiments.find((e) => e.id === id);
  const label = exp?.name ?? w.db.items.get(id)?.name ?? id;
  notify(w, `Discovery: ${label}`, 'discovery');
  emit(w, { type: 'discover', id });
  storyCheck(w);
}

const EXPERIMENT_RANGE_STUDS = 24;

/**
 * Research.experiment: two items at a lab make a discovery. Needs a lab on the player's world (within 24 studs when
 * settings.enforceReach is on) and both items (bag, or the store when near it). As in the source, only `a` is used up.
 */
export function experiment(w: World, a: string, b: string): Result<{ id: string; name: string; desc: string; known?: boolean }> {
  if (typeof a !== 'string' || typeof b !== 'string') return fail('Pick two items');
  const p = w.state.player;
  const lab = w.state.buildings.find((x) => {
    if (x.world !== p.world || def(w, x).kind !== 'lab') return false;
    if (!w.state.settings.enforceReach) return true;
    const [lx, lz] = centerOf(def(w, x), x.cx, x.cz, x.rot);
    return Math.hypot(lx - p.x, lz - p.z) <= EXPERIMENT_RANGE_STUDS / w.db.data.config.CELL;
  });
  if (!lab) return fail('Stand next to a Research Bench or lab');
  if (available(w, a) < 1 || available(w, b) < 1 || (a === b && available(w, a) < 2)) return fail('You need both items');
  const exp = w.db.experiments.find((e) => (e.a === a && e.b === b) || (e.a === b && e.b === a));
  if (!exp) return fail('Nothing interesting happens. Try another combination.');
  if (w.state.disc[exp.id]) return ok({ id: exp.id, name: exp.name, desc: exp.desc, known: true });
  takeSet(w, { [a]: 1 });
  discover(w, exp.id);
  return ok({ id: exp.id, name: exp.name, desc: exp.desc });
}
