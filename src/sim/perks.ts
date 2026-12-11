// Store perks in the sim (the Roblox edition's Services/Store hooks: St.extraSlots, St.craftMult, St.modBonus,
// St.logbookPages). The game sets `state.perks` from the account's entitlements with the `perks` command
// (src/game/store.ts) whenever they or the world change; the sim never knows about money, receipts or accounts.
//
// VERSUS-OFF (binding): while the save is in Versus (opted in, including a pending opt-out) or a raid is running,
// every campaign perk is off: the Haversack's slots, the Workshop Boost (its clock pauses) and the Guild's research
// bonus. Nothing in the bag is removed: an over-full bag just takes no new stacks. Raid kits only count what the base
// bag holds (kitCap), and Versus power, score, cards and snapshots never read anything here (tests/store_versus.test.ts).
// Logbook pages are not a campaign perk (the source keeps them in Versus too): they only cap blueprint saving.
import type { Result } from './types';
import type { World } from './world';
import { notify } from './world';

export interface StorePerks {
  /** extra backpack slots (Explorer's Haversack) */
  bag?: number;
  /** hand-crafting speed multiplier while the Workshop Boost runs (1.5) */
  craft?: number;
  /** Workshop Boost time left, in sim ticks (counts down in campaign play only) */
  boost?: number;
  /** research speed bonus (Starward Guild: 0.10, added like a research modifier) */
  research?: number;
  /** personal logbook pages (base 60; Blueprint Logbook+ 250; Starward Guild +100) */
  pages?: number;
}

/** The personal logbook's base page count (Products.LOGBOOK.base) and characters per page. */
export const BASE_PAGES = 60;
export const CHARS_PER_PAGE = 5000;

const ok = <T>(value: T): Result<T> => ({ ok: true, value });

/** True while paid perks are off: the save is in Versus or on a raid. */
export function perksOff(w: World): boolean {
  const v = w.state.versus;
  return !!v && (v.on === true || v.raid !== undefined);
}

/** Extra backpack slots from the store (0 in Versus). */
export function perkBag(w: World): number {
  const n = w.state.perks?.bag ?? 0;
  return n > 0 && !perksOff(w) ? n : 0;
}

/** Hand-crafting speed multiplier (1 unless the Workshop Boost runs, never in Versus). */
export function perkCraft(w: World): number {
  const p = w.state.perks;
  if (!p || !(p.boost && p.boost > 0) || perksOff(w)) return 1;
  return p.craft ?? 1;
}

/** Research speed bonus from the store (0 in Versus). */
export function perkResearch(w: World): number {
  const r = w.state.perks?.research ?? 0;
  return r > 0 && !perksOff(w) ? r : 0;
}

/** Personal logbook pages (never below the base). */
export function logbookPages(w: World): number {
  return Math.max(BASE_PAGES, w.state.perks?.pages ?? BASE_PAGES);
}

/** Workshop Boost seconds left in this world. */
export function boostLeft(w: World): number {
  return (w.state.perks?.boost ?? 0) / w.db.hz;
}

/**
 * A raid kit's throws and heals, cut to what the base bag (no Haversack) could hold together: the throwable's stacks
 * first, then the heal's in the slots left. Without the Haversack a bag never holds more stacks than its slots, so
 * this only ever trims a paid bag (vsKit).
 */
export function kitCap<T extends { item: string; n: number }, H extends { item: string; n: number }>(
  w: World, baseSlots: number, throwable: T | undefined, heal: H | undefined,
): { throwable: T | undefined; heal: H | undefined } {
  const stack = (id: string) => Math.max(1, w.db.items.get(id)?.stack ?? 100);
  let room = Math.max(0, Math.floor(baseSlots));
  let t: T | undefined;
  if (throwable) {
    const n = Math.min(throwable.n, room * stack(throwable.item));
    room -= Math.ceil(n / stack(throwable.item));
    t = n > 0 ? { ...throwable, n } : undefined;
  }
  let hl: H | undefined;
  if (heal) {
    const n = Math.min(heal.n, room * stack(heal.item));
    hl = n > 0 ? { ...heal, n } : undefined;
  }
  return { throwable: t, heal: hl };
}

const int = (v: unknown, lo: number, hi: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.floor(v))) : 0);
const num = (v: unknown, lo: number, hi: number, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);

/** The `perks` command: replaces the save's perks (null = none), clamped to sane bounds. */
export function setPerks(w: World, p: StorePerks | null | undefined): Result<StorePerks | null> {
  if (!p) {
    delete w.state.perks;
    return ok(null);
  }
  const out: StorePerks = {};
  const bag = int(p.bag, 0, 32);
  if (bag > 0) out.bag = bag;
  const boost = int(p.boost, 0, 1e9);
  if (boost > 0) {
    out.boost = boost;
    out.craft = num(p.craft, 1, 3, 1);
  }
  const research = num(p.research, 0, 1, 0);
  if (research > 0) out.research = research;
  const pages = int(p.pages, 0, 2000);
  if (pages > BASE_PAGES) out.pages = pages;
  if (Object.keys(out).length === 0) delete w.state.perks;
  else w.state.perks = out;
  return ok(w.state.perks ?? null);
}

/** Every tick: the Workshop Boost clock runs in campaign play only (the source's Store tick). */
export function stepPerks(w: World): void {
  const p = w.state.perks;
  if (!p?.boost || p.boost <= 0 || perksOff(w)) return;
  p.boost -= 1;
  if (p.boost <= 0) {
    delete p.boost;
    delete p.craft;
    if (Object.keys(p).length === 0) delete w.state.perks;
    notify(w, 'Your Workshop Boost has run out.', 'info');
  }
}
