// The story (Services/Story, Defs/Story): tracks of chapters with objectives; the Dawnhold's arc follows the furthest
// chapter started, and TechLogic only reveals techs up to that arc. Observable objective kinds are tracked from the
// sim, and with survival and combat on (settings.combat) so are the home world's revive / wake / defeat objectives;
// the rest (reach a landmark, travel, space fights, ...) belong to later waves and are completed automatically when
// their chapter starts (settings.externalObjectives = "auto") or by completeObjective.
import type { Chapter, Objective } from '../data/types';
import { countBuilt } from './buildings';
import { onChapterBoss } from './combat';
import { defeatHere, worldOfRegion } from './creatures';
import { placeRestone } from './statues';
import { markModsDirty } from './mods';
import { recruit, releaseAway } from './people';
import type { Result } from './types';
import { def, emit, homeWorld, notify, type World } from './world';
import { DESIGNS } from './projects';
import { areaLandmarkIds } from './travel';
import { areaOfRegion } from './areas';
import { isPlanet } from './planets';

/** objective kinds whose value is read from the state (Story STATE_KINDS) */
const STATE_KINDS = new Set(['research', 'build', 'have', 'revive', 'experiment', 'discover', 'assign', 'route']);
/** objective kinds the wave-1 sim can observe */
export const OBSERVABLE_KINDS = new Set(['gather', 'craft', 'have', 'research', 'build', 'experiment', 'discover', 'assign']);
/** objective kinds survival and combat make observable on the home world (settings.combat) */
export const COMBAT_KINDS = new Set(['revive', 'wake', 'defeat']);

/** The world a chapter plays on (its region's world; planet tracks are their planet). */
export function chapterWorld(w: World, c: Chapter): string {
  return worldOfRegion(w, c.region ?? (c.track && c.track !== 'main' ? c.track : undefined));
}

/**
 * Does the sim track this objective (OBSERVABLE_KINDS, plus with combat on a statue to revive, villagers to wake or a
 * fight on the home world)? Anything else is external: completed at chapter start in "auto" mode.
 */
export function tracked(w: World, c: Chapter, o: Objective): boolean {
  if (OBSERVABLE_KINDS.has(o.kind)) return true;
  // sailing + space part 1 (areas.ts, sea.ts, voyage.ts, projects.ts): Earth regions, the Moon and its first chapters
  if (o.kind === 'travel') return o.id !== undefined;
  // space part 2: launches and landings on every world; reaching a landmark of an area map (travel.ts stepTravel)
  if (o.kind === 'launch' || o.kind === 'land') return o.id !== undefined && (o.id === 'moon' || isPlanet(o.id));
  if (o.kind === 'reach') return o.id !== undefined && areaLandmarkIds(w).has(o.id);
  if (o.kind === 'deliver') return o.to !== undefined && areaLandmarkIds(w).has(o.to);
  if (o.kind === 'botbuild') return true;
  // cargo routes into a world (spaceops.ts): a state kind, read in stateValue
  if (o.kind === 'route') return o.id !== undefined;
  if (o.kind === 'deconstruct') return o.id === 'relay_wreck';
  if (o.kind === 'project') return o.id !== undefined && DESIGNS.some((d) => d.id === o.id);
  if (w.state.settings.combat === false || !COMBAT_KINDS.has(o.kind)) return false;
  const world = chapterWorld(w, c);
  // space part 2: a defeat is fought on its chapter's world (creatures.ts defeatHere: bosses at their landmarks)
  if (o.kind === 'defeat') return defeatHere(w, world, o.id);
  if (world !== homeWorld(w)) return false;
  if (o.kind === 'revive') return o.id !== undefined && w.db.characters.has(o.id);
  if (o.kind === 'wake') return o.id === undefined || o.id === 'villager';
  return defeatHere(w, world, o.id);
}

const busy = new WeakMap<World, { running: boolean; again: boolean }>();

function haveCount(w: World, item: string): number {
  let n = 0;
  for (const s of Object.values(w.state.stores)) n += s[item] ?? 0;
  return n + (w.state.player.bag[item] ?? 0);
}

function stateValue(w: World, kind: string, id: string | undefined, at?: string): number {
  const S = w.state;
  if (kind === 'research') return id && S.research.done[id] ? 1 : 0;
  // build ... at = <region>: only that region's buildings count (9.1 the Rocket Assembly in Japan, 9.2 the Cinderkeep pad)
  if (kind === 'build') return id ? countBuilt(w, id, at ? areaOfRegion(w, at) : undefined) : 0;
  if (kind === 'have') return id ? haveCount(w, id) : 0;
  if (kind === 'revive') {
    if (!id || S.story.restone?.[id]) return 0; // turned back to stone: needs a fresh revival
    return S.story.revived[id] || S.chars[id]?.recruited ? 1 : 0;
  }
  if (kind === 'experiment' || kind === 'discover') return id && S.disc[id] ? 1 : 0;
  if (kind === 'assign') {
    for (const b of S.buildings) if (b.worker && (id === 'any' || def(w, b).facility === id)) return 1;
    return 0;
  }
  // route: active cargo routes delivering to world `id` (Story stateValue; spaceops.ts routes)
  if (kind === 'route') return id ? (S.space?.ops?.routes ?? []).filter((r) => r.to === id).length : 0;
  return 0;
}

/** Characters away in the story right now (the main track's current chapter). */
export function awayChars(w: World): Set<string> {
  const out = new Set<string>();
  const ch = w.state.story.tracks['main']?.ch;
  const c = ch ? w.db.chapters.get(ch) : undefined;
  for (const id of c?.away ?? []) out.add(id);
  for (const id of Object.keys(w.state.story.restone ?? {})) out.add(id); // petrified again (a statue near camp)
  return out;
}

export function activeChapters(w: World): { track: string; ch: Chapter }[] {
  const out: { track: string; ch: Chapter }[] = [];
  for (const track of Object.keys(w.state.story.tracks).sort()) {
    const tr = w.state.story.tracks[track]!;
    const c = tr.ch && !tr.done ? w.db.chapters.get(tr.ch) : undefined;
    if (c) out.push({ track, ch: c });
  }
  return out;
}

/** An objective the sim can't observe is satisfied (auto mode at chapter start, or completeObjective). */
function satisfyExternal(w: World, track: string, c: Chapter, i: number): void {
  const o = c.objectives[i];
  const tr = w.state.story.tracks[track];
  if (!o || !tr) return;
  const n = o.n ?? 1;
  if (o.kind === 'revive' && o.id) {
    w.state.story.revived[o.id] = true;
    if (w.state.story.restone) delete w.state.story.restone[o.id];
    recruit(w, o.id);
  }
  if (o.kind === 'wake') w.state.villagers += n;
  tr.prog[i] = n;
}

/** Story playCine: a cutscene plays for the player (the UI shows its dialogue); `seen` keeps a load from replaying it. */
export function playCine(w: World, id: string | undefined): void {
  if (!id) return;
  (w.state.story.seen ??= {})[id] = true;
  emit(w, { type: 'cine', id });
}

/** The cutscene a completed tech plays (Services/Story DISCOVERY_SHORT). */
export function discoveryShort(w: World, techId: string): void {
  playCine(w, w.db.data.cinematics.DISCOVERY_SHORT[techId]);
}

function startChapter(w: World, track: string, c: Chapter): void {
  const S = w.state;
  const tr = { ch: c.id, prog: c.objectives.map(() => 0), done: false };
  c.objectives.forEach((o, i) => {
    // "craft one X" is already satisfied when someone holds an X
    if (o.kind === 'craft' && (o.n ?? 1) === 1 && o.id && haveCount(w, o.id) >= 1) tr.prog[i] = 1;
  });
  S.story.tracks[track] = tr;
  for (const id of c.recruitStart ?? []) recruit(w, id);
  if (c.restone) {
    // Story restone: recruited characters turned back to stone (World.restone puts their statue near the camp)
    S.story.restone ??= {};
    for (const id of c.restone) {
      S.story.restone[id] = true;
      if (S.settings.combat !== false) placeRestone(w, id);
    }
  }
  const arc = Math.max(S.arc, c.arc);
  if (track === 'main' || arc !== S.arc) S.arc = arc;
  notify(w, `Chapter ${c.id}: ${c.title}`, 'quest');
  emit(w, { type: 'chapter', id: c.id, track, started: true });
  playCine(w, c.intro);
  if (S.settings.externalObjectives === 'auto') {
    c.objectives.forEach((o, i) => {
      if (!tracked(w, c, o)) satisfyExternal(w, track, c, i);
    });
  }
  // Survival.spawnBoss: the chapter's boss (the source waits for the intro cutscene; the game shows it first)
  if (c.boss && S.settings.combat !== false && defeatHere(w, chapterWorld(w, c), c.boss)) onChapterBoss(w, c.boss);
  releaseAway(w); // characters away in this chapter leave their buildings (People.refresh)
  markModsDirty(w); // who is away changed
}

function completeChapter(w: World, track: string, c: Chapter): void {
  const S = w.state;
  const tr = S.story.tracks[track];
  if (!tr || tr.ch !== c.id || S.story.done[c.id]) return;
  S.story.done[c.id] = true;
  for (const f of c.flags ?? []) S.story.flags[f] = true;
  if (c.rewards.sols) S.player.sols += c.rewards.sols;
  const home = homeWorld(w);
  for (const [item, n] of Object.entries(c.rewards.items ?? {})) {
    const s = (S.stores[home] ??= {});
    s[item] = (s[item] ?? 0) + n;
  }
  notify(w, `Chapter complete: ${c.title}${c.rewards.sols ? `  (+${c.rewards.sols} Sols)` : ''}`, 'quest');
  emit(w, { type: 'chapter', id: c.id, track, started: false });
  playCine(w, c.outro);
  for (const id of c.recruit ?? []) recruit(w, id);
  const nxt = w.db.data.story.nextOf[c.id];
  const nc = nxt ? w.db.chapters.get(nxt) : undefined;
  if (nc) {
    startChapter(w, track, nc);
  } else {
    tr.done = true;
    delete tr.ch;
  }
  markModsDirty(w);
  openTracks(w);
}

function requiresMet(w: World, c: Chapter): boolean {
  const r = c.requires;
  if (!r) return true;
  const S = w.state;
  return (r.techs ?? []).every((t) => S.research.done[t]) && (r.flags ?? []).every((f) => S.story.flags[f])
    && (r.chapters ?? []).every((ch) => S.story.done[ch]);
}

/** Start any other track whose first chapter's requirements are met (planet tracks: a later wave, but data-driven). */
function openTracks(w: World): void {
  for (const [name, first] of Object.entries(w.db.data.story.trackFirst).sort()) {
    if (name === 'main' || w.state.story.tracks[name]) continue;
    const c = w.db.chapters.get(first);
    if (c && requiresMet(w, c)) startChapter(w, name, c);
  }
}

/** Re-evaluates every active chapter; completes those whose objectives are all met (cascades). */
export function storyCheck(w: World): void {
  if (!w.state.settings.story) return;
  let g = busy.get(w);
  if (!g) {
    g = { running: false, again: false };
    busy.set(w, g);
  }
  if (g.running) {
    g.again = true;
    return;
  }
  g.running = true;
  try {
    for (let guard = 0; guard < 200; guard++) {
      g.again = false;
      for (const { track, ch } of activeChapters(w)) {
        const tr = w.state.story.tracks[track]!;
        let all = true;
        ch.objectives.forEach((o, i) => {
          if (STATE_KINDS.has(o.kind) && (OBSERVABLE_KINDS.has(o.kind) || o.kind === 'route')) {
            tr.prog[i] = Math.min(stateValue(w, o.kind, o.id, o.at), o.n ?? 1);
          } else if (o.kind === 'revive') {
            tr.prog[i] = Math.max(tr.prog[i] ?? 0, Math.min(stateValue(w, o.kind, o.id), o.n ?? 1));
          }
          if ((tr.prog[i] ?? 0) < (o.n ?? 1)) all = false;
        });
        if (all) {
          completeChapter(w, track, ch);
          g.again = true;
        }
      }
      if (!g.again) break;
    }
  } finally {
    g.running = false;
  }
}

/** Story onEvent: counted objective kinds (gather, craft, wake ...) add n; state kinds re-check. */
/**
 * Story.event: an objective of `kind` (and id) made progress. by: how a trip was made (travel objectives with by =
 * "sea" only count a sailed landfall); at: the Earth region a launch left from (launch objectives with `at`).
 */
export function storyEvent(w: World, kind: string, id: string | undefined, n: number, by?: string, at?: string): void {
  if (!w.state.settings.story) return;
  if (STATE_KINDS.has(kind) || kind === 'build') {
    storyCheck(w);
    return;
  }
  let changed = false;
  for (const { track, ch } of activeChapters(w)) {
    const tr = w.state.story.tracks[track]!;
    ch.objectives.forEach((o, i) => {
      if (o.kind === kind && (o.id === id || o.id === undefined) && (tr.prog[i] ?? 0) < (o.n ?? 1)
        && !(o.by === 'sea' && kind === 'travel' && by !== 'sea') && !(o.at && kind === 'launch' && at !== o.at)) {
        tr.prog[i] = Math.min((tr.prog[i] ?? 0) + n, o.n ?? 1);
        changed = true;
      }
    });
  }
  if (changed) storyCheck(w);
}

/** Debug (the source's Studio "chapter" jump): the chapter's track starts it now, as if the one before had just ended. */
export function jumpToChapter(w: World, id: string): Result<null> {
  const c = w.db.chapters.get(id);
  if (!c) return { ok: false, error: 'Unknown chapter' };
  startChapter(w, c.track ?? 'main', c);
  storyCheck(w);
  return { ok: true, value: null };
}

/** Starts the main track (a new world). */
export function startStory(w: World): void {
  if (!w.state.settings.story || w.state.story.tracks['main']) return;
  const c = w.db.chapters.get(w.db.data.story.FIRST);
  if (c) startChapter(w, 'main', c);
  storyCheck(w);
}

/** Extension point: complete an objective the sim cannot observe (externalObjectives = "manual"). */
export function completeObjective(w: World, chapterId: string, index: number): Result<null> {
  for (const { track, ch } of activeChapters(w)) {
    if (ch.id !== chapterId) continue;
    const o = ch.objectives[index];
    if (!o) return { ok: false, error: 'No such objective' };
    if (tracked(w, ch, o)) return { ok: false, error: 'That objective is tracked by the game' };
    satisfyExternal(w, track, ch, index);
    storyCheck(w);
    return { ok: true, value: null };
  }
  return { ok: false, error: 'That chapter is not active' };
}
