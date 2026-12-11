// Looks in the world (art/REQUESTS.md section 18): the store's cosmetics drawn on the player, the Lodestar and the
// kingdom, after the Roblox edition's Shared/Cosmetics, SuitLooks and ShipLooks. Every look is a runtime recolour of
// the shipped sheets, made once per (sheet, look) in the background and then drawn like any sheet, so a frame with a
// look costs what it costs without one. Until a copy is ready the plain sheet is drawn.
//
//   paint   the Starward Suit (every tier) and the EVA suit: shell / trim / dark / glow, read from the material-ID mask
//           the art pipeline renders with each sheet (sprites.json `_looks.masks`, art/pipeline/looks_pack.py). The
//           visor, tools and modules keep their colours. In a Versus raid trim and glow take the team colour, so no
//           paint works as camouflage (Cosmetics.suitPaint).
//   livery  the Lodestar the same way: hull, trim, deck, sail, accent, brass, iron (ShipLooks LIVERY roles seen from
//           above; the lifeboat, rigging and spars keep their look).
//   theme   the kingdom's buildings: each pixel's material class (wood, stone, metal, fabric, other) is read from its
//           colour and moved toward the theme's tint by its amount (Cosmetics.themePart: c:Lerp(tint, amount)). Glow
//           pixels and the belts, splitters and undergrounds keep their look (Cosmetics.themeable, THEME_SKIP).
//   trail   a ribbon behind the moving player (Cosmetics trail: c0 -> c1 newest to oldest, transparency 0.3 -> 1,
//           width 1 -> 0.2, `life` seconds, `light` of it added like Trail.LightEmission), facing the camera.
//   title   a small Dawnhold plate over the player, the text between guillemets in the title's colour.
// The pure parts (part tables, the recolour and theme maths, the trail ribbon, the plate layout) are tested in
// tests/looks.test.ts; the Looks class schedules the copies and registers them in the sprite store.
import { AMBER, FONT, hexRgb, SLATE } from '../ui/tokens';
import { P } from './projection';
import { makeCanvas, type Sheet, type Sprite, type SpriteStore } from './sprites';

// ------------------------------------------------------------------------------------------------ data shapes
/** A suit paint (data/cosmetics.json `paint`), colours "rrggbb". */
export interface PaintLook {
  shell?: string;
  trim?: string;
  dark?: string;
  glow?: string;
}

/** A trail (data/cosmetics.json c0, c1, width, life, light). */
export interface TrailLook {
  c0: string;
  c1?: string;
  width?: number;
  life?: number;
  light?: number;
}

/** A title (data/cosmetics.json text, color). */
export interface TitleLook {
  text: string;
  color: string;
}

/** A building theme (data/cosmetics.json `theme`): material class -> tint and amount. */
export type ThemeRules = Record<string, { tint: string; amount?: number }>;

/** The looks the player wears this frame (FrameState.player.looks; the paint is in the sprite id, see paintChain). */
export interface PlayerLooks {
  trail?: TrailLook;
  title?: TitleLook;
}

/** The kingdom's theme this frame (FrameState.theme). */
export interface ThemeDraw {
  id: string;
  rules: ThemeRules;
}

/** sprites.json `_looks.masks[src]` (art/pipeline/looks_pack.py). */
export interface MaskInfo {
  file: string;
  frameW: number;
  frameH: number;
  lo?: string;
  loW?: number;
  loH?: number;
  /** mask value i (1-based) = parts[i - 1], e.g. "shell:cloth", "keep:visor" */
  parts: string[];
  /** reference luminance (0-1) of each part in the shipped sheet: that luminance maps to the look's colour */
  refs: number[];
  /** the sheet entry the mask was cut for; a re-packed sheet makes the mask stale (it is then ignored) */
  of: { file: string; frameW: number; frameH: number; frames: number; anchorX: number; anchorY: number };
}

/** Raid team colours (the source's BrickColor "Bright red" / "Bright blue"). */
export const TEAM_COLOR: Record<'raid' | 'def', string> = { raid: 'c4281c', def: '0d69ac' };

/** Building kinds a theme never touches (Cosmetics THEME_SKIP: belts and their kin keep the tier colours). */
export const THEME_SKIP = new Set(['belt', 'splitter', 'underground']);

// ------------------------------------------------------------------------------------------------ paint and livery
/**
 * Livery role of each Lodestar mask part (ShipLooks LIVERY roles as they read from above: the hull's sides hardly show
 * from the top, so the cap rail that outlines the hull takes the hull colour; the quarterdeck and forecastle rails and
 * the hatch coamings take the trim).
 */
export const SHIP_ROLE: Record<string, string> = {
  'hull:side': 'hull', 'trim:inner': 'hull', 'hull:rail': 'hull', 'trim:rail': 'trim', 'trim:coaming': 'trim',
  'deck:plank': 'deck', 'deck:raised': 'deck', 'sail:canvas': 'sail', 'accent:ensign': 'accent',
  'brass:fitting': 'brass', 'iron:fitting': 'iron',
};
const SUIT_ROLES = new Set(['shell', 'trim', 'dark', 'glow']);

/** The look colour key a mask part takes (undefined = the part keeps its colours). */
export function roleOf(part: string): string | undefined {
  const ship = SHIP_ROLE[part];
  if (ship) return ship;
  const r = part.split(':')[0]!;
  return SUIT_ROLES.has(r) ? r : undefined;
}

/** Per mask value 0..31: r, g, b (0-255) and the part's reference luminance; r < 0 = the part keeps its colours. */
export function partTable(parts: readonly string[], refs: readonly number[], colours: Readonly<Record<string, string | undefined>>): Float32Array {
  const t = new Float32Array(32 * 4).fill(-1);
  parts.forEach((p, i) => {
    const role = roleOf(p);
    const c = role ? colours[role] : undefined;
    if (!c || i + 1 > 31) return;
    const [r, g, b] = hexRgb(c);
    t.set([r, g, b, Math.max(0.05, refs[i] ?? 1)], (i + 1) * 4);
  });
  return t;
}

/** Luminance 0-1 of an sRGB colour (0-255 channels). */
export function lum(r: number, g: number, b: number): number {
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

/**
 * One channel of a look colour at shading ratio s (the pixel's luminance over its part's reference): s = 1 gives the
 * colour, below it darkens in proportion, above it lifts toward white (the highlights stay highlights).
 */
export function shadeTo(c: number, s: number): number {
  const k = Math.min(Math.max(s, 0), 1.6);
  const base = c * Math.min(k, 1);
  const hl = Math.min(1, Math.max(0, (k - 1) / 0.6));
  return base + (255 - base) * hl * 0.45;
}

/**
 * Repaints RGBA pixels by their mask values (`mask[at + i]` for pixel i) with a part table: the shading of each pixel
 * is kept, its colour becomes its part's. Pixels of parts without a colour, and transparent ones, are left alone.
 */
export function recolour(px: Uint8ClampedArray, mask: Uint8Array, at: number, table: Float32Array): void {
  for (let i = 0, j = at; i < px.length; i += 4, j++) {
    if (px[i + 3] === 0) continue;
    const m = mask[j] ?? 0;
    if (m === 0 || m > 31) continue;
    const o = m * 4;
    const r = table[o]!;
    if (r < 0) continue;
    const s = lum(px[i]!, px[i + 1]!, px[i + 2]!) / table[o + 3]!;
    px[i] = shadeTo(r, s);
    px[i + 1] = shadeTo(table[o + 1]!, s);
    px[i + 2] = shadeTo(table[o + 2]!, s);
  }
}

/** The mask still fits the sheet entry it was cut for. */
export function maskFits(info: MaskInfo | undefined, e: { file: string; frameW: number; frameH: number; frames: number; anchorX: number; anchorY: number }): boolean {
  const o = info?.of;
  return !!o && o.file === e.file && o.frameW === e.frameW && o.frameH === e.frameH && o.frames === e.frames
    && Math.abs(o.anchorX - e.anchorX) < 1e-6 && Math.abs(o.anchorY - e.anchorY) < 1e-6;
}

/** Colours a suit paint gives, with the raid team's colour on trim and glow (no paint is camouflage). */
export function suitColours(paint: PaintLook | undefined, team?: string): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = { ...(paint ?? {}) };
  if (team) {
    out['trim'] = team;
    out['glow'] = team;
  }
  return out;
}

/** The derived sprite id of `src` in a look (`key` = the look id, plus "#team" in a raid). */
export function lookId(src: string, key: string): string {
  return `${src}~${key}`;
}

// ------------------------------------------------------------------------------------------------ themes
export type MatClass = 'wood' | 'stone' | 'metal' | 'fabric' | 'other';
export const MAT_CLASSES: readonly MatClass[] = ['wood', 'stone', 'metal', 'fabric', 'other'];
/** the luminance a class's tint stands for (darker pixels of the class get a darker tint, lighter ones lighter) */
const LBASE: Record<MatClass, number> = { wood: 0.42, stone: 0.55, metal: 0.55, fabric: 0.55, other: 0.5 };

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
function smooth(x: number, a: number, b: number): number {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}

/**
 * Soft material-class weights of a colour (0-255 channels), standing in for the Roblox part's Material (MATCLASS):
 * orange-brown hues read as wood, other saturated colours as fabric (paint, cloth, tiles), cool greys as metal, warm
 * greys as stone; the rest is `other`. Bright saturated pixels (fire, lamps, screens) weigh nothing: they keep their
 * look, as Neon and glass parts do.
 */
export function classWeights(R: number, G: number, B: number): Record<MatClass, number> {
  const r = R / 255;
  const g = G / 255;
  const b = B / 255;
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const d = mx - mn;
  const sat = mx > 0 ? d / mx : 0;
  let h = 0;
  if (d > 1e-6) {
    if (mx === r) h = ((((g - b) / d) % 6) + 6) % 6;
    else if (mx === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
  }
  const hd = Math.abs(((((h - 30 + 180) % 360) + 360) % 360) - 180);
  const woodHue = 1 - smooth(hd, 14, 26);
  const chroma = smooth(sat, 0.16, 0.3);
  const keep = 1 - smooth(mx, 0.9, 0.98) * smooth(sat, 0.4, 0.6);
  const wood = woodHue * chroma * (1 - smooth(mx, 0.86, 0.96)) * keep;
  const fabric = chroma * (1 - woodHue) * smooth(mx, 0.2, 0.35) * keep;
  const grey = 1 - chroma;
  const cool = clamp01((B - R) / 14 + 0.5);
  const metal = grey * cool * keep;
  const stone = grey * (1 - cool) * keep;
  const other = clamp01(1 - (wood + stone + metal + fabric)) * keep;
  return { wood, stone, metal, fabric, other };
}

/** How far a colour moves under a theme: sum over classes of weight x amount x (tint at the pixel's shade - colour). */
export function themeDelta(r: number, g: number, b: number, rules: ThemeRules): [number, number, number] {
  const w = classWeights(r, g, b);
  const L = lum(r, g, b);
  let dr = 0;
  let dg = 0;
  let db = 0;
  for (const k of MAT_CLASSES) {
    const wk = w[k];
    const rule = rules[k] ?? rules['other'];
    if (wk <= 0 || !rule) continue;
    const a = (rule.amount ?? 0.3) * wk;
    const sh = Math.min(1.35, L / LBASE[k]);
    const [tr, tg, tb] = hexRgb(rule.tint);
    dr += a * (tr * sh - r);
    dg += a * (tg * sh - g);
    db += a * (tb * sh - b);
  }
  return [dr, dg, db];
}

/** themeDelta for every 5-bit colour (32 x 32 x 32 x rgb), so a sheet is themed with one lookup per pixel. */
export function themeLut(rules: ThemeRules): Int16Array {
  const lut = new Int16Array(32768 * 3);
  for (let q = 0; q < 32768; q++) {
    const d = themeDelta(((q >> 10) & 31) * 8 + 4, ((q >> 5) & 31) * 8 + 4, (q & 31) * 8 + 4, rules);
    lut[q * 3] = Math.round(d[0]);
    lut[q * 3 + 1] = Math.round(d[1]);
    lut[q * 3 + 2] = Math.round(d[2]);
  }
  return lut;
}

/** weight of a pixel's alpha: the faded skirt and soft edges of a sheet are themed less than its solid body */
const ALPHA_W = (() => {
  const t = new Float32Array(256);
  for (let a = 0; a < 256; a++) t[a] = smooth(a / 255, 0.35, 0.8);
  return t;
})();

/** Themes RGBA pixels in place with a themeLut. */
export function themePixels(px: Uint8ClampedArray, lut: Int16Array): void {
  for (let i = 0; i < px.length; i += 4) {
    const a = px[i + 3]!;
    if (a === 0) continue;
    const r = px[i]!;
    const g = px[i + 1]!;
    const b = px[i + 2]!;
    const q = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    const k = ALPHA_W[a]!;
    px[i] = r + lut[q * 3]! * k;
    px[i + 1] = g + lut[q * 3 + 1]! * k;
    px[i + 2] = b + lut[q * 3 + 2]! * k;
  }
}

// ------------------------------------------------------------------------------------------------ trails
/**
 * Studs -> cells for the trail, measured on the figure: a 5-stud avatar stands about 0.8 cells tall here, so the
 * ribbon keeps its size against the body (the world's 4 studs per cell would make it half as wide again).
 */
const TRAIL_STUD = 0.8 / 5;
/** Trail sample points closer than this (cells) are not added (Trail.MinLength 0.15 studs). */
export const TRAIL_MIN_LEN = 0.15 * TRAIL_STUD;
/** half the ribbon's width in cells for width 1 (attachments at +-0.8 studs) */
export const TRAIL_HALF = 0.8 * TRAIL_STUD;
/** the ribbon's height above the feet in screen cells (the HumanoidRootPart, a little over half the figure's height) */
export const TRAIL_LIFT = 0.42;

export interface TrailPoint {
  x: number;
  z: number;
  t: number;
}

/** The player's recent positions (cells) for the trail. */
export class TrailTracker {
  pts: TrailPoint[] = [];

  /** Adds the position at time t (seconds) when it moved at least TRAIL_MIN_LEN; drops points older than `life`. */
  push(x: number, z: number, t: number, life: number): void {
    const prev = this.pts[this.pts.length - 1];
    // the clock went back (a new world) or the player jumped (travel, respawn): start over
    if (prev && (t < prev.t || Math.hypot(x - prev.x, z - prev.z) > 2)) this.pts.length = 0;
    const last = this.pts[this.pts.length - 1];
    if (!last || Math.hypot(x - last.x, z - last.z) >= TRAIL_MIN_LEN) this.pts.push({ x, z, t });
    let n = 0;
    while (n < this.pts.length && t - this.pts[n]!.t > life) n++;
    if (n > 0) this.pts.splice(0, n);
  }

  clear(): void {
    this.pts.length = 0;
  }
}

/** One ribbon vertex: position (cells), age 0 (head) .. 1 (tail) and half width (cells). */
export interface RibbonPoint {
  x: number;
  z: number;
  u: number;
  w: number;
}

/**
 * The ribbon from the oldest live point to the player's position now: age u = (now - t) / life, half width
 * TRAIL_HALF x width x (1 - 0.8 u) (WidthScale 1 -> 0.2). Empty when there is nothing to draw. A jump of more than
 * two cells between points (a teleport) cuts the ribbon there.
 */
export function trailRibbon(pts: readonly TrailPoint[], x: number, z: number, now: number, look: TrailLook): RibbonPoint[] {
  const life = look.life ?? 0.35;
  const w0 = TRAIL_HALF * (look.width ?? 1);
  const out: RibbonPoint[] = [];
  for (const p of pts) {
    const u = (now - p.t) / life;
    if (u >= 1 || u < 0) continue;
    const prev = out[out.length - 1];
    if (prev && Math.hypot(p.x - prev.x, p.z - prev.z) > 2) out.length = 0;
    out.push({ x: p.x, z: p.z, u, w: w0 * (1 - 0.8 * u) });
  }
  const prev = out[out.length - 1];
  if (prev && Math.hypot(x - prev.x, z - prev.z) > 2) out.length = 0;
  if (out.length === 0) return out;
  if (Math.hypot(x - prev!.x, z - prev!.z) > 1e-4) out.push({ x, z, u: 0, w: w0 });
  return out.length >= 2 ? out : [];
}

/** Colour of the ribbon at age u (c0 at the head to c1 at the tail) and its opacity (Transparency 0.3 -> 1). */
export function trailColour(look: TrailLook, u: number): { r: number; g: number; b: number; a: number } {
  const a = hexRgb(look.c0);
  const b = hexRgb(look.c1 ?? look.c0);
  const t = clamp01(u);
  return { r: Math.round(a[0] + (b[0] - a[0]) * t), g: Math.round(a[1] + (b[1] - a[1]) * t), b: Math.round(a[2] + (b[2] - a[2]) * t), a: 0.7 * (1 - t) };
}

/**
 * Draws the ribbon (cells -> screen: ox + x s, oy + z s, lifted TRAIL_LIFT cells): quads between the points, each in
 * its segment's colour, `light` of it added ('lighter') and the rest laid over.
 */
export function drawTrail(g: CanvasRenderingContext2D, rib: readonly RibbonPoint[], look: TrailLook, ox: number, oy: number, s: number): void {
  if (rib.length < 2) return;
  const light = clamp01(look.light ?? 0.4);
  const n = rib.length;
  const sx = rib.map((p) => ox + p.x * s);
  const sy = rib.map((p) => oy + (p.z - TRAIL_LIFT) * s);
  // per-point normals from the neighbours (screen space, so the ribbon faces the camera)
  const nx: number[] = [];
  const ny: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1);
    const b = Math.min(n - 1, i + 1);
    let dx = sx[b]! - sx[a]!;
    let dy = sy[b]! - sy[a]!;
    const l = Math.hypot(dx, dy) || 1;
    dx /= l;
    dy /= l;
    nx.push(-dy);
    ny.push(dx);
  }
  g.save();
  for (const pass of [0, 1] as const) {
    const k = pass === 0 ? 1 - light : light;
    if (k <= 0.001) continue;
    g.globalCompositeOperation = pass === 0 ? 'source-over' : 'lighter';
    for (let i = 0; i + 1 < n; i++) {
      const c = trailColour(look, (rib[i]!.u + rib[i + 1]!.u) / 2);
      if (c.a * k <= 0.003) continue;
      const wa = rib[i]!.w * s;
      const wb = rib[i + 1]!.w * s;
      g.fillStyle = `rgba(${c.r},${c.g},${c.b},${(c.a * k).toFixed(3)})`;
      g.beginPath();
      g.moveTo(sx[i]! + nx[i]! * wa, sy[i]! + ny[i]! * wa);
      g.lineTo(sx[i + 1]! + nx[i + 1]! * wb, sy[i + 1]! + ny[i + 1]! * wb);
      g.lineTo(sx[i + 1]! - nx[i + 1]! * wb, sy[i + 1]! - ny[i + 1]! * wb);
      g.lineTo(sx[i]! - nx[i]! * wa, sy[i]! - ny[i]! * wa);
      g.closePath();
      g.fill();
    }
  }
  g.restore();
}

// ------------------------------------------------------------------------------------------------ titles
/** The plate's text: the title between guillemets, as the Roblox edition's billboard shows it. */
export function titleText(t: TitleLook): string {
  return `« ${t.text} »`;
}

/** Plate geometry (device px) for a text `tw` px wide at UI scale `ui`: size, padding and the corner cut. */
export function plateLayout(tw: number, ui: number): { w: number; h: number; pad: number; cut: number; font: number } {
  const font = Math.round(12 * ui);
  const pad = Math.round(7 * ui);
  const h = Math.round(18 * ui);
  return { w: Math.ceil(tw) + pad * 2, h, pad, cut: Math.max(2, Math.round(4 * ui)), font };
}

/** px of a standing suit above its feet at 64 px per cell (the helmet crest), where the plate sits */
const HEAD_PX = 60;
/** the plate hides below this zoom (the billboard's MaxDistance) */
export const TITLE_MIN_ZOOM = 20;

/**
 * The title plate over a figure whose feet are at (x, y) on screen, zoom s px per cell: a slate plate with the
 * Dawnhold corner cuts (top-left and bottom-right) and an amber lip, the text in the title's colour.
 */
export function drawTitlePlate(g: CanvasRenderingContext2D, t: TitleLook, x: number, y: number, s: number, ui: number): void {
  if (s < TITLE_MIN_ZOOM) return;
  drawPlateAt(g, t, x, y - (HEAD_PX * s) / P - 4 * ui, ui);
}

/** A title plate centred on x with its bottom edge at y (device px); returns its width. */
export function drawPlateAt(g: CanvasRenderingContext2D, t: TitleLook, x: number, y: number, ui: number): number {
  const text = titleText(t);
  g.save();
  g.font = `600 ${Math.round(12 * ui)}px ${FONT.head}`;
  const L = plateLayout(g.measureText(text).width, ui);
  const x0 = Math.round(x - L.w / 2);
  const y0 = Math.round(y) - L.h;
  platePath(g, x0, y0, L.w, L.h, L.cut);
  g.fillStyle = 'rgba(20,23,28,0.9)';
  g.fill();
  g.lineWidth = Math.max(1, ui);
  g.strokeStyle = SLATE[600];
  g.stroke();
  g.fillStyle = AMBER[500];
  g.fillRect(x0 + L.cut, y0, L.w - L.cut, Math.max(1, Math.round(ui)));
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = t.color.startsWith('#') ? t.color : `#${t.color}`;
  g.fillText(text, x0 + L.w / 2, y0 + L.h / 2 + 0.5 * ui);
  g.restore();
  return L.w;
}

/** A plate outline with the top-left and bottom-right corners cut by `c`. */
export function platePath(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, c: number): void {
  g.beginPath();
  g.moveTo(x + c, y);
  g.lineTo(x + w, y);
  g.lineTo(x + w, y + h - c);
  g.lineTo(x + w - c, y + h);
  g.lineTo(x, y + h);
  g.lineTo(x, y + c);
  g.closePath();
}

// ------------------------------------------------------------------------------------------------ the copies
/** a pixel pass stops for the frame when it yields this */
const WAIT = 'wait';
type Step = typeof WAIT | undefined;
interface Job {
  key: string;
  it: Generator<Step, unknown, void>;
  done: (v: unknown) => void;
  /** player-visible: runs before the themes */
  urgent: boolean;
}

/** ms of main-thread time the copies may take per frame */
const BUDGET_MS = 4;
/** pixels per strip (getImageData / putImageData in strips so a large sheet spreads over several frames) */
const STRIP_PX = 1 << 16;
/** frames a pass waits for a mask image before giving up */
const MASK_WAIT = 900;

function readCanvas(w: number, h: number): CanvasRenderingContext2D {
  const c = makeCanvas(w, h);
  const g = c.getContext('2d', { willReadFrequently: true });
  if (!g) throw new Error('2d context unavailable');
  return g;
}

function sizeOf(img: CanvasImageSource): [number, number] {
  const i = img as HTMLImageElement & HTMLCanvasElement;
  return [i.naturalWidth || i.width, i.naturalHeight || i.height];
}

/** Runs `fn` over an image's pixels in strips (yields between strips); returns the result as a drawable canvas. */
function* pixelPass(img: CanvasImageSource, fn: (px: Uint8ClampedArray, at: number) => void): Generator<Step, HTMLCanvasElement, void> {
  const [w, h] = sizeOf(img);
  const g = readCanvas(w, h);
  g.drawImage(img, 0, 0);
  const rows = Math.max(1, Math.floor(STRIP_PX / Math.max(1, w)));
  for (let y = 0; y < h; y += rows) {
    const n = Math.min(rows, h - y);
    const im = g.getImageData(0, y, w, n);
    fn(im.data, y * w);
    g.putImageData(im, 0, y);
    yield undefined;
  }
  // a plain (GPU-friendly) canvas to draw from
  const out = makeCanvas(w, h);
  const o = out.getContext('2d')!;
  o.drawImage(g.canvas, 0, 0);
  return out;
}

/**
 * The looks' copies of the shipped sheets, one set per sprite store (looksFor): baked in the background within a few
 * ms per frame, painted suits and liveries registered in the store under lookId(src, key), themed buildings kept here.
 */
export class Looks {
  /** the player's trail points (kept across renderers: the renderer is re-made on every area change) */
  readonly trail = new TrailTracker();
  private jobs: Job[] = [];
  private running = false;
  private listeners = new Set<() => void>();
  /** mask file -> pixel values, 'pending' while loading, null after a failure */
  private maskPx = new Map<string, Uint8Array | 'pending' | null>();
  /** derived id -> the base image it was baked from (re-baked when the sheet reloads) */
  private baked = new Map<string, CanvasImageSource>();
  private queued = new Set<string>();
  private failed = new Set<string>();
  /** the world's theme: its building copies are kept, a theme the world no longer wears is dropped */
  private themeId = '';
  private themeLuts = new Map<string, Int16Array>();
  /** `world` or `card:<theme id>` -> sprite -> its themed copy ('pending' while made, null after a failure) */
  private themed = new Map<string, WeakMap<Sprite, Sprite | 'pending' | null>>();

  constructor(readonly store: SpriteStore) {}

  /** Called after any copy is ready (store cards redraw). */
  onReady(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** sprites.json `_looks.masks[src]` when it still fits the loaded entry. */
  mask(src: string): MaskInfo | undefined {
    const blk = this.store.entries['_looks'] as unknown as { masks?: Record<string, MaskInfo> } | undefined;
    const info = blk?.masks?.[src];
    const e = this.store.entries[src];
    return info && e && maskFits(info, e) ? info : undefined;
  }

  /**
   * The id of `src` repainted with `colours` (look `key`), baking it if needed; undefined when `src` has no mask (a
   * villager, a sheet re-packed since its mask). Until the copy is ready the id answers nothing in the store, so a
   * sheet chain falls through to the plain sheet.
   */
  paint(src: string, key: string, colours: Record<string, string | undefined>): string | undefined {
    const info = this.mask(src);
    if (!info) return undefined;
    const id = lookId(src, key);
    if (this.failed.has(id)) return undefined;
    const base = this.store.get(src);
    if (!base || base.procedural) return id;
    if (this.baked.get(id) === base.sheet.src || this.queued.has(id)) return id;
    this.queued.add(id);
    const table = partTable(info.parts, info.refs, colours);
    this.add({
      key: id, urgent: true, it: this.bakeMasked(base, info, table),
      done: (sheet) => {
        this.queued.delete(id);
        if (!sheet) {
          this.failed.add(id);
          return;
        }
        this.store.derive(id, { ...base, id, sheet: sheet as Sheet });
        this.baked.set(id, base.sheet.src);
        this.ready();
      },
    });
    return id;
  }

  /**
   * A sheet chain (sprite, then its fallbacks) with the first loaded sheet that has a mask preceded by its painted
   * copy. Without colours the chain is returned as it is.
   */
  paintChain(chain: readonly string[], key: string | undefined, colours: Record<string, string | undefined> | undefined): string[] {
    if (!key || !colours || !Object.values(colours).some(Boolean)) return [...chain];
    for (let i = 0; i < chain.length; i++) {
      const src = chain[i]!;
      const sp = this.store.get(src);
      if (!sp || sp.procedural) continue;
      const id = this.paint(src, key, colours);
      if (!id) return [...chain];
      return [...chain.slice(0, i), id, ...chain.slice(i)];
    }
    return [...chain];
  }

  /**
   * The themed copy of a building sprite, or undefined while it is made (draw the plain one meanwhile). The world keeps
   * one theme's copies (they are as large as the sheets); `card` copies (store cards, one small sheet each) are kept
   * per theme.
   */
  themedSprite(sp: Sprite, theme: ThemeDraw, card = false): Sprite | undefined {
    if (sp.procedural) return undefined;
    if (!card) this.useTheme(theme.id);
    const set = card ? `card:${theme.id}` : 'world';
    let copies = this.themed.get(set);
    if (!copies) {
      copies = new WeakMap();
      this.themed.set(set, copies);
    }
    const hit = copies.get(sp);
    if (hit !== undefined) return hit === 'pending' || hit === null ? undefined : hit;
    copies.set(sp, 'pending');
    let lut = this.themeLuts.get(theme.id);
    if (!lut) {
      lut = themeLut(theme.rules);
      this.themeLuts.set(theme.id, lut);
    }
    const into = copies;
    this.add({
      key: `theme:${set}:${sp.id}`, urgent: card, it: this.bakeTheme(sp, lut),
      done: (out) => {
        into.set(sp, (out as Sprite | null) ?? null);
        if (out) this.ready();
      },
    });
    return undefined;
  }

  /** The world's theme this frame (undefined = none): a theme the world stops wearing loses its copies. */
  useTheme(id: string | undefined): void {
    if ((id ?? '') === this.themeId) return;
    this.themeId = id ?? '';
    this.themed.delete('world');
    this.jobs = this.jobs.filter((j) => !j.key.startsWith('theme:world:'));
  }

  private ready(): void {
    for (const fn of this.listeners) fn();
  }

  private add(j: Job): void {
    if (j.urgent) {
      const i = this.jobs.findIndex((x) => !x.urgent);
      if (i < 0) this.jobs.push(j);
      else this.jobs.splice(i, 0, j);
    } else this.jobs.push(j);
    this.kick();
  }

  private kick(): void {
    if (this.running || typeof requestAnimationFrame !== 'function') return;
    this.running = true;
    requestAnimationFrame(() => this.run());
  }

  /** Runs the copies for up to BUDGET_MS, then again next frame while any are left. */
  private run(): void {
    const t0 = performance.now();
    let waits = 0;
    while (this.jobs.length > 0 && performance.now() - t0 < BUDGET_MS && waits < this.jobs.length) {
      const j = this.jobs[0]!;
      let r: IteratorResult<Step, unknown>;
      try {
        r = j.it.next();
      } catch {
        r = { done: true, value: null };
      }
      if (r.done) {
        this.jobs.shift();
        j.done(r.value);
        waits = 0;
        continue;
      }
      if (r.value === WAIT) {
        // waiting for an image: the others go first
        this.jobs.push(this.jobs.shift()!);
        waits++;
      }
    }
    this.running = false;
    if (this.jobs.length > 0) this.kick();
  }

  /** The pixel values of a mask image (its red channel); 'pending' while it loads. */
  private maskPixels(rel: string): Uint8Array | 'pending' | null {
    const hit = this.maskPx.get(rel);
    if (hit !== undefined && hit !== 'pending') return hit;
    const img = this.store.image(rel);
    if (!img) {
      this.maskPx.set(rel, 'pending');
      return 'pending';
    }
    const [w, h] = sizeOf(img);
    const g = readCanvas(w, h);
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, w, h).data;
    const out = new Uint8Array(w * h);
    for (let i = 0, j = 0; j < out.length; i += 4, j++) out[j] = d[i]!;
    this.maskPx.set(rel, out);
    return out;
  }

  private *bakeMasked(base: Sprite, info: MaskInfo, table: Float32Array): Generator<Step, Sheet | null, void> {
    const srcs = base.sheet.sources();
    const out: (CanvasImageSource | null)[] = [];
    for (const s of srcs) {
      const file = s.k === 1 ? info.file : Math.abs(s.k - 0.5) < 1e-6 ? info.lo : undefined;
      if (!file) {
        if (s.k === 1) return null;
        out.push(null);
        continue;
      }
      let mask = this.maskPixels(file);
      for (let n = 0; mask === 'pending'; n++) {
        if (n > MASK_WAIT) return null;
        yield WAIT;
        mask = this.maskPixels(file);
      }
      const [w, h] = sizeOf(s.img);
      if (!mask || mask.length !== w * h) {
        if (s.k === 1) return null;
        out.push(null);
        continue;
      }
      const m = mask;
      out.push(yield* pixelPass(s.img, (px, at) => recolour(px, m, at, table)));
    }
    return base.sheet.withSources(out);
  }

  private *bakeTheme(sp: Sprite, lut: Int16Array): Generator<Step, Sprite | null, void> {
    const pass = function* (sheet: Sheet): Generator<Step, Sheet, void> {
      const imgs: CanvasImageSource[] = [];
      for (const s of sheet.sources()) imgs.push(yield* pixelPass(s.img, (px) => themePixels(px, lut)));
      return sheet.withSources(imgs);
    };
    const sheet = yield* pass(sp.sheet);
    const out: Sprite = { ...sp, sheet };
    if (sp.overlay) out.overlay = yield* pass(sp.overlay);
    return out;
  }
}

const perStore = new WeakMap<SpriteStore, Looks>();

/** The Looks of a sprite store (one per store, shared by its renderers, the journey scenes and the store cards). */
export function looksFor(store: SpriteStore): Looks {
  let l = perStore.get(store);
  if (!l) {
    l = new Looks(store);
    perStore.set(store, l);
  }
  return l;
}
