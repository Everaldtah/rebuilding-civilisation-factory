// The Storehouse (ART_DIRECTION 5.11): the Pack on the left, the Dawnhold store on the right with group tabs, a search
// that is always visible, a dense table (stock and net rate per minute) or a grid. Clicks move stacks between the two
// through the sim's storePut / storeTake commands; "Store all" is the window's one primary action.
import { clear, fmtCount, h, Memo, setText } from '../dom';
import { CRAFT_GROUPS, type CraftGroup } from '../lookup';
import { slot } from '../slots';
import { icon } from '../svg';
import { Panel } from '../win';
import { PackPanel } from './inventory';
import type { Ui } from '../index';

export class StorehouseWindow extends Panel {
  private pack: PackPanel;
  private tabs = h('div.tabs');
  private label = h('div.t-cap');
  private search = h<HTMLInputElement>('input.field', { placeholder: 'Search the store', type: 'search', spellcheck: 'false' });
  private viewBtn = h('button.btn.ib', { 'data-tip': 't', 'data-tt': 'Table view' });
  private body = h('div');
  private foot = h('span.t-small.t-muted');
  private group: CraftGroup | 'all' = 'all';
  private table = true;
  private memo = new Memo();

  constructor(ui: Ui) {
    super(ui, { id: 'storehouse', title: 'Storehouse', width: 1036, height: 720 });
    this.pack = new PackPanel(ui, {
      onItem: (id, e) => {
        if (e.altKey) {
          ui.assignShortcut(id);
          return;
        }
        const have = ui.api.world.state.player.bag[id] ?? 0;
        const st = ui.L.item(id)?.stack ?? 100;
        ui.dispatch({ type: 'storePut', item: id, n: e.shiftKey ? have : Math.min(have, st) });
      },
      hint: () => 'Click: store a stack|Shift+click: store all|Alt+click: to the quickbar',
    });
    const all = h('div.tab', { 'data-g': 'all', 'data-tip': 't', 'data-tt': 'Everything', style: 'width:48px', onclick: () => this.setGroup('all') }, icon('grid', 22));
    this.tabs.appendChild(all);
    for (const g of CRAFT_GROUPS) {
      this.tabs.appendChild(h('div.tab', { 'data-g': g.id, 'data-tip': 't', 'data-tt': g.name, style: 'width:48px', onclick: () => this.setGroup(g.id) }, icon(g.icon, 22)));
    }
    this.viewBtn.addEventListener('click', () => {
      this.table = !this.table;
      this.update(true);
    });
    this.search.addEventListener('input', () => this.update(true));
    const storeAll = h('button.btn.pri', {
      'data-tip': 't', 'data-tt': 'Store all', 'data-tb': 'Moves everything storable from your backpack into the store (tools, gear and buildings stay with you).',
      onclick: () => {
        const sh = ui.api.world.state.buildings.find((b) => b.id === 'storehouse');
        if (sh) ui.dispatch({ type: 'insert', uid: sh.uid });
      },
    }, icon('insert', 16), 'Store all');
    const right = h('div.panel', { style: 'width:500px;flex:none' },
      h('div.band', null, h('span.t-cap', null, 'Store'), h('div.search.grow', null, icon('search', 14), this.search), this.viewBtn),
      this.tabs, this.label,
      h('div.well.list', { style: 'flex:1;overflow:auto;min-height:0' }, this.body),
      h('div.row', null, this.foot, h('div.grow'), storeAll));
    this.win.body.append(this.pack.el, right);
    this.win.onClose = () => {
      ui.closePanel('storehouse');
      if (ui.api.selected() && ui.api.world.state.buildings.find((b) => b.uid === ui.api.selected())?.id === 'storehouse') ui.api.select(undefined);
    };
    this.setGroup('all');
  }

  show(): void {
    this.win.open();
    this.update(true);
    window.setTimeout(() => this.search.focus({ preventScroll: true }), 0);
  }

  private setGroup(g: CraftGroup | 'all'): void {
    this.group = g;
    for (const t of this.tabs.children) t.classList.toggle('on', (t as HTMLElement).dataset.g === g);
    setText(this.label, g === 'all' ? 'Everything' : CRAFT_GROUPS.find((x) => x.id === g)?.name ?? '');
    this.update(true);
  }

  private take(id: string, e: MouseEvent): void {
    const ui = this.ui;
    if (e.altKey) {
      ui.assignShortcut(id);
      return;
    }
    const have = ui.storeCount(id);
    const st = ui.L.item(id)?.stack ?? 100;
    ui.dispatch({ type: 'storeTake', item: id, n: e.shiftKey ? have : Math.min(have, st) });
  }

  update(force: boolean): void {
    const ui = this.ui;
    this.pack.update(force);
    const store = ui.api.view.store();
    const q = this.search.value.trim().toLowerCase();
    const stats = ui.api.view.stats();
    const key = `${JSON.stringify(store)}|${q}|${this.group}|${this.table}|${JSON.stringify(stats.prod)}|${JSON.stringify(stats.cons)}|${ui.scale}`;
    if (!this.memo.changed(key) && !force) return;
    this.viewBtn.replaceChildren(icon(this.table ? 'grid' : 'list', 16));
    this.viewBtn.dataset.tt = this.table ? 'Grid view' : 'Table view';
    const L = ui.L;
    let ids = Object.keys(store).filter((id) => (store[id] ?? 0) > 0);
    if (this.group !== 'all') ids = ids.filter((id) => L.group(id) === this.group);
    if (q) ids = ids.filter((id) => L.name(id).toLowerCase().includes(q));
    ids.sort((a, b) => (L.item(a)?.idx ?? 0) - (L.item(b)?.idx ?? 0));
    clear(this.body);
    const hint = 'Click: take a stack|Shift+click: take all|Alt+click: to the quickbar';
    if (!ids.length) {
      this.body.appendChild(h('div.empty', null, q ? 'Nothing in the store matches.' : 'The store is empty. Science kits you craft go straight here.'));
    } else if (this.table) {
      const tbl = h('div.tbl', null, h('div.th.t-cap', null, h('span', { style: 'width:24px' }), h('span.grow', null, 'Item'),
        h('span.c-num', null, 'Stock'), h('span.c-num', null, 'Per min')));
      for (const id of ids) {
        const net = (stats.prod[id] ?? 0) - (stats.cons[id] ?? 0);
        const rate = net === 0 ? h('span.num.t-faint', null, '–') : h(`span.num.${net > 0 ? 't-ok' : 't-bad'}`, null, `${net > 0 ? '+' : '−'}${fmtCount(Math.abs(Math.round(net)))}`);
        const row = h('div.tr', { 'data-tip': `item:${id}`, 'data-hint': hint, onclick: (e: MouseEvent) => this.take(id, e) },
          h('img', { src: ui.iconUrl(id, 24), alt: '' }), h('span.grow.ell', null, L.name(id)),
          h('span.c-num.num', null, fmtCount(store[id] ?? 0)), h('span.c-num', null, rate));
        tbl.appendChild(row);
      }
      this.body.appendChild(tbl);
    } else {
      const grid = h('div.grid', { style: 'grid-template-columns:repeat(10,44px)' });
      for (const id of ids) grid.appendChild(slot(ui, { id, count: store[id] ?? 0, hint, drag: id, onClick: (e) => this.take(id, e) }));
      this.body.appendChild(grid);
    }
    const total = Object.values(store).reduce((a, b) => a + b, 0);
    setText(this.foot, `${Object.keys(store).length} kinds · ${fmtCount(total)} items`);
  }
}
