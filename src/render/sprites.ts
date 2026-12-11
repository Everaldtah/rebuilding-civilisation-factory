// Sprite store: reads public/sprites/sprites.json (the contract shape + the pipeline's extra fields), loads sheets,
// keeps per-zoom mip copies with integer frame strides (crisp 1:1 draws at the cached levels), converts shadow sheets
// into "shadow multiplier" images (see toShadowMultiplier) and serves procedural fallbacks for ids without a sprite.
// sprites.json is re-read periodically, so sprites the art pipeline adds while the game runs appear by themselves.
import { hexRgb, WORLD } from '../ui/tokens';
import { overlayCell, overlayFrame } from './anim';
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
  /**
   * named points in frame px: power poles `wire`, `wireL`, `wireR`, inserter base `pivot` (the arm shoulder), lamps
   * `light`, habitats `respawn`, the warp cradle's `bow` / `stern` (read them with pointAt / pointCells)
   */
  points?: Record<string, [number, number]>;
  /** per-row named points (row name -> point name -> frame px), e.g. a flyer's `cargo` / `light` per heading or a
   * turret's `muzzle` per facing; read with pointAt(e, name, ..., row) (falls back to `points`) */
  rowPoints?: Record<string, Record<string, [number, number]>>;
  /** sheet px per cell when not 64 (inserter arm parts: 128) */
  ppc?: number;
  /** the 32 px per cell copy (art/pipeline lo_set.py): same grid, half size; `overlay` keeps the full set's frames */
  lo?: {
    file: string; shadow?: string; frameW: number; frameH: number; anchorX: number; anchorY: number; ppc: number;
    overlay?: { file: string; x: number; y: number; frameW: number; frameH: number };
  };
  /** inserter arm parts (rows upper, fore, hand_open, hand_closed): each points north from `pivot` to `end` */
  parts?: Record<string, { row: number; pivot: [number, number]; end: [number, number] }>;
  /** large buildings: a static body plus this animated part, drawn at (x, y) inside the body frame */
  overlay?: OverlayEntry;
  /** item icons: the item id and hand-tuned smaller copies by size ("32", "16") */
  item?: string;
  mips?: Record<string, string>;
  /** a sheen mask (e.g. `deposit_crude_oil_sheen`): the sheet id it lies over, same rows and footprint anchor */
  sheenFor?: string;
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

/** sprites.json `_itemAtlas`: every item icon (64 px) in one sheet, `cols` cells per row, item id -> cell index. */
export interface ItemAtlas {
  file: string;
  size: number;
  cols: number;
  index: Record<string, number>;
}

/** A `_terrain` material: a tileable image sampled by world position (64 texture px per cell). */
export interface TerrainTile {
  file: string;
  size: number;
  base?: string;
  map?: string;
  water?: boolean;
  priority?: number;
  /** regionTiles: the area it belongs to */
  area?: string;
  /** a liquid's own ripples (Titan's methane), same shape as `_terrain.waterAnim` plus the light's strength */
  waterAnim?: TerrainBlock['waterAnim'] & { strength?: number };
}

/** sprites.json `_terrain` block (art/pipeline terrain_tiles.py): 512 px materials sampled by world position. */
export interface TerrainBlock {
  cell: number;
  tiles: Record<string, TerrainTile>;
  /** per-area material sets: not in `tiles`, loaded only for the area on screen (SpriteStore.useArea) */
  regionTiles?: Record<string, TerrainTile>;
  /** area id -> terrain layer name (meadow, forest, brush, beach, water, deep, mat:<key>) -> regionTiles name */
  regions?: Record<string, Record<string, string>>;
  /**
   * dual-grid transition atlas (16 pieces x `variations` rows, index TL*1 + TR*2 + BR*4 + BL*8): `lip` = dark edge for
   * `lipFor` materials, `foam` = a broken foam band on the water side of each water / land piece (same index)
   */
  transitions?: {
    file: string; lip?: string; foam?: string; shore?: string; size: number; pieces: number; variations: number; lipFor?: string[];
    foamFor?: string[]; priority?: string[];
  };
  waterNormal?: string;
  /**
   * animated ripple normals: `frames` tiles of `size` px in a `cols`-wide grid, looping at `fps`, tiling in space;
   * sampled by world position at 64 texture px per cell; `height` = 0-1 crest heights in the same layout
   */
  waterAnim?: { file: string; height?: string; size: number; frames: number; cols: number; fps: number; tiles?: boolean; loops?: boolean };
}

/** The loaded `_terrain.transitions` images: masks, plus the optional lip and shoreline foam pieces (same layout). */
export interface TransitionImages {
  img: HTMLImageElement;
  lip?: HTMLImageElement;
  foam?: HTMLImageElement;
  /** water / land masks (same index as the land piece; water covers 1 - piece), the foam pieces are cut for them */
  shore?: HTMLImageElement;
  size: number;
  rows: number;
  lipFor: string[];
  foamFor: string[];
}

interface Mip {
  img: CanvasImageSource;
  /** scale of this image relative to the original sheet */
  k: number;
  stepX: number;
  stepY: number;
  /** px of a frame cell to draw (default: the frame size at this scale) */
  cw?: number;
  ch?: number;
  /** sheets placed inside a parent frame (overlays): where the cell origin sits in the parent frame, in this mip's px */
  pos?: [number, number];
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

const frac = (v: number) => v - Math.floor(v);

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
  /** levels registered from shipped files (`lo`), kept apart from built ones (tinted copies redo them) */
  private authored = new Map<number, Mip>();
  readonly orig: Mip;
  /** sheet px per cell (64 unless sprites.json says otherwise) */
  ppc = P;

  /**
   * `at`: for a sheet drawn inside another sheet's frame (a building overlay), its offset there in sheet px. Built
   * levels then keep the parent's pixel grid (each frame placed at the sub-pixel phase of `at`), so the part lines up
   * with the body at every zoom; draw it with drawInside.
   */
  constructor(
    readonly src: CanvasImageSource,
    readonly w: number,
    readonly h: number,
    readonly fw: number,
    readonly fh: number,
    readonly cols: number,
    readonly rows: number,
    readonly at?: [number, number],
  ) {
    this.orig = { img: src, k: 1, stepX: fw, stepY: fh, pos: at ? [at[0], at[1]] : undefined };
  }

  /**
   * Registers a pre-scaled copy (the pipeline's `lo` set) as the level for k x the original size. `pos` = where its
   * frames sit inside the parent frame at that size (overlays: the `lo.overlay` x, y).
   */
  setLevel(img: CanvasImageSource, k: number, stepX: number, stepY: number, pos?: [number, number]): void {
    const L = Math.round(k * P);
    if (!(MIP_LEVELS as readonly number[]).includes(L)) return;
    const m: Mip = { img, k, stepX, stepY };
    if (this.at) {
      // a shipped part keeps its own whole-pixel frame and position at that size
      m.cw = stepX;
      m.ch = stepY;
      m.pos = pos ?? [this.at[0] * k, this.at[1] * k];
    }
    this.mips.set(L, m);
    this.authored.set(L, m);
  }

  /**
   * A copy of this sheet with every pixel's colour replaced by `color` (alpha kept), shipped levels included: for
   * masks (sheens) drawn as a tint.
   */
  tinted(color: string): Sheet {
    const tint = (img: CanvasImageSource, w: number, h: number): HTMLCanvasElement => {
      const c = canvas(w, h);
      const g = ctx2d(c);
      g.drawImage(img, 0, 0);
      g.globalCompositeOperation = 'source-in';
      g.fillStyle = color;
      g.fillRect(0, 0, c.width, c.height);
      return c;
    };
    const t = new Sheet(tint(this.src, this.w, this.h), this.w, this.h, this.fw, this.fh, this.cols, this.rows, this.at);
    t.ppc = this.ppc;
    for (const [L, m] of this.authored) {
      const iw = (m.img as HTMLImageElement).naturalWidth || (m.img as HTMLCanvasElement).width;
      const ih = (m.img as HTMLImageElement).naturalHeight || (m.img as HTMLCanvasElement).height;
      const c = tint(m.img, iw, ih);
      const copy: Mip = { ...m, img: c };
      t.mips.set(L, copy);
      t.authored.set(L, copy);
    }
    return t;
  }

  /**
   * The images this sheet draws from, for copies made pixel by pixel (render/looks.ts): the original (k = 1), then the
   * shipped levels (`lo`, k < 1). Built levels are left out: a copy builds its own from its images.
   */
  sources(): { k: number; img: CanvasImageSource }[] {
    return [{ k: 1, img: this.src }, ...[...this.authored.values()].map((m) => ({ k: m.k, img: m.img }))];
  }

  /**
   * The same frame grid drawn from other images of the same sizes, one per sources() entry in its order; a null
   * shipped level is dropped (the copy scales that level down from its original instead).
   */
  withSources(imgs: (CanvasImageSource | null)[]): Sheet {
    const t = new Sheet(imgs[0] ?? this.src, this.w, this.h, this.fw, this.fh, this.cols, this.rows, this.at);
    t.ppc = this.ppc;
    let i = 1;
    for (const [L, m] of this.authored) {
      const img = imgs[i++];
      if (!img) continue;
      const copy: Mip = { ...m, img };
      t.mips.set(L, copy);
      t.authored.set(L, copy);
    }
    return t;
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
    // a sheet inside a parent frame starts at the sub-pixel phase of its offset (the parent's grid), see `at`
    const phX = this.at ? frac(this.at[0] * k) : 0;
    const phY = this.at ? frac(this.at[1] * k) : 0;
    const cwk = Math.ceil(this.fw * k + phX);
    const chk = Math.ceil(this.fh * k + phY);
    const stepX = cwk + 1;
    const stepY = chk + 1;
    const out = canvas(stepX * this.cols, stepY * this.rows);
    const g = ctx2d(out);
    g.imageSmoothingQuality = 'high';
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        g.drawImage(cur, c * this.fw * sx, r * this.fh * sy, this.fw * sx, this.fh * sy, c * stepX + phX, r * stepY + phY,
          this.fw * k, this.fh * k);
      }
    }
    const m: Mip = { img: out, k, stepX, stepY };
    if (this.at) {
      m.cw = cwk;
      m.ch = chk;
      m.pos = [Math.floor(this.at[0] * k), Math.floor(this.at[1] * k)];
    }
    return m;
  }

  /**
   * Draws frame (col, row) of a sheet that lives inside a parent frame (built with `at`): (bx, by) = the device px
   * where the parent frame's top-left was drawn (the rounded origin Sheet.draw used), s = zoom in px per cell. At a
   * cached level the part lands on whole device pixels, on the parent's pixel grid.
   */
  drawInside(g: CanvasRenderingContext2D, col: number, row: number, bx: number, by: number, s: number): void {
    const m = this.pick((s * P) / this.ppc);
    const r = s / this.ppc / m.k;
    const pos = m.pos ?? [0, 0];
    const cw = m.cw ?? this.fw * m.k;
    const ch = m.ch ?? this.fh * m.k;
    g.drawImage(m.img, col * m.stepX, row * m.stepY, cw, ch, bx + pos[0] * r, by + pos[1] * r, cw * r, ch * r);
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

  /**
   * Draws frame (col, row) rotated by `theta` (clockwise) about its frame point (pivX, pivY) placed at (px, py);
   * `stretch` scales it along its own vertical axis about the pivot (arm parts reaching further on screen).
   */
  drawRot(g: CanvasRenderingContext2D, col: number, row: number, px: number, py: number, pivX: number, pivY: number, s: number,
    theta: number, stretch = 1): void {
    const m = this.pick((s * P) / this.ppc);
    const scale = s / this.ppc;
    g.save();
    g.translate(px, py);
    if (theta) g.rotate(theta);
    if (stretch !== 1) g.scale(1, stretch);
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

/**
 * Draws the animated part of a large building (sprites.json `overlay`) over its static body, which must already be
 * drawn with Sheet.draw at anchor (ax, ay) and zoom s. The part plays its own frames / fps / cols and idle / work
 * ranges (anim.ts overlayFrame); frame 0 is the body's own frame, so an idle building costs nothing. At the 32 px
 * zoom the pipeline's `lo.overlay` copy is used. Returns the overlay frame drawn (0 = none).
 */
export function drawOverlay(g: CanvasRenderingContext2D, sp: Sprite, working: boolean, t: number, row: number, ax: number,
  ay: number, s: number): number {
  const ov = sp.e.overlay;
  if (!sp.overlay || !ov) return 0;
  const f = overlayFrame(ov, working, t);
  if (f === 0) return 0;
  const [c, r] = overlayCell(ov, f, row);
  // the body's rounded frame origin (as Sheet.draw places it)
  const scale = s / sp.sheet.ppc;
  sp.overlay.drawInside(g, c, r, Math.round(ax - sp.e.anchorX * scale), Math.round(ay - sp.e.anchorY * scale), s);
  return f;
}

/**
 * A named point of a sprite (sprites.json `points`, frame px of the full-size sheet: `pivot`, `wire`, `light`,
 * `respawn`, `bow`, `stern`...) on screen, for the sprite drawn with its anchor at (ax, ay) at zoom s.
 */
export function pointAt(e: SpriteEntry, name: string, ax: number, ay: number, s: number, row?: string): [number, number] | undefined {
  const p = (row !== undefined ? e.rowPoints?.[row]?.[name] : undefined) ?? e.points?.[name];
  if (!p) return undefined;
  const k = s / (e.ppc ?? P);
  return [ax + (p[0] - e.anchorX) * k, ay + (p[1] - e.anchorY) * k];
}

/**
 * Draws frame (col, row) of a sprite with its anchor at (x, y), at `k` screen px per sheet px: scenes drawn at any
 * scale (skies, voyages, effects). Mips and the `lo` copy are picked as for the map.
 */
export function drawScaled(g: CanvasRenderingContext2D, sp: Sprite, col: number, row: number, x: number, y: number, k: number): void {
  sp.sheet.draw(g, col, row, x, y, sp.e.anchorX, sp.e.anchorY, k * sp.sheet.ppc);
}

/** [col, sheet row] of a looping sprite at clock `t` (seconds) in its row `r`; `once`: plays once and holds the last frame. */
export function loopCell(sp: Sprite, t: number, r = 0, once = false): [number, number] {
  const n = Math.max(1, sp.e.frames);
  const i = sp.e.fps > 0 && n > 1 ? Math.max(0, Math.floor(t * sp.e.fps)) : 0;
  return frameCell(sp, once ? Math.min(n - 1, i) : i % n, r);
}

/**
 * The same point as an offset from the footprint centre in cells of screen distance (x east, y down the screen at
 * the ground scale; a point above the ground reads further north). For game logic: spawn spots, ship ends, lights.
 */
export function pointCells(e: SpriteEntry, name: string): [number, number] | undefined {
  const p = e.points?.[name];
  if (!p) return undefined;
  const ppc = e.ppc ?? P;
  return [(p[0] - e.anchorX) / ppc, (p[1] - e.anchorY) / ppc];
}

function makeSprite(id: string, e: SpriteEntry, body: CanvasImageSource, bw: number, bh: number,
  shadow: HTMLCanvasElement | undefined, procedural: boolean): Sprite {
  const rows = e.rows?.length ?? 1;
  const cols = e.cols && e.cols < e.frames ? e.cols : e.frames;
  // rows from the entry; a sheet taller than that (rows not listed) keeps every row it has
  const sheetRows = Math.max(rows * Math.ceil(e.frames / cols), e.frameH > 0 ? Math.floor((bh + 0.5) / e.frameH) : 1);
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

/**
 * Sheet folders loaded on first use (SpriteStore.get) instead of at start: combat units and bosses (some sheets
 * decode to 60 MB), the voyage scenes and the suit effects. Until one has loaded, get() answers undefined and the
 * caller draws its procedural fallback.
 */
const LAZY_DIRS = ['units/', 'voyage/', 'fx/'];

export function lazySheet(e: SpriteEntry): boolean {
  return LAZY_DIRS.some((d) => e.file.startsWith(d));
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
  /** lazy sheets listed but not loaded yet (id -> entry signature) */
  private lazy = new Map<string, string>();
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
    const atlas = json['_itemAtlas'] as unknown as ItemAtlas | undefined;
    const useAtlas = !!atlas?.file && !!atlas.index && !this.atlasFailed;
    if (useAtlas) void this.loadItemAtlas(atlas!);
    for (const [id, e] of Object.entries(json)) {
      if (id.startsWith('_')) {
        if (id === '_terrain') void this.loadTerrain(e as unknown as TerrainBlock);
        continue;
      }
      if (!e || typeof e.file !== 'string') continue;
      // item icons come out of the atlas (one image instead of hundreds); each loads by itself only without it
      if (useAtlas && id.startsWith('item_') && atlas!.index[e.item ?? id.slice(5)] !== undefined) continue;
      const sig = JSON.stringify(e);
      if (this.loadedSig.get(id) === sig || this.pending.has(id)) continue;
      this.failed.delete(id);
      // a lazy sheet loads when first asked for; one already in use reloads at once when its entry changes
      if (lazySheet(e) && !this.loaded.has(id)) {
        this.lazy.set(id, sig);
        continue;
      }
      void this.load(id, e, sig);
    }
    if (this.area !== undefined) void this.loadRegion(this.area);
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
          const osheet = new Sheet(oi, oi.naturalWidth, oi.naturalHeight, ov.frameW, ov.frameH, ocols, orows, [ov.x, ov.y]);
          if (e.ppc) osheet.ppc = e.ppc;
          // the 32 px copy: same frames / cols / ranges as the full overlay, its own size and position
          const lov = e.lo?.overlay;
          if (lov?.file && e.lo?.ppc && lov.frameW > 0 && lov.frameH > 0) {
            try {
              const li = await loadImage(`${this.base}sprites/${lov.file}?v=${v}`);
              osheet.setLevel(li, e.lo.ppc / (e.ppc ?? P), lov.frameW, lov.frameH, [lov.x, lov.y]);
            } catch {
              // scaled down from the full overlay instead
            }
          }
          sp.overlay = osheet;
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
    trans?: TransitionImages;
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
    let trans: TransitionImages | undefined;
    const tr = block.transitions;
    if (tr?.file) {
      try {
        const img = await loadImage(`${this.base}sprites/${tr.file}?v=${v}`);
        let lip: HTMLImageElement | undefined;
        let foam: HTMLImageElement | undefined;
        let shore: HTMLImageElement | undefined;
        if (tr.lip) lip = await loadImage(`${this.base}sprites/${tr.lip}?v=${v}`).catch(() => undefined);
        if (tr.foam) foam = await loadImage(`${this.base}sprites/${tr.foam}?v=${v}`).catch(() => undefined);
        if (tr.shore) shore = await loadImage(`${this.base}sprites/${tr.shore}?v=${v}`).catch(() => undefined);
        trans = {
          img, lip, foam, shore, size: tr.size || 64, rows: tr.variations || 1, lipFor: tr.lipFor ?? [],
          foamFor: tr.foamFor ?? ['shallow_water', 'deep_water'],
        };
      } catch {
        trans = undefined;
      }
    }
    if (sig !== this.terrainSig || tiles.size === 0) return;
    this.terrain = { block, tiles, trans, version: (this.terrain?.version ?? 0) + 1 };
    this.version++;
    for (const fn of this.listeners) fn(['_terrain']);
    if (this.area !== undefined) void this.loadRegion(this.area);
  }

  /** A loaded real sprite, or undefined (a lazy sheet starts loading on its first call). */
  get(id: string): Sprite | undefined {
    const sp = this.loaded.get(id) ?? this.derived.get(id);
    if (!sp && this.lazy.size > 0) this.wake(id);
    return sp;
  }

  /** sprites made at runtime from loaded ones (render/looks.ts: a suit in a paint, the Lodestar in a livery) */
  private derived = new Map<string, Sprite>();

  /**
   * Adds (or replaces) a sprite made at runtime from loaded sheets, under an id no sprites.json entry uses: get(id)
   * answers it like a loaded sheet. Listeners are not told (nothing drawn from sprites.json changed).
   */
  derive(id: string, sp: Sprite): void {
    this.derived.set(id, sp);
  }

  has(id: string): boolean {
    return this.get(id) !== undefined;
  }

  /** Starts loading a lazy sheet (no-op when it is not lazy, loading or failed). */
  private wake(id: string): void {
    const sig = this.lazy.get(id);
    if (sig === undefined || this.pending.has(id) || this.failed.has(id)) return;
    const e = this.entries[id];
    this.lazy.delete(id);
    if (e) void this.load(id, e, sig);
  }

  /** Asks for several lazy sheets at once (a scene about to show them). */
  prefetch(ids: Iterable<string>): void {
    for (const id of ids) if (!this.loaded.has(id)) this.wake(id);
  }

  // ------------------------------------------------------------------------------------------------ extra images
  private extra = new Map<string, HTMLImageElement | 'pending' | null>();

  /**
   * An extra image named by an entry (cloud_sea `wisps`, platform_edge `deep` ...), path relative to sprites/: loads on
   * the first call, undefined until it has (then the store's listeners hear `img:<path>`); null after a failure.
   */
  image(rel: string | undefined): HTMLImageElement | undefined {
    if (!rel) return undefined;
    const hit = this.extra.get(rel);
    if (hit instanceof HTMLImageElement) return hit;
    if (hit !== undefined) return undefined;
    this.extra.set(rel, 'pending');
    loadImage(`${this.base}sprites/${rel}?v=${hashSig(this.lastText.length + rel)}`).then((img) => {
      this.extra.set(rel, img);
      this.version++;
      for (const fn of this.listeners) fn([`img:${rel}`]);
    }, () => this.extra.set(rel, null));
    return undefined;
  }

  // ------------------------------------------------------------------------------------------------ area materials
  /** the area whose `_terrain.regions` set is loaded (SpriteStore.useArea) */
  private area: string | undefined;
  private regionImgs = new Map<string, HTMLImageElement>();
  private regionPending = new Set<string>();
  private regionFailed = new Set<string>();

  /**
   * The area on screen: loads its `_terrain.regions[area]` materials (regionTiles, ~0.7 MB each) in the background;
   * once they are in, `terrain.version` bumps and the listeners hear `_terrain` (renderers re-apply the materials).
   */
  useArea(area: string | undefined): void {
    if (this.area === area) return;
    this.area = area;
    if (area !== undefined) void this.loadRegion(area);
  }

  /** The materials of an area's set that have loaded: terrain layer name -> image, and the set's regionTiles entries. */
  regionOf(area: string | undefined): { names: Record<string, string>; tiles: Map<string, HTMLImageElement>; entries: Record<string, TerrainTile> } | undefined {
    const block = this.terrain?.block;
    const names = area !== undefined ? block?.regions?.[area] : undefined;
    if (!names || !block?.regionTiles) return undefined;
    const tiles = new Map<string, HTMLImageElement>();
    for (const [layer, name] of Object.entries(names)) {
      const img = this.regionImgs.get(name);
      if (img) tiles.set(layer, img);
    }
    return { names, tiles, entries: block.regionTiles };
  }

  private async loadRegion(area: string): Promise<void> {
    const block = this.terrain?.block;
    const names = block?.regions?.[area];
    const rt = block?.regionTiles;
    if (!names || !rt) return;
    const want = [...new Set(Object.values(names))].filter((n) => rt[n]?.file && !this.regionImgs.has(n) && !this.regionPending.has(n)
      && !this.regionFailed.has(n));
    if (want.length === 0) return;
    for (const n of want) this.regionPending.add(n);
    const v = hashSig(this.terrainSig);
    await Promise.all(want.map(async (n) => {
      try {
        this.regionImgs.set(n, await loadImage(`${this.base}sprites/${rt[n]!.file}?v=${v}`));
      } catch {
        this.regionFailed.add(n);
      } finally {
        this.regionPending.delete(n);
      }
    }));
    if (!this.terrain || this.area !== area) return;
    this.terrain = { ...this.terrain, version: this.terrain.version + 1 };
    this.version++;
    for (const fn of this.listeners) fn(['_terrain']);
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

  /** Loaded item icon sheet (public/sprites/items/<id>.png, loaded by itself) if sprites.json lists it. */
  itemIcon(item: string): Sprite | undefined {
    const hit = this.itemIconEntry(item);
    return hit ? this.loaded.get(hit.id) : undefined;
  }

  /** The item atlas (sprites.json `_itemAtlas`) once its image has loaded. */
  private atlas: { a: ItemAtlas; img: HTMLImageElement } | undefined;
  private atlasSig = '';
  private atlasFailed = false;

  private async loadItemAtlas(a: ItemAtlas): Promise<void> {
    const sig = JSON.stringify(a);
    if (sig === this.atlasSig) return;
    this.atlasSig = sig;
    try {
      const img = await loadImage(`${this.base}sprites/${a.file}?v=${sig.length.toString(36)}-${hashSig(sig)}`);
      if (sig !== this.atlasSig) return;
      this.atlas = { a, img };
    } catch {
      // without the atlas every icon loads from its own file
      this.atlasFailed = true;
      this.atlasSig = '';
      this.lastText = '';
      void this.refresh();
      return;
    }
    for (const fn of this.listeners) fn(['_itemAtlas']);
  }

  /**
   * The pixels of an item's 64 px icon: a cell of the item atlas, or the icon's own sheet; undefined until loaded
   * (or when the item has no pre-rendered icon).
   */
  itemIconImage(item: string): { img: CanvasImageSource; x: number; y: number; w: number; h: number } | undefined {
    const at = this.atlas;
    if (at) {
      const i = at.a.index[item];
      if (i !== undefined) {
        const sz = at.a.size;
        return { img: at.img, x: (i % at.a.cols) * sz, y: Math.floor(i / at.a.cols) * sz, w: sz, h: sz };
      }
    }
    const own = this.itemIcon(item);
    if (own) return { img: own.sheet.src, x: 0, y: 0, w: own.e.frameW, h: own.e.frameH };
    return undefined;
  }

  private mipImgs = new Map<string, HTMLImageElement | 'pending' | null>();
  private mipWait = new Map<string, (() => void)[]>();

  /**
   * An item's hand-tuned small icon (sprites.json `mips`: "32", "16") if loaded. Otherwise starts loading it (once)
   * and calls `done` when it arrives; undefined meanwhile, and for items without that mip.
   */
  itemMip(item: string, size: number, done?: () => void): HTMLImageElement | undefined {
    const key = `${item}|${size}`;
    const hit = this.mipImgs.get(key);
    if (hit === null) return undefined;
    if (hit !== undefined && hit !== 'pending') return hit;
    if (done) {
      const list = this.mipWait.get(key) ?? [];
      list.push(done);
      this.mipWait.set(key, list);
    }
    if (hit === 'pending') return undefined;
    const e = this.itemIconEntry(item)?.e;
    const file = e?.mips?.[String(size)];
    if (!file) {
      this.mipImgs.set(key, null);
      this.mipWait.delete(key);
      return undefined;
    }
    this.mipImgs.set(key, 'pending');
    const sig = JSON.stringify(e);
    loadImage(`${this.base}sprites/${file}?v=${sig.length.toString(36)}-${hashSig(sig)}`).then((img) => {
      this.mipImgs.set(key, img);
      const list = this.mipWait.get(key) ?? [];
      this.mipWait.delete(key);
      for (const fn of list) fn();
    }, () => {
      this.mipImgs.set(key, null);
      this.mipWait.delete(key);
    });
    return undefined;
  }

  stats(): { listed: number; loaded: number; pending: number; failed: number; procedural: number; lazy: number } {
    return {
      listed: Object.keys(this.entries).length, loaded: this.loaded.size, pending: this.pending.size,
      failed: this.failed.size, procedural: this.proc.size, lazy: this.lazy.size,
    };
  }
}

function hashSig(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}
