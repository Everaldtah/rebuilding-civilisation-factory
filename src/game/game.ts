// The game shell: fixed 5 Hz sim ticks with render interpolation at display rate, input (WASD walk, drag pan, wheel
// zoom, build mode, gathering), camera follow, autosave, and the GameApi the DOM UI uses.
import type { BuildingDef, RecipeDef } from '../data/types';
import {
  apply, available, bagView, buildingViews, cellInfo, charsView, craftView, createWorld, drainEvents, footprint,
  isWater, loadFromJson, machineInfo, movePlayer, nodesView, powerView, previewPlace, recipeUnlocked, renderSnapshot, saveToJson,
  statsView, step, storeView, storyView, techMissing, techView, type Command, type Result, type SimEvent, type World,
  bpList, ghostIdAt, ghostsView, isDroneHub, isPort, logisticsView, undoCount,
} from '../sim/index';
import type { Icons } from '../render/icons';
import { Renderer, type BuildPreview, type FrameState, type GhostCell, type GuideMarkerDraw } from '../render/renderer';
import type { SpriteStore } from '../render/sprites';
import { WORLD } from '../ui/tokens';
import type { AudioCue, FrameInfo, GameApi, GameEvents, HoverInfo, PanelId, ToolInfo } from './api';
import { Camera, ZOOM_DEFAULT } from './camera';
import { Crowd, findPath, smoothPath } from './crowd';
import { Portraits } from './portraits';
import { Player } from './player';
import { writeSave } from './save';
import { ghostPlacing, LogiFx, logisticsStatic, rangesFor, stampPreview, type LogiTool, type StampPreview } from './logistics';
import type { LogisticsDraw } from '../render/logistics';

const BUILDING_CMDS = new Set<Command['type']>(['place', 'remove', 'rotate', 'setRecipe', 'setFilter', 'setLimit', 'upgrade', 'insert', 'take', 'assign', 'gather',
  'ghostBuild', 'ghostBuildNear', 'bpCopy', 'undo']);
const GATHER_REACH = 3.5;

export type GameMode = 'play' | 'demo' | 'bench';

export interface GameOptions {
  mode: GameMode;
  /** autosave every n seconds (0 = off) */
  autosave: number;
}

type Listener<K extends keyof GameEvents> = (e: GameEvents[K]) => void;

export class Game {
  world: World;
  renderer!: Renderer;
  readonly cam = new Camera();
  player!: Player;
  paused = false;
  speed = 1;
  now = 0;
  private acc = 0;
  private last = -1;
  private raf = 0;
  private listeners = new Map<keyof GameEvents, Set<(e: unknown) => void>>();
  private keys = new Set<string>();
  private mouse: [number, number] | undefined;
  private hover: HoverInfo = {};
  private selectedUid: string | undefined;
  private toolId: string | undefined;
  private rot = 0;
  private invalid: string | undefined;
  private drag: { kind: 'pan' | 'place' | 'remove' | 'gather' | 'rect'; x: number; y: number; moved: boolean; cell?: [number, number]; lastUid?: string; node?: number; next?: number } | undefined;
  /** the blueprint / deconstruction tool (src/game/logistics.ts) */
  private logi: LogiTool | undefined;
  /** select / decon rectangle being dragged (cells) */
  private selRect: { x1: number; z1: number; x2: number; z2: number } | undefined;
  /** place ghosts even with the building in the bag (Construction Bots) */
  ghostMode = false;
  /** night grade + lamp light (off by default: ART_DIRECTION 11 only grades night if a day-night cycle ships; ?night=1) */
  nightLighting = typeof location !== 'undefined' && /[?&]night=1\b/.test(location.search);
  readonly logiFx = new LogiFx();
  private logiCache: { key: string; d: Omit<LogisticsDraw, 'flyers'> } | undefined;
  private stampCache: { key: string; pv: StampPreview } | undefined;
  private cmdCount = 0;
  private open_ = new Set<PanelId>();
  private fpsFrames = 0;
  private fpsT0 = 0;
  private fps = 0;
  private lastFrame: FrameInfo | undefined;
  private saveT = 0;
  private hotbarCache: { v: string; ids: string[] } = { v: '', ids: [] };
  private keyFilter: ((e: KeyboardEvent) => boolean) | undefined;
  readonly api: GameApi;
  crowd!: Crowd;
  readonly portraits: Portraits;
  private guideMarker: GuideMarkerDraw | undefined;
  /** the node the Guide marks (hover prefers it on its own cell) */
  private guideNode: number | undefined;
  private personHighlight: string | undefined;
  private avatar = 'villager';
  /** the player's gather / fill animation runs until this time */
  private workUntil = 0;
  /** a grid route the player is walking (click-to-walk) */
  private route: { pts: [number, number][]; final: { x: number; z: number; near: number; onArrive?: () => void } } | undefined;
  private pan: { fx: number; fz: number; tx: number; tz: number; t0: number; dur: number; hold: number; back: boolean; z0: number; z1?: number } | undefined;

  constructor(
    world: World,
    readonly canvas: HTMLCanvasElement,
    readonly store: SpriteStore,
    readonly icons: Icons,
    readonly opts: GameOptions,
  ) {
    this.world = world;
    this.portraits = new Portraits(store);
    this.portraits.onReady(() => this.emit('portraits', null));
    this.setWorld(world);
    this.api = this.makeApi();
    store.onChange(() => this.renderer.spritesChanged());
  }

  get simDt(): number {
    return this.world.db.dt;
  }

  private setWorld(w: World): void {
    this.world = w;
    drainEvents(w);
    this.renderer = new Renderer(this.canvas, this.store, this.icons, w.db.buildings, w.db.items, w.state.map);
    this.renderer.push(renderSnapshot(w), nodesView(w));
    this.renderer.push(renderSnapshot(w), nodesView(w));
    this.player = new Player(w.state.player.x, w.state.player.z);
    this.crowd = new Crowd(w, { blocked: this.blocked });
    this.crowd.tick();
    this.route = undefined;
    this.pan = undefined;
    this.guideMarker = undefined;
    this.cam.centerOn(this.player.x, this.player.z);
    this.cam.follow = true;
    this.selectedUid = undefined;
    this.logi = undefined;
    this.selRect = undefined;
    this.logiFx.clear();
    this.logiCache = undefined;
    this.acc = 0;
    this.emit('world', w);
  }

  // ------------------------------------------------------------------------------------------------ events
  on<K extends keyof GameEvents>(event: K, fn: Listener<K>): () => void {
    let s = this.listeners.get(event);
    if (!s) this.listeners.set(event, (s = new Set()));
    s.add(fn as (e: unknown) => void);
    return () => s.delete(fn as (e: unknown) => void);
  }

  private emit<K extends keyof GameEvents>(event: K, e: GameEvents[K]): void {
    const s = this.listeners.get(event);
    if (!s) return;
    for (const fn of s) {
      try {
        fn(e);
      } catch (err) {
        console.error(`[game] ${event} listener failed`, err);
      }
    }
  }

  // ------------------------------------------------------------------------------------------------ commands
  dispatch(cmd: Command): Result<unknown> {
    const r = apply(this.world, cmd);
    this.cmdCount++;
    if (r.ok && BUILDING_CMDS.has(cmd.type)) this.renderer.setBuildings(buildingViews(this.world), nodesView(this.world));
    if (r.ok && cmd.type === 'remove' && this.selectedUid === cmd.uid) this.select(undefined);
    this.handleEvents();
    return r;
  }

  private handleEvents(): void {
    const evs = drainEvents(this.world);
    for (const e of evs) {
      this.onSimEvent(e);
      this.emit('sim', e);
    }
  }

  private cue(c: AudioCue): void {
    this.emit('audio', c);
  }

  private onSimEvent(e: SimEvent): void {
    const fx = this.renderer.fx;
    this.audioFor(e);
    switch (e.type) {
      case 'gather': {
        this.workUntil = this.now + 0.7;
        const n = this.world.state.nodes.find((x) => x.id === e.node);
        if (n) {
          fx.float(`+${e.n} ${this.world.db.items.get(e.item)?.name ?? e.item}`, n.cx + 0.5, n.cz + 0.5, this.now);
          fx.burst(n.cx + 0.5, n.cz + 0.5, `#${this.world.db.items.get(e.item)?.color ?? '8a8070'}`, this.now);
        }
        break;
      }
      case 'craft_done': {
        const r = this.world.db.recipes.get(e.recipe);
        const out = r ? Object.entries(r.out)[0] : undefined;
        if (out) fx.float(`+${out[1]} ${this.world.db.items.get(out[0])?.name ?? out[0]}`, this.player.x, this.player.z, this.now, WORLD.floatGood, 1.2);
        break;
      }
      case 'build':
      case 'botbuild': {
        const b = this.renderer.scene.byUid.get(e.uid);
        if (b) fx.burst(b.gx, b.gz + b.d / 2 - 0.1, '#8B867C', this.now, 10);
        break;
      }
      case 'drone':
        this.logiFx.onEvent(this.world, e, (this.world.state.tick - 1) * this.simDt);
        break;
      case 'heal':
        fx.float(`+${e.n}`, this.player.x, this.player.z - 0.6, this.now, WORLD.floatGood, 0.9);
        break;
      case 'sell':
        fx.float(`+${e.sols} Sols`, this.player.x, this.player.z, this.now, WORLD.floatGood, 1.2);
        break;
      default:
        break;
    }
  }

  /** Sound hooks for sim events. */
  private audioFor(e: SimEvent): void {
    const db = this.world.db;
    switch (e.type) {
      case 'gather': this.cue(e.item === 'water' ? { cue: 'water_fill' } : { cue: 'gather', item: e.item }); break;
      case 'craft_done': this.cue({ cue: 'craft_done', recipe: e.recipe }); break;
      case 'build': this.cue({ cue: 'build_place', building: this.world.state.buildings.find((b) => b.uid === e.uid)?.id ?? '' }); break;
      case 'remove': this.cue({ cue: 'build_remove' }); break;
      case 'tech': this.cue({ cue: 'research_complete', tech: e.id }); break;
      case 'discover': this.cue({ cue: 'discovery', id: e.id }); break;
      case 'recruit': this.cue({ cue: 'recruit', char: e.id }); break;
      case 'level': this.cue({ cue: 'level_up', char: e.id, lvl: e.lvl }); break;
      case 'ability': this.cue({ cue: 'ability', char: e.id }); break;
      case 'storm': this.cue({ cue: 'storm', on: e.on }); break;
      case 'chapter': {
        const arc = db.chapters.get(e.id)?.arc ?? 1;
        this.cue(e.started ? { cue: 'chapter_start', chapter: e.id, arc } : { cue: 'chapter_complete', chapter: e.id, arc });
        break;
      }
      default:
        break;
    }
  }

  // ------------------------------------------------------------------------------------------------ selection / tools
  select(uid: string | undefined): void {
    if (uid === this.selectedUid) return;
    this.selectedUid = uid;
    this.emit('select', uid);
    if (uid) this.open('building', uid);
    else this.close('building');
  }

  setTool(id: string | undefined, rot?: number): void {
    if (id !== undefined && !this.world.db.buildings.has(id)) return;
    this.toolId = id;
    if (rot !== undefined) this.rot = ((rot % 4) + 4) % 4;
    if (id) {
      this.select(undefined);
      this.logi = undefined;
      this.selRect = undefined;
    }
    this.emit('tool', this.toolInfo());
  }

  toolInfo(): ToolInfo {
    const t: ToolInfo = { rot: this.rot };
    if (this.toolId) t.building = this.toolId;
    if (this.invalid) t.invalid = this.invalid;
    if (this.logi) t.logi = { ...this.logi };
    if (this.toolId && ghostPlacing(this.world, this.toolId, this.ghostMode, this.shift())) t.ghost = true;
    return t;
  }

  /** The blueprint / deconstruction tool (undefined = put it away). Leaves building placement. */
  setLogiTool(t: LogiTool | undefined): void {
    this.logi = t ? { ...t } : undefined;
    this.selRect = undefined;
    if (t) {
      this.toolId = undefined;
      this.select(undefined);
    }
    this.emit('tool', this.toolInfo());
  }

  private shift(): boolean {
    return this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
  }

  private floatAtCursor(text: string, good: boolean): void {
    const c = this.hover.cell ?? [Math.floor(this.player.x), Math.floor(this.player.z)];
    this.renderer.fx.float(text, c[0] + 0.5, c[1] + 0.5, this.now, good ? WORLD.floatGood : WORLD.floatBad, good ? 1.2 : 0.8);
  }

  /** A blueprint tool or key needs the Blueprint Logbook (or Construction Bots). */
  private bpReady(): boolean {
    if (logisticsView(this.world).logbook) return true;
    this.floatAtCursor('Research the Blueprint Logbook first (Tech Tree, Arc 2).', false);
    return false;
  }

  /** Ctrl+C / Ctrl+X: drag over buildings to copy (cut) them to the clipboard. */
  beginCopy(cut: boolean): void {
    if (!this.bpReady()) return;
    this.setLogiTool({ mode: cut ? 'cut' : 'copy', rot: 0, flip: false });
  }

  /** Ctrl+V: stamp the clipboard. */
  paste(): void {
    if (!this.bpReady()) return;
    if (!bpList(this.world).some((e) => e.lib === 'clip')) {
      this.floatAtCursor('The clipboard is empty: Ctrl+C copies an area', false);
      return;
    }
    this.setLogiTool({ mode: 'stamp', lib: 'clip', name: 'Clipboard', rot: this.logi?.mode === 'stamp' ? this.logi.rot : 0, flip: false });
  }

  /** Z: the deconstruction planner (Construction Bots). */
  toggleDecon(): void {
    if (this.logi?.mode === 'decon') {
      this.setLogiTool(undefined);
      return;
    }
    if (!logisticsView(this.world).construction) {
      this.floatAtCursor('Research Construction Bots first.', false);
      return;
    }
    this.setLogiTool({ mode: 'decon', rot: 0, flip: false });
  }

  /** Shift+E: build every ghost near you that the backpack (or the storehouse, near it) can pay for. */
  buildNearby(): void {
    if (!this.bpReady()) return;
    const r = this.dispatch({ type: 'ghostBuildNear' });
    if (!r.ok) {
      this.floatAtCursor(r.error, false);
      return;
    }
    const v = r.value as { built: number; blocked: number; missing: Record<string, number> };
    const miss = Object.values(v.missing ?? {}).reduce((a, b) => a + b, 0);
    let text = v.built > 0 ? `Built ${v.built} ghost${v.built === 1 ? '' : 's'}.` : 'Built nothing.';
    if (miss > 0) text += ` Missing for ${miss}.`;
    if (v.blocked > 0) text += ` ${v.blocked} blocked.`;
    this.renderer.fx.float(text, this.player.x, this.player.z - 0.4, this.now, v.built > 0 ? WORLD.floatGood : WORLD.floatBad, 1.4);
  }

  /** Ctrl+Z: undo the last build action (a port addition: the Roblox edition has no undo). */
  undoLast(): void {
    const r = this.dispatch({ type: 'undo' });
    this.floatAtCursor(r.ok ? `Undid ${r.value as string}` : r.error, r.ok);
  }

  private finishRect(): void {
    const t = this.logi;
    const r = this.selRect;
    this.selRect = undefined;
    if (!t || !r) return;
    const box = { x1: Math.min(r.x1, r.x2), z1: Math.min(r.z1, r.z2), x2: Math.max(r.x1, r.x2), z2: Math.max(r.z1, r.z2) };
    if (t.mode === 'copy' || t.mode === 'cut') {
      const res = this.dispatch({ type: 'bpCopy', ...box, cut: t.mode === 'cut' });
      if (!res.ok) {
        this.floatAtCursor(res.error, false);
        return;
      }
      const v = res.value as { count: number };
      this.floatAtCursor(`${t.mode === 'cut' ? 'Cut' : 'Copied'} ${v.count} building${v.count === 1 ? '' : 's'}`, true);
      this.setLogiTool({ mode: 'stamp', lib: 'clip', name: 'Clipboard', rot: 0, flip: false });
    } else if (t.mode === 'save') {
      const cmd: Command = { type: 'bpSave', name: t.name ?? 'Blueprint', ...box };
      if (t.lib) cmd.lib = t.lib;
      const res = this.dispatch(cmd);
      if (!res.ok) this.floatAtCursor(res.error, false);
      else {
        const v = res.value as { name: string; count: number };
        this.floatAtCursor(`Saved "${v.name}" (${v.count} buildings)`, true);
        this.setLogiTool(undefined);
        this.open('logbook');
      }
    } else if (t.mode === 'decon') {
      const unmark = t.unmark === true || this.shift();
      const res = this.dispatch(unmark ? { type: 'deconCancel', ...box } : { type: 'deconMark', ...box });
      if (!res.ok) this.floatAtCursor(res.error, false);
      else if (unmark) this.floatAtCursor(`Unmarked ${res.value as number}`, true);
      else {
        const v = res.value as { buildings: number; nodes: number };
        this.floatAtCursor(`Marked ${v.buildings} building${v.buildings === 1 ? '' : 's'}${v.nodes > 0 ? `, ${v.nodes} node${v.nodes === 1 ? '' : 's'}` : ''}`, true);
      }
    }
  }

  private stampAtCursor(): void {
    const t = this.logi;
    const c = this.hover.cell;
    if (!t || t.mode !== 'stamp' || !c) return;
    const pv = stampPreview(this.world, t, c);
    const cmd: Command = { type: 'bpPlace', cx: pv.cx, cz: pv.cz, rot: t.rot, flip: t.flip };
    if (t.lib) cmd.lib = t.lib;
    if (t.name) cmd.name = t.name;
    const r = this.dispatch(cmd);
    if (!r.ok) this.floatAtCursor(r.error, false);
    else {
      const v = r.value as { placed: number; skipped: number };
      this.floatAtCursor(`${v.placed} ghost${v.placed === 1 ? '' : 's'}${v.skipped > 0 ? ` (${v.skipped} blocked)` : ''}`, true);
    }
  }

  /** Building ids for the build bar: buildings in the backpack or craftable now, in data order. */
  hotbar(): string[] {
    const w = this.world;
    const bag = w.state.player.bag;
    const sig = `${Object.keys(bag).length}:${Object.keys(w.state.research.done).length}:${w.state.arc}`;
    if (sig === this.hotbarCache.v) return this.hotbarCache.ids;
    const have = new Set<string>();
    for (const [id, n] of Object.entries(bag)) if (n > 0 && w.db.buildings.has(id)) have.add(id);
    for (const r of w.db.recipes.values()) {
      for (const out of Object.keys(r.out)) {
        if (!w.db.buildings.has(out) || have.has(out)) continue;
        if (recipeUnlocked(w, r)) have.add(out);
      }
    }
    const ids = w.db.data.buildings.filter((d) => have.has(d.id) && d.kind !== 'storehouse').map((d) => d.id).slice(0, 10);
    this.hotbarCache = { v: sig, ids };
    return ids;
  }

  // ------------------------------------------------------------------------------------------------ panels
  open(panel: PanelId, arg?: unknown): void {
    this.open_.add(panel);
    this.emit('open', { panel, arg });
  }

  close(panel?: PanelId): void {
    const list = panel ? [panel] : [...this.open_];
    for (const p of list) {
      if (!this.open_.delete(p)) continue;
      this.emit('close', { panel: p });
    }
  }

  // ------------------------------------------------------------------------------------------------ input
  attach(): void {
    const c = this.canvas;
    const css = (e: MouseEvent): [number, number] => {
      const r = c.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top];
    };
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      const [x, y] = css(e);
      this.mouse = [x, y];
      this.updateHover();
      if (e.button === 1) {
        this.drag = { kind: 'pan', x, y, moved: false };
      } else if (e.button === 2) {
        if (this.toolId) {
          this.setTool(undefined);
          return;
        }
        if (this.logi) {
          this.setLogiTool(undefined);
          return;
        }
        this.drag = { kind: 'remove', x, y, moved: false };
        this.removeUnderCursor();
      } else if (e.button === 0) {
        if (this.logi) {
          const c = this.hover.cell;
          if (this.logi.mode === 'stamp') this.stampAtCursor();
          else if (c) {
            this.drag = { kind: 'rect', x, y, moved: false };
            this.selRect = { x1: c[0], z1: c[1], x2: c[0], z2: c[1] };
          }
        } else if (this.toolId) {
          this.drag = { kind: 'place', x, y, moved: false };
          this.placeAtCursor(true);
        } else if (this.hover.person) {
          const key = this.hover.person;
          const a = this.crowd.agents.find((p) => p.key === key);
          this.emit('person', { key, ...(a?.char ? { char: a.char } : {}) });
          this.drag = { kind: 'pan', x, y, moved: false };
        } else if (this.hover.uid) {
          this.select(this.hover.uid);
          this.drag = { kind: 'pan', x, y, moved: false };
        } else if (this.ghostUnderCursor()) {
          // a ghost: build it by hand from the backpack (the Roblox edition's ghost prompt)
          const gid = this.ghostUnderCursor()!;
          const r = this.dispatch({ type: 'ghostBuild', gid });
          if (!r.ok) this.floatAtCursor(r.error, false);
        } else if (this.hover.node !== undefined) {
          this.drag = { kind: 'gather', x, y, moved: false, node: this.hover.node, next: this.now + this.world.db.data.config.GATHER_HOLD };
          this.gatherNode(this.hover.node);
        } else {
          this.drag = { kind: 'pan', x, y, moved: false };
        }
      }
    });
    c.addEventListener('pointermove', (e) => {
      const [x, y] = css(e);
      const d = this.drag;
      if (d?.kind === 'pan') {
        if (this.mouse && (d.moved || Math.hypot(x - d.x, y - d.y) > 4)) {
          d.moved = true;
          this.cam.pan(x - this.mouse[0], y - this.mouse[1]);
        }
      }
      this.mouse = [x, y];
      this.updateHover();
      if (d?.kind === 'place') this.placeAtCursor(false);
      if (d?.kind === 'remove') this.removeUnderCursor();
      if (d?.kind === 'rect' && this.selRect && this.hover.cell) {
        this.selRect.x2 = this.hover.cell[0];
        this.selRect.z2 = this.hover.cell[1];
      }
    });
    const end = (e: PointerEvent) => {
      const d = this.drag;
      this.drag = undefined;
      if (d?.kind === 'rect') {
        this.finishRect();
        return;
      }
      if (d?.kind === 'pan' && !d.moved && e.button === 0 && !this.hover.uid && this.hover.node === undefined && !this.hover.person) {
        this.select(undefined);
        // a click on water: walk to the shore and fill a jar
        const c = this.hover.cell;
        if (c && !this.toolId && isWater(this.world, c[0], c[1])) this.fillAt(c[0], c[1]);
      }
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
    c.addEventListener('pointerleave', () => {
      if (!this.drag) {
        this.mouse = undefined;
        this.hover = {};
      }
    });
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      const [x, y] = css(e);
      const steps = Math.max(-4, Math.min(4, -e.deltaY / 100));
      this.cam.zoomBy(Math.pow(1.15, steps), x, y, this.now);
    }, { passive: false });
    window.addEventListener('keydown', (e) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (this.keyFilter?.(e)) return;
      this.keys.add(e.code);
      this.onKey(e);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    window.addEventListener('beforeunload', () => this.autosaveNow());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') this.autosaveNow();
    });
  }

  private onKey(e: KeyboardEvent): void {
    // Ctrl+C / Ctrl+X / Ctrl+V (clipboard) and Ctrl+Z (undo, a port addition)
    if (e.ctrlKey || e.metaKey) {
      if (e.code === 'KeyC') this.beginCopy(false);
      else if (e.code === 'KeyX') this.beginCopy(true);
      else if (e.code === 'KeyV') this.paste();
      else if (e.code === 'KeyZ') this.undoLast();
      else return;
      e.preventDefault();
      return;
    }
    if (this.logi?.mode === 'stamp' && (e.code === 'KeyR' || e.code === 'KeyF')) {
      if (e.code === 'KeyR') this.logi.rot = (this.logi.rot + (e.shiftKey ? 3 : 1)) % 4;
      else this.logi.flip = !this.logi.flip;
      this.emit('tool', this.toolInfo());
      return;
    }
    if (e.code === 'KeyL') {
      if (this.open_.has('logbook')) this.close('logbook');
      else this.open('logbook');
      return;
    }
    if (e.code === 'KeyE' && e.shiftKey) {
      this.buildNearby();
      return;
    }
    if (e.code === 'KeyZ') {
      this.toggleDecon();
      return;
    }
    const digit = /^Digit(\d)$/.exec(e.code);
    if (digit) {
      const i = (Number(digit[1]) + 9) % 10;
      const id = this.hotbar()[i];
      this.setTool(id && id !== this.toolId ? id : undefined);
      return;
    }
    switch (e.code) {
      case 'KeyR': {
        if (this.toolId) {
          this.rot = (this.rot + (e.shiftKey ? 3 : 1)) % 4;
          this.emit('tool', this.toolInfo());
        } else if (this.hover.uid) {
          this.dispatch({ type: 'rotate', uid: this.hover.uid });
        }
        break;
      }
      case 'KeyQ': {
        const b = this.hover.uid ? this.world.state.buildings.find((x) => x.uid === this.hover.uid) : undefined;
        if (b && b.id !== 'storehouse') this.setTool(b.id, b.rot);
        else this.setTool(undefined);
        break;
      }
      case 'Escape':
        if (this.logi) this.setLogiTool(undefined);
        else if (this.toolId) this.setTool(undefined);
        else if (this.open_.size > 0) this.close();
        else this.select(undefined);
        break;
      case 'KeyC':
        if (this.open_.has('craft')) this.close('craft');
        else this.open('craft');
        break;
      case 'KeyT':
        if (this.open_.has('tech')) this.close('tech');
        else this.open('tech');
        break;
      case 'KeyF':
        this.cam.follow = true;
        break;
      default:
        break;
    }
  }

  private cursorWorld(): [number, number] | undefined {
    if (!this.mouse) return undefined;
    return this.cam.toWorld(this.mouse[0], this.mouse[1]);
  }

  private updateHover(): void {
    if (!this.mouse) {
      this.hover = {};
      return;
    }
    const [wx, wz] = this.cam.toWorld(this.mouse[0], this.mouse[1]);
    const h: HoverInfo = { cell: [Math.floor(wx), Math.floor(wz)], screen: [this.mouse[0], this.mouse[1]] };
    if (!this.renderer.chartMode) {
      const dx = this.mouse[0] * this.cam.dpr;
      const dy = this.mouse[1] * this.cam.dpr;
      const person = this.renderer.pickPerson(dx, dy, this.cam);
      const uid = person ? undefined : this.renderer.pick(dx, dy, this.cam);
      if (person) h.person = person;
      else if (uid) h.uid = uid;
      else {
        const n = this.renderer.pickNode(dx, dy, this.cam);
        if (n && !n.empty) h.node = n.id;
        // the node the Guide marks stays clickable on its own cell even when a tree crown in front covers it
        const g = this.guideNode !== undefined ? this.world.state.nodes.find((x) => x.id === this.guideNode) : undefined;
        if (g && g.left > 0 && g.cx === h.cell![0] && g.cz === h.cell![1]) h.node = g.id;
      }
    }
    this.hover = h;
  }

  /** Ghost anchor cell for the held building under the cursor (footprint centred on the cursor). */
  private ghostCell(def: BuildingDef): [number, number] | undefined {
    const p = this.cursorWorld();
    if (!p) return undefined;
    const [fw, fd] = footprint(def, this.rot);
    return [Math.floor(p[0] - fw / 2 + 0.5), Math.floor(p[1] - fd / 2 + 0.5)];
  }

  private placeAtCursor(first: boolean): void {
    const id = this.toolId;
    const d = this.drag;
    if (!id || !d) return;
    const def = this.world.db.buildings.get(id)!;
    const cell = this.ghostCell(def);
    if (!cell) return;
    const ghost = ghostPlacing(this.world, id, this.ghostMode, this.shift());
    if (ghost) {
      // Construction Bots: a ghost the robots build from the store (one per cell crossed while dragging)
      if (!first && d.cell && d.cell[0] === cell[0] && d.cell[1] === cell[1]) return;
      d.cell = cell;
      const r = this.dispatch({ type: 'ghost', id, cx: cell[0], cz: cell[1], rot: this.rot });
      if (!r.ok && first) this.renderer.fx.float(r.error, cell[0] + 0.5, cell[1] + 0.5, this.now, WORLD.floatBad, 0.6);
      return;
    }
    if (first || !d.cell) {
      d.cell = cell;
      const r = this.dispatch({ type: 'place', id, cx: cell[0], cz: cell[1], rot: this.rot });
      if (r.ok) d.lastUid = r.value as string;
      else if (first) this.renderer.fx.float((r as { error: string }).error, cell[0] + 0.5, cell[1] + 0.5, this.now, WORLD.floatBad, 0.6);
      return;
    }
    // walk cell by cell from the last placed cell towards the cursor (axis-aligned steps)
    let [x, z] = d.cell;
    const [fw, fd] = footprint(def, this.rot);
    const stepX = fw;
    const stepZ = fd;
    let guard = 0;
    while ((Math.abs(cell[0] - x) >= stepX || Math.abs(cell[1] - z) >= stepZ) && guard++ < 64) {
      const dx = cell[0] - x;
      const dz = cell[1] - z;
      let dir: number;
      if (Math.abs(dx) / stepX >= Math.abs(dz) / stepZ) {
        dir = dx > 0 ? 1 : 3;
        x += dx > 0 ? stepX : -stepX;
      } else {
        dir = dz > 0 ? 0 : 2;
        z += dz > 0 ? stepZ : -stepZ;
      }
      if (def.kind === 'belt') {
        // belts follow the drag: the previous belt turns to point at the new one
        if (d.lastUid) {
          const prev = this.world.state.buildings.find((b) => b.uid === d.lastUid);
          for (let k = 0; prev && prev.rot !== dir && k < 3; k++) this.dispatch({ type: 'rotate', uid: prev.uid });
        }
        this.rot = dir;
      }
      d.cell = [x, z];
      const r = this.dispatch({ type: 'place', id, cx: x, cz: z, rot: this.rot });
      d.lastUid = r.ok ? (r.value as string) : undefined;
    }
  }

  /** The ghost on the hovered cell when no building is there. */
  private ghostUnderCursor(): string | undefined {
    const c = this.hover.cell;
    if (!c || this.hover.uid || !this.world.state.logistics) return undefined;
    return ghostIdAt(this.world, this.world.state.player.world, c[0], c[1]);
  }

  private removeUnderCursor(): void {
    const uid = this.hover.uid;
    if (!uid) {
      // right mouse over a ghost cancels it
      const gid = this.ghostUnderCursor();
      if (gid) this.dispatch({ type: 'bpCancel', gid });
      return;
    }
    const b = this.world.state.buildings.find((x) => x.uid === uid);
    if (!b || b.id === 'storehouse') return;
    const r = this.dispatch({ type: 'remove', uid });
    if (!r.ok) this.renderer.fx.float(r.error, b.cx + 0.5, b.cz + 0.5, this.now, WORLD.floatBad);
  }

  private gatherNode(id: number): void {
    const n = this.world.state.nodes.find((x) => x.id === id);
    if (!n) return;
    const d = Math.hypot(n.cx + 0.5 - this.player.x, n.cz + 0.5 - this.player.z);
    const doIt = () => {
      const r = this.dispatch({ type: 'gather', node: id });
      if (!r.ok) this.renderer.fx.float(r.error, n.cx + 0.5, n.cz + 0.5, this.now, WORLD.floatBad);
    };
    if (d <= GATHER_REACH) doIt();
    else if (!this.walkTo(n.cx + 0.5, n.cz + 0.5, GATHER_REACH - 0.3, doIt)) {
      this.renderer.fx.float('No way to walk there', n.cx + 0.5, n.cz + 0.5, this.now, WORLD.floatBad);
    }
  }

  /** Walks to the shore next to a water cell and fills one jar (Services/World fillWater). */
  fillAt(cx: number, cz: number): void {
    this.emit('water', { cx, cz });
    const doIt = () => {
      const r = this.dispatch({ type: 'fillWater', cx, cz });
      if (!r.ok) this.renderer.fx.float(r.error, cx + 0.5, cz + 0.5, this.now, WORLD.floatBad);
    };
    const d = Math.hypot(cx + 0.5 - this.player.x, cz + 0.5 - this.player.z);
    if (d <= 1.9) doIt();
    else this.walkTo(cx + 0.5, cz + 0.5, 1.6, doIt);
  }

  /**
   * Click-to-walk along a grid path (src/game/crowd.ts A*): the nearest free cell within `near` of the point, then
   * the last stretch straight. Falls back to a straight walk when there is no path.
   */
  walkTo(x: number, z: number, near = 0.3, onArrive?: () => void): boolean {
    const M = this.world.state.map;
    const goal = this.approachCell(x, z, near);
    const path = goal ? findPath(this.blocked, M.width, M.height, [this.player.x, this.player.z], goal, 20000) : undefined;
    const final = { x, z, near, ...(onArrive ? { onArrive } : {}) };
    if (!path) {
      this.route = undefined;
      this.player.target = final;
      return false;
    }
    this.route = { pts: smoothPath(this.blocked, [this.player.x, this.player.z], path), final };
    this.nextLeg();
    return true;
  }

  private nextLeg(): void {
    const r = this.route;
    if (!r) return;
    const p = r.pts.shift();
    if (!p || Math.hypot(r.final.x - this.player.x, r.final.z - this.player.z) <= r.final.near) {
      this.route = undefined;
      this.player.target = r.final;
      return;
    }
    this.player.target = { x: p[0], z: p[1], near: 0.15, onArrive: () => this.nextLeg() };
  }

  /** The walkable cell nearest the player among those within `near` (+0.5) of a point. */
  private approachCell(x: number, z: number, near: number): [number, number] | undefined {
    const R = Math.ceil(near + 1);
    let best: [number, number] | undefined;
    let bd = Infinity;
    for (let dz = -R; dz <= R; dz++) {
      for (let dx = -R; dx <= R; dx++) {
        const cx = Math.floor(x) + dx;
        const cz = Math.floor(z) + dz;
        if (this.blocked(cx, cz)) continue;
        if (Math.hypot(cx + 0.5 - x, cz + 0.5 - z) > near + 0.75) continue;
        const d = Math.hypot(cx + 0.5 - this.player.x, cz + 0.5 - this.player.z);
        if (d < bd) {
          bd = d;
          best = [cx + 0.5, cz + 0.5];
        }
      }
    }
    return best;
  }

  /** Solid cells for walking: water, outside the map, buildings except belts. */
  private blocked = (cx: number, cz: number): boolean => {
    const w = this.world;
    if (cx < 0 || cz < 0 || cx >= w.state.map.width || cz >= w.state.map.height) return true;
    const tags = w.rt.tileTags[w.state.map.tiles[cz * w.state.map.width + cx] ?? 0];
    if (tags?.[0] === 'water') return true;
    const b = this.renderer.scene.grid.get(cz * w.state.map.width + cx);
    return b !== undefined && !b.flat;
  };

  // ------------------------------------------------------------------------------------------------ loop
  start(): void {
    const frame = (ts: number) => {
      this.raf = requestAnimationFrame(frame);
      this.frame(ts / 1000);
    };
    this.raf = requestAnimationFrame(frame);
  }

  stop(): void {
    cancelAnimationFrame(this.raf);
  }

  /** Runs the sim ahead by `seconds` without rendering (warm-up for demos). */
  warm(seconds: number): void {
    const n = Math.round(seconds / this.simDt);
    for (let i = 0; i < n; i++) this.tick();
  }

  private tick(): void {
    const w = this.world;
    if (Math.abs(this.player.x - this.player.sentX) + Math.abs(this.player.z - this.player.sentZ) > 0.05) {
      movePlayer(w, this.player.x, this.player.z);
      this.player.sentX = this.player.x;
      this.player.sentZ = this.player.z;
    }
    step(w);
    this.crowd.tick();
    this.renderer.push(renderSnapshot(w), nodesView(w));
    this.handleEvents();
    this.emit('tick', w.state.tick);
  }

  frame(t: number): void {
    if (this.last < 0) this.last = t;
    const dt = Math.min(0.25, Math.max(0, t - this.last));
    this.last = t;
    this.now += dt;
    // fps over a 1 s window
    this.fpsFrames++;
    if (this.now - this.fpsT0 >= 1) {
      this.fps = this.fpsFrames / (this.now - this.fpsT0);
      this.fpsFrames = 0;
      this.fpsT0 = this.now;
    }
    // walking
    let ax = 0;
    let az = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) ax -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) ax += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) az -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) az += 1;
    if (ax !== 0 || az !== 0) this.route = undefined;
    if (this.player.update(dt, ax, az, this.blocked) && !this.pan) this.cam.follow = true;
    // hold to keep gathering
    const d = this.drag;
    if (d?.kind === 'gather' && d.node !== undefined && this.hover.node === d.node && !this.player.target && this.now >= (d.next ?? 0)) {
      this.gatherNode(d.node);
      d.next = this.now + this.world.db.data.config.GATHER_HOLD;
    }
    // sim
    if (!this.paused) {
      this.acc += dt * this.speed;
      let n = 0;
      while (this.acc >= this.simDt && n < 8) {
        this.tick();
        this.acc -= this.simDt;
        n++;
      }
      if (this.acc > this.simDt * 4) this.acc = 0;
    }
    const blend = this.paused ? 1 : Math.min(1, this.acc / this.simDt);
    // camera
    const r = this.canvas.getBoundingClientRect();
    this.cam.vw = Math.max(1, r.width);
    this.cam.vh = Math.max(1, r.height);
    this.cam.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.stepPan();
    this.cam.update(dt, this.now, this.player.x, this.player.z);
    this.updateHover();
    // build preview
    let build: BuildPreview | undefined;
    this.invalid = undefined;
    if (this.toolId && this.mouse && !this.renderer.chartMode) {
      const def = this.world.db.buildings.get(this.toolId)!;
      const cell = this.ghostCell(def);
      if (cell) {
        const pv = previewPlace(this.world, def.id, cell[0], cell[1], this.rot);
        const have = this.world.state.player.bag[def.id] ?? 0;
        const ghost = ghostPlacing(this.world, def.id, this.ghostMode, this.shift());
        const gc: GhostCell = { cx: cell[0], cz: cell[1], rot: this.rot, ok: pv.ok && (have > 0 || ghost) };
        if (!pv.ok) gc.reason = pv.error;
        else if (have <= 0 && !ghost) gc.reason = `You need a ${def.name} (craft it first)`;
        this.invalid = gc.reason;
        build = { id: def.id, def, cells: [gc], cursor: this.mouse, label: ghost ? `Ghost: ${def.name}  (robots build it)` : `${def.name}  x${have}` };
      }
    }
    const tech = this.world.state.research.current;
    const fs: FrameState = {
      cam: this.cam, now: this.now, blend,
      player: { x: this.player.x, z: this.player.z, facing: this.player.facing, walking: this.player.walking, sprite: this.avatar,
        working: !this.player.walking && this.now < this.workUntil },
      researching: tech !== undefined, showGrid: this.toolId !== undefined || this.logi !== undefined,
      people: this.peopleDraw(blend),
    };
    if (this.guideMarker) {
      const m = this.guideMarker;
      fs.guide = { ...m, dist: Math.round(Math.hypot(m.x + m.w / 2 - this.player.x, m.z + m.d / 2 - this.player.z)) };
    }
    if (this.hover.person) fs.hoverPerson = this.hover.person;
    if (this.hover.uid) fs.hoverUid = this.hover.uid;
    if (this.hover.node !== undefined) fs.hoverNode = this.hover.node;
    if (this.selectedUid) fs.selectedUid = this.selectedUid;
    if (this.hover.cell) fs.hoverCell = this.hover.cell;
    if (build) fs.build = build;
    if (this.drag?.kind === 'remove' && this.hover.uid) fs.removing = this.hover.uid;
    const lg = this.logisticsDraw(blend);
    if (lg) fs.logistics = lg;
    this.renderer.draw(fs);
    this.lastFrame = { now: this.now, dt, fps: this.fps, tick: this.world.state.tick, blend, render: this.renderer.stats };
    this.emit('frame', this.lastFrame);
    // autosave
    if (this.opts.autosave > 0 && this.opts.mode === 'play') {
      this.saveT += dt;
      if (this.saveT >= this.opts.autosave) this.autosaveNow();
    }
  }

  /** The logistics layer for this frame (world part cached per tick and command; flyers every frame). */
  private logisticsDraw(blend: number): LogisticsDraw | undefined {
    const w = this.world;
    const key = `${w.state.tick}:${this.cmdCount}:${this.nightLighting ? 1 : 0}`;
    if (!this.logiCache || this.logiCache.key !== key) this.logiCache = { key, d: logisticsStatic(w, this.nightLighting) };
    const t = (w.state.tick - 1 + (this.paused ? 1 : blend)) * this.simDt;
    const flyers = w.state.logistics ? this.logiFx.flyers(w, t) : [];
    const st = this.logiCache.d;
    const d: LogisticsDraw = { ...st, flyers };
    const holding = this.toolId ? w.db.buildings.get(this.toolId) : undefined;
    const ghostTool = this.toolId !== undefined && ghostPlacing(w, this.toolId, this.ghostMode, this.shift());
    const all = this.logi !== undefined || ghostTool || (holding !== undefined && (isDroneHub(holding) || holding.id === 'roboport'));
    const sel = this.selectedUid ? w.rt.byUid.get(this.selectedUid) : undefined;
    const showSel = sel !== undefined && (isDroneHub(w.db.buildings.get(sel.id)!) || isPort(w, sel));
    if (all || showSel) {
      const r = rangesFor(w, all, this.selectedUid);
      if (r) d.ranges = r;
    }
    if (this.logi?.mode === 'stamp' && this.hover.cell && this.mouse && !this.renderer.chartMode) {
      const t = this.logi;
      const sk = `${key}:${t.lib}:${t.name}:${t.rot}:${t.flip}:${this.hover.cell[0]},${this.hover.cell[1]}`;
      if (this.stampCache?.key !== sk) this.stampCache = { key: sk, pv: stampPreview(w, t, this.hover.cell) };
      const pv = this.stampCache.pv;
      d.stamp = { cells: pv.cells, label: pv.label, cursor: this.mouse, ...(pv.reason ? { reason: pv.reason } : {}) };
    }
    if (this.logi && this.logi.mode !== 'stamp' && (this.selRect || this.hover.cell)) {
      const mode = this.logi.mode === 'decon' && (this.logi.unmark || this.shift()) ? 'undecon' : this.logi.mode;
      const c = this.hover.cell ?? [0, 0];
      const r = this.selRect ?? { x1: c[0], z1: c[1], x2: c[0], z2: c[1] };
      const label = mode === 'copy' ? 'Copy: drag over the buildings to copy (Esc cancels)'
        : mode === 'cut' ? 'Cut: drag over the buildings to cut (Esc cancels)'
          : mode === 'save' ? `Save "${this.logi.name ?? 'Blueprint'}": drag over the area (Esc cancels)`
            : mode === 'undecon' ? 'Unmark: drag over marked buildings and trees' : 'Deconstruct: drag to mark for robots (Shift: unmark, Z: done)';
      d.select = { ...r, mode, label, ...(this.mouse ? { cursor: this.mouse } : {}) };
    }
    if (d.ghosts.length === 0 && d.decon.length === 0 && d.flyers.length === 0 && !d.ranges && !d.stamp && !d.select && !d.night) return undefined;
    return d;
  }

  private peopleDraw(blend: number): NonNullable<FrameState['people']> {
    const db = this.world.db;
    return this.crowd.view(this.paused ? 1 : blend).map((p) => {
      const c = p.char ? db.characters.get(p.char) : undefined;
      const rar = c ? db.data.characters.RARITY[c.rarity]?.color : undefined;
      return {
        key: p.key, sprite: p.sprite, x: p.x, z: p.z, dir: p.dir, anim: p.anim, phase: p.phase,
        label: c?.name ?? 'Villager', ...(rar ? { color: rar } : {}),
        ...(p.key === this.personHighlight ? { highlight: true } : {}),
      };
    });
  }

  /** Smooth camera pans (story beats, Show me): ease in-out, then hold, then hand back to the follow. */
  private stepPan(): void {
    const p = this.pan;
    if (!p) return;
    const t = (this.now - p.t0) / p.dur;
    if (t >= 1 + p.hold / p.dur) {
      this.pan = undefined;
      if (p.back) this.cam.follow = true;
      return;
    }
    const k = Math.min(1, Math.max(0, t));
    const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
    this.cam.follow = false;
    this.cam.centerOn(p.fx + (p.tx - p.fx) * e, p.fz + (p.tz - p.fz) * e);
    if (p.z1 !== undefined) this.cam.setZoom(p.z0 + (p.z1 - p.z0) * e);
  }

  autosaveNow(): void {
    if (this.opts.mode !== 'play') return;
    this.saveT = 0;
    const r = writeSave(this.world);
    if (!r.ok) console.warn('[save] autosave failed:', r.error);
  }

  // ------------------------------------------------------------------------------------------------ api
  private makeApi(): GameApi {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const game = this;
    const w = () => game.world;
    const api: GameApi = {
      get world() {
        return game.world;
      },
      get db() {
        return game.world.db;
      },
      dispatch: (cmd) => game.dispatch(cmd),
      view: {
        bag: () => bagView(w()),
        store: () => storeView(w()),
        tech: () => techView(w()),
        craftQueue: () => craftView(w()),
        handRecipes: () => [...w().db.recipes.values()].filter((r) => r.cats.includes('hand') && recipeUnlocked(w(), r)),
        recipesFor: (uid) => {
          const b = w().state.buildings.find((x) => x.uid === uid);
          const d = b ? w().db.buildings.get(b.id) : undefined;
          if (!d?.cats) return [];
          const cats = new Set(d.cats);
          return [...w().db.recipes.values()].filter((r: RecipeDef) => r.cats.some((c) => cats.has(c)) && recipeUnlocked(w(), r));
        },
        building: (uid) => game.renderer.interp.byUid.get(uid) ?? buildingViews(w()).find((b) => b.uid === uid),
        machine: (uid) => machineInfo(w(), uid),
        cell: (cx, cz) => cellInfo(w(), cx, cz),
        node: (id) => w().state.nodes.find((n) => n.id === id),
        stats: () => statsView(w()),
        story: () => storyView(w()),
        power: () => powerView(w()),
        chars: () => charsView(w()),
        available: (item) => available(w(), item),
        techMissing: (id) => techMissing(w(), id),
        def: (id) => w().db.buildings.get(id),
        item: (id) => w().db.items.get(id),
      },
      selected: () => game.selectedUid,
      select: (uid) => game.select(uid),
      hovered: () => ({ ...game.hover }),
      tool: () => game.toolInfo(),
      setTool: (id, rot) => game.setTool(id, rot),
      hotbar: () => game.hotbar(),
      logistics: {
        view: () => logisticsView(w()),
        list: () => bpList(w()),
        ghosts: () => ghostsView(w()),
        tool: () => (game.logi ? { ...game.logi } : undefined),
        setTool: (t) => game.setLogiTool(t),
        copy: (cut) => game.beginCopy(cut),
        paste: () => game.paste(),
        decon: () => game.toggleDecon(),
        buildNearby: () => game.buildNearby(),
        undo: () => game.undoLast(),
        undoCount: () => undoCount(w()),
        get ghostMode() {
          return game.ghostMode;
        },
        set ghostMode(v: boolean) {
          game.ghostMode = v;
          game.emit('tool', game.toolInfo());
        },
        get nightLighting() {
          return game.nightLighting;
        },
        set nightLighting(v: boolean) {
          game.nightLighting = v;
        },
      },
      setKeyFilter: (fn) => {
        game.keyFilter = fn;
      },
      overview: () => ({ chart: game.renderer.terrain.chart, width: game.world.state.map.width, height: game.world.state.map.height }),
      camera: {
        get: () => ({ x: game.cam.x, z: game.cam.z, zoom: game.cam.zoom, follow: game.cam.follow }),
        set: (x, z, zoom) => {
          game.cam.centerOn(x, z);
          game.cam.follow = false;
          if (zoom !== undefined) game.cam.setZoom(zoom);
        },
        follow: (on) => {
          game.cam.follow = on;
        },
        screenToWorld: (sx, sy) => game.cam.toWorld(sx, sy),
        worldToScreen: (x, z) => game.cam.toScreen(x, z),
        pan: (x, z, o = {}) => {
          const dur = Math.max(0.05, o.seconds ?? 0.9);
          game.pan = { fx: game.cam.x, fz: game.cam.z, tx: x, tz: z, t0: game.now, dur, hold: o.hold ?? 0, back: o.back ?? false, z0: game.cam.zoom,
            ...(o.zoom !== undefined ? { z1: o.zoom } : {}) };
          game.cam.follow = false;
        },
        panning: () => game.pan !== undefined,
      },
      player: () => ({ x: game.player.x, z: game.player.z, facing: game.player.facing, walking: game.player.walking }),
      walkTo: (x, z, near, onArrive) => game.walkTo(x, z, near, onArrive),
      get avatar() {
        return game.avatar;
      },
      set avatar(v: string) {
        game.avatar = v || 'villager';
      },
      setGuideMarker: (m) => {
        game.guideNode = m?.node;
        game.guideMarker = m;
      },
      setGuideInset: (i) => {
        const g = game.renderer.guideInset;
        if (g.top !== i.top || g.right !== i.right || g.bottom !== i.bottom || g.left !== i.left) game.renderer.guideInset = { ...i };
      },
      people: () => game.crowd.view(1).map((p) => ({ key: p.key, x: p.x, z: p.z, anim: p.anim, ...(p.char ? { char: p.char } : {}), ...(p.at ? { at: p.at } : {}) })),
      highlightPerson: (key) => {
        game.personHighlight = key;
      },
      portrait: (id, px) => game.portraits.get(id, px),
      cue: (c) => game.cue(c),
      on: (event, fn) => game.on(event, fn),
      open: (panel, arg) => game.open(panel, arg),
      close: (panel) => game.close(panel),
      isOpen: (panel) => game.open_.has(panel),
      icons: {
        iconFor: (id, size) => game.icons.iconFor(id, size),
        iconUrl: (id, size) => game.icons.iconUrl(id, size),
      },
      get paused() {
        return game.paused;
      },
      set paused(v: boolean) {
        game.paused = v;
      },
      get speed() {
        return game.speed;
      },
      set speed(v: number) {
        game.speed = Math.max(0, Math.min(16, v));
      },
      get autosave() {
        return game.opts.autosave;
      },
      set autosave(v: number) {
        game.opts.autosave = Math.max(0, Number.isFinite(v) ? v : 0);
        game.saveT = 0;
      },
      exportSave: () => saveToJson(game.world),
      save: () => {
        const r = writeSave(game.world);
        return r.ok ? { ok: true, value: r.bytes } : { ok: false, error: r.error };
      },
      newGame: (seed, difficulty) => {
        const opts: Parameters<typeof createWorld>[0] = { seed: seed ?? Math.floor(Math.random() * 1e9) };
        if (difficulty && game.world.db.difficulty[difficulty]) opts.difficulty = difficulty;
        game.setWorld(createWorld(opts));
        game.cam.setZoom(ZOOM_DEFAULT);
      },
      load: (json) => {
        try {
          game.setWorld(loadFromJson(json));
          return { ok: true, value: null };
        } catch (e) {
          return { ok: false, error: e instanceof Error ? e.message : String(e) };
        }
      },
      stats: () => game.lastFrame,
    };
    return api;
  }
}

