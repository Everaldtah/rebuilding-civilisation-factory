// The Dyson Swarm (opened beside a Swarm Control Hub): the Roblox edition's Swarm Control Hub panel (Client/DysonSky).
// How far the swarm is, what each category does now, + and - in steps of 5 (taking from or giving to the other two),
// then Apply; the bots; the how-to steps while the Guide is on.
import { dysonView, type DysonView } from '../../sim/dyson';
import { add, clear, fmtCount, h, Memo } from '../dom';
import { Panel } from '../win';
import type { Ui } from '../index';

type Key = 'energy' | 'defense' | 'logistics';
const KEYS: Key[] = ['energy', 'defense', 'logistics'];
const NAMES: Record<Key, string> = { energy: 'Energy collection', defense: 'Defence', logistics: 'Logistics' };
const COLS: Record<Key, string> = { energy: 'rgb(220,176,52)', defense: 'rgb(226,92,80)', logistics: 'rgb(70,170,220)' };

const HOW_TO = [
  'Collector Fabs build Dyson Collectors; Mercury\'s Mass Driver (recipe Launch a Collector) puts each one into orbit. Every launched collector joins the swarm.',
  'Swarm Builder Bots (technology Swarm Builder Bots, paid in Dyson Packs): leave them in any Storehouse. Every 10 s each one lifts a Dyson Collector from any world\'s Storehouse into the swarm. Up to 50 work at once.',
  'Sentinel Bots (technology Sentinel Bots): each one in a Storehouse adds 10 Defence sails on top of your Defence share, up to 100 bots.',
  'Split the swarm here with + and -, then Apply. Energy powers Power Receivers on every world; build one on each world you run.',
  'Defence strikes raiders and Grey Tide units in your system every 5 s. Logistics beams items to fill your interplanetary requests (the Orbital Dispatch list in the Cargo window).',
];

export class DysonWindow extends Panel {
  private box = h('div', { style: 'display:flex;flex-direction:column;gap:6px' });
  /** the split being edited (undefined: the swarm's own) */
  private alloc: Record<Key, number> | undefined;
  private memo = new Memo();

  constructor(ui: Ui) {
    super(ui, { id: 'dyson', title: 'The Dyson Swarm', width: 480, height: 600, pos: (W, _H, w) => [Math.max(8, W - w - 16), 72] });
    this.win.body.append(h('div', { style: 'padding:12px 14px;height:100%;overflow:auto;box-sizing:border-box' }, this.box));
    this.win.onClose = () => ui.closePanel('dyson');
  }

  show(): void {
    this.alloc = undefined;
    this.win.open();
    this.update(true);
  }

  private nudge(k: Key, up: boolean): void {
    const a = { ...(this.alloc ?? dysonView(this.ui.api.world).alloc) };
    const others = KEYS.filter((x) => x !== k);
    if (up) {
      // take it from the largest of the other two
      const o = others.reduce((m, x) => (a[x] > a[m] ? x : m), others[0]!);
      if (a[o] < 5) return;
      a[o] -= 5;
      a[k] += 5;
    } else {
      if (a[k] < 5) return;
      // give it to the smallest of the other two
      const o = others.reduce((m, x) => (a[x] < a[m] ? x : m), others[0]!);
      a[k] -= 5;
      a[o] += 5;
    }
    this.alloc = a;
    this.update(true);
  }

  private apply(): void {
    const a = this.alloc ?? dysonView(this.ui.api.world).alloc;
    if (this.ui.dispatch({ type: 'dysonAlloc', energy: a.energy, defense: a.defense, logistics: a.logistics })) {
      this.ui.toast({ title: 'The swarm is re-tasked', kind: 'good' });
      this.alloc = undefined;
    }
    this.update(true);
  }

  private now(v: DysonView, k: Key): string {
    if (k === 'energy') {
      return v.receivers > 0
        ? `${fmtCount(v.energy)} sails beam ${fmtCount(v.beamKW)} kW: each of your ${v.receivers} Power Receivers gives ${fmtCount(v.receiverKW)} kW (of 20k).`
        : `${fmtCount(v.energy)} sails beam ${fmtCount(v.beamKW)} kW. Build a Power Receiver on each world to use it (5k kW each on its own, up to 20k).`;
    }
    if (k === 'defense') return `${fmtCount(v.defense)} sails strike raiders of this system every 5 s for ${fmtCount(v.strike)} damage.`;
    return `${fmtCount(v.logistics)} sails beam up to ${fmtCount(v.perCycle)} items every 5 s between worlds for your interplanetary requests (${fmtCount(v.moved)} moved so far).`;
  }

  update(force: boolean): void {
    const v = dysonView(this.ui.api.world);
    const guide = this.ui.guide.on();
    const key = JSON.stringify([v, this.alloc, guide]);
    if (!this.memo.changed(key) && !force) return;
    const a = this.alloc ?? v.alloc;
    clear(this.box);
    add(this.box, [
      h('div.t-small.t-muted', null, `${fmtCount(v.units)} of ${fmtCount(v.max)} collectors in orbit (${Math.floor(v.pct * 100)}%). Steer what the swarm does:`),
      h('div.pbar', { style: 'height:10px' }, h('i', { style: `width:${Math.round(v.pct * 100)}%;background:${COLS.energy}` })),
      v.complete ? h('div.t-small.t-strong', null, 'The swarm is complete.') : null,
      v.builders > 0 || v.sentinels > 0
        ? h('div.t-small.t-muted', null, `Bots: ${v.builders} Swarm Builder Bots set a collector from your stores into the swarm every 10 s each (${fmtCount(v.built)} placed so far). ${v.sentinels} Sentinel Bots add ${v.sentinels * 10} defence sails.`)
        : null,
    ]);
    for (const k of KEYS) {
      this.box.append(
        h('div.row', { style: 'gap:6px;margin-top:6px' },
          h('span.grow.t-strong', { style: `color:${COLS[k]}` }, `${NAMES[k]}  ${a[k]}%`),
          h('button.btn.sec', { 'aria-label': `Less ${NAMES[k]}`, onclick: () => this.nudge(k, false) }, '-'),
          h('button.btn.sec', { 'aria-label': `More ${NAMES[k]}`, onclick: () => this.nudge(k, true) }, '+')),
        h('div.t-small.t-muted', null, this.now(v, k)),
      );
    }
    this.box.append(h('div.row', { style: 'gap:6px;margin-top:8px' },
      h('button.btn.pri', { onclick: () => this.apply(), disabled: this.alloc === undefined }, 'Apply'),
      h('button.btn.flat', { onclick: () => this.win.close(true) }, 'Close')));
    if (guide) {
      this.box.append(h('div.t-cap.t-muted', { style: 'margin-top:10px' }, 'How to'),
        ...HOW_TO.map((t, i) => h('div.t-small', null, `${i + 1}. ${t}`)),
        h('div.t-small.t-muted', null, 'Dyson Packs come from the Convergence Lab on Pluto: research Dyson Science there, then make packs from a Statite Frame, a Mercury Kit and a Pluto Kit.'),
        h('div.t-small.t-muted', null, 'Tip: lean on Energy while you build, then shift sails to Defence when raiders come.'));
    }
  }
}
