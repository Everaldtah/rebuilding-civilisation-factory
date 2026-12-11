// The journeys (Client/Sailing, Client/Voyage): the Lodestar at sea, the nautical chart, and a rocket's countdown,
// launch and flight down the voyage lane. Drawn instead of the area map while the crew is aboard (renderer.draw).
//
// Sea: a top-down view centred on the ship. Land comes from the sim's own chart (sea.ts: the exported mask outside the
// region squares, each square's chart land inside), sampled into a local raster round the ship (12 studs per px) and
// drawn smoothed, so the coast is the one the ship actually runs aground on. The chart is the whole sea at 24 studs
// per px with the charted lanes, harbours (original-edition names: sea.json PORTS) and the course.
// Flight: the lane ahead in perspective (gates as rings, rocks), the destination growing at the end of the lane, the
// rocket from behind. The countdown and the first seconds of flight are the launch: the pad, vapour, ignition, the
// climb through a darkening sky and the smoke column left behind.
// The shipped voyage sheets (sprites.json voyage/: the Lodestar and its wake, every rocket side-on and from behind, the
// launch tower, gates, rocks, the destination bodies, the star field, the warp streaks) replace the procedural
// drawing wherever they have loaded; the procedural parts stay the fallback (the voyage/ folder loads on first use).
// Space part 2: every rocket tier has its own look (Defs/Space/Voyages ROCKETS: shell, glow and trim colours, scale,
// the drive: methalox bells, nuclear-thermal radiators, ion wings, magnetoplasma coils, fusion bells, the Warpship's
// ring and its streaking stars), the destination is the planet itself (Planets terrain and sky colours, with the giant
// planet behind its moon), and the launch stands on the world it leaves.
import { planets as planetsData, sea as seaData, voyages as voyagesData } from '../data/index';
import { chartLand, maskLand, regionList, regionNear } from '../sim/sea';
import type { Lane } from '../sim/voyage';
import { AMBER, CHART, FONT, SLATE, TERRAIN, TEXT } from '../ui/tokens';
import { AREA_PALETTES, AREA_SKY } from './areas';
import { haloText } from './procedural';
import { paintBody, type SkyBody } from './sky';
import { ctx2d, drawScaled, loopCell, makeCanvas, type Sprite, type SpriteStore } from './sprites';

/** the store the journey scenes draw their sheets from (set by drawJourney) */
let store: SpriteStore | undefined;
const jsp = (id: string): Sprite | undefined => {
  const sp = store?.get(id);
  return sp && !sp.procedural ? sp : undefined;
};
const num = (sp: Sprite, key: string, def: number): number => {
  const v = sp.e[key];
  return typeof v === 'number' && v > 0 ? v : def;
};
let starPat: { g: CanvasRenderingContext2D; src: CanvasImageSource; pat: CanvasPattern } | undefined;
/** The shipped star field tiled over the screen, shifted by (ox, oy) px; false while it has not loaded. */
function starTile(g: CanvasRenderingContext2D, W: number, H: number, ox: number, oy: number, dpr: number, alpha: number): boolean {
  const sp = jsp('stars_tile');
  if (!sp) return false;
  if (starPat?.g !== g || starPat.src !== sp.sheet.src) {
    const pat = g.createPattern(sp.sheet.src, 'repeat');
    if (!pat) return false;
    starPat = { g, src: sp.sheet.src, pat };
  }
  // whole device pixels: a translate-only pattern skips the filtered resample
  starPat.pat.setTransform(new DOMMatrix([dpr, 0, 0, dpr, Math.round(ox), Math.round(oy)]));
  g.globalAlpha = alpha;
  g.fillStyle = starPat.pat;
  g.fillRect(0, 0, W, H);
  g.globalAlpha = 1;
  return true;
}

export interface SeaDraw {
  kind: 'sea';
  x: number;
  z: number;
  /** radians, 0 = north (-Z), clockwise */
  heading: number;
  speed: number;
  maxSpeed: number;
  /** hull length, studs (ship spec) */
  length: number;
  order: number;
  orders: string[];
  rudder: number;
  latLon: string;
  /** degrees */
  compass: number;
  destName?: string;
  point?: string;
  dist?: number;
  course?: { x: number; z: number; name?: string }[];
  /** recent positions, oldest first (the wake) */
  wake: { x: number; z: number }[];
  /** regions with a charted route (fast sail) */
  sailed: Set<string>;
  /** the ship's sheet in a livery (render/looks.ts lookId), drawn once it is ready; default ship_lodestar */
  ship?: string;
}

export interface FlightDraw {
  kind: 'flight';
  phase: 'countdown' | 'flight' | 'arrived' | 'turned';
  name: string;
  fromPlanet: string;
  to: string;
  toName: string;
  hull: number;
  hullMax: number;
  gate: number;
  gates: number;
  d: number;
  length: number;
  x: number;
  y: number;
  yaw: number;
  pitch: number;
  wait: number;
  /** seconds since lift-off */
  t: number;
  lane?: Lane;
  shell: string;
  glow: string;
  trim: string;
  /** rocket tier (0 the hand-built moonship .. 6 the Warpship); default: looked up by `name` in ROCKETS */
  tier?: number;
  /** the Warpship's flight */
  warp?: boolean;
  /** size relative to the Pathfinder (ROCKETS scale) */
  scale?: number;
}

export type JourneyDraw = SeaDraw | FlightDraw;

interface RocketSpec { id: string; name: string; tier: number; scale?: number; warp?: boolean; drive?: string }
const ROCKET_SPECS: RocketSpec[] = [
  ...((voyagesData as unknown as { ROCKETS?: RocketSpec[] }).ROCKETS ?? []),
  ...((voyagesData as unknown as { MOONSHIP?: RocketSpec }).MOONSHIP ? [(voyagesData as unknown as { MOONSHIP: RocketSpec }).MOONSHIP] : []),
];

/** A flight's rocket: tier, scale and warp (from the frame, else ROCKETS by name). */
export function rocketLook(f: Pick<FlightDraw, 'name' | 'tier' | 'warp' | 'scale'>): { tier: number; scale: number; warp: boolean } {
  const spec = ROCKET_SPECS.find((r) => (f.tier !== undefined ? r.tier === f.tier : r.name === f.name));
  const tier = f.tier ?? spec?.tier ?? 1;
  const warp = f.warp ?? spec?.warp ?? tier >= 6;
  return { tier, scale: f.scale ?? spec?.scale ?? 1, warp };
}

/** The rocket's sheet id for its tier (voyages ROCKETS ids; tier 0 the moonship `firstlight`). */
export function rocketSheetId(f: Pick<FlightDraw, 'name' | 'tier' | 'warp' | 'scale'>, rear: boolean): string {
  const L = rocketLook(f);
  const id = ROCKET_SPECS.find((r) => r.tier === L.tier)?.id ?? (L.tier === 0 ? 'firstlight' : 'pathfinder');
  return `rocket_${id}${rear ? '_rear' : ''}`;
}

/** The destination body's sheet id: the area ids of the moons differ from their bodies (jupiter -> europa ...). */
export function bodySheetId(to: string): string {
  const moon: Record<string, string> = { jupiter: 'europa', saturn: 'titan', uranus: 'miranda', neptune: 'triton' };
  return `body_${moon[to] ?? to}`;
}

const hash = (a: number, b: number, s: number): number => {
  let h = (a * 374761393 + b * 668265263 + s * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Land at a sea point (the sim's rule without the chart bounds). */
function landAt(x: number, z: number): boolean {
  const r = regionNear(x, z, 0);
  return r ? chartLand(r, x, z) : maskLand(x, z);
}

/**
 * Chessboard distance (in px, capped) from every px to the nearest px of the other class (land / water): two
 * two-pass distance transforms, linear in the raster size.
 */
function edgeDist(land: Uint8Array, W: number, H: number, cap: number): Uint8Array {
  const dt = (src: number): Uint8Array => {
    const d = new Uint8Array(W * H).fill(cap);
    for (let i = 0; i < W * H; i++) if (land[i] === src) d[i] = 0;
    for (let j = 0; j < H; j++) {
      for (let i = 0; i < W; i++) {
        const k = j * W + i;
        let v = d[k]!;
        if (i > 0) v = Math.min(v, d[k - 1]! + 1);
        if (j > 0) {
          v = Math.min(v, d[k - W]! + 1);
          if (i > 0) v = Math.min(v, d[k - W - 1]! + 1);
          if (i < W - 1) v = Math.min(v, d[k - W + 1]! + 1);
        }
        d[k] = v;
      }
    }
    for (let j = H - 1; j >= 0; j--) {
      for (let i = W - 1; i >= 0; i--) {
        const k = j * W + i;
        let v = d[k]!;
        if (i < W - 1) v = Math.min(v, d[k + 1]! + 1);
        if (j < H - 1) {
          v = Math.min(v, d[k + W]! + 1);
          if (i < W - 1) v = Math.min(v, d[k + W + 1]! + 1);
          if (i > 0) v = Math.min(v, d[k + W - 1]! + 1);
        }
        d[k] = v;
      }
    }
    return d;
  };
  const toLand = dt(1);
  const toWater = dt(0);
  const out = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) out[i] = land[i] ? toWater[i]! : toLand[i]!;
  return out;
}

// ------------------------------------------------------------------------------------------------ the chart
const CHART_SPP = 24;
let chartCache: HTMLCanvasElement | undefined;

/** The whole sea, 24 studs per px, built once (about half a million samples). */
export function seaChart(): HTMLCanvasElement {
  if (chartCache) return chartCache;
  const B = seaData.BOUNDS;
  const W = Math.ceil((B.x1 - B.x0) / CHART_SPP);
  const H = Math.ceil((B.z1 - B.z0) / CHART_SPP);
  const c = makeCanvas(W, H);
  const g = ctx2d(c);
  const img = g.createImageData(W, H);
  const d = img.data;
  const land = new Uint8Array(W * H);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) land[j * W + i] = landAt(B.x0 + (i + 0.5) * CHART_SPP, B.z0 + (j + 0.5) * CHART_SPP) ? 1 : 0;
  const sea = rgb(CHART.water);
  const deep = rgb(CHART.deep);
  const meadow = rgb(CHART.meadow);
  const shore = rgb(CHART.beach);
  const ed = edgeDist(land, W, H, 9);
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      const k = j * W + i;
      const near = ed[k]! <= 3;
      const coast = ed[k]! <= 1;
      const c3 = land[k] ? (coast ? shore : meadow) : near ? sea : deep;
      d[k * 4] = c3[0];
      d[k * 4 + 1] = c3[1];
      d[k * 4 + 2] = c3[2];
      d[k * 4 + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  // graticule every 10 degrees is drawn by drawSeaChart (it scales); the lanes are drawn here
  g.lineCap = 'round';
  for (const lane of seaData.LANES) {
    g.strokeStyle = 'rgba(205,186,138,0.55)';
    g.setLineDash([4, 3]);
    g.lineWidth = 1.2;
    g.beginPath();
    lane.pts.forEach((p, i) => {
      const px = (p.x - B.x0) / CHART_SPP;
      const pz = (p.z - B.z0) / CHART_SPP;
      if (i === 0) g.moveTo(px, pz);
      else g.lineTo(px, pz);
    });
    g.stroke();
  }
  g.setLineDash([]);
  chartCache = c;
  return c;
}

/** The chart fitted into a rectangle, with harbours, region squares, the course and the ship. */
export function drawSeaChart(g: CanvasRenderingContext2D, rx: number, ry: number, rw: number, rh: number, dpr: number,
  ship?: { x: number; z: number; heading: number }, course?: { x: number; z: number }[], sailed?: Set<string>, labels = true,
  focus?: { x: number; z: number; span: number }): void {
  const B = seaData.BOUNDS;
  const c = seaChart();
  // whole chart fitted, or `span` studs across centred on a point
  const k = focus ? Math.max(rw, rh) / (focus.span / CHART_SPP) : Math.min(rw / c.width, rh / c.height);
  const ox = focus ? rx + rw / 2 - ((focus.x - B.x0) / CHART_SPP) * k : rx + (rw - c.width * k) / 2;
  const oy = focus ? ry + rh / 2 - ((focus.z - B.z0) / CHART_SPP) * k : ry + (rh - c.height * k) / 2;
  g.save();
  g.beginPath();
  g.rect(rx, ry, rw, rh);
  g.clip();
  const P = (x: number, z: number): [number, number] => [ox + ((x - B.x0) / CHART_SPP) * k, oy + ((z - B.z0) / CHART_SPP) * k];
  g.imageSmoothingEnabled = true;
  g.drawImage(c, ox, oy, c.width * k, c.height * k);
  g.strokeStyle = 'rgba(14,16,20,0.8)';
  g.lineWidth = 1 * dpr;
  g.strokeRect(ox, oy, c.width * k, c.height * k);
  // region squares
  for (const r of regionList()) {
    const [x0, z0] = P(r.offset[0] - r.half, r.offset[2] - r.half);
    const [x1, z1] = P(r.offset[0] + r.half, r.offset[2] + r.half);
    g.strokeStyle = sailed?.has(r.id) || r.id === 'japan' ? 'rgba(244,197,122,0.7)' : 'rgba(244,239,230,0.35)';
    g.setLineDash([3 * dpr, 2 * dpr]);
    g.strokeRect(x0, z0, x1 - x0, z1 - z0);
  }
  g.setLineDash([]);
  // the course
  if (ship && course && course.length) {
    g.strokeStyle = AMBER[400];
    g.lineWidth = 1.5 * dpr;
    g.beginPath();
    g.moveTo(...P(ship.x, ship.z));
    for (const p of course) g.lineTo(...P(p.x, p.z));
    g.stroke();
  }
  // harbours
  g.font = `600 ${11 * dpr}px ${FONT.head}`;
  g.textAlign = 'left';
  g.textBaseline = 'middle';
  for (const p of Object.values(seaData.PORTS)) {
    const [px, pz] = P(p.x, p.z);
    g.fillStyle = TEXT.strong;
    g.beginPath();
    g.arc(px, pz, 2.5 * dpr, 0, Math.PI * 2);
    g.fill();
    if (labels) haloText(g, p.name, px + 5 * dpr, pz, TEXT.strong, 'rgba(14,16,20,0.85)', 3 * dpr);
  }
  if (ship) {
    const [sx, sz] = P(ship.x, ship.z);
    g.translate(sx, sz);
    g.rotate(ship.heading);
    g.fillStyle = AMBER[300];
    g.strokeStyle = SLATE[950];
    g.lineWidth = 1 * dpr;
    g.beginPath();
    g.moveTo(0, -7 * dpr);
    g.lineTo(4.5 * dpr, 5 * dpr);
    g.lineTo(0, 3 * dpr);
    g.lineTo(-4.5 * dpr, 5 * dpr);
    g.closePath();
    g.fill();
    g.stroke();
  }
  g.restore();
}

// ------------------------------------------------------------------------------------------------ the sea round the ship
const LOCAL_SPP = 12;
const LOCAL_N = 320;
interface Local { cx: number; cz: number; c: HTMLCanvasElement }
let local: Local | undefined;

function localRaster(x: number, z: number): Local {
  const span = LOCAL_N * LOCAL_SPP;
  if (local && Math.abs(x - local.cx) < span * 0.25 && Math.abs(z - local.cz) < span * 0.25) return local;
  const cx = Math.round(x / 256) * 256;
  const cz = Math.round(z / 256) * 256;
  const c = local?.c ?? makeCanvas(LOCAL_N, LOCAL_N);
  const g = ctx2d(c);
  const img = g.createImageData(LOCAL_N, LOCAL_N);
  const d = img.data;
  const x0 = cx - span / 2;
  const z0 = cz - span / 2;
  const land = new Uint8Array(LOCAL_N * LOCAL_N);
  for (let j = 0; j < LOCAL_N; j++) for (let i = 0; i < LOCAL_N; i++) land[j * LOCAL_N + i] = landAt(x0 + (i + 0.5) * LOCAL_SPP, z0 + (j + 0.5) * LOCAL_SPP) ? 1 : 0;
  const ed = edgeDist(land, LOCAL_N, LOCAL_N, 9);
  // each region's own ground (its palette), the open coasts in the cape's
  const rn = regionNear(cx, cz, span);
  const pal = (rn && AREA_PALETTES[rn.id === 'japan' ? 'earth' : rn.id]) || AREA_PALETTES.earth!;
  for (let j = 0; j < LOCAL_N; j++) {
    for (let i = 0; i < LOCAL_N; i++) {
      const k = j * LOCAL_N + i;
      const edge = ed[k]!;
      let c3: [number, number, number];
      if (land[k]) {
        // broad woods and scrub from a smooth field fixed to the sea (no per-px noise)
        const wx = x0 + i * LOCAL_SPP;
        const wz = z0 + j * LOCAL_SPP;
        const v = Math.sin(wx * 0.004) + Math.sin(wz * 0.0037 + 1.3) + Math.sin((wx + wz) * 0.0023 + 0.7);
        c3 = rgb(edge <= 1 ? pal.beach[0] : v > 0.9 ? pal.forest[0] : v > 0.35 ? pal.brush[0] : pal.meadow[0]);
      } else {
        const a = rgb(TERRAIN.shallow[0]);
        const b = rgb(TERRAIN.deep[1]);
        const f = Math.min(1, (edge - 1) / 7);
        c3 = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
      }
      d[k * 4] = c3[0];
      d[k * 4 + 1] = c3[1];
      d[k * 4 + 2] = c3[2];
      d[k * 4 + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  local = { cx, cz, c };
  return local;
}

/** The Lodestar from above: a three-masted hull, bow up (heading 0). Length l px. */
function drawShip(g: CanvasRenderingContext2D, l: number, speedFrac: number, now: number): void {
  const b = l * 0.27;
  // hull
  g.fillStyle = '#4A3526';
  g.strokeStyle = '#21170F';
  g.lineWidth = Math.max(1, l * 0.02);
  g.beginPath();
  g.moveTo(0, -l / 2);
  g.quadraticCurveTo(b * 0.62, -l * 0.28, b / 2, l * 0.1);
  g.lineTo(b * 0.42, l / 2);
  g.lineTo(-b * 0.42, l / 2);
  g.lineTo(-b / 2, l * 0.1);
  g.quadraticCurveTo(-b * 0.62, -l * 0.28, 0, -l / 2);
  g.closePath();
  g.fill();
  g.stroke();
  // deck planks
  g.fillStyle = '#9C7A52';
  g.beginPath();
  g.moveTo(0, -l * 0.42);
  g.quadraticCurveTo(b * 0.48, -l * 0.25, b * 0.38, l * 0.1);
  g.lineTo(b * 0.32, l * 0.45);
  g.lineTo(-b * 0.32, l * 0.45);
  g.lineTo(-b * 0.38, l * 0.1);
  g.quadraticCurveTo(-b * 0.48, -l * 0.25, 0, -l * 0.42);
  g.fill();
  g.strokeStyle = 'rgba(60,40,22,0.45)';
  g.lineWidth = Math.max(0.5, l * 0.008);
  for (let i = -2; i <= 2; i++) {
    g.beginPath();
    g.moveTo(i * b * 0.12, -l * 0.3);
    g.lineTo(i * b * 0.12, l * 0.42);
    g.stroke();
  }
  // sails (filled by the wind of the telegraph): three yards across the hull
  const fill = 0.35 + 0.65 * speedFrac;
  for (const [y, w] of [[-0.22, 1.25], [0.02, 1.45], [0.25, 1.15]] as const) {
    const sw = b * w;
    const belly = l * 0.06 * fill * (1 + 0.08 * Math.sin(now * 2 + y * 9));
    g.fillStyle = '#E8E0CC';
    g.strokeStyle = '#9A8F78';
    g.lineWidth = Math.max(1, l * 0.012);
    g.beginPath();
    g.moveTo(-sw / 2, l * y);
    g.quadraticCurveTo(0, l * y - belly * 2.2, sw / 2, l * y);
    g.lineTo(sw / 2, l * y + l * 0.025);
    g.quadraticCurveTo(0, l * y - belly * 1.4, -sw / 2, l * y + l * 0.025);
    g.closePath();
    g.fill();
    g.stroke();
    g.fillStyle = '#3A2A1C';
    g.beginPath();
    g.arc(0, l * y + l * 0.02, Math.max(1.5, l * 0.025), 0, Math.PI * 2);
    g.fill();
  }
  // the Dawnhold pennant at the stern
  g.fillStyle = AMBER[500];
  g.beginPath();
  g.moveTo(0, l * 0.44);
  g.lineTo(l * 0.08, l * 0.5 + Math.sin(now * 5) * l * 0.01);
  g.lineTo(0, l * 0.5);
  g.fill();
}

function panel(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, dpr: number): void {
  g.fillStyle = 'rgba(20,23,28,0.86)';
  g.strokeStyle = 'rgba(244,239,230,0.12)';
  g.lineWidth = dpr;
  g.beginPath();
  g.roundRect(x, y, w, h, 6 * dpr);
  g.fill();
  g.stroke();
}

export function drawSeaScene(g: CanvasRenderingContext2D, W: number, H: number, dpr: number, s: SeaDraw, now: number): void {
  // view: about 1500 studs across at 1920 css px, at least 900
  const k = Math.max(W / Math.max(900, 1500 * (W / dpr / 1920)), 0.35 * dpr);
  const L = localRaster(s.x, s.z);
  const span = LOCAL_N * LOCAL_SPP;
  g.fillStyle = TERRAIN.deep[1];
  g.fillRect(0, 0, W, H);
  g.save();
  g.translate(W / 2, H / 2);
  g.scale(k, k);
  g.translate(-s.x, -s.z);
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.drawImage(L.c, L.cx - span / 2, L.cz - span / 2, span, span);
  // swell: short crests fixed to the sea (scroll under the ship), drifting slowly
  const cell = 90;
  const vx0 = s.x - W / 2 / k;
  const vz0 = s.z - H / 2 / k;
  g.strokeStyle = 'rgba(207,224,218,0.16)';
  g.lineWidth = 2 / k * dpr;
  g.lineCap = 'round';
  g.beginPath();
  for (let cz = Math.floor(vz0 / cell); cz <= Math.ceil((vz0 + H / k) / cell); cz++) {
    for (let cx = Math.floor(vx0 / cell); cx <= Math.ceil((vx0 + W / k) / cell); cx++) {
      const hx = hash(cx, cz, 7);
      const px = cx * cell + hx * cell;
      const pz = cz * cell + hash(cx, cz, 8) * cell + Math.sin(now * 0.6 + hx * 6) * 6;
      if (landAt(px, pz)) continue;
      const len = 14 + hash(cx, cz, 9) * 22;
      g.moveTo(px - len / 2, pz);
      g.quadraticCurveTo(px, pz - 4, px + len / 2, pz);
    }
  }
  g.stroke();
  // wake: a widening, fading V behind the ship (the shipped ship_wake strip is drawn with the ship instead)
  const wakeSheet = jsp('ship_wake') && jsp('ship_lodestar') ? jsp('ship_wake') : undefined;
  if (!wakeSheet && s.wake.length > 1) {
    for (let i = 1; i < s.wake.length; i++) {
      const a = s.wake[i - 1]!;
      const b = s.wake[i]!;
      const age = (s.wake.length - i) / s.wake.length;
      g.lineCap = 'butt';
      g.strokeStyle = `rgba(232,238,236,${0.3 * (1 - age)})`;
      g.lineWidth = (5 + age * 22) * (0.4 + 0.6 * Math.min(1, s.speed / s.maxSpeed));
      g.beginPath();
      g.moveTo(a.x, a.z);
      g.lineTo(b.x, b.z);
      g.stroke();
    }
  }
  // the course ahead
  if (s.course?.length) {
    g.strokeStyle = 'rgba(239,180,88,0.85)';
    g.lineWidth = 3 / k * dpr;
    g.setLineDash([10 / k * dpr, 8 / k * dpr]);
    g.beginPath();
    g.moveTo(s.x, s.z);
    for (const p of s.course) g.lineTo(p.x, p.z);
    g.stroke();
    g.setLineDash([]);
    const n = s.course[0]!;
    g.fillStyle = AMBER[300];
    g.beginPath();
    g.arc(n.x, n.z, 6 / k * dpr, 0, Math.PI * 2);
    g.fill();
  }
  // harbour names in view
  g.font = `600 ${13 / k * dpr}px ${FONT.head}`;
  g.textAlign = 'center';
  g.textBaseline = 'bottom';
  for (const p of Object.values(seaData.PORTS)) {
    if (Math.abs(p.x - s.x) > W / k || Math.abs(p.z - s.z) > H / k) continue;
    g.fillStyle = TEXT.strong;
    g.beginPath();
    g.arc(p.x, p.z, 5 / k * dpr, 0, Math.PI * 2);
    g.fill();
    haloText(g, p.name, p.x, p.z - 8 / k * dpr, TEXT.strong, 'rgba(14,16,20,0.85)', 4 / k * dpr);
  }
  g.restore();
  // the ship at the centre (at least 72 css px long so it reads)
  g.save();
  g.translate(W / 2, H / 2);
  g.rotate(s.heading);
  const shipL = Math.max(96 * dpr, s.length * k);
  const speedFrac = Math.min(1, Math.abs(s.speed) / s.maxSpeed);
  const ship = (s.ship ? jsp(s.ship) : undefined) ?? jsp('ship_lodestar');
  if (ship && wakeSheet) drawWake(g, wakeSheet, shipL / num(ship, 'hullPx', 268.8), shipL, speedFrac, s.speed * k, now);
  g.fillStyle = 'rgba(10,20,26,0.35)';
  g.beginPath();
  g.ellipse(shipL * 0.05, shipL * 0.06, shipL * 0.16, shipL * 0.5, 0, 0, Math.PI * 2);
  g.fill();
  if (ship) {
    // the Lodestar (top-down, bow up, anchor = hull centre): sails by the telegraph order, the ensign fluttering
    const order = (s.orders[s.order] ?? '').toLowerCase();
    const rowName = /astern|stop/.test(order) ? 'furled' : /full/.test(order) ? 'full' : order ? 'half'
      : speedFrac < 0.05 ? 'furled' : speedFrac < 0.75 ? 'half' : 'full';
    const [c, r] = loopCell(ship, now, ship.rowOf.get(rowName) ?? 0);
    drawScaled(g, ship, c, r, 0, 0, shipL / num(ship, 'hullPx', 268.8));
  } else drawShip(g, shipL, speedFrac, now);
  g.restore();
  drawSeaHud(g, W, H, dpr, s);
}

/**
 * The shipped wake (ship_wake: a strip tiling along y, its top edge at the stern) in the ship's frame (bow at -y): about
 * 1.2 x the beam wide, three strips aft fading out, scrolling aft with the speed, alpha by speed.
 */
function drawWake(g: CanvasRenderingContext2D, sp: Sprite, k: number, shipL: number, speedFrac: number, pxPerSec: number, now: number): void {
  if (speedFrac < 0.02) return;
  const kx = (k * 87) / sp.e.frameW;
  const stripH = sp.e.frameH * kx;
  const stern = shipL / 2 - shipL * 0.04;
  const scroll = (((now * Math.abs(pxPerSec)) % stripH) + stripH) % stripH;
  const [c, r] = loopCell(sp, now);
  g.save();
  g.beginPath();
  g.rect(-sp.e.frameW * kx, stern, sp.e.frameW * kx * 2, stripH * 3);
  g.clip();
  for (let i = -1; i < 3; i++) {
    const top = stern + i * stripH + scroll;
    const mid = top + stripH / 2 - stern;
    const a = speedFrac * Math.max(0, 1 - mid / (stripH * 3));
    if (a <= 0.01) continue;
    g.globalAlpha = a;
    sp.sheet.draw(g, c, r, 0, top, sp.e.anchorX, sp.e.anchorY, kx * sp.sheet.ppc);
  }
  g.restore();
}

function drawSeaHud(g: CanvasRenderingContext2D, W: number, H: number, dpr: number, s: SeaDraw): void {
  const u = dpr;
  // compass ribbon (top centre)
  const cw = 360 * u;
  const cx = W / 2 - cw / 2;
  const cy = 16 * u;
  panel(g, cx, cy, cw, 44 * u, u);
  g.save();
  g.beginPath();
  g.rect(cx, cy, cw, 44 * u);
  g.clip();
  const pts = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (let a = -90; a <= 90; a += 5) {
    const deg = Math.round(s.compass + a);
    const x = W / 2 + a * 2 * u;
    const dd = ((deg % 360) + 360) % 360;
    if (dd % 45 === 0) {
      g.fillStyle = dd === 0 ? AMBER[300] : TEXT.strong;
      g.font = `600 ${13 * u}px ${FONT.head}`;
      g.fillText(pts[dd / 45]!, x, cy + 15 * u);
    } else {
      g.fillStyle = TEXT.faint;
      g.fillRect(x - 0.5 * u, cy + 10 * u, u, (dd % 15 === 0 ? 8 : 4) * u);
    }
  }
  g.restore();
  g.fillStyle = AMBER[400];
  g.beginPath();
  g.moveTo(W / 2, cy + 44 * u);
  g.lineTo(W / 2 - 6 * u, cy + 36 * u);
  g.lineTo(W / 2 + 6 * u, cy + 36 * u);
  g.fill();
  g.font = `500 ${13 * u}px ${FONT.num}`;
  g.fillStyle = TEXT.body;
  g.fillText(`${String(Math.round(s.compass) % 360).padStart(3, '0')}°  ${s.latLon}`, W / 2, cy + 32 * u);
  // telegraph + speed (right column, below the minimap)
  const tx = W - 236 * u;
  const th = (40 + s.orders.length * 22) * u;
  const ty = 312 * u;
  panel(g, tx, ty, 220 * u, th, u);
  g.textAlign = 'left';
  g.font = `600 ${14 * u}px ${FONT.head}`;
  g.fillStyle = TEXT.strong;
  g.fillText('Telegraph', tx + 12 * u, ty + 16 * u);
  g.font = `500 ${13 * u}px ${FONT.num}`;
  g.textAlign = 'right';
  g.fillStyle = TEXT.body;
  g.fillText(`${Math.round(Math.abs(s.speed))} studs/s`, tx + 208 * u, ty + 16 * u);
  g.textAlign = 'left';
  for (let i = s.orders.length - 1; i >= 0; i--) {
    const y = ty + 40 * u + (s.orders.length - 1 - i) * 22 * u;
    const on = i === s.order;
    if (on) {
      g.fillStyle = 'rgba(232,163,61,0.22)';
      g.fillRect(tx + 6 * u, y - 10 * u, 208 * u, 20 * u);
    }
    g.fillStyle = on ? AMBER[300] : TEXT.muted;
    g.font = `${on ? 600 : 400} ${13 * u}px ${FONT.ui}`;
    g.fillText(s.orders[i]!, tx + 14 * u, y);
  }
  // rudder
  g.fillStyle = TEXT.faint;
  g.fillRect(tx + 120 * u, ty + th - 14 * u, 80 * u, 2 * u);
  g.fillStyle = s.rudder ? AMBER[300] : TEXT.muted;
  g.beginPath();
  g.arc(tx + 160 * u + s.rudder * 36 * u, ty + th - 13 * u, 5 * u, 0, Math.PI * 2);
  g.fill();
  // destination (top centre, below the compass)
  const line = s.destName
    ? `Bound for ${s.destName}${s.point ? ` · steer ${s.point}` : ''}${s.dist !== undefined ? ` · ${(s.dist / 1000).toFixed(1)} k studs` : ''}`
    : 'No course set: steer by hand, or open Travel (J) to set one';
  g.font = `500 ${14 * u}px ${FONT.ui}`;
  const lw = g.measureText(line).width + 32 * u;
  panel(g, W / 2 - lw / 2, 68 * u, lw, 32 * u, u);
  g.textAlign = 'center';
  g.fillStyle = TEXT.strong;
  g.fillText(line, W / 2, 84 * u);
  g.font = `400 ${12 * u}px ${FONT.ui}`;
  haloText(g, 'W S telegraph   A D rudder   J travel and chart', W / 2, 114 * u, TEXT.muted);
}

// ------------------------------------------------------------------------------------------------ flight
const STARS: [number, number, number][] = [];
for (let i = 0; i < 260; i++) STARS.push([hash(i, 1, 11), hash(i, 2, 11), hash(i, 3, 11)]);

function hex6(c: string): string {
  return c.startsWith('#') ? c : `#${c}`;
}

/** A rocket seen side-on (launch), drawn for its tier (rocketLook). */
function drawRocketSide(g: CanvasRenderingContext2D, x: number, y: number, h0: number, f: FlightDraw, flame: number, now: number): void {
  const L = rocketLook(f);
  const tier = L.tier;
  const h = h0 * Math.min(1.5, L.scale);
  const sp = jsp(rocketSheetId(f, false));
  if (sp) {
    // the tier's sheet (anchor = the feet, every tier ~bodyPx tall): pad before ignition, ignite on the pad, climb
    // after (the Warpship spins its ring up late in the climb); the plumes are in the frames
    const row = flame <= 0 ? 'pad' : f.phase === 'countdown' || f.t < 0.8 ? 'ignite' : L.warp && f.t > 2.2 && sp.rowOf.has('warp') ? 'warp' : 'climb';
    const [c, r] = loopCell(sp, now, sp.rowOf.get(row) ?? 0);
    drawScaled(g, sp, c, r, x, y, h / num(sp, 'bodyPx', 400));
    return;
  }
  const w = h * (L.warp ? 0.2 : tier === 3 ? 0.17 : tier === 5 ? 0.26 : tier === 0 ? 0.26 : 0.22);
  const glowC = hex6(f.glow);
  // the exhaust: methalox flame, a clear nuclear-thermal jet, a thin ion beam, a violet plasma, a long fusion torch
  if (flame > 0) {
    const long = tier === 3 ? 1.6 : tier === 5 ? 1.4 : L.warp ? 0.6 : 1;
    const thin = tier === 3 ? 0.18 : tier === 2 || tier === 4 ? 0.26 : 0.35;
    const fl = h * (0.35 + 0.5 * flame) * long * (1 + 0.08 * Math.sin(now * 40));
    const bells = tier === 5 ? [-0.3, 0, 0.3] : [0];
    for (const bx of bells) {
      const grd = g.createLinearGradient(x, y, x, y + fl);
      grd.addColorStop(0, '#FFF4D8');
      grd.addColorStop(0.3, glowC);
      grd.addColorStop(1, `${glowC}00`);
      g.fillStyle = grd;
      g.beginPath();
      g.moveTo(x + bx * w - w * thin, y);
      g.quadraticCurveTo(x + bx * w, y + fl * 1.1, x + bx * w + w * thin, y);
      g.fill();
    }
  }
  // the warp ring stands round the hull, its back half behind
  const ringY = y - h * 0.46;
  const ring = (front: boolean) => {
    if (!L.warp) return;
    g.strokeStyle = hex6(f.trim);
    g.lineWidth = Math.max(2, h * 0.03);
    g.beginPath();
    g.ellipse(x, ringY, w * 1.7, w * 0.42, 0, front ? 0 : Math.PI, front ? Math.PI : Math.PI * 2);
    g.stroke();
    if (front) {
      const pulse = 0.5 + 0.5 * Math.sin(now * 4);
      g.fillStyle = `rgba(200,160,255,${0.5 + 0.4 * pulse})`;
      for (const a of [0.35, 0.95, 1.6, 2.2, 2.8]) {
        g.beginPath();
        g.arc(x + Math.cos(a) * w * 1.7, ringY + Math.sin(a) * w * 0.42, Math.max(1.5, h * 0.012), 0, Math.PI * 2);
        g.fill();
      }
    }
  };
  ring(false);
  // ion wings: two long solar panels out from the body
  if (tier === 3) {
    for (const sx of [-1, 1]) {
      g.fillStyle = '#1E2A44';
      g.fillRect(sx > 0 ? x + w / 2 : x - w / 2 - w * 1.9, y - h * 0.58, w * 1.9, h * 0.16);
      g.strokeStyle = '#8D95A4';
      g.lineWidth = Math.max(1, h * 0.006);
      g.strokeRect(sx > 0 ? x + w / 2 : x - w / 2 - w * 1.9, y - h * 0.58, w * 1.9, h * 0.16);
      g.beginPath();
      for (let i = 1; i < 6; i++) {
        const xx = sx > 0 ? x + w / 2 + (i * w * 1.9) / 6 : x - w / 2 - (i * w * 1.9) / 6;
        g.moveTo(xx, y - h * 0.58);
        g.lineTo(xx, y - h * 0.42);
      }
      g.stroke();
    }
  }
  // the body
  const body = g.createLinearGradient(x - w / 2, 0, x + w / 2, 0);
  body.addColorStop(0, hex6(f.shell));
  body.addColorStop(0.7, hex6(f.shell));
  body.addColorStop(1, '#9AA0AA');
  g.fillStyle = body;
  g.strokeStyle = '#2B2E34';
  g.lineWidth = Math.max(1, h * 0.012);
  g.beginPath();
  g.moveTo(x - w / 2, y - h * 0.08);
  g.lineTo(x - w / 2, y - h * 0.72);
  g.quadraticCurveTo(x - w / 2, y - h * 0.95, x, y - h);
  g.quadraticCurveTo(x + w / 2, y - h * 0.95, x + w / 2, y - h * 0.72);
  g.lineTo(x + w / 2, y - h * 0.08);
  g.closePath();
  g.fill();
  g.stroke();
  g.fillStyle = hex6(f.trim);
  g.fillRect(x - w / 2, y - h * 0.62, w, h * 0.05);
  g.fillRect(x - w / 2, y - h * 0.3, w, h * 0.04);
  if (tier === 0) {
    // the hand-built moonship: riveted patches
    g.fillStyle = 'rgba(60,56,50,0.35)';
    for (let i = 0; i < 6; i++) g.fillRect(x - w / 2 + hash(i, 1, 7) * w * 0.7, y - h * (0.15 + hash(i, 2, 7) * 0.5), w * 0.22, h * 0.05);
  }
  if (L.warp) {
    // the lattice of the warp hull
    g.strokeStyle = `${hex6(f.trim)}AA`;
    g.lineWidth = Math.max(1, h * 0.006);
    g.beginPath();
    for (let i = 0; i < 6; i++) {
      const yy = y - h * (0.12 + i * 0.09);
      g.moveTo(x - w / 2, yy);
      g.lineTo(x + w / 2, yy - h * 0.045);
    }
    g.stroke();
  }
  // tier gear at the base: fins / radiators / coils / bells
  g.fillStyle = '#5A6170';
  if (tier <= 1) {
    for (const sx of [-1, 1]) {
      g.beginPath();
      g.moveTo(x + sx * w / 2, y - h * 0.24);
      g.lineTo(x + sx * w * 1.05, y);
      g.lineTo(x + sx * w / 2, y - h * 0.05);
      g.fill();
    }
  } else if (tier === 2 || tier === 5) {
    // radiator panels (nuclear thermal, fusion): long thin plates along the lower body
    g.fillStyle = tier === 5 ? '#C9A64A' : '#7E8899';
    for (const sx of [-1, 1]) {
      g.beginPath();
      g.moveTo(x + sx * w / 2, y - h * 0.5);
      g.lineTo(x + sx * w * (tier === 5 ? 1.15 : 0.95), y - h * 0.42);
      g.lineTo(x + sx * w * (tier === 5 ? 1.15 : 0.95), y - h * 0.12);
      g.lineTo(x + sx * w / 2, y - h * 0.1);
      g.fill();
    }
  } else if (tier === 4) {
    // magnetoplasma: field coils round the engine section
    g.strokeStyle = hex6(f.trim);
    g.lineWidth = Math.max(2, h * 0.018);
    for (let i = 0; i < 3; i++) {
      g.beginPath();
      g.ellipse(x, y - h * (0.06 + i * 0.05), w * 0.62, w * 0.14, 0, 0, Math.PI * 2);
      g.stroke();
    }
  }
  const bells = tier === 5 ? [-0.3, 0, 0.3] : [0];
  g.fillStyle = '#2B2E34';
  for (const bx of bells) {
    const bw = tier === 5 ? 0.16 : tier === 3 ? 0.18 : 0.28;
    g.beginPath();
    g.moveTo(x + bx * w - w * bw, y - h * 0.08);
    g.lineTo(x + bx * w + w * bw, y - h * 0.08);
    g.lineTo(x + bx * w + w * bw * 1.3, y);
    g.lineTo(x + bx * w - w * bw * 1.3, y);
    g.fill();
  }
  g.fillStyle = '#24324F';
  g.beginPath();
  g.arc(x, y - h * 0.78, w * 0.16, 0, Math.PI * 2);
  g.fill();
  ring(true);
}

/** The rocket from behind on the lane, for its tier. */
function drawRocketBack(g: CanvasRenderingContext2D, rr: number, f: FlightDraw, now: number, dpr: number, W = Infinity): void {
  const L = rocketLook(f);
  const tier = L.tier;
  const sp = jsp(rocketSheetId(f, true));
  if (sp) {
    // the tier's rear view (anchor = the engine end of the body axis): rr / bodyRadiusPx (the moonship's by its fin
    // tips, finRadiusPx), held inside the screen (the Longwind's ion wings are long)
    const k = Math.min(rr / (tier === 0 ? num(sp, 'finRadiusPx', 115) : num(sp, 'bodyRadiusPx', 40)), (0.9 * W) / sp.e.frameW);
    const [c, r] = loopCell(sp, now);
    drawScaled(g, sp, c, r, 0, 0, k);
    return;
  }
  const glowC = hex6(f.glow);
  // the exhaust glow
  const glow = g.createRadialGradient(0, rr * 0.2, 2, 0, rr * 0.2, rr * (tier === 5 ? 2 : 1.6));
  glow.addColorStop(0, `${glowC}CC`);
  glow.addColorStop(1, `${glowC}00`);
  g.fillStyle = glow;
  g.beginPath();
  g.arc(0, rr * 0.2, rr * (1.4 + 0.1 * Math.sin(now * 30)) * (tier === 3 ? 0.8 : tier === 5 ? 1.3 : 1), 0, Math.PI * 2);
  g.fill();
  if (L.warp) {
    // the warp ring round the ship, nodes pulsing
    const pulse = 0.5 + 0.5 * Math.sin(now * 5);
    g.strokeStyle = `${hex6(f.trim)}`;
    g.lineWidth = Math.max(2, rr * 0.08);
    g.beginPath();
    g.ellipse(0, 0, rr * 1.75, rr * 1.75, 0, 0, Math.PI * 2);
    g.stroke();
    g.strokeStyle = `rgba(200,160,255,${0.25 + 0.3 * pulse})`;
    g.lineWidth = Math.max(2, rr * 0.22);
    g.beginPath();
    g.arc(0, 0, rr * 1.75, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = '#E8DAFF';
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + now * 0.6;
      g.beginPath();
      g.arc(Math.cos(a) * rr * 1.75, Math.sin(a) * rr * 1.75, rr * 0.07, 0, Math.PI * 2);
      g.fill();
    }
    // struts to the ring
    g.strokeStyle = '#8D95A4';
    g.lineWidth = Math.max(1, rr * 0.05);
    g.beginPath();
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i * Math.PI) / 2;
      g.moveTo(Math.cos(a) * rr * 0.8, Math.sin(a) * rr * 0.8);
      g.lineTo(Math.cos(a) * rr * 1.7, Math.sin(a) * rr * 1.7);
    }
    g.stroke();
  } else if (tier === 3) {
    // ion wings
    for (const sx of [-1, 1]) {
      g.fillStyle = '#1E2A44';
      g.fillRect(sx > 0 ? rr * 0.8 : -rr * 3.2, -rr * 0.16, rr * 2.4, rr * 0.32);
      g.strokeStyle = '#8D95A4';
      g.lineWidth = Math.max(1, dpr);
      g.strokeRect(sx > 0 ? rr * 0.8 : -rr * 3.2, -rr * 0.16, rr * 2.4, rr * 0.32);
    }
  } else {
    // fins (Firstlight, Pathfinder), radiators (Torchbearer, Daybreak), coil stays (Stormglass)
    const n = tier <= 1 ? 4 : 3;
    const len = tier === 2 || tier === 5 ? 0.75 : 0.5;
    g.fillStyle = tier === 5 ? '#C9A64A' : tier === 2 ? '#7E8899' : '#5A6170';
    for (let a = 0; a < n; a++) {
      g.save();
      g.rotate(Math.PI / 4 + (a * Math.PI * 2) / n);
      g.fillRect(-rr * 0.06, -rr * (0.75 + len), rr * 0.12, rr * len);
      g.restore();
    }
  }
  g.fillStyle = hex6(f.shell);
  g.strokeStyle = '#2B2E34';
  g.lineWidth = 2 * dpr;
  g.beginPath();
  g.arc(0, 0, rr * 0.8, 0, Math.PI * 2);
  g.fill();
  g.stroke();
  g.strokeStyle = hex6(f.trim);
  g.lineWidth = 4 * dpr;
  g.beginPath();
  g.arc(0, 0, rr * 0.62, 0, Math.PI * 2);
  g.stroke();
  if (tier === 4) {
    g.lineWidth = 2 * dpr;
    for (const k of [0.5, 0.42]) {
      g.beginPath();
      g.arc(0, 0, rr * k, 0, Math.PI * 2);
      g.stroke();
    }
  }
  // the bells (three on the fusion ship), lit by the exhaust
  const bells: [number, number][] = tier === 5 ? [[-0.3, 0.12], [0.3, 0.12], [0, -0.26]] : [[0, 0]];
  for (const [bx, by] of bells) {
    const br = rr * (tier === 5 ? 0.2 : tier === 3 ? 0.26 : 0.36);
    g.fillStyle = '#2B2E34';
    g.beginPath();
    g.arc(bx * rr, by * rr, br, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = tier === 3 || L.warp ? glowC : '#FFE2B0';
    g.beginPath();
    g.arc(bx * rr, by * rr, br * 0.6, 0, Math.PI * 2);
    g.fill();
  }
}

/** The body at the end of a lane: the world landed on, with the giant planet behind its moon. */
interface DestLook { body: SkyBody; parent?: SkyBody }
const planetRows = planetsData.list as unknown as {
  id: string; kind?: string; terrain: Record<string, string | boolean>; sky: { FogColor?: string; inSky?: Record<string, unknown> | null };
}[];
const DEST_CACHE = new Map<string, DestLook>();
function destLook(to: string): DestLook {
  const hit = DEST_CACHE.get(to);
  if (hit) return hit;
  let d: DestLook;
  if (to === 'moon') d = { body: { name: 'Moon', color: 'A6A39E', size: 0, craters: true, patches: ['5E5C59', '8A8884'] } };
  else if (to === 'sun') d = { body: { name: 'Sun', color: 'FFE6A6', size: 0, star: true } };
  else {
    const P = planetRows.find((p) => p.id === to);
    if (!P) d = { body: { name: 'Earth', color: '3F6FA8', size: 0, clouds: true, patches: ['4E7A3E', '7A6A48'] } };
    else {
      const T = P.terrain;
      const ground = String(T['groundColor'] ?? T['platformColor'] ?? '888888');
      const body: SkyBody = { name: to, color: ground, size: 0, patches: [String(T['accentColor'] ?? ground), String(T['extraColor'] ?? ground)] };
      const fog = P.sky.FogColor && P.sky.FogColor !== '000000' ? P.sky.FogColor : undefined;
      if (to === 'venus') {
        body.color = 'E6D28A';
        body.patches = undefined;
        body.bands = ['E8D9A0', 'DCC67E', 'F0E2B0'];
        body.haze = 'F0DC8C';
      } else if (to === 'saturn') {
        // Titan: an orange haze ball
        body.color = 'C08A3C';
        body.patches = ['B07A30'];
        body.haze = 'D29A3C';
      } else {
        if (fog) body.haze = fog;
        if (to === 'mars') body.cap = 'EFE6DE';
        if (to === 'mercury' || to === 'ceres' || to === 'uranus') body.craters = true;
      }
      const inSky = P.sky.inSky;
      let parent: SkyBody | undefined;
      if (P.kind === 'moon_surface' && inSky && typeof inSky['name'] === 'string') {
        parent = { name: String(inSky['name']), color: String(inSky['color'] ?? '888888'), size: 0 };
        if (Array.isArray(inSky['bands'])) parent.bands = inSky['bands'] as string[];
        if (typeof inSky['spot'] === 'string') parent.spot = inSky['spot'] as string;
        if (inSky['ringsVertical']) parent.rings = 'vertical';
        else if (parent.name === 'Saturn') parent.rings = 'flat';
      }
      d = parent ? { body, parent } : { body };
    }
  }
  DEST_CACHE.set(to, d);
  return d;
}

function drawLaunch(g: CanvasRenderingContext2D, W: number, H: number, dpr: number, f: FlightDraw, now: number): void {
  const fromMoon = f.fromPlanet !== 'earth';
  // the world left behind: its sky (an atmosphere's haze darkens to space on the climb) and its ground
  const look = fromMoon ? AREA_SKY[f.fromPlanet] ?? AREA_SKY['moon'] : undefined;
  const air = look?.haze;
  // climb: 0 on the pad, rising through 4 s of flight
  const climb = f.phase === 'countdown' ? 0 : Math.min(1, f.t / 4);
  const rise = climb * climb * H * 1.2;
  const dark = fromMoon && !air ? 1 : Math.min(1, climb * 1.3);
  const sky = g.createLinearGradient(0, 0, 0, H);
  const lerpC = (a: string, b: string, t: number) => {
    const x = rgb(a);
    const y = rgb(b);
    return `rgb(${x.map((v, i) => Math.round(v + (y[i]! - v) * t)).join(',')})`;
  };
  if (fromMoon) {
    sky.addColorStop(0, air ? lerpC(look!.color, '#050507', dark) : '#050507');
    sky.addColorStop(1, air ? lerpC(air, '#121216', dark) : '#121216');
  } else {
    sky.addColorStop(0, `rgb(${Math.round(70 * (1 - dark) + 6 * dark)},${Math.round(110 * (1 - dark) + 8 * dark)},${Math.round(160 * (1 - dark) + 14 * dark)})`);
    sky.addColorStop(1, `rgb(${Math.round(170 * (1 - dark) + 12 * dark)},${Math.round(190 * (1 - dark) + 14 * dark)},${Math.round(200 * (1 - dark) + 22 * dark)})`);
  }
  g.fillStyle = sky;
  g.fillRect(0, 0, W, H);
  if (dark > 0.4 && !starTile(g, W, H, 0, rise * 0.05, dpr, Math.min(1, (dark - 0.4) * 1.2))) {
    g.fillStyle = `rgba(244,239,230,${(dark - 0.4) * 1.2})`;
    for (const [a, b, c] of STARS) g.fillRect(a * W, b * H, (1 + c) * dpr, (1 + c) * dpr);
  }
  // ground and pad (scroll down as the rocket climbs)
  const gy = H * 0.78 + rise;
  if (gy < H) {
    const pal = AREA_PALETTES[f.fromPlanet];
    // a deck world (Venus, the yard) launches from its plating
    const ground = fromMoon ? (pal?.edge === 'void' && pal.deck ? pal.deck : (pal ?? AREA_PALETTES.moon!).meadow) : TERRAIN.meadow;
    g.fillStyle = ground[1];
    g.fillRect(0, gy, W, H - gy);
    g.fillStyle = ground[0];
    g.fillRect(0, gy, W, 8 * dpr);
    g.fillStyle = '#6E6C68';
    g.fillRect(W / 2 - 120 * dpr, gy - 10 * dpr, 240 * dpr, 12 * dpr);
    const tower = jsp('launch_tower');
    if (tower) {
      // the shipped tower at the rocket's scale, its arms at the rocket's skin (rocketX px left of its anchor)
      const rs = jsp(rocketSheetId(f, false));
      const k = rs ? (220 * dpr * Math.min(1.5, rocketLook(f).scale)) / num(rs, 'bodyPx', 400) : (220 * dpr) / 393.6;
      const rocketX = typeof tower.e['rocketX'] === 'number' ? tower.e['rocketX'] : -125.4;
      drawScaled(g, tower, 0, 0, W / 2 - rocketX * k, gy - 10 * dpr, k);
    } else {
      // service tower
      g.strokeStyle = '#8D95A4';
      g.lineWidth = 3 * dpr;
      const tx = W / 2 + 70 * dpr;
      g.strokeRect(tx, gy - 260 * dpr, 26 * dpr, 250 * dpr);
      for (let i = 0; i < 10; i++) {
        g.beginPath();
        g.moveTo(tx, gy - 10 * dpr - i * 25 * dpr);
        g.lineTo(tx + 26 * dpr, gy - 35 * dpr - i * 25 * dpr);
        g.stroke();
      }
    }
  }
  const sheet = !!jsp(rocketSheetId(f, false));
  // smoke: billows at the pad from ignition, a column left behind on the climb
  const ignite = f.phase === 'countdown' ? Math.max(0, 1 - f.wait / 1.5) : 1;
  const rocketBase = H * 0.78 - 10 * dpr;
  const ry = rocketBase - climb * climb * H * 0.35;
  // the sheet's plume reaches ~250 frame px below the feet (renderer_changes 42): while it touches the pad the pad's
  // billows show (the sprite is clipped at the ground line below)
  const rs = jsp(rocketSheetId(f, false));
  const plumeK = rs ? (220 * dpr * Math.min(1.5, rocketLook(f).scale)) / num(rs, 'bodyPx', 400) : 0;
  const plumeTouches = !!rs && ry + 250 * plumeK >= gy - 10 * dpr;
  if (ignite > 0) {
    for (let i = 0; i < 46; i++) {
      const a = hash(i, 5, 21);
      const b = hash(i, 6, 21);
      const age = (now * 0.35 + a) % 1;
      const onPad = i < 26;
      if (onPad && sheet && !plumeTouches) continue; // the sheet's frames carry the smoke off the ground
      const px = onPad ? W / 2 + (a - 0.5) * W * 0.5 * (0.3 + age) * ignite : W / 2 + (a - 0.5) * 50 * dpr * (1 + age);
      const py = onPad ? gy - 20 * dpr - age * 60 * dpr : ry + (b * (gy - ry));
      if (!onPad && climb <= 0) continue;
      const r = (18 + age * 50) * dpr * (onPad ? ignite : 0.7);
      g.fillStyle = `rgba(${fromMoon ? (air ? rgb(air).join(',') : '150,146,140') : '232,236,239'},${0.5 * (1 - age)})`;
      g.beginPath();
      g.arc(px, py, r, 0, Math.PI * 2);
      g.fill();
    }
  } else if (!sheet) {
    // venting vapour before ignition
    for (let i = 0; i < 8; i++) {
      const age = (now * 0.5 + hash(i, 9, 3)) % 1;
      g.fillStyle = `rgba(220,227,234,${0.4 * (1 - age)})`;
      g.beginPath();
      g.arc(W / 2 + 30 * dpr + age * 40 * dpr, rocketBase - 140 * dpr - age * 20 * dpr, (6 + age * 14) * dpr, 0, Math.PI * 2);
      g.fill();
    }
  }
  // on the pad and low in the climb the plume would cross the ground: the rocket is clipped at the pad's top
  g.save();
  g.beginPath();
  g.rect(0, 0, W, Math.max(0, gy - 10 * dpr));
  g.clip();
  drawRocketSide(g, W / 2, ry, 220 * dpr, f, ignite, now);
  g.restore();
  // countdown
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  if (f.phase === 'countdown') {
    g.font = `700 ${64 * dpr}px ${FONT.head}`;
    haloText(g, f.wait > 0.5 ? `T-${Math.ceil(f.wait)}` : 'Lift-off', W / 2, H * 0.2, TEXT.strong, 'rgba(14,16,20,0.8)', 6 * dpr);
  }
  g.font = `600 ${18 * dpr}px ${FONT.head}`;
  haloText(g, `${f.name} to ${f.toName}`, W / 2, H * 0.2 + 56 * dpr, AMBER[300], 'rgba(14,16,20,0.8)', 4 * dpr);
}

function drawLane(g: CanvasRenderingContext2D, W: number, H: number, dpr: number, f: FlightDraw, now: number): void {
  const RL = rocketLook(f);
  g.fillStyle = RL.warp ? '#07050E' : '#05060A';
  g.fillRect(0, 0, W, H);
  const F = H * 0.9;
  const cx = W / 2;
  const cy = H * 0.46;
  if (f.to === 'sun') {
    // the Sun's light floods the lane ahead
    const warm = g.createRadialGradient(cx, cy, 0, cx, cy, Math.max(W, H) * 0.7);
    warm.addColorStop(0, 'rgba(120,70,30,0.35)');
    warm.addColorStop(1, 'rgba(40,20,10,0)');
    g.fillStyle = warm;
    g.fillRect(0, 0, W, H);
  }
  // stars, shifted by the heading (parallax at infinity); at warp they stream past as streaks from the vanishing point
  const sx = -Math.tan(f.yaw) * H * 0.9;
  const sy = Math.tan(f.pitch) * H * 0.9;
  const streaks = RL.warp && f.phase === 'flight' ? jsp('warp_streaks') : undefined;
  if (streaks) {
    // the shipped streaks: centred on the vanishing point, scaled to cover the view, additive
    const [c, r] = loopCell(streaks, now);
    g.globalCompositeOperation = 'lighter';
    drawScaled(g, streaks, c, r, cx, cy, (Math.max(W, H) * 1.15) / Math.min(streaks.e.frameW, streaks.e.frameH));
    g.globalCompositeOperation = 'source-over';
  } else if (RL.warp && f.phase === 'flight') {
    g.lineWidth = Math.max(1, dpr);
    for (let i = 0; i < STARS.length; i++) {
      const [a, b, c] = STARS[i]!;
      const ang = a * Math.PI * 2;
      const age = (now * (0.35 + c * 0.5) + b) % 1;
      const r0 = (0.05 + age * age * 1.1) * Math.max(W, H) * 0.6;
      const len = (8 + age * 90 * (0.5 + c)) * dpr;
      const x0 = cx + Math.cos(ang) * r0;
      const y0 = cy + Math.sin(ang) * r0;
      g.strokeStyle = i % 5 === 0 ? `rgba(200,160,255,${0.3 + age * 0.6})` : `rgba(236,232,250,${0.2 + age * 0.6})`;
      g.beginPath();
      g.moveTo(x0, y0);
      g.lineTo(x0 + Math.cos(ang) * len, y0 + Math.sin(ang) * len);
      g.stroke();
    }
  } else if (!starTile(g, W, H, sx, sy, dpr, 1)) {
    for (const [a, b, c] of STARS) {
      const x = (((a * W * 1.4 + sx) % (W * 1.4)) + W * 1.4) % (W * 1.4) - W * 0.2;
      const y = (((b * H * 1.4 + sy) % (H * 1.4)) + H * 1.4) % (H * 1.4) - H * 0.2;
      g.fillStyle = `rgba(244,239,230,${0.3 + c * 0.6})`;
      g.fillRect(x, y, (1 + c * 1.5) * dpr, (1 + c * 1.5) * dpr);
    }
  }
  const proj = (x: number, y: number, dd: number): [number, number, number] => {
    const k = F / Math.max(dd, 1);
    return [cx + ((x - f.x) / dd - Math.tan(f.yaw)) * F, cy - ((y - f.y) / dd - Math.tan(f.pitch)) * F, k];
  };
  // the destination at the end of the lane
  const left = Math.max(1, f.length - f.d);
  const prog = f.length > 0 ? f.d / f.length : 0;
  const [bx, by] = proj(0, 0, Math.max(left, 600));
  const br = (40 + 320 * prog * prog * prog) * dpr;
  // the planet in its own colours, growing as the lane runs out; a moon has its giant planet hanging behind it
  const bodySp = jsp(bodySheetId(f.to));
  if (bodySp) {
    // the shipped body (a moon with its giant planet already behind it): anchor = the destination's centre
    drawScaled(g, bodySp, 0, 0, bx, by, br / num(bodySp, 'radiusPx', bodySp.e.frameW / 2));
  } else {
    const dest = destLook(f.to);
    if (dest.parent) paintBody(g, bx + br * 2.4, by - br * 1.1, br * 2.1, dest.parent);
    paintBody(g, bx, by, br, dest.body);
  }
  // rocks and gates ahead, far to near
  const lane = f.lane;
  if (lane) {
    const things: { dd: number; draw: () => void }[] = [];
    lane.gates.forEach((gt, i) => {
      const dd = gt.d - f.d;
      if (dd <= 8 || dd > 3200 || i < f.gate) return;
      things.push({ dd, draw: () => {
        const [x, y, k] = proj(gt.x, gt.y, dd);
        const r = gt.r * k;
        const next = i === f.gate;
        const ring = jsp(next ? 'voyage_gate' : 'voyage_gate_far');
        if (ring) {
          // a gate about to pass round the ship fades out instead of filling the view with a blown-up sprite
          const fade = Math.min(1, (dd - 8) / 150);
          g.globalAlpha = fade;
          drawScaled(g, ring, 0, 0, x, y, r / num(ring, 'radiusPx', 113));
          g.globalAlpha = 1;
          if (next) {
            // the cue: a thin pulsing amber ring round the next gate
            g.strokeStyle = `rgba(244,197,122,${(0.25 + 0.2 * Math.sin(now * 6)) * fade})`;
            g.lineWidth = Math.max(1, r * 0.04);
            g.beginPath();
            g.arc(x, y, r * 1.18, 0, Math.PI * 2);
            g.stroke();
          }
          return;
        }
        g.strokeStyle = next ? AMBER[400] : 'rgba(178,160,220,0.55)';
        g.lineWidth = Math.max(1.5 * dpr, r * 0.12);
        g.beginPath();
        g.arc(x, y, r, 0, Math.PI * 2);
        g.stroke();
        if (next) {
          g.strokeStyle = `rgba(244,197,122,${0.25 + 0.2 * Math.sin(now * 6)})`;
          g.lineWidth = Math.max(1, r * 0.05);
          g.beginPath();
          g.arc(x, y, r * 1.15, 0, Math.PI * 2);
          g.stroke();
        }
      } });
    });
    lane.rocks.forEach((rk, i) => {
      const dd = rk.d - f.d;
      if (dd <= 8 || dd > 2400) return;
      things.push({ dd, draw: () => {
        const [x, y, k] = proj(rk.x, rk.y, dd);
        const r = Math.max(1.5 * dpr, rk.r * k);
        const rock = jsp('voyage_rock');
        if (rock) {
          // a variant per rock, turned a little (they are lit from the upper left)
          const rows = Math.max(1, rock.e.rows?.length ?? 1);
          g.save();
          g.globalAlpha = Math.min(1, (dd - 8) / 80);
          g.translate(x, y);
          g.rotate((hash(i, 3, 29) - 0.5) * 0.7);
          drawScaled(g, rock, 0, Math.floor(hash(i, 4, 29) * rows) % rows, 0, 0, r / num(rock, 'radiusPx', 45));
          g.restore();
          return;
        }
        g.fillStyle = '#6B6965';
        g.beginPath();
        for (let a = 0; a < 7; a++) {
          const ang = (a / 7) * Math.PI * 2 + i;
          const rr = r * (0.75 + 0.35 * hash(i, a, 13));
          if (a === 0) g.moveTo(x + Math.cos(ang) * rr, y + Math.sin(ang) * rr);
          else g.lineTo(x + Math.cos(ang) * rr, y + Math.sin(ang) * rr);
        }
        g.closePath();
        g.fill();
        g.fillStyle = 'rgba(14,16,20,0.4)';
        g.beginPath();
        g.arc(x + r * 0.25, y + r * 0.25, r * 0.55, 0, Math.PI * 2);
        g.fill();
      } });
    });
    things.sort((a, b) => b.dd - a.dd);
    for (const t of things) t.draw();
  }
  // the rocket from behind
  const rx = W / 2;
  const ry = H * 0.7;
  const rr = 46 * dpr * Math.min(1.5, RL.warp ? 1.2 : RL.scale);
  g.save();
  g.translate(rx, ry);
  g.rotate(Math.max(-0.5, Math.min(0.5, f.yaw)) * 0.6);
  drawRocketBack(g, rr, f, now, dpr, W);
  g.restore();
  // HUD: hull, gates, distance
  const u = dpr;
  const px0 = W - 296 * u;
  const py0 = 312 * u;
  panel(g, px0, py0, 280 * u, 104 * u, u);
  g.textAlign = 'left';
  g.textBaseline = 'middle';
  g.font = `600 ${15 * u}px ${FONT.head}`;
  g.fillStyle = TEXT.strong;
  g.fillText(`${f.name} to ${f.toName}`, px0 + 12 * u, py0 + 18 * u);
  const bar = (y: number, label: string, frac: number, col: string, text: string) => {
    g.font = `400 ${12 * u}px ${FONT.ui}`;
    g.fillStyle = TEXT.muted;
    g.fillText(label, px0 + 12 * u, py0 + y);
    g.fillStyle = SLATE[700];
    g.fillRect(px0 + 74 * u, py0 + y - 4 * u, 130 * u, 8 * u);
    g.fillStyle = col;
    g.fillRect(px0 + 74 * u, py0 + y - 4 * u, 130 * u * Math.max(0, Math.min(1, frac)), 8 * u);
    g.font = `500 ${12 * u}px ${FONT.num}`;
    g.fillStyle = TEXT.body;
    g.fillText(text, px0 + 212 * u, py0 + y);
  };
  bar(44 * u, 'Hull', f.hull / Math.max(1, f.hullMax), f.hull / f.hullMax > 0.35 ? '#5FBF8E' : '#E06A4E', `${Math.ceil(f.hull)}`);
  bar(66 * u, 'Gates', f.gate / Math.max(1, f.gates), AMBER[400], `${f.gate}/${f.gates}`);
  bar(88 * u, 'Lane', prog, '#B2A0DC', `${Math.round(prog * 100)}%`);
  g.textAlign = 'center';
  g.font = `400 ${12 * u}px ${FONT.ui}`;
  haloText(g, 'W A S D steer through the gold ring   rocks dent the hull', W / 2, 24 * u, TEXT.muted);
  if (f.phase === 'turned') {
    g.font = `600 ${22 * u}px ${FONT.head}`;
    haloText(g, 'Missed the gate: coming about', W / 2, H * 0.18, AMBER[300], 'rgba(14,16,20,0.8)', 5 * u);
  }
}

export function drawFlightScene(g: CanvasRenderingContext2D, W: number, H: number, dpr: number, f: FlightDraw, now: number): void {
  // the launch fills the countdown and the first 4 s of flight, then cross-fades into the lane
  if (f.phase === 'countdown' || f.t < 4) {
    drawLaunch(g, W, H, dpr, f, now);
    if (f.phase !== 'countdown' && f.t > 3) {
      g.save();
      g.globalAlpha = f.t - 3;
      drawLane(g, W, H, dpr, f, now);
      g.restore();
    }
    return;
  }
  drawLane(g, W, H, dpr, f, now);
}

/** The sheets a journey shows (fetched together when it starts: the voyage/ folder loads on first use). */
export function journeySheets(j: JourneyDraw): string[] {
  if (j.kind === 'sea') return ['ship_lodestar', 'ship_wake'];
  const ids = [rocketSheetId(j, false), rocketSheetId(j, true), 'launch_tower', 'voyage_gate', 'voyage_gate_far', 'voyage_rock',
    'stars_tile', bodySheetId(j.to)];
  if (rocketLook(j).warp) ids.push('warp_streaks');
  return ids;
}

export function drawJourney(g: CanvasRenderingContext2D, W: number, H: number, dpr: number, j: JourneyDraw, now: number,
  sprites?: SpriteStore): void {
  store = sprites;
  sprites?.prefetch(journeySheets(j));
  g.save();
  if (j.kind === 'sea') drawSeaScene(g, W, H, dpr, j, now);
  else drawFlightScene(g, W, H, dpr, j, now);
  g.restore();
}
