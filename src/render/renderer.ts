// Canvas2D world renderer. Layer order (ART_DIRECTION 6.4): terrain (+ decals, deposits, decoratives) -> water shimmer
// -> build grid -> belts -> items on belts -> shadow composite (static chunks + moving arms + people) -> guide trail ->
// y-sorted objects (buildings, inserter arms, gather nodes, people, the player) -> held items -> particles -> logistics
// (night grade, reach squares, ghosts, decon marks, drones and robots: logistics.ts) -> power wires -> status badges ->
// name tags -> build overlays -> guide marker -> floating text.
// Below the sprite zoom range the world is drawn as a map. Sim state arrives as snapshots (push / setBuildings), the
// screen interpolates between the last two by `blend`.
import type { BuildingDef, ItemDef } from '../data/types';
import type { BuildingView, MapState, NodeState } from '../sim/index';
import { AMBER, CATEGORY, CHART, categoryOf, FONT, SLATE, STATE, WORLD } from '../ui/tokens';
import {
  combatActors, combatBox, CombatFx, drawBand, drawCombatActor, drawCombatChart, drawCombatGround, drawCombatShadow, drawCombatTop,
  drawStonePlayer, drawTinted, hasLens, type CombatDraw,
} from './combat';
import { drawSmoke, Effects, emitterKind, processTint, type SmokeSource } from './fx';
import type { Icons } from './icons';
import { drawJourney, type JourneyDraw } from './journey';
import { RaidView, type ArenaHooks, type RaidDraw } from './versus';
import { armPose, armRig, drawArmParts, drawArmShadow } from './armrig';
import {
  drawGuideEdge, drawGuidePin, drawGuideTarget, drawGuideTrail, insideInset, type Inset,
} from './guide';
import { handPos, heldItemPos, Interp, type ArmDraw, type ItemDraw, type Snap } from './interp';
import { drawLogistics, type LogisticsDraw } from './logistics';
import {
  drawTitlePlate, drawTrail, looksFor, THEME_SKIP, trailRibbon, type Looks, type PlayerLooks, type RibbonPoint, type ThemeDraw,
} from './looks';
import { badge, badgeBlinks, badgeFor, brackets, chevron, grid, hatch, smallLabel } from './overlays';
import {
  actorBox, drawActorBody, drawActorShadow, drawChartDot, drawFacingMark, drawNameTag, drawRing, FACINGS, facingDir, makeActor, SHADOW_MULT,
  type Actor, type Anim,
} from './people';
import { drawProceduralArm, haloText } from './procedural';
import { COMPASS, DIR, HAND_H, HEIGHT_PX, P } from './projection';
import { Scene, type RB, type RN } from './scene';
import { ShadowLayer, type ShadowObj } from './shadows';
import { drawAmbience, drawPlumes, Sky, type SwarmView } from './sky';
import { ctx2d, drawOverlay, frameCell, makeCanvas, resetMipBudget, type Sprite, type SpriteStore } from './sprites';
import { PLATFORM_PAL, type TerrainPalette, Terrain } from './terrain';
import { WaterFx } from './water';
import { drawSuitFront, drawSuitThrust, drawSuitWorld, packBehind, SUIT_FX, type SuitFxDraw } from './suitfx';

/** Name-tag / stand-in colour for people the crowd gives no role colour. */
const PERSON_COLOR = '#B8A58C';

/** A loaded 8-facing character sheet (sprites.json entries with `anims`). */
function isCharId(store: SpriteStore, id: string): boolean {
  const sp = store.get(id);
  return !!sp && !sp.procedural && !!sp.e['anims'] && (sp.e.rows?.length ?? 0) === 8;
}

/**
 * Dev-only scene hooks (never active in normal play): `?renderdev=1` exposes the renderer as `window.__rcRenderer` and
 * applies `window.__rcRenderDev` overrides to every frame (people, guide, hoverPerson, playerOverride, noPlayer,
 * forceWorking); `?peopledemo=1` additionally fills in a ring of every character sheet around the camera centre and a
 * guide marker on the storehouse whenever the game supplies none. Used by the headless screenshot scripts.
 */
const DEV_MODE = typeof location !== 'undefined' && /[?&](renderdev|peopledemo)=1\b/.test(location.search);
const PEOPLE_DEMO = typeof location !== 'undefined' && /[?&]peopledemo=1\b/.test(location.search);
interface DevOverrides {
  people?: PersonDraw[] | null;
  guide?: GuideMarkerDraw | null;
  hoverPerson?: string;
  playerOverride?: { sprite?: string; facing?: number; walking?: boolean; working?: boolean; x?: number; z?: number };
  noPlayer?: boolean;
  forceWorking?: boolean;
  /** any other FrameState fields (e.g. a build preview) */
  frame?: Partial<FrameState>;
}

export interface ViewCam {
  /** device px of world (0, 0) */
  origin(): [number, number];
  /** device px per cell */
  readonly s: number;
  /** CSS px per cell */
  readonly zoom: number;
  readonly vw: number;
  readonly vh: number;
  readonly dpr: number;
}

export interface GhostCell {
  cx: number;
  cz: number;
  rot: number;
  ok: boolean;
  reason?: string;
}

export interface BuildPreview {
  id: string;
  def: BuildingDef;
  cells: GhostCell[];
  /** cursor in CSS px (reason text / readout position) */
  cursor?: [number, number];
  label?: string;
}

/** A character or villager standing in the world (src/game/crowd.ts, a deterministic presentation layer). */
export interface PersonDraw {
  /** stable key: a character id, or "villager:<n>" */
  key: string;
  /** sprites.json id of the 8-direction sheet: the character id, or "villager" */
  sprite: string;
  /** feet position, continuous cell coordinates (already interpolated for this frame) */
  x: number;
  z: number;
  /** facing 0..7 = N, NE, E, SE, S, SW, W, NW (the sheet's `rows` order) */
  dir: number;
  anim: 'idle' | 'walk' | 'work';
  /** seconds added to the animation clock so a crowd does not animate in lock-step */
  phase: number;
  /** display name (name tag on hover / selection) */
  label?: string;
  /** role colour (hex, no #) for the name tag and the procedural fallback */
  color?: string;
  /** draw the name tag and a soft ring (hovered / picked in the roster) */
  highlight?: boolean;
}

/** The Guide's world marker: a target footprint (cells) and its label. */
export interface GuideMarkerDraw {
  /** top-left cell of the target's footprint and its size in cells */
  x: number;
  z: number;
  w: number;
  d: number;
  label: string;
  /** cells from the player (shown after the label) */
  dist?: number;
  /** draw the ground trail of arrows from the player towards the target */
  trail?: boolean;
}

export interface FrameState {
  cam: ViewCam;
  /** aboard the Lodestar or a rocket: the journey is drawn instead of the area (journey.ts) */
  journey?: JourneyDraw;
  /** in a Versus raid arena: the arena is drawn instead of the area (versus.ts RaidView, through a second renderer) */
  raid?: RaidDraw;
  /** set by RaidView on the arena renderer's frames: wrecks, hit flashes and the arena's own layers (no status badges) */
  arena?: ArenaHooks;
  /** render clock, seconds */
  now: number;
  /** 0..1 between the previous and the current sim tick */
  blend: number;
  /** the player; `sprite` = sprites.json id of the avatar's character sheet (default "player", else "villager") */
  player?: {
    x: number; z: number; facing: number; walking: boolean; sprite?: string; working?: boolean;
    /** sheets to try after `sprite` (then 'player', 'villager'): a suit not loaded yet falls back to the EVA suit ... */
    fallbacks?: string[];
    /** the Starward Suit's effects (render/suitfx.ts) */
    suit?: SuitFxDraw;
    /** a Versus team band in this colour (render/combat.ts drawBand) */
    band?: string;
    /** the trail and title the player wears (render/looks.ts; a suit paint comes in `sprite`) */
    looks?: PlayerLooks;
  };
  /** the kingdom's building theme (render/looks.ts); belts and their kin keep their look */
  theme?: ThemeDraw;
  /** characters and villagers in the world */
  people?: PersonDraw[];
  /** the Guide's marker (undefined = none) */
  guide?: GuideMarkerDraw;
  /** PersonDraw.key under the cursor (from Renderer.pickPerson): shows that person's name tag */
  hoverPerson?: string;
  hoverUid?: string;
  hoverNode?: number;
  selectedUid?: string;
  hoverCell?: [number, number];
  build?: BuildPreview;
  /** removal preview (right mouse held over a building) */
  removing?: string;
  researching: boolean;
  /** buildings that have a recipe set (uid -> recipe) come from the views; labs show no badge while not researching */
  showGrid: boolean;
  /** ghosts, decon marks, reach squares, drones and robots in the air, night grade (src/render/logistics.ts) */
  logistics?: LogisticsDraw;
  /** creatures, statues, machines, telegraph rings (src/render/combat.ts) */
  combat?: CombatDraw;
  /** the Dyson swarm (sim dysonView): collectors round the yard's Sun, a faint ring in other skies (render/sky.ts) */
  dyson?: SwarmView;
  /** the world clock in whole sim seconds (periodic hazards: Triton's geysers, Mars' dust storm); default: the render clock */
  simSec?: number;
}

export interface RenderStats {
  /** CPU ms spent in draw() (canvas commands issued; the GPU/raster work may land elsewhere) */
  ms: number;
  /** ms per stage: terrain, flat (belts + items), shadows, objects, top (wires, badges, overlays, fx) */
  stage: { terrain: number; flat: number; shadows: number; objects: number; top: number };
  belts: number;
  items: number;
  objects: number;
  particles: number;
  chunksPending: number;
}

const ITEM_CELL = 0.42;
const PARTICLES_MIN_ZOOM = 24;
const ITEMS_MIN_ZOOM = 24;
export const CHART_ZOOM = 16;

type Obj = { z: number; x: number; b?: RB; n?: RN };

export class Renderer {
  readonly g: CanvasRenderingContext2D;
  readonly terrain: Terrain;
  readonly scene: Scene;
  readonly shadows: ShadowLayer;
  readonly interp = new Interp();
  readonly fx = new Effects();
  readonly cfx = new CombatFx();
  private nodes: NodeState[] = [];
  private order: Obj[] = [];
  private orderV = -1;
  private itemsBuf: ItemDraw[] = [];
  private pickBuf: ItemDraw[] = [];
  private armsBuf: ArmDraw[] = [];
  /** screen point of each arm's held item this frame (parts rigs) */
  private handAt = new Map<string, [number, number]>();
  private smoke: SmokeSource[] = [];
  private ghostScratch: HTMLCanvasElement | undefined;
  private occupiedSig = -1;
  stats: RenderStats = { ms: 0, stage: { terrain: 0, flat: 0, shadows: 0, objects: 0, top: 0 }, belts: 0, items: 0, objects: 0, particles: 0, chunksPending: 0 };
  /** drawing the map view (below the sprite zoom range) */
  chartMode = false;
  /** visible objects of the last frame, in draw order (for picking) */
  private drawn: RB[] = [];
  /** animated water over the terrain (needs sprites.json `_terrain.waterAnim` or `waterNormal`; off without both) */
  readonly water: WaterFx;
  /** the sky past the map edge and under the void (planets and the Moon; Earth's regions have the open sea) */
  readonly sky: Sky;
  private floorSig = -1;
  private waterNormalUrl = '';
  /** people and the player prepared for this frame, sorted by y */
  private actors: Actor[] = [];
  /** the player is drawn as stone this frame */
  private playerStone = false;
  /** people drawn in the last frame (key + screen box), in draw order: pickPerson tests them front-most first */
  private peopleBoxes: { key: string; box: [number, number, number, number] }[] = [];
  /**
   * Screen-edge margins (CSS px) the Guide's off-screen arrow and label keep clear of, so HUD plates do not cover them.
   * Set by the game/UI when its HUD layout changes.
   */
  guideInset: Inset = { top: 104, right: 72, bottom: 148, left: 72 };
  private dev: DevOverrides | undefined;
  /** the Versus arena while a raid is on (render/versus.ts) */
  private raidView: RaidView | undefined;

  constructor(
    readonly canvas: HTMLCanvasElement,
    readonly store: SpriteStore,
    readonly icons: Icons,
    readonly defs: Map<string, BuildingDef>,
    readonly items: Map<string, ItemDef>,
    map: MapState,
    pal?: TerrainPalette,
    /** the Versus arena's renderer (render/versus.ts): no dev hooks */
    private readonly nested = false,
  ) {
    this.g = ctx2d(canvas);
    this.looks = looksFor(store);
    this.terrain = new Terrain(map, pal);
    this.scene = new Scene(store, defs, items, map.width);
    this.shadows = new ShadowLayer(map.width, map.height);
    const sh = pal?.sheen;
    this.water = new WaterFx(this.terrain.waterCells, map.width, map.height, {
      outside: this.terrain.edge === 'sea', rgb: sh?.rgb, speed: sh?.speed, strength: sh?.strength,
    });
    this.sky = new Sky(pal?.look, map.width, map.height, this.terrain.edge);
    this.area = pal?.area;
    store.useArea(this.area);
    if (store.terrain) {
      this.terrainVersion = store.terrain.version;
      this.terrain.useMaterials(store.terrain.tiles, store.terrain.trans, store.regionOf(this.area));
    }
    this.terrain.useSprites((id) => this.store.get(id), (rel) => this.store.image(rel));
    this.sky.useSprites(store);
    this.loadWaterNormal();
    if (DEV_MODE && !nested) (window as unknown as { __rcRenderer?: Renderer }).__rcRenderer = this;
  }

  /**
   * Loads the water ripples (once per path): sprites.json `_terrain.waterAnim` (animated normals) when present, else
   * the static `_terrain.waterNormal`.
   */
  private loadWaterNormal(): void {
    const block = this.store.terrain?.block;
    // a liquid of the area's own (Titan's methane: slow, low swells at its own strength), else the sea's ripples
    const liquid = Terrain.liquidOf(this.store.regionOf(this.area))?.waterAnim;
    const anim = liquid ?? block?.waterAnim;
    const file = anim?.file ?? block?.waterNormal;
    if (!file || file === this.waterNormalUrl) return;
    this.waterNormalUrl = file;
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      if (this.waterNormalUrl !== file) return;
      if (liquid?.strength !== undefined) this.water.strength = Math.min(this.water.strength, liquid.strength);
      if (anim) this.water.setAnim(img, anim.size, anim.frames, anim.cols, anim.fps);
      else this.water.setNormal(img);
    };
    img.src = `${this.store.base}sprites/${file}?v=${this.store.terrain?.version ?? 0}`;
  }

  /** A new sim tick: snapshot + node states. */
  push(snap: Snap, nodes: NodeState[]): void {
    this.interp.push(snap);
    this.nodes = nodes;
    this.sync(snap.buildings);
  }

  /** Buildings changed between ticks (a command was applied). */
  setBuildings(views: BuildingView[], nodes?: NodeState[]): void {
    this.interp.setBuildings(views);
    if (nodes) this.nodes = nodes;
    this.sync(views);
  }

  private sync(views: BuildingView[]): void {
    if (!this.scene.update(views, this.nodes, this.store.version)) return;
    // static shadows
    const list: ShadowObj[] = [];
    for (const b of this.scene.buildings) {
      const sh = b.sprite.shadow;
      if (!sh) continue;
      list.push({
        key: `${b.uid}:${b.sprite.id}:${b.row}`, sheet: sh, col: 0, row: Math.min(b.row, sh.rows - 1), gx: b.gx, gz: b.gz,
        anchorX: b.sprite.e.anchorX, anchorY: b.sprite.e.anchorY, fw: b.sprite.e.frameW, fh: b.sprite.e.frameH,
      });
    }
    const nodeCells = new Uint8Array(this.terrain.w * this.terrain.h);
    for (const n of this.scene.nodes) {
      if (n.cx >= 0 && n.cz >= 0 && n.cx < this.terrain.w && n.cz < this.terrain.h) nodeCells[n.cz * this.terrain.w + n.cx] = 1;
      const sh = n.sprite.shadow;
      if (!sh || n.faded) continue;
      const row = Math.min(n.row, sh.rows - 1);
      const col = Math.min(n.col, sh.cols - 1);
      list.push({
        key: `n${n.id}:${n.sprite.id}:${row}:${col}`, sheet: sh, col, row, gx: n.cx + 0.5,
        gz: n.cz + 0.5, anchorX: n.sprite.e.anchorX, anchorY: n.sprite.e.anchorY, fw: n.sprite.e.frameW, fh: n.sprite.e.frameH,
      });
    }
    this.shadows.set(list);
    this.terrain.setNodeCells(nodeCells);
    // Colony Platforms: the terrain bakes them into its chunks as one deck
    let fsig = this.scene.floors.length;
    for (const f of this.scene.floors) fsig = (Math.imul(fsig, 31) + f.cz * this.terrain.w + f.cx) | 0;
    if (fsig !== this.floorSig) {
      this.floorSig = fsig;
      const floor = new Uint8Array(this.terrain.w * this.terrain.h);
      for (const f of this.scene.floors) {
        for (let x = f.cx; x < f.cx + f.w; x++) {
          for (let z = f.cz; z < f.cz + f.d; z++) if (x >= 0 && z >= 0 && x < this.terrain.w && z < this.terrain.h) floor[z * this.terrain.w + x] = 1;
        }
      }
      this.terrain.setFloors(floor);
    }
    // decoratives are trampled under buildings
    const occ = new Uint8Array(this.terrain.w * this.terrain.h);
    let sig = 0;
    for (const b of this.scene.buildings) {
      for (let x = b.cx; x < b.cx + b.w; x++) {
        for (let z = b.cz; z < b.cz + b.d; z++) {
          if (x < 0 || z < 0 || x >= this.terrain.w || z >= this.terrain.h) continue;
          occ[z * this.terrain.w + x] = 1;
          sig = (Math.imul(sig, 31) + z * this.terrain.w + x) | 0;
        }
      }
    }
    if (sig !== this.occupiedSig) {
      this.occupiedSig = sig;
      this.terrain.setOccupied(occ);
    }
  }

  private buildOrder(): void {
    if (this.orderV === this.scene.version) return;
    this.orderV = this.scene.version;
    const o: Obj[] = [];
    for (const b of this.scene.objects) o.push({ z: b.sortZ, x: b.cx, b });
    for (const n of this.scene.nodes) o.push({ z: n.cz + 1, x: n.cx, n });
    o.sort((a, b) => a.z - b.z || a.x - b.x);
    this.order = o;
  }

  /**
   * Where a shot from a shipped turret leaves its head: the turret standing at `from` (its centre, cells) turned
   * towards `to`, its row's `muzzle` / `striker` point (sprites.json rowPoints) as a ground point in cells (the point's
   * height folded into z, so draw it with h 0). undefined when no such turret stands there.
   */
  muzzle(from: [number, number], to: [number, number]): [number, number] | undefined {
    for (const b of this.scene.buildings) {
      const sp = b.sprite;
      if (!sp.e.rowPoints || sp.procedural || Math.abs(b.gx - from[0]) > 0.05 || Math.abs(b.gz - from[1]) > 0.05) continue;
      const name = FACINGS[facingDir(Math.atan2(to[0] - b.gx, -(to[1] - b.gz)))]!;
      const pts = sp.e.rowPoints[name] ?? sp.e.points;
      const p = pts?.['muzzle'] ?? pts?.['striker'];
      if (!p) return undefined;
      const ppc = sp.e.ppc ?? P;
      return [b.gx + (p[0] - sp.e.anchorX) / ppc, b.gz + (p[1] - sp.e.anchorY) / ppc];
    }
    return undefined;
  }

  /**
   * A machine drawn last frame at `from` (cells) whose sheet carries a Solar Lance (`lens` points): it draws its beam
   * itself (combat.ts drawLance), so the shot from its centre is skipped.
   */
  lensFrom(from: [number, number]): boolean {
    for (const a of this.actors) {
      const c = a.combat;
      if (c?.kind === 'mech' && c.own && hasLens(a.sp) && Math.abs(c.m.x - from[0]) < 0.6 && Math.abs(c.m.z - from[1]) < 0.6) return true;
    }
    return false;
  }

  /** Re-checks sprites.json-driven state (call when the store reports new sprites). */
  spritesChanged(): void {
    const t = this.store.terrain;
    if (t && t.version !== this.terrainVersion) {
      this.terrainVersion = t.version;
      this.terrain.useMaterials(t.tiles, t.trans, this.store.regionOf(this.area));
    }
    this.terrain.useSprites((id) => this.store.get(id), (rel) => this.store.image(rel));
    this.sky.useSprites(this.store);
    this.loadWaterNormal();
    const v = this.interp.cur?.buildings;
    if (v) this.sync(v);
  }
  private terrainVersion = 0;
  /** the area drawn (its palette's id): its own materials, liquid and skies */
  private readonly area: string | undefined;
  /** this frame's suit effects (FrameState.player.suit) */
  private suitFx: SuitFxDraw | undefined;
  private playerBand: string | undefined;
  private suitFxAsked = false;
  /** the looks' copies (shared by every renderer of the store) and this frame's player looks */
  private readonly looks: Looks;
  private playerLooks: PlayerLooks | undefined;
  private trailRib: RibbonPoint[] = [];
  private trailAt: [number, number] = [0, 0];

  // ------------------------------------------------------------------------------------------------ frame
  draw(frame: FrameState): void {
    const t0 = performance.now();
    const f = DEV_MODE && !this.nested ? this.devFrame(frame) : frame;
    const { cam } = f;
    const W = Math.round(cam.vw * cam.dpr);
    const H = Math.round(cam.vh * cam.dpr);
    if (this.canvas.width !== W || this.canvas.height !== H) {
      this.canvas.width = W;
      this.canvas.height = H;
    }
    const g = this.g;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    g.imageSmoothingEnabled = true;
    // Bilinear without mipmaps: sprites come from their nearest mip level (TERRAIN / MIP_LEVELS, at most 1.5x apart),
    // so no blit downscales by more than 1.5x. 'medium' makes Skia mipmap the source canvas on every blit, which in
    // software raster cost ~10 ms a frame at zooms between two levels (space part 2 Moon-base finding). Blits that
    // shrink further (procedural bodies, combat.ts) ask for 'medium' themselves.
    g.imageSmoothingQuality = 'low';
    resetMipBudget(10);
    if (f.raid) {
      // the arena: a world of its own, drawn by a second renderer (made on the raid's first frame)
      this.raidView ??= new RaidView(this.store, this.defs, (map, pal, defs) => new Renderer(this.canvas, this.store, this.icons, defs, this.items, map, pal, true));
      this.raidView.draw(f, f.raid);
      const st = this.raidView.stats;
      this.stats = st ? { ...st, ms: performance.now() - t0 } : { ms: performance.now() - t0, stage: { terrain: 0, flat: 0, shadows: 0, objects: 0, top: 0 }, belts: 0, items: 0, objects: 0, particles: 0, chunksPending: 0 };
      return;
    }
    if (this.raidView) {
      // back from the arena: drop it, and this area's own materials again
      this.raidView = undefined;
      this.store.useArea(this.area);
    }
    if (f.journey) {
      drawJourney(g, W, H, cam.dpr, f.journey, f.now, this.store);
      this.stats = { ms: performance.now() - t0, stage: { terrain: 0, flat: 0, shadows: 0, objects: 0, top: 0 }, belts: 0, items: 0, objects: 0, particles: 0, chunksPending: 0 };
      return;
    }
    const [ox, oy] = cam.origin();
    const s = cam.s;
    const ui = cam.dpr;
    // map view below 16 px per cell, back to sprites at 18 (hysteresis, ART_DIRECTION 11)
    if (this.chartMode ? cam.zoom < CHART_ZOOM + 2 : cam.zoom < CHART_ZOOM) this.chartMode = true;
    else this.chartMode = false;
    if (this.chartMode) {
      this.drawChart(g, ox, oy, s, W, H, f);
      this.stats = { ms: performance.now() - t0, stage: { terrain: 0, flat: 0, shadows: 0, objects: 0, top: 0 }, belts: 0, items: 0, objects: 0, particles: 0, chunksPending: 0 };
      return;
    }
    const k = s / P;
    const hp = HEIGHT_PX * k;
    const now = f.now;
    this.sky.drawBack(g, ox, oy, s, W, H, now, ui, f.dyson);
    this.terrain.draw(g, ox, oy, s, W, H, 3, now);
    this.water.draw(g, ox, oy, s, W, H, now, cam.zoom);
    const t1 = performance.now();
    if (f.showGrid) grid(g, ox, oy, s, W, H, this.terrain.w, this.terrain.h);
    // view rect in cells with a margin for tall sprites
    const vx0 = -ox / s - 3;
    const vx1 = (W - ox) / s + 3;
    const vz0 = -oy / s - 1;
    const vz1 = (H - oy) / s + 5;
    const forceWorking = this.dev?.forceWorking === true;
    // ---------------------------------------------------------------- belts
    let belts = 0;
    for (const b of this.scene.flat) {
      if (b.cx + 1 < vx0 || b.cx > vx1 || b.cz + 1 < vz0 - 1 || b.cz > vz1) continue;
      const sp = b.sprite;
      const fr = sp.e.frames > 1 ? Math.floor(now * (sp.e.fps || 0)) % sp.e.frames : 0;
      const [col, row] = frameCell(sp, fr, b.row);
      sp.sheet.draw(g, col, row, ox + b.gx * s, oy + b.gz * s, sp.e.anchorX, sp.e.anchorY, s);
      belts++;
    }
    // ---------------------------------------------------------------- items on belts
    let nItems = 0;
    const showItems = cam.zoom >= ITEMS_MIN_ZOOM;
    const arms = this.interp.arms(f.blend, this.armsBuf, this.pickBuf);
    if (showItems) {
      const items = this.interp.items(f.blend, this.itemsBuf);
      const px = ITEM_CELL * s;
      const q = Math.max(4, Math.round(px / 2) * 2);
      for (const list of [items, this.pickBuf]) {
        for (const it of list) {
          if (it.x < vx0 || it.x > vx1 || it.z < vz0 || it.z > vz1) continue;
          const img = this.icons.worldItem(it.item, q);
          const sz = (img.width * px) / q;
          g.globalAlpha = it.a;
          g.drawImage(img, Math.round(ox + it.x * s - sz / 2), Math.round(oy + it.z * s - it.h * hp - sz / 2), sz, sz);
          nItems++;
        }
      }
      g.globalAlpha = 1;
    }
    // ---------------------------------------------------------------- shadows
    const t2 = performance.now();
    this.shadows.draw(g, ox, oy, s, W, H, 3);
    g.save();
    g.globalCompositeOperation = 'multiply';
    for (const a of arms) {
      if (a.cx < vx0 || a.cx > vx1 || a.cz < vz0 || a.cz > vz1) continue;
      const rb = this.scene.byUid.get(a.uid);
      const arm = rb?.arm;
      const rig = arm ? armRig(arm) : null;
      if (rig && rb && arm) {
        const p = armPose(rig, arm, rb.sprite, ox + rb.gx * s, oy + rb.gz * s, ox, oy, s, a);
        drawArmShadow(g, rig, arm, p, s, !!a.item);
      } else if (arm?.shadow && arm.e.angles) {
        const fr = armFrame(arm, a);
        const sc = arm.e.shadowCols ?? arm.shadow.cols;
        arm.shadow.draw(g, fr % sc, Math.floor(fr / sc), ox + (a.cx + 0.5) * s, oy + (a.cz + 0.5) * s, arm.e.anchorX, arm.e.anchorY, s);
      }
    }
    // people and the player: prepared once, their shadows join the moving-shadow pass
    this.suitFx = f.player?.suit;
    this.playerBand = f.player?.band;
    if (!this.nested) this.looks.useTheme(f.theme?.id);
    if (this.suitFx && !this.suitFxAsked) {
      this.suitFxAsked = true;
      this.store.prefetch(SUIT_FX);
    }
    const actors = this.prepareActors(f, ox, oy, s, vx0, vx1, vz0, vz1);
    this.playerStone = f.combat?.stone === true;
    for (const a of actors) {
      if (a.combat) drawCombatShadow(g, a, s, SHADOW_MULT);
      else drawActorShadow(g, a, s);
    }
    g.restore();
    // ---------------------------------------------------------------- guide trail (ground layer)
    if (f.guide?.trail && f.player) {
      const m = f.guide;
      drawGuideTrail(g, f.player.x, f.player.z, m.x + m.w / 2, m.z + m.d / 2, Math.max(m.w, m.d) / 2 + 0.4, ox, oy, s, ui, now);
    }
    // ---------------------------------------------------------------- combat on the ground (telegraphs, decoys, blast rings)
    if (f.combat) drawCombatGround(g, f.combat, ox, oy, s, ui, now);
    this.cfx.drawGround(g, ox, oy, s, now, ui);
    f.arena?.ground(g, ox, oy, s, ui, now);
    // ---------------------------------------------------------------- objects (y-sorted)
    const t3 = performance.now();
    this.buildOrder();
    const armByUid = new Map<string, ArmDraw>();
    for (const a of arms) armByUid.set(a.uid, a);
    const views = this.interp.byUid;
    this.smoke.length = 0;
    this.drawn.length = 0;
    this.peopleBoxes.length = 0;
    const particles = cam.zoom >= PARTICLES_MIN_ZOOM;
    let objects = 0;
    let ai = 0;
    const held: ArmDraw[] = [];
    this.handAt.clear();
    const badges: [RB, string][] = [];
    for (const o of this.order) {
      while (ai < actors.length && actors[ai]!.key < o.z) this.drawActor(g, actors[ai++]!, s, now, ui);
      if (o.n) {
        const n = o.n;
        if (n.cx + 1 < vx0 || n.cx > vx1 || n.cz < vz0 || n.cz > vz1) continue;
        const sp = n.sprite;
        const hov = f.hoverNode === n.id;
        if (hov) g.filter = 'brightness(1.18)';
        if (n.faded) g.globalAlpha = hov ? 0.6 : 0.42;
        sp.sheet.draw(g, n.col, n.row, ox + (n.cx + 0.5) * s, oy + (n.cz + 0.5) * s, sp.e.anchorX, sp.e.anchorY, s);
        if (n.faded) g.globalAlpha = 1;
        if (hov) g.filter = 'none';
        objects++;
        continue;
      }
      const b = o.b!;
      if (b.cx + b.w < vx0 || b.cx > vx1 || b.cz + b.d < vz0 || b.cz - b.hv * 1.6 > vz1) continue;
      const v0 = views.get(b.uid);
      const v = forceWorking && v0 ? { ...v0, status: 'working' as const } : v0;
      const sp = b.sprite;
      const removing = f.removing === b.uid;
      if (removing) g.filter = 'brightness(0.6)';
      else if (f.hoverUid === b.uid) g.filter = 'brightness(1.12)';
      // belt-like pieces run on the clock like belts (surface speed = their fps); machines by status
      const fr = b.clock && sp.e.frames > 1 ? Math.floor(now * (sp.e.fps || 8) + (b.kind === 'splitter' ? b.phase * 8 : 0)) % sp.e.frames
        : frameOf(sp, v, now + b.phase);
      const [col, row] = frameCell(sp, fr, headRow(b, v));
      const ax = ox + b.gx * s;
      const ay = oy + b.gz * s;
      if (f.arena?.wrecks.has(b.uid)) {
        // a destroyed raid structure: its frame in soot (render/versus.ts)
        drawTinted(g, sp, col, row, ax, ay, s, '#2A2622', 0.55, 1);
      } else {
        // the kingdom's theme: a themed copy once it is made (render/looks.ts), the plain sheet meanwhile
        const ds = f.theme && !f.arena && !THEME_SKIP.has(b.kind) ? this.looks.themedSprite(sp, f.theme) ?? sp : sp;
        ds.sheet.draw(g, col, row, ax, ay, sp.e.anchorX, sp.e.anchorY, s);
        if (ds.overlay) drawOverlay(g, ds, v?.status === 'working', now + b.phase, b.row, ax, ay, s);
        const hit = f.arena?.flash.get(b.uid);
        if (hit) drawTinted(g, sp, col, row, ax, ay, s, '#FFFFFF', 0.9, hit * 0.7);
      }
      // the arena's parts on a building (vault gates and cores over storehouses, render/versus.ts)
      f.arena?.after(g, b.uid, sp.id, ax, ay, s, now);
      if (b.kind === 'inserter') {
        const a = armByUid.get(b.uid);
        if (a) {
          this.drawArm(g, b, a, ox, oy, s, hp);
          if (a.item) held.push(a);
        }
      }
      if (removing || f.hoverUid === b.uid) g.filter = 'none';
      this.drawn.push(b);
      objects++;
      // particles (only on screen: emitters off-screen spawn nothing, ART_DIRECTION 6.10)
      if (particles && v?.status === 'working' && sp.e.emit) {
        for (const e of sp.e.emit) {
          const sx = ax + (e.x - sp.e.anchorX) * k;
          const sy = ay + (e.y - sp.e.anchorY) * k;
          if (sx < -2 * s || sx > W + 2 * s || sy < -s || sy > H + 3 * s) continue;
          const kind = emitterKind(e.type);
          const src: SmokeSource = { sx, sy, kind, seed: hashUid(b.uid) + e.x };
          if (e.type === 'process' && v.recipe) {
            const tint = processTint(this.items.get(v.recipe)?.color);
            if (tint) src.color = tint;
          }
          this.smoke.push(src);
        }
      }
      if (v0 && !f.arena) {
        const bd = badgeFor(b.kind, v0.status, v0.recipe !== undefined, f.researching);
        if (bd) badges.push([b, bd]);
      }
    }
    while (ai < actors.length) this.drawActor(g, actors[ai++]!, s, now, ui);
    const t4 = performance.now();
    // ---------------------------------------------------------------- held items (own layer above objects)
    if (showItems) {
      const px = ITEM_CELL * s;
      const q = Math.max(4, Math.round(px / 2) * 2);
      for (const a of held) {
        const img = this.icons.worldItem(a.item!, q);
        const sz = (img.width * px) / q;
        g.globalAlpha = a.itemA;
        const at = this.handAt.get(a.uid);
        if (at) {
          g.drawImage(img, Math.round(at[0] - sz / 2), Math.round(at[1] - sz / 2), sz, sz);
        } else {
          const [hx, hz, hh] = heldItemPos(a.cx, a.cz, a.rot, a.reach, a.angle, a.pick);
          g.drawImage(img, Math.round(ox + hx * s - sz / 2), Math.round(oy + hz * s - hh * hp - sz / 2), sz, sz);
        }
        nItems++;
      }
      g.globalAlpha = 1;
    }
    // ---------------------------------------------------------------- smoke, plumes, the world's ambience
    let nPart = particles ? drawSmoke(g, this.smoke, now, s) : 0;
    nPart += drawPlumes(g, this.sky.look, this.terrain.w, this.terrain.h, ox, oy, s, W, H, now, f.simSec ?? now, this.store);
    if (this.suitFx) drawSuitWorld(g, this.store, this.suitFx, ox, oy, s, now);
    if (particles) nPart += drawAmbience(g, this.sky.look, W, H, now, ui, f.simSec ?? now);
    this.cfx.drawAir(g, ox, oy, s, now, ui);
    f.arena?.air(g, ox, oy, s, ui, now);
    // ---------------------------------------------------------------- logistics (night, ghosts, drones, robots)
    if (f.logistics) drawLogistics(g, f.logistics, this, ox, oy, s, hp, ui, now, W, H);
    // ---------------------------------------------------------------- power wires
    this.drawWires(g, ox, oy, s, vx0, vx1, vz0, vz1);
    // ---------------------------------------------------------------- status badges
    const bpx = Math.min(28, Math.max(16, (20 * cam.zoom) / 64)) * ui;
    for (const [b, bd] of badges) {
      if (badgeBlinks(bd as never) && Math.floor(now * 2) % 2 === 1) continue;
      const img = badge(bd as never, bpx);
      const x = ox + (b.cx + b.w) * s - bpx * 0.75;
      const y = oy + b.cz * s - Math.min(b.hv, 1.4) * hp * 0.6 + bpx * 0.1;
      g.drawImage(img, Math.round(x - img.width / 2), Math.round(y - img.height / 2));
    }
    // ---------------------------------------------------------------- name tags (hovered / highlighted people)
    for (const a of actors) if (a.tag) drawNameTag(g, a, s, ui);
    const title = this.playerLooks?.title;
    if (title) for (const a of actors) if (a.player) drawTitlePlate(g, title, a.x, a.y, s, ui);
    if (f.combat) drawCombatTop(g, actors, s, ui, now, f.hoverPerson);
    f.arena?.top(g, ox, oy, s, ui, now, W, H);
    // ---------------------------------------------------------------- overlays
    this.drawOverlays(g, f, ox, oy, s, hp, ui);
    if (f.guide) this.drawGuide(g, f, ox, oy, s, ui, W, H);
    this.fx.draw(g, ox, oy, s, now, ui);
    if (f.combat) this.cfx.drawScreen(g, W, H, now, f.combat.stone === true);
    const t5 = performance.now();
    this.stats = {
      ms: t5 - t0, stage: { terrain: t1 - t0, flat: t2 - t1, shadows: t3 - t2, objects: t4 - t3, top: t5 - t4 },
      belts, items: nItems, objects, particles: nPart, chunksPending: this.terrain.pending(),
    };
  }

  // ------------------------------------------------------------------------------------------------ parts
  private drawArm(g: CanvasRenderingContext2D, b: RB, a: ArmDraw, ox: number, oy: number, s: number, hp: number): void {
    const px = ox + (a.cx + 0.5) * s;
    const py = oy + (a.cz + 0.5) * s;
    if (b.arm) {
      const rig = armRig(b.arm);
      if (rig) {
        const p = armPose(rig, b.arm, b.sprite, ox + b.gx * s, oy + b.gz * s, ox, oy, s, a);
        drawArmParts(g, rig, b.arm, p, s, !!a.item);
        this.handAt.set(a.uid, [p.ix, p.iy]);
        return;
      }
      if (b.arm.e.angles) {
        const fr = armFrame(b.arm, a);
        const [col, row] = frameCell(b.arm, fr, 0);
        b.arm.sheet.draw(g, col, row, px, py, b.arm.e.anchorX, b.arm.e.anchorY, s);
        return;
      }
    }
    const [hx, hz] = handPos(a.cx, a.cz, a.rot, a.reach, a.angle);
    drawProceduralArm(g, px, py - 0.46 * hp, ox + hx * s, oy + hz * s - (HAND_H + 0.06) * hp, s, b.tier);
  }

  // ------------------------------------------------------------------------------------------------ people
  /** People and the player for this frame: sheets, facings and frames resolved, culled to the view, sorted by y. */
  private prepareActors(f: FrameState, ox: number, oy: number, s: number, vx0: number, vx1: number, vz0: number, vz1: number): Actor[] {
    const out = this.actors;
    out.length = 0;
    const now = f.now;
    if (f.people) {
      for (const p of f.people) {
        if (p.x < vx0 || p.x > vx1 || p.z < vz0 - 1 || p.z > vz1) continue;
        const a = makeActor(this.store, p.sprite, [], ox + p.x * s, oy + p.z * s, this.standKey(p.x, p.z), p.dir, p.anim,
          now + (p.phase || 0), p.color ?? PERSON_COLOR);
        a.person = p.key;
        a.label = p.label;
        a.ring = p.highlight === true;
        a.tag = !!p.label && (p.highlight === true || f.hoverPerson === p.key);
        out.push(a);
      }
    }
    if (f.combat) combatActors(this.store, f.combat, ox, oy, s, now, vx0, vx1, vz0, vz1, out);
    if (f.player && !f.combat?.dead) {
      const p = f.player;
      const anim: Anim = p.walking ? 'walk' : p.working ? 'work' : 'idle';
      const a = makeActor(this.store, p.sprite, [...(p.fallbacks ?? []), 'player'], ox + p.x * s, oy + p.z * s, this.standKey(p.x, p.z),
        facingDir(p.facing), anim, now, WORLD.player.cloak);
      a.player = true;
      a.facing = p.facing;
      if (f.combat?.stone) a.anim = 'idle';
      out.push(a);
    }
    // the player's trail (render/looks.ts): points kept by the store's Looks, the ribbon resolved for this frame
    this.playerLooks = f.player && !f.combat?.dead ? f.player.looks : undefined;
    const trail = this.playerLooks?.trail;
    if (trail && f.player) {
      this.looks.trail.push(f.player.x, f.player.z, now, trail.life ?? 0.35);
      this.trailRib = trailRibbon(this.looks.trail.pts, f.player.x, f.player.z, now, trail);
      this.trailAt = [ox, oy];
    } else {
      this.looks.trail.clear();
      this.trailRib = [];
    }
    out.sort((a, b) => a.key - b.key || a.x - b.x);
    return out;
  }

  /** y-sort key of someone standing at (x, z): standKey with the building whose footprint holds that cell. */
  private standKey(x: number, z: number): number {
    const cx = Math.floor(x);
    const cz = Math.floor(z);
    const under = cx >= 0 && cz >= 0 && cx < this.terrain.w && cz < this.terrain.h ? this.scene.grid.get(cz * this.terrain.w + cx) : undefined;
    return standKey(z, under);
  }

  private drawActor(g: CanvasRenderingContext2D, a: Actor, s: number, now: number, ui: number): void {
    if (a.combat) {
      drawCombatActor(g, a, s, now);
      if (a.person) this.peopleBoxes.push({ key: a.person, box: combatBox(a, s) });
      return;
    }
    if (a.ring) drawRing(g, a, s, now, ui);
    if (a.player) drawFacingMark(g, a, s, ui);
    const suit = a.player && !this.playerStone ? this.suitFx : undefined;
    if (suit && packBehind(a)) drawSuitThrust(g, this.store, a, suit, s, now);
    // the trail streams out from behind the body (render/looks.ts)
    if (a.player && this.trailRib.length > 1) drawTrail(g, this.trailRib, this.playerLooks!.trail!, this.trailAt[0], this.trailAt[1], s);
    if (a.player && this.playerStone) drawStonePlayer(g, a, s);
    else drawActorBody(g, a, s);
    if (a.player && this.playerBand && a.sp && !this.playerStone) drawBand(g, a.sp, a.col, a.sheetRow, a.x, a.y, s, this.playerBand);
    if (suit) {
      if (!packBehind(a)) drawSuitThrust(g, this.store, a, suit, s, now);
      drawSuitFront(g, this.store, a, suit, s, now);
    }
    if (a.person) this.peopleBoxes.push({ key: a.person, box: actorBox(a, s) });
  }

  // ------------------------------------------------------------------------------------------------ guide
  private insetPx(ui: number): Inset {
    const i = this.guideInset;
    return { top: i.top * ui, right: i.right * ui, bottom: i.bottom * ui, left: i.left * ui };
  }

  /** The Guide's marker: footprint + pointer when the target is in view, else the edge arrow. */
  private drawGuide(g: CanvasRenderingContext2D, f: FrameState, ox: number, oy: number, s: number, ui: number, W: number,
    H: number): void {
    const m = f.guide!;
    const inset = this.insetPx(ui);
    const rect = this.footRect(m.x, m.z, Math.max(1, m.w), Math.max(1, m.d), ox, oy, s);
    const [x, y, w, h] = rect;
    // what stands on the target decides how high the pointer floats: above the tallest sprite's top
    let top = y;
    let occupied = false;
    for (let z = Math.floor(m.z); z < m.z + Math.max(1, m.d); z++) {
      for (let xx = Math.floor(m.x); xx < m.x + Math.max(1, m.w); xx++) {
        const b = this.scene.grid.get(z * this.terrain.w + xx);
        if (!b) continue;
        occupied = true;
        if (!b.flat) top = Math.min(top, oy + b.gz * s - b.sprite.e.anchorY * (s / (b.sprite.e.ppc ?? P)));
      }
    }
    for (const n of this.scene.nodes) {
      if (n.cx >= m.x && n.cx < m.x + Math.max(1, m.w) && n.cz >= m.z && n.cz < m.z + Math.max(1, m.d)) {
        occupied = true;
        top = Math.min(top, oy + (n.cz + 0.5) * s - n.sprite.e.anchorY * (s / (n.sprite.e.ppc ?? P)));
      }
    }
    const rise = Math.max(0, y - top);
    const cx = x + w / 2;
    const cy = y + h / 2 - rise * 0.5;
    const visible = x < W && y - rise < H && x + w > 0 && y + h > 0;
    const pointerIn = insideInset(cx, cy, W, H, inset);
    if (visible) drawGuideTarget(g, rect, rise, occupied, m.label, m.dist, f.now, ui, s, W, H, inset, pointerIn);
    if (!pointerIn) drawGuideEdge(g, cx, cy, m.label, m.dist, f.now, ui, W, H, inset);
  }

  // ------------------------------------------------------------------------------------------------ dev only
  /** DEV ONLY (?renderdev=1 / ?peopledemo=1): applies window.__rcRenderDev overrides and the people demo to a frame. */
  private devFrame(frame: FrameState): FrameState {
    const dev = (window as unknown as { __rcRenderDev?: DevOverrides }).__rcRenderDev;
    this.dev = dev;
    const f: FrameState = { ...frame };
    if (dev) {
      if (dev.frame) Object.assign(f, dev.frame);
      if (dev.people !== undefined) f.people = dev.people ?? undefined;
      if (dev.guide !== undefined) f.guide = dev.guide ?? undefined;
      if (dev.hoverPerson !== undefined) f.hoverPerson = dev.hoverPerson;
      if (dev.noPlayer) f.player = undefined;
      else if (dev.playerOverride && f.player) f.player = { ...f.player, ...dev.playerOverride };
    }
    if (PEOPLE_DEMO) {
      const [ox, oy] = f.cam.origin();
      const cx = (f.cam.vw * f.cam.dpr / 2 - ox) / f.cam.s;
      const cz = (f.cam.vh * f.cam.dpr / 2 - oy) / f.cam.s;
      if (!f.people) {
        const ids = Object.keys(this.store.entries).filter((id) => isCharId(this.store, id));
        f.people = ids.map((id, i) => {
          const a = (i / Math.max(1, ids.length)) * Math.PI * 2;
          const r = 3 + (i % 3) * 1.6;
          return {
            key: id, sprite: id, x: cx + Math.cos(a) * r, z: cz + Math.sin(a) * r * 0.8, dir: i % 8,
            anim: (['idle', 'walk', 'work'] as const)[i % 3]!, phase: i * 0.37, label: id[0]!.toUpperCase() + id.slice(1),
            color: ['7FB2FF', 'E8A33D', '6CC24A', 'EC5F73', 'B07FE8'][i % 5], highlight: i % 9 === 0,
          };
        });
      }
      if (!f.guide) {
        const store = this.scene.buildings.find((b) => b.id === 'storehouse') ?? this.scene.buildings[0];
        if (store) f.guide = { x: store.cx, z: store.cz, w: store.w, d: store.d, label: 'Storehouse', dist: 9, trail: true };
      }
    }
    return f;
  }

  private drawWires(g: CanvasRenderingContext2D, ox: number, oy: number, s: number, vx0: number, vx1: number, vz0: number,
    vz1: number): void {
    const k = s / P;
    g.lineCap = 'round';
    for (const w of this.scene.wires) {
      const { a, b } = w;
      if (Math.max(a.gx, b.gx) < vx0 || Math.min(a.gx, b.gx) > vx1 || Math.max(a.gz, b.gz) < vz0 || Math.min(a.gz, b.gz) > vz1) continue;
      const ax = ox + a.gx * s + a.wire![0] * k;
      const ay = oy + a.gz * s + a.wire![1] * k;
      const bx = ox + b.gx * s + b.wire![0] * k;
      const by = oy + b.gz * s + b.wire![1] * k;
      const sag = Math.hypot(bx - ax, by - ay) * 0.08;
      const mx = (ax + bx) / 2;
      const my = (ay + by) / 2 + sag * 2;
      g.strokeStyle = WORLD.wire;
      g.lineWidth = Math.max(1, 2 * k);
      g.beginPath();
      g.moveTo(ax, ay);
      g.quadraticCurveTo(mx, my, bx, by);
      g.stroke();
      g.strokeStyle = WORLD.wireHi;
      g.lineWidth = Math.max(0.5, 0.8 * k);
      g.beginPath();
      g.moveTo(ax, ay - 0.5);
      g.quadraticCurveTo(mx, my - 0.5, bx, by - 0.5);
      g.stroke();
    }
  }

  // ------------------------------------------------------------------------------------------------ overlays
  private footRect(cx: number, cz: number, w: number, d: number, ox: number, oy: number, s: number): [number, number, number, number] {
    const x = Math.round(ox + cx * s);
    const y = Math.round(oy + cz * s);
    return [x, y, Math.round(ox + (cx + w) * s) - x, Math.round(oy + (cz + d) * s) - y];
  }

  private drawOverlays(g: CanvasRenderingContext2D, f: FrameState, ox: number, oy: number, s: number, hp: number, ui: number): void {
    const sel = f.selectedUid ? this.scene.byUid.get(f.selectedUid) : undefined;
    const hov = f.hoverUid && f.hoverUid !== f.selectedUid ? this.scene.byUid.get(f.hoverUid) : undefined;
    // a Colony Platform marked for removal (floors are baked into the terrain, so no brightness filter on them)
    const rem = f.removing ? this.scene.byUid.get(f.removing) : undefined;
    if (rem?.kind === 'platform') {
      const [x, y, w, h] = this.footRect(rem.cx, rem.cz, rem.w, rem.d, ox, oy, s);
      g.fillStyle = 'rgba(12,12,16,0.4)';
      g.fillRect(x, y, w, h);
    }
    for (const [b, color] of [[hov, 'rgba(244,197,122,0.75)'], [sel, AMBER[300]]] as const) {
      if (!b) continue;
      const [x, y, w, h] = this.footRect(b.cx, b.cz, b.w, b.d, ox, oy, s);
      const rise = b.flat ? 0 : Math.round(Math.min(b.hv, 2.25) * hp);
      brackets(g, x - 2, y - rise - 2, w + 4, h + rise + 4, color, 12 * ui, 2 * ui);
      if (b.kind === 'inserter') this.inserterMarks(g, b.cx, b.cz, b.rot, b.def.reach ?? 1, ox, oy, s, ui, true);
      if (b.kind === 'pole') this.poleRange(g, b.gx, b.gz, b.def, ox, oy, s, ui, false);
    }
    const bp = f.build;
    if (!bp) return;
    const def = bp.def;
    const powered = (def.power ?? 0) > 0;
    if (def.kind === 'pole' || powered) {
      // existing supply areas, faint
      for (const p of this.scene.buildings) {
        if (p.kind !== 'pole') continue;
        const sup = p.def.supply ?? 2;
        const [x, y, w, h] = this.footRect(Math.floor(p.gx) - sup, Math.floor(p.gz) - sup, sup * 2 + 1, sup * 2 + 1, ox, oy, s);
        g.fillStyle = 'rgba(127,178,255,0.06)';
        g.fillRect(x, y, w, h);
      }
    }
    for (const c of bp.cells) {
      const [fw, fd] = c.rot % 2 === 1 ? [def.size[1], def.size[0]] : [def.size[0], def.size[1]];
      const [x, y, w, h] = this.footRect(c.cx, c.cz, fw, fd, ox, oy, s);
      g.fillStyle = c.ok ? WORLD.validFill : WORLD.invalidFill;
      g.fillRect(x, y, w, h);
      if (!c.ok) hatch(g, x, y, w, h, WORLD.invalidHatch, 8 * ui, 2 * ui);
      this.drawGhost(g, def, c, fw, fd, ox, oy, s);
      brackets(g, x, y, w, h, c.ok ? STATE.ok : STATE.bad, 12 * ui, 2 * ui);
      if (def.kind === 'belt' || def.kind === 'inserter' || def.kind === 'unloader' || def.kind === 'splitter' || def.kind === 'underground') {
        const [dx, dz] = DIR[c.rot]!;
        const cxp = ox + (c.cx + fw / 2 + dx * fw * 0.5) * s;
        const cyp = oy + (c.cz + fd / 2 + dz * fd * 0.5) * s;
        if (def.kind === 'splitter') this.splitterOutputs(g, def, c, fw, fd, ox, oy, s, ui);
        else if (def.kind !== 'inserter') chevron(g, cxp, cyp, c.rot, 16 * ui, AMBER[300]);
      }
      if (def.kind === 'inserter') this.inserterMarks(g, c.cx, c.cz, c.rot, def.reach ?? 1, ox, oy, s, ui, true);
      if (def.kind === 'pole') this.poleRange(g, c.cx + fw / 2, c.cz + fd / 2, def, ox, oy, s, ui, true);
    }
    // readout by the cursor
    const last = bp.cells[bp.cells.length - 1];
    if (bp.cursor && last) {
      const cxp = bp.cursor[0] * ui + 18 * ui;
      const cyp = bp.cursor[1] * ui + 26 * ui;
      g.textAlign = 'left';
      g.textBaseline = 'middle';
      g.font = `600 ${Math.round(13 * ui)}px ${FONT.ui}`;
      haloText(g, bp.label ?? def.name, cxp, cyp, '#F4EFE6', WORLD.labelHalo, 3 * ui);
      const bad = bp.cells.find((c) => !c.ok && c.reason);
      if (bad) {
        g.font = `600 ${Math.round(12 * ui)}px ${FONT.ui}`;
        haloText(g, bad.reason!, cxp, cyp + 17 * ui, STATE.badText, WORLD.labelHalo, 3 * ui);
      }
    }
  }

  private drawGhost(g: CanvasRenderingContext2D, def: BuildingDef, c: GhostCell, fw: number, fd: number, ox: number, oy: number, s: number): void {
    const sp = this.scene.spriteFor(def, fw, fd);
    let row = 0;
    if (def.kind === 'belt') row = sp.rowOf.get(this.ghostBeltRow(c)) ?? sp.rowOf.get(COMPASS[c.rot]!) ?? 0;
    else if (def.kind === 'underground') row = sp.rowOf.get(`${this.ghostUndergroundRole(def, c)}_${COMPASS[c.rot]}`) ?? sp.rowOf.get(COMPASS[c.rot]!) ?? 0;
    else if (sp.rowOf.size > 0) row = sp.rowOf.get(COMPASS[c.rot]!) ?? 0;
    const k = s / P;
    const e = sp.e;
    const w = Math.ceil(e.frameW * k) + 2;
    const h = Math.ceil(e.frameH * k) + 2;
    if (!this.ghostScratch || this.ghostScratch.width < w || this.ghostScratch.height < h) {
      this.ghostScratch = makeCanvas(Math.max(w, this.ghostScratch?.width ?? 0), Math.max(h, this.ghostScratch?.height ?? 0));
    }
    const sc = this.ghostScratch;
    const sg = ctx2d(sc);
    sg.globalCompositeOperation = 'source-over';
    sg.clearRect(0, 0, sc.width, sc.height);
    const [col, r] = frameCell(sp, 0, row);
    sp.sheet.draw(sg, col, r, e.anchorX * k + 1, e.anchorY * k + 1, e.anchorX, e.anchorY, s);
    if (!c.ok) {
      sg.globalCompositeOperation = 'source-atop';
      sg.fillStyle = 'rgba(236,95,115,0.5)';
      sg.fillRect(0, 0, w, h);
      sg.globalCompositeOperation = 'source-over';
    }
    const ax = ox + (c.cx + fw / 2) * s;
    const ay = oy + (c.cz + fd / 2) * s;
    g.globalAlpha = 0.75;
    g.drawImage(sc, 0, 0, w, h, Math.round(ax - e.anchorX * k - 1), Math.round(ay - e.anchorY * k - 1), w, h);
    g.globalAlpha = 1;
    if (def.kind === 'inserter') {
      const [hx, hz] = handPos(c.cx, c.cz, c.rot, def.reach ?? 1, 0);
      const arm = sp.e.arm ? this.store.get(sp.e.arm) : undefined;
      g.globalAlpha = 0.75;
      const rig = arm ? armRig(arm) : null;
      if (arm && rig) {
        const p = armPose(rig, arm, sp, ax, ay, ox, oy, s, { cx: c.cx, cz: c.cz, rot: c.rot, reach: def.reach ?? 1, angle: 0 });
        drawArmParts(g, rig, arm, p, s, false);
      } else if (arm?.e.angles) {
        const fr = armFrame(arm, { cx: c.cx, cz: c.cz, rot: c.rot, reach: def.reach ?? 1, angle: 0 });
        const [ac, ar] = frameCell(arm, fr, 0);
        arm.sheet.draw(g, ac, ar, ax, ay, arm.e.anchorX, arm.e.anchorY, s);
      } else {
        const hp = HEIGHT_PX * k;
        drawProceduralArm(g, ax, ay - 0.46 * hp, ox + hx * s, oy + hz * s - (HAND_H + 0.06) * hp, s, 0);
      }
      g.globalAlpha = 1;
    }
  }

  /** Underground ghost: an exit when an entrance of the same kind waits behind it within reach (like the sim pairs them). */
  private ghostUndergroundRole(def: BuildingDef, c: GhostCell): 'in' | 'out' {
    const [dx, dz] = DIR[c.rot]!;
    const reach = def.reach ?? 4;
    for (let i = 1; i <= reach + 1; i++) {
      const o = this.scene.grid.get((c.cz - dz * i) * this.terrain.w + (c.cx - dx * i));
      if (o && o.id === def.id && o.rot === c.rot) return o.ug === 'in' ? 'out' : 'in';
    }
    return 'in';
  }

  /** Belt ghost shape from the neighbours already placed. */
  private ghostBeltRow(c: GhostCell): string {
    const feeds = (m: number) => {
      const [dx, dz] = DIR[m]!;
      const n = this.scene.grid.get((c.cz - dz) * this.terrain.w + (c.cx - dx));
      return n !== undefined && (n.kind === 'belt' || n.kind === 'splitter' || n.kind === 'underground' || n.kind === 'unloader') && n.rot === m;
    };
    if (feeds(c.rot)) return COMPASS[c.rot]!;
    const l = (c.rot + 3) % 4;
    const r = (c.rot + 1) % 4;
    const fl = feeds(l);
    const fr = feeds(r);
    if (fl !== fr) return `${COMPASS[fl ? l : r]}-${COMPASS[c.rot]}`;
    return COMPASS[c.rot]!;
  }

  /** Splitter ghost: a chevron on every output side the sheet declares (sprites.json `outputs`: forward, left, right). */
  private splitterOutputs(g: CanvasRenderingContext2D, def: BuildingDef, c: GhostCell, fw: number, fd: number, ox: number, oy: number,
    s: number, ui: number): void {
    const sp = this.scene.spriteFor(def, fw, fd);
    const outs = (sp.e['outputs'] as string[] | undefined) ?? ['forward'];
    const OFF: Record<string, number> = { forward: 0, left: 3, right: 1, back: 2 }; // the sim's side names (logistics.ts)
    for (const o of outs) {
      const off = OFF[o];
      if (off === undefined) continue;
      const r = (c.rot + off) % 4;
      const [dx, dz] = DIR[r]!;
      const x = ox + (c.cx + fw / 2 + dx * (fw * 0.5 + 0.08)) * s;
      const y = oy + (c.cz + fd / 2 + dz * (fd * 0.5 + 0.08)) * s;
      chevron(g, x, y, r, (o === 'forward' ? 16 : 13) * ui, o === 'forward' ? AMBER[300] : AMBER[500]);
    }
  }

  private inserterMarks(g: CanvasRenderingContext2D, cx: number, cz: number, rot: number, reach: number, ox: number, oy: number,
    s: number, ui: number, labels: boolean): void {
    const [dx, dz] = DIR[rot]!;
    const px = ox + (cx - dx * reach + 0.5) * s;
    const py = oy + (cz - dz * reach + 0.5) * s;
    const qx = ox + (cx + dx * reach + 0.5) * s;
    const qy = oy + (cz + dz * reach + 0.5) * s;
    g.strokeStyle = STATE.ok;
    g.lineWidth = 2 * ui;
    g.beginPath();
    g.arc(px, py, s * 0.3, 0, Math.PI * 2);
    g.stroke();
    chevron(g, qx, qy, rot, Math.max(10 * ui, s * 0.4), AMBER[300]);
    if (labels && s >= 24 * ui) {
      smallLabel(g, 'in', px, py - s * 0.3 - 8 * ui, STATE.ok, ui);
      smallLabel(g, 'out', qx, qy - s * 0.3 - 8 * ui, AMBER[300], ui);
    }
  }

  private poleRange(g: CanvasRenderingContext2D, gx: number, gz: number, def: BuildingDef, ox: number, oy: number, s: number,
    ui: number, ghost: boolean): void {
    const sup = def.supply ?? 2;
    const cx = Math.floor(gx);
    const cz = Math.floor(gz);
    const [x, y, w, h] = this.footRect(cx - sup, cz - sup, sup * 2 + 1, sup * 2 + 1, ox, oy, s);
    g.fillStyle = WORLD.powerFill;
    g.fillRect(x, y, w, h);
    g.save();
    g.setLineDash([6 * ui, 4 * ui]);
    g.strokeStyle = WORLD.powerEdge;
    g.lineWidth = 1 * ui;
    g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    // wire reach
    const reach = def.reach ?? 7;
    g.setLineDash([2 * ui, 5 * ui]);
    g.beginPath();
    g.arc(ox + gx * s, oy + gz * s, reach * s, 0, Math.PI * 2);
    g.stroke();
    g.restore();
    if (!ghost) return;
    // connections that will be made, consumers that will be powered
    g.strokeStyle = STATE.power;
    g.lineWidth = 1 * ui;
    for (const p of this.scene.buildings) {
      if (p.kind !== 'pole' && p.kind !== 'generator') continue;
      const r = p.kind === 'pole' ? p.def.reach ?? 7 : 4;
      if (Math.hypot(p.gx - gx, p.gz - gz) > Math.max(r, reach)) continue;
      g.beginPath();
      g.moveTo(ox + gx * s, oy + gz * s);
      g.lineTo(ox + p.gx * s, oy + p.gz * s);
      g.stroke();
    }
    for (const b of this.scene.buildings) {
      if ((b.def.power ?? 0) <= 0) continue;
      const ddx = Math.max(b.cx - gx, 0, gx - (b.cx + b.w));
      const ddz = Math.max(b.cz - gz, 0, gz - (b.cz + b.d));
      if (Math.max(ddx, ddz) > sup + 0.5) continue;
      const img = badge('no_power', Math.max(12 * ui, s * 0.3));
      g.drawImage(img, Math.round(ox + b.gx * s - img.width / 2), Math.round(oy + b.gz * s - img.height / 2));
    }
  }

  // ------------------------------------------------------------------------------------------------ map view
  private drawChart(g: CanvasRenderingContext2D, ox: number, oy: number, s: number, W: number, H: number, f: FrameState): void {
    this.terrain.drawChart(g, ox, oy, s, W, H);
    // Colony Platforms: the deck under everything
    g.fillStyle = PLATFORM_PAL[1];
    for (const b of this.scene.floors) {
      const [x, y, w, h] = this.footRect(b.cx, b.cz, b.w, b.d, ox, oy, s);
      if (x > W || y > H || x + w < 0 || y + h < 0) continue;
      g.fillRect(x, y, w, h);
    }
    for (const b of this.scene.buildings) {
      const [x, y, w, h] = this.footRect(b.cx, b.cz, b.w, b.d, ox, oy, s);
      if (x > W || y > H || x + w < 0 || y + h < 0) continue;
      g.fillStyle = b.kind === 'belt' ? CHART.belt : CATEGORY[categoryOf(b.kind)];
      if (b.kind === 'belt') {
        const t = Math.max(1, Math.round(s * 0.4));
        g.fillRect(x + Math.round((w - t) / 2), y + Math.round((h - t) / 2), t, t);
        const [dx, dz] = DIR[b.rot]!;
        g.fillRect(x + Math.round((w - t) / 2) + (dx > 0 ? t : dx < 0 ? -Math.round(w / 2) + t : 0),
          y + Math.round((h - t) / 2) + (dz > 0 ? t : dz < 0 ? -Math.round(h / 2) + t : 0),
          dx !== 0 ? Math.round(w / 2) - t + 1 : t, dz !== 0 ? Math.round(h / 2) - t + 1 : t);
      } else {
        g.fillRect(x, y, w, h);
        if (s >= 4) {
          g.strokeStyle = SLATE[950];
          g.lineWidth = 1;
          g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
        }
      }
    }
    // people: small dots in their colour (picked like the figures)
    this.peopleBoxes.length = 0;
    const ui = f.cam.dpr;
    if (f.combat) drawCombatChart(g, f.combat, ox, oy, s, ui);
    if (f.people) {
      const r = Math.max(2, Math.min(4, s * 0.3)) * ui;
      for (const p of f.people) {
        const x = ox + p.x * s;
        const y = oy + p.z * s;
        if (x < -8 || y < -8 || x > W + 8 || y > H + 8) continue;
        drawChartDot(g, x, y, p.color ?? PERSON_COLOR, r, p.highlight === true || f.hoverPerson === p.key);
        this.peopleBoxes.push({ key: p.key, box: [x - r - 3 * ui, y - r - 3 * ui, x + r + 3 * ui, y + r + 3 * ui] });
      }
    }
    if (f.guide) {
      const m = f.guide;
      const x = ox + (m.x + Math.max(1, m.w) / 2) * s;
      const y = oy + (m.z + Math.max(1, m.d) / 2) * s;
      const inset = this.insetPx(ui);
      if (insideInset(x, y, W, H, inset)) drawGuidePin(g, x, y, f.now, ui);
      else drawGuideEdge(g, x, y, m.label, m.dist, f.now, ui, W, H, inset);
    }
    if (f.player) {
      const x = ox + f.player.x * s;
      const y = oy + f.player.z * s;
      chevron(g, x, y, facingRot(f.player.facing), Math.max(10, s * 1.5) * f.cam.dpr, AMBER[300]);
    }
  }

  // ------------------------------------------------------------------------------------------------ picking
  /** The building drawn at a screen point (device px), front-most first: sprite bodies, then flat belts by cell. */
  pick(dx: number, dy: number, cam: ViewCam): string | undefined {
    const [ox, oy] = cam.origin();
    const s = cam.s;
    const hp = HEIGHT_PX * (s / P);
    for (let i = this.drawn.length - 1; i >= 0; i--) {
      const b = this.drawn[i]!;
      const x0 = ox + b.cx * s;
      const x1 = ox + (b.cx + b.w) * s;
      const y1 = oy + (b.cz + b.d) * s;
      const y0 = oy + b.cz * s - Math.min(b.hv, 2.25) * hp * (b.kind === 'inserter' ? 0.3 : 0.85);
      if (dx >= x0 && dx < x1 && dy >= y0 && dy < y1) return b.uid;
    }
    const cx = Math.floor((dx - ox) / s);
    const cz = Math.floor((dy - oy) / s);
    // then the floor under the cursor: a Colony Platform
    return (this.scene.grid.get(cz * this.terrain.w + cx) ?? this.scene.floorGrid.get(cz * this.terrain.w + cx))?.uid;
  }

  /**
   * The person (PersonDraw.key) drawn at a screen point (device px) in the last frame, front-most first, or undefined.
   * Tests the figures' screen boxes as drawn (sprite body, feet to head); in the map view, the dots.
   */
  pickPerson(dx: number, dy: number, _cam: ViewCam): string | undefined {
    for (let i = this.peopleBoxes.length - 1; i >= 0; i--) {
      const p = this.peopleBoxes[i]!;
      const [x0, y0, x1, y1] = p.box;
      if (dx >= x0 && dx < x1 && dy >= y0 && dy < y1) return p.key;
    }
    return undefined;
  }

  /** The gather node at a screen point (device px), if any. */
  pickNode(dx: number, dy: number, cam: ViewCam): RN | undefined {
    const [ox, oy] = cam.origin();
    const s = cam.s;
    const hp = HEIGHT_PX * (s / P);
    let best: RN | undefined;
    for (const n of this.scene.nodes) {
      const tall = n.tall;
      const x0 = ox + (n.cx + 0.05) * s;
      const x1 = ox + (n.cx + 0.95) * s;
      const y0 = oy + n.cz * s - tall * hp;
      const y1 = oy + (n.cz + 1) * s;
      if (dx >= x0 && dx < x1 && dy >= y0 && dy < y1) if (!best || n.cz > best.cz) best = n;
    }
    return best;
  }
}

/**
 * The sheet row to draw a building in: a turret's head (sprites.json `aim`: rows = the head's heading N..NW) turned to
 * the row nearest the bearing of its last target, an EMP mine's `armed` / `spent` row, else its rotation row.
 */
/**
 * The y-sort key of a person standing at row `z`: just in front of their own row, and in front of the building whose
 * footprint they stand in (one placed on top of them, which they walk out of). Sorted by its front edge, that
 * building would otherwise be drawn over the body and hide it (only the facing mark showed).
 */
export function standKey(z: number, under?: { sortZ: number; flat: boolean }): number {
  const k = z + 0.2;
  return under && !under.flat && under.sortZ + 0.01 > k ? under.sortZ + 0.01 : k;
}

export function headRow(b: RB, v: BuildingView | undefined): number {
  const sp = b.sprite;
  if (sp.procedural) return b.row;
  if (sp.rowOf.has('spent')) return sp.rowOf.get(v?.spent ? 'spent' : 'armed') ?? b.row;
  if (v?.aim && sp.e['aim'] && sp.rowOf.size === 8) {
    const bearing = Math.atan2(v.aim[0] - b.gx, -(v.aim[1] - b.gz));
    return sp.rowOf.get(FACINGS[facingDir(bearing)]!) ?? b.row;
  }
  return b.row;
}

/** Frame index for a building sprite: the working loop while working, the idle loop (or frame 0) otherwise. */
function frameOf(sp: Sprite, v: BuildingView | undefined, t: number): number {
  const e = sp.e;
  if (e.frames <= 1) return 0;
  const fps = e.fps || 12;
  if (v?.status === 'working') {
    const [a, b] = e.work ?? [0, e.frames - 1];
    const n = b - a + 1;
    return a + (Math.floor(t * fps) % n);
  }
  if (e.idle) {
    const [a, b] = e.idle;
    const n = b - a + 1;
    return n > 1 ? a + (Math.floor(t * fps) % n) : a;
  }
  return 0;
}

const BEARING: Record<string, number> = { N: 0, E: Math.PI / 2, S: Math.PI, W: (3 * Math.PI) / 2 };

/** Arm sheet frame for an arm whose hand is at `angle` of its swing. */
function armFrame(arm: Sprite, a: { cx: number; cz: number; rot: number; reach: number; angle: number }): number {
  const [hx, hz] = handPos(a.cx, a.cz, a.rot, a.reach, a.angle);
  const vx = hx - (a.cx + 0.5);
  const vz = hz - (a.cz + 0.5);
  const n = arm.e.angles ?? arm.e.frames;
  let bearing = Math.atan2(vx, -vz) - (BEARING[arm.e.angle0 ?? 'N'] ?? 0);
  if (arm.e.clockwise === false) bearing = -bearing;
  const step = (Math.PI * 2) / n;
  return ((Math.round(bearing / step) % n) + n) % n;
}

function facingRot(facing: number): number {
  // facing: radians clockwise from north -> sim rot (0 S, 1 E, 2 N, 3 W)
  const q = ((Math.round(facing / (Math.PI / 2)) % 4) + 4) % 4;
  return [2, 1, 0, 3][q]!;
}

function hashUid(uid: string): number {
  let h = 0;
  for (let i = 0; i < uid.length; i++) h = (h * 31 + uid.charCodeAt(i)) | 0;
  return Math.abs(h % 1000);
}

