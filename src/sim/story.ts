// The story (Services/Story, Defs/Story): tracks of chapters with objectives; the Dawnhold's arc follows the furthest
// chapter started, and TechLogic only reveals techs up to that arc. Observable objective kinds are tracked from the
// sim; the rest (reach a landmark, revive a statue, defeat a boss, travel, ...) belong to later waves and are
// completed automatically when their chapter starts (settings.externalObjectives = "auto") or by completeObjective.
import type { Chapter } from '../data/types';
import { countBuilt } from './buildings';
import { markModsDirty } from './mods';
import { recruit, releaseAway } from './people';
import type { Result } from './types';
import { def, emit, homeWorld, notify, type World } from './world';

/** objective kinds whose value is read from the state (Story STATE_KINDS) */
const STATE_KINDS = new Set(['research', 'build', 'have', 'revive', 'experiment', 'discover', 'assign', 'route']);
/** objective kinds the wave-1 sim can observe */
export const OBSERVABLE_KINDS = new Set(['gather', 'craft', 'have', 'research', 'build', 'experiment', 'discover', 'assign']);

const busy = new WeakMap<World, { running: boolean; again: boolean }>();

function haveCount(w: World, item: string): number {
  let n = 0;
  for (const s of Object.values(w.state.stores)) n += s[item] ?? 0;
  return n + (w.state.player.bag[item] ?? 0);
}

function stateValue(w: World, kind: string, id: string | undefined): number {
  const S = w.state;
  if (kind === 'research') return id && S.research.done[id] ? 1 : 0;
  if (kind === 'build') return id ? countBuilt(w, id) : 0;
  if (kind === 'have') return id ? haveCount(w, id) : 0;
  if (kind === 'revive') return id && (S.story.revived[id] || S.chars[id]?.recruited) ? 1 : 0;
  if (kind === 'experiment' || kind === 'discover') return id && S.disc[id] ? 1 : 0;
  if (kind === 'assign') {
    for (const b of S.buildings) if (b.worker && (id === 'any' || def(w, b).facility === id)) return 1;
    return 0;
  }
  return 0; // route: cargo routes are a later wave
}

/** Characters away in the story right now (the main track's current chapter). */
export function awayChars(w: World): Set<string> {
  const out = new Set<string>();
  const ch = w.state.story.tracks['main']?.ch;
  const c = ch ? w.db.chapters.get(ch) : undefined;
  for (const id of c?.away ?? []) out.add(id);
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
  const arc = Math.max(S.arc, c.arc);
  if (track === 'main' || arc !== S.arc) S.arc = arc;
  notify(w, `Chapter ${c.id}: ${c.title}`, 'quest');
  emit(w, { type: 'chapter', id: c.id, track, started: true });
  playCine(w, c.intro);
  if (S.settings.externalObjectives === 'auto') {
    c.objectives.forEach((o, i) => {
      if (!OBSERVABLE_KINDS.has(o.kind)) satisfyExternal(w, track, c, i);
    });
  }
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
          if (STATE_KINDS.has(o.kind) && OBSERVABLE_KINDS.has(o.kind)) {
            tr.prog[i] = Math.min(stateValue(w, o.kind, o.id), o.n ?? 1);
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
export function storyEvent(w: World, kind: string, id: string | undefined, n: number): void {
  if (!w.state.settings.story) return;
  if (STATE_KINDS.has(kind) || kind === 'build') {
    storyCheck(w);
    return;
  }
  let changed = false;
  for (const { track, ch } of activeChapters(w)) {
    const tr = w.state.story.tracks[track]!;
    ch.objectives.forEach((o, i) => {
      if (o.kind === kind && (o.id === id || o.id === undefined) && (tr.prog[i] ?? 0) < (o.n ?? 1)) {
        tr.prog[i] = Math.min((tr.prog[i] ?? 0) + n, o.n ?? 1);
        changed = true;
      }
    });
  }
  if (changed) storyCheck(w);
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
    if (OBSERVABLE_KINDS.has(o.kind)) return { ok: false, error: 'That objective is tracked by the game' };
    satisfyExternal(w, track, ch, index);
    storyCheck(w);
    return { ok: true, value: null };
  }
  return { ok: false, error: 'That chapter is not active' };
}
