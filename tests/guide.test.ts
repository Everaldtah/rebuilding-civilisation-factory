// The Guide (src/sim/guide.ts): a step for every arc-1/2 story objective, plans, targets, the science lines, on/off
// by difficulty, and a play-through that follows only the Guide from a new game to the end of arc 1.
import { describe, expect, it } from 'vitest';
import {
  apply, createWorld, debug, findTarget, firstOpenObjective, guideOn, hiddenByTree, landRegion, lineState, makeRecipe, nextStep, OBSERVABLE_KINDS,
  step, type World,
} from '../src/sim/index';
import { runGuideBot } from './guidebot';

/** Puts the main track on a chapter's objective `index` (the earlier ones done). */
function forceObjective(w: World, chapter: string, index: number): void {
  const ch = w.db.chapters.get(chapter)!;
  w.state.story.tracks['main'] = { ch: chapter, prog: ch.objectives.map((o, i) => (i < index ? (o.n ?? 1) : 0)), done: false };
  if (ch.arc > w.state.arc) w.state.arc = ch.arc;
}

const mainArc12 = (w: World) => w.db.data.story.chapters.filter((c) => c.track === 'main' && c.arc <= 2);

describe('guide steps', () => {
  it('starts on 1.1 Gather 8 Wood, marking the nearest tree', () => {
    const w = createWorld({ seed: 41, settings: { storms: false } });
    const s = nextStep(w)!;
    expect(s.chapterId).toBe('1.1');
    expect(s.title).toBe('Gather 8 Wood  (0/8)');
    expect(s.find).toEqual({ node: 'wood' });
    expect(s.how).toContain('Click trees to gather.'); // the source's "Hold the prompt on trees." in this edition
    const t = findTarget(w, s.find, [w.state.player.x, w.state.player.z])!;
    expect(t.kind).toBe('node');
    expect(w.state.nodes.find((n) => n.id === t.node)!.item).toBe('wood');
  });

  it('resolves a working step for every arc 1 and 2 objective', () => {
    const w0 = createWorld({ seed: 41, settings: { storms: false } });
    let checked = 0;
    for (const ch of mainArc12(w0)) {
      ch.objectives.forEach((o, i) => {
        const w = createWorld({ seed: 41, settings: { storms: false } });
        forceObjective(w, ch.id, i);
        const open = firstOpenObjective(w)!;
        expect([open.ch.id, open.index]).toEqual([ch.id, i]);
        const s = nextStep(w)!;
        const where = `${ch.id}#${i} ${o.kind} ${o.id}`;
        expect(s.chapterId, where).toBe(ch.id);
        expect(s.index, where).toBe(i);
        expect(s.how.length, where).toBeGreaterThan(10);
        expect(s.how, where).not.toMatch(/Hold the prompt|press E\b|hold E/);
        // something to do: a do-it, a marked place, a panel, or a plan with an open step
        const actionable = s.act !== undefined || s.find !== undefined || s.panel !== undefined || (s.plan?.some((p) => !p.done) ?? false);
        // (reach / revive / deliver / defeat have no world to happen in yet: the story completes them by itself)
        if (OBSERVABLE_KINDS.has(o.kind)) expect(actionable, where).toBe(true);
        // item objectives get a step-by-step plan
        if ((o.kind === 'craft' || o.kind === 'have') && o.id && w.db.items.has(o.id)) expect(s.plan?.length, where).toBeGreaterThan(0);
        if (o.kind === 'gather' && o.id) expect(s.find, where).toEqual({ node: o.id });
        checked++;
      });
    }
    expect(checked).toBeGreaterThan(70);
  });

  it('a craft plan goes deepest first and counts what the backpack holds once', () => {
    const w = createWorld({ seed: 41, settings: { storms: false } });
    forceObjective(w, '1.2', 0); // Craft a Research Bench: 10 Wood, 10 Stone, 2 Rope (Rope = Plant Fiber)
    debug.give(w, 'wood', 4);
    const s = nextStep(w)!;
    const texts = s.plan!.map((p) => p.text);
    expect(texts[texts.length - 1]).toBe('Craft 1 Research Bench');
    expect(texts).toContain('4 Wood'); // what the backpack holds, done
    expect(texts.some((t) => t.startsWith('Gather 6 Wood'))).toBe(true);
    expect(texts.findIndex((t) => t.startsWith('Craft') && t.includes('Rope'))).toBeLessThan(texts.length - 1);
    // the first open step is what to do now, and the card shows it
    const first = s.plan!.find((p) => !p.done)!;
    expect(s.how).toBe(first.how);
  });

  it('a craft already in the queue is waited for, not re-gathered', () => {
    const w = createWorld({ seed: 41, settings: { storms: false } });
    forceObjective(w, '1.2', 0);
    debug.give(w, 'wood', 10);
    debug.give(w, 'stone', 10);
    debug.give(w, 'rope', 2);
    expect(apply(w, { type: 'craft', recipe: makeRecipe(w, 'research_bench')!.id, n: 1 }).ok).toBe(true);
    const s = nextStep(w)!;
    const open = s.plan!.filter((p) => !p.done).map((p) => p.text);
    expect(open).toEqual(['Crafting 1 Research Bench']); // ingredients are gone from the bag, but nothing to gather
    expect(s.act).toBeUndefined();
    step(w, 5 * 6);
    expect(firstOpenObjective(w)!.index).toBe(1); // crafted: on to Place the Research Bench
  });

  it('offers do-its that work: craft, place, research, experiment', () => {
    const w = createWorld({ seed: 41, settings: { storms: false } });
    forceObjective(w, '1.2', 0);
    for (const [it, n] of Object.entries({ wood: 10, stone: 10, rope: 2 })) debug.give(w, it, n);
    let s = nextStep(w)!;
    expect(s.act).toMatchObject({ kind: 'craft', recipe: makeRecipe(w, 'research_bench')!.id });
    expect(apply(w, { type: 'craft', recipe: (s.act as { recipe: string }).recipe, n: 1 }).ok).toBe(true);
    step(w, 200);
    s = nextStep(w)!;
    expect(s.index).toBe(1);
    expect(s.act).toMatchObject({ kind: 'place', building: 'research_bench' });
    const w2 = createWorld({ seed: 41, settings: { storms: false } });
    forceObjective(w2, '1.2', 4); // Experiment: Wood + Stone, with no bench yet
    debug.research(w2, 'stone_tools'); // objective 3 is a state objective: the story re-reads it
    debug.give(w2, 'wood', 1);
    debug.give(w2, 'stone', 1);
    expect(nextStep(w2)!.act).toBeUndefined();
    expect(nextStep(w2)!.plan!.some((p) => p.text === 'Place the Research Bench')).toBe(true);
    // with a bench and both items, the do-it is the experiment itself
    debug.give(w2, 'research_bench', 1);
    const home = w2.state.buildings.find((b) => b.id === 'storehouse')!;
    let placed = false;
    for (let dz = -6; dz <= 6 && !placed; dz++) {
      for (let dx = -6; dx <= 6 && !placed; dx++) placed = apply(w2, { type: 'place', id: 'research_bench', cx: home.cx + dx, cz: home.cz + dz, rot: 0 }).ok;
    }
    expect(placed).toBe(true);
    expect(nextStep(w2)!.act).toMatchObject({ kind: 'experiment', a: 'wood', b: 'stone' });
  });

  it('marks the nearest node deterministically and skips emptied ones', () => {
    const w = createWorld({ seed: 7, settings: { storms: false } });
    const from: [number, number] = [w.state.player.x, w.state.player.z];
    const a = findTarget(w, { node: 'stone' }, from)!;
    const b = findTarget(w, { node: 'stone' }, from)!;
    expect(a).toEqual(b);
    w.state.nodes.find((n) => n.id === a.node)!.left = 0;
    const c = findTarget(w, { node: 'stone' }, from)!;
    expect(c.node).not.toBe(a.node);
    expect(c.dist).toBeGreaterThanOrEqual(a.dist);
    // water jars: the nearest water cell next to land
    const wt = findTarget(w, { node: 'water' }, from);
    if (wt) expect(w.rt.tileTags[w.state.map.tiles[wt.z * w.state.map.width + wt.x]!]![0]).toBe('water');
  });

  it('does not mark a rock hidden behind a tree crown when a visible one is near', () => {
    const w = createWorld({ seed: 1, map: ['............', '.R.....R....', '.T..........', '............'], storehouse: false, settings: { storms: false } });
    const hidden = w.state.nodes.find((n) => n.kind === 'rock' && n.cx === 1)!;
    expect(hiddenByTree(w, hidden)).toBe(true);
    const t = findTarget(w, { node: 'stone' }, [1.5, 3.5])!;
    expect([t.x, t.z]).toEqual([7, 1]); // 6 cells further, but in sight
    expect(t.dist).toBeCloseTo(Math.hypot(6, 2), 5); // the real distance, not the penalty
    // the visible one picked clean: the hidden one is still marked rather than nothing
    w.state.nodes.find((n) => n.kind === 'rock' && n.cx === 7)!.left = 0;
    expect(findTarget(w, { node: 'stone' }, [1.5, 3.5])!.x).toBe(1);
  });

  it('marks a node on the player\'s own shore before a nearer one across water', () => {
    const w = createWorld({ seed: 1, map: ['R.....~~~R....', '......~~~.....', '......~~~.....', '......~~~.....'], storehouse: false, settings: { storms: false } });
    expect(landRegion(w, 0, 0)).toBeGreaterThanOrEqual(0);
    expect(landRegion(w, 7, 1)).toBe(-1);
    expect(landRegion(w, 9, 0)).not.toBe(landRegion(w, 0, 0));
    const t = findTarget(w, { node: 'stone' }, [5.5, 1.5])!;
    expect([t.x, t.z]).toEqual([0, 0]); // 5.1 cells away; the one at 9,0 is 4.1 but across the river
    expect(t.dist).toBeCloseTo(Math.hypot(5, 1), 5);
    // from the east bank the near one is marked
    expect(findTarget(w, { node: 'stone' }, [11.5, 1.5])!.x).toBe(9);
    // nothing left on this shore: the far one is still marked rather than nothing
    w.state.nodes.find((n) => n.kind === 'rock' && n.cx === 0)!.left = 0;
    expect(findTarget(w, { node: 'stone' }, [5.5, 1.5])!.x).toBe(9);
  });

  it('science lines: state per step, advancing with the factory', () => {
    const w = createWorld({ seed: 41, settings: { storms: false } });
    const line = w.db.data.guide.SCIENCE[0]!;
    const s0 = lineState(w, line);
    expect(s0.done.length).toBe(line.steps.length);
    expect(s0.current).toBeLessThan(line.steps.length);
    for (const l of w.db.data.guide.LINES) expect(lineState(w, l).done.length).toBe(l.steps.length);
  });

  it('is on for Easy and Medium, off for Hard, unless forced', () => {
    const w = createWorld({ seed: 1, difficulty: 'easy' });
    expect(guideOn(w)).toBe(true);
    w.state.difficulty = 'medium';
    expect(guideOn(w)).toBe(true);
    w.state.difficulty = 'hard';
    expect(guideOn(w)).toBe(false);
    expect(guideOn(w, 'on')).toBe(true);
    w.state.difficulty = 'easy';
    expect(guideOn(w, 'off')).toBe(false);
  });
});

describe('guide play-through', () => {
  it('following only the Guide reaches the end of arc 1 (seed 41), deterministically', () => {
    const run = () => {
      const w = createWorld({ seed: 41, settings: { storms: false } });
      return runGuideBot(w, { untilChapter: '2.1', maxSeconds: 3 * 3600, stuckSeconds: 600 });
    };
    const r = run();
    expect(r.stuck).toBeUndefined();
    expect(r.chapter).toBe('2.1');
    expect(r.seconds).toBeLessThan(3600);
    expect(run().log).toEqual(r.log);
  }, 120000);
});
