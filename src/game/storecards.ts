// Store card art (the Store window's product cards): a 96 px illustration per product on sale, drawn at runtime from
// the shipped sheets with the same recolour code the world uses (render/looks.ts), so a card shows exactly what the
// look does in the game: a suit in the paint, the Lodestar in the livery on open water, a storehouse in the theme, a
// suit running with the trail, the title plates; the Founder's Pack and the Starward Guild show their looks together,
// the passes their item. A card is undefined until its sheets and copies are ready (the window shows the product's
// icon meanwhile and redraws on the 'storeart' event).
import { drawPlateAt, drawTrail, looksFor, suitColours, TRAIL_HALF, type RibbonPoint, type TitleLook } from '../render/looks';
import { charFrame, charRow, isCharSheet } from '../render/people';
import { drawScaled, frameCell, type Sprite, type SpriteStore } from '../render/sprites';
import { cosmeticById, guildPaint, looksOf, monthOf, productByKey, type CosmeticDef } from '../store/catalogue';
import { SLATE } from '../ui/tokens';

/** the item each pass card shows */
const PASS_ITEM: Record<string, string> = { logbook_plus: 'primitive_notes', haversack: 'satchel' };

export class StoreCards {
  private cache = new Map<string, HTMLCanvasElement>();
  private listeners = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly store: SpriteStore) {
    looksFor(store).onReady(() => this.ping());
    store.onChange(() => this.ping());
  }

  /** Called (at most a few times a second) when a card may have become drawable. */
  onReady(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private ping(): void {
    if (this.timer !== undefined) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      for (const fn of this.listeners) fn();
    }, 200);
  }

  /** The card art of product `key`, `px` CSS px square (drawn at device resolution); undefined until it can be drawn. */
  get(key: string, px: number): HTMLCanvasElement | undefined {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const size = Math.max(16, Math.round(px * dpr));
    const ck = `${key}@${size}`;
    const hit = this.cache.get(ck);
    if (hit) return hit;
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d')!;
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    if (!this.draw(g, key, size)) return undefined;
    this.cache.set(ck, c);
    return c;
  }

  // ---------------------------------------------------------------------------------------------- products
  private draw(g: CanvasRenderingContext2D, key: string, n: number): boolean {
    const p = productByKey.get(key);
    if (!p) return false;
    const looks = looksOf(p).map((id) => cosmeticById.get(id)).filter((d): d is CosmeticDef => !!d);
    const first = looks[0];
    if (key === 'founders_pack') return this.founder(g, n, looks);
    if (key === 'guild') return this.guild(g, n);
    if (PASS_ITEM[key]) return this.pass(g, n, PASS_ITEM[key]!);
    if (!first) return false;
    switch (first.slot) {
      case 'suit': return this.suitCard(g, n, first);
      case 'livery': return this.shipCard(g, n, first);
      case 'theme': return this.themeCard(g, n, first);
      case 'trail': return this.trailCard(g, n, first);
      case 'title': return this.titleCard(g, n, looks.filter((d) => d.slot === 'title'));
    }
    return false;
  }

  private suitCard(g: CanvasRenderingContext2D, n: number, d: CosmeticDef): boolean {
    const sp = this.painted('starward_suit', d);
    if (!sp) return false;
    backdrop(g, n);
    figure(g, sp, 'S', 'idle', 0, n * 0.5, n * 0.93, n * 0.86);
    return true;
  }

  private shipCard(g: CanvasRenderingContext2D, n: number, d: CosmeticDef): boolean {
    const sp = this.liveried(d);
    if (!sp) return false;
    water(g, n);
    ship(g, sp, n * 0.5, n * 0.52, n * 1.08, -0.62);
    return true;
  }

  private themeCard(g: CanvasRenderingContext2D, n: number, d: CosmeticDef): boolean {
    const base = this.store.get('storehouse');
    if (!base || !d.theme) return false;
    const sp = looksFor(this.store).themedSprite(base, { id: d.id, rules: d.theme }, true);
    if (!sp) return false;
    backdrop(g, n, '#3E4A2E', '#232A1C');
    // the whole frame (skirt included) fitted and centred
    const e = sp.e;
    const ppc = sp.sheet.ppc || 64;
    const k = (n * 0.96) / Math.max(e.frameW, e.frameH);
    sp.sheet.draw(g, 0, 0, (n - e.frameW * k) / 2 + e.anchorX * k, (n - e.frameH * k) / 2 + e.anchorY * k, e.anchorX, e.anchorY, k * ppc);
    return true;
  }

  private trailCard(g: CanvasRenderingContext2D, n: number, d: CosmeticDef): boolean {
    const sp = this.plain('starward_suit');
    if (!sp || !d.c0) return false;
    backdrop(g, n);
    const look = { c0: d.c0, c1: d.c1, width: d.width, life: d.life, light: d.light };
    // a figure running east, its ribbon streaming back across the card (cells -> px at s px per cell)
    const s = n * 0.62;
    const fx = n * 0.66;
    const fy = n * 0.86;
    const rib: RibbonPoint[] = [];
    for (let i = 0; i <= 12; i++) {
      const u = 1 - i / 12;
      const x = (fx - n * 0.62 * u) / s;
      const z = fy / s + Math.sin(u * 5.2) * 0.04 * u;
      rib.push({ x, z, u, w: TRAIL_HALF * (d.width ?? 1) * (1 - 0.8 * u) });
    }
    drawTrail(g, rib, look, 0, 0, s);
    figure(g, sp, 'E', 'walk', 3, fx, fy, n * 0.8);
    return true;
  }

  private titleCard(g: CanvasRenderingContext2D, n: number, titles: CosmeticDef[]): boolean {
    const sp = this.plain('starward_suit');
    if (!sp) return false;
    backdrop(g, n);
    figure(g, sp, 'S', 'idle', 0, n * 0.5, n * 0.97, n * 0.62);
    const ui = n / 120;
    const gap = n * 0.035;
    const h = Math.round(18 * ui);
    let y = n * 0.06 + h;
    for (const t of titles.slice(0, 3)) {
      plate(g, t, n * 0.5, y, ui);
      y += h + gap;
    }
    return true;
  }

  private founder(g: CanvasRenderingContext2D, n: number, looks: CosmeticDef[]): boolean {
    const paint = looks.find((d) => d.slot === 'suit');
    const livery = looks.find((d) => d.slot === 'livery');
    const title = looks.find((d) => d.slot === 'title');
    const suit = paint ? this.painted('starward_suit_mk3', paint) : this.plain('starward_suit_mk3');
    const sh = livery ? this.liveried(livery) : undefined;
    if (!suit || (livery && !sh)) return false;
    water(g, n);
    if (sh) ship(g, sh, n * 0.62, n * 0.42, n * 0.95, -0.7);
    const fade = g.createLinearGradient(0, n * 0.45, 0, n);
    fade.addColorStop(0, 'rgba(20,23,28,0)');
    fade.addColorStop(1, 'rgba(20,23,28,0.85)');
    g.fillStyle = fade;
    g.fillRect(0, 0, n, n);
    figure(g, suit, 'S', 'idle', 0, n * 0.34, n * 0.97, n * 0.74);
    if (title) plate(g, title, n * 0.5, n * 0.2, n / 110);
    return true;
  }

  private guild(g: CanvasRenderingContext2D, n: number): boolean {
    const paint = cosmeticById.get(guildPaint(monthOf(Date.now() / 1000)));
    const suit = paint ? this.painted('starward_suit_mk2', paint) : this.plain('starward_suit_mk2');
    if (!suit) return false;
    backdrop(g, n);
    figure(g, suit, 'S', 'idle', 0, n * 0.5, n * 0.97, n * 0.74);
    const t = cosmeticById.get('title_guild');
    if (t) plate(g, t, n * 0.5, n * 0.2, n / 110);
    return true;
  }

  private pass(g: CanvasRenderingContext2D, n: number, item: string): boolean {
    const ic = this.store.itemIconImage(item);
    if (!ic) return false;
    backdrop(g, n);
    const glow = g.createRadialGradient(n / 2, n / 2, n * 0.05, n / 2, n / 2, n * 0.48);
    glow.addColorStop(0, 'rgba(232,163,61,0.28)');
    glow.addColorStop(1, 'rgba(232,163,61,0)');
    g.fillStyle = glow;
    g.fillRect(0, 0, n, n);
    const sz = n * 0.78;
    g.drawImage(ic.img, ic.x, ic.y, ic.w, ic.h, (n - sz) / 2, (n - sz) / 2, sz, sz);
    return true;
  }

  // ---------------------------------------------------------------------------------------------- sheets
  private plain(id: string): Sprite | undefined {
    const sp = this.store.get(id);
    return isCharSheet(sp) ? sp : undefined;
  }

  /** `src` in a suit paint, once its copy is ready. */
  private painted(src: string, d: CosmeticDef): Sprite | undefined {
    if (!this.plain(src) || !d.paint) return undefined;
    const id = looksFor(this.store).paint(src, d.id, suitColours(d.paint));
    return id ? this.store.get(id) : this.plain(src);
  }

  /** The Lodestar in a livery, once its copy is ready (the voyage sheet loads on first use). */
  private liveried(d: CosmeticDef): Sprite | undefined {
    const base = this.store.get('ship_lodestar');
    if (!base || base.procedural || !d.pal) return undefined;
    const id = looksFor(this.store).paint('ship_lodestar', d.id, d.pal);
    return id ? this.store.get(id) : base;
  }
}

// ------------------------------------------------------------------------------------------------ drawing
/** The card's ground: a slate radial light, a soft contact shadow where the figure stands. */
function backdrop(g: CanvasRenderingContext2D, n: number, mid: string = SLATE[650], edge: string = SLATE[900]): void {
  const bg = g.createRadialGradient(n * 0.5, n * 0.42, n * 0.05, n * 0.5, n * 0.5, n * 0.72);
  bg.addColorStop(0, mid);
  bg.addColorStop(1, edge);
  g.fillStyle = bg;
  g.fillRect(0, 0, n, n);
}

/** Open water for the ship cards: Dawnwater blue with a few swell lines. */
function water(g: CanvasRenderingContext2D, n: number): void {
  const bg = g.createLinearGradient(0, 0, n, n);
  bg.addColorStop(0, '#2A6A86');
  bg.addColorStop(1, '#173E56');
  g.fillStyle = bg;
  g.fillRect(0, 0, n, n);
  g.strokeStyle = 'rgba(220,236,240,0.16)';
  g.lineWidth = Math.max(1, n / 96);
  for (let i = 0; i < 7; i++) {
    const y = ((i + 0.5) / 7) * n;
    const x = ((i * 37) % 60) / 100 * n;
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + n * 0.08, y - n * 0.02, x + n * 0.16, y);
    g.stroke();
  }
}

/** A character frame with its feet at (x, y), scaled so the frame is `h` px tall. */
function figure(g: CanvasRenderingContext2D, sp: Sprite, dir: string, anim: 'idle' | 'walk', t: number, x: number, y: number, h: number): void {
  const s = (h / sp.e.frameH) * (sp.sheet.ppc || 64);
  g.fillStyle = 'rgba(8,10,14,0.4)';
  g.beginPath();
  g.ellipse(x, y - h * 0.01, h * 0.17, h * 0.05, 0, 0, Math.PI * 2);
  g.fill();
  const row = charRow(sp, ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'].indexOf(dir));
  const [col, r] = frameCell(sp, charFrame(sp, anim, t / (sp.e.fps || 8)), row);
  sp.sheet.draw(g, col, r, x, y, sp.e.anchorX, sp.e.anchorY, s);
}

/** The Lodestar (bow up in its sheet) under full sail, centred at (x, y), hull `len` px long, turned by `rot` rad. */
function ship(g: CanvasRenderingContext2D, sp: Sprite, x: number, y: number, len: number, rot: number): void {
  const k = len / (Number(sp.e['hullPx']) || 268.8);
  g.save();
  g.translate(x, y);
  g.rotate(rot);
  g.fillStyle = 'rgba(10,20,26,0.35)';
  g.beginPath();
  g.ellipse(len * 0.04, len * 0.05, len * 0.15, len * 0.5, 0, 0, Math.PI * 2);
  g.fill();
  const [c, r] = frameCell(sp, 0, sp.rowOf.get('full') ?? 0);
  drawScaled(g, sp, c, r, 0, 0, k);
  g.restore();
}

/** A title plate centred on x, bottom edge at y. */
function plate(g: CanvasRenderingContext2D, d: CosmeticDef, x: number, y: number, ui: number): void {
  const t: TitleLook = { text: d.text ?? d.name, color: d.color ?? 'F4EFE6' };
  drawPlateAt(g, t, x, y, ui);
}
