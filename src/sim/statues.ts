// Statues and revival (the Roblox edition's WorldGen statues, World onRevive / restone, Story statueOpen /
// wakeStatues): people stilled by the Grey Morning stand round the camp; Dawnwater (after the Dawnwater Formula) wakes
// them. A story character's statue opens with its chapter and recruits them; an anonymous one gives a villager and
// 25 Sols. Also the places this edition's map gives the source's landmarks (boss arenas, the village).
//
// Everything here is placed deterministically from the map when the combat state is made (combat.ts cs()).
import { CURE_REACH, STATUE_FIELD, VILLAGER_SOLS } from './combatdefs';
import { camp, combatOn, cs, playerStuds } from './combat';
import { landRegion } from './guide';
import { takeSet } from './inventory';
import { hasFlag, markModsDirty } from './mods';
import { recruit } from './people';
import { activeChapters, storyCheck, storyEvent } from './story';
import type { Result, StatueState } from './types';
import { emit, homeWorld, inBounds, isWater, notify, type World } from './world';

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = (error: string): Result<never> => ({ ok: false, error });

/** Landmarks the home-world fights and statues use, as (angle, cells from the camp). */
export const SITES: Record<string, [number, number]> = {
  arena: [0.6, 20], // Orrin's trial ground in the village square (past a boss's waking distance from the camp)
  halcyon_village: [2.4, 26], // Søren; the 8.3 wake statues
  island_palace: [4.2, 32], // Speaker Corve
  seedvault: [5.4, 36], // Halden Cross
};

function cellFree(w: World, cx: number, cz: number, region: number, taken: Set<number>): boolean {
  if (!inBounds(w, cx, cz) || isWater(w, cx, cz)) return false;
  if (region >= 0 && landRegion(w, cx, cz) !== region) return false;
  const W = w.state.map.width;
  if (taken.has(cz * W + cx)) return false;
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (!inBounds(w, cx + dx, cz + dz)) continue;
      const i = (cz + dz) * W + cx + dx;
      if (w.rt.grid.has(i)) return false;
    }
  }
  return !w.rt.nodeAt.has(cz * W + cx);
}

/** The first free land cell near (angle, r) from the camp, coming inwards; the camp itself when none. */
function siteAt(w: World, ang: number, r: number, taken: Set<number>): [number, number] {
  const [hx, hz] = camp(w);
  const region = landRegion(w, Math.floor(hx), Math.floor(hz + 3));
  for (let k = 0; k < 60; k++) {
    const rr = r * (1 - k / 60);
    for (const da of [0, 0.15, -0.15, 0.3, -0.3]) {
      const cx = Math.floor(hx + Math.cos(ang + da) * rr);
      const cz = Math.floor(hz + Math.sin(ang + da) * rr);
      if (!cellFree(w, cx, cz, region, taken)) continue;
      const W = w.state.map.width;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) taken.add((cz + dz) * W + cx + dx);
      return [cx + 0.5, cz + 0.5];
    }
  }
  return [hx, hz + 3];
}

/** The landmarks' places on this map (cells): the camp and the boss arenas. */
export function computeSites(w: World): Record<string, [number, number]> {
  const taken = new Set<number>();
  const out: Record<string, [number, number]> = { camp: camp(w) };
  for (const [id, [a, r]] of Object.entries(SITES)) out[id] = siteAt(w, a, r, taken);
  return out;
}

/** Characters with a statue in the story (Defs/Story chapter `statues`), in chapter order. */
function storyStatueChars(w: World): string[] {
  const out: string[] = [];
  for (const c of w.db.data.story.chapters) for (const id of c.statues ?? []) if (!out.includes(id)) out.push(id);
  return out;
}

/** WorldGen: the story statues and STATUE_FIELD anonymous ones round the camp (golden-angle spirals). */
export function placeStatues(w: World): void {
  const c = cs(w);
  const taken = new Set<number>();
  // keep the landmark sites clear
  const W = w.state.map.width;
  for (const [x, z] of Object.values(c.sites)) {
    for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) taken.add((Math.floor(z) + dz) * W + Math.floor(x) + dx);
  }
  storyStatueChars(w).forEach((id, i) => {
    if (w.state.chars[id]?.recruited) return; // already woken
    const [x, z] = siteAt(w, 0.9 + i * 2.399, 6 + i * 2.5, taken);
    c.statues.push({ id, char: id, x, z, facing: (i * 1.3) % (Math.PI * 2) });
  });
  for (let i = 1; i <= STATUE_FIELD; i++) {
    const [x, z] = siteAt(w, i * 2.399, 10 + (i % 7) * 3, taken);
    c.statues.push({ id: `s${c.nextStatue++}`, x, z, facing: (i * 1.7) % (Math.PI * 2) });
  }
}

/**
 * World.restone: a recruited character turned back to stone by the story stands near the camp. The camp's map is the
 * player's only on the home area: away, the statue goes up when they are back (combat.ts stepCombat).
 */
export function placeRestone(w: World, id: string): void {
  const c = cs(w);
  if (w.state.player.world !== homeWorld(w)) {
    const later = (c.restoneLater ??= []);
    if (!later.includes(id)) later.push(id);
    const old = c.statues.find((s) => s.char === id);
    if (old) old.revived = false;
    return;
  }
  const [hx, hz] = camp(w);
  const old = c.statues.find((s) => s.char === id);
  const taken = new Set<number>();
  const [x, z] = siteAt(w, Math.atan2(2.5, 3.5), Math.hypot(3.5, 2.5) + 1, taken);
  if (old) {
    old.revived = false;
    old.x = x;
    old.z = z;
  } else {
    c.statues.push({ id, char: id, x, z, facing: Math.PI });
  }
  void hx;
  void hz;
}

/** Story wakeStatues: while the chapter is current or done, its anonymous statues stand round its landmark. */
export function stepStatues(w: World): void {
  if (!w.state.settings.story) return;
  const c = cs(w);
  for (const ch of w.db.data.story.chapters) {
    const ws = ch.wakeStatues;
    if (!ws || c.woke?.[ch.id]) continue;
    const tr = w.state.story.tracks[ch.track ?? 'main'];
    if (!(w.state.story.done[ch.id] || tr?.ch === ch.id)) continue;
    (c.woke ??= {})[ch.id] = true;
    const site = c.sites[ws.landmark] ?? camp(w);
    const taken = new Set<number>();
    let made = 0;
    for (let tries = 1; made < ws.n && tries <= ws.n * 12; tries++) {
      const a = tries * 2.399;
      const r = 4 + (tries % 4) * 2.5;
      const cx = Math.floor(site[0] + Math.cos(a) * r);
      const cz = Math.floor(site[1] + Math.sin(a) * r);
      if (!cellFree(w, cx, cz, -1, taken)) continue;
      taken.add(cz * w.state.map.width + cx);
      made++;
      c.statues.push({ id: `w${ch.id.replace('.', '_')}_${made}`, x: cx + 0.5, z: cz + 0.5, facing: (made * 1.7) % (Math.PI * 2) });
    }
  }
}

/** Story.statueOpen: a story statue opens with its chapter (current or done), or when the story re-stoned them. */
export function statueOpen(w: World, id: string): boolean {
  if (w.state.story.restone?.[id]) return true;
  for (const c of w.db.data.story.chapters) {
    if (!c.statues?.includes(id)) continue;
    if (w.state.story.done[c.id]) return true;
    const tr = w.state.story.tracks[c.track ?? 'main'];
    if (tr?.ch === c.id) return true;
  }
  return false;
}

/** Why a statue can't be revived right now (World statueRevivable), or undefined. */
export function reviveBlock(w: World, s: StatueState): string | undefined {
  if (s.revived) return 'Already revived';
  if (s.char && !statueOpen(w, s.char)) return 'Not yet... (the story will tell you when)';
  if (!hasFlag(w, 'revive')) return 'You need the Dawnwater Formula first';
  return undefined;
}

/** World onRevive: pour Dawnwater on a statue within reach. A character joins; an anonymous person becomes a villager. */
export function revive(w: World, statueId: string): Result<string> {
  if (!combatOn(w)) return fail('Statues are off in this world');
  const c = cs(w);
  const s = c.statues.find((x) => x.id === statueId);
  if (!s || w.state.player.world !== homeWorld(w)) return fail('No statue there');
  if (c.deadUntil !== undefined || (c.stoneUntil ?? 0) > w.state.tick) return fail('You can’t right now');
  if (playerStuds(w, s.x, s.z) > CURE_REACH) return fail('Get closer');
  const why = reviveBlock(w, s);
  if (why) return fail(why);
  if (!takeSet(w, { dawnwater: 1 }).ok) return fail('You need Dawnwater');
  s.revived = true;
  emit(w, { type: 'blast', x: s.x, z: s.z, r: 1.4, style: 'revive' });
  emit(w, { type: 'revive', who: s.char ?? 'villager', x: s.x, z: s.z });
  if (s.char) {
    const id = s.char;
    w.state.story.revived[id] = true;
    if (w.state.story.restone?.[id]) {
      delete w.state.story.restone[id];
      notify(w, `${w.db.characters.get(id)?.name ?? id} breaks free of the stone again!`, 'recruit');
      markModsDirty(w);
    }
    recruit(w, id);
    storyEvent(w, 'revive', id, 1);
    storyCheck(w);
    return ok(id);
  }
  w.state.villagers += 1;
  w.state.player.sols += VILLAGER_SOLS;
  notify(w, 'A villager wakes up and joins the Dawnhold (+1 worker)', 'recruit');
  // Story onEvent: an anonymous statue woken counts for "wake villager n"
  storyEvent(w, 'wake', 'villager', 1);
  return ok('villager');
}

/** The statues still standing (the renderer and the Guide). */
export function standingStatues(w: World): StatueState[] {
  return (w.state.combat?.statues ?? []).filter((s) => !s.revived);
}

/** The statue the Guide marks for "revive <char>" / any anonymous one for "wake". */
export function statueFor(w: World, char: string | undefined): StatueState | undefined {
  return standingStatues(w).find((s) => (char ? s.char === char : s.char === undefined));
}

export { activeChapters };
