// Menus: the title screen (original wordmark in Bitter), the pause menu, new game (seed and difficulty), save and
// load slots (sim save JSON in localStorage, plus export to and import from a file) and settings (UI scale, motion,
// autosave, the key list). Saves go through GameApi.exportSave / load / newGame; the autosave is the game's own slot.
import { SAVE_KEY } from '../../game/save';
import { clear, download, fmtDur, h, Memo, pickFile, setText, swRow } from '../dom';
import { deleteSlot, listSlots, readSlot, SLOT_COUNT, writeSlot, type SlotMeta } from '../prefs';
import { icon } from '../svg';
import { Panel } from '../win';
import type { Ui } from '../index';

function kc(...keys: string[]): HTMLElement {
  return h('span.row', { style: 'gap:4px' }, ...keys.map((k) => h('span.kc', null, k)));
}

function when(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** what a save slot says about the current world */
function describe(ui: Ui): Omit<SlotMeta, 'slot' | 'at' | 'bytes'> {
  const w = ui.api.world;
  const sv = ui.api.view.story();
  const main = sv.active.find((c) => c.track === 'main') ?? sv.active[0];
  const day = w.state.env.day;
  return {
    name: `Day ${day} · ${main ? `${main.id} ${main.title}` : ui.L.arcName(w.state.arc)}`,
    arc: w.state.arc,
    chapter: main ? `${main.id} ${main.title}` : '',
    difficulty: w.state.difficulty,
    played: w.state.tick / w.db.hz,
  };
}

function autosaveJson(): string | undefined {
  try {
    return localStorage.getItem(SAVE_KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

/** after a load or a new game: back to play */
function resume(ui: Ui): void {
  for (const w of [ui.saves.win, ui.newGame.win, ui.menu.win, ui.settings.win]) if (w.isOpen) w.close();
  ui.title.hide();
  ui.api.paused = false;
  ui.dirty();
}

// ------------------------------------------------------------------------------------------------ pause menu
export class MenuWindow extends Panel {
  private foot = h('div.t-small.t-muted', { style: 'text-align:center' });

  constructor(ui: Ui) {
    super(ui, { id: 'menu', title: 'Paused', width: 360, modal: true });
    const b = (label: string, ic: string, fn: () => void, cls = '') => h(`button.btn.lg.wide${cls}`, { onclick: fn }, icon(ic, 18), label);
    this.win.body.classList.add('colm');
    this.win.body.append(h('div.menu-list', null,
      b('Resume', 'play', () => this.win.close(true), '.pri'),
      b('Save game', 'save', () => ui.saves.show('save')),
      b('Load game', 'upload', () => ui.saves.show('load')),
      b('New game', 'sunrise', () => ui.newGame.show()),
      b('Settings', 'gear', () => ui.openPanel('settings')),
      b('Store', 'diamond', () => {
        this.win.close(true);
        ui.openPanel('store');
      }),
      h('div.divider'),
      b('Save and quit to title', 'menu', () => {
        const r = ui.api.save();
        if (!r.ok) ui.toast({ title: r.error, kind: 'bad' });
        this.win.close();
        ui.closePanel('menu');
        ui.title.show();
      })),
    this.foot);
    this.win.onClose = () => {
      ui.closePanel('menu');
      ui.menuClosed();
    };
  }

  show(): void {
    this.win.open();
    this.update(true);
  }

  update(_force = false): void {
    const w = this.ui.api.world;
    const d = this.ui.api.db.difficulty[w.state.difficulty]?.name ?? w.state.difficulty;
    setText(this.foot, `${d} · Day ${w.state.env.day} · ${fmtDur(w.state.tick / w.db.hz)} played`);
  }
}

// ------------------------------------------------------------------------------------------------ new game
export class NewGameWindow extends Panel {
  private seed = h<HTMLInputElement>('input.field.n', { type: 'text', inputmode: 'numeric', style: 'width:160px', spellcheck: 'false' });
  private diffs = h('div.diffs');
  private diff = 'medium';

  constructor(ui: Ui) {
    super(ui, { id: 'newgame', title: 'New game', width: 760, modal: true });
    this.win.body.classList.add('colm');
    const order = ui.api.db.data.difficulty.ORDER;
    for (const id of order) {
      const d = ui.api.db.difficulty[id];
      if (!d) continue;
      this.diffs.appendChild(h('div.diff', { 'data-d': id, onclick: () => this.pick(id), ondblclick: () => this.start() },
        h('div.row', null, h('span', { style: `width:10px;height:10px;background:#${d.color};flex:none` }), h('span.t-h2', null, d.name)),
        h('div.t-small', null, d.tagline),
        h('ul', null, ...d.points.map((p) => h('li', null, p)))));
    }
    this.seed.addEventListener('input', () => {
      this.seed.value = this.seed.value.replace(/[^0-9]/g, '').slice(0, 9);
    });
    this.win.body.append(
      h('div.sect', null, 'Difficulty'), this.diffs,
      h('div.t-small.t-muted', null, 'Difficulty changes gathering yields, research costs and how much the guide helps. It is kept with the save.'),
      h('div.sect', null, 'World seed'),
      h('div.row', null, this.seed,
        h('button.btn.ib', { 'data-tip': 't', 'data-tt': 'Random seed', onclick: () => this.roll() }, icon('dice', 16)),
        h('span.t-small.t-muted.grow', null, 'The same seed makes the same coast.')),
      h('div.divider'),
      h('div.row', null, h('span.t-small.t-muted.grow', null, 'Starting over replaces the autosave once you play.'),
        h('button.btn', { onclick: () => this.win.close(true) }, 'Cancel'),
        h('button.btn.pri.lg', { onclick: () => this.start() }, icon('sunrise', 18), 'Start')));
    this.win.onClose = () => undefined;
  }

  private roll(): void {
    this.seed.value = String(Math.floor(Math.random() * 1e9));
  }

  private pick(id: string): void {
    this.diff = id;
    for (const c of this.diffs.children) c.classList.toggle('sel', (c as HTMLElement).dataset.d === id);
  }

  show(): void {
    this.roll();
    this.pick(this.ui.api.db.data.difficulty.DEFAULT ?? 'medium');
    this.win.open();
  }

  private start(): void {
    const seed = Number(this.seed.value);
    this.ui.api.newGame(Number.isFinite(seed) && this.seed.value !== '' ? seed : undefined, this.diff);
    resume(this.ui);
    const d = this.ui.api.db.difficulty[this.diff];
    this.ui.toast({ title: 'A new beginning', body: `${d?.name ?? this.diff} · seed ${this.seed.value}`, kind: 'story', svg: 'sunrise' });
  }

  update(_force = false): void {
    // static content
  }
}

// ------------------------------------------------------------------------------------------------ saves
export class SavesWindow extends Panel {
  private mode: 'save' | 'load' = 'load';
  private list = h('div.dlist');
  private armed: { slot: number; until: number } | undefined;
  private memo = new Memo();

  constructor(ui: Ui) {
    super(ui, { id: 'saves', title: 'Saves', width: 680, modal: true });
    this.win.body.classList.add('colm');
    this.win.body.append(this.list, h('div.divider'),
      h('div.row', null,
        h('button.btn', { onclick: () => this.export(), 'data-tip': 't', 'data-tt': 'Export to a file', 'data-tb': 'Downloads the current game as a .json save.' }, icon('download', 16), 'Export'),
        h('button.btn', { onclick: () => void this.import(), 'data-tip': 't', 'data-tt': 'Import a file', 'data-tb': 'Loads a .json save exported from this game.' }, icon('upload', 16), 'Import'),
        h('div.grow'),
        h('button.btn', { onclick: () => this.win.close(true) }, 'Close')));
    this.win.onClose = () => undefined;
  }

  show(mode: 'save' | 'load'): void {
    this.mode = mode;
    this.win.setTitle(mode === 'save' ? 'Save game' : 'Load game');
    this.memo.reset();
    this.win.open();
    this.update(true);
  }

  private export(): void {
    const w = this.ui.api.world;
    const json = this.ui.api.exportSave();
    const stamp = when(Date.now()).replace(/[: ]/g, '-');
    download(`rebuilding-civilisation-day${w.state.env.day}-${stamp}.json`, json);
    this.ui.toast({ title: 'Save exported', body: `${Math.round(json.length / 1024)} KB`, kind: 'good', svg: 'download' });
  }

  private async import(): Promise<void> {
    const f = await pickFile();
    if (!f) return;
    const r = this.ui.api.load(f.text);
    if (!r.ok) {
      this.ui.toast({ title: 'That file is not a save this game can read', body: r.error, kind: 'bad' });
      return;
    }
    resume(this.ui);
    this.ui.toast({ title: 'Save loaded', body: f.name, kind: 'good', svg: 'upload' });
  }

  private load(json: string | undefined, label: string): void {
    if (!json) {
      this.ui.toast({ title: 'That slot is empty', kind: 'bad' });
      return;
    }
    const r = this.ui.api.load(json);
    if (!r.ok) {
      this.ui.toast({ title: 'Could not load the save', body: r.error, kind: 'bad' });
      return;
    }
    resume(this.ui);
    this.ui.toast({ title: 'Save loaded', body: label, kind: 'good', svg: 'upload' });
  }

  private save(n: number): void {
    const json = this.ui.api.exportSave();
    const meta: SlotMeta = { slot: n, at: Date.now(), bytes: json.length, ...describe(this.ui) };
    const r = writeSlot(meta, json);
    if (!r.ok) {
      this.ui.toast({ title: r.error, kind: 'bad' });
      return;
    }
    this.ui.toast({ title: `Saved to slot ${n}`, body: meta.name, kind: 'good', svg: 'save' });
    this.update(true);
  }

  private row(n: number | 'auto', meta: SlotMeta | undefined): HTMLElement {
    const ui = this.ui;
    const isAuto = n === 'auto';
    const has = isAuto ? autosaveJson() !== undefined : !!meta;
    const diff = meta ? ui.api.db.difficulty[meta.difficulty]?.name ?? meta.difficulty : '';
    const info = h('div.col.grow', { style: 'gap:2px;min-width:0' },
      h('span.t-strong.ell', null, isAuto ? 'Autosave' : meta ? meta.name : `Slot ${n}`),
      h('span.t-small.t-muted.ell', null, isAuto ? (has ? `Every ${Math.round(ui.api.autosave / 60) || 0} min while you play` : 'No autosave yet')
        : meta ? `${diff} · ${fmtDur(meta.played)} played · ${when(meta.at)}` : 'Empty'));
    const acts = h('div.row', { style: 'gap:4px' });
    if (this.mode === 'save' && !isAuto) {
      acts.appendChild(h('button.btn', { onclick: () => this.save(n) }, icon('save', 16), meta ? 'Overwrite' : 'Save here'));
    }
    if (this.mode === 'load' && has) {
      acts.appendChild(h('button.btn', { onclick: () => this.load(isAuto ? autosaveJson() : readSlot(n), isAuto ? 'Autosave' : meta!.name) }, icon('upload', 16), 'Load'));
    }
    if (!isAuto && meta) {
      const armed = this.armed?.slot === n && this.armed.until > performance.now();
      acts.appendChild(h('button.btn.dan', {
        onclick: () => {
          if (armed) {
            deleteSlot(n);
            this.armed = undefined;
            ui.toast({ title: `Slot ${n} deleted`, kind: 'info' });
          } else this.armed = { slot: n, until: performance.now() + 3000 };
          this.update(true);
        },
        'data-tip': 't', 'data-tt': armed ? 'Click again to delete' : 'Delete this save',
      }, armed ? 'Delete?' : icon('trash', 16)));
    }
    return h('div.slotrow', null, h('span', { style: 'width:28px;text-align:center', class: 'num t-muted' }, isAuto ? icon('rotate', 16) : String(n)), info, acts);
  }

  update(force: boolean): void {
    const metas = listSlots();
    const key = JSON.stringify([this.mode, metas, this.armed, autosaveJson()?.length]);
    if (!this.memo.changed(key) && !force) return;
    clear(this.list);
    this.list.appendChild(this.row('auto', undefined));
    for (let n = 1; n <= SLOT_COUNT; n++) this.list.appendChild(this.row(n, metas[n - 1]));
  }
}

// ------------------------------------------------------------------------------------------------ settings
const SCALES: [number, string][] = [[0, 'Auto'], [0.75, '75%'], [0.9, '90%'], [1, '100%'], [1.1, '110%'], [1.25, '125%'], [1.5, '150%']];
const AUTOSAVES: [number, string][] = [[0, 'Off'], [60, '1 min'], [120, '2 min'], [300, '5 min'], [600, '10 min']];

const KEYS: [string, string[]][] = [
  ['Walk', ['W', 'A', 'S', 'D']], ['Pan the view', ['Drag']], ['Zoom', ['Wheel']], ['Gather / select', ['Click']],
  ['Remove a building', ['Right-click']], ['Rotate', ['R']], ['Copy a building', ['Q']], ['Follow the explorer', ['F']],
  ['Inventory and crafting', ['E']], ['Knowledge', ['T']], ['Map', ['M']], ['Build menu', ['B']], ['People', ['P']],
  ['Guide', ['G']], ['Handbook', ['H']], ['Quickbar', ['1', '–', '0']],
  ['Attack a creature / revive a statue / board a machine', ['Click']], ['Throw a bomb at the cursor', ['X']],
  ['In a machine: fire / second weapon', ['Click', 'Shift']], ['In a machine: ability / leave', ['V', 'X']],
  ['Quickbar, second row', ['Shift', '1', '–', '0']], ['Pause', ['Space']], ['Slower / faster', ['[', ']']], ['Photo mode', ['F2']],
  ['Next line / skip a scene', ['Space', 'Esc']], ['Close / menu', ['Esc']],
];

export class SettingsWindow extends Panel {
  private scaleSeg = h('div.seg');
  private autoSeg = h('div.seg');

  constructor(ui: Ui) {
    super(ui, { id: 'settings', title: 'Settings', width: 760, modal: true });
    this.win.body.classList.add('colm');
    this.win.body.style.overflow = 'auto';
    for (const [v, l] of SCALES) this.scaleSeg.appendChild(h('button.btn.tog', { 'data-v': String(v), onclick: () => this.setScale(v) }, l));
    for (const [v, l] of AUTOSAVES) this.autoSeg.appendChild(h('button.btn.tog', { 'data-v': String(v), onclick: () => this.setAuto(v) }, l));
    const kb = h('div.kb');
    for (const [a, k] of KEYS) kb.append(h('span.t-body', null, a), kc(...k));
    this.win.body.append(
      h('div.sect', null, 'Interface'),
      h('div.setrow', null, h('span.lbl.t-body', null, 'Interface scale'), this.scaleSeg),
      h('div.setrow', null, h('span.lbl'), h('span.t-small.t-muted', null, 'Auto picks 100% up to 1200 px tall, 125% at 1440p and 150% at 4K.')),
      h('div.setrow', null, h('span.lbl.t-body', null, 'Motion'), swRow('Reduce motion', ui.prefs.reduceMotion, (on) => ui.setPrefs({ reduceMotion: on }), 'No sliding or pulsing; bars still fill.')),
      h('div.sect', null, 'Game'),
      h('div.setrow', null, h('span.lbl.t-body', null, 'Autosave'), this.autoSeg),
      h('div.setrow', null, h('span.lbl.t-body', null, 'Fights'), swRow('Damage numbers', ui.prefs.damageNumbers === true, (on) => ui.setPrefs({ damageNumbers: on }), 'Numbers over every hit.')),
      h('div.sect', null, 'Keys'),
      kb,
      h('div.divider'),
      h('div.row', null, h('div.grow'), h('button.btn.pri', { onclick: () => this.win.close(true) }, 'Done')));
    this.win.onClose = () => ui.closePanel('settings');
  }

  private setScale(v: number): void {
    this.ui.setPrefs({ scale: v });
    this.update(true);
  }

  private setAuto(v: number): void {
    this.ui.setPrefs({ autosave: v });
    this.update(true);
  }

  show(): void {
    this.win.open();
    this.update(true);
  }

  update(_force = false): void {
    for (const b of this.scaleSeg.children) b.classList.toggle('on', Number((b as HTMLElement).dataset.v) === this.ui.prefs.scale);
    const a = this.ui.api.autosave;
    for (const b of this.autoSeg.children) b.classList.toggle('on', Number((b as HTMLElement).dataset.v) === a);
  }
}

// ------------------------------------------------------------------------------------------------ title screen
export class TitleScreen {
  readonly el: HTMLElement;
  visible = false;
  private list = h('div.menu-list');
  private memo = new Memo();

  constructor(private readonly ui: Ui, host: HTMLElement) {
    const wordmark = h('div.wordmark', null,
      h('div.wm-top', null, icon('sunrise', 22), h('span', null, 'Rebuilding')),
      h('div.wm-main', null, 'Civilisation'),
      h('div.wm-rule', null, h('i', { style: 'width:56px' }), h('span', { style: 'color:var(--amber-500);display:flex' }, icon('diamond', 10)), h('i', { style: 'flex:1;background:var(--slate-600);height:1px' })),
      h('div.wm-sub', null, 'Factory Edition · gather, build, research, and start the world again'));
    this.el = h('div.title-screen', { style: 'display:none;z-index:5' },
      h('div.title-col', null, wordmark, this.list),
      h('div.title-foot', null, 'Esc closes a window · settings and keys are in the menu'));
    host.appendChild(this.el);
  }

  show(): void {
    this.visible = true;
    this.el.style.display = '';
    this.ui.api.paused = true;
    this.ui.api.setTool(undefined);
    for (const w of this.ui.wins.open()) w.close(true);
    this.memo.reset();
    this.update();
    this.ui.onWindowsChanged();
  }

  hide(): void {
    if (!this.visible) return;
    this.visible = false;
    this.el.style.display = 'none';
    this.ui.onWindowsChanged();
  }

  /** Enter on the title screen */
  primary(): void {
    if (this.ui.opts.fromSave || this.played()) this.continue();
    else this.ui.newGame.show();
  }

  private played(): boolean {
    return this.ui.api.world.state.tick > 0;
  }

  private continue(): void {
    this.hide();
    this.ui.api.paused = false;
    this.ui.dirty();
  }

  update(_force = false): void {
    const ui = this.ui;
    const can = ui.opts.fromSave || this.played();
    const key = JSON.stringify([can, ui.api.world.state.tick > 0, listSlots().filter(Boolean).length, autosaveJson() !== undefined]);
    if (!this.memo.changed(key)) return;
    clear(this.list);
    const b = (label: string, ic: string, fn: () => void, cls = '', sub?: string) =>
      h(`button.btn.lg.wide${cls}`, { onclick: fn, style: sub ? 'height:56px' : '' }, icon(ic, 18),
        sub ? h('span.col', { style: 'gap:0;align-items:flex-start' }, h('span', null, label), h('span', { style: 'font:400 12px/16px var(--font-ui);opacity:0.8' }, sub)) : label);
    if (can) {
      const d = describe(ui);
      const diff = ui.api.db.difficulty[d.difficulty]?.name ?? d.difficulty;
      this.list.appendChild(b('Continue', 'play', () => this.continue(), '.pri', `${d.name} · ${diff}`));
      this.list.appendChild(b('New game', 'sunrise', () => ui.newGame.show()));
    } else {
      this.list.appendChild(b('New game', 'sunrise', () => ui.newGame.show(), '.pri'));
    }
    const anySave = listSlots().some(Boolean) || autosaveJson() !== undefined;
    const load = b('Load game', 'upload', () => ui.saves.show('load'));
    if (!anySave) load.title = 'No saves yet; you can still import a file';
    this.list.appendChild(load);
    this.list.appendChild(b('Settings', 'gear', () => ui.openPanel('settings')));
  }
}
