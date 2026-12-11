// Transit tubes (Services/Projects tube network + Defs/Space/Projects): a Transit Tube Terminal on two worlds can be
// linked (Transit Tubes research); the terraform bots of either end lay the link's tube segments from that world's
// store (projects.ts, like a slipway's parts); a finished link carries TUBE_CAPACITY items a second while both worlds
// keep a terminal. Links form a network: tube routes (from, to, item, rate 1..30/s) move items along the shortest
// path of finished links in pods, one pod per hop, every TUBE_WINDOW seconds; a hop takes max(8, 0.15 x the rocket
// trip) s and the last one hands the items to the destination's store. Segments: 30 for Earth-Moon, else
// 40 + 25 per AU of separation (40..400). Orbital Dispatch (spaceops.ts) uses `tubePath` / `tubeRoom` / `tubeSend` /
// `tubeInTransit` to serve requests through the tubes first.
import { projects as projectsData } from '../data/index';
import { getBuilding } from './buildings';
import { storeAdd, storeCount, storeTake } from './inventory';
import { hasFlag } from './mods';
import { distanceAU, isPlanet, travelTime, worldName } from './planets';
import { sp } from './space';
import { storyEvent } from './story';
import type { BuildingState, Result, TubesState } from './types';
import { def, emit, homeWorld, notify, planetOf, type World } from './world';
import { projectOf } from './projects';

export const TUBE_CAPACITY: number = (projectsData as unknown as { TUBE_CAPACITY: number }).TUBE_CAPACITY;
export const TUBE_WINDOW = 3;

export function tubes(w: World): TubesState {
  const s = sp(w);
  s.tubes ??= { links: {}, routes: [], pods: [], nextRoute: 1, acc: 0 };
  return s.tubes;
}

/** Projects.linkKey: the two worlds sorted, "a|b". */
export function linkKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

/** Projects.segments: tube segments a link needs. */
export function segments(w: World, a: string, b: string): number {
  const home = homeWorld(w);
  const au = (x: string) => (x === home ? 1 : distanceAU(x));
  if (linkKey(a, b) === linkKey(home, 'moon')) return 30;
  return Math.min(Math.max(Math.floor(40 + 25 * Math.abs(au(a) - au(b)) + 0.5), 40), 400);
}

function isWorld(w: World, id: string): boolean {
  return id === homeWorld(w) || id === 'moon' || isPlanet(id);
}

/** The Transit Tube Terminal on a world (any of its areas), first placed. */
export function terminalOn(w: World, world: string): BuildingState | undefined {
  return w.state.buildings.find((b) => def(w, b).project === 'tube' && planetOf(w, b.world) === world);
}

function now(w: World): number {
  return w.state.tick / w.db.hz;
}

/** Projects.link: this terminal's tube to another world (which needs a terminal too). */
export function tubeLink(w: World, uid: string, world: string): Result<string> {
  if (!hasFlag(w, 'transit_tubes')) return { ok: false, error: 'Research Transit Tubes first' };
  const b = getBuilding(w, uid);
  if (!b || def(w, b).kind !== 'project') return { ok: false, error: 'Not a project site' };
  if (def(w, b).project !== 'tube') return { ok: false, error: 'Only a Transit Tube Terminal links worlds' };
  const here = planetOf(w, b.world);
  if (!isWorld(w, world) || world === here) return { ok: false, error: 'Pick another world' };
  if (!terminalOn(w, world)) return { ok: false, error: 'That world needs a Transit Tube Terminal too' };
  const P = projectOf(b);
  const T = tubes(w);
  const key = linkKey(here, world);
  if (P.link && P.link !== key) {
    const old = T.links[P.link];
    if (old && !old.built) return { ok: false, error: 'Unlink the unfinished tube first' };
  }
  if (!T.links[key]) {
    const [a, c] = here < world ? [here, world] : [world, here];
    T.links[key] = { a, b: c, need: segments(w, a, c), have: 0, built: false };
  }
  P.link = key;
  // the far terminal works on the same link
  const far = terminalOn(w, world);
  if (far) {
    const FP = projectOf(far);
    const cur = FP.link ? T.links[FP.link] : undefined;
    if (!cur || cur.built) FP.link = key;
  }
  return { ok: true, value: key };
}

/** Projects.unlink: an unfinished tube is dropped (its delivered segments go back to this world's store). */
export function tubeUnlink(w: World, uid: string): Result<null> {
  const b = getBuilding(w, uid);
  if (!b || def(w, b).kind !== 'project') return { ok: false, error: 'Not a project site' };
  const P = projectOf(b);
  const T = tubes(w);
  const L = P.link ? T.links[P.link] : undefined;
  if (L?.built) return { ok: false, error: 'A finished tube stays' };
  if (L) {
    if (L.have > 0) storeAdd(w, b.world, 'tube_segment', L.have);
    delete T.links[P.link!];
  }
  delete P.link;
  return { ok: true, value: null };
}

/** What a terminal still needs brought (projects.ts gathers it with the terraform bots). */
export function tubeNeeds(w: World, b: BuildingState): Record<string, number> {
  const P = projectOf(b);
  const L = P.link ? w.state.space?.tubes?.links[P.link] : undefined;
  if (!L || L.built) return {};
  const left = L.need - L.have;
  return left > 0 ? { tube_segment: left } : {};
}

/** Segments the bots brought to a terminal. */
export function tubeDeliver(w: World, b: BuildingState, n: number): void {
  const P = projectOf(b);
  const L = P.link ? tubes(w).links[P.link] : undefined;
  if (L) L.have = Math.min(L.need, L.have + n);
}

/** A link carries traffic once built and while both worlds still have a terminal. */
function active(w: World, L: TubesState['links'][string]): boolean {
  return L.built && terminalOn(w, L.a) !== undefined && terminalOn(w, L.b) !== undefined;
}

/** The shortest path of finished links (breadth first; worlds in link-key order for a fixed result). */
export function tubePath(w: World, from: string, to: string): string[] | undefined {
  if (from === to) return undefined;
  const T = w.state.space?.tubes;
  if (!T) return undefined;
  const adj = new Map<string, string[]>();
  for (const key of Object.keys(T.links).sort()) {
    const L = T.links[key]!;
    if (!active(w, L)) continue;
    if (!adj.has(L.a)) adj.set(L.a, []);
    if (!adj.has(L.b)) adj.set(L.b, []);
    adj.get(L.a)!.push(L.b);
    adj.get(L.b)!.push(L.a);
  }
  const prev = new Map<string, string>();
  const queue = [from];
  const seen = new Set([from]);
  while (queue.length > 0) {
    const x = queue.shift()!;
    if (x === to) {
      const out = [to];
      while (out[0] !== from) out.unshift(prev.get(out[0]!)!);
      return out;
    }
    for (const n of adj.get(x) ?? []) {
      if (seen.has(n)) continue;
      seen.add(n);
      prev.set(n, x);
      queue.push(n);
    }
  }
  return undefined;
}

function hopSecs(a: string, b: string): number {
  return Math.max(8, 0.15 * travelTime(a, b));
}

/** Items in pods headed for a world's store. */
export function tubeInTransit(w: World, world: string, item: string): number {
  let n = 0;
  for (const p of w.state.space?.tubes?.pods ?? []) if (p.deliver === world && p.item === item) n += p.n;
  return n;
}

/** Room left on a path in this window (TUBE_CAPACITY x TUBE_WINDOW per link, the window restarts every 3 s). */
export function tubeRoom(w: World, route: string[]): number {
  const u = w.state.space?.tubes?.used;
  let r = Infinity;
  for (let i = 0; i < route.length - 1; i++) r = Math.min(r, TUBE_CAPACITY * TUBE_WINDOW - (u?.[linkKey(route[i]!, route[i + 1]!)] ?? 0));
  return Math.max(0, r);
}

/** Sends n items along a path: one pod per hop, the last delivers. */
export function tubeSend(w: World, route: string[], item: string, n: number): void {
  const T = tubes(w);
  const u = (T.used ??= {});
  let t = now(w);
  for (let i = 0; i < route.length - 1; i++) {
    const a = route[i]!;
    const b = route[i + 1]!;
    const k = linkKey(a, b);
    u[k] = (u[k] ?? 0) + n;
    const dt = hopSecs(a, b);
    T.pods.push({ from: a, to: b, depart: t, arrive: t + dt, item, n, ...(i === route.length - 2 ? { deliver: route[route.length - 1]! } : {}) });
    t += dt;
  }
}

/** Projects.tubeRoute: a standing order along the tubes. */
export function tubeRoute(w: World, from: string, to: string, item: string, rate: number): Result<string> {
  if (!hasFlag(w, 'transit_tubes')) return { ok: false, error: 'Research Transit Tubes first' };
  if (!isWorld(w, from) || !isWorld(w, to) || from === to) return { ok: false, error: 'Pick two different worlds' };
  if (!w.db.items.has(item)) return { ok: false, error: 'Pick an item' };
  if (!tubePath(w, from, to)) return { ok: false, error: 'No finished tube connects those worlds' };
  const T = tubes(w);
  const id = `t${T.nextRoute++}`;
  T.routes.push({ id, from, to, item, rate: clampRate(rate, 10), moved: 0 });
  notify(w, `Tube route: ${worldName(w, from)} → ${worldName(w, to)}, ${w.db.items.get(item)!.name}`, 'good');
  return { ok: true, value: id };
}

function clampRate(rate: number, dflt: number): number {
  const r = Number.isFinite(rate) ? Math.floor(rate) : dflt;
  return Math.min(Math.max(r, 1), TUBE_CAPACITY);
}

export function tubeRouteEdit(w: World, id: string, rate: number): Result<string> {
  const r = w.state.space?.tubes?.routes.find((x) => x.id === id);
  if (!r) return { ok: false, error: 'No such tube route' };
  r.rate = clampRate(rate, r.rate);
  return { ok: true, value: r.id };
}

export function tubeRouteDelete(w: World, id: string): Result<null> {
  const T = w.state.space?.tubes;
  const i = T ? T.routes.findIndex((x) => x.id === id) : -1;
  if (!T || i < 0) return { ok: false, error: 'No such tube route' };
  T.routes.splice(i, 1);
  return { ok: true, value: null };
}

/** Once a second: links finish, pods arrive, and every TUBE_WINDOW s the routes send their pods. */
export function stepTubes(w: World): void {
  const T = w.state.space?.tubes;
  if (!T) return;
  for (const key of Object.keys(T.links).sort()) {
    const L = T.links[key]!;
    if (!L.built && L.have >= L.need) {
      L.built = true;
      notify(w, `Transit tube complete: ${worldName(w, L.a)} ↔ ${worldName(w, L.b)}. ${TUBE_CAPACITY} items a second, no ships needed.`, 'discovery');
      emit(w, { type: 'project', id: 'tube_link', uid: key });
      storyEvent(w, 'project', 'tube_link', 1);
    }
  }
  const t = now(w);
  for (let i = T.pods.length - 1; i >= 0; i--) {
    const pod = T.pods[i]!;
    if (pod.arrive <= t) {
      if (pod.deliver) storeAdd(w, pod.deliver, pod.item, pod.n);
      T.pods.splice(i, 1);
    }
  }
  T.acc += 1;
  if (T.acc < TUBE_WINDOW) return;
  T.acc = 0;
  T.used = {};
  for (const r of T.routes) {
    const route = tubePath(w, r.from, r.to);
    if (!route) continue;
    const n = Math.min(r.rate * TUBE_WINDOW, storeCount(w, r.from, r.item), tubeRoom(w, route));
    if (n > 0 && storeTake(w, r.from, r.item, n)) {
      tubeSend(w, route, r.item, n);
      r.moved += n;
    }
  }
}

/** Projects.tubesView: links (with the flow now), routes with their paths, pods in flight. */
export function tubesView(w: World): {
  links: { key: string; a: string; b: string; need: number; have: number; built: boolean; capacity: number; flow: number }[];
  routes: { id: string; from: string; to: string; item: string; rate: number; moved: number; path: string[] }[];
  pods: { from: string; to: string; depart: number; arrive: number; item: string; n: number }[];
} {
  const T = w.state.space?.tubes;
  if (!T) return { links: [], routes: [], pods: [] };
  const t = now(w);
  const flow = new Map<string, number>();
  for (const p of T.pods) {
    if (p.depart <= t && p.arrive > t) flow.set(linkKey(p.from, p.to), (flow.get(linkKey(p.from, p.to)) ?? 0) + p.n / TUBE_WINDOW);
  }
  return {
    links: Object.keys(T.links).sort().map((key) => {
      const L = T.links[key]!;
      return { key, a: L.a, b: L.b, need: L.need, have: L.have, built: active(w, L), capacity: TUBE_CAPACITY, flow: Math.floor((flow.get(key) ?? 0) + 0.5) };
    }),
    routes: T.routes.map((r) => ({ ...r, path: tubePath(w, r.from, r.to) ?? [] })),
    pods: T.pods.filter((p) => p.arrive > t).map((p) => ({ from: p.from, to: p.to, depart: p.depart, arrive: p.arrive, item: p.item, n: p.n })),
  };
}
