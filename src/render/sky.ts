// Skies (space part 2): what lies past an area's map edge and under its open void, the planets' geyser plumes, the
// cheap screen-space ambience (Client/WorldEnv buildFx: Mars dust, Venus acid haze, Titan drizzle, Pluto haze, Ceres
// and Miranda glints, the yard's solar wind) and the Dyson swarm round the Sun.
//
// Past the map edge of a planet the ground fades into the sky (terrain.ts drawSkirt); here: the sky colour, the stars
// of an airless world, the body hanging in its sky (Jupiter over Europa, Neptune over Triton ...), far away (parallax).
// Under the void cells (the chunks leave them transparent): Venus' pale yellow cloud sea far below, drifting, or the
// yard's open space with the Sun's glare and the swarm on its orbits. Both are built at a quarter of the screen
// resolution and upscaled once (one full-screen pass a frame); stars, glints and orbits are a few hundred small fills.
// Everything is a pure function of the render clock and the camera: no per-particle state.
import type { DysonView } from '../sim/dyson';

/** What the sky needs of the swarm (sim dysonView). */
export type SwarmView = Pick<DysonView, 'units' | 'max' | 'alloc' | 'complete'>;
import { hexRgb } from '../ui/tokens';
import { puffSprite } from './fx';
import { reduceMotion } from './motion';
import { fbm, hash3 } from './noise';
import { HEIGHT_PX, P } from './projection';
import { ctx2d, drawScaled, loopCell, makeCanvas, type Sprite, type SpriteStore } from './sprites';

/** A body in a world's sky (Planets `sky.inSky`). */
export interface SkyBody {
  name: string;
  /** hex, no # */
  color: string;
  /** angular size, degrees */
  size: number;
  /** cloud bands (Jupiter), light to dark */
  bands?: readonly string[];
  /** a storm spot (Jupiter's) */
  spot?: string;
  /** rings: Saturn's (flat) or Uranus' (seen edge-on, vertical) */
  rings?: 'flat' | 'vertical';
  /** behind the haze (Saturn from Titan): drawn faint */
  hidden?: boolean;
  /** white cloud swirls (Earth from the Moon) */
  clouds?: boolean;
  /** darker or lighter surface patches (maria, frost, tholins) */
  patches?: readonly string[];
  craters?: boolean;
  /** a polar cap */
  cap?: string;
  /** an atmosphere's lit rim */
  haze?: string;
  /** a star (the Sun): glows, no night side */
  star?: boolean;
}

/** An area's sky (areas.ts AREA_SKY). */
export interface SkyLook {
  /** the clear colour past the map edge (AREA_BACKDROP) */
  color: string;
  /** an atmosphere's tint near the ground (thick skies) */
  haze?: string;
  stars?: boolean;
  /** the Sun's angular size, degrees */
  sun?: number;
  body?: SkyBody;
  /** what the void cells show: Venus' cloud sea far below, or the yard's open space round the Sun */
  void?: 'clouds' | 'space';
  /** cloud sea colours: shadow, mid, light */
  clouds?: readonly [string, string, string];
  /** screen ambience (Regions WORLDS ambience) */
  ambience?: string;
  /** Mars: the dust storm's window (hazard periodic), the ambience thickens */
  storm?: { every: number; length: number };
  /** geyser / vapour plumes: positions as fractions of the map (Regions WORLDS plumes) */
  plumes?: readonly { x: number; z: number }[];
  plumeLook?: 'vapour' | 'geyser';
  /** plumes erupt for `length` s of every `every` s (Survival's vents hazard); none: always */
  plumeCycle?: { every: number; length: number };
}

const QUARTER = 0.25;
/** the yard: the Sun's centre as a fraction of the screen from its centre, with the camera over the map centre */
const SUN_AT: readonly [number, number] = [0.27, -0.2];
/** parallax of things far below / far away (fraction of the ground's motion) */
const SUN_PARALLAX = 0.06;
const BODY_PARALLAX = 0.08;
/** cells over which the hazy horizon clears to the zenith colour */
const HORIZON_CELLS = 7;
const STAR_PARALLAX = 0.03;
/** collectors drawn at the swarm's cap (units / max scales it) */
const MAX_GLINTS = 520;
const ORBITS = 9;

const hex = (c: string) => (c.startsWith('#') ? c : `#${c}`);

/** How much of a world's haze tints its sky at the horizon (the map edge); the zenith keeps the clear colour. */
const HORIZON_HAZE = 0.35;

/**
 * The sky's colour at the map edge (the horizon): the clear colour with the haze mixed in. The terrain's skirt fades
 * the ground into this, so the land meets the sky without a seam.
 */
export function skyHorizon(look: Pick<SkyLook, 'color' | 'haze'>): string {
  return look.haze ? mixHex(look.color, look.haze, HORIZON_HAZE) : hex(look.color);
}
const rgbOf = (c: string): [number, number, number] => hexRgb(hex(c));
const rgbaOf = (c: string, a: number) => {
  const [r, g, b] = rgbOf(c);
  return `rgba(${r},${g},${b},${a})`;
};

/** A soft tileable cloud texture (256 px), shadow / mid / light ramp from fractal noise. */
function cloudTexture(cols: readonly [string, string, string], seed: number, wisp: boolean): HTMLCanvasElement {
  const N = 256;
  const c = makeCanvas(N, N);
  const g = ctx2d(c);
  const img = g.createImageData(N, N);
  const [a, b, l] = cols.map(rgbOf) as unknown as [number[], number[], number[]];
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const n = fbm(x, y, N, wisp ? 3 : 4, 5, seed);
      const ridge = fbm(x, y, N, 6, 3, seed + 7);
      let col: number[];
      let alpha = 255;
      if (wisp) {
        // thin streaks of brighter cloud over the sea
        const t = Math.max(0, Math.min(1, (n * 0.7 + ridge * 0.5 - 0.62) * 3.2));
        col = l;
        alpha = Math.round(t * 200);
      } else {
        const t = Math.max(0, Math.min(1, n * 1.25 - 0.1));
        col = t < 0.5 ? a.map((v, i) => v + (b[i]! - v) * (t / 0.5)) : b.map((v, i) => v + (l[i]! - v) * ((t - 0.5) / 0.5));
        // billow tops catch the light from the upper left
        const lit = fbm(x - 3, y - 3, N, 4, 3, seed) - n;
        col = col.map((v) => v * (1 - lit * 0.9));
      }
      const i = (y * N + x) * 4;
      img.data[i] = Math.max(0, Math.min(255, col[0]!));
      img.data[i + 1] = Math.max(0, Math.min(255, col[1]!));
      img.data[i + 2] = Math.max(0, Math.min(255, col[2]!));
      img.data[i + 3] = alpha;
    }
  }
  g.putImageData(img, 0, 0);
  return c;
}

const CAT_COL = { energy: '#F5D27A', defense: '#EC8F7A', logistics: '#B2A0DC' } as const;

export class Sky {
  private scratch: HTMLCanvasElement | undefined;
  private cloudA: HTMLCanvasElement | undefined;
  private cloudB: HTMLCanvasElement | undefined;
  private patA: CanvasPattern | undefined;
  private patB: CanvasPattern | undefined;
  private patOwner: CanvasRenderingContext2D | undefined;
  private bodyCache: { key: string; c: HTMLCanvasElement } | undefined;
  /** the sprite store: the shipped skies (sky bodies, stars, the Sun, the swarm, the cloud sea) when listed */
  private store: SpriteStore | undefined;
  private starPat: { g: CanvasRenderingContext2D; src: CanvasImageSource; pat: CanvasPattern } | undefined;
  /** the cloud sea textures the patterns were made from (procedural or shipped) */
  private cloudSrc: [CanvasImageSource, CanvasImageSource] | undefined;

  constructor(readonly look: SkyLook | undefined, readonly w: number, readonly h: number, readonly edge: 'sea' | 'land' | 'void') {}

  /** Hands the sky the sprite store (call again whenever sprites load: lookups happen at draw time). */
  useSprites(store: SpriteStore): void {
    this.store = store;
  }

  private sp(id: string): Sprite | undefined {
    const s = this.store?.get(id);
    return s && !s.procedural ? s : undefined;
  }

  /** The view reaches past the map edge. */
  static outside(w: number, h: number, ox: number, oy: number, s: number, W: number, H: number): boolean {
    return ox > 0 || oy > 0 || ox + w * s < W || oy + h * s < H;
  }

  /**
   * The backdrop under the terrain: the void (every frame on a platform world) or the sky past the map edge. `dyson`:
   * the swarm to draw round the yard's Sun.
   */
  drawBack(g: CanvasRenderingContext2D, ox: number, oy: number, s: number, W: number, H: number, now: number, dpr: number,
    dyson?: SwarmView): void {
    const L = this.look;
    if (!L || this.edge === 'sea') return;
    if (this.edge === 'void') {
      if (L.void === 'clouds') this.drawClouds(g, ox, oy, s, W, H, now);
      else this.drawSpace(g, ox, oy, s, W, H, now, dpr, dyson);
      return;
    }
    if (!Sky.outside(this.w, this.h, ox, oy, s, W, H)) return;
    // the strips of the screen past the map edge
    const x0 = Math.max(0, Math.round(ox));
    const y0 = Math.max(0, Math.round(oy));
    const x1 = Math.min(W, Math.round(ox + this.w * s));
    const y1 = Math.min(H, Math.round(oy + this.h * s));
    g.save();
    g.beginPath();
    g.rect(0, 0, W, H);
    if (x1 > x0 && y1 > y0) g.rect(x1, y0, x0 - x1, y1 - y0); // a hole over the map (opposite winding)
    g.clip('evenodd');
    g.fillStyle = hex(L.color);
    g.fillRect(0, 0, W, H);
    if (L.haze) this.drawHorizon(g, ox, oy, s, W, H, skyHorizon(L));
    if (L.stars && !this.drawStarTile(g, ox, oy, s, W, H, dpr, L.haze ? 0.45 : 1)) this.drawStars(g, ox, oy, s, W, H, dpr, now, L.haze ? 0.45 : 1);
    if (dyson && dyson.units > 0) this.drawDistantSwarm(g, ox, oy, s, W, H, now, dpr, dyson);
    if (L.body && !L.body.hidden) this.drawBody(g, ox, oy, s, W, H, dpr);
    g.restore();
  }

  /**
   * The hazy horizon round the map: the horizon colour at the map edge, clearing to the zenith colour over HORIZON_CELLS
   * (four strips and four corner glows, only those on screen).
   */
  private drawHorizon(g: CanvasRenderingContext2D, ox: number, oy: number, s: number, W: number, H: number, c: string): void {
    const [r, gg, b] = hexRgb(c);
    const on = `rgba(${r},${gg},${b},1)`;
    const off = `rgba(${r},${gg},${b},0)`;
    const D = Math.min(Math.max(W, H) * 0.5, HORIZON_CELLS * s);
    const x0 = ox;
    const y0 = oy;
    const x1 = ox + this.w * s;
    const y1 = oy + this.h * s;
    const vis = (rx: number, ry: number, rw: number, rh: number) => rx < W && ry < H && rx + rw > 0 && ry + rh > 0;
    const strip = (ax: number, ay: number, bx: number, by: number, rx: number, ry: number, rw: number, rh: number) => {
      if (!vis(rx, ry, rw, rh)) return;
      const grd = g.createLinearGradient(ax, ay, bx, by);
      grd.addColorStop(0, on);
      grd.addColorStop(1, off);
      g.fillStyle = grd;
      g.fillRect(rx, ry, rw, rh);
    };
    strip(0, y0, 0, y0 - D, x0, y0 - D, x1 - x0, D);
    strip(0, y1, 0, y1 + D, x0, y1, x1 - x0, D);
    strip(x0, 0, x0 - D, 0, x0 - D, y0, D, y1 - y0);
    strip(x1, 0, x1 + D, 0, x1, y0, D, y1 - y0);
    for (const [cx, cy, sx, sy] of [[x0, y0, -1, -1], [x1, y0, 1, -1], [x0, y1, -1, 1], [x1, y1, 1, 1]] as const) {
      const rx = sx < 0 ? cx - D : cx;
      const ry = sy < 0 ? cy - D : cy;
      if (!vis(rx, ry, D, D)) continue;
      const grd = g.createRadialGradient(cx, cy, 0, cx, cy, D);
      grd.addColorStop(0, on);
      grd.addColorStop(1, off);
      g.fillStyle = grd;
      g.fillRect(rx, ry, D, D);
    }
  }

  /** Other worlds' skies: the swarm far off, a faint band of glints across the sky (brighter as it fills). */
  private drawDistantSwarm(g: CanvasRenderingContext2D, ox: number, oy: number, s: number, W: number, H: number, now: number, dpr: number,
    d: SwarmView): void {
    const fill = Math.min(1, d.units / Math.max(1, d.max));
    const t = reduceMotion() ? 0 : now;
    const cx = (W / 2 - ox) / s - this.w / 2;
    const cz = (H / 2 - oy) / s - this.h / 2;
    const x = W * 0.5 - cx * s * STAR_PARALLAX;
    const y = -H * 0.55 - cz * s * STAR_PARALLAX;
    const rx = W * 0.75;
    const ry = H * 0.95;
    const tilt = -0.12;
    g.strokeStyle = `rgba(245,210,122,${(0.06 + 0.12 * fill) * (this.look?.haze ? 0.5 : 1)})`;
    g.lineWidth = Math.max(1, 1.5 * dpr);
    g.beginPath();
    g.ellipse(x, y, rx, ry, tilt, 0, Math.PI);
    g.stroke();
    const n = Math.round(20 + 140 * fill);
    for (let i = 0; i < n; i++) {
      const a = hash3(i, 3, 88) * Math.PI + t * 0.004;
      const ex = Math.cos(a) * rx;
      const ey = Math.sin(a) * ry + (hash3(i, 4, 88) - 0.5) * 6 * dpr;
      const px = x + ex * Math.cos(tilt) - ey * Math.sin(tilt);
      const py = y + ex * Math.sin(tilt) + ey * Math.cos(tilt);
      if (px < 0 || py < 0 || px > W || py > H) continue;
      const tw = 0.5 + 0.5 * Math.sin(t * 1.9 + i * 2.3);
      g.fillStyle = `rgba(255,226,150,${0.25 + 0.55 * tw})`;
      g.fillRect(px, py, dpr, dpr);
    }
  }

  // ------------------------------------------------------------------------------------------------ the cloud sea
  private quarter(W: number, H: number): [HTMLCanvasElement, CanvasRenderingContext2D, number, number] {
    const sw = Math.ceil(W * QUARTER) + 2;
    const sh = Math.ceil(H * QUARTER) + 2;
    if (!this.scratch || this.scratch.width < sw || this.scratch.height < sh) {
      this.scratch = makeCanvas(Math.max(sw, this.scratch?.width ?? 0), Math.max(sh, this.scratch?.height ?? 0));
      this.patA = undefined;
      this.patB = undefined;
    }
    const sg = ctx2d(this.scratch);
    if (this.patOwner !== sg) {
      this.patA = undefined;
      this.patB = undefined;
      this.patOwner = sg;
    }
    return [this.scratch, sg, sw, sh];
  }

  private drawClouds(g: CanvasRenderingContext2D, ox: number, oy: number, s: number, W: number, H: number, now: number): void {
    const L = this.look!;
    const cols = L.clouds ?? ['#C9AE62', '#E6D28A', '#F6ECC2'];
    // the shipped cloud sea (billows + the wisps' alpha layer), else the procedural pair
    const cs = this.sp('cloud_sea');
    const wisps = cs ? this.store!.image(cs.e['wisps'] as string | undefined) : undefined;
    let A: CanvasImageSource;
    let B: CanvasImageSource;
    if (cs && wisps) {
      A = cs.sheet.src;
      B = wisps;
    } else {
      if (!this.cloudA) this.cloudA = cloudTexture(cols, 41, false);
      if (!this.cloudB) this.cloudB = cloudTexture(cols, 77, true);
      A = this.cloudA;
      B = this.cloudB;
    }
    const [sc, sg, sw, sh] = this.quarter(W, H);
    if (this.cloudSrc?.[0] !== A || this.cloudSrc[1] !== B) {
      this.cloudSrc = [A, B];
      this.patA = undefined;
      this.patB = undefined;
    }
    if (!this.patA) this.patA = sg.createPattern(A, 'repeat') ?? undefined;
    if (!this.patB) this.patB = sg.createPattern(B, 'repeat') ?? undefined;
    if (!this.patA || !this.patB) return;
    const texW = (img: CanvasImageSource) => (img as HTMLImageElement).naturalWidth || (img as HTMLCanvasElement).width || 256;
    const aw = texW(A);
    const bw = texW(B);
    const t = reduceMotion() ? 0 : now;
    // the camera centre in cells: the sea far below moves at a fraction of the ground (parallax) and drifts
    const cx = (W / 2 - ox) / s;
    const cz = (H / 2 - oy) / s;
    const layer = (pat: CanvasPattern, par: number, cells: number, drift: number, alpha: number, tw: number) => {
      const k = (cells * s * par * QUARTER) / tw; // texture px -> scratch px
      const tx = (sw / 2) - (cx * par + t * drift) * s * par * QUARTER;
      const ty = (sh / 2) - (cz * par + t * drift * 0.35) * s * par * QUARTER;
      pat.setTransform(new DOMMatrix([k, 0, 0, k, tx, ty]));
      sg.globalAlpha = alpha;
      sg.fillStyle = pat;
      sg.fillRect(0, 0, sw, sh);
    };
    sg.globalCompositeOperation = 'source-over';
    if (cs && wisps) {
      // the wisps drift over the billows at ~1.3 x their parallax
      layer(this.patA, 0.3, 26, 0.5, 1, aw);
      layer(this.patB, 0.39, 30, 0.9, 0.85, bw);
    } else {
      layer(this.patA, 0.3, 26, 0.5, 1, aw);
      layer(this.patB, 0.5, 34, 1.1, 0.7, bw);
    }
    sg.globalAlpha = 1;
    const smooth = g.imageSmoothingEnabled;
    g.imageSmoothingEnabled = true;
    g.drawImage(sc, 0, 0, sw, sh, 0, 0, sw / QUARTER, sh / QUARTER);
    g.imageSmoothingEnabled = smooth;
  }

  // ------------------------------------------------------------------------------------------------ the yard
  /** The Sun's centre and radius on screen (device px). */
  sunAt(ox: number, oy: number, s: number, W: number, H: number): [number, number, number] {
    const cx = (W / 2 - ox) / s - this.w / 2;
    const cz = (H / 2 - oy) / s - this.h / 2;
    const R = 0.19 * Math.min(W, H);
    return [W / 2 + SUN_AT[0] * W - cx * s * SUN_PARALLAX, H / 2 + SUN_AT[1] * H - cz * s * SUN_PARALLAX, R];
  }

  private drawSpace(g: CanvasRenderingContext2D, ox: number, oy: number, s: number, W: number, H: number, now: number, dpr: number,
    dyson?: SwarmView): void {
    const [sx, sy, R] = this.sunAt(ox, oy, s, W, H);
    const complete = dyson?.complete === true;
    // deep space and the Sun's glare, at a quarter of the resolution (soft), upscaled once
    const [sc, sg, sw, sh] = this.quarter(W, H);
    sg.globalCompositeOperation = 'source-over';
    sg.globalAlpha = 1;
    sg.fillStyle = '#05060A';
    sg.fillRect(0, 0, sw, sh);
    const qx = sx * QUARTER;
    const qy = sy * QUARTER;
    const qr = R * QUARTER;
    const k = complete ? 0.35 : 1;
    const disc = this.sp('sun_disc');
    const shipGlare = this.sp('sun_glare');
    // the wide, faint halo stays procedural (soft at a quarter of the resolution); the shipped glare adds the core
    const glare = sg.createRadialGradient(qx, qy, qr * 0.6, qx, qy, qr * 4.2);
    const hk = shipGlare && disc ? 0.45 * k : k;
    glare.addColorStop(0, `rgba(255,214,140,${0.85 * hk})`);
    glare.addColorStop(0.18, `rgba(240,160,70,${0.42 * hk})`);
    glare.addColorStop(0.5, `rgba(150,70,30,${0.16 * hk})`);
    glare.addColorStop(1, 'rgba(40,16,8,0)');
    sg.fillStyle = glare;
    sg.fillRect(0, 0, sw, sh);
    const smooth = g.imageSmoothingEnabled;
    g.imageSmoothingEnabled = true;
    g.drawImage(sc, 0, 0, sw, sh, 0, 0, sw / QUARTER, sh / QUARTER);
    g.imageSmoothingEnabled = smooth;
    if (!this.drawStarTile(g, ox, oy, s, W, H, dpr, 1)) this.drawStars(g, ox, oy, s, W, H, dpr, now, 1, [sx, sy, R * 2.2]);
    // the swarm behind the Sun, the Sun, the swarm in front
    const units = dyson ? Math.max(0, dyson.units) : 0;
    const fill = dyson && dyson.max > 0 ? Math.min(1, units / dyson.max) : 0;
    const t = reduceMotion() ? 0 : now;
    if (units > 0 && !complete) this.drawSwarm(g, sx, sy, R, now, dpr, fill, dyson!, -1);
    const shell = complete ? this.sp('dyson_shell') : undefined;
    if (shell) {
      // the finished shell replaces the disc; its glow is in the frame
      const [c, r] = loopCell(shell, t);
      drawScaled(g, shell, c, r, sx, sy, (R * 1.34) / ((shell.e['radiusPx'] as number | undefined) ?? shell.e.frameW / 2));
      return;
    }
    if (disc) {
      const [c, r] = loopCell(disc, t);
      drawScaled(g, disc, c, r, sx, sy, R / ((disc.e['radiusPx'] as number | undefined) ?? disc.e.frameW / 2));
      if (shipGlare) {
        // the core glare over the disc, additive: about 2.5 x the disc across
        g.globalCompositeOperation = 'lighter';
        g.globalAlpha = k;
        drawScaled(g, shipGlare, 0, 0, sx, sy, (5 * R) / shipGlare.e.frameW);
        g.globalAlpha = 1;
        g.globalCompositeOperation = 'source-over';
      }
    } else this.drawSun(g, sx, sy, R, now);
    if (complete) this.drawShell(g, sx, sy, R, now, dpr);
    else if (units > 0) this.drawSwarm(g, sx, sy, R, now, dpr, fill, dyson!, 1);
  }

  /**
   * The shipped star field (`stars_tile`, tileable, transparent) at the far sky's parallax, at alpha `k`; false while
   * it has not loaded (the procedural stars are drawn instead).
   */
  private drawStarTile(g: CanvasRenderingContext2D, ox: number, oy: number, s: number, W: number, H: number, dpr: number, k: number): boolean {
    const sp = this.sp('stars_tile');
    if (!sp) return false;
    if (this.starPat?.g !== g || this.starPat.src !== sp.sheet.src) {
      const pat = g.createPattern(sp.sheet.src, 'repeat');
      if (!pat) return false;
      this.starPat = { g, src: sp.sheet.src, pat };
    }
    const cx = (W / 2 - ox) / s;
    const cz = (H / 2 - oy) / s;
    const pat = this.starPat.pat;
    // whole device pixels: a translate-only pattern skips the filtered resample
    pat.setTransform(new DOMMatrix([dpr, 0, 0, dpr, Math.round(-cx * s * STAR_PARALLAX), Math.round(-cz * s * STAR_PARALLAX)]));
    g.globalAlpha = k;
    g.fillStyle = pat;
    g.fillRect(0, 0, W, H);
    g.globalAlpha = 1;
    return true;
  }

  private drawSun(g: CanvasRenderingContext2D, x: number, y: number, R: number, now: number): void {
    const t = reduceMotion() ? 0 : now;
    const disc = g.createRadialGradient(x - R * 0.2, y - R * 0.2, R * 0.05, x, y, R);
    disc.addColorStop(0, '#FFFBEA');
    disc.addColorStop(0.55, '#FFE6A6');
    disc.addColorStop(0.9, '#FFC164');
    disc.addColorStop(1, '#F29A3A');
    g.fillStyle = disc;
    g.beginPath();
    g.arc(x, y, R, 0, Math.PI * 2);
    g.fill();
    // granulation and a slow limb flicker
    g.fillStyle = 'rgba(232,140,50,0.10)';
    for (let i = 0; i < 26; i++) {
      const a = hash3(i, 3, 5) * Math.PI * 2;
      const d = Math.sqrt(hash3(i, 4, 5)) * R * 0.85;
      const r = R * (0.06 + hash3(i, 5, 5) * 0.08) * (1 + 0.15 * Math.sin(t * 0.7 + i));
      g.beginPath();
      g.arc(x + Math.cos(a) * d, y + Math.sin(a) * d, r, 0, Math.PI * 2);
      g.fill();
    }
    // prominences on the limb
    g.strokeStyle = 'rgba(255,140,60,0.55)';
    g.lineWidth = Math.max(1, R * 0.025);
    for (let i = 0; i < 5; i++) {
      const a = hash3(i, 8, 9) * Math.PI * 2 + t * 0.02;
      const h = R * (0.06 + 0.05 * Math.sin(t * 0.5 + i * 2));
      g.beginPath();
      g.arc(x + Math.cos(a) * R, y + Math.sin(a) * R, h, a - Math.PI / 2, a + Math.PI / 2);
      g.stroke();
    }
  }

  /** Collectors on their orbits (side -1: the half behind the Sun, 1: in front). */
  private drawSwarm(g: CanvasRenderingContext2D, x: number, y: number, R: number, now: number, dpr: number, fill: number, d: SwarmView,
    side: number): void {
    const t = reduceMotion() ? 0 : now;
    const flat = 0.34;
    const n = Math.max(8, Math.round(MAX_GLINTS * fill));
    // the orbits, faint, brighter as they fill
    if (side > 0) {
      g.lineWidth = Math.max(1, dpr);
      for (let o = 0; o < ORBITS; o++) {
        const r = R * (1.28 + o * 0.17);
        g.strokeStyle = `rgba(245,210,122,${0.07 + 0.14 * fill})`;
        g.save();
        g.translate(x, y);
        g.rotate(-0.18 + (o % 3) * 0.12);
        g.beginPath();
        g.ellipse(0, 0, r, r * flat, 0, 0, Math.PI * 2);
        g.stroke();
        g.restore();
      }
    }
    const tot = Math.max(1, d.alloc.energy + d.alloc.defense + d.alloc.logistics);
    const eCut = d.alloc.energy / tot;
    const dCut = eCut + d.alloc.defense / tot;
    const sz = Math.max(2, 2.6 * dpr);
    // the shipped collector (pixel art, 12 x 8: rows by category, frame 1 = the glint), drawn unsmoothed at whole scale
    const col = this.sp('dyson_collector');
    const smooth = g.imageSmoothingEnabled;
    const ck = Math.max(1, Math.round(dpr * 0.75));
    if (col) g.imageSmoothingEnabled = false;
    for (let i = 0; i < n; i++) {
      const o = i % ORBITS;
      const r = R * (1.28 + o * 0.17);
      const rot = -0.18 + (o % 3) * 0.12;
      const sp = 0.16 / Math.pow(r / R, 1.5);
      const a = hash3(i, 1, 71) * Math.PI * 2 + t * sp;
      const front = Math.sin(a) > 0;
      if ((side > 0) !== front) continue;
      const ex = Math.cos(a) * r;
      const ey = Math.sin(a) * r * flat;
      const px = x + ex * Math.cos(rot) - ey * Math.sin(rot);
      const py = y + ex * Math.sin(rot) + ey * Math.cos(rot);
      if (!front && Math.hypot(px - x, py - y) < R) continue; // hidden behind the disc
      const u = hash3(i, 2, 71);
      const cat = u < eCut ? 'energy' : u < dCut ? 'defense' : 'logistics';
      const tw = 0.55 + 0.45 * Math.sin(t * 2.3 + i * 1.7);
      if (col) {
        const glint = i % 12 === 0 && tw > 0.9 ? 1 : 0;
        const fw = col.e.frameW;
        const fh = col.e.frameH;
        g.globalAlpha = front ? 1 : 0.55;
        g.drawImage(col.sheet.src, glint * fw, (col.rowOf.get(cat) ?? 0) * fh, fw, fh, Math.round(px - (fw * ck) / 2),
          Math.round(py - (fh * ck) / 2), fw * ck, fh * ck);
        continue;
      }
      g.globalAlpha = (front ? 1 : 0.55) * tw;
      g.fillStyle = CAT_COL[cat];
      g.fillRect(px - sz / 2, py - sz / 2, sz, sz * 0.6);
      // one in a dozen panels catches the Sun
      if (i % 12 === 0 && tw > 0.9) {
        g.fillRect(px - sz * 2, py - 0.5, sz * 4, 1);
        g.fillRect(px - 0.5, py - sz * 1.6, 1, sz * 3.2);
      }
    }
    g.globalAlpha = 1;
    g.imageSmoothingEnabled = smooth;
  }

  /** The finished swarm: a shell of collectors round the Sun, its light leaking at the rim and between the panels. */
  private drawShell(g: CanvasRenderingContext2D, x: number, y: number, R: number, now: number, dpr: number): void {
    const t = reduceMotion() ? 0 : now;
    const S = R * 1.34;
    const rim = g.createRadialGradient(x, y, S * 0.9, x, y, S * 1.35);
    rim.addColorStop(0, 'rgba(255,200,110,0.55)');
    rim.addColorStop(1, 'rgba(255,140,60,0)');
    g.fillStyle = rim;
    g.beginPath();
    g.arc(x, y, S * 1.35, 0, Math.PI * 2);
    g.fill();
    const body = g.createRadialGradient(x - S * 0.3, y - S * 0.35, S * 0.1, x, y, S);
    body.addColorStop(0, '#6A4A22');
    body.addColorStop(0.7, '#2E2214');
    body.addColorStop(1, '#14100A');
    g.fillStyle = body;
    g.beginPath();
    g.arc(x, y, S, 0, Math.PI * 2);
    g.fill();
    // the lattice: latitudes and turning longitudes, lit by the trapped light
    g.save();
    g.beginPath();
    g.arc(x, y, S, 0, Math.PI * 2);
    g.clip();
    g.lineWidth = Math.max(1, 1.2 * dpr);
    g.strokeStyle = 'rgba(245,190,100,0.55)';
    for (let i = -5; i <= 5; i++) {
      const yy = y + (i / 6) * S;
      const rr = Math.sqrt(Math.max(0, 1 - (i / 6) ** 2)) * S;
      g.beginPath();
      g.ellipse(x, yy, rr, rr * 0.12, 0, 0, Math.PI * 2);
      g.stroke();
    }
    const spin = (t * 0.05) % (Math.PI / 6);
    for (let i = 0; i < 6; i++) {
      const a = spin + (i * Math.PI) / 6;
      const rx = Math.abs(Math.cos(a)) * S;
      g.beginPath();
      g.ellipse(x, y, Math.max(0.5, rx), S, 0, 0, Math.PI * 2);
      g.stroke();
    }
    // light between the panels
    for (let i = 0; i < 60; i++) {
      const a = hash3(i, 9, 31) * Math.PI * 2;
      const d = Math.sqrt(hash3(i, 10, 31)) * S * 0.95;
      const tw = 0.5 + 0.5 * Math.sin(t * 1.7 + i * 2.1);
      g.fillStyle = `rgba(255,226,160,${0.35 + 0.5 * tw})`;
      g.fillRect(x + Math.cos(a) * d - dpr, y + Math.sin(a) * d - dpr, 2 * dpr, 2 * dpr);
    }
    g.restore();
  }

  // ------------------------------------------------------------------------------------------------ stars and bodies
  /** Stars on a lattice fixed to the far sky (parallax), culled to the screen; `avoid`: a disc kept dark-free (the Sun). */
  private drawStars(g: CanvasRenderingContext2D, ox: number, oy: number, s: number, W: number, H: number, dpr: number, now: number,
    k: number, avoid?: [number, number, number]): void {
    const cell = 96 * dpr;
    const cx = (W / 2 - ox) / s;
    const cz = (H / 2 - oy) / s;
    const offX = -cx * s * STAR_PARALLAX;
    const offY = -cz * s * STAR_PARALLAX;
    const t = reduceMotion() ? 0 : now;
    const i0 = Math.floor(-offX / cell) - 1;
    const j0 = Math.floor(-offY / cell) - 1;
    for (let j = j0; j <= j0 + Math.ceil(H / cell) + 1; j++) {
      for (let i = i0; i <= i0 + Math.ceil(W / cell) + 1; i++) {
        for (let n = 0; n < 2; n++) {
          if (hash3(i, j, 600 + n) > 0.8) continue;
          const x = offX + (i + hash3(i, j, 610 + n)) * cell;
          const y = offY + (j + hash3(i, j, 620 + n)) * cell;
          if (x < 0 || y < 0 || x > W || y > H) continue;
          if (avoid && Math.hypot(x - avoid[0], y - avoid[1]) < avoid[2]) continue;
          const b = hash3(i, j, 630 + n);
          const tw = b > 0.85 ? 0.75 + 0.25 * Math.sin(t * 2 + i * 3 + j) : 1;
          g.fillStyle = `rgba(244,239,230,${(0.25 + b * 0.65) * tw * k})`;
          const sz = (b > 0.9 ? 2 : 1) * dpr;
          g.fillRect(x, y, sz, sz);
        }
      }
    }
  }

  /**
   * The body in the sky: it hangs in the band of sky past the map's north edge, right of centre, and drifts slowly as the
   * camera pans (BODY_PARALLAX across, and it sinks towards the horizon as more of the sky comes into view).
   */
  private drawBody(g: CanvasRenderingContext2D, ox: number, oy: number, s: number, W: number, H: number, dpr: number): void {
    const B = this.look!.body!;
    if (oy <= 0) return; // no northern sky in view
    const cx = (W / 2 - ox) / s - this.w / 2;
    const px = W * 0.7 - cx * s * BODY_PARALLAX;
    const py = Math.min(oy, H) * 0.42;
    const r = Math.max(14 * dpr, Math.min(H * 0.32, B.size * 9 * dpr));
    if (px + r * 2.6 < 0 || px - r * 2.6 > W || py + r * 2 < 0 || py - r * 2 > H) return;
    // the shipped body (sky_body_<name>, lit from the upper left): anchor = the planet's centre, scaled by radiusPx
    const sp = this.sp(`sky_body_${B.name.toLowerCase()}`);
    if (sp) {
      drawScaled(g, sp, 0, 0, px, py, r / ((sp.e['radiusPx'] as number | undefined) ?? sp.e.frameW / 2));
      return;
    }
    const key = `${B.name}:${Math.round(r)}`;
    if (this.bodyCache?.key !== key) this.bodyCache = { key, c: bodyCanvas(B, r) };
    const c = this.bodyCache.c;
    g.drawImage(c, Math.round(px - c.width / 2), Math.round(py - c.height / 2));
  }
}

function mixHex(a: string, b: string, t: number): string {
  const x = rgbOf(a);
  const y = rgbOf(b);
  return `#${x.map((v, i) => Math.round(v + (y[i]! - v) * t).toString(16).padStart(2, '0')).join('')}`;
}

/** A body in a sky as a canvas (disc lit from the upper left, bands, a spot, rings, cloud swirls). */
export function bodyCanvas(B: SkyBody, r: number): HTMLCanvasElement {
  const pad = B.rings ? r * 1.4 : r * 0.2;
  const size = Math.ceil(2 * (r + pad));
  const c = makeCanvas(size, size);
  paintBody(ctx2d(c), size / 2, size / 2, r, B);
  return c;
}

/**
 * Paints a body (a planet or moon) centred at (x, y), radius r: the disc in its colour with bands and a storm spot, cloud
 * swirls, darker patches, craters, a polar cap, rings behind and in front, an atmosphere's rim, the night side away from
 * the Sun (upper left); a star (the Sun) glows instead.
 */
export function paintBody(g: CanvasRenderingContext2D, x: number, y: number, r: number, B: SkyBody): void {
  const base = hex(B.color);
  if (B.star) {
    const glow = g.createRadialGradient(x, y, r * 0.8, x, y, r * 2.4);
    glow.addColorStop(0, 'rgba(255,214,140,0.55)');
    glow.addColorStop(1, 'rgba(255,140,60,0)');
    g.fillStyle = glow;
    g.beginPath();
    g.arc(x, y, r * 2.4, 0, Math.PI * 2);
    g.fill();
    const disc = g.createRadialGradient(x - r * 0.2, y - r * 0.2, r * 0.05, x, y, r);
    disc.addColorStop(0, '#FFFBEA');
    disc.addColorStop(0.6, '#FFE6A6');
    disc.addColorStop(1, '#F29A3A');
    g.fillStyle = disc;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
    return;
  }
  // the rings as a filled band between two ellipses (a thick stroke folds into a blob at the flat ellipse's tips),
  // the half behind the disc first, the half in front after it
  const ring = (front: boolean) => {
    if (!B.rings) return;
    const vert = B.rings === 'vertical';
    const out = r * (vert ? 1.95 : 2.2);
    const inn = r * (vert ? 1.84 : 1.42);
    const k = 0.22;
    g.save();
    g.translate(x, y);
    g.rotate(vert ? Math.PI / 2 - 0.12 : -0.32);
    g.beginPath();
    g.rect(-out - 2, front ? 0 : -out * k - 2, 2 * out + 4, out * k + 2);
    g.clip();
    g.beginPath();
    g.ellipse(0, 0, out, out * k, 0, 0, Math.PI * 2);
    g.ellipse(0, 0, inn, inn * k, 0, 0, Math.PI * 2);
    g.fillStyle = vert ? 'rgba(200,220,230,0.45)' : 'rgba(226,206,160,0.75)';
    g.fill('evenodd');
    if (!vert) {
      // the dark gap between the bright inner ring and the outer one
      const gap = r * 1.9;
      g.strokeStyle = 'rgba(20,16,10,0.45)';
      g.lineWidth = Math.max(1, r * 0.035);
      g.beginPath();
      g.ellipse(0, 0, gap, gap * k, 0, 0, Math.PI * 2);
      g.stroke();
    }
    g.restore();
  };
  ring(false);
  g.save();
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.clip();
  g.fillStyle = base;
  g.fillRect(x - r, y - r, 2 * r, 2 * r);
  if (B.bands?.length) {
    const n = B.bands.length;
    for (let i = 0; i < 9; i++) {
      g.fillStyle = hex(B.bands[i % n]!);
      const yy = y - r + (i / 9) * 2 * r;
      g.fillRect(x - r, yy, 2 * r, (2 * r) / 9 + 1);
    }
    if (B.spot) {
      g.fillStyle = hex(B.spot);
      g.beginPath();
      g.ellipse(x + r * 0.25, y + r * 0.28, r * 0.2, r * 0.11, 0, 0, Math.PI * 2);
      g.fill();
    }
  }
  if (B.patches?.length) {
    for (let i = 0; i < 7; i++) {
      g.fillStyle = hex(B.patches[i % B.patches.length]!);
      g.globalAlpha = 0.7;
      g.beginPath();
      g.ellipse(x + (hash3(i, 5, 19) - 0.5) * r * 1.5, y + (hash3(i, 6, 19) - 0.5) * r * 1.4, r * (0.18 + hash3(i, 7, 19) * 0.25),
        r * (0.1 + hash3(i, 8, 19) * 0.16), hash3(i, 9, 19) * 3, 0, Math.PI * 2);
      g.fill();
    }
    g.globalAlpha = 1;
  }
  if (B.craters) {
    for (let i = 0; i < 10; i++) {
      const cx = x + (hash3(i, 1, 4) - 0.5) * r * 1.5;
      const cy = y + (hash3(i, 2, 4) - 0.5) * r * 1.5;
      const cr = r * (0.05 + hash3(i, 3, 4) * 0.11);
      g.fillStyle = 'rgba(0,0,0,0.22)';
      g.beginPath();
      g.arc(cx, cy, cr, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = 'rgba(255,255,255,0.14)';
      g.beginPath();
      g.arc(cx + cr * 0.25, cy + cr * 0.25, cr * 0.7, 0, Math.PI * 2);
      g.fill();
    }
  }
  if (B.cap) {
    g.fillStyle = hex(B.cap);
    g.beginPath();
    g.ellipse(x, y - r * 0.92, r * 0.55, r * 0.2, 0, 0, Math.PI * 2);
    g.fill();
  }
  if (B.clouds) {
    g.fillStyle = 'rgba(244,246,250,0.55)';
    for (let i = 0; i < 9; i++) {
      g.beginPath();
      g.ellipse(x + (hash3(i, 1, 17) - 0.5) * r * 1.6, y + (hash3(i, 2, 17) - 0.5) * r * 1.6, r * 0.3, r * 0.1, hash3(i, 3, 17), 0, Math.PI * 2);
      g.fill();
    }
  }
  // the night side
  const sh = g.createRadialGradient(x - r * 0.45, y - r * 0.45, r * 0.2, x - r * 0.2, y - r * 0.2, r * 1.5);
  sh.addColorStop(0, 'rgba(255,255,255,0.18)');
  sh.addColorStop(0.45, 'rgba(0,0,0,0)');
  sh.addColorStop(1, 'rgba(0,0,0,0.78)');
  g.fillStyle = sh;
  g.fillRect(x - r, y - r, 2 * r, 2 * r);
  g.restore();
  if (B.haze) {
    g.strokeStyle = rgbaOf(B.haze, 0.45);
    g.lineWidth = Math.max(1, r * 0.06);
    g.beginPath();
    g.arc(x, y, r * 1.02, Math.PI * 0.75, Math.PI * 1.85);
    g.stroke();
  }
  ring(true);
}

// ------------------------------------------------------------------------------------------------ plumes
/** Plume particles per site. */
const PLUME_N = 22;

/**
 * Geyser and vapour plumes (Client/WorldEnv: Europa's water vapour, Triton's nitrogen geysers): a column rising from
 * each site, blown east at the top; a geyser erupts for its window of every cycle and only wisps between. `clock`: the
 * world clock in sim seconds (the vents hazard's cycle runs on it, so the eruption shows while the hazard bites).
 */
export function drawPlumes(g: CanvasRenderingContext2D, look: SkyLook | undefined, mapW: number, mapH: number, ox: number, oy: number,
  s: number, W: number, H: number, now: number, clock = now, store?: SpriteStore): number {
  if (!look?.plumes?.length) return 0;
  const geyser = look.plumeLook === 'geyser';
  const cyc = look.plumeCycle;
  const still = reduceMotion();
  const t = still ? 0 : now;
  const on = !cyc || (clock % cyc.every) < cyc.length;
  // the shipped column (plume_geyser / plume_vapour: 2 x 7 cells, anchor = the vent mouth) and Triton's vent mouths
  const real = (id: string) => {
    const sp = store?.get(id);
    return sp && !sp.procedural ? sp : undefined;
  };
  const column = real(geyser ? 'plume_geyser' : 'plume_vapour');
  if (column) {
    const mouth = geyser ? real('vent_mouth') : undefined;
    let n = 0;
    for (const p of look.plumes) {
      const bx = ox + p.x * mapW * s;
      const by = oy + p.z * mapH * s;
      if (bx < -4 * s || bx > W + 4 * s || by < -s || by - 7 * s > H) continue;
      if (mouth) mouth.sheet.draw(g, Math.floor(hash3(Math.round(p.x * 997), Math.round(p.z * 991), 5) * Math.max(1, mouth.e.frames)), 0,
        bx, by, mouth.e.anchorX, mouth.e.anchorY, s);
      // a geyser erupts for its window; between eruptions only a faint wisp shows
      g.globalAlpha = on ? 1 : 0.22;
      const [c, r] = loopCell(column, t + hash3(n, 3, 17) * 2);
      column.sheet.draw(g, c, r, bx, by, column.e.anchorX, column.e.anchorY, s);
      g.globalAlpha = 1;
      n++;
    }
    return n;
  }
  // a geyser: dark soot near the vent, the nitrogen column pale and lit higher up (it reads on ice and on dark ground)
  const img = puffSprite(geyser ? '#3C3636' : '#E2EEF8');
  const high = geyser ? puffSprite('#C8C0C2') : img;
  const hp = HEIGHT_PX * (s / P);
  let drawn = 0;
  for (const p of look.plumes) {
    const bx = ox + p.x * mapW * s;
    const by = oy + p.z * mapH * s;
    const top = (geyser ? 5.5 : 7) * hp;
    if (bx < -4 * s || bx > W + 6 * s || by < -s || by - top > H + s) continue;
    const n = on ? PLUME_N : 4;
    for (let i = 0; i < n; i++) {
      const age = ((t * (on ? 0.32 : 0.18) + i / n + hash3(i, 5, 91) * 0.05) % 1 + 1) % 1;
      const rise = on ? age : age * 0.25;
      const x = bx + Math.max(0, rise - 0.55) * 3.4 * s + (hash3(i, 6, 91) - 0.5) * 0.3 * s;
      const y = by - rise * top;
      const r = (0.25 + rise * (geyser ? 1.0 : 1.5)) * s * (on ? 1 : 0.6);
      g.globalAlpha = (1 - age) * (on ? (geyser ? 0.55 : 0.45) : 0.25);
      g.drawImage(rise > 0.3 ? high : img, x - r, y - r, r * 2, r * 2);
      drawn++;
    }
    // the vent mouth
    g.globalAlpha = 0.5;
    g.fillStyle = geyser ? '#141213' : 'rgba(170,200,220,0.6)';
    g.beginPath();
    g.ellipse(bx, by, 0.32 * s, 0.18 * s, 0, 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 1;
  return drawn;
}

// ------------------------------------------------------------------------------------------------ ambience
/** Screen ambience per kind: count, colour, size (px at dpr 1), speed (px/s), direction. */
const AMB: Record<string, { n: number; col: string; size: number; vx: number; vy: number; streak?: boolean; twinkle?: boolean; a: number }> = {
  dust: { n: 40, col: '#C47C4E', size: 3, vx: 34, vy: 6, a: 0.3 },
  acid: { n: 34, col: '#E8E28C', size: 2.5, vx: 10, vy: 3, a: 0.32 },
  drizzle: { n: 80, col: '#966E3C', size: 1, vx: 8, vy: 70, streak: true, a: 0.4 },
  haze: { n: 22, col: '#AAC4FF', size: 2, vx: 3, vy: 9, a: 0.35 },
  sparkle: { n: 12, col: '#F0F8FF', size: 2, vx: 0, vy: 0, twinkle: true, a: 0.9 },
  glints: { n: 12, col: '#F0F8FF', size: 2, vx: 0, vy: 0, twinkle: true, a: 0.9 },
  solar: { n: 28, col: '#FFD68C', size: 1, vx: 260, vy: 0, streak: true, a: 0.45 },
};

/**
 * Cheap screen-space particles for the world's ambience (thinned under reduce motion; Mars' storm thickens them while
 * the storm hazard runs on `clock`, the world clock in sim seconds).
 */
export function drawAmbience(g: CanvasRenderingContext2D, look: SkyLook | undefined, W: number, H: number, now: number, dpr: number,
  clock = now): number {
  const kind = look?.ambience;
  const A = kind ? AMB[kind] : undefined;
  if (!A) return 0;
  const still = reduceMotion();
  const storm = look!.storm && (clock % look!.storm.every) < look!.storm.length;
  const n = Math.round(A.n * (storm ? 4 : 1) * (still ? 0.25 : 1));
  const t = still ? 0 : now;
  g.fillStyle = A.col;
  g.strokeStyle = A.col;
  g.lineWidth = Math.max(1, dpr);
  const SW = W + 40 * dpr;
  const SH = H + 40 * dpr;
  for (let i = 0; i < n; i++) {
    const sx = hash3(i, 1, 301) * SW;
    const sy = hash3(i, 2, 301) * SH;
    const v = 0.6 + hash3(i, 3, 301) * 0.8;
    const x = (((sx + t * A.vx * v * dpr) % SW) + SW) % SW - 20 * dpr;
    const y = (((sy + t * A.vy * v * dpr + Math.sin(t * 0.7 + i) * 6 * dpr) % SH) + SH) % SH - 20 * dpr;
    let a = A.a;
    if (A.twinkle) {
      const ph = (t * 0.5 + hash3(i, 4, 301)) % 1;
      a *= Math.max(0, Math.sin(ph * Math.PI)) ** 4;
      if (a < 0.02) continue;
    }
    g.globalAlpha = a;
    if (A.streak) {
      const len = (A.vx > 100 ? 18 : 7) * dpr * v;
      const ang = Math.atan2(A.vy, A.vx);
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x - Math.cos(ang) * len, y - Math.sin(ang) * len);
      g.stroke();
    } else {
      const sz = A.size * dpr * v;
      g.fillRect(x, y, sz, sz);
      if (A.twinkle && a > 0.5) {
        g.fillRect(x - sz * 1.5, y + sz / 2 - 0.5, sz * 4, 1);
        g.fillRect(x + sz / 2 - 0.5, y - sz * 1.5, 1, sz * 4);
      }
    }
  }
  g.globalAlpha = 1;
  // the storm's dust veil
  if (storm && kind === 'dust') {
    g.fillStyle = 'rgba(176,96,58,0.14)';
    g.fillRect(0, 0, W, H);
  }
  return n;
}

/** Re-exported for tests: the collector count drawn for a swarm (0 without units; at least a handful once any fly). */
export function glintCount(units: number, max: number): number {
  if (units <= 0) return 0;
  return Math.max(8, Math.round(MAX_GLINTS * Math.min(1, units / Math.max(1, max))));
}
