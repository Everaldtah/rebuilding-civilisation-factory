// The game UI: a DOM overlay over the world canvas (no framework). It reads the world through GameApi views and acts
// only through GameApi.dispatch (sim commands), showing the sim's error texts as toasts. Layout and look follow
// docs/ART_DIRECTION.md; sizes are CSS px at 100% UI scale and the whole layer is scaled (75-150%).
//
//   mountUi(api, host, { title: true })
//
// Keys (the UI's key filter runs before the game's own keys): E / C inventory and crafting, T knowledge, M map,
// B build menu, P people, G guide, H handbook, 1-0 and Shift+1-0 quickbar, Space pause, [ ] speed, F2 photo mode,
// Esc closes the top window or opens the menu, K Versus. In a Versus raid WASD / arrows, Space, X, H, P, B and
// Backspace go to the arena (src/game/versus.ts). While a story scene plays, Space / Enter / click advance it and Esc
// skips it. The game keeps WASD, R, Q, F and the mouse, and the logistics keys: L Blueprint Logbook, Z deconstruction
// planner, Shift+E build the ghosts near you, Ctrl+C / Ctrl+X / Ctrl+V clipboard, Ctrl+Z undo (src/game/logistics.ts).
import type { RecipeDef } from '../data/types';
import type { GameApi, PanelId } from '../game/api';
import type { Result, SimEvent, TechView } from '../sim/index';
import { injectCssVariables } from './tokens';
import { UI_CSS } from './css';
import { STORY_CSS } from './css_story';
import { clamp, h } from './dom';
import { Lookup } from './lookup';
import { HOTBAR_SIZE, loadPrefs, savePrefs, type Prefs } from './prefs';
import { Tooltips } from './tooltip';
import { WindowManager, type Win } from './win';
import { Toasts, type ToastKind } from './toasts';
import { Hud } from './hud';
import { raidMarks } from './combat';
import { InventoryWindow } from './windows/inventory';
import { StorehouseWindow } from './windows/storehouse';
import { MachineWindow } from './windows/machine';
import { BuildMenu } from './windows/build';
import { TechTree } from './windows/tech';
import { MapWindow } from './windows/map';
import { MenuWindow, NewGameWindow, SavesWindow, SettingsWindow, TitleScreen } from './windows/menu';
import { RosterWindow } from './windows/roster';
import { HandbookWindow } from './windows/handbook';
import { LogbookWindow } from './windows/logbook';
import { TravelWindow } from './windows/travel';
import { CargoWindow } from './windows/cargo';
import { DysonWindow } from './windows/dyson';
import { ObservatoryWindow } from './windows/observatory';
import { SuitWindow } from './windows/suit';
import { FleetWindow } from './windows/fleet';
import { VersusWindow } from './windows/versus';
import { StoreWindow } from './windows/store';
import { RaidHud } from './raidhud';
import { GuideCtl } from './guide';
import { StoryDirector } from './story';

/** keys the raid arena uses (the UI leaves them to the game while a raid runs) */
const RAID_KEYS = new Set(['Space', 'KeyX', 'KeyH', 'KeyP', 'KeyB', 'Backspace', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

export interface UiOptions {
  /** show the title screen first (play mode) */
  title: boolean;
  /** an autosave was loaded at boot */
  fromSave: boolean;
  /** hide everything (?ui=0) */
  hidden?: boolean;
  /** fps readout */
  debug?: boolean;
}

/** Drag a slot onto the quickbar to assign it. */
class DragDrop {
  private ghost: HTMLImageElement | undefined;
  private st: { id: string; x: number; y: number; on: boolean; el: HTMLElement } | undefined;
  /** set while a drag ends, so the click that follows the pointerup is swallowed */
  suppressClick = false;

  constructor(private readonly ui: Ui) {
    window.addEventListener('pointermove', (e) => this.move(e));
    window.addEventListener('pointerup', (e) => this.end(e));
    window.addEventListener('click', (e) => {
      if (this.suppressClick) {
        e.stopPropagation();
        e.preventDefault();
        this.suppressClick = false;
      }
    }, { capture: true });
  }

  source(el: HTMLElement, id: string): void {
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      this.st = { id, x: e.clientX, y: e.clientY, on: false, el };
    });
  }

  private move(e: PointerEvent): void {
    const s = this.st;
    if (!s) return;
    if (!s.on && Math.hypot(e.clientX - s.x, e.clientY - s.y) > 6) {
      s.on = true;
      this.ui.tips.hide(true);
      this.ghost = h<HTMLImageElement>('img', {
        src: this.ui.iconUrl(s.id, 32),
        style: 'position:fixed;width:32px;height:32px;pointer-events:none;z-index:100001;opacity:0.85',
      });
      document.body.appendChild(this.ghost);
      this.ui.root.classList.add('dragging');
    }
    if (s.on && this.ghost) {
      const k = this.ui.scale;
      this.ghost.style.width = this.ghost.style.height = `${32 * k}px`;
      this.ghost.style.left = `${e.clientX - 16 * k}px`;
      this.ghost.style.top = `${e.clientY - 16 * k}px`;
      this.ui.hud.hotbar.hoverDrop(document.elementFromPoint(e.clientX, e.clientY));
    }
  }

  private end(e: PointerEvent): void {
    const s = this.st;
    this.st = undefined;
    if (!s?.on) return;
    this.ghost?.remove();
    this.ghost = undefined;
    this.ui.root.classList.remove('dragging');
    this.suppressClick = true;
    window.setTimeout(() => (this.suppressClick = false), 0);
    const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
    const hb = el?.closest('[data-hb]') as HTMLElement | null;
    this.ui.hud.hotbar.hoverDrop(null);
    if (hb) this.ui.assignShortcut(s.id, Number(hb.dataset.hb));
  }
}

export class Ui {
  readonly root: HTMLElement;
  readonly layer: HTMLElement;
  readonly L: Lookup;
  prefs: Prefs;
  scale = 1;
  readonly tips: Tooltips;
  readonly wins: WindowManager;
  readonly drag: DragDrop;
  readonly toasts: Toasts;
  readonly hud: Hud;
  readonly inv: InventoryWindow;
  readonly store: StorehouseWindow;
  readonly mach: MachineWindow;
  readonly build: BuildMenu;
  readonly tech: TechTree;
  readonly map: MapWindow;
  readonly menu: MenuWindow;
  readonly saves: SavesWindow;
  readonly newGame: NewGameWindow;
  readonly settings: SettingsWindow;
  readonly title: TitleScreen;
  readonly roster: RosterWindow;
  readonly handbook: HandbookWindow;
  readonly logbook: LogbookWindow;
  readonly travel: TravelWindow;
  // space part 2 side windows (opened beside their building's panel)
  readonly cargo: CargoWindow;
  readonly dyson: DysonWindow;
  readonly observatory: ObservatoryWindow;
  /** the Starward Suit's grid (U) */
  readonly suit: SuitWindow;
  readonly fleet: FleetWindow;
  /** Versus (K) and the raid HUD */
  readonly versus: VersusWindow;
  /** the Store (pause menu > Store; src/ui/windows/store.ts) */
  readonly shop: StoreWindow;
  readonly raidHud: RaidHud;
  readonly guide: GuideCtl;
  readonly story: StoryDirector;
  private dirtyFlag = true;
  private acc = 0;
  private tvCache: { tick: number; v: TechView; n: number } | undefined;
  private overCanvas = false;
  private pointer: [number, number] = [0, 0];
  private menuPausedBefore = false;
  readonly canvas: HTMLCanvasElement | null;

  constructor(readonly api: GameApi, host: HTMLElement, readonly opts: UiOptions) {
    injectCssVariables();
    if (!document.getElementById('rc-ui-css')) {
      document.head.appendChild(h('style', { id: 'rc-ui-css' }, UI_CSS + STORY_CSS));
    }
    this.L = new Lookup(api.db);
    this.prefs = loadPrefs();
    if (this.prefs.autosave !== undefined) api.autosave = this.prefs.autosave;
    api.combat.damageNumbers = this.prefs.damageNumbers === true;
    this.root = h('div', { id: 'ui' });
    this.layer = h('div.layer');
    this.root.appendChild(this.layer);
    host.appendChild(this.root);
    this.canvas = host.querySelector('canvas');
    if (opts.hidden) this.root.style.display = 'none';
    this.applyMotion();
    this.applyScale();
    window.addEventListener('resize', () => this.applyScale());

    this.hud = new Hud(this, this.layer);
    this.wins = new WindowManager(this, this.layer);
    this.toasts = new Toasts(this, this.layer);
    this.drag = new DragDrop(this);
    this.inv = new InventoryWindow(this);
    this.store = new StorehouseWindow(this);
    this.mach = new MachineWindow(this);
    this.build = new BuildMenu(this);
    this.tech = new TechTree(this);
    this.map = new MapWindow(this);
    this.menu = new MenuWindow(this);
    this.saves = new SavesWindow(this);
    this.newGame = new NewGameWindow(this);
    this.settings = new SettingsWindow(this);
    this.title = new TitleScreen(this, this.wins.host);
    this.roster = new RosterWindow(this);
    this.handbook = new HandbookWindow(this);
    this.logbook = new LogbookWindow(this);
    this.travel = new TravelWindow(this);
    this.cargo = new CargoWindow(this);
    this.dyson = new DysonWindow(this);
    this.observatory = new ObservatoryWindow(this);
    this.suit = new SuitWindow(this);
    this.fleet = new FleetWindow(this);
    this.versus = new VersusWindow(this);
    this.shop = new StoreWindow(this);
    this.raidHud = new RaidHud(this, this.layer);
    this.guide = new GuideCtl(this);
    this.hud.root.appendChild(this.guide.card.el);
    this.story = new StoryDirector(this);
    this.tips = new Tooltips(this, this.layer);
    if (this.prefs.avatar && api.db.characters.has(this.prefs.avatar)) api.avatar = this.prefs.avatar;

    this.seedHotbar();
    this.wire();
    if (opts.title) this.title.show();
    this.update(true);
  }

  // ------------------------------------------------------------------------------------------------ layout
  /** layer size in unscaled px */
  size(): { W: number; H: number } {
    return { W: window.innerWidth / this.scale, H: window.innerHeight / this.scale };
  }

  autoScale(): number {
    const H = window.innerHeight;
    if (H >= 1600) return 1.5;
    if (H >= 1400) return 1.25;
    return 1;
  }

  applyScale(): void {
    const s = this.prefs.scale > 0 ? clamp(this.prefs.scale, 0.75, 1.5) : this.autoScale();
    this.scale = s;
    this.layer.style.transform = `scale(${s})`;
    this.layer.style.width = `${window.innerWidth / s}px`;
    this.layer.style.height = `${window.innerHeight / s}px`;
    this.wins?.layoutAll();
    this.hud?.layout();
  }

  applyMotion(): void {
    const rm = this.prefs.reduceMotion || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    this.root.classList.toggle('rm', !!rm);
  }

  setPrefs(p: Partial<Prefs>): void {
    this.prefs = { ...this.prefs, ...p };
    savePrefs(this.prefs);
    if ('scale' in p) {
      this.applyScale();
      this.dirty();
    }
    if ('reduceMotion' in p) this.applyMotion();
    if ('autosave' in p && p.autosave !== undefined) this.api.autosave = p.autosave;
    if ('damageNumbers' in p) this.api.combat.damageNumbers = this.prefs.damageNumbers === true;
  }

  // ------------------------------------------------------------------------------------------------ helpers
  /** icon data URL at `px` CSS px, rendered for the device pixel size */
  iconUrl(id: string, px: number): string {
    const dev = Math.max(8, Math.round(px * this.scale * Math.min(2, window.devicePixelRatio || 1)));
    return this.api.icons.iconUrl(id, dev);
  }

  storeCount(id: string): number {
    const w = this.api.world;
    return w.state.stores[w.state.player.world]?.[id] ?? 0;
  }

  recipeUnlocked(r: RecipeDef): boolean {
    if (r.start) return true;
    const t = this.api.db.recipeTech[r.id];
    return t !== undefined && this.api.world.state.research.done[t] === true;
  }

  /** how many times a hand recipe can be crafted from the backpack and the store */
  craftable(r: RecipeDef): number {
    let n = Infinity;
    for (const [id, need] of Object.entries(r.ins)) n = Math.min(n, Math.floor(this.api.view.available(id) / need));
    return Number.isFinite(n) ? n : 0;
  }

  /** techView, cached per sim tick */
  techView(): TechView {
    const tick = this.api.world.state.tick;
    const n = Object.keys(this.api.world.state.research.done).length + this.api.world.state.research.queue.length;
    if (!this.tvCache || this.tvCache.tick !== tick || this.tvCache.n !== n || this.dirtyFlag) {
      this.tvCache = { tick, v: this.api.view.tech(), n };
    }
    return this.tvCache.v;
  }

  /** Applies a command result: the sim's error text as a toast; returns ok. */
  act(r: Result<unknown>): boolean {
    if (!r.ok) this.toast({ title: r.error, kind: 'bad' });
    this.tvCache = undefined;
    this.dirty();
    return r.ok;
  }

  dispatch(cmd: Parameters<GameApi['dispatch']>[0]): boolean {
    return this.act(this.api.dispatch(cmd));
  }

  toast(t: { title: string; body?: string; icon?: string; svg?: string; kind: ToastKind }): void {
    this.toasts.push(t);
  }

  dirty(): void {
    this.dirtyFlag = true;
  }

  // ------------------------------------------------------------------------------------------------ panels
  openPanel(p: PanelId, arg?: unknown): void {
    this.api.open(p, arg);
  }

  closePanel(p: PanelId): void {
    if (p === 'building') this.api.select(undefined);
    this.api.close(p);
  }

  togglePanel(p: PanelId): void {
    const open = this.panelWindow(p)?.isOpen ?? false;
    if (open) this.closePanel(p);
    else this.openPanel(p);
  }

  private panelWindow(p: PanelId): Win | undefined {
    switch (p) {
      case 'craft': case 'inventory': return this.inv.win;
      case 'storehouse': return this.store.win;
      case 'building': return this.mach.win.isOpen ? this.mach.win : this.store.win;
      case 'build': return this.build.win;
      case 'tech': return this.tech.win;
      case 'map': return this.map.win;
      case 'menu': return this.menu.win;
      case 'settings': return this.settings.win;
      case 'roster': return this.roster.win;
      case 'guide': return this.guide.win.win;
      case 'handbook': return this.handbook.win;
      case 'logbook': return this.logbook.win;
      case 'travel': return this.travel.win;
      case 'cargo': return this.cargo.win;
      case 'dyson': return this.dyson.win;
      case 'observatory': return this.observatory.win;
      case 'suit': return this.suit.win;
      case 'fleet': return this.fleet.win;
      case 'versus': return this.versus.win;
      case 'store': return this.shop.win;
      default: return undefined;
    }
  }

  /** True while a centre or full-screen window is open (it covers the HUD a tip may ring). */
  get windowOpen(): boolean {
    return [this.inv.win, this.store.win, this.mach.win, this.roster.win, this.handbook.win, this.logbook.win, this.travel.win, this.suit.win, this.guide.win.win, this.tech.win, this.map.win]
      .some((w) => w.isOpen);
  }

  /** centre windows share the middle of the screen: one at a time */
  private closeCentre(except: Win): void {
    for (const w of [this.inv.win, this.store.win, this.mach.win, this.roster.win, this.handbook.win, this.logbook.win, this.travel.win, this.suit.win, this.guide.win.win]) {
      if (w !== except && w.isOpen) w.close(true);
    }
  }

  private closeFull(except?: Win): void {
    for (const w of [this.tech.win, this.map.win]) if (w !== except && w.isOpen) w.close(true);
  }

  private onOpen(panel: PanelId, arg: unknown): void {
    if (this.title.visible && panel !== 'settings') return;
    switch (panel) {
      case 'craft':
      case 'inventory':
        this.closeFull();
        this.closeCentre(this.inv.win);
        this.inv.show(panel === 'craft');
        break;
      case 'storehouse':
        this.closeFull();
        this.closeCentre(this.store.win);
        this.store.show();
        break;
      case 'building': {
        const uid = typeof arg === 'string' ? arg : this.api.selected();
        if (!uid) return;
        const b = this.api.world.state.buildings.find((x) => x.uid === uid);
        if (!b) return;
        this.closeFull();
        if (b.id === 'storehouse') {
          this.closeCentre(this.store.win);
          this.store.show();
        } else {
          this.closeCentre(this.mach.win);
          this.mach.show(uid);
          // space part 2: the building's own window opens beside its panel
          if (b.id === 'launch_pad' || b.id === 'cargo_port' || b.id === 'orbital_dispatch') this.cargo.show(uid);
          else if (b.id === 'swarm_control_hub') this.dyson.show();
          else if (b.id === 'stellar_observatory') this.observatory.show();
        }
        break;
      }
      case 'build':
        this.closeFull();
        this.build.show();
        break;
      case 'tech':
        this.closeFull(this.tech.win);
        this.closeCentre(this.tech.win);
        if (this.build.win.isOpen) this.build.win.close(true);
        this.tech.show(typeof arg === 'string' ? arg : undefined);
        break;
      case 'map':
        this.closeFull(this.map.win);
        this.closeCentre(this.map.win);
        if (this.build.win.isOpen) this.build.win.close(true);
        this.map.show();
        break;
      case 'menu':
        if (!this.menu.win.isOpen) {
          this.menuPausedBefore = this.api.paused;
          this.api.paused = true;
        }
        this.menu.show();
        break;
      case 'settings':
        this.settings.show();
        break;
      case 'roster':
        this.closeFull();
        this.closeCentre(this.roster.win);
        this.roster.show(arg);
        this.guide.tips.trigger('people');
        break;
      case 'guide':
        this.closeFull();
        this.closeCentre(this.guide.win.win);
        this.guide.win.show();
        break;
      case 'handbook':
        this.closeFull();
        this.closeCentre(this.handbook.win);
        this.handbook.show(arg);
        break;
      case 'logbook':
        this.closeFull();
        this.closeCentre(this.logbook.win);
        this.logbook.show();
        break;
      case 'travel':
        this.closeFull();
        this.closeCentre(this.travel.win);
        this.travel.show();
        break;
      case 'cargo':
        this.closeFull();
        this.cargo.show(typeof arg === 'string' ? arg : undefined);
        break;
      case 'dyson':
        this.closeFull();
        this.dyson.show();
        break;
      case 'observatory':
        this.closeFull();
        this.observatory.show();
        break;
      case 'suit':
        this.closeFull();
        this.closeCentre(this.suit.win);
        this.suit.show();
        break;
      case 'fleet':
        this.closeFull();
        this.fleet.show();
        break;
      case 'versus':
        this.closeFull();
        this.versus.show();
        break;
      case 'store':
        this.closeFull();
        this.shop.show();
        break;
      default:
        break;
    }
    if (panel !== 'menu' && panel !== 'settings') this.story.closeCard();
    this.firstTip(panel, arg);
    this.api.cue({ cue: 'ui_open', panel });
    this.dirty();
  }

  /** First-time tips for the panels (each shows once). */
  private firstTip(panel: PanelId, arg: unknown): void {
    const t = this.guide.tips;
    if (panel === 'craft' || panel === 'inventory') t.trigger('craft');
    else if (panel === 'storehouse') t.trigger('store');
    else if (panel === 'tech') t.trigger('research');
    else if (panel === 'map') t.trigger('map');
    else if (panel === 'build') t.trigger('place');
    else if (panel === 'building') {
      const uid = typeof arg === 'string' ? arg : this.api.selected();
      const b = this.api.world.state.buildings.find((x) => x.uid === uid);
      const d = b ? this.api.db.buildings.get(b.id) : undefined;
      if (b?.id === 'storehouse') t.trigger('store');
      else if (b?.id === 'research_bench') t.trigger('experiment');
      else if (d?.kind === 'lab') t.trigger('research');
      else if (d?.kind === 'belt') t.trigger('belts');
      else if (d?.kind === 'inserter') t.trigger('inserters');
      else if (d?.kind === 'generator' || d?.kind === 'pole') t.trigger('power');
      else if (d) t.trigger('machine');
    }
  }

  private onClose(panel: PanelId): void {
    const w = this.panelWindow(panel);
    if (panel === 'building') {
      if (this.mach.win.isOpen) this.mach.win.close();
      return;
    }
    if (w?.isOpen) w.close();
  }

  /** the menu window was closed: restore the pause state from before it opened */
  menuClosed(): void {
    if (!this.title.visible) this.api.paused = this.menuPausedBefore;
  }

  onWindowsChanged(): void {
    this.hud?.windowsChanged();
  }

  // ------------------------------------------------------------------------------------------------ quickbar
  private seedHotbar(): void {
    if (this.prefs.seeded) return;
    const ids = this.api.hotbar();
    const hb = [...this.prefs.hotbar];
    ids.slice(0, 10).forEach((id, i) => (hb[i] = id));
    this.setPrefs({ hotbar: hb, seeded: true });
  }

  /** Puts a shortcut in a quickbar slot (absolute index), or the first free slot of the current page. */
  assignShortcut(id: string, index?: number): void {
    const hb = [...this.prefs.hotbar];
    let i = index;
    if (i === undefined) {
      const base = this.prefs.page * HOTBAR_SIZE;
      const existing = hb.indexOf(id, base);
      if (existing >= base && existing < base + HOTBAR_SIZE) {
        this.toast({ title: `${this.L.name(id)} is already on the quickbar`, kind: 'info', icon: id });
        return;
      }
      i = -1;
      for (let k = base; k < base + HOTBAR_SIZE; k++) if (!hb[k]) {
        i = k;
        break;
      }
      if (i < 0) {
        this.toast({ title: 'This quickbar page is full', body: 'Right-click a shortcut to clear it.', kind: 'info' });
        return;
      }
    }
    // a shortcut appears once per page
    const page = Math.floor(i / HOTBAR_SIZE);
    for (let k = page * HOTBAR_SIZE; k < (page + 1) * HOTBAR_SIZE; k++) if (hb[k] === id) hb[k] = null;
    hb[i] = id;
    this.setPrefs({ hotbar: hb });
    this.dirty();
  }

  clearShortcut(index: number): void {
    const hb = [...this.prefs.hotbar];
    hb[index] = null;
    this.setPrefs({ hotbar: hb });
    this.dirty();
  }

  /** What a quickbar shortcut does: buildings go into the cursor; items with a hand recipe are crafted. */
  useShortcut(id: string): void {
    const db = this.api.db;
    if (db.buildings.has(id)) {
      const cur = this.api.tool().building;
      this.api.setTool(cur === id ? undefined : id);
      if (cur !== id && this.inv.win.isOpen) this.inv.win.close(true);
      return;
    }
    const r = this.L.makers.get(id)?.find((x) => x.cats.includes('hand') && this.recipeUnlocked(x));
    if (r) {
      if (this.dispatch({ type: 'craft', recipe: r.id, n: 1 })) {
        this.toast({ title: `Crafting ${this.L.recipeName(r)}`, kind: 'info', icon: id });
      }
      return;
    }
    this.toast({ title: `${this.L.name(id)} has no hand recipe`, body: 'Make it in a machine.', kind: 'info', icon: id });
  }

  // ------------------------------------------------------------------------------------------------ events and keys
  private wire(): void {
    const api = this.api;
    api.on('open', ({ panel, arg }) => this.onOpen(panel, arg));
    api.on('close', ({ panel }) => this.onClose(panel));
    api.on('sim', (e) => this.onSim(e));
    api.on('tool', () => this.dirty());
    api.on('select', () => this.dirty());
    api.on('person', ({ char }) => {
      if (char) this.story.talk(char);
      else this.story.villager();
    });
    api.on('water', () => this.guide.tips.trigger('water'));
    api.on('world', () => {
      this.story.worldChanged();
      this.tvCache = undefined;
      this.closeCentre(this.inv.win);
      if (this.inv.win.isOpen) this.inv.win.close();
      this.closeFull();
      this.hud.worldChanged();
      this.tech.worldChanged();
      this.map.worldChanged();
      this.dirty();
    });
    api.on('frame', (f) => this.frame(f.dt));
    api.setKeyFilter((e) => this.onKey(e));
    // Escape inside a text field leaves the field (the game ignores keys there)
    window.addEventListener('keydown', (e) => {
      const t = e.target as HTMLElement | null;
      if (e.key === 'Escape' && t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) {
        (t as HTMLInputElement).blur();
        e.preventDefault();
      }
    });
    if (this.canvas) {
      this.canvas.addEventListener('pointermove', (e) => {
        this.overCanvas = true;
        this.pointer = [e.clientX, e.clientY];
      });
      this.canvas.addEventListener('pointerleave', () => {
        this.overCanvas = false;
        this.tips.world(undefined, 0, 0);
      });
      this.canvas.addEventListener('pointerdown', () => this.tips.hide(true));
    }
    this.root.addEventListener('pointermove', () => {
      if (this.overCanvas) {
        this.overCanvas = false;
        this.tips.world(undefined, 0, 0);
      }
    });
  }

  private onSim(e: SimEvent): void {
    const L = this.L;
    switch (e.type) {
      case 'notify': {
        // structured events below carry these with an icon
        if (/^Research complete: /.test(e.text) || e.kind === 'quest' || e.kind === 'recruit') break;
        const kind: ToastKind = e.kind === 'bad' ? 'bad' : e.kind === 'good' ? 'good' : e.kind === 'discovery' ? 'discovery' : 'info';
        const disc = /^Discovery: (.*)$/.exec(e.text);
        if (disc) {
          const id = [...this.api.db.items.values()].find((i) => i.name === disc[1])?.id;
          this.toast({ title: 'Discovery', body: disc[1]!, kind, ...(id ? { icon: id } : { svg: 'flask' }) });
        } else this.toast({ title: e.text, kind });
        break;
      }
      case 'tech': {
        const t = this.api.db.techs.get(e.id);
        if (t) this.toast({ title: 'Research complete', body: t.name, kind: 'research', icon: L.techIcon(t) });
        this.tvCache = undefined;
        this.hud.alerts.raise('research', 'info', t?.name ?? e.id, t ? L.techIcon(t) : 'primitive_notes');
        break;
      }
      case 'chapter': {
        const c = this.api.db.chapters.get(e.id);
        if (!c) break;
        // a started chapter gets its card (StoryDirector); completion is a toast
        if (!e.started) this.toast({ title: 'Chapter complete', body: c.title, kind: 'story', svg: 'squareCheck' });
        this.story.onSim(e);
        break;
      }
      case 'cine':
        this.story.onSim(e);
        break;
      case 'recruit': {
        const c = this.api.db.characters.get(e.id);
        if (c) this.toast({ title: `${c.name} joins the Dawnhold`, body: `${c.title}. P: People`, kind: 'story', svg: 'person' });
        // a short look at the newcomer (not during a scene: the story pans itself)
        const p = this.api.people().find((x) => x.key === e.id);
        if (p && !this.story.active() && !this.title.visible) this.api.camera.pan(p.x, p.z, { seconds: 0.8, hold: 1.2, back: true });
        this.guide.tips.trigger('people');
        break;
      }
      case 'level': {
        const c = this.api.db.characters.get(e.id);
        if (c) this.toast({ title: `${c.name} reached level ${e.lvl}`, body: 'Their bonus at work grows by 15%.', kind: 'good', svg: 'upgrade' });
        break;
      }
      case 'ability': {
        const c = this.api.db.characters.get(e.id);
        this.toast({ title: e.name, body: c?.name ?? '', kind: 'good', svg: 'flask' });
        break;
      }
      case 'raid':
        this.toast({ title: 'Raid!', body: `${e.n} raiders are marching on the camp. Palisades hold them; a staffed Watchtower shoots them.`, kind: 'bad', icon: 'watchtower' });
        this.hud.alerts.raise('raid', 'bad', `Raid: ${e.n} raiders`, 'watchtower', 'sword');
        raidMarks.push({ x: e.x, z: e.z, until: performance.now() + 20_000 });
        break;
      case 'boss':
        // the story's own line announces the boss (a toast); the alert keeps it on the minimap edge until it falls
        if (e.on) this.hud.alerts.raise('boss', 'bad', e.name, 'bomb', 'sword');
        break;
      case 'storm':
        this.toast(e.on ? { title: 'A thunderstorm rolls in', body: 'Lightning recipes run while it lasts.', kind: 'info', svg: 'storm' }
          : { title: 'The storm passes', kind: 'info', svg: 'sun' });
        break;
      default:
        break;
    }
    if (e.type !== 'gather') this.dirty();
  }

  private onKey(e: KeyboardEvent): boolean {
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    if (this.title.visible) {
      if (e.code === 'Escape') this.wins.closeTop();
      else if ((e.code === 'Enter' || e.code === 'NumpadEnter') && !this.wins.top()) this.title.primary();
      return true;
    }
    const code = e.code;
    if (this.story.onKey(e)) return true;
    if (code === 'F2') {
      this.root.classList.toggle('photo');
      e.preventDefault();
      return true;
    }
    if (code === 'Escape') {
      if (this.api.tool().building || this.api.tool().logi) return false;
      if (this.wins.closeTop()) return true;
      this.openPanel('menu');
      return true;
    }
    if (this.menu.win.isOpen || this.settings.win.isOpen || this.saves.win.isOpen || this.newGame.win.isOpen) return true;
    const digit = /^Digit(\d)$/.exec(code);
    if (digit) {
      const i = (Number(digit[1]) + 9) % 10 + (e.shiftKey ? 10 : 0);
      this.hud.hotbar.activate(i);
      return true;
    }
    // the Suit window: R turns the picked / selected module, Delete takes it out
    if (this.suit.win.isOpen && (code === 'KeyR' || code === 'Delete') && !this.api.tool().building) {
      if (code === 'KeyR') this.suit.turn();
      else this.suit.takeOut();
      return true;
    }
    // in a raid arena the game takes the raid keys (src/game/game.ts raidKey)
    if (this.api.versus()?.run && RAID_KEYS.has(code)) return false;
    switch (code) {
      case 'KeyK':
        this.togglePanel('versus');
        return true;
      case 'KeyE':
        // Shift+E builds the ghosts near you (the game handles it)
        if (e.shiftKey) return false;
        this.togglePanel('inventory');
        return true;
      case 'KeyC':
        this.togglePanel('inventory');
        return true;
      case 'KeyT':
        this.togglePanel('tech');
        return true;
      case 'KeyM':
        this.togglePanel('map');
        return true;
      case 'KeyJ':
        this.togglePanel('travel');
        return true;
      case 'KeyU':
        this.togglePanel('suit');
        return true;
      case 'KeyO':
        // the Hangar (the source's Versus key; Versus is K here)
        this.togglePanel('fleet');
        return true;
      case 'KeyB':
        this.togglePanel('build');
        return true;
      case 'KeyP':
        this.togglePanel('roster');
        return true;
      case 'KeyG':
        this.togglePanel('guide');
        return true;
      case 'KeyH':
        this.togglePanel('handbook');
        return true;
      case 'Space':
        e.preventDefault();
        this.api.paused = !this.api.paused;
        this.dirty();
        return true;
      case 'BracketRight':
        this.hud.clock.faster(1);
        return true;
      case 'BracketLeft':
        this.hud.clock.faster(-1);
        return true;
      default:
        return false;
    }
  }

  // ------------------------------------------------------------------------------------------------ loop
  private frame(dt: number): void {
    this.acc += dt;
    this.tips.tick(dt);
    this.hud.frame(dt);
    this.raidHud.frame();
    this.story.frame(dt);
    this.guide.tips.frame(dt);
    // world hover tooltip (buildings and nodes under the cursor), not while holding a building
    if (this.overCanvas && !this.api.tool().building) {
      const hv = this.api.hovered();
      const key = hv.uid ? `bld:${hv.uid}` : hv.node !== undefined ? `node:${hv.node}` : undefined;
      this.tips.world(key, this.pointer[0], this.pointer[1]);
    } else if (this.overCanvas) {
      this.tips.world(undefined, 0, 0);
    }
    if (this.acc < 0.2 && !this.dirtyFlag) return;
    this.update(this.dirtyFlag);
  }

  update(force: boolean): void {
    this.acc = 0;
    const was = this.dirtyFlag;
    this.dirtyFlag = false;
    if (was) this.tvCache = undefined;
    this.hud.update(force || was);
    this.guide.update(force || was);
    for (const p of [this.inv, this.store, this.mach, this.build, this.tech, this.map, this.menu, this.saves, this.settings, this.roster, this.handbook, this.logbook, this.travel, this.cargo, this.dyson, this.observatory, this.suit, this.fleet, this.versus, this.shop]) {
      if (p.win.isOpen) p.update(force || was);
    }
    if (this.title.visible) this.title.update();
  }
}

export function mountUi(api: GameApi, host: HTMLElement, opts: UiOptions): Ui {
  return new Ui(api, host, opts);
}
