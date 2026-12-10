// The people you see on the map: characters at the buildings they are assigned to (working when the building works),
// everyone else idling and wandering around the Storehouse, villagers too (up to 12 bodies).
//
// A deterministic PRESENTATION layer, not sim state (see docs/SIM.md "People on the map"): the sim decides who works
// where and what that is worth; the source's NPCs are cosmetic as well (the bonus applies the moment someone is
// assigned, wherever their body is). Keeping bodies out of the sim keeps saves small and the 5 Hz tick cheap, while
// the crowd stays reproducible: it advances only on sim ticks (`tick()`), every choice comes from the world state and
// a hash of (id, tick), and A* breaks ties in a fixed order. Same world history = same positions, on any machine.
//
// No DOM here: tests/crowd.test.ts runs it headless.
import { awayChars, type World } from '../sim/index';

/** 8 directions, rows of a character sheet: N, NE, E, SE, S, SW, W, NW (screen up = north = -z). */
export type Dir8 = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

export interface CrowdAgent {
  /** character id, or "villager:n" */
  key: string;
  /** sprite sheet key in sprites.json */
  sprite: string;
  /** character id (undefined for villagers) */
  char?: string;
  x: number;
  z: number;
  /** position at the previous tick (render interpolation) */
  px: number;
  pz: number;
  dir: Dir8;
  anim: 'idle' | 'walk' | 'work';
  /** seconds in the current animation (frame = phase x fps) */
  phase: number;
  /** cell the agent is heading for, and the building it works at */
  goal: [number, number];
  at?: string;
  path: [number, number][];
  /** tick of the next idle wander */
  wanderAt: number;
}

export const CROWD_SPEED = 2.4; // cells per second
export const MAX_VILLAGERS = 12;
const MAX_SEARCH = 6000;

/** Deterministic 32-bit hash of a string and numbers (FNV-1a mixed). */
export function hash(s: string, ...n: number[]): number {
  let h = 0x811c9dc5;
  const add = (c: number) => {
    h ^= c & 0xff;
    h = Math.imul(h, 0x01000193) >>> 0;
  };
  for (let i = 0; i < s.length; i++) add(s.charCodeAt(i));
  for (const v of n) for (let k = 0; k < 4; k++) add((v >>> (k * 8)) & 0xff);
  return h >>> 0;
}

/** Direction index from a movement vector (+x east, +z south). */
export function dirOf(dx: number, dz: number): Dir8 {
  const a = Math.atan2(dx, -dz); // 0 = north, clockwise
  return ((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8 as Dir8;
}

// ------------------------------------------------------------------------------------------------ A*
/**
 * A* on the cell grid, 8-way without cutting blocked corners. Deterministic: the open list orders by f, then h, then
 * insertion order; neighbours are visited in a fixed order. Returns cell centres from the cell after `from` to `to`
 * (empty when already there), or undefined when there is no way (or the search hits its node budget).
 */
export function findPath(blocked: (cx: number, cz: number) => boolean, width: number, height: number,
  from: [number, number], to: [number, number], maxNodes = MAX_SEARCH): [number, number][] | undefined {
  const sx = Math.floor(from[0]);
  const sz = Math.floor(from[1]);
  const tx = Math.floor(to[0]);
  const tz = Math.floor(to[1]);
  if (tx < 0 || tz < 0 || tx >= width || tz >= height || blocked(tx, tz)) return undefined;
  if (sx === tx && sz === tz) return [];
  const idx = (x: number, z: number) => z * width + x;
  const g = new Map<number, number>();
  const came = new Map<number, number>();
  const closed = new Set<number>();
  // binary heap of [f, h, seq, cell]
  const heap: [number, number, number, number][] = [];
  let seq = 0;
  const less = (a: [number, number, number, number], b: [number, number, number, number]) =>
    a[0] !== b[0] ? a[0] < b[0] : a[1] !== b[1] ? a[1] < b[1] : a[2] < b[2];
  const push = (e: [number, number, number, number]) => {
    heap.push(e);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!less(heap[i]!, heap[p]!)) break;
      [heap[i], heap[p]] = [heap[p]!, heap[i]!];
      i = p;
    }
  };
  const pop = () => {
    const top = heap[0]!;
    const last = heap.pop()!;
    if (heap.length > 0) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < heap.length && less(heap[l]!, heap[m]!)) m = l;
        if (r < heap.length && less(heap[r]!, heap[m]!)) m = r;
        if (m === i) break;
        [heap[i], heap[m]] = [heap[m]!, heap[i]!];
        i = m;
      }
    }
    return top;
  };
  const hOf = (x: number, z: number) => {
    const dx = Math.abs(x - tx);
    const dz = Math.abs(z - tz);
    return Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz);
  };
  const start = idx(sx, sz);
  g.set(start, 0);
  push([hOf(sx, sz), hOf(sx, sz), seq++, start]);
  const N: [number, number, number][] = [[0, -1, 1], [1, 0, 1], [0, 1, 1], [-1, 0, 1], [1, -1, Math.SQRT2], [1, 1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];
  let budget = maxNodes;
  const goal = idx(tx, tz);
  while (heap.length > 0 && budget-- > 0) {
    const [, , , cur] = pop();
    if (closed.has(cur)) continue;
    if (cur === goal) {
      const out: [number, number][] = [];
      let c = cur;
      while (c !== start) {
        out.push([(c % width) + 0.5, Math.floor(c / width) + 0.5]);
        c = came.get(c)!;
      }
      return out.reverse();
    }
    closed.add(cur);
    const cx = cur % width;
    const cz = Math.floor(cur / width);
    for (const [dx, dz, cost] of N) {
      const nx = cx + dx;
      const nz = cz + dz;
      if (nx < 0 || nz < 0 || nx >= width || nz >= height) continue;
      // the start cell may be "blocked" (someone standing in a building's footprint): they can always leave it
      if (blocked(nx, nz)) continue;
      if (dx !== 0 && dz !== 0 && (blocked(cx + dx, cz) || blocked(cx, cz + dz))) continue;
      const ni = idx(nx, nz);
      if (closed.has(ni)) continue;
      const ng = g.get(cur)! + cost;
      if (ng >= (g.get(ni) ?? Infinity)) continue;
      g.set(ni, ng);
      came.set(ni, cur);
      const h = hOf(nx, nz);
      push([ng + h, h, seq++, ni]);
    }
  }
  return undefined;
}

/** Drops waypoints that a straight walk covers anyway (keeps paths short to store and smooth to walk). */
export function smoothPath(blocked: (cx: number, cz: number) => boolean, from: [number, number], path: [number, number][]): [number, number][] {
  if (path.length < 3) return path;
  const clear = (a: [number, number], b: [number, number]) => {
    const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) * 3);
    for (let i = 1; i < n; i++) {
      const x = a[0] + ((b[0] - a[0]) * i) / n;
      const z = a[1] + ((b[1] - a[1]) * i) / n;
      // a little clearance so bodies don't clip building corners
      for (const [ox, oz] of [[0.25, 0.25], [-0.25, 0.25], [0.25, -0.25], [-0.25, -0.25]] as const) {
        if (blocked(Math.floor(x + ox), Math.floor(z + oz))) return false;
      }
    }
    return true;
  };
  const out: [number, number][] = [];
  let anchor = from;
  let i = 0;
  while (i < path.length) {
    let j = path.length - 1;
    while (j > i && !clear(anchor, path[j]!)) j--;
    out.push(path[j]!);
    anchor = path[j]!;
    i = j + 1;
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ the crowd
export interface CrowdOptions {
  /** which sprite sheets exist (sprites.json keys); missing characters use the villager sheet */
  hasSprite?: (key: string) => boolean;
  /** solid cells for walking (defaults: water, map edge, buildings except belts and other flat ones) */
  blocked?: (cx: number, cz: number) => boolean;
}

export class Crowd {
  agents: CrowdAgent[] = [];
  private byKey = new Map<string, CrowdAgent>();
  private hasSprite: (key: string) => boolean;
  private blockedFn: ((cx: number, cz: number) => boolean) | undefined;
  /** cells taken by buildings (rebuilt when the building list changes) */
  private solid = new Set<number>();
  private solidSig = '';

  constructor(private w: World, opts: CrowdOptions = {}) {
    this.hasSprite = opts.hasSprite ?? (() => true);
    this.blockedFn = opts.blocked;
  }

  /** Follows a new World (new game / load): everyone appears at their spot. */
  setWorld(w: World): void {
    this.w = w;
    this.agents = [];
    this.byKey.clear();
    this.solidSig = '';
  }

  blocked = (cx: number, cz: number): boolean => {
    if (this.blockedFn) return this.blockedFn(cx, cz);
    const w = this.w;
    const M = w.state.map;
    if (cx < 0 || cz < 0 || cx >= M.width || cz >= M.height) return true;
    if (w.rt.tileTags[M.tiles[cz * M.width + cx] ?? 0]?.[0] === 'water') return true;
    return this.solid.has(cz * M.width + cx);
  };

  private refreshSolid(): void {
    const w = this.w;
    const bs = w.state.buildings;
    const sig = `${bs.length}:${bs.length ? bs[bs.length - 1]!.uid : ''}:${w.state.tick === 0 ? 0 : bs.reduce((a, b) => a + b.cx * 7 + b.cz * 13 + b.rot, 0)}`;
    if (sig === this.solidSig) return;
    this.solidSig = sig;
    this.solid.clear();
    const M = w.state.map;
    const home = w.state.player.world;
    for (const b of bs) {
      if (b.world !== home) continue;
      const d = w.db.buildings.get(b.id);
      if (!d || d.kind === 'belt') continue; // belts are walked over (as the player does)
      const [fw, fd] = (b.rot % 2 === 1 ? [d.size[1], d.size[0]] : [d.size[0], d.size[1]]) as [number, number];
      for (let z = b.cz; z < b.cz + fd; z++) for (let x = b.cx; x < b.cx + fw; x++) this.solid.add(z * M.width + x);
    }
  }

  /** Who should be on the map: recruited characters not away, then villagers (capped). Sorted for determinism. */
  private roster(): { key: string; char?: string; at?: string }[] {
    const w = this.w;
    const away = awayChars(w);
    const out: { key: string; char?: string; at?: string }[] = [];
    for (const id of Object.keys(w.state.chars).sort()) {
      const st = w.state.chars[id]!;
      if (!st.recruited || away.has(id)) continue;
      out.push({ key: id, char: id, ...(st.at ? { at: st.at } : {}) });
    }
    const villAt = w.state.buildings.filter((b) => b.worker === 'villager').map((b) => b.uid);
    const nv = Math.min(MAX_VILLAGERS, Math.max(w.state.villagers, 0));
    for (let i = 0; i < nv; i++) {
      const at = villAt[i];
      out.push({ key: `villager:${i}`, ...(at ? { at } : {}) });
    }
    return out;
  }

  /** A walkable cell next to a building's footprint, facing it: the first free one clockwise from its front. */
  workSpot(uid: string, salt = 0): [number, number] | undefined {
    const w = this.w;
    const b = w.state.buildings.find((x) => x.uid === uid);
    const d = b ? w.db.buildings.get(b.id) : undefined;
    if (!b || !d) return undefined;
    const [fw, fd] = (b.rot % 2 === 1 ? [d.size[1], d.size[0]] : [d.size[0], d.size[1]]) as [number, number];
    const ring: [number, number][] = [];
    // front (south) edge first, then east, north, west
    for (let x = b.cx; x < b.cx + fw; x++) ring.push([x, b.cz + fd]);
    for (let z = b.cz + fd - 1; z >= b.cz; z--) ring.push([b.cx + fw, z]);
    for (let x = b.cx + fw - 1; x >= b.cx; x--) ring.push([x, b.cz - 1]);
    for (let z = b.cz; z < b.cz + fd; z++) ring.push([b.cx - 1, z]);
    const mid = Math.floor(fw / 2);
    const order = ring.map((c, i) => ({ c, i: (i - mid + ring.length + salt) % ring.length })).sort((a, b2) => a.i - b2.i);
    for (const { c } of order) if (!this.blocked(c[0], c[1])) return [c[0] + 0.5, c[1] + 0.5];
    return undefined;
  }

  /** The idle spot n of the ring around the Storehouse (radius 2..4 cells out from its footprint). */
  idleSpot(key: string, n: number): [number, number] {
    const w = this.w;
    const sh = w.state.buildings.find((b) => b.id === 'storehouse' && b.world === w.state.player.world);
    const cx = sh ? sh.cx + 1.5 : w.state.player.x;
    const cz = sh ? sh.cz + 1.5 : w.state.player.z;
    for (let tries = 0; tries < 24; tries++) {
      const h = hash(key, n, tries);
      const ang = ((h % 3600) / 3600) * Math.PI * 2;
      const r = 3 + ((h >>> 12) % 300) / 100; // 3..6 cells from the centre
      const x = Math.floor(cx + Math.cos(ang) * r);
      const z = Math.floor(cz + Math.sin(ang) * r);
      if (!this.blocked(x, z)) return [x + 0.5, z + 0.5];
    }
    return [cx, cz + 3];
  }

  /** One crowd step per sim tick (call after the sim ticks). */
  tick(): void {
    const w = this.w;
    const dt = w.db.dt;
    this.refreshSolid();
    const want = this.roster();
    const keep = new Set(want.map((r) => r.key));
    this.agents = this.agents.filter((a) => keep.has(a.key));
    for (const k of [...this.byKey.keys()]) if (!keep.has(k)) this.byKey.delete(k);
    for (const r of want) {
      let a = this.byKey.get(r.key);
      const sprite = r.char && this.hasSprite(r.char) ? r.char : 'villager';
      if (!a) {
        const spot = (r.at ? this.workSpot(r.at) : undefined) ?? this.idleSpot(r.key, 0);
        a = { key: r.key, sprite, x: spot[0], z: spot[1], px: spot[0], pz: spot[1], dir: 4, anim: 'idle', phase: (hash(r.key) % 1000) / 1000,
          goal: spot, path: [], wanderAt: w.state.tick + w.db.hz * (4 + (hash(r.key, 1) % 12)), ...(r.char ? { char: r.char } : {}), ...(r.at ? { at: r.at } : {}) };
        this.byKey.set(r.key, a);
        this.agents.push(a);
      }
      a.sprite = sprite;
      // new goal: assignment changed, or an idle wander is due
      if (r.at !== a.at) {
        if (r.at) a.at = r.at;
        else delete a.at;
        this.retarget(a, (r.at ? this.workSpot(r.at) : undefined) ?? this.idleSpot(a.key, w.state.tick));
      } else if (!a.at && w.state.tick >= a.wanderAt && a.path.length === 0) {
        this.retarget(a, this.idleSpot(a.key, w.state.tick));
        a.wanderAt = w.state.tick + w.db.hz * (6 + (hash(a.key, w.state.tick) % 14));
      } else if (a.at && a.path.length === 0 && this.blocked(Math.floor(a.goal[0]), Math.floor(a.goal[1]))) {
        // something was built on the work spot
        const s = this.workSpot(a.at);
        if (s) this.retarget(a, s);
      }
      this.move(a, dt);
    }
    this.agents.sort((p, q) => (p.key < q.key ? -1 : p.key > q.key ? 1 : 0));
  }

  private retarget(a: CrowdAgent, goal: [number, number]): void {
    a.goal = goal;
    const M = this.w.state.map;
    const p = findPath(this.blocked, M.width, M.height, [a.x, a.z], goal);
    a.path = p ? smoothPath(this.blocked, [a.x, a.z], p) : [];
    if (!p) {
      // no way there: step straight to it (out of a sealed-in corner) rather than stand still forever
      a.path = [goal];
    }
  }

  private move(a: CrowdAgent, dt: number): void {
    a.px = a.x;
    a.pz = a.z;
    let left = CROWD_SPEED * dt;
    let moved = false;
    while (left > 1e-6 && a.path.length > 0) {
      const [tx, tz] = a.path[0]!;
      const dx = tx - a.x;
      const dz = tz - a.z;
      const d = Math.hypot(dx, dz);
      if (d < 1e-6) {
        a.path.shift();
        continue;
      }
      // a building went up on the way: find a new way
      if (this.blocked(Math.floor(tx), Math.floor(tz)) && a.path.length > 1) {
        this.retarget(a, a.goal);
        break;
      }
      const k = Math.min(left, d);
      a.x += (dx / d) * k;
      a.z += (dz / d) * k;
      a.dir = dirOf(dx, dz);
      left -= k;
      moved = true;
      if (k >= d - 1e-9) a.path.shift();
    }
    const prev = a.anim;
    if (moved) {
      a.anim = 'walk';
    } else if (a.at) {
      const b = this.w.state.buildings.find((x) => x.uid === a.at);
      a.anim = b?.status === 'working' ? 'work' : 'idle';
      if (b) {
        const d = this.w.db.buildings.get(b.id);
        const [fw, fd] = d ? ((b.rot % 2 === 1 ? [d.size[1], d.size[0]] : [d.size[0], d.size[1]]) as [number, number]) : [1, 1];
        a.dir = dirOf(b.cx + fw / 2 - a.x, b.cz + fd / 2 - a.z);
      }
    } else {
      a.anim = 'idle';
    }
    a.phase = prev === a.anim ? a.phase + dt : 0;
  }

  /** Positions for drawing, interpolated between the last two ticks (alpha 0..1). */
  view(alpha: number): { key: string; sprite: string; char?: string; x: number; z: number; dir: Dir8; anim: CrowdAgent['anim']; phase: number; at?: string }[] {
    return this.agents.map((a) => ({
      key: a.key, sprite: a.sprite, x: a.px + (a.x - a.px) * alpha, z: a.pz + (a.z - a.pz) * alpha, dir: a.dir, anim: a.anim,
      phase: a.phase + alpha * this.w.db.dt, ...(a.char ? { char: a.char } : {}), ...(a.at ? { at: a.at } : {}),
    }));
  }

  /** Fingerprint of every body's state (tests: determinism). */
  signature(): string {
    return this.agents.map((a) => `${a.key}@${a.x.toFixed(4)},${a.z.toFixed(4)}:${a.dir}:${a.anim}`).join('|');
  }
}
