// Characters and villagers as workers (Services/People + Requests.buy_char): recruiting (story and the Sols shop),
// assignment to buildings, XP and levels from assigned work, characters away in the story, active abilities.
// Bodies walking the map are not sim state: src/game/crowd.ts places them (a deterministic presentation layer; the
// source's NPC walking is cosmetic too: the bonus applies the moment someone is assigned).
import { areaDamage, combatOn, cs, cureNear, healNear, healPlayer, stunNear } from './combat';
import { charLevel } from './db';
import { markModsDirty, mod } from './mods';
import { addUnits, techUnits } from './research';
import { awayChars, storyEvent } from './story';
import type { Result } from './types';
import { def, emit, notify, type World } from './world';

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = (error: string): Result<never> => ({ ok: false, error });

export function recruit(w: World, id: string, how: 'story' | 'shop' = 'story'): Result<null> {
  const c = w.db.characters.get(id);
  if (!c) return fail('Unknown character');
  const st = w.state.chars[id];
  if (st?.recruited) return ok(null);
  w.state.chars[id] = { ...(st ?? {}), xp: st?.xp ?? 0, recruited: true };
  markModsDirty(w);
  w.rt.powerDirty = true;
  notify(w, how === 'shop' ? `You brought ${c.name} to the Dawnhold!` : `${c.name} joined the Dawnhold`, 'recruit');
  emit(w, { type: 'recruit', id, how });
  return ok(null);
}

/** Shop price in Sols: the rarity's price less the shop modifier (Requests.buy_char). */
export function charPrice(w: World, id: string): number {
  const c = w.db.characters.get(id);
  if (!c) return 0;
  const base = w.db.data.characters.RARITY[c.rarity]?.sols ?? 0;
  return Math.floor(base * (1 - mod(w, 'shop')));
}

/**
 * Why a character can't be bought right now (undefined = they can). Characters with `shop = false` only join through
 * the story; `shop.after` is a chapter that must be complete first.
 */
export function buyBlock(w: World, id: string): string | undefined {
  const c = w.db.characters.get(id);
  if (!c) return 'Unknown character';
  if (!c.shop || typeof c.shop !== 'object') return 'Not for sale';
  const after = (c.shop as { after?: string }).after;
  if (after && !w.state.story.done[after]) {
    const ch = w.db.chapters.get(after);
    return `Available after chapter ${ch ? `${ch.id} ${ch.title}` : after}`;
  }
  if (w.state.chars[id]?.recruited) return 'Already in your Dawnhold';
  const price = charPrice(w, id);
  if (w.state.player.sols < price) return `Needs ${price} Sols`;
  return undefined;
}

/** Requests.buy_char: brings a shop character to the Dawnhold for Sols (in-game currency; no real money here). */
export function buyChar(w: World, id: string): Result<number> {
  const why = buyBlock(w, id);
  if (why) return fail(why);
  const price = charPrice(w, id);
  w.state.player.sols -= price;
  recruit(w, id, 'shop');
  w.state.chars[id]!.bought = true;
  return ok(price);
}

function villagersAssigned(w: World): number {
  let n = 0;
  for (const b of w.state.buildings) if (b.worker === 'villager') n++;
  return n;
}

export function unassignAt(w: World, uid: string): void {
  const b = w.rt.byUid.get(uid);
  const who = b?.worker;
  if (!b || !who) return;
  delete b.worker;
  if (who !== 'villager') {
    const st = w.state.chars[who];
    if (st) delete st.at;
  }
  markModsDirty(w);
  w.rt.powerDirty = true;
}

/** People.assign: a character or "villager" to a building with a worker slot; uid = null unassigns the character. */
export function assign(w: World, who: string, uid: string | null | undefined): Result<null> {
  if (uid == null) {
    if (who === 'villager') return fail('Pick the building to free instead');
    const at = w.state.chars[who]?.at;
    if (at) unassignAt(w, at);
    return ok(null);
  }
  const b = w.rt.byUid.get(uid);
  if (!b) return fail('Building not found');
  if (!def(w, b).worker) return fail('Nobody can work there');
  if (who === 'villager') {
    if (villagersAssigned(w) >= w.state.villagers) return fail('No free villagers. Revive more statues!');
    unassignAt(w, uid);
    b.worker = 'villager';
    w.rt.powerDirty = true;
    return ok(null);
  }
  const c = w.db.characters.get(who);
  if (!c || !w.state.chars[who]?.recruited) return fail("You don't have that character");
  if (awayChars(w).has(who)) return fail(`${c.name} is away in the story right now`);
  const prev = w.state.chars[who]!.at;
  if (prev) unassignAt(w, prev);
  unassignAt(w, uid);
  w.state.chars[who]!.at = uid;
  b.worker = who;
  markModsDirty(w);
  w.rt.powerDirty = true;
  storyEvent(w, 'assign', def(w, b).facility ?? 'any', 1);
  return ok(null);
}

/** People.refresh: characters away in the story leave their buildings. */
export function releaseAway(w: World): void {
  for (const id of [...awayChars(w)].sort()) {
    const at = w.state.chars[id]?.at;
    if (at) unassignAt(w, at);
  }
}

export function addXp(w: World, id: string, n: number): void {
  const st = w.state.chars[id];
  if (!st) return;
  const before = charLevel(w.db, st.xp);
  st.xp += n;
  const after = charLevel(w.db, st.xp);
  if (after > before) {
    const c = w.db.characters.get(id);
    notify(w, `${c?.name ?? id} reached level ${after}!`, 'good');
    emit(w, { type: 'level', id, lvl: after });
    markModsDirty(w); // level perks
  }
}

/** The worker bonus a character would give at a building (Factory.workerBonus, for the assignment picker). */
export function bonusAt(w: World, who: string, buildingId: string): number {
  const d = w.db.buildings.get(buildingId);
  if (!d?.worker) return 0;
  if (who === 'villager') return 0.1;
  const c = w.db.characters.get(who);
  const st = w.state.chars[who];
  if (!c) return 0;
  const base = (d.facility !== undefined ? c.facilities[d.facility] : undefined) ?? 0.05;
  return base * (1 + 0.15 * (charLevel(w.db, st?.xp ?? 0) - 1));
}

// ------------------------------------------------------------------------------------------------ abilities
/** People actives that need survival and combat (combat.ts): calm, guard, heals, the feast and every damage active. */
const COMBAT_ACTIVES = new Set(['feast', 'silver_tongue', 'infiltrate', 'spear_wall', 'hope', 'triage']);

/**
 * People.ability for the abilities this edition can simulate: timed boosts of research / machine / extract / gather
 * (discipline-scoped research too), Perfect Stitch (instant hand crafts), field notes and debug (research units), and
 * with survival on (settings.combat) the fighting and healing ones. Scouting, shop and travel abilities belong to
 * later waves.
 */
export function abilityBlock(w: World, id: string): string | undefined {
  const c = w.db.characters.get(id);
  if (!c || !w.state.chars[id]?.recruited) return "You don't have that character";
  if (awayChars(w).has(id)) return `${c.name} is away right now`;
  const ready = w.state.chars[id]!.ready ?? 0;
  if (ready > w.state.tick) return `Ready in ${Math.ceil((ready - w.state.tick) / w.db.hz)}s`;
  const a = c.active as Record<string, unknown> & { id: string };
  const boosts = a['research'] !== undefined || a['machine'] !== undefined || a['extract'] !== undefined || (a['gather'] !== undefined && a.id !== 'feast');
  if (boosts || a.id === 'stitch') return undefined;
  if (a.id === 'field_notes' || a.id === 'debug') return w.state.research.current ? undefined : 'Pick a research first';
  if (combatOn(w) && (COMBAT_ACTIVES.has(a.id) || typeof a['damage'] === 'number')) {
    if (w.state.combat?.deadUntil !== undefined) return 'You blacked out';
    return undefined;
  }
  return 'Not available in this version yet';
}

export function useAbility(w: World, id: string): Result<string> {
  const why = abilityBlock(w, id);
  if (why) return fail(why);
  const c = w.db.characters.get(id)!;
  const a = c.active as Record<string, unknown> & { id: string; name: string; cd: number; dur?: number };
  const num = (k: string): number | undefined => (typeof a[k] === 'number' ? (a[k] as number) : undefined);
  const p = w.state.player;
  const boosts = a['research'] !== undefined || a['machine'] !== undefined || a['extract'] !== undefined || (a['gather'] !== undefined && a.id !== 'feast');
  if (!boosts && combatOn(w) && (COMBAT_ACTIVES.has(a.id) || num('damage') !== undefined)) {
    // the source's survival actives (People.ability)
    const c = cs(w);
    const tick = w.state.tick;
    const dur = Math.round((a.dur ?? 20) * w.db.hz);
    if (a.id === 'feast') {
      c.hunger = 100;
      (w.state.boosts ??= []).push({ char: id, name: a.name, until: tick + Math.round((a.dur ?? 60) * w.db.hz), mods: { gather: num('gather') ?? 0.2 } });
      markModsDirty(w);
    } else if (a.id === 'silver_tongue' || a.id === 'infiltrate') {
      c.calmUntil = tick + dur;
    } else if (a.id === 'spear_wall') {
      c.guardUntil = tick + dur;
    } else if (a.id === 'hope' || a.id === 'triage') {
      healPlayer(w, a.id === 'triage' ? 1e6 : (num('heal') ?? 50));
    } else {
      const hits = areaDamage(w, p.x, p.z, num('radius') ?? num('range') ?? 20, num('damage')! * (1 + mod(w, 'combat')), 'kinetic', 'ally');
      if (hits === 0 && a.id !== 'snipe') notify(w, 'No enemies in range', 'info');
    }
    if (num('heal') !== undefined && a.id !== 'hope' && a.id !== 'triage') healNear(w, p.x, p.z, num('radius') ?? 30, num('heal')!);
    if (num('cure') !== undefined) cureNear(w, p.x, p.z, num('radius') ?? 30);
    if (num('stun') !== undefined) stunNear(w, p.x, p.z, num('radius') ?? 30, num('stun')!);
  } else if (a.id === 'stitch') {
    w.state.instantCrafts = (w.state.instantCrafts ?? 0) + (num('crafts') ?? 10);
  } else if (a.id === 'field_notes') {
    addUnits(w, w.state.research.current!, num('units') ?? 10);
  } else if (a.id === 'debug') {
    const cur = w.state.research.current!;
    const discs = a['discs'] as string[] | undefined;
    const t = w.db.techs.get(cur);
    if (discs && t && !discs.includes(t.disc)) return fail('Only works on Computing or Aerospace research');
    addUnits(w, cur, Math.ceil(techUnits(w, cur) * (num('fraction') ?? 0.25)));
  } else {
    const mods: Record<string, number> = {};
    const research = num('research');
    if (research !== undefined) {
      const discs = a['discs'] as string[] | undefined;
      if (discs) for (const d of discs) mods[`research_${d}`] = research;
      else mods['research'] = research;
    }
    for (const k of ['machine', 'extract', 'gather']) {
      const v = num(k);
      if (v !== undefined) mods[k] = v;
    }
    (w.state.boosts ??= []).push({ char: id, name: a.name, until: w.state.tick + Math.round((a.dur ?? 30) * w.db.hz), mods });
    markModsDirty(w);
    w.rt.powerDirty = true;
  }
  w.state.chars[id]!.ready = w.state.tick + Math.round(a.cd * w.db.hz);
  notify(w, `${c.name}: ${a.name}!`, 'good');
  emit(w, { type: 'ability', id, name: a.name });
  return ok(a.name);
}

/** Every 10 s, each character assigned to a working building gains 10 XP (People.start); boosts run out. */
export function stepPeople(w: World): void {
  const B = w.state.boosts;
  if (B && B.length > 0 && B.some((b) => b.until <= w.state.tick)) {
    w.state.boosts = B.filter((b) => b.until > w.state.tick);
    markModsDirty(w);
    w.rt.powerDirty = true;
  }
  if (w.state.tick % (10 * w.db.hz) !== 0) return;
  for (const id of Object.keys(w.state.chars).sort()) {
    const st = w.state.chars[id]!;
    if (!st.at) continue;
    const b = w.rt.byUid.get(st.at);
    if (b && b.status === 'working') addXp(w, id, 10);
  }
}
