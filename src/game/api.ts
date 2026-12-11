// GameApi: the typed surface the DOM UI (src/ui/) builds on. World access is read-only by convention (use the view
// helpers or the sim's view functions); every change goes through dispatch(), so the renderer, events and autosave
// stay in step. Panels are opened and closed through open()/close() so the game can react (cancel build mode,
// stop walking) and the UI can listen for requests made by keys or clicks in the world.
import type { BuildingDef, ItemDef, RecipeDef } from '../data/types';
import type {
  BpListEntry, BuildingView, CellView, Command, GameDb, GhostView, LogisticsView, NodeState, Result, SimEvent, StatsView, TechView, World,
  charsView, machineInfo, powerView, storyView, techMissing, CombatView, defenseView, hangarView,
} from '../sim/index';
import type { LogiTool } from './logistics';
import type { GuideMarkerDraw, RenderStats } from '../render/renderer';
import type { VersusLink } from './versus';
import type { VersusEnv } from './versusconfig';
import type { StoreLink } from './store';

export type PanelId = 'craft' | 'tech' | 'building' | 'inventory' | 'map' | 'menu' | 'build' | 'storehouse' | 'settings'
  | 'roster' | 'guide' | 'handbook' | 'logbook' | 'travel' | 'cargo' | 'dyson' | 'observatory' | 'suit' | 'fleet' | 'versus' | 'store';

/**
 * Typed hooks for sound (no audio ships yet): the game and the UI emit these on the 'audio' event; a sound layer
 * subscribes with api.on('audio', ...) and plays what it has. Dialogue lines carry the cutscene id, the beat index
 * and the speaker so recorded voice lines can be looked up later.
 */
export type AudioCue =
  | { cue: 'gather'; item: string }
  | { cue: 'craft_done'; recipe: string }
  | { cue: 'build_place'; building: string }
  | { cue: 'build_remove' }
  | { cue: 'research_complete'; tech: string }
  | { cue: 'discovery'; id: string }
  | { cue: 'recruit'; char: string }
  | { cue: 'level_up'; char: string; lvl: number }
  | { cue: 'ability'; char: string }
  | { cue: 'chapter_start'; chapter: string; arc: number }
  | { cue: 'chapter_complete'; chapter: string; arc: number }
  | { cue: 'arc_complete'; arc: number }
  | { cue: 'storm'; on: boolean }
  | { cue: 'water_fill' }
  | { cue: 'cutscene_start'; cine: string }
  | { cue: 'cutscene_end'; cine: string }
  | { cue: 'dialogue_line'; cine: string; beat: number; speaker: string }
  | { cue: 'title_card'; cine: string; text: string }
  | { cue: 'guide_step'; chapter: string; index: number }
  | { cue: 'guide_show_me' }
  | { cue: 'tip'; id: string }
  | { cue: 'ui_open'; panel: string }
  | { cue: 'ui_close'; panel: string }
  | { cue: 'ui_click' }
  | { cue: 'ui_error' }
  | { cue: 'talk'; char: string }
  // survival and fights
  | { cue: 'player_hurt'; dtype: string }
  | { cue: 'player_down' }
  | { cue: 'enemy_hit'; by: string }
  | { cue: 'enemy_down'; kind: string }
  | { cue: 'shot'; style: string }
  | { cue: 'blast'; style: string }
  | { cue: 'boss'; id: string; on: boolean }
  | { cue: 'raid'; n: number }
  | { cue: 'revive'; who: string }
  | { cue: 'stone'; on: boolean };

/** A body on the map (src/game/crowd.ts). */
export interface PersonInfo {
  key: string;
  /** character id (undefined for villagers) */
  char?: string;
  x: number;
  z: number;
  anim: 'idle' | 'walk' | 'work';
  /** uid of the building they work at */
  at?: string;
}

/** machineInfo(w, uid): the building panel */
export type MachineInfo = NonNullable<ReturnType<typeof machineInfo>>;
export type StoryInfo = ReturnType<typeof storyView>;
export type PowerNetInfo = ReturnType<typeof powerView>[number];
export type CharInfo = ReturnType<typeof charsView>[number];
export type TechMissing = ReturnType<typeof techMissing>;

/** Map overview for minimaps: the terrain chart picture (1 px per cell) and the map size in cells. */
export interface OverviewInfo {
  chart: HTMLCanvasElement;
  width: number;
  height: number;
  /** the colour past the map edge (open sea, or the sky on the Moon and the planets) */
  backdrop?: string;
}

export interface FrameInfo {
  /** render clock, seconds since start */
  now: number;
  /** seconds since the previous frame */
  dt: number;
  /** measured frames per second (1 s window) */
  fps: number;
  /** sim tick and blend 0..1 towards the next tick */
  tick: number;
  blend: number;
  render: RenderStats;
}

export interface HoverInfo {
  uid?: string;
  /** a person under the cursor (PersonInfo.key) */
  person?: string;
  node?: number;
  /** ground cell under the cursor */
  cell?: [number, number];
  /** cursor position, CSS px relative to the canvas */
  screen?: [number, number];
}

export interface ToolInfo {
  /** building id held for placement (undefined = no build tool) */
  building?: string;
  rot: number;
  /** why the ghost at the cursor can't be placed, if it can't */
  invalid?: string;
  /** the held building goes down as a ghost for construction robots (Construction Bots: ghost mode, Shift or none in the bag) */
  ghost?: boolean;
  /** the blueprint / deconstruction tool in hand (copy, cut, save, decon, stamp) */
  logi?: LogiTool;
}

export interface CameraInfo {
  x: number;
  z: number;
  /** CSS px per cell */
  zoom: number;
  follow: boolean;
}

export interface GameEvents {
  /** travel moved the player to another area (Earth region, the Moon): its map is drawn now */
  area: string;
  /** every rendered frame (keep handlers cheap) */
  frame: FrameInfo;
  /** after every sim tick */
  tick: number;
  /** sim notifications and fx (notify, tech, gather, build, ...) */
  sim: SimEvent;
  /** selection changed */
  select: string | undefined;
  /** tool changed */
  tool: ToolInfo;
  /** a panel was requested open (by a key, a click in the world or open()) */
  open: { panel: PanelId; arg?: unknown };
  close: { panel: PanelId };
  /** the world was replaced (new game, load) */
  world: World;
  /** a person in the world was clicked */
  person: { key: string; char?: string };
  /** a water cell was clicked (the player walks to the shore and fills jars) */
  water: { cx: number; cz: number };
  /** sound hooks (see AudioCue) */
  audio: AudioCue;
  /** a portrait finished loading */
  portraits: null;
  /** a store card's art may have become drawable (storeArt) */
  storeart: null;
  /** Versus connected (src/game/versus.ts) */
  versus: VersusLink;
}

export interface GameApi {
  /** The live world. Read it (or use `view`); never mutate it directly, use dispatch(). */
  readonly world: World;
  readonly db: GameDb;
  /** Applies a player command; on success the renderer and listeners are updated. Failures are returned (not thrown). */
  dispatch(cmd: Command): Result<unknown>;

  view: {
    bag(): { items: Record<string, number>; slots: number; used: number };
    store(): Record<string, number>;
    tech(): TechView;
    craftQueue(): { recipe: string; n: number; t: number; time: number }[];
    /** hand recipes unlocked now */
    handRecipes(): RecipeDef[];
    /** recipes a building can run (unlocked only) */
    recipesFor(uid: string): RecipeDef[];
    building(uid: string): BuildingView | undefined;
    machine(uid: string): MachineInfo | undefined;
    cell(cx: number, cz: number): CellView;
    node(id: number): NodeState | undefined;
    stats(): StatsView;
    story(): StoryInfo;
    /** power networks: generation, use, satisfaction */
    power(): PowerNetInfo[];
    /** characters (recruited or not), their level and assignment */
    chars(): CharInfo[];
    /** what the player can draw on for crafting: backpack, plus the store when near it */
    available(item: string): number;
    /** what still blocks research of a tech (prerequisites, characters, discoveries) */
    techMissing(id: string): TechMissing;
    def(id: string): BuildingDef | undefined;
    item(id: string): ItemDef | undefined;
  };

  selected(): string | undefined;
  select(uid: string | undefined): void;
  hovered(): HoverInfo;

  tool(): ToolInfo;
  /** Holds a building for placement (undefined = leave build mode). */
  setTool(building: string | undefined, rot?: number): void;
  /** Building ids the player carries or can craft now (data order, up to 10): seeds the UI's quickbar. */
  hotbar(): string[];

  /** Blueprints, ghosts, deconstruction and robots (src/game/logistics.ts; keys Ctrl+C/X/V, Ctrl+Z, L, Z, Shift+E). */
  logistics: {
    view(): LogisticsView;
    /** every blueprint I can stamp: the Dawnhold library, my logbook pages, the clipboard */
    list(): BpListEntry[];
    ghosts(): GhostView[];
    /** the blueprint / decon tool (undefined = put away) */
    tool(): LogiTool | undefined;
    setTool(t: LogiTool | undefined): void;
    /** Ctrl+C (cut: Ctrl+X): drag over buildings to copy them */
    copy(cut: boolean): void;
    /** Ctrl+V: stamp the clipboard */
    paste(): void;
    /** Z: deconstruction planner on / off */
    decon(): void;
    /** Shift+E: build the ghosts near me from the backpack (or the store, near it) */
    buildNearby(): void;
    /** Ctrl+Z: undo the last build action (a port addition) */
    undo(): void;
    undoCount(): number;
    /** place held buildings as ghosts even when the bag has them */
    ghostMode: boolean;
    /** night grade + lamp light (default off; ?night=1) */
    nightLighting: boolean;
  };

  /** Survival and fights: vitals, creatures, statues, defences and machines (src/sim/combat*.ts, mechs.ts). */
  combat: {
    view(): CombatView;
    /** a turret / tower / mine / dome's state (undefined: not a defence) */
    defense(uid: string): ReturnType<typeof defenseView>;
    /** a Mech Bay's hangar (undefined: not a Mech Bay) */
    hangar(uid: string): ReturnType<typeof hangarView>;
    /** eats the best meal in the backpack (medicine first when badly hurt) */
    eat(): Result<unknown>;
    /** throws the best bomb at the cursor */
    throwAtCursor(): void;
    /** walks to a statue and revives it */
    revive(statue: string): void;
    /** damage numbers over hits (off by default) */
    damageNumbers: boolean;
  };

  /**
   * The UI's key filter: called first for every keydown outside text fields; return true when the UI handled the key
   * (the game then skips its own handling). One filter at a time; undefined removes it.
   */
  setKeyFilter(fn: ((e: KeyboardEvent) => boolean) | undefined): void;

  /** Read-only map overview (terrain chart picture) for minimaps and the map screen. */
  overview(): OverviewInfo;

  camera: {
    get(): CameraInfo;
    set(x: number, z: number, zoom?: number): void;
    follow(on: boolean): void;
    screenToWorld(sx: number, sy: number): [number, number];
    worldToScreen(x: number, z: number): [number, number];
    /** Smooth pan to a point (story beats, Show me); `back` returns to following the player after `hold` s. */
    pan(x: number, z: number, opts?: { zoom?: number; seconds?: number; hold?: number; back?: boolean }): void;
    /** True while a pan is running. */
    panning(): boolean;
  };

  player(): { x: number; z: number; facing: number; walking: boolean };
  /** Walks the player to a point along a grid path (stops `near` cells from it), then calls onArrive. */
  walkTo(x: number, z: number, near?: number, onArrive?: () => void): boolean;
  /** The sprites.json character sheet the player is drawn with (default "villager"). */
  avatar: string;

  /** The Guide's world marker and ground arrows (undefined = none). */
  setGuideMarker(m: (GuideMarkerDraw & { /** the marked gather node: it wins the hover over a crown in front of it */ node?: number }) | undefined): void;
  /** Screen margins (CSS px) the HUD covers: the marker's off-screen arrow stays inside them. */
  setGuideInset(i: { top: number; right: number; bottom: number; left: number }): void;
  /** Characters and villagers on the map. */
  people(): PersonInfo[];
  /** Name tag + ring on a person (roster hover), undefined = none. */
  highlightPerson(key: string | undefined): void;
  /** Square portrait of a character (head and shoulders from its sheet), undefined while loading. */
  portrait(id: string, px: number): HTMLCanvasElement | undefined;
  /** A store product's card art (src/game/storecards.ts), `px` CSS px square; undefined until it can be drawn. */
  storeArt(key: string, px: number): HTMLCanvasElement | undefined;
  /** Emits a sound hook (UI-side cues: dialogue lines, panels, clicks). */
  cue(c: AudioCue): void;

  on<K extends keyof GameEvents>(event: K, fn: (e: GameEvents[K]) => void): () => void;

  /** UI panel hooks: the game emits 'open'/'close'; the UI renders. */
  open(panel: PanelId, arg?: unknown): void;
  close(panel?: PanelId): void;
  isOpen(panel: PanelId): boolean;

  icons: {
    /** square canvas icon of an item (real sprite from public/sprites/items/<id>.png when listed, else a placeholder) */
    iconFor(id: string, size?: number): HTMLCanvasElement;
    /** data: URL of the icon, for <img> */
    iconUrl(id: string, size?: number): string;
  };

  /** Pauses the sim (rendering continues). */
  paused: boolean;
  /** Sim speed multiplier (1 = real time). */
  speed: number;
  /** Autosave interval in seconds (0 = off); play mode only. */
  autosave: number;
  /** Writes the autosave slot. */
  save(): Result<number>;
  /** The current world as save JSON (saveToJson), for save slots and export. */
  exportSave(): string;
  newGame(seed?: number, difficulty?: string): void;
  /** Loads a save (JSON text from saveToJson). */
  load(json: string): Result<null>;
  /** Renderer and frame stats of the last frame. */
  stats(): FrameInfo | undefined;
  /** The Versus link (undefined until connected: the URL's ?versus=, a saved local node, or Zenith.net's launcher token). */
  versus(): VersusLink | undefined;
  /** Connects Versus (default: the environment's service); resolves undefined when there is none. */
  connectVersus(env?: VersusEnv): Promise<VersusLink | undefined>;
  /** The store link (src/game/store.ts): entitlements, checkouts, restore; started by main.ts. */
  store(): StoreLink;
}
