// World overlays: status badges drawn above buildings (ART_DIRECTION 6.9: disc + state ring + glyph), build-mode
// marks (corner brackets, plates, hatching, chevrons, grid), power and inserter range visualisations.
import { AMBER, FONT, SLATE, STATE, WORLD } from '../ui/tokens';
import { haloText } from './procedural';
import { ctx2d, makeCanvas } from './sprites';

export type Badge = 'no_power' | 'no_input' | 'output_full' | 'no_recipe' | 'no_worker' | 'limited' | 'low_power';

const BADGE_COLOR: Record<Badge, string> = {
  no_power: STATE.bad, no_input: STATE.warn, output_full: STATE.warn, no_recipe: STATE.warn, no_worker: STATE.warn,
  limited: STATE.warn, low_power: STATE.warn,
};

function badgeGlyph(g: CanvasRenderingContext2D, b: Badge, c: number, r: number, col: string): void {
  g.save();
  g.translate(c, c);
  const u = r / 12; // glyphs drawn on a 24-unit grid
  g.scale(u, u);
  g.strokeStyle = col;
  g.fillStyle = col;
  g.lineWidth = 2;
  g.lineCap = 'square';
  g.lineJoin = 'miter';
  switch (b) {
    case 'no_power': case 'low_power': {
      g.beginPath();
      g.moveTo(2, -9);
      g.lineTo(-5, 1);
      g.lineTo(-0.5, 1);
      g.lineTo(-2, 9);
      g.lineTo(5, -1);
      g.lineTo(0.5, -1);
      g.closePath();
      g.fill();
      break;
    }
    case 'no_input': {
      g.beginPath();
      g.moveTo(-7, -1);
      g.lineTo(-7, 7);
      g.lineTo(7, 7);
      g.lineTo(7, -1);
      g.stroke();
      g.beginPath();
      g.moveTo(0, -8);
      g.lineTo(0, 2);
      g.moveTo(-3.5, -1.5);
      g.lineTo(0, 2);
      g.lineTo(3.5, -1.5);
      g.stroke();
      break;
    }
    case 'output_full': {
      g.fillRect(-7, 1, 14, 6);
      g.beginPath();
      g.moveTo(-7, 1);
      g.lineTo(-7, 7);
      g.lineTo(7, 7);
      g.lineTo(7, 1);
      g.stroke();
      g.beginPath();
      g.moveTo(0, -2);
      g.lineTo(0, -9);
      g.moveTo(-3.5, -5.5);
      g.lineTo(0, -9);
      g.lineTo(3.5, -5.5);
      g.stroke();
      break;
    }
    case 'no_recipe': {
      g.beginPath();
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        const rr = i % 2 === 0 ? 8 : 6;
        g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      g.closePath();
      g.stroke();
      g.font = `700 10px ${FONT.ui}`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('?', 0, 0.5);
      break;
    }
    case 'no_worker': {
      g.beginPath();
      g.arc(0, -4, 3.5, 0, Math.PI * 2);
      g.stroke();
      g.beginPath();
      g.moveTo(-6, 8);
      g.lineTo(-6, 4);
      g.lineTo(-3, 1);
      g.lineTo(3, 1);
      g.lineTo(6, 4);
      g.lineTo(6, 8);
      g.stroke();
      break;
    }
    case 'limited': {
      g.beginPath();
      g.arc(0, 3, 8, Math.PI, 0);
      g.stroke();
      g.beginPath();
      g.moveTo(0, 3);
      g.lineTo(5, -3);
      g.stroke();
      break;
    }
  }
  g.restore();
}

const badgeCache = new Map<string, HTMLCanvasElement>();
/** A status badge canvas of diameter `px` (disc, 1 px state ring, glyph). */
export function badge(b: Badge, px: number): HTMLCanvasElement {
  const p = Math.round(px);
  const key = `${b}|${p}`;
  let c = badgeCache.get(key);
  if (!c) {
    c = makeCanvas(p + 2, p + 2);
    const g = ctx2d(c);
    const r = p / 2;
    g.fillStyle = WORLD.statusDisc;
    g.beginPath();
    g.arc(r + 1, r + 1, r, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = BADGE_COLOR[b];
    g.lineWidth = Math.max(1, p / 24);
    g.beginPath();
    g.arc(r + 1, r + 1, r - 0.5, 0, Math.PI * 2);
    g.stroke();
    badgeGlyph(g, b, r + 1, r * 0.62, BADGE_COLOR[b]);
    badgeCache.set(key, c);
  }
  return c;
}

export function badgeBlinks(b: Badge): boolean {
  return b === 'no_power';
}

/** Which badge a building shows, if any. */
export function badgeFor(kind: string, status: string, hasRecipe: boolean, researching: boolean): Badge | undefined {
  if (kind === 'belt' || kind === 'splitter' || kind === 'underground' || kind === 'chest' || kind === 'storehouse' ||
    kind === 'block' || kind === 'pole') return undefined;
  if (status === 'no_power') return 'no_power';
  if (status === 'no_worker') return 'no_worker';
  if (kind === 'inserter' || kind === 'unloader') return undefined;
  if (status === 'limited') return 'limited';
  if (status === 'blocked') return 'output_full';
  if (kind === 'machine' && !hasRecipe) return 'no_recipe';
  if (status === 'no_input') {
    if (kind === 'lab' && !researching) return undefined;
    return 'no_input';
  }
  return undefined;
}

/** Four corner brackets around a screen rect (ART_DIRECTION: 2 px, arms 9-12 px). */
export function brackets(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string, arm = 12, lw = 2): void {
  const a = Math.min(arm, w / 2.5, h / 2.5);
  g.strokeStyle = color;
  g.lineWidth = lw;
  g.lineCap = 'square';
  g.beginPath();
  const o = lw / 2;
  const L = x + o;
  const T = y + o;
  const R = x + w - o;
  const B = y + h - o;
  g.moveTo(L, T + a); g.lineTo(L, T); g.lineTo(L + a, T);
  g.moveTo(R - a, T); g.lineTo(R, T); g.lineTo(R, T + a);
  g.moveTo(R, B - a); g.lineTo(R, B); g.lineTo(R - a, B);
  g.moveTo(L + a, B); g.lineTo(L, B); g.lineTo(L, B - a);
  g.stroke();
}

/** 45 degree hatch inside a rect. */
export function hatch(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string, gap = 8, lw = 2): void {
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  g.strokeStyle = color;
  g.lineWidth = lw;
  g.beginPath();
  for (let d = -h; d < w; d += gap) {
    g.moveTo(x + d, y + h);
    g.lineTo(x + d + h, y);
  }
  g.stroke();
  g.restore();
}

/** A chevron pointing in sim direction `rot` (0 +Z down, 1 +X right, 2 up, 3 left), filled. */
export function chevron(g: CanvasRenderingContext2D, x: number, y: number, rot: number, size: number, color: string): void {
  g.save();
  g.translate(x, y);
  g.rotate([Math.PI, Math.PI / 2, 0, -Math.PI / 2][rot]!);
  const s = size / 2;
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(-s, s * 0.35);
  g.lineTo(0, -s * 0.65);
  g.lineTo(s, s * 0.35);
  g.lineTo(s * 0.55, s * 0.35);
  g.lineTo(0, -s * 0.15);
  g.lineTo(-s * 0.55, s * 0.35);
  g.closePath();
  g.fill();
  g.restore();
}

export function smallLabel(g: CanvasRenderingContext2D, text: string, x: number, y: number, color: string, ui = 1): void {
  g.font = `700 ${Math.round(11 * ui)}px ${FONT.ui}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  haloText(g, text, x, y, color, WORLD.labelHalo, 3 * ui);
}

/** Grid lines over the visible cells (build mode), brighter every 8 cells. */
export function grid(g: CanvasRenderingContext2D, ox: number, oy: number, s: number, vw: number, vh: number, mapW: number, mapH: number): void {
  const x0 = Math.max(0, Math.floor(-ox / s));
  const x1 = Math.min(mapW, Math.ceil((vw - ox) / s));
  const z0 = Math.max(0, Math.floor(-oy / s));
  const z1 = Math.min(mapH, Math.ceil((vh - oy) / s));
  for (const major of [false, true]) {
    g.strokeStyle = major ? WORLD.gridLineMajor : WORLD.gridLine;
    g.lineWidth = 1;
    g.beginPath();
    for (let x = x0; x <= x1; x++) {
      if ((x % 8 === 0) !== major) continue;
      const px = Math.round(ox + x * s) + 0.5;
      g.moveTo(px, Math.max(0, oy + z0 * s));
      g.lineTo(px, Math.min(vh, oy + z1 * s));
    }
    for (let z = z0; z <= z1; z++) {
      if ((z % 8 === 0) !== major) continue;
      const py = Math.round(oy + z * s) + 0.5;
      g.moveTo(Math.max(0, ox + x0 * s), py);
      g.lineTo(Math.min(vw, ox + x1 * s), py);
    }
    g.stroke();
  }
}

export const OVERLAY = {
  pickRing: STATE.ok,
  dropChevron: AMBER[300],
  power: STATE.power,
  hoverBracket: 'rgba(244,197,122,0.85)',
  selectBracket: AMBER[300],
  slate: SLATE[950],
};
