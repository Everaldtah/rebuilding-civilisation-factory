// The Versus raid arena (src/sim/raid.ts through src/game/versus.ts): drawn instead of the area while the player's
// body is in a raid, the way journey.ts draws a voyage. The arena is a world of its own drawn by a second Renderer
// (RaidView): the defender's world ground (its area palette, forest and brush away from the base), the defender's real
// buildings with their sheets (turret heads aimed, Tesla strikers, the shield dome generator's loop, EMP mines armed /
// spent, the watchtower, vaults), the fighters on their character sheets (the player's avatar or suit), Sentry Drones,
// guard mechs and the raid fleet as combat units (render/combat.ts: swings, hits, falls), shots / zaps / blasts through
// CombatFx, and the arena's own layers: the raid ring, the drop pod, team rings and team bands, the shield domes as soft
// bubbles, the vault parts over the vault storehouses, breaches, sail strikes, bars, labels and the minimap. The arena's
// sheets (art/REQUESTS.md 17: raid_ring, drop_pod, vault_core, vault, sentry_drone, fx_breach, fx_sail_strike) are lazy
// (fx/, units/); until one has loaded its procedural fallback draws.
import type { BuildingDef } from '../data/types';
import type { BuildingView, MapState, NodeState } from '../sim/index';
import type { RaidFx } from '../sim/raid';
import { AMBER, DAWNWATER, FONT, rgba, SLATE, STATE, TEXT, WORLD } from '../ui/tokens';
import { paletteOf } from './areas';
import { DYING_SECS, drawBar, drawTinted, hasLens, type CombatFx, type MechDraw, type UnitDraw } from './combat';
import { drawSmoke, emitterKind, type SmokeSource } from './fx';
import type { Snap } from './interp';
import type { PlayerLooks } from './looks';
import { hash3, valueNoise } from './noise';
import { haloText } from './procedural';
import { HEIGHT_PX, P } from './projection';
import type { FrameState, RenderStats, ViewCam } from './renderer';
import { frameCell, loopCell, pointAt, type Sprite, type SpriteEntry, type SpriteStore } from './sprites';
import type { TerrainPalette } from './terrain';

export interface RaidStructDraw {
  key: string;
  id: string;
  kind: 'core' | 'vault' | 'defence';
  name: string;
  /** footprint centre, studs from the core's centre */
  x: number;
  z: number;
  r: number;
  /** sim rot 0..3 */
  rot: number;
  hp: number;
  hpMax: number;
  dead: boolean;
  vault: boolean;
  /** a working defence (a manned watchtower, a turret, a dome generator) */
  armed: boolean;
  /** an EMP mine that went off and waits to re-arm */
  spent: boolean;
  /** a shield dome generator's dome (pool share, radius in studs) */
  dome?: { frac: number; radius: number };
  /** under a dome */
  domed?: boolean;
  /** fired within the last moment (aim point, studs) */
  aim?: [number, number];
  /** where the head last aimed (studs) */
  lastAim?: [number, number];
  /** seconds since its last shot / blow taken / fall */
  shotAgo?: number;
  hitAgo?: number;
  downAgo?: number;
}

export interface RaidFighterDraw {
  key: string;
  side: 'raid' | 'def';
  name: string;
  x: number;
  z: number;
  hp: number;
  hpMax: number;
  shield: number;
  down: boolean;
  me: boolean;
  piloting: boolean;
  firing: boolean;
  /** radians clockwise from north */
  facing: number;
  moving: boolean;
  shotAgo?: number;
  hitAgo?: number;
  downAgo?: number;
}

export interface RaidGuardDraw {
  key: string;
  kind: 'drone' | 'mech';
  /** sentry_drone, or the mech's vehicle id */
  id: string;
  name: string;
  x: number;
  z: number;
  hp: number;
  hpMax: number;
  dead: boolean;
  stunned: boolean;
  facing: number;
  moving: boolean;
  /** studs across */
  size: number;
  aim?: [number, number];
  shotAgo?: number;
  hitAgo?: number;
  downAgo?: number;
}

export interface RaidUnitDraw {
  id: number;
  kind: string;
  cls: string;
  x: number;
  z: number;
  hp: number;
  hpMax: number;
  dead: boolean;
  piloted: boolean;
  firing: boolean;
  facing: number;
  moving: boolean;
  size: number;
  /** a squad's bots */
  bots: number;
  /** its target (studs) */
  aim: [number, number];
  shotAgo?: number;
  hitAgo?: number;
  downAgo?: number;
}

export interface RaidDraw {
  /** the raid (a new id builds a new arena) */
  id: string;
  seed: number;
  /** the defender's world: the arena's ground palette */
  world: string;
  /** studs per cell (data config CELL) */
  cell: number;
  /** my side */
  side: 'raid' | 'def';
  /** arena seconds */
  t: number;
  phase: 'approach' | 'lobby' | 'fight' | 'over';
  /** studs: the camera centre (my fighter, else the core) */
  cx: number;
  cz: number;
  /** the game camera's CSS px per cell (the arena draws at 2/3 of it, 20..96) */
  zoom: number;
  /** the raid ring and the arena's bounds (studs) */
  radius: number;
  bounds: number;
  pod: [number, number];
  structs: RaidStructDraw[];
  props: { id: string; x: number; z: number; rot: number }[];
  guards: RaidGuardDraw[];
  fighters: RaidFighterDraw[];
  units: RaidUnitDraw[];
  /** effects with their age (seconds) */
  fx: { fx: RaidFx; age: number }[];
  /** my avatar's sheet (game.ts avatarSheet for the arena's world) */
  avatar?: { sprite: string; fallbacks: string[]; looks?: PlayerLooks };
}

/** The arena's own layers, drawn by the arena renderer between its passes (renderer.ts). */
export interface ArenaHooks {
  /** building uids drawn as wrecks (soot-dark) */
  wrecks: Set<string>;
  /** building uid -> hit flash 0..1 */
  flash: Map<string, number>;
  /** on the ground, after the combat ground layer: the ring, the pod, team rings, dome footprints */
  ground(g: CanvasRenderingContext2D, ox: number, oy: number, s: number, ui: number, now: number): void;
  /** right after a building's body in the y-sorted pass (`id` = the sheet drawn): the vault parts over a storehouse */
  after(g: CanvasRenderingContext2D, uid: string, id: string, ax: number, ay: number, s: number, now: number): void;
  /** over the objects, after the combat air effects: dome bubbles, vault lights, breaches, sail strikes */
  air(g: CanvasRenderingContext2D, ox: number, oy: number, s: number, ui: number, now: number): void;
  /** bars, labels, name tags and the minimap */
  top(g: CanvasRenderingContext2D, ox: number, oy: number, s: number, ui: number, now: number, W: number, H: number): void;
}

/** The parts of a Renderer the arena drives (a second Renderer, made by the home one: no import cycle at run time). */
export interface ArenaRenderer {
  readonly cfx: CombatFx;
  readonly stats: RenderStats;
  readonly terrain: { maxPx: number };
  push(snap: Snap, nodes: NodeState[]): void;
  setBuildings(views: BuildingView[], nodes?: NodeState[]): void;
  draw(f: FrameState): void;
  muzzle(from: [number, number], to: [number, number]): [number, number] | undefined;
  spritesChanged(): void;
}
export type ArenaFactory = (map: MapState, pal: TerrainPalette, defs: Map<string, BuildingDef>) => ArenaRenderer;

/** Team colours (art/REQUESTS.md 17): the raiders' red, the defenders' blue. */
export const TEAM = { raid: '#E05A4A', def: '#4A8FE0' } as const;
/** The vault core's amber (art/REQUESTS.md 17 vault_core). */
const VAULT_AMBER = '#F5B041';
/** The arena's own sheets (art/REQUESTS.md 17), fetched as an arena is built. */
export const RAID_SHEETS = ['raid_ring', 'drop_pod', 'vault_core', 'vault', 'sentry_drone', 'fx_breach', 'fx_sail_strike'] as const;
/** the drop pod's vent steam, times the chimney puff size */
const POD_STEAM = 2.2;
/** a Sentry Drone's guns, cells of height (the sheet's hover; the procedural drone flies higher) */
const DRONE_GUN_H = 0.75;

type Range = [number, number];
const animRange = (e: SpriteEntry, name: string, def: Range): Range => ((e.anims as Record<string, Range> | undefined)?.[name] ?? def);
const loopIn = (r: Range, t: number, fps: number): number => r[0] + (Math.max(0, Math.floor(t * fps)) % (r[1] - r[0] + 1));
const onceIn = (r: Range, t: number, fps: number): number => Math.min(r[1], r[0] + Math.max(0, Math.floor(t * fps)));

/**
 * The drop pod's frame (sprites.json drop_pod `anims`): `open` plays once as the arena opens (arena seconds `t`), then
 * `steam` loops while the raiders wait at the pod (approach, live lobby) and `idle` (cooled, the beacon blinking) in the
 * fight; `now` runs the loops.
 */
export function podFrame(e: SpriteEntry, t: number, phase: RaidDraw['phase'], now: number): number {
  const fps = e.fps || 8;
  const open = animRange(e, 'open', [0, 7]);
  if (t * fps < open[1] - open[0] + 1) return onceIn(open, t, fps);
  return loopIn(animRange(e, phase === 'approach' || phase === 'lobby' ? 'steam' : 'idle', phase === 'approach' || phase === 'lobby' ? [8, 15] : [16, 23]), now, fps);
}

/** A vault's frame (sprites.json vault_core / vault `anims`): breached once it falls (held), a blow's hit, else idle. */
export function vaultFrame(e: SpriteEntry, st: Pick<RaidStructDraw, 'dead' | 'hitAgo' | 'downAgo'>, now: number): number {
  const fps = e.fps || 8;
  if (st.dead) return onceIn(animRange(e, 'breached', [12, 15]), st.downAgo ?? 1e3, fps);
  const hit = animRange(e, 'hit', [8, 11]);
  if (st.hitAgo !== undefined && st.hitAgo * fps < hit[1] - hit[0] + 1) return onceIn(hit, st.hitAgo, fps);
  return loopIn(animRange(e, 'idle', [0, 7]), now, fps);
}
const DOME = '#8FE9FF';
/** cells of ground past the arena's bounds (the camera stops before the map edge) */
const MARGIN = 48;
const CHUNK = 16;
/** sheets land a blow on their 4th attack frame (game.ts ATK_LEAD); machines swing from their 3rd (game.ts swingOf) */
const ATK_LEAD = 0.375;
const MECH_LEAD = 0.25;
const HIT_SECS = 0.22;

/** Arena zoom (CSS px per cell) for the game camera's zoom: a little wider than home, never the map view. */
export function arenaZoom(camZoom: number): number {
  return Math.max(20, Math.min(96, camZoom * (2 / 3)));
}

/** Arena cells: the stud origin (the core's centre) sits at `o` so the defender's footprints land on whole cells. */
export function arenaOrigin(n: number, coreW: number): number {
  return n / 2 + ((coreW / 2) % 1);
}

/**
 * The arena's ground: the defender's world palette, worked ground inside the ring, forest and brush gathering outside
 * it (seeded by the raid), and a few trees / boulders past the ring (none on the raiders' path from the pod).
 */
export function arenaMap(n: number, o: number, ringCells: number, podZ: number, seed: number, bare: boolean): { map: MapState; nodes: NodeState[] } {
  const tiles = new Array<number>(n * n);
  const nodes: NodeState[] = [];
  const sd = seed % 997;
  let id = 1;
  for (let z = 0; z < n; z++) {
    for (let x = 0; x < n; x++) {
      const dx = x + 0.5 - o;
      const dz = z + 0.5 - o;
      const r = Math.hypot(dx, dz);
      const wild = Math.max(0, Math.min(1, (r - ringCells - 6) / 24));
      const path = Math.abs(dx) < 9 && dz > 0 && dz < podZ + 12;
      const f = valueNoise(x / 15, z / 15, 4096, 301 + sd) * 0.75 + valueNoise(x / 5, z / 5, 4096, 302 + sd) * 0.25;
      const b = valueNoise(x / 9 + 40, z / 9, 4096, 303 + sd);
      const forest = !path && f * wild > 0.5;
      const brush = !forest && b * (0.55 + 0.45 * wild) > 0.6;
      tiles[z * n + x] = forest ? 1 : brush ? 2 : 0;
      if (path || wild <= 0.3 || Math.hypot(dx, dz - podZ) < 22) continue;
      const h = hash3(x, z, 311 + sd);
      if (!bare && forest && h < 0.09) nodes.push({ id: id++, kind: 'tree', item: 'wood', cx: x, cz: z, left: 10, max: 10, base: 10 });
      else if (h > 0.9965) nodes.push({ id: id++, kind: bare ? 'boulder' : 'rock', item: 'stone', cx: x, cz: z, left: 10, max: 10, base: 10 });
    }
  }
  return { map: { width: n, height: n, tileTypes: ['ground', 'ground,forest', 'ground,brush'], tiles }, nodes };
}

/** Draws the arena through a second renderer (made on the first raid frame, dropped when the raid ends). */
/** A soft additive light (screen px). */
function haloAt(g: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, a: number): void {
  if (a <= 0.01 || r <= 0.5) return;
  const gl = g.createRadialGradient(x, y, 0, x, y, r);
  gl.addColorStop(0, rgba(color, Math.min(1, a)));
  gl.addColorStop(0.45, rgba(color, Math.min(1, a) * 0.35));
  gl.addColorStop(1, rgba(color, 0));
  const op = g.globalCompositeOperation;
  g.globalCompositeOperation = 'lighter';
  g.fillStyle = gl;
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
  g.globalCompositeOperation = op;
}

export class RaidView {
  private arena: ArenaRenderer | undefined;
  private id = '';
  private n = 0;
  /** the stud origin in cells */
  private o = 0;
  private c = 4;
  private defs: Map<string, BuildingDef>;
  private storeV = -1;
  private viewSig = '';
  private uidOf = new Map<string, string>();
  private viewOf = new Map<string, string>();
  private seen = new WeakSet<object>();
  private lastShot = new Map<string, number>();
  private lance = new Map<string, { t0: number; to: [number, number] }>();
  private domePool = new Map<string, { frac: number; flashT: number }>();
  private breaches: { x: number; z: number; r: number; t0: number }[] = [];
  private strikes: { x: number; z: number; side: 'raid' | 'def'; t0: number }[] = [];
  /** building uid -> its vault (this frame), and where its vault parts were drawn (screen px of the core) */
  private vaultOf = new Map<string, RaidStructDraw>();
  private vaultAt = new Map<string, [number, number]>();
  private d: RaidDraw | undefined;
  private now = 0;
  /** the arena clock between sim ticks (RaidDraw.t moves in 0.2 s steps): the tick seen and when it was first seen */
  private tick = { t: -1, at: 0 };
  private tSmooth = 0;
  private cam: { cx: number; cz: number; s: number; W: number; H: number } = { cx: 0, cz: 0, s: 32, W: 1, H: 1 };
  private readonly hooks: ArenaHooks;

  constructor(private readonly store: SpriteStore, defs: Map<string, BuildingDef>, private readonly make: ArenaFactory) {
    this.defs = defs;
    this.hooks = {
      wrecks: new Set(),
      flash: new Map(),
      ground: (g, ox, oy, s, ui, now) => this.drawGround(g, ox, oy, s, ui, now),
      after: (g, uid, id, ax, ay, s, now) => this.drawVault(g, uid, id, ax, ay, s, now),
      air: (g, ox, oy, s, ui, now) => this.drawAir(g, ox, oy, s, ui, now),
      top: (g, ox, oy, s, ui, now, W, H) => this.drawTop(g, ox, oy, s, ui, now, W, H),
    };
  }

  get stats(): RenderStats | undefined {
    return this.arena?.stats;
  }

  /** The arena for this frame (`home` = the home frame: camera, clock). */
  draw(home: FrameState, d: RaidDraw): void {
    const now = home.now;
    this.d = d;
    this.now = now;
    if (d.t !== this.tick.t) this.tick = { t: d.t, at: now };
    this.tSmooth = d.t + Math.min(0.25, Math.max(0, now - this.tick.at));
    if (!this.arena || this.id !== d.id) this.build(d);
    const arena = this.arena!;
    if (this.store.version !== this.storeV) {
      this.storeV = this.store.version;
      arena.spritesChanged();
    }
    this.syncViews(d);
    this.takeFx(d, arena, now);
    // the camera: my fighter (or the core) in the middle, held inside the map
    const cam = home.cam;
    const dpr = cam.dpr;
    const zoom = arenaZoom(d.zoom);
    const s = zoom * dpr;
    const W = Math.round(cam.vw * dpr);
    const H = Math.round(cam.vh * dpr);
    const hx = W / 2 / s;
    const hz = H / 2 / s;
    const clamp = (v: number, h: number) => (2 * h >= this.n ? this.n / 2 : Math.max(h, Math.min(this.n - h, v)));
    const ccx = clamp(this.o + d.cx / this.c, hx);
    const ccz = clamp(this.o + d.cz / this.c, hz);
    this.cam = { cx: ccx, cz: ccz, s, W, H };
    const origin: [number, number] = [Math.round(W / 2 - ccx * s), Math.round(H / 2 - ccz * s)];
    const view: ViewCam = { origin: () => origin, s, zoom, vw: cam.vw, vh: cam.vh, dpr };
    const f: FrameState = { cam: view, now, blend: 1, researching: false, showGrid: false, arena: this.hooks };
    const combat: NonNullable<FrameState['combat']> = { units: [], statues: [], mechs: [], rings: [], decoys: [] };
    this.actors(d, combat, f);
    f.combat = combat;
    arena.draw(f);
  }

  // ---------------------------------------------------------------------------------------------- the arena world
  private build(d: RaidDraw): void {
    this.id = d.id;
    this.c = d.cell || 4;
    const core = d.structs.find((st) => st.kind === 'core');
    const coreDef = core ? this.defs.get(core.id) : undefined;
    const coreW = coreDef ? (core!.rot % 2 === 1 ? coreDef.size[1] : coreDef.size[0]) : 3;
    const half = Math.ceil((d.bounds / this.c + MARGIN) / CHUNK) * CHUNK;
    this.n = half * 2;
    this.o = arenaOrigin(this.n, coreW);
    const pal = paletteOf(d.world);
    const { map, nodes } = arenaMap(this.n, this.o, d.radius / this.c, d.pod[1] / this.c, d.seed, pal.bare === true);
    const arena = this.make(map, pal, this.defs);
    this.store.prefetch(RAID_SHEETS);
    // the arena's chunk cache stays small (the home map keeps its own)
    arena.terrain.maxPx = 12e6;
    this.uidOf.clear();
    this.viewOf.clear();
    this.viewSig = '';
    this.seen = new WeakSet();
    this.lastShot.clear();
    this.lance.clear();
    this.domePool.clear();
    this.breaches = [];
    this.strikes = [];
    arena.push({ tick: 0, belts: [], arms: [], buildings: this.views(d) }, nodes);
    this.arena = arena;
    this.storeV = this.store.version;
  }

  /** studs -> arena cells */
  private cx(x: number): number {
    return this.o + x / this.c;
  }

  /** The defender's buildings as the arena's building views (defences live: aim, firing, dome on, mine spent). */
  private views(d: RaidDraw): BuildingView[] {
    const out: BuildingView[] = [];
    const add = (uid: string, id: string, x: number, z: number, rot: number, st?: RaidStructDraw) => {
      const def = this.defs.get(id);
      if (!def) return;
      const r = (rot & 3) as BuildingView['rot'];
      const w = r % 2 === 1 ? def.size[1] : def.size[0];
      const dd = r % 2 === 1 ? def.size[0] : def.size[1];
      const v: BuildingView = {
        uid, id, kind: def.kind, cx: Math.round(this.cx(x) - w / 2), cz: Math.round(this.cx(z) - dd / 2), rot: r, w, d: dd, lvl: 1, status: 'idle',
        progress: 0, powered: true,
      };
      if (st && !st.dead) {
        const firing = st.shotAgo !== undefined && st.shotAgo < 0.3;
        if (st.dome ? st.dome.frac > 0 : firing || (st.id === 'watchtower' && st.armed)) v.status = 'working';
        if (st.lastAim) v.aim = [this.cx(st.lastAim[0]), this.cx(st.lastAim[1])];
        if (st.spent) v.spent = true;
      }
      out.push(v);
    };
    for (const st of d.structs) {
      const uid = `a${st.key}`;
      this.uidOf.set(st.key, uid);
      this.viewOf.set(st.key, st.id);
      add(uid, st.id, st.x, st.z, st.rot, st);
    }
    d.props.forEach((p, i) => add(`p${i}`, p.id, p.x, p.z, p.rot));
    return out;
  }

  private syncViews(d: RaidDraw): void {
    let sig = '';
    for (const st of d.structs) {
      const firing = st.shotAgo !== undefined && st.shotAgo < 0.3;
      const aim = st.lastAim ? Math.round(Math.atan2(st.lastAim[0] - st.x, -(st.lastAim[1] - st.z)) / (Math.PI / 4)) : 9;
      sig += `${st.dead ? 1 : 0}${firing ? 1 : 0}${st.spent ? 1 : 0}${st.dome && st.dome.frac > 0 ? 1 : 0}${aim};`;
    }
    const wrecks = this.hooks.wrecks;
    wrecks.clear();
    this.hooks.flash.clear();
    this.vaultOf.clear();
    this.vaultAt.clear();
    for (const st of d.structs) {
      const uid = this.uidOf.get(st.key);
      if (!uid) continue;
      if (st.vault) this.vaultOf.set(uid, st);
      if (st.dead) wrecks.add(uid);
      else if (st.hitAgo !== undefined && st.hitAgo < HIT_SECS) this.hooks.flash.set(uid, 1 - st.hitAgo / HIT_SECS);
    }
    if (sig === this.viewSig) return;
    this.viewSig = sig;
    this.arena!.setBuildings(this.views(d));
  }

  // ---------------------------------------------------------------------------------------------- people and machines
  private actors(d: RaidDraw, out: NonNullable<FrameState['combat']>, f: FrameState): void {
    const X = (x: number) => this.cx(x);
    const hostile = (side: 'raid' | 'def') => side !== d.side;
    const atk = (ago: number | undefined, lead: number) => (ago !== undefined && ago < 1.2 ? ago + lead : undefined);
    const dying = (ago: number | undefined) => (ago !== undefined && ago < DYING_SECS ? ago : undefined);
    let n = 0;
    for (const fi of d.fighters) {
      n++;
      if (fi.piloting) continue;
      if (fi.me) {
        if (fi.down) {
          out.dead = true;
          continue;
        }
        f.player = {
          x: X(fi.x), z: X(fi.z), facing: fi.facing, walking: fi.moving, working: !fi.moving && fi.shotAgo !== undefined && fi.shotAgo < 0.6,
          sprite: d.avatar?.sprite ?? 'villager', fallbacks: d.avatar?.fallbacks ?? [], band: TEAM[fi.side],
          ...(d.avatar?.looks ? { looks: d.avatar.looks } : {}),
        };
        continue;
      }
      const dy = fi.down ? dying(fi.downAgo) : undefined;
      if (fi.down && dy === undefined) continue;
      const u: UnitDraw = {
        id: 9000 + n, kind: 'fighter', char: 'villager', name: fi.name, x: X(fi.x), z: X(fi.z), facing: fi.facing, size: 1, moving: fi.moving,
        flying: false, boss: false, hostile: hostile(fi.side), hp: fi.hp, max: fi.hpMax, stunned: false, workSwing: true, band: TEAM[fi.side],
        ...(fi.shield > 0 ? { shield: true } : {}),
      };
      const a = atk(fi.shotAgo, 0);
      if (a !== undefined) u.attackAgo = a;
      if (fi.hitAgo !== undefined) u.hitAgo = fi.hitAgo;
      if (dy !== undefined) u.dyingAgo = dy;
      out.units.push(u);
    }
    n = 0;
    for (const gd of d.guards) {
      n++;
      if (gd.kind === 'mech') {
        const m: MechDraw = {
          vid: gd.key, id: gd.id, x: X(gd.x), z: X(gd.z), facing: gd.facing, size: gd.size, hp: gd.hp, maxHp: gd.hpMax, wreck: gd.dead,
          stone: false, warming: false, piloted: gd.moving && !gd.dead, exo: false, hostile: d.side === 'raid',
        };
        const a = atk(gd.shotAgo, MECH_LEAD);
        if (a !== undefined && !gd.dead) m.attackAgo = a;
        if (gd.aim) m.aim = [X(gd.aim[0]), X(gd.aim[1])];
        out.mechs.push(m);
        continue;
      }
      const dy = gd.dead ? dying(gd.downAgo) : undefined;
      if (gd.dead && dy === undefined) continue;
      const u: UnitDraw = {
        // size scales only the procedural drone (a shipped sheet draws at its authored size)
        id: 9100 + n, kind: 'sentry_drone', look: 'sentry_drone', name: gd.name, x: X(gd.x), z: X(gd.z), facing: gd.facing, size: 2,
        moving: gd.moving, flying: true, boss: false, hostile: d.side === 'raid', hp: gd.hp, max: gd.hpMax, stunned: gd.stunned,
      };
      const a = atk(gd.shotAgo, ATK_LEAD);
      if (a !== undefined) u.attackAgo = a;
      if (gd.hitAgo !== undefined) u.hitAgo = gd.hitAgo;
      if (dy !== undefined) u.dyingAgo = dy;
      out.units.push(u);
    }
    for (const un of d.units) {
      const foe = d.side === 'def';
      if (un.cls === 'squad') {
        const dy = un.dead ? dying(un.downAgo) : undefined;
        if (un.dead && dy === undefined) continue;
        // a squad: its bots in a loose wedge round the squad's point; the leader carries the squad's bar
        const bots = Math.max(1, Math.min(6, un.bots || 5));
        for (let i = 0; i < bots; i++) {
          const an = un.facing + Math.PI + (i === 0 ? 0 : ((i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.7));
          const rr = i === 0 ? 0 : 0.7 + 0.15 * Math.ceil(i / 2);
          const u: UnitDraw = {
            id: 9200 + un.id * 8 + i, kind: 'strike_squad', look: 'strike_bot', name: 'Strike Squad', x: X(un.x) + Math.sin(an) * rr,
            z: X(un.z) - Math.cos(an) * rr, facing: un.facing, size: 0.85, moving: un.moving, flying: false, boss: false, hostile: foe,
            hp: i === 0 ? un.hp : 1, max: i === 0 ? un.hpMax : 1, stunned: false,
          };
          const a = atk(un.shotAgo, ATK_LEAD);
          if (a !== undefined) u.attackAgo = a;
          if (un.hitAgo !== undefined) u.hitAgo = un.hitAgo;
          if (dy !== undefined) u.dyingAgo = dy;
          out.units.push(u);
        }
        continue;
      }
      const m: MechDraw = {
        vid: `u${un.id}`, id: un.kind, x: X(un.x), z: X(un.z), facing: un.facing, size: un.size, hp: un.hp, maxHp: un.hpMax, wreck: un.dead,
        stone: false, warming: false, piloted: (un.moving || un.piloted) && !un.dead, exo: false, hostile: foe,
      };
      const lance = this.lance.get(`u${un.id}`);
      const a = lance ? this.now - lance.t0 + MECH_LEAD : atk(un.shotAgo, MECH_LEAD);
      if (a !== undefined && a < 1.2 && !un.dead) m.attackAgo = a;
      m.aim = lance ? lance.to : [X(un.aim[0]), X(un.aim[1])];
      out.mechs.push(m);
    }
  }

  // ---------------------------------------------------------------------------------------------- effects
  /** The raid's new effects into the arena's CombatFx (once each, started at their own time). */
  private takeFx(d: RaidDraw, arena: ArenaRenderer, now: number): void {
    const X = (x: number) => this.cx(x);
    const fx = arena.cfx;
    const lensSheet = (kind: string) => hasLens(this.store.get(kind));
    // the fleet's shots (the fleet sim reports hits, not tracers): one from each unit as its cooldown restarts
    for (const un of d.units) {
      if (un.dead || un.shotAgo === undefined || un.shotAgo > 0.5) continue;
      const key = `u${un.id}`;
      const t0 = now - un.shotAgo;
      if (t0 <= (this.lastShot.get(key) ?? -1e9) + 0.05) continue;
      this.lastShot.set(key, t0);
      const to: [number, number] = [X(un.aim[0]), X(un.aim[1])];
      if (un.cls !== 'squad' && lensSheet(un.kind)) {
        this.lance.set(key, { t0, to });
        continue;
      }
      fx.shot([X(un.x), X(un.z)], to, un.cls === 'squad' ? 'gun' : un.cls === 'colossus' ? 'beam' : 'slug', un.cls === 'squad' ? 0.4 : 1.1, t0);
    }
    for (const [k, l] of this.lance) if (now - l.t0 > 1.2) this.lance.delete(k);
    for (const { fx: e, age } of d.fx) {
      if (this.seen.has(e)) continue;
      this.seen.add(e);
      const t0 = now - age;
      switch (e.type) {
        case 'shot': {
          if (age > 0.6) break;
          const from: [number, number] = [X(e.from[0]), X(e.from[1])];
          const to: [number, number] = [X(e.to[0]), X(e.to[1])];
          // a pilot in a Colossus: its Solar Lance from the lens
          const pilot = d.units.find((u) => u.piloted && !u.dead && Math.hypot(u.x - e.from[0], u.z - e.from[1]) < 3);
          if (pilot && pilot.cls !== 'squad' && lensSheet(pilot.kind)) {
            this.lance.set(`u${pilot.id}`, { t0, to });
            break;
          }
          if (e.style === 'melee') {
            fx.blast(to[0], to[1], 0.45, 'slam', t0);
            break;
          }
          // a defence's shot leaves its head's muzzle; a drone's from its hover height
          const m = arena.muzzle(from, to);
          const drone = !m && d.guards.some((g) => g.kind === 'drone' && Math.hypot(g.x - e.from[0], g.z - e.from[1]) < 3);
          const droneH = this.sheet('sentry_drone') ? DRONE_GUN_H : 1;
          fx.shot(m ?? from, to, e.style, m ? 0 : drone ? droneH : e.style === 'slug' ? 1.1 : 0.6, t0);
          break;
        }
        case 'zap': {
          if (age > 0.6 || e.pts.length < 2) break;
          const pts = e.pts.map((p): [number, number] => [X(p[0]), X(p[1])]);
          const m = arena.muzzle(pts[0]!, pts[1]!);
          for (let i = 1; i < pts.length; i++) {
            const a = i === 1 && m ? m : pts[i - 1]!;
            fx.shot(a, pts[i]!, 'zap', i === 1 && m ? 0 : 0.6, t0);
          }
          break;
        }
        case 'pulse': {
          if (age > 0.8) break;
          const c = e.color.toLowerCase();
          const style = c === '7cf29a' ? 'heal' : c === '7fd3ff' ? 'sonic' : c === '8fe9ff' ? 'emp' : 'pulse';
          fx.blast(X(e.x), X(e.z), e.r / this.c, style, t0);
          break;
        }
        case 'blast':
          if (age <= 0.8) fx.blast(X(e.x), X(e.z), e.r / this.c, 'explode', t0);
          break;
        case 'strike':
          if (age <= 0.9) {
            this.strikes.push({ x: X(e.x), z: X(e.z), side: e.side, t0 });
            fx.blast(X(e.x), X(e.z), 2.2, 'explode', t0 + 0.12);
          }
          break;
        case 'breach': {
          const st = d.structs.find((x) => x.key === e.key);
          if (st && age <= 1.2) {
            this.breaches.push({ x: X(st.x), z: X(st.z), r: Math.max(1.2, st.r / this.c), t0 });
            fx.blast(X(st.x), X(st.z), Math.max(1.5, (st.r / this.c) * 1.4), 'explode', t0);
          }
          break;
        }
        case 'down': {
          const fi = d.fighters.find((x) => x.key === e.key);
          if (fi && age <= 0.8) fx.blast(X(fi.x), X(fi.z), 0.9, 'slam', t0);
          break;
        }
        case 'hurt': {
          const me = d.fighters.find((x) => x.me);
          if (me && me.key === e.key && age <= 0.4) fx.hurt(t0);
          break;
        }
        default:
          break;
      }
    }
    this.breaches = this.breaches.filter((b) => now - b.t0 < 1.4);
    this.strikes = this.strikes.filter((b) => now - b.t0 < 0.9);
  }

  // ---------------------------------------------------------------------------------------------- the arena's layers
  private drawGround(g: CanvasRenderingContext2D, ox: number, oy: number, s: number, ui: number, now: number): void {
    const d = this.d;
    if (!d) return;
    const X = (x: number) => ox + this.cx(x) * s;
    const Y = (z: number) => oy + this.cx(z) * s;
    const { W, H } = this.cam;
    // the raid ring: a dashed line, and its posts every 40 studs (raid_ring when shipped)
    const R = (d.radius / this.c) * s;
    const cx = X(0);
    const cy = Y(0);
    g.strokeStyle = rgba(TEAM.raid, 0.35);
    g.lineWidth = Math.max(1.5, 2 * ui);
    g.setLineDash([10 * ui, 9 * ui]);
    g.beginPath();
    g.arc(cx, cy, R, 0, Math.PI * 2);
    g.stroke();
    g.setLineDash([]);
    const posts = Math.round((Math.PI * 2 * d.radius) / 40);
    const post = this.sheet('raid_ring');
    for (let i = 0; i < posts; i++) {
      const an = (i / posts) * Math.PI * 2;
      const px = cx + Math.cos(an) * R;
      const py = cy + Math.sin(an) * R;
      if (px < -s || px > W + s || py < -2 * s || py > H + s) continue;
      if (post) {
        const t = now + i * 0.37;
        const [c, r] = loopCell(post, t);
        if (post.shadow) {
          g.globalCompositeOperation = 'multiply';
          post.shadow.draw(g, 0, 0, px, py, post.e.anchorX, post.e.anchorY, s);
          g.globalCompositeOperation = 'source-over';
        }
        post.sheet.draw(g, c, r, px, py, post.e.anchorX, post.e.anchorY, s);
        // the lamp's light on the air, in step with the sheet's pulse
        const lp = pointAt(post.e, 'light', px, py, s);
        if (lp) {
          const n = Math.max(1, post.e.frames);
          const pulse = 0.5 + 0.5 * Math.cos((2 * Math.PI * (Math.floor(t * (post.e.fps || 4)) % n)) / n);
          haloAt(g, lp[0], lp[1], 0.42 * s, TEAM.raid, 0.1 + 0.22 * pulse);
        }
        continue;
      }
      const k = s / P;
      g.fillStyle = SLATE[700];
      g.fillRect(px - 3 * k, py - 22 * k, 6 * k, 22 * k);
      g.fillStyle = SLATE[500];
      g.fillRect(px - 3 * k, py - 22 * k, 6 * k, 3 * k);
      const pulse = 0.55 + 0.45 * Math.sin(now * 2 + i);
      g.fillStyle = rgba(TEAM.raid, 0.25 * pulse);
      g.beginPath();
      g.arc(px, py - 20 * k, 9 * k, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = rgba('#FFB4A8', 0.6 + 0.4 * pulse);
      g.beginPath();
      g.arc(px, py - 20 * k, 2.6 * k, 0, Math.PI * 2);
      g.fill();
    }
    // the drop pod (drop_pod when shipped): a scorched pad and the pod on it
    const [px, pz] = d.pod;
    const x = X(px);
    const y = Y(pz);
    if (x > -6 * s && x < W + 6 * s && y > -6 * s && y < H + 6 * s) this.drawPod(g, x, y, s, now, d);
    // shield domes' footprints (the bubble itself is drawn over the objects)
    for (const st of d.structs) {
      if (!st.dome || st.dead || st.dome.frac <= 0) continue;
      g.strokeStyle = rgba(DOME, 0.22 + 0.25 * st.dome.frac);
      g.lineWidth = Math.max(1, 1.5 * ui);
      g.beginPath();
      g.arc(X(st.x), Y(st.z), (st.dome.radius / this.c) * s, 0, Math.PI * 2);
      g.stroke();
    }
    // team rings under the fighters, and a mark where one went down
    for (const fi of d.fighters) {
      if (fi.piloting) continue;
      const fx = X(fi.x);
      const fy = Y(fi.z);
      if (fx < -s || fx > W + s || fy < -s || fy > H + 2 * s) continue;
      const col = TEAM[fi.side];
      if (fi.down) {
        g.strokeStyle = rgba(col, 0.7);
        g.lineWidth = Math.max(1.5, 2.5 * ui);
        const r = 0.22 * s;
        g.beginPath();
        g.moveTo(fx - r, fy - r * 0.6);
        g.lineTo(fx + r, fy + r * 0.6);
        g.moveTo(fx + r, fy - r * 0.6);
        g.lineTo(fx - r, fy + r * 0.6);
        g.stroke();
        continue;
      }
      g.strokeStyle = rgba(col, fi.me ? 0.95 : 0.75);
      g.lineWidth = Math.max(1.5, 2 * ui);
      g.beginPath();
      g.ellipse(fx, fy, 0.36 * s, 0.17 * s, 0, 0, Math.PI * 2);
      g.stroke();
    }
  }

  private drawPod(g: CanvasRenderingContext2D, x: number, y: number, s: number, now: number, d: RaidDraw): void {
    const sp = this.sheet('drop_pod');
    const k = s / P;
    if (sp) {
      // drop_pod: its own scorch and shadow, the frame for the raid's moment, steam from the vents while it waits
      const fr = podFrame(sp.e, this.tSmooth, d.phase, now);
      if (sp.shadow) {
        const sc = sp.e.shadowCols ?? sp.shadow.cols;
        const per = sp.shadow.cols * sp.shadow.rows >= sp.e.frames;
        g.save();
        g.globalCompositeOperation = 'multiply';
        sp.shadow.draw(g, per ? fr % sc : 0, per ? Math.floor(fr / sc) : 0, x, y, sp.e.anchorX, sp.e.anchorY, s);
        g.restore();
      }
      const [c, r] = frameCell(sp, fr, 0);
      sp.sheet.draw(g, c, r, x, y, sp.e.anchorX, sp.e.anchorY, s);
      const waiting = d.phase === 'approach' || d.phase === 'lobby';
      if ((waiting || d.t < 3) && sp.e.emit?.length) {
        // the vents breathe big: two puff streams each, at twice the chimney scale
        const kk = s / (sp.e.ppc ?? P);
        const src: SmokeSource[] = [];
        sp.e.emit.forEach((p, i) => {
          for (const j of [0, 1]) {
            src.push({ sx: x + (p.x - sp.e.anchorX) * kk, sy: y + (p.y - sp.e.anchorY) * kk, kind: emitterKind(p.type), seed: 71 + i * 7 + j * 3 });
          }
        });
        drawSmoke(g, src, now, s * POD_STEAM);
      }
      return;
    }
    // scorch on the ground
    const scorch = g.createRadialGradient(x, y, 0, x, y, 3.4 * s);
    scorch.addColorStop(0, 'rgba(30,24,20,0.55)');
    scorch.addColorStop(0.6, 'rgba(40,32,26,0.28)');
    scorch.addColorStop(1, 'rgba(40,32,26,0)');
    g.fillStyle = scorch;
    g.beginPath();
    g.ellipse(x, y, 3.4 * s, 3 * s, 0, 0, Math.PI * 2);
    g.fill();
    // the pod: landing legs, a scorched capsule with red-brown trim and a hatch, a beacon
    g.strokeStyle = '#3A3430';
    g.lineWidth = Math.max(1.5, 5 * k);
    g.lineCap = 'round';
    for (const sx of [-1, 1]) {
      g.beginPath();
      g.moveTo(x + sx * 34 * k, y - 34 * k);
      g.lineTo(x + sx * 62 * k, y + 6 * k);
      g.stroke();
    }
    const top = y - 150 * k;
    const body = g.createLinearGradient(x - 46 * k, 0, x + 46 * k, 0);
    body.addColorStop(0, '#3C3632');
    body.addColorStop(0.35, '#6E655C');
    body.addColorStop(0.7, '#57504A');
    body.addColorStop(1, '#2E2A27');
    g.fillStyle = body;
    g.beginPath();
    g.moveTo(x - 44 * k, y - 18 * k);
    g.lineTo(x - 40 * k, top + 40 * k);
    g.quadraticCurveTo(x, top - 18 * k, x + 40 * k, top + 40 * k);
    g.lineTo(x + 44 * k, y - 18 * k);
    g.closePath();
    g.fill();
    g.fillStyle = '#8E3B2E';
    g.fillRect(x - 43 * k, y - 46 * k, 86 * k, 10 * k);
    g.fillRect(x - 41 * k, top + 52 * k, 82 * k, 7 * k);
    g.fillStyle = '#1E1B19';
    g.fillRect(x - 15 * k, y - 100 * k, 30 * k, 46 * k);
    g.fillStyle = 'rgba(14,12,10,0.35)';
    g.fillRect(x - 44 * k, y - 22 * k, 88 * k, 6 * k);
    const blink = Math.floor(now * 1.5) % 2 === 0;
    g.fillStyle = blink ? '#FFB4A8' : '#8E3B2E';
    g.beginPath();
    g.arc(x, top + 6 * k, 4 * k, 0, Math.PI * 2);
    g.fill();
    if (blink) {
      g.fillStyle = rgba(TEAM.raid, 0.3);
      g.beginPath();
      g.arc(x, top + 6 * k, 14 * k, 0, Math.PI * 2);
      g.fill();
    }
  }

  private drawAir(g: CanvasRenderingContext2D, ox: number, oy: number, s: number, ui: number, now: number): void {
    const d = this.d;
    if (!d) return;
    const X = (x: number) => ox + this.cx(x) * s;
    const Y = (z: number) => oy + this.cx(z) * s;
    const hp = (HEIGHT_PX * s) / P;
    const { W, H } = this.cam;
    // vault lights: the amber core's glow where the vault parts drew it (vault_core / vault), else a light over the roof
    for (const [uid, at] of this.vaultAt) {
      const st = this.vaultOf.get(uid);
      if (!st || st.dead) continue;
      const fl = st.hitAgo !== undefined && st.hitAgo < 0.5 ? 1 - st.hitAgo / 0.5 : 0;
      const pulse = 0.8 + 0.2 * Math.sin(now * Math.PI * 2) + fl;
      haloAt(g, at[0], at[1], (st.kind === 'core' ? 0.95 : 0.75) * s * (1 + 0.5 * fl), VAULT_AMBER, 0.32 * pulse);
    }
    for (const st of d.structs) {
      if (!st.vault || st.dead || this.vaultAt.has(this.uidOf.get(st.key) ?? '')) continue;
      const x = X(st.x);
      const y = Y(st.z) - 1.1 * hp;
      if (x < -3 * s || x > W + 3 * s || y < -3 * s || y > H + 3 * s) continue;
      const pulse = 0.75 + 0.25 * Math.sin(now * 2.2 + st.x);
      const r = (st.kind === 'core' ? 1.3 : 0.9) * s;
      const gl = g.createRadialGradient(x, y, 0, x, y, r);
      gl.addColorStop(0, rgba(DAWNWATER, 0.55 * pulse));
      gl.addColorStop(1, rgba(DAWNWATER, 0));
      g.fillStyle = gl;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
    // shield domes: soft bubbles over everything under them (a hemisphere seen at the map's pitch), brighter at the rim
    // and flaring as the pool takes a blow
    const kk = HEIGHT_PX / P;
    for (const st of d.structs) {
      if (!st.dome || st.dead) continue;
      const prev = this.domePool.get(st.key) ?? { frac: st.dome.frac, flashT: -10 };
      if (st.dome.frac < prev.frac - 0.001) prev.flashT = now;
      prev.frac = st.dome.frac;
      this.domePool.set(st.key, prev);
      if (st.dome.frac <= 0) continue;
      const rx = (st.dome.radius / this.c) * s;
      const x = X(st.x);
      const yb = Y(st.z) + rx;
      const yt = Y(st.z) - rx * Math.sqrt(1 + kk * kk);
      if (x + rx < 0 || x - rx > W || yb < 0 || yt > H) continue;
      const cy = (yb + yt) / 2;
      const ry = (yb - yt) / 2;
      const a = 0.45 + 0.55 * st.dome.frac;
      const flare = Math.max(0, 1 - (now - prev.flashT) / 0.35);
      g.save();
      g.translate(x, cy);
      g.scale(1, ry / rx);
      const body = g.createRadialGradient(-rx * 0.25, -rx * 0.3, rx * 0.1, 0, 0, rx);
      body.addColorStop(0, rgba('#FFFFFF', 0.05 * a));
      body.addColorStop(0.7, rgba(DOME, 0.06 * a));
      body.addColorStop(0.93, rgba(DOME, (0.2 + 0.25 * flare) * a));
      body.addColorStop(1, rgba(DOME, 0));
      g.fillStyle = body;
      g.beginPath();
      g.arc(0, 0, rx, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = rgba('#CFF6FF', (0.35 + 0.5 * flare) * a);
      g.lineWidth = Math.max(1, 1.5 * ui) * (rx / ry > 1 ? 1 : ry / rx);
      g.beginPath();
      g.arc(0, 0, rx * 0.985, 0, Math.PI * 2);
      g.stroke();
      // the sheen: a soft highlight on the upper left
      g.strokeStyle = rgba('#FFFFFF', 0.22 * a);
      g.lineWidth = Math.max(2, 5 * ui);
      g.lineCap = 'round';
      g.beginPath();
      g.arc(0, 0, rx * 0.82, Math.PI * 1.1, Math.PI * 1.45);
      g.stroke();
      g.restore();
    }
    // breaches: fx_breach when shipped, else amber shards flying out and an amber flash
    const burst = this.sheet('fx_breach');
    for (const b of this.breaches) {
      const u = now - b.t0;
      if (u < 0) continue;
      const x = ox + b.x * s;
      const y = oy + b.z * s - 0.6 * hp;
      if (burst) {
        const [c, r] = loopCell(burst, u, 0, true);
        burst.sheet.draw(g, c, r, x, y + 0.6 * hp, burst.e.anchorX, burst.e.anchorY, s);
        continue;
      }
      const f = Math.min(1, u / 1.2);
      if (u < 0.3) {
        const gl = g.createRadialGradient(x, y, 0, x, y, b.r * s * 1.6);
        gl.addColorStop(0, rgba('#FFF2D0', 0.9 * (1 - u / 0.3)));
        gl.addColorStop(1, rgba(DAWNWATER, 0));
        g.fillStyle = gl;
        g.beginPath();
        g.arc(x, y, b.r * s * 1.6, 0, Math.PI * 2);
        g.fill();
      }
      for (let i = 0; i < 16; i++) {
        const an = hash3(i, Math.floor(b.x), 61) * Math.PI * 2;
        const sp = (1.2 + hash3(i, Math.floor(b.z), 62) * 1.6) * b.r * s;
        const sx = x + Math.cos(an) * sp * f;
        const sy = y + Math.sin(an) * sp * f * 0.6 - Math.sin(f * Math.PI) * hp * (0.8 + hash3(i, 3, 63));
        const len = Math.max(2, 5 * ui) * (1 - f * 0.5);
        g.strokeStyle = rgba(i % 3 === 0 ? '#FFE2A8' : AMBER[500], 0.95 * (1 - f));
        g.lineWidth = Math.max(1.5, 2.5 * ui);
        g.beginPath();
        g.moveTo(sx, sy);
        g.lineTo(sx - Math.cos(an) * len, sy - Math.sin(an) * len * 0.6 + len * 0.4);
        g.stroke();
      }
    }
    // sail strikes: fx_sail_strike when shipped, else a white-gold beam down from the sky with a scorch at its foot
    const beam = this.sheet('fx_sail_strike');
    for (const b of this.strikes) {
      const u = (now - b.t0) / 0.8;
      if (u < 0 || u >= 1) continue;
      const x = ox + b.x * s;
      const y = oy + b.z * s;
      if (beam) {
        const [c, r] = loopCell(beam, now - b.t0, 0, true);
        beam.sheet.draw(g, c, r, x, y, beam.e.anchorX, beam.e.anchorY, s);
        continue;
      }
      const a = u < 0.15 ? u / 0.15 : 1 - (u - 0.15) / 0.85;
      const x0 = x - 2.2 * s;
      const y0 = y - 9 * hp;
      g.lineCap = 'round';
      g.strokeStyle = rgba(b.side === 'raid' ? '#FFE9A8' : '#FFF6DA', 0.35 * a);
      g.lineWidth = Math.max(4, 0.5 * s);
      g.beginPath();
      g.moveTo(x0, y0);
      g.lineTo(x, y);
      g.stroke();
      g.strokeStyle = rgba('#FFFFFF', 0.9 * a);
      g.lineWidth = Math.max(1.5, 0.12 * s);
      g.stroke();
      g.fillStyle = rgba('#FFF2D0', 0.7 * a);
      g.beginPath();
      g.ellipse(x, y, 0.7 * s, 0.35 * s, 0, 0, Math.PI * 2);
      g.fill();
    }
  }

  private drawTop(g: CanvasRenderingContext2D, ox: number, oy: number, s: number, ui: number, now: number, W: number, H: number): void {
    const d = this.d;
    if (!d) return;
    const X = (x: number) => ox + this.cx(x) * s;
    const Y = (z: number) => oy + this.cx(z) * s;
    const hp = (HEIGHT_PX * s) / P;
    g.textAlign = 'center';
    // structures: bars once hurt, the vaults' names
    for (const st of d.structs) {
      const x = X(st.x);
      const y = Y(st.z);
      const rr = (st.r / this.c) * s;
      if (x < -rr - 40 * ui || x > W + rr + 40 * ui || y < -4 * s || y > H + 2 * s) continue;
      const sp = this.store.get(this.viewOf.get(st.key) ?? st.id);
      const tall = sp && !sp.procedural ? Math.min(sp.e.anchorY * (s / (sp.e.ppc ?? P)), 3.2 * s) : 1.4 * hp;
      const mine = d.side === 'def';
      if (!st.dead && st.hp < st.hpMax) drawBar(g, x, y - tall - 2 * ui, Math.max(34 * ui, rr * 1.3), ui, st.hp / st.hpMax, mine ? '#93B05E' : STATE.bad);
      if (st.vault) {
        g.font = `700 ${Math.round(12 * ui)}px ${FONT.ui}`;
        g.textBaseline = 'top';
        haloText(g, st.dead ? `${st.name} (breached)` : st.name, x, y + rr * 0.55 + 4 * ui, st.dead ? TEXT.muted : AMBER[300], WORLD.labelHalo, 3 * ui);
      }
    }
    // the other fighters' names (team colours) over their heads
    g.font = `600 ${Math.round(11 * ui)}px ${FONT.ui}`;
    g.textBaseline = 'bottom';
    for (const fi of d.fighters) {
      if (fi.me || fi.down || fi.piloting) continue;
      const x = X(fi.x);
      const y = Y(fi.z) - 1.25 * hp - 8 * ui;
      if (x < -60 * ui || x > W + 60 * ui || y < 0 || y > H + 40 * ui) continue;
      haloText(g, fi.name, x, y, fi.side === d.side ? TEXT.strong : STATE.badText, WORLD.labelHalo, 3 * ui);
    }
    this.minimap(g, ui, W);
    void now;
  }

  /** Top right, where the home minimap sits (hidden during the raid): the ring, structures, guards, fleet, fighters, view. */
  private minimap(g: CanvasRenderingContext2D, ui: number, W: number): void {
    const d = this.d!;
    const size = 224 * ui;
    const x0 = W - 16 * ui - size;
    const y0 = 16 * ui;
    const span = (d.radius + 170) * 2;
    const k = size / span;
    const mx = x0 + size / 2;
    const my = y0 + size / 2;
    g.save();
    g.fillStyle = rgba(SLATE[900], 0.9);
    g.fillRect(x0, y0, size, size);
    g.strokeStyle = 'rgba(255,255,255,0.10)';
    g.lineWidth = 1;
    g.strokeRect(x0 + 0.5, y0 + 0.5, size - 1, size - 1);
    g.beginPath();
    g.rect(x0, y0, size, size);
    g.clip();
    g.fillStyle = rgba(paletteOf(d.world).chart?.meadow ?? '#66753E', 0.55);
    g.beginPath();
    g.arc(mx, my, d.radius * k, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = rgba(TEAM.raid, 0.7);
    g.lineWidth = Math.max(1, ui);
    g.stroke();
    g.fillStyle = rgba('#8E3B2E', 0.9);
    g.fillRect(mx + d.pod[0] * k - 3 * ui, my + d.pod[1] * k - 3 * ui, 6 * ui, 6 * ui);
    for (const st of d.structs) {
      if (st.dome && !st.dead && st.dome.frac > 0) {
        g.strokeStyle = rgba(DOME, 0.6);
        g.beginPath();
        g.arc(mx + st.x * k, my + st.z * k, st.dome.radius * k, 0, Math.PI * 2);
        g.stroke();
      }
    }
    for (const st of d.structs) {
      const r = (st.vault ? 3.5 : 2.2) * ui;
      g.fillStyle = st.dead ? '#5A5652' : st.vault ? DAWNWATER : SLATE[400];
      g.fillRect(mx + st.x * k - r, my + st.z * k - r, r * 2, r * 2);
    }
    for (const gd of d.guards) {
      if (gd.dead) continue;
      g.fillStyle = TEAM.def;
      g.fillRect(mx + gd.x * k - 1.5 * ui, my + gd.z * k - 1.5 * ui, 3 * ui, 3 * ui);
    }
    for (const u of d.units) {
      if (u.dead) continue;
      g.fillStyle = TEAM.raid;
      const r = (u.cls === 'squad' ? 1.6 : 2.6) * ui;
      g.fillRect(mx + u.x * k - r, my + u.z * k - r, r * 2, r * 2);
    }
    for (const fi of d.fighters) {
      if (fi.down) continue;
      g.fillStyle = fi.me ? '#FFFFFF' : TEAM[fi.side];
      g.beginPath();
      g.arc(mx + fi.x * k, my + fi.z * k, (fi.me ? 3.5 : 2.6) * ui, 0, Math.PI * 2);
      g.fill();
    }
    // what the screen shows
    const c = this.cam;
    const vw = (c.W / c.s) * this.c * k;
    const vh = (c.H / c.s) * this.c * k;
    g.strokeStyle = 'rgba(244,239,230,0.55)';
    g.lineWidth = Math.max(1, ui);
    g.strokeRect(mx + (c.cx - this.o) * this.c * k - vw / 2, my + (c.cz - this.o) * this.c * k - vh / 2, vw, vh);
    g.restore();
  }

  /** The vault parts over a vault's storehouse (vault_core / vault drawn at the storehouse's own anchor). */
  private drawVault(g: CanvasRenderingContext2D, uid: string, id: string, ax: number, ay: number, s: number, now: number): void {
    const st = this.vaultOf.get(uid);
    if (!st) return;
    const sp = this.sheet(st.kind === 'core' ? 'vault_core' : 'vault');
    if (!sp || (typeof sp.e.base === 'string' && sp.e.base !== id)) return;
    const [c, r] = frameCell(sp, vaultFrame(sp.e, st, now), 0);
    sp.sheet.draw(g, c, r, ax, ay, sp.e.anchorX, sp.e.anchorY, s);
    // a breached vault's parts take some of the wreck's soot
    if (st.dead) drawTinted(g, sp, c, r, ax, ay, s, '#2A2622', 0.55, 0.45);
    const core = pointAt(sp.e, 'core', ax, ay, s);
    if (core) this.vaultAt.set(uid, core);
  }

  /** A shipped (non-procedural) sheet, else undefined (the procedural fallback draws). */
  private sheet(id: string): Sprite | undefined {
    const sp = this.store.get(id);
    return sp && !sp.procedural ? sp : undefined;
  }
}
