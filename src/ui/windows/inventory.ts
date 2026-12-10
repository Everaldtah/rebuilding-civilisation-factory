// Inventory and crafting (ART_DIRECTION 5.9): the Pack (backpack stacks, search, sort) on the left, hand crafting on
// the right (group tabs, recipe grid with craftable counts, the craft queue). The Pack panel is shared with the
// machine and storehouse windows, which give its slots their own click actions.
import type { RecipeDef } from '../../data/types';
import { clear, fmtCount, h, Memo, setText } from '../dom';
import { CRAFT_GROUPS, type CraftGroup } from '../lookup';
import { slot } from '../slots';
import { icon } from '../svg';
import { Panel } from '../win';
import type { Ui } from '../index';

const GRID_SLOTS = 100;
type SortMode = 'group' | 'name' | 'count';
const SORT_LABEL: Record<SortMode, string> = { group: 'Sort by group', name: 'Sort by name', count: 'Sort by amount' };

export interface PackOpts {
  /** slot click (shift / ctrl / alt in the event) */
  onItem: (id: string, e: MouseEvent) => void;
  /** key hints for an item's tooltip */
  hint: (id: string) => string;
  /** highlight items (e.g. what a machine accepts) */
  accent?: (id: string) => boolean;
}

export class PackPanel {
  readonly el: HTMLElement;
  private grid = h('div.grid.packgrid');
  private search = h<HTMLInputElement>('input.field', { placeholder: 'Search the pack', type: 'search', spellcheck: 'false' });
  private sortBtn = h('button.btn.ib', { 'data-tip': 't', 'data-tt': SORT_LABEL.group });
  private foot = h('div.row.t-small.t-muted');
  private sort: SortMode = 'group';
  private memo = new Memo();

  constructor(private readonly ui: Ui, private readonly opts: PackOpts) {
    this.sortBtn.appendChild(icon('sort', 16));
    this.sortBtn.addEventListener('click', () => {
      this.sort = this.sort === 'group' ? 'name' : this.sort === 'name' ? 'count' : 'group';
      this.sortBtn.dataset.tt = SORT_LABEL[this.sort];
      this.update(true);
    });
    this.search.addEventListener('input', () => this.update(true));
    this.el = h('div.panel.pack', null,
      h('div.band', null, h('span.t-cap', null, 'Pack'), h('div.search.grow', null, icon('search', 14), this.search), this.sortBtn),
      h('div.well', { style: 'overflow:auto;flex:1;min-height:0' }, this.grid),
      this.foot);
  }

  update(force: boolean): void {
    const ui = this.ui;
    const bag = ui.api.view.bag();
    const q = this.search.value.trim().toLowerCase();
    const key = `${JSON.stringify(bag)}|${q}|${this.sort}|${ui.scale}`;
    if (!this.memo.changed(key) && !force) return;
    const L = ui.L;
    let ids = Object.keys(bag.items).filter((id) => (bag.items[id] ?? 0) > 0);
    if (q) ids = ids.filter((id) => L.name(id).toLowerCase().includes(q));
    const gi = (id: string) => CRAFT_GROUPS.findIndex((g) => g.id === L.group(id));
    ids.sort((a, b) => {
      if (this.sort === 'count') return (bag.items[b] ?? 0) - (bag.items[a] ?? 0) || L.name(a).localeCompare(L.name(b));
      if (this.sort === 'group') return gi(a) - gi(b) || (L.item(a)?.idx ?? 0) - (L.item(b)?.idx ?? 0);
      return L.name(a).localeCompare(L.name(b));
    });
    const stacks: [string, number][] = [];
    for (const id of ids) {
      let n = bag.items[id] ?? 0;
      const st = Math.max(1, L.item(id)?.stack ?? 100);
      while (n > 0) {
        stacks.push([id, Math.min(n, st)]);
        n -= st;
      }
    }
    clear(this.grid);
    const total = Math.max(GRID_SLOTS, stacks.length);
    for (let i = 0; i < total; i++) {
      const s = stacks[i];
      if (s) {
        const [id, n] = s;
        this.grid.appendChild(slot(ui, {
          id, count: n, drag: id, hint: this.opts.hint(id), sel: this.opts.accent?.(id) ?? false,
          onClick: (e) => this.opts.onItem(id, e),
        }));
      } else if (i < bag.slots && !q) {
        this.grid.appendChild(slot(ui, {}));
      } else if (!q) {
        this.grid.appendChild(slot(ui, { closed: true, tip: 't', attrs: { 'data-tt': 'Locked slot', 'data-tb': 'A satchel and research add backpack slots.' } }));
      }
    }
    clear(this.foot);
    this.foot.append(icon('bag', 14), h('span', null, 'Backpack '), h('span.num', null, `${bag.used} / ${bag.slots}`), h('span', null, ' slots'),
      h('div.grow'), icon('sunrise', 14), h('span', null, 'Sols '), h('span.num', null, fmtCount(ui.api.world.state.player.sols)));
  }
}

/** The craft queue strip (repeated at the bottom of the crafting panel). */
export function queueStrip(ui: Ui, host: HTMLElement): void {
  const q = ui.api.view.craftQueue();
  clear(host);
  if (!q.length) {
    host.appendChild(h('span.t-small.t-muted', null, 'Nothing queued. Click a recipe to craft it.'));
    return;
  }
  q.slice(0, 11).forEach((e, i) => {
    const r = ui.api.db.recipes.get(e.recipe);
    host.appendChild(slot(ui, {
      id: r ? ui.L.mainOut(r) : e.recipe, size: 'c', count: e.n, tip: `recipe:${e.recipe}`, progress: i === 0 ? e.t / e.time : undefined,
      hint: 'Right-click: cancel (refunds the ingredients)', onContext: () => ui.dispatch({ type: 'cancelCraft', index: i }),
    }));
  });
  if (q.length > 11) host.appendChild(h('span.num.t-muted', null, `+${q.length - 11}`));
}

export class InventoryWindow extends Panel {
  private pack: PackPanel;
  private tabs = h('div.tabs');
  private label = h('div.t-cap');
  private grid = h('div.grid.recgrid');
  private queue = h('div.qstrip');
  private group: CraftGroup = 'raw';
  private memo = new Memo();
  private qmemo = new Memo();
  private equip = h('div.row.equip');
  private emem = new Memo();

  constructor(ui: Ui) {
    super(ui, { id: 'inventory', title: 'Inventory', width: 1036, height: 652 });
    this.pack = new PackPanel(ui, {
      onItem: (id, e) => this.packClick(id, e),
      hint: (id) => {
        const parts: string[] = [];
        const it = ui.api.db.items.get(id);
        if (ui.api.db.buildings.has(id)) parts.push('Click: hold to build');
        else if (it?.food || it?.heal) parts.push(it.food ? 'Click: eat' : 'Click: use');
        else if (it?.wear) parts.push(ui.api.combat.view().wear === id ? 'Click: take it off' : 'Click: wear');
        else if (it?.tool?.kind === 'throw') parts.push('X in the world: throw at the cursor');
        parts.push('Shift+click: to the storehouse', 'Alt+click: to the quickbar');
        return parts.join('|');
      },
    });
    for (const g of CRAFT_GROUPS) {
      const t = h('div.tab', { 'data-g': g.id, 'data-tip': 't', 'data-tt': g.name, onclick: () => this.setGroup(g.id) }, icon(g.icon, 24));
      this.tabs.appendChild(t);
    }
    const craft = h('div.panel', { style: 'width:500px;flex:none' },
      h('div.band', null, h('span.t-cap', null, 'Crafting')),
      this.tabs,
      this.label,
      h('div.well', { style: 'flex:1;overflow:auto;min-height:0' }, this.grid),
      h('div.sect', null, 'Crafting queue'),
      this.queue);
    // equipment: the weapon a swing uses (the best one carried) and the worn outfit
    this.pack.el.insertBefore(this.equip, this.pack.el.lastChild);
    this.win.body.append(this.pack.el, craft);
    this.win.onClose = () => ui.closePanel('inventory');
    this.setGroup('raw');
  }

  show(craftFirst: boolean): void {
    void craftFirst;
    this.win.open();
    this.update(true);
  }

  private setGroup(g: CraftGroup): void {
    this.group = g;
    for (const t of this.tabs.children) t.classList.toggle('on', (t as HTMLElement).dataset.g === g);
    setText(this.label, CRAFT_GROUPS.find((x) => x.id === g)?.name ?? '');
    this.update(true);
  }

  private packClick(id: string, e: MouseEvent): void {
    const ui = this.ui;
    if (e.altKey) {
      ui.assignShortcut(id);
      return;
    }
    if (e.shiftKey) {
      ui.dispatch({ type: 'storePut', item: id, n: ui.api.world.state.player.bag[id] ?? 0 });
      return;
    }
    if (ui.api.db.buildings.has(id)) {
      ui.api.setTool(id);
      this.win.close(true);
      return;
    }
    const it = ui.api.db.items.get(id);
    if (it && (it.food || it.heal) && ui.api.combat.view().on) ui.dispatch({ type: 'use', item: id });
    else if (it?.wear && ui.api.combat.view().on) ui.dispatch({ type: 'wear', item: ui.api.combat.view().wear === id ? null : id });
  }

  private equipRow(): void {
    const ui = this.ui;
    const v = ui.api.combat.view();
    const key = JSON.stringify([v.on, v.weapon, Math.round(v.weaponDmg), v.wear, v.armor, ui.scale]);
    if (!this.emem.changed(key)) return;
    if (!v.on) {
      this.equip.replaceChildren();
      return;
    }
    const L = ui.L;
    const wslot = slot(ui, v.weapon ? { id: v.weapon, size: 'c', hint: 'The best weapon in your backpack is used for every swing.' } : { size: 'c', tip: 't', attrs: { 'data-tt': 'Fists', 'data-tb': 'Craft a spear, an axe or a sword: the best one carried is used.' } });
    const aslot = slot(ui, v.wear ? { id: v.wear, size: 'c', hint: 'Click: take it off', onClick: () => ui.dispatch({ type: 'wear', item: null }) }
      : { size: 'c', tip: 't', attrs: { 'data-tt': 'No outfit', 'data-tb': 'Click hide wraps or armour in the pack to wear it.' } });
    this.equip.replaceChildren(
      h('span.t-cap', null, 'Weapon'), wslot, h('span.t-small.t-muted', null, v.weapon ? `${L.name(v.weapon)} · ${Math.round(v.weaponDmg)}` : `Fists · ${Math.round(v.weaponDmg)}`),
      h('div.grow'),
      h('span.t-cap', null, 'Outfit'), aslot, h('span.t-small.t-muted', null, v.wear ? `${L.name(v.wear)} · ${Math.round(v.armor * 100)}%` : 'None'));
  }

  /** hand recipes in a group: unlocked ones, then locked ones whose technology is revealed */
  private recipes(g: CraftGroup): { r: RecipeDef; open: boolean }[] {
    const ui = this.ui;
    const L = ui.L;
    const tv = ui.techView();
    const out: { r: RecipeDef; open: boolean }[] = [];
    for (const r of ui.api.db.recipes.values()) {
      if (!r.cats.includes('hand') || L.group(L.mainOut(r)) !== g) continue;
      const open = ui.recipeUnlocked(r);
      if (!open) {
        const t = ui.api.db.recipeTech[r.id];
        if (!t || !tv.states[t] || tv.states[t] === 'hidden') continue;
      }
      out.push({ r, open });
    }
    const arc = (r: RecipeDef) => L.item(L.mainOut(r))?.arc ?? 99;
    out.sort((a, b) => Number(b.open) - Number(a.open) || arc(a.r) - arc(b.r));
    return out;
  }

  update(force: boolean): void {
    const ui = this.ui;
    this.pack.update(force);
    if (force) this.emem.reset();
    this.equipRow();
    const q = ui.api.view.craftQueue();
    if (this.qmemo.changed(JSON.stringify(q.map((e) => [e.recipe, e.n, Math.round((e.t / e.time) * 20)]))) || force) queueStrip(ui, this.queue);
    const bag = ui.api.world.state.player.bag;
    const st = ui.api.world.state.stores[ui.api.world.state.player.world] ?? {};
    const key = `${this.group}|${JSON.stringify(bag)}|${JSON.stringify(st)}|${Object.keys(ui.api.world.state.research.done).length}|${ui.scale}`;
    if (!this.memo.changed(key) && !force) return;
    clear(this.grid);
    const list = this.recipes(this.group);
    for (const { r, open } of list) {
      const out = ui.L.mainOut(r);
      const n = open ? ui.craftable(r) : 0;
      this.grid.appendChild(slot(ui, {
        id: out, tip: `recipe:${r.id}`, count: n > 0 ? n : undefined, dim: open && n <= 0, locked: !open, drag: out,
        hint: open ? 'Click: craft 1|Shift+click: craft 5|Ctrl+click: craft all|Alt+click: to the quickbar' : undefined,
        onClick: (e) => {
          if (e.altKey) {
            ui.assignShortcut(out);
            return;
          }
          if (!open) return;
          const k = e.ctrlKey || e.metaKey ? Math.max(1, Math.min(100, ui.craftable(r))) : e.shiftKey ? 5 : 1;
          ui.dispatch({ type: 'craft', recipe: r.id, n: k });
        },
      }));
    }
    if (!list.length) this.grid.appendChild(h('div.empty', { style: 'grid-column:1/-1' }, 'Nothing to craft here yet. Research unlocks more recipes.'));
    // tab badges: how many craftable now per group
    for (const t of this.tabs.children) {
      const g = (t as HTMLElement).dataset.g as CraftGroup;
      const any = this.recipes(g).some(({ r, open }) => open && ui.craftable(r) > 0);
      (t as HTMLElement).style.opacity = any || g === this.group ? '' : '0.6';
    }
  }
}
