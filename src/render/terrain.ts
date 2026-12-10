// Terrain: procedural tileable material textures per ground type, dual-grid (marching squares) transition masks with
// noisy soft edges, decoratives, all composed into chunk canvases per zoom level and cached (LRU by pixel area).
// Layer order follows ART_DIRECTION 7.4: water draws its shoreline on the water side (eroded mask + foam band; with
// the pipeline's `transitions.foam` the shore uses its masks and foam pieces), deep water sits two cells from land,
// deposits fade over about half a cell. Outside the map is open sea. Deposit sheens (the crude-oil shimmer) animate,
// so they are drawn over the cached chunks every frame (sheen.ts).
import type { MapState } from '../sim/index';
import { CHART, hexRgb, shade, TERRAIN } from '../ui/tokens';
import { reduceMotion } from './motion';
import { fbm, hash3, rng, smoothstep } from './noise';
import { P } from './projection';
import { SheenLayer } from './sheen';
import { ctx2d, makeCanvas, Sheet, type Sprite, type TransitionImages } from './sprites';

/** Decorative sheets (sprites.json `deco_*`) and where they grow: [id, ground, chance per cell]. Sparse on purpose:
 * the procedural decals carry the density, these are the accents. */
const DECO: [string, 'forest' | 'meadow' | 'brush' | 'beach', number][] = [
  ['deco_fern', 'forest', 0.075], ['deco_log', 'forest', 0.022], ['deco_boulder', 'forest', 0.008],
  ['deco_flowers', 'meadow', 0.03], ['deco_boulder', 'meadow', 0.007], ['deco_rubble', 'meadow', 0.005],
  ['deco_flowers', 'brush', 0.012], ['deco_boulder', 'brush', 0.012], ['deco_fern', 'brush', 0.01],
  ['deco_rubble', 'beach', 0.006],
];
const DECO_IDS = [...new Set(DECO.map((d) => d[0]))];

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
const PIPELINE_SHORE = typeof location !== 'undefined' && new URLSearchParams(location.search).get('shore') === 'pipeline';

export const CHUNK = 16;
/** px-per-cell levels terrain chunks are cached at; above the last one chunks are upscaled */
export const TERRAIN_LEVELS = [16, 24, 32, 48, 64] as const;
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
    const src = under ? 15 - cfg : cfg;
    const idx = (src & 3) | (((src >> 3) & 1) << 2) | (((src >> 2) & 1) << 3);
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

type Pal4 = readonly [string, string, string, string];

/** An area's terrain colours (ART_DIRECTION 7.2 layout: base / dark / light / accent per tile). */
export interface TerrainPalette {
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
  /** no vegetation: no grass / flower decals, only the stone accents (the Moon) */
  bare?: boolean;
  /** pipeline material ids per layer (default: the cape's) */
  material?: { meadow?: string };
}

export const DEFAULT_PALETTE: TerrainPalette = {
  meadow: TERRAIN.meadow, forest: TERRAIN.forest, brush: TERRAIN.brush, beach: TERRAIN.beach, shallow: TERRAIN.shallow, deep: TERRAIN.deep,
};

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
    const types = map.tileTypes.map((s) => s.split(','));
    for (let i = 0; i < n; i++) {
      const tags = types[map.tiles[i] ?? 0] ?? ['ground'];
      if (tags[0] === 'water') this.water[i] = 1;
      for (const t of tags) {
        if (t === 'forest') this.forest[i] = 1;
        else if (t === 'brush') this.brush[i] = 1;
        else if (t.startsWith('deposit:')) this.deposit[i] = t.slice(8);
      }
    }
    // derived cells: beach next to water, deep water two cells from land
    const beach = new Uint8Array(n);
    const deep = new Uint8Array(n);
    const waterAt = (x: number, z: number) => (x < 0 || z < 0 || x >= this.w || z >= this.h ? 1 : this.water[z * this.w + x]!);
    for (let z = 0; z < this.h; z++) {
      for (let x = 0; x < this.w; x++) {
        const i = z * this.w + x;
        if (this.water[i]) {
          let allWater = true;
          for (let dz = -2; dz <= 2 && allWater; dz++) for (let dx = -2; dx <= 2; dx++) if (!waterAt(x + dx, z + dz)) { allWater = false; break; }
          deep[i] = allWater ? 1 : 0;
        } else {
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
    const add = (name: string, cells: Uint8Array, tex: HTMLCanvasElement, set: MaskSet, alpha = 1) => {
      this.layers.push({ name, cells, tex, set, alpha, scaled: new Map(), any: cells.some((v) => v === 1) });
    };
    add('beach', beach, texture(P.beach, 13, 'ground'), land);
    add('brush', this.brush, texture(P.brush, 19, 'ground'), land);
    add('forest', this.forest, texture(P.forest, 23, 'ground'), land);
    const depItems = [...new Set(this.deposit.filter((d): d is string => !!d))].sort();
    for (const item of depItems) {
      const cells = new Uint8Array(n);
      for (let i = 0; i < n; i++) if (this.deposit[i] === item) cells[i] = 1;
      const pal = TERRAIN.deposit[item] ?? TERRAIN.depositDefault;
      add(`deposit:${item}`, cells, texture(pal, 29 + depItems.indexOf(item) * 7, item === 'crude_oil' ? 'oil' : 'pebbles'), dep);
    }
    const foamTex = makeCanvas(TEX, TEX);
    const fg = ctx2d(foamTex);
    fg.fillStyle = P.shallow[3]!;
    fg.fillRect(0, 0, TEX, TEX);
    add('foam', this.water, foamTex, foam, 0.75);
    add('water', this.water, texture(P.shallow, 37, 'water'), wat);
    add('deep', deep, this.deepTex, dp);
    this.chart = this.makeChart(beach);
  }

  /** Out of the map reads as open water. */
  private cell(layer: Layer, x: number, z: number): number {
    if (x < 0 || z < 0 || x >= this.w || z >= this.h) return layer.name === 'water' || layer.name === 'foam' || layer.name === 'deep' ? 1 : 0;
    return layer.cells[z * this.w + x]!;
  }

  private makeChart(beach: Uint8Array): HTMLCanvasElement {
    const c = makeCanvas(this.w, this.h);
    const g = ctx2d(c);
    const img = g.createImageData(this.w, this.h);
    const d = img.data;
    const col = (hex: string) => hexRgb(hex);
    const meadow = col(this.pal.chart?.meadow ?? CHART.meadow);
    const forest = col(this.pal.chart?.forest ?? CHART.forest);
    const brush = col(CHART.brush);
    const sand = col(this.pal.chart?.beach ?? CHART.beach);
    const water = col(this.pal.chart?.water ?? CHART.water);
    for (let i = 0; i < this.w * this.h; i++) {
      let c3 = meadow;
      if (this.water[i]) c3 = water;
      else if (this.deposit[i]) c3 = hexRgb((TERRAIN.deposit[this.deposit[i]!] ?? TERRAIN.depositDefault)[0]!);
      else if (this.forest[i]) c3 = forest;
      else if (this.brush[i]) c3 = brush;
      else if (beach[i]) c3 = sand;
      d[i * 4] = c3[0];
      d[i * 4 + 1] = c3[1];
      d[i * 4 + 2] = c3[2];
      d[i * 4 + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    return c;
  }

  /**
   * Swaps in the art pipeline's terrain materials (sprites.json `_terrain`). Land layers take the pipeline's transition
   * masks; water keeps its procedural shore unless the pipeline ships foam pieces (`transitions.foam`), which are cut
   * for its masks: then the shore uses both and the procedural foam band goes.
   */
  useMaterials(tiles: Map<string, HTMLImageElement>, trans?: TransitionImages): void {
    // an area that keeps its procedural ground (the Moon's regolith: no grass materials there)
    if (this.pal.procedural) return;
    const meadow = tiles.get(this.pal.material?.meadow ?? 'meadow');
    if (meadow) {
      this.meadowTex = meadow;
      this.meadowPat.clear();
    }
    const deep = tiles.get('deep_water');
    if (deep) {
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
    // water is the lowest priority: its shore takes the land pieces' complement, the foam the land pieces' index.
    // Off unless PIPELINE_SHORE is set: the pipeline's current shore masks leave water specks on the sand and a ragged
    // edge, so the procedural foam band stays the default until those masks are re-cut.
    const foam = PIPELINE_SHORE && trans?.foam && masks && trans.foamFor.includes('shallow_water') ? atlasSet(trans.foam, trans.size, trans.rows, 'edge') : undefined;
    const waterMasks = foam ? atlasSet(trans!.img, trans!.size, trans!.rows, 'mask') : undefined;
    let foamed = false;
    for (const layer of this.layers) {
      const mat = by[layer.name];
      const t = mat ? tiles.get(mat) : undefined;
      if (!t) continue;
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
      if (lips && trans!.lipFor.includes(mat!)) layer.lip = lips;
    }
    for (const layer of this.layers) if (layer.name === 'foam') layer.off = foamed;
    this.real = true;
    for (const ch of this.chunks.values()) ch.dirty = true;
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
  useSprites(get: (id: string) => Sprite | undefined): void {
    let changed = false;
    for (const id of this.propIds()) {
      const sp = get(id);
      const usable = sp && !sp.procedural ? sp : undefined;
      if (this.props.get(id) !== usable || !this.props.has(id)) {
        if (this.props.get(id) !== usable) changed = true;
        this.props.set(id, usable);
      }
    }
    if (changed) for (const ch of this.chunks.values()) ch.dirty = true;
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
    const item = this.deposit[i];
    if (item) {
      const sp = this.props.get(`deposit_${item}`);
      if (!sp) return undefined;
      const vars = (sp.e['variations'] as number | undefined) ?? 6;
      const row = (this.depStage[i]! - 1) * vars + (this.depVar[i]! % vars);
      return [sp, Math.min(row, sp.sheet.rows - 1)];
    }
    if (this.water[i] || this.occupied[i] || this.nodeCells[i]) return undefined;
    const ground = this.forest[i] ? 'forest' : this.brush[i] ? 'brush' : this.layers[0]!.cells[i] ? 'beach' : 'meadow';
    let u = hash3(x, z, 913);
    for (const [id, gr, p] of DECO) {
      if (gr !== ground) continue;
      if (this.pal.bare && id !== 'deco_boulder') continue; // the cape's rubble is overgrown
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

  private build(L: number, kx: number, kz: number, reuse?: HTMLCanvasElement): HTMLCanvasElement {
    const S = CHUNK * L;
    const c = reuse ?? makeCanvas(S, S);
    const g = ctx2d(c);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    g.imageSmoothingEnabled = true;
    const x0 = kx * CHUNK;
    const z0 = kz * CHUNK;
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
    if (!this.scratch || this.scratch.width !== S) this.scratch = makeCanvas(S, S);
    const sc = this.scratch;
    const sg = ctx2d(sc);
    for (const layer of this.layers) {
      if (layer.off) continue;
      // any cell of this layer in (or next to) the chunk?
      let present = false;
      for (let z = z0 - 1; z <= z0 + CHUNK && !present; z++) for (let x = x0 - 1; x <= x0 + CHUNK; x++) if (this.cell(layer, x, z)) { present = true; break; }
      if (!present) continue;
      sg.globalCompositeOperation = 'source-over';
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
    // decoratives (skipped under buildings and on water / deposits; none on bare ground)
    for (let z = z0; z < z0 + CHUNK && z < this.h && !this.pal.bare; z++) {
      for (let x = x0; x < x0 + CHUNK && x < this.w; x++) {
        const i = z * this.w + x;
        if (this.water[i] || this.deposit[i] || this.occupied[i]) continue;
        const ground = this.forest[i] ? 'forest' : this.brush[i] ? 'brush' : this.layers[0]!.cells[i] ? 'beach' : 'meadow';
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
    return c;
  }

  /**
   * Draws the terrain for the view. `ox, oy` = screen position of world (0, 0); `s` = px per cell; `now` = render clock
   * (seconds) for the animated deposit sheens (omitted: no sheens).
   */
  draw(g: CanvasRenderingContext2D, ox: number, oy: number, s: number, vw: number, vh: number, buildBudget = 2, now?: number): void {
    this.clock++;
    let L: number = TERRAIN_LEVELS[TERRAIN_LEVELS.length - 1]!;
    for (const lv of TERRAIN_LEVELS) if (s <= lv + 1e-6) { L = lv; break; }
    const k = s / L;
    // open sea behind the map, only when the view reaches past its edge
    if (ox > 0 || oy > 0 || ox + this.w * s < vw || oy + this.h * s < vh) {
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
        if (ch) {
          ch.used = this.clock;
          g.drawImage(ch.c, dx, dy, size, sizeY);
        } else {
          // placeholder until the chunk is built: the chart picture, smoothed
          g.imageSmoothingEnabled = true;
          const cw = Math.min(CHUNK, this.w - kx * CHUNK);
          const chh = Math.min(CHUNK, this.h - kz * CHUNK);
          g.drawImage(this.chart, kx * CHUNK, kz * CHUNK, cw, chh, dx, dy, cw * s, chh * s);
        }
      }
    }
    if (now !== undefined && this.sheens.size > 0) {
      const still = reduceMotion();
      for (const layer of this.sheens.values()) if (layer.active) layer.draw(g, ox, oy, s, vw, vh, now, still);
    }
    this.evict();
  }

  /** Map view (below the sprite zoom range): the chart picture, crisp cells. */
  drawChart(g: CanvasRenderingContext2D, ox: number, oy: number, s: number, vw: number, vh: number): void {
    g.fillStyle = CHART.water;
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
