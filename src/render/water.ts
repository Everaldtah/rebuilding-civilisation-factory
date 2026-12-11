// Animated water (ART_DIRECTION 7.2 "animated normal-map ripple"): the pipeline's ripple normals are turned once into
// soft light textures (the ripple faces turned towards the key light, top-left; specular glints read as speckle).
// With sprites.json `_terrain.waterAnim` (16 looping frames of tiling normals) the normals are sampled by world
// position, cell (cx, cy) -> ((cx * 64) mod 256, (cy * 64) mod 256), in frame floor(t * fps) mod 16 cross-faded to the
// next (anim.ts waterFrames); a fainter second copy, rotated, larger and half a loop apart (also anchored to the
// world), keeps the 4-cell tile from reading as a grid. With only the static `_terrain.waterNormal`, two copies drift
// in different directions and scales instead. The sheen is masked by a soft 1-px-per-cell water mask: shore water
// fades out so the foam stays clean, shallow water lights at 0.6 and deep water at 0.35 (the pipeline's strengths);
// the open sea outside the map counts as deep. Reduce motion holds the water still. Cost: nothing when no water is in
// view, else a few fills over the visible water's bounding box at a quarter of the screen resolution and one upscale.
import { waterFrames, waterMatrix } from './anim';
import { reduceMotion } from './motion';
import { CHUNK } from './terrain';
import { P } from './projection';
import { ctx2d, makeCanvas } from './sprites';

const MARGIN = 72;
/** the sheen is built at this fraction of the screen resolution */
const WATER_RES = 0.25;
/** texture px of the normal map per cell (drawn at 4x: one 512 px tile spans 32 cells, ripples ~1 cell apart) */
const TEX_PER_CELL = P / 4;
/** texture px of the animated normals per cell (sprites.json `_terrain.waterAnim`: cell (cx, cy) -> (cx * 64) mod 256) */
const ANIM_TEX_PER_CELL = P;
/** sheen strength of deep water relative to shallow (`_terrain.waterAnim.use`: 0.6 shallow, 0.35 deep) */
const DEEP_K = 0.35 / 0.6;
/** sheen gain on shallow water over the zoom-dependent base alpha (deep water gets DEEP_K of it) */
const SHALLOW_GAIN = 1.35;

/** Water look per area (space part 2): Titan's still methane lakes lie inside land, ripple slowly and glint amber. */
export interface WaterLook {
  /** the area past the map edge is open sea (default true) */
  outside?: boolean;
  /** sheen colour (default white-teal 226, 242, 240) */
  rgb?: readonly [number, number, number];
  /** ripple speed (1 = the sea's) */
  speed?: number;
  /** sheen strength (default 1) */
  strength?: number;
}

/** Turns RGB normals (XYZ, +Y up the screen) into a soft sheen: white-teal with alpha from the light facing. */
function sheen(px: Uint8ClampedArray, rgb: readonly [number, number, number] = [226, 242, 240]): void {
  // light low from the upper left of the screen (+Y = up): ripple faces turned to it catch a soft sheen
  let lx = -0.6;
  let ly = 0.6;
  let lz = 0.5;
  const ll = Math.hypot(lx, ly, lz);
  lx /= ll; ly /= ll; lz /= ll;
  for (let i = 0; i < px.length; i += 4) {
    const nx = px[i]! / 127.5 - 1;
    const ny = px[i + 1]! / 127.5 - 1;
    const nz = px[i + 2]! / 127.5 - 1;
    const nl = Math.hypot(nx, ny, nz) || 1;
    const lit = (nx * lx + ny * ly + nz * lz) / nl;
    const a = Math.max(0, Math.min(1, (lit - 0.7) * 2.5));
    px[i] = rgb[0];
    px[i + 1] = rgb[1];
    px[i + 2] = rgb[2];
    px[i + 3] = Math.round(a * 255);
  }
}

export class WaterFx {
  private mask: HTMLCanvasElement;
  private hi: HTMLCanvasElement | undefined;
  private scratch: HTMLCanvasElement | undefined;
  private patA: CanvasPattern | undefined;
  private patB: CanvasPattern | undefined;
  private patOwner: CanvasRenderingContext2D | undefined;
  /** animated sheen frames (from `_terrain.waterAnim`) and their patterns on the scratch canvas */
  private anim: { frames: HTMLCanvasElement[]; fps: number } | undefined;
  private animPats: CanvasPattern[] = [];
  /** per 16-cell chunk: has water */
  private chunkWater: Uint8Array;
  private kw: number;
  private kh: number;
  /** strength 0..1 (1 = default look) */
  strength = 1;

  /** the open sea lies past the map edge */
  private readonly outside: boolean;
  private readonly rgb: readonly [number, number, number] | undefined;
  private readonly speed: number;

  constructor(water: Uint8Array, readonly w: number, readonly h: number, look?: WaterLook) {
    this.outside = look?.outside ?? true;
    this.rgb = look?.rgb;
    this.speed = look?.speed ?? 1;
    if (look?.strength !== undefined) this.strength = look.strength;
    // distance to land (8-neighbour, capped at 3), outside the map is open sea (unless the area has no sea round it)
    const W = w + MARGIN * 2;
    const H = h + MARGIN * 2;
    const outside = this.outside;
    const isW = (x: number, z: number) => {
      const mx = x - MARGIN;
      const mz = z - MARGIN;
      if (mx < 0 || mz < 0 || mx >= w || mz >= h) return outside;
      return water[mz * w + mx] === 1;
    };
    const dist = new Uint8Array(W * H);
    for (let z = 0; z < H; z++) for (let x = 0; x < W; x++) dist[z * W + x] = isW(x, z) ? 255 : 0;
    for (let pass = 1; pass <= 3; pass++) {
      for (let z = 0; z < H; z++) {
        for (let x = 0; x < W; x++) {
          const i = z * W + x;
          if (dist[i] !== 255) continue;
          let near = false;
          for (let dz = -1; dz <= 1 && !near; dz++) {
            for (let dx = -1; dx <= 1; dx++) {
              const xx = x + dx;
              const zz = z + dz;
              if (xx < 0 || zz < 0 || xx >= W || zz >= H) continue;
              if (dist[zz * W + xx] === pass - 1) { near = true; break; }
            }
          }
          if (near) dist[i] = pass;
        }
      }
    }
    this.mask = makeCanvas(W, H);
    const mg = ctx2d(this.mask);
    const img = mg.createImageData(W, H);
    for (let i = 0; i < W * H; i++) {
      const d = dist[i]!;
      // land 0, the shore cell faded (keeps the foam clean), shallow water full, deep water (3+ cells out, = the
      // terrain's deep layer) at DEEP_K
      const a = d === 0 ? 0 : d === 1 ? 0.25 : d === 2 ? 1 : DEEP_K;
      img.data[i * 4] = 255;
      img.data[i * 4 + 1] = 255;
      img.data[i * 4 + 2] = 255;
      img.data[i * 4 + 3] = Math.round(a * 255);
    }
    mg.putImageData(img, 0, 0);
    this.kw = Math.ceil(w / CHUNK);
    this.kh = Math.ceil(h / CHUNK);
    this.chunkWater = new Uint8Array(this.kw * this.kh);
    for (let z = 0; z < h; z++) for (let x = 0; x < w; x++) if (water[z * w + x]) this.chunkWater[Math.floor(z / CHUNK) * this.kw + Math.floor(x / CHUNK)] = 1;
  }

  get ready(): boolean {
    return this.hi !== undefined || this.anim !== undefined;
  }

  /** Builds the sheen frames from the pipeline's animated normals (`frames` tiles of `size` px, `cols` per row). */
  setAnim(img: HTMLImageElement, size: number, frames: number, cols: number, fps: number): void {
    const iw = img.naturalWidth;
    const ih = img.naturalHeight;
    if (!iw || !ih || size <= 0 || frames <= 0) return;
    const c = makeCanvas(iw, ih);
    const g = ctx2d(c);
    g.drawImage(img, 0, 0);
    const out: HTMLCanvasElement[] = [];
    const per = Math.max(1, cols || Math.floor(iw / size));
    for (let f = 0; f < frames; f++) {
      const x = (f % per) * size;
      const y = Math.floor(f / per) * size;
      if (x + size > iw || y + size > ih) break;
      const d = g.getImageData(x, y, size, size);
      sheen(d.data, this.rgb);
      const fc = makeCanvas(size, size);
      ctx2d(fc).putImageData(d, 0, 0);
      out.push(fc);
    }
    if (out.length === 0) return;
    this.anim = { frames: out, fps: fps || 8 };
    this.animPats = [];
  }

  /** Builds the glint texture from the pipeline's normal map (RGB = XYZ, +Y up the screen). */
  setNormal(img: HTMLImageElement): void {
    const n = img.naturalWidth;
    const m = img.naturalHeight;
    if (!n || !m) return;
    const c = makeCanvas(n, m);
    const g = ctx2d(c);
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, n, m);
    sheen(d.data, this.rgb);
    g.putImageData(d, 0, 0);
    this.hi = c;
    this.patA = undefined;
    this.patB = undefined;
  }

  /** Draws the shimmer over the water in view. (ox, oy) = screen px of world (0, 0); s = device px per cell. */
  draw(g: CanvasRenderingContext2D, ox: number, oy: number, s: number, W: number, H: number, clock: number, zoomCss: number): void {
    if ((!this.hi && !this.anim) || this.strength <= 0) return;
    const now = clock * this.speed;
    // the bounding box (screen px) of the water in view: chunks with water + whatever of the view lies off the map
    let bx0 = Infinity;
    let by0 = Infinity;
    let bx1 = -Infinity;
    let by1 = -Infinity;
    const add = (x0: number, y0: number, x1: number, y1: number) => {
      const a0 = Math.max(0, x0);
      const b0 = Math.max(0, y0);
      const a1 = Math.min(W, x1);
      const b1 = Math.min(H, y1);
      if (a1 <= a0 || b1 <= b0) return;
      bx0 = Math.min(bx0, a0);
      by0 = Math.min(by0, b0);
      bx1 = Math.max(bx1, a1);
      by1 = Math.max(by1, b1);
    };
    const mx0 = ox;
    const my0 = oy;
    const mx1 = ox + this.w * s;
    const my1 = oy + this.h * s;
    if (this.outside) {
      if (mx0 > 0) add(0, 0, mx0, H);
      if (my0 > 0) add(0, 0, W, my0);
      if (mx1 < W) add(mx1, 0, W, H);
      if (my1 < H) add(0, my1, W, H);
    }
    const cs = CHUNK * s;
    const kx0 = Math.max(0, Math.floor(-ox / cs));
    const kz0 = Math.max(0, Math.floor(-oy / cs));
    const kx1 = Math.min(this.kw - 1, Math.floor((W - ox) / cs));
    const kz1 = Math.min(this.kh - 1, Math.floor((H - oy) / cs));
    for (let kz = kz0; kz <= kz1; kz++) {
      for (let kx = kx0; kx <= kx1; kx++) {
        if (!this.chunkWater[kz * this.kw + kx]) continue;
        add(ox + kx * cs - s, oy + kz * cs - s, ox + (kx + 1) * cs + s, oy + (kz + 1) * cs + s);
      }
    }
    if (bx1 <= bx0 || by1 <= by0) return;
    bx0 = Math.floor(bx0);
    by0 = Math.floor(by0);
    const bw = Math.ceil(bx1) - bx0;
    const bh = Math.ceil(by1) - by0;
    // the sheen is soft: build it at a quarter of the resolution and let the upscale smooth it (16x fewer pixels to
    // fill; the full-resolution version cost ~45 ms per frame in software raster)
    const q = WATER_RES;
    const sw = Math.ceil(bw * q) + 1;
    const sh = Math.ceil(bh * q) + 1;
    if (!this.scratch || this.scratch.width < sw || this.scratch.height < sh) {
      this.scratch = makeCanvas(Math.max(sw, this.scratch?.width ?? 0), Math.max(sh, this.scratch?.height ?? 0));
      this.patA = undefined;
      this.patB = undefined;
    }
    const sc = this.scratch;
    const sg = ctx2d(sc);
    if (this.patOwner !== sg) {
      this.patA = undefined;
      this.patB = undefined;
      this.animPats = [];
      this.patOwner = sg;
    }
    const sq = s * q;
    // world (0, 0) in scratch px
    const wx = (ox - bx0) * q;
    const wy = (oy - by0) * q;
    const v = sq / P;
    const still = reduceMotion();
    if (this.anim) {
      const fr = this.anim.frames;
      const n = fr.length;
      if (this.animPats.length !== n) {
        this.animPats = [];
        for (const c of fr) {
          const pt = sg.createPattern(c, 'repeat');
          if (!pt) return;
          this.animPats.push(pt);
        }
      }
      const { f0, f1, mix } = waterFrames(now, this.anim.fps, n, still);
      const h = Math.floor(n / 2);
      const kB = (sq / ANIM_TEX_PER_CELL) * 1.37;
      // A: the pipeline's loop sampled by world position, cell (cx, cy) -> texel (cx * 64, cy * 64) mod 256;
      // B: fainter, rotated a quarter turn, 1.37x larger and half a loop ahead (breaks up the 4-cell repeat)
      const mA = new DOMMatrix(waterMatrix(wx, wy, sq, ANIM_TEX_PER_CELL));
      const mB = new DOMMatrix([0, kB, -kB, 0, wx, wy]);
      const layers: [number, number, DOMMatrix][] = [
        [f0, 0.62 * (1 - mix), mA],
        [f1, 0.62 * mix, mA],
        [(f0 + h) % n, 0.4 * (1 - mix), mB],
        [(f1 + h) % n, 0.4 * mix, mB],
      ];
      sg.globalCompositeOperation = 'copy';
      for (const [f, a, m] of layers) {
        if (a <= 0 && sg.globalCompositeOperation === 'lighter') continue;
        const pt = this.animPats[f]!;
        pt.setTransform(m);
        sg.globalAlpha = a;
        sg.fillStyle = pt;
        sg.fillRect(0, 0, sw, sh);
        sg.globalCompositeOperation = 'lighter';
      }
    } else {
      if (!this.patA || !this.patB) {
        this.patA = sg.createPattern(this.hi!, 'repeat') ?? undefined;
        this.patB = sg.createPattern(this.hi!, 'repeat') ?? undefined;
      }
      if (!this.patA || !this.patB) return;
      const k = sq / TEX_PER_CELL;
      // the layers drift slowly (texture px per second at 64 px per cell); still under reduce motion
      const tt = still ? 0 : now;
      const kB = k * 1.37;
      this.patA.setTransform(new DOMMatrix([k, 0, 0, k, wx + tt * 7 * v, wy + tt * 3 * v]));
      this.patB.setTransform(new DOMMatrix([0, kB, -kB, 0, wx - tt * 5 * v, wy + tt * 6 * v]));
      sg.globalCompositeOperation = 'copy';
      sg.globalAlpha = 0.6;
      sg.fillStyle = this.patA;
      sg.fillRect(0, 0, sw, sh);
      sg.globalCompositeOperation = 'lighter';
      sg.globalAlpha = 0.5;
      sg.fillStyle = this.patB;
      sg.fillRect(0, 0, sw, sh);
    }
    // mask: 1 px per cell, smoothed when scaled up; pixel centres land on cell centres
    sg.globalAlpha = 1;
    sg.globalCompositeOperation = 'destination-in';
    sg.imageSmoothingEnabled = true;
    sg.drawImage(this.mask, wx - MARGIN * sq, wy - MARGIN * sq, this.mask.width * sq, this.mask.height * sq);
    sg.globalCompositeOperation = 'source-over';
    // fainter when zoomed out (the ripples get busy at small scale)
    const zf = Math.max(0, Math.min(1, (zoomCss - 16) / 40));
    g.globalAlpha = Math.min(1, this.strength * (0.16 + 0.18 * zf) * SHALLOW_GAIN);
    const smooth = g.imageSmoothingEnabled;
    g.imageSmoothingEnabled = true;
    g.drawImage(sc, 0, 0, sw, sh, bx0, by0, sw / q, sh / q);
    g.imageSmoothingEnabled = smooth;
    g.globalAlpha = 1;
  }
}
