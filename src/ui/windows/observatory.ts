// The Stellar Observatory (opened beside one): the Roblox edition's Observatory (Client/Observatory). The galaxy map:
// every system as a star (size = power, colour = what it is doing) and a list, 20 to a page; Hide system. A system's
// scope: its base outline on one world (blocks coloured by building kind, dots for the crew), status, power, worlds
// to switch between. Visiting in person is not ported; other players' systems are raided from Versus (K).
import { galaxy, scope, type ObsStatus, type ScopeView, type SystemRow } from '../../sim/observatory';
import { worldName } from '../../sim/planets';
import { add, clear, fmtCount, h, Memo } from '../dom';
import { Panel } from '../win';
import type { Ui } from '../index';

const STATUS_COLOR: Record<ObsStatus, string> = {
  'under attack': 'rgb(235,70,60)', raiding: 'rgb(240,150,50)', 'in space': 'rgb(170,110,255)', building: 'rgb(240,200,70)',
  online: 'rgb(90,220,170)', offline: 'rgb(120,124,132)',
};
const CODE_COLOR: Record<number, string> = {
  1: 'rgb(90,200,255)', 2: 'rgb(255,210,90)', 3: 'rgb(150,160,170)', 4: 'rgb(255,100,90)', 5: 'rgb(120,240,150)', 6: 'rgb(255,255,255)',
  7: 'rgb(70,90,130)', 8: 'rgb(200,150,90)', 9: 'rgb(255,170,230)', 10: 'rgb(180,140,100)',
};
const PAGE = 20;

export class ObservatoryWindow extends Panel {
  private box = h('div', { style: 'display:flex;flex-direction:column;gap:8px' });
  private cv = h<HTMLCanvasElement>('canvas', { width: 480, height: 300, style: 'width:100%;aspect-ratio:1.6;display:block;background:rgb(4,8,16)' });
  private token: string | undefined;
  private world: string | undefined;
  private page = 1;
  private memo = new Memo();

  constructor(ui: Ui) {
    super(ui, { id: 'observatory', title: 'Stellar Observatory', width: 540, height: 680, pos: (W, _H, w) => [Math.max(8, W - w - 16), 72] });
    this.win.body.append(h('div', { style: 'padding:12px 14px;height:100%;overflow:auto;box-sizing:border-box' }, this.box));
    this.win.onClose = () => ui.closePanel('observatory');
  }

  show(): void {
    this.token = undefined;
    this.world = undefined;
    this.win.open();
    this.update(true);
  }

  private pick(token: string | undefined, world?: string): void {
    this.token = token;
    this.world = world;
    this.update(true);
  }

  update(force: boolean): void {
    const w = this.ui.api.world;
    const g = galaxy(w);
    const sc = this.token ? scope(w, this.token, this.world) : undefined;
    if (sc && !sc.ok) {
      this.ui.toast({ title: sc.error, kind: 'bad' });
      this.token = undefined;
    }
    const view = sc?.ok ? sc.value : undefined;
    const guide = this.ui.guide.on();
    const key = JSON.stringify([view ?? g, this.page, guide]);
    if (!this.memo.changed(key) && !force) return;
    clear(this.box);
    if (view) this.drawScope(view, guide);
    else this.drawGalaxy(g.rows, g.private, guide);
  }

  private drawGalaxy(rows: SystemRow[], hidden: boolean, guide: boolean): void {
    const pages = Math.max(1, Math.ceil(rows.length / PAGE));
    this.page = Math.min(this.page, pages);
    const shown = rows.slice((this.page - 1) * PAGE, this.page * PAGE);
    // the star map: brighter / bigger = more power
    const c = this.cv.getContext('2d');
    if (c) {
      c.clearRect(0, 0, 480, 300);
      const top = Math.max(1, ...shown.map((r) => r.power));
      shown.forEach((r, i) => {
        const a = (i / Math.max(1, shown.length)) * Math.PI * 2 + 0.4;
        const rad = 40 + ((i * 37) % 100);
        const x = 240 + Math.cos(a) * rad * 1.6;
        const y = 150 + Math.sin(a) * rad;
        const s = 4 + 10 * Math.sqrt(r.power / top);
        c.fillStyle = STATUS_COLOR[r.status];
        c.beginPath();
        c.arc(x, y, s / 2, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = 'rgb(200,206,220)';
        c.font = '10px sans-serif';
        c.textAlign = 'center';
        c.fillText(r.kname, x, y + s / 2 + 11);
      });
    }
    this.cv.onclick = null;
    this.box.append(this.cv);
    const list = h('div', { style: 'display:flex;flex-direction:column;gap:4px' });
    for (const r of shown) {
      list.append(h('button.btn.flat', { style: 'display:flex;flex-direction:column;align-items:flex-start;height:auto;padding:4px 8px;text-align:left', onclick: () => this.pick(r.token) },
        h('span.t-strong', null, `${r.kname}${r.mine ? ' (you)' : ''}  ·  ${r.name}`),
        h('span.t-small', { style: `color:${STATUS_COLOR[r.status]}` }, `Power ${fmtCount(r.power)}  ·  ${r.worlds} worlds  ·  ${r.players} online  ·  ${r.status.toUpperCase()}`)));
    }
    if (rows.length === 0) list.append(h('div.t-small.t-muted', null, 'No systems in Versus are visible right now.'));
    this.box.append(list, h('div.row', { style: 'gap:6px' },
      h('button.btn.sec', { disabled: this.page <= 1, onclick: () => { this.page--; this.update(true); } }, '< Prev'),
      h('button.btn.sec', { disabled: this.page >= pages, onclick: () => { this.page++; this.update(true); } }, 'Next >'),
      h('span.grow'),
      h('button.btn.sec', { onclick: () => {
        if (this.ui.dispatch({ type: 'obsPrivacy', on: !hidden })) {
          this.ui.toast({ title: !hidden ? 'Your system is hidden from the Observatory' : 'Your system shows in the Observatory', kind: 'good' });
        }
        this.update(true);
      } }, hidden ? 'Show system' : 'Hide system')));
    const tip = 'Stars are the Dawnholds in your sky: size = power, colour = what they\'re doing (green online, gold building, violet in space, orange raiding, red under attack, grey offline). Click one to see its base.';
    this.box.append(h('div.t-small.t-muted', null, guide ? `Easy: ${tip} Hide system keeps yours off every Observatory.` : tip),
      h('div.t-small.t-muted', null, 'These systems are rival Dawnholds that grew from the same tech tree as yours. Other players\' systems are in Versus (K).'));
  }

  private drawScope(v: ScopeView, guide: boolean): void {
    this.box.append(h('div.row', { style: 'gap:6px' },
      h('span.grow.t-h2', null, `${v.kname}  ·  ${v.name}`),
      h('button.btn.sec', { onclick: () => this.pick(undefined) }, '< Galaxy')));
    // the outline: fit the buildings into the canvas
    const c = this.cv.getContext('2d');
    if (c) {
      c.clearRect(0, 0, 480, 300);
      if (v.buildings.length > 0) {
        let x0 = Infinity;
        let z0 = Infinity;
        let x1 = -Infinity;
        let z1 = -Infinity;
        for (const [x, z, bw, bd] of v.buildings) {
          x0 = Math.min(x0, x);
          z0 = Math.min(z0, z);
          x1 = Math.max(x1, x + bw);
          z1 = Math.max(z1, z + bd);
        }
        for (const [px, pz] of v.players) {
          x0 = Math.min(x0, px);
          z0 = Math.min(z0, pz);
          x1 = Math.max(x1, px + 1);
          z1 = Math.max(z1, pz + 1);
        }
        const k = Math.min(460 / Math.max(1, x1 - x0), 280 / Math.max(1, z1 - z0));
        const ox = 240 - ((x1 - x0) * k) / 2;
        const oz = 150 - ((z1 - z0) * k) / 2;
        for (const [x, z, bw, bd, code] of v.buildings) {
          c.fillStyle = CODE_COLOR[code] ?? 'rgb(150,160,170)';
          c.fillRect(ox + (x - x0) * k, oz + (z - z0) * k, Math.max(1, bw * k - 1), Math.max(1, bd * k - 1));
        }
        c.fillStyle = 'white';
        for (const [px, pz] of v.players) {
          c.beginPath();
          c.arc(ox + (px - x0 + 0.5) * k, oz + (pz - z0 + 0.5) * k, 3, 0, Math.PI * 2);
          c.fill();
        }
      } else {
        c.fillStyle = 'rgb(180,190,210)';
        c.font = '12px sans-serif';
        c.textAlign = 'center';
        c.fillText('No buildings on this world.', 240, 150);
      }
    }
    add(this.box, [this.cv,
      h('div.t-strong', { style: `color:${STATUS_COLOR[v.status]}` }, `STATUS: ${v.status.toUpperCase()}`),
      h('div.t-small', null, `Power ${fmtCount(v.power)}  ·  crew online ${v.crew}`),
      v.act.length > 0 ? h('div.t-small.t-warn', null, `Now: ${v.act.join(', ')}`) : null,
      h('div.t-strong', null, `World: ${v.worldName}`),
      h('div', { style: 'display:flex;flex-wrap:wrap;gap:4px' }, ...v.worlds.map((id) =>
        h(`button.btn.${id === v.world ? 'pri' : 'sec'}`, { onclick: () => this.pick(v.token, id) }, worldName(this.ui.api.world, id)))),
      h('button.btn.sec', { disabled: true, 'data-tip': 't', 'data-tt': 'Visiting in person is not in this edition: raid other players\' systems from Versus (K).' },
        v.mine ? 'This is your system' : 'Visit in person: not in this edition'),
      h('div.t-small.t-muted', null, guide
        ? 'Easy: blocks are buildings (blue machines, gold power, red defences, green labs, white storehouses, dark blue platforms); white dots are the crew. Pick a world above.'
        : 'Blocks: blue machines · gold power · red defences · green labs · white storehouses. Dots: crew.')]);
  }
}
