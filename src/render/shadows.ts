// Static shadow layer: the shadows of buildings and gather nodes baked into chunk canvases per zoom level. Each chunk
// is first a white "multiplier" buffer the shadow sheets are drawn into with 'darken' (so overlaps take the MAX density
// and never double-darken, ART_DIRECTION 6.4), then converted once to the shadow colour with alpha; the chunks are
// drawn over terrain, belts and items with a plain source-over.
// Moving shadows (inserter arms, the player) are drawn directly each frame.
import { hexRgb, WORLD } from '../ui/tokens';
import { CHUNK, TERRAIN_LEVELS } from './terrain';
import { P } from './projection';
import { ctx2d, makeCanvas, type Sheet } from './sprites';

export interface ShadowObj {
  key: string;
  sheet: Sheet;
  col: number;
  row: number;
  /** footprint centre on the ground, cells */
  gx: number;
  gz: number;
  anchorX: number;
  anchorY: number;
  fw: number;
  fh: number;
}

interface Chunk {
  c: HTMLCanvasElement;
  used: number;
  dirty: boolean;
}

export class ShadowLayer {
  private objs = new Map<string, ShadowObj>();
  /** chunk "kx,kz" -> object keys overlapping it */
  private index = new Map<string, Set<string>>();
  private chunks = new Map<string, Chunk>();
  private clock = 0;
  maxChunks = 64;

  constructor(private readonly mapW: number, private readonly mapH: number) {}

  private bounds(o: ShadowObj): [number, number, number, number] {
    return [
      Math.floor((o.gx - o.anchorX / P) / CHUNK), Math.floor((o.gz - o.anchorY / P) / CHUNK),
      Math.floor((o.gx + (o.fw - o.anchorX) / P) / CHUNK), Math.floor((o.gz + (o.fh - o.anchorY) / P) / CHUNK),
    ];
  }

  /** Replaces the object set; chunks touched by added or removed objects are marked for a rebuild. */
  set(list: ShadowObj[], all = false): void {
    const next = new Map(list.map((o) => [o.key, o]));
    const touched = new Set<string>();
    const mark = (o: ShadowObj) => {
      const [x0, z0, x1, z1] = this.bounds(o);
      for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) touched.add(`${x},${z}`);
    };
    for (const [k, o] of this.objs) if (!next.has(k)) mark(o);
    for (const [k, o] of next) if (!this.objs.has(k)) mark(o);
    this.objs = next;
    this.index.clear();
    for (const o of list) {
      const [x0, z0, x1, z1] = this.bounds(o);
      for (let z = z0; z <= z1; z++) {
        for (let x = x0; x <= x1; x++) {
          const k = `${x},${z}`;
          let s = this.index.get(k);
          if (!s) this.index.set(k, (s = new Set()));
          s.add(o.key);
        }
      }
    }
    for (const [k, ch] of this.chunks) if (all || touched.has(k.split('|')[1]!)) ch.dirty = true;
  }

  private build(L: number, kx: number, kz: number, reuse?: HTMLCanvasElement): HTMLCanvasElement {
    const S = CHUNK * L;
    const c = reuse ?? makeCanvas(S, S);
    const g = ctx2d(c);
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = '#fff';
    g.fillRect(0, 0, S, S);
    g.globalCompositeOperation = 'darken';
    const keys = this.index.get(`${kx},${kz}`);
    if (keys) {
      for (const k of keys) {
        const o = this.objs.get(k)!;
        o.sheet.draw(g, o.col, o.row, (o.gx - kx * CHUNK) * L, (o.gz - kz * CHUNK) * L, o.anchorX, o.anchorY, L);
      }
    }
    g.globalCompositeOperation = 'source-over';
    // multiplier -> shadow colour with alpha (opacity x MAX density), so the composite is a plain source-over draw
    // (exactly ART_DIRECTION 6.4: the buffer composited once at 0.45 in #141A28) and cheap on every raster backend
    const img = g.getImageData(0, 0, S, S);
    const d = img.data;
    const [cr, cg, cb] = hexRgb(WORLD.shadowColor);
    const kr = 1 / (1 - cr / 255);
    for (let i = 0; i < d.length; i += 4) {
      const a = Math.max(0, Math.min(1, (1 - d[i]! / 255) * kr));
      d[i] = cr;
      d[i + 1] = cg;
      d[i + 2] = cb;
      d[i + 3] = Math.round(a * 255);
    }
    g.putImageData(img, 0, 0);
    return c;
  }

  /** Multiplies the visible shadow chunks over the scene. */
  draw(g: CanvasRenderingContext2D, ox: number, oy: number, s: number, vw: number, vh: number, budget = 3): void {
    this.clock++;
    let L: number = TERRAIN_LEVELS[TERRAIN_LEVELS.length - 1]!;
    for (const lv of TERRAIN_LEVELS) if (s <= lv + 1e-6) { L = lv; break; }
    const cs = CHUNK * s;
    const kx0 = Math.max(0, Math.floor(-ox / cs));
    const kz0 = Math.max(0, Math.floor(-oy / cs));
    const kx1 = Math.min(Math.ceil(this.mapW / CHUNK), Math.floor((vw - ox) / cs));
    const kz1 = Math.min(Math.ceil(this.mapH / CHUNK), Math.floor((vh - oy) / cs));
    let built = 0;
    for (let kz = kz0; kz <= kz1; kz++) {
      for (let kx = kx0; kx <= kx1; kx++) {
        const ck = `${kx},${kz}`;
        if (!this.index.has(ck)) continue;
        const key = `${L}|${ck}`;
        let ch = this.chunks.get(key);
        if ((!ch || ch.dirty) && built < budget) {
          built++;
          const c = this.build(L, kx, kz, ch?.c);
          if (!ch) this.chunks.set(key, (ch = { c, used: 0, dirty: false }));
          else ch.dirty = false;
        }
        if (!ch) continue;
        ch.used = this.clock;
        const dx = Math.round(ox + kx * cs);
        const dy = Math.round(oy + kz * cs);
        g.drawImage(ch.c, dx, dy, Math.round(ox + (kx + 1) * cs) - dx, Math.round(oy + (kz + 1) * cs) - dy);
      }
    }
    if (this.chunks.size > this.maxChunks) {
      const list = [...this.chunks.entries()].sort((a, b) => a[1].used - b[1].used);
      for (const [k, ch] of list) {
        if (this.chunks.size <= this.maxChunks * 0.75 || ch.used === this.clock) break;
        this.chunks.delete(k);
      }
    }
  }
}
