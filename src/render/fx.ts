// Cosmetic effects: stateless particles from sprite emitters while a building works (ART_DIRECTION 6.10: smoke and
// steam puffs, additive embers, electric arc crackle, thin vent vapour), floating world labels ("+1 Wood"), and little
// chip bursts when the player gathers. Particles are a pure function of (time, emitter seed): no per-particle state.
import { EMITTER, FONT, hexRgb, mix, WORLD } from '../ui/tokens';
import { hash3 } from './noise';
import { haloText } from './procedural';
import { HEIGHT_PX, P } from './projection';
import { ctx2d, makeCanvas } from './sprites';

const puffCache = new Map<string, HTMLCanvasElement>();
/** A soft round puff of one colour (64 px, cached): smoke, steam, the planets' plumes (sky.ts). */
export function puffSprite(color: string): HTMLCanvasElement {
  return puff(color);
}
function puff(color: string): HTMLCanvasElement {
  let c = puffCache.get(color);
  if (!c) {
    c = makeCanvas(64, 64);
    const g = ctx2d(c);
    const [r, gg, b] = hexRgb(color);
    const grad = g.createRadialGradient(28, 28, 2, 32, 32, 31);
    grad.addColorStop(0, `rgba(${r},${gg},${b},1)`);
    grad.addColorStop(0.55, `rgba(${r},${gg},${b},0.55)`);
    grad.addColorStop(1, `rgba(${r},${gg},${b},0)`);
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    puffCache.set(color, c);
  }
  return c;
}

/** A small additive glow dot (embers, arc flash): hot core, soft rim. */
const glowCache = new Map<string, HTMLCanvasElement>();
function glow(color: string): HTMLCanvasElement {
  let c = glowCache.get(color);
  if (!c) {
    c = makeCanvas(32, 32);
    const g = ctx2d(c);
    const [r, gg, b] = hexRgb(color);
    const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.18, `rgba(${r},${gg},${b},0.95)`);
    grad.addColorStop(0.5, `rgba(${r},${gg},${b},0.28)`);
    grad.addColorStop(1, `rgba(${r},${gg},${b},0)`);
    g.fillStyle = grad;
    g.fillRect(0, 0, 32, 32);
    glowCache.set(color, c);
  }
  return c;
}

/** Puff emitters from the tokens (woodsmoke, coalsmoke, steam, embers, process, vapour). */
type PuffKind = keyof Omit<typeof EMITTER, 'windPxPerS' | 'budget'>;
/** Every emitter look the renderer knows: the puff kinds plus the electric arc crackle (ART_DIRECTION 6.10). */
export type EmitterKind = PuffKind | 'arc_sparks';

/** ART_DIRECTION 6.10 "arc sparks": #9FD8FF, bursts, 0.3 s, no rise, 1-2 px lines, additive. */
const ARC = { color: '#9FD8FF', core: '#EAF6FF', life: 0.32, slot: 0.22, chance: 0.72, bolts: [2, 5] as const, len: [10, 22] as const };

/** sprites.json `emit[].type` -> the look that draws it (unknown types smoke like wood, the era I default). */
export function emitterKind(type: string): EmitterKind {
  if (type === 'arc_sparks' || type === 'arc' || type === 'sparks') return 'arc_sparks';
  if (type === 'vent_vapour' || type === 'vent_vapor' || type === 'vapor') return 'vapour';
  if (type in EMITTER && type !== 'windPxPerS' && type !== 'budget') return type as PuffKind;
  return 'woodsmoke';
}

export interface SmokeSource {
  /** screen px of the emitter at the current zoom */
  sx: number;
  sy: number;
  kind: EmitterKind;
  seed: number;
  /** puff colour override (process smoke tinted toward the output item, ART_DIRECTION 6.9) */
  color?: string;
}

/** Process smoke colour: the main output item's colour at 30% over the token grey. */
export function processTint(itemColor: string | undefined): string | undefined {
  if (!itemColor) return undefined;
  return mix(EMITTER.process.color, itemColor.startsWith('#') ? itemColor : `#${itemColor}`, 0.3);
}

/** Draws the particles of every source at game time `t` (seconds); returns how many were drawn. */
export function drawSmoke(g: CanvasRenderingContext2D, sources: SmokeSource[], t: number, s: number): number {
  const k = s / P;
  let n = 0;
  g.save();
  // puffs first (normal blending), then the additive kinds on top so they are not veiled by smoke
  for (const src of sources) {
    if (src.kind === 'arc_sparks' || src.kind === 'embers') continue;
    const e = EMITTER[src.kind];
    const vapour = src.kind === 'vapour';
    const img = puff(src.color ?? e.color);
    const live = Math.ceil(e.rate * e.life);
    const base = Math.floor(t * e.rate);
    for (let i = 0; i < live; i++) {
      if (n >= EMITTER.budget) break;
      const id = base - i;
      const birth = id / e.rate + hash3(id, src.seed, 1) * (0.6 / e.rate);
      const age = t - birth;
      if (age < 0 || age > e.life) continue;
      const u = age / e.life;
      const jx = (hash3(id, src.seed, 2) - 0.5) * (vapour ? 3 : 6);
      const x = src.sx + (jx + EMITTER.windPxPerS * age + Math.sin(age * 2 + src.seed) * 2) * k;
      const y = src.sy - e.rise * (vapour ? 1.8 : 1) * age * k;
      const size = (e.size0 + (e.size1 - e.size0) * u) * k;
      const a = e.alpha * (1 - u) * Math.min(1, age / 0.25);
      if (vapour) {
        // vapour is thin: a narrow, tall wisp with a fainter tail back towards the vent (reads as a column)
        const w = size * 1.5;
        g.globalAlpha = Math.min(0.85, a * 1.7);
        g.drawImage(img, x - w * 0.34, y - w * 0.66, w * 0.68, w * 1.32);
        g.globalAlpha = Math.min(0.85, a * 1.0);
        g.drawImage(img, x - w * 0.24 - 1.5 * k, y - w * 0.1, w * 0.48, w * 1.0);
      } else {
        g.globalAlpha = a;
        g.drawImage(img, x - size / 2, y - size / 2, size, size);
      }
      n++;
    }
  }
  g.globalCompositeOperation = 'lighter';
  for (const src of sources) {
    if (n >= EMITTER.budget) break;
    if (src.kind === 'embers') n += drawEmbers(g, src, t, k, EMITTER.budget - n);
    else if (src.kind === 'arc_sparks') n += drawArc(g, src, t, k, EMITTER.budget - n);
  }
  g.restore();
  return n;
}

/** Embers: 2 px hot points rising fast with jitter, additive (ART_DIRECTION 6.10). */
function drawEmbers(g: CanvasRenderingContext2D, src: SmokeSource, t: number, k: number, budget: number): number {
  const e = EMITTER.embers;
  const img = glow(e.color);
  const live = Math.ceil(e.rate * e.life);
  const base = Math.floor(t * e.rate);
  let n = 0;
  for (let i = 0; i < live && n < budget; i++) {
    const id = base - i;
    const birth = id / e.rate + hash3(id, src.seed, 1) * (0.9 / e.rate);
    const age = t - birth;
    if (age < 0 || age > e.life) continue;
    const u = age / e.life;
    const drift = (hash3(id, src.seed, 2) - 0.5) * 14;
    const x = src.sx + (drift * u + EMITTER.windPxPerS * age + Math.sin(age * 23 + id) * 1.2) * k;
    const y = src.sy - (e.rise * age - 6 * age * age) * k;
    const r = Math.max(1.2, 3.2 * k) * (1 - u * 0.5);
    g.globalAlpha = e.alpha * (1 - u) * (0.7 + 0.3 * Math.sin(age * 40 + id));
    g.drawImage(img, x - r, y - r, r * 2, r * 2);
    n++;
  }
  return n;
}

/**
 * Arc sparks: short-lived bursts of jagged electric bolts around the emitter, re-jittered every 1/30 s so they crackle,
 * plus a brief flash at the root. Bursts come in 0.24 s slots, most slots fire, each lives 0.3 s.
 */
function drawArc(g: CanvasRenderingContext2D, src: SmokeSource, t: number, k: number, budget: number): number {
  const img = glow(ARC.color);
  const slot0 = Math.floor(t / ARC.slot);
  const flick = Math.floor(t * 30);
  let n = 0;
  // a steady, flickering corona so a working emitter reads between discharges
  const cr = Math.max(3, 7 * k);
  g.globalAlpha = 0.28 + 0.22 * hash3(flick, src.seed, 30);
  g.drawImage(img, src.sx - cr, src.sy - cr, cr * 2, cr * 2);
  for (let si = slot0 - 1; si <= slot0 && n < budget; si++) {
    if (hash3(si, src.seed, 31) > ARC.chance) continue;
    const birth = si * ARC.slot + hash3(si, src.seed, 32) * ARC.slot * 0.5;
    const age = t - birth;
    if (age < 0 || age > ARC.life) continue;
    const u = age / ARC.life;
    const fade = (1 - u) * (1 - u);
    // root flash
    const fr = Math.max(3, 9 * k) * (1.2 - u);
    g.globalAlpha = 0.85 * fade;
    g.drawImage(img, src.sx - fr, src.sy - fr, fr * 2, fr * 2);
    const bolts = ARC.bolts[0] + Math.floor(hash3(si, src.seed, 33) * (ARC.bolts[1] - ARC.bolts[0] + 1));
    for (let b = 0; b < bolts && n < budget; b++) {
      const a0 = hash3(si * 7 + b, src.seed, 34) * Math.PI * 2;
      const len = (ARC.len[0] + hash3(si * 7 + b, src.seed, 35) * (ARC.len[1] - ARC.len[0])) * k * (0.6 + 0.4 * Math.min(1, age / 0.06));
      const segs = 4;
      g.beginPath();
      g.moveTo(src.sx, src.sy);
      let x = src.sx;
      let y = src.sy;
      for (let j = 1; j <= segs; j++) {
        const jit = (hash3(flick + j * 13, b + si * 5, src.seed) - 0.5) * 1.1;
        const a = a0 + jit;
        const step = len / segs;
        x += Math.cos(a) * step;
        y += Math.sin(a) * step * 0.8;
        g.lineTo(x, y);
      }
      // a soft outer stroke and a hot 1 px core
      g.globalAlpha = 0.45 * fade;
      g.strokeStyle = ARC.color;
      g.lineWidth = Math.max(1.5, 2.6 * k);
      g.lineCap = 'round';
      g.lineJoin = 'round';
      g.stroke();
      g.globalAlpha = 0.95 * fade;
      g.strokeStyle = ARC.core;
      g.lineWidth = Math.max(0.8, 1.1 * k);
      g.stroke();
      n++;
    }
  }
  return n;
}

interface Floater {
  text: string;
  x: number;
  z: number;
  h: number;
  t0: number;
  color: string;
}

interface Chip {
  x: number;
  z: number;
  vx: number;
  vz: number;
  vh: number;
  t0: number;
  color: string;
}

export class Effects {
  private floaters: Floater[] = [];
  private chips: Chip[] = [];

  /** A rising label at world (x, z), `h` cells above the ground. */
  float(text: string, x: number, z: number, now: number, color: string = WORLD.floatGood, h = 0.8): void {
    // nudge up if another label is still rising at the same spot
    const near = this.floaters.filter((f) => Math.abs(f.x - x) < 1 && Math.abs(f.z - z) < 1 && now - f.t0 < 0.4).length;
    this.floaters.push({ text, x, z, h: h + near * 0.35, t0: now, color });
    if (this.floaters.length > 40) this.floaters.shift();
  }

  burst(x: number, z: number, color: string, now: number, n = 7): void {
    for (let i = 0; i < n; i++) {
      const a = hash3(i, Math.floor(now * 1000), 9) * Math.PI * 2;
      const sp = 0.8 + hash3(i, Math.floor(now * 1000), 10) * 1.2;
      this.chips.push({ x, z, vx: Math.cos(a) * sp, vz: Math.sin(a) * sp * 0.6, vh: 1.5 + hash3(i, 3, Math.floor(now * 100)) * 1.5, t0: now, color });
    }
    if (this.chips.length > 120) this.chips.splice(0, this.chips.length - 120);
  }

  draw(g: CanvasRenderingContext2D, ox: number, oy: number, s: number, now: number, ui = 1): void {
    const hp = (HEIGHT_PX * s) / P;
    // chips (ballistic, 0.6 s)
    this.chips = this.chips.filter((c) => now - c.t0 < 0.6);
    for (const c of this.chips) {
      const t = now - c.t0;
      const x = c.x + c.vx * t;
      const z = c.z + c.vz * t;
      const h = Math.max(0, c.vh * t - 6 * t * t);
      g.globalAlpha = 1 - t / 0.6;
      g.fillStyle = c.color;
      const r = Math.max(1.5, s * 0.05);
      g.fillRect(ox + x * s - r / 2, oy + z * s - h * hp - r / 2, r, r);
    }
    g.globalAlpha = 1;
    // floating labels (1.4 s)
    this.floaters = this.floaters.filter((f) => now - f.t0 < 1.4);
    g.font = `700 ${Math.round(14 * ui)}px ${FONT.ui}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (const f of this.floaters) {
      const t = (now - f.t0) / 1.4;
      g.globalAlpha = t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3;
      haloText(g, f.text, Math.round(ox + f.x * s), Math.round(oy + f.z * s - (f.h + t * 0.7) * hp), f.color, WORLD.labelHalo, 3 * ui);
    }
    g.globalAlpha = 1;
  }
}
