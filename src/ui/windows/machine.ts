// The machine window (ART_DIRECTION 5.10): the Pack on the left (click puts an item into the building), the building
// on the right: title with level pips and status pill, a live view of the building in the world, then rows by kind
// (recipe + flow for machines, resource and rate for extractors, kits for labs, fuel for generators, contents for
// chests, filters for inserters / splitters / unloaders), logistics (Drone Hub / Roboport / Bot Crate / the hub
// serving it / deconstruction mark), the Market's sell list, power, worker, stock governor and the upgrade (the one
// primary action). Every change is a sim command through GameApi.dispatch.
import { buildingJourneyRows } from './travel';
import type { BuildingDef, RecipeDef } from '../../data/types';
import type { MachineInfo } from '../../game/api';
import { sellPrice } from '../../sim/index';
import { clamp, clear, fmtCount, fmtDec, fmtPower, h, Memo, nu, type Child } from '../dom';
import { slot } from '../slots';
import { icon } from '../svg';
import { statusPill, recipeChips } from '../tooltip';
import { Panel } from '../win';
import { PackPanel } from './inventory';
import type { Ui } from '../index';

export class MachineWindow extends Panel {
  uid: string | undefined;
  private pack: PackPanel;
  private right = h('div.panel', { style: 'width:500px;flex:none;overflow:auto' });
  private live = h<HTMLCanvasElement>('canvas');
  private liveWell = h('div.well.live', null, this.live);
  private rows = h('div.col', { style: 'gap:12px' });
  private memo = new Memo();
  private pop: HTMLElement | undefined;
  private pips = h('span.pips');
  private expA: string | undefined;
  private expB: string | undefined;
  private pill = h('span');
  private t = 0;

  constructor(ui: Ui) {
    super(ui, { id: 'machine', title: 'Building', width: 1036, height: 720 });
    this.pack = new PackPanel(ui, {
      onItem: (id, e) => {
        if (e.altKey) return ui.assignShortcut(id);
        if (this.uid) ui.dispatch({ type: 'insert', uid: this.uid, item: id });
      },
      hint: () => 'Click: put it in|Alt+click: to the quickbar',
      accent: (id) => this.accepts(id),
    });
    this.win.extra.append(this.pips, this.pill);
    this.right.append(this.liveWell, this.rows);
    this.win.body.append(this.pack.el, this.right);
    this.win.onClose = () => {
      this.closePop();
      ui.closePanel('building');
    };
    ui.api.on('frame', (f) => {
      if (!this.win.isOpen) return;
      this.t += f.dt;
      if (this.t >= 1 / 20) {
        this.t = 0;
        this.drawLive();
      }
    });
    this.win.root.addEventListener('pointerdown', (e) => {
      if (this.pop && !this.pop.contains(e.target as Node) && !(e.target as HTMLElement).closest('[data-pop]')) this.closePop();
    });
  }

  show(uid: string): void {
    if (this.uid !== uid) this.closePop();
    this.uid = uid;
    this.memo.reset();
    this.win.open();
    this.update(true);
  }

  private accepts(id: string): boolean {
    const m = this.uid ? this.ui.api.view.machine(this.uid) : undefined;
    if (!m) return false;
    if (m.kind === 'machine' && m.recipe) return id in (this.ui.api.db.recipes.get(m.recipe)?.ins ?? {});
    if (m.kind === 'lab') return this.ui.api.db.allPacks.includes(id);
    if (m.kind === 'generator') return !!this.ui.L.item(id)?.fuel && !!this.ui.api.db.buildings.get(m.id)?.fuelled;
    return false;
  }

  private closePop(): void {
    this.pop?.remove();
    this.pop = undefined;
  }

  // ------------------------------------------------------------------------------------------------ live view
  private drawLive(): void {
    const ui = this.ui;
    const uid = this.uid;
    const src = ui.canvas;
    if (!uid || !src) return;
    const b = ui.api.view.building(uid);
    if (!b) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1) * ui.scale;
    const cw = this.liveWell.clientWidth || 476;
    const ch = this.liveWell.clientHeight || 148;
    const W = Math.round(cw * dpr);
    const H = Math.round(ch * dpr);
    if (this.live.width !== W) {
      this.live.width = W;
      this.live.height = H;
    }
    const g = this.live.getContext('2d');
    if (!g) return;
    g.fillStyle = '#191D23';
    g.fillRect(0, 0, W, H);
    const cam = ui.api.camera.get();
    const [sx, sy] = ui.api.camera.worldToScreen(b.cx + b.w / 2, b.cz + b.d / 2 - 0.5);
    const k = src.width / Math.max(1, src.clientWidth); // canvas device px per CSS px
    const cellsH = Math.max(b.d + 2.5, 4);
    const srcH = cellsH * cam.zoom * k;
    const srcW = srcH * (W / H);
    const x0 = sx * k - srcW / 2;
    const y0 = sy * k - srcH / 2;
    const inView = x0 > -srcW * 0.25 && y0 > -srcH * 0.25 && x0 + srcW < src.width + srcW * 0.25 && y0 + srcH < src.height + srcH * 0.25;
    if (inView && !ui.api.world.state.player) return;
    if (inView) {
      g.imageSmoothingEnabled = true;
      g.drawImage(src, x0, y0, srcW, srcH, 0, 0, W, H);
    } else {
      const img = ui.api.icons.iconFor(b.id, Math.round(96 * dpr));
      g.drawImage(img, (W - img.width) / 2, (H - img.height) / 2);
      g.fillStyle = '#A9A397';
      g.font = `400 ${Math.round(12 * dpr)}px "Atkinson Hyperlegible Next", sans-serif`;
      g.textAlign = 'center';
      g.fillText('Out of view', W / 2, H - 10 * dpr);
    }
  }

  // ------------------------------------------------------------------------------------------------ rows
  private row(label: string, ...kids: Child[]): HTMLElement {
    return h('div.mrow', null, h('span.lbl.t-cap', null, label), ...kids);
  }

  private recipePicker(anchor: HTMLElement, m: MachineInfo): void {
    const ui = this.ui;
    this.closePop();
    const list = ui.api.view.recipesFor(m.uid);
    const grid = h('div.grid', { style: 'grid-template-columns:repeat(10,44px)' });
    for (const r of list) {
      grid.appendChild(slot(ui, {
        id: ui.L.mainOut(r), tip: `recipe:${r.id}`, sel: r.id === m.recipe, hint: 'Click: choose this recipe',
        onClick: () => {
          ui.dispatch({ type: 'setRecipe', uid: m.uid, recipe: r.id });
          this.closePop();
          this.update(true);
        },
      }));
    }
    if (!list.length) grid.appendChild(h('div.empty', { style: 'grid-column:1/-1' }, 'No recipe for this building is researched yet.'));
    const pop = h('div.pop', null, h('div.wf', null, h('div.wi', null,
      h('div.row', null, h('span.t-h2.grow', null, 'Choose a recipe'),
        m.recipe ? h('button.btn', { onclick: () => {
          ui.dispatch({ type: 'setRecipe', uid: m.uid, recipe: null });
          this.closePop();
        } }, 'Clear') : null,
        h('button.btn.ib.s24.flat', { onclick: () => this.closePop(), 'aria-label': 'Close' }, icon('close', 12))),
      h('div.well', { style: 'max-height:300px;overflow:auto' }, grid))));
    this.win.root.appendChild(pop);
    const r = anchor.getBoundingClientRect();
    const wr = this.win.root.getBoundingClientRect();
    const s = ui.scale;
    pop.style.left = `${Math.round((r.left - wr.left) / s)}px`;
    pop.style.top = `${Math.round((r.bottom - wr.top) / s + 4)}px`;
    pop.style.width = '500px';
    this.pop = pop;
  }

  private itemPicker(anchor: HTMLElement, title: string, ids: string[], pick: (id: string | null) => void, current?: string): void {
    const ui = this.ui;
    this.closePop();
    const search = h<HTMLInputElement>('input.field', { placeholder: 'Search items', type: 'search' });
    const grid = h('div.grid', { style: 'grid-template-columns:repeat(10,44px)' });
    const fill = () => {
      clear(grid);
      const q = search.value.trim().toLowerCase();
      for (const id of ids.filter((i) => !q || ui.L.name(i).toLowerCase().includes(q)).slice(0, 200)) {
        grid.appendChild(slot(ui, { id, sel: id === current, onClick: () => {
          pick(id);
          this.closePop();
        } }));
      }
    };
    search.addEventListener('input', fill);
    fill();
    const pop = h('div.pop', null, h('div.wf', null, h('div.wi', null,
      h('div.row', null, h('span.t-h2.grow', null, title),
        current ? h('button.btn', { onclick: () => {
          pick(null);
          this.closePop();
        } }, 'Clear') : null,
        h('button.btn.ib.s24.flat', { onclick: () => this.closePop(), 'aria-label': 'Close' }, icon('close', 12))),
      h('div.search', null, icon('search', 14), search),
      h('div.well', { style: 'max-height:260px;overflow:auto' }, grid))));
    this.win.root.appendChild(pop);
    const r = anchor.getBoundingClientRect();
    const wr = this.win.root.getBoundingClientRect();
    const s = ui.scale;
    pop.style.left = `${Math.round((r.left - wr.left) / s)}px`;
    pop.style.top = `${Math.round((r.bottom - wr.top) / s + 4)}px`;
    pop.style.width = '500px';
    this.pop = pop;
    window.setTimeout(() => search.focus({ preventScroll: true }), 0);
  }

  private machineRows(m: MachineInfo, d: BuildingDef): Child[] {
    const ui = this.ui;
    const L = ui.L;
    const out: Child[] = [];
    const r = m.recipe ? ui.api.db.recipes.get(m.recipe) : undefined;
    const big = slot(ui, {
      id: r ? L.mainOut(r) : undefined, size: 'l', tip: r ? `recipe:${r.id}` : 't', raised: !r,
      attrs: { 'data-pop': '1', ...(r ? {} : { 'data-tt': 'Choose a recipe' }) }, hint: 'Click: choose a recipe',
      onClick: (e) => this.recipePicker(e.currentTarget as HTMLElement, m),
    });
    if (!r) big.appendChild(h('span', { style: 'position:absolute;left:20px;top:20px;color:var(--text-muted)' }, icon('plus', 24)));
    const lvlMult = 1 + 0.25 * (m.lvl - 1);
    const speed = (d.speed ?? 1) * lvlMult * (m.power.need > 0 ? m.power.sat : 1);
    out.push(h('div.mrow', null, big, h('div.grow.col', { style: 'gap:2px' },
      h('span.t-strong.ell', null, r ? L.recipeName(r) : 'No recipe'),
      r ? h('div.row.t-small.t-muted', null, nu(fmtDec(r.time, 1, 1), 's'), h('span', null, '· speed'), nu(`×${fmtDec(speed, 2)}`))
        : h('span.t-small.t-muted', null, 'Pick what this building makes.'),
      r ? recipeChips(ui, r) : null)));
    if (r) {
      const ins = h('div.grp');
      for (const [id, n] of Object.entries(r.ins)) {
        const have = m.inv.input[id] ?? 0;
        ins.appendChild(h('div.bx', null, slot(ui, {
          id, count: have, countBad: have < n, hint: 'Click: put in from the pack',
          onClick: () => ui.dispatch({ type: 'insert', uid: m.uid, item: id }),
        }), h('span.num', null, `${have} / ${n}`)));
      }
      const outs = h('div.grp');
      for (const [id] of Object.entries(r.out)) {
        const have = m.inv.output[id] ?? 0;
        outs.appendChild(h('div.bx', null, slot(ui, {
          id, count: have, hint: 'Click: take to the pack',
          onClick: () => ui.dispatch({ type: 'take', uid: m.uid, only: id }),
        }), h('span.num', null, fmtCount(have))));
      }
      const run = m.status === 'working';
      out.push(h('div.flow', null, ins, h('div', { style: 'width:96px' },
        h(`div.pbar.mach${run ? '.run' : ''}`, null, h('i', { style: `width:${clamp(m.progress, 0, 1) * 100}%` }))), outs));
      out.push(h('div.row', null,
        h('button.btn', { onclick: () => ui.dispatch({ type: 'insert', uid: m.uid }), 'data-tip': 't', 'data-tt': 'Insert ingredients', 'data-tb': 'Fills the inputs from your backpack.' }, icon('insert', 16), 'Insert'),
        h('button.btn', { onclick: () => ui.dispatch({ type: 'take', uid: m.uid }), 'data-tip': 't', 'data-tt': 'Take products', 'data-tb': 'Moves every output into your backpack.' }, icon('take', 16), 'Take all')));
    }
    return out;
  }

  private extractorRows(m: MachineInfo, d: BuildingDef): Child[] {
    const ui = this.ui;
    const item = d.out ?? m.deposit;
    const rate = (d.rate ?? 0) * (m.power.need > 0 ? m.power.sat : 1);
    const out: Child[] = [];
    out.push(h('div.mrow', null, slot(ui, { id: item, size: 'l', raised: true, tip: item ? `item:${item}` : null }),
      h('div.grow.col', { style: 'gap:2px' }, h('span.t-strong', null, item ? ui.L.name(item) : 'No deposit under it'),
        h('div.row.t-small.t-muted', null, nu(fmtDec(rate, 2), '/s'), h('span', null, `· ${fmtDec(rate * 60, 1)} per minute`)))));
    const outs = h('div.grp');
    for (const [id, n] of Object.entries(m.inv.output)) {
      outs.appendChild(slot(ui, { id, count: n, hint: 'Click: take to the pack', onClick: () => ui.dispatch({ type: 'take', uid: m.uid, only: id }) }));
    }
    if (!outs.childElementCount) outs.appendChild(slot(ui, { tip: 't', attrs: { 'data-tt': 'Output', 'data-tb': 'Holds up to 20 before it stops.' } }));
    out.push(this.row('Output', outs, h('div.grow'),
      h('button.btn', { onclick: () => ui.dispatch({ type: 'take', uid: m.uid }) }, icon('take', 16), 'Take all')));
    return out;
  }

  private labRows(m: MachineInfo, d: BuildingDef): Child[] {
    const ui = this.ui;
    const db = ui.api.db;
    const tier = d.tier ?? 1;
    const cur = ui.api.world.state.research.current;
    const t = cur ? db.techs.get(cur) : undefined;
    const kits = new Set<string>();
    db.data.techs.PACKS.slice(0, tier).forEach((p) => kits.add(p));
    for (const [id, n] of Object.entries(m.inv.input)) if (n > 0) kits.add(id);
    for (const p of t?.cost.p ?? []) kits.add(p);
    const grp = h('div.grp');
    for (const id of kits) {
      const n = m.inv.input[id] ?? 0;
      const tierOf = db.tierOf.get(id);
      const tooHigh = tierOf !== undefined && tierOf > tier;
      const s = slot(ui, { id, count: n, dim: tooHigh, hint: tooHigh ? 'This lab cannot use kits of this tier' : 'Click: put in from the pack',
        onClick: () => ui.dispatch({ type: 'insert', uid: m.uid, item: id }) });
      const disc = db.data.sciencepacks.list.find((p) => p.id === id)?.disc;
      if (disc) s.appendChild(h('span', { style: `position:absolute;left:0;top:0;bottom:0;width:3px;background:${ui.L.discColor.get(disc) ?? 'transparent'}` }));
      grp.appendChild(s);
    }
    const out: Child[] = [this.row('Kits', grp, h('div.grow'),
      h('button.btn', { onclick: () => ui.dispatch({ type: 'insert', uid: m.uid }), 'data-tip': 't', 'data-tt': 'Insert kits', 'data-tb': 'Moves science kits from your backpack into the lab.' }, icon('insert', 16), 'Insert'))];
    out.push(h('div.t-small.t-muted', null, `Takes kits up to tier ${tier}. Labs also draw kits straight from the storehouse.`));
    if (t) {
      const tv = ui.techView();
      const units = tv.units[t.id] ?? 1;
      const done = tv.progress[t.id] ?? 0;
      out.push(this.row('Research', h('div.grow.col', { style: 'gap:4px' },
        h('div.row', null, h('span.t-strong.grow.ell', null, t.name), nu(`${Math.floor(done)} / ${units}`), h('span.unit', null, 'units')),
        h('div.pbar', null, h('i', { style: `width:${clamp(done / units, 0, 1) * 100}%` })),
        h('div.pbar', { style: 'height:4px' }, h('i', { style: `width:${clamp(m.progress, 0, 1) * 100}%;background:var(--violet-400);box-shadow:none` })))));
    } else {
      out.push(this.row('Research', h('span.t-small.t-muted.grow', null, 'Nothing chosen.'), h('button.btn.sec', { onclick: () => ui.openPanel('tech') }, 'Knowledge')));
    }
    out.push(...this.experimentRows());
    return out;
  }

  /** Experiments: two items at a lab may make a discovery (the first one is used up). */
  private experimentRows(): Child[] {
    const ui = this.ui;
    const w = ui.api.world.state;
    const have = (id: string) => ui.api.view.available(id) > 0;
    const ids = [...new Set([...Object.keys(w.player.bag), ...Object.keys(w.stores[w.player.world] ?? {})])].filter(have)
      .sort((a, b) => (ui.L.item(a)?.idx ?? 0) - (ui.L.item(b)?.idx ?? 0));
    const pickSlot = (which: 'a' | 'b') => {
      const cur = which === 'a' ? this.expA : this.expB;
      const s = slot(ui, {
        id: cur, raised: !cur, tip: cur ? `item:${cur}` : 't', attrs: { 'data-pop': '1', ...(cur ? {} : { 'data-tt': 'Choose an item' }) },
        hint: 'Click: choose an item',
        onClick: (e) => this.itemPicker(e.currentTarget as HTMLElement, which === 'a' ? 'First item (used up)' : 'Second item', ids, (id) => {
          if (which === 'a') this.expA = id ?? undefined;
          else this.expB = id ?? undefined;
          this.update(true);
        }, cur),
      });
      if (!cur) s.appendChild(h('span', { style: 'position:absolute;left:14px;top:14px;color:var(--text-muted)' }, icon('plus', 16)));
      return s;
    };
    const found = ui.api.db.experiments.filter((e) => w.disc[e.id]).length;
    const btn = h<HTMLButtonElement>('button.btn.sec', {
      onclick: () => {
        if (!this.expA || !this.expB) return;
        const r = ui.api.dispatch({ type: 'experiment', a: this.expA, b: this.expB });
        if (!r.ok) ui.toast({ title: r.error, kind: 'bad' });
        else {
          const v = r.value as { name: string; desc: string; known?: boolean };
          ui.toast({ title: v.known ? `Already known: ${v.name}` : `Discovery: ${v.name}`, body: v.desc, kind: v.known ? 'info' : 'discovery', svg: 'flask' });
        }
        ui.dirty();
      },
      'data-tip': 't', 'data-tt': 'Experiment', 'data-tb': 'Combine two items to learn something. The first item is used up.',
    }, icon('flask', 16), 'Experiment');
    if (!this.expA || !this.expB) btn.classList.add('dis');
    return [h('div.divider'), this.row('Experiment', pickSlot('a'), icon('plus', 14, 't-muted'), pickSlot('b'), h('div.grow'), btn),
      h('div.t-small.t-muted', null, `${found} of ${ui.api.db.experiments.length} discoveries made.`)];
  }

  private generatorRows(m: MachineInfo, d: BuildingDef): Child[] {
    const ui = this.ui;
    const out: Child[] = [];
    const [g, gu] = fmtPower((d.gen ?? 0) * (1 + 0.25 * (m.lvl - 1)));
    out.push(this.row('Output', nu(g, gu), h('span.t-small.t-muted', null, m.status === 'working' ? 'Generating' : 'Not generating')));
    if (d.fuelled) {
      const grp = h('div.grp');
      const ents = Object.entries(m.inv.fuel).filter(([, n]) => n > 0);
      for (const [id, n] of ents) grp.appendChild(slot(ui, { id, count: n, hint: 'Click: put more in', onClick: () => ui.dispatch({ type: 'insert', uid: m.uid, item: id }) }));
      if (!ents.length) grp.appendChild(slot(ui, { tip: 't', attrs: { 'data-tt': 'Fuel', 'data-tb': 'Anything that burns: wood, charcoal, coal.' } }));
      const total = ents.reduce((a, [, n]) => a + n, 0);
      out.push(this.row('Fuel', grp, h('div.grow.col', { style: 'gap:4px' }, h('div.pbar.fuel', null, h('i', { style: `width:${clamp(total / 10, 0, 1) * 100}%` })),
        h('span.t-small.t-muted', null, `${total} / 10`)),
      h('button.btn', { onclick: () => ui.dispatch({ type: 'insert', uid: m.uid }) }, icon('flame', 16), 'Add fuel')));
    } else {
      out.push(h('div.t-small.t-muted', null, d.worker ? 'Needs no fuel. A worker keeps it turning.' : 'Needs no fuel.'));
    }
    return out;
  }

  private chestRows(m: MachineInfo, d: BuildingDef): Child[] {
    const ui = this.ui;
    const items = m.storeItems ?? m.inv.input;
    const grid = h('div.grid', { style: 'grid-template-columns:repeat(10,44px)' });
    const ents = Object.entries(items).filter(([, n]) => n > 0);
    for (const [id, n] of ents) grid.appendChild(slot(ui, { id, count: n, hint: 'Click: take to the pack', onClick: () => ui.dispatch({ type: 'take', uid: m.uid, only: id }) }));
    const used = ents.reduce((a, [, n]) => a + n, 0);
    const cap = d.cap ?? 400;
    return [
      h('div.well', null, ents.length ? grid : h('div.empty', null, 'Empty. Inserters and belts fill it, or click items in your pack.')),
      h('div.row', null, h('div.pbar.fuel.grow', null, h('i', { style: `width:${clamp(used / cap, 0, 1) * 100}%;background:var(--cat-logistics)` })),
        nu(`${fmtCount(used)} / ${fmtCount(cap)}`)),
      h('div.row', null,
        h('button.btn', { onclick: () => ui.dispatch({ type: 'insert', uid: m.uid }) }, icon('insert', 16), 'Insert all'),
        h('button.btn', { onclick: () => ui.dispatch({ type: 'take', uid: m.uid }) }, icon('take', 16), 'Take all')),
    ];
  }

  private filterRow(m: MachineInfo, label: string, note: string): Child[] {
    const ui = this.ui;
    const ids = [...ui.api.db.items.values()].filter((i) => !i.heavy && i.cat !== 'building' && i.cat !== 'block').map((i) => i.id);
    const known = ids.filter((id) => ui.api.world.state.disc[id] || (ui.api.world.state.player.bag[id] ?? 0) > 0 || ui.storeCount(id) > 0);
    const s = slot(ui, {
      id: m.filter, raised: !m.filter, tip: m.filter ? `item:${m.filter}` : 't', attrs: { 'data-pop': '1', ...(m.filter ? {} : { 'data-tt': 'No filter' }) },
      hint: 'Click: choose|Right-click: clear',
      onClick: (e) => this.itemPicker(e.currentTarget as HTMLElement, 'Filter', known.length ? known : ids, (id) => ui.dispatch({ type: 'setFilter', uid: m.uid, item: id }), m.filter),
      onContext: () => ui.dispatch({ type: 'setFilter', uid: m.uid, item: null }),
    });
    if (!m.filter) s.appendChild(h('span', { style: 'position:absolute;left:14px;top:14px;color:var(--text-muted)' }, icon('filter', 16)));
    return [this.row(label, s, h('span.t-small.t-muted.grow', null, m.filter ? ui.L.name(m.filter) : note))];
  }

  /** Factory.info's logistics: the Drone Hub, a Roboport's robots, a Bot Crate, who serves this building, a decon mark. */
  private logisticsRows(m: MachineInfo, d: BuildingDef): Child[] {
    const ui = this.ui;
    const out: Child[] = [];
    if (m.hub) {
      out.push(this.row('Drones', h('span.t-strong', null, `${m.hub.drones}`),
        h('span.t-small.t-muted.grow', null, `Reach ${m.hub.range} cells. Serving ${m.hub.serving} building${m.hub.serving === 1 ? '' : 's'}: fills inputs, empties outputs.`)));
    }
    if (m.port) {
      const p = m.port;
      for (const kind of ['construction', 'logistic'] as const) {
        const b = p.bots[kind];
        const set = (n: number | null) => ui.dispatch({ type: 'portTarget', uid: m.uid, kind, n });
        out.push(this.row(kind === 'construction' ? 'Builders' : 'Carriers',
          slot(ui, { id: `${kind}_bot`, count: b.owned, size: 'c' }),
          h('span.t-small.grow', null, `${b.docked} docked, ${b.flying} out. Keeps ${b.target}${b.custom ? '' : ' (default)'} of ${b.slots}. Charge ${Math.round(b.charge * 100)}%`),
          h('button.btn.ib.s24', { onclick: () => set(Math.max(0, b.target - 1)), 'data-tip': 't', 'data-tt': 'Keep one fewer' }, '-'),
          h('button.btn.ib.s24', { onclick: () => set(Math.min(b.slots, b.target + 1)), 'data-tip': 't', 'data-tt': 'Keep one more' }, '+'),
          b.custom ? h('button.btn.s24', { onclick: () => set(null), 'data-tip': 't', 'data-tt': 'Back to the default' }, 'Reset') : null));
      }
      out.push(h('div.t-small.t-muted', null, `Pads ${p.charging}/${p.pads} charging${p.queue > 0 ? `, ${p.queue} waiting` : ''}. Logistics reach ${p.logRange}, construction reach ${p.conRange} cells.`
        + (p.network ? ` Network: ${p.network.ports} roboport${p.network.ports === 1 ? '' : 's'}.` : '')));
    }
    if (m.crate) {
      const c = m.crate;
      if (d.bot === 'request') out.push(...this.filterRow(m, 'Requests', 'Pick the item robots bring here.'));
      else out.push(...this.filterRow(m, 'Stores', 'Takes anything robots drop off (no filter).'));
      out.push(h('div.t-small.t-muted', null, !c.on ? 'Research Construction Bots to put robots to work here.'
        : c.covered ? `In a Roboport network: ${c.lbots} logistic robot${c.lbots === 1 ? '' : 's'} ready${c.inbound > 0 ? `, ${c.inbound} on the way` : ''}.`
          : 'Outside every Roboport network: build one within reach.'));
    }
    if (m.served) {
      const hub = ui.api.world.state.buildings.find((b) => b.uid === m.served);
      out.push(h('div.t-small', { style: 'color:var(--violet-300)' },
        hub ? `Served by a ${ui.api.db.buildings.get(hub.id)?.name ?? 'Drone Hub'}: drones fill and empty it.` : 'Served by a Roboport network: robots fill and empty it.'));
    }
    if (m.decon) {
      const b = ui.api.world.state.buildings.find((x) => x.uid === m.uid);
      out.push(this.row('Marked', h('span.t-small.t-bad.grow', null, 'Construction robots will take it down.'),
        b ? h('button.btn', { onclick: () => ui.dispatch({ type: 'deconCancel', x1: b.cx, z1: b.cz, x2: b.cx, z2: b.cz }) }, 'Unmark') : null));
    }
    return out;
  }

  /** Market (Requests.sell): what the backpack holds that sells, with the price now (trader bonus included). */
  private marketRows(): Child[] {
    const ui = this.ui;
    const w = ui.api.world;
    const ents = Object.entries(w.state.player.bag).filter(([id, n]) => n > 0 && sellPrice(w, id, 1) > 0);
    const out: Child[] = [this.row('Sols', h('span.t-strong', null, fmtCount(w.state.player.sols)))];
    if (ents.length === 0) out.push(h('div.empty', null, 'Nothing in your pack sells here. Traders buy goods with a value.'));
    for (const [id, n] of ents.slice(0, 12)) {
      out.push(this.row(ui.L.name(id), slot(ui, { id, count: n, size: 'c' }),
        h('span.t-small.t-muted.grow', null, `${sellPrice(w, id, 1)} each`),
        h('button.btn.s24', { onclick: () => ui.dispatch({ type: 'sell', item: id, n: 1 }) }, 'Sell 1'),
        h('button.btn.s24', { onclick: () => ui.dispatch({ type: 'sell', item: id, n }) }, `Sell all (${sellPrice(w, id, n)})`)));
    }
    return out;
  }

  /** Turrets, towers, mines and domes (Defenses: the Defense / Ammo / Pool attributes) and the Mech Bay's hangar. */
  private combatRows(m: MachineInfo, d: BuildingDef): Child[] {
    const ui = this.ui;
    const out: Child[] = [];
    const dv = ui.api.combat.defense(m.uid);
    if (dv) {
      const TEXT: Record<string, [string, string]> = {
        ready: ['Ready', 'var(--ok)'], no_power: ['No power', 'var(--bad)'], no_ammo: ['Out of ammo', 'var(--bad)'],
        no_battery: ['Needs a battery to re-arm', 'var(--warn)'], spent: ['Spent', 'var(--warn)'],
      };
      const [t, c] = m.id === 'watchtower' ? (m.status === 'no_worker' ? ['Needs a guard', 'var(--warn)'] : ['On watch', 'var(--ok)'])
        : TEXT[dv.attr] ?? [dv.attr, 'var(--text-muted)'];
      out.push(this.row('Defence', h('span.t-strong', { style: `color:${c}` }, t),
        dv.spent && dv.rearmIn ? h('span.t-small.t-muted', null, `re-arms in ${dv.rearmIn} s`) : null));
      if (m.id === 'watchtower') {
        out.push(h('div.t-small.t-muted', null, 'A guard in the tower shoots the nearest raider or beast within 90 studs every 1.5 s. Assign a worker below.'));
      }
      if (dv.ammoItem) {
        out.push(this.row(dv.ammoItem === 'battery' ? 'Re-arm' : 'Ammo', slot(ui, { id: dv.ammoItem, count: dv.ammo ?? 0, size: 'c' }),
          h('span.t-small.t-muted.grow', null, dv.ammoItem === 'battery' ? 'A battery re-arms it after it fires.' : 'Inserters and drones load it; it also draws from the Storehouse.'),
          dv.spent ? h('button.btn.s24', { onclick: () => ui.dispatch({ type: 'rearm', uid: m.uid }) }, 'Re-arm') : null));
      }
      if (dv.max !== undefined && dv.max > 0) {
        out.push(this.row('Shield', h('div.pbar.pow.grow', null, h('i', { style: `width:${clamp((dv.pool ?? 0) / dv.max, 0, 1) * 100}%` })),
          h('span.num', null, `${dv.pool ?? 0} / ${dv.max}`), h('span.t-small.t-muted', null, dv.on ? 'up' : 'down')));
      }
    }
    const hv = m.id === 'mech_bay' ? ui.api.combat.hangar(m.uid) : undefined;
    if (hv) {
      out.push(h('div.sect', null, `Hangar · ${hv.list.length} / ${hv.slots}`));
      if (!hv.powered) out.push(h('div.t-small', { style: 'color:var(--warn)' }, 'No power: docked machines do not mend and repairs wait.'));
      for (const e of hv.list) {
        const st = e.out ? 'Out' : e.damaged ? 'Wrecked' : `${Math.round(e.hp * 100)}%`;
        const btns: Child[] = [];
        if (!e.out && !e.damaged) btns.push(h('button.btn.s24.pri', { onclick: () => ui.dispatch({ type: 'deploy', bay: m.uid, vehicle: e.id, index: e.index }) }, 'Deploy'));
        if (e.out) btns.push(h('button.btn.s24', { onclick: () => ui.dispatch({ type: 'recall', vid: e.out }) }, 'Recall'));
        if (e.damaged) {
          const cost = h('div.chips');
          for (const [id, n] of Object.entries(e.repair ?? {})) {
            const have = ui.api.view.available(id);
            cost.appendChild(h('span.chip', { 'data-tip': `item:${id}` }, h('img', { src: ui.iconUrl(id, 20), alt: '' }), h(`span.num${have < n ? '.t-bad' : ''}`, null, fmtCount(n))));
          }
          btns.push(cost, h('button.btn.s24', { onclick: () => ui.dispatch({ type: 'repairMech', bay: m.uid, index: e.index }) }, 'Repair'));
        }
        if (!e.out && !e.damaged && e.hp >= 0.999) btns.push(h('button.btn.s24', { onclick: () => ui.dispatch({ type: 'stowMech', bay: m.uid, index: e.index }) }, 'Stow'));
        out.push(this.row(e.name, slot(ui, { id: e.id, size: 'c' }), h('span.t-small.t-muted.grow', null, st), ...btns));
      }
      for (const [id, n] of Object.entries(hv.ready)) {
        if (hv.list.some((e) => e.id === id && !e.out && !e.damaged)) continue;
        out.push(this.row(ui.L.name(id), slot(ui, { id, count: n, size: 'c' }), h('span.t-small.t-muted.grow', null, 'Built: deploys onto the apron'),
          h('button.btn.s24.pri', { onclick: () => ui.dispatch({ type: 'deploy', bay: m.uid, vehicle: id }) }, 'Deploy')));
      }
      if (hv.list.length === 0 && Object.keys(hv.ready).length === 0) out.push(h('div.empty', null, 'Pick a machine as the recipe to build one here, then deploy it.'));
      out.push(h('div.t-small.t-muted', null, 'Click a machine in the world to board it. In a machine: click fires, Shift+click the second weapon, V its ability, X leaves.'));
    }
    void d;
    return out;
  }

  private workerRow(m: MachineInfo, d: BuildingDef): Child[] {
    const ui = this.ui;
    const chars = ui.api.view.chars().filter((c) => c.recruited && !c.away);
    const w = m.worker;
    const fac = d.facility;
    const name = !w ? 'Nobody' : w === 'villager' ? 'Villager' : ui.api.db.characters.get(w)?.name ?? w;
    const free = ui.api.world.state.villagers - ui.api.world.state.buildings.filter((b) => b.worker === 'villager').length;
    const pick = h('button.btn', { 'data-pop': '1', onclick: (e: MouseEvent) => {
      this.closePop();
      const list = h('div.dlist');
      const opt = (label: string, who: string | null, sub: string) => list.appendChild(h('div.slotrow', {
        style: 'cursor:pointer', onclick: () => {
          ui.dispatch({ type: 'assign', who: who ?? (w ?? 'villager'), uid: who ? m.uid : null });
          this.closePop();
        },
      }, icon('person', 20), h('div.grow', null, h('div.t-strong', null, label), h('div.t-small.t-muted', null, sub))));
      if (w) opt('Unassign', null, 'Leave the building unstaffed.');
      if (free > 0 || w === 'villager') opt('Villager', 'villager', `+10% speed · ${Math.max(0, free)} free`);
      for (const c of chars) {
        const def = ui.api.db.characters.get(c.id);
        const bonus = fac ? def?.facilities[fac] : undefined;
        opt(def?.name ?? c.id, c.id, `${def?.title ?? ''} · level ${c.lvl}${bonus ? ` · +${Math.round(bonus * 100)}% here` : ''}${c.at && c.at !== m.uid ? ' · busy elsewhere' : ''}`);
      }
      if (!list.childElementCount) list.appendChild(h('div.empty', null, 'No one is free. Villagers and characters join through the story.'));
      const pop = h('div.pop', null, h('div.wf', null, h('div.wi', null, h('span.t-h2', null, 'Assign a worker'), h('div', { style: 'max-height:260px;overflow:auto' }, list))));
      this.win.root.appendChild(pop);
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      const wr = this.win.root.getBoundingClientRect();
      pop.style.left = `${Math.round((r.left - wr.left) / ui.scale)}px`;
      pop.style.top = `${Math.round((r.bottom - wr.top) / ui.scale + 4)}px`;
      pop.style.width = '360px';
      this.pop = pop;
    } }, icon('person', 16), 'Assign');
    const ws = slot(ui, { size: 'b', raised: true, tip: 't', attrs: { 'data-tt': name } });
    ws.appendChild(h('span', { style: 'position:absolute;left:14px;top:14px;color:var(--text-muted)' }, icon('person', 24)));
    if (w) (ws.lastChild as HTMLElement).style.color = 'var(--text-strong)';
    return [this.row('Worker', ws, h('div.grow.col', { style: 'gap:0' },
      h('span.t-strong', null, name), h('span.t-small.t-muted', null, w ? 'Adds the facility bonus to speed.' : 'Optional: a worker adds speed.')), pick)];
  }

  private governorRow(m: MachineInfo): Child[] {
    const ui = this.ui;
    const on = !!m.limit;
    const field = h<HTMLInputElement>('input.field.n', { type: 'number', min: '1', value: String(m.limit?.n ?? 100), style: 'width:80px' });
    const apply = () => ui.dispatch({ type: 'setLimit', uid: m.uid, n: Math.max(1, Number(field.value) || 1) });
    field.addEventListener('change', apply);
    const sw = h(`div.sw${on ? '.on' : ''}`, { role: 'switch', 'aria-checked': String(on), tabindex: '0', onclick: () => {
      if (on) ui.dispatch({ type: 'setLimit', uid: m.uid, n: null });
      else apply();
    } });
    return [this.row('Governor', sw, h('span.t-small.grow', null, 'Run while the store holds fewer than'), field)];
  }

  private upgradeRow(m: MachineInfo, d: BuildingDef): Child[] {
    const ui = this.ui;
    if (d.maxLevel <= 1) return [];
    if (!m.upgrade) return [h('div.row.t-small.t-muted', null, icon('upgrade', 16), `At its highest level (${m.lvl}).`)];
    const cost = h('div.chips');
    let short: string | undefined;
    for (const [id, n] of Object.entries(m.upgrade)) {
      const have = ui.api.view.available(id);
      if (have < n && !short) short = ui.L.name(id);
      cost.appendChild(h('span.chip', { 'data-tip': `item:${id}` }, h('img', { src: ui.iconUrl(id, 24), alt: '' }), h(`span.num${have < n ? '.t-bad' : ''}`, null, fmtCount(n))));
    }
    const btn = h<HTMLButtonElement>('button.btn.pri', {
      onclick: () => ui.dispatch({ type: 'upgrade', uid: m.uid }),
      'data-tip': 't', 'data-tt': `Upgrade to level ${m.lvl + 1}`, 'data-tb': short ? `Missing ${short}.` : 'Each level adds 25% speed.',
    }, icon('upgrade', 16), `Upgrade to level ${m.lvl + 1}`);
    if (short) btn.classList.add('dis');
    return [h('div.divider'), h('div.mrow', null, btn, cost)];
  }

  update(force: boolean): void {
    const ui = this.ui;
    this.pack.update(force);
    const uid = this.uid;
    const m = uid ? ui.api.view.machine(uid) : undefined;
    if (!m) {
      this.win.close(true);
      return;
    }
    const d = ui.api.db.buildings.get(m.id)!;
    const gs = ui.guide?.step;
    const gcur = gs?.plan?.find((x) => !x.done);
    const gfind = (gcur ?? gs)?.find as { building?: string } | undefined;
    const gact = (gcur ?? gs)?.act as { uid?: string } | undefined;
    const guideHere = gs && (gact?.uid === uid || gfind?.building === m.id) ? { text: gcur?.text ?? gs.title, how: gcur?.how ?? gs.how } : undefined;
    const key = JSON.stringify([m, Math.round(m.progress * 40), ui.techView().progress[ui.api.world.state.research.current ?? ''], ui.scale,
      ui.api.world.state.player.bag, d.kind === 'lab' ? ui.api.world.state.research.current : 0, guideHere, ui.api.combat.defense(m.uid),
      m.id === 'mech_bay' ? ui.api.combat.hangar(m.uid) : 0, ui.api.world.state.buildings.find((b) => b.uid === uid)?.project,
      d.id === 'launch_pad' || d.id === 'shipping_dock' ? ui.api.world.state.tick >> 3 : 0]);
    if (!this.memo.changed(key) && !force) return;
    this.win.setTitle(m.name, `${ui.L.kindLabel(d.kind)} · ${d.size[0]} × ${d.size[1]}`);
    clear(this.pips);
    if (d.maxLevel > 1) for (let i = 1; i <= d.maxLevel; i++) this.pips.appendChild(h(`i${i <= m.lvl ? '.on' : ''}`));
    this.pips.dataset.tip = 't';
    this.pips.dataset.tt = `Level ${m.lvl} of ${d.maxLevel}`;
    this.pill.replaceChildren(d.kind === 'block' ? '' : statusPill(m.status, m.kind, !!m.recipe, m.note));
    const rows: Child[] = [];
    // the Guide's step when it is about this building
    if (guideHere) rows.push(h('div.hb-tip', { 'data-guide': 'machine' }, h('span.t-cap', { style: 'color:var(--dawnwater);display:block' }, 'Guide'),
      h('span.t-strong', null, guideHere.text), h('div.t-small', null, guideHere.how)));
    switch (d.kind) {
      case 'machine': rows.push(...this.machineRows(m, d)); break;
      case 'extractor': rows.push(...this.extractorRows(m, d)); break;
      case 'lab': rows.push(...this.labRows(m, d)); break;
      case 'generator': rows.push(...this.generatorRows(m, d)); break;
      case 'chest': rows.push(...this.chestRows(m, d)); break;
      case 'inserter': {
        const from = m.arm?.from ? ui.api.db.buildings.get(m.arm.from)?.name ?? m.arm.from : 'nothing';
        const to = m.arm?.to ? ui.api.db.buildings.get(m.arm.to)?.name ?? m.arm.to : 'nothing';
        rows.push(this.row('Moves', h('span.t-strong', null, from), icon('arrowR', 16, 't-muted'), h('span.t-strong', null, to)));
        rows.push(this.row('Holding', m.item ? slot(ui, { id: m.item, size: 'c' }) : h('span.t-small.t-muted', null, 'Nothing')));
        rows.push(...this.filterRow(m, 'Filter', 'Moves anything the target takes.'));
        break;
      }
      case 'splitter':
        rows.push(...this.filterRow(m, 'Filter', 'Splits evenly. With a filter, that item goes straight on.'));
        break;
      case 'unloader':
        rows.push(...this.filterRow(m, 'Filter', 'Needs a filter to unload from the storehouse.'));
        break;
      case 'belt':
      case 'underground':
        rows.push(this.row('Carrying', m.item ? slot(ui, { id: m.item, size: 'c' }) : h('span.t-small.t-muted', null, 'Nothing')));
        rows.push(h('div.t-small.t-muted', null, `Moves ${fmtDec(ui.api.db.hz / (d.ticks ?? 2), 2)} items per second.`));
        break;
      default: {
        const it = ui.L.item(m.id);
        rows.push(h('div.t-body', null, it?.desc ?? d.desc ?? ''));
      }
    }
    rows.push(...buildingJourneyRows(ui, m.id, m.uid));
    rows.push(...this.logisticsRows(m, d));
    rows.push(...this.combatRows(m, d));
    if (m.id === 'market') rows.push(...this.marketRows());
    if (m.power.need > 0) {
      const sat = m.power.sat;
      const [nv, nunit] = fmtPower(m.power.need);
      const [uv] = fmtPower(m.power.need * sat);
      rows.push(this.row('Power', icon(sat >= 1 ? 'bolt' : sat > 0 ? 'boltHalf' : 'boltOff', 16, sat >= 1 ? '' : sat > 0 ? 't-warn' : 't-bad'),
        h(`div.pbar.pow.grow${sat >= 1 ? '' : sat >= 0.5 ? '.warn' : '.bad'}`, null, h('i', { style: `width:${clamp(sat, 0, 1) * 100}%` })),
        h('span', null, nu(uv), h('span.unit', null, ' / '), nu(nv, nunit))));
    }
    if (d.worker) rows.push(...this.workerRow(m, d));
    if ((d.kind === 'machine' || d.kind === 'extractor') && ui.api.world.state.story.flags['stock_governor'] === undefined) {
      // governor appears once Relay Logic is researched (the sim checks the flag on setLimit)
      const flag = Object.keys(ui.api.world.state.research.done).some((t) => ui.api.db.techs.get(t)?.unlocks.flags?.includes('stock_governor'));
      if (flag) rows.push(...this.governorRow(m));
    }
    rows.push(...this.upgradeRow(m, d));
    const acts = h('div.row', { style: 'margin-top:4px' });
    if (d.size[0] === d.size[1] && d.kind !== 'storehouse') {
      acts.appendChild(h('button.btn', { onclick: () => ui.dispatch({ type: 'rotate', uid: m.uid }), 'data-tip': 't', 'data-tt': 'Rotate', 'data-hint': 'R: rotate' }, icon('rotate', 16), 'Rotate'));
    }
    acts.appendChild(h('div.grow'));
    if (!d.protected && d.kind !== 'storehouse') {
      acts.appendChild(h('button.btn.dan', {
        onclick: () => {
          if (ui.dispatch({ type: 'remove', uid: m.uid })) this.win.close(true);
        },
        'data-tip': 't', 'data-tt': 'Pick up', 'data-tb': 'The building and everything in it go back to your backpack.', 'data-hint': 'Right-click: remove in the world',
      }, icon('deconstruct', 16), 'Pick up'));
    }
    rows.push(acts);
    this.rows.replaceChildren(...(rows.flat(4).filter(Boolean) as Node[]));
  }
}

export type { RecipeDef };
