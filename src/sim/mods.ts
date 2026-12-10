// Dawnhold modifiers (Shared/Modifiers.compute + Kingdom.recomputeMods + Difficulty.modBonus), flags and worker bonus.
import type { Mods } from '../data/types';
import { charLevel } from './db';
import { awayChars } from './story';
import type { BuildingState } from './types';
import { def, type World } from './world';

function add(m: Mods, src: Mods | undefined): void {
  if (!src) return;
  for (const [k, v] of Object.entries(src)) m[k] = (m[k] ?? 0) + v;
}

/** Recruited characters (Kingdom.chars; shop purchases are a later-wave extension). */
export function recruited(w: World): string[] {
  return Object.keys(w.state.chars).filter((id) => w.state.chars[id]?.recruited).sort();
}

export function computeMods(w: World): Mods {
  const db = w.db;
  const m: Mods = {};
  for (const k of db.data.config._source.MODIFIER_KEYS) m[k] = 0;
  for (const t of db.techList) if (w.state.research.done[t.id]) add(m, t.unlocks.mods);
  const away = awayChars(w);
  for (const id of recruited(w)) {
    if (away.has(id)) continue; // characters away in the story don't lend their passives
    const c = db.characters.get(id);
    const st = w.state.chars[id];
    if (!c || !st) continue;
    add(m, c.passive);
    const lvl = charLevel(db, st.xp);
    for (const [at, perk] of Object.entries(c.perks)) if (lvl >= Number(at)) add(m, perk);
  }
  for (const s of db.data.characters.SYNERGIES) {
    if (s.members.every((id) => !away.has(id) && w.state.chars[id]?.recruited && w.state.chars[id]?.at)) add(m, s.mods);
  }
  // timed boosts: character actives (shop boosts are a later-wave extension)
  for (const b of w.state.boosts ?? []) if (b.until > w.state.tick) add(m, b.mods);
  add(m, db.difficulty[w.state.difficulty]?.mods);
  return m;
}

export function mods(w: World): Mods {
  if (w.rt.modsDirty) {
    w.rt.mods = computeMods(w);
    w.rt.modsDirty = false;
  }
  return w.rt.mods;
}

export function mod(w: World, key: string): number {
  return mods(w)[key] ?? 0;
}

export function markModsDirty(w: World): void {
  w.rt.modsDirty = true;
}

/** Kingdom.hasFlag: a story flag or a completed tech's unlocks.flags. */
export function hasFlag(w: World, f: string): boolean {
  if (w.state.story.flags[f]) return true;
  for (const id of Object.keys(w.state.research.done)) {
    if (w.db.techs.get(id)?.unlocks.flags?.includes(f)) return true;
  }
  return false;
}

/** Factory.levelMult */
export function levelMult(b: BuildingState): number {
  return 1 + 0.25 * (b.lvl - 1);
}

/** Factory.workerBonus: villager 0.1; a character: its facility bonus (else 0.05) x (1 + 0.15 x (level - 1)). */
export function workerBonus(w: World, b: BuildingState): number {
  const who = b.worker;
  if (!who) return 0;
  if (who === 'villager') return 0.1;
  const c = w.db.characters.get(who);
  const st = w.state.chars[who];
  if (!c || !st) return 0;
  const facility = def(w, b).facility;
  const base = (facility !== undefined ? c.facilities[facility] : undefined) ?? 0.05;
  return base * (1 + 0.15 * (charLevel(w.db, st.xp) - 1));
}
