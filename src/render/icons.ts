// Item icons. iconFor(id, size) prefers the pre-rendered icon when sprites.json lists it (a cell of the item atlas
// `_itemAtlas`, else public/sprites/items/<id>.png), and otherwise returns a deterministic placeholder: a slate tile
// with the item's colour (items.json) in a shape that follows its category, plus its initials. At 32 px and below the
// pipeline's hand-tuned mips (`mips` "32" / "16": firmer contour, boosted colour) are used instead of scaling the 64 px
// icon down; they load on first use and replace the scaled stand-in when they arrive. World items (on belts, in
// inserter hands) sit on a dark disc (ART_DIRECTION 8.3).
import type { ItemDef } from '../data/types';
import { FONT, shade, SLATE, WORLD } from '../ui/tokens';
import { hashStr, rng } from './noise';
import { haloText } from './procedural';
import { ctx2d, makeCanvas, type SpriteStore } from './sprites';

const BASE = 64;

function initials(name: string): string {
  const words = name.replace(/[()]/g, '').split(/[\s-]+/).filter(Boolean);
  if (words.length >= 2) return (words[0]![0]! + words[1]![0]!).toUpperCase();
  const w = words[0] ?? '?';
  return (w[0]!.toUpperCase() + (w[1] ?? '')).slice(0, 2);
}

function chamferPath(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, c: number): void {
  g.beginPath();
  g.moveTo(x + c, y);
  g.lineTo(x + w, y);
  g.lineTo(x + w, y + h - c);
  g.lineTo(x + w - c, y + h);
  g.lineTo(x, y + h);
  g.lineTo(x, y + c);
  g.closePath();
}

function drawShape(g: CanvasRenderingContext2D, cat: string, col: string, r: () => number): void {
  const light = shade(col, 1.3);
  const dark = shade(col, 0.6);
  const grad = (y0: number, y1: number) => {
    const lg = g.createLinearGradient(0, y0, 0, y1);
    lg.addColorStop(0, light);
    lg.addColorStop(1, dark);
    return lg;
  };
  g.lineWidth = 2;
  g.strokeStyle = 'rgba(14,16,20,0.55)';
  switch (cat) {
    case 'raw': {
      const pts: [number, number, number][] = [[24, 38, 11], [40, 38, 10], [32, 26, 10]];
      for (const [x, y, rr] of pts) {
        g.fillStyle = grad(y - rr, y + rr);
        g.beginPath();
        const n = 7;
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2;
          const k = rr * (0.8 + r() * 0.3);
          g.lineTo(x + Math.cos(a) * k, y + Math.sin(a) * k * 0.85);
        }
        g.closePath();
        g.fill();
        g.stroke();
      }
      break;
    }
    case 'material': {
      for (let i = 0; i < 3; i++) {
        const y = 38 - i * 9;
        const x = 18 + (i % 2) * 4;
        g.fillStyle = grad(y, y + 9);
        g.beginPath();
        g.moveTo(x + 4, y);
        g.lineTo(x + 24, y);
        g.lineTo(x + 28, y + 9);
        g.lineTo(x, y + 9);
        g.closePath();
        g.fill();
        g.stroke();
      }
      break;
    }
    case 'science': {
      g.fillStyle = grad(14, 50);
      g.beginPath();
      g.moveTo(28, 14);
      g.lineTo(36, 14);
      g.lineTo(36, 26);
      g.lineTo(46, 48);
      g.lineTo(18, 48);
      g.lineTo(28, 26);
      g.closePath();
      g.fill();
      g.stroke();
      g.fillStyle = 'rgba(255,255,255,0.35)';
      g.fillRect(26, 38, 12, 3);
      break;
    }
    case 'tool': case 'weapon': {
      g.save();
      g.translate(32, 32);
      g.rotate(-Math.PI / 4);
      g.fillStyle = '#7A5636';
      g.fillRect(-3, -6, 6, 26);
      g.fillStyle = grad(-20, -4);
      g.beginPath();
      if (cat === 'tool') {
        g.moveTo(-15, -10);
        g.lineTo(15, -10);
        g.lineTo(10, -2);
        g.lineTo(-10, -2);
      } else {
        g.moveTo(-4, -6);
        g.lineTo(0, -24);
        g.lineTo(4, -6);
      }
      g.closePath();
      g.fill();
      g.stroke();
      g.restore();
      break;
    }
    case 'food': case 'medicine': {
      g.fillStyle = grad(16, 48);
      g.beginPath();
      if (cat === 'food') g.arc(32, 33, 15, 0, Math.PI * 2);
      else g.roundRect(18, 22, 28, 20, 10);
      g.fill();
      g.stroke();
      g.fillStyle = 'rgba(255,255,255,0.4)';
      g.beginPath();
      g.arc(26, 27, 4, 0, Math.PI * 2);
      g.fill();
      break;
    }
    case 'building': case 'block': {
      g.fillStyle = shade(col, 0.7);
      g.fillRect(16, 30, 32, 16);
      g.fillStyle = grad(18, 32);
      g.fillRect(16, 18, 32, 13);
      g.strokeRect(16, 18, 32, 28);
      break;
    }
    case 'story': case 'vehicle': {
      g.fillStyle = grad(14, 50);
      g.beginPath();
      g.moveTo(32, 14);
      g.lineTo(48, 32);
      g.lineTo(32, 50);
      g.lineTo(16, 32);
      g.closePath();
      g.fill();
      g.stroke();
      break;
    }
    default: {
      // components / intermediates: a hex nut
      g.fillStyle = grad(14, 50);
      g.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
        g.lineTo(32 + Math.cos(a) * 16, 32 + Math.sin(a) * 16);
      }
      g.closePath();
      g.moveTo(38, 32);
      g.arc(32, 32, 6, 0, Math.PI * 2, true);
      g.fill('evenodd');
      g.stroke();
    }
  }
}

function placeholder(def: ItemDef | undefined, id: string, bare: boolean): HTMLCanvasElement {
  const c = makeCanvas(BASE, BASE);
  const g = ctx2d(c);
  const col = def ? `#${def.color}` : '#8A8070';
  if (bare) {
    // world use (belts, hands): the shape alone, slightly enlarged, on the renderer's disc
    g.translate(32, 32);
    g.scale(1.25, 1.25);
    g.translate(-32, -33);
    drawShape(g, def?.cat ?? 'component', col, rng(hashStr(id)));
    return c;
  }
  // tile
  chamferPath(g, 2, 2, 60, 60, 8);
  g.fillStyle = SLATE[700];
  g.fill();
  g.strokeStyle = SLATE[950];
  g.lineWidth = 2;
  g.stroke();
  g.fillStyle = 'rgba(255,255,255,0.06)';
  g.fillRect(10, 3, 51, 1);
  drawShape(g, def?.cat ?? 'component', col, rng(hashStr(id)));
  g.font = `700 15px ${FONT.ui}`;
  g.textAlign = 'right';
  g.textBaseline = 'alphabetic';
  haloText(g, initials(def?.name ?? id), 58, 58, '#F4EFE6', 'rgba(14,16,20,0.95)', 3);
  return c;
}

function downscale(src: CanvasImageSource, sw: number, sh: number, size: number): HTMLCanvasElement {
  let cur: CanvasImageSource = src;
  let w = sw;
  let h = sh;
  while (w / 2 >= size) {
    const n = makeCanvas(Math.round(w / 2), Math.round(h / 2));
    const g = ctx2d(n);
    g.imageSmoothingQuality = 'high';
    g.drawImage(cur, 0, 0, w, h, 0, 0, n.width, n.height);
    cur = n;
    w = n.width;
    h = n.height;
  }
  const out = makeCanvas(size, size);
  const g = ctx2d(out);
  g.imageSmoothingQuality = 'high';
  g.drawImage(cur, 0, 0, w, h, 0, 0, size, size);
  return out;
}

export class Icons {
  private base = new Map<string, { c: HTMLCanvasElement; real: boolean }>();
  private sized = new Map<string, HTMLCanvasElement>();
  private urls = new Map<string, string>();
  private world = new Map<string, HTMLCanvasElement>();

  constructor(private readonly store: SpriteStore, private readonly items: Map<string, ItemDef>) {
    store.onChange(() => {
      // a real icon may have arrived: drop placeholders so the next request picks it up
      for (const [k, v] of this.base) {
        const id = k.split('|')[0]!;
        if (!v.real && store.itemIconImage(id)) this.forget(id);
      }
    });
  }

  /** The hand-tuned mip for an icon drawn at `size` px (32 or 16), when shipped and loaded; else starts loading it. */
  private mipFor(id: string, size: number): HTMLImageElement | undefined {
    if (size > 32) return undefined;
    const m = size <= 16 ? 16 : 32;
    // when it arrives, the stand-ins scaled from the 64 px icon make way
    return this.store.itemMip(id, m, () => this.forgetSmall(id));
  }

  /** Drops the cached small sizes of one icon (a mip arrived). */
  private forgetSmall(id: string): void {
    for (const [k, c] of [...this.sized]) {
      if (k.startsWith(`${id}|`) && c.width <= 32) this.sized.delete(k);
    }
    for (const k of [...this.urls.keys()]) if (k.startsWith(`${id}|`) && Number(k.split('|')[1]) <= 32) this.urls.delete(k);
    for (const k of [...this.world.keys()]) if (k.startsWith(`${id}|`)) this.world.delete(k);
  }

  private forget(id: string): void {
    this.base.delete(id);
    this.base.delete(`${id}|bare`);
    for (const k of [...this.sized.keys()]) if (k.startsWith(`${id}|`)) this.sized.delete(k);
    for (const k of [...this.urls.keys()]) if (k.startsWith(`${id}|`)) this.urls.delete(k);
    for (const k of [...this.world.keys()]) if (k.startsWith(`${id}|`)) this.world.delete(k);
  }

  private source(id: string, bare = false): HTMLCanvasElement {
    const bk = bare ? `${id}|bare` : id;
    let b = this.base.get(bk);
    if (!b) {
      const real = this.store.itemIconImage(id);
      if (real) {
        const c = makeCanvas(real.w, real.h);
        ctx2d(c).drawImage(real.img, real.x, real.y, real.w, real.h, 0, 0, real.w, real.h);
        b = { c, real: true };
      } else {
        b = { c: placeholder(this.items.get(id), id, bare), real: false };
      }
      this.base.set(bk, b);
    }
    return b.c;
  }

  /** The icon of an item id at `size` px (square canvas, cached). */
  iconFor(id: string, size = 64): HTMLCanvasElement {
    const key = `${id}|${size}`;
    let c = this.sized.get(key);
    if (!c) {
      const src = this.source(id);
      const real = this.base.get(id)?.real === true;
      const mip = real ? this.mipFor(id, size) : undefined;
      if (mip) {
        // the pipeline's small icon: as is at its own size, scaled down from it below that
        const mw = mip.naturalWidth;
        if (size === mw) {
          c = makeCanvas(mw, mip.naturalHeight);
          ctx2d(c).drawImage(mip, 0, 0);
        } else c = downscale(mip, mw, mip.naturalHeight, size);
      } else c = size === src.width ? src : downscale(src, src.width, src.height, size);
      this.sized.set(key, c);
    }
    return c;
  }

  /** A data: URL of the icon (for <img> in DOM UI). */
  iconUrl(id: string, size = 32): string {
    const key = `${id}|${size}`;
    let u = this.urls.get(key);
    if (!u) {
      u = this.iconFor(id, size).toDataURL();
      this.urls.set(key, u);
    }
    return u;
  }

  /** The in-world item (on a slate disc with a ring), `px` = disc diameter in device px. */
  worldItem(id: string, px: number): HTMLCanvasElement {
    const p = Math.max(4, Math.round(px));
    const key = `${id}|${p}`;
    let c = this.world.get(key);
    if (!c) {
      c = makeCanvas(p + 2, p + 2);
      const g = ctx2d(c);
      const r = p / 2;
      g.fillStyle = WORLD.itemDisc;
      g.beginPath();
      g.arc(r + 1, r + 1, r, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = WORLD.itemRing;
      g.lineWidth = 1;
      g.stroke();
      const isz = Math.max(3, Math.round(p * 0.86));
      const src = this.source(id, true);
      // real icons go through iconFor (the hand-tuned mips at small sizes); placeholders use their bare shape
      const icon = this.base.get(`${id}|bare`)?.real === true ? this.iconFor(id, Math.min(isz, src.width))
        : isz >= src.width ? src : downscale(src, src.width, src.height, isz);
      g.drawImage(icon, 1 + (p - isz) / 2, 1 + (p - isz) / 2, isz, isz);
      this.world.set(key, c);
    }
    return c;
  }
}
