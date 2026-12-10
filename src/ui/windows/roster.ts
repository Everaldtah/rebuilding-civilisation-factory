// People of the Dawnhold (P; the source's Client/UI/Roster.luau): a portrait grid (silhouettes for people not met
// yet) and a detail pane: bio, personality, relations, specialisation, passive, ability, perks, synergies (active
// ones marked), level and XP, the Shop price, and assignment to buildings with a worker slot, best bonus first.
// Portraits are cut from each character's sheet in sprites.json (placeholder art until the real renders land).
import type { CharacterDef } from '../../data/types';
import { abilityBlock, bonusAt, buyBlock, charPrice, talkLine } from '../../sim/index';
import { clear, fmtCount, fmtDur, h, Memo } from '../dom';
import { icon } from '../svg';
import { Panel } from '../win';
import type { Ui } from '../index';

type Filter = 'all' | 'have' | 'not';
const RARITY_ORDER: Record<string, number> = { legendary: 1, epic: 2, rare: 3, common: 4 };

const MOD: Record<string, [string, 'pct' | 'flat' | 'neg']> = {
  gather: ['Gathering', 'pct'], craft: ['Hand crafting', 'pct'], machine: ['Machines', 'pct'], extract: ['Extractors', 'pct'],
  research: ['Research', 'pct'], power: ['Power output', 'pct'], backpack: ['Backpack slots', 'flat'], move: ['Walking speed', 'pct'],
  combat: ['Combat damage', 'pct'], health: ['Max health', 'flat'], hunger: ['Hunger use', 'neg'], market: ['Market prices', 'pct'],
  shop: ['Shop prices', 'neg'], heal: ['Healing', 'pct'], cargo: ['Cargo speed', 'pct'],
};

export function modText(k: string, v: number, discName?: Map<string, string>): string {
  const m = /^research_(.+)$/.exec(k);
  if (m) return `${discName?.get(m[1]!) ?? m[1]} research +${Math.round(v * 100)}%`;
  const d = MOD[k];
  if (!d) return `${k.replace(/_/g, ' ')} +${Math.round(v * 100)}%`;
  if (d[1] === 'flat') return `${d[0]} +${fmtCount(v)}`;
  if (d[1] === 'neg') return `${d[0]} −${Math.round(v * 100)}%`;
  return `${d[0]} +${Math.round(v * 100)}%`;
}

/** A portrait box: the sheet crop when loaded, else the initial. */
export function portrait(ui: Ui, id: string, px: number, cls = ''): HTMLElement {
  const box = h(`div.pic${cls}`, { style: `width:${px}px;height:${px}px` });
  const c = ui.api.portrait(id, px);
  if (c) {
    const cv = c.cloneNode(false) as HTMLCanvasElement;
    cv.getContext('2d')!.drawImage(c, 0, 0);
    cv.style.width = cv.style.height = `${px}px`;
    box.appendChild(cv);
  } else {
    const name = ui.api.db.characters.get(id)?.name ?? ui.api.db.data.cinematics.NAMES[id] ?? id;
    box.appendChild(h('span.ph', { style: `font-size:${Math.round(px * 0.4)}px` }, name.charAt(0).toUpperCase()));
  }
  return box;
}

export class RosterWindow extends Panel {
  private filter: Filter = 'all';
  private sel: string | undefined;
  private seg = h('div.seg');
  private grid = h('div.ro-grid.well');
  private main = h('div.ro-main');
  private memo = new Memo();
  private showAssign = true;

  constructor(ui: Ui) {
    super(ui, { id: 'roster', title: 'People of the Dawnhold', width: 1100, height: 690, cls: 'rosterwin' });
    for (const [v, l] of [['all', 'Everyone'], ['have', 'In the Dawnhold'], ['not', 'Not met yet']] as [Filter, string][]) {
      this.seg.appendChild(h('button.btn.tog', { 'data-v': v, onclick: () => { this.filter = v; this.update(true); } }, l));
    }
    this.win.body.append(h('div.ro-side', null, this.seg, this.grid), this.main);
    this.win.onClose = () => {
      ui.api.highlightPerson(undefined);
      ui.closePanel('roster');
    };
    ui.api.on('portraits', () => {
      if (this.win.isOpen) this.update(true);
    });
  }

  show(arg?: unknown): void {
    if (typeof arg === 'string' && this.ui.api.db.characters.has(arg)) this.sel = arg;
    this.win.open();
    this.update(true);
  }

  private owned(id: string): boolean {
    return this.ui.api.world.state.chars[id]?.recruited === true;
  }

  /** The chapter that recruits a character (story order), if any. */
  private joinChapter(id: string): { id: string; arc: number } | undefined {
    for (const c of this.ui.api.db.data.story.chapters) {
      if ((c.recruit ?? []).includes(id) || (c.recruitStart ?? []).includes(id)) return { id: c.id, arc: c.arc };
      if (c.objectives.some((o) => o.kind === 'revive' && o.id === id)) return { id: c.id, arc: c.arc };
    }
    return undefined;
  }

  private joinText(c: CharacterDef): string {
    const ui = this.ui;
    const ch = this.joinChapter(c.id);
    if (ch) {
      if (ui.api.world.state.story.done[ch.id]) return `Joined in chapter ${ch.id}`;
      return `Joins in chapter ${ch.id} (${ui.L.arcName(ch.arc)})`;
    }
    if (c.shop && typeof c.shop === 'object') {
      const why = buyBlock(ui.api.world, c.id);
      if (!why || /^Needs /.test(why)) return `In the Shop: ${fmtCount(charPrice(ui.api.world, c.id))} Sols`;
      return why;
    }
    return 'Not met yet';
  }

  private list(): string[] {
    const db = this.ui.api.db;
    const out = db.data.characters.list.map((c) => c.id).filter((id) => {
      const o = this.owned(id);
      return this.filter === 'all' || (this.filter === 'have' && o) || (this.filter === 'not' && !o);
    });
    const idx = new Map(db.data.story.chapters.map((c, i) => [c.id, i]));
    out.sort((a, b) => {
      const oa = this.owned(a);
      const ob = this.owned(b);
      if (oa !== ob) return oa ? -1 : 1;
      {
        const ia = idx.get(this.joinChapter(a)?.id ?? '') ?? 1e9;
        const ib = idx.get(this.joinChapter(b)?.id ?? '') ?? 1e9;
        if (ia !== ib) return ia - ib;
      }
      const ca = db.characters.get(a)!;
      const cb = db.characters.get(b)!;
      const ra = RARITY_ORDER[ca.rarity] ?? 9;
      const rb = RARITY_ORDER[cb.rarity] ?? 9;
      if (ra !== rb) return ra - rb;
      return ca.name < cb.name ? -1 : 1;
    });
    return out;
  }

  update(force: boolean): void {
    const ui = this.ui;
    const w = ui.api.world;
    const key = JSON.stringify([this.filter, this.sel, w.state.chars, w.state.player.sols, w.state.buildings.length, w.state.story.tracks['main']?.ch,
      Math.floor(w.state.tick / (w.db.hz * 2)), this.showAssign]);
    if (!this.memo.changed(key) && !force) return;
    for (const b of this.seg.children) b.classList.toggle('on', (b as HTMLElement).dataset.v === this.filter);
    const ids = this.list();
    if (!this.sel || !ids.includes(this.sel)) this.sel = ids[0];
    const views = new Map(ui.api.view.chars().map((c) => [c.id, c]));
    const sc = this.grid.scrollTop;
    clear(this.grid);
    for (const id of ids) {
      const c = ui.api.db.characters.get(id)!;
      const v = views.get(id);
      const have = this.owned(id);
      const rar = ui.api.db.data.characters.RARITY[c.rarity];
      let status: string;
      if (!have) status = this.joinText(c).replace(/ \(.*\)$/, '');
      else if (v?.away) status = 'Away';
      else if (v?.at) status = ui.api.view.def(w.state.buildings.find((b) => b.uid === v.at)?.id ?? '')?.name ?? 'Working';
      else status = 'In the Dawnhold';
      this.grid.appendChild(h(`div.ro-card${id === this.sel ? '.sel' : ''}${have ? '' : '.not'}`, {
        'data-char': id,
        onclick: () => { this.sel = id; this.update(true); },
        onpointerenter: () => ui.api.highlightPerson(have ? id : undefined),
        onpointerleave: () => ui.api.highlightPerson(undefined),
      },
      portrait(ui, id, 72), h('div.nm.ell', null, have ? c.name : c.name.split(' ')[0]), h('div.st.ell', null, status),
      have ? h('span.lv', null, `Lv ${v?.lvl ?? 1}`) : null,
      have && v?.at ? h('span.wk', { 'data-tip': 't', 'data-tt': 'Working' }) : null,
      have && v?.away ? h('span.aw', { 'data-tip': 't', 'data-tt': 'Away in the story' }) : null,
      h('div.rar', { style: `background:#${rar?.color ?? '888'}` })));
    }
    this.grid.scrollTop = sc;
    this.detail();
    this.win.setTitle('People of the Dawnhold', `${ui.api.view.chars().filter((c) => c.recruited).length} of ${ui.api.db.data.characters.list.length} · ${fmtCount(w.state.player.sols)} Sols`);
  }

  private detail(): void {
    const ui = this.ui;
    const db = ui.api.db;
    const w = ui.api.world;
    const m = this.main;
    const sc = m.scrollTop;
    clear(m);
    const id = this.sel;
    const c = id ? db.characters.get(id) : undefined;
    if (!id || !c) {
      m.append(h('div.t-muted', null, 'Select someone.'));
      return;
    }
    const v = ui.api.view.chars().find((x) => x.id === id);
    const have = this.owned(id);
    const rar = db.data.characters.RARITY[c.rarity];
    const head = h('div.ro-head', null, portrait(ui, id, 132, have ? '' : '.not'));
    (head.firstChild as HTMLElement).style.boxShadow = `inset 0 -3px 0 #${rar?.color ?? '888'}`;
    if (!have) (head.firstChild as HTMLElement).style.filter = 'brightness(0.15) saturate(0)';
    const info = h('div.col.grow', { style: 'gap:4px' },
      h('span.t-disp', null, c.name), h('span.t-small.t-muted', null, c.title),
      h('span.row', null, h('span.pill', { style: `background:#${rar?.color ?? '888'};color:#fff` }, (rar?.name ?? c.rarity).toUpperCase())));
    if (have && v) {
      const next = v.nextXp;
      info.append(h('span.t-strong', null, `Level ${v.lvl}${next === undefined ? ' (max)' : ''}`),
        h('div.ro-xp', null, h('i', { style: `width:${next === undefined ? 100 : Math.min(100, ((v.xp - v.lvlXp) / Math.max(1, next - v.lvlXp)) * 100)}%` })),
        h('span.t-small.t-muted', null, next === undefined ? `${fmtCount(v.xp)} xp` : `${fmtCount(v.xp)} / ${fmtCount(next)} xp · 10 xp every 10 s at a working building`));
      const at = v.at ? w.state.buildings.find((b) => b.uid === v.at) : undefined;
      info.append(h('span.t-strong', { style: `color:${at ? 'var(--ok)' : 'var(--text-muted)'}` },
        v.away ? 'Away on a story mission' : at ? `Working at: ${db.buildings.get(at.id)?.name ?? at.id}` : 'Not assigned: idling by the Storehouse'));
    } else {
      info.append(h('span.t-strong.t-muted', null, this.joinText(c)));
    }
    head.append(info);
    m.append(head);
    // actions: talk, locate, play as, buy
    const acts = h('div.row', { style: 'flex-wrap:wrap' });
    if (have && !v?.away) {
      acts.append(h('button.btn', { onclick: () => ui.story.talk(id) }, icon('person', 14), 'Talk'));
      acts.append(h('button.btn', {
        onclick: () => {
          const p = ui.api.people().find((x) => x.key === id);
          if (p) {
            ui.api.highlightPerson(id);
            ui.api.camera.pan(p.x, p.z, { seconds: 0.7, hold: 1.6, back: true });
          }
        },
      }, icon('pin', 14), 'Show on map'));
      const playing = (ui.prefs.avatar || 'villager') === id;
      acts.append(h(`button.btn.tog${playing ? '.on' : ''}`, {
        onclick: () => { ui.setPrefs({ avatar: playing ? '' : id }); ui.api.avatar = playing ? 'villager' : id; this.update(true); },
        'data-tip': 't', 'data-tt': 'Your look', 'data-tb': 'Walk the Dawnhold in this character\'s clothes (looks only).',
      }, playing ? 'Your look' : 'Use this look'));
    }
    if (!have && c.shop && typeof c.shop === 'object') {
      const why = buyBlock(w, id);
      const price = charPrice(w, id);
      const btn = h<HTMLButtonElement>('button.btn.pri', {
        onclick: () => {
          ui.dispatch({ type: 'buyChar', id });
          this.update(true);
        },
      }, `Bring ${c.name.split(' ')[0]} for ${fmtCount(price)} Sols`);
      if (why) {
        btn.disabled = true;
        btn.setAttribute('data-tip', 't');
        btn.setAttribute('data-tt', why);
      }
      acts.append(btn, h('span.t-small.t-muted', null, `You have ${fmtCount(w.state.player.sols)} Sols (chapters pay them)`));
    }
    if (acts.childElementCount) m.append(acts);
    m.append(h('div.t-body', null, c.bio));
    m.append(h('div.t-small.t-muted', null, `Personality: ${c.personality}`));
    if (c.relations.length) m.append(h('div.t-small.t-muted', null, `Relations: ${c.relations.join('  ·  ')}`));
    const disc = ui.L.discName;
    m.append(h('div.sect', null, 'Specialisation'));
    const spec = h('div.col', { style: 'gap:2px' });
    for (const [f, val] of Object.entries(c.facilities).sort((a, b) => b[1] - a[1])) {
      spec.append(h('div.row.t-small', null, h('span.grow', null, db.data.characters.FACILITIES[f] ?? f), h('span.num.t-ok', null, `+${Math.round(val * 100)}%`)));
    }
    if (!Object.keys(c.facilities).length) spec.append(h('span.t-small.t-muted', null, '+5% anywhere with a worker slot'));
    m.append(spec);
    m.append(h('div.sect', null, 'Passive (while in the Dawnhold)'),
      h('div.t-small', null, Object.entries(c.passive).map(([k, x]) => modText(k, x, disc)).join(', ') || 'None'));
    // ability
    m.append(h('div.sect', null, 'Ability'));
    const ab = c.active;
    m.append(h('div.t-small', null, h('b', null, ab.name), `: ${ab.desc} `, h('span.t-muted', null, `(cooldown ${fmtDur(ab.cd)})`)));
    if (have) {
      const why = abilityBlock(w, id);
      const ready = v?.readyIn ?? 0;
      const b = h<HTMLButtonElement>('button.btn.sec', {
        style: 'align-self:flex-start',
        onclick: () => { if (ui.dispatch({ type: 'ability', id })) this.update(true); },
      }, ready > 0 ? `Ready in ${fmtDur(ready)}` : `Use ${ab.name}`);
      if (why) {
        b.disabled = true;
        b.setAttribute('data-tip', 't');
        b.setAttribute('data-tt', why);
      }
      m.append(b);
    }
    const perks = Object.entries(c.perks).sort((a, b) => Number(a[0]) - Number(b[0]));
    if (perks.length) {
      m.append(h('div.sect', null, 'Perks'));
      for (const [lvl, mods] of perks) {
        const got = have && (v?.lvl ?? 1) >= Number(lvl);
        m.append(h(`div.t-small${got ? '.t-ok' : '.t-muted'}`, null, `Level ${lvl}: ${Object.entries(mods).map(([k, x]) => modText(k, x, disc)).join(', ')}`));
      }
    }
    const syn = db.data.characters.SYNERGIES.filter((s) => s.members.includes(id));
    if (syn.length) {
      m.append(h('div.sect', null, 'Synergies (all members assigned)'));
      const away = new Set(ui.api.view.chars().filter((x) => x.away).map((x) => x.id));
      for (const s of syn) {
        const on = s.members.every((mm) => w.state.chars[mm]?.recruited && w.state.chars[mm]?.at && !away.has(mm));
        m.append(h(`div.ro-syn${on ? '.on' : ''}`, null,
          h('div.row', null, h('span.t-strong.grow', null, s.name), on ? h('span.pill.ok', null, icon('check', 12), 'Active') : null),
          h('span.t-small', null, s.members.map((mm) => db.characters.get(mm)?.name ?? mm).join(' + ')),
          h('span.t-small.t-muted', null, Object.entries(s.mods).map(([k, x]) => modText(k, x, disc)).join(', '))));
      }
    }
    if (have) this.assignment(id, v?.away === true, v?.at);
    m.scrollTop = sc;
  }

  private assignment(id: string, away: boolean, at: string | undefined): void {
    const ui = this.ui;
    const db = ui.api.db;
    const w = ui.api.world;
    const m = this.main;
    m.append(h('div.sect', null, 'Assignment'));
    const row = h('div.row');
    if (at) row.append(h('button.btn', { onclick: () => { ui.dispatch({ type: 'assign', who: id, uid: null }); this.update(true); } }, 'Unassign'));
    if (away) row.append(h('span.t-small.t-muted', null, 'Away in the story: back when the chapter ends.'));
    m.append(row);
    if (away) return;
    const p = ui.api.player();
    const sites = w.state.buildings.filter((b) => b.world === w.state.player.world && db.buildings.get(b.id)?.worker).map((b) => {
      const d = db.buildings.get(b.id)!;
      const [fw, fd] = b.rot % 2 ? [d.size[1], d.size[0]] : d.size;
      return { b, d, bonus: bonusAt(w, id, b.id), dist: Math.hypot(b.cx + fw / 2 - p.x, b.cz + fd / 2 - p.z) };
    }).sort((a, b) => b.bonus - a.bonus || a.dist - b.dist).slice(0, 40);
    if (!sites.length) {
      m.append(h('div.t-small.t-muted', null, 'No buildings with a worker slot yet: labs, machines, camps and generators take one.'));
      return;
    }
    for (const s of sites) {
      const who = s.b.worker;
      const whoName = who === 'villager' ? 'a villager' : who ? db.characters.get(who)?.name ?? who : undefined;
      const fac = s.d.facility ? db.data.characters.FACILITIES[s.d.facility] ?? s.d.facility : 'Any work';
      m.append(h(`div.ro-bld${s.b.uid === at ? '.cur' : ''}`, {
        onclick: () => {
          if (s.b.uid === at) return;
          if (ui.dispatch({ type: 'assign', who: id, uid: s.b.uid })) ui.toast({ title: `${db.characters.get(id)?.name} goes to the ${s.d.name}`, kind: 'good', svg: 'person' });
          this.update(true);
        },
        'data-tip': 't', 'data-tt': s.d.name, 'data-tb': `${fac}. ${Math.round(s.dist)} cells away.`,
      },
      h('img', { src: ui.iconUrl(s.b.id, 28), style: 'width:28px;height:28px' }),
      h('div.col.grow', { style: 'gap:0' }, h('span.t-strong.ell', null, s.d.name), h('span.t-small.t-muted.ell', null, s.b.uid === at ? 'Working here' : whoName ? `Now: ${whoName}` : 'Free')),
      h('span.num.t-ok', null, `+${Math.round(s.bonus * 100)}%`)));
    }
  }

  /** for the talk bubble's "People" button */
  select(id: string): void {
    this.sel = id;
  }
}

export { talkLine };
