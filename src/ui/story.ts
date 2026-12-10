// Story presentation: the cutscenes the sim plays (chapter intros and outros, the opening, discovery shorts) as a
// dialogue box with speaker portraits, captions and title cards (the source's Client/Cinematics beats say / caption /
// title, original-IP text from data/cinematics.json); arc intro cards, chapter cards, the arc completion screen,
// simple camera pans to whoever speaks, and talking to people in the world. No voice or music: every beat emits a
// typed sound hook (api 'audio' event: cutscene_start, dialogue_line, title_card, arc_complete, ...).
import type { CineBeat, CinematicDef } from '../data/types';
import { talkLine, type SimEvent } from '../sim/index';
import { clear, fmtCount, h } from './dom';
import { icon } from './svg';
import { portrait } from './windows/roster';
import type { Ui } from './index';

type Scene =
  | { kind: 'cine'; id: string }
  | { kind: 'chapter'; id: string }
  | { kind: 'arcIntro'; arc: number }
  | { kind: 'arcDone'; arc: number };

const NARRATOR = new Set(['narrator', 'caption']);

export class StoryDirector {
  readonly el = h('div.story');
  private bars = h('div.bars');
  private catcher = h('div.catch');
  private stage = h('div', { style: 'position:absolute;inset:0;pointer-events:none' });
  private queue: Scene[] = [];
  private cur: { scene: Scene; beats: CineBeat[]; i: number; t: number; shown: number; full: string; auto: number; def?: CinematicDef } | undefined;
  private pausedBefore = false;
  private pausing = false;
  private hudHidden = false;
  private arc = 1;
  private talkEl: HTMLElement | undefined;
  private talkT = 0;
  private cardEl: HTMLElement | undefined;
  private cardT = 0;
  private textEl: HTMLElement | undefined;
  private arcStart = { tick: 0, techs: 0, chapters: 0 };
  /** when the last scene ended: Space / Enter right after it advance nothing (and don't pause the game) */
  private endedAt = -1e9;

  constructor(private readonly ui: Ui) {
    this.el.append(this.bars, this.catcher, this.stage);
    ui.layer.appendChild(this.el);
    this.catcher.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      e.preventDefault();
      this.advance();
    });
    ui.api.on('portraits', () => this.refreshPortraits());
    this.worldChanged(true);
  }

  /** A scene that pauses the game is on screen (cutscene, title card, arc screen). */
  active(): boolean {
    return this.cur !== undefined && this.cur.scene.kind !== 'chapter';
  }

  /** New game / load: forget queued scenes; a brand-new game opens with its first chapter's intro. */
  worldChanged(boot = false): void {
    this.queue = [];
    if (this.cur) this.finish(true);
    this.closeTalk();
    const w = this.ui.api.world;
    this.arc = w.state.arc;
    this.arcStart = { tick: w.state.tick, techs: Object.keys(w.state.research.done).length, chapters: Object.keys(w.state.story.done).length };
    const main = w.state.story.tracks['main'];
    const ch = main?.ch ? w.db.chapters.get(main.ch) : undefined;
    if (w.state.tick === 0 && ch && w.state.settings.story) {
      if (ch.intro) this.queue.push({ kind: 'cine', id: ch.intro });
      this.queue.push({ kind: 'chapter', id: ch.id });
    }
    void boot;
  }

  onSim(e: SimEvent): void {
    const w = this.ui.api.world;
    if (e.type === 'chapter' && e.started) {
      const ch = w.db.chapters.get(e.id);
      if (!ch) return;
      if (e.track === 'main' && ch.arc > this.arc) {
        this.queue.push({ kind: 'arcDone', arc: this.arc });
        this.queue.push({ kind: 'arcIntro', arc: ch.arc });
        this.arc = ch.arc;
      }
      this.queue.push({ kind: 'chapter', id: e.id });
    } else if (e.type === 'cine') {
      // a chapter's intro plays before its chapter card
      const ch = [...w.db.chapters.values()].find((c) => c.intro === e.id);
      const at = ch ? this.queue.findIndex((s) => s.kind === 'chapter' && s.id === ch.id) : -1;
      if (at >= 0) this.queue.splice(at, 0, { kind: 'cine', id: e.id });
      else this.queue.push({ kind: 'cine', id: e.id });
    }
  }

  // ------------------------------------------------------------------------------------------------ playback
  frame(dt: number): void {
    const ui = this.ui;
    if (this.talkEl) {
      this.talkT -= dt;
      if (this.talkT <= 0) this.closeTalk();
    }
    if (this.cardEl && !this.active()) {
      this.cardT -= dt;
      if (this.cardT <= 0) this.closeCard();
    }
    const blocked = ui.title.visible || ui.menu.win.isOpen || ui.newGame.win.isOpen || ui.saves.win.isOpen;
    if (!this.cur && this.queue.length && !blocked) this.start(this.queue.shift()!);
    const c = this.cur;
    if (!c) return;
    c.t += dt;
    // typewriter
    if (this.textEl && c.shown < c.full.length) {
      const cps = ui.prefs.textSpeed > 0 && !ui.root.classList.contains('rm') ? ui.prefs.textSpeed : 1e9;
      c.shown = Math.min(c.full.length, c.shown + cps * dt);
      this.textEl.textContent = c.full.slice(0, Math.floor(c.shown));
    }
    if (c.auto > 0 && c.t >= c.auto) this.advance();
  }

  private start(s: Scene): void {
    const ui = this.ui;
    const db = ui.api.db;
    if (s.kind === 'chapter') {
      this.chapterCard(s.id);
      return;
    }
    let beats: CineBeat[] = [];
    let def: CinematicDef | undefined;
    if (s.kind === 'cine') {
      def = db.data.cinematics.list.find((x) => x.id === s.id);
      if (!def) return;
      beats = def.beats.filter((b) => b.k === 'say' || b.k === 'caption' || b.k === 'title');
      if (!beats.length) return;
      ui.api.cue({ cue: 'cutscene_start', cine: s.id });
    } else if (s.kind === 'arcIntro') {
      beats = [{ k: 'title', t: `ARC ${s.arc}  -  ${db.data.cinematics.ARCS[String(s.arc)] ?? ui.L.arcName(s.arc).toUpperCase()}`, sub: this.arcSub(s.arc) } as CineBeat];
    } else if (s.kind === 'arcDone') {
      beats = [{ k: 'arcdone' } as unknown as CineBeat];
    }
    this.cur = { scene: s, beats, i: -1, t: 0, shown: 0, full: '', auto: 0, ...(def ? { def } : {}) };
    // pause the world while the scene plays
    if (!this.pausing) {
      this.pausedBefore = ui.api.paused;
      ui.api.paused = true;
      this.pausing = true;
    }
    this.closeCard();
    this.closeTalk();
    this.setChrome(true);
    this.advance();
  }

  private arcSub(arc: number): string {
    const w = this.ui.api.world;
    const ch = w.state.story.tracks['main']?.ch;
    const c = ch ? w.db.chapters.get(ch) : undefined;
    return c && c.arc === arc ? `Chapter ${c.id}: ${c.title}` : '';
  }

  /** Next beat (or finish the typewriter first). */
  advance(): void {
    const c = this.cur;
    if (!c) return;
    if (this.textEl && c.shown < c.full.length) {
      c.shown = c.full.length;
      this.textEl.textContent = c.full;
      return;
    }
    c.i += 1;
    c.t = 0;
    c.auto = 0;
    this.textEl = undefined;
    clear(this.stage);
    const b = c.beats[c.i];
    if (!b) {
      this.finish(false);
      return;
    }
    this.beat(b, c.i);
  }

  /** Esc: skip the whole scene. */
  skip(): void {
    if (this.cur) this.finish(false);
  }

  private finish(silent: boolean): void {
    const ui = this.ui;
    const c = this.cur;
    this.cur = undefined;
    this.textEl = undefined;
    this.endedAt = performance.now();
    clear(this.stage);
    if (c?.scene.kind === 'cine' && !silent) ui.api.cue({ cue: 'cutscene_end', cine: c.scene.id });
    const more = this.queue.length > 0 && this.queue[0]!.kind !== 'chapter';
    if (!more) {
      this.setChrome(false);
      if (this.pausing) {
        ui.api.paused = this.pausedBefore;
        this.pausing = false;
      }
      ui.api.camera.follow(true);
    }
    if (!silent && !more && !ui.prefs.tipsSeen['welcome']) window.setTimeout(() => ui.guide.tips.trigger('welcome'), 600);
  }

  private setChrome(on: boolean): void {
    const ui = this.ui;
    this.el.classList.toggle('on', on);
    if (on !== this.hudHidden) {
      this.hudHidden = on;
      ui.hud.root.style.visibility = on ? 'hidden' : '';
      ui.guide.card.el.style.visibility = on ? 'hidden' : '';
      ui.guide.tips.setHidden(on);
      ui.toasts.el.style.visibility = on ? 'hidden' : '';
    }
  }

  private beat(b: CineBeat, i: number): void {
    const ui = this.ui;
    const c = this.cur!;
    const { W, H } = ui.size();
    const kind = (b as { k: string }).k;
    if (kind === 'arcdone') {
      this.arcDone((c.scene as { arc: number }).arc);
      return;
    }
    if (kind === 'title') {
      const tb = b as { t: string; sub?: string };
      ui.api.cue({ cue: 'title_card', cine: c.def?.id ?? `arc${(c.scene as { arc?: number }).arc ?? ''}`, text: tb.t });
      const [k, t] = splitTitle(tb.t);
      this.stage.append(h('div.ttl-card.anim', null, k ? h('div.k', null, k) : null, h('div.t', null, t),
        h('div.rule', null, h('i'), icon('diamond', 10), h('i')), tb.sub ? h('div.s', null, tb.sub) : null));
      c.auto = 4.2;
      return;
    }
    if (kind === 'caption') {
      const cb = b as { t: string };
      const el = h('div.cap', { style: `top:${Math.round(H * 0.62)}px` });
      this.stage.append(el, this.footer(W, H, true));
      this.textEl = el;
      c.full = cb.t;
      c.shown = 0;
      c.auto = 2.6 + cb.t.length / 22;
      ui.api.cue({ cue: 'dialogue_line', cine: c.def?.id ?? '', beat: i, speaker: 'caption' });
      return;
    }
    // say
    const sb = b as { s: string; t: string; e?: string };
    const who = sb.s;
    const ch = ui.api.db.characters.get(who);
    const name = ch?.name ?? ui.api.db.data.cinematics.NAMES[who] ?? (NARRATOR.has(who) ? '' : who.charAt(0).toUpperCase() + who.slice(1));
    const role = ch?.title ?? '';
    const tx = h('div.tx');
    const box = h('div.plate.dlg', { style: `left:${Math.round((W - 820) / 2)}px;top:${Math.round(H - 64 - 24 - 140)}px` },
      h('div.pf', null, h('div.pi', null, portrait(ui, who, 104), h('div.grow', null, h('div.who', null, name, role ? h('span.role', null, role) : null), tx),
        h('div.ft', null, h('span', null, 'Click or Space: next'), h('span', null, 'Esc: skip'), h('span.nx', null, '▼')))));
    box.dataset.who = who;
    box.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      this.advance();
    });
    this.stage.append(box);
    this.textEl = tx;
    c.full = sb.t;
    c.shown = 0;
    ui.api.cue({ cue: 'dialogue_line', cine: c.def?.id ?? '', beat: i, speaker: who });
    // pan to the speaker when they are on the map
    const p = ui.api.people().find((x) => x.key === who);
    if (p) ui.api.camera.pan(p.x, p.z + 1.5, { seconds: 0.8 });
  }

  private footer(W: number, H: number, caption: boolean): HTMLElement {
    void caption;
    return h('div', { style: `position:absolute;left:${Math.round(W / 2 - 120)}px;top:${Math.round(H - 52)}px;width:240px;text-align:center;font:400 11px/16px var(--font-ui);color:var(--text-faint)` },
      'Click or Space: next · Esc: skip');
  }

  private refreshPortraits(): void {
    const box = this.stage.querySelector('.dlg') as HTMLElement | null;
    const who = box?.dataset.who;
    if (box && who) {
      const old = box.querySelector('.pic');
      if (old && !old.querySelector('canvas')) old.replaceWith(portrait(this.ui, who, 104));
    }
    const tb = this.talkEl?.querySelector('.pic');
    const tw = this.talkEl?.dataset.who;
    if (tb && tw && !tb.querySelector('canvas')) tb.replaceWith(portrait(this.ui, tw, 72));
  }

  // ------------------------------------------------------------------------------------------------ cards
  private chapterCard(id: string): void {
    const ui = this.ui;
    const ch = ui.api.db.chapters.get(id);
    if (!ch) return;
    this.closeCard();
    const { W } = ui.size();
    const trackName = ch.track === 'main' ? `Arc ${ch.arc} · ${ui.L.arcName(ch.arc)}` : `Side story · ${ch.track}`;
    this.cardEl = h('div.plate.chcard.anim', { style: `left:${Math.round((W - 460) / 2)}px;top:96px`, onclick: () => this.closeCard() },
      h('div.pf', null, h('div.pi', null, h('div.k', null, `Chapter ${ch.id} · ${trackName}`), h('div.t', null, ch.title),
        ch.summary ? h('div.s', null, ch.summary) : null)));
    ui.layer.appendChild(this.cardEl);
    this.cardT = 6;
    // a short look at where the Guide points first
    const g = ui.guide;
    window.setTimeout(() => {
      g.update(true);
      const t = g.target;
      if (t && !this.active() && ch.track === 'main') {
        const p = ui.api.player();
        if (Math.hypot(t.x - p.x, t.z - p.z) > 8) ui.api.camera.pan(t.x + t.w / 2, t.z + t.d / 2, { seconds: 0.9, hold: 1.2, back: true });
      }
    }, 900);
  }

  /** True while a chapter card is up (first-time tips wait for it on narrow screens). */
  get cardOpen(): boolean {
    return !!this.cardEl;
  }

  closeCard(): void {
    this.cardEl?.remove();
    this.cardEl = undefined;
  }

  private arcDone(arc: number): void {
    const ui = this.ui;
    const w = ui.api.world;
    const db = ui.api.db;
    ui.api.cue({ cue: 'arc_complete', arc });
    const done = Object.keys(w.state.story.done).filter((id) => db.chapters.get(id)?.arc === arc && db.chapters.get(id)?.track === 'main').length;
    const people = Object.keys(w.state.chars).filter((id) => w.state.chars[id]!.recruited).sort();
    const next = db.data.cinematics.ARCS[String(arc + 1)];
    const mainNow = w.state.story.tracks['main']?.ch;
    const nextCh = mainNow ? db.chapters.get(mainNow) : undefined;
    const stat = (v: string, l: string) => h('div.stat', null, h('span.v', null, v), h('span.l', null, l));
    const faces = h('div.faces');
    for (const id of people.slice(0, 12)) {
      const f = portrait(ui, id, 56);
      f.setAttribute('data-tip', 't');
      f.setAttribute('data-tt', db.characters.get(id)?.name ?? id);
      faces.append(f);
    }
    const cont = h<HTMLButtonElement>('button.btn.pri.lg', { onclick: () => this.advance() }, next ? `On to Arc ${arc + 1}` : 'Continue');
    const box = h('div.arcdone', { onpointerdown: (e: PointerEvent) => e.stopPropagation() }, h('div.box', null,
      h('div.k', null, `Arc ${arc} complete`), h('div.t', null, db.data.cinematics.ARCS[String(arc)] ?? ui.L.arcName(arc)),
      h('div.stats', null,
        stat(String(done), 'chapters'), stat(fmtCount(Object.keys(w.state.research.done).length - this.arcStart.techs), 'technologies'),
        stat(String(people.length), 'people in the Dawnhold'), stat(playTime((w.state.tick - this.arcStart.tick) / w.db.hz), 'played')),
      people.length ? faces : null,
      next ? h('div.next', null, `Next: Arc ${arc + 1} · ${next}${nextCh && nextCh.arc === arc + 1 ? `. ${nextCh.summary ?? ''}` : ''}`) : null,
      cont));
    this.stage.append(box);
    this.arcStart = { tick: w.state.tick, techs: Object.keys(w.state.research.done).length, chapters: Object.keys(w.state.story.done).length };
    window.setTimeout(() => cont.focus({ preventScroll: true }), 0);
  }

  // ------------------------------------------------------------------------------------------------ talking
  /** A person in the world was clicked: their line (Teo gives the next step), without pausing. */
  talk(id: string): void {
    const ui = this.ui;
    if (this.active()) return;
    this.closeTalk();
    const db = ui.api.db;
    const c = db.characters.get(id);
    if (!c) return;
    const { W, H } = ui.size();
    const line = talkLine(ui.api.world, id);
    ui.api.cue({ cue: 'talk', char: id });
    ui.api.highlightPerson(id);
    this.talkEl = h('div.plate.dlg.talk', { style: `left:${Math.round((W - 560) / 2)}px;top:${Math.round(H - 16 - 108 - 60 - 110)}px` },
      h('div.pf', null, h('div.pi', null, portrait(ui, id, 72),
        h('div.grow', null, h('div.who', null, c.name, h('span.role', null, c.title)), h('div.tx', null, line),
          h('div.row', { style: 'margin-top:8px;gap:6px' },
            h('button.btn', { style: 'height:28px', onclick: () => { ui.openPanel('roster', id); this.closeTalk(); } }, icon('person', 14), 'People'),
            h('div.grow'),
            h('button.btn', { style: 'height:28px', onclick: () => this.closeTalk() }, 'Close'))))));
    this.talkEl.dataset.who = id;
    ui.layer.appendChild(this.talkEl);
    this.talkT = 10;
  }

  /** A villager was clicked. */
  villager(): void {
    this.ui.toast({ title: 'A villager', body: '"Point us at a job: any building with a worker slot runs faster with one of us."', kind: 'info', svg: 'person' });
  }

  closeTalk(): void {
    if (!this.talkEl) return;
    this.talkEl.remove();
    this.talkEl = undefined;
    this.ui.api.highlightPerson(undefined);
  }

  /** Keys while a scene plays: Space / Enter next, Esc skip; everything else is swallowed. */
  onKey(e: KeyboardEvent): boolean {
    if (!this.active()) {
      if (e.code === 'Escape' && this.talkEl) {
        this.closeTalk();
        return true;
      }
      // the key that ended a scene, pressed again a moment later, is not a pause
      if ((e.code === 'Space' || e.code === 'Enter' || e.code === 'NumpadEnter') && performance.now() - this.endedAt < 700) {
        e.preventDefault();
        return true;
      }
      return false;
    }
    if (e.code === 'Escape') this.skip();
    else if (e.code === 'Space' || e.code === 'Enter' || e.code === 'NumpadEnter') {
      e.preventDefault();
      this.advance();
    }
    return true;
  }
}

/** "ARC 1  -  FIRST LIGHT" -> ["ARC 1", "FIRST LIGHT"] */
function splitTitle(t: string): [string, string] {
  const m = /^(ARC \d+)\s+-\s+(.*)$/.exec(t);
  return m ? [m[1]!, m[2]!] : ['', t];
}

/** Time played for the arc screen: whole minutes ("49 min", "1 h 12 min"); seconds don't matter there. */
function playTime(sec: number): string {
  const m = Math.max(1, Math.round(sec / 60));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}
