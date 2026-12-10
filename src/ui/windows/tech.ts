// The Knowledge tree (ART_DIRECTION 5.12): full screen. Arcs are columns (split into sub-columns by the dependency
// depth inside the arc), disciplines are lanes. Cards show the tech state from techView (complete, researching,
// available, locked; undiscovered techs are hatched and nameless). Prerequisite lines are orthogonal; selecting a card
// lights its prerequisites amber and its dependents violet. The sidebar holds the search, the research queue and the
// selected tech's details with the one primary action (research it, or add it to the queue).
import type { TechDef } from '../../data/types';
import type { TechView } from '../../sim/index';
import { clamp, clear, fmtCount, fmtDec, fmtDur, h, Memo, nu, setText } from '../dom';
import { slot } from '../slots';
import { icon } from '../svg';
import { Panel } from '../win';
import type { Ui } from '../index';

const CW = 168;
const CH = 56;
const GX = 32;
const GY = 8;
const HEAD = 48;
const LANE_LABEL = 140;
const PAD = 16;

interface NodeEl { t: TechDef; el: HTMLElement; x: number; y: number; img: HTMLImageElement; nn: HTMLElement; mk: HTMLElement; bar: HTMLElement; state: string }

const STATE_LABEL: Record<string, [string, string]> = {
  complete: ['Researched', 'ok'], researching: ['Researching', 'warn'], available: ['Available', 'idle'], locked: ['Locked', 'bad'],
  hidden: ['Undiscovered', 'idle'],
};

export class TechTree extends Panel {
  private side = h('div.tt-side');
  private view = h('div.tt-view');
  private can = h('div.tt-can');
  private svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  private heads = h('div', { style: 'position:absolute;left:0;top:0;z-index:4' });
  private lanes = h('div', { style: 'position:absolute;left:0;top:0;z-index:3' });
  private ov = h<HTMLCanvasElement>('canvas');
  private search = h<HTMLInputElement>('input.field', { placeholder: 'Search knowledge', type: 'search', spellcheck: 'false' });
  private queue = h('div.tt-q');
  private det = h('div.tt-det');
  /** the selected technology's buttons stay below the scrolling details */
  private acts = h('div.row', { style: 'flex-wrap:wrap;flex:none' });
  private stat = h('span.t-small.t-muted');
  private nodes = new Map<string, NodeEl>();
  private edges: { from: string; to: string; path: SVGPathElement }[] = [];
  private W = 0;
  private H = 0;
  private px = 0;
  private py = 0;
  private z = 1;
  private sel: string | undefined;
  private built = false;
  private memo = new Memo();
  private qmemo = new Memo();
  private dmemo = new Memo();

  constructor(ui: Ui) {
    super(ui, { id: 'tech', title: 'Knowledge', width: 1600, full: true, big: true });
    this.win.extra.append(this.stat);
    this.svg.classList.add('tt-edges');
    this.can.append(this.svg, this.heads, this.lanes);
    const zoomBtns = h('div.tt-zoom',
      null,
      h('button.btn.ib', { 'data-tip': 't', 'data-tt': 'Zoom in', 'data-hint': 'Wheel: zoom', onclick: () => this.zoomAt(1.2) }, icon('zoomIn', 16)),
      h('button.btn.ib', { 'data-tip': 't', 'data-tt': 'Zoom out', 'data-hint': 'Wheel: zoom', onclick: () => this.zoomAt(1 / 1.2) }, icon('zoomOut', 16)),
      h('button.btn.ib', { 'data-tip': 't', 'data-tt': 'Show current research', onclick: () => this.focus(ui.api.world.state.research.current ?? this.firstAvailable()) }, icon('pin', 16)));
    const ovBox = h('div.tt-ov', { 'data-tip': 't', 'data-tt': 'Overview', 'data-hint': 'Click: look there' }, this.ov);
    this.view.append(this.can, zoomBtns, ovBox);
    this.search.addEventListener('input', () => this.applySearch());
    this.side.append(
      h('div.search', null, icon('search', 14), this.search),
      h('div.sect', null, 'Research queue'),
      this.queue,
      h('div.divider'),
      this.det,
      this.acts);
    this.win.body.append(this.side, this.view);
    this.win.onClose = () => ui.closePanel('tech');
    this.pan();
    ovBox.addEventListener('pointerdown', (e) => {
      const r = this.ov.getBoundingClientRect();
      const k = Math.min(r.width / this.W, r.height / this.H);
      const tx = (e.clientX - r.left - (r.width - this.W * k) / 2) / k;
      const ty = (e.clientY - r.top - (r.height - this.H * k) / 2) / k;
      const vr = this.view.getBoundingClientRect();
      const s = this.ui.scale;
      this.px = (vr.width / s) / 2 - tx * this.z;
      this.py = (vr.height / s) / 2 - ty * this.z;
      this.apply();
      e.stopPropagation();
    });
  }

  worldChanged(): void {
    this.memo.reset();
    this.qmemo.reset();
    this.dmemo.reset();
    this.sel = undefined;
  }

  show(id?: string): void {
    this.win.open();
    if (!this.built) this.build();
    this.update(true);
    window.requestAnimationFrame(() => this.focus(id ?? this.sel ?? this.ui.api.world.state.research.current ?? this.firstAvailable(), true));
  }

  private firstAvailable(): string | undefined {
    const tv = this.ui.techView();
    return this.ui.api.db.techList.find((t) => tv.states[t.id] === 'available')?.id;
  }

  // ------------------------------------------------------------------------------------------------ layout
  private build(): void {
    this.built = true;
    const ui = this.ui;
    const db = ui.api.db;
    const L = ui.L;
    // depth of each tech inside its own arc
    const depth = new Map<string, number>();
    const dOf = (t: TechDef): number => {
      const hit = depth.get(t.id);
      if (hit !== undefined) return hit;
      depth.set(t.id, 0);
      let d = 0;
      for (const p of t.pre) {
        const pt = db.techs.get(p);
        if (pt && pt.arc === t.arc) d = Math.max(d, dOf(pt) + 1);
      }
      depth.set(t.id, d);
      return d;
    };
    for (const t of db.techList) dOf(t);
    const arcs = [...new Set(db.techList.map((t) => t.arc))].sort((a, b) => a - b);
    const maxD = new Map<number, number>();
    for (const t of db.techList) maxD.set(t.arc, Math.max(maxD.get(t.arc) ?? 0, depth.get(t.id)!));
    const arcX = new Map<number, number>();
    let x = LANE_LABEL + PAD + GX;
    for (const a of arcs) {
      arcX.set(a, x);
      x += (maxD.get(a)! + 1) * (CW + GX) + GX;
    }
    this.W = x;
    // lanes: rows = the most techs sharing one (arc, depth) cell of the discipline
    const discs = [...L.discOrder, ...new Set(db.techList.map((t) => t.disc).filter((d) => !L.discOrder.includes(d)))];
    const cells = new Map<string, TechDef[]>();
    for (const t of db.techList) {
      const k = `${t.disc}|${t.arc}|${depth.get(t.id)}`;
      const l = cells.get(k) ?? [];
      l.push(t);
      cells.set(k, l);
    }
    const laneY = new Map<string, number>();
    let y = HEAD + PAD;
    clear(this.lanes);
    for (const d of discs) {
      let rows = 0;
      for (const [k, l] of cells) if (k.startsWith(`${d}|`)) rows = Math.max(rows, l.length);
      if (!rows) continue;
      const hh = rows * (CH + GY) - GY + 2 * PAD;
      laneY.set(d, y);
      const col = L.discColor.get(d) ?? '#777';
      this.can.appendChild(h('div.tt-lane', { style: `top:${y - PAD / 2}px;height:${hh}px;width:100%;border-top:1px solid var(--slate-750)` }));
      this.lanes.appendChild(h('div.tt-lanel', { style: `top:${y - PAD / 2}px;height:${hh}px` },
        h('i.spn', { style: `background:${col}` }), h('span', null, L.discName.get(d) ?? d)));
      y += hh + GY;
    }
    this.H = y + PAD;
    // arc headers
    clear(this.heads);
    for (const a of arcs) {
      const w = (maxD.get(a)! + 1) * (CW + GX) - GX + GX;
      this.heads.appendChild(h('div.tt-colh', { style: `left:${arcX.get(a)! - GX / 2}px;width:${w}px` },
        h('span.num.t-muted', null, `Arc ${a}`), h('span.t-h2', { style: 'font-size:14px' }, L.arcName(a))));
      // column separator
      this.can.appendChild(h('div', { style: `position:absolute;left:${arcX.get(a)! - GX / 2}px;top:0;width:1px;height:${this.H}px;background:var(--slate-750)` }));
    }
    this.heads.style.width = `${this.W}px`;
    // cards
    for (const [k, l] of cells) {
      const [d, a, dep] = k.split('|') as [string, string, string];
      l.forEach((t, i) => {
        const nx = arcX.get(Number(a))! + Number(dep) * (CW + GX);
        const ny = laneY.get(d)! + PAD / 2 + i * (CH + GY);
        const img = h<HTMLImageElement>('img', { alt: '' });
        const nn = h('span.nn');
        const mk = h('span.mk');
        const bar = h('span.nb', null, h('i'));
        const el = h('div.node', {
          style: `left:${nx}px;top:${ny}px`, 'data-tip': `tech:${t.id}`,
          onclick: () => this.select(t.id),
          ondblclick: () => this.research(t.id),
        }, h('span.nf', null, h('i')), h('i.spn', { style: `background:${L.discColor.get(t.disc) ?? '#777'}` }), img, nn, mk, bar);
        this.can.appendChild(el);
        this.nodes.set(t.id, { t, el, x: nx, y: ny, img, nn, mk, bar, state: '' });
      });
    }
    // edges
    this.svg.setAttribute('width', String(this.W));
    this.svg.setAttribute('height', String(this.H));
    for (const t of db.techList) {
      const c = this.nodes.get(t.id)!;
      for (const p of t.pre) {
        const pn = this.nodes.get(p);
        if (!pn) continue;
        const x1 = pn.x + CW;
        const y1 = pn.y + CH / 2;
        const x2 = c.x;
        const y2 = c.y + CH / 2;
        const xm = x2 - GX / 2;
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', y1 === y2 ? `M${x1} ${y1}H${x2}` : `M${x1} ${y1}H${Math.max(x1 + 8, xm)}V${y2}H${x2}`);
        this.svg.appendChild(path);
        this.edges.push({ from: p, to: t.id, path });
      }
    }
    this.can.style.width = `${this.W}px`;
    this.can.style.height = `${this.H}px`;
  }

  // ------------------------------------------------------------------------------------------------ pan and zoom
  private pan(): void {
    let drag: { x: number; y: number; px: number; py: number; moved: boolean } | undefined;
    this.view.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.button !== 1) return;
      if ((e.target as HTMLElement).closest('.tt-zoom,.tt-ov')) return;
      drag = { x: e.clientX, y: e.clientY, px: this.px, py: this.py, moved: false };
    });
    window.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const s = this.ui.scale;
      const dx = (e.clientX - drag.x) / s;
      const dy = (e.clientY - drag.y) / s;
      if (!drag.moved && Math.hypot(dx, dy) < 4) return;
      if (!drag.moved) {
        drag.moved = true;
        this.view.classList.add('drag');
        this.ui.tips.hide(true);
      }
      this.px = drag.px + dx;
      this.py = drag.py + dy;
      this.apply();
    });
    window.addEventListener('pointerup', () => {
      if (drag?.moved) {
        // swallow the click that ends a drag
        const stop = (ev: Event) => ev.stopPropagation();
        window.addEventListener('click', stop, { capture: true, once: true });
        window.setTimeout(() => window.removeEventListener('click', stop, { capture: true }), 0);
      }
      drag = undefined;
      this.view.classList.remove('drag');
    });
    this.view.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = this.view.getBoundingClientRect();
      const s = this.ui.scale;
      this.zoomAt(e.deltaY < 0 ? 1.12 : 1 / 1.12, (e.clientX - r.left) / s, (e.clientY - r.top) / s);
    }, { passive: false });
  }

  private zoomAt(k: number, cx?: number, cy?: number): void {
    const r = this.view.getBoundingClientRect();
    const s = this.ui.scale;
    const ax = cx ?? r.width / s / 2;
    const ay = cy ?? r.height / s / 2;
    const nz = clamp(this.z * k, 0.5, 1.5);
    const wx = (ax - this.px) / this.z;
    const wy = (ay - this.py) / this.z;
    this.z = nz;
    this.px = ax - wx * nz;
    this.py = ay - wy * nz;
    this.apply();
  }

  private apply(): void {
    const r = this.view.getBoundingClientRect();
    const s = this.ui.scale;
    const vw = r.width / s;
    const vh = r.height / s;
    // keep some of the tree on screen
    this.px = clamp(this.px, Math.min(0, vw - this.W * this.z - 40), 40);
    this.py = clamp(this.py, Math.min(0, vh - this.H * this.z - 40), 0);
    this.can.style.transform = `translate(${Math.round(this.px)}px,${Math.round(this.py)}px) scale(${this.z})`;
    // sticky arc headers and lane labels
    this.heads.style.transform = `translateY(${-this.py / this.z}px)`;
    this.lanes.style.transform = `translateX(${-this.px / this.z}px)`;
    this.drawOverview();
  }

  private focus(id: string | undefined, instant = false): void {
    void instant;
    const n = id ? this.nodes.get(id) : undefined;
    if (id) this.select(id);
    const r = this.view.getBoundingClientRect();
    const s = this.ui.scale;
    if (!n) {
      this.px = 0;
      this.py = 0;
    } else {
      this.px = r.width / s / 2 - (n.x + CW / 2) * this.z;
      this.py = r.height / s / 2 - (n.y + CH / 2) * this.z;
    }
    this.apply();
  }

  private drawOverview(): void {
    const c = this.ov;
    const s = this.ui.scale * Math.min(2, window.devicePixelRatio || 1);
    const W = Math.round(198 * s);
    const H = Math.round(118 * s);
    if (c.width !== W) {
      c.width = W;
      c.height = H;
    }
    const g = c.getContext('2d');
    if (!g || !this.W) return;
    g.clearRect(0, 0, W, H);
    const k = Math.min(W / this.W, H / this.H);
    const ox = (W - this.W * k) / 2;
    const oy = (H - this.H * k) / 2;
    const kx = k;
    const ky = k;
    g.save();
    g.translate(ox, oy);
    g.fillStyle = '#191D23';
    g.fillRect(0, 0, this.W * k, this.H * k);
    const col: Record<string, string> = {
      complete: '#5B6575', researching: '#F4C57A', available: '#E8A13A', locked: '#3A414C', hidden: '#262B33',
    };
    for (const n of this.nodes.values()) {
      g.fillStyle = col[n.state] ?? '#262B33';
      g.fillRect(n.x * kx, n.y * ky, Math.max(1, CW * kx), Math.max(1, CH * ky));
    }
    const r = this.view.getBoundingClientRect();
    const sc = this.ui.scale;
    g.strokeStyle = 'rgba(244,239,230,0.8)';
    g.lineWidth = Math.max(1, s);
    g.strokeRect((-this.px / this.z) * kx, (-this.py / this.z) * ky, (r.width / sc / this.z) * kx, (r.height / sc / this.z) * ky);
    g.restore();
  }

  // ------------------------------------------------------------------------------------------------ selection
  private select(id: string): void {
    this.sel = id;
    for (const n of this.nodes.values()) n.el.classList.toggle('sel', n.t.id === id);
    // lineage: prerequisites (amber) and dependents (violet)
    const db = this.ui.api.db;
    const pre = new Set<string>();
    const walkUp = (t: string) => {
      for (const p of db.techs.get(t)?.pre ?? []) {
        if (!pre.has(p)) {
          pre.add(p);
          walkUp(p);
        }
      }
    };
    walkUp(id);
    const dep = new Set<string>();
    // direct dependents only (every tech descends from the first few)
    for (const c of this.ui.L.children.get(id) ?? []) dep.add(c);
    for (const e of this.edges) {
      const isPre = (pre.has(e.from) && (pre.has(e.to) || e.to === id));
      const isDep = dep.has(e.to) && e.from === id;
      e.path.setAttribute('class', isPre ? 'pre' : isDep ? 'dep' : '');
    }
    // lit edges on top
    for (const e of this.edges) if (e.path.getAttribute('class')) this.svg.appendChild(e.path);
    this.dmemo.reset();
    this.details();
  }

  private research(id: string): void {
    const ui = this.ui;
    if (ui.dispatch({ type: 'startResearch', tech: id })) {
      const t = ui.api.db.techs.get(id);
      const cur = ui.api.world.state.research.current;
      ui.toast({ title: cur === id ? 'Researching' : 'Added to the queue', body: t?.name ?? id, kind: 'research', icon: t ? ui.L.techIcon(t) : 'primitive_notes' });
    }
    this.update(true);
  }

  private applySearch(): void {
    const q = this.search.value.trim().toLowerCase();
    const tv = this.ui.techView();
    let first: string | undefined;
    for (const n of this.nodes.values()) {
      const vis = (tv.states[n.t.id] ?? 'hidden') !== 'hidden';
      const hit = !q || (vis && (n.t.name.toLowerCase().includes(q) || (n.t.unlocks.recipes ?? []).some((r) => this.ui.L.recipeName(this.ui.api.db.recipes.get(r) ?? { id: r, name: r, out: {}, ins: {}, time: 0, cats: [] }).toLowerCase().includes(q))));
      n.el.classList.toggle('dimmed', !hit);
      if (hit && q && !first) first = n.t.id;
    }
    if (first) this.focus(first);
  }

  // ------------------------------------------------------------------------------------------------ refresh
  private refreshNodes(tv: TechView): void {
    const ui = this.ui;
    for (const n of this.nodes.values()) {
      const st = tv.states[n.t.id] ?? 'hidden';
      const prog = tv.progress[n.t.id] ?? 0;
      const units = tv.units[n.t.id] ?? 1;
      const key = `${st}|${Math.floor((prog / units) * 50)}|${ui.scale}`;
      if (n.state && n.el.dataset.k === key) continue;
      n.el.dataset.k = key;
      if (n.state !== st) {
        n.el.classList.remove(`st-${n.state}`);
        n.el.classList.add(`st-${st}`);
      }
      n.state = st;
      if (st === 'hidden') {
        n.img.style.visibility = 'hidden';
        setText(n.nn, 'Undiscovered');
        n.el.dataset.tip = `tech:${n.t.id}`;
      } else {
        n.img.style.visibility = '';
        n.img.src = ui.iconUrl(ui.L.techIcon(n.t), 40);
        setText(n.nn, n.t.name);
      }
      n.mk.replaceChildren(st === 'complete' ? icon('check', 14, 't-ok') : st === 'locked' ? icon('lock', 12, 't-muted') : st === 'researching' ? icon('flask', 14) : '');
      n.mk.style.color = st === 'researching' ? 'var(--amber-300)' : '';
      const showBar = (st === 'researching' || (prog > 0 && st !== 'complete'));
      n.bar.style.display = showBar ? '' : 'none';
      (n.bar.firstChild as HTMLElement).style.width = `${clamp(prog / units, 0, 1) * 100}%`;
    }
  }

  private qcard(id: string, cur: boolean, tv: TechView, i: number): HTMLElement {
    const ui = this.ui;
    const t = ui.api.db.techs.get(id)!;
    const units = tv.units[id] ?? 1;
    const done = tv.progress[id] ?? 0;
    const info = h('div.info',
      null,
      h('div.row', { style: 'gap:6px' }, h('span.t-strong.ell.grow', null, t.name), cur ? h('span.pill.warn', null, 'Now') : h('span.num.t-faint', null, `#${i + 1}`)),
      h('div.pbar', null, h('i', { style: `width:${clamp(done / units, 0, 1) * 100}%` })),
      h('div.row.t-small.t-muted', { style: 'gap:6px' }, nu(`${Math.floor(done)} / ${units}`), h('span', null, 'units'),
        cur && tv.rate > 0 ? h('span.grow', { style: 'text-align:right' }, `${fmtDur((units - done) / tv.rate)} left`) : null));
    return h('div.qcard', {
      'data-tip': `tech:${id}`, 'data-hint': 'Click: show in the tree|Right-click: remove from the queue',
      onclick: () => this.focus(id),
      oncontextmenu: (e: MouseEvent) => {
        e.preventDefault();
        ui.dispatch({ type: 'unqueueResearch', tech: id });
        this.update(true);
      },
    }, h('span.hd'), h('img', { src: ui.iconUrl(ui.L.techIcon(t), 48), alt: '' }), info);
  }

  private refreshQueue(tv: TechView): void {
    const R = this.ui.api.world.state.research;
    const key = JSON.stringify([R.current, R.queue, R.current ? Math.floor(tv.progress[R.current] ?? 0) : 0, tv.rate, this.ui.scale]);
    if (!this.qmemo.changed(key)) return;
    clear(this.queue);
    if (R.current) this.queue.appendChild(this.qcard(R.current, true, tv, 0));
    R.queue.forEach((id, i) => this.queue.appendChild(this.qcard(id, false, tv, i)));
    if (!R.current && !R.queue.length) {
      this.queue.appendChild(h('div.empty', null, 'Nothing queued. Pick an available technology (amber) and research it.'));
    }
    const labs = this.ui.api.world.state.buildings.filter((b) => this.ui.api.db.buildings.get(b.id)?.kind === 'lab').length;
    if (!labs) this.queue.appendChild(h('div.row.t-small', { style: 'color:var(--warn)' }, icon('warn', 14), 'Research needs a lab. Build a research bench.'));
  }

  private details(): void {
    const ui = this.ui;
    const id = this.sel;
    const tv = ui.techView();
    const R = ui.api.world.state.research;
    const key = JSON.stringify([id, tv.states[id ?? ''], tv.progress[id ?? ''], R.current, R.queue, ui.scale,
      id ? ui.api.db.techs.get(id)?.cost.p.map((p) => ui.storeCount(p)) : 0]);
    if (!this.dmemo.changed(key)) return;
    clear(this.det);
    clear(this.acts);
    if (!id) {
      this.det.appendChild(h('div.empty', null, 'Select a technology to see what it costs and unlocks.'));
      return;
    }
    const t = ui.api.db.techs.get(id)!;
    const L = ui.L;
    const st = tv.states[id] ?? 'hidden';
    const [label, cls] = STATE_LABEL[st]!;
    const col = L.discColor.get(t.disc) ?? '#777';
    if (st === 'hidden') {
      this.det.append(h('div.t-h1', null, 'Undiscovered'),
        h('div.t-body.t-muted', null, `Something in ${L.discName.get(t.disc) ?? t.disc}, Arc ${t.arc}. It reveals itself as the story reaches it.`));
      return;
    }
    this.det.append(
      h('div.row', { style: 'gap:12px;align-items:flex-start' }, slot(ui, { id: L.techIcon(t), size: 'l', raised: true, tip: null }),
        h('div.col.grow', { style: 'gap:4px;min-width:0' }, h('div.t-h1', null, t.name),
          h('div.row', { style: 'gap:6px' }, h('span', { style: `width:10px;height:10px;background:${col};flex:none` }),
            h('span.t-small.t-muted', null, `${L.discName.get(t.disc) ?? t.disc} · Arc ${t.arc} · ${L.era(t.arc)}`)),
          h(`span.pill.${cls}`, { style: 'align-self:flex-start' }, label))),
      h('div.t-body', null, t.desc));
    // cost
    const units = tv.units[id] ?? t.cost.n;
    const done = tv.progress[id] ?? 0;
    const cost = h('div.chips');
    for (const p of t.cost.p) {
      const have = ui.storeCount(p);
      cost.appendChild(h('span.chip', { 'data-tip': `item:${p}` }, h('img', { src: ui.iconUrl(p, 24), alt: '' }), h(`span.num${have < 1 && st !== 'complete' ? '.t-bad' : ''}`, null, `×${fmtCount(units)}`)));
    }
    this.det.append(h('div.sect', null, 'Cost'), cost,
      h('div.row.t-small.t-muted', { style: 'gap:6px' }, nu(units), h('span', null, `units · one of each kit and ${fmtDec(t.cost.t, 1, 0)} s per unit`)));
    if (done > 0 && st !== 'complete') {
      this.det.append(h('div.pbar', null, h('i', { style: `width:${clamp(done / units, 0, 1) * 100}%` })),
        h('div.t-small.t-muted', null, `${Math.floor(done)} of ${units} units done`));
    }
    // unlocks
    const unl = h('div.grid', { style: 'grid-template-columns:repeat(7,44px)' });
    for (const rid of t.unlocks.recipes ?? []) {
      const r = ui.api.db.recipes.get(rid);
      if (r) unl.appendChild(slot(ui, { id: L.mainOut(r), tip: `recipe:${rid}` }));
    }
    const mods = Object.entries(t.unlocks.mods ?? {});
    if (unl.childElementCount || mods.length || t.unlocks.flags?.length) {
      this.det.append(h('div.sect', null, 'Unlocks'));
      if (unl.childElementCount) this.det.append(unl);
      for (const [k, v] of mods) {
        this.det.append(h('div.row.t-small', { style: 'gap:6px' }, icon('upgrade', 14, 't-ok'), h('span', null, modLabel(k, L.discName)), h('span.num.t-ok', null, `+${Math.round(v * 100)}%`)));
      }
    }
    // prerequisites and what blocks it
    if (t.pre.length) {
      this.det.append(h('div.sect', null, 'Needs'));
      for (const p of t.pre) {
        const pt = ui.api.db.techs.get(p);
        const ok = R.done[p] === true;
        this.det.append(h('div.row.t-small', { style: 'gap:6px;cursor:pointer', onclick: () => this.focus(p) },
          icon(ok ? 'check' : 'square', 14, ok ? 't-ok' : 't-muted'), h('span', { class: ok ? 't-muted' : '' }, pt?.name ?? p)));
      }
    }
    for (const m of ui.api.view.techMissing(id)) {
      if (m.kind === 'pre') continue;
      const name = m.kind === 'char' ? ui.api.db.characters.get(m.id)?.name ?? m.id : ui.api.db.experiments.find((e) => e.id === m.id)?.name ?? L.name(m.id);
      this.det.append(h('div.row.t-small', { style: 'gap:6px;color:var(--bad-text)' }, icon(m.kind === 'char' ? 'person' : 'flask', 14),
        h('span', null, m.kind === 'char' ? `${name} must be in your Dawnhold` : `Discovery needed: ${name}`)));
    }
    // actions
    const acts = this.acts;
    const queued = R.queue.includes(id);
    if (st === 'available' || st === 'locked') {
      if (!queued) {
        const idle = R.current === undefined;
        acts.appendChild(h('button.btn.pri', {
          onclick: () => this.research(id),
          'data-tip': 't', 'data-tt': idle ? 'Research now' : 'Add to the queue', 'data-tb': st === 'locked' ? 'Missing prerequisites join the queue first.' : '',
          'data-hint': 'Double-click a card: research',
        }, icon('flask', 16), idle ? (st === 'locked' ? 'Research with prerequisites' : 'Research') : st === 'locked' ? 'Queue with prerequisites' : 'Add to queue'));
      } else {
        acts.appendChild(h('button.btn', { onclick: () => {
          ui.dispatch({ type: 'unqueueResearch', tech: id });
          this.update(true);
        } }, icon('close', 12), 'Remove from queue'));
      }
    } else if (st === 'researching') {
      acts.appendChild(h('button.btn', { onclick: () => {
        ui.dispatch({ type: 'unqueueResearch', tech: id });
        this.update(true);
      }, 'data-tip': 't', 'data-tt': 'Stop', 'data-tb': 'Progress is kept; the next queued technology starts.' }, icon('pause', 14), 'Stop researching'));
    }
  }

  update(force: boolean): void {
    if (!this.built) return;
    const ui = this.ui;
    const tv = ui.techView();
    const key = JSON.stringify([tv.current, tv.queue, Object.keys(tv.done).length, tv.revealed.length, tv.current ? Math.floor((tv.progress[tv.current] ?? 0) * 4) : 0, ui.scale]);
    if (this.memo.changed(key) || force) {
      this.refreshNodes(tv);
      this.drawOverview();
      const total = ui.api.db.techList.length;
      setText(this.stat, `${Object.keys(tv.done).length} of ${total} researched · ${tv.labs} lab${tv.labs === 1 ? '' : 's'} working · ${fmtDec(tv.rate, 2)} units/s`);
      if (force) this.dmemo.reset();
    }
    this.refreshQueue(tv);
    this.details();
  }
}

function modLabel(k: string, discName: Map<string, string>): string {
  const base: Record<string, string> = {
    gather: 'Gathering speed', craft: 'Hand crafting speed', machine: 'Machine speed', extract: 'Extraction speed', research: 'Research speed',
    power: 'Power output', backpack: 'Backpack slots', move: 'Walking speed',
  };
  if (base[k]) return base[k]!;
  const m = /^research_(.+)$/.exec(k);
  if (m) return `${discName.get(m[1]!) ?? m[1]} research speed`;
  return k.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
}
