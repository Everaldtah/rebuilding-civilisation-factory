// The map (ART_DIRECTION 5.13): full screen. The terrain chart with buildings in their category colours, gather
// nodes, the explorer and the current view. Drag to pan, wheel to zoom; a click moves the camera there, a double
// click also closes the map. The legend on the left names the colours and toggles layers.
import { CATEGORY, CHART, categoryOf, SLATE, type Category } from '../tokens';
import { clamp, h, setText, swRow } from '../dom';
import { BUILD_CATS } from '../lookup';
import { icon } from '../svg';
import { Panel } from '../win';
import type { Ui } from '../index';

export class MapWindow extends Panel {
  private legend = h('div.map-legend');
  private view = h('div.map-view');
  private cv = h<HTMLCanvasElement>('canvas');
  private info = h('span.t-small.t-muted');
  private cx = 0;
  private cz = 0;
  /** layer px per cell */
  private k = 4;
  private layers = { buildings: true, nodes: true };
  private t = 0;
  private fitted = false;

  constructor(ui: Ui) {
    super(ui, { id: 'map', title: 'Map', width: 1600, full: true, big: true });
    this.view.appendChild(this.cv);
    this.win.extra.append(this.info);
    const toggle = (label: string, key: keyof MapWindow['layers']) => swRow(label, true, (on) => {
      this.layers[key] = on;
      this.draw();
    });
    this.legend.append(h('div.sect', null, 'Buildings'));
    for (const c of BUILD_CATS) this.legend.append(h('div.leg', null, h('span.sw2', { style: `background:${CATEGORY[c.id]}` }), h('span.t-body', null, c.name)));
    this.legend.append(h('div.leg', null, h('span.sw2', { style: `background:${CHART.belt};height:4px` }), h('span.t-body', null, 'Belts')));
    this.legend.append(h('div.sect', null, 'Land'));
    for (const [c, n] of [[CHART.meadow, 'Meadow'], [CHART.forest, 'Forest'], [CHART.brush, 'Brush'], [CHART.beach, 'Shore'], [CHART.water, 'Water']] as const) {
      this.legend.append(h('div.leg', null, h('span.sw2', { style: `background:${c}` }), h('span.t-body', null, n)));
    }
    this.legend.append(h('div.sect', null, 'Markers'),
      h('div.leg', null, h('span', { style: 'color:var(--amber-300);display:flex' }, icon('arrowU', 14)), h('span.t-body', null, 'You')),
      h('div.leg', null, h('span.sw2', { style: 'background:transparent;box-shadow:inset 0 0 0 1px rgba(244,239,230,0.8)' }), h('span.t-body', null, 'Current view')),
      h('div.leg', null, h('span.sw2', { style: 'border-radius:50%;background:#C9B27C' }), h('span.t-body', null, 'Things to gather')),
      h('div.sect', null, 'Show'), toggle('Buildings', 'buildings'), toggle('Gather spots', 'nodes'),
      h('div.grow'),
      h('div.t-small.t-muted', null, 'Drag to pan, wheel to zoom. Click to look there; double-click to go there and close the map.'),
      h('button.btn', { onclick: () => this.fit() }, icon('grid', 16), 'Whole map'),
      h('button.btn', { onclick: () => this.centreOnPlayer() }, icon('follow', 16), 'Find me'));
    this.win.body.append(this.legend, this.view);
    this.win.onClose = () => ui.closePanel('map');
    this.input();
    ui.api.on('frame', (f) => {
      if (!this.win.isOpen) return;
      this.t += f.dt;
      if (this.t > 0.25) {
        this.t = 0;
        this.draw();
      }
    });
  }

  worldChanged(): void {
    this.fitted = false;
  }

  show(): void {
    this.win.open();
    window.requestAnimationFrame(() => {
      if (!this.fitted) this.fit();
      else this.draw();
    });
  }

  private size(): [number, number] {
    const r = this.view.getBoundingClientRect();
    return [r.width / this.ui.scale, r.height / this.ui.scale];
  }

  private fit(): void {
    const ov = this.ui.api.overview();
    const [w, hh] = this.size();
    this.k = Math.max(0.5, Math.min(w / ov.width, hh / ov.height) * 0.95);
    this.cx = ov.width / 2;
    this.cz = ov.height / 2;
    this.fitted = true;
    this.draw();
  }

  private centreOnPlayer(): void {
    const p = this.ui.api.player();
    this.cx = p.x;
    this.cz = p.z;
    this.k = Math.max(this.k, 6);
    this.draw();
  }

  private toCell(ex: number, ey: number): [number, number] {
    const r = this.view.getBoundingClientRect();
    const s = this.ui.scale;
    const [w, hh] = this.size();
    return [this.cx + ((ex - r.left) / s - w / 2) / this.k, this.cz + ((ey - r.top) / s - hh / 2) / this.k];
  }

  private input(): void {
    let drag: { x: number; y: number; cx: number; cz: number; moved: boolean } | undefined;
    this.view.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      drag = { x: e.clientX, y: e.clientY, cx: this.cx, cz: this.cz, moved: false };
      this.view.setPointerCapture(e.pointerId);
    });
    this.view.addEventListener('pointermove', (e) => {
      const [x, z] = this.toCell(e.clientX, e.clientY);
      setText(this.info, `${Math.floor(x)}, ${Math.floor(z)}`);
      if (!drag) return;
      const s = this.ui.scale;
      const dx = (e.clientX - drag.x) / s;
      const dy = (e.clientY - drag.y) / s;
      if (!drag.moved && Math.hypot(dx, dy) < 4) return;
      drag.moved = true;
      this.view.style.cursor = 'grabbing';
      this.cx = drag.cx - dx / this.k;
      this.cz = drag.cz - dy / this.k;
      this.draw();
    });
    this.view.addEventListener('pointerup', (e) => {
      const d = drag;
      drag = undefined;
      this.view.style.cursor = '';
      if (d && !d.moved) {
        const [x, z] = this.toCell(e.clientX, e.clientY);
        this.ui.api.camera.set(x, z);
        this.draw();
      }
    });
    this.view.addEventListener('dblclick', (e) => {
      const [x, z] = this.toCell(e.clientX, e.clientY);
      this.ui.api.camera.set(x, z);
      this.win.close(true);
    });
    this.view.addEventListener('wheel', (e) => {
      e.preventDefault();
      const [x, z] = this.toCell(e.clientX, e.clientY);
      const nk = clamp(this.k * (e.deltaY < 0 ? 1.2 : 1 / 1.2), 0.5, 24);
      // keep the cell under the cursor in place
      this.cx = x - (x - this.cx) * (this.k / nk);
      this.cz = z - (z - this.cz) * (this.k / nk);
      this.k = nk;
      this.draw();
    }, { passive: false });
  }

  draw(): void {
    if (!this.win.isOpen) return;
    const api = this.ui.api;
    const [w, hh] = this.size();
    const dpr = Math.min(2, window.devicePixelRatio || 1) * this.ui.scale;
    const W = Math.max(1, Math.round(w * dpr));
    const H = Math.max(1, Math.round(hh * dpr));
    if (this.cv.width !== W || this.cv.height !== H) {
      this.cv.width = W;
      this.cv.height = H;
    }
    const g = this.cv.getContext('2d');
    if (!g) return;
    const k = this.k * dpr;
    const x0 = this.cx - W / 2 / k;
    const z0 = this.cz - H / 2 / k;
    const sx = (x: number) => (x - x0) * k;
    const sz = (z: number) => (z - z0) * k;
    g.fillStyle = CHART.deep;
    g.fillRect(0, 0, W, H);
    const ov = api.overview();
    g.imageSmoothingEnabled = k < 2;
    g.drawImage(ov.chart, sx(0), sz(0), ov.width * k, ov.height * k);
    g.strokeStyle = SLATE[950];
    g.lineWidth = 2;
    g.strokeRect(sx(0), sz(0), ov.width * k, ov.height * k);
    if (this.layers.nodes) {
      const r = Math.max(1.5, Math.min(4, k * 0.35));
      for (const n of api.world.state.nodes) {
        if (n.left <= 0) continue;
        const it = api.db.items.get(n.item);
        g.fillStyle = it ? `#${it.color}` : '#C9B27C';
        g.beginPath();
        g.arc(sx(n.cx + 0.5), sz(n.cz + 0.5), r, 0, Math.PI * 2);
        g.fill();
      }
    }
    if (this.layers.buildings) {
      for (const b of api.world.state.buildings) {
        const d = api.db.buildings.get(b.id);
        if (!d) continue;
        const [fw, fd] = b.rot % 2 ? [d.size[1], d.size[0]] : d.size;
        const cat: Category = d.kind === 'block' ? 'settlement' : categoryOf(d.kind);
        if (d.kind === 'belt' || d.kind === 'underground' || d.kind === 'splitter') {
          g.fillStyle = CHART.belt;
          const t = Math.max(1, k * 0.4);
          g.fillRect(sx(b.cx + 0.5) - t / 2, sz(b.cz + 0.5) - t / 2, t, t);
          continue;
        }
        g.fillStyle = CATEGORY[cat];
        g.fillRect(sx(b.cx), sz(b.cz), Math.max(2, fw * k), Math.max(2, fd * k));
        if (fw * k > 6) {
          g.strokeStyle = SLATE[950];
          g.lineWidth = 1;
          g.strokeRect(Math.round(sx(b.cx)) + 0.5, Math.round(sz(b.cz)) + 0.5, Math.round(fw * k) - 1, Math.round(fd * k) - 1);
        }
      }
    }
    // current camera view
    const cam = api.camera.get();
    const vw = window.innerWidth / cam.zoom;
    const vh = window.innerHeight / cam.zoom;
    g.strokeStyle = 'rgba(244,239,230,0.8)';
    g.lineWidth = Math.max(1, dpr);
    g.strokeRect(sx(cam.x - vw / 2), sz(cam.z - vh / 2), vw * k, vh * k);
    // the explorer
    const p = api.player();
    g.save();
    g.translate(sx(p.x), sz(p.z));
    g.rotate(p.facing);
    const s = 7 * dpr;
    g.beginPath();
    g.moveTo(0, -s);
    g.lineTo(s * 0.8, s);
    g.lineTo(0, s * 0.45);
    g.lineTo(-s * 0.8, s);
    g.closePath();
    g.fillStyle = '#F4C57A';
    g.strokeStyle = SLATE[950];
    g.lineWidth = Math.max(1.5, dpr);
    g.fill();
    g.stroke();
    g.restore();
  }

  update(force: boolean): void {
    if (force) this.draw();
  }
}
