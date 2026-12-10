// Windows (ART_DIRECTION 4.1, 4.2): chamfered slate plates with a tally-hatch title bar that drags (snapping to the
// screen edges within 12 px), a close button, Escape to close the top window, z-order on click, and a scrim with a
// desaturated world behind modal windows. Windows are built once and shown/hidden, so they open instantly.
import { clamp, h } from './dom';
import { icon } from './svg';
import type { Ui } from './index';

export interface WinOpts {
  id: string;
  title: string;
  width: number;
  height?: number;
  /** scrim + desaturated world behind it */
  modal?: boolean;
  /** full screen minus 16 px margins (not draggable) */
  full?: boolean;
  /** 48 px title bar with the display face (full-screen screens) */
  big?: boolean;
  /** default position (top-left, layer px) for a window of size w x h on a W x H layer; default: centred */
  pos?: (W: number, H: number, w: number, h: number) => [number, number];
  /** extra class on the root */
  cls?: string;
  /** no close button (title screen) */
  noClose?: boolean;
}

export class Win {
  readonly root: HTMLElement;
  readonly tb: HTMLElement;
  readonly body: HTMLElement;
  readonly titleEl: HTMLElement;
  readonly subEl: HTMLElement;
  readonly extra: HTMLElement;
  readonly buttons: HTMLElement;
  isOpen = false;
  /** user closed it (close button, Escape) */
  onClose: (() => void) | undefined;
  /** fills the content before the window is measured and placed */
  onOpen: (() => void) | undefined;
  private placed = false;
  x = 0;
  y = 0;

  constructor(private readonly ui: Ui, readonly opts: WinOpts) {
    this.titleEl = h(`span.ttl.${opts.big ? 't-disp' : 't-h1'}`, null, opts.title);
    this.subEl = h('span.sub.t-small.t-muted');
    this.extra = h('div.tbb');
    this.buttons = h('div.tbb');
    if (!opts.noClose) {
      const close = h('button.btn.ib.s24.flat', {
        'data-tip': 't', 'data-tt': 'Close', 'data-hint': 'Esc: close', 'aria-label': 'Close',
        onclick: () => this.close(true),
      }, icon('close', 12));
      this.buttons.appendChild(close);
    }
    this.tb = h(`div.tb${opts.big ? '.big' : ''}`, null, this.titleEl, this.subEl, h('div.hatch'), this.extra, this.buttons);
    this.body = h('div.wb');
    this.root = h(`div.win${opts.cls ? `.${opts.cls}` : ''}`, { 'data-win': opts.id, style: 'display:none' },
      h('div.wf', null, h('div.wi', null, this.tb, this.body)));
    this.root.addEventListener('pointerdown', () => ui.wins.front(this), { capture: true });
    if (!opts.full) this.dragOn();
    else this.tb.style.cursor = 'default';
  }

  setTitle(t: string, sub = ''): void {
    if (this.titleEl.textContent !== t) this.titleEl.textContent = t;
    if (this.subEl.textContent !== sub) this.subEl.textContent = sub;
  }

  private dragOn(): void {
    let start: { px: number; py: number; x: number; y: number } | undefined;
    this.tb.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || (e.target as HTMLElement).closest('button,input,.tbb')) return;
      start = { px: e.clientX, py: e.clientY, x: this.x, y: this.y };
      this.tb.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    this.tb.addEventListener('pointermove', (e) => {
      if (!start) return;
      const s = this.ui.scale;
      this.moveTo(start.x + (e.clientX - start.px) / s, start.y + (e.clientY - start.py) / s, true);
    });
    const end = () => {
      start = undefined;
    };
    this.tb.addEventListener('pointerup', end);
    this.tb.addEventListener('pointercancel', end);
  }

  moveTo(x: number, y: number, snap = false): void {
    const { W, H } = this.ui.size();
    const w = this.root.offsetWidth;
    const hh = this.root.offsetHeight;
    if (snap) {
      if (Math.abs(x) < 12) x = 0;
      if (Math.abs(y) < 12) y = 0;
      if (Math.abs(W - (x + w)) < 12) x = W - w;
      if (Math.abs(H - (y + hh)) < 12) y = H - hh;
    }
    // keep the title bar reachable
    x = clamp(x, -w + 80, W - 80);
    y = clamp(y, 0, H - 36);
    this.x = x;
    this.y = y;
    this.root.style.left = `${Math.round(x)}px`;
    this.root.style.top = `${Math.round(y)}px`;
  }

  /** Size and position for the current layer size. */
  layout(force = false): void {
    const { W, H } = this.ui.size();
    const o = this.opts;
    if (o.full) {
      this.root.style.left = '16px';
      this.root.style.top = '16px';
      this.root.style.width = `${W - 32}px`;
      this.root.style.height = `${H - 32}px`;
      return;
    }
    this.root.style.width = `${Math.min(o.width, W - 16)}px`;
    if (o.height) this.root.style.height = `${Math.min(o.height, H - 16)}px`;
    this.root.style.maxHeight = `${H - 16}px`;
    if (!this.placed || force) {
      const w = Math.min(o.width, W - 16);
      const hh = o.height ? Math.min(o.height, H - 16) : this.root.offsetHeight;
      const [x, y] = o.pos ? o.pos(W, H, w, hh) : [(W - w) / 2, Math.max(8, (H - hh) / 2)];
      this.placed = true;
      this.moveTo(x, y);
    } else {
      this.moveTo(this.x, this.y);
    }
    // a window whose content grew keeps its bottom edge on screen
    const hh = this.root.offsetHeight;
    if (this.y + hh > H - 8) this.moveTo(this.x, Math.max(8, H - 8 - hh));
  }

  open(): void {
    if (this.isOpen) {
      this.ui.wins.front(this);
      return;
    }
    this.onOpen?.();
    this.isOpen = true;
    this.root.style.display = '';
    this.root.classList.remove('anim-out');
    this.root.classList.add('anim-in');
    window.setTimeout(() => this.root.classList.remove('anim-in'), 160);
    this.ui.wins.add(this);
    this.layout();
  }

  /** user: true when the player closed it (fires onClose). */
  close(user = false): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.ui.wins.remove(this);
    this.root.classList.remove('anim-in');
    this.root.classList.add('anim-out');
    window.setTimeout(() => {
      if (!this.isOpen) this.root.style.display = 'none';
      this.root.classList.remove('anim-out');
    }, 100);
    void user;
    this.onClose?.();
  }
}

export class WindowManager {
  readonly host: HTMLElement;
  private scrim: HTMLElement;
  private stack: Win[] = [];

  constructor(private readonly ui: Ui, parent: HTMLElement) {
    this.host = h('div', { style: 'position:absolute;inset:0;pointer-events:none' });
    this.scrim = h('div.scrim', { style: 'display:none' });
    this.scrim.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      const top = this.stack[this.stack.length - 1];
      if (top && top.opts.modal && !top.opts.noClose) top.close(true);
    });
    this.host.appendChild(this.scrim);
    parent.appendChild(this.host);
  }

  register(w: Win): void {
    this.host.appendChild(w.root);
  }

  add(w: Win): void {
    this.stack = this.stack.filter((x) => x !== w);
    this.stack.push(w);
    this.restack();
  }

  remove(w: Win): void {
    this.stack = this.stack.filter((x) => x !== w);
    this.restack();
  }

  front(w: Win): void {
    if (this.stack[this.stack.length - 1] === w || !w.isOpen) return;
    // a window never rises above an open modal unless it is modal itself
    const topModal = [...this.stack].reverse().find((x) => x.opts.modal);
    if (topModal && !w.opts.modal && this.stack.indexOf(topModal) > this.stack.indexOf(w)) return;
    this.add(w);
  }

  top(): Win | undefined {
    return this.stack[this.stack.length - 1];
  }

  open(): Win[] {
    return [...this.stack];
  }

  anyModal(): boolean {
    return this.stack.some((w) => w.opts.modal);
  }

  /** Escape: closes the top window; false when none is open. */
  closeTop(): boolean {
    const w = this.top();
    if (!w || w.opts.noClose) return false;
    w.close(true);
    return true;
  }

  layoutAll(): void {
    for (const w of this.stack) w.layout();
  }

  private restack(): void {
    let modalIdx = -1;
    this.stack.forEach((w, i) => {
      w.root.style.zIndex = String(10 + i * 2);
      if (w.opts.modal) modalIdx = i;
    });
    if (modalIdx >= 0) {
      this.scrim.style.display = '';
      this.scrim.style.zIndex = String(9 + modalIdx * 2);
    } else {
      this.scrim.style.display = 'none';
    }
    this.ui.onWindowsChanged();
  }
}

/** A window with content that refreshes while it is open (Ui.update calls update a few times a second). */
export abstract class Panel {
  readonly win: Win;

  constructor(protected readonly ui: Ui, opts: WinOpts) {
    this.win = new Win(ui, opts);
    this.win.onOpen = () => this.update(true);
    ui.wins.register(this.win);
  }

  /** force: data changed (a command, an event); otherwise a periodic refresh that may skip unchanged parts */
  abstract update(force: boolean): void;
}
