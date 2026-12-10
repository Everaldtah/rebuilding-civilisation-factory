// UI preferences (scale, autosave, reduce motion, quickbar) and manual save slots, kept in localStorage. Saves are the
// sim's own JSON (GameApi.exportSave / load); a slot stores the JSON plus a small header for the load list.

const PREFS_KEY = 'rc-factory:ui:v1';
const SLOT_KEY = (n: number) => `rc-factory:slot:${n}`;
const SLOT_META_KEY = (n: number) => `rc-factory:slotmeta:${n}`;
export const SLOT_COUNT = 5;
export const HOTBAR_PAGES = 10;
export const HOTBAR_SIZE = 20;

export interface Prefs {
  /** 0 = auto (by window height), else 0.75..1.5 */
  scale: number;
  /** seconds, 0 = off; undefined = the game's default */
  autosave?: number;
  reduceMotion: boolean;
  /** HOTBAR_PAGES x HOTBAR_SIZE shortcuts (item or building ids) */
  hotbar: (string | null)[];
  page: number;
  objectivesCollapsed: boolean;
  /** shortcuts were seeded from the starting build list */
  seeded: boolean;
  /** Guide: auto = by difficulty (Easy and Medium on, as in the source), or forced on / off */
  guideMode: 'auto' | 'on' | 'off';
  /** the Guide's world marker and ground arrows */
  guideMarker: boolean;
  /** the Guide card shows only its first line */
  guideCompact: boolean;
  /** first-time tips on / off, and the ones already shown */
  tips: boolean;
  tipsSeen: Record<string, true>;
  /** sprites.json character sheet for the player's avatar ('' = villager) */
  avatar: string;
  /** dialogue text speed (characters per second, 0 = instant) */
  textSpeed: number;
  /** numbers over hits in fights (off by default) */
  damageNumbers: boolean;
}

const DEFAULTS: Prefs = {
  scale: 0, reduceMotion: false, hotbar: [], page: 0, objectivesCollapsed: false, seeded: false,
  guideMode: 'auto', guideMarker: true, guideCompact: false, tips: true, tipsSeen: {}, avatar: '', textSpeed: 45,
  damageNumbers: false,
};

export function loadPrefs(): Prefs {
  let p: Prefs = { ...DEFAULTS };
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (raw) p = { ...p, ...(JSON.parse(raw) as Partial<Prefs>) };
  } catch {
    // storage unavailable or corrupt: defaults
  }
  if (!Array.isArray(p.hotbar)) p.hotbar = [];
  p.hotbar = Array.from({ length: HOTBAR_PAGES * HOTBAR_SIZE }, (_, i) => (typeof p.hotbar[i] === 'string' ? p.hotbar[i]! : null));
  p.page = Math.min(HOTBAR_PAGES - 1, Math.max(0, Math.floor(p.page || 0)));
  if (p.guideMode !== 'on' && p.guideMode !== 'off') p.guideMode = 'auto';
  if (!p.tipsSeen || typeof p.tipsSeen !== 'object') p.tipsSeen = {};
  return p;
}

export function savePrefs(p: Prefs): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(p));
  } catch {
    // storage full or unavailable: preferences stay for this session only
  }
}

export interface SlotMeta {
  slot: number;
  name: string;
  /** epoch ms */
  at: number;
  arc: number;
  chapter: string;
  difficulty: string;
  /** sim seconds played */
  played: number;
  bytes: number;
}

export function listSlots(): (SlotMeta | undefined)[] {
  const out: (SlotMeta | undefined)[] = [];
  for (let n = 1; n <= SLOT_COUNT; n++) {
    try {
      const raw = localStorage.getItem(SLOT_META_KEY(n));
      out.push(raw ? (JSON.parse(raw) as SlotMeta) : undefined);
    } catch {
      out.push(undefined);
    }
  }
  return out;
}

export function writeSlot(meta: SlotMeta, json: string): { ok: true } | { ok: false; error: string } {
  try {
    localStorage.setItem(SLOT_KEY(meta.slot), json);
    localStorage.setItem(SLOT_META_KEY(meta.slot), JSON.stringify(meta));
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error && /quota/i.test(e.message) ? 'Not enough browser storage for this save' : String(e) };
  }
}

export function readSlot(n: number): string | undefined {
  try {
    return localStorage.getItem(SLOT_KEY(n)) ?? undefined;
  } catch {
    return undefined;
  }
}

export function deleteSlot(n: number): void {
  try {
    localStorage.removeItem(SLOT_KEY(n));
    localStorage.removeItem(SLOT_META_KEY(n));
  } catch {
    // nothing to delete
  }
}
