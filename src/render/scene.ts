// The static part of what the renderer draws, rebuilt only when the building set, node states or loaded sprites
// change: per-building sprite and sheet row (belt shapes from their neighbours), sort keys, power wires (a minimum
// spanning tree over the poles and generators that are in reach of each other, like the sim's networks) and the
// gather nodes.
import type { BuildingDef, ItemDef } from '../data/types';
import type { BuildingView, NodeState } from '../sim/index';
import { fallbackHeight, NODE_VARIANTS, buildingFallbackSprite, nodeSprite } from './procedural';
import { hash3, valueNoise } from './noise';
import { COMPASS, DIR, HEIGHT_PX } from './projection';
import type { Sprite, SpriteStore } from './sprites';

export interface RB {
  uid: string;
  id: string;
  def: BuildingDef;
  kind: string;
  cx: number;
  cz: number;
  rot: number;
  w: number;
  d: number;
  /** footprint centre, cells */
  gx: number;
  gz: number;
  sprite: Sprite;
  row: number;
  beltRow?: string;
  /** y-sort key: the footprint's front (south) edge */
  sortZ: number;
  /** visual height in cells (status icon and wire placement) */
  hv: number;
  /** animation phase offset, seconds */
  phase: number;
  /** inserters: arm sprite when shipped */
  arm?: Sprite;
  tier: number;
  /** power wire attach point: texture px offset from the footprint centre on the ground */
  wire?: [number, number];
  /** is drawn on the ground layer (belts) */
  flat: boolean;
  /** underground belts: entrance or exit (paired along the line like the sim) */
  ug?: 'in' | 'out';
  /** the sheet animates on the clock regardless of status (belt-like pieces: splitter vane, underground surface) */
  clock?: boolean;
}

export interface RN {
  id: number;
  kind: string;
  item: string;
  cx: number;
  cz: number;
  variant: number;
  empty: boolean;
  sprite: Sprite;
  /** sheet cell to draw (column, row) */
  col: number;
  row: number;
  /** an emptied node drawn from its full art, faded (deposit sheets have no empty row) */
  faded: boolean;
  /** visual height in cells (picking) */
  tall: number;
}

/** Tree species sheets (sprites.json `tree_<species>`, rows v0..v2) with their share of the forest. */
const TREE_SPECIES: [string, number][] = [['cedar', 0.26], ['maple', 0.22], ['black_pine', 0.2], ['ginkgo', 0.18], ['bamboo', 0.14]];
/** Node items that have a `deposit_<item>` sheet (4 richness stages x 6 variations, stage-major rows). */
const DEPOSIT_STAGES = 4;
const DEPOSIT_VARIATIONS = 6;

/** Richness stage 1..4 of a gather node (left / max); 0 = empty. */
export function nodeStage(left: number, max: number): number {
  if (left <= 0) return 0;
  return Math.max(1, Math.min(DEPOSIT_STAGES, Math.ceil((DEPOSIT_STAGES * left) / Math.max(1, max))));
}

export interface Wire {
  a: RB;
  b: RB;
}

const BELTISH = new Set(['belt', 'splitter', 'underground', 'unloader']);

function tierOf(def: BuildingDef): number {
  if (def.kind === 'belt' || def.kind === 'splitter' || def.kind === 'underground') {
    const t = def.ticks ?? 2;
    return t >= 3 ? 0 : t === 2 ? 1 : t === 1 ? 2 : 3;
  }
  if (def.kind === 'inserter') return (def.power ?? 0) > 0 ? ((def.ticks ?? 3) <= 2 ? 2 : 1) : 0;
  return def.arc <= 2 ? 0 : def.arc <= 4 ? 1 : def.arc <= 8 ? 2 : 3;
}

export class Scene {
  buildings: RB[] = [];
  flat: RB[] = [];
  objects: RB[] = [];
  inserters: RB[] = [];
  byUid = new Map<string, RB>();
  nodes: RN[] = [];
  wires: Wire[] = [];
  /** cell index -> building (home world) */
  grid = new Map<number, RB>();
  /**
   * Colony Platforms (def.kind 'platform'): a floor layer of their own, like the sim's rt.floors. Drawn by the terrain
   * under everything (render/terrain.ts setFloors), never sorted with the buildings, cast no shadow, and kept out of
   * `grid` (the player walks on them; buildings stand on them).
   */
  floors: RB[] = [];
  /** cell index -> Colony Platform */
  floorGrid = new Map<number, RB>();
  version = 0;
  private sig = '';

  constructor(
    private readonly store: SpriteStore,
    private readonly defs: Map<string, BuildingDef>,
    private readonly items: Map<string, ItemDef>,
    private readonly mapW: number,
  ) {}

  /** Rebuilds when anything structural changed; returns true when it did. */
  update(views: BuildingView[], nodes: NodeState[], spriteVersion: number): boolean {
    let h = 0;
    for (const b of views) h = (Math.imul(h, 31) + (parseInt(b.uid.slice(1), 10) * 4 + b.rot)) | 0;
    // node art changes when a node empties / regrows and when a deposit node crosses a richness stage
    let nh = 0;
    for (const n of nodes) {
      const st = nodeStage(n.left, n.max);
      if (st !== DEPOSIT_STAGES) nh = (Math.imul(nh, 31) + n.id * 5 + st) | 0;
    }
    const sig = `${views.length}:${h}:${nodes.length}:${nh}:${spriteVersion}`;
    if (sig === this.sig) return false;
    this.sig = sig;
    this.rebuild(views, nodes);
    this.version++;
    return true;
  }

  spriteFor(def: BuildingDef, w: number, d: number): Sprite {
    const real = this.store.get(def.id);
    if (real) {
      const e = real.e;
      const directional = (e.rows?.length ?? 0) > 0;
      // a sheet drawn for the unrotated footprint can't stand in for a rotated non-square one
      if (directional || (Math.round(e.cellsW) === w && Math.round(e.cellsH) === d) || def.kind === 'belt') return real;
    }
    return this.store.procedural(`${def.id}@${w}x${d}`, () => buildingFallbackSprite(def, w, d, this.items.get(def.id)?.color));
  }

  private rebuild(views: BuildingView[], nodes: NodeState[]): void {
    this.buildings = [];
    this.floors = [];
    this.byUid.clear();
    this.grid.clear();
    this.floorGrid.clear();
    for (const v of views) {
      const def = this.defs.get(v.id);
      if (!def) continue;
      if (def.kind === 'platform') {
        const rb: RB = {
          uid: v.uid, id: v.id, def, kind: def.kind, cx: v.cx, cz: v.cz, rot: v.rot, w: v.w, d: v.d, gx: v.cx + v.w / 2,
          gz: v.cz + v.d / 2, sprite: this.spriteFor(def, v.w, v.d), row: 0, sortZ: v.cz + v.d, hv: 0.1, phase: 0, tier: 0, flat: true,
        };
        this.floors.push(rb);
        this.byUid.set(rb.uid, rb);
        for (let x = v.cx; x < v.cx + v.w; x++) for (let z = v.cz; z < v.cz + v.d; z++) this.floorGrid.set(z * this.mapW + x, rb);
        continue;
      }
      const sprite = this.spriteFor(def, v.w, v.d);
      const rb: RB = {
        uid: v.uid, id: v.id, def, kind: def.kind, cx: v.cx, cz: v.cz, rot: v.rot, w: v.w, d: v.d,
        gx: v.cx + v.w / 2, gz: v.cz + v.d / 2, sprite, row: 0, sortZ: v.cz + v.d, hv: fallbackHeight(def),
        phase: hash3(parseInt(v.uid.slice(1), 10), 7) * 10, tier: tierOf(def), flat: def.kind === 'belt',
      };
      if (sprite.rowOf.size > 0 && def.kind !== 'belt') rb.row = sprite.rowOf.get(COMPASS[v.rot]!) ?? 0;
      if (def.kind === 'splitter' || def.kind === 'underground') rb.clock = true;
      if (def.kind === 'inserter' && !sprite.procedural && sprite.e.arm) {
        const arm = this.store.get(sprite.e.arm);
        if (arm) rb.arm = arm;
      }
      this.buildings.push(rb);
      this.byUid.set(rb.uid, rb);
      for (let x = v.cx; x < v.cx + v.w; x++) for (let z = v.cz; z < v.cz + v.d; z++) this.grid.set(z * this.mapW + x, rb);
    }
    // belt shapes: straight unless fed from exactly one side and not from behind
    const at = (x: number, z: number) => this.grid.get(z * this.mapW + x);
    for (const rb of this.buildings) {
      if (rb.kind !== 'belt') continue;
      const feeds = (m: number) => {
        const [dx, dz] = DIR[m]!;
        const n = at(rb.cx - dx, rb.cz - dz);
        return n !== undefined && BELTISH.has(n.kind) && n.rot === m;
      };
      let row: string = COMPASS[rb.rot]!;
      if (!feeds(rb.rot)) {
        const l = (rb.rot + 3) % 4;
        const r = (rb.rot + 1) % 4;
        const fl = feeds(l);
        const fr = feeds(r);
        if (fl !== fr) row = `${COMPASS[fl ? l : r]}-${COMPASS[rb.rot]}`;
      }
      // straight runs get the drum pieces at their ends when the sheet has them (rows N-start .. W-end)
      if (row === COMPASS[rb.rot]) {
        const c = COMPASS[rb.rot]!;
        const [dx, dz] = DIR[rb.rot]!;
        const front = at(rb.cx + dx, rb.cz + dz);
        const fed = feeds(rb.rot) || feeds((rb.rot + 1) % 4) || feeds((rb.rot + 3) % 4);
        const open = front === undefined || !BELTISH.has(front.kind) || front.rot === (rb.rot + 2) % 4;
        if (!fed && rb.sprite.rowOf.has(`${c}-start`)) row = `${c}-start`;
        else if (open && rb.sprite.rowOf.has(`${c}-end`)) row = `${c}-end`;
      }
      rb.beltRow = row;
      rb.row = rb.sprite.rowOf.get(row) ?? rb.sprite.rowOf.get(COMPASS[rb.rot]!) ?? 0;
    }
    // underground belts: entrance or exit (rows in_N..in_W, out_N..out_W)
    const ugRole = new Map<RB, 'in' | 'out'>();
    const roleOf = (rb: RB, guard = 0): 'in' | 'out' => {
      const hit = ugRole.get(rb);
      if (hit) return hit;
      const partner = guard < 64 ? undergroundBehind(rb, at) : undefined;
      // the nearest same-id underground behind, if it is an entrance, sends its items here (sim stepBelt)
      const role = partner && roleOf(partner, guard + 1) === 'in' ? 'out' : 'in';
      ugRole.set(rb, role);
      return role;
    };
    for (const rb of this.buildings) {
      if (rb.kind !== 'underground') continue;
      rb.ug = roleOf(rb);
      const name = `${rb.ug}_${COMPASS[rb.rot]}`;
      if (rb.sprite.rowOf.has(name)) rb.row = rb.sprite.rowOf.get(name)!;
    }
    this.flat = this.buildings.filter((b) => b.flat).sort((a, b) => a.cz - b.cz || a.cx - b.cx);
    this.objects = this.buildings.filter((b) => !b.flat);
    this.inserters = this.buildings.filter((b) => b.kind === 'inserter');
    // power wires
    const poles = this.buildings.filter((b) => b.kind === 'pole' || b.kind === 'generator');
    for (const p of poles) {
      const e = p.sprite.e;
      const wp = e.points?.['wire'];
      if (p.kind === 'pole' && wp) p.wire = [wp[0] - e.anchorX, wp[1] - e.anchorY];
      else p.wire = [0, -(p.kind === 'pole' ? p.hv * 0.95 : Math.min(p.hv, 1.6) * 0.85) * HEIGHT_PX];
    }
    const edges: [number, number, number][] = [];
    for (let i = 0; i < poles.length; i++) {
      for (let j = i + 1; j < poles.length; j++) {
        const a = poles[i]!;
        const b = poles[j]!;
        const ra = a.kind === 'pole' ? a.def.reach ?? 7 : 4;
        const rbb = b.kind === 'pole' ? b.def.reach ?? 7 : 4;
        const dd = Math.hypot(a.gx - b.gx, a.gz - b.gz);
        if (dd <= Math.max(ra, rbb)) edges.push([dd, i, j]);
      }
    }
    edges.sort((x, y) => x[0] - y[0]);
    const parent = poles.map((_, i) => i);
    const find = (i: number): number => {
      while (parent[i] !== i) i = parent[i] = parent[parent[i]!]!;
      return i;
    };
    this.wires = [];
    for (const [, i, j] of edges) {
      const ri = find(i);
      const rj = find(j);
      if (ri === rj) continue;
      parent[ri] = rj;
      this.wires.push({ a: poles[i]!, b: poles[j]! });
    }
    // nodes
    this.nodes = [];
    for (const n of nodes) this.nodes.push(this.nodeArt(n));
  }

  /** The art for a gather node: a terrain sheet (tree_<species>, brush, deposit_<item>) when shipped, else the
   * procedural prop. Species, variants and deposit variations are deterministic per node. */
  private nodeArt(n: NodeState): RN {
    const variant = Math.floor(hash3(n.cx, n.cz, 3) * NODE_VARIANTS);
    const empty = n.left <= 0;
    const base: RN = {
      id: n.id, kind: n.kind, item: n.item, cx: n.cx, cz: n.cz, variant, empty, sprite: undefined as unknown as Sprite,
      col: 0, row: 0, faded: false, tall: n.kind === 'tree' ? 1.6 : 0.5,
    };
    const proc = (): RN => {
      // a shipped node_<kind>_<item> sheet (planet piles, crystals, pebbles per item), else node_<kind>, else the
      // procedural prop in this item's colour (keyed by colour: Mars' ice and Europa's ice are both "ice" nodes)
      const color = this.items.get(n.item)?.color;
      const sprite = this.store.get(`node_${n.kind}_${n.item}`) ?? this.store.get(`node_${n.kind}`)
        ?? this.store.procedural(`node:${n.kind}:${color ?? ''}`, () => nodeSprite(n.kind, color));
      base.sprite = sprite;
      base.row = sprite.rowOf.get(empty ? 'empty' : 'full') ?? 0;
      base.col = Math.min(variant, sprite.sheet.cols - 1);
      return base;
    };
    const rowOr = (sp: Sprite, i: number) => Math.min(i, Math.max(0, (sp.e.rows?.length ?? sp.sheet.rows) - 1));
    if (n.kind === 'tree') {
      if (empty) return proc(); // a stump reads as "felled"; the tree sheets have no empty row
      const sp = this.treeSheet(n);
      if (!sp) return proc();
      const red = sp.e['redRow'] as number | undefined;
      const rows = sp.e.rows?.length ?? sp.sheet.rows;
      // maple: the red row is the occasional one (ART_DIRECTION 7.5)
      let v = Math.floor(hash3(n.id, n.cx, 41) * rows);
      if (red !== undefined && v === red && hash3(n.id, n.cz, 42) > 0.3) v = (red + 1 + Math.floor(hash3(n.id, 7, 43) * (rows - 1))) % rows;
      base.sprite = sp;
      base.row = rowOr(sp, v);
      base.tall = Math.max(1.2, (sp.e.anchorY - 12) / HEIGHT_PX);
      return base;
    }
    if (n.kind === 'fiber') {
      const sp = this.store.get('brush');
      if (!sp || empty) return proc();
      base.sprite = sp;
      base.row = rowOr(sp, Math.floor(hash3(n.id, n.cx, 44) * (sp.e.rows?.length ?? sp.sheet.rows)));
      return base;
    }
    const dep = this.store.get(`deposit_${n.item}`);
    if (dep) {
      const stages = (dep.e['stages'] as number | undefined) ?? DEPOSIT_STAGES;
      const vars = (dep.e['variations'] as number | undefined) ?? DEPOSIT_VARIATIONS;
      const st = Math.max(1, Math.min(stages, Math.ceil((stages * Math.max(0, n.left)) / Math.max(1, n.max))));
      const k = Math.floor(hash3(n.id, n.cz, 45) * vars);
      base.sprite = dep;
      base.row = rowOr(dep, ((empty ? 1 : st) - 1) * vars + k);
      base.faded = empty;
      return base;
    }
    return proc();
  }

  /** Tree species from a coarse noise field (groves of one species with strays), falling back to any loaded sheet. */
  private treeSheet(n: NodeState): Sprite | undefined {
    // value noise bunches around 0.5: stretch it so every species gets its groves
    const grove = Math.max(0, Math.min(0.999, (valueNoise(n.cx / 7, n.cz / 7, 4096, 91) - 0.5) * 1.8 + 0.5));
    const u = hash3(n.id, n.cz, 40) < 0.22 ? hash3(n.cx, n.id, 47) : grove;
    let acc = 0;
    let pick = TREE_SPECIES[TREE_SPECIES.length - 1]![0];
    for (const [sp, w] of TREE_SPECIES) {
      acc += w;
      if (u < acc) { pick = sp; break; }
    }
    const hit = this.store.get(`tree_${pick}`);
    if (hit) return hit;
    for (const [sp] of TREE_SPECIES) {
      const other = this.store.get(`tree_${sp}`);
      if (other) return other;
    }
    return undefined;
  }
}

/** The nearest same-id, same-direction underground behind `rb` within its reach (+1, like the sim's search). */
function undergroundBehind(rb: RB, at: (x: number, z: number) => RB | undefined): RB | undefined {
  const [dx, dz] = DIR[rb.rot]!;
  const reach = rb.def.reach ?? 4;
  for (let i = 1; i <= reach + 1; i++) {
    const o = at(rb.cx - dx * i, rb.cz - dz * i);
    if (o && o.id === rb.id && o.rot === rb.rot) return o;
  }
  return undefined;
}
