// Character portraits for the UI (roster, dialogue box, recruit cards): cut from each character's 8-direction sheet
// (sprites.json, read at runtime): the south-facing idle frame, cropped to head and shoulders by the figure's
// opaque bounds. Placeholder art today; whatever the art pipeline renders next is picked up the same way.
import type { SpriteStore } from '../render/sprites';

interface Loaded {
  img: HTMLImageElement;
  /** crop rectangle in sheet px */
  crop: [number, number, number, number];
}

export class Portraits {
  private loaded = new Map<string, Loaded | null>();
  private pending = new Map<string, Promise<void>>();
  private cache = new Map<string, HTMLCanvasElement>();
  private listeners = new Set<() => void>();

  constructor(private readonly store: SpriteStore, private readonly base = './') {}

  /** Called when a portrait finishes loading (redraw anything showing a placeholder). */
  onReady(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** A square portrait canvas `px` CSS px wide (drawn at device resolution), or undefined while it loads / has none. */
  get(id: string, px: number): HTMLCanvasElement | undefined {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const size = Math.max(8, Math.round(px * dpr));
    const key = `${id}@${size}`;
    const hit = this.cache.get(key);
    if (hit) return hit;
    const l = this.loaded.get(id);
    if (l === undefined) {
      this.load(id);
      return undefined;
    }
    if (l === null) return undefined;
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d')!;
    g.imageSmoothingQuality = 'high';
    const [sx, sy, sw, sh] = l.crop;
    const k = Math.min(size / sw, size / sh);
    const dw = sw * k;
    const dh = sh * k;
    g.drawImage(l.img, sx, sy, sw, sh, (size - dw) / 2, size - dh, dw, dh);
    this.cache.set(key, c);
    return c;
  }

  private load(id: string): void {
    if (this.pending.has(id)) return;
    const sp = this.store.get(id) ?? this.store.get('villager');
    const e = sp?.e;
    if (!e || !(e.rows?.length === 8 || e.dirs === 8)) {
      // the manifest may not be in yet: try again on the next call
      return;
    }
    const p = new Promise<void>((resolve) => {
      const img = new Image();
      img.onload = () => {
        const rows = e.rows ?? [];
        const row = Math.max(0, rows.indexOf('S'));
        const anims = e['anims' as keyof typeof e] as unknown as Record<string, [number, number]> | undefined;
        const col = anims?.['idle']?.[0] ?? 0;
        const cols = e.cols && e.cols < e.frames ? e.cols : e.frames;
        const perRow = Math.ceil(e.frames / cols);
        const fx = (col % cols) * e.frameW;
        const fy = (row * perRow + Math.floor(col / cols)) * e.frameH;
        this.loaded.set(id, { img, crop: this.cropOf(img, fx, fy, e.frameW, e.frameH) });
        this.pending.delete(id);
        for (const fn of this.listeners) fn();
        resolve();
      };
      img.onerror = () => {
        this.loaded.set(id, null);
        this.pending.delete(id);
        resolve();
      };
      img.src = `${this.base}sprites/${e.file}`;
    });
    this.pending.set(id, p);
  }

  /** Head and shoulders: the top ~55% of the figure's opaque bounds, as a square around its centre line. */
  private cropOf(img: HTMLImageElement, fx: number, fy: number, fw: number, fh: number): [number, number, number, number] {
    let x0 = fw;
    let y0 = fh;
    let x1 = -1;
    let y1 = -1;
    try {
      const c = document.createElement('canvas');
      c.width = fw;
      c.height = fh;
      const g = c.getContext('2d', { willReadFrequently: true })!;
      g.drawImage(img, fx, fy, fw, fh, 0, 0, fw, fh);
      const d = g.getImageData(0, 0, fw, fh).data;
      for (let y = 0; y < fh; y++) {
        for (let x = 0; x < fw; x++) {
          if (d[(y * fw + x) * 4 + 3]! > 40) {
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
          }
        }
      }
    } catch {
      // tainted canvas (file://): use the whole frame
    }
    if (x1 < 0) return [fx, fy, fw, fh];
    const figH = y1 - y0 + 1;
    const side = Math.max(8, Math.round(Math.max(figH * 0.58, (x1 - x0 + 1) * 0.8)));
    const cx = (x0 + x1) / 2;
    const sx = Math.round(Math.max(0, Math.min(fw - side, cx - side / 2)));
    const sy = Math.max(0, y0 - Math.round(side * 0.06));
    return [fx + sx, fy + sy, Math.min(side, fw), Math.min(side, fh - sy)];
  }
}
