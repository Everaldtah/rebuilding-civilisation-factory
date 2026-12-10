// Slot builder (ART_DIRECTION 4.4): standard 44, compact 36, mini 28, build 52, large 64. Icons always come from
// GameApi.icons (iconFor/iconUrl), at the device size for the current UI scale.
import { fmtCount, h } from './dom';
import { icon } from './svg';
import type { Ui } from './index';

export type SlotSize = 's' | 'c' | 'm' | 'b' | 'l';
const ICON_PX: Record<SlotSize, number> = { s: 32, c: 28, m: 24, b: 40, l: 48 };

export interface SlotOpts {
  id?: string;
  size?: SlotSize;
  count?: number | string;
  countBad?: boolean;
  /** data-tip key (defaults to item:<id>) */
  tip?: string | null;
  hint?: string;
  sel?: boolean;
  ghost?: boolean;
  dim?: boolean;
  locked?: boolean;
  closed?: boolean;
  raised?: boolean;
  key?: string;
  /** 0..1 crafting progress bar */
  progress?: number;
  era?: string;
  pips?: [number, number];
  /** item id the slot can be dragged out as (to the quickbar) */
  drag?: string;
  onClick?: (e: MouseEvent) => void;
  onContext?: (e: MouseEvent) => void;
  attrs?: Record<string, string>;
}

export function slot(ui: Ui, o: SlotOpts): HTMLElement {
  const size = o.size ?? 's';
  const cls = ['slot'];
  if (size !== 's') cls.push(size);
  if (o.sel) cls.push('sel');
  if (o.ghost) cls.push('ghost');
  if (o.dim) cls.push('dim');
  if (o.locked) cls.push('locked');
  if (o.closed) cls.push('closed');
  if (o.raised) cls.push('raised');
  if (o.onClick || o.onContext || o.drag) cls.push('act');
  const e = h(`div.${cls.join('.')}`);
  if (o.id) {
    e.appendChild(h('img', { src: ui.iconUrl(o.id, ICON_PX[size]), alt: '', draggable: 'false' }));
    const tip = o.tip === undefined ? `item:${o.id}` : o.tip;
    if (tip) e.dataset.tip = tip;
  } else if (o.tip) e.dataset.tip = o.tip;
  if (o.hint) e.dataset.hint = o.hint;
  if (o.locked) e.appendChild(h('span.lk', null, icon('lock', 12)));
  if (o.count !== undefined && o.count !== '' && !o.ghost) {
    e.appendChild(h(`span.cnt${o.countBad ? '.bad' : ''}`, null, typeof o.count === 'number' ? fmtCount(o.count) : o.count));
  }
  if (o.key) e.appendChild(h('span.key', null, o.key));
  if (o.progress !== undefined) e.appendChild(h('span.sbar', null, h('i', { style: `width:${Math.round(Math.min(1, Math.max(0, o.progress)) * 100)}%` })));
  if (o.era) e.appendChild(h('span.era', { style: `background:${o.era}` }));
  if (o.pips) {
    const p = h('span.pips');
    for (let i = 1; i <= o.pips[1]; i++) p.appendChild(h(`i${i <= o.pips[0] ? '.on' : ''}`));
    e.appendChild(p);
  }
  if (o.attrs) for (const [k, v] of Object.entries(o.attrs)) e.setAttribute(k, v);
  if (o.onClick) e.addEventListener('click', o.onClick as EventListener);
  if (o.onContext) {
    e.addEventListener('contextmenu', (ev) => {
      ev.preventDefault();
      o.onContext!(ev);
    });
  }
  if (o.drag) ui.drag.source(e, o.drag);
  return e;
}
