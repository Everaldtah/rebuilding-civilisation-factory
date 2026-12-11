// Logistics layer (drawn by Renderer.draw after the objects, before the build overlays): night grade and lamp light,
// Drone Hub / Roboport reach squares, ghosts (blueprint stamps waiting for robots or hands), deconstruction marks, the
// blueprint stamp preview, the select / decon rectangle and everything in the air (hub drones, construction and
// logistic robots). The game (src/game/logistics.ts) works out where each flyer is from sim time; this module only
// paints. Flyer sprites come from sprites.json when it lists `drone`, `robot_construction` or `robot_logistic`,
// else a small procedural quadcopter (body, four amber rotors, a crate tinted with the carried item).
import type { BuildingDef } from '../data/types';
import { STATE, VIOLET, WORLD, AMBER, FONT } from '../ui/tokens';
import type { Icons } from './icons';
import { brackets, hatch } from './overlays';
import { haloText } from './procedural';
import { COMPASS, P, SHADOW_DX, SHADOW_DZ } from './projection';
import type { Scene } from './scene';
import { ctx2d, frameCell, makeCanvas, pointAt, type SpriteStore } from './sprites';

const HEADINGS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;

/** A flyer's sheet row name from its heading (screen radians, 0 = east): the nearest of the 8 facings. */
export function headingRow(heading: number): (typeof HEADINGS)[number] {
  return HEADINGS[((Math.round((heading + Math.PI / 2) / (Math.PI / 4)) % 8) + 8) % 8]!;
}

export type FlyerKind = 'drone' | 'construction' | 'logistic';

export interface FlyerDraw {
  kind: FlyerKind;
  /** position in cells, height in cells */
  x: number;
  z: number;
  h: number;
  /** heading (radians, screen space: 0 = east) and the forward tilt of the arc */
  heading: number;
  item?: string;
  /** robot battery 0..1 (robots only): a low battery shows a red light */
  e?: number;
  charging?: boolean;
}

export interface GhostDraw {
  id: string;
  cx: number;
  cz: number;
  rot: number;
  /** nothing to build it from: neither the store nor a covered Bot Crate has one */
  missing: boolean;
  /** a robot is on its way */
  busy: boolean;
}

export interface StampCellDraw {
  id: string;
  cx: number;
  cz: number;
  rot: number;
  ok: boolean;
}

export interface LogisticsDraw {
  ghosts: GhostDraw[];
  /** footprints marked for deconstruction (buildings and gather nodes), in cells */
  decon: [number, number, number, number][];
  /** reach squares (cells, half-sizes from the footprint centre) */
  ranges?: { x: number; z: number; log: number; con?: number; hub: boolean }[];
  flyers: FlyerDraw[];
  stamp?: { cells: StampCellDraw[]; label: string; reason?: string; cursor?: [number, number] };
  select?: { x1: number; z1: number; x2: number; z2: number; mode: 'copy' | 'cut' | 'save' | 'decon' | 'undecon'; label?: string; cursor?: [number, number] };
  /** 0 = day .. 1 = deep night (only when the night grade is on) */
  night?: number;
  /** lit lamps (cells) */
  lights?: { x: number; z: number }[];
}

export interface LogisticsCtx {
  scene: Scene;
  store: SpriteStore;
  icons: Icons;
  defs: Map<string, BuildingDef>;
}

const GHOST_TINT = 'rgba(110,170,255,0.55)';
const GHOST_FILL = 'rgba(110,170,255,0.12)';
const GHOST_EDGE = 'rgba(140,190,255,0.85)';
const DECON_FILL = 'rgba(236,95,115,0.16)';
const NIGHT = [0x2b, 0x33, 0x50] as const;
const LAMP_LIGHT = '255,217,160';
const LAMP_RADIUS = 5;
const GHOST_SPRITES = 300;

let scratch: HTMLCanvasElement | undefined;

function rect(cx: number, cz: number, w: number, d: number, ox: number, oy: number, s: number): [number, number, number, number] {
  const x = Math.round(ox + cx * s);
  const y = Math.round(oy + cz * s);
  return [x, y, Math.round(ox + (cx + w) * s) - x, Math.round(oy + (cz + d) * s) - y];
}

function footprintOf(def: BuildingDef, rot: number): [number, number] {
  return rot % 2 === 1 ? [def.size[1], def.size[0]] : [def.size[0], def.size[1]];
}

/** A building sprite drawn see-through and tinted (ghosts and the stamp preview). */
function ghostSprite(g: CanvasRenderingContext2D, c: LogisticsCtx, def: BuildingDef, cx: number, cz: number, rot: number, tint: string,
  alpha: number, ox: number, oy: number, s: number): void {
  const [fw, fd] = footprintOf(def, rot);
  const sp = c.scene.spriteFor(def, fw, fd);
  const row = sp.rowOf.size > 0 ? sp.rowOf.get(COMPASS[rot]!) ?? 0 : 0;
  const k = s / P;
  const e = sp.e;
  const w = Math.ceil(e.frameW * k) + 2;
  const h = Math.ceil(e.frameH * k) + 2;
  if (w > 4096 || h > 4096) return;
  if (!scratch || scratch.width < w || scratch.height < h) scratch = makeCanvas(Math.max(w, scratch?.width ?? 0), Math.max(h, scratch?.height ?? 0));
  const sg = ctx2d(scratch);
  sg.globalCompositeOperation = 'source-over';
  sg.clearRect(0, 0, scratch.width, scratch.height);
  const [col, r] = frameCell(sp, 0, row);
  sp.sheet.draw(sg, col, r, e.anchorX * k + 1, e.anchorY * k + 1, e.anchorX, e.anchorY, s);
  sg.globalCompositeOperation = 'source-atop';
  sg.fillStyle = tint;
  sg.fillRect(0, 0, w, h);
  sg.globalCompositeOperation = 'source-over';
  const ax = ox + (cx + fw / 2) * s;
  const ay = oy + (cz + fd / 2) * s;
  g.globalAlpha = alpha;
  g.drawImage(scratch, 0, 0, w, h, Math.round(ax - e.anchorX * k - 1), Math.round(ay - e.anchorY * k - 1), w, h);
  g.globalAlpha = 1;
}

function dashedRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string, lw: number, dash: number): void {
  g.save();
  g.strokeStyle = color;
  g.lineWidth = lw;
  g.setLineDash([dash, dash * 0.7]);
  g.strokeRect(x + lw / 2, y + lw / 2, w - lw, h - lw);
  g.restore();
}

/** Night: desaturate and shift toward #2B3350 (ART_DIRECTION 11, a grade rather than a black overlay), then lamp light. */
function drawNight(g: CanvasRenderingContext2D, n: number, lights: { x: number; z: number }[] | undefined, ox: number, oy: number,
  s: number, W: number, H: number): void {
  g.save();
  g.globalCompositeOperation = 'saturation';
  g.fillStyle = `rgba(128,128,128,${(0.35 * n).toFixed(3)})`;
  g.fillRect(0, 0, W, H);
  g.globalCompositeOperation = 'multiply';
  const k = 0.55 * n;
  const ch = (v: number) => Math.round(255 - (255 - v) * k);
  g.fillStyle = `rgb(${ch(NIGHT[0])},${ch(NIGHT[1])},${ch(NIGHT[2])})`;
  g.fillRect(0, 0, W, H);
  if (lights && lights.length > 0) {
    g.globalCompositeOperation = 'lighter';
    const r = LAMP_RADIUS * s;
    for (const l of lights) {
      const x = ox + l.x * s;
      const y = oy + l.z * s;
      if (x < -r || y < -r || x > W + r || y > H + r) continue;
      const grd = g.createRadialGradient(x, y, 0, x, y, r);
      grd.addColorStop(0, `rgba(${LAMP_LIGHT},${(0.34 * n).toFixed(3)})`);
      grd.addColorStop(1, `rgba(${LAMP_LIGHT},0)`);
      g.fillStyle = grd;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
  }
  g.restore();
}

/** A flyer: sprites.json `drone` / `robot_<kind>` when listed, else the procedural quadcopter. */
function drawFlyer(g: CanvasRenderingContext2D, c: LogisticsCtx, f: FlyerDraw, ox: number, oy: number, s: number, hp: number, ui: number,
  now: number): void {
  const gx = ox + f.x * s;
  const gy = oy + f.z * s;
  const px = gx;
  const py = gy - f.h * hp;
  // ground shadow
  const sx = ox + (f.x + f.h * SHADOW_DX * 0.5) * s;
  const sy = oy + (f.z + f.h * SHADOW_DZ * 0.5) * s;
  const r = 0.22 * s;
  g.fillStyle = 'rgba(14,16,20,0.22)';
  g.beginPath();
  g.ellipse(sx, sy, r, r * 0.55, 0, 0, Math.PI * 2);
  g.fill();
  const key = f.kind === 'drone' ? 'drone' : `robot_${f.kind}`;
  const sp = c.store.get(key);
  if (sp && !sp.procedural) {
    // 8 headings x rotor frames; the crate hangs at the row's `cargo` point, the battery light sits at `light`
    const name = headingRow(f.heading);
    const r = sp.rowOf.get(name) ?? 0;
    const [col, row] = frameCell(sp, sp.e.frames > 1 ? Math.floor(now * (sp.e.fps || 12)) % sp.e.frames : 0, r);
    const cargo = f.item ? pointAt(sp.e, 'cargo', px, py, s, name) : undefined;
    const q = Math.max(6, Math.round(0.26 * s));
    sp.sheet.draw(g, col, row, px, py, sp.e.anchorX, sp.e.anchorY, s);
    if (cargo) g.drawImage(c.icons.worldItem(f.item!, q), Math.round(cargo[0] - q / 2), Math.round(cargo[1] - q / 2), q, q);
    const light = f.e !== undefined ? pointAt(sp.e, 'light', px, py, s, name) : undefined;
    if (light) {
      g.fillStyle = f.charging ? AMBER[400] : f.e! < 0.25 ? STATE.bad : STATE.ok;
      g.beginPath();
      g.arc(light[0], light[1], Math.max(1, 0.035 * s), 0, Math.PI * 2);
      g.fill();
    }
  } else {
    const body = Math.max(3, 0.2 * s);
    const arm = body * 1.15;
    // crate under the body (hub drones carry it slung; robots hold it close)
    if (f.item) {
      const q = Math.max(6, Math.round(body * 1.3));
      const img = c.icons.worldItem(f.item, q);
      g.drawImage(img, Math.round(px - q / 2), Math.round(py + body * (f.kind === 'drone' ? 0.9 : 0.35) - q / 2), q, q);
    }
    const accent = f.kind === 'construction' ? '#F5B041' : f.kind === 'logistic' ? '#7FB2FF' : '#F5B041';
    const hull = f.kind === 'drone' ? '#464E48' : f.kind === 'construction' ? '#5A4A33' : '#3E4A5C';
    // rotors: four discs at the arm ends, blurred by spin
    const spin = now * 40;
    for (let i = 0; i < 4; i++) {
      const ax = px + (i % 2 === 0 ? arm : -arm);
      const ay = py + (i < 2 ? arm : -arm) * 0.55;
      g.strokeStyle = 'rgba(30,32,36,0.9)';
      g.lineWidth = Math.max(1, body * 0.18);
      g.beginPath();
      g.moveTo(px, py);
      g.lineTo(ax, ay);
      g.stroke();
      g.fillStyle = f.kind === 'drone' ? 'rgba(245,176,65,0.45)' : `rgba(${f.kind === 'construction' ? '245,176,65' : '127,178,255'},0.4)`;
      g.beginPath();
      g.ellipse(ax, ay, body * 0.75, body * 0.42, (spin + i) % Math.PI, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = hull;
    g.strokeStyle = accent;
    g.lineWidth = Math.max(1, body * 0.16);
    g.beginPath();
    g.roundRect(px - body * 0.7, py - body * 0.45, body * 1.4, body * 0.9, body * 0.25);
    g.fill();
    g.stroke();
    // status light: green, red when the battery runs low, amber while charging
    if (f.e !== undefined) {
      g.fillStyle = f.charging ? AMBER[400] : f.e < 0.25 ? STATE.bad : STATE.ok;
      g.beginPath();
      g.arc(px, py - body * 0.1, Math.max(1, body * 0.2), 0, Math.PI * 2);
      g.fill();
    }
  }
  void ui;
}

/** Draws the logistics layer; returns the flyers drawn. */
export function drawLogistics(g: CanvasRenderingContext2D, d: LogisticsDraw, c: LogisticsCtx, ox: number, oy: number, s: number,
  hp: number, ui: number, now: number, W: number, H: number): number {
  const vx0 = -ox / s - 4;
  const vx1 = (W - ox) / s + 4;
  const vz0 = -oy / s - 2;
  const vz1 = (H - oy) / s + 6;
  if (d.night && d.night > 0) drawNight(g, d.night, d.lights, ox, oy, s, W, H);
  // reach squares
  if (d.ranges) {
    for (const r of d.ranges) {
      if (r.con !== undefined) {
        const [x, y, w, h] = rect(r.x - r.con, r.z - r.con, r.con * 2, r.con * 2, ox, oy, s);
        g.fillStyle = 'rgba(245,176,65,0.05)';
        g.fillRect(x, y, w, h);
        dashedRect(g, x, y, w, h, 'rgba(245,176,65,0.55)', 1.5 * ui, 8 * ui);
      }
      const [x, y, w, h] = rect(r.x - r.log, r.z - r.log, r.log * 2, r.log * 2, ox, oy, s);
      g.fillStyle = 'rgba(122,108,156,0.08)';
      g.fillRect(x, y, w, h);
      dashedRect(g, x, y, w, h, VIOLET[400], 1.5 * ui, 8 * ui);
    }
  }
  // deconstruction marks: red wash and a cross
  for (const [cx, cz, fw, fd] of d.decon) {
    if (cx + fw < vx0 || cx > vx1 || cz + fd < vz0 || cz > vz1) continue;
    const [x, y, w, h] = rect(cx, cz, fw, fd, ox, oy, s);
    g.fillStyle = DECON_FILL;
    g.fillRect(x, y, w, h);
    const m = Math.min(w, h) * 0.22;
    g.strokeStyle = STATE.bad;
    g.lineWidth = Math.max(2, 2.5 * ui);
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(x + w / 2 - m, y + h / 2 - m);
    g.lineTo(x + w / 2 + m, y + h / 2 + m);
    g.moveTo(x + w / 2 + m, y + h / 2 - m);
    g.lineTo(x + w / 2 - m, y + h / 2 + m);
    g.stroke();
    g.lineCap = 'butt';
  }
  // ghosts (past GHOST_SPRITES on screen only their footprints: a big stamp at a wide zoom stays cheap)
  let sprites = 0;
  for (const gh of d.ghosts) {
    const def = c.defs.get(gh.id);
    if (!def) continue;
    const [fw, fd] = footprintOf(def, gh.rot);
    if (gh.cx + fw < vx0 || gh.cx > vx1 || gh.cz + fd < vz0 || gh.cz > vz1) continue;
    const [x, y, w, h] = rect(gh.cx, gh.cz, fw, fd, ox, oy, s);
    g.fillStyle = GHOST_FILL;
    g.fillRect(x, y, w, h);
    if (sprites++ < GHOST_SPRITES) ghostSprite(g, c, def, gh.cx, gh.cz, gh.rot, GHOST_TINT, 0.5, ox, oy, s);
    dashedRect(g, x, y, w, h, GHOST_EDGE, Math.max(1, 1.25 * ui), 5 * ui);
    if (gh.missing) {
      // missing materials: a red disc with "!"
      const bx = x + w - 7 * ui;
      const by = y + 7 * ui;
      g.fillStyle = STATE.bad;
      g.beginPath();
      g.arc(bx, by, 6 * ui, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#F4EFE6';
      g.font = `700 ${Math.round(10 * ui)}px ${FONT.ui}`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('!', bx, by + 0.5 * ui);
    }
  }
  // stamp preview
  const st = d.stamp;
  if (st) {
    for (const cell of st.cells) {
      const def = c.defs.get(cell.id);
      if (!def) continue;
      const [fw, fd] = footprintOf(def, cell.rot);
      const [x, y, w, h] = rect(cell.cx, cell.cz, fw, fd, ox, oy, s);
      g.fillStyle = cell.ok ? WORLD.validFill : WORLD.invalidFill;
      g.fillRect(x, y, w, h);
      if (!cell.ok) hatch(g, x, y, w, h, WORLD.invalidHatch, 8 * ui, 2 * ui);
      ghostSprite(g, c, def, cell.cx, cell.cz, cell.rot, cell.ok ? GHOST_TINT : 'rgba(236,95,115,0.5)', 0.6, ox, oy, s);
    }
    if (st.cursor) {
      const cx = st.cursor[0] * ui + 18 * ui;
      const cy = st.cursor[1] * ui + 26 * ui;
      g.textAlign = 'left';
      g.textBaseline = 'middle';
      g.font = `600 ${Math.round(13 * ui)}px ${FONT.ui}`;
      haloText(g, st.label, cx, cy, '#F4EFE6', WORLD.labelHalo, 3 * ui);
      if (st.reason) {
        g.font = `600 ${Math.round(12 * ui)}px ${FONT.ui}`;
        haloText(g, st.reason, cx, cy + 17 * ui, STATE.badText, WORLD.labelHalo, 3 * ui);
      }
    }
  }
  // select / decon rectangle
  const sel = d.select;
  if (sel) {
    const x1 = Math.min(sel.x1, sel.x2);
    const z1 = Math.min(sel.z1, sel.z2);
    const [x, y, w, h] = rect(x1, z1, Math.abs(sel.x2 - sel.x1) + 1, Math.abs(sel.z2 - sel.z1) + 1, ox, oy, s);
    const color = sel.mode === 'copy' ? AMBER[300] : sel.mode === 'save' ? '#7FB2FF' : sel.mode === 'undecon' ? STATE.ok : STATE.bad;
    g.fillStyle = sel.mode === 'copy' ? 'rgba(244,197,122,0.10)' : sel.mode === 'save' ? 'rgba(127,178,255,0.10)'
      : sel.mode === 'undecon' ? 'rgba(110,200,140,0.10)' : 'rgba(236,95,115,0.10)';
    g.fillRect(x, y, w, h);
    brackets(g, x, y, w, h, color, 14 * ui, 2 * ui);
    if (sel.label && sel.cursor) {
      g.textAlign = 'left';
      g.textBaseline = 'middle';
      g.font = `600 ${Math.round(13 * ui)}px ${FONT.ui}`;
      haloText(g, sel.label, sel.cursor[0] * ui + 18 * ui, sel.cursor[1] * ui + 26 * ui, '#F4EFE6', WORLD.labelHalo, 3 * ui);
    }
  }
  // in the air, back to front
  const fl = d.flyers.filter((f) => f.x > vx0 && f.x < vx1 && f.z > vz0 && f.z < vz1 + f.h);
  fl.sort((a, b) => a.z - b.z || a.x - b.x);
  for (const f of fl) drawFlyer(g, c, f, ox, oy, s, hp, ui, now);
  return fl.length;
}
