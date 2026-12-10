// Small DOM and formatting helpers for the UI (no framework). h('div.slot.c', { onclick }, ...children) builds an
// element; numbers follow ART_DIRECTION 2.2 (0-999 as is, 1.0k-9.9k, 10k-999k, 1.0M up; U+2212 minus; units in the
// small face after a thin space).

export type Child = Node | string | number | null | undefined | false | Child[];
type Handler = (e: never) => void;
export type Attrs = Record<string, string | number | boolean | null | undefined | Handler | Partial<CSSStyleDeclaration>>;

/** h('div.a.b', attrs, ...children): tag with classes; attrs: on<event> handlers, style (object or string), data-*, others. */
export function h<T extends HTMLElement = HTMLElement>(sel: string, attrs?: Attrs | null, ...kids: Child[]): T {
  const parts = sel.split('.');
  const e = document.createElement(parts[0] || 'div');
  if (parts.length > 1) e.className = parts.slice(1).join(' ');
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith('on') && typeof v === 'function') {
        e.addEventListener(k.slice(2), v as EventListener);
      } else if (k === 'style') {
        if (typeof v === 'string') e.style.cssText = v;
        else Object.assign(e.style, v);
      } else if (k === 'class') {
        e.className += (e.className ? ' ' : '') + String(v);
      } else if (v === true) {
        e.setAttribute(k, '');
      } else {
        e.setAttribute(k, String(v));
      }
    }
  }
  add(e, kids);
  return e as T;
}

export function add(e: Node, kids: Child[]): void {
  for (const k of kids) {
    if (k === null || k === undefined || k === false) continue;
    if (Array.isArray(k)) add(e, k);
    else if (k instanceof Node) e.appendChild(k);
    else e.appendChild(document.createTextNode(String(k)));
  }
}

export function clear(e: Element): void {
  while (e.firstChild) e.removeChild(e.firstChild);
}

export function setText(e: Element, t: string): void {
  if (e.textContent !== t) e.textContent = t;
}

export function toggle(e: Element, cls: string, on: boolean): void {
  if (e.classList.contains(cls) !== on) e.classList.toggle(cls, on);
}

export function show(e: HTMLElement, on: boolean): void {
  const d = on ? '' : 'none';
  if (e.style.display !== d) e.style.display = d;
}

// ------------------------------------------------------------------------------------------------ numbers
const MINUS = '−';

/** Counts and amounts: 0-999 as is; 1.0k-9.9k with one decimal; 10k-999k; 1.0M and up. */
export function fmtCount(n: number): string {
  const neg = n < 0;
  const a = Math.abs(n);
  let s: string;
  if (a < 1000) s = Number.isInteger(a) ? String(a) : a < 10 ? a.toFixed(1).replace(/\.0$/, '') : String(Math.round(a));
  else if (a < 10_000) s = `${(Math.floor(a / 100) / 10).toFixed(1)}k`;
  else if (a < 1_000_000) s = `${Math.floor(a / 1000)}k`;
  else if (a < 10_000_000) s = `${(Math.floor(a / 100_000) / 10).toFixed(1)}M`;
  else s = `${Math.floor(a / 1_000_000)}M`;
  return neg ? MINUS + s : s;
}

/** A rate or factor with up to `d` decimals, trailing zeros kept to `min` decimals. */
export function fmtDec(n: number, d = 2, min = 0): string {
  const neg = n < 0;
  let s = Math.abs(n).toFixed(d);
  if (d > min) s = s.replace(new RegExp(`(\\.\\d{${min}}\\d*?)0+$`), '$1').replace(/\.$/, '');
  return neg ? MINUS + s : s;
}

/** Durations: 45 s, 3 m 20 s, 1 h 05 m. */
export function fmtDur(sec: number): string {
  if (!Number.isFinite(sec)) return '–';
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return `${s} s`;
  if (s < 3600) {
    const m = Math.floor(s / 60);
    const r = s % 60;
    return r ? `${m} m ${r} s` : `${m} m`;
  }
  const hh = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${hh} h ${String(m).padStart(2, '0')} m`;
}

/** kW value -> [number, unit]. */
export function fmtPower(kw: number): [string, string] {
  const a = Math.abs(kw);
  if (a >= 1000) return [fmtDec(kw / 1000, a >= 10000 ? 0 : 1, 0), 'MW'];
  return [fmtDec(kw, a >= 100 ? 0 : 1, 0), 'kW'];
}

/** <span.num>value</span><span.unit> unit</span> */
export function nu(value: string | number, unit?: string, cls = 'num'): HTMLElement {
  const s = h('span', null, h(`span.${cls.split(' ').join('.')}`, null, String(value)));
  if (unit) s.appendChild(h('span.unit', null, ` ${unit}`));
  return s;
}

const ROMAN = ['I', 'II', 'III', 'IV', 'V'];
export function roman(n: number): string {
  return ROMAN[n - 1] ?? String(n);
}

/** Sentence case for data names that come lower-case (recipe names are ids in the data). */
export function sentence(s: string): string {
  const t = s.replace(/_/g, ' ');
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** Clamp n into [a, b]. */
export const clamp = (n: number, a: number, b: number): number => Math.min(b, Math.max(a, n));

/** Debounce-free "has this value changed" helper for render caches. */
export class Memo {
  private v = '\u0000';
  changed(next: string): boolean {
    if (next === this.v) return false;
    this.v = next;
    return true;
  }
  reset(): void {
    this.v = '\u0000';
  }
}

/** Triggers a file download of text (save export). */
export function download(name: string, text: string, type = 'application/json'): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = h<HTMLAnchorElement>('a', { href: url, download: name, style: 'display:none' });
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Opens a file picker and resolves with the chosen file's text (undefined when cancelled). */
export function pickFile(accept = '.json,application/json'): Promise<{ name: string; text: string } | undefined> {
  return new Promise((resolve) => {
    const inp = h<HTMLInputElement>('input', { type: 'file', accept, style: 'display:none' });
    inp.addEventListener('change', () => {
      const f = inp.files?.[0];
      inp.remove();
      if (!f) return resolve(undefined);
      f.text().then((text) => resolve({ name: f.name, text }), () => resolve(undefined));
    });
    document.body.appendChild(inp);
    inp.click();
  });
}

/** A labelled on/off switch (4.8): click or Space toggles it. */
export function swRow(label: string, on: boolean, change: (on: boolean) => void, sub?: string): HTMLElement {
  const sw = h(`div.sw${on ? '.on' : ''}`, { role: 'switch', tabindex: '0', 'aria-checked': String(on) });
  const flip = () => {
    const v = !sw.classList.contains('on');
    sw.classList.toggle('on', v);
    sw.setAttribute('aria-checked', String(v));
    change(v);
  };
  const row = h('div.row', { style: 'cursor:pointer;min-height:28px', onclick: flip }, sw,
    h('div.col', { style: 'gap:0' }, h('span.t-body', null, label), sub ? h('span.t-small.t-muted', null, sub) : null));
  sw.addEventListener('keydown', (e) => {
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      flip();
    }
  });
  return row;
}
