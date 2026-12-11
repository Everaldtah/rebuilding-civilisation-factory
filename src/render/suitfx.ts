// The Starward Suit's effects round the player (sprites.json fx/: suit_thruster, suit_escort_drone, suit_deflector,
// suit_sounder_ping, suit_recall_flash, suit_dash_trail). The game fills a SuitFxDraw from the sim's suit state each
// frame; nothing here keeps state. Each effect is skipped while its sheet has not loaded (the fx/ folder loads on first
// use), so the procedural blasts and floats the sim's events already show stay the fallback.
import type { Actor } from './people';
import { P } from './projection';
import { drawScaled, loopCell, type Sprite, type SpriteStore } from './sprites';

/** What the suit shows this frame (game.ts suitDraw). Positions in cells, ages in seconds. */
export interface SuitFxDraw {
  /** flight state: thrust (full flame), glide (half), void (full), fall (none) */
  fly?: 'thrust' | 'glide' | 'void' | 'fall';
  /** escort drones circling the player, and their lamp colour (hex, no #) */
  drones: number;
  droneHex?: string;
  /** deflector charge 0..1 (0: no deflector or empty) */
  shield: number;
  /** deposits the sounder marked */
  marks: { x: number; z: number }[];
  /** a Blink Jets dash: from, to, seconds since */
  dash?: { x0: number; z0: number; x1: number; z1: number; age: number };
  /** Recall Beacon / Lifeline flashes (where the player left and where they arrived) */
  flashes: { x: number; z: number; age: number }[];
}

/** a dash trail fades over this long (s) */
export const DASH_FADE = 0.25;

function real(store: SpriteStore, id: string): Sprite | undefined {
  const sp = store.get(id);
  return sp && !sp.procedural ? sp : undefined;
}

/** The pack's nozzle (screen px) for the player's actor: on the back, about waist height. */
function nozzle(a: Actor, s: number): [number, number] {
  const k = s / P;
  const f = a.facing ?? 0;
  return [a.x - Math.sin(f) * 7 * k, a.y - 24 * k + Math.cos(f) * 3 * k];
}

/** The pack faces away from the viewer (the player faces south-ish): the flame shows behind the body. */
export function packBehind(a: Actor): boolean {
  return -Math.cos(a.facing ?? 0) > 0.05;
}

/** The thruster flame under the pack (drawn before the body when the pack is on the far side, after it otherwise). */
export function drawSuitThrust(g: CanvasRenderingContext2D, store: SpriteStore, a: Actor, fx: SuitFxDraw, s: number, now: number): void {
  if (!fx.fly || fx.fly === 'fall') return;
  const sp = real(store, 'suit_thruster');
  if (!sp) return;
  const [x, y] = nozzle(a, s);
  const [c, r] = loopCell(sp, now);
  g.globalCompositeOperation = 'lighter';
  g.globalAlpha = fx.fly === 'glide' ? 0.5 : 1;
  sp.sheet.draw(g, c, r, x, y, sp.e.anchorX, sp.e.anchorY, s);
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'source-over';
}

/** The deflector weave round the player and the escort drones circling overhead (after the body). */
export function drawSuitFront(g: CanvasRenderingContext2D, store: SpriteStore, a: Actor, fx: SuitFxDraw, s: number, now: number): void {
  const k = s / P;
  if (fx.shield > 0.02) {
    const sp = real(store, 'suit_deflector');
    if (sp) {
      const [c, r] = loopCell(sp, now);
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = 0.35 + 0.65 * Math.min(1, fx.shield);
      sp.sheet.draw(g, c, r, a.x, a.y - 24 * k, sp.e.anchorX, sp.e.anchorY, s * (1 + 0.2 * Math.min(1, fx.shield)));
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
    }
  }
  if (fx.drones > 0) {
    const sp = real(store, 'suit_escort_drone');
    if (sp) {
      const n = Math.min(6, fx.drones);
      for (let i = 0; i < n; i++) {
        const an = now * 1.3 + (i * Math.PI * 2) / n;
        const [c, r] = loopCell(sp, now + i * 0.03);
        sp.sheet.draw(g, c, r, a.x + Math.cos(an) * 0.8 * s, a.y - 46 * k + Math.sin(an) * 0.35 * s, sp.e.anchorX, sp.e.anchorY, s);
      }
    }
  }
}

/** On the ground and in the air round it: the sounder's marks, the dash trail, the recall flashes. */
export function drawSuitWorld(g: CanvasRenderingContext2D, store: SpriteStore, fx: SuitFxDraw, ox: number, oy: number, s: number,
  now: number): void {
  if (fx.marks.length) {
    const sp = real(store, 'suit_sounder_ping');
    if (sp) {
      for (const m of fx.marks) {
        const [c, r] = loopCell(sp, now);
        sp.sheet.draw(g, c, r, ox + m.x * s, oy + m.z * s, sp.e.anchorX, sp.e.anchorY, s);
      }
    }
  }
  const d = fx.dash;
  if (d && d.age < DASH_FADE) {
    const sp = real(store, 'suit_dash_trail');
    if (sp) {
      // the head (+x in the sheet) at the player, stretched back over the dash to where it started
      const x1 = ox + d.x1 * s;
      const y1 = oy + d.z1 * s;
      const len = Math.hypot(d.x1 - d.x0, d.z1 - d.z0) * s;
      const back = Math.max(1, sp.e.anchorX);
      g.save();
      g.translate(x1, y1 - 20 * (s / P));
      g.rotate(Math.atan2(d.z1 - d.z0, d.x1 - d.x0));
      g.scale(Math.max(s / P, len / back) / (s / P), 1);
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = 1 - d.age / DASH_FADE;
      sp.sheet.draw(g, 0, 0, 0, 0, sp.e.anchorX, sp.e.anchorY, s);
      g.restore();
    }
  }
  if (fx.flashes.length) {
    const sp = real(store, 'suit_recall_flash');
    if (sp) {
      g.globalCompositeOperation = 'lighter';
      for (const f of fx.flashes) {
        const [c, r] = loopCell(sp, f.age, 0, true);
        drawScaled(g, sp, c, r, ox + f.x * s, oy + f.z * s - 24 * (s / P), (s / P) * 1.6);
      }
      g.globalCompositeOperation = 'source-over';
    }
  }
}

/** Sheet ids of the suit's effects (fetched together the first time a suit is worn). */
export const SUIT_FX = ['suit_thruster', 'suit_escort_drone', 'suit_deflector', 'suit_sounder_ping', 'suit_recall_flash', 'suit_dash_trail'];
