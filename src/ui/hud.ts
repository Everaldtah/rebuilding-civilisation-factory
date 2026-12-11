// The HUD (ART_DIRECTION 5): research card and objectives top-left, minimap with region strip, toggles and the alert
// column top-right, the clock and sim speed beside the minimap, the quickbar and craft queue bottom centre, power
// meter and tools bottom-right, the build button bottom-left. Coordinates are layer px at 100% UI scale.
import type { BuildingDef } from '../data/types';
import { regions } from '../data/index';
import { areaInfo } from '../sim/areas';
import { drawSeaChart } from '../render/journey';
import { homeWorld } from '../sim/world';
import type { Status } from '../sim/index';
import { CATEGORY, categoryOf, CHART, SLATE } from './tokens';
import { clamp, clear, fmtCount, fmtDec, fmtDur, fmtPower, h, Memo, nu, setText, show, toggle } from './dom';
import { icon } from './svg';
import { slot } from './slots';
import { HOTBAR_PAGES, HOTBAR_SIZE } from './prefs';
import { BossBar, drawMinimapCombat, Vitals, VITALS_W } from './combat';
import { SuitCard } from './windows/suit';
import { suitUnlocked } from '../sim/suit';
import { fleetTier } from '../sim/fleet';
import type { Ui } from './index';

function plate(cls: string): { el: HTMLElement; in: HTMLElement } {
  const inner = h('div.pi');
  const el = h(`div.plate.${cls}`, null, h('div.pf', null, inner));
  return { el, in: inner };
}

function place(el: HTMLElement, x: number, y: number, w?: number, hh?: number): void {
  el.style.left = `${Math.round(x)}px`;
  el.style.top = `${Math.round(y)}px`;
  if (w !== undefined) el.style.width = `${w}px`;
  if (hh !== undefined) el.style.height = `${hh}px`;
}

// ------------------------------------------------------------------------------------------------ research card
class ResearchCard {
  readonly p = plate('rcard.click');
  private spn = h('span.spn');
  private lab = h('span.lab.t-cap', null, 'Research');
  private slotHost = h('div');
  private nm = h('div.nm.ell');
  private bar = h('div.pbar', { style: 'margin-top:14px' }, h('i'));
  private pct = h('span.pct.num.amber');
  private eta = h('span.eta');
  private q = h('div.q');
  private empty = h('div.emp');
  private memo = new Memo();
  height = 76;

  constructor(private readonly ui: Ui) {
    const info = h('div.info', null, this.nm, this.bar);
    this.p.in.append(this.spn, this.lab, this.pct, h('div.main', null, this.slotHost, info), this.eta, this.q, this.empty);
    this.p.el.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('button')) return;
      const cur = this.ui.api.world.state.research.current;
      this.ui.openPanel('tech', cur);
    });
    this.empty.append(h('div.grow', null, h('div.t-strong', null, 'Choose research'), h('div.t-small.t-muted', null, 'Nothing is being studied.')),
      h('button.btn.sec', { onclick: () => this.ui.openPanel('tech'), 'data-tip': 't', 'data-tt': 'Open Knowledge', 'data-hint': 'T: knowledge' }, 'Knowledge'));
  }

  update(): void {
    const ui = this.ui;
    const R = ui.api.world.state.research;
    const cur = R.current;
    const tv = cur ? ui.techView() : undefined;
    const units = cur ? tv!.units[cur] ?? 1 : 1;
    const done = cur ? tv!.progress[cur] ?? 0 : 0;
    const key = `${cur}|${Math.floor(done * 10)}|${R.queue.join(',')}|${tv?.rate}|${tv?.labs}|${ui.scale}`;
    if (!this.memo.changed(key)) return;
    const has = cur !== undefined;
    for (const e of [this.slotHost, this.nm, this.bar, this.pct, this.eta, this.lab]) show(e, has || e === this.lab);
    show(this.empty, !has);
    this.height = 76 + (R.queue.length > 0 && has ? 36 : 0);
    this.p.el.style.height = `${this.height}px`;
    if (!cur) {
      this.spn.style.background = 'var(--slate-500)';
      clear(this.q);
      this.p.el.removeAttribute('data-tip');
      return;
    }
    const t = ui.api.db.techs.get(cur)!;
    this.spn.style.background = ui.L.discColor.get(t.disc) ?? 'var(--amber-500)';
    this.slotHost.replaceChildren(slot(ui, { id: ui.L.techIcon(t), tip: `tech:${cur}`, raised: true }));
    setText(this.nm, t.name);
    const f = clamp(done / units, 0, 1);
    (this.bar.firstChild as HTMLElement).style.width = `${f * 100}%`;
    setText(this.pct, `${Math.floor(f * 100)}%`);
    let eta: string;
    if (tv!.rate > 0) eta = `${fmtDur((units - done) / tv!.rate)} left`;
    else if (!ui.api.world.state.buildings.some((b) => ui.api.db.buildings.get(b.id)?.kind === 'lab')) eta = 'Place a lab to research';
    else if (t.cost.p.some((p) => ui.storeCount(p) < 1)) eta = `Needs ${ui.L.name(t.cost.p.find((p) => ui.storeCount(p) < 1)!)} in store`;
    else eta = 'Starting';
    setText(this.eta, eta);
    this.eta.style.color = tv!.rate > 0 ? '' : 'var(--warn)';
    clear(this.q);
    if (R.queue.length) {
      for (const id of R.queue.slice(0, 6)) {
        const qt = ui.api.db.techs.get(id);
        if (qt) this.q.appendChild(slot(ui, { id: ui.L.techIcon(qt), size: 'm', tip: `tech:${id}` }));
      }
      if (R.queue.length > 6) this.q.appendChild(h('span.num.t-muted', null, `+${R.queue.length - 6}`));
    }
  }
}

// ------------------------------------------------------------------------------------------------ objectives
class Objectives {
  readonly p = plate('obj');
  private memo = new Memo();
  collapsedAuto = false;
  /** objectives seen done (chapter#index), so a newly finished one flashes once */
  private seenDone = new Set<string>();
  private seenCh = '';

  constructor(private readonly ui: Ui) {}

  update(force: boolean): void {
    const ui = this.ui;
    const sv = ui.api.view.story();
    const collapsed = ui.prefs.objectivesCollapsed || this.collapsedAuto;
    const key = JSON.stringify([sv.active.map((c) => [c.id, c.objectives.map((o) => o.prog)]), collapsed]);
    if (!this.memo.changed(key) && !force) return;
    const box = this.p.in;
    clear(box);
    const main = sv.active.find((c) => c.track === 'main') ?? sv.active[0];
    if (!main) {
      show(this.p.el, false);
      return;
    }
    show(this.p.el, true);
    const L = ui.L;
    const ch = ui.api.db.chapters.get(main.id);
    const arc = ch?.arc ?? sv.arc;
    // a new chapter: what is already done does not flash
    const fresh = this.seenCh !== main.id;
    if (fresh) {
      this.seenCh = main.id;
      this.seenDone.clear();
    }
    const nDone = main.objectives.filter((o) => o.prog >= (o.n ?? 1)).length;
    const hd = h('div.hd', {
      onclick: () => {
        this.collapsedAuto = false;
        ui.setPrefs({ objectivesCollapsed: !collapsed });
        this.update(true);
      },
      'data-tip': 't', 'data-tt': collapsed ? 'Show objectives' : 'Hide objectives', 'data-tb': ch?.summary ?? '',
    },
    h('div.grow', null, h('span.t-cap', null, `Arc ${arc} · ${L.arcName(arc)}`), h('span.t-h2.ell', null, `${main.id} · ${main.title}`)),
    h('span.num.t-small.t-muted', { style: 'margin-top:2px', 'data-tip': 't', 'data-tt': `${nDone} of ${main.objectives.length} objectives done` }, `${nDone}/${main.objectives.length}`),
    icon(collapsed ? 'chevD' : 'chevU', 16, 't-muted'));
    box.appendChild(hd);
    if (collapsed) return;
    const rows = (objs: typeof main.objectives) => {
      objs.forEach((o, i) => {
        const n = o.n ?? 1;
        const done = o.prog >= n;
        const k = `${main.id}#${i}`;
        const just = done && !fresh && c0 === main && !this.seenDone.has(k);
        if (done && c0 === main) this.seenDone.add(k);
        const row = h(`div.orow${done ? '.done' : ''}${just ? '.just' : ''}`, o.hint ? { 'data-tip': 't', 'data-tt': o.text, 'data-tb': o.hint } : null,
          icon(done ? 'squareCheck' : 'square', 14), h('span.tx', null, o.text), n > 1 ? h('span.num.t-muted', null, `${fmtCount(Math.min(o.prog, n))} / ${fmtCount(n)}`) : null);
        box.appendChild(row);
      });
    };
    let c0 = main;
    rows(main.objectives);
    for (const c of sv.active) {
      if (c === main) continue;
      c0 = c;
      box.appendChild(h('div.tr', null, h('span.t-cap', null, c.track), h('div.t-h2.ell', { style: 'font-size:14px' }, c.title)));
      rows(c.objectives.slice(0, 3));
    }
  }
}

// ------------------------------------------------------------------------------------------------ minimap
const MINI = 224;
const MINI_CELL = 3;

class Minimap {
  readonly p = plate('mini');
  readonly region = plate('region');
  readonly toggles = h('div.mtog');
  private cv = h<HTMLCanvasElement>('canvas');
  private rn = h('span.rn.ell.grow');
  private coords = h('span.num.t-muted', { style: 'font-size:11px' });
  private drag = false;
  private t = 1;

  constructor(private readonly ui: Ui) {
    this.p.in.appendChild(this.cv);
    this.p.el.dataset.tip = 't';
    this.p.el.dataset.tt = 'Minimap';
    this.p.el.dataset.hint = 'Click: look there|M: full map';
    this.region.in.append(icon('sunrise', 16, 't-muted'), this.rn, this.coords);
    const tb = (ic: string, tt: string, hint: string, fn: () => void) =>
      h('button.btn.ib.s24', { 'data-tip': 't', 'data-tt': tt, 'data-hint': hint, onclick: fn }, icon(ic, 16));
    this.toggles.append(
      tb('follow', 'Follow the explorer', 'F: follow', () => ui.api.camera.follow(true)),
      tb('zoomIn', 'Zoom in', 'Wheel: zoom', () => this.zoom(1.25)),
      tb('zoomOut', 'Zoom out', 'Wheel: zoom', () => this.zoom(0.8)),
      tb('map', 'Map', 'M: map', () => ui.openPanel('map')),
    );
    const go = (e: PointerEvent) => {
      const r = this.cv.getBoundingClientRect();
      const fx = (e.clientX - r.left) / r.width;
      const fz = (e.clientY - r.top) / r.height;
      const c = ui.api.camera.get();
      const span = MINI / MINI_CELL;
      ui.api.camera.set(c.x + (fx - 0.5) * span, c.z + (fz - 0.5) * span);
      this.t = 1;
    };
    this.cv.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      this.drag = true;
      this.cv.setPointerCapture(e.pointerId);
      go(e);
    });
    this.cv.addEventListener('pointermove', (e) => {
      if (this.drag) go(e);
    });
    this.cv.addEventListener('pointerup', () => (this.drag = false));
  }

  private zoom(k: number): void {
    const c = this.ui.api.camera.get();
    const follow = c.follow;
    this.ui.api.camera.set(c.x, c.z, clamp(c.zoom * k, 8, 128));
    if (follow) this.ui.api.camera.follow(true);
  }

  frame(dt: number): void {
    this.t += dt;
    if (this.t < 0.1) return;
    this.t = 0;
    this.draw();
  }

  draw(): void {
    const ui = this.ui;
    const api = ui.api;
    const dpr = Math.min(2, window.devicePixelRatio || 1) * ui.scale;
    const px = Math.round((MINI - 2) * dpr);
    if (this.cv.width !== px) {
      this.cv.width = px;
      this.cv.height = px;
    }
    const g = this.cv.getContext('2d');
    if (!g) return;
    // aboard: the sea chart round the ship (in flight: the chart of home)
    const S = api.world.state;
    if (S.sea || S.voyage) {
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.fillStyle = CHART.deep;
      g.fillRect(0, 0, px, px);
      const sailed = new Set(Object.keys(S.travel?.sailed ?? {}));
      if (S.sea) drawSeaChart(g, 0, 0, px, px, dpr, { x: S.sea.x, z: S.sea.z, heading: S.sea.heading }, S.sea.course?.slice(S.sea.leg ?? 0), sailed, true, { x: S.sea.x, z: S.sea.z, span: 6000 });
      else drawSeaChart(g, 0, 0, px, px, dpr, undefined, undefined, sailed, false);
      return;
    }
    const ov = api.overview();
    const cam = api.camera.get();
    const k = px / (MINI / MINI_CELL); // device px per cell
    const span = MINI / MINI_CELL;
    const x0 = cam.x - span / 2;
    const z0 = cam.z - span / 2;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = ov.backdrop ?? CHART.water;
    g.fillRect(0, 0, px, px);
    g.imageSmoothingEnabled = false;
    g.drawImage(ov.chart, -x0 * k, -z0 * k, ov.width * k, ov.height * k);
    // buildings in category colours
    const db = api.db;
    for (const b of api.world.state.buildings) {
      if (b.world !== api.world.state.player.world) continue;
      const d = db.buildings.get(b.id);
      if (!d) continue;
      const [w, dd] = b.rot % 2 ? [d.size[1], d.size[0]] : d.size;
      const bx = (b.cx - x0) * k;
      const bz = (b.cz - z0) * k;
      if (bx > px || bz > px || bx + w * k < 0 || bz + dd * k < 0) continue;
      if (d.kind === 'belt' || d.kind === 'underground' || d.kind === 'splitter') {
        g.fillStyle = CHART.belt;
        const t = Math.max(1, Math.round(k * 0.4));
        g.fillRect(Math.round(bx + (w * k - t) / 2), Math.round(bz + (dd * k - t) / 2), t, t);
        continue;
      }
      g.fillStyle = CATEGORY[categoryOf(d.kind)];
      g.fillRect(Math.round(bx), Math.round(bz), Math.max(1, Math.round(w * k)), Math.max(1, Math.round(dd * k)));
      if (w * k >= 4) {
        g.strokeStyle = SLATE[950];
        g.lineWidth = 1;
        g.strokeRect(Math.round(bx) + 0.5, Math.round(bz) + 0.5, Math.round(w * k) - 1, Math.round(dd * k) - 1);
      }
    }
    // view rectangle
    const vw = (window.innerWidth / cam.zoom) * k;
    const vh = (window.innerHeight / cam.zoom) * k;
    g.strokeStyle = 'rgba(244,239,230,0.6)';
    g.lineWidth = Math.max(1, dpr);
    g.strokeRect(Math.round(px / 2 - vw / 2) + 0.5, Math.round(px / 2 - vh / 2) + 0.5, Math.round(vw), Math.round(vh));
    // creatures, revivable statues and raid warnings
    drawMinimapCombat(g, ui, x0, z0, k, dpr, px);
    // the explorer
    const pl = api.player();
    const ax = (pl.x - x0) * k;
    const az = (pl.z - z0) * k;
    g.save();
    g.translate(ax, az);
    g.rotate(pl.facing);
    const s = 5 * dpr;
    g.beginPath();
    g.moveTo(0, -s);
    g.lineTo(s * 0.8, s);
    g.lineTo(0, s * 0.45);
    g.lineTo(-s * 0.8, s);
    g.closePath();
    g.fillStyle = '#F4C57A';
    g.strokeStyle = SLATE[950];
    g.lineWidth = Math.max(1, dpr);
    g.fill();
    g.stroke();
    g.restore();
  }

  update(): void {
    const api = this.ui.api;
    const S = api.world.state;
    const arcDef = api.db.data.story.ARCS.find((a) => a.n === S.arc);
    const reg = regions.list.find((r) => (r as { id: string }).id === arcDef?.region) as { name?: string } | undefined;
    // the area you are in (areas.ts); at home the arc's region name as before
    const area = S.player.world !== homeWorld(api.world) ? areaInfo(api.world, S.player.world)?.name : undefined;
    const name = S.sea ? 'At sea' : S.voyage ? 'In flight' : (area ?? reg?.name ?? arcDef?.name ?? 'The cape').replace(/\s*\(.*\)\s*$/, '');
    setText(this.rn, name);
    const p = api.player();
    setText(this.coords, `${Math.floor(p.x)}, ${Math.floor(p.z)}`);
  }
}

// ------------------------------------------------------------------------------------------------ alerts
type Sev = 'bad' | 'warn' | 'info';
interface AlertState { key: string; sev: Sev; title: string; icon: string; glyph: string; uids: string[]; names: string[]; born: number; until?: number }

export class Alerts {
  readonly el = h('div.alerts');
  private list = new Map<string, AlertState>();
  private dismissed = new Map<string, number>();
  private memo = new Memo();
  private t = 1;

  constructor(private readonly ui: Ui) {}

  /** one-off alerts (research done), 8 s */
  raise(key: string, sev: Sev, title: string, iconId: string, glyph = 'flask'): void {
    const now = performance.now();
    this.list.set(key, { key, sev, title, icon: iconId, glyph, uids: [], names: [title], born: now, until: now + 8000 });
    this.render();
  }

  frame(dt: number): void {
    this.t += dt;
    if (this.t < 1) return;
    this.t = 0;
    this.scan();
  }

  private scan(): void {
    const api = this.ui.api;
    const now = performance.now();
    const found = new Map<string, { sev: Sev; title: string; glyph: string; uids: string[]; ids: string[] }>();
    const researching = api.world.state.research.current !== undefined;
    for (const b of api.world.state.buildings) {
      const d = api.db.buildings.get(b.id);
      if (!d) continue;
      let key: string | undefined;
      let sev: Sev = 'warn';
      let title = '';
      let glyph = 'warn';
      const st: Status = b.status;
      if (st === 'no_power') [key, sev, title, glyph] = ['no_power', 'bad', 'No power', 'boltOff'];
      else if (st === 'no_input' && d.kind === 'generator') [key, title, glyph] = ['no_fuel', 'No fuel', 'flame'];
      else if (st === 'blocked') [key, title, glyph] = ['blocked', 'Output full', 'outFull'];
      else if (st === 'no_worker') [key, title, glyph] = ['no_worker', 'Needs a worker', 'person'];
      else if (st === 'no_input' && d.kind === 'lab' && researching) [key, title, glyph] = ['lab_kits', 'Lab out of kits', 'emptyIn'];
      else if (st === 'no_input' && d.kind === 'machine' && b.recipe) [key, title, glyph] = ['no_input', 'No input', 'emptyIn'];
      if (!key) continue;
      const f = found.get(key) ?? { sev, title, glyph, uids: [], ids: [] };
      f.uids.push(b.uid);
      f.ids.push(b.id);
      found.set(key, f);
    }
    for (const [k, a] of [...this.list]) {
      if (a.until !== undefined) {
        if (now > a.until) this.list.delete(k);
      } else if (!found.has(k)) this.list.delete(k);
    }
    for (const [k, f] of found) {
      const prev = this.list.get(k);
      const names = [...new Set(f.ids)].map((id) => {
        const n = f.ids.filter((x) => x === id).length;
        return `${api.db.buildings.get(id)?.name ?? id}${n > 1 ? ` ×${n}` : ''}`;
      });
      this.list.set(k, { key: k, sev: f.sev, title: f.title, icon: f.ids[0]!, glyph: f.glyph, uids: f.uids, names, born: prev?.born ?? now });
    }
    this.render();
  }

  private render(): void {
    const now = performance.now();
    for (const [k, t] of [...this.dismissed]) if (t < now) this.dismissed.delete(k);
    const order: Record<Sev, number> = { bad: 0, warn: 1, info: 2 };
    const items = [...this.list.values()].filter((a) => !this.dismissed.has(a.key)).sort((a, b) => order[a.sev] - order[b.sev] || a.born - b.born);
    const key = JSON.stringify(items.map((a) => [a.key, a.uids.length, a.names]));
    if (!this.memo.changed(key)) return;
    clear(this.el);
    const col: Record<Sev, string> = { bad: 'var(--bad)', warn: 'var(--warn)', info: 'var(--info)' };
    for (const a of items.slice(0, 8)) {
      const fresh = now - a.born < 1200;
      const n = a.uids.length;
      const chip = h(`div.alert${fresh ? '.new' : ''}`, {
        'data-tip': 't', 'data-tt': a.title, 'data-tb': a.names.join(', '), 'data-tc': col[a.sev],
        'data-hint': n ? 'Click: go to the nearest|Right-click: dismiss for 60 s' : 'Right-click: dismiss',
        onclick: () => this.goto(a),
        oncontextmenu: (e: MouseEvent) => {
          e.preventDefault();
          this.dismissed.set(a.key, performance.now() + 60_000);
          this.memo.reset();
          this.render();
        },
      }, h('span.spn', { style: `background:${col[a.sev]}` }), h('img', { src: this.ui.iconUrl(a.icon, 28), alt: '' }),
      h('span.gl', { style: `color:${col[a.sev]}` }, icon(a.glyph, 14)), n > 1 ? h('span.n', null, String(n)) : null);
      this.el.appendChild(chip);
    }
    if (items.length > 8) this.el.appendChild(h('div.alert', null, h('span.num', null, `+${items.length - 8}`)));
  }

  private goto(a: AlertState): void {
    if (a.key === 'research') {
      this.ui.openPanel('tech');
      return;
    }
    const api = this.ui.api;
    const p = api.player();
    let best: [number, number] | undefined;
    let bd = Infinity;
    for (const uid of a.uids) {
      const b = api.world.state.buildings.find((x) => x.uid === uid);
      if (!b) continue;
      const d = Math.hypot(b.cx - p.x, b.cz - p.z);
      if (d < bd) {
        bd = d;
        best = [b.cx + 1, b.cz + 1];
      }
    }
    if (best) api.camera.set(best[0], best[1]);
  }
}

// ------------------------------------------------------------------------------------------------ quickbar
export class Hotbar {
  readonly p = plate('hotbar');
  private grid = h('div.grid', { style: 'grid-template-columns:repeat(10,44px)' });
  private pageNum = h('span.num.t-muted');
  private memo = new Memo();

  constructor(private readonly ui: Ui) {
    const up = h('button.btn.ib.s24.flat', { 'data-tip': 't', 'data-tt': 'Previous page', onclick: () => this.page(-1) }, icon('chevU', 14));
    const dn = h('button.btn.ib.s24.flat', { 'data-tip': 't', 'data-tt': 'Next page', onclick: () => this.page(1) }, icon('chevD', 14));
    this.p.in.append(h('div.pages', null, up, this.pageNum, dn), this.grid);
    this.p.el.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.page(e.deltaY > 0 ? 1 : -1);
    }, { passive: false });
  }

  private page(d: number): void {
    const p = (this.ui.prefs.page + d + HOTBAR_PAGES) % HOTBAR_PAGES;
    this.ui.setPrefs({ page: p });
    this.update(true);
  }

  activate(i: number): void {
    const id = this.ui.prefs.hotbar[this.ui.prefs.page * HOTBAR_SIZE + i];
    if (id) this.ui.useShortcut(id);
    else if (this.ui.api.tool().building) this.ui.api.setTool(undefined);
  }

  hoverDrop(el: Element | null): void {
    const hb = (el as HTMLElement | null)?.closest?.('[data-hb]');
    for (const s of this.grid.children) toggle(s, 'drop', s === hb);
  }

  update(force: boolean): void {
    const ui = this.ui;
    const base = ui.prefs.page * HOTBAR_SIZE;
    const ids = ui.prefs.hotbar.slice(base, base + HOTBAR_SIZE);
    const bag = ui.api.world.state.player.bag;
    const tool = ui.api.tool().building;
    const key = `${ui.prefs.page}|${ids.join(',')}|${ids.map((i) => (i ? bag[i] ?? 0 : 0)).join(',')}|${tool}|${ui.scale}`;
    if (!this.memo.changed(key) && !force) return;
    setText(this.pageNum, String(ui.prefs.page + 1));
    clear(this.grid);
    ids.forEach((id, i) => {
      const abs = base + i;
      const keyLabel = i < 10 ? String((i + 1) % 10) : undefined;
      const keyName = i < 10 ? String((i + 1) % 10) : `Shift+${(i - 9) % 10}`;
      if (!id) {
        this.grid.appendChild(slot(ui, {
          key: keyLabel, tip: 't', attrs: { 'data-hb': String(abs), 'data-tt': 'Empty shortcut', 'data-tb': 'Drag an item or building here, or Alt+click it in the inventory or build menu.' },
        }));
        return;
      }
      const n = bag[id] ?? 0;
      const isB = ui.api.db.buildings.has(id);
      this.grid.appendChild(slot(ui, {
        id, key: keyLabel, count: n, ghost: n <= 0 && isB, dim: n <= 0 && !isB, sel: tool === id, tip: isB ? `bdef:${id}` : `item:${id}`,
        hint: `${keyName}: ${isB ? 'hold to build' : 'craft one'}|Right-click: clear`,
        attrs: { 'data-hb': String(abs) },
        onClick: () => ui.useShortcut(id),
        onContext: () => ui.clearShortcut(abs),
      }));
    });
  }
}

// ------------------------------------------------------------------------------------------------ craft queue
class CraftQueue {
  readonly p = plate('cq');
  private memo = new Memo();
  constructor(private readonly ui: Ui) {}

  update(force: boolean): void {
    const q = this.ui.api.view.craftQueue();
    show(this.p.el, q.length > 0);
    if (!q.length) return;
    const first = q[0]!;
    const key = JSON.stringify(q.map((e) => [e.recipe, e.n])) + Math.round((first.t / first.time) * 20);
    if (!this.memo.changed(key) && !force) return;
    const box = this.p.in;
    clear(box);
    q.slice(0, 10).forEach((e, i) => {
      const r = this.ui.api.db.recipes.get(e.recipe);
      const out = r ? this.ui.L.mainOut(r) : e.recipe;
      const s = slot(this.ui, {
        id: out, size: 'c', count: e.n, tip: `recipe:${e.recipe}`, hint: 'Right-click: cancel (refunds the ingredients)',
        progress: i === 0 ? e.t / e.time : undefined,
        onContext: () => this.ui.dispatch({ type: 'cancelCraft', index: i }),
      });
      if (i === 0) s.appendChild(h('span.num', { style: 'position:absolute;left:0;right:0;top:-16px;text-align:center;font-size:11px;color:var(--text-muted)' }, fmtDec(Math.max(0, e.time - e.t), 1, 1)));
      box.appendChild(s);
    });
    if (q.length > 10) box.appendChild(h('span.num.t-muted', { style: 'padding:0 6px' }, `+${q.length - 10}`));
    this.p.el.style.width = `${Math.min(q.length, 10) * 40 + 8 + (q.length > 10 ? 40 : 0)}px`;
  }
}

// ------------------------------------------------------------------------------------------------ power meter
class PowerMeter {
  readonly p = plate('pow');
  private ic = h('span');
  private bar = h('div.pbar.pow.grow', null, h('i'));
  private txt = h('span');
  private memo = new Memo();

  constructor(private readonly ui: Ui) {
    this.p.in.append(this.ic, this.bar, this.txt);
    this.p.el.dataset.tip = 't';
    this.p.el.dataset.tt = 'Power';
  }

  update(): void {
    const api = this.ui.api;
    const hasGen = api.world.state.buildings.some((b) => api.db.buildings.get(b.id)?.kind === 'generator');
    show(this.p.el, hasGen);
    if (!hasGen) return;
    let gen = 0;
    let use = 0;
    for (const n of api.view.power()) {
      gen += n.gen;
      use += n.use;
    }
    const sat = use <= 0 ? 1 : Math.min(1, gen / use);
    const key = `${Math.round(gen)}|${Math.round(use)}`;
    if (!this.memo.changed(key)) return;
    const st = sat >= 1 ? '' : sat >= 0.5 ? 'warn' : 'bad';
    this.bar.className = `pbar pow grow ${st}`;
    (this.bar.firstChild as HTMLElement).style.width = `${(use > 0 ? Math.min(1, use / Math.max(gen, 1e-9)) : 0) * 100}%`;
    this.ic.replaceChildren(icon(sat >= 1 ? 'bolt' : sat >= 0.5 ? 'boltHalf' : 'boltOff', 20));
    this.ic.style.color = st === '' ? 'var(--power)' : st === 'warn' ? 'var(--warn)' : 'var(--bad)';
    const [u, uu] = fmtPower(use);
    const [g, gu] = fmtPower(gen);
    this.txt.replaceChildren(nu(uu === gu ? u : `${u} ${uu}`), h('span.unit', null, ' / '), nu(g, gu));
    this.p.el.dataset.tb = `Use ${u} ${uu} of ${g} ${gu} generated (${Math.round(sat * 100)}% satisfied).`;
  }
}

// ------------------------------------------------------------------------------------------------ clock and speed
const SPEEDS = [1, 2, 4, 8];
export const CLOCK_W = 348;
export class Clock {
  readonly p = plate('clock');
  private day = h('span.num');
  private storm = h('span');
  private pauseBtn = h('button.btn.ib', { 'data-tip': 't', 'data-tt': 'Pause', 'data-hint': 'Space: pause' });
  private seg = h('div.seg');
  private memo = new Memo();

  constructor(private readonly ui: Ui) {
    this.pauseBtn.addEventListener('click', () => {
      ui.api.paused = !ui.api.paused;
      this.update(true);
    });
    for (const s of SPEEDS) {
      this.seg.appendChild(h('button.btn.tog', {
        'data-speed': String(s), 'data-tip': 't', 'data-tt': `Speed ×${s}`, 'data-hint': '[: slower|]: faster',
        onclick: () => {
          ui.api.speed = s;
          ui.api.paused = false;
          this.update(true);
        },
      }, `×${s}`));
    }
    this.p.in.append(icon('sun', 16, 't-muted'), this.day, this.storm, h('div.grow'), this.pauseBtn, this.seg);
    this.day.style.fontSize = '13px';
  }

  faster(d: number): void {
    const i = SPEEDS.indexOf(this.ui.api.speed);
    this.ui.api.speed = SPEEDS[clamp((i < 0 ? 0 : i) + d, 0, SPEEDS.length - 1)]!;
    this.update(true);
  }

  update(force = false): void {
    const api = this.ui.api;
    const env = api.world.state.env;
    const hh = Math.floor(env.clock);
    const mm = Math.floor((env.clock - hh) * 60 / 10) * 10;
    const key = `${env.day}|${hh}|${mm}|${env.storm}|${api.paused}|${api.speed}`;
    if (!this.memo.changed(key) && !force) return;
    setText(this.day, `Day ${env.day} · ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`);
    this.storm.replaceChildren(env.storm ? icon('storm', 16) : '');
    this.storm.style.color = 'var(--violet-300)';
    this.storm.dataset.tip = 't';
    this.storm.dataset.tt = 'Thunderstorm';
    this.pauseBtn.replaceChildren(icon(api.paused ? 'play' : 'pause', 16));
    this.pauseBtn.dataset.tt = api.paused ? 'Resume' : 'Pause';
    toggle(this.pauseBtn, 'tog', true);
    toggle(this.pauseBtn, 'on', api.paused);
    for (const b of this.seg.children) toggle(b, 'on', !api.paused && Number((b as HTMLElement).dataset.speed) === api.speed);
  }
}

// ------------------------------------------------------------------------------------------------ the HUD
const TOOLS_H = 128;

export class Hud {
  readonly root = h('div.hud');
  readonly research: ResearchCard;
  readonly objectives: Objectives;
  readonly minimap: Minimap;
  readonly alerts: Alerts;
  readonly hotbar: Hotbar;
  readonly queue: CraftQueue;
  readonly power: PowerMeter;
  readonly clock: Clock;
  readonly tools = plate('tools');
  readonly buildBtn = plate('buildbtn');
  readonly vitals: Vitals;
  readonly boss: BossBar;
  /** the Starward Suit's card above the vitals (windows/suit.ts) and its tools button (shown once unlocked) */
  readonly suitCard: SuitCard;
  private suitBtn!: HTMLElement;
  /** the Hangar (the raid fleet): shown once a fleet tier is researched */
  private fleetBtn!: HTMLElement;
  private vitalsH = 0;
  private fps = h('div.plate', { style: 'padding:4px 8px;pointer-events:none' });

  constructor(private readonly ui: Ui, host: HTMLElement) {
    this.research = new ResearchCard(ui);
    this.objectives = new Objectives(ui);
    this.minimap = new Minimap(ui);
    this.alerts = new Alerts(ui);
    this.hotbar = new Hotbar(ui);
    this.queue = new CraftQueue(ui);
    this.power = new PowerMeter(ui);
    this.clock = new Clock(ui);
    this.vitals = new Vitals(ui);
    this.boss = new BossBar(ui);
    this.suitCard = new SuitCard(ui);
    const tool = (ic: string, tt: string, hint: string, fn: () => void) =>
      h('button.btn.ib', { 'data-tip': 't', 'data-tt': tt, 'data-hint': hint, onclick: fn, 'aria-label': tt }, icon(ic, 20));
    this.tools.in.append(
      tool('bag', 'Inventory and crafting', 'E: inventory', () => ui.togglePanel('inventory')),
      tool('store', 'Storehouse', 'Click the Storehouse in the world', () => ui.togglePanel('storehouse')),
      tool('flask', 'Knowledge', 'T: knowledge', () => ui.togglePanel('tech')),
      tool('map', 'Map', 'M: map', () => ui.togglePanel('map')),
      tool('pin', 'Travel and the sea chart', 'J: travel', () => ui.togglePanel('travel')),
      (this.suitBtn = tool('grid', 'Starward Suit', 'U: the suit and its module grid', () => ui.togglePanel('suit'))),
      (this.fleetBtn = tool('shield', 'Hangar: the raid fleet', 'O: load Strike Squads, mechs and the Colossus', () => ui.togglePanel('fleet'))),
      tool('person', 'People', 'P: your people', () => ui.togglePanel('roster')),
      tool('help', 'Guide', 'G: what to do next', () => ui.togglePanel('guide')),
      tool('list', 'Handbook', 'H: how to play, every item and building', () => ui.togglePanel('handbook')),
      tool('camera', 'Photo mode (hides the interface)', 'F2: photo mode', () => ui.root.classList.toggle('photo')),
      tool('menu', 'Menu', 'Esc: menu', () => ui.openPanel('menu')),
    );
    this.buildBtn.in.appendChild(h('button.btn.ib', {
      'data-tip': 't', 'data-tt': 'Build', 'data-tb': 'Every building you can make, by category.', 'data-hint': 'B: build menu',
      onclick: () => ui.togglePanel('build'), 'aria-label': 'Build',
    }, icon('catProduction', 28)));
    this.root.append(this.research.p.el, this.objectives.p.el, this.minimap.p.el, this.minimap.region.el, this.minimap.toggles,
      this.alerts.el, this.clock.p.el, this.queue.p.el, this.hotbar.p.el, this.power.p.el, this.tools.el, this.buildBtn.el, this.vitals.p.el,
      this.boss.p.el, this.suitCard.p.el);
    if (ui.opts.debug) this.root.append(this.fps);
    host.appendChild(this.root);
    this.layout();
  }

  private raiding = false;

  layout(): void {
    const { W, H } = this.ui.size();
    place(this.research.p.el, 16, 16, 320, this.research.height);
    place(this.objectives.p.el, 16, 16 + this.research.height + 12, 320);
    place(this.minimap.p.el, W - 16 - MINI, 16, MINI, MINI);
    place(this.minimap.region.el, W - 16 - MINI, 16 + MINI, MINI, 28);
    place(this.minimap.toggles, W - 16 - MINI, 16 + MINI + 28 + 4, MINI, 24);
    place(this.alerts.el, W - 16 - 40, 304, 40);
    place(this.clock.p.el, W - 16 - MINI - 12 - CLOCK_W, 16, CLOCK_W, 40);
    let hx = Math.round((W - 524) / 2);
    // the docked build menu (16 + 420 wide) pushes the quickbar right on narrow screens
    if (this.ui.build?.win.isOpen && hx < 16 + 420 + 12) hx = Math.min(16 + 420 + 12, W - 16 - 128 - 12 - 524);
    place(this.hotbar.p.el, hx, H - 16 - 108, 524, 108);
    place(this.queue.p.el, hx, H - 16 - 108 - 8 - 44, undefined, 44);
    place(this.power.p.el, W - 16 - 208, H - 16 - TOOLS_H - 8 - 40, 208, 40);
    place(this.tools.el, W - 16 - 128, H - 16 - TOOLS_H, 128, TOOLS_H);
    place(this.buildBtn.el, 16, H - 16 - 56, 56, 56);
    // health and hunger sit above the build button; the boss bar above the quickbar and the craft queue
    this.vitalsH = this.vitals.height;
    place(this.vitals.p.el, 16, H - 16 - 56 - 12 - this.vitalsH, VITALS_W, this.vitalsH);
    // the suit card stacks on the vitals (on the build button when survival is off)
    const vitalsTop = this.vitals.p.el.style.display === 'none' ? H - 16 - 56 : H - 16 - 56 - 12 - this.vitalsH;
    place(this.suitCard.p.el, 16, vitalsTop - 8 - this.suitCard.p.el.offsetHeight, VITALS_W);
    place(this.boss.p.el, Math.round(hx + 524 / 2 - 230), H - 16 - 108 - 8 - 44 - 12 - 62, 460, undefined);
    place(this.fps, W - 16 - MINI - 12 - 296, 64);
  }

  worldChanged(): void {
    this.update(true);
  }

  windowsChanged(): void {
    const ui = this.ui;
    const big = ui.inv.win.isOpen || ui.mach.win.isOpen || ui.store.win.isOpen || ui.build.win.isOpen || !!ui.roster?.win.isOpen
      || !!ui.handbook?.win.isOpen || !!ui.guide?.win.win.isOpen;
    if (this.objectives.collapsedAuto !== big) {
      this.objectives.collapsedAuto = big;
      this.objectives.update(true);
      ui.guide?.update(true);
    }
    const full = this.ui.tech.win.isOpen || this.ui.map.win.isOpen;
    show(this.root, !full && !this.ui.title.visible);
    this.layout();
  }

  frame(dt: number): void {
    // in the Versus raid arena only the raid HUD and the vitals stay (css.ts .hud.raiding); all of it back after
    const raiding = !!this.ui.api.versus()?.run;
    if (raiding !== this.raiding) {
      this.raiding = raiding;
      this.root.classList.toggle('raiding', raiding);
    }
    if (this.root.style.display === 'none') return;
    // aboard the Lodestar or a rocket: no hotbar (nothing to build at sea or in flight; the journey HUD sits there)
    const S = this.ui.api.world.state;
    const vis = S.sea || S.voyage ? 'hidden' : '';
    if (this.hotbar.p.el.style.visibility !== vis) this.hotbar.p.el.style.visibility = vis;
    this.minimap.frame(dt);
    this.alerts.frame(dt);
    if (this.vitals.update() && this.vitals.height !== this.vitalsH) this.layout();
    if (this.suitCard.update()) this.layout();
    this.boss.update();
    if (this.ui.opts.debug) {
      const f = this.ui.api.stats();
      if (f) setText(this.fps, `${Math.round(f.fps)} fps · ${f.render.ms.toFixed(1)} ms`);
    }
  }

  update(force: boolean): void {
    const prevH = this.research.height;
    this.research.update();
    if (prevH !== this.research.height) this.layout();
    this.objectives.update(force);
    this.minimap.update();
    this.hotbar.update(force);
    this.queue.update(force);
    this.power.update();
    this.clock.update(force);
    show(this.suitBtn, suitUnlocked(this.ui.api.world));
    show(this.fleetBtn, fleetTier(this.ui.api.world).tier > 0);
  }
}

export type { BuildingDef };
