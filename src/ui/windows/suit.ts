// The Starward Suit (U): the Roblox edition's Suit panel (Client/UI/Suit) and its HUD card (Client/Suit). The panel:
// the frame worn and its readouts (energy, deflector, air, what the world does to the suit), the module grid (pick a
// module from the backpack list, then click a cell for its top-left corner; click a fitted module to move, turn,
// switch it off or take it out), the detail card, the frames and modules in the backpack, and the last sounder ping.
// R turns the picked / selected module, Delete takes the selected one out (ui/index.ts routes the keys here).
// The HUD card (above the vitals while a suit is worn): energy, deflector, air, the flight / channel state and the
// ability buttons with their cooldowns.
import { suitFits, suitFootprint, suitModule, SUIT_CHASSIS, suitView, type SuitAbility, type SuitModuleDef, type SuitView } from '../../sim/suit';
import { clamp, clear, fmtCount, h, Memo, setText, show } from '../dom';
import { icon } from '../svg';
import { Panel } from '../win';
import type { Ui } from '../index';

const CELL = 46;

/** Client/UI/Suit moduleLines' kind names (the EVA kit's new kinds filled in). */
const KIND: Record<string, string> = {
  solar: 'Power', reactor: 'Power', battery: 'Energy store', cargo: 'Storage', thrust: 'Mobility', servo: 'Mobility', dash: 'Mobility',
  clamps: 'Mobility', drones: 'Weapon', collar: 'Weapon', lens: 'Weapon', coilgun: 'Weapon', lance: 'Weapon', rack: 'Weapon',
  shield: 'Defence', screen: 'Defence', shell: 'Defence', life: 'Life support', bots: 'Utility', sounder: 'Utility', lamp: 'Utility',
  medic: 'Utility', recall: 'Utility', lifeline: 'Utility', filter: 'Hazard filter',
};

const COL = { energy: '#54A0E2', shield: '#4FC3F7', air: '#B2EBF2' };

function moduleLine(m: SuitModuleDef): string {
  return `${KIND[m.kind] ?? m.kind}  ·  ${m.w} x ${m.h}${m.minTier ? '  ·  Mk III frame' : ''}`;
}

function hex(m: SuitModuleDef | undefined, a = 1): string {
  const c = m?.color ?? 'c0c0c0';
  const n = parseInt(c, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

function fmt1(n: number): string {
  return (Math.round(n * 10) / 10).toString();
}

function bar(color: string, height = 8): { el: HTMLElement; fill: HTMLElement; text: HTMLElement } {
  const fill = h('i', { style: `background:${color};box-shadow:none` });
  const text = h('span', { style: 'position:absolute;left:6px;right:6px;top:0;bottom:0;display:flex;align-items:center;font:600 10px/1 var(--font-ui);color:var(--slate-50);text-shadow:0 1px 2px #000;white-space:nowrap;overflow:hidden' });
  const el = h('div.pbar', { style: `height:${height}px;position:relative;width:100%` }, fill, text);
  return { el, fill, text };
}

function setBar(b: { fill: HTMLElement; text: HTMLElement }, f: number, text: string): void {
  b.fill.style.width = `${clamp(f, 0, 1) * 100}%`;
  setText(b.text, text);
}

/** The flight / channel state line (Client/Suit refreshCard). */
function stateText(v: SuitView): string {
  if (v.lifeline !== undefined) return `Lifeline ${v.lifeline.toFixed(1)} s`;
  if (v.recall !== undefined) return `Recall ${v.recall.toFixed(1)} s`;
  if (v.fly === 'void') return 'Open space';
  if (v.fly === 'thrust') return 'Flying';
  if (v.fly === 'glide') return 'Gliding';
  if (v.fly === 'fall') return 'Falling';
  if (v.cap > 0 && v.energy / v.cap < 0.2) return 'Low power';
  return '';
}

function abilityCmd(a: SuitAbility['id']): Parameters<Ui['dispatch']>[0] {
  switch (a) {
    case 'dash': return { type: 'suitDash' };
    case 'pulse': return { type: 'suitPulse' };
    case 'ping': return { type: 'suitPing' };
    case 'recall': return { type: 'suitRecall' };
    default: return { type: 'suitLifeline' };
  }
}

interface Pick {
  mid: string;
  /** moving fitted module idx (else fitting from the backpack) */
  idx?: number;
  r: 0 | 1;
}

export class SuitWindow extends Panel {
  private head = h('div', { style: 'display:flex;align-items:center;gap:10px;min-height:48px' });
  private ebar = bar(COL.energy, 18);
  private status = h('div.t-small.t-muted', { style: 'min-height:16px' });
  private gridBox = h('div', { style: 'position:relative;margin:auto' });
  private detail = h('div.well', { style: 'display:flex;flex-direction:column;gap:6px;padding:10px' });
  private list = h('div', { style: 'display:flex;flex-direction:column;gap:6px;overflow:auto;min-height:0;flex:1' });
  private marks = h('div', { style: 'display:flex;flex-direction:column;gap:2px' });
  private memo = new Memo();
  private pick: Pick | undefined;
  private sel: number | undefined;
  private selMod: string | undefined;
  private hover: [number, number] | undefined;

  constructor(ui: Ui) {
    super(ui, { id: 'suit', title: 'Starward Suit', width: 1000, height: 640 });
    this.win.body.append(
      h('div', { style: 'padding:12px 14px;display:flex;flex-direction:column;gap:8px;height:100%;box-sizing:border-box' },
        this.head, this.ebar.el, this.status,
        h('div', { style: 'display:grid;grid-template-columns:56% 1fr;gap:12px;flex:1;min-height:0' },
          h('div.well', { style: 'display:flex;overflow:auto;padding:10px;min-height:0' }, this.gridBox),
          h('div', { style: 'display:flex;flex-direction:column;gap:8px;min-height:0;min-width:0' },
            this.detail,
            h('div.t-cap.t-muted', null, 'In your backpack'),
            this.list,
            this.marks)),
        h('div.t-small.t-muted', null,
          'Click a module, then a cell (its top-left corner). R turns it, Delete takes the selected module out. Fly: hold Shift. Q dash, V pulse, N ping, Y Lifeline burn.')),
    );
    this.win.onClose = () => {
      this.pick = undefined;
      this.hover = undefined;
      ui.closePanel('suit');
    };
  }

  show(): void {
    this.win.open();
    this.update(true);
  }

  private run(cmd: Parameters<Ui['dispatch']>[0]): boolean {
    const ok = this.ui.dispatch(cmd);
    this.update(true);
    return ok;
  }

  // ---------------------------------------------------------------------------------------------- actions
  /** R: turn the picked module, or the selected fitted one in place. */
  turn(): void {
    if (this.pick) {
      this.pick.r = this.pick.r === 1 ? 0 : 1;
      this.update(true);
      return;
    }
    const v = suitView(this.ui.api.world);
    const e = this.sel !== undefined ? v.grid[this.sel] : undefined;
    if (e) this.run({ type: 'suitMove', i: this.sel!, x: e.x, y: e.y, r: e.r === 1 ? 0 : 1 });
  }

  /** Delete: the selected fitted module back to the backpack. */
  takeOut(): void {
    const v = suitView(this.ui.api.world);
    if (this.sel === undefined || !v.grid[this.sel]) return;
    const i = this.sel;
    this.sel = undefined;
    this.run({ type: 'suitTake', i });
  }

  private commit(x: number, y: number): void {
    const pk = this.pick;
    const v = suitView(this.ui.api.world);
    const m = pk ? suitModule(pk.mid) : undefined;
    if (!pk || !m || !v.chassis) return;
    const [w, hh] = suitFootprint(m, pk.r);
    const cx = clamp(x, 0, Math.max(0, v.w - w));
    const cy = clamp(y, 0, Math.max(0, v.h - hh));
    this.pick = undefined;
    if (pk.idx !== undefined) {
      this.sel = pk.idx;
      this.run({ type: 'suitMove', i: pk.idx, x: cx, y: cy, r: pk.r });
    } else if (this.run({ type: 'suitPlace', m: pk.mid, x: cx, y: cy, r: pk.r })) {
      this.sel = suitView(this.ui.api.world).grid.length - 1;
      this.selMod = undefined;
    }
  }

  private clickCell(x: number, y: number): void {
    if (this.pick) {
      this.commit(x, y);
      return;
    }
    this.sel = this.entryAt(x, y);
    this.selMod = undefined;
    this.update(true);
  }

  private entryAt(x: number, y: number): number | undefined {
    const v = suitView(this.ui.api.world);
    for (let i = 0; i < v.grid.length; i++) {
      const e = v.grid[i]!;
      const m = suitModule(e.m);
      if (!m) continue;
      const [w, hh] = suitFootprint(m, e.r);
      if (x >= e.x && x < e.x + w && y >= e.y && y < e.y + hh) return i;
    }
    return undefined;
  }

  // ---------------------------------------------------------------------------------------------- drawing
  update(force: boolean): void {
    const w = this.ui.api.world;
    const v = suitView(w);
    if (this.sel !== undefined && !v.grid[this.sel]) this.sel = undefined;
    this.readouts(v);
    const key = JSON.stringify([v.chassis, v.grid, v.off, v.bagChassis, v.bagModules, v.unlocked, v.slots, v.cap, v.drones, v.pack, fmt1(v.sun),
      this.pick, this.sel, this.selMod, this.hover, v.marks.length, v.marks[0]]);
    if (!this.memo.changed(key) && !force) return;
    this.drawHead(v);
    this.drawGrid(v);
    this.drawDetail(v);
    this.drawList(v);
    this.drawMarks(v);
  }

  private readouts(v: SuitView): void {
    if (!v.chassis) {
      setBar(this.ebar, 0, 'Energy: wear the suit');
    } else {
      let t = `Energy ${fmtCount(Math.floor(v.energy))} / ${fmtCount(v.cap)} kJ    making ${fmt1(v.gen)} kW, using ${fmt1(v.draw)} kW`;
      if (v.shieldMax > 0) t += `    Deflector ${Math.floor(v.shield)} / ${v.shieldMax}`;
      if (v.o2 !== undefined && v.o2Max > 0) t += `    Air ${Math.floor(v.o2)} / ${v.o2Max} s`;
      setBar(this.ebar, v.cap > 0 ? v.energy / v.cap : 0, t);
    }
    const bits: string[] = [];
    if (v.chassis) {
      const st = stateText(v);
      if (st) bits.push(st);
      if (!v.filtersOn) bits.push('Hazard filters: no power');
      if (v.relied) bits.push(v.refill ? 'Air: refilling' : 'Air: on the suit');
      else if (v.refill && v.o2 !== undefined) bits.push('Air: refilling');
    }
    bits.push(`Sun here x${v.sun.toFixed(2)}`);
    bits.push(`Thrust cost here x${v.gfac.toFixed(2)}`);
    if (v.void) bits.push('Open space: void flight with a Vector Drive');
    else if (v.lowG) bits.push('Low gravity');
    setText(this.status, bits.join('  ·  '));
  }

  private drawHead(v: SuitView): void {
    clear(this.head);
    if (!v.chassis) {
      this.head.append(h('div', { style: 'display:flex;flex-direction:column;gap:2px;flex:1' },
        h('span.t-h2', null, 'No suit worn'),
        h('span.t-small.t-muted', null, v.unlocked ? 'Wear a Starward Suit from your backpack (right).' : 'Research the Starward Suit (Mars) to make one.')));
      return;
    }
    const bits = [`${v.w} x ${v.h} grid`, `${fmtCount(v.cap)} kJ store`];
    if (v.slots > 0) bits.push(`+${v.slots} backpack slots`);
    if (v.drones > 0) bits.push(`${v.drones} drones`);
    if (v.pack) bits.push('thrusters');
    bits.push(`Sun here x${v.sun.toFixed(2)}`);
    this.head.append(
      h('img', { src: this.ui.iconUrl(v.chassis, 44), alt: '', style: 'width:44px;height:44px' }),
      h('div', { style: 'display:flex;flex-direction:column;gap:2px;flex:1;min-width:0' },
        h('span.t-h2', null, v.name ?? v.chassis),
        h('span.t-small.t-muted', null, bits.join('  ·  '))),
      h('button.btn.dan', { onclick: () => this.run({ type: 'suitUnwear' }) }, 'Take off'),
    );
  }

  private drawGrid(v: SuitView): void {
    clear(this.gridBox);
    if (!v.chassis) {
      this.gridBox.style.width = '';
      this.gridBox.style.height = '';
      this.gridBox.append(h('div.t-small.t-muted', { style: 'padding:20px;text-align:center' }, 'Wear a Starward Suit to fit modules.'));
      return;
    }
    this.gridBox.style.width = `${v.w * CELL}px`;
    this.gridBox.style.height = `${v.h * CELL}px`;
    for (let y = 0; y < v.h; y++) {
      for (let x = 0; x < v.w; x++) {
        this.gridBox.append(h('div', {
          style: `position:absolute;left:${x * CELL + 2}px;top:${y * CELL + 2}px;width:${CELL - 4}px;height:${CELL - 4}px;background:var(--slate-800);border:1px solid var(--slate-600);border-radius:5px;box-sizing:border-box;cursor:pointer`,
          onclick: () => this.clickCell(x, y),
          onmouseenter: () => {
            if (this.hover?.[0] === x && this.hover[1] === y) return;
            this.hover = [x, y];
            if (this.pick) this.update(true);
          },
        }));
      }
    }
    v.grid.forEach((e, i) => {
      const m = suitModule(e.m);
      if (!m) return;
      const [w, hh] = suitFootprint(m, e.r);
      const off = !!v.off[m.id];
      const selected = this.sel === i;
      const px = Math.min(30, Math.min(w, hh) * CELL - 18);
      this.gridBox.append(h('div', {
        'data-tip': 't', 'data-tt': m.name, 'data-tb': m.stat ?? '',
        style: `position:absolute;left:${e.x * CELL + 3}px;top:${e.y * CELL + 3}px;width:${w * CELL - 6}px;height:${hh * CELL - 6}px;`
          + `background:${hex(m, off ? 0.4 : 0.9)};border:${selected ? '3px solid var(--amber-400)' : '1px solid var(--slate-900)'};border-radius:7px;`
          + 'box-sizing:border-box;pointer-events:none;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;overflow:hidden',
      },
      h('img', { src: this.ui.iconUrl(m.id, px), alt: '', style: `width:${px}px;height:${px}px` }),
      h('span', { style: 'font:800 10px/1 var(--font-ui);color:var(--slate-900)' }, m.tag ?? ''),
      off ? h('span', { style: 'position:absolute;left:4px;top:2px;font:800 10px/1 var(--font-ui);color:var(--bad)' }, 'OFF') : null));
    });
    // the picked module's ghost under the pointer
    const pk = this.pick;
    const hv = this.hover;
    const m = pk ? suitModule(pk.mid) : undefined;
    if (pk && hv && m) {
      const [w, hh] = suitFootprint(m, pk.r);
      const x = clamp(hv[0], 0, Math.max(0, v.w - w));
      const y = clamp(hv[1], 0, Math.max(0, v.h - hh));
      const fit = suitFits(v.chassis, v.grid, pk.mid, x, y, pk.r, pk.idx);
      this.gridBox.append(h('div', {
        'data-tip': fit.ok ? undefined : 't', 'data-tt': fit.ok ? undefined : fit.error,
        style: `position:absolute;left:${x * CELL + 3}px;top:${y * CELL + 3}px;width:${w * CELL - 6}px;height:${hh * CELL - 6}px;`
          + `background:${fit.ok ? 'rgba(242,177,52,0.55)' : 'rgba(229,72,77,0.55)'};border-radius:7px;pointer-events:none;`
          + 'display:flex;align-items:center;justify-content:center;font:800 11px/1 var(--font-ui);color:var(--slate-900)',
      }, m.tag ?? ''));
    }
  }

  private drawDetail(v: SuitView): void {
    clear(this.detail);
    let m: SuitModuleDef | undefined;
    let idx: number | undefined;
    if (this.pick) m = suitModule(this.pick.mid);
    else if (this.sel !== undefined && v.grid[this.sel]) {
      idx = this.sel;
      m = suitModule(v.grid[this.sel]!.m);
    } else if (this.selMod) m = suitModule(this.selMod);
    if (!m) {
      this.detail.append(h('div.t-small.t-muted', null, v.chassis
        ? 'Pick a module from your backpack (below) and click a cell to fit it. Click a fitted module to move, turn, switch off or take it out.'
        : 'Wear a Starward Suit to fit modules.'));
      return;
    }
    const acts = h('div', { style: 'display:flex;gap:6px;flex-wrap:wrap' });
    const act = (text: string, cls: string, fn: () => void, ic?: string) =>
      acts.append(h(`button.btn.${cls}`, { onclick: fn }, ic ? icon(ic, 14) : null, text));
    const mod = m;
    if (this.pick) {
      act('Turn (R)', 'sec', () => this.turn(), 'rotate');
      act('Cancel', 'sec', () => {
        this.pick = undefined;
        this.update(true);
      });
    } else if (idx !== undefined) {
      const e = v.grid[idx]!;
      const i = idx;
      act('Move', 'sec', () => {
        this.pick = { mid: e.m, idx: i, r: e.r };
        this.update(true);
      });
      act('Turn (R)', 'sec', () => this.turn(), 'rotate');
      if (mod.kind !== 'cargo' && mod.kind !== 'battery') {
        const off = !!v.off[mod.id];
        act(off ? 'Switch on' : 'Switch off', 'sec', () => this.run({ type: 'suitToggle', m: mod.id, on: off }));
      }
      act('Take out', 'dan', () => this.takeOut(), 'trash');
    } else {
      const n = v.bagModules.find((b) => b.id === mod.id)?.n ?? 0;
      act('Fit', 'pri', () => {
        if (n > 0 && v.chassis) {
          this.pick = { mid: mod.id, r: 0 };
          this.update(true);
        }
      });
    }
    this.detail.append(
      h('div', { style: 'display:flex;gap:8px;align-items:center' },
        h('img', { src: this.ui.iconUrl(mod.id, 40), alt: '', style: 'width:40px;height:40px' }),
        h('div', { style: 'display:flex;flex-direction:column;gap:2px;min-width:0' },
          h('span.t-strong', null, mod.name),
          h('span.t-small.t-muted', null, moduleLine(mod)))),
      h('div.t-small', null, mod.stat ?? ''),
      acts,
    );
    if (this.pick) this.detail.append(h('div.t-small.t-muted', null, 'Click a cell for its top-left corner.'));
  }

  private drawList(v: SuitView): void {
    clear(this.list);
    for (const c of v.bagChassis) {
      const ch = SUIT_CHASSIS[c.id]!;
      this.list.append(h('div.well', { style: 'display:flex;align-items:center;gap:8px;padding:6px 8px' },
        h('img', { src: this.ui.iconUrl(c.id, 40), alt: '', style: 'width:40px;height:40px' }),
        h('div', { style: 'display:flex;flex-direction:column;gap:2px;flex:1;min-width:0' },
          h('span.t-strong', null, ch.name),
          h('span.t-small.t-muted', null, `${ch.w} x ${ch.h} grid  ·  ${c.n} in backpack`)),
        h('button.btn.pri', { onclick: () => this.run({ type: 'suitWear', id: c.id }) }, v.chassis ? 'Swap in' : 'Wear')));
    }
    if (v.bagModules.length === 0 && v.bagChassis.length === 0) {
      this.list.append(h('div.t-small.t-muted', null,
        'No suit modules in your backpack. Make them at a workbench or with the Craft menu once researched (Knowledge, Mars: Starward Suit).'));
      return;
    }
    for (const b of v.bagModules) {
      const m = suitModule(b.id)!;
      const on = this.selMod === m.id || (this.pick?.mid === m.id && this.pick.idx === undefined);
      this.list.append(h('div.well', {
        style: `display:flex;align-items:center;gap:8px;padding:6px 8px;cursor:pointer;${on ? 'outline:2px solid var(--amber-400)' : ''}`,
        onclick: () => {
          this.selMod = m.id;
          this.sel = undefined;
          this.pick = v.chassis ? { mid: m.id, r: 0 } : undefined;
          this.update(true);
        },
      },
      h('div', { style: `width:6px;align-self:stretch;border-radius:3px;background:${hex(m)}` }),
      h('img', { src: this.ui.iconUrl(m.id, 34), alt: '', style: 'width:34px;height:34px' }),
      h('div', { style: 'display:flex;flex-direction:column;gap:2px;flex:1;min-width:0' },
        h('span.t-strong', null, m.name),
        h('span.t-small.t-muted', null, moduleLine(m))),
      h('span.t-strong', null, `x${fmtCount(b.n)}`)));
    }
  }

  private drawMarks(v: SuitView): void {
    clear(this.marks);
    show(this.marks, v.marks.length > 0);
    if (v.marks.length === 0) return;
    const p = this.ui.api.world.state.player;
    const dir = (dx: number, dz: number) => {
      const a = (Math.atan2(dx, -dz) * 180) / Math.PI;
      return ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(((a + 360) % 360) / 45) % 8]!;
    };
    const list = v.marks.map((k) => ({ k, d: Math.hypot(k.x - p.x, k.z - p.z) })).sort((a, b) => a.d - b.d).slice(0, 8);
    this.marks.append(h('div.t-cap.t-muted', null, `Last ping: ${v.marks.length} marked`));
    for (const { k, d } of list) {
      this.marks.append(h('div.t-small', null, `${k.label}  ·  ${Math.round(d)} cells ${dir(k.x - p.x, k.z - p.z)}`));
    }
  }
}

// ------------------------------------------------------------------------------------------------ the HUD card
/** Energy, deflector and air bars, the state line and the ability buttons (Client/Suit's HUD card). */
export class SuitCard {
  readonly p: { el: HTMLElement; in: HTMLElement };
  private state = h('span', { style: 'font:700 11px/16px var(--font-ui);color:var(--slate-200);text-align:right;flex:1' });
  private e = bar(COL.energy, 14);
  private s = bar(COL.shield, 10);
  private o = bar(COL.air, 10);
  private row = h('div', { style: 'display:flex;gap:4px;flex-wrap:wrap' });
  private btns = new Map<string, HTMLButtonElement>();
  private memo = new Memo();
  /** which rows show (a change lays the HUD out again: the card grows upwards from the vitals) */
  private sig = '';

  constructor(private readonly ui: Ui) {
    const inner = h('div.pi', { style: 'display:flex;flex-direction:column;gap:4px;padding:6px 10px' });
    this.p = { el: h('div.plate.suitcard', null, h('div.pf', null, inner)), in: inner };
    inner.append(
      h('div', { style: 'display:flex;align-items:center;gap:6px' },
        h('button.btn.s24', { 'data-tip': 't', 'data-tt': 'Starward Suit', 'data-hint': 'U: the suit panel', onclick: () => ui.togglePanel('suit') },
          icon('grid', 14), 'STARWARD SUIT'),
        this.state),
      this.e.el, this.s.el, this.o.el, this.row,
    );
  }

  /** Returns true when the card's rows changed (the HUD lays out again). */
  update(): boolean {
    const v = suitView(this.ui.api.world);
    const on = !!v.chassis;
    show(this.p.el, on);
    const key = JSON.stringify(on ? [Math.floor(v.energy), v.cap, fmt1(v.gen), fmt1(v.draw), Math.floor(v.shield), v.shieldMax,
      v.o2 !== undefined ? Math.floor(v.o2) : -1, v.o2Max, stateText(v), v.abilities.map((a) => [a.id, Math.ceil(a.left)])] : 0);
    if (!this.memo.changed(key)) return false;
    const before = this.sig;
    if (!on) {
      this.sig = '';
      return before !== '';
    }
    setBar(this.e, v.cap > 0 ? v.energy / v.cap : 0, `${fmtCount(Math.floor(v.energy))} / ${fmtCount(v.cap)} kJ   +${fmt1(v.gen)}  -${fmt1(v.draw)} kW`);
    show(this.s.el, v.shieldMax > 0);
    if (v.shieldMax > 0) setBar(this.s, v.shield / v.shieldMax, `Deflector ${Math.floor(v.shield)} / ${v.shieldMax}`);
    const air = v.o2 !== undefined && v.o2Max > 0;
    show(this.o.el, air);
    if (air) setBar(this.o, v.o2! / v.o2Max, v.o2! <= v.o2Reserve ? `Air on reserve ${Math.floor(v.o2!)} s` : `Air ${Math.floor(v.o2!)} s`);
    const st = stateText(v);
    setText(this.state, st);
    this.state.style.color = st === 'Low power' ? 'var(--bad)' : 'var(--slate-200)';
    // ability buttons: label + key, or the seconds left
    const want = new Set(v.abilities.map((a) => a.id));
    for (const [id, b] of this.btns) {
      if (!want.has(id as SuitAbility['id'])) {
        b.remove();
        this.btns.delete(id);
      }
    }
    for (const a of v.abilities) {
      let b = this.btns.get(a.id);
      if (!b) {
        const m = a.module ? suitModule(a.module) : undefined;
        b = h<HTMLButtonElement>('button.btn.s24', {
          'data-tip': 't', 'data-tt': m?.name ?? a.label, 'data-tb': m?.stat ?? '', 'data-hint': a.key ? `${a.key}: ${a.label.toLowerCase()}` : undefined,
          onclick: () => this.ui.dispatch(abilityCmd(a.id)),
        });
        this.btns.set(a.id, b);
      }
      setText(b, a.left > 0.05 ? `${a.label} ${Math.ceil(a.left)}` : a.key ? `${a.label} ${a.key}` : a.label);
      b.disabled = a.left > 0.05;
    }
    this.row.replaceChildren(...v.abilities.map((a) => this.btns.get(a.id)!));
    show(this.row, v.abilities.length > 0);
    this.sig = `${v.shieldMax > 0}:${air}:${v.abilities.length}`;
    return this.sig !== before;
  }
}
