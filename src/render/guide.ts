// The Guide's world marker: a pulsing gold footprint with a bobbing chevron and a label pill over the target, an arrow
// at the screen edge when the target is off-screen, an optional trail of ground chevrons from the player towards it,
// and a map pin in chart mode. Gold = the lore Dawnwater colour ART_DIRECTION 3.3 reserves for story markers; the
// label pill is the tooltip language (opaque slate, 1 px slate-600 border, chamfered TL/BR, a gold spine).
import { DAWNWATER, FONT, hexRgb, SLATE, TEXT } from '../ui/tokens';

/** The Guide's colour (one constant, so the owner can move it with the accent). */
export const GUIDE_GOLD = DAWNWATER;
const [GR, GG, GB] = hexRgb(GUIDE_GOLD);
const gold = (a: number) => `rgba(${GR},${GG},${GB},${a})`;
const INK = 'rgba(14,16,20,0.55)';

/** Screen-edge margins (device px) the edge arrow keeps clear of (HUD plates). */
export interface Inset {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** 0..1..0 breathing over `period` seconds. */
function breathe(now: number, period = 1.6): number {
  return 0.5 - 0.5 * Math.cos((now / period) * Math.PI * 2);
}

/** Path of a rect with the house chamfer (top-left and bottom-right corners cut, ART_DIRECTION 4). */
export function chamferRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, c: number): void {
  const cc = Math.max(0, Math.min(c, w / 3, h / 3));
  g.beginPath();
  g.moveTo(x + cc, y);
  g.lineTo(x + w, y);
  g.lineTo(x + w, y + h - cc);
  g.lineTo(x + w - cc, y + h);
  g.lineTo(x, y + h);
  g.lineTo(x, y + cc);
  g.closePath();
}

/** "label · N" as drawn: the label and the optional distance part. */
function labelParts(label: string, dist: number | undefined): [string, string | undefined] {
  return [label, dist !== undefined && Number.isFinite(dist) ? `${Math.max(0, Math.round(dist))}` : undefined];
}

/**
 * The label pill. (ax, ay) is the anchor point and `anchor` which side of the pill sits on it ('bottom' = the pill is
 * above the point). The pill is kept inside the screen (inset). Returns its rect.
 */
export function labelPill(g: CanvasRenderingContext2D, label: string, dist: number | undefined, ax: number, ay: number,
  anchor: 'bottom' | 'top' | 'left' | 'right', ui: number, W: number, H: number, inset: Inset): [number, number, number, number] {
  const [text, d] = labelParts(label, dist);
  const fUi = `600 ${Math.round(13 * ui)}px ${FONT.ui}`;
  const fNum = `600 ${Math.round(12 * ui)}px ${FONT.num}`;
  g.font = fUi;
  const tw = g.measureText(text).width;
  const sep = d ? '  ·  ' : '';
  const sw = d ? g.measureText(sep).width : 0;
  g.font = fNum;
  const dw = d ? g.measureText(d).width : 0;
  const spine = 3 * ui;
  const padL = 9 * ui;
  const padR = 10 * ui;
  const h = Math.round(24 * ui);
  const w = Math.round(spine + padL + tw + sw + dw + padR);
  let x = anchor === 'left' ? ax : anchor === 'right' ? ax - w : ax - w / 2;
  let y = anchor === 'top' ? ay : anchor === 'bottom' ? ay - h : ay - h / 2;
  const m = 6 * ui;
  x = Math.round(Math.max(m, Math.min(W - m - w, x)));
  y = Math.round(Math.max(m, Math.min(H - m - h, y)));
  const c = 4 * ui;
  // drop shadow (a soft offset plate, cheap: no blur filter)
  g.fillStyle = 'rgba(0,0,0,0.28)';
  chamferRect(g, x + 1 * ui, y + 3 * ui, w, h, c);
  g.fill();
  g.fillStyle = 'rgba(20,23,28,0.95)';
  chamferRect(g, x, y, w, h, c);
  g.fill();
  g.strokeStyle = SLATE[600];
  g.lineWidth = 1;
  chamferRect(g, x + 0.5, y + 0.5, w - 1, h - 1, c);
  g.stroke();
  // spine (follows the chamfer: starts below the cut)
  g.fillStyle = GUIDE_GOLD;
  g.beginPath();
  g.moveTo(x, y + c);
  g.lineTo(x + Math.min(c, spine), y + c - Math.min(c, spine));
  g.lineTo(x + spine, y + c - Math.min(c, spine));
  g.lineTo(x + spine, y + h);
  g.lineTo(x, y + h);
  g.closePath();
  g.fill();
  const ty = y + h / 2 + 0.5 * ui;
  g.textBaseline = 'middle';
  g.textAlign = 'left';
  g.font = fUi;
  g.fillStyle = TEXT.strong;
  let tx = x + spine + padL;
  g.fillText(text, tx, ty);
  tx += tw;
  if (d) {
    g.fillStyle = TEXT.muted;
    g.fillText(sep, tx, ty);
    tx += sw;
    g.font = fNum;
    g.fillStyle = TEXT.body;
    g.fillText(d, tx, ty + 0.5 * ui);
  }
  return [x, y, w, h];
}

/** A thick downward chevron (the marker's pointer) centred at (x, y). */
function downChevron(g: CanvasRenderingContext2D, x: number, y: number, size: number, ui: number): void {
  const w = size / 2;
  const t = size * 0.36;
  g.beginPath();
  g.moveTo(x - w, y - w * 0.55);
  g.lineTo(x, y + w * 0.45);
  g.lineTo(x + w, y - w * 0.55);
  g.lineTo(x + w, y - w * 0.55 + t);
  g.lineTo(x, y + w * 0.45 + t);
  g.lineTo(x - w, y - w * 0.55 + t);
  g.closePath();
  g.lineJoin = 'miter';
  g.strokeStyle = 'rgba(14,16,20,0.85)';
  g.lineWidth = 2.5 * ui;
  g.stroke();
  g.fillStyle = GUIDE_GOLD;
  g.fill();
  // a lighter top facet so the chevron reads as a stamped plate
  g.fillStyle = 'rgba(255,240,200,0.35)';
  g.beginPath();
  g.moveTo(x - w, y - w * 0.55);
  g.lineTo(x, y + w * 0.45);
  g.lineTo(x + w, y - w * 0.55);
  g.lineTo(x + w, y - w * 0.55 + t * 0.35);
  g.lineTo(x, y + w * 0.45 + t * 0.35);
  g.lineTo(x - w, y - w * 0.55 + t * 0.35);
  g.closePath();
  g.fill();
}

/**
 * The on-target marker. `rect` = the target footprint on the ground (screen px); `rise` = how far the target's sprite
 * reaches above it (the chevron and label sit above the sprite); `occupied` = something stands on it (lighter fill);
 * `pointer` = draw the chevron and label (off when the edge arrow carries them).
 */
export function drawGuideTarget(g: CanvasRenderingContext2D, rect: [number, number, number, number], rise: number, occupied: boolean,
  label: string, dist: number | undefined, now: number, ui: number, s: number, W: number, H: number, inset: Inset, pointer = true): void {
  const [x, y, w, h] = rect;
  const p = breathe(now);
  // the marker grows a little with the zoom (the label stays UI-sized)
  const zs = Math.max(0.85, Math.min(1.4, Math.sqrt(s / ui / 48)));
  const c = Math.min(10 * ui * zs, s * 0.18);
  g.save();
  // soft fill
  g.fillStyle = gold((occupied ? 0.06 : 0.12) + (occupied ? 0.05 : 0.08) * p);
  chamferRect(g, x, y, w, h, c);
  g.fill();
  // outline: an ink under-stroke for light ground, then the gold line
  g.lineJoin = 'miter';
  g.strokeStyle = INK;
  g.lineWidth = 4 * ui * zs;
  chamferRect(g, x + 1 * ui, y + 1 * ui, w - 2 * ui, h - 2 * ui, c);
  g.stroke();
  g.strokeStyle = gold(0.72 + 0.28 * p);
  g.lineWidth = 2 * ui * zs;
  g.stroke();
  // ping: an outline that grows out of the footprint and fades, once per breath
  const u = (now % 1.6) / 1.6;
  const e = u * 14 * ui * zs;
  g.strokeStyle = gold(0.75 * (1 - u) * (1 - u));
  g.lineWidth = 1.5 * ui * zs;
  chamferRect(g, x - e, y - e, w + e * 2, h + e * 2, c + e * 0.6);
  g.stroke();
  if (!pointer) {
    g.restore();
    return;
  }
  // chevron + label above the target
  const bob = Math.sin(now * Math.PI * 2 * 0.8) * 3 * ui * zs;
  const cs = Math.round(20 * ui * zs);
  const cx = x + w / 2;
  const cy = Math.max(inset.top + cs + 30 * ui, y - rise - 12 * ui * zs) + bob;
  downChevron(g, cx, cy, cs, ui);
  labelPill(g, label, dist, cx, cy - cs * 0.55 - 6 * ui, 'bottom', ui, W, H, inset);
  g.restore();
}

/** Where the ray from the inset rect's centre towards (tx, ty) leaves the inset rect, and the angle of the ray. */
export function edgePoint(tx: number, ty: number, W: number, H: number, inset: Inset): [number, number, number, 'left' | 'right' | 'top' | 'bottom'] {
  const x0 = inset.left;
  const x1 = W - inset.right;
  const y0 = inset.top;
  const y1 = H - inset.bottom;
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const dx = tx - cx;
  const dy = ty - cy;
  const ang = Math.atan2(dy, dx);
  let t = Infinity;
  let side: 'left' | 'right' | 'top' | 'bottom' = 'right';
  if (dx > 1e-6 && (x1 - cx) / dx < t) { t = (x1 - cx) / dx; side = 'right'; }
  if (dx < -1e-6 && (x0 - cx) / dx < t) { t = (x0 - cx) / dx; side = 'left'; }
  if (dy > 1e-6 && (y1 - cy) / dy < t) { t = (y1 - cy) / dy; side = 'bottom'; }
  if (dy < -1e-6 && (y0 - cy) / dy < t) { t = (y0 - cy) / dy; side = 'top'; }
  if (!Number.isFinite(t)) t = 0;
  return [cx + dx * t, cy + dy * t, ang, side];
}

/** True when (x, y) is inside the screen minus the inset. */
export function insideInset(x: number, y: number, W: number, H: number, inset: Inset): boolean {
  return x >= inset.left && x <= W - inset.right && y >= inset.top && y <= H - inset.bottom;
}

/** The off-screen pointer: a slate disc with a gold ring and an arrow towards the target, and the label beside it. */
export function drawGuideEdge(g: CanvasRenderingContext2D, tx: number, ty: number, label: string, dist: number | undefined, now: number,
  ui: number, W: number, H: number, inset: Inset): void {
  const [px, py, ang, side] = edgePoint(tx, ty, W, H, inset);
  const r = 16 * ui;
  const p = breathe(now, 1.4);
  g.save();
  // ping ring
  const u = (now % 1.4) / 1.4;
  g.strokeStyle = gold(0.6 * (1 - u) * (1 - u));
  g.lineWidth = 1.5 * ui;
  g.beginPath();
  g.arc(px, py, r + u * 12 * ui, 0, Math.PI * 2);
  g.stroke();
  g.fillStyle = 'rgba(0,0,0,0.3)';
  g.beginPath();
  g.arc(px + 1 * ui, py + 3 * ui, r, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = 'rgba(20,23,28,0.94)';
  g.beginPath();
  g.arc(px, py, r, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = gold(0.75 + 0.25 * p);
  g.lineWidth = 2 * ui;
  g.beginPath();
  g.arc(px, py, r - 1 * ui, 0, Math.PI * 2);
  g.stroke();
  // arrow (a solid arrowhead nudging towards the target)
  const nudge = (1.5 + 2 * p) * ui;
  g.translate(px + Math.cos(ang) * nudge, py + Math.sin(ang) * nudge);
  g.rotate(ang);
  g.fillStyle = GUIDE_GOLD;
  g.beginPath();
  g.moveTo(8 * ui, 0);
  g.lineTo(-5 * ui, -7 * ui);
  g.lineTo(-2 * ui, 0);
  g.lineTo(-5 * ui, 7 * ui);
  g.closePath();
  g.fill();
  g.restore();
  // label on the inner side of the arrow
  const gap = r + 8 * ui;
  if (side === 'right') labelPill(g, label, dist, px - gap, py, 'right', ui, W, H, inset);
  else if (side === 'left') labelPill(g, label, dist, px + gap, py, 'left', ui, W, H, inset);
  else if (side === 'top') labelPill(g, label, dist, px, py + gap, 'top', ui, W, H, inset);
  else labelPill(g, label, dist, px, py - gap, 'bottom', ui, W, H, inset);
}

/**
 * Ground trail: flat chevrons from the player towards the target, marching forward, fading with distance (at most
 * `maxCells`). Ground plane rotation is exact on screen (square-grid projection), so the chevrons are just rotated.
 */
export function drawGuideTrail(g: CanvasRenderingContext2D, px: number, pz: number, gx: number, gz: number, stop: number,
  ox: number, oy: number, s: number, ui: number, now: number, maxCells = 12): void {
  const dx = gx - px;
  const dz = gz - pz;
  const D = Math.hypot(dx, dz);
  const end = Math.min(maxCells, D - stop);
  if (end < 1.4) return;
  const ux = dx / D;
  const uz = dz / D;
  const ang = Math.atan2(dz, dx);
  const step = 0.9;
  const phase = (now * 1.5) % step;
  const w = Math.max(8 * ui, 0.34 * s);
  g.save();
  g.lineJoin = 'round';
  for (let t = 0.75 + phase; t <= end; t += step) {
    const fadeIn = Math.min(1, Math.max(0, (t - 0.75) / 0.7));
    const fadeOut = Math.min(1, Math.max(0, (end - t) / 0.9));
    const far = 1 - 0.65 * (t / maxCells);
    const a = 0.92 * fadeIn * fadeOut * far;
    if (a <= 0.02) continue;
    const x = ox + (px + ux * t) * s;
    const y = oy + (pz + uz * t) * s;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.translate(x, y);
    g.rotate(ang);
    // a solid arrowhead with a notched back (reads as "this way" at any angle)
    g.beginPath();
    g.moveTo(w * 0.5, 0);
    g.lineTo(-w * 0.45, -w * 0.5);
    g.lineTo(-w * 0.18, 0);
    g.lineTo(-w * 0.45, w * 0.5);
    g.closePath();
    g.globalAlpha = a * 0.6;
    g.strokeStyle = 'rgba(14,16,20,1)';
    g.lineWidth = Math.max(1.5, 2 * ui);
    g.stroke();
    g.globalAlpha = a;
    g.fillStyle = GUIDE_GOLD;
    g.fill();
  }
  g.restore();
}

/** Chart mode: a map pin on the target with a soft ping at its tip. */
export function drawGuidePin(g: CanvasRenderingContext2D, x: number, y: number, now: number, ui: number): void {
  const u = (now % 1.6) / 1.6;
  g.save();
  g.strokeStyle = gold(0.7 * (1 - u) * (1 - u));
  g.lineWidth = 1.5 * ui;
  g.beginPath();
  g.ellipse(x, y, (3 + u * 14) * ui, (3 + u * 14) * ui * 0.6, 0, 0, Math.PI * 2);
  g.stroke();
  const r = 9 * ui;
  const hy = y - 22 * ui;
  g.beginPath();
  g.moveTo(x, y);
  g.lineTo(x - r * 0.82, hy + r * 0.5);
  g.arc(x, hy, r, Math.PI * 0.8, Math.PI * 0.2);
  g.closePath();
  g.fillStyle = GUIDE_GOLD;
  g.fill();
  g.strokeStyle = 'rgba(14,16,20,0.9)';
  g.lineWidth = 1.5 * ui;
  g.stroke();
  g.fillStyle = SLATE[950];
  g.beginPath();
  g.arc(x, hy, 3.4 * ui, 0, Math.PI * 2);
  g.fill();
  g.restore();
}
