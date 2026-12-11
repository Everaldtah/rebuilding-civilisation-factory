// Terrain: procedural tileable material textures per ground type, dual-grid (marching squares) transition masks with
// noisy soft edges, decoratives, all composed into chunk canvases per zoom level and cached (LRU by pixel area).
// Layer order follows ART_DIRECTION 7.4: water draws its shoreline on the water side (eroded mask + foam band; with
// the pipeline's `transitions.foam` the shore uses its masks and foam pieces), deep water sits two cells from land,
// deposits fade over about half a cell. Outside the map is open sea. Deposit sheens (the crude-oil shimmer) animate,
// so they are drawn over the cached chunks every frame (sheen.ts).
import type { MapState } from '../sim/index';
import { CHART, hexRgb, mix, shade, TERRAIN } from '../ui/tokens';
import { reduceMotion } from './motion';
import { fbm, hash3, rng, smoothstep, valueNoise } from './noise';
import { HEIGHT_PX, P } from './projection';
import { SheenLayer } from './sheen';
import type { SkyLook } from './sky';
import { ctx2d, makeCanvas, Sheet, type Sprite, type TerrainTile, type TransitionImages } from './sprites';

/** Decorative sheets (sprites.json `deco_*`) and where they grow: [id, ground, chance per cell]. Sparse on purpose:
 * the procedural decals carry the density, these are the accents. */
const DECO: [string, 'forest' | 'meadow' | 'brush' | 'beach', number][] = [
  ['deco_fern', 'forest', 0.075], ['deco_log', 'forest', 0.022], ['deco_boulder', 'forest', 0.008],
  ['deco_flowers', 'meadow', 0.03], ['deco_boulder', 'meadow', 0.007], ['deco_rubble', 'meadow', 0.005],
  ['deco_flowers', 'brush', 0.012], ['deco_boulder', 'brush', 0.012], ['deco_fern', 'brush', 0.01],
  ['deco_rubble', 'beach', 0.006],
  // the Moon's small craters (sheets marked `moon`: on the Moon only)
  ['deco_crater_small', 'meadow', 0.03], ['deco_crater', 'meadow', 0.008],
];
const DECO_IDS = [...new Set(DECO.map((d) => d[0]))];
/** decoratives a bare world shows (no grass, flowers or logs) */
const BARE_DECO = new Set(['deco_boulder', 'deco_crater', 'deco_crater_small']);
/**
 * Dual-grid overlays and tiles the chunks bake in when shipped (procedural otherwise): crater floors, deck and Colony
 * Platform plates and their edges.
 */
const TERRAIN_SHEETS = ['crater_rim', 'deck_plate', 'deck_edge', 'platform_plate', 'platform_edge'];

/**
 * Keys a deposit frame's ground pad out of RGBA pixels in place, frame by frame: the pad colour is the median of the
 * opaque ring just inside the pad's edge, its noise sets the tolerance, and a flood fill from the transparent outside
 * through pad-coloured pixels removes the pad; what the fill cannot reach (stones, crystals, tar) stays, minus specks.
 * The stones can then be drawn whole over the neighbouring cells' pads (see Terrain.build). Returns each frame's pad
 * colour (frames are numbered row-major), undefined where a frame has no pad.
 */
export function keyOutPad(px: Uint8ClampedArray, w: number, h: number, fw: number, fh: number): ([number, number, number] | undefined)[] {
  const pads: ([number, number, number] | undefined)[] = [];
  const cols = Math.max(1, Math.floor(w / fw));
  const rows = Math.max(1, Math.floor(h / fh));
  const n = fw * fh;
  const dist = new Int16Array(n);
  const pad = new Uint8Array(n);
  const queue = new Int32Array(n);
  const hist = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
  const RING = 6;
  for (let fr = 0; fr < rows; fr++) {
    for (let fc = 0; fc < cols; fc++) {
      const x0 = fc * fw;
      const y0 = fr * fh;
      const idx = (i: number) => ((y0 + Math.floor(i / fw)) * w + x0 + (i % fw)) * 4;
      // distance (4-neighbour steps, capped) from the transparent outside
      let qh = 0;
      let qt = 0;
      for (let i = 0; i < n; i++) {
        if (px[idx(i) + 3]! < 128) { dist[i] = 0; queue[qt++] = i; } else dist[i] = -1;
      }
      if (qt === 0 || qt === n) continue;
      while (qh < qt) {
        const i = queue[qh++]!;
        const d = dist[i]!;
        if (d >= RING) continue;
        const x = i % fw;
        const y = (i - x) / fw;
        for (const j of [x > 0 ? i - 1 : -1, x < fw - 1 ? i + 1 : -1, y > 0 ? i - fw : -1, y < fh - 1 ? i + fw : -1]) {
          if (j >= 0 && dist[j] === -1) { dist[j] = d + 1; queue[qt++] = j; }
        }
      }
      // the pad colour: per-channel median of the opaque ring
      for (const hh of hist) hh.fill(0);
      let cnt = 0;
      for (let i = 0; i < n; i++) {
        if (dist[i]! <= 0) continue;
        const o = idx(i);
        if (px[o + 3]! < 250) continue;
        hist[0]![px[o]!]!++;
        hist[1]![px[o + 1]!]!++;
        hist[2]![px[o + 2]!]!++;
        cnt++;
      }
      if (cnt < 16) continue;
      const med = hist.map((hh) => {
        let acc = 0;
        for (let v = 0; v < 256; v++) { acc += hh[v]!; if (acc * 2 >= cnt) return v; }
        return 255;
      });
      pads[fr * cols + fc] = [med[0]!, med[1]!, med[2]!];
      const diff = (o: number) => Math.max(Math.abs(px[o]! - med[0]!), Math.abs(px[o + 1]! - med[1]!), Math.abs(px[o + 2]! - med[2]!));
      let ss = 0;
      for (let i = 0; i < n; i++) {
        if (dist[i]! <= 0) continue;
        const o = idx(i);
        if (px[o + 3]! < 250) continue;
        const d = diff(o);
        ss += d * d;
      }
      const tol = Math.max(12, Math.min(44, 2.5 * Math.sqrt(ss / cnt) + 8));
      // flood the pad from the outside
      pad.fill(0);
      qh = 0;
      qt = 0;
      for (let i = 0; i < n; i++) if (px[idx(i) + 3]! < 128) { pad[i] = 1; queue[qt++] = i; }
      while (qh < qt) {
        const i = queue[qh++]!;
        const x = i % fw;
        const y = (i - x) / fw;
        for (const j of [x > 0 ? i - 1 : -1, x < fw - 1 ? i + 1 : -1, y > 0 ? i - fw : -1, y < fh - 1 ? i + fw : -1]) {
          if (j < 0 || pad[j]) continue;
          const o = idx(j);
          if (px[o + 3]! > 0 && diff(o) > tol) continue;
          pad[j] = 1;
          queue[qt++] = j;
        }
      }
      // drop specks (islands under 14 px), then cut the alpha
      for (let i = 0; i < n; i++) {
        if (pad[i]) continue;
        qh = 0;
        qt = 0;
        queue[qt++] = i;
        pad[i] = 2;
        while (qh < qt) {
          const k = queue[qh++]!;
          const x = k % fw;
          const y = (k - x) / fw;
          for (const j of [x > 0 ? k - 1 : -1, x < fw - 1 ? k + 1 : -1, y > 0 ? k - fw : -1, y < fh - 1 ? k + fw : -1]) {
            if (j >= 0 && pad[j] === 0) { pad[j] = 2; queue[qt++] = j; }
          }
        }
        if (qt < 14) for (let q = 0; q < qt; q++) pad[queue[q]!] = 1;
        else for (let q = 0; q < qt; q++) pad[queue[q]!] = 3;
      }
      for (let i = 0; i < n; i++) if (pad[i] === 1) px[idx(i) + 3] = 0;
    }
  }
  return pads;
}

/** Use the sprite pipeline's shoreline masks + foam pieces (`?shore=pipeline`); default is the procedural foam band. */
export const CHUNK = 16;
/** px-per-cell levels terrain chunks are cached at; above the last one chunks are upscaled */
export const TERRAIN_LEVELS = [16, 24, 32, 48, 64] as const;
/** frames a whole zoom between two levels must hold before chunks are built at exactly that size (Terrain.draw) */
export const EXACT_SETTLE_FRAMES = 12;
const TEX = 256; // texture tile: 4 x 4 cells at 64 px
const VARIANTS = 3;

interface MaskSet {
  th: number;
  e: number;
  /** [config 0..15][variant] */
  masks: HTMLCanvasElement[][];
}

/** a terrain texture: procedural canvas or a sprites.json `_terrain` material (both 64 px per cell, tileable) */
type Tex = HTMLCanvasElement | HTMLImageElement;

interface Layer {
  name: string;
  cells: Uint8Array;
  tex: Tex;
  set: MaskSet;
  alpha: number;
  scaled: Map<number, CanvasPattern>;
  any: boolean;
  /**
   * pieces drawn along this layer's border after it: the dark lip (sprites.json `_terrain.transitions.lip`, rock /
   * concrete) or, for water, the shoreline foam (`transitions.foam`)
   */
  lip?: HTMLCanvasElement[][];
  /** not drawn (the procedural foam band once the pipeline's foam pieces are in use) */
  off?: boolean;
  /** crater floors: shaded bowls (lit far wall, shadowed near wall) instead of a texture */
  crater?: boolean;
}

/** This file's corner config (TL*1 + TR*2 + BL*4 + BR*8) as the pipeline's piece index (TL*1 + TR*2 + BR*4 + BL*8). */
export function pipelineIndex(cfg: number): number {
  return (cfg & 3) | (((cfg >> 3) & 1) << 2) | (((cfg >> 2) & 1) << 3);
}

/** A dual-grid overlay atlas: 16 pieces of `size` px across, `rows` variation rows. */
interface EdgeAtlas {
  img: CanvasImageSource;
  size: number;
  rows: number;
}

interface PlateArt {
  deck?: HTMLCanvasElement;
  floor?: HTMLCanvasElement;
  deckEdge?: EdgeAtlas;
  platformEdge?: EdgeAtlas;
  platformDeep?: EdgeAtlas;
}

/**
 * The pipeline's transition atlas (16 pieces x N variation rows of `size` px, index TL*1 + TR*2 + BR*4 + BL*8) as a
 * MaskSet in this file's config order (TL*1 + TR*2 + BL*4 + BR*8).
 * The pipeline's index bits mark the higher-priority tile (`transitions.priority`, lowest first), so for a layer drawn
 * on the lower-priority side (water, whose corners are the unset bits) `under` takes the complementary piece: the mask
 * inverted (water covers exactly what the land piece leaves open) or, for the foam pieces (which lie on the unset
 * side of their piece), the piece as is.
 */
function atlasSet(img: HTMLImageElement, size: number, rows: number, under?: 'mask' | 'edge'): HTMLCanvasElement[][] {
  const out: HTMLCanvasElement[][] = [];
  for (let cfg = 0; cfg < 16; cfg++) {
    const idx = pipelineIndex(under ? 15 - cfg : cfg);
    const vs: HTMLCanvasElement[] = [];
    for (let v = 0; v < VARIANTS; v++) {
      const c = makeCanvas(size, size);
      const cg = ctx2d(c);
      if (under === 'mask') {
        cg.fillStyle = '#fff';
        cg.fillRect(0, 0, size, size);
        cg.globalCompositeOperation = 'destination-out';
      }
      cg.drawImage(img, idx * size, (v % rows) * size, size, size, 0, 0, size, size);
      cg.globalCompositeOperation = 'source-over';
      vs.push(c);
    }
    out.push(vs);
  }
  return out;
}

function texture(pal: readonly string[], seed: number, kind: 'ground' | 'water' | 'pebbles' | 'oil'): HTMLCanvasElement {
  const c = makeCanvas(TEX, TEX);
  const g = ctx2d(c);
  const img = g.createImageData(TEX, TEX);
  const d = img.data;
  const [b, dk, lt, ac] = pal.map(hexRgb) as unknown as [number[], number[], number[], number[]];
  for (let y = 0; y < TEX; y++) {
    for (let x = 0; x < TEX; x++) {
      const i = (y * TEX + x) * 4;
      let n = fbm(x, y, TEX, 4, 4, seed);
      const fine = hash3(x, y, seed) - 0.5;
      let col: number[];
      if (kind === 'water') {
        const streak = fbm(x, y * 3, TEX, 8, 2, seed + 9);
        n = n * 0.7 + streak * 0.3;
        col = n < 0.5 ? lerp3(dk, b, n / 0.5) : lerp3(b, lt, (n - 0.5) / 0.5 * 0.6);
      } else {
        col = n < 0.45 ? lerp3(dk, b, n / 0.45) : lerp3(b, lt, (n - 0.45) / 0.55);
        const blot = fbm(x, y, TEX, 8, 2, seed + 31);
        if (blot > 0.68) col = lerp3(col, ac, Math.min(1, (blot - 0.68) * 4) * 0.55);
        if (kind === 'pebbles') {
          // cellular pebbles: distance to jittered points on a 16 px lattice, only some lattice points get a pebble
          const cx = Math.floor(x / 16);
          const cy = Math.floor(y / 16);
          let best = 9;
          let tone = 0;
          for (let oy = -1; oy <= 1; oy++) {
            for (let ox = -1; ox <= 1; ox++) {
              const gx = (((cx + ox) % 16) + 16) % 16;
              const gy = (((cy + oy) % 16) + 16) % 16;
              if (hash3(gx, gy, seed + 2) > 0.55) continue;
              const px = (cx + ox) * 16 + 3 + hash3(gx, gy, seed) * 10;
              const py = (cy + oy) * 16 + 3 + hash3(gx, gy, seed + 1) * 10;
              const dd = Math.hypot(x - px, (y - py) * 1.25) / 16;
              if (dd < best) {
                best = dd;
                tone = hash3(gx, gy, seed + 3);
              }
            }
          }
          const peb = smoothstep(0.27, 0.17, best);
          const top = smoothstep(0.2, 0.05, best) * (y % 16 < 8 ? 1 : 0.6);
          col = lerp3(col, tone > 0.5 ? lt : ac, peb * 0.42);
          col = lerp3(col, dk, smoothstep(0.24, 0.3, best) * smoothstep(0.36, 0.3, best) * 0.35);
          col = lerp3(col, lt, top * 0.12);
        }
        if (kind === 'oil') col = lerp3(col, [70, 60, 90], Math.max(0, fbm(x, y, TEX, 6, 2, seed + 3) - 0.6) * 1.2);
      }
      const k = 1 + fine * (kind === 'water' ? 0.03 : 0.09);
      d[i] = clamp255(col[0]! * k);
      d[i + 1] = clamp255(col[1]! * k);
      d[i + 2] = clamp255(col[2]! * k);
      d[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return c;
}

/**
 * Deck plating (Venus' cloud-city decks, the yard's platforms, Colony Platforms), tileable over 4 x 4 cells like the
 * ground textures: a plate per cell split into four panels by faint seams, heavier seams on the cell lines and a beam
 * every 2 cells (the colony_platform sprite's cross), bolts at the corners and the odd hatch; worn by a little noise.
 */
function deckTexture(pal: readonly string[], seed: number): HTMLCanvasElement {
  const c = makeCanvas(TEX, TEX);
  const g = ctx2d(c);
  const img = g.createImageData(TEX, TEX);
  const d = img.data;
  const [b, dk, lt] = pal.map(hexRgb) as unknown as [number[], number[], number[]];
  for (let y = 0; y < TEX; y++) {
    for (let x = 0; x < TEX; x++) {
      const i = (y * TEX + x) * 4;
      const n = fbm(x, y, TEX, 8, 3, seed) - 0.5;
      // each plate's own shade (cells and panels vary a little, like laid metal)
      const cx = Math.floor(x / P);
      const cy = Math.floor(y / P);
      const px = Math.floor(x / (P / 2));
      const py = Math.floor(y / (P / 2));
      const tone = (hash3(cx, cy, seed) - 0.5) * 0.06 + (hash3(px, py, seed + 1) - 0.5) * 0.04;
      let col = lerp3(b, tone + n * 0.12 > 0 ? lt : dk, Math.min(1, Math.abs(tone + n * 0.12) * 2.2));
      const u = x % P;
      const v = y % P;
      const half = P / 2;
      // panel seams (faint), cell seams, the beam every 2 cells
      if (u === half || v === half) col = lerp3(col, dk, 0.35);
      if (u === half + 1 || v === half + 1) col = lerp3(col, lt, 0.25);
      if (u <= 1 || v <= 1) col = lerp3(col, dk, 0.6);
      if (u === 2 || v === 2) col = lerp3(col, lt, 0.4);
      if ((x % (P * 2) <= 2 && x % (P * 2) >= 0 && cx % 2 === 0) || (y % (P * 2) <= 2 && cy % 2 === 0)) col = lerp3(col, dk, 0.75);
      // bolts near each corner
      for (const [bx, by] of [[6, 6], [P - 6, 6], [6, P - 6], [P - 6, P - 6]] as const) {
        const dd = Math.hypot(u - bx, v - by);
        if (dd < 2.2) col = lerp3(col, dk, 0.7);
        else if (dd < 3 && u < bx && v < by) col = lerp3(col, lt, 0.5);
      }
      // a hatch in one plate of eight
      if (hash3(cx, cy, seed + 5) < 0.125) {
        const hx = u - 12;
        const hy = v - 38;
        if (hx >= 0 && hx < 18 && hy >= 0 && hy < 12) col = lerp3(col, dk, hx === 0 || hy === 0 || hx === 17 || hy === 11 ? 0.8 : 0.45);
      }
      d[i] = clamp255(col[0]!);
      d[i + 1] = clamp255(col[1]!);
      d[i + 2] = clamp255(col[2]!);
      d[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return c;
}

const clamp255 = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
const lerp3 = (a: number[], b: number[], t: number) => [a[0]! + (b[0]! - a[0]!) * t, a[1]! + (b[1]! - a[1]!) * t, a[2]! + (b[2]! - a[2]!) * t];

let noiseFields: Float32Array[] | undefined;
function variantNoise(): Float32Array[] {
  if (noiseFields) return noiseFields;
  noiseFields = [];
  for (let v = 0; v < VARIANTS; v++) {
    const f = new Float32Array(P * P);
    for (let y = 0; y < P; y++) {
      for (let x = 0; x < P; x++) {
        const u = (x + 0.5) / P;
        const w = (y + 0.5) / P;
        const win = Math.sin(Math.PI * u) * Math.sin(Math.PI * w);
        f[y * P + x] = (fbm(x, y, P, 3, 3, 900 + v * 13) - 0.5) * 0.55 * win;
      }
    }
    noiseFields.push(f);
  }
  return noiseFields;
}

function maskSet(th: number, e: number): MaskSet {
  const noise = variantNoise();
  const masks: HTMLCanvasElement[][] = [];
  for (let cfg = 0; cfg < 16; cfg++) {
    const tl = cfg & 1;
    const tr = (cfg >> 1) & 1;
    const bl = (cfg >> 2) & 1;
    const br = (cfg >> 3) & 1;
    const row: HTMLCanvasElement[] = [];
    for (let v = 0; v < VARIANTS; v++) {
      const c = makeCanvas(P, P);
      const g = ctx2d(c);
      const img = g.createImageData(P, P);
      const d = img.data;
      const nf = noise[v]!;
      for (let y = 0; y < P; y++) {
        const w = (y + 0.5) / P;
        for (let x = 0; x < P; x++) {
          const u = (x + 0.5) / P;
          const f = tl * (1 - u) * (1 - w) + tr * u * (1 - w) + bl * (1 - u) * w + br * u * w;
          const a = cfg === 15 ? 1 : cfg === 0 ? 0 : smoothstep(th - e, th + e, f + nf[y * P + x]!);
          const i = (y * P + x) * 4;
          d[i] = 255;
          d[i + 1] = 255;
          d[i + 2] = 255;
          d[i + 3] = Math.round(a * 255);
        }
      }
      g.putImageData(img, 0, 0);
      row.push(c);
    }
    masks.push(row);
  }
  return { th, e, masks };
}

interface Decal {
  c: HTMLCanvasElement;
  w: number;
  h: number;
}

function makeDecals(): Record<string, Decal[]> {
  const out: Record<string, Decal[]> = { meadow: [], forest: [], brush: [], beach: [] };
  const mk = (w: number, h: number, draw: (g: CanvasRenderingContext2D, r: () => number) => void, seed: number): Decal => {
    const c = makeCanvas(w, h);
    draw(ctx2d(c), rng(seed));
    return { c, w, h };
  };
  const tuft = (cols: string[], n: number, hgt: number) => (g: CanvasRenderingContext2D, r: () => number) => {
    for (let i = 0; i < n; i++) {
      const x = 4 + r() * 16;
      g.strokeStyle = cols[i % cols.length]!;
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(x, 22);
      g.quadraticCurveTo(x + (r() - 0.5) * 6, 22 - hgt * 0.6, x + (r() - 0.5) * 10, 22 - hgt * (0.6 + r() * 0.4));
      g.stroke();
    }
  };
  for (let i = 0; i < 4; i++) {
    out.meadow!.push(mk(24, 24, tuft(['#7A9448', '#8FA65A', '#5E7A3A'], 6, 12), 10 + i));
    out.brush!.push(mk(24, 24, tuft(['#9A8F55', '#8C8F55', '#B0A060'], 8, 16), 20 + i));
  }
  // flowers and pebbles in the meadow
  out.meadow!.push(mk(16, 16, (g, r) => {
    for (let i = 0; i < 4; i++) {
      g.fillStyle = i % 2 ? '#EDE6D6' : '#E8D27A';
      g.beginPath();
      g.arc(3 + r() * 10, 3 + r() * 10, 1.6, 0, Math.PI * 2);
      g.fill();
    }
  }, 31));
  out.meadow!.push(mk(16, 12, (g, r) => {
    for (let i = 0; i < 3; i++) {
      const x = 3 + r() * 9;
      const y = 3 + r() * 5;
      g.fillStyle = '#57534C';
      g.beginPath();
      g.ellipse(x, y + 1, 3, 2, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#8B867C';
      g.beginPath();
      g.ellipse(x - 0.5, y, 2.6, 1.7, 0, 0, Math.PI * 2);
      g.fill();
    }
  }, 32));
  // forest: leaf litter, twigs, ferns
  for (let i = 0; i < 3; i++) {
    out.forest!.push(mk(24, 20, (g, r) => {
      for (let k = 0; k < 7; k++) {
        g.fillStyle = ['#6B5634', '#7A6238', '#5A4A2C', '#8A6E3E'][k % 4]!;
        g.beginPath();
        g.ellipse(3 + r() * 18, 3 + r() * 14, 2.6, 1.4, r() * Math.PI, 0, Math.PI * 2);
        g.fill();
      }
    }, 40 + i));
  }
  out.forest!.push(mk(28, 24, (g, r) => {
    for (let k = 0; k < 5; k++) {
      const a = -Math.PI / 2 + (k - 2) * 0.45;
      g.strokeStyle = k % 2 ? '#4E6A34' : '#5E7A3A';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(14, 22);
      g.quadraticCurveTo(14 + Math.cos(a) * 8, 22 + Math.sin(a) * 8, 14 + Math.cos(a) * 13 + (r() - 0.5) * 2, 22 + Math.sin(a) * 15);
      g.stroke();
    }
  }, 45));
  out.forest!.push(mk(24, 10, (g) => {
    g.strokeStyle = '#4E3522';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(2, 7);
    g.lineTo(21, 3);
    g.moveTo(12, 5);
    g.lineTo(16, 8);
    g.stroke();
  }, 46));
  out.beach!.push(mk(16, 12, (g, r) => {
    for (let i = 0; i < 4; i++) {
      g.fillStyle = i % 2 ? '#EDE6D6' : '#E4C9C0';
      g.beginPath();
      g.arc(3 + r() * 10, 3 + r() * 6, 1.4, 0, Math.PI * 2);
      g.fill();
    }
  }, 50));
  return out;
}

const DECAL_DENSITY: Record<string, number> = { forest: 1.0, brush: 0.6, meadow: 0.2, beach: 0.15 };

interface Chunk {
  c: HTMLCanvasElement;
  used: number;
  px: number;
  dirty: boolean;
}

export type Pal4 = readonly [string, string, string, string];

/** An area's terrain colours (ART_DIRECTION 7.2 layout: base / dark / light / accent per tile). */
export interface TerrainPalette {
  /** the area id (render/areas.ts): picks the area's own materials (`_terrain.regions[area]`) */
  area?: string;
  meadow: Pal4;
  forest: Pal4;
  brush: Pal4;
  beach: Pal4;
  shallow: Pal4;
  deep: Pal4;
  /** minimap / chart colours */
  chart?: { meadow?: string; forest?: string; beach?: string; water?: string };
  /** keep the procedural ground (no pipeline materials) */
  procedural?: boolean;
  /**
   * no vegetation: no grass / flower decals, only the stone accents (the Moon, the planets); such a world takes only
   * its own materials (`_terrain.regions[area]`), never the cape's grass, sand or water
   */
  bare?: boolean;
  /** pipeline material ids per layer (default: the cape's) */
  material?: { meadow?: string };
  // ---- planets (space part 2; src/sim/planetmap.ts tile tags)
  /** ground patches (`mat:<key>` tiles), drawn in this order over the base ground */
  mats?: readonly (readonly [string, Pal4])[];
  /** deposit ground colours by item (Planets deposits[].color); default TERRAIN.deposit */
  deposits?: Readonly<Record<string, Pal4>>;
  /** deposits that are air or cloud (drawn as a thin haze, not pebbles) */
  gas?: readonly string[];
  /** deck plating (`deck` tiles): plate, seam, light, trim */
  deck?: Pal4;
  /** geyser vents (`vent` tiles) */
  vent?: Pal4;
  /** past the map edge: open sea (default), the ground fading into the sky ('land'), or nothing ('void': the sky shows) */
  edge?: 'sea' | 'land' | 'void';
  /** the sky the ground fades into at a 'land' edge, and the map view's backdrop */
  sky?: string;
  /** Mercury: the day/night line (fractions of the map width from the west edge: where, soft half-width), night tint
   * (multiplied, west) and day warmth (screened, east) */
  terminator?: { at: number; band: number; night: string; day: string };
  /** water sheen for still liquids (Titan's methane): tint, speed (1 = the sea's), strength */
  sheen?: { rgb: readonly [number, number, number]; speed: number; strength: number };
  /** the area's sky (render/sky.ts): past the map edge, under the void, ambience and plumes */
  look?: SkyLook;
}

/** Colony Platform plating (ART: the colony_platform sprite's light panels and steel frame): plate, seam, light, trim. */
export const PLATFORM_PAL: Pal4 = ['#C9CFD2', '#8E979C', '#E2E6E8', '#4C545A'];

export const DEFAULT_PALETTE: TerrainPalette = {
  meadow: TERRAIN.meadow, forest: TERRAIN.forest, brush: TERRAIN.brush, beach: TERRAIN.beach, shallow: TERRAIN.shallow, deep: TERRAIN.deep,
};

/**
 * The ground's broad brightness drift at a cell: overlay grey 128 +- 8 (mostly within +-4% brightness), two octaves of
 * world-space value noise with periods of 34 and 21 cells (renderer_changes 39).
 */
export function driftAt(x: number, z: number): number {
  const n = 0.6 * valueNoise(x / 34 + 0.5, z / 34 + 0.5, 4096, 913) + 0.4 * valueNoise(x / 21 + 0.5, z / 21 + 0.5, 4096, 914);
  return Math.round(128 + (n - 0.5) * 2 * 8);
}

export class Terrain {
  readonly w: number;
  readonly h: number;
  private water: Uint8Array;
  private forest: Uint8Array;
  private brush: Uint8Array;
  private deposit: (string | undefined)[];
  /** 1 where a building stands (decoratives are trampled) */
  occupied: Uint8Array;
  /** 1 where a gather node stands (no decorative sprites there) */
  private nodeCells: Uint8Array;
  /** deposit richness stage 1..4 per deposit cell (richer towards the middle of a patch) and its variation */
  private depStage: Uint8Array;
  private depVar: Uint8Array;
  /** beach cells (derived next to water) */
  private beach: Uint8Array;
  /** planets: open void (Venus' cloud sea, the yard's space: the sky shows through), deck plating, Colony Platforms */
  private void: Uint8Array;
  private deck: Uint8Array;
  private floor: Uint8Array;
  private anyVoid = false;
  private anyDeck = false;
  private anyFloor = false;
  private deckTex: HTMLCanvasElement | undefined;
  private floorTex: HTMLCanvasElement | undefined;
  private deckPat = new Map<number, CanvasPattern>();
  private floorPat = new Map<number, CanvasPattern>();
  /** the shipped plate textures and edge atlases (deck_plate tinted by the deck colour), made once per sheet set */
  private plates: PlateArt | undefined;
  /** platform_edge's `deep` image (over the void), once loaded */
  private platformDeep: HTMLImageElement | undefined;
  /** void worlds: the ground under the decks (a masked layer, the rest of the chunk stays transparent) */
  private groundLayer: Layer | undefined;
  private scratch2: HTMLCanvasElement | undefined;
  readonly edge: 'sea' | 'land' | 'void';
  /** terrain sheets in use (deposit_<item>, deco_*), by id; identity changes mark the chunks dirty */
  private props = new Map<string, Sprite | undefined>();
  /** deposit sheets with the ground pad keyed out (the stones only), by sprite */
  private stones = new WeakMap<Sprite, { sheet: Sheet; pads: string[] } | null>();
  /** animated sheens over deposits (`deposit_<item>_sheen`), by deposit item */
  private sheens = new Map<string, SheenLayer>();
  private layers: Layer[] = [];
  private meadowTex: Tex;
  /** real materials in use (sprites.json `_terrain`) */
  private real = false;
  private meadowPat = new Map<number, CanvasPattern>();
  private deepPat = new Map<number, CanvasPattern>();
  private deepTex: Tex;
  private decals = makeDecals();
  private chunks = new Map<string, Chunk>();
  private totalPx = 0;
  private scratch: HTMLCanvasElement | undefined;
  /** 1 px per cell map picture (chart mode, minimap, placeholder while chunks build) */
  readonly chart: HTMLCanvasElement;
  maxPx = 40e6;
  clock = 0;

  /** the area's palette (areas: render/areas.ts; default the Dawnhold's cape) */
  readonly pal: TerrainPalette;

  constructor(map: MapState, pal?: TerrainPalette) {
    this.pal = pal ?? DEFAULT_PALETTE;
    this.w = map.width;
    this.h = map.height;
    const n = this.w * this.h;
    this.water = new Uint8Array(n);
    this.forest = new Uint8Array(n);
    this.brush = new Uint8Array(n);
    this.deposit = new Array<string | undefined>(n);
    this.occupied = new Uint8Array(n);
    this.nodeCells = new Uint8Array(n);
    this.depStage = new Uint8Array(n);
    this.depVar = new Uint8Array(n);
    this.void = new Uint8Array(n);
    this.deck = new Uint8Array(n);
    this.floor = new Uint8Array(n);
    const crater = new Uint8Array(n);
    const vent = new Uint8Array(n);
    const mats = new Map<string, Uint8Array>();
    const types = map.tileTypes.map((s) => s.split(','));
    for (let i = 0; i < n; i++) {
      const tags = types[map.tiles[i] ?? 0] ?? ['ground'];
      // void tiles are "water" to the sim (nothing stands on them) but no water is drawn there
      if (tags.includes('void')) this.void[i] = 1;
      else if (tags[0] === 'water') this.water[i] = 1;
      for (const t of tags) {
        if (t === 'forest') this.forest[i] = 1;
        else if (t === 'brush') this.brush[i] = 1;
        else if (t === 'deck') this.deck[i] = 1;
        else if (t === 'crater') crater[i] = 1;
        else if (t === 'vent') vent[i] = 1;
        else if (t.startsWith('mat:')) {
          const k = t.slice(4);
          let m = mats.get(k);
          if (!m) mats.set(k, (m = new Uint8Array(n)));
          m[i] = 1;
        } else if (t.startsWith('deposit:')) this.deposit[i] = t.slice(8);
      }
    }
    this.anyVoid = this.void.some((v) => v === 1);
    this.anyDeck = this.deck.some((v) => v === 1);
    this.edge = this.pal.edge ?? (this.anyVoid ? 'void' : 'sea');
    const sea = this.edge === 'sea';
    // derived cells: beach next to water, deep water two cells from land
    const beach = new Uint8Array(n);
    this.beach = beach;
    const deep = new Uint8Array(n);
    const clampX = (x: number) => Math.max(0, Math.min(this.w - 1, x));
    const clampZ = (z: number) => Math.max(0, Math.min(this.h - 1, z));
    const waterAt = (x: number, z: number) => (x < 0 || z < 0 || x >= this.w || z >= this.h
      ? (sea ? 1 : this.water[clampZ(z) * this.w + clampX(x)]!)
      : this.water[z * this.w + x]!);
    for (let z = 0; z < this.h; z++) {
      for (let x = 0; x < this.w; x++) {
        const i = z * this.w + x;
        if (this.water[i]) {
          let allWater = true;
          for (let dz = -2; dz <= 2 && allWater; dz++) for (let dx = -2; dx <= 2; dx++) if (!waterAt(x + dx, z + dz)) { allWater = false; break; }
          deep[i] = allWater ? 1 : 0;
          // sand under the shore too: between the soft sand mask and the crisp shore pieces no meadow shows
          let land = false;
          for (let dz = -1; dz <= 1 && !land; dz++) {
            for (let dx = -1; dx <= 1; dx++) {
              const xx = x + dx;
              const zz = z + dz;
              if (xx < 0 || zz < 0 || xx >= this.w || zz >= this.h) continue;
              const j = zz * this.w + xx;
              if (!this.water[j] && !this.void[j]) { land = true; break; }
            }
          }
          beach[i] = land ? 1 : 0;
        } else if (!this.void[i]) {
          let near = false;
          for (let dz = -1; dz <= 1 && !near; dz++) for (let dx = -1; dx <= 1; dx++) if (waterAt(x + dx, z + dz) && (x + dx >= 0 && z + dz >= 0 && x + dx < this.w && z + dz < this.h)) { near = true; break; }
          beach[i] = near ? 1 : 0;
        }
      }
    }
    // deposit richness: distance (in rings) to the patch edge, jittered, so patches are thin at the rim and rich inside
    for (let z = 0; z < this.h; z++) {
      for (let x = 0; x < this.w; x++) {
        const i = z * this.w + x;
        const item = this.deposit[i];
        if (!item) continue;
        let d = 1;
        for (let r = 1; r <= 4; r++) {
          let whole = true;
          for (let dz = -r; dz <= r && whole; dz++) {
            for (let dx = -r; dx <= r; dx++) {
              if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
              const xx = x + dx;
              const zz = z + dz;
              if (xx < 0 || zz < 0 || xx >= this.w || zz >= this.h || this.deposit[zz * this.w + xx] !== item) { whole = false; break; }
            }
          }
          if (!whole) break;
          d = r + 1;
        }
        const st = Math.round(1 + (d - 1) * 1.25 + (hash3(x, z, 812) - 0.5) * 1.1);
        this.depStage[i] = Math.max(1, Math.min(4, st));
        this.depVar[i] = Math.floor(hash3(x, z, 811) * 6);
      }
    }
    const P = this.pal;
    this.meadowTex = texture(P.meadow, 11, 'ground');
    this.deepTex = texture(P.deep, 17, 'water');
    const land = maskSet(0.5, 0.12);
    const dep = maskSet(0.5, 0.24);
    const foam = maskSet(0.47, 0.05);
    const wat = maskSet(0.6, 0.035);
    const dp = maskSet(0.5, 0.2);
    // textures are made only for layers with cells (a planet has a dozen possible layers, most areas use a few);
    // the water layers always exist where the open sea lies past the map edge
    const add = (name: string, cells: Uint8Array, tex: () => HTMLCanvasElement, set: MaskSet, alpha = 1, always = false) => {
      const any = cells.some((v) => v === 1);
      if (!any && !always) return undefined;
      const layer: Layer = { name, cells, tex: tex(), set, alpha, scaled: new Map(), any };
      this.layers.push(layer);
      return layer;
    };
    if (this.anyVoid) {
      // deck cells are covered whole by their plating: a soft ground mask under them would bulge past the plates' hard
      // edges into the void
      const ground = new Uint8Array(n);
      for (let i = 0; i < n; i++) ground[i] = this.void[i] || this.deck[i] ? 0 : 1;
      const anyGround = ground.some((v) => v === 1);
      this.groundLayer = { name: 'ground', cells: ground, tex: this.meadowTex, set: land, alpha: 1, scaled: new Map(), any: anyGround };
    }
    add('beach', beach, () => texture(P.beach, 13, 'ground'), land, 1, true);
    add('brush', this.brush, () => texture(P.brush, 19, 'ground'), land);
    add('forest', this.forest, () => texture(P.forest, 23, 'ground'), land);
    let seed = 101;
    for (const [k, pal] of P.mats ?? []) {
      const cells = mats.get(k);
      seed += 6;
      if (cells) add(`mat:${k}`, cells, () => texture(pal, seed, 'ground'), land);
    }
    const cr = add('crater', crater, () => makeCanvas(1, 1), maskSet(0.5, 0.16));
    if (cr) cr.crater = true;
    const gas = new Set(P.gas ?? []);
    const depItems = [...new Set(this.deposit.filter((d): d is string => !!d))].sort();
    for (const item of depItems) {
      const cells = new Uint8Array(n);
      for (let i = 0; i < n; i++) if (this.deposit[i] === item) cells[i] = 1;
      const pal = P.deposits?.[item] ?? TERRAIN.deposit[item] ?? TERRAIN.depositDefault;
      const s = 29 + depItems.indexOf(item) * 7;
      // air and cloud deposits are a thin haze over the ground; ores and ices are pebbly patches
      if (gas.has(item)) add(`deposit:${item}`, cells, () => texture(pal, s, 'ground'), dep, 0.45);
      else add(`deposit:${item}`, cells, () => texture(pal, s, item === 'crude_oil' ? 'oil' : 'pebbles'), dep);
    }
    if (P.vent) add('vent', vent, () => texture(P.vent!, 71, 'pebbles'), dep);
    const foamTex = () => {
      const c = makeCanvas(TEX, TEX);
      const fg = ctx2d(c);
      fg.fillStyle = P.shallow[3]!;
      fg.fillRect(0, 0, TEX, TEX);
      return c;
    };
    add('foam', this.water, foamTex, foam, 0.75, sea);
    add('water', this.water, () => texture(P.shallow, 37, 'water'), wat, 1, sea);
    add('deep', deep, () => this.deepTex as HTMLCanvasElement, dp, 1, sea);
    if (this.anyDeck) this.deckTex = deckTexture(P.deck ?? PLATFORM_PAL, 61);
    this.chart = this.makeChart(beach, mats, crater);
  }

  /**
   * A layer's cell, outside the map too: past a sea edge the water layers run on (open sea), past a land edge every
   * layer continues as at the edge (the ground fades into the sky over it), past a void edge nothing does.
   */
  private cell(layer: Layer, x: number, z: number): number {
    if (x < 0 || z < 0 || x >= this.w || z >= this.h) {
      if (this.edge === 'sea') return layer.name === 'water' || layer.name === 'foam' || layer.name === 'deep' ? 1 : 0;
      if (this.edge === 'void') return 0;
      return layer.cells[Math.max(0, Math.min(this.h - 1, z)) * this.w + Math.max(0, Math.min(this.w - 1, x))]!;
    }
    return layer.cells[z * this.w + x]!;
  }

  private makeChart(beach: Uint8Array, mats?: Map<string, Uint8Array>, crater?: Uint8Array): HTMLCanvasElement {
    const c = makeCanvas(this.w, this.h);
    const g = ctx2d(c);
    const img = g.createImageData(this.w, this.h);
    const d = img.data;
    const col = (hex: string) => hexRgb(hex);
    const pal = this.pal;
    const meadow = col(pal.chart?.meadow ?? (pal.mats ? pal.meadow[0] : CHART.meadow));
    const forest = col(pal.chart?.forest ?? CHART.forest);
    const brush = col(CHART.brush);
    const sand = col(pal.chart?.beach ?? CHART.beach);
    const water = col(pal.chart?.water ?? CHART.water);
    const sky = col(pal.sky ?? CHART.water);
    const deck = col((pal.deck ?? PLATFORM_PAL)[0]);
    const matCols = (pal.mats ?? []).map(([k, p]) => [mats?.get(k), col(p[0])] as const).filter((m) => m[0]);
    const depCol = (item: string) => col((pal.deposits?.[item] ?? TERRAIN.deposit[item] ?? TERRAIN.depositDefault)[0]!);
    for (let i = 0; i < this.w * this.h; i++) {
      let c3 = meadow;
      if (this.void[i]) c3 = this.deck[i] ? deck : sky;
      else if (this.deck[i]) c3 = deck;
      else if (this.water[i]) c3 = water;
      else if (this.deposit[i]) c3 = depCol(this.deposit[i]!);
      else if (this.forest[i]) c3 = forest;
      else if (this.brush[i]) c3 = brush;
      else if (beach[i]) c3 = sand;
      else for (const [cells, mc] of matCols) if (cells![i]) c3 = mc;
      const k = crater?.[i] ? 0.82 : 1;
      d[i * 4] = c3[0] * k;
      d[i * 4 + 1] = c3[1] * k;
      d[i * 4 + 2] = c3[2] * k;
      d[i * 4 + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    return c;
  }

  /**
   * Swaps in the art pipeline's terrain materials (sprites.json `_terrain`): the cape's `tiles`, overridden by the area's
   * own set (`region`: `_terrain.regions[area]`, terrain layer name -> image, as SpriteStore.regionOf gives it). A bare
   * world (the Moon, the planets) takes only its own set: a layer it does not name keeps its procedural texture. Land
   * layers take the pipeline's transition masks; water takes the shore masks (`transitions.shore`) with the foam
   * pieces cut for them, and the procedural foam band goes.
   */
  useMaterials(tiles: Map<string, HTMLImageElement>, trans?: TransitionImages, region?: { tiles: Map<string, HTMLImageElement> }): void {
    if (this.pal.procedural) return;
    const own = !!this.pal.bare;
    const reg = region?.tiles;
    const pick = (layer: string, earth?: string) => reg?.get(layer) ?? (own || !earth ? undefined : tiles.get(earth));
    const meadow = pick('meadow', this.pal.material?.meadow ?? 'meadow');
    if (meadow && meadow !== this.meadowTex) {
      this.meadowTex = meadow;
      this.meadowPat.clear();
    }
    const deep = pick('deep', 'deep_water');
    if (deep && deep !== this.deepTex) {
      this.deepTex = deep;
      this.deepPat.clear();
    }
    const by: Record<string, string> = {
      beach: 'sand', brush: 'brush', forest: 'forest', water: 'shallow_water', deep: 'deep_water',
      'deposit:stone': 'rock', 'deposit:iron_sand': 'ironsand', 'deposit:salt': 'salt', 'deposit:clay': 'clay',
      'deposit:limestone': 'travertine',
    };
    const masks = trans ? atlasSet(trans.img, trans.size, trans.rows) : undefined;
    const lips = trans?.lip ? atlasSet(trans.lip, trans.size, trans.rows) : undefined;
    // water is the lowest priority: its shore takes the shore pieces' complement, the foam the land pieces' index. The
    // Earth's seas only (Titan's methane lake keeps its own shore and the procedural band in its colours).
    const shore = !own && trans?.shore && trans.foam && trans.foamFor.includes('shallow_water');
    const foam = shore ? atlasSet(trans!.foam!, trans!.size, trans!.rows, 'edge') : undefined;
    const waterMasks = shore ? atlasSet(trans!.shore!, trans!.size, trans!.rows, 'mask') : undefined;
    let foamed = false;
    let any = !!meadow;
    for (const layer of this.layers) {
      const mat = by[layer.name];
      const t = pick(layer.name, mat);
      if (!t) continue;
      any = true;
      layer.tex = t;
      layer.scaled.clear();
      // land materials take the pipeline's organic edges; water keeps its own shore masks, or takes the pipeline's
      // together with the foam pieces cut for them (drawn over the water side of each shore piece)
      if (masks && !['water', 'deep', 'foam'].includes(layer.name)) layer.set = { th: layer.set.th, e: layer.set.e, masks };
      if (layer.name === 'water' && foam && waterMasks) {
        layer.set = { th: layer.set.th, e: layer.set.e, masks: waterMasks };
        layer.lip = foam;
        foamed = true;
      }
      if (lips && mat && t === tiles.get(mat) && trans!.lipFor.includes(mat)) layer.lip = lips;
    }
    for (const layer of this.layers) if (layer.name === 'foam') layer.off = foamed;
    if (!any) return;
    this.real = true;
    for (const ch of this.chunks.values()) ch.dirty = true;
  }

  /** The region tile behind a layer (its entry: a liquid's own ripples, Titan's methane) for the water effects. */
  static liquidOf(region: { names: Record<string, string>; entries: Record<string, TerrainTile> } | undefined): TerrainTile | undefined {
    const n = region?.names['water'];
    return n ? region!.entries[n] : undefined;
  }

  private pattern(cache: Map<number, CanvasPattern>, tex: Tex, L: number, g: CanvasRenderingContext2D): CanvasPattern {
    let p = cache.get(L);
    if (!p) {
      const tw = tex instanceof HTMLImageElement ? tex.naturalWidth : tex.width;
      const size = Math.max(4, Math.round((tw * L) / P));
      const c = makeCanvas(size, size);
      const cg = ctx2d(c);
      cg.imageSmoothingQuality = 'high';
      cg.drawImage(tex, 0, 0, size, size);
      p = g.createPattern(c, 'repeat')!;
      cache.set(L, p);
    }
    return p;
  }

  /** 1 per water cell (row-major): the water shimmer's mask source. */
  get waterCells(): Uint8Array {
    return this.water;
  }

  /** Sheet ids the terrain draws when shipped: deposit_<item> for the map's deposits, and the deco_* accents. */
  propIds(): string[] {
    const ids = new Set<string>(DECO_IDS);
    for (const d of this.deposit) if (d) ids.add(`deposit_${d}`);
    return [...ids];
  }

  /**
   * Hands the terrain its sprite sheets (call whenever sprites load). Chunks rebuild only when a sheet appeared,
   * vanished or was replaced.
   */
  useSprites(get: (id: string) => Sprite | undefined, image?: (rel: string | undefined) => HTMLImageElement | undefined): void {
    let changed = false;
    const pe = get('platform_edge');
    const deep = pe && !pe.procedural ? image?.(pe.e['deep'] as string | undefined) : undefined;
    if (deep !== this.platformDeep) {
      this.platformDeep = deep;
      changed = true;
    }
    for (const id of [...this.propIds(), ...TERRAIN_SHEETS]) {
      const sp = get(id);
      const usable = sp && !sp.procedural ? sp : undefined;
      if (this.props.get(id) !== usable || !this.props.has(id)) {
        if (this.props.get(id) !== usable) changed = true;
        this.props.set(id, usable);
      }
    }
    if (changed) {
      this.plates = undefined;
      for (const ch of this.chunks.values()) ch.dirty = true;
    }
    this.useSheens(get);
  }

  /**
   * Sheen masks over deposits: `deposit_<item>_sheen` (with `sheenFor: deposit_<item>`), drawn only while the deposit
   * sheet itself is in use, so the mask always lies over its own pools.
   */
  private useSheens(get: (id: string) => Sprite | undefined): void {
    for (const id of this.propIds()) {
      if (!id.startsWith('deposit_')) continue;
      const item = id.slice(8);
      const sp = get(`${id}_sheen`);
      const usable = sp && !sp.procedural && (sp.e.sheenFor ?? id) === id && this.props.get(id) ? sp : undefined;
      let layer = this.sheens.get(item);
      if (!usable) {
        layer?.setSprite(undefined);
        continue;
      }
      if (!layer) {
        layer = new SheenLayer(this.w, this.h, CHUNK);
        const vars = (usable.e['variations'] as number | undefined) ?? 6;
        const cells: [number, number, number][] = [];
        for (let i = 0; i < this.deposit.length; i++) {
          if (this.deposit[i] !== item) continue;
          cells.push([i % this.w, Math.floor(i / this.w), (this.depStage[i]! - 1) * vars + (this.depVar[i]! % vars)]);
        }
        layer.setCells(cells);
        this.sheens.set(item, layer);
      }
      layer.setSprite(usable);
    }
  }

  /** Cells with gather nodes (decorative sprites keep clear of them). */
  setNodeCells(cells: Uint8Array): void {
    let changed = false;
    for (let i = 0; i < cells.length && !changed; i++) if (cells[i] !== this.nodeCells[i]) changed = true;
    if (!changed) return;
    this.nodeCells = cells;
    for (const ch of this.chunks.values()) ch.dirty = true;
  }

  /** The prop sprite drawn on a cell, if any: [sheet, row]. */
  private propAt(x: number, z: number): [Sprite, number] | undefined {
    if (x < 0 || z < 0 || x >= this.w || z >= this.h) return undefined;
    const i = z * this.w + x;
    if (this.floor[i] || this.void[i] || this.deck[i]) return undefined;
    const item = this.deposit[i];
    if (item) {
      const sp = this.props.get(`deposit_${item}`);
      if (!sp) return undefined;
      const vars = (sp.e['variations'] as number | undefined) ?? 6;
      const row = (this.depStage[i]! - 1) * vars + (this.depVar[i]! % vars);
      return [sp, Math.min(row, sp.sheet.rows - 1)];
    }
    if (this.water[i] || this.occupied[i] || this.nodeCells[i]) return undefined;
    const ground = this.forest[i] ? 'forest' : this.brush[i] ? 'brush' : this.beach[i] ? 'beach' : 'meadow';
    let u = hash3(x, z, 913);
    for (const [id, gr, p] of DECO) {
      if (gr !== ground) continue;
      if (this.pal.bare ? !BARE_DECO.has(id) : id.startsWith('deco_crater')) continue; // the cape's rubble is overgrown
      if (id.startsWith('deco_crater') && this.pal.area !== 'moon') continue; // the Moon's craters
      if (u < p) {
        const sp = this.props.get(id);
        if (!sp) return undefined;
        const rows = sp.e.rows?.length ?? sp.sheet.rows;
        return [sp, Math.floor(hash3(x, z, 914) * rows)];
      }
      u -= p;
    }
    return undefined;
  }

  /** The stones of a deposit sheet (pad keyed out) and each frame's pad colour, made once per loaded sheet; null when
   * the pixels are unreadable. */
  private stonesOf(sp: Sprite): { sheet: Sheet; pads: string[] } | null {
    let hit = this.stones.get(sp);
    if (hit !== undefined) return hit;
    hit = null;
    try {
      const sh = sp.sheet;
      const c = makeCanvas(sh.w, sh.h);
      const g = ctx2d(c);
      g.drawImage(sh.src, 0, 0);
      const img = g.getImageData(0, 0, sh.w, sh.h);
      const pads = keyOutPad(img.data, sh.w, sh.h, sh.fw, sh.fh).map((p) => (p ? `rgb(${p[0]},${p[1]},${p[2]})` : ''));
      g.putImageData(img, 0, 0);
      const sheet = new Sheet(c, sh.w, sh.h, sh.fw, sh.fh, sh.cols, sh.rows);
      sheet.ppc = sh.ppc;
      hit = { sheet, pads };
    } catch {
      hit = null;
    }
    this.stones.set(sp, hit);
    return hit;
  }

  /** Marks chunks under these cells for a rebuild (decoratives are trampled under buildings). */
  setOccupied(cells: Uint8Array): void {
    const changed = new Set<string>();
    for (let i = 0; i < cells.length; i++) {
      if (cells[i] !== this.occupied[i]) {
        const x = i % this.w;
        const z = Math.floor(i / this.w);
        // decorative sprites overhang up to 2 cells into neighbouring chunks
        for (const dz of [-2, 0, 2]) for (const dx of [-2, 0, 2]) changed.add(`${Math.floor((x + dx) / CHUNK)},${Math.floor((z + dz) / CHUNK)}`);
      }
    }
    this.occupied = cells;
    if (changed.size === 0) return;
    for (const [k, ch] of this.chunks) {
      const parts = k.split('|');
      if (changed.has(parts[1]!)) ch.dirty = true;
    }
  }

  /**
   * Colony Platforms' floor (1 per covered cell): baked into the chunks as one deck (adjacent platforms join, the trim
   * runs round the whole floor), under everything else. Chunks under changed cells rebuild.
   */
  setFloors(cells: Uint8Array): void {
    const changed = new Set<string>();
    for (let i = 0; i < cells.length && i < this.floor.length; i++) {
      if (cells[i] === this.floor[i]) continue;
      const x = i % this.w;
      const z = Math.floor(i / this.w);
      // the trim, the front face and the drop shadow reach a cell past the floor
      for (const dz of [-1, 0, 1]) for (const dx of [-1, 0, 1]) changed.add(`${Math.floor((x + dx) / CHUNK)},${Math.floor((z + dz) / CHUNK)}`);
    }
    if (changed.size === 0) return;
    this.floor = cells;
    this.anyFloor = cells.some((v) => v === 1);
    if (this.anyFloor && !this.floorTex) this.floorTex = deckTexture(PLATFORM_PAL, 67);
    for (const [k, ch] of this.chunks) if (changed.has(k.split('|')[1]!)) ch.dirty = true;
  }

  /** 1 where a Colony Platform's floor lies (row-major). */
  get floorCells(): Uint8Array {
    return this.floor;
  }

  /** 1 per open-void cell (row-major): Venus' cloud sea, the yard's space. */
  get voidCells(): Uint8Array {
    return this.void;
  }

  /**
   * Deck plating and Colony Platforms into a chunk: the plates (each kind its own texture), a steel trim round the
   * outline of the plated area (a deck tile and a platform next to it, or two platforms, read as one deck), a front face
   * where the plating ends to the south (deep over the void: the decks float; a thin slab on the ground) and a soft drop
   * shadow on the ground to the east and south.
   */
  private drawPlating(g: CanvasRenderingContext2D, L: number, x0: number, z0: number): void {
    const solid = (x: number, z: number) => {
      if (x < 0 || z < 0 || x >= this.w || z >= this.h) return false;
      const i = z * this.w + x;
      return this.deck[i] === 1 || this.floor[i] === 1;
    };
    const voidAt = (x: number, z: number) => x < 0 || z < 0 || x >= this.w || z >= this.h ? this.edge !== 'land' : this.void[z * this.w + x] === 1;
    const any = (() => {
      for (let z = z0 - 1; z <= z0 + CHUNK; z++) for (let x = x0 - 1; x <= x0 + CHUNK; x++) if (solid(x, z)) return true;
      return false;
    })();
    if (!any) return;
    const t = Math.max(1, Math.round(L * 0.09));
    const k = L / P;
    const art = this.plateArt();
    const edges = art.deckEdge && art.platformEdge;
    // drop shadow on the ground (not over the void: the sky lies far below); the shipped edges carry their own
    if (!edges) {
      g.fillStyle = 'rgba(20,18,16,0.28)';
      g.beginPath();
      for (let z = z0 - 1; z <= z0 + CHUNK; z++) {
        for (let x = x0 - 1; x <= x0 + CHUNK; x++) {
          if (!solid(x, z)) continue;
          const px = (x - x0) * L;
          const pz = (z - z0) * L;
          if (!solid(x + 1, z) && !voidAt(x + 1, z)) g.rect(px + L, pz + L * 0.12, L * 0.16, L);
          if (!solid(x, z + 1) && !voidAt(x, z + 1)) g.rect(px + L * 0.12, pz + L, L, L * 0.22);
        }
      }
      g.fill();
    }
    // plates
    for (const [cells, tex, cache] of [[this.deck, art.deck ?? this.deckTex, this.deckPat], [this.floor, art.floor ?? this.floorTex, this.floorPat]] as const) {
      if (!tex) continue;
      g.beginPath();
      let n = 0;
      for (let z = z0; z < z0 + CHUNK && z < this.h; z++) {
        for (let x = x0; x < x0 + CHUNK && x < this.w; x++) {
          const i = z * this.w + x;
          if (!cells[i] || (cells === this.deck && this.floor[i])) continue;
          g.rect((x - x0) * L, (z - z0) * L, L, L);
          n++;
        }
      }
      if (!n) continue;
      g.fillStyle = this.pattern(cache, tex, L, g);
      g.fill();
    }
    if (edges) {
      this.drawPlateEdges(g, L, x0, z0, art, solid, voidAt);
      return;
    }
    // front faces: the slab's edge where the plating ends to the south (deep where it hangs over the void)
    const trim = (this.pal.deck ?? PLATFORM_PAL)[3];
    for (let z = z0 - 1; z < z0 + CHUNK; z++) {
      for (let x = x0 - 1; x <= x0 + CHUNK; x++) {
        if (!solid(x, z) || solid(x, z + 1)) continue;
        const deep = voidAt(x, z + 1);
        const fh = (deep ? 0.42 : 0.1) * HEIGHT_PX * k;
        const px = (x - x0) * L;
        const py = (z + 1 - z0) * L;
        const grd = g.createLinearGradient(0, py, 0, py + fh);
        grd.addColorStop(0, '#5E666C');
        grd.addColorStop(0.25, trim);
        grd.addColorStop(1, deep ? 'rgba(30,32,36,0.95)' : '#2C3034');
        g.fillStyle = grd;
        g.fillRect(px, py, L, fh);
        if (deep) {
          // ribs under the deck
          g.fillStyle = 'rgba(20,22,24,0.6)';
          g.fillRect(px + L * 0.47, py, Math.max(1, L * 0.06), fh);
        }
      }
    }
    // the trim round the outline: steel frame (lit on its north / west edges), bolts at the outer corners
    g.fillStyle = trim;
    g.beginPath();
    for (let z = z0; z < z0 + CHUNK && z < this.h; z++) {
      for (let x = x0; x < x0 + CHUNK && x < this.w; x++) {
        if (!solid(x, z)) continue;
        const px = (x - x0) * L;
        const pz = (z - z0) * L;
        if (!solid(x - 1, z)) g.rect(px, pz, t, L);
        if (!solid(x + 1, z)) g.rect(px + L - t, pz, t, L);
        if (!solid(x, z - 1)) g.rect(px, pz, L, t);
        if (!solid(x, z + 1)) g.rect(px, pz + L - t, L, t);
      }
    }
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.35)';
    g.beginPath();
    for (let z = z0; z < z0 + CHUNK && z < this.h; z++) {
      for (let x = x0; x < x0 + CHUNK && x < this.w; x++) {
        if (!solid(x, z)) continue;
        const px = (x - x0) * L;
        const pz = (z - z0) * L;
        const hl = Math.max(1, Math.round(t / 3));
        if (!solid(x, z - 1)) g.rect(px, pz, L, hl);
        if (!solid(x - 1, z)) g.rect(px, pz, hl, L);
        if (!solid(x - 1, z) && !solid(x, z - 1)) g.rect(px + t * 1.2, pz + t * 1.2, t * 0.8, t * 0.8);
      }
    }
    g.fill();
  }

  /**
   * The shipped plating (sprites.json `deck_plate`, `platform_plate`, `deck_edge`, `platform_edge` + its `deep` copy):
   * the deck plate is neutral grey, multiplied here by the deck colour (`pal.deck[0]`) once.
   */
  private plateArt(): PlateArt {
    if (this.plates) return this.plates;
    const art: PlateArt = {};
    const dp = this.props.get('deck_plate');
    if (dp) {
      const sh = dp.sheet;
      const c = makeCanvas(sh.fw, sh.fh);
      const cg = ctx2d(c);
      cg.drawImage(sh.src, 0, 0, sh.fw, sh.fh, 0, 0, sh.fw, sh.fh);
      cg.globalCompositeOperation = 'multiply';
      cg.fillStyle = (this.pal.deck ?? PLATFORM_PAL)[0];
      cg.fillRect(0, 0, sh.fw, sh.fh);
      cg.globalCompositeOperation = 'destination-in';
      cg.drawImage(sh.src, 0, 0, sh.fw, sh.fh, 0, 0, sh.fw, sh.fh);
      art.deck = c;
    }
    const pp = this.props.get('platform_plate');
    if (pp) {
      const sh = pp.sheet;
      const c = makeCanvas(sh.fw, sh.fh);
      ctx2d(c).drawImage(sh.src, 0, 0, sh.fw, sh.fh, 0, 0, sh.fw, sh.fh);
      art.floor = c;
    }
    const edgeOf = (sp: Sprite | undefined, src?: CanvasImageSource): EdgeAtlas | undefined => sp ? {
      img: src ?? sp.sheet.src, size: (sp.e['size'] as number | undefined) ?? sp.e.frameW,
      rows: (sp.e['variations'] as number | undefined) ?? 1,
    } : undefined;
    art.deckEdge = edgeOf(this.props.get('deck_edge'));
    const pe = this.props.get('platform_edge');
    art.platformEdge = edgeOf(pe);
    if (pe && this.platformDeep) art.platformDeep = edgeOf(pe, this.platformDeep);
    this.plates = art;
    return art;
  }

  /**
   * The shipped plating edges, dual-grid pieces on the cell corners (bit = a plated cell, deck or platform as one): the
   * deck set where a deck cell meets the corner, else the platform set (its deep copy where the corner looks over the
   * void).
   */
  private drawPlateEdges(g: CanvasRenderingContext2D, L: number, x0: number, z0: number, art: PlateArt,
    solid: (x: number, z: number) => boolean, voidAt: (x: number, z: number) => boolean): void {
    for (let j = z0; j <= z0 + CHUNK; j++) {
      for (let i = x0; i <= x0 + CHUNK; i++) {
        const a = solid(i - 1, j - 1);
        const b = solid(i, j - 1);
        const c = solid(i - 1, j);
        const d = solid(i, j);
        const cfg = (a ? 1 : 0) | (b ? 2 : 0) | (c ? 4 : 0) | (d ? 8 : 0);
        if (cfg === 0 || cfg === 15) continue;
        let deck = false;
        let open = false;
        for (const [x, z, on] of [[i - 1, j - 1, a], [i, j - 1, b], [i - 1, j, c], [i, j, d]] as const) {
          const inside = x >= 0 && z >= 0 && x < this.w && z < this.h;
          if (on) { if (inside && this.deck[z * this.w + x] === 1) deck = true; }
          else if (voidAt(x, z)) open = true;
        }
        const set = deck ? art.deckEdge! : open ? art.platformDeep ?? art.platformEdge! : art.platformEdge!;
        const v = Math.floor(hash3(i, j, 79) * set.rows);
        g.drawImage(set.img, pipelineIndex(cfg) * set.size, v * set.size, set.size, set.size, (i - x0 - 0.5) * L, (j - z0 - 0.5) * L, L, L);
      }
    }
  }

  /**
   * Crater floors from the shipped `crater_rim` pieces (dual grid, bit = a crater cell at the corner): floor tint, the
   * north-west wall in shadow, the south-east wall lit, the raised rim outside; the variation row by a hash of the corner.
   */
  private drawCraterRim(g: CanvasRenderingContext2D, layer: Layer, rim: Sprite, L: number, x0: number, z0: number): void {
    const size = (rim.e['size'] as number | undefined) ?? rim.e.frameW;
    const rows = (rim.e['variations'] as number | undefined) ?? 1;
    const src = rim.sheet.src;
    for (let j = z0; j <= z0 + CHUNK; j++) {
      for (let i = x0; i <= x0 + CHUNK; i++) {
        const cfg = this.cell(layer, i - 1, j - 1) | (this.cell(layer, i, j - 1) << 1) | (this.cell(layer, i - 1, j) << 2) | (this.cell(layer, i, j) << 3);
        if (cfg === 0) continue;
        const v = Math.floor(hash3(i, j, 83) * rows);
        g.drawImage(src, pipelineIndex(cfg) * size, v * size, size, size, (i - x0 - 0.5) * L, (j - z0 - 0.5) * L, L, L);
      }
    }
  }

  private build(L: number, kx: number, kz: number, reuse?: HTMLCanvasElement): HTMLCanvasElement {
    const S = CHUNK * L;
    const c = reuse ?? makeCanvas(S, S);
    const g = ctx2d(c);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    g.imageSmoothingEnabled = true;
    const x0 = kx * CHUNK;
    const z0 = kz * CHUNK;
    if (!this.scratch || this.scratch.width !== S) this.scratch = makeCanvas(S, S);
    const sc = this.scratch;
    const sg = ctx2d(sc);
    if (this.groundLayer) {
      // a void world: only the ground cells get ground, the void stays transparent (the sky is drawn under the chunks)
      g.clearRect(0, 0, S, S);
      if (this.maskInto(sg, this.groundLayer, L, x0, z0, S)) {
        sg.globalCompositeOperation = 'source-in';
        sg.fillStyle = this.pattern(this.meadowPat, this.meadowTex, L, sg);
        sg.fillRect(0, 0, S, S);
        g.drawImage(sc, 0, 0);
      }
    } else {
      g.fillStyle = this.pattern(this.meadowPat, this.meadowTex, L, g);
      g.fillRect(0, 0, S, S);
      // per-cell value variation, blended softly
      const tint = makeCanvas(CHUNK + 2, CHUNK + 2);
      const tg = ctx2d(tint);
      const ti = tg.createImageData(CHUNK + 2, CHUNK + 2);
      for (let z = 0; z < CHUNK + 2; z++) {
        for (let x = 0; x < CHUNK + 2; x++) {
          const v = 128 + (hash3(x0 + x - 1, z0 + z - 1, 5) - 0.5) * 36;
          const i = (z * (CHUNK + 2) + x) * 4;
          ti.data[i] = v;
          ti.data[i + 1] = v;
          ti.data[i + 2] = v;
          ti.data[i + 3] = 255;
        }
      }
      tg.putImageData(ti, 0, 0);
      g.globalCompositeOperation = 'overlay';
      g.globalAlpha = this.real ? 0.3 : 0.5;
      g.drawImage(tint, 0, 0, CHUNK + 2, CHUNK + 2, -L * 0.5, -L * 0.5, (CHUNK + 2) * L, (CHUNK + 2) * L);
      g.globalCompositeOperation = 'source-over';
      g.globalAlpha = 1;
    }
    for (const layer of this.layers) {
      if (layer.off) continue;
      if (!this.maskInto(sg, layer, L, x0, z0, S)) continue;
      if (layer.crater) {
        const rim = this.props.get('crater_rim');
        if (rim) this.drawCraterRim(g, layer, rim, L, x0, z0);
        else this.drawCraters(g, sc, L, S);
        continue;
      }
      sg.globalCompositeOperation = 'source-in';
      sg.fillStyle = this.pattern(layer.scaled, layer.tex, L, sg);
      sg.fillRect(0, 0, S, S);
      g.globalAlpha = layer.alpha;
      g.drawImage(sc, 0, 0);
      g.globalAlpha = 1;
      if (layer.lip) {
        for (let j = z0; j <= z0 + CHUNK; j++) {
          for (let i = x0; i <= x0 + CHUNK; i++) {
            const cfg = this.cell(layer, i - 1, j - 1) | (this.cell(layer, i, j - 1) << 1) | (this.cell(layer, i - 1, j) << 2) | (this.cell(layer, i, j) << 3);
            if (cfg === 0 || cfg === 15) continue;
            const v = Math.floor(hash3(i, j, 77) * VARIANTS);
            g.drawImage(layer.lip[cfg]![v]!, (i - x0 - 0.5) * L, (j - z0 - 0.5) * L, L, L);
          }
        }
      }
    }
    if (!this.groundLayer) this.drawDrift(g, L, x0, z0);
    if (this.anyDeck || this.anyFloor) this.drawPlating(g, L, x0, z0);
    // decoratives (skipped under buildings and on water / deposits; none on bare ground)
    for (let z = z0; z < z0 + CHUNK && z < this.h && !this.pal.bare; z++) {
      for (let x = x0; x < x0 + CHUNK && x < this.w; x++) {
        const i = z * this.w + x;
        if (this.water[i] || this.deposit[i] || this.occupied[i] || this.void[i] || this.deck[i] || this.floor[i]) continue;
        const ground = this.forest[i] ? 'forest' : this.brush[i] ? 'brush' : this.beach[i] ? 'beach' : 'meadow';
        const dens = DECAL_DENSITY[ground]!;
        const list = this.decals[ground]!;
        for (let k = 0; k < 2; k++) {
          if (hash3(x, z, 300 + k) >= dens / 2) continue;
          const dcl = list[Math.floor(hash3(x, z, 400 + k) * list.length)]!;
          const px = (x - x0 + 0.15 + hash3(x, z, 500 + k) * 0.7) * L - (dcl.w * L) / P / 2;
          const py = (z - z0 + 0.15 + hash3(x, z, 600 + k) * 0.7) * L - (dcl.h * L) / P / 2;
          g.drawImage(dcl.c, px, py, (dcl.w * L) / P, (dcl.h * L) / P);
        }
      }
    }
    // resource and decorative sheets. Deposit frames carry their own ground pad, wider than the cell: drawn whole,
    // a cell's pad would cover the stones of the cells drawn before it. So: shadows first (decoratives cast theirs on
    // the ground; deposit stones carry baked shading), then every deposit cell is filled with its pad colour (the
    // round pads leave the cell corners open) and drawn clipped to its own cell (reaching out over the patch rim,
    // where the pad's rounded edge belongs), then the stones (pad keyed out) are drawn whole, row by row, with the
    // decoratives. Cells in a 2-cell ring around the chunk are included so overhanging sprites continue into the
    // neighbour chunk.
    if (this.props.size > 0) {
      const list: [number, number, Sprite, number][] = [];
      for (let z = z0 - 2; z < z0 + CHUNK + 2; z++) {
        for (let x = x0 - 2; x < x0 + CHUNK + 2; x++) {
          const pr = this.propAt(x, z);
          if (pr) list.push([x, z, pr[0], pr[1]]);
        }
      }
      if (list.length > 0) {
        const same = (item: string, x: number, z: number) =>
          x >= 0 && z >= 0 && x < this.w && z < this.h && this.deposit[z * this.w + x] === item;
        const at = (x: number, z: number): [number, number] => [(x - x0 + 0.5) * L, (z - z0 + 0.5) * L];
        g.globalCompositeOperation = 'multiply';
        for (const [x, z, sp, row] of list) {
          if (!sp.shadow) continue;
          const [ax, ay] = at(x, z);
          sp.shadow.draw(g, 0, Math.min(row, sp.shadow.rows - 1), ax, ay, sp.e.anchorX, sp.e.anchorY, L);
        }
        g.globalCompositeOperation = 'source-over';
        for (const [x, z, sp, row] of list) {
          const item = this.deposit[z * this.w + x];
          if (!item) continue;
          const out = 0.6;
          const l = same(item, x - 1, z) ? 0 : out;
          const r = same(item, x + 1, z) ? 0 : out;
          const t = same(item, x, z - 1) ? 0 : out;
          const b = same(item, x, z + 1) ? 0 : out;
          const pad = this.stonesOf(sp)?.pads[row * sp.sheet.cols];
          if (pad) {
            // inside the patch only (on the rim the pad's own round edge stays)
            const il = l ? 0.3 : 0;
            const it = t ? 0.3 : 0;
            g.fillStyle = pad;
            g.fillRect((x - x0 + il) * L, (z - z0 + it) * L, (1 - il - (r ? 0.3 : 0)) * L, (1 - it - (b ? 0.3 : 0)) * L);
          }
          g.save();
          g.beginPath();
          g.rect((x - x0 - l) * L, (z - z0 - t) * L, (1 + l + r) * L, (1 + t + b) * L);
          g.clip();
          const [ax, ay] = at(x, z);
          sp.sheet.draw(g, 0, row, ax, ay, sp.e.anchorX, sp.e.anchorY, L);
          g.restore();
        }
        for (const [x, z, sp, row] of list) {
          const [ax, ay] = at(x, z);
          const deposit = this.deposit[z * this.w + x] !== undefined;
          const sheet = deposit ? this.stonesOf(sp)?.sheet : sp.sheet;
          if (sheet) sheet.draw(g, 0, row, ax, ay, sp.e.anchorX, sp.e.anchorY, L);
        }
      }
    }
    // Mercury: night to the west, the scorched day to the east, the shadow line between them
    const T = this.pal.terminator;
    if (T) {
      const at = T.at * this.w;
      const band = Math.max(1, T.band * this.w);
      const a = (at - band - x0) * L;
      const b = (at + band - x0) * L;
      g.globalCompositeOperation = 'multiply';
      const night = g.createLinearGradient(a, 0, b, 0);
      night.addColorStop(0, T.night);
      night.addColorStop(0.5, mix(T.night, '#FFFFFF', 0.55));
      night.addColorStop(1, '#FFFFFF');
      g.fillStyle = night;
      g.fillRect(0, 0, S, S);
      g.globalCompositeOperation = 'screen';
      const day = g.createLinearGradient(a, 0, b, 0);
      day.addColorStop(0, '#000000');
      day.addColorStop(0.55, '#000000');
      day.addColorStop(1, T.day);
      g.fillStyle = day;
      g.fillRect(0, 0, S, S);
      g.globalCompositeOperation = 'source-over';
    }
    return c;
  }

  /**
   * Broad brightness drift over the land (renderer_changes 39): world-space value noise at 20-40 cells (driftAt), so no
   * material tile's repeat lines up across a field. One value per cell, drawn smooth over the chunk with 'overlay';
   * water, decks and platforms keep theirs (alpha 0). Baked with the chunk: no per-frame cost. Void worlds (their land
   * is a mask over the sky) are skipped.
   */
  private drawDrift(g: CanvasRenderingContext2D, L: number, x0: number, z0: number): void {
    const n = CHUNK + 2;
    const tint = (this.driftCanvas ??= makeCanvas(n, n));
    const tg = ctx2d(tint);
    const img = tg.createImageData(n, n);
    for (let z = 0; z < n; z++) {
      for (let x = 0; x < n; x++) {
        const wx = Math.min(this.w - 1, Math.max(0, x0 + x - 1));
        const wz = Math.min(this.h - 1, Math.max(0, z0 + z - 1));
        const i = wz * this.w + wx;
        const o = (z * n + x) * 4;
        if (this.water[i] || this.deck[i] || this.floor[i]) {
          img.data[o + 3] = 0;
          continue;
        }
        img.data[o + 3] = 255;
        const v = driftAt(x0 + x - 1, z0 + z - 1);
        img.data[o] = v;
        img.data[o + 1] = v;
        img.data[o + 2] = v;
      }
    }
    tg.putImageData(img, 0, 0);
    g.globalCompositeOperation = 'overlay';
    g.drawImage(tint, 0, 0, n, n, -L * 0.5, -L * 0.5, n * L, n * L);
    g.globalCompositeOperation = 'source-over';
  }
  private driftCanvas: HTMLCanvasElement | undefined;

  /**
   * A layer's dual-grid mask for a chunk into the scratch canvas (white, soft edges); false when the layer has no cell
   * in or next to the chunk.
   */
  private maskInto(sg: CanvasRenderingContext2D, layer: Layer, L: number, x0: number, z0: number, S: number): boolean {
    let present = false;
    for (let z = z0 - 1; z <= z0 + CHUNK && !present; z++) for (let x = x0 - 1; x <= x0 + CHUNK; x++) if (this.cell(layer, x, z)) { present = true; break; }
    if (!present) return false;
    sg.globalCompositeOperation = 'source-over';
    sg.globalAlpha = 1;
    sg.clearRect(0, 0, S, S);
    for (let j = z0; j <= z0 + CHUNK; j++) {
      for (let i = x0; i <= x0 + CHUNK; i++) {
        const cfg = this.cell(layer, i - 1, j - 1) | (this.cell(layer, i, j - 1) << 1) | (this.cell(layer, i - 1, j) << 2) | (this.cell(layer, i, j) << 3);
        if (cfg === 0) continue;
        const dx = (i - x0 - 0.5) * L;
        const dy = (j - z0 - 0.5) * L;
        if (cfg === 15) {
          sg.fillStyle = '#fff';
          sg.fillRect(dx, dy, L, L);
        } else {
          const v = Math.floor(hash3(i, j, 77) * VARIANTS);
          sg.drawImage(layer.set.masks[cfg]![v]!, dx, dy, L, L);
        }
      }
    }
    return true;
  }

  /**
   * Crater floors from their mask (in `mask`): the bowl a little darker, the near (north-west) wall in shadow and the far
   * (south-east) wall lit, as the sun stands to the upper left (projection SHADOW_*). The walls are the mask minus
   * itself shifted towards the other side.
   */
  private drawCraters(g: CanvasRenderingContext2D, mask: HTMLCanvasElement, L: number, S: number): void {
    if (!this.scratch2 || this.scratch2.width !== S) this.scratch2 = makeCanvas(S, S);
    const c2 = this.scratch2;
    const g2 = ctx2d(c2);
    const wall = (dx: number, dy: number, fill: string) => {
      g2.globalCompositeOperation = 'source-over';
      g2.clearRect(0, 0, S, S);
      g2.drawImage(mask, 0, 0);
      g2.globalCompositeOperation = 'destination-out';
      g2.drawImage(mask, dx, dy);
      g2.globalCompositeOperation = 'source-in';
      g2.fillStyle = fill;
      g2.fillRect(0, 0, S, S);
      g.drawImage(c2, 0, 0);
    };
    // the floor
    g2.globalCompositeOperation = 'source-over';
    g2.clearRect(0, 0, S, S);
    g2.drawImage(mask, 0, 0);
    g2.globalCompositeOperation = 'source-in';
    g2.fillStyle = 'rgba(16,14,20,0.14)';
    g2.fillRect(0, 0, S, S);
    g.drawImage(c2, 0, 0);
    const d = Math.max(2, L * 0.55);
    wall(d, d * 0.8, 'rgba(10,10,18,0.30)');
    wall(-d * 0.7, -d * 0.6, 'rgba(255,250,240,0.20)');
    // the raised rim outside the bowl, lit on the far side
    g2.globalCompositeOperation = 'source-over';
    g2.clearRect(0, 0, S, S);
    g2.drawImage(mask, -d * 0.35, -d * 0.3);
    g2.globalCompositeOperation = 'destination-out';
    g2.drawImage(mask, 0, 0);
    g2.globalCompositeOperation = 'source-in';
    g2.fillStyle = 'rgba(255,250,240,0.10)';
    g2.fillRect(0, 0, S, S);
    g.drawImage(c2, 0, 0);
  }

  /**
   * Draws the terrain for the view. `ox, oy` = screen position of world (0, 0); `s` = px per cell; `now` = render clock
   * (seconds) for the animated deposit sheens (omitted: no sheens).
   */
  draw(g: CanvasRenderingContext2D, ox: number, oy: number, s: number, vw: number, vh: number, buildBudget = 2, now?: number): void {
    this.clock++;
    let L: number = TERRAIN_LEVELS[TERRAIN_LEVELS.length - 1]!;
    for (const lv of TERRAIN_LEVELS) if (s <= lv + 1e-6) { L = lv; break; }
    // A zoom that settles on a whole px-per-cell value between two cached levels gets chunks built at exactly that
    // size, so the blits are 1:1. Between levels every chunk is otherwise resampled each frame, which software raster
    // pays ~20 ms a frame for at 1600 x 900 (zoom 40: ~27 ms vs ~4 ms at level 48; space part 2 Moon-base finding).
    // While the zoom moves the standard levels are used; the cached level chunk stands in until the exact one is built.
    const fallbackL = L;
    const whole = Math.round(s);
    if (Math.abs(s - whole) < 1e-3 && whole !== L && whole >= TERRAIN_LEVELS[0] && whole < TERRAIN_LEVELS[TERRAIN_LEVELS.length - 1]!) {
      if (this.exactS === whole) this.exactFrames++;
      else {
        this.exactS = whole;
        this.exactFrames = 0;
      }
      if (this.exactFrames >= EXACT_SETTLE_FRAMES) {
        if (this.exactL !== whole) this.useExact(whole);
        L = whole;
      }
    } else this.exactS = 0;
    const k = s / L;
    // open sea behind the map, only when the view reaches past its edge (planets: the sky, drawn by sky.ts)
    if (this.edge === 'sea' && (ox > 0 || oy > 0 || ox + this.w * s < vw || oy + this.h * s < vh)) {
      const deep = this.pattern(this.deepPat, this.deepTex, L, g);
      g.save();
      g.translate(ox, oy);
      g.scale(k, k);
      g.fillStyle = deep;
      g.fillRect(-ox / k, -oy / k, vw / k, vh / k);
      g.restore();
    }
    const cs = CHUNK * s;
    const kx0 = Math.max(0, Math.floor(-ox / cs));
    const kz0 = Math.max(0, Math.floor(-oy / cs));
    const kx1 = Math.min(Math.ceil(this.w / CHUNK) - 1, Math.floor((vw - ox) / cs));
    const kz1 = Math.min(Math.ceil(this.h / CHUNK) - 1, Math.floor((vh - oy) / cs));
    let built = 0;
    // Chunk blits scale a cached level (L px per cell) down by at most 1.5x (adjacent TERRAIN_LEVELS). Plain bilinear
    // ('low') is enough for that; the default 'medium' asks Skia for mipmaps of every chunk canvas on every blit, which
    // in software raster costs ~20 ms a frame at a zoom between two levels (space part 2 Moon-base finding).
    const q0 = g.imageSmoothingQuality;
    const scaled = Math.abs(k - 1) > 1e-6;
    if (scaled) g.imageSmoothingQuality = 'low';
    for (let kz = kz0; kz <= kz1; kz++) {
      for (let kx = kx0; kx <= kx1; kx++) {
        const key = `${L}|${kx},${kz}`;
        let ch = this.chunks.get(key);
        const dx = Math.round(ox + kx * cs);
        const dy = Math.round(oy + kz * cs);
        const size = Math.round(ox + (kx + 1) * cs) - dx;
        const sizeY = Math.round(oy + (kz + 1) * cs) - dy;
        if ((!ch || ch.dirty) && built < buildBudget) {
          built++;
          const c = this.build(L, kx, kz, ch?.c);
          if (!ch) {
            ch = { c, used: this.clock, px: c.width * c.height, dirty: false };
            this.chunks.set(key, ch);
            this.totalPx += ch.px;
          } else ch.dirty = false;
        }
        const stand = !ch && L !== fallbackL ? this.chunks.get(`${fallbackL}|${kx},${kz}`) : undefined;
        if (ch) {
          ch.used = this.clock;
          g.drawImage(ch.c, dx, dy, size, sizeY);
        } else if (stand && !stand.dirty) {
          stand.used = this.clock;
          g.drawImage(stand.c, dx, dy, size, sizeY);
        } else {
          // placeholder until the chunk is built: the chart picture, smoothed
          g.imageSmoothingEnabled = true;
          const cw = Math.min(CHUNK, this.w - kx * CHUNK);
          const chh = Math.min(CHUNK, this.h - kz * CHUNK);
          g.drawImage(this.chart, kx * CHUNK, kz * CHUNK, cw, chh, dx, dy, cw * s, chh * s);
        }
      }
    }
    if (scaled) g.imageSmoothingQuality = q0;
    if (now !== undefined && this.sheens.size > 0) {
      const still = reduceMotion();
      for (const layer of this.sheens.values()) if (layer.active) layer.draw(g, ox, oy, s, vw, vh, now, still);
    }
    if (this.edge === 'land') this.drawSkirt(g, ox, oy, s, vw, vh);
    this.evict();
  }

  /** A land edge: the ground fades into the sky over the last SKIRT cells (four gradient strips, only those in view). */
  private drawSkirt(g: CanvasRenderingContext2D, ox: number, oy: number, s: number, vw: number, vh: number): void {
    const SKIRT = 4;
    const sky = this.pal.sky ?? '#000000';
    const [r, gg, b] = hexRgb(sky);
    const x0 = ox;
    const y0 = oy;
    const x1 = ox + this.w * s;
    const y1 = oy + this.h * s;
    const d = SKIRT * s;
    const strip = (ax: number, ay: number, bx: number, by: number, rx: number, ry: number, rw: number, rh: number) => {
      if (rx > vw || ry > vh || rx + rw < 0 || ry + rh < 0) return;
      const grd = g.createLinearGradient(ax, ay, bx, by);
      grd.addColorStop(0, `rgba(${r},${gg},${b},1)`);
      grd.addColorStop(0.45, `rgba(${r},${gg},${b},0.55)`);
      grd.addColorStop(1, `rgba(${r},${gg},${b},0)`);
      g.fillStyle = grd;
      g.fillRect(rx, ry, rw, rh);
    };
    strip(x0, 0, x0 + d, 0, x0, y0, d, y1 - y0);
    strip(x1, 0, x1 - d, 0, x1 - d, y0, d, y1 - y0);
    strip(0, y0, 0, y0 + d, x0, y0, x1 - x0, d);
    strip(0, y1, 0, y1 - d, x0, y1 - d, x1 - x0, d);
  }

  /** the whole zoom being watched for an exact level, frames it has held, and the exact level in use (0 = none) */
  private exactS = 0;
  private exactFrames = 0;
  private exactL = 0;

  /** Switches the exact level: the previous one's chunks and pattern copies go (one exact level at a time). */
  private useExact(L: number): void {
    const old = this.exactL;
    this.exactL = L;
    if (!old) return;
    for (const [key, ch] of this.chunks) {
      if (Number(key.slice(0, key.indexOf('|'))) !== old) continue;
      this.chunks.delete(key);
      this.totalPx -= ch.px;
    }
    this.meadowPat.delete(old);
    this.deepPat.delete(old);
    for (const layer of this.layers) layer.scaled.delete(old);
  }

  /** Map view (below the sprite zoom range): the chart picture, crisp cells. */
  /** The chart colour past the map edge: open sea on a sea edge, else the sky (the minimap and map view use it). */
  get backdrop(): string {
    return this.edge === 'sea' ? CHART.water : this.pal.sky ?? CHART.water;
  }

  drawChart(g: CanvasRenderingContext2D, ox: number, oy: number, s: number, vw: number, vh: number): void {
    g.fillStyle = this.backdrop;
    g.fillRect(0, 0, vw, vh);
    g.imageSmoothingEnabled = false;
    g.drawImage(this.chart, Math.round(ox), Math.round(oy), this.w * s, this.h * s);
    g.imageSmoothingEnabled = true;
  }

  pending(): number {
    let n = 0;
    for (const ch of this.chunks.values()) if (ch.dirty) n++;
    return n;
  }

  private evict(): void {
    if (this.totalPx <= this.maxPx) return;
    const list = [...this.chunks.entries()].sort((a, b) => a[1].used - b[1].used);
    for (const [key, ch] of list) {
      if (this.totalPx <= this.maxPx * 0.8 || ch.used === this.clock) break;
      this.chunks.delete(key);
      this.totalPx -= ch.px;
    }
  }

  /** Tint of a ground cell for the chart (minimap / map). */
  chartColor(x: number, z: number): string {
    const i = z * this.w + x;
    if (this.water[i]) return CHART.water;
    if (this.forest[i]) return CHART.forest;
    return shade(CHART.meadow, 1);
  }
}
