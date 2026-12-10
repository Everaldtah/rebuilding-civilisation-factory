// Deposit sheens (ART_DIRECTION 7.3: "crude oil seep with an animated rainbow sheen at 20%"). The pipeline ships an
// emission-only mask of the oil pools, `deposit_<item>_sheen` with `sheenFor: deposit_<item>` (same rows and footprint
// anchor as the deposit sheet; art/pipeline README "Water and deposits"). It is drawn over the baked terrain chunks,
// per deposit cell, with a slowly cycling hue: SHEEN_HUES.length tinted copies of the mask are made once and each cell
// draws the two copies around its current hue (alphas summing to SHEEN_ALPHA), so a frame costs two plain sheet draws
// per visible sheen cell and nothing when no such cell is in view. Reduce motion holds the hues still.
import { SHEEN_HUES, sheenMix } from './anim';
import type { Sheet, Sprite } from './sprites';

export class SheenLayer {
  private sprite: Sprite | undefined;
  private tints: Sheet[] = [];
  /** chunk index -> flat list x, z, row per sheen cell */
  private cells = new Map<number, number[]>();
  private kw: number;

  constructor(readonly w: number, readonly h: number, readonly chunk: number) {
    this.kw = Math.ceil(w / chunk);
  }

  /** The sheen mask sheet (undefined = none shipped / not loaded yet). */
  setSprite(sp: Sprite | undefined): void {
    if (sp === this.sprite) return;
    this.sprite = sp;
    this.tints = [];
  }

  /** The cells to shimmer: [x, z, sheet row] (the deposit's own row: stage-major, `variations` per stage). */
  setCells(list: [number, number, number][]): void {
    this.cells.clear();
    for (const [x, z, row] of list) {
      const k = Math.floor(z / this.chunk) * this.kw + Math.floor(x / this.chunk);
      let a = this.cells.get(k);
      if (!a) this.cells.set(k, (a = []));
      a.push(x, z, row);
    }
  }

  get active(): boolean {
    return this.sprite !== undefined && this.cells.size > 0;
  }

  /** Draws the sheen over the cells in view. (ox, oy) = screen px of world (0, 0), s = px per cell. Returns cells drawn. */
  draw(g: CanvasRenderingContext2D, ox: number, oy: number, s: number, vw: number, vh: number, now: number, still: boolean): number {
    const sp = this.sprite;
    if (!sp || this.cells.size === 0) return 0;
    if (this.tints.length === 0) this.tints = SHEEN_HUES.map((h) => sp.sheet.tinted(`hsl(${h}, 85%, 62%)`));
    const e = sp.e;
    const k = s / (e.ppc ?? 64);
    // frame extent around the anchor, screen px (for culling)
    const l = e.anchorX * k;
    const r = (e.frameW - e.anchorX) * k;
    const t = e.anchorY * k;
    const b = (e.frameH - e.anchorY) * k;
    const cs = this.chunk * s;
    const kx0 = Math.max(0, Math.floor((-ox - r) / cs));
    const kz0 = Math.max(0, Math.floor((-oy - b) / cs));
    const kx1 = Math.min(this.kw - 1, Math.floor((vw - ox + l) / cs));
    const kz1 = Math.min(Math.ceil(this.h / this.chunk) - 1, Math.floor((vh - oy + t) / cs));
    let n = 0;
    const rows = sp.sheet.rows;
    for (let kz = kz0; kz <= kz1; kz++) {
      for (let kx = kx0; kx <= kx1; kx++) {
        const list = this.cells.get(kz * this.kw + kx);
        if (!list) continue;
        for (let i = 0; i < list.length; i += 3) {
          const x = list[i]!;
          const z = list[i + 1]!;
          const row = Math.min(list[i + 2]!, rows - 1);
          const ax = ox + (x + 0.5) * s;
          const ay = oy + (z + 0.5) * s;
          if (ax + r < 0 || ax - l > vw || ay + b < 0 || ay - t > vh) continue;
          const [ia, ib, aa, ab] = sheenMix(now, x, z, still);
          if (aa > 0.002) {
            g.globalAlpha = aa;
            this.tints[ia]!.draw(g, 0, row, ax, ay, e.anchorX, e.anchorY, s);
          }
          if (ab > 0.002) {
            g.globalAlpha = ab;
            this.tints[ib]!.draw(g, 0, row, ax, ay, e.anchorX, e.anchorY, s);
          }
          n++;
        }
      }
    }
    g.globalAlpha = 1;
    return n;
  }
}
