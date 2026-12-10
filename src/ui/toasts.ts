// Notifications (ART_DIRECTION 4.10): 420 x 64 plates at the top centre with a coloured spine (amber research,
// bad for failures, dawnwater for story beats), a 40 px icon, a title and a short body. Max 3 stacked, 4 s (story 6 s).
import { h } from './dom';
import { icon } from './svg';
import type { Ui } from './index';
import { CLOCK_W } from './hud';

export type ToastKind = 'research' | 'bad' | 'story' | 'good' | 'info' | 'discovery';

const SPINE: Record<ToastKind, string> = {
  research: 'var(--amber-500)', bad: 'var(--bad)', story: 'var(--dawnwater)', good: 'var(--ok)', info: 'var(--slate-500)',
  discovery: 'var(--violet-400)',
};
const GLYPH: Record<ToastKind, [string, string]> = {
  research: ['flask', 'var(--amber-300)'], bad: ['warn', 'var(--bad-text)'], story: ['sunrise', 'var(--dawnwater)'],
  good: ['check', 'var(--ok)'], info: ['help', 'var(--text-muted)'], discovery: ['flask', 'var(--violet-300)'],
};

export class Toasts {
  readonly el = h('div.toasts');
  private last = new Map<string, number>();
  /** the plate showing each message: the same message again replaces it (one plate, fresh timer) */
  private live = new Map<string, HTMLElement>();

  constructor(private readonly ui: Ui, host: HTMLElement) {
    host.appendChild(this.el);
    this.layout();
  }

  layout(): void {
    const { W } = this.ui.size();
    const left = Math.round((W - 420) / 2);
    this.el.style.left = `${left}px`;
    // below the clock when the screen is too narrow for both on one line
    const clockLeft = W - 16 - 224 - 12 - CLOCK_W;
    this.el.style.top = left + 420 > clockLeft - 8 ? '68px' : '16px';
  }

  push(t: { title: string; body?: string; icon?: string; svg?: string; kind: ToastKind }): void {
    this.layout();
    // the same message twice within a second (drag-building into a wall) shows once
    const key = `${t.kind}|${t.title}|${t.body ?? ''}`;
    const now = performance.now();
    if ((this.last.get(key) ?? -1e9) > now - 1000) return;
    this.last.set(key, now);
    const glyph = GLYPH[t.kind];
    const ic = t.icon ? h('img', { src: this.ui.iconUrl(t.icon, 40), alt: '' })
      : icon(t.svg ?? glyph[0], 28);
    if (!t.icon) (ic as SVGElement).style.color = glyph[1];
    const el = h('div.toast', null,
      h('div.pf', null, h('div.pi', null,
        h('span.spine', { style: `background:${SPINE[t.kind]}` }),
        h('div.ti', null, ic),
        h('div.tx', null, h('b.ell', null, t.title), t.body ? h('span', null, t.body) : null))));
    const old = this.live.get(key);
    if (old?.isConnected) old.remove();
    this.live.set(key, el);
    this.el.appendChild(el);
    while (this.el.children.length > 3) this.el.firstElementChild?.remove();
    const life = t.kind === 'story' ? 6000 : 4000;
    window.setTimeout(() => {
      el.classList.add('out');
      window.setTimeout(() => {
        el.remove();
        if (this.live.get(key) === el) this.live.delete(key);
      }, 170);
    }, life);
  }
}
