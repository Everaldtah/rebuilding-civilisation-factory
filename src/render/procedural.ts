// Procedural fallback sprites, drawn once at 64 px per cell in the same sheet format as the shipped sprites, so the
// renderer draws real and fallback art through one path. A building without a sprite gets a shaded footprint box in
// its era material with a category mark, a kind glyph and its name; belts, inserters and poles get simple stand-ins
// with the right silhouette; gather nodes (trees, rocks, plants, mounds) get small procedural props.
import type { BuildingDef } from '../data/types';
import { CATEGORY, categoryOf, ERA, eraOf, FONT, mix, shade, SLATE, STATE, TERRAIN, TEXT, TIER_PAINT } from '../ui/tokens';
import { hashStr, rng } from './noise';
import { HEIGHT_PX, P, SHADOW_DX, SHADOW_DZ } from './projection';
import { ctx2d, makeCanvas, proceduralSprite, type Sprite, type SpriteEntry } from './sprites';

const ceil4 = (v: number) => Math.ceil(v / 4) * 4;

/** Kinds whose fallback gets an idle frame plus a working loop. */
const ANIMATED = new Set(['machine', 'extractor', 'lab', 'generator', 'special', 'hub', 'tbay', 'lamp']);
const FIRE_CATS = new Set(['campfire', 'kiln', 'smelt', 'cook', 'glass', 'steel', 'distill']);

export function fallbackHeight(def: BuildingDef): number {
  return Math.min(Math.max(def.h / 4, 0.3), 2.25);
}

// ------------------------------------------------------------------------------------------------ glyphs
function glyph(g: CanvasRenderingContext2D, kind: string, cx: number, cy: number, r: number, col: string, angle = 0): void {
  g.save();
  g.translate(cx, cy);
  g.fillStyle = col;
  g.strokeStyle = col;
  g.lineWidth = Math.max(1.5, r * 0.16);
  g.lineJoin = 'miter';
  g.lineCap = 'square';
  switch (kind) {
    case 'machine': {
      g.rotate(angle);
      const teeth = 8;
      g.beginPath();
      for (let i = 0; i < teeth * 2; i++) {
        const a = (i / (teeth * 2)) * Math.PI * 2;
        const rr = i % 2 === 0 ? r : r * 0.74;
        const a0 = a - Math.PI / (teeth * 2) * 0.55;
        const a1 = a + Math.PI / (teeth * 2) * 0.55;
        g.lineTo(Math.cos(a0) * rr, Math.sin(a0) * rr);
        g.lineTo(Math.cos(a1) * rr, Math.sin(a1) * rr);
      }
      g.closePath();
      g.moveTo(r * 0.32, 0);
      g.arc(0, 0, r * 0.32, 0, Math.PI * 2, true);
      g.fill('evenodd');
      break;
    }
    case 'lab': {
      g.beginPath();
      g.moveTo(-r * 0.25, -r);
      g.lineTo(r * 0.25, -r);
      g.lineTo(r * 0.25, -r * 0.3);
      g.lineTo(r * 0.85, r * 0.8);
      g.lineTo(-r * 0.85, r * 0.8);
      g.lineTo(-r * 0.25, -r * 0.3);
      g.closePath();
      g.fill();
      break;
    }
    case 'extractor': {
      g.beginPath();
      g.moveTo(-r, r * 0.8);
      g.lineTo(0, -r);
      g.lineTo(r, r * 0.8);
      g.stroke();
      g.beginPath();
      g.moveTo(0, -r * 0.2);
      g.lineTo(0, r * 0.9);
      g.stroke();
      g.fillRect(-r * 0.25, r * 0.55, r * 0.5, r * 0.35);
      break;
    }
    case 'generator': case 'pole': {
      g.beginPath();
      g.moveTo(r * 0.2, -r);
      g.lineTo(-r * 0.55, r * 0.1);
      g.lineTo(-r * 0.05, r * 0.1);
      g.lineTo(-r * 0.2, r);
      g.lineTo(r * 0.55, -r * 0.1);
      g.lineTo(r * 0.05, -r * 0.1);
      g.closePath();
      g.fill();
      break;
    }
    case 'chest': {
      g.strokeRect(-r * 0.8, -r * 0.55, r * 1.6, r * 1.1);
      g.beginPath();
      g.moveTo(-r * 0.8, -r * 0.15);
      g.lineTo(r * 0.8, -r * 0.15);
      g.stroke();
      g.fillRect(-r * 0.15, -r * 0.3, r * 0.3, r * 0.3);
      break;
    }
    case 'storehouse': {
      g.beginPath();
      g.moveTo(-r, -r * 0.05);
      g.lineTo(0, -r);
      g.lineTo(r, -r * 0.05);
      g.lineTo(r * 0.75, -r * 0.05);
      g.lineTo(r * 0.75, r * 0.85);
      g.lineTo(-r * 0.75, r * 0.85);
      g.lineTo(-r * 0.75, -r * 0.05);
      g.closePath();
      g.fill();
      break;
    }
    case 'splitter': {
      g.beginPath();
      g.moveTo(0, r);
      g.lineTo(0, 0);
      g.lineTo(-r * 0.7, -r * 0.8);
      g.moveTo(0, 0);
      g.lineTo(r * 0.7, -r * 0.8);
      g.stroke();
      break;
    }
    case 'underground': {
      g.beginPath();
      g.arc(0, r * 0.4, r * 0.8, Math.PI, 0);
      g.stroke();
      break;
    }
    case 'unloader': {
      g.strokeRect(-r * 0.8, -r * 0.2, r * 1.0, r * 1.0);
      g.beginPath();
      g.moveTo(-r * 0.1, -r * 0.6);
      g.lineTo(r * 0.9, -r * 0.6);
      g.lineTo(r * 0.55, -r * 0.95);
      g.stroke();
      break;
    }
    case 'lamp': {
      g.beginPath();
      g.arc(0, 0, r * 0.45, 0, Math.PI * 2);
      g.fill();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        g.beginPath();
        g.moveTo(Math.cos(a) * r * 0.65, Math.sin(a) * r * 0.65);
        g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        g.stroke();
      }
      break;
    }
    case 'hub': case 'tbay': {
      g.beginPath();
      g.arc(0, 0, r * 0.8, 0, Math.PI * 2);
      g.stroke();
      for (let i = 0; i < 4; i++) {
        const a = angle + (i / 4) * Math.PI * 2;
        g.beginPath();
        g.arc(Math.cos(a) * r * 0.8, Math.sin(a) * r * 0.8, r * 0.2, 0, Math.PI * 2);
        g.fill();
      }
      break;
    }
    default: {
      g.rotate(angle * 0.25);
      g.beginPath();
      g.moveTo(0, -r);
      g.lineTo(r * 0.8, 0);
      g.lineTo(0, r);
      g.lineTo(-r * 0.8, 0);
      g.closePath();
      g.fill();
    }
  }
  g.restore();
}

function wrapText(g: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let cur = '';
  for (const wd of words) {
    const t = cur ? `${cur} ${wd}` : wd;
    if (g.measureText(t).width <= maxW || !cur) cur = t;
    else {
      lines.push(cur);
      cur = wd;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

/** World label with a dark halo (ART_DIRECTION world-label). */
export function haloText(g: CanvasRenderingContext2D, text: string, x: number, y: number, fill: string, halo = 'rgba(14,16,20,0.9)', width = 3): void {
  g.lineJoin = 'round';
  g.strokeStyle = halo;
  g.lineWidth = width;
  g.strokeText(text, x, y);
  g.fillStyle = fill;
  g.fillText(text, x, y);
}

// ------------------------------------------------------------------------------------------------ boxes
interface BoxGeo {
  w: number; d: number; rise: number; padL: number; padT: number; fw: number; fh: number; ax: number; ay: number;
  gx0: number; gx1: number; gy0: number; gy1: number; ty0: number; ty1: number; hv: number;
}

function boxGeo(w: number, d: number, hv: number): BoxGeo {
  const rise = hv * HEIGHT_PX;
  const shX = hv * SHADOW_DX * P;
  const shY = hv * SHADOW_DZ * P;
  const padL = 16;
  const padT = 16;
  const padR = Math.max(16, Math.ceil(shX) + 8);
  const padB = Math.max(16, Math.ceil(shY) + 8);
  const fw = ceil4(padL + w * P + padR);
  const fh = ceil4(padT + rise + d * P + padB);
  const m = 3;
  const gx0 = padL + m;
  const gx1 = padL + w * P - m;
  const gy0 = padT + rise + m;
  const gy1 = padT + rise + d * P - m;
  return { w, d, rise, padL, padT, fw, fh, ax: padL + w * 32, ay: padT + rise + d * 32, gx0, gx1, gy0, gy1,
    ty0: gy0 - rise, ty1: gy1 - rise, hv };
}

/** Cast shadow of a box (hexagon) + a soft contact skirt, as density (black, alpha). */
function boxShadow(g: CanvasRenderingContext2D, ox: number, b: BoxGeo, hv = b.hv): void {
  const sx = hv * SHADOW_DX * P;
  const sy = hv * SHADOW_DZ * P;
  g.save();
  g.translate(ox, 0);
  g.filter = 'blur(3px)';
  g.fillStyle = 'rgba(0,0,0,0.55)';
  g.fillRect(b.gx0 - 3, b.gy0 - 2, b.gx1 - b.gx0 + 6, b.gy1 - b.gy0 + 5);
  g.filter = 'blur(1.5px)';
  g.fillStyle = '#000';
  g.beginPath();
  g.moveTo(b.gx0, b.gy0);
  g.lineTo(b.gx1, b.gy0);
  g.lineTo(b.gx1 + sx, b.gy0 + sy);
  g.lineTo(b.gx1 + sx, b.gy1 + sy);
  g.lineTo(b.gx0 + sx, b.gy1 + sy);
  g.lineTo(b.gx0, b.gy1);
  g.closePath();
  g.fill();
  g.restore();
}

function frontTexture(g: CanvasRenderingContext2D, era: number, x0: number, y0: number, x1: number, y1: number, base: string, seed: number): void {
  const r = rng(seed);
  g.save();
  g.beginPath();
  g.rect(x0, y0, x1 - x0, y1 - y0);
  g.clip();
  if (era === 0) {
    for (let y = y0 + 6; y < y1; y += 7) {
      g.strokeStyle = shade(base, 0.62);
      g.lineWidth = 1;
      g.beginPath();
      let x = x0;
      g.moveTo(x, y + 0.5);
      while (x < x1) {
        x += 12 + r() * 20;
        g.lineTo(x, y + 0.5 + (r() < 0.3 ? 1 : 0));
      }
      g.stroke();
      g.strokeStyle = shade(base, 1.18);
      g.beginPath();
      g.moveTo(x0, y + 1.5);
      g.lineTo(x1, y + 1.5);
      g.stroke();
    }
  } else if (era === 1) {
    let row = 0;
    for (let y = y0; y < y1; y += 6, row++) {
      g.fillStyle = '#CDBEA3';
      g.globalAlpha = 0.35;
      g.fillRect(x0, y, x1 - x0, 1);
      for (let x = x0 + (row % 2) * 6; x < x1; x += 12) g.fillRect(x, y, 1, 6);
      g.globalAlpha = 1;
    }
  } else if (era === 2) {
    g.strokeStyle = shade(base, 0.7);
    g.lineWidth = 1;
    for (let x = x0 + 32; x < x1; x += 32) {
      g.beginPath();
      g.moveTo(x + 0.5, y0);
      g.lineTo(x + 0.5, y1);
      g.stroke();
    }
    g.fillStyle = shade(base, 0.6);
    for (let x = x0 + 8; x < x1; x += 16) for (let y = y0 + 6; y < y1 - 2; y += 12) g.fillRect(x, y, 2, 2);
  } else {
    g.strokeStyle = shade(base, 0.78);
    g.lineWidth = 1;
    for (let x = x0 + 24; x < x1; x += 24) {
      g.beginPath();
      g.moveTo(x + 0.5, y0);
      g.lineTo(x + 0.5, y1);
      g.stroke();
    }
  }
  g.restore();
}

function drawBox(g: CanvasRenderingContext2D, ox: number, def: BuildingDef, b: BoxGeo, color: string, frame: number,
  frames: number, chimney: [number, number] | undefined): void {
  const era = ERA[eraOf(def.arc)]!;
  const eraI = eraOf(def.arc);
  const cat = CATEGORY[categoryOf(def.kind)];
  // the building's own item colour tints the roof a little so neighbours of one era still differ
  const roof = mix(era.roof[0], color, 0.28);
  const roofLight = mix(era.roof[2], color, 0.2);
  const body = mix(era.body[0], color, 0.12);
  const seed = hashStr(def.id);
  g.save();
  g.translate(ox, 0);
  const { gx0, gx1, gy1, ty0, ty1 } = b;
  // front face
  const fg = g.createLinearGradient(0, ty1, 0, gy1);
  fg.addColorStop(0, shade(body, 0.82));
  fg.addColorStop(1, shade(body, 0.55));
  g.fillStyle = fg;
  g.fillRect(gx0, ty1, gx1 - gx0, gy1 - ty1);
  frontTexture(g, eraI, gx0, ty1, gx1, gy1, shade(body, 0.75), seed);
  // plinth band
  g.fillStyle = shade(era.base[1], 0.9);
  g.fillRect(gx0 - 1, gy1 - 5, gx1 - gx0 + 2, 5);
  // top face
  const tg = g.createLinearGradient(gx0, ty0, gx1, ty1);
  tg.addColorStop(0, roofLight);
  tg.addColorStop(1, shade(roof, 0.86));
  g.fillStyle = tg;
  g.fillRect(gx0, ty0, gx1 - gx0, ty1 - ty0);
  // speckle
  const r = rng(seed + 1);
  for (let i = 0; i < ((gx1 - gx0) * (ty1 - ty0)) / 40; i++) {
    g.fillStyle = r() < 0.5 ? 'rgba(0,0,0,0.07)' : 'rgba(255,255,255,0.06)';
    g.fillRect(gx0 + r() * (gx1 - gx0), ty0 + r() * (ty1 - ty0), 2, 2);
  }
  // inset panel on the roof
  const inset = Math.min(10, (gx1 - gx0) * 0.12);
  g.strokeStyle = shade(roof, 0.7);
  g.lineWidth = 1;
  g.strokeRect(gx0 + inset + 0.5, ty0 + inset + 0.5, gx1 - gx0 - inset * 2 - 1, ty1 - ty0 - inset * 2 - 1);
  // rim light on the top-left edges, dark lip at the front edge
  g.fillStyle = 'rgba(255,255,255,0.32)';
  g.fillRect(gx0, ty0, gx1 - gx0, 1);
  g.fillRect(gx0, ty0, 1, ty1 - ty0);
  g.fillStyle = 'rgba(0,0,0,0.35)';
  g.fillRect(gx0, ty1, gx1 - gx0, 1);
  g.fillRect(gx1 - 1, ty0, 1, gy1 - ty0);
  // Dawnhold mark: category plate on the front-left
  const mh = Math.min(12, (gy1 - ty1) * 0.6);
  if (mh >= 4) {
    g.fillStyle = mix(cat, '#808080', 0.4);
    g.fillRect(gx0 + 4, ty1 + 3, 7, mh);
    g.fillStyle = 'rgba(0,0,0,0.4)';
    g.fillRect(gx0 + 4, ty1 + 3 + mh, 7, 1);
  }
  // status lamp on the front-right (lit in the working frames)
  const working = frames > 1 && frame > 0;
  if (gy1 - ty1 >= 8) {
    const lx = gx1 - 8;
    const ly = ty1 + Math.min(7, (gy1 - ty1) / 2);
    g.fillStyle = SLATE[950];
    g.beginPath();
    g.arc(lx, ly, 3.2, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = working ? STATE.ok : SLATE[600];
    g.beginPath();
    g.arc(lx, ly, 2.2, 0, Math.PI * 2);
    g.fill();
  }
  // chimney (fire machines): a short stack at the back right
  if (chimney) {
    const [cx, cy] = chimney;
    const ch = 16;
    g.fillStyle = shade(era.base[0], 0.8);
    g.fillRect(cx - 5, cy, 10, ch);
    g.fillStyle = shade(era.base[2], 0.9);
    g.beginPath();
    g.ellipse(cx, cy, 5, 3, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = working ? '#FF9A3C' : '#2A2622';
    g.beginPath();
    g.ellipse(cx, cy, 3, 1.8, 0, 0, Math.PI * 2);
    g.fill();
  }
  // kind glyph, embossed on the roof (gears turn while working)
  const gr = Math.max(6, Math.min(b.w, b.d) * 11);
  const gcx = (gx0 + gx1) / 2;
  const gcy = ty0 + (ty1 - ty0) * (b.w * b.d > 1 ? 0.38 : 0.36);
  const ang = working ? (frame / frames) * (Math.PI / 4) : 0;
  const kind = def.kind === 'storehouse' ? 'storehouse' : def.kind;
  glyph(g, kind, gcx + 1, gcy + 1, gr, 'rgba(255,255,255,0.18)', ang);
  glyph(g, kind, gcx, gcy, gr, shade(roof, 0.55), ang);
  // name
  const fs = b.w >= 2 ? 13 : 11;
  g.font = `700 ${fs}px ${FONT.ui}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const lines = wrapText(g, def.name, gx1 - gx0 - 6).slice(0, 3);
  const lh = fs + 2;
  const ly0 = Math.min(ty1 - 4 - lh * (lines.length - 0.5), gcy + gr + 4 + lh / 2);
  lines.forEach((ln, i) => haloText(g, ln, gcx, ly0 + i * lh, TEXT.strong));
  g.restore();
}

// ------------------------------------------------------------------------------------------------ belts
const BELT_ROWS = ['N', 'E', 'S', 'W', 'N-E', 'N-W', 'E-S', 'E-N', 'S-W', 'S-E', 'W-N', 'W-S'];
const COMPASS_ANGLE: Record<string, number> = { N: 0, E: Math.PI / 2, S: Math.PI, W: (3 * Math.PI) / 2 };

function beltTier(def: BuildingDef): number {
  const t = def.ticks ?? 2;
  return t >= 3 ? 0 : t === 2 ? 1 : t === 1 ? 2 : 3;
}

function drawBeltCell(g: CanvasRenderingContext2D, row: string, frame: number, tier: number): void {
  // drawn in a 64 x 64 cell at the origin, canonical "N" / "N-E" / "N-W" rotated to the row's entry direction
  const [a, b] = row.split('-') as [string, string | undefined];
  const rail = TIER_PAINT[tier]!;
  const surf = tier === 0 ? '#5A4430' : '#2A2B2E';
  const slat = tier === 0 ? '#8A6A48' : '#4A4C52';
  g.save();
  g.translate(32, 32);
  g.rotate(COMPASS_ANGLE[a]!);
  g.translate(-32, -32);
  const off = frame; // 1 px per frame, 16 px period
  if (!b) {
    g.fillStyle = surf;
    g.fillRect(12, 0, 40, 64);
    for (let y = -16 + (16 - off); y < 64; y += 16) {
      g.fillStyle = slat;
      g.fillRect(12, y, 40, 5);
      g.fillStyle = 'rgba(255,255,255,0.12)';
      g.fillRect(12, y, 40, 1);
    }
    for (const x of [6, 52]) {
      g.fillStyle = rail;
      g.fillRect(x, 0, 6, 64);
      g.fillStyle = 'rgba(255,255,255,0.22)';
      g.fillRect(x, 0, 1, 64);
      g.fillStyle = 'rgba(0,0,0,0.35)';
      g.fillRect(x + 5, 0, 1, 64);
    }
  } else {
    const order = ['N', 'E', 'S', 'W'];
    const right = order[(order.indexOf(a) + 1) % 4] === b;
    // pivot corner (canonical north-facing): right turn -> SE corner (64, 64), left turn -> SW corner (0, 64)
    const px = right ? 64 : 0;
    const a0 = right ? Math.PI : -Math.PI / 2;
    const a1 = right ? (3 * Math.PI) / 2 : 0;
    g.fillStyle = surf;
    g.beginPath();
    g.arc(px, 64, 52, a0, a1);
    g.arc(px, 64, 12, a1, a0, true);
    g.closePath();
    g.fill();
    const per = (Math.PI / 2) / 3;
    for (let k = -1; k < 4; k++) {
      const t = k * per + (off / 16) * per;
      const ang = right ? a0 + t : a1 - t;
      g.strokeStyle = slat;
      g.lineWidth = 4;
      g.beginPath();
      g.moveTo(px + Math.cos(ang) * 13, 64 + Math.sin(ang) * 13);
      g.lineTo(px + Math.cos(ang) * 51, 64 + Math.sin(ang) * 51);
      g.stroke();
    }
    for (const rr of [9, 55]) {
      g.strokeStyle = rail;
      g.lineWidth = 6;
      g.beginPath();
      g.arc(px, 64, rr, a0, a1);
      g.stroke();
    }
  }
  g.restore();
}

function beltFallback(def: BuildingDef): { e: SpriteEntry; body: HTMLCanvasElement; density: HTMLCanvasElement } {
  const F = 16;
  const fw = 80;
  const fh = 80;
  const tier = beltTier(def);
  const body = makeCanvas(fw * F, fh * BELT_ROWS.length);
  const density = makeCanvas(fw, fh * BELT_ROWS.length);
  const g = ctx2d(body);
  const sg = ctx2d(density);
  BELT_ROWS.forEach((row, r) => {
    for (let f = 0; f < F; f++) {
      g.save();
      g.translate(f * fw + 8, r * fh + 8);
      g.beginPath();
      g.rect(0, 0, 64, 64);
      g.clip();
      drawBeltCell(g, row, f, tier);
      g.restore();
    }
    sg.save();
    sg.translate(8 + 4, r * fh + 8 + 2);
    sg.globalAlpha = 0.35;
    sg.filter = 'blur(1.5px)';
    sg.fillStyle = '#000';
    sg.fillRect(4, 0, 56, 64);
    sg.restore();
  });
  const speed = (5 / (def.ticks ?? 2)) * P; // px per second at SIM_HZ 5
  const e: SpriteEntry = {
    file: '', frameW: fw, frameH: fh, frames: F, fps: speed, anchorX: 40, anchorY: 40, cellsW: 1, cellsH: 1,
    rows: BELT_ROWS, dirs: 4,
  };
  return { e, body, density };
}

// ------------------------------------------------------------------------------------------------ inserters
function inserterFallback(def: BuildingDef): { e: SpriteEntry; body: HTMLCanvasElement; density: HTMLCanvasElement } {
  const fw = 96;
  const fh = 112;
  const ax = 48;
  const ay = 72;
  const rows = ['N', 'E', 'S', 'W'];
  const tier = (def.power ?? 0) > 0 ? ((def.ticks ?? 3) <= 2 ? 2 : 1) : 0;
  const paint = TIER_PAINT[tier]!;
  const body = makeCanvas(fw, fh * 4);
  const density = makeCanvas(fw, fh * 4);
  const g = ctx2d(body);
  const sg = ctx2d(density);
  const postH = 0.42 * HEIGHT_PX;
  rows.forEach((row, r) => {
    const oy = r * fh;
    // plinth: a low disc
    const pr = 17;
    const ph = 6;
    g.fillStyle = shade(paint, 0.55);
    g.beginPath();
    g.ellipse(ax, oy + ay, pr, pr, 0, 0, Math.PI);
    g.lineTo(ax - pr, oy + ay - ph);
    g.ellipse(ax, oy + ay - ph, pr, pr, 0, Math.PI, 0, true);
    g.closePath();
    g.fill();
    const tg = g.createRadialGradient(ax - 6, oy + ay - ph - 6, 2, ax, oy + ay - ph, pr);
    tg.addColorStop(0, shade(paint, 1.35));
    tg.addColorStop(1, shade(paint, 0.85));
    g.fillStyle = tg;
    g.beginPath();
    g.arc(ax, oy + ay - ph, pr, 0, Math.PI * 2);
    g.fill();
    // drop chute: an amber-300 chevron on the drop side
    const ang = COMPASS_ANGLE[row]!;
    g.save();
    g.translate(ax, oy + ay - ph);
    g.rotate(ang);
    g.fillStyle = '#F4C57A';
    g.beginPath();
    g.moveTo(-7, -9);
    g.lineTo(0, -16);
    g.lineTo(7, -9);
    g.lineTo(4, -9);
    g.lineTo(0, -12.5);
    g.lineTo(-4, -9);
    g.closePath();
    g.fill();
    g.fillStyle = 'rgba(0,0,0,0.45)';
    g.fillRect(-5, 9, 10, 4);
    g.restore();
    // post
    g.fillStyle = shade(paint, 0.5);
    g.fillRect(ax - 5, oy + ay - ph - postH, 10, postH);
    g.fillStyle = 'rgba(255,255,255,0.25)';
    g.fillRect(ax - 5, oy + ay - ph - postH, 2, postH);
    g.fillStyle = shade(paint, 1.1);
    g.beginPath();
    g.ellipse(ax, oy + ay - ph - postH, 5, 5, 0, 0, Math.PI * 2);
    g.fill();
    // shadow
    sg.save();
    sg.filter = 'blur(1.5px)';
    sg.fillStyle = 'rgba(0,0,0,0.9)';
    sg.beginPath();
    sg.ellipse(ax + 4, oy + ay + 2, pr, pr * 0.8, 0, 0, Math.PI * 2);
    sg.fill();
    sg.fillRect(ax, oy + ay - 3, 0.5 * SHADOW_DX * P, 6);
    sg.restore();
  });
  const e: SpriteEntry = {
    file: '', frameW: fw, frameH: fh, frames: 1, fps: 0, anchorX: ax, anchorY: ay, cellsW: 1, cellsH: 1, rows, dirs: 4,
  };
  return { e, body, density };
}

// ------------------------------------------------------------------------------------------------ poles
function poleFallback(def: BuildingDef): { e: SpriteEntry; body: HTMLCanvasElement; density: HTMLCanvasElement } {
  const H = Math.max(1.6, def.h / 4) * 0.9;
  const rise = H * HEIGHT_PX;
  const fw = 96;
  const ax = 48;
  const ay = Math.ceil(rise + 40);
  const fh = ceil4(ay + 40);
  const body = makeCanvas(fw, fh);
  const g = ctx2d(body);
  const wood = ERA[eraOf(def.arc)]!.body;
  // stone collar
  g.fillStyle = '#6E6A62';
  g.beginPath();
  g.ellipse(ax, ay, 9, 6, 0, 0, Math.PI * 2);
  g.fill();
  // post
  const pg = g.createLinearGradient(ax - 4, 0, ax + 4, 0);
  pg.addColorStop(0, wood[2]);
  pg.addColorStop(1, wood[1]);
  g.fillStyle = pg;
  g.fillRect(ax - 3.5, ay - rise, 7, rise);
  // cross arm + insulators
  const top = ay - rise + 8;
  g.fillStyle = wood[0];
  g.fillRect(ax - 22, top, 44, 5);
  g.fillStyle = 'rgba(255,255,255,0.25)';
  g.fillRect(ax - 22, top, 44, 1);
  for (const x of [-18, 18, 0]) {
    const yy = x === 0 ? ay - rise - 4 : top - 5;
    g.fillStyle = '#5E8A6A';
    g.fillRect(ax + x - 2.5, yy, 5, 6);
    g.fillStyle = '#9CC2A6';
    g.fillRect(ax + x - 2.5, yy, 2, 6);
  }
  const density = makeCanvas(fw, fh);
  const sg = ctx2d(density);
  sg.filter = 'blur(1px)';
  sg.strokeStyle = '#000';
  sg.lineWidth = 6;
  sg.beginPath();
  sg.moveTo(ax, ay);
  const sx = H * SHADOW_DX * P;
  const sy = H * SHADOW_DZ * P;
  sg.lineTo(Math.min(fw - 4, ax + sx), Math.min(fh - 4, ay + sy));
  sg.stroke();
  const e: SpriteEntry = {
    file: '', frameW: fw, frameH: fh, frames: 1, fps: 0, anchorX: ax, anchorY: ay, cellsW: 1, cellsH: 1,
    points: { wire: [ax, top + 1], wireL: [ax - 18, top - 4], wireR: [ax + 18, top - 4] },
  };
  return { e, body, density };
}

/**
 * Fallback sprite for a building id at footprint (w, d) (the rotated footprint for non-square buildings).
 * `color` is the building item's colour (items.json, no '#').
 */
export function buildingFallbackSprite(def: BuildingDef, w: number, d: number, color: string | undefined): Sprite {
  const col = color ? `#${color}` : '#8A8070';
  if (def.kind === 'belt') {
    const f = beltFallback(def);
    return proceduralSprite(def.id, f.e, f.body, f.density);
  }
  if (def.kind === 'inserter') {
    const f = inserterFallback(def);
    return proceduralSprite(def.id, f.e, f.body, f.density);
  }
  if (def.kind === 'pole') {
    const f = poleFallback(def);
    return proceduralSprite(def.id, f.e, f.body, f.density);
  }
  const hv = fallbackHeight(def);
  const b = boxGeo(w, d, hv);
  const animated = ANIMATED.has(def.kind);
  const frames = animated ? 5 : 1;
  const fire = (def.cats ?? []).some((c) => FIRE_CATS.has(c)) || (def.kind === 'generator' && def.fuelled === true);
  const chimney: [number, number] | undefined = fire ? [b.gx1 - 12, b.ty0 + 6 - 16] : undefined;
  const body = makeCanvas(b.fw * frames, b.fh);
  const g = ctx2d(body);
  for (let f = 0; f < frames; f++) drawBox(g, f * b.fw, def, b, col, f, frames, chimney);
  const density = makeCanvas(b.fw, b.fh);
  boxShadow(ctx2d(density), 0, b, hv + (chimney ? 0.1 : 0));
  const e: SpriteEntry = {
    file: '', frameW: b.fw, frameH: b.fh, frames, fps: 8, anchorX: b.ax, anchorY: b.ay, cellsW: w, cellsH: d,
  };
  if (animated) {
    e.idle = [0, 0];
    e.work = [1, frames - 1];
  }
  if (chimney) e.emit = [{ x: chimney[0], y: chimney[1], type: 'woodsmoke' }];
  return proceduralSprite(`${def.id}@${w}x${d}`, e, body, density);
}

// ------------------------------------------------------------------------------------------------ inserter arm
/** Draws a procedural inserter arm (no arm sprite): from the pivot to the hand, in screen px. */
export function drawProceduralArm(g: CanvasRenderingContext2D, px: number, py: number, hx: number, hy: number,
  s: number, tier: number): void {
  const paint = TIER_PAINT[tier]!;
  const k = s / P;
  g.lineCap = 'round';
  // elbow raised above the straight line
  const ex = (px + hx) / 2;
  const ey = (py + hy) / 2 - 10 * k;
  g.strokeStyle = shade(paint, 0.45);
  g.lineWidth = Math.max(1.5, 7 * k);
  g.beginPath();
  g.moveTo(px, py);
  g.lineTo(ex, ey);
  g.lineTo(hx, hy);
  g.stroke();
  g.strokeStyle = shade(paint, 1.15);
  g.lineWidth = Math.max(1, 4 * k);
  g.beginPath();
  g.moveTo(px, py);
  g.lineTo(ex, ey);
  g.lineTo(hx, hy);
  g.stroke();
  g.fillStyle = SLATE[800];
  g.beginPath();
  g.arc(hx, hy, Math.max(1.5, 4.5 * k), 0, Math.PI * 2);
  g.fill();
  g.fillStyle = shade(paint, 0.8);
  g.beginPath();
  g.arc(px, py, Math.max(1.5, 5 * k), 0, Math.PI * 2);
  g.fill();
}

// ------------------------------------------------------------------------------------------------ nodes
export const NODE_VARIANTS = 4;

/** A gather node prop: row 0 = full, row 1 = depleted; columns = variants. `color` = the node item's colour. */
export function nodeSprite(kind: string, color: string | undefined): Sprite {
  const col = color ? `#${color}` : '#8A7A6A';
  const tall = kind === 'tree';
  // trees: the frame reaches 1.75 cells right of the trunk and 0.75 below it so the canopy shadow is never clipped
  const fw = tall ? 176 : 112;
  const fh = tall ? 192 : 104;
  const ax = tall ? 64 : 48;
  const ay = tall ? 144 : 64;
  const body = makeCanvas(fw * NODE_VARIANTS, fh * 2);
  const density = makeCanvas(fw * NODE_VARIANTS, fh * 2);
  const g = ctx2d(body);
  const sg = ctx2d(density);
  for (let v = 0; v < NODE_VARIANTS; v++) {
    for (let row = 0; row < 2; row++) {
      const ox = v * fw + ax;
      const oy = row * fh + ay;
      const r = rng(hashStr(kind) + v * 101 + row * 7);
      g.save();
      sg.save();
      g.beginPath();
      g.rect(v * fw, row * fh, fw, fh);
      g.clip();
      sg.beginPath();
      sg.rect(v * fw, row * fh, fw, fh);
      sg.clip();
      drawNode(g, sg, kind, ox, oy, v, row === 1, col, r);
      g.restore();
      sg.restore();
    }
  }
  const e: SpriteEntry = {
    file: '', frameW: fw, frameH: fh, frames: NODE_VARIANTS, fps: 0, anchorX: ax, anchorY: ay, cellsW: 1, cellsH: 1,
    rows: ['full', 'empty'],
  };
  return proceduralSprite(`node:${kind}${color ? `:${color}` : ''}`, e, body, density);
}

function blob(g: CanvasRenderingContext2D, x: number, y: number, rad: number, fill: string | CanvasGradient): void {
  g.fillStyle = fill;
  g.beginPath();
  g.arc(x, y, rad, 0, Math.PI * 2);
  g.fill();
}

function canopy(g: CanvasRenderingContext2D, cx: number, cy: number, R: number, base: string, r: () => number, conical: boolean): void {
  if (conical) {
    const tiers = 4;
    for (let t = 0; t < tiers; t++) {
      const w = R * (1.05 - t * 0.2);
      const y = cy + R * 0.7 - t * R * 0.45;
      g.fillStyle = shade(base, 0.75 + t * 0.08);
      g.beginPath();
      g.moveTo(cx - w, y);
      g.lineTo(cx, y - R * 0.75);
      g.lineTo(cx + w, y);
      g.closePath();
      g.fill();
      g.fillStyle = shade(base, 1.0 + t * 0.1);
      g.beginPath();
      g.moveTo(cx - w * 0.85, y - 2);
      g.lineTo(cx, y - R * 0.75);
      g.lineTo(cx - w * 0.1, y - 3);
      g.closePath();
      g.fill();
    }
    return;
  }
  const puffs: [number, number, number][] = [];
  for (let i = 0; i < 7; i++) {
    const a = r() * Math.PI * 2;
    const d = r() * R * 0.45;
    puffs.push([cx + Math.cos(a) * d, cy + Math.sin(a) * d * 0.8, R * (0.5 + r() * 0.25)]);
  }
  for (const [x, y, rr] of puffs) blob(g, x + 2, y + 3, rr, shade(base, 0.6));
  for (const [x, y, rr] of puffs) blob(g, x, y, rr * 0.92, shade(base, 0.85));
  for (const [x, y, rr] of puffs) blob(g, x - rr * 0.25, y - rr * 0.3, rr * 0.6, shade(base, 1.05));
  for (const [x, y, rr] of puffs) blob(g, x - rr * 0.4, y - rr * 0.45, rr * 0.28, shade(base, 1.28));
  for (let i = 0; i < 26; i++) {
    const a = r() * Math.PI * 2;
    const d = r() * R * 0.9;
    g.fillStyle = r() < 0.5 ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.10)';
    g.fillRect(cx + Math.cos(a) * d, cy + Math.sin(a) * d * 0.8, 2, 2);
  }
}

function rockShape(g: CanvasRenderingContext2D, x: number, y: number, R: number, h: number, base: string, r: () => number): void {
  const n = 9;
  const pts: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const rr = R * (0.75 + r() * 0.3);
    pts.push([x + Math.cos(a) * rr, y + Math.sin(a) * rr * 0.62]);
  }
  // side (darker), then the top shifted up by the height
  g.fillStyle = shade(base, 0.55);
  g.beginPath();
  pts.forEach(([px, py], i) => (i === 0 ? g.moveTo(px, py) : g.lineTo(px, py)));
  g.closePath();
  g.fill();
  const tg = g.createLinearGradient(x - R, y - h - R * 0.6, x + R, y - h + R * 0.6);
  tg.addColorStop(0, shade(base, 1.3));
  tg.addColorStop(1, shade(base, 0.85));
  g.fillStyle = tg;
  g.beginPath();
  pts.forEach(([px, py], i) => {
    const sx = x + (px - x) * 0.86;
    const sy = y - h + (py - y) * 0.86;
    if (i === 0) g.moveTo(sx, sy);
    else g.lineTo(sx, sy);
  });
  g.closePath();
  g.fill();
  g.strokeStyle = shade(base, 0.6);
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(x - R * 0.2, y - h - R * 0.2);
  g.lineTo(x + R * 0.15, y - h + R * 0.15);
  g.stroke();
}

/** An ice block: a tall box seen from the oblique view (pale top, tinted side, see-through edge, a glint). */
function iceBlock(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, base: string, r: () => number): void {
  const tilt = (r() - 0.5) * 3;
  const top = h * 0.32;
  // front face
  const fg = g.createLinearGradient(x, y - h, x, y);
  fg.addColorStop(0, shade(base, 0.95));
  fg.addColorStop(1, mix(shade(base, 0.72), '#5E8CA8', 0.3));
  g.fillStyle = fg;
  g.beginPath();
  g.moveTo(x - w, y);
  g.lineTo(x - w + tilt, y - h + top);
  g.lineTo(x + w + tilt, y - h + top);
  g.lineTo(x + w, y);
  g.closePath();
  g.fill();
  // top face
  g.fillStyle = mix(base, '#FFFFFF', 0.45);
  g.beginPath();
  g.moveTo(x - w + tilt, y - h + top);
  g.lineTo(x - w * 0.7 + tilt, y - h);
  g.lineTo(x + w * 1.1 + tilt, y - h);
  g.lineTo(x + w + tilt, y - h + top);
  g.closePath();
  g.fill();
  // see-through rim and a glint
  g.strokeStyle = 'rgba(255,255,255,0.55)';
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(x - w + tilt, y - h + top);
  g.lineTo(x + w + tilt, y - h + top);
  g.stroke();
  g.strokeStyle = 'rgba(255,255,255,0.8)';
  g.beginPath();
  g.moveTo(x - w * 0.5 + tilt, y - h + top + 3);
  g.lineTo(x - w * 0.5 + tilt * 0.5, y - 3);
  g.stroke();
}

/** A crystal shard: a hexagonal prism with a pointed tip, leaning by `lean` (radians). */
function crystal(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, lean: number, base: string, empty: boolean): void {
  g.save();
  g.translate(x, y);
  g.rotate(lean);
  const tip = empty ? 0 : w * 1.6;
  // dark face (right), lit face (left), tip
  g.fillStyle = shade(base, 0.6);
  g.beginPath();
  g.moveTo(0, 0);
  g.lineTo(w, -1);
  g.lineTo(w, -h);
  g.lineTo(0, -h - tip);
  g.closePath();
  g.fill();
  const lg = g.createLinearGradient(-w, -h, 0, 0);
  lg.addColorStop(0, mix(base, '#FFFFFF', 0.45));
  lg.addColorStop(1, base);
  g.fillStyle = lg;
  g.beginPath();
  g.moveTo(0, 0);
  g.lineTo(-w, -1);
  g.lineTo(-w, -h);
  g.lineTo(0, -h - tip);
  g.closePath();
  g.fill();
  if (empty) {
    g.fillStyle = shade(base, 0.8);
    g.beginPath();
    g.ellipse(0, -h, w, w * 0.45, 0, 0, Math.PI * 2);
    g.fill();
  } else {
    g.strokeStyle = 'rgba(255,255,255,0.7)';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(-w * 0.45, -2);
    g.lineTo(-w * 0.45, -h + 1);
    g.stroke();
  }
  g.restore();
}

function drawNode(g: CanvasRenderingContext2D, sg: CanvasRenderingContext2D, kind: string, x: number, y: number, v: number,
  empty: boolean, col: string, r: () => number): void {
  const shadowBlob = (dx: number, dy: number, rx: number, ry: number, a = 0.85) => {
    sg.save();
    sg.filter = 'blur(2px)';
    sg.fillStyle = `rgba(0,0,0,${a})`;
    sg.beginPath();
    sg.ellipse(x + dx, y + dy, rx, ry, 0, 0, Math.PI * 2);
    sg.fill();
    sg.restore();
  };
  switch (kind) {
    case 'relay_wreck': {
      // a fallen relay mast (era IV: titanium struts, ceramic panels, a gold-foil dish), dusted with regolith
      shadowBlob(6, 4, 30, 12, 0.7);
      g.save();
      g.translate(x, y);
      g.rotate((v - 1.5) * 0.5);
      if (empty) {
        g.fillStyle = '#76736C';
        g.fillRect(-14, -2, 28, 4);
        g.restore();
        break;
      }
      g.strokeStyle = '#5A6170';
      g.lineWidth = 2.5;
      g.beginPath();
      g.moveTo(-30, 4);
      g.lineTo(26, -6);
      g.moveTo(-30, -4);
      g.lineTo(26, -14);
      for (let i = 0; i < 6; i++) {
        g.moveTo(-30 + i * 10, 4 - i * 1.8);
        g.lineTo(-24 + i * 10, -6 - i * 1.8);
      }
      g.stroke();
      g.fillStyle = '#E3E0D8';
      g.strokeStyle = '#A9A59C';
      g.lineWidth = 1;
      g.fillRect(-12 + r() * 4, -2, 14, 9);
      g.strokeRect(-12, -2, 14, 9);
      g.fillStyle = '#C9A03A';
      g.beginPath();
      g.ellipse(22, -12, 9, 6, -0.4, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#8E6A1E';
      g.beginPath();
      g.ellipse(22, -12, 4, 2.5, -0.4, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = 'rgba(156,152,144,0.55)';
      for (let i = 0; i < 5; i++) blob(g, -24 + r() * 44, -6 + r() * 12, 2 + r() * 2.5, 'rgba(156,152,144,0.55)');
      g.restore();
      break;
    }
    case 'tree': {
      const species = v % TERRAIN.trees.length;
      const base = TERRAIN.trees[(v * 2 + 1) % TERRAIN.trees.length]!;
      const conical = species === 1 || species === 3;
      if (empty) {
        g.fillStyle = TERRAIN.trunk[1];
        g.beginPath();
        g.ellipse(x, y, 8, 5, 0, 0, Math.PI * 2);
        g.fill();
        g.fillRect(x - 7, y - 8, 14, 8);
        g.fillStyle = '#B08458';
        g.beginPath();
        g.ellipse(x, y - 8, 7, 4.5, 0, 0, Math.PI * 2);
        g.fill();
        shadowBlob(6, 3, 9, 5, 0.6);
        return;
      }
      const trunkH = 0.55 * HEIGHT_PX;
      const R = 26 + r() * 8;
      const hc = (trunkH + R * 0.75) / HEIGHT_PX;
      // shadow: trunk line + canopy ellipse at the canopy height
      const sx = hc * SHADOW_DX * P;
      const sy = hc * SHADOW_DZ * P;
      sg.save();
      sg.filter = 'blur(2px)';
      sg.strokeStyle = '#000';
      sg.lineWidth = 6;
      sg.beginPath();
      sg.moveTo(x, y);
      sg.lineTo(x + sx * 0.7, y + sy * 0.7);
      sg.stroke();
      sg.fillStyle = 'rgba(0,0,0,0.92)';
      sg.beginPath();
      sg.ellipse(x + sx, y + sy, R * 0.95, R * 0.7, 0, 0, Math.PI * 2);
      sg.fill();
      sg.restore();
      g.fillStyle = TERRAIN.trunk[0];
      g.fillRect(x - 4, y - trunkH - 4, 8, trunkH + 4);
      g.fillStyle = 'rgba(255,255,255,0.15)';
      g.fillRect(x - 4, y - trunkH - 4, 2, trunkH + 4);
      g.fillStyle = 'rgba(0,0,0,0.3)';
      g.beginPath();
      g.ellipse(x, y, 7, 3, 0, 0, Math.PI * 2);
      g.fill();
      canopy(g, x, y - trunkH - R * 0.55, R, base, r, conical);
      return;
    }
    case 'rock': case 'wolframite': case 'malachite': case 'guano': {
      const base = kind === 'rock' ? ['#8B867C', '#7E7A72', '#948F84', '#86827A'][v]! : kind === 'guano' ? '#8B867C' : col;
      const R = empty ? 9 : 18 + r() * 6;
      const h = empty ? 3 : 10 + r() * 6;
      shadowBlob(h * 0.6, 3, R * 0.95, R * 0.55);
      rockShape(g, x, y, R, h, base, r);
      if (!empty && kind === 'guano') {
        for (let i = 0; i < 6; i++) blob(g, x - 8 + r() * 16, y - h - 4 + r() * 8, 2 + r() * 2, '#EDE6D6');
      }
      if (!empty && kind === 'malachite') {
        for (let i = 0; i < 8; i++) blob(g, x - 10 + r() * 20, y - h - 2 + r() * 8, 1.5, '#8FE0B4');
      }
      return;
    }
    case 'fiber': case 'cotton': {
      const n = empty ? 4 : 14;
      shadowBlob(4, 2, 14, 6, 0.4);
      for (let i = 0; i < n; i++) {
        const bx = x - 14 + r() * 28;
        const bh = (empty ? 5 : 14) + r() * (empty ? 4 : 12);
        g.strokeStyle = i % 3 === 0 ? '#9A8F55' : i % 3 === 1 ? '#7F9A45' : '#6F8C3A';
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(bx, y + 2);
        g.quadraticCurveTo(bx + (r() - 0.5) * 8, y - bh * 0.6, bx + (r() - 0.5) * 12, y - bh);
        g.stroke();
      }
      if (!empty && kind === 'cotton') for (let i = 0; i < 6; i++) blob(g, x - 10 + r() * 20, y - 10 - r() * 10, 3, '#F4F2EC');
      return;
    }
    case 'berries': case 'grapes': {
      const leaf = kind === 'grapes' ? '#5E7A3A' : '#3F5E33';
      const R = empty ? 10 : 18;
      shadowBlob(8, 3, R, R * 0.55, 0.7);
      for (let i = 0; i < 6; i++) blob(g, x - R * 0.5 + r() * R, y - R * 0.6 - r() * R * 0.5, R * 0.45, shade(leaf, 0.7 + r() * 0.5));
      if (!empty) {
        for (let i = 0; i < (kind === 'grapes' ? 4 : 9); i++) {
          const bx = x - R * 0.6 + r() * R * 1.2;
          const by = y - R * 0.4 - r() * R * 0.7;
          if (kind === 'grapes') for (let k = 0; k < 5; k++) blob(g, bx + (k % 2) * 3, by + k * 2.5, 2.4, shade(col, 0.9 + (k % 2) * 0.2));
          else blob(g, bx, by, 2.5, col);
        }
      }
      return;
    }
    case 'fish': {
      g.strokeStyle = 'rgba(207,224,218,0.55)';
      g.lineWidth = 1.5;
      for (const rr of [10, 17, 24]) {
        g.beginPath();
        g.ellipse(x, y, rr, rr * 0.55, 0, 0, Math.PI * 2);
        g.stroke();
      }
      if (!empty) {
        g.fillStyle = 'rgba(20,30,34,0.55)';
        g.beginPath();
        g.ellipse(x - 2, y, 9, 3.5, 0.3, 0, Math.PI * 2);
        g.fill();
        g.beginPath();
        g.moveTo(x + 6, y + 2);
        g.lineTo(x + 12, y - 1);
        g.lineTo(x + 12, y + 6);
        g.closePath();
        g.fill();
      }
      return;
    }
    case 'oil': {
      const R = empty ? 8 : 16;
      const og = g.createRadialGradient(x - 3, y - 2, 1, x, y, R);
      og.addColorStop(0, '#3A3440');
      og.addColorStop(0.5, '#151214');
      og.addColorStop(1, '#100E0C');
      g.fillStyle = og;
      g.beginPath();
      g.ellipse(x, y, R, R * 0.6, 0, 0, Math.PI * 2);
      g.fill();
      return;
    }
    case 'shells': {
      shadowBlob(3, 2, 12, 5, 0.3);
      const n = empty ? 2 : 6;
      for (let i = 0; i < n; i++) {
        const sx = x - 14 + r() * 28;
        const sy = y - 6 + r() * 10;
        g.fillStyle = i % 2 ? '#EDE6D6' : '#E4C9C0';
        g.beginPath();
        g.moveTo(sx, sy);
        g.arc(sx, sy, 4.5, Math.PI * 1.1, Math.PI * 1.9);
        g.closePath();
        g.fill();
      }
      return;
    }
    case 'ice': {
      // blocks of ice (Moon craters, Mars' scarp, the icy moons): a few angular chunks, pale and see-through at the
      // edges, a glint on the lit faces; emptied: a thin frost patch
      if (empty) {
        g.fillStyle = 'rgba(230,240,246,0.5)';
        g.beginPath();
        g.ellipse(x, y, 13, 6, 0, 0, Math.PI * 2);
        g.fill();
        for (let i = 0; i < 3; i++) iceBlock(g, x - 8 + r() * 16, y - 1 + r() * 3, 4 + r() * 2, 3, col, r);
        return;
      }
      shadowBlob(9, 4, 22, 10, 0.55);
      const n = 3 + (v % 2);
      const blocks: [number, number, number, number][] = [];
      for (let i = 0; i < n; i++) blocks.push([x - 14 + r() * 28, y - 4 + r() * 9, 8 + r() * 7, 10 + r() * 14]);
      blocks.sort((a, b) => a[1] - b[1]);
      for (const [bx, by, bw, bh] of blocks) iceBlock(g, bx, by, bw, bh, col, r);
      return;
    }
    case 'boulder': {
      // a big rock in the item colour with a smaller one beside it (the Moon's stone, Ceres' nickel-iron)
      const R = empty ? 10 : 22 + r() * 6;
      const h = empty ? 3 : 14 + r() * 6;
      shadowBlob(h * 0.7, 4, R * 1.05, R * 0.6);
      if (!empty) rockShape(g, x + R * 0.75, y + 5, R * 0.38, h * 0.4, shade(col, 0.92), r);
      rockShape(g, x - 2, y, R, h, col, r);
      if (!empty) {
        // pits and dust on the top
        for (let i = 0; i < 4; i++) blob(g, x - R * 0.4 + r() * R * 0.7, y - h - R * 0.2 + r() * R * 0.4, 1.6 + r() * 1.5, shade(col, 0.7));
      }
      return;
    }
    case 'blacksand': {
      // dark mineral sand (ilmenite at the mare shore): a low dark heap, glinting
      const dark = mix(col, '#1E1E22', 0.55);
      const R = empty ? 10 : 20;
      shadowBlob(4, 2, R, R * 0.45, 0.45);
      const mg = g.createRadialGradient(x - R * 0.3, y - R * 0.45, 1, x, y - R * 0.15, R);
      mg.addColorStop(0, shade(dark, 1.5));
      mg.addColorStop(0.6, dark);
      mg.addColorStop(1, shade(dark, 0.7));
      g.fillStyle = mg;
      g.beginPath();
      g.ellipse(x, y - (empty ? 1 : 3), R, R * (empty ? 0.35 : 0.5), 0, Math.PI, 0);
      g.ellipse(x, y, R, R * 0.35, 0, 0, Math.PI);
      g.fill();
      for (let i = 0; i < (empty ? 3 : 12); i++) {
        const a = r() * Math.PI * 2;
        const d = r() * R * 0.75;
        g.fillStyle = i % 3 === 0 ? 'rgba(240,244,250,0.9)' : 'rgba(170,176,190,0.6)';
        g.fillRect(x + Math.cos(a) * d, y - 3 + Math.sin(a) * d * 0.35, 1.5, 1.5);
      }
      return;
    }
    case 'pile': {
      // a soft heap of loose ground (regolith, clay, tholins): a dome with a few clods rolled down its sides
      const R = empty ? 11 : 19 + r() * 4;
      const hh = empty ? 4 : 11 + r() * 4;
      shadowBlob(hh * 0.7, 3, R * 1.05, R * 0.5, 0.6);
      const dg = g.createLinearGradient(x - R * 0.6, y - hh - R * 0.3, x + R * 0.6, y + R * 0.2);
      dg.addColorStop(0, shade(col, 1.3));
      dg.addColorStop(0.55, col);
      dg.addColorStop(1, shade(col, 0.66));
      g.fillStyle = dg;
      g.beginPath();
      g.moveTo(x - R, y);
      g.bezierCurveTo(x - R * 0.7, y - hh * 0.9, x - R * 0.25, y - hh * 1.25, x + R * 0.05, y - hh * 1.2);
      g.bezierCurveTo(x + R * 0.45, y - hh * 1.1, x + R * 0.8, y - hh * 0.6, x + R, y);
      g.ellipse(x, y, R, R * 0.4, 0, 0, Math.PI);
      g.closePath();
      g.fill();
      // grain and clods
      for (let i = 0; i < (empty ? 3 : 9); i++) {
        const px = x - R * 0.8 + r() * R * 1.6;
        const py = y - r() * hh * 0.6 + 2;
        const pr = 1.5 + r() * 2.5;
        blob(g, px, py + 0.8, pr, shade(col, 0.6));
        blob(g, px - pr * 0.25, py - pr * 0.25, pr * 0.7, shade(col, 1.15));
      }
      return;
    }
    case 'crystals': {
      // prismatic shards out of the ground (thorium, sulfides, salts, frosts): lit faces, a dark face, a soft glow
      const n = empty ? 3 : 5 + (v % 3);
      shadowBlob(8, 3, 17, 8, 0.5);
      if (!empty) {
        const glow = g.createRadialGradient(x, y - 10, 2, x, y - 8, 26);
        glow.addColorStop(0, `${col}55`);
        glow.addColorStop(1, `${col}00`);
        g.fillStyle = glow;
        g.fillRect(x - 28, y - 36, 56, 44);
      }
      const shards: [number, number, number, number, number][] = [];
      for (let i = 0; i < n; i++) {
        const lean = (r() - 0.5) * 0.9;
        const hh = empty ? 4 + r() * 3 : 14 + r() * 20;
        shards.push([x - 12 + r() * 24, y - 2 + r() * 6, 3 + r() * 3, hh, lean]);
      }
      shards.sort((a, b) => a[1] - b[1]);
      for (const [sx, sy, w, hh, lean] of shards) crystal(g, sx, sy, w, hh, lean, col, empty);
      return;
    }
    case 'pebbles': {
      // spherules scattered over the ground (Mars' hematite "blueberries", graphite, geyser grit)
      const n = empty ? 5 : 22;
      shadowBlob(3, 2, 20, 8, 0.3);
      for (let i = 0; i < n; i++) {
        const a = r() * Math.PI * 2;
        const d = Math.sqrt(r()) * 22;
        const px = x + Math.cos(a) * d;
        const py = y + Math.sin(a) * d * 0.5;
        const pr = 1.8 + r() * 2.2;
        blob(g, px + 1, py + 1, pr, 'rgba(0,0,0,0.28)');
        const sg2 = g.createRadialGradient(px - pr * 0.35, py - pr * 0.4, 0.3, px, py, pr);
        sg2.addColorStop(0, shade(col, 1.6));
        sg2.addColorStop(0.5, col);
        sg2.addColorStop(1, shade(col, 0.55));
        blob(g, px, py, pr, sg2);
      }
      return;
    }
    default: {
      // a heap of pebbles in the item colour (clay, sand, iron sand, salt, sulfur ...)
      const n = empty ? 4 : 12;
      const R = empty ? 9 : 17;
      shadowBlob(5, 3, R, R * 0.5, 0.55);
      for (let i = 0; i < n; i++) {
        const a = r() * Math.PI * 2;
        const d = r() * R * 0.8;
        const px = x + Math.cos(a) * d;
        const py = y + Math.sin(a) * d * 0.5 - (R - d) * 0.35;
        const pr = 3 + r() * 4;
        blob(g, px, py + 1, pr, shade(col, 0.6));
        blob(g, px, py, pr * 0.9, shade(col, 0.9 + r() * 0.25));
        blob(g, px - pr * 0.3, py - pr * 0.35, pr * 0.35, shade(col, 1.35));
      }
    }
  }
}
