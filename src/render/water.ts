// Animated water (ART_DIRECTION 7.2 "animated normal-map ripple"): the pipeline's ripple normals are turned once into
// soft light textures (the ripple faces turned towards the key light, top-left; specular glints read as speckle).
// With sprites.json `_terrain.waterAnim` (16 looping frames of tiling normals, 64 texture px per cell) each frame
// cross-fades the current and next frame, plus a second copy rotated, larger and half a loop apart so the 4-cell tile
// does not read as a grid; with only the static `_terrain.waterNormal`, two copies drift in different directions and
// scales instead. The sheen is masked by a soft 1-px-per-cell water mask (shore water fades out so the foam band stays
// clean; the open sea outside the map is included). Cost: nothing when no water is in view, else a few fills over the
// visible water's bounding box at a quarter of the screen resolution and one smoothed upscale.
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

/** Turns RGB normals (XYZ, +Y up the screen) into a soft sheen: white-teal with alpha from the light facing. */
function sheen(px: Uint8ClampedArray): void {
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
    px[i] = 226;
    px[i + 1] = 242;
    px[i + 2] = 240;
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

  constructor(water: Uint8Array, readonly w: number, readonly h: number) {
    // distance to land (8-neighbour, capped at 3), outside the map is open sea
    const W = w + MARGIN * 2;
    const H = h + MARGIN * 2;
    const isW = (x: number, z: number) => {
      const mx = x - MARGIN;
      const mz = z - MARGIN;
      if (mx < 0 || mz < 0 || mx >= w || mz >= h) return true;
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
      const a = d === 0 ? 0 : d === 255 ? 1 : Math.max(0, Math.min(1, (d - 0.6) / 1.6));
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
      sheen(d.data);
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
    sheen(d.data);
    g.putImageData(d, 0, 0);
    this.hi = c;
    this.patA = undefined;
    this.patB = undefined;
  }

  /** Draws the shimmer over the water in view. (ox, oy) = screen px of world (0, 0); s = device px per cell. */
  draw(g: CanvasRenderingContext2D, ox: number, oy: number, s: number, W: number, H: number, now: number, zoomCss: number): void {
    if ((!this.hi && !this.anim) || this.strength <= 0) return;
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
    if (mx0 > 0) add(0, 0, mx0, H);
    if (my0 > 0) add(0, 0, W, my0);
    if (mx1 < W) add(mx1, 0, W, H);
    if (my1 < H) add(0, my1, W, H);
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
      const ft = Math.max(0, now) * this.anim.fps;
      const f0 = Math.floor(ft) % n;
      const f1 = (f0 + 1) % n;
      const t = ft - Math.floor(ft);
      const h = Math.floor(n / 2);
      const kA = sq / ANIM_TEX_PER_CELL;
      const kB = kA * 1.37;
      // A: the loop in place (a slow drift); B: rotated, larger, half a loop ahead, drifting the other way
      const layers: [number, number, DOMMatrix][] = [
        [f0, 0.6 * (1 - t), new DOMMatrix([kA, 0, 0, kA, wx + now * 2 * v, wy + now * 1 * v])],
        [f1, 0.6 * t, new DOMMatrix([kA, 0, 0, kA, wx + now * 2 * v, wy + now * 1 * v])],
        [(f0 + h) % n, 0.5 * (1 - t), new DOMMatrix([0, kB, -kB, 0, wx - now * 2 * v, wy + now * 3 * v])],
        [(f1 + h) % n, 0.5 * t, new DOMMatrix([0, kB, -kB, 0, wx - now * 2 * v, wy + now * 3 * v])],
      ];
      sg.globalCompositeOperation = 'copy';
      for (const [f, a, m] of layers) {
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
      // the layers drift slowly (texture px per second at 64 px per cell)
      const kB = k * 1.37;
      this.patA.setTransform(new DOMMatrix([k, 0, 0, k, wx + now * 7 * v, wy + now * 3 * v]));
      this.patB.setTransform(new DOMMatrix([0, kB, -kB, 0, wx - now * 5 * v, wy + now * 6 * v]));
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
    g.globalAlpha = this.strength * (0.16 + 0.18 * zf);
    const smooth = g.imageSmoothingEnabled;
    g.imageSmoothingEnabled = true;
    g.drawImage(sc, 0, 0, sw, sh, bx0, by0, sw / q, sh / q);
    g.imageSmoothingEnabled = smooth;
    g.globalAlpha = 1;
  }
}
