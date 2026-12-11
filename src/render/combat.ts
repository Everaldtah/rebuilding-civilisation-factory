// Fights in the world (the Roblox edition's Survival / Defenses / Vehicles visuals). Until combat sprites ship
// (art/REQUESTS.md lists them) creatures, raiders and machines are drawn procedurally; human bosses use their character
// sheets. Creatures, statues and machines join the y-sorted actor pass; telegraph rings and decoys sit on the ground;
// shots, blasts and the player's hurt / stone tint are short-lived effects fed by sim events (CombatFx).
import { AMBER, FONT, hexRgb, mix, rgba, SLATE, STATE, TEXT, VIOLET, WORLD } from '../ui/tokens';
import { hash3 } from './noise';
import { charFrame, charRow, charSheet, drawFigure, figureColours, isCharSheet, type Actor, type Anim } from './people';
import { haloText } from './procedural';
import { HEIGHT_PX, P } from './projection';
import { ctx2d, frameCell, makeCanvas, type Sprite, type SpriteStore } from './sprites';

// ------------------------------------------------------------------------------------------------ frame data
/** A creature, raider, robot or boss (CombatView creatures, interpolated). */
export interface UnitDraw {
  id: number;
  kind: string;
  /** machine / creature look id (minions), else the kind */
  look?: string;
  /** a human boss's character sheet id */
  char?: string;
  /** the enemy def: a human boss in a machine (wynn_air, Halden's squadron) shows the machine's own units/ sheet */
  def?: string;
  name: string;
  x: number;
  z: number;
  /** radians clockwise from north */
  facing: number;
  size: number;
  moving: boolean;
  flying: boolean;
  boss: boolean;
  hostile: boolean;
  hp: number;
  max: number;
  /** seconds since the last hit (undefined: never) */
  hitAgo?: number;
  /** seconds into its attack swing (the sheet's `attack` anim; undefined: not attacking) */
  attackAgo?: number;
  /** seconds since it died (kept a moment for the sheet's `death` anim; not pickable, no bar) */
  dyingAgo?: number;
  stunned: boolean;
  waiting?: boolean;
  shield?: boolean;
  /** a person sheet without an `attack` anim swings its `work` anim instead (Versus fighters) */
  workSwing?: boolean;
  /** a team band across the chest in this colour (Versus fighters: drawBand) */
  band?: string;
}

/** A standing (stilled) statue; `open` = it can be revived now. */
export interface StatueDraw {
  id: string;
  char?: string;
  x: number;
  z: number;
  facing: number;
  open: boolean;
  /** 0..1 through the amber revival (the statue was just revived: stone gives way to the living colours) */
  reviving?: number;
}

/** A machine out of its bay. `size` in studs (data), `dome` = projected dome radius in cells. */
export interface MechDraw {
  vid: string;
  id: string;
  x: number;
  z: number;
  facing: number;
  size: number;
  hp: number;
  maxHp: number;
  wreck: boolean;
  stone: boolean;
  warming: boolean;
  piloted: boolean;
  exo: boolean;
  dome?: number;
  /** seconds into its weapon's swing (the sheet's `attack` anim, e.g. the Colossus' Solar Lance) */
  attackAgo?: number;
  /** the swing's target (cells): the Solar Lance runs from the sheet's `lens` point towards it */
  aim?: [number, number];
  /** an enemy machine (a Versus guard / fleet unit on the other side): its bar is red */
  hostile?: boolean;
}

/** A boss / unit attack about to land: centre and radius in cells, u = 0..1 of its wind-up. */
export interface RingDraw {
  x: number;
  z: number;
  r: number;
  u: number;
  stone: boolean;
}

export interface CombatDraw {
  units: UnitDraw[];
  statues: StatueDraw[];
  mechs: MechDraw[];
  rings: RingDraw[];
  decoys: [number, number][];
  /** the player is stone (tinted ash-violet) / blacked out (not drawn) */
  stone?: boolean;
  dead?: boolean;
}

/** What a combat actor is (Actor.combat). */
export type CombatActor =
  | { kind: 'unit'; u: UnitDraw; own?: boolean }
  | { kind: 'statue'; st: StatueDraw }
  | { kind: 'mech'; m: MechDraw; own?: boolean };

/** Hit reaction length (s): a sheet's 'hit' anim plays this long after a blow, and the white flash fades over it. */
const HIT_SECS = 0.22;
/** A fallen unit with a `death` anim stays this long (s), fading out over the last DEATH_FADE. */
export const DYING_SECS = 1.4;
const DEATH_FADE = 0.4;

/** Ash-violet of the stilling and the amber of revival (ART_DIRECTION palette). */
export const STONE = VIOLET[500];
export const REVIVE = AMBER[500];

const UNIT_COLOR: Record<string, string> = { raider: '8E3B2E' };

// ------------------------------------------------------------------------------------------------ actors
/** Actors for this frame's units, statues and machines (the renderer culls and y-sorts them with the people). */
export function combatActors(store: SpriteStore, d: CombatDraw, ox: number, oy: number, s: number, now: number,
  vx0: number, vx1: number, vz0: number, vz1: number, out: Actor[]): void {
  for (const st of d.statues) {
    if (st.x < vx0 || st.x > vx1 || st.z < vz0 - 1 || st.z > vz1) continue;
    const a = baseActor(ox + st.x * s, oy + st.z * s, st.z + 0.2, facing8(st.facing), 'idle', 0, VIOLET[400]);
    const sp = charSheet(store, st.char);
    if (sp) setSheet(a, sp, 'idle', 0);
    a.person = `statue:${st.id}`;
    a.combat = { kind: 'statue', st };
    out.push(a);
  }
  for (const m of d.mechs) {
    if (m.x < vx0 - 2 || m.x > vx1 + 2 || m.z < vz0 - 1 || m.z > vz1 + 2) continue;
    const a = baseActor(ox + m.x * s, oy + m.z * s, m.z + (m.exo ? 0.21 : 0.2), facing8(m.facing), m.piloted && !m.wreck ? 'walk' : 'idle', now, '7A8590');
    a.person = `mech:${m.vid}`;
    // a machine's own 8-direction sheet (art/REQUESTS.md), drawn at its authored size; else the procedural frame
    const own = m.exo ? undefined : store.get(m.id);
    if (isCharSheet(own)) {
      const swing = !m.wreck && !m.stone && m.attackAgo !== undefined && m.attackAgo < animSecs(own, 'attack');
      if (swing) setSheet(a, own, 'attack', m.attackAgo!);
      else setSheet(a, own, m.wreck ? 'death' : m.piloted && !m.stone ? 'walk' : 'idle', m.wreck ? 99 : now);
    }
    a.combat = { kind: 'mech', m, ...(a.sp ? { own: true } : {}) };
    out.push(a);
  }
  for (const u of d.units) {
    const r = 0.5 * u.size + 1;
    if (u.x < vx0 - r || u.x > vx1 + r || u.z < vz0 - 1 || u.z > vz1 + r) continue;
    const dir = facing8(u.facing);
    const anim = u.moving ? 'walk' : 'idle';
    const a = baseActor(ox + u.x * s, oy + u.z * s, u.z + 0.2, dir, anim, now + (u.id % 7) * 0.31, UNIT_COLOR[u.kind] ?? 'B07FE8');
    // a creature's own sheet (keyed by its look or kind: art/REQUESTS.md) is drawn at its authored size; a story
    // character's person sheet is scaled up by the unit's size
    const craft = u.char && u.def && u.def !== u.char ? store.get(u.def) : undefined;
    const own = u.char ? (craft?.e.file.startsWith('units/') ? craft : undefined) : store.get(u.look ?? u.kind) ?? store.get(u.kind);
    let ownSheet = false;
    // a story character's person sheet (orrin, soren, halden, corve) plays the same combat anims, scaled by its size
    const sheet = isCharSheet(own) ? own : u.char ? charSheet(store, u.char) : undefined;
    // the fallen: only a sheet with a fall shows them (procedural bodies vanish at once, as before)
    if (u.dyingAgo !== undefined && !(sheet && hasAnim(sheet, 'death'))) continue;
    if (sheet) {
      const [anim, t] = unitAnim(sheet, u, a.t);
      setSheet(a, sheet, anim, t);
      ownSheet = sheet === own;
    }
    if (u.dyingAgo === undefined) a.person = `unit:${u.id}`;
    a.label = u.name;
    a.combat = { kind: 'unit', u, ...(ownSheet ? { own: true } : {}) };
    out.push(a);
  }
}

function baseActor(x: number, y: number, key: number, dir: number, anim: Actor['anim'], t: number, color: string): Actor {
  return { key, x, y, row: 0, col: 0, sheetRow: 0, dir, anim, t, color, ring: false, tag: false, player: false };
}

function hasAnim(sp: Sprite, anim: string): boolean {
  return !!(sp.e['anims'] as Record<string, unknown> | undefined)?.[anim];
}

/** Seconds an anim of a sheet lasts (its frame range at the sheet's fps); 0 when the sheet has none. */
function animSecs(sp: Sprite, anim: string): number {
  const r = (sp.e['anims'] as Record<string, [number, number]> | undefined)?.[anim];
  return r ? (r[1] - r[0] + 1) / (sp.e.fps || 8) : 0;
}

/**
 * The anim a unit's sheet plays and its clock: the fall once dead (held on its last frame), the swing of an attack (read
 * by name from `anims`; a sheet without one skips it), the flinch after a blow, else fly / walk / idle.
 */
export function unitAnim(sp: Sprite, u: Pick<UnitDraw, 'dyingAgo' | 'attackAgo' | 'hitAgo' | 'moving' | 'flying' | 'workSwing'>, t: number): [Anim, number] {
  if (u.dyingAgo !== undefined && hasAnim(sp, 'death')) return ['death', u.dyingAgo];
  if (u.attackAgo !== undefined && u.attackAgo < animSecs(sp, 'attack')) return ['attack', u.attackAgo];
  if (u.workSwing && u.attackAgo !== undefined && !hasAnim(sp, 'attack') && u.attackAgo < animSecs(sp, 'work')) return ['work', u.attackAgo];
  if (u.hitAgo !== undefined && u.hitAgo < HIT_SECS && hasAnim(sp, 'hit')) return ['hit', u.hitAgo];
  if (u.moving) return [u.flying && hasAnim(sp, 'fly') ? 'fly' : 'walk', t];
  return ['idle', t];
}

function setSheet(a: Actor, sp: Sprite, anim: Anim, t: number): void {
  a.sp = sp;
  a.row = charRow(sp, a.dir);
  const [col, r] = frameCell(sp, charFrame(sp, anim, t), a.row);
  a.col = col;
  a.sheetRow = r;
}

export function facing8(f: number): number {
  return ((Math.round(f / (Math.PI / 4)) % 8) + 8) % 8;
}

/** World units of a combat actor: how much bigger than a person it is (picking box); own sheets draw at 1. */
export function actorScale(a: Actor): number {
  const c = a.combat;
  if (!c) return 1;
  if (c.kind === 'unit') return c.u.char ? Math.max(1, c.u.size) : c.u.size;
  if (c.kind === 'mech') return c.m.size / 4;
  return 1;
}

/** Draw scale of a sheet actor: own sheets are authored at their size, person sheets grow with the unit. */
function drawScale(a: Actor): number {
  const c = a.combat;
  return c && c.kind !== 'statue' && c.own ? 1 : actorScale(a);
}

/** Screen box for picking (device px). */
export function combatBox(a: Actor, s: number): [number, number, number, number] {
  const k = (s / P) * actorScale(a);
  const c = a.combat!;
  if (c.kind !== 'statue' && c.own && a.sp) {
    // an own sheet (authored at its size, any px per cell: bosses 38-58): the frame's body round the anchor; a flyer's
    // hover height is in the frame, so its box rises with it
    const e = a.sp.e;
    const kk = s / a.sp.sheet.ppc;
    const half = Math.min(e.anchorX, e.frameW - e.anchorX) * kk * 0.62;
    return [a.x - half, a.y - e.anchorY * kk * 0.86, a.x + half, a.y + Math.max(4, (e.frameH - e.anchorY) * kk * 0.4)];
  }
  if (c.kind === 'mech') {
    const r = Math.max(14, c.m.size * 8) * (s / P);
    return [a.x - r, a.y - r * 1.8, a.x + r, a.y + r * 0.4];
  }
  const fly = c.kind === 'unit' && c.u.flying ? 22 * k : 0;
  return [a.x - 18 * k, a.y - 50 * k - fly, a.x + 18 * k, a.y + 8 * k - fly];
}

// ------------------------------------------------------------------------------------------------ shadows
/** Ground shadow of a combat actor ('multiply' pass): sheet shadow for sheets, else a soft ellipse. */
export function drawCombatShadow(g: CanvasRenderingContext2D, a: Actor, s: number, mult: string): void {
  const c = a.combat!;
  const sc = drawScale(a);
  const k = (s / P) * actorScale(a);
  if (a.sp?.shadow && (c.kind !== 'mech' || c.own)) {
    const sh = a.sp.shadow;
    const perFrame = sh.cols >= a.sp.sheet.cols && sh.rows >= a.sp.sheet.rows;
    // a fallen unit's shadow fades with its body
    const fade = c.kind === 'unit' && c.u.dyingAgo !== undefined ? Math.max(0, Math.min(1, (DYING_SECS - c.u.dyingAgo) / DEATH_FADE)) : 1;
    if (fade < 1) g.globalAlpha = fade;
    sh.draw(g, perFrame ? a.col : 0, perFrame ? a.sheetRow : Math.min(a.row, sh.rows - 1), a.x, a.y, a.sp.e.anchorX, a.sp.e.anchorY, s * sc);
    if (fade < 1) g.globalAlpha = 1;
    return;
  }
  if (c.kind === 'mech' && c.m.exo) return;
  const flying = c.kind === 'unit' && c.u.flying;
  const w = c.kind === 'mech' ? 30 : flying ? 10 : 15;
  g.fillStyle = mult;
  g.beginPath();
  g.ellipse(a.x + 4 * k, a.y + 1.5 * k, w * k, w * 0.45 * k, 0, 0, Math.PI * 2);
  g.fill();
}

// ------------------------------------------------------------------------------------------------ bodies
/** Draws a unit, statue or machine actor (y-sorted pass). */
export function drawCombatActor(g: CanvasRenderingContext2D, a: Actor, s: number, now: number): void {
  const c = a.combat!;
  if (c.kind === 'statue') {
    drawStatue(g, a, c.st, s, now);
    return;
  }
  if (c.kind === 'mech') {
    if (c.own && a.sp) {
      const m = c.m;
      if (m.stone || m.wreck) drawTinted(g, a.sp, a.col, a.sheetRow, a.x, a.y, s, m.stone ? STONE : '#2A2622', m.stone ? 0.72 : 0.55, 1);
      else {
        a.sp.sheet.draw(g, a.col, a.sheetRow, a.x, a.y, a.sp.e.anchorX, a.sp.e.anchorY, s);
        drawLance(g, a, m, s);
      }
    } else drawMech(g, a, c.m, s, now);
    return;
  }
  const u = c.u;
  const flash = u.hitAgo !== undefined && u.dyingAgo === undefined ? Math.max(0, 1 - u.hitAgo / HIT_SECS) : 0;
  if (a.sp) {
    const sc = drawScale(a);
    const fade = u.dyingAgo !== undefined ? Math.max(0, Math.min(1, (DYING_SECS - u.dyingAgo) / DEATH_FADE)) : 1;
    if (fade < 1) g.globalAlpha = fade;
    a.sp.sheet.draw(g, a.col, a.sheetRow, a.x, a.y, a.sp.e.anchorX, a.sp.e.anchorY, s * sc);
    if (fade < 1) g.globalAlpha = 1;
    if (u.band && u.dyingAgo === undefined) drawBand(g, a.sp, a.col, a.sheetRow, a.x, a.y, s * sc, u.band);
    if (flash > 0) drawTinted(g, a.sp, a.col, a.sheetRow, a.x, a.y, s * sc, '#FFFFFF', 0.9, flash * 0.75);
  } else {
    drawUnitBody(g, a, u, s, now, flash);
  }
  if (u.shield) drawShieldArc(g, a, u, s, now);
}

/** The procedural creatures: quadrupeds, raiders (a figure with a spear), robots and drones. */
function drawUnitBody(g: CanvasRenderingContext2D, a: Actor, u: UnitDraw, s: number, now: number, flash: number): void {
  const k = (s / P) * u.size;
  const look = u.look ?? u.kind;
  const t = a.t;
  const fx = Math.sin(u.facing);
  const fz = -Math.cos(u.facing);
  const tint = (c: string) => (flash > 0 ? mix(c, '#FFFFFF', flash * 0.8) : c);
  // bosses without a character sheet are machines (the Custodian, Wynn's airship, the planets' walkers, engines and
  // krakens): until their sprites ship they are drawn as big robots (drawRobot's palette for their look, else grey)
  if (look === 'raider') {
    drawFigure(g, a.x, a.y, k, u.moving ? 'walk' : 'idle', t, a.dir, figureFor('#8E3B2E', flash));
    // a spear held on the facing side
    const side = fx >= 0 ? 1 : -1;
    g.strokeStyle = tint('#6B4A2C');
    g.lineWidth = Math.max(1, 2.2 * k);
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(a.x + side * 8 * k, a.y - 6 * k);
    g.lineTo(a.x + side * 8 * k + fx * 10 * k, a.y - 44 * k + fz * 6 * k);
    g.stroke();
    g.fillStyle = tint('#B8B2A6');
    g.beginPath();
    g.arc(a.x + side * 8 * k + fx * 10 * k, a.y - 44 * k + fz * 6 * k, 2.4 * k, 0, Math.PI * 2);
    g.fill();
    return;
  }
  if (look === 'deer' || look === 'boar' || look === 'lion') {
    drawBeast(g, a, look, u, k, t, tint);
    return;
  }
  drawRobot(g, a, look, u, k, now, tint);
}

const figCache = new Map<string, Parameters<typeof drawFigure>[7]>();
function figureFor(color: string, flash: number): Parameters<typeof drawFigure>[7] {
  const key = `${color}:${flash > 0 ? Math.round(flash * 4) : 0}`;
  let f = figCache.get(key);
  if (!f) {
    const m = (c: string) => (flash > 0 ? mix(c, '#FFFFFF', Math.round(flash * 4) / 5) : c);
    f = { cloak: m(color), cloakDark: m(mix(color, '#000000', 0.4)), skin: m('#C99A74'), hair: m('#2A1E16'), boots: m('#2A2622') };
    figCache.set(key, f);
  }
  return f;
}

const BEAST = {
  deer: { body: '#A9784A', belly: '#D9B88A', dark: '#5E3F24', len: 26, wid: 11, leg: 13, head: 5 },
  boar: { body: '#5A4535', belly: '#7A604B', dark: '#2E241C', len: 24, wid: 15, leg: 7, head: 6 },
  lion: { body: '#C99A4E', belly: '#E3C285', dark: '#6E4A22', len: 30, wid: 13, leg: 11, head: 6 },
} as const;

function drawBeast(g: CanvasRenderingContext2D, a: Actor, look: 'deer' | 'boar' | 'lion', u: UnitDraw, k: number, t: number,
  tint: (c: string) => string): void {
  const b = BEAST[look];
  const fx = Math.sin(u.facing);
  const fz = -Math.cos(u.facing);
  // the body is foreshortened along z (the ground is seen at an angle)
  const sx = fx;
  const sy = fz * 0.72;
  const n = Math.hypot(sx, sy) || 1;
  const ang = Math.atan2(sy / n, sx / n);
  const halfL = (b.len / 2) * (0.55 + 0.45 * Math.abs(fx));
  const cy = a.y - b.leg * k;
  const gait = u.moving ? Math.sin(t * 11) : 0;
  // legs: four posts under the body, front pair and back pair along the facing
  g.strokeStyle = tint(b.dark);
  g.lineWidth = Math.max(1, 2.6 * k);
  g.lineCap = 'round';
  for (let i = 0; i < 4; i++) {
    const along = (i < 2 ? 0.55 : -0.55) * halfL;
    const across = (i % 2 === 0 ? 1 : -1) * b.wid * 0.3;
    const lx = a.x + (sx / n) * along * k - (sy / n) * across * k * 0.6;
    const ly = cy + (sy / n) * along * k + (sx / n) * across * k * 0.3;
    const swing = gait * (i === 0 || i === 3 ? 3 : -3) * k;
    g.beginPath();
    g.moveTo(lx, ly);
    g.lineTo(lx + swing * (sx / n), ly + b.leg * k);
    g.stroke();
  }
  // tail
  const tx = a.x - (sx / n) * (halfL + 2) * k;
  const ty = cy - (sy / n) * (halfL + 2) * k - 2 * k;
  g.strokeStyle = tint(look === 'deer' ? '#EDE3D2' : b.dark);
  g.lineWidth = Math.max(1, (look === 'lion' ? 1.6 : 3) * k);
  g.beginPath();
  g.moveTo(a.x - (sx / n) * halfL * k, cy - (sy / n) * halfL * k);
  g.lineTo(tx, ty + (look === 'lion' ? 6 * k : 0));
  g.stroke();
  // body
  g.fillStyle = tint(b.body);
  g.beginPath();
  g.ellipse(a.x, cy, halfL * k, (b.wid / 2) * k, ang, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = tint(b.belly);
  g.beginPath();
  g.ellipse(a.x, cy + 2 * k, halfL * 0.7 * k, (b.wid / 4) * k, ang, 0, Math.PI);
  g.fill();
  // head at the front, a little up
  const hx = a.x + (sx / n) * (halfL + 1) * k;
  const hy = cy + (sy / n) * (halfL + 1) * k - 5 * k;
  if (look === 'lion') {
    g.fillStyle = tint('#7A4A22');
    g.beginPath();
    g.arc(hx, hy, (b.head + 4) * k, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = tint(look === 'boar' ? '#4A382C' : b.body);
  g.beginPath();
  g.arc(hx, hy, b.head * k, 0, Math.PI * 2);
  g.fill();
  if (look === 'deer' && u.id % 2 === 0) {
    // antlers
    g.strokeStyle = tint('#D8C8A8');
    g.lineWidth = Math.max(1, 1.4 * k);
    for (const sgn of [-1, 1]) {
      g.beginPath();
      g.moveTo(hx + sgn * 2 * k, hy - 3 * k);
      g.lineTo(hx + sgn * 5 * k, hy - 11 * k);
      g.lineTo(hx + sgn * 8 * k, hy - 13 * k);
      g.moveTo(hx + sgn * 4 * k, hy - 8 * k);
      g.lineTo(hx + sgn * 1 * k, hy - 12 * k);
      g.stroke();
    }
  }
  if (look === 'boar') {
    g.fillStyle = tint('#EDE3D2');
    g.fillRect(hx + (sx / n) * 4 * k - 3 * k, hy + 1 * k, 1.6 * k, 3 * k);
    g.fillRect(hx + (sx / n) * 4 * k + 1.4 * k, hy + 1 * k, 1.6 * k, 3 * k);
  }
  // eye: shows when the head faces the camera side
  if (sy > -0.2) {
    g.fillStyle = u.hostile ? '#F7E06A' : '#14110E';
    g.beginPath();
    g.arc(hx + (sx / n) * 2.5 * k, hy - 1 * k, Math.max(0.8, 1.1 * k), 0, Math.PI * 2);
    g.fill();
  }
}

const ROBOT: Record<string, { body: string; trim: string; eye: string }> = {
  warden: { body: '#5D6470', trim: '#9AA3AE', eye: '#EC5F73' },
  drone: { body: '#4E5360', trim: '#8C93A0', eye: '#B2A0DC' },
  harvester_crawler: { body: '#55606B', trim: '#C7852A', eye: '#F7E06A' },
  gorgon_walker: { body: '#4F4A60', trim: '#7A6C9C', eye: '#B2A0DC' },
  phalanx: { body: '#5A616B', trim: '#A9B1BB', eye: '#EC5F73' },
  lithic_sentinel: { body: '#7E7A74', trim: '#5F5480', eye: '#B2A0DC' },
  stray_bloom: { body: '#4E7A3A', trim: '#C98AB8', eye: '#F7E06A' },
  // Versus (procedural until art/REQUESTS.md 17 ships): the defender's Sentry Drones, the raider's Strike Squad bots
  sentry_drone: { body: '#3E4C60', trim: '#4A8FE0', eye: '#EC5F73' },
  strike_bot: { body: '#5A5048', trim: '#C7852A', eye: '#F7E06A' },
};

/** Robots and other units: a hovering disc (flyers), a crawler, a walker or a stone golem. */
function drawRobot(g: CanvasRenderingContext2D, a: Actor, look: string, u: UnitDraw, k: number, now: number, tint: (c: string) => string): void {
  const pal = ROBOT[look] ?? { body: '#585E68', trim: '#9AA3AE', eye: u.hostile ? '#EC5F73' : '#7FB2FF' };
  const fx = Math.sin(u.facing);
  const fz = -Math.cos(u.facing);
  const bob = Math.sin(now * 3 + u.id) * 2 * k;
  if (u.flying) {
    const y = a.y - 26 * k + bob;
    // rotor ring
    g.strokeStyle = rgba(pal.trim, 0.55);
    g.lineWidth = Math.max(1, 1.5 * k);
    g.beginPath();
    g.ellipse(a.x, y - 2 * k, 15 * k, 5 * k, 0, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = tint(pal.body);
    g.beginPath();
    g.ellipse(a.x, y, 10 * k, 7 * k, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = tint(pal.trim);
    g.beginPath();
    g.ellipse(a.x, y - 3 * k, 6 * k, 3 * k, 0, 0, Math.PI * 2);
    g.fill();
    drawEye(g, a.x + fx * 6 * k, y + 1 * k + fz * 2 * k, 2.4 * k, u.stunned ? '#7FB2FF' : pal.eye, fz > -0.3);
    return;
  }
  if (look === 'harvester_crawler' || look === 'stray_bloom') {
    const y = a.y - 8 * k;
    g.strokeStyle = tint(look === 'stray_bloom' ? '#3B5A2C' : '#2E333A');
    g.lineWidth = Math.max(1, 2.4 * k);
    g.lineCap = 'round';
    const gait = u.moving ? Math.sin(now * 10 + u.id) * 3 * k : 0;
    for (let i = 0; i < 6; i++) {
      const side = i < 3 ? -1 : 1;
      const j = (i % 3) - 1;
      g.beginPath();
      g.moveTo(a.x + side * 6 * k, y + j * 3 * k);
      g.lineTo(a.x + side * 16 * k, y + j * 5 * k + 8 * k + (i % 2 ? gait : -gait));
      g.stroke();
    }
    g.fillStyle = tint(pal.body);
    g.beginPath();
    g.ellipse(a.x, y, 13 * k, 9 * k, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = tint(pal.trim);
    if (look === 'stray_bloom') {
      for (let i = 0; i < 5; i++) {
        const an = (i / 5) * Math.PI * 2 + now * 0.5;
        g.beginPath();
        g.arc(a.x + Math.cos(an) * 6 * k, y - 4 * k + Math.sin(an) * 3 * k, 3.5 * k, 0, Math.PI * 2);
        g.fill();
      }
    } else {
      g.fillRect(a.x - 9 * k, y - 4 * k, 18 * k, 3 * k);
    }
    drawEye(g, a.x + fx * 8 * k, y + fz * 3 * k, 2.2 * k, u.stunned ? '#7FB2FF' : pal.eye, fz > -0.3);
    return;
  }
  // walkers and golems: two legs, a block body, a head
  const big = look === 'lithic_sentinel';
  const gait = u.moving ? Math.sin(now * 8 + u.id) * 3 * k : 0;
  g.fillStyle = tint(mix(pal.body, '#000000', 0.35));
  g.fillRect(a.x - 8 * k, a.y - 16 * k + gait, 5 * k, 16 * k - gait);
  g.fillRect(a.x + 3 * k, a.y - 16 * k - gait, 5 * k, 16 * k + gait);
  const top = a.y - (big ? 46 : 40) * k;
  g.fillStyle = tint(pal.body);
  g.fillRect(a.x - (big ? 15 : 11) * k, top + 8 * k, (big ? 30 : 22) * k, (big ? 24 : 18) * k);
  g.fillStyle = tint(pal.trim);
  if (big) {
    // seams of the stilling glow through the stone
    g.fillRect(a.x - 13 * k, top + 18 * k, 26 * k, 2 * k);
    g.fillRect(a.x - 1 * k, top + 10 * k, 2 * k, 20 * k);
  } else {
    g.fillRect(a.x - 11 * k, top + 8 * k, 22 * k, 3 * k);
  }
  g.fillStyle = tint(mix(pal.body, '#FFFFFF', 0.12));
  g.fillRect(a.x - 6 * k, top, 12 * k, 9 * k);
  if (look === 'gorgon_walker') {
    // the stone emitter dish
    const pulse = 0.6 + 0.4 * Math.sin(now * 4 + u.id);
    g.fillStyle = rgba(VIOLET[300], 0.35 + 0.4 * pulse);
    g.beginPath();
    g.arc(a.x, top + 17 * k, 6 * k, 0, Math.PI * 2);
    g.fill();
  }
  if (look === 'phalanx') {
    // the front shield
    g.fillStyle = tint('#8C949E');
    g.fillRect(a.x + fx * 12 * k - 9 * k, top + 6 * k + fz * 4 * k, 18 * k, 24 * k);
  }
  drawEye(g, a.x + fx * 3 * k, top + 4 * k, 2 * k, u.stunned ? '#7FB2FF' : pal.eye, fz > -0.3);
}

function drawEye(g: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, visible: boolean): void {
  if (!visible) return;
  g.fillStyle = rgba(color, 0.35);
  g.beginPath();
  g.arc(x, y, r * 2.2, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = color;
  g.beginPath();
  g.arc(x, y, Math.max(0.8, r), 0, Math.PI * 2);
  g.fill();
}

/** A boss's guard: a pale arc in front of it. */
function drawShieldArc(g: CanvasRenderingContext2D, a: Actor, u: UnitDraw, s: number, now: number): void {
  const k = (s / P) * Math.max(1, u.size);
  const r = 26 * k;
  g.strokeStyle = rgba('#9FD8FF', 0.45 + 0.2 * Math.sin(now * 5));
  g.lineWidth = Math.max(1.5, 3 * k);
  g.beginPath();
  g.ellipse(a.x, a.y - 22 * k, r, r * 1.1, 0, 0, Math.PI * 2);
  g.stroke();
}

// ------------------------------------------------------------------------------------------------ statues
function drawStatue(g: CanvasRenderingContext2D, a: Actor, st: StatueDraw, s: number, now: number): void {
  if (st.reviving !== undefined) {
    // amber revival: the living figure under an amber glaze that fades (stepped so the tint cache stays small)
    const u = st.reviving;
    if (a.sp) a.sp.sheet.draw(g, a.col, a.sheetRow, a.x, a.y, a.sp.e.anchorX, a.sp.e.anchorY, s);
    else drawFigure(g, a.x, a.y, s / P, 'idle', 0, a.dir, figureColours('#8A6A4A'));
    const glaze = Math.max(0, 1 - u * 1.15);
    if (glaze > 0) {
      if (a.sp) drawTinted(g, a.sp, a.col, a.sheetRow, a.x, a.y, s, REVIVE, 0.7, glaze);
      const k = s / P;
      g.fillStyle = rgba(REVIVE, 0.35 * glaze);
      g.beginPath();
      g.ellipse(a.x, a.y - 26 * k, 22 * k * (1 + u), 34 * k * (1 + u * 0.5), 0, 0, Math.PI * 2);
      g.fill();
    }
    return;
  }
  if (a.sp) {
    drawTinted(g, a.sp, a.col, a.sheetRow, a.x, a.y, s, STONE, 0.78, 1);
  } else {
    drawFigure(g, a.x, a.y, s / P, 'idle', 0, a.dir, STONE_FIG);
  }
  if (st.open) {
    // a revivable statue glints amber
    const k = s / P;
    const p = 0.5 + 0.5 * Math.sin(now * 3.4);
    g.fillStyle = rgba(REVIVE, 0.25 + 0.35 * p);
    g.beginPath();
    g.arc(a.x + 9 * k, a.y - 46 * k, (3 + p * 1.5) * k, 0, Math.PI * 2);
    g.fill();
  }
}

const STONE_FIG = { cloak: '#8B7FAA', cloakDark: '#5F5480', skin: '#9A90B4', hair: '#6E6490', boots: '#4F4868' };

// ------------------------------------------------------------------------------------------------ machines
function drawMech(g: CanvasRenderingContext2D, a: Actor, m: MechDraw, s: number, now: number): void {
  const k = s / P;
  // body radius: three quarters of the footprint (`size` studs across, 4 studs a cell): a 9-stud Atlas stands ~1.7 cells wide
  const R = m.size * 8 * k * 0.75;
  const fx = Math.sin(m.facing);
  const fz = -Math.cos(m.facing);
  const tone = (c: string) => (m.wreck ? mix(c, '#1E1C1A', 0.6) : m.stone ? mix(c, STONE, 0.7) : c);
  if (m.exo) {
    // the worn suit: shoulder frame and back pack around the player
    g.strokeStyle = tone('#C7852A');
    g.lineWidth = Math.max(1.5, 3 * k);
    g.beginPath();
    g.moveTo(a.x - 13 * k, a.y - 30 * k);
    g.lineTo(a.x - 13 * k, a.y - 6 * k);
    g.moveTo(a.x + 13 * k, a.y - 30 * k);
    g.lineTo(a.x + 13 * k, a.y - 6 * k);
    g.stroke();
    g.fillStyle = tone('#4A505A');
    g.fillRect(a.x - 15 * k, a.y - 36 * k, 9 * k, 7 * k);
    g.fillRect(a.x + 6 * k, a.y - 36 * k, 9 * k, 7 * k);
    return;
  }
  const lift = (m.wreck ? 0.35 : 1) * R * 0.9;
  const gait = m.piloted && !m.wreck && !m.stone ? Math.sin(now * 6) * 0.12 * R : 0;
  // legs
  g.fillStyle = tone('#2E333A');
  const px = -fz;
  const pz = fx;
  for (const side of [-1, 1]) {
    const lx = a.x + px * side * R * 0.55;
    const ly = a.y + pz * side * R * 0.25;
    g.fillRect(lx - R * 0.16, ly - lift + (side * gait), R * 0.32, lift - side * gait);
  }
  // hull: a rotated plate at hip height, with a front cockpit and a gun barrel along the facing
  const hy = a.y - lift;
  g.save();
  g.translate(a.x, hy);
  g.rotate(Math.atan2(fz * 0.72, fx));
  g.fillStyle = tone('#5C6470');
  roundRect(g, -R * 0.7, -R * 0.55, R * 1.4, R * 1.1, R * 0.22);
  g.fill();
  g.fillStyle = tone('#7A8590');
  roundRect(g, -R * 0.55, -R * 0.42, R * 1.1, R * 0.84, R * 0.16);
  g.fill();
  // amber stripe (Dawnhold colours), cockpit glass, barrels
  g.fillStyle = tone(AMBER[600]);
  g.fillRect(-R * 0.55, -R * 0.06, R * 1.1, R * 0.12);
  g.fillStyle = m.wreck ? '#1A1A1A' : m.stone ? VIOLET[300] : m.warming && Math.floor(now * 4) % 2 === 0 ? AMBER[300] : '#9FD8FF';
  g.fillRect(R * 0.3, -R * 0.22, R * 0.28, R * 0.44);
  g.fillStyle = tone('#2E333A');
  g.fillRect(R * 0.55, R * 0.26, R * 0.75, R * 0.14);
  g.fillRect(R * 0.55, -R * 0.4, R * 0.75, R * 0.14);
  g.restore();
  if (m.wreck) {
    // smoke from the wreck
    for (let i = 0; i < 3; i++) {
      const ph = (now * 0.6 + i / 3) % 1;
      g.fillStyle = rgba('#5A544C', 0.45 * (1 - ph));
      g.beginPath();
      g.arc(a.x + (hash3(i, 1, 7) - 0.5) * R, hy - ph * R * 1.6, R * (0.2 + ph * 0.35), 0, Math.PI * 2);
      g.fill();
    }
  }
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/** A machine sheet with a Solar Lance: `lens` and `beamAim` sheet points (rowPoints per facing, renderer_changes 44). */
export function hasLens(sp: Sprite | undefined): boolean {
  return !!sp && !!(sp.e.rowPoints?.['N']?.['lens'] ?? sp.e.points?.['lens']);
}

/**
 * The Colossus' Solar Lance on attack frames 2-4 (renderer_changes 44): the beam leaves the sheet's `lens` point (frame
 * px of the facing's row, scaled like the sheet) along `beamAim - lens` (the barrel on screen, foreshortened), as far as
 * the swing's target, else 6 cells. The sim's shot from the machine's centre is not drawn for these sheets.
 */
function drawLance(g: CanvasRenderingContext2D, a: Actor, m: MechDraw, s: number): void {
  const sp = a.sp;
  if (!sp || m.attackAgo === undefined) return;
  const f = m.attackAgo * (sp.e.fps || 8);
  if (f < 2 || f >= 5) return;
  const row = sp.e.rows?.[a.row];
  const pts = (row !== undefined ? sp.e.rowPoints?.[row] : undefined) ?? sp.e.points;
  const lens = pts?.['lens'];
  const aim = pts?.['beamAim'];
  if (!lens || !aim) return;
  const k = s / sp.sheet.ppc;
  const x0 = a.x + (lens[0] - sp.e.anchorX) * k;
  const y0 = a.y + (lens[1] - sp.e.anchorY) * k;
  const dl = Math.hypot(aim[0] - lens[0], aim[1] - lens[1]) || 1;
  const dx = (aim[0] - lens[0]) / dl;
  const dy = (aim[1] - lens[1]) / dl;
  const hp = (HEIGHT_PX * s) / P;
  const len = m.aim ? Math.hypot(a.x + (m.aim[0] - m.x) * s - x0, a.y + (m.aim[1] - m.z) * s - 0.5 * hp - y0) : 6 * s;
  const x1 = x0 + dx * len;
  const y1 = y0 + dy * len;
  const fade = f >= 4 ? 5 - f : 1;
  const kk = s / P;
  g.lineCap = 'round';
  g.strokeStyle = rgba(AMBER[300], 0.5 * fade);
  g.lineWidth = Math.max(3, 10 * kk);
  g.beginPath();
  g.moveTo(x0, y0);
  g.lineTo(x1, y1);
  g.stroke();
  g.strokeStyle = rgba('#FFFFFF', 0.9 * fade);
  g.lineWidth = Math.max(1, 2.5 * kk);
  g.stroke();
  // the lens flare and the burn where it lands
  for (const [x, y, r] of [[x0, y0, 9], [x1, y1, 7]] as const) {
    const gr = g.createRadialGradient(x, y, 0, x, y, Math.max(4, r * kk * 1.6));
    gr.addColorStop(0, rgba('#FFF2D0', 0.95 * fade));
    gr.addColorStop(1, rgba(AMBER[400], 0));
    g.fillStyle = gr;
    g.beginPath();
    g.arc(x, y, Math.max(4, r * kk * 1.6), 0, Math.PI * 2);
    g.fill();
  }
}

// ------------------------------------------------------------------------------------------------ tinted frames
const tintCache = new Map<string, HTMLCanvasElement>();

/**
 * Draws a sheet frame recoloured (stone: desaturated, then `color` laid over; white: a hit flash), cached per frame.
 * `alpha` is the opacity of the result over what is already drawn.
 */
export function drawTinted(g: CanvasRenderingContext2D, sp: Sprite, col: number, row: number, x: number, y: number, s: number,
  color: string, amount: number, alpha: number): void {
  const key = `${sp.id}:${col}:${row}:${color}:${amount}`;
  let c = tintCache.get(key);
  if (!c) {
    const ppc = sp.sheet.ppc;
    const fw = Math.ceil(sp.e.frameW);
    const fh = Math.ceil(sp.e.frameH);
    c = makeCanvas(fw, fh);
    const cg = ctx2d(c);
    if (color !== '#FFFFFF') cg.filter = 'grayscale(1) contrast(0.85) brightness(1.08)';
    sp.sheet.draw(cg, col, row, sp.e.anchorX, sp.e.anchorY, sp.e.anchorX, sp.e.anchorY, ppc);
    cg.filter = 'none';
    cg.globalCompositeOperation = 'source-atop';
    cg.fillStyle = rgba(color, amount);
    cg.fillRect(0, 0, fw, fh);
    if (color !== '#FFFFFF') {
      // hairline cracks of the stilling
      cg.strokeStyle = 'rgba(40,34,58,0.55)';
      cg.lineWidth = 1;
      cg.beginPath();
      for (let i = 0; i < 4; i++) {
        const x0 = fw * (0.3 + 0.4 * hash3(i, fw, 3));
        const y0 = fh * (0.2 + 0.5 * hash3(i, fh, 4));
        cg.moveTo(x0, y0);
        cg.lineTo(x0 + (hash3(i, 5, 5) - 0.5) * 8, y0 + 5 + hash3(i, 6, 6) * 7);
        cg.lineTo(x0 + (hash3(i, 7, 7) - 0.5) * 10, y0 + 12 + hash3(i, 8, 8) * 8);
      }
      cg.stroke();
    }
    if (tintCache.size > 600) tintCache.clear();
    tintCache.set(key, c);
  }
  const scale = s / sp.sheet.ppc;
  const prev = g.globalAlpha;
  g.globalAlpha = prev * alpha;
  // a full-size tinted frame shrunk to the zoom: mipmapped filtering (the main pass is bilinear, renderer.ts)
  const q = g.imageSmoothingQuality;
  if (scale < 0.67) g.imageSmoothingQuality = 'medium';
  g.drawImage(c, Math.round(x - sp.e.anchorX * scale), Math.round(y - sp.e.anchorY * scale), c.width * scale, c.height * scale);
  g.imageSmoothingQuality = q;
  g.globalAlpha = prev;
}

// ------------------------------------------------------------------------------------------------ team bands
const bandCache = new Map<string, HTMLCanvasElement | null>();
/** the band: this share of the figure's height above its feet (the chest), and how far its colour follows the shading */
export const BAND = { from: 0.585, to: 0.7, shade: 0.9 } as const;

/**
 * A team band (art/REQUESTS.md 17 raider_player / defender_player): the frame's own pixels in a strip across the chest,
 * recoloured in the team colour with their shading kept, cached per frame. Made at run time from whatever sheet the
 * figure wears (villager, the player's avatar, the EVA and Starward suits, store suit looks), so it fits every anim and
 * facing with no sheet of its own.
 */
export function drawBand(g: CanvasRenderingContext2D, sp: Sprite, col: number, row: number, x: number, y: number, s: number,
  color: string, alpha = 1): void {
  const key = `${sp.id}:${col}:${row}:${color}`;
  let c = bandCache.get(key);
  if (c === undefined) {
    c = makeBand(sp, col, row, color);
    if (bandCache.size > 600) bandCache.clear();
    bandCache.set(key, c);
  }
  if (!c) return;
  const scale = s / sp.sheet.ppc;
  const prev = g.globalAlpha;
  g.globalAlpha = prev * alpha;
  const q = g.imageSmoothingQuality;
  if (scale < 0.67) g.imageSmoothingQuality = 'medium';
  g.drawImage(c, Math.round(x - sp.e.anchorX * scale), Math.round(y - sp.e.anchorY * scale), c.width * scale, c.height * scale);
  g.imageSmoothingQuality = q;
  g.globalAlpha = prev;
}

/** The band rows of a frame: [y0, y1] in frame px for a figure whose top row is `top` and feet are at `feet`. */
export function bandRows(top: number, feet: number): [number, number] {
  const tall = feet - top;
  return [feet - tall * BAND.to, feet - tall * BAND.from];
}

/** The band canvas of one frame (null: no figure in it). */
function makeBand(sp: Sprite, col: number, row: number, color: string): HTMLCanvasElement | null {
  const fw = Math.ceil(sp.e.frameW);
  const fh = Math.ceil(sp.e.frameH);
  const c = makeCanvas(fw, fh);
  const cg = ctx2d(c);
  sp.sheet.draw(cg, col, row, sp.e.anchorX, sp.e.anchorY, sp.e.anchorX, sp.e.anchorY, sp.sheet.ppc);
  let img: ImageData;
  try {
    img = cg.getImageData(0, 0, fw, fh);
  } catch {
    return null;
  }
  const px = img.data;
  const feet = Math.min(fh - 1, Math.round(sp.e.anchorY));
  // the figure's top: the first row above the feet with a solid pixel
  let top = -1;
  for (let yy = 0; yy < feet && top < 0; yy++) {
    for (let xx = 0; xx < fw; xx++) {
      if (px[(yy * fw + xx) * 4 + 3]! > 160) {
        top = yy;
        break;
      }
    }
  }
  if (top < 0 || feet - top < 12) return null;
  const [y0, y1] = bandRows(top, feet);
  const [tr, tg, tb] = hexRgb(color);
  for (let yy = 0; yy < fh; yy++) {
    // a soft one-pixel edge top and bottom
    const k = Math.max(0, Math.min(1, yy + 1 - y0, y1 - yy));
    for (let xx = 0; xx < fw; xx++) {
      const i = (yy * fw + xx) * 4;
      if (k <= 0 || px[i + 3] === 0) {
        px[i + 3] = 0;
        continue;
      }
      const lum = (0.299 * px[i]! + 0.587 * px[i + 1]! + 0.114 * px[i + 2]!) / 255;
      const m = 1 - BAND.shade + BAND.shade * Math.min(1.25, 0.35 + lum * 1.4);
      px[i] = Math.min(255, tr * m);
      px[i + 1] = Math.min(255, tg * m);
      px[i + 2] = Math.min(255, tb * m);
      px[i + 3] = px[i + 3]! * k;
    }
  }
  cg.putImageData(img, 0, 0);
  return c;
}

/** The player turned to stone: the avatar's frame in ash-violet (procedural figure: stone colours). */
export function drawStonePlayer(g: CanvasRenderingContext2D, a: Actor, s: number): void {
  if (a.sp) drawTinted(g, a.sp, a.col, a.sheetRow, a.x, a.y, s, STONE, 0.78, 1);
  else drawFigure(g, a.x, a.y, s / P, 'idle', 0, a.dir, STONE_FIG);
}

// ------------------------------------------------------------------------------------------------ ground layer
/** Telegraph rings (red; violet for a stone pulse), decoy beacons, projected domes, revivable-statue rings. */
export function drawCombatGround(g: CanvasRenderingContext2D, d: CombatDraw, ox: number, oy: number, s: number, ui: number,
  now: number): void {
  for (const r of d.rings) {
    const x = ox + r.x * s;
    const y = oy + r.z * s;
    const R = r.r * s;
    const col = r.stone ? VIOLET[600] : STATE.bad;
    g.fillStyle = rgba(col, 0.1 + 0.12 * r.u);
    g.beginPath();
    g.arc(x, y, R, 0, Math.PI * 2);
    g.fill();
    // the fill grows to the edge as the attack winds up: step out before it is full
    g.fillStyle = rgba(col, 0.22 + 0.18 * r.u);
    g.beginPath();
    g.arc(x, y, R * Math.min(1, r.u), 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = rgba(r.stone ? VIOLET[300] : col, 0.9);
    g.lineWidth = Math.max(1.5, 2 * ui);
    g.setLineDash([6 * ui, 4 * ui]);
    g.lineDashOffset = -now * 20 * ui;
    g.beginPath();
    g.arc(x, y, R, 0, Math.PI * 2);
    g.stroke();
    g.setLineDash([]);
  }
  for (const [dx, dz] of d.decoys) {
    const x = ox + dx * s;
    const y = oy + dz * s;
    const p = (now * 1.6) % 1;
    g.strokeStyle = rgba(AMBER[400], 0.7 * (1 - p));
    g.lineWidth = Math.max(1, 1.5 * ui);
    g.beginPath();
    g.arc(x, y, (0.2 + p * 1.2) * s, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = AMBER[300];
    g.beginPath();
    g.arc(x, y - 0.15 * s, Math.max(2, 0.08 * s), 0, Math.PI * 2);
    g.fill();
  }
  for (const m of d.mechs) {
    if (!m.dome) continue;
    g.fillStyle = rgba('#8FE9FF', 0.1);
    g.strokeStyle = rgba('#8FE9FF', 0.55);
    g.lineWidth = Math.max(1, 1.5 * ui);
    g.beginPath();
    g.arc(ox + m.x * s, oy + m.z * s, m.dome * s, 0, Math.PI * 2);
    g.fill();
    g.stroke();
  }
  for (const st of d.statues) {
    if (!st.open) continue;
    const p = 0.5 + 0.5 * Math.sin(now * 2.6);
    g.strokeStyle = rgba(REVIVE, 0.35 + 0.35 * p);
    g.lineWidth = Math.max(1, 1.5 * ui);
    g.beginPath();
    g.arc(ox + st.x * s, oy + st.z * s, 0.42 * s, 0, Math.PI * 2);
    g.stroke();
  }
}

// ------------------------------------------------------------------------------------------------ top layer
/** Health bars over hurt units (bosses always), the stun spark, a waiting boss's label. */
export function drawCombatTop(g: CanvasRenderingContext2D, actors: readonly Actor[], s: number, ui: number, now: number,
  hover: string | undefined): void {
  for (const a of actors) {
    const c = a.combat;
    if (!c) continue;
    if (c.kind === 'mech') {
      if (c.m.exo || c.m.hp >= c.m.maxHp) continue;
      const [x0, y0, x1] = combatBox(a, s);
      drawBar(g, (x0 + x1) / 2, y0 - 4 * ui, Math.max(30 * ui, (x1 - x0) * 0.8), ui, c.m.hp / c.m.maxHp, c.m.wreck ? '#6E6A66' : c.m.hostile ? STATE.bad : STATE.ok);
      continue;
    }
    if (c.kind !== 'unit' || c.u.dyingAgo !== undefined) continue;
    const u = c.u;
    const [x0, y0, x1] = combatBox(a, s);
    const cx = (x0 + x1) / 2;
    if (u.hp < u.max || u.boss) {
      drawBar(g, cx, y0 - 3 * ui, Math.max(26 * ui, Math.min(90 * ui, (x1 - x0) * 0.9)), ui, u.hp / u.max, u.hostile ? STATE.bad : '#93B05E');
    }
    if (u.stunned) {
      g.fillStyle = '#9FD8FF';
      for (let i = 0; i < 3; i++) {
        const an = now * 5 + (i * Math.PI * 2) / 3;
        g.beginPath();
        g.arc(cx + Math.cos(an) * 9 * ui, y0 - 10 * ui + Math.sin(an) * 3 * ui, 2 * ui, 0, Math.PI * 2);
        g.fill();
      }
    }
    if ((u.boss && u.waiting) || hover === a.person) {
      g.font = `700 ${Math.round(12 * ui)}px ${FONT.ui}`;
      g.textAlign = 'center';
      g.textBaseline = 'bottom';
      haloText(g, u.waiting ? `${u.name} waits` : u.name, cx, y0 - 9 * ui, u.hostile ? STATE.badText : TEXT.strong, WORLD.labelHalo, 3 * ui);
    }
  }
}

/** A health bar (fill `f` 0..1) centred on cx with its bottom at y: combat units, machines and the Versus arena. */
export function drawBar(g: CanvasRenderingContext2D, cx: number, y: number, w: number, ui: number, f: number, color: string): void {
  const h = Math.max(3, 4 * ui);
  const x = Math.round(cx - w / 2);
  g.fillStyle = 'rgba(14,16,20,0.8)';
  g.fillRect(x - 1, Math.round(y - h) - 1, Math.round(w) + 2, h + 2);
  g.fillStyle = color;
  g.fillRect(x, Math.round(y - h), Math.round(w * Math.max(0, Math.min(1, f))), h);
}

// ------------------------------------------------------------------------------------------------ effects
type ShotStyle = 'tower' | 'gun' | 'slug' | 'zap' | 'emp_zap' | 'beam' | 'bolt' | 'throw';
type BlastStyle = 'explode' | 'pulse' | 'emp' | 'sonic' | 'stomp' | 'slam' | 'revive' | 'stone' | 'heal' | 'decoy';

interface Shot { fx: number; fz: number; tx: number; tz: number; h: number; style: ShotStyle; t0: number; dur: number }
interface Blast { x: number; z: number; r: number; style: BlastStyle; t0: number; dur: number }

const SHOT_COL: Record<ShotStyle, string> = {
  tower: '#C9A26B', gun: '#F7E06A', slug: '#BFEFFF', zap: '#9FD8FF', emp_zap: '#7FB2FF', beam: '#F4C57A', bolt: '#B2A0DC', throw: '#8B6B4A',
};
const BLAST_COL: Record<BlastStyle, string> = {
  explode: '#F08A3C', pulse: '#8FE9FF', emp: '#7FB2FF', sonic: '#E3E0D8', stomp: '#A08C70', slam: '#A08C70', revive: REVIVE,
  stone: STONE, heal: '#6CC24A', decoy: AMBER[300],
};

/** Shots, blasts and the player's hurt flash: kept for a fraction of a second, drawn from the render clock. */
export class CombatFx {
  private shots: Shot[] = [];
  private blasts: Blast[] = [];
  private hurtAt = -10;

  shot(from: [number, number], to: [number, number], style: ShotStyle, h: number | undefined, now: number): void {
    const d = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const dur = style === 'beam' || style === 'zap' || style === 'emp_zap' ? 0.22 : style === 'throw' ? 0.45 : Math.min(0.35, Math.max(0.1, d / 70));
    this.shots.push({ fx: from[0], fz: from[1], tx: to[0], tz: to[1], h: h ?? 0.6, style, t0: now, dur });
    if (this.shots.length > 80) this.shots.shift();
  }

  blast(x: number, z: number, r: number, style: BlastStyle, now: number): void {
    const dur = style === 'revive' ? 1.3 : style === 'stone' ? 0.9 : 0.55;
    this.blasts.push({ x, z, r, style, t0: now, dur });
    if (this.blasts.length > 40) this.blasts.shift();
  }

  hurt(now: number): void {
    this.hurtAt = now;
  }

  get busy(): boolean {
    return this.shots.length > 0 || this.blasts.length > 0;
  }

  /** Blast rings on the ground (under the objects). */
  drawGround(g: CanvasRenderingContext2D, ox: number, oy: number, s: number, now: number, ui: number): void {
    if (this.blasts.length === 0) return;
    this.blasts = this.blasts.filter((b) => now - b.t0 < b.dur);
    for (const b of this.blasts) {
      const u = (now - b.t0) / b.dur;
      const col = BLAST_COL[b.style];
      const x = ox + b.x * s;
      const y = oy + b.z * s;
      const R = Math.max(0.3, b.r) * s * (b.style === 'revive' || b.style === 'stone' ? 0.6 + 0.4 * u : 0.35 + 0.65 * Math.sqrt(u));
      g.fillStyle = rgba(col, 0.28 * (1 - u));
      g.beginPath();
      g.arc(x, y, R, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = rgba(col, 0.85 * (1 - u));
      g.lineWidth = Math.max(1.5, 3 * ui * (1 - u * 0.5));
      g.beginPath();
      g.arc(x, y, R, 0, Math.PI * 2);
      g.stroke();
    }
  }

  /** Tracers, beams, arcs and the bright parts of blasts (above the objects). */
  drawAir(g: CanvasRenderingContext2D, ox: number, oy: number, s: number, now: number, ui: number): void {
    const hp = (HEIGHT_PX * s) / P;
    if (this.shots.length > 0) {
      this.shots = this.shots.filter((t) => now - t.t0 < t.dur + 0.16);
      g.lineCap = 'round';
      for (const t of this.shots) {
        const u = Math.min(1, (now - t.t0) / t.dur);
        const col = SHOT_COL[t.style];
        const x0 = ox + t.fx * s;
        const y0 = oy + t.fz * s - t.h * hp;
        const x1 = ox + t.tx * s;
        const y1 = oy + t.tz * s - 0.5 * hp;
        if (t.style === 'beam' || t.style === 'zap' || t.style === 'emp_zap') {
          const a = 1 - u;
          g.strokeStyle = rgba(col, 0.5 * a);
          g.lineWidth = Math.max(2, (t.style === 'beam' ? 7 : 4) * ui);
          g.beginPath();
          if (t.style === 'beam') {
            g.moveTo(x0, y0);
            g.lineTo(x1, y1);
          } else {
            jagged(g, x0, y0, x1, y1, Math.floor(now * 30), 6 * ui);
          }
          g.stroke();
          g.strokeStyle = rgba('#FFFFFF', 0.85 * a);
          g.lineWidth = Math.max(1, 1.5 * ui);
          g.stroke();
          continue;
        }
        // a moving projectile with a short tail (a thrown item arcs)
        const arc = t.style === 'throw' ? Math.sin(u * Math.PI) * 1.6 * hp : 0;
        const x = x0 + (x1 - x0) * u;
        const y = y0 + (y1 - y0) * u - arc;
        const ut = Math.max(0, u - 0.25);
        const xt = x0 + (x1 - x0) * ut;
        const yt = y0 + (y1 - y0) * ut - (t.style === 'throw' ? Math.sin(ut * Math.PI) * 1.6 * hp : 0);
        if (u >= 1) {
          // a fading streak along the path and a spark where it struck (thrown items burst instead)
          if (t.style === 'throw') continue;
          const a = 1 - (now - t.t0 - t.dur) / 0.16;
          g.strokeStyle = rgba(col, 0.45 * a);
          g.lineWidth = Math.max(1, 1.6 * ui);
          g.beginPath();
          g.moveTo(x0 + (x1 - x0) * 0.35, y0 + (y1 - y0) * 0.35);
          g.lineTo(x1, y1);
          g.stroke();
          g.fillStyle = rgba('#FFF2D0', 0.9 * a);
          g.beginPath();
          g.arc(x1, y1, Math.max(2, 4 * ui) * (1.4 - a * 0.4), 0, Math.PI * 2);
          g.fill();
          continue;
        }
        if (u < 0.3) {
          // muzzle flash
          g.fillStyle = rgba('#FFF2D0', 0.85 * (1 - u / 0.3));
          g.beginPath();
          g.arc(x0, y0, Math.max(2, 4.5 * ui), 0, Math.PI * 2);
          g.fill();
        }
        g.strokeStyle = rgba(col, 0.9);
        g.lineWidth = Math.max(1.5, (t.style === 'slug' ? 3.5 : 2.2) * ui);
        g.beginPath();
        g.moveTo(xt, yt);
        g.lineTo(x, y);
        g.stroke();
        g.fillStyle = t.style === 'throw' ? '#3A2E24' : '#FFFFFF';
        g.beginPath();
        g.arc(x, y, Math.max(1.5, (t.style === 'throw' ? 3.5 : 1.8) * ui), 0, Math.PI * 2);
        g.fill();
      }
    }
    for (const b of this.blasts) {
      const u = (now - b.t0) / b.dur;
      const x = ox + b.x * s;
      const y = oy + b.z * s;
      if (b.style === 'explode' && u < 0.35) {
        const f = 1 - u / 0.35;
        g.fillStyle = rgba('#FFE2A8', 0.8 * f);
        g.beginPath();
        g.arc(x, y - 0.3 * hp, Math.max(4, b.r * s * 0.45) * (0.6 + u), 0, Math.PI * 2);
        g.fill();
      } else if (b.style === 'revive' || b.style === 'stone' || b.style === 'heal') {
        // motes rising (amber for revival, ash-violet for the stilling)
        const col = BLAST_COL[b.style];
        for (let i = 0; i < 10; i++) {
          const an = hash3(i, Math.floor(b.t0 * 10), 21) * Math.PI * 2;
          const rr = (0.2 + hash3(i, 3, 22) * 0.5) * s;
          const rise = u * (0.8 + hash3(i, 4, 23) * 1.2) * hp;
          g.fillStyle = rgba(col, 0.9 * (1 - u));
          g.beginPath();
          g.arc(x + Math.cos(an) * rr, y + Math.sin(an) * rr * 0.6 - rise, Math.max(1.2, 2.4 * ui * (1 - u * 0.5)), 0, Math.PI * 2);
          g.fill();
        }
      }
    }
  }

  /** A red edge flash when the player is hurt; an ash-violet one while stone. */
  drawScreen(g: CanvasRenderingContext2D, W: number, H: number, now: number, stone: boolean): void {
    const u = now - this.hurtAt;
    if (u >= 0.45 && !stone) return;
    const col = stone ? STONE : STATE.bad;
    const a = stone ? 0.35 : 0.42 * (1 - u / 0.45);
    const grad = g.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
    grad.addColorStop(0, rgba(col, 0));
    grad.addColorStop(1, rgba(col, a));
    g.fillStyle = grad;
    g.fillRect(0, 0, W, H);
  }
}

function jagged(g: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, seed: number, amp: number): void {
  const n = 6;
  g.moveTo(x0, y0);
  const dx = x1 - x0;
  const dy = y1 - y0;
  const l = Math.hypot(dx, dy) || 1;
  for (let i = 1; i < n; i++) {
    const f = i / n;
    const off = (hash3(i, seed, 41) - 0.5) * 2 * amp;
    g.lineTo(x0 + dx * f - (dy / l) * off, y0 + dy * f + (dx / l) * off);
  }
  g.lineTo(x1, y1);
}

/** Chart (map) mode: red dots for hostiles, pale for wildlife. */
export function drawCombatChart(g: CanvasRenderingContext2D, d: CombatDraw, ox: number, oy: number, s: number, ui: number): void {
  for (const u of d.units) {
    g.fillStyle = u.boss ? STATE.bad : u.hostile ? STATE.badText : SLATE[400];
    g.beginPath();
    g.arc(ox + u.x * s, oy + u.z * s, Math.max(2, (u.boss ? 4 : 2.5) * ui), 0, Math.PI * 2);
    g.fill();
  }
}
