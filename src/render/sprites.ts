// Sprite store: reads public/sprites/sprites.json (the contract shape + the pipeline's extra fields), loads sheets,
// keeps per-zoom mip copies with integer frame strides (crisp 1:1 draws at the cached levels), converts shadow sheets
// into "shadow multiplier" images (see toShadowMultiplier) and serves procedural fallbacks for ids without a sprite.
// sprites.json is re-read periodically, so sprites the art pipeline adds while the game runs appear by themselves.
import { hexRgb, WORLD } from '../ui/tokens';
import { P } from './projection';

/** One sprites.json entry. Only the contract fields are required; the rest are pipeline extensions. */
export interface SpriteEntry {
  file: string;
  shadow?: string;
  frameW: number;
  frameH: number;
  frames: number;
  fps: number;
  anchorX: number;
  anchorY: number;
  cellsW: number;
  cellsH: number;
  dirs?: number;
  /** row names (N E S W, belt curves "N-E" ...) in sheet order */
  rows?: string[];
  /** frames per sheet row when a direction wraps (ART_DIRECTION 6.12 proposal) */
  cols?: number;
  /** frame range [from, to] (inclusive) of the idle loop; default frame 0 static */
  idle?: [number, number];
  /** frame range [from, to] (inclusive) of the working loop */
  work?: [number, number];
  /** emitter anchors in frame px (woodsmoke | embers | steam | process | coalsmoke ...) */
  emit?: { x: number; y: number; type: string }[];
  /** per-frame shadows (arm sheets) and how many shadow frames per sheet row */
  shadowFrames?: number;
  shadowCols?: number;
  /** inserter base -> its arm sprite id; arm sheets: angles, angle0, clockwise, reach */
  arm?: string;
  angles?: number;
  angle0?: string;
  clockwise?: boolean;
  reach?: number;
  /** named points in frame px: power poles `wire`, `wireL`, `wireR`, inserter base `pivot` (the arm shoulder) */
  points?: Record<string, [number, number]>;
  /** sheet px per cell when not 64 (inserter arm parts: 128) */
  ppc?: number;
  /** the 32 px per cell copy (art/pipeline lo_set.py): same grid, half size */
  lo?: { file: string; shadow?: string; frameW: number; frameH: number; anchorX: number; anchorY: number; ppc: number };
  /** inserter arm parts (rows upper, fore, hand_open, hand_closed): each points north from `pivot` to `end` */
  parts?: Record<string, { row: number; pivot: [number, number]; end: [number, number] }>;
  /** large buildings: a static body plus this animated part, drawn at (x, y) inside the body frame */
  overlay?: OverlayEntry;
  [k: string]: unknown;
}

/** sprites.json `overlay` (art/pipeline README, ART_DIRECTION 6.13): the moving region of a large building. */
export interface OverlayEntry {
  file: string;
  x: number;
  y: number;
  frameW: number;
  frameH: number;
  frames: number;
  fps: number;
  cols?: number;
  idle?: [number, number];
  work?: [number, number];
}

/** sprites.json `_terrain` block (art/pipeline terrain_tiles.py): 512 px materials sampled by world position. */
export interface TerrainBlock {
  cell: number;
  tiles: Record<string, { file: string; size: number; base?: string; map?: string; water?: boolean; priority?: number }>;
  transitions?: { file: string; lip?: string; size: number; pieces: number; variations: number; lipFor?: string[] };
  waterNormal?: string;
  /** animated ripple normals: `frames` tiles of `size` px in a `cols`-wide grid, looping at `fps` (64 tex px per cell) */
  waterAnim?: { file: string; height?: string; size: number; frames: number; cols: number; fps: number };
}

interface Mip {
  img: CanvasImageSource;
  /** scale of this image relative to the original sheet */
  k: number;
  stepX: number;
  stepY: number;
}

/** Zoom levels (px per cell) with cached copies; above the last one the original sheet is used. */
export const MIP_LEVELS = [16, 24, 32, 48] as const;

export function levelFor(s: number): number {
  for (const L of MIP_LEVELS) if (s <= L + 1e-6) return L;
  return P;
}

let mipBudget = 8;
/** Call once per frame: limits how many mip copies are built per frame (the rest wait, drawn from a larger level). */
export function resetMipBudget(n = 8): void {
  mipBudget = n;
}

function canvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  return c;
}

export function ctx2d(c: HTMLCanvasElement): CanvasRenderingContext2D {
  const g = c.getContext('2d');
  if (!g) throw new Error('2d context unavailable');
  return g;
}

export { canvas as makeCanvas };

/** A frame grid (cols x rows) over one image, with lazily built scaled copies. */
export class Sheet {
  private mips = new Map<number, Mip>();
  readonly orig: Mip;
  /** sheet px per cell (64 unless sprites.json says otherwise) */
  ppc = P;

  constructor(
    readonly src: CanvasImageSource,
    readonly w: number,
    readonly h: number,
    readonly fw: number,
    readonly fh: number,
    readonly cols: number,
    readonly rows: number,
  ) {
    this.orig = { img: src, k: 1, stepX: fw, stepY: fh };
  }

  /** Registers a pre-scaled copy (the pipeline's `lo` set) as the level for k x the original size. */
  setLevel(img: CanvasImageSource, k: number, stepX: number, stepY: number): void {
    const L = Math.round(k * P);
    if ((MIP_LEVELS as readonly number[]).includes(L)) this.mips.set(L, { img, k, stepX, stepY });
  }

  /** The image to draw at zoom s (px per cell, in 64 px sheet terms); builds the cached level if the budget allows. */
  pick(s: number): Mip {
    const L = levelFor(s);
    if (L >= P) return this.orig;
    const hit = this.mips.get(L);
    if (hit) return hit;
    if (mipBudget > 0) {
      mipBudget--;
      const m = this.build(L / P);
      this.mips.set(L, m);
      return m;
    }
    // not built yet: the next larger built level, else the original
    for (const M of MIP_LEVELS) if (M > L && this.mips.has(M)) return this.mips.get(M)!;
    return this.orig;
  }

  private build(k: number): Mip {
    // halve the whole sheet while that stays at or above the target (box-filter quality), then place every frame at
    // an integer stride so a frame drawn at its native level maps 1:1 onto device pixels
    let cur: CanvasImageSource = this.src;
    let cw = this.w;
    let ch = this.h;
    while (cw / 2 >= this.w * k && ch / 2 >= 1) {
      const nw = Math.max(1, Math.round(cw / 2));
      const nh = Math.max(1, Math.round(ch / 2));
      const c = canvas(nw, nh);
      const g = ctx2d(c);
      g.imageSmoothingQuality = 'high';
      g.drawImage(cur, 0, 0, cw, ch, 0, 0, nw, nh);
      cur = c;
      cw = nw;
      ch = nh;
    }
    const sx = cw / this.w;
    const sy = ch / this.h;
    const stepX = Math.ceil(this.fw * k) + 1;
    const stepY = Math.ceil(this.fh * k) + 1;
    const out = canvas(stepX * this.cols, stepY * this.rows);
    const g = ctx2d(out);
    g.imageSmoothingQuality = 'high';
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        g.drawImage(cur, c * this.fw * sx, r * this.fh * sy, this.fw * sx, this.fh * sy, c * stepX, r * stepY,
          this.fw * k, this.fh * k);
      }
    }
    return { img: out, k, stepX, stepY };
  }

  /**
   * Draws frame (col, row) with its anchor pixel at screen (ax, ay), at zoom s px per cell (sheet px are 64 per cell).
   * Destination origin is rounded to whole device pixels.
   */
  draw(g: CanvasRenderingContext2D, col: number, row: number, ax: number, ay: number, anchorX: number, anchorY: number, s: number): void {
    const m = this.pick((s * P) / this.ppc);
    const scale = s / this.ppc;
    g.drawImage(m.img, col * m.stepX, row * m.stepY, this.fw * m.k, this.fh * m.k,
      Math.round(ax - anchorX * scale), Math.round(ay - anchorY * scale), this.fw * scale, this.fh * scale);
  }

  /** Draws frame (col, row) rotated by `theta` (clockwise) about its frame point (pivX, pivY) placed at (px, py). */
  drawRot(g: CanvasRenderingContext2D, col: number, row: number, px: number, py: number, pivX: number, pivY: number, s: number,
    theta: number): void {
    const m = this.pick((s * P) / this.ppc);
    const scale = s / this.ppc;
    g.save();
    g.translate(px, py);
    if (theta) g.rotate(theta);
    g.drawImage(m.img, col * m.stepX, row * m.stepY, this.fw * m.k, this.fh * m.k, -pivX * scale, -pivY * scale,
      this.fw * scale, this.fh * scale);
    g.restore();
  }
}

/** Densities in the shipped shadow sheets top out at this alpha (art/pipeline/pack.py SHADOW_ALPHA). */
const SHADOW_SRC_MAX = 0.82;

/**
 * Shadows are composited as in ART_DIRECTION 6.4: MAX of the densities, then the shadow colour at 45%. A shadow
 * sheet (black, alpha = density) becomes an opaque multiplier image m = 1 - opacity * d * (1 - colour). Drawn with
 * 'darken' into a white buffer the overlaps take the minimum (= MAX density, never double-darkening); the buffer is
 * then drawn over the scene with 'multiply'. Drawn directly with 'multiply' it shades in one step (small dynamic parts).
 */
export function toShadowMultiplier(src: CanvasImageSource, w: number, h: number, srcMax = SHADOW_SRC_MAX): HTMLCanvasElement {
  const c = canvas(w, h);
  const g = ctx2d(c);
  g.drawImage(src, 0, 0);
  const img = g.getImageData(0, 0, c.width, c.height);
  const d = img.data;
  const [cr, cg, cb] = hexRgb(WORLD.shadowColor);
  const op = WORLD.shadowOpacity;
  const kr = op * (1 - cr / 255);
  const kg = op * (1 - cg / 255);
  const kb = op * (1 - cb / 255);
  for (let i = 0; i < d.length; i += 4) {
    const den = Math.min(1, d[i + 3]! / 255 / srcMax);
    d[i] = Math.round(255 * (1 - kr * den));
    d[i + 1] = Math.round(255 * (1 - kg * den));
    d[i + 2] = Math.round(255 * (1 - kb * den));
    d[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return c;
}

export interface Sprite {
  id: string;
  e: SpriteEntry;
  sheet: Sheet;
  shadow?: Sheet;
  /** the animated part of a large building (sprites.json `overlay`), same px per cell as the body */
  overlay?: Sheet;
  /** row name -> row index */
  rowOf: Map<string, number>;
  procedural: boolean;
}

export function rowIndex(sp: Sprite, name: string | undefined): number {
  if (name === undefined) return 0;
  return sp.rowOf.get(name) ?? 0;
}

/** Column / row of frame `f` in direction row `r` (handles the `cols` wrap proposal). */
export function frameCell(sp: Sprite, f: number, r: number): [number, number] {
  const cols = sp.e.cols && sp.e.cols < sp.e.frames ? sp.e.cols : sp.e.frames;
  const perRow = Math.ceil(sp.e.frames / cols);
  return [f % cols, r * perRow + Math.floor(f / cols)];
}

function makeSprite(id: string, e: SpriteEntry, body: CanvasImageSource, bw: number, bh: number,
  shadow: HTMLCanvasElement | undefined, procedural: boolean): Sprite {
  const rows = e.rows?.length ?? 1;
  const cols = e.cols && e.cols < e.frames ? e.cols : e.frames;
  const sheetRows = rows * Math.ceil(e.frames / cols);
  const sheet = new Sheet(body, bw, bh, e.frameW, e.frameH, cols, sheetRows);
  if (e.ppc) sheet.ppc = e.ppc;
  const sp: Sprite = { id, e, sheet, rowOf: new Map((e.rows ?? []).map((n, i) => [n, i])), procedural };
  if (shadow) {
    const scols = Math.max(1, Math.round(shadow.width / e.frameW));
    const srows = Math.max(1, Math.round(shadow.height / e.frameH));
    sp.shadow = new Sheet(shadow, shadow.width, shadow.height, e.frameW, e.frameH, scols, srows);
    if (e.ppc) sp.shadow.ppc = e.ppc;
  }
  return sp;
}

/** Builds a Sprite from procedural canvases (body sheet + shadow density sheet, black with alpha = density). */
export function proceduralSprite(id: string, e: SpriteEntry, body: HTMLCanvasElement, density?: HTMLCanvasElement): Sprite {
  const mult = density ? toShadowMultiplier(density, density.width, density.height, 1) : undefined;
  return makeSprite(id, e, body, body.width, body.height, mult, true);
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`failed to load ${url}`));
    img.src = url;
  });
}

type Listener = (ids: string[]) => void;

export class SpriteStore {
  /** the last sprites.json read */
  entries: Record<string, SpriteEntry> = {};
  private loaded = new Map<string, Sprite>();
  private loadedSig = new Map<string, string>();
  private pending = new Set<string>();
  private failed = new Set<string>();
  private proc = new Map<string, Sprite>();
  private listeners = new Set<Listener>();
  private lastText = '';
  private timer: number | undefined;
  /** bumps whenever a real sprite finishes loading (renderers drop caches that baked fallbacks) */
  version = 0;

  constructor(readonly base: string) {}

  /** Reads sprites.json and starts loading every entry. Resolves after the first read (images load in background). */
  async init(): Promise<void> {
    await this.refresh();
  }

  /** Re-reads sprites.json every `ms` while the page is visible. */
  watch(ms = 8000): void {
    if (this.timer !== undefined) return;
    this.timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void this.refresh();
    }, ms);
  }

  stop(): void {
    if (this.timer !== undefined) window.clearInterval(this.timer);
    this.timer = undefined;
  }

  onChange(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  async refresh(): Promise<void> {
    let text: string;
    try {
      const r = await fetch(`${this.base}sprites/sprites.json`, { cache: 'no-store' });
      if (!r.ok) return;
      text = await r.text();
    } catch {
      return;
    }
    if (text === this.lastText) return;
    this.lastText = text;
    let json: Record<string, SpriteEntry>;
    try {
      json = JSON.parse(text) as Record<string, SpriteEntry>;
    } catch {
      return; // the pipeline may be mid-write: next poll
    }
    this.entries = json;
    for (const [id, e] of Object.entries(json)) {
      if (id.startsWith('_')) {
        if (id === '_terrain') void this.loadTerrain(e as unknown as TerrainBlock);
        continue;
      }
      if (!e || typeof e.file !== 'string') continue;
      const sig = JSON.stringify(e);
      if (this.loadedSig.get(id) === sig || this.pending.has(id)) continue;
      this.failed.delete(id);
      void this.load(id, e, sig);
    }
  }

  private async load(id: string, e: SpriteEntry, sig: string): Promise<void> {
    this.pending.add(id);
    const v = sig.length.toString(36) + '-' + hashSig(sig);
    try {
      const body = await loadImage(`${this.base}sprites/${e.file}?v=${v}`);
      let shadow: HTMLCanvasElement | undefined;
      if (e.shadow) {
        try {
          const sh = await loadImage(`${this.base}sprites/${e.shadow}?v=${v}`);
          shadow = toShadowMultiplier(sh, sh.naturalWidth, sh.naturalHeight);
        } catch {
          shadow = undefined;
        }
      }
      const sp = makeSprite(id, e, body, body.naturalWidth, body.naturalHeight, shadow, false);
      if (e.lo && e.lo.file && e.lo.ppc) {
        try {
          const lo = await loadImage(`${this.base}sprites/${e.lo.file}?v=${v}`);
          sp.sheet.setLevel(lo, e.lo.ppc / (e.ppc ?? P), e.lo.frameW, e.lo.frameH);
        } catch {
          // the full-size sheet still works
        }
      }
      const ov = e.overlay;
      if (ov && ov.file && ov.frameW > 0 && ov.frameH > 0) {
        try {
          const oi = await loadImage(`${this.base}sprites/${ov.file}?v=${v}`);
          const ocols = Math.max(1, Math.round(oi.naturalWidth / ov.frameW));
          const orows = Math.max(1, Math.round(oi.naturalHeight / ov.frameH));
          sp.overlay = new Sheet(oi, oi.naturalWidth, oi.naturalHeight, ov.frameW, ov.frameH, ocols, orows);
          if (e.ppc) sp.overlay.ppc = e.ppc;
        } catch {
          // the static body still draws
        }
      }
      this.loaded.set(id, sp);
      this.loadedSig.set(id, sig);
      this.version++;
      for (const fn of this.listeners) fn([id]);
    } catch {
      this.failed.add(id);
    } finally {
      this.pending.delete(id);
    }
  }

  /** `_terrain` materials (tile name -> 512 px image) once every file of the block has loaded. */
  terrain: {
    block: TerrainBlock;
    tiles: Map<string, HTMLImageElement>;
    trans?: { img: HTMLImageElement; lip?: HTMLImageElement; size: number; rows: number; lipFor: string[] };
    version: number;
  } | undefined;
  private terrainSig = '';

  private async loadTerrain(block: TerrainBlock): Promise<void> {
    const sig = JSON.stringify(block);
    if (sig === this.terrainSig || !block?.tiles) return;
    this.terrainSig = sig;
    const v = sig.length.toString(36) + '-' + hashSig(sig);
    const tiles = new Map<string, HTMLImageElement>();
    await Promise.all(Object.entries(block.tiles).map(async ([name, t]) => {
      try {
        tiles.set(name, await loadImage(`${this.base}sprites/${t.file}?v=${v}`));
      } catch {
        // a missing material keeps its procedural texture
      }
    }));
    let trans: { img: HTMLImageElement; lip?: HTMLImageElement; size: number; rows: number; lipFor: string[] } | undefined;
    const tr = block.transitions;
    if (tr?.file) {
      try {
        const img = await loadImage(`${this.base}sprites/${tr.file}?v=${v}`);
        let lip: HTMLImageElement | undefined;
        if (tr.lip) lip = await loadImage(`${this.base}sprites/${tr.lip}?v=${v}`).catch(() => undefined);
        trans = { img, lip, size: tr.size || 64, rows: tr.variations || 1, lipFor: tr.lipFor ?? [] };
      } catch {
        trans = undefined;
      }
    }
    if (sig !== this.terrainSig || tiles.size === 0) return;
    this.terrain = { block, tiles, trans, version: (this.terrain?.version ?? 0) + 1 };
    this.version++;
    for (const fn of this.listeners) fn(['_terrain']);
  }

  /** A loaded real sprite, or undefined. */
  get(id: string): Sprite | undefined {
    return this.loaded.get(id);
  }

  has(id: string): boolean {
    return this.loaded.has(id);
  }

  /** The real sprite if loaded, else the procedural fallback made (once) by `make`. */
  getOr(id: string, make: () => Sprite): Sprite {
    const real = this.loaded.get(id);
    if (real) return real;
    let p = this.proc.get(id);
    if (!p) {
      p = make();
      this.proc.set(id, p);
    }
    return p;
  }

  /** Procedural only (cached by key). */
  procedural(key: string, make: () => Sprite): Sprite {
    let p = this.proc.get(key);
    if (!p) {
      p = make();
      this.proc.set(key, p);
    }
    return p;
  }

  /** sprites.json id whose file is `items/<item>.png` (item icons), if any. */
  itemIconEntry(item: string): { id: string; e: SpriteEntry } | undefined {
    const direct = this.entries[`item_${item}`] ?? this.entries[`items/${item}`];
    if (direct) return { id: this.entries[`item_${item}`] ? `item_${item}` : `items/${item}`, e: direct };
    const file = `items/${item}.png`;
    for (const [id, e] of Object.entries(this.entries)) if (e.file === file) return { id, e };
    return undefined;
  }

  /** Loaded item icon image (from public/sprites/items/<id>.png) if sprites.json lists it. */
  itemIcon(item: string): Sprite | undefined {
    const hit = this.itemIconEntry(item);
    return hit ? this.loaded.get(hit.id) : undefined;
  }

  stats(): { listed: number; loaded: number; pending: number; failed: number; procedural: number } {
    return {
      listed: Object.keys(this.entries).length, loaded: this.loaded.size, pending: this.pending.size,
      failed: this.failed.size, procedural: this.proc.size,
    };
  }
}

function hashSig(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}
