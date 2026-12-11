// The raid HUD (over the arena, src/render/versus.ts): who and where, the phase and the clock, vaults breached, my
// health / shield / lives, throws and heals left, the fleet, the latest calls, and the Assist / Retreat buttons.
import { add, clear, fmtDur, h, Memo } from './dom';
import type { Ui } from './index';

const CSS = `
.raidhud{position:absolute;left:50%;top:12px;transform:translateX(-50%);min-width:420px;max-width:640px;pointer-events:auto;
  background:rgba(14,18,24,0.86);box-shadow:inset 0 0 0 1px rgba(240,200,120,0.35);padding:8px 12px;display:flex;flex-direction:column;gap:4px;
  font:500 13px/18px var(--font-ui);color:var(--text)}
.raidhud .rh-top{display:flex;gap:10px;align-items:baseline}
.raidhud .rh-title{font-weight:700;color:var(--text-strong);flex:1}
.raidhud .rh-clock{font:700 15px/18px var(--font-num, var(--font-ui));color:#ffd27a}
.raidhud .rh-bars{display:flex;gap:10px;align-items:center}
.raidhud .rh-bar{flex:1;height:8px;background:rgba(0,0,0,0.5);position:relative}
.raidhud .rh-bar>i{position:absolute;left:0;top:0;bottom:0;background:#6fd1ff}
.raidhud .rh-bar.def>i{background:#ff7a64}
.raidhud .rh-bar.sh>i{background:#bfe8ff}
.raidhud .rh-notes{display:flex;flex-direction:column;gap:1px;font-size:12px}
.raidhud .rh-notes .good{color:var(--ok)} .raidhud .rh-notes .bad{color:var(--bad-text)} .raidhud .rh-notes .info{color:var(--text-muted)}
.raidhud .rh-keys{font-size:11px;color:var(--text-muted)}
`;

export class RaidHud {
  readonly el = h('div.raidhud', { style: 'display:none' });
  private memo = new Memo();

  constructor(private readonly ui: Ui, layer: HTMLElement) {
    if (!document.getElementById('rc-raidhud-css')) document.head.appendChild(h('style', { id: 'rc-raidhud-css' }, CSS));
    layer.appendChild(this.el);
  }

  frame(): void {
    const link = this.ui.api.versus();
    const r = link?.view().raid;
    if (!link || !r) {
      if (this.el.style.display !== 'none') this.el.style.display = 'none';
      this.memo.reset();
      return;
    }
    this.el.style.display = '';
    const left = r.phase === 'fight' ? r.endsAt - r.t : Math.max(0, r.startsAt - r.t);
    const key = JSON.stringify([r, Math.ceil(left)]);
    if (!this.memo.changed(key)) return;
    clear(this.el);
    if (r.waiting) {
      this.el.append(h('div.rh-top', null, h('div.rh-title', null, r.waiting)));
      return;
    }
    const raider = r.side === 'raid';
    const phase = r.phase === 'approach' ? 'Approach' : r.phase === 'lobby' ? (raider ? 'Live: get in' : 'Live: they are coming') : r.phase === 'fight' ? 'Raid' : 'Over';
    const me = r.me;
    const bar = (cls: string, frac: number) => h(`div.rh-bar${cls}`, null, h('i', { style: `width:${Math.round(Math.max(0, Math.min(1, frac)) * 100)}%` }));
    add(this.el, [
      h('div.rh-top', null,
        h('div.rh-title', null, `${raider ? 'Raiding' : 'Defending against'} ${r.other}${r.role !== 'solo' ? ' (live)' : ''}`),
        h('div', null, phase),
        h('div.rh-clock', null, fmtDur(Math.ceil(left)))),
      h('div.rh-top', null,
        h('div', { style: 'flex:1' }, `Vaults ${r.breached}/${r.total} breached`),
        h('div', null, `${raider ? 'Defenders' : 'Raiders'} up: ${r.foes}`),
        r.fleet ? h('div', null, `Fleet ${r.fleet.up}/${r.fleet.total}`) : null),
      me ? h('div.rh-bars', null,
        h('span', null, me.down ? 'Down' : `${Math.ceil(me.hp)} hp`), bar(raider ? '' : '.def', me.hp / Math.max(1, me.hpMax)),
        me.shield > 0 ? bar('.sh', Math.min(1, me.shield / 100)) : null,
        h('span', null, `Lives ${me.lives}`), h('span', null, `Throws ${me.throws}`), h('span', null, `Heals ${me.heals}`),
        me.piloting ? h('span', null, 'Piloting') : null) : null,
      h('div.rh-notes', null, ...r.notes.slice(-4).map((n) => h(`div.${n.kind}`, null, n.text))),
      h('div.row', { style: 'gap:6px' },
        h('div.rh-keys.grow', null, 'WASD move · Space attack · X throw · H heal · P pilot · B assist · Backspace retreat'),
        h('button.btn.flat', { onclick: () => link.action('auto') }, r.auto ? 'Assist: on' : 'Assist: off'),
        raider ? h('button.btn.sec', { onclick: () => link.action('retreat') }, 'Retreat') : null),
    ]);
  }
}
