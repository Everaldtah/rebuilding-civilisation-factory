// Rich tooltips (ART_DIRECTION 4.9). Any element with data-tip="<kind>:<id>" gets one, through one delegated listener,
// so re-rendered slots keep working. Kinds: item, recipe, bdef (building type), bld (a placed building, live), tech,
// node (a gather node, live), t (plain: data-tt title, data-tb body). data-hint="Click: craft 1|Shift+click: craft 5"
// adds the key-hint footer. Content order is fixed: title, subtitle, description, live state, stats, recipe, footer.
// The world hover (buildings and nodes under the cursor) uses the same box through world().
import type { RecipeDef } from '../data/types';
import type { Status } from '../sim/index';
import { categoryOf, CATEGORY, STATE } from './tokens';
import { clamp, fmtCount, fmtDec, fmtDur, fmtPower, h, nu, type Child } from './dom';
import { icon } from './svg';
import type { Ui } from './index';

export const STATUS_PILL: Record<Status, [string, 'ok' | 'warn' | 'bad' | 'idle']> = {
  working: ['Working', 'ok'],
  idle: ['Idle', 'idle'],
  no_input: ['No input', 'warn'],
  blocked: ['Output full', 'warn'],
  no_power: ['No power', 'bad'],
  no_worker: ['Needs worker', 'warn'],
  limited: ['Limited', 'warn'],
};

export function statusPill(status: Status, kind: string, hasRecipe: boolean, note?: string): HTMLElement {
  let [label, cls] = STATUS_PILL[status] ?? [status, 'idle'];
  if (status === 'idle' && kind === 'machine' && !hasRecipe) [label, cls] = ['No recipe', 'warn'];
  if (status === 'idle' && note === 'tier_too_low') [label, cls] = ['Kits too advanced', 'warn'];
  if (status === 'idle' && note === 'waiting_storm') [label, cls] = ['Waiting for a storm', 'idle'];
  if (status === 'no_input' && kind === 'generator') label = 'No fuel';
  return h(`span.pill.${cls}${status === 'no_power' ? '.blink' : ''}`, null, label);
}

type TipContent = { spine: string; parts: Child[] };

function title(ui: Ui, name: string, iconId?: string): HTMLElement {
  return h('div.tt', null, h('div.nm', null, name), iconId ? h('img', { src: ui.iconUrl(iconId, 24), alt: '' }) : null);
}

function stat(label: string, value: Child): HTMLElement {
  return h('div.st', null, h('span', null, label), h('span', null, value));
}

function chip(ui: Ui, id: string, n: number | string, bad = false): HTMLElement {
  return h('span.chip', null, h('img', { src: ui.iconUrl(id, 24), alt: '' }), h(`span.num${bad ? '.t-bad' : ''}`, null, typeof n === 'number' ? fmtCount(n) : n));
}

export function recipeChips(ui: Ui, r: RecipeDef, mult = 1, have?: (id: string) => number): HTMLElement {
  const row = h('div.rc');
  for (const [id, n] of Object.entries(r.ins)) {
    const need = n * mult;
    row.appendChild(chip(ui, id, need, have ? have(id) < need : false));
  }
  row.appendChild(h('span.arr', null, icon('arrowR', 16)));
  for (const [id, n] of Object.entries(r.out)) row.appendChild(chip(ui, id, n * mult));
  return row;
}

function footer(hint: string | undefined): HTMLElement | null {
  if (!hint) return null;
  const f = h('div.ft');
  for (const part of hint.split('|')) {
    const m = /^([^:]+):\s*(.*)$/.exec(part);
    if (!m) {
      f.appendChild(h('span', null, part));
      continue;
    }
    const keys = m[1]!.split('+').map((k) => h('span.kc', null, k.trim()));
    const sp = h('span');
    keys.forEach((k, i) => {
      if (i > 0) sp.appendChild(document.createTextNode('+'));
      sp.appendChild(k);
    });
    sp.appendChild(document.createTextNode(` ${m[2]}`));
    f.appendChild(sp);
  }
  return f;
}

function desc(text: string | undefined): HTMLElement | null {
  if (!text) return null;
  return h('div.td', null, text);
}

// ------------------------------------------------------------------------------------------------ builders
function itemTip(ui: Ui, id: string): TipContent | null {
  const L = ui.L;
  const it = L.item(id);
  const def = ui.api.db.buildings.get(id);
  if (!it && !def) return null;
  if (def) return buildingDefTip(ui, id);
  const parts: Child[] = [title(ui, L.name(id), id)];
  const sub = [L.itemCatLabel(id), L.era(it!.arc), `Stack ${it!.stack}`];
  parts.push(h('div.ts', null, sub.join(' · ')));
  parts.push(desc(it!.desc));
  const bag = ui.api.world.state.player.bag[id] ?? 0;
  const st = ui.storeCount(id);
  const stats: Child[] = [stat('In backpack', nu(fmtCount(bag))), stat('In storehouse', nu(fmtCount(st)))];
  if (it!.fuel) {
    const [v, u] = fmtPower(it!.fuel);
    stats.push(stat('Fuel value', nu(v, u === 'kW' ? 'kJ' : 'MJ')));
  }
  if (it!.tool) stats.push(stat('Tool tier', nu(it!.tool.tier)));
  if (it!.heavy) stats.push(stat('Transport', h('span.t-small', null, 'Too heavy for belts')));
  parts.push(h('div.sep'), ...stats);
  const r = L.makers.get(id)?.[0];
  if (r) {
    parts.push(h('div.sep'));
    const where = r.cats.includes('hand') ? 'By hand' : L.machinesFor(r).map((d) => d.name).slice(0, 3).join(', ') || 'A machine';
    parts.push(h('div.row', null, h('span.lbl', null, 'Recipe'), h('span.t-small.t-muted', null, `${where} · ${fmtDec(r.time, 1, 1)} s`)));
    parts.push(recipeChips(ui, r));
  }
  return { spine: L.groupColor(id), parts };
}

function recipeTip(ui: Ui, rid: string): TipContent | null {
  const L = ui.L;
  const r = ui.api.db.recipes.get(rid);
  if (!r) return null;
  const out = L.mainOut(r);
  const parts: Child[] = [title(ui, L.recipeName(r), out)];
  const where = r.cats.includes('hand') ? 'Hand craft' : 'Machine recipe';
  parts.push(h('div.ts', null, `${where} · ${L.era(L.item(out)?.arc ?? 1)}`));
  parts.push(desc(L.item(out)?.desc));
  const have = (i: string) => ui.api.view.available(i);
  const unlocked = ui.recipeUnlocked(r);
  parts.push(h('div.sep'));
  if (!unlocked) {
    const t = L.techOfRecipe(r.id);
    parts.push(h('div.row.t-small', null, icon('lock', 12), h('span.t-link', null, t ? `Unlocked by ${t.name}` : 'Not available yet')));
  } else if (r.cats.includes('hand')) {
    parts.push(stat('Can craft', nu(fmtCount(ui.craftable(r)))));
  }
  parts.push(stat('Time', nu(fmtDec(r.time, 1, 1), 's')));
  const ms = L.machinesFor(r);
  if (ms.length) parts.push(stat('Made in', h('span.t-small', null, ms.slice(0, 3).map((d) => d.name).join(', '))));
  parts.push(h('div.sep'), recipeChips(ui, r, 1, unlocked ? have : undefined));
  return { spine: L.groupColor(out), parts };
}

function buildingDefTip(ui: Ui, id: string): TipContent | null {
  const L = ui.L;
  const d = ui.api.db.buildings.get(id);
  if (!d) return null;
  const it = L.item(id);
  const parts: Child[] = [title(ui, d.name, id)];
  const cat = categoryOf(d.kind);
  parts.push(h('div.ts', null, `${L.kindLabel(d.kind)} · ${L.era(d.arc)} · ${d.size[0]} × ${d.size[1]}`));
  parts.push(desc(it?.desc ?? d.desc));
  const stats: Child[] = [];
  if (d.power) stats.push(stat('Power use', nu(...fmtPower(d.power))));
  if (d.gen) stats.push(stat('Generates', nu(...fmtPower(d.gen))));
  if (d.speed && d.kind !== 'belt') stats.push(stat(d.kind === 'lab' ? 'Research speed' : 'Speed', nu(`×${fmtDec(d.speed, 2)}`)));
  if (d.rate) stats.push(stat('Rate', nu(fmtDec(d.rate, 2), '/s')));
  if (d.kind === 'belt' && d.ticks) stats.push(stat('Throughput', nu(fmtDec(ui.api.db.hz / d.ticks, 2), 'items/s')));
  if (d.kind === 'inserter' && d.ticks) stats.push(stat('Swing', nu(fmtDec(d.ticks / ui.api.db.hz, 1, 1), 's')));
  if (d.cap) stats.push(stat('Capacity', nu(fmtCount(d.cap))));
  if (d.tier && d.kind === 'lab') stats.push(stat('Kit tier', nu(`up to ${d.tier}`)));
  if (d.reach && d.kind !== 'inserter') stats.push(stat('Reach', nu(d.reach, 'cells')));
  if (d.worker) stats.push(stat('Worker', h('span.t-small', null, 'Optional (adds speed)')));
  if (d.needs) stats.push(stat('Needs', h('span.t-small', null, needsText(ui, d.needs))));
  stats.push(stat('Carried', nu(fmtCount(ui.api.world.state.player.bag[id] ?? 0))));
  if (stats.length) parts.push(h('div.sep'), ...stats);
  const tech = L.unlockOfBuilding(id);
  const r = ui.api.db.recipes.get(id) ?? L.makers.get(id)?.[0];
  if (r) {
    parts.push(h('div.sep'));
    if (tech && !ui.api.world.state.research.done[tech.id]) {
      parts.push(h('div.row.t-small', null, icon('lock', 12), h('span.t-link', null, `Unlocked by ${tech.name}`)));
    }
    parts.push(h('div.row', null, h('span.lbl', null, 'Cost'), h('span.t-small.t-muted', null, r.cats.includes('hand') ? 'Hand craft' : 'Machine')));
    parts.push(recipeChips(ui, r, 1, (i) => ui.api.view.available(i)));
  }
  return { spine: CATEGORY[cat], parts };
}

function needsText(ui: Ui, n: string): string {
  if (n === 'forest') return 'Trees nearby';
  if (n === 'brush') return 'Grass or vines nearby';
  if (n === 'water') return 'Next to water';
  if (n.startsWith('deposit:')) {
    const it = n.slice(8);
    return it === 'any' ? 'A mineral deposit' : `${ui.L.name(it)} deposit`;
  }
  return n;
}

function liveBuildingTip(ui: Ui, uid: string): TipContent | null {
  const L = ui.L;
  const m = ui.api.view.machine(uid);
  if (!m) return null;
  const d = ui.api.db.buildings.get(m.id);
  if (!d) return null;
  const parts: Child[] = [title(ui, m.name, m.id)];
  const v = ui.api.view.building(uid);
  parts.push(h('div.ts', null, `${L.kindLabel(d.kind)} · Level ${m.lvl} of ${m.maxLvl} · ${v ? `${v.w} × ${v.d}` : ''}`));
  const live: Child[] = [];
  if (m.kind !== 'storehouse' && m.kind !== 'block') {
    live.push(h('div.row', null, statusPill(m.status, m.kind, !!m.recipe, m.note)));
  }
  if (m.recipe) {
    const r = ui.api.db.recipes.get(m.recipe);
    if (r) live.push(h('div.t-small', null, h('span.t-muted', null, 'Making '), L.recipeName(r)));
  }
  const inv = (label: string, c: Record<string, number>) => {
    const ents = Object.entries(c).filter(([, n]) => n > 0);
    if (!ents.length) return;
    const row = h('div.rc', null, h('span.t-small.t-muted', { style: 'width:44px' }, label));
    for (const [id, n] of ents.slice(0, 6)) row.appendChild(chip(ui, id, n));
    live.push(row);
  };
  if (m.kind === 'chest') inv('Holds', m.inv.input);
  else {
    inv('Input', m.inv.input);
    inv('Output', m.inv.output);
    inv('Fuel', m.inv.fuel);
  }
  if (m.arm?.holding) inv('Hand', { [m.arm.holding]: 1 });
  if (m.kind === 'storehouse') live.push(h('div.t-small.t-muted', null, 'The Dawnhold store: every kit and material you keep.'));
  if (m.power.need > 0) {
    const [pv, pu] = fmtPower(m.power.need);
    live.push(h('div.row.t-small', null, icon('bolt', 14), nu(pv, pu), h('span.t-muted', null, `· ${Math.round(m.power.sat * 100)}% satisfied`)));
  }
  if (live.length) parts.push(h('div.tl', null, live));
  const hints = ['Click: open'];
  if (d.kind !== 'storehouse') hints.push('Right-click: remove', 'Q: pick');
  if (d.size[0] === d.size[1] && d.kind !== 'storehouse') hints.push('R: rotate');
  parts.push(footer(hints.join('|')));
  return { spine: CATEGORY[categoryOf(d.kind)], parts };
}

function nodeTip(ui: Ui, id: number): TipContent | null {
  const n = ui.api.view.node(id);
  if (!n) return null;
  const L = ui.L;
  const parts: Child[] = [title(ui, L.name(n.item), n.item)];
  const verb = ui.api.db.data.config._source.NODE_VERB[n.kind] ?? 'Gather';
  parts.push(h('div.ts', null, `${verb} · ${n.left} / ${n.max} left`));
  const rule = ui.api.db.nodeTool[n.kind];
  if (rule && rule[0]) {
    const tool = rule[0] === 'pick' ? 'pickaxe' : rule[0] === 'weapon' ? 'spear' : rule[0];
    const an = /^[aeiou]/.test(tool) ? 'an' : 'a';
    if (rule[1] > 0) parts.push(h('div.t-small', null, h('span.t-muted', null, 'Needs '), `${rule[1] >= 2 ? 'a better' : an} ${tool}`));
    else parts.push(h('div.t-small.t-muted', null, `${an === 'an' ? 'An' : 'A'} ${tool} gathers more`));
  }
  if (n.left <= 0) parts.push(h('div.t-small.t-warn', null, 'Picked clean. It grows back soon.'));
  parts.push(footer('Click: gather|Hold: keep gathering'));
  return { spine: L.groupColor(n.item), parts };
}

function techTip(ui: Ui, id: string): TipContent | null {
  const L = ui.L;
  const t = ui.api.db.techs.get(id);
  if (!t) return null;
  const tv = ui.techView();
  const state = tv.states[id] ?? (tv.done[id] ? 'complete' : 'hidden');
  const color = L.discColor.get(t.disc) ?? STATE.info;
  if (state === 'hidden') {
    return {
      spine: color,
      parts: [h('div.tt', null, h('div.nm', null, 'Undiscovered')), h('div.ts', null, `${L.discName.get(t.disc) ?? t.disc} · Arc ${t.arc}`),
        h('div.td', null, `Revealed when the Dawnhold reaches Arc ${t.arc}: ${L.arcName(t.arc)}.`)],
    };
  }
  const label: Record<string, string> = { complete: 'Researched', researching: 'Researching', available: 'Available', locked: 'Locked' };
  const parts: Child[] = [title(ui, t.name, L.techIcon(t))];
  parts.push(h('div.ts', null, `${L.discName.get(t.disc) ?? t.disc} · Arc ${t.arc} · ${label[state] ?? state}`));
  parts.push(desc(t.desc));
  const units = tv.units[id] ?? t.cost.n;
  const done = tv.progress[id] ?? 0;
  if (state === 'researching' || done > 0) {
    parts.push(h('div.tl', null, h('div.row', null, h('div.pbar.grow', null, h('i', { style: `width:${clamp((done / units) * 100, 0, 100)}%` })),
      nu(`${Math.floor((done / units) * 100)}%`, undefined, 'num amber'))));
  }
  parts.push(h('div.sep'));
  const cost = h('div.rc');
  for (const p of t.cost.p) cost.appendChild(chip(ui, p, units));
  parts.push(h('div.row', null, h('span.lbl', null, 'Cost'), h('span.t-small.t-muted', null, `${units} units`)), cost);
  parts.push(stat('Time per unit', nu(fmtDec(t.cost.t, 1, 0), 's')), stat('Total at speed 1', nu(fmtDur(units * t.cost.t))));
  if (t.pre.length) {
    parts.push(h('div.sep'), h('div.lbl', null, 'Needs'));
    const ul = h('div.list');
    for (const p of t.pre) {
      const ok = tv.done[p];
      ul.appendChild(h('div.row', null, icon(ok ? 'check' : 'square', 14, ok ? 't-ok' : 't-muted'), ui.api.db.techs.get(p)?.name ?? p));
    }
    parts.push(ul);
  }
  const miss = ui.api.view.techMissing(id).filter((m) => m.kind !== 'pre');
  for (const m of miss) {
    parts.push(h('div.row.t-small.t-warn', null, icon('warn', 14),
      m.kind === 'char' ? `Needs ${ui.api.db.characters.get(m.id)?.name ?? m.id} in your Dawnhold` : `Needs a discovery: ${L.name(m.id)}`));
  }
  const unl = (t.unlocks.recipes ?? []).map((r) => ui.api.db.recipes.get(r)).filter((r): r is RecipeDef => !!r);
  if (unl.length) {
    parts.push(h('div.sep'), h('div.lbl', null, 'Unlocks'));
    const row = h('div.rc');
    for (const r of unl.slice(0, 10)) row.appendChild(h('img', { src: ui.iconUrl(L.mainOut(r), 24), alt: '', style: 'width:24px;height:24px' }));
    parts.push(row);
  }
  if (t.unlocks.mods && Object.keys(t.unlocks.mods).length) {
    parts.push(h('div.t-small.t-muted', null, Object.entries(t.unlocks.mods).map(([k, v]) => `${modName(k)} +${Math.round(v * 100)}%`).join(' · ')));
  }
  return { spine: color, parts };
}

const MOD_NAMES: Record<string, string> = {
  gather: 'Gathering', craft: 'Hand crafting', machine: 'Machine speed', extract: 'Extraction', research: 'Research',
  power: 'Power output', backpack: 'Backpack slots',
};
function modName(k: string): string {
  if (k.startsWith('research_')) return `Research (${k.slice(9)})`;
  return MOD_NAMES[k] ?? k.replace(/_/g, ' ');
}

function textTip(el: HTMLElement): TipContent | null {
  const t = el.dataset.tt;
  if (!t) return null;
  const parts: Child[] = [h('div.tt', null, h('div.nm', null, t))];
  if (el.dataset.tb) parts.push(h('div.td', { style: '-webkit-line-clamp:6' }, el.dataset.tb));
  return { spine: el.dataset.tc ?? 'var(--slate-500)', parts };
}

export function buildTip(ui: Ui, key: string, el?: HTMLElement): TipContent | null {
  const i = key.indexOf(':');
  const kind = i < 0 ? key : key.slice(0, i);
  const id = i < 0 ? '' : key.slice(i + 1);
  let c: TipContent | null = null;
  switch (kind) {
    case 'item': c = itemTip(ui, id); break;
    case 'recipe': c = recipeTip(ui, id); break;
    case 'bdef': c = buildingDefTip(ui, id); break;
    case 'bld': c = liveBuildingTip(ui, id); break;
    case 'node': c = nodeTip(ui, Number(id)); break;
    case 'tech': c = techTip(ui, id); break;
    case 't': c = el ? textTip(el) : null; break;
    default: c = null;
  }
  if (c && el?.dataset.hint) c.parts.push(footer(el.dataset.hint));
  return c;
}

// ------------------------------------------------------------------------------------------------ manager
export class Tooltips {
  readonly el = h('div.tip');
  private inner = h('div.ti');
  private key: string | undefined;
  private src: HTMLElement | undefined;
  private visible = false;
  private showT = 0;
  private hideT = 0;
  private lastHide = -1e9;
  private mx = 0;
  private my = 0;
  private refreshT = 0;
  private world_: string | undefined;

  constructor(private readonly ui: Ui, host: HTMLElement) {
    this.el.appendChild(h('div.tf', null, this.inner));
    host.appendChild(this.el);
    const root = ui.root;
    root.addEventListener('pointermove', (e) => this.move(e), { passive: true });
    root.addEventListener('pointerdown', () => this.hide(true), { passive: true });
    root.addEventListener('wheel', () => this.hide(true), { passive: true });
    root.addEventListener('pointerleave', () => this.leave(), { passive: true });
  }

  private target(e: Event): HTMLElement | undefined {
    const t = e.target as HTMLElement | null;
    return (t?.closest?.('[data-tip]') as HTMLElement | null) ?? undefined;
  }

  private move(e: PointerEvent): void {
    this.mx = e.clientX;
    this.my = e.clientY;
    const t = this.target(e);
    if (!t) {
      if (this.src) this.leave();
      return;
    }
    this.world_ = undefined;
    const key = t.dataset.tip!;
    window.clearTimeout(this.hideT);
    if (key !== this.key || t !== this.src) {
      this.src = t;
      const was = this.key;
      this.key = key;
      // switch instantly between neighbours while a tip is up (or was just up)
      if (this.visible || performance.now() - this.lastHide < 150) {
        if (key !== was || !this.visible) this.render();
        this.place();
        return;
      }
      this.schedule();
      return;
    }
    if (this.visible) this.place();
    else this.schedule();
  }

  private schedule(): void {
    window.clearTimeout(this.showT);
    this.showT = window.setTimeout(() => {
      if (!this.key) return;
      this.render();
      this.place();
    }, 300);
  }

  private leave(): void {
    window.clearTimeout(this.showT);
    this.src = undefined;
    this.key = undefined;
    window.clearTimeout(this.hideT);
    this.hideT = window.setTimeout(() => this.hide(), 100);
  }

  hide(now = false): void {
    window.clearTimeout(this.showT);
    if (now) {
      this.key = undefined;
      this.src = undefined;
      this.world_ = undefined;
    }
    if (this.visible) this.lastHide = performance.now();
    this.visible = false;
    this.el.classList.remove('on');
  }

  /** World hover (from the frame loop): a building or node key under the cursor at client (x, y), or undefined. */
  world(key: string | undefined, x: number, y: number): void {
    if (this.src) return; // a UI element owns the tip
    this.mx = x;
    this.my = y;
    if (key === this.world_) {
      if (this.visible) this.place();
      return;
    }
    this.world_ = key;
    this.key = key;
    if (!key) {
      this.hide();
      return;
    }
    if (this.visible) {
      this.render();
      this.place();
    } else this.schedule();
  }

  /** Live refresh (called a few times a second by the UI loop). */
  tick(dt: number): void {
    if (!this.visible || !this.key) return;
    this.refreshT += dt;
    if (this.refreshT < 0.3) return;
    this.refreshT = 0;
    if (this.src && !this.src.isConnected) {
      // the slot was re-rendered: find its replacement under the cursor
      const el = document.elementFromPoint(this.mx, this.my) as HTMLElement | null;
      const t = el?.closest('[data-tip]') as HTMLElement | null;
      if (!t) {
        this.hide(true);
        return;
      }
      this.src = t;
      this.key = t.dataset.tip;
    }
    this.render();
    this.place();
  }

  private render(): void {
    if (!this.key) return;
    const c = buildTip(this.ui, this.key, this.src);
    if (!c) {
      this.hide();
      return;
    }
    this.inner.replaceChildren(h('div.spine', { style: `background:${c.spine}` }), ...(c.parts.flat(4).filter(Boolean) as Node[]));
    this.visible = true;
    this.el.classList.add('on');
  }

  private place(): void {
    if (!this.visible) return;
    const s = this.ui.scale;
    const W = window.innerWidth / s;
    const H = window.innerHeight / s;
    const w = this.el.offsetWidth;
    const hh = this.el.offsetHeight;
    const mx = this.mx / s;
    const my = this.my / s;
    let x = mx + 18;
    let y = my + 20;
    if (x + w > W - 8) x = mx - 18 - w;
    if (y + hh > H - 8) {
      // flip above, clear of the hovered element
      const r = this.src?.getBoundingClientRect();
      y = (r ? Math.min(r.top / s, my) : my) - hh - 8;
    }
    x = clamp(x, 8, Math.max(8, W - w - 8));
    y = clamp(y, 8, Math.max(8, H - hh - 8));
    this.el.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`;
  }
}
