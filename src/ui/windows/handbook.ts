// The Handbook (H): every guide entry, searchable. How to play (the source's Guide ACTIONS, with this edition's
// controls), the science walkthroughs, and a reference of every building, item and recipe: what it is, where it comes
// from, what makes it, what uses it, the guide's note for its kind. Links jump between entries.
import type { BuildingDef, ItemDef, RecipeDef } from '../../data/types';
import { extractorFor, makeRecipe } from '../../sim/index';
import { clear, fmtCount, h, Memo } from '../dom';
import { icon } from '../svg';
import { Panel } from '../win';
import { howTos, type HowTo } from '../handbook_text';
import { lineCard } from '../guide';
import type { Ui } from '../index';

type Sect = 'howto' | 'science' | 'buildings' | 'items' | 'recipes';
const SECTS: [Sect, string][] = [['howto', 'How to'], ['science', 'Science'], ['buildings', 'Buildings'], ['items', 'Items'], ['recipes', 'Recipes']];
const MAX_ROWS = 300;

interface Entry {
  sect: Sect;
  id: string;
  name: string;
  /** search text */
  text: string;
  icon?: string;
  later?: boolean;
  arc?: number;
}

export class HandbookWindow extends Panel {
  private sect: Sect = 'howto';
  private search = h<HTMLInputElement>('input.field', { type: 'search', placeholder: 'Search everything', spellcheck: 'false' });
  private seg = h('div.seg');
  private list = h('div.hb-list.well');
  private main = h('div.hb-main');
  private sel: { sect: Sect; id: string } | undefined;
  private entries: Entry[] = [];
  private how: HowTo[] = [];
  private memo = new Memo();

  constructor(ui: Ui) {
    super(ui, { id: 'handbook', title: 'Handbook', width: 1036, height: 680, cls: 'hbwin' });
    this.how = howTos(ui.api.db.data.guide);
    this.index();
    for (const [id, l] of SECTS) this.seg.appendChild(h('button.btn.tog', { 'data-v': id, onclick: () => this.setSect(id) }, l));
    this.search.addEventListener('input', () => this.update(true));
    this.win.body.append(
      h('div.hb-side', null, h('div.search', null, icon('search', 14), this.search), this.seg, this.list),
      this.main);
    this.win.onClose = () => ui.closePanel('handbook');
  }

  private index(): void {
    const db = this.ui.api.db;
    const L = this.ui.L;
    const out: Entry[] = [];
    for (const a of this.how) out.push({ sect: 'howto', id: a.id, name: a.name, text: `${a.name} ${a.steps.join(' ')} ${a.tip}`.toLowerCase(), later: a.later });
    const lines = [...db.data.guide.SCIENCE, ...db.data.guide.LINES.filter((l) => !db.data.guide.SCIENCE.some((s) => s.id === l.id))];
    for (const l of lines) out.push({ sect: 'science', id: l.id, name: l.name, text: `${l.name} ${l.flow} ${l.steps.map((s) => s.text).join(' ')}`.toLowerCase(), icon: l.pack, arc: l.arc });
    for (const b of db.data.buildings) out.push({ sect: 'buildings', id: b.id, name: b.name, text: `${b.name} ${b.desc ?? ''} ${b.kind}`.toLowerCase(), icon: b.id, arc: b.arc });
    for (const it of db.data.items) if (!db.buildings.has(it.id)) out.push({ sect: 'items', id: it.id, name: it.name, text: `${it.name} ${it.desc} ${it.cat}`.toLowerCase(), icon: it.id, arc: it.arc });
    for (const r of db.data.recipes) {
      const name = L.recipeName(r);
      out.push({ sect: 'recipes', id: r.id, name, text: `${name} ${Object.keys(r.ins).map((x) => L.name(x)).join(' ')} ${Object.keys(r.out).map((x) => L.name(x)).join(' ')}`.toLowerCase(), icon: L.mainOut(r) });
    }
    this.entries = out;
  }

  show(arg?: unknown): void {
    if (typeof arg === 'string') {
      const [sect, id] = arg.split(':') as [Sect, string];
      if (id) {
        this.sel = { sect, id };
        this.sect = sect;
      }
    }
    this.win.open();
    this.update(true);
    window.setTimeout(() => this.search.focus({ preventScroll: true }), 0);
  }

  private setSect(s: Sect): void {
    this.sect = s;
    if (this.search.value) this.search.value = '';
    this.update(true);
  }

  open(sect: Sect, id: string): void {
    this.sel = { sect, id };
    this.update(true);
  }

  update(force: boolean): void {
    const q = this.search.value.trim().toLowerCase();
    const key = JSON.stringify([this.sect, q, this.sel, this.ui.api.world.state.arc]);
    if (!this.memo.changed(key) && !force) return;
    for (const b of this.seg.children) b.classList.toggle('on', !q && (b as HTMLElement).dataset.v === this.sect);
    this.renderList(q);
    this.renderMain();
  }

  private renderList(q: string): void {
    const ui = this.ui;
    const words = q.split(/\s+/).filter(Boolean);
    // a search looks through every section; without one the list is the chosen section
    const hits = this.entries.filter((e) => (q ? true : e.sect === this.sect) && words.every((w) => e.text.includes(w)));
    // names that start with the query first
    const order: Sect[] = SECTS.map((x) => x[0]);
    if (q) {
      hits.sort((a, b) => order.indexOf(a.sect) - order.indexOf(b.sect)
        || Number(!a.name.toLowerCase().includes(q)) - Number(!b.name.toLowerCase().includes(q))
        || Number(!a.name.toLowerCase().startsWith(q)) - Number(!b.name.toLowerCase().startsWith(q)));
      if (hits.length && !hits.some((e) => this.sel?.sect === e.sect && this.sel.id === e.id)) {
        const best = [...hits].sort((a, b) => Number(!a.name.toLowerCase().startsWith(q)) - Number(!b.name.toLowerCase().startsWith(q)))[0]!;
        this.sel = { sect: best.sect, id: best.id };
      }
    }
    clear(this.list);
    let lastSect: Sect | undefined;
    if (!this.sel && hits[0]) this.sel = { sect: hits[0].sect, id: hits[0].id };
    for (const e of hits.slice(0, MAX_ROWS)) {
      if (q && e.sect !== lastSect) {
        this.list.appendChild(h('div.hb-grp', null, SECTS.find((s) => s[0] === e.sect)![1]));
        lastSect = e.sect;
      }
      const sel = this.sel?.sect === e.sect && this.sel.id === e.id;
      this.list.appendChild(h(`div.hb-row${sel ? '.sel' : ''}`, { onclick: () => this.open(e.sect, e.id) },
        e.icon ? h('img', { src: ui.iconUrl(e.icon, 24) }) : icon(e.sect === 'howto' ? 'help' : 'flask', 18, 't-muted'),
        h('span.ell', null, e.name),
        e.later ? h('span.pill.later', null, 'Later') : e.arc && e.arc > 1 ? h('span.t-small.t-faint', { style: 'margin-left:auto' }, `Arc ${e.arc}`) : null));
    }
    if (hits.length > MAX_ROWS) this.list.appendChild(h('div.t-small.t-muted', { style: 'padding:6px 8px' }, `${hits.length - MAX_ROWS} more: search to narrow it down`));
    if (!hits.length) this.list.appendChild(h('div.t-small.t-muted', { style: 'padding:10px 8px' }, 'Nothing matches.'));
  }

  private renderMain(): void {
    const m = this.main;
    clear(m);
    const s = this.sel;
    if (!s) return;
    if (s.sect === 'howto') this.howTo(s.id);
    else if (s.sect === 'science') {
      const db = this.ui.api.db;
      const l = [...db.data.guide.SCIENCE, ...db.data.guide.LINES].find((x) => x.id === s.id);
      if (l) m.append(lineCard(this.ui, l));
    } else if (s.sect === 'buildings') this.building(s.id);
    else if (s.sect === 'items') this.item(s.id);
    else this.recipeEntry(s.id);
  }

  private link(sect: Sect, id: string, label: string): HTMLElement {
    return h('span.hb-link', { onclick: () => this.open(sect, id) }, label);
  }

  private itemLink(id: string): HTMLElement {
    const sect: Sect = this.ui.api.db.buildings.has(id) ? 'buildings' : 'items';
    return h('span.row', { style: 'display:inline-flex;gap:4px' }, h('img', { src: this.ui.iconUrl(id, 20), style: 'width:20px;height:20px' }), this.link(sect, id, this.ui.L.name(id)));
  }

  private recipeRow(r: RecipeDef): HTMLElement {
    const ui = this.ui;
    const row = h('div.hb-recipe');
    Object.entries(r.ins).forEach(([id, n], i) => {
      if (i) row.appendChild(h('span.t-muted', null, '+'));
      row.append(h('span.num', null, fmtCount(n)), this.itemLink(id));
    });
    row.append(icon('arrowR', 14, 't-muted'));
    Object.entries(r.out).forEach(([id, n], i) => {
      if (i) row.appendChild(h('span.t-muted', null, '+'));
      row.append(h('span.num', null, fmtCount(n)), this.itemLink(id));
    });
    const where = r.cats.includes('hand') ? 'by hand' : (ui.L.machinesByCat.get(r.cats[0] ?? '') ?? []).map((b) => b.name).slice(0, 3).join(', ');
    row.append(h('span.t-small.t-muted', { style: 'margin-left:auto' }, `${r.time}s · ${where}`));
    const tech = ui.api.db.recipeTech[r.id];
    if (tech && !ui.api.world.state.research.done[tech]) row.append(h('span.pill.later', null, icon('lock', 12), ui.api.db.techs.get(tech)?.name ?? tech));
    return row;
  }

  private howTo(id: string): void {
    const a = this.how.find((x) => x.id === id);
    if (!a) return;
    const m = this.main;
    m.append(h('div.row', null, h('span.t-disp.grow', null, a.name), a.key ? h('span.kc', { style: 'height:22px;font-size:13px;padding:0 6px' }, a.key) : null,
      a.later ? h('span.pill.later', null, 'Later in this edition') : null));
    const ol = h('ol');
    for (const s of a.steps) ol.appendChild(h('li', null, s));
    m.append(ol);
    if (a.tip) m.append(h('div.hb-tip', null, a.tip));
    if (a.later) m.append(h('div.t-small.t-muted', null, 'This part of the original game is not in the Factory Edition yet; the steps are kept so the Handbook covers every guide entry.'));
  }

  private kv(rows: [string, Node | string | undefined][]): HTMLElement {
    const g = h('div.hb-kv');
    for (const [k, v] of rows) if (v !== undefined && v !== '') g.append(h('span.k', null, k), typeof v === 'string' ? h('span', null, v) : v);
    return g;
  }

  private building(id: string): void {
    const ui = this.ui;
    const db = ui.api.db;
    const b = db.buildings.get(id) as BuildingDef | undefined;
    if (!b) return;
    const m = this.main;
    m.append(h('div.row', null, h('img', { src: ui.iconUrl(b.id, 48), style: 'width:48px;height:48px' }),
      h('div.col.grow', { style: 'gap:0' }, h('span.t-disp', null, b.name), h('span.t-small.t-muted', null, `Arc ${b.arc} · ${b.kind}`))));
    if (b.desc) m.append(h('div.t-body', null, b.desc));
    const note = db.data.guide.BUILDING_ID[b.id] ?? db.data.guide.BUILDING[b.kind];
    if (note) m.append(h('div.hb-tip', null, note));
    m.append(this.kv([
      ['Size', `${b.size[0]} x ${b.size[1]} cells`],
      ['Power', b.power ? `${b.power} kW` : undefined],
      ['Worker', b.worker ? `Yes${b.facility ? ` (${db.data.characters.FACILITIES[b.facility] ?? b.facility})` : ''}` : undefined],
      ['Speed', b.speed ? `x${b.speed}` : undefined],
    ]));
    const makes = ui.L.makers.get(b.id) ?? [];
    if (makes.length) {
      m.append(h('div.sect', null, 'Made from'));
      for (const r of makes) m.append(this.recipeRow(r));
    }
    if (b.cats?.length) {
      const rs = db.data.recipes.filter((r) => r.cats.some((c) => b.cats!.includes(c)));
      if (rs.length) {
        m.append(h('div.sect', null, `Recipes it runs (${rs.length})`));
        for (const r of rs.slice(0, 24)) m.append(this.recipeRow(r));
        if (rs.length > 24) m.append(h('div.t-small.t-muted', null, `and ${rs.length - 24} more`));
      }
    }
  }

  private item(id: string): void {
    const ui = this.ui;
    const db = ui.api.db;
    const it = db.items.get(id) as ItemDef | undefined;
    if (!it) return;
    const w = ui.api.world;
    const m = this.main;
    m.append(h('div.row', null, h('img', { src: ui.iconUrl(it.id, 48), style: 'width:48px;height:48px' }),
      h('div.col.grow', { style: 'gap:0' }, h('span.t-disp', null, it.name), h('span.t-small.t-muted', null, `Arc ${it.arc} · ${ui.L.itemCatLabel(it.id)}`))));
    if (it.desc) m.append(h('div.t-body', null, it.desc));
    const src = db.data.guide.SOURCE[it.id];
    const ext = !src && !makeRecipe(w, it.id) ? extractorFor(w, it.id) : undefined;
    m.append(this.kv([
      ['Where', src ? `Gather it: ${src}.` : ext ? `A ${ext.name} makes it by itself.` : undefined],
      ['Stack', String(it.stack)],
      ['Fuel', it.fuel ? `${fmtCount(it.fuel)} kJ` : undefined],
      ['Tool', it.tool ? `${it.tool.kind} tier ${it.tool.tier}` : undefined],
      ['You have', `${fmtCount(w.state.player.bag[it.id] ?? 0)} carried · ${fmtCount(ui.storeCount(it.id))} in store`],
    ]));
    const makes = ui.L.makers.get(it.id) ?? [];
    if (makes.length) {
      m.append(h('div.sect', null, 'Made by'));
      for (const r of makes) m.append(this.recipeRow(r));
    }
    const uses = ui.L.users.get(it.id) ?? [];
    if (uses.length) {
      m.append(h('div.sect', null, `Used in (${uses.length})`));
      for (const r of uses.slice(0, 20)) m.append(this.recipeRow(r));
      if (uses.length > 20) m.append(h('div.t-small.t-muted', null, `and ${uses.length - 20} more`));
    }
  }

  private recipeEntry(id: string): void {
    const ui = this.ui;
    const r = ui.api.db.recipes.get(id);
    if (!r) return;
    this.main.append(h('span.t-disp', null, ui.L.recipeName(r)), this.recipeRow(r));
    const tech = ui.api.db.recipeTech[r.id];
    this.main.append(this.kv([
      ['Time', `${r.time} s`],
      ['Made in', r.cats.includes('hand') ? 'By hand (Crafting, C), or a machine' : (ui.L.machinesByCat.get(r.cats[0] ?? '') ?? []).map((b) => b.name).join(', ')],
      ['Unlocked by', tech ? ui.api.db.techs.get(tech)?.name ?? tech : 'Known from the start'],
    ]));
  }
}
