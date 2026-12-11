// The Guide in the UI (the source's Client/UI/Guide.luau): the next-step card under the objectives, its world marker
// and ground arrows, Do it / Show me, the Guide window (the whole plan, the science walkthroughs, settings) and
// first-time tips. The steps themselves come from the headless resolver in src/sim/guide.ts.
import {
  currentLine, factorySummary, findLabel, findTarget, guideOn, lineState, nextStep, whereText,
  type GuideAct, type GuideMode, type GuideStep, type GuideTarget,
} from '../sim/index';
import type { GuideLine } from '../data/types';
import { clear, h, Memo, setText, show, toggle } from './dom';
import { icon } from './svg';
import { Panel } from './win';
import { howTos } from './handbook_text';
import type { Ui } from './index';

const PANEL_OF: Record<string, 'inventory' | 'tech' | 'build' | 'roster' | 'storehouse'> = {
  crafting: 'inventory', techtree: 'tech', buildmenu: 'build', roster: 'roster', storehouse: 'storehouse', inventory: 'inventory',
};
const PANEL_LABEL: Record<string, string> = {
  crafting: 'Crafting (C)', techtree: 'Tech Tree (T)', buildmenu: 'Build (B)', roster: 'People (P)', storehouse: 'Storehouse', inventory: 'Backpack (E)',
};

function plate(cls: string): { el: HTMLElement; in: HTMLElement } {
  const inner = h('div.pi');
  const el = h(`div.plate.${cls}`, null, h('div.pf', null, inner));
  return { el, in: inner };
}

export class GuideCtl {
  readonly card = plate('gcard');
  step: GuideStep | undefined;
  target: GuideTarget | undefined;
  private memo = new Memo();
  private lastKey = '';
  readonly win: GuideWindow;
  readonly tips: Tips;

  constructor(private readonly ui: Ui) {
    this.card.el.style.display = 'none';
    this.win = new GuideWindow(ui, this);
    this.tips = new Tips(ui);
  }

  mode(): GuideMode {
    return this.ui.prefs.guideMode;
  }

  on(): boolean {
    return guideOn(this.ui.api.world, this.mode());
  }

  /** Re-resolves the step (a few times a second), the marker and the card. */
  update(force: boolean): void {
    const ui = this.ui;
    const api = ui.api;
    const w = api.world;
    const on = this.on() && !ui.title.visible;
    const p = api.player();
    this.step = on ? nextStep(w, [p.x, p.z]) : undefined;
    this.target = this.step ? findTarget(w, this.step.find, [p.x, p.z]) : undefined;
    // the world marker
    if (this.step && this.target && ui.prefs.guideMarker && !ui.story.active()) {
      const t = this.target;
      api.setGuideMarker({ x: t.x, z: t.z, w: t.w, d: t.d, label: this.step.label ?? findLabel(w, this.step.find), trail: true, ...(t.node !== undefined ? { node: t.node } : {}) });
    } else {
      api.setGuideMarker(undefined);
    }
    const s = this.step;
    const key = s ? `${s.chapterId}#${s.index}|${s.title}|${s.plan?.findIndex((x) => !x.done)}` : '';
    if (s && key !== this.lastKey) {
      if (this.lastKey !== '') {
        this.card.el.classList.remove('flash');
        void this.card.el.offsetWidth;
        this.card.el.classList.add('flash');
      }
      api.cue({ cue: 'guide_step', chapter: s.chapterId, index: s.index });
    }
    this.lastKey = key;
    this.render(force);
    if (this.win.win.isOpen) this.win.update(force);
  }

  /** The card under the objectives (placed by the HUD below the objectives plate). */
  private render(force: boolean): void {
    const ui = this.ui;
    const s = this.step;
    const el = this.card.el;
    const compact = ui.prefs.guideCompact || ui.hud.objectives.collapsedAuto;
    const p = ui.api.player();
    const where = s && this.target ? whereText(this.target, s.label ?? findLabel(ui.api.world, s.find), [p.x, p.z]) : '';
    const diff = ui.api.db.difficulty[ui.api.world.state.difficulty]?.name ?? '';
    const line = currentLine(ui.api.world);
    const paused = ui.api.paused && !ui.menu.win.isOpen && !ui.story.active();
    const holding = s?.act?.kind === 'place' && ui.api.tool().building === s.act.building;
    const key = JSON.stringify([s?.title, s?.how, s?.act, s?.panel, s?.plan?.map((x) => [x.text, x.done]), where, compact, diff, line?.id, ui.hud.root.style.display, paused, holding]);
    this.place();
    if (!this.memo.changed(key) && !force) return;
    show(el, !!s);
    if (!s) return;
    toggle(el, 'compact', compact);
    const box = this.card.in;
    clear(box);
    box.appendChild(h('div.spn'));
    const sci = line ? h('button.chipbtn.gsci', {
      onclick: () => this.win.show('science'), 'data-tip': 't', 'data-tt': `Science: ${line.name}`, 'data-tb': line.flow,
    }, icon('flask', 12), 'Science') : null;
    box.appendChild(h('div.gh', null, h('span.t-cap', null, `Guide · ${diff}`), h('div.grow'), sci,
      h('button.btn.ib.s24.flat', { onclick: () => this.win.show('next'), 'data-tip': 't', 'data-tt': 'Guide', 'data-hint': 'G: the whole plan' }, icon('list', 14)),
      h('button.btn.ib.s24.flat', {
        onclick: () => {
          ui.setPrefs({ guideCompact: !ui.prefs.guideCompact });
          this.render(true);
        },
        'data-tip': 't', 'data-tt': compact ? 'Show the whole card' : 'Show only the next step',
      }, icon(compact ? 'chevD' : 'chevU', 14))));
    if (paused) {
      box.appendChild(h('div.gpause', null, icon('pause', 14), h('span.grow', null, 'The game is paused: nothing grows, crafts or researches.'),
        h('button.btn.sec', { 'data-guide': 'resume', onclick: () => { ui.api.paused = false; ui.dirty(); this.render(true); } }, 'Resume (Space)')));
    }
    // what to do now: the plan's current step, else the objective
    const cur = s.plan?.find((x) => !x.done);
    box.appendChild(h('div.gt', { 'data-guide': 'title' }, cur ? cur.text : s.title.replace(/\s+\(\d+\/\d+\)$/, '')));
    if (where) box.appendChild(h('div.gw', null, icon('pin', 14), h('span.ell', null, where)));
    box.appendChild(h('div.gx', { 'data-guide': 'how' }, holding
      ? 'Click the ground where the ghost turns green (R rotates; near the Storehouse is handy). Right-click or Esc puts it away.' : s.how));
    if (s.plan && s.plan.length > 1) {
      const pl = h('div.gp');
      const i = s.plan.findIndex((x) => !x.done);
      const from = Math.max(0, Math.min(i < 0 ? 0 : i - 1, s.plan.length - 5));
      const rows = s.plan.slice(from, from + 5);
      rows.forEach((x, k) => {
        const n = from + k;
        const st = x.done ? 'done' : n === i ? 'cur' : '';
        pl.appendChild(h(`div.pr${st ? `.${st}` : ''}`, null, icon(x.done ? 'squareCheck' : n === i ? 'arrowR' : 'square', 14), h('span.ell', null, x.text)));
      });
      const more = s.plan.length - (from + rows.length);
      if (more > 0) pl.appendChild(h('div.more', null, `then ${more} more step${more > 1 ? 's' : ''}`));
      box.appendChild(pl);
    }
    const bt = h('div.gb');
    if (s.act && !holding) bt.appendChild(h('button.btn.pri', { 'data-guide': 'do', onclick: () => this.doIt(s.act!) }, s.act.label));
    if (this.target) bt.appendChild(h('button.btn.sec', { 'data-guide': 'show', onclick: () => this.showMe() }, icon('pin', 14), 'Show me'));
    const pid = s.panel ? PANEL_OF[s.panel] : undefined;
    if (pid && !s.act) bt.appendChild(h('button.btn', { 'data-guide': 'open', onclick: () => ui.openPanel(pid) }, `Open ${PANEL_LABEL[s.panel!] ?? pid}`));
    if (bt.childElementCount) box.appendChild(bt);
  }

  /** Below the objectives plate, left column. */
  place(): void {
    const ob = this.ui.hud.objectives.p.el;
    const y = ob.style.display === 'none' ? 16 + this.ui.hud.research.height + 12 : ob.offsetTop + ob.offsetHeight + 10;
    const el = this.card.el;
    const top = `${Math.round(y)}px`;
    if (el.style.top !== top) el.style.top = top;
    if (el.style.left !== '16px') {
      el.style.left = '16px';
      el.style.width = '320px';
    }
    // keep the marker's off-screen arrow clear of the left column (objectives + this card) and the minimap
    const H = this.ui.root.clientHeight || window.innerHeight;
    const left = el.style.display !== 'none' && y + el.offsetHeight > H * 0.4 ? 16 + 320 + 24 : 72;
    const mini = this.ui.hud.minimap.p.el;
    const right = mini.style.display !== 'none' && mini.offsetHeight > 0 ? 16 + mini.offsetWidth + 24 : 72;
    this.ui.api.setGuideInset({ top: 104, right, bottom: 148, left });
  }

  /** Pans the camera to the marked target and back. */
  showMe(): void {
    const t = this.target;
    if (!t) return;
    this.ui.api.camera.pan(t.x + t.w / 2, t.z + t.d / 2, { seconds: 0.8, hold: 1.4, back: true });
    this.ui.api.cue({ cue: 'guide_show_me' });
  }

  doIt(a: GuideAct): void {
    const ui = this.ui;
    const api = ui.api;
    ui.api.cue({ cue: 'ui_click' });
    switch (a.kind) {
      case 'craft':
        if (ui.dispatch({ type: 'craft', recipe: a.recipe, n: a.n })) ui.toast({ title: `Crafting ${ui.L.recipeName(api.db.recipes.get(a.recipe)!)}${a.n > 1 ? ` x${a.n}` : ''}`, kind: 'info', icon: ui.L.mainOut(api.db.recipes.get(a.recipe)!) });
        break;
      case 'research':
        ui.dispatch({ type: 'startResearch', tech: a.tech });
        break;
      case 'place':
        api.setTool(a.building);
        ui.toast({ title: 'Click the ground to place it', body: 'The ghost turns green where it fits. R rotates, Esc puts it away.', kind: 'info', icon: a.building });
        break;
      case 'open':
        api.select(a.uid);
        break;
      case 'take':
        ui.dispatch({ type: 'take', uid: a.uid });
        break;
      case 'machine': {
        const b = api.world.state.buildings.find((x) => x.uid === a.uid);
        if (b && b.recipe !== a.recipe && !ui.dispatch({ type: 'setRecipe', uid: a.uid, recipe: a.recipe })) break;
        api.dispatch({ type: 'insert', uid: a.uid }); // nothing to insert is fine: a belt may feed it
        api.select(a.uid);
        break;
      }
      case 'assign':
        if (ui.dispatch({ type: 'assign', who: a.who, uid: a.uid })) {
          const name = a.who === 'villager' ? 'A villager' : api.db.characters.get(a.who)?.name ?? a.who;
          ui.toast({ title: `${name} goes to work`, kind: 'good', svg: 'person' });
        }
        break;
      case 'experiment': {
        const r = api.dispatch({ type: 'experiment', a: a.a, b: a.b });
        if (!r.ok) ui.toast({ title: r.error, kind: 'bad' });
        else {
          const v = r.value as { name: string; desc: string; known?: boolean };
          ui.toast({ title: v.known ? `Already known: ${v.name}` : `Discovery: ${v.name}`, body: v.desc, kind: v.known ? 'info' : 'discovery', svg: 'flask' });
        }
        ui.dirty();
        break;
      }
      case 'storeTake':
        ui.dispatch({ type: 'storeTake', item: a.item, n: a.n });
        break;
      case 'storePut':
        ui.dispatch({ type: 'storePut', item: a.item, n: a.n });
        break;
      case 'route':
        if (!ui.dispatch({ type: 'routeCreate', from: a.from, to: a.to, item: a.item })) ui.openPanel('cargo');
        break;
      case 'insert':
        if (ui.dispatch({ type: 'insert', uid: a.uid, item: a.item })) api.select(a.uid);
        break;
      case 'sail':
        // at sea: set the course; ashore: launch the Lodestar for it (else Travel shows why not)
        if (api.world.state.sea) ui.dispatch({ type: 'helm', dest: a.dest });
        else if (!ui.dispatch({ type: 'sail', dest: a.dest })) ui.openPanel('travel');
        break;
      case 'travel':
        if (!ui.dispatch({ type: 'travel', to: a.to })) ui.openPanel('travel');
        break;
      case 'launch':
        if (!ui.dispatch({ type: 'launch', to: a.to })) ui.openPanel('travel');
        break;
      case 'design':
        if (ui.dispatch({ type: 'setDesign', uid: a.uid, design: a.design })) api.select(a.uid);
        break;
      case 'rocket':
        if (!ui.dispatch({ type: 'buildRocket', uid: a.uid })) ui.openPanel('travel');
        break;
      case 'warp':
        ui.dispatch({ type: 'warpInstall', uid: a.uid });
        break;
      default:
        break;
    }
    this.update(true);
  }
}

// ------------------------------------------------------------------------------------------------ the Guide window
type GTab = 'next' | 'science' | 'settings';

export class GuideWindow extends Panel {
  private tab: GTab = 'next';
  private tabs = h('div.seg');
  private body = h('div.gbody');
  private memo = new Memo();
  private lineSel: string | undefined;

  constructor(ui: Ui, private readonly g: GuideCtl) {
    super(ui, { id: 'guide', title: 'Guide', width: 720, height: 640, cls: 'guidewin' });
    for (const [id, label] of [['next', 'Next step'], ['science', 'Science'], ['settings', 'Settings']] as [GTab, string][]) {
      this.tabs.appendChild(h('button.btn.tog', { 'data-v': id, onclick: () => this.setTab(id) }, label));
    }
    this.win.body.append(h('div.row', null, this.tabs, h('div.grow'), h('span.t-small.t-muted', null, 'G: open or close')), this.body);
    this.win.onClose = () => ui.closePanel('guide');
  }

  show(tab?: GTab): void {
    if (tab) this.tab = tab;
    this.win.open();
    this.update(true);
  }

  private setTab(t: GTab): void {
    this.tab = t;
    this.update(true);
  }

  update(force: boolean): void {
    const ui = this.ui;
    for (const b of this.tabs.children) b.classList.toggle('on', (b as HTMLElement).dataset.v === this.tab);
    const s = this.g.step;
    const w = ui.api.world;
    const key = JSON.stringify([this.tab, s?.title, s?.how, s?.plan?.map((x) => [x.text, x.done]), this.lineSel, Object.keys(w.state.research.done).length,
      w.state.buildings.length, ui.prefs.guideMode, ui.prefs.guideMarker, ui.prefs.tips, w.state.difficulty, this.tab === 'science' ? w.state.tick >> 4 : 0]);
    if (!this.memo.changed(key) && !force) return;
    const sc = this.body.scrollTop;
    clear(this.body);
    if (this.tab === 'next') this.next();
    else if (this.tab === 'science') this.science();
    else this.settings();
    this.body.scrollTop = sc;
  }

  private next(): void {
    const ui = this.ui;
    const s = this.g.step;
    const b = this.body;
    if (!this.g.on()) {
      b.append(h('div.t-body.t-muted', null, 'The Guide is off. Turn it on under Settings (Hard starts with it off, as in the original game).'));
      return;
    }
    if (!s) {
      b.append(h('div.t-body.t-muted', null, 'Nothing to do right now: the story has no open objective.'));
      return;
    }
    const ch = ui.api.db.chapters.get(s.chapterId);
    b.append(h('div.col', { style: 'gap:2px' }, h('span.t-cap', null, `Chapter ${s.chapter}`), h('span.t-h1', null, s.title),
      ch?.summary ? h('span.t-small.t-muted', null, ch.summary) : null));
    if (s.plan?.length) {
      const i = s.plan.findIndex((x) => !x.done);
      s.plan.forEach((x, n) => {
        const st = x.done ? '.done' : n === i ? '.cur' : '';
        const btns = h('div.row', { style: 'gap:4px' });
        if (n === i && x.act) btns.appendChild(h('button.btn.pri', { style: 'height:28px;padding:0 10px', onclick: () => this.g.doIt(x.act!) }, x.act.label));
        if (!x.done && x.find) {
          const p = ui.api.player();
          const t = findTarget(ui.api.world, x.find, [p.x, p.z]);
          if (t) btns.appendChild(h('button.btn.sec', { style: 'height:28px;padding:0 10px', onclick: () => ui.api.camera.pan(t.x + t.w / 2, t.z + t.d / 2, { seconds: 0.8, hold: 1.4, back: true }) }, 'Show me'));
        }
        b.append(h(`div.gstep${st}`, null, icon(x.done ? 'squareCheck' : n === i ? 'arrowR' : 'square', 16), h('span.t-strong', null, x.text), btns,
          x.how && !x.done ? h('div.how', null, x.how) : null));
      });
    } else {
      b.append(h('div.gstep.cur', null, icon('arrowR', 16), h('span.t-strong', null, s.title),
        s.act ? h('button.btn.pri', { style: 'height:28px;padding:0 10px', onclick: () => this.g.doIt(s.act!) }, s.act.label) : h('span'),
        h('div.how', null, s.how)));
    }
  }

  private science(): void {
    const ui = this.ui;
    const w = ui.api.world;
    const sum = factorySummary(w);
    const lines = [...w.db.data.guide.SCIENCE, ...w.db.data.guide.LINES.filter((l) => !w.db.data.guide.SCIENCE.some((x) => x.id === l.id))]
      .filter((l) => l.arc <= Math.max(w.state.arc, 1) + 0);
    const cur = currentLine(w, sum);
    const sel = lines.find((l) => l.id === this.lineSel) ?? cur ?? lines[0];
    const pick = h('div.row', { style: 'flex-wrap:wrap;gap:4px' });
    for (const l of lines) {
      const st = lineState(w, l, sum);
      const done = st.current >= l.steps.length;
      pick.appendChild(h(`button.chipbtn${l === sel ? '.on' : ''}`, { onclick: () => { this.lineSel = l.id; this.update(true); } },
        done ? icon('check', 12) : null, l.name));
    }
    this.body.append(h('span.t-small.t-muted', null, 'Every kit your arc has reached, with what makes it and each step to a line that runs by itself.'), pick);
    if (sel) this.body.append(lineCard(ui, sel, w));
  }

  private settings(): void {
    const ui = this.ui;
    const w = ui.api.world;
    const modeSeg = h('div.seg');
    for (const [v, l] of [['auto', 'Auto'], ['on', 'On'], ['off', 'Off']] as [GuideMode, string][]) {
      modeSeg.appendChild(h(`button.btn.tog${ui.prefs.guideMode === v ? '.on' : ''}`, { onclick: () => { ui.setPrefs({ guideMode: v }); this.g.update(true); this.update(true); } }, l));
    }
    const diffSeg = h('div.seg');
    const RANK: Record<string, number> = { easy: 0, medium: 1, normal: 1, hard: 2 };
    for (const id of Object.keys(w.db.difficulty).sort((a, b) => (RANK[a] ?? 9) - (RANK[b] ?? 9))) {
      const d = w.db.difficulty[id]!;
      diffSeg.appendChild(h(`button.btn.tog${w.state.difficulty === id ? '.on' : ''}`, {
        onclick: () => { ui.dispatch({ type: 'setDifficulty', id }); this.g.update(true); this.update(true); },
        'data-tip': 't', 'data-tt': d.name, 'data-tb': d.tagline,
      }, d.name));
    }
    const autoTxt = `Auto follows the difficulty: Easy and Medium turn the Guide on, Hard turns it off. Now: ${this.g.on() ? 'on' : 'off'}.`;
    this.body.append(
      h('div.sect', null, 'Guide'),
      h('div.setrow', null, h('span.lbl.t-body', null, 'Guide'), modeSeg),
      h('div.setrow', null, h('span.lbl'), h('span.t-small.t-muted', null, autoTxt)),
      h('div.setrow', null, h('span.lbl.t-body', null, 'World marker'), swRowLite('Marker and ground arrows', ui.prefs.guideMarker, (on) => ui.setPrefs({ guideMarker: on }))),
      h('div.setrow', null, h('span.lbl.t-body', null, 'Tips'), swRowLite('First-time tips', ui.prefs.tips, (on) => ui.setPrefs({ tips: on })),
        h('button.btn', { onclick: () => { ui.setPrefs({ tipsSeen: {} }); ui.toast({ title: 'Tips will show again', kind: 'info' }); } }, 'Show them again')),
      h('div.sect', null, 'Difficulty'),
      h('div.setrow', null, h('span.lbl.t-body', null, 'Difficulty'), diffSeg),
      h('div.setrow', null, h('span.lbl'), h('span.t-small.t-muted', null, [w.db.difficulty[w.state.difficulty]?.tagline ?? '', ...(w.db.difficulty[w.state.difficulty]?.points ?? [])].join(' · '))),
    );
  }
}

function swRowLite(label: string, on: boolean, change: (on: boolean) => void): HTMLElement {
  const sw = h(`div.sw${on ? '.on' : ''}`, { role: 'switch', 'aria-checked': String(on) });
  return h('div.row', {
    style: 'cursor:pointer;min-height:28px',
    onclick: () => {
      const v = !sw.classList.contains('on');
      sw.classList.toggle('on', v);
      change(v);
    },
  }, sw, h('span.t-body', null, label));
}

/** A science line: flow, then each step done / current / to do, with how. */
export function lineCard(ui: Ui, l: GuideLine, w = ui.api.world): HTMLElement {
  const st = lineState(w, l);
  const card = h('div.gline', null,
    h('div.row', null, h('img', { src: ui.iconUrl(l.pack, 24), style: 'width:24px;height:24px' }), h('span.t-h2.grow', null, l.name), h('span.t-small.t-muted', null, `Arc ${l.arc}`)),
    h('div.flow', null, l.flow));
  l.steps.forEach((s, i) => {
    const done = st.done[i];
    const cur = i === st.current;
    card.appendChild(h(`div.gls${done ? '.done' : cur ? '.cur' : ''}`, null, icon(done ? 'squareCheck' : cur ? 'arrowR' : 'square', 14),
      h('div.grow', null, h('div', null, s.text), cur || !done ? h('div.how', null, s.how) : null)));
  });
  for (const t of l.tips ?? []) card.appendChild(h('div.hb-tip', null, t));
  return card;
}

// ------------------------------------------------------------------------------------------------ first-time tips
/** CSS px: the bottom of the journey HUD's top-centre block (compass 16-60, course line 68-100, key hints to ~122). */
export const JOURNEY_HUD_BOTTOM = 124;

interface TipDef {
  id: string;
  title: string;
  text: string;
  /** a HUD element to ring */
  ring?: () => HTMLElement | undefined;
}

/**
 * First-time contextual tips (this edition's addition; the texts are the Handbook's): each shows once, the first time
 * its moment comes (a panel opens, the first lab, the first recruit...). Off in the Guide window; "Show them again"
 * resets them. Kept in the UI preferences, not the save.
 */
export class Tips {
  private el: HTMLElement | undefined;
  private ring: HTMLElement | undefined;
  private timer = 0;
  private hidden = false;
  private queue: TipDef[] = [];
  private defs = new Map<string, TipDef>();

  constructor(private readonly ui: Ui) {
    const A = new Map(howTos(ui.api.db.data.guide).map((a) => [a.id, a]));
    const from = (id: string, title?: string, extra?: Partial<TipDef>): TipDef => {
      const a = A.get(id)!;
      return { id, title: title ?? a.name, text: `${a.steps.slice(0, 2).join(' ')}${a.tip ? ` ${a.tip}` : ''}`, ...extra };
    };
    const defs: TipDef[] = [
      { id: 'welcome', title: 'Welcome to the Dawnhold', text: 'The Guide card on the left says what to do next: Do it and Show me help, and the gold marker points the way. G opens the Guide, H the Handbook, P your people.',
        ring: () => ui.guide.card.el },
      from('gather', 'Gathering'),
      from('craft', 'Crafting'),
      from('place', 'Placing buildings'),
      from('machine', 'Running a machine'),
      from('store', 'The Storehouse'),
      from('research', 'Research'),
      from('experiment', 'Experiments'),
      from('people', 'Your people'),
      from('belts', 'Belts'),
      from('inserters', 'Inserters'),
      from('power', 'Power'),
      { id: 'map', title: 'The map', text: 'M opens the map: click anywhere on it to look there. The Guide\'s target shows on it too.' },
      { id: 'water', title: 'Water', text: 'Click the edge of a river, lake or the sea: you walk to the shore and fill one Water Jar per click.' },
    ];
    for (const d of defs) this.defs.set(d.id, d);
  }

  /** Shows a tip the first time its moment comes. */
  trigger(id: string): void {
    const ui = this.ui;
    if (!ui.prefs.tips || ui.prefs.tipsSeen[id] || ui.title.visible) return;
    const d = this.defs.get(id);
    if (!d || this.queue.some((q) => q.id === id) || this.el?.dataset.id === id) return;
    this.queue.push(d);
    if (!this.el) this.next();
  }

  /** Wait: a ring tip under an open window, or (narrow screens) the tip and the chapter card would overlap. */
  private blocked(): boolean {
    const ui = this.ui;
    // a tip about a HUD piece (the welcome ring on the Guide card) waits until no window covers it
    if (this.queue[0]?.ring && ui.windowOpen) return true;
    if (!ui.story?.cardOpen) return false;
    const { W } = ui.size();
    return Math.min(352, W - 356) + 336 + 8 > (W - 460) / 2;
  }

  private next(): void {
    const ui = this.ui;
    if (this.blocked()) return;
    const d = this.queue.shift();
    if (!d) return;
    ui.setPrefs({ tipsSeen: { ...ui.prefs.tipsSeen, [d.id]: true } });
    ui.api.cue({ cue: 'tip', id: d.id });
    const inner = h('div.pi', null,
      h('div.row', null, icon('help', 14, 't-muted'), h('span.t-cap.grow', null, 'Tip'), h('button.btn.ib.s24.flat', { onclick: () => this.close(), 'aria-label': 'Close' }, icon('close', 10))),
      h('div.t-h2', null, d.title), h('div.tx', null, d.text),
      h('div.row', null, h('span.hb-link.t-small', { onclick: () => { ui.setPrefs({ tips: false }); this.queue = []; this.close(); } }, 'Turn tips off'), h('div.grow'),
        h('button.btn', { style: 'height:28px', onclick: () => this.close() }, 'Got it')));
    this.el = h('div.plate.ftip.anim', { 'data-id': d.id }, h('div.pf', null, inner));
    this.place();
    ui.layer.appendChild(this.el);
    const target = d.ring?.();
    if (target && target.offsetWidth > 0) {
      this.ring = h('div.hl-ring');
      const r = target.getBoundingClientRect();
      const lr = ui.layer.getBoundingClientRect();
      const k = ui.scale;
      Object.assign(this.ring.style, { left: `${(r.left - lr.left) / k - 3}px`, top: `${(r.top - lr.top) / k - 3}px`, width: `${r.width / k + 6}px`, height: `${r.height / k + 6}px` });
      ui.layer.appendChild(this.ring);
    }
    this.timer = 16;
  }

  /**
   * Where the tip sits: top left, right of the HUD column. Aboard the Lodestar or a rocket the journey HUD (compass,
   * course line, key hints: render/journey.ts, drawn in CSS px down to ~122 px) owns the top centre, so the tip moves
   * below it.
   */
  private place(): void {
    if (!this.el) return;
    const ui = this.ui;
    const { W } = ui.size();
    const S = ui.api.world.state;
    const top = S.sea || S.voyage ? Math.ceil(JOURNEY_HUD_BOTTOM / ui.scale) + 8 : 16;
    const left = `${Math.round(Math.min(352, W - 356))}px`;
    const t = `${top}px`;
    if (this.el.style.left !== left) this.el.style.left = left;
    if (this.el.style.top !== t) this.el.style.top = t;
  }

  close(): void {
    this.el?.remove();
    this.ring?.remove();
    this.el = undefined;
    this.ring = undefined;
    if (this.queue.length) window.setTimeout(() => this.next(), 400);
  }

  frame(dt: number): void {
    if (!this.el) {
      if (this.queue.length && !this.blocked()) this.next();
      return;
    }
    // boarding / landing while a tip shows: keep it clear of the journey HUD
    this.place();
    // the ring marks a HUD piece: not while a window covers it
    if (this.ring && !this.hidden) {
      const v = this.ui.windowOpen ? 'hidden' : '';
      if (this.ring.style.visibility !== v) this.ring.style.visibility = v;
    }
    this.timer -= dt;
    if (this.timer <= 0) this.close();
  }

  /** Hide while a story scene plays. */
  setHidden(on: boolean): void {
    this.hidden = on;
    if (this.el) this.el.style.visibility = on ? 'hidden' : '';
    if (this.ring) this.ring.style.visibility = on ? 'hidden' : '';
  }
}

export { setText };
