// Characters in the world: 8-direction character sheets (sprites.json `rows` N, NE, E, SE, S, SW, W, NW and `anims`
// {idle, walk, work} frame ranges, `fps`, a static shadow per facing), the procedural stand-in figure used until a
// sheet loads, the soft highlight ring, name tags and the screen boxes used for picking.
import { AMBER, FONT, hexRgb, shade, SLATE, TEXT, WORLD } from '../ui/tokens';
import type { CombatActor } from './combat';
import { haloText } from './procedural';
import { P } from './projection';
import { frameCell, type Sprite, type SpriteStore } from './sprites';

export const FACINGS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;
/** Sheet animations: people use idle / walk / work; combat sheets add fly, attack, hit and death (art/REQUESTS.md). */
export type Anim = 'idle' | 'walk' | 'work' | 'fly' | 'attack' | 'hit' | 'death';

/** Facing in radians clockwise from north (screen up) -> the nearest of the 8 sheet rows. */
export function facingDir(facing: number): number {
  return ((Math.round(facing / (Math.PI / 4)) % 8) + 8) % 8;
}

/** A sprite that is an 8-facing character sheet. */
export function isCharSheet(sp: Sprite | undefined): sp is Sprite {
  return !!sp && !sp.procedural && (sp.e.rows?.length === 8 || sp.e.dirs === 8);
}

/** The character sheet for `id`, else the villager sheet, else undefined (draw the procedural figure). */
export function charSheet(store: SpriteStore, id: string | undefined, ...fallbacks: string[]): Sprite | undefined {
  for (const k of [id, ...fallbacks, 'villager']) {
    if (!k) continue;
    const sp = store.get(k);
    if (isCharSheet(sp)) return sp;
  }
  return undefined;
}

function animRange(sp: Sprite, anim: Anim): [number, number] {
  const an = sp.e['anims'] as Record<string, [number, number]> | undefined;
  const r = an?.[anim] ?? an?.['idle'];
  if (!r) return [0, 0];
  return [Math.max(0, Math.min(r[0], sp.e.frames - 1)), Math.max(0, Math.min(r[1], sp.e.frames - 1))];
}

/** Frame index of `anim` at clock `t` (seconds, phase already added). */
export function charFrame(sp: Sprite, anim: Anim, t: number): number {
  const [a, b] = animRange(sp, anim);
  const n = b - a + 1;
  if (n <= 1) return a;
  const fps = sp.e.fps || 8;
  // a blow and a fall play once and hold their last frame; the rest loop
  if (anim === 'hit' || anim === 'death') return a + Math.min(n - 1, Math.max(0, Math.floor(t * fps)));
  return a + (((Math.floor(t * fps) % n) + n) % n);
}

export function charRow(sp: Sprite, dir: number): number {
  const d = ((dir % 8) + 8) % 8;
  return sp.rowOf.get(FACINGS[d]!) ?? Math.min(d, (sp.e.rows?.length ?? 1) - 1);
}

/** Feet-relative screen box of a standing figure at 64 px per cell (texture px): [left, top, right, bottom]. */
const BODY_BOX = [-15, -52, 15, 9] as const;

/** One figure prepared for this frame (shadow pass, y-sorted body pass, top-layer name tag, picking). */
export interface Actor {
  /** y-sort key (feet z + 0.2, like the player) */
  key: number;
  /** screen px of the feet */
  x: number;
  y: number;
  sp?: Sprite;
  row: number;
  col: number;
  sheetRow: number;
  /** procedural stand-in */
  dir: number;
  anim: Anim;
  t: number;
  color: string;
  /** PersonDraw.key; undefined for the player */
  person?: string;
  label?: string;
  ring: boolean;
  tag: boolean;
  player: boolean;
  /** the player's facing (radians clockwise from north): drives the ground marker */
  facing?: number;
  /** a creature, statue or machine (src/render/combat.ts) */
  combat?: CombatActor;
}

export function makeActor(store: SpriteStore, sprite: string | undefined, fallbacks: string[], x: number, y: number, key: number,
  dir: number, anim: Anim, t: number, color: string): Actor {
  const sp = charSheet(store, sprite, ...fallbacks);
  const a: Actor = { key, x, y, row: 0, col: 0, sheetRow: 0, dir, anim, t, color, ring: false, tag: false, player: false };
  if (sp) {
    a.sp = sp;
    a.row = charRow(sp, dir);
    const fr = charFrame(sp, anim, t);
    const [col, r] = frameCell(sp, fr, a.row);
    a.col = col;
    a.sheetRow = r;
  }
  return a;
}

/** Screen box of an actor at zoom s: [x0, y0, x1, y1]. */
export function actorBox(a: Actor, s: number): [number, number, number, number] {
  const k = s / P;
  return [a.x + BODY_BOX[0] * k, a.y + BODY_BOX[1] * k, a.x + BODY_BOX[2] * k, a.y + BODY_BOX[3] * k];
}

/** Ground shadow, drawn with 'multiply' in the shadow pass (falls on ground, belts and items, never on bodies). */
export function drawActorShadow(g: CanvasRenderingContext2D, a: Actor, s: number): void {
  const k = s / P;
  const sh = a.sp?.shadow;
  if (a.sp && sh) {
    // one static shadow per facing (or per frame when the sheet ships them)
    const perFrame = sh.cols >= a.sp.sheet.cols && sh.rows >= a.sp.sheet.rows;
    const col = perFrame ? a.col : 0;
    const row = perFrame ? a.sheetRow : Math.min(a.row, sh.rows - 1);
    sh.draw(g, col, row, a.x, a.y, a.sp.e.anchorX, a.sp.e.anchorY, s);
    return;
  }
  // procedural: a soft contact ellipse in the shadow multiplier colour
  g.fillStyle = SHADOW_MULT;
  g.beginPath();
  g.ellipse(a.x + 4 * k, a.y + 1.5 * k, 13 * k, 6 * k, 0, 0, Math.PI * 2);
  g.fill();
}

export const SHADOW_MULT = (() => {
  const [r, g, b] = hexRgb(WORLD.shadowColor);
  const op = WORLD.shadowOpacity * 0.85;
  const m = (c: number) => Math.round(255 * (1 - op * (1 - c / 255)));
  return `rgb(${m(r)},${m(g)},${m(b)})`;
})();

/** The soft ring under a highlighted figure (ground plane: a true circle on screen). */
export function drawRing(g: CanvasRenderingContext2D, a: Actor, s: number, now: number, ui: number): void {
  const r = 0.36 * s;
  const pulse = 0.5 + 0.5 * Math.sin(now * 3.2);
  const grad = g.createRadialGradient(a.x, a.y, r * 0.15, a.x, a.y, r);
  grad.addColorStop(0, 'rgba(244,197,122,0.30)');
  grad.addColorStop(0.75, 'rgba(244,197,122,0.12)');
  grad.addColorStop(1, 'rgba(244,197,122,0)');
  g.fillStyle = grad;
  g.beginPath();
  g.ellipse(a.x, a.y, r, r * 0.62, 0, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = AMBER[300];
  g.globalAlpha = 0.65 + 0.3 * pulse;
  g.lineWidth = Math.max(1, 1.5 * ui);
  g.beginPath();
  g.ellipse(a.x, a.y, r * 0.86, r * 0.86 * 0.62, 0, 0, Math.PI * 2);
  g.stroke();
  g.globalAlpha = 1;
}

/** The figure itself: the sheet frame, or the procedural stand-in in the person's colour. */
export function drawActorBody(g: CanvasRenderingContext2D, a: Actor, s: number): void {
  if (a.sp) {
    a.sp.sheet.draw(g, a.col, a.sheetRow, a.x, a.y, a.sp.e.anchorX, a.sp.e.anchorY, s);
    return;
  }
  drawFigure(g, a.x, a.y, s / P, a.anim, a.t, a.dir, a.player ? WORLD.player : figureColours(a.color));
}

interface FigureColours {
  cloak: string;
  cloakDark: string;
  skin: string;
  hair: string;
  boots: string;
}

const figCache = new Map<string, FigureColours>();
export function figureColours(color: string): FigureColours {
  let c = figCache.get(color);
  if (!c) {
    const hex = color.startsWith('#') ? color : `#${color}`;
    c = { cloak: hex, cloakDark: shade(hex, 0.62), skin: '#D9A77E', hair: '#3A2A1E', boots: '#2A2622' };
    figCache.set(color, c);
  }
  return c;
}

/**
 * The procedural stand-in (the original player avatar, any colour): cloak, legs, head; it bobs while walking and
 * swings an arm while working. `dir` turns the head/hair a little so facing still reads.
 */
export function drawFigure(g: CanvasRenderingContext2D, x: number, y: number, k: number, anim: Anim, t: number, dir: number,
  c: FigureColours): void {
  const walking = anim === 'walk';
  const bob = walking ? Math.abs(Math.sin(t * 9)) * 2.5 * k : 0;
  const step = walking ? Math.sin(t * 9) * 4 * k : 0;
  g.fillStyle = c.boots;
  g.fillRect(x - 6 * k + step * 0.3, y - 10 * k, 4.5 * k, 10 * k);
  g.fillRect(x + 1.5 * k - step * 0.3, y - 10 * k, 4.5 * k, 10 * k);
  const top = y - 38 * k - bob;
  g.fillStyle = c.cloakDark;
  g.beginPath();
  g.moveTo(x - 11 * k, y - 8 * k);
  g.lineTo(x - 7 * k, top + 10 * k);
  g.lineTo(x + 7 * k, top + 10 * k);
  g.lineTo(x + 11 * k, y - 8 * k);
  g.closePath();
  g.fill();
  g.fillStyle = c.cloak;
  g.beginPath();
  g.moveTo(x - 9 * k, y - 9 * k);
  g.lineTo(x - 6 * k, top + 11 * k);
  g.lineTo(x + 3 * k, top + 11 * k);
  g.lineTo(x + 2 * k, y - 9 * k);
  g.closePath();
  g.fill();
  if (anim === 'work') {
    // a tool arm swinging on the facing side
    const side = dir >= 1 && dir <= 3 ? 1 : dir >= 5 && dir <= 7 ? -1 : 1;
    const a = -0.6 + Math.sin(t * 7) * 0.9;
    g.strokeStyle = c.cloakDark;
    g.lineWidth = Math.max(1.5, 3.5 * k);
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(x + side * 6 * k, top + 14 * k);
    g.lineTo(x + side * (6 + Math.cos(a) * 12) * k, top + (14 + Math.sin(a) * 12) * k);
    g.stroke();
  }
  // head; the hair sits towards the back of the facing (north-facing figures show the back of the head)
  g.fillStyle = c.skin;
  g.beginPath();
  g.arc(x, top + 4 * k, 6.5 * k, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = c.hair;
  g.beginPath();
  const back = dir === 0 || dir === 1 || dir === 7;
  if (back) g.arc(x, top + 4 * k, 6.5 * k, 0, Math.PI * 2);
  else g.arc(x, top + 2.5 * k, 6.5 * k, Math.PI, 0);
  g.fill();
}

/**
 * The player's ground marker: a small amber chevron just ahead of the feet, pointing along the exact facing (the sheet
 * only has 8 facings), so the avatar stays findable in a crowd of villagers.
 */
export function drawFacingMark(g: CanvasRenderingContext2D, a: Actor, s: number, ui: number): void {
  if (a.facing === undefined) return;
  const fx = Math.sin(a.facing);
  const fz = -Math.cos(a.facing);
  const d = 0.36 * s;
  const w = Math.max(4 * ui, 0.13 * s);
  g.save();
  g.translate(a.x + fx * d, a.y + fz * d);
  g.rotate(a.facing);
  g.beginPath();
  g.moveTo(0, -w);
  g.lineTo(w * 0.95, w * 0.45);
  g.lineTo(0, w * 0.05);
  g.lineTo(-w * 0.95, w * 0.45);
  g.closePath();
  g.lineJoin = 'round';
  g.strokeStyle = 'rgba(14,16,20,0.6)';
  g.lineWidth = Math.max(1.5, 2 * ui);
  g.stroke();
  g.fillStyle = AMBER[300];
  g.fill();
  g.restore();
}

/** Name tag above a figure (world-label style, small): role-colour diamond + name with a dark halo. */
export function drawNameTag(g: CanvasRenderingContext2D, a: Actor, s: number, ui: number): void {
  if (!a.label) return;
  const k = s / P;
  const fs = Math.round(12 * ui);
  g.font = `700 ${fs}px ${FONT.ui}`;
  g.textAlign = 'left';
  g.textBaseline = 'middle';
  const tw = g.measureText(a.label).width;
  const dm = 4 * ui; // diamond half-size
  const gap = 5 * ui;
  const total = dm * 2 + gap + tw;
  const x0 = Math.round(a.x - total / 2);
  const y = Math.round(a.y + BODY_BOX[1] * k - 9 * ui);
  const col = a.color.startsWith('#') ? a.color : `#${a.color}`;
  g.fillStyle = SLATE[950];
  g.beginPath();
  g.moveTo(x0 + dm, y - dm - 1.5 * ui);
  g.lineTo(x0 + dm * 2 + 1.5 * ui, y);
  g.lineTo(x0 + dm, y + dm + 1.5 * ui);
  g.lineTo(x0 - 1.5 * ui, y);
  g.closePath();
  g.fill();
  g.fillStyle = col;
  g.beginPath();
  g.moveTo(x0 + dm, y - dm);
  g.lineTo(x0 + dm * 2, y);
  g.lineTo(x0 + dm, y + dm);
  g.lineTo(x0, y);
  g.closePath();
  g.fill();
  haloText(g, a.label, x0 + dm * 2 + gap, y, TEXT.strong, WORLD.labelHalo, 3 * ui);
}

/** Chart (map) mode: a dot in the person's colour with a dark edge. */
export function drawChartDot(g: CanvasRenderingContext2D, x: number, y: number, color: string, r: number, ring: boolean): void {
  g.fillStyle = SLATE[950];
  g.beginPath();
  g.arc(x, y, r + 1, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = color.startsWith('#') ? color : `#${color}`;
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
  if (ring) {
    g.strokeStyle = AMBER[300];
    g.lineWidth = 1.5;
    g.beginPath();
    g.arc(x, y, r + 3, 0, Math.PI * 2);
    g.stroke();
  }
}
