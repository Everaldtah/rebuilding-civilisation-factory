// A headless "new player" that does only what the Guide says: each turn it reads nextStep() and does its do-it
// action, or gathers what the step marks, or (for a step with neither) waits for the factory. It uses only the
// commands the UI offers for that step (craft, research, place where the ghost is green, the machine panel's recipe /
// Insert from bag / Take outputs, the bench's Combine, assign, deposit). Used by tests/guide.test.ts and by
// `npx tsx tests/guidebot.ts` style scripts to find where the Guide alone stops carrying a player.
import {
  apply, buildingCenter, findTarget, nextStep, previewPlace, step, type GuideStep, type World,
} from '../src/sim/index';

export interface BotResult {
  /** chapter reached (the main track's current chapter, or "done") */
  chapter: string;
  /** sim seconds played */
  seconds: number;
  log: string[];
  /** set when the same step made no progress for too long */
  stuck?: { chapter: string; title: string; how: string; why: string };
}

function key(s: GuideStep): string {
  return `${s.chapterId}#${s.index}|${s.title}|${s.act?.label ?? ''}|${s.how.slice(0, 80)}`;
}

/** A cell where the building's ghost is green: a spiral out from `from` (rotation 0 first, then the others). */
export function freeSpot(w: World, id: string, from: [number, number], avoid?: Set<number>): [number, number, number] | undefined {
  const [fx, fz] = [Math.floor(from[0]), Math.floor(from[1])];
  for (let r = 1; r < 40; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const cx = fx + dx;
        const cz = fz + dz;
        if (avoid?.has(cz * w.state.map.width + cx)) continue;
        for (const rot of [0, 1, 2, 3]) if (previewPlace(w, id, cx, cz, rot).ok) return [cx, cz, rot];
      }
    }
  }
  return undefined;
}

function storehouse(w: World): [number, number] {
  const b = w.state.buildings.find((x) => x.id === 'storehouse');
  return b ? (buildingCenter(w, b.uid) ?? [w.state.player.x, w.state.player.z]) : [w.state.player.x, w.state.player.z];
}

/** Runs the bot until the main track reaches `untilChapter` (or finishes), it gets stuck, or `maxSeconds` pass. */
export function runGuideBot(w: World, opts: { untilChapter: string; maxSeconds: number; stuckSeconds?: number }): BotResult {
  const log: string[] = [];
  const hz = w.db.hz;
  const stuckAfter = (opts.stuckSeconds ?? 900) * hz;
  let lastKey = '';
  let lastProgressTick = w.state.tick;
  let lastSig = '';
  const say = (s: string) => {
    if (log[log.length - 1] !== s) log.push(`[${Math.round(w.state.tick / hz)}s] ${s}`);
  };
  const chapterNow = () => w.state.story.tracks['main']?.ch ?? 'done';
  const reached = () => {
    const c = chapterNow();
    if (c === 'done') return true;
    return w.state.story.done[opts.untilChapter] === true || c === opts.untilChapter;
  };
  const wait = (sec: number) => step(w, Math.max(1, Math.round(sec * hz)));
  while (!reached() && w.state.tick < opts.maxSeconds * hz) {
    const s = nextStep(w);
    if (!s) {
      say('no open objective: waiting');
      wait(5);
      continue;
    }
    const k = key(s);
    // progress = anything the player can see change: objective progress, bag, store, buildings, research
    const sig = JSON.stringify([s.chapterId, s.index, s.title, Object.values(w.state.story.tracks).map((t) => t.prog),
      Object.keys(w.state.research.done).length, Math.floor(Object.values(w.state.research.progress).reduce((a, b) => a + b, 0)),
      w.state.buildings.length]);
    if (sig !== lastSig) {
      lastSig = sig;
      lastProgressTick = w.state.tick;
    }
    if (k !== lastKey) {
      say(`${s.chapterId} ${s.title}  >>  ${s.act ? `[${s.act.label}] ` : ''}${s.how}`);
      lastKey = k;
    }
    if (w.state.tick - lastProgressTick > stuckAfter) {
      return { chapter: chapterNow(), seconds: w.state.tick / hz, log,
        stuck: { chapter: s.chapter, title: s.title, how: s.how, why: `no progress for ${opts.stuckSeconds ?? 900} s` } };
    }
    const from: [number, number] = [w.state.player.x, w.state.player.z];
    const a = s.act;
    // follow the arrows: walk up to the building the step marks before using it
    const mark = findTarget(w, s.find, from);
    if (s.find && 'building' in s.find && mark) apply(w, { type: 'movePlayer', x: mark.x + mark.w / 2, z: mark.z + mark.d + 0.6 });
    if (a) {
      if (a.kind === 'craft') {
        const r = apply(w, { type: 'craft', recipe: a.recipe, n: a.n });
        if (!r.ok) say(`  craft failed: ${r.error}`);
        // the queue runs by itself
        let guard = 0;
        while (w.state.player.craft.length > 0 && guard++ < 2000) step(w);
        continue;
      }
      if (a.kind === 'research') {
        const r = apply(w, { type: 'startResearch', tech: a.tech });
        if (!r.ok) {
          say(`  research failed: ${r.error}`);
          wait(5);
        }
        continue;
      }
      if (a.kind === 'place') {
        // "click the ground" / "beside 3 or more trees" ...: where the ghost turns green, near the storehouse
        const spot = freeSpot(w, a.building, storehouse(w));
        if (!spot) {
          say(`  no green spot for ${a.building}`);
          wait(10);
          continue;
        }
        const r = apply(w, { type: 'place', id: a.building, cx: spot[0], cz: spot[1], rot: spot[2] });
        if (!r.ok) {
          say(`  place failed: ${r.error}`);
          wait(5);
        }
        continue;
      }
      if (a.kind === 'experiment') {
        const r = apply(w, { type: 'experiment', a: a.a, b: a.b });
        if (!r.ok) {
          say(`  experiment failed: ${r.error}`);
          wait(5);
        }
        continue;
      }
      if (a.kind === 'assign') {
        const r = apply(w, { type: 'assign', who: a.who, uid: a.uid });
        if (!r.ok) {
          say(`  assign failed: ${r.error}`);
          wait(5);
        }
        continue;
      }
      if (a.kind === 'storeTake') {
        const r = apply(w, { type: 'storeTake', item: a.item, n: a.n });
        if (!r.ok) {
          say(`  take failed: ${r.error}`);
          wait(5);
        }
        continue;
      }
      if (a.kind === 'take') {
        apply(w, { type: 'take', uid: a.uid });
        continue;
      }
      if (a.kind === 'machine') {
        // the do-it: set the recipe, Insert from the backpack; then the player waits and takes
        const b = w.state.buildings.find((x) => x.uid === a.uid);
        if (b && b.recipe !== a.recipe) apply(w, { type: 'setRecipe', uid: a.uid, recipe: a.recipe });
        apply(w, { type: 'insert', uid: a.uid });
        wait(5);
        apply(w, { type: 'take', uid: a.uid });
        continue;
      }
      if (a.kind === 'open') {
        // "It has the ingredients: wait, then click it and press Take all"
        wait(5);
        apply(w, { type: 'take', uid: a.uid });
        continue;
      }
    }
    const t = findTarget(w, s.find, [w.state.player.x, w.state.player.z]);
    if (s.find && 'node' in s.find && t) {
      apply(w, { type: 'movePlayer', x: t.x + 0.5, z: t.z + 0.5 });
      if (s.find.node === 'water') {
        const r = apply(w, { type: 'fillWater', cx: t.x, cz: t.z });
        if (!r.ok) say(`  fill failed: ${r.error}`);
      } else if (t.node !== undefined) {
        const r = apply(w, { type: 'gather', node: t.node });
        if (!r.ok) {
          say(`  gather failed: ${r.error}`);
          wait(5);
        }
      }
      step(w, 2); // one gather per prompt hold
      continue;
    }
    const cur = s.plan?.find((p) => !p.done);
    if (s.find && 'building' in s.find && s.find.building === 'storehouse' && t?.uid && cur?.text.startsWith('Put ')) {
      // "click the Storehouse and press Store all"
      const r = apply(w, { type: 'insert', uid: t.uid });
      if (!r.ok) say(`  deposit failed: ${r.error}`);
      continue;
    }
    if (s.find && 'node' in s.find && !t) say(`  nothing marked: no ${s.find.node} on the map`);
    wait(5);
  }
  return { chapter: chapterNow(), seconds: w.state.tick / hz, log };
}
