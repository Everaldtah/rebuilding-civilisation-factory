// The build menu (ART_DIRECTION 5.7): a window docked bottom-left above the build button, a rail of the six building
// categories, a search field, and a grid of every building the player can make, grouped by arc. Buildings whose
// technology is revealed but not researched show as locked silhouettes. A click holds the building for placement
// (crafting one first when the backpack has none); Alt+click puts it on the quickbar. With the Blueprint Logbook a tool
// row adds the Logbook (L), paste (Ctrl+V), the deconstruction planner (Z) and ghost mode (Construction Bots).
import type { BuildingDef } from '../../data/types';
import { categoryOf, CATEGORY, eraOf, type Category } from '../tokens';
import { clear, h, Memo, setText } from '../dom';
import { BUILD_CATS, ERA_STRIPE } from '../lookup';
import { slot } from '../slots';
import { icon } from '../svg';
import { Panel } from '../win';
import type { Ui } from '../index';

export class BuildMenu extends Panel {
  private rail = h('div.rail');
  private search = h<HTMLInputElement>('input.field', { placeholder: 'Search buildings', type: 'search', spellcheck: 'false' });
  private list = h('div', { style: 'display:flex;flex-direction:column;gap:6px' });
  private label = h('span.t-cap');
  private cat: Category = 'production';
  private memo = new Memo();
  private tools = h('div.row', { style: 'gap:6px;flex-wrap:wrap;display:none' });
  private toolSig = '';

  constructor(ui: Ui) {
    super(ui, {
      id: 'build', title: 'Build', width: 420, height: 340,
      pos: (_W, H, _w, hh) => [16, H - 16 - 56 - 8 - hh],
    });
    for (const c of BUILD_CATS) {
      this.rail.appendChild(h('div.vt', {
        'data-c': c.id, 'data-tip': 't', 'data-tt': c.name, style: `--vt-c:${CATEGORY[c.id]}`,
        onclick: () => this.setCat(c.id),
      }, icon(c.icon, 24)));
    }
    this.search.addEventListener('input', () => this.update(true));
    this.win.body.style.padding = '0';
    this.win.body.style.gap = '0';
    this.win.body.append(this.rail, h('div.col.grow', { style: 'padding:8px 12px 12px;gap:8px;min-width:0;min-height:0' },
      h('div.row', null, this.label, h('div.grow'), h('div.search', { style: 'width:180px' }, icon('search', 14), this.search)),
      this.tools,
      h('div', { style: 'flex:1;overflow:auto;min-height:0' }, this.list)));
    this.win.onClose = () => ui.closePanel('build');
    this.setCat('production');
  }

  show(): void {
    this.win.open();
    this.update(true);
  }

  private setCat(c: Category): void {
    this.cat = c;
    for (const t of this.rail.children) t.classList.toggle('on', (t as HTMLElement).dataset.c === c);
    setText(this.label, BUILD_CATS.find((x) => x.id === c)?.name ?? '');
    this.update(true);
  }

  private catOf(d: BuildingDef): Category {
    return d.kind === 'block' ? 'settlement' : categoryOf(d.kind);
  }

  /** buildings the player can make or carries; locked ones whose unlocking technology is revealed */
  private entries(): { d: BuildingDef; open: boolean }[] {
    const ui = this.ui;
    const L = ui.L;
    const tv = ui.techView();
    const bag = ui.api.world.state.player.bag;
    const out: { d: BuildingDef; open: boolean }[] = [];
    for (const d of ui.api.db.data.buildings) {
      if (d.kind === 'storehouse') continue;
      const rs = L.makers.get(d.id) ?? [];
      const open = (bag[d.id] ?? 0) > 0 || rs.some((r) => ui.recipeUnlocked(r));
      if (!open) {
        const t = L.unlockOfBuilding(d.id);
        if (!t || !tv.states[t.id] || tv.states[t.id] === 'hidden') continue;
      }
      out.push({ d, open });
    }
    return out;
  }

  private pick(d: BuildingDef, e: MouseEvent): void {
    const ui = this.ui;
    if (e.altKey) {
      ui.assignShortcut(d.id);
      return;
    }
    const have = ui.api.world.state.player.bag[d.id] ?? 0;
    if (have <= 0) {
      const r = ui.L.makers.get(d.id)?.find((x) => x.cats.includes('hand') && ui.recipeUnlocked(x));
      if (r && ui.craftable(r) > 0) {
        if (ui.dispatch({ type: 'craft', recipe: r.id, n: 1 })) ui.toast({ title: `Crafting ${d.name}`, body: 'Place it when it is ready.', kind: 'info', icon: d.id });
      } else if (r) {
        ui.toast({ title: `Not enough to make ${d.name}`, body: 'Check its cost in the tooltip.', kind: 'bad', icon: d.id });
        return;
      }
    }
    ui.api.setTool(d.id);
  }

  /** Logbook / paste / decon / ghost-mode buttons once blueprints are researched. */
  private updateTools(): void {
    const api = this.ui.api;
    const v = api.logistics.view();
    const sig = `${v.logbook}:${v.construction}:${api.logistics.ghostMode}:${api.tool().logi?.mode ?? ''}`;
    if (sig === this.toolSig) return;
    this.toolSig = sig;
    clear(this.tools);
    this.tools.style.display = v.logbook ? 'flex' : 'none';
    if (!v.logbook) return;
    const b = (label: string, tt: string, hint: string, on: boolean, fn: () => void) => h(`button.btn.s24${on ? '.pri' : ''}`, {
      style: 'height:24px;padding:0 8px;font-size:12px', 'data-tip': 't', 'data-tt': tt, 'data-hint': hint, onclick: () => fn(),
    }, label);
    const mode = api.tool().logi?.mode;
    this.tools.append(
      b('Logbook', 'Blueprint Logbook', 'L', false, () => api.open('logbook')),
      b('Copy', 'Copy an area', 'Ctrl+C: drag over buildings', mode === 'copy', () => api.logistics.copy(false)),
      b('Paste', 'Stamp the clipboard', 'Ctrl+V (R turns, F mirrors)', mode === 'stamp', () => api.logistics.paste()));
    if (v.construction) {
      this.tools.append(
        b('Deconstruct', 'Mark for robots', 'Z: drag (Shift: unmark)', mode === 'decon', () => api.logistics.decon()),
        b('Ghost mode', 'Place ghosts for robots even with the building in your backpack', 'Shift while placing does the same', api.logistics.ghostMode,
          () => {
            api.logistics.ghostMode = !api.logistics.ghostMode;
            this.toolSig = '';
            this.updateTools();
          }));
    }
  }

  update(force: boolean): void {
    const ui = this.ui;
    this.updateTools();
    const q = this.search.value.trim().toLowerCase();
    const bag = ui.api.world.state.player.bag;
    const st = ui.api.world.state.stores[ui.api.world.state.player.world] ?? {};
    const tool = ui.api.tool().building;
    const key = `${this.cat}|${q}|${JSON.stringify(bag)}|${JSON.stringify(st)}|${Object.keys(ui.api.world.state.research.done).length}|${tool}|${ui.scale}`;
    if (!this.memo.changed(key) && !force) return;
    const all = this.entries();
    // category badges: dim empty categories (unless searching across all)
    for (const t of this.rail.children) {
      const c = (t as HTMLElement).dataset.c as Category;
      (t as HTMLElement).style.opacity = all.some((e) => this.catOf(e.d) === c && e.open) ? '' : '0.45';
    }
    const list = q ? all.filter((e) => e.d.name.toLowerCase().includes(q)) : all.filter((e) => this.catOf(e.d) === this.cat);
    setText(this.label, q ? 'Search results' : BUILD_CATS.find((x) => x.id === this.cat)?.name ?? '');
    clear(this.list);
    const arcs = [...new Set(list.map((e) => e.d.arc))].sort((a, b) => a - b);
    for (const arc of arcs) {
      this.list.appendChild(h('div.sect', null, `Arc ${arc} · ${ui.L.arcName(arc)}`));
      const grid = h('div.grid', { style: 'grid-template-columns:repeat(6,52px);gap:4px' });
      for (const { d, open } of list.filter((e) => e.d.arc === arc)) {
        const have = bag[d.id] ?? 0;
        const r = ui.L.makers.get(d.id)?.find((x) => x.cats.includes('hand') && ui.recipeUnlocked(x));
        const can = r ? ui.craftable(r) : 0;
        grid.appendChild(slot(ui, {
          id: d.id, size: 'b', tip: `bdef:${d.id}`, count: have > 0 ? have : undefined, locked: !open, ghost: open && have <= 0 && can <= 0,
          sel: tool === d.id, era: ERA_STRIPE[eraOf(d.arc)], drag: d.id,
          hint: open ? `Click: ${have > 0 ? 'hold to build' : can > 0 ? 'craft one and hold it' : 'hold to build'}|Alt+click: to the quickbar|R: rotate|Right-click: stop building` : undefined,
          onClick: (e) => {
            if (open) this.pick(d, e);
          },
        }));
      }
      this.list.appendChild(grid);
    }
    if (!list.length) this.list.appendChild(h('div.empty', null, q ? 'No building matches.' : 'Nothing here yet. Research unlocks more buildings.'));
  }
}
