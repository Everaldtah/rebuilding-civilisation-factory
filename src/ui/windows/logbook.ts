// The Blueprint Logbook (L): the Roblox edition's Logbook panel. Tools (copy, cut, paste, save an area, deconstruction
// planner, build the ghosts near you, undo), every blueprint I can stamp (the Dawnhold library, my logbook pages, the
// clipboard) with stamp / rename / book / duplicate / export / delete, share-code import, and a logistics summary
// (ghosts waiting and what they lack, robots, networks, Drone Hubs).
import type { BpListEntry, Lib } from '../../sim/index';
import { clear, h } from '../dom';
import { Panel } from '../win';
import type { Ui } from '../index';

const LIB_NAME: Record<Lib, string> = { kingdom: 'Dawnhold', personal: 'My logbook', clip: 'Clipboard' };

export class LogbookWindow extends Panel {
  private tools = h('div', { style: 'display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px' });
  private status = h('div.t-small.t-muted', { style: 'margin-bottom:10px;line-height:1.5' });
  private list = h('div.well.list', { style: 'max-height:250px;overflow:auto;display:flex;flex-direction:column;gap:4px' });
  private detail = h('div', { style: 'margin-top:10px;display:flex;flex-direction:column;gap:6px' });
  private saveName = h<HTMLInputElement>('input.field', { type: 'text', placeholder: 'Blueprint name', maxLength: 40, style: 'flex:1' });
  private saveLib = h<HTMLSelectElement>('select.field', null,
    h('option', { value: 'kingdom' }, 'Dawnhold library'), h('option', { value: 'personal' }, 'My logbook'));
  private code = h<HTMLTextAreaElement>('textarea.field', { rows: 3, placeholder: 'Paste a DSBP1 share code here', spellcheck: 'false',
    style: 'width:100%;resize:vertical;font-family:monospace;font-size:11px' });
  private sel: { lib: Lib; name: string } | undefined;
  private sig = '';

  constructor(ui: Ui) {
    super(ui, { id: 'logbook', title: 'Blueprint Logbook', width: 620, height: 640, cls: 'lbwin' });
    const api = ui.api;
    const tool = (label: string, hint: string, fn: () => void) =>
      h('button.btn', { 'data-tip': 't', 'data-tt': label, 'data-hint': hint, onclick: () => fn() }, label);
    this.tools.append(
      tool('Copy area', 'Ctrl+C: drag over buildings', () => this.useTool(() => api.logistics.copy(false))),
      tool('Cut area', 'Ctrl+X: drag over buildings (they are picked up)', () => this.useTool(() => api.logistics.copy(true))),
      tool('Paste', 'Ctrl+V: stamp the clipboard (R turns, F mirrors)', () => this.useTool(() => api.logistics.paste())),
      tool('Deconstruct', 'Z: drag to mark for robots (Shift: unmark)', () => this.useTool(() => api.logistics.decon())),
      tool('Build ghosts near me', 'Shift+E: from the backpack (or the storehouse, near it)', () => api.logistics.buildNearby()),
      tool('Undo', 'Ctrl+Z: the last build action', () => api.logistics.undo()),
      tool('Cancel all ghosts', 'Every ghost on this world', () => this.run({ type: 'bpCancel' })),
    );
    const saveBtn = h('button.btn.pri', {
      onclick: () => {
        const name = this.saveName.value.trim();
        if (!name) {
          this.ui.toast({ title: 'Name the blueprint first', kind: 'bad' });
          return;
        }
        this.useTool(() => api.logistics.setTool({ mode: 'save', name, lib: this.saveLib.value as Lib, rot: 0, flip: false }));
      },
    }, 'Save an area');
    const importBtn = h('button.btn', {
      onclick: () => {
        const code = this.code.value.trim();
        if (!code) return;
        const r = api.dispatch({ type: 'bpImport', code, lib: this.saveLib.value as Lib, ...(this.saveName.value.trim() ? { name: this.saveName.value.trim() } : {}) });
        if (!r.ok) this.ui.toast({ title: r.error, kind: 'bad' });
        else {
          const v = r.value as { name: string; count: number; skipped: number };
          this.ui.toast({ title: `Imported "${v.name}"`, body: `${v.count} buildings${v.skipped > 0 ? `, ${v.skipped} unknown skipped` : ''}`, kind: 'good' });
          this.code.value = '';
          this.sel = { lib: this.saveLib.value as Lib, name: v.name };
        }
        this.update(true);
      },
    }, 'Import code');
    this.win.body.append(
      h('div', { style: 'padding:12px 14px;display:flex;flex-direction:column;height:100%;box-sizing:border-box;overflow:auto' },
        this.tools,
        this.status,
        h('div', { style: 'display:flex;gap:6px;margin-bottom:8px' }, this.saveName, this.saveLib, saveBtn),
        this.list,
        this.detail,
        h('div.t-small.t-muted', { style: 'margin-top:12px' }, 'Import a share code (into the library chosen above)'),
        this.code,
        h('div', { style: 'margin-top:6px' }, importBtn)),
    );
    this.win.onClose = () => ui.closePanel('logbook');
  }

  show(): void {
    this.win.open();
    this.update(true);
  }

  /** Picks up a tool and gets out of the way. */
  private useTool(fn: () => void): void {
    fn();
    if (this.ui.api.tool().logi) this.win.close(true);
  }

  private run(cmd: Parameters<Ui['api']['dispatch']>[0]): boolean {
    const r = this.ui.api.dispatch(cmd);
    if (!r.ok) this.ui.toast({ title: r.error, kind: 'bad' });
    this.update(true);
    return r.ok;
  }

  update(force: boolean): void {
    if (!this.win.isOpen) return;
    const api = this.ui.api;
    const v = api.logistics.view();
    const list = api.logistics.list();
    const sig = `${list.map((e) => `${e.lib}:${e.name}:${e.count}:${e.book ?? ''}`).join('|')}#${v.ghosts}:${v.decon}:${v.jobs}:${api.logistics.undoCount()}`;
    if (!force && sig === this.sig) return;
    this.sig = sig;
    // status
    clear(this.status);
    if (!v.logbook) {
      this.status.append(h('div', { style: 'color:var(--state-bad-text,#ec5f73)' }, 'Research the Blueprint Logbook (Tech Tree, Arc 2) to copy, paste and save layouts.'));
    }
    const miss = Object.entries(v.missing).map(([id, n]) => `${n}x ${api.db.buildings.get(id)?.name ?? id}`);
    const lines = [
      `${v.ghosts} ghost${v.ghosts === 1 ? '' : 's'} waiting${miss.length > 0 ? `, missing: ${miss.slice(0, 4).join(', ')}` : ''}. ${v.decon} marked for deconstruction.`,
      v.construction || v.roboports > 0
        ? `Roboports ${v.roboports}: construction robots ${v.bots.construction.busy}/${v.bots.construction.total} out, logistic robots ${v.bots.logistic.busy}/${v.bots.logistic.total} out, ${v.launchesPerMin} launches/min.`
        : 'Construction Bots (Arc 10) send robots to build ghosts from the storehouse.',
      v.enabled ? `Drone Hubs ${v.hubs}: ${v.served} buildings served, ${v.movesPerMin} moves/min.` : '',
      `Undo: ${api.logistics.undoCount()} step${api.logistics.undoCount() === 1 ? '' : 's'} (Ctrl+Z).`,
    ];
    for (const l of lines) if (l) this.status.append(h('div', null, l));
    // list
    clear(this.list);
    if (list.length === 0) this.list.append(h('div.t-small.t-muted', null, 'No blueprints yet: save an area, copy one (Ctrl+C) or import a code.'));
    for (const e of list) {
      const on = this.sel && this.sel.lib === e.lib && this.sel.name === e.name;
      this.list.append(h('button.btn.flat', {
        style: `justify-content:space-between;height:auto;padding:6px 10px;${on ? 'background:var(--slate-650)' : ''}`,
        onclick: () => {
          this.sel = { lib: e.lib, name: e.name };
          this.update(true);
        },
        ondblclick: () => this.stamp(e),
      }, h('span', null, `${e.name}${e.damaged ? ' (damaged)' : ''}`),
      h('span.t-small.t-muted', null, `${LIB_NAME[e.lib]}${e.book ? ` / ${e.book}` : ''}  ${e.count} bldg  ${e.w}x${e.d}`)));
    }
    // detail
    clear(this.detail);
    const cur = this.sel ? list.find((e) => e.lib === this.sel!.lib && e.name === this.sel!.name) : undefined;
    if (!cur) return;
    const rename = h<HTMLInputElement>('input.field', { type: 'text', value: cur.name, maxLength: 40, style: 'flex:1' });
    const book = h<HTMLInputElement>('input.field', { type: 'text', value: cur.book ?? '', placeholder: 'Book', maxLength: 30, style: 'width:120px' });
    const other: Lib = cur.lib === 'kingdom' ? 'personal' : 'kingdom';
    const btn = (label: string, fn: () => void, pri = false) => h(`button.btn${pri ? '.pri' : ''}`, { onclick: () => fn() }, label);
    const row1 = h('div', { style: 'display:flex;gap:6px;flex-wrap:wrap' },
      btn('Stamp', () => this.stamp(cur), true),
      btn('Export code', () => {
        const r = api.dispatch({ type: 'bpExport', lib: cur.lib, name: cur.name });
        if (!r.ok) this.ui.toast({ title: r.error, kind: 'bad' });
        else {
          this.code.value = r.value as string;
          this.code.select();
          void navigator.clipboard?.writeText(r.value as string).catch(() => undefined);
          this.ui.toast({ title: 'Share code ready', body: 'Copied (also in the import box below).', kind: 'good' });
        }
      }),
      btn(`Copy to ${LIB_NAME[other]}`, () => this.run({ type: 'bpDup', lib: cur.lib, name: cur.name, toLib: other })),
      cur.lib === 'clip' ? btn('Save clipboard', () => {
        const name = this.saveName.value.trim();
        if (!name) {
          this.ui.toast({ title: 'Type a name above first', kind: 'bad' });
          return;
        }
        this.run({ type: 'bpClipSave', name, lib: this.saveLib.value as Lib });
      }) : btn('Delete', () => {
        if (this.run({ type: 'bpDelete', lib: cur.lib, name: cur.name })) this.sel = undefined;
        this.update(true);
      }));
    this.detail.append(row1);
    if (cur.lib !== 'clip') {
      this.detail.append(h('div', { style: 'display:flex;gap:6px' }, rename, btn('Rename', () => {
        const to = rename.value.trim();
        if (to && to !== cur.name && this.run({ type: 'bpRename', lib: cur.lib, name: cur.name, to })) this.sel = { lib: cur.lib, name: to };
        this.update(true);
      }), book, btn('Set book', () => this.run({ type: 'bpBook', lib: cur.lib, name: cur.name, book: book.value.trim() }))));
    }
  }

  private stamp(e: BpListEntry): void {
    if (e.damaged) {
      this.ui.toast({ title: "That blueprint can't be read (damaged).", kind: 'bad' });
      return;
    }
    this.useTool(() => this.ui.api.logistics.setTool({ mode: 'stamp', lib: e.lib, name: e.name, rot: 0, flip: false }));
  }
}
