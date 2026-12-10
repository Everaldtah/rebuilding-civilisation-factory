// Characters (src/sim/people.ts): assignment bonuses and synergies, recruiting (story and shop), characters away in
// the story, XP and levels, active abilities, cutscene events.
import { describe, expect, it } from 'vitest';
import {
  apply, bonusAt, buyBlock, charPrice, charsView, debug, drainEvents, mods, step, workerBonus, type World,
} from '../src/sim/index';
import { build, must, testWorld } from './helpers';

function withChar(w: World, id: string): void {
  must(debug.recruit(w, id));
}

describe('assignment and bonuses', () => {
  it('a character speeds the building they suit, scaled by level; a villager gives 10%', () => {
    const w = testWorld();
    withChar(w, 'teo');
    const bench = build(w, 'research_bench', 4, 4); // lab facility: Teo 0.6
    const b = w.state.buildings.find((x) => x.uid === bench)!;
    expect(workerBonus(w, b)).toBe(0);
    must(apply(w, { type: 'assign', who: 'teo', uid: bench }));
    expect(workerBonus(w, b)).toBeCloseTo(0.6);
    expect(bonusAt(w, 'teo', 'research_bench')).toBeCloseTo(0.6);
    w.state.chars['teo']!.xp = 900; // level 3: x (1 + 0.15 * 2)
    expect(workerBonus(w, b)).toBeCloseTo(0.6 * 1.3);
    // somewhere they have no facility: 5%
    const kiln = build(w, 'kiln', 10, 4);
    expect(bonusAt(w, 'teo', 'kiln')).toBeCloseTo(0.05 * 1.3);
    must(apply(w, { type: 'assign', who: 'teo', uid: kiln }));
    expect(b.worker).toBeUndefined(); // moved, not copied
    expect(w.state.chars['teo']!.at).toBe(kiln);
    w.state.villagers = 1;
    must(apply(w, { type: 'assign', who: 'villager', uid: bench }));
    expect(workerBonus(w, b)).toBeCloseTo(0.1);
    expect(apply(w, { type: 'assign', who: 'villager', uid: kiln }).ok).toBe(false); // only one villager
  });

  it('nobody works where there is no worker slot, and unknown characters are refused', () => {
    const w = testWorld();
    const belt = build(w, 'log_belt', 3, 3);
    withChar(w, 'bram');
    expect(apply(w, { type: 'assign', who: 'bram', uid: belt }).ok).toBe(false);
    const bench = build(w, 'research_bench', 6, 6);
    expect(apply(w, { type: 'assign', who: 'pell', uid: bench }).ok).toBe(false); // not recruited
  });

  it('a synergy applies only with every member recruited and assigned (and none away)', () => {
    const w = testWorld();
    const base = mods(w)['research'] ?? 0;
    withChar(w, 'teo');
    withChar(w, 'pell'); // Science Duo: teo + pell, research +10%
    const a = build(w, 'research_bench', 4, 4);
    const b = build(w, 'research_bench', 10, 4);
    must(apply(w, { type: 'assign', who: 'teo', uid: a }));
    const one = mods(w)['research'] ?? 0;
    expect(one).toBeGreaterThanOrEqual(base);
    must(apply(w, { type: 'assign', who: 'pell', uid: b }));
    const both = mods(w)['research'] ?? 0;
    expect(both - one).toBeCloseTo(0.1);
    must(apply(w, { type: 'assign', who: 'pell', uid: null }));
    expect(mods(w)['research'] ?? 0).toBeCloseTo(one);
  });

  it('removing a building frees its worker', () => {
    const w = testWorld();
    withChar(w, 'bram');
    const bench = build(w, 'research_bench', 4, 4);
    must(apply(w, { type: 'assign', who: 'bram', uid: bench }));
    must(apply(w, { type: 'remove', uid: bench }));
    expect(w.state.chars['bram']!.at).toBeUndefined();
  });
});

describe('recruiting', () => {
  it('the story recruits at chapter ends; recruit events say how', () => {
    const w = testWorld();
    withChar(w, 'bram');
    const ev = drainEvents(w).find((e) => e.type === 'recruit');
    expect(ev).toMatchObject({ type: 'recruit', id: 'bram', how: 'story' });
    expect(charsView(w).find((c) => c.id === 'bram')).toMatchObject({ recruited: true, lvl: 1, away: false });
  });

  it('the shop sells for Sols at the rarity price, after its chapter, once', () => {
    const w = testWorld();
    expect(charPrice(w, 'bram')).toBe(1200); // rare
    expect(buyBlock(w, 'teo')).toBe('Not for sale'); // story only
    expect(buyBlock(w, 'soren')).toMatch(/^Available after chapter 3\.6/);
    expect(buyBlock(w, 'bram')).toBe('Needs 1200 Sols');
    w.state.player.sols = 2000;
    const r = must(apply(w, { type: 'buyChar', id: 'bram' }));
    expect(r).toBe(1200);
    expect(w.state.player.sols).toBe(800);
    expect(w.state.chars['bram']).toMatchObject({ recruited: true, bought: true });
    expect(drainEvents(w).find((e) => e.type === 'recruit')).toMatchObject({ id: 'bram', how: 'shop' });
    expect(apply(w, { type: 'buyChar', id: 'bram' }).ok).toBe(false);
  });

  it('characters away in the story leave their buildings and cannot be assigned', () => {
    const w = testWorld({ settings: { story: true } });
    withChar(w, 'bram');
    const bench = build(w, 'research_bench', 4, 4);
    must(apply(w, { type: 'assign', who: 'bram', uid: bench }));
    // arc 2 opens with Bram, Nadia and Dario away
    const ch = w.db.chapters.get('1.9')!;
    w.state.story.tracks['main'] = { ch: '1.9', prog: ch.objectives.map((o) => o.n ?? 1), done: false };
    for (const t of ['charcoal', 'gunpowder']) debug.research(w, t);
    debug.give(w, 'gunpowder', 4);
    debug.give(w, 'sulfur', 6);
    step(w, w.db.hz * 2);
    expect(w.state.story.tracks['main']!.ch).toBe('2.1');
    expect(w.state.chars['bram']!.at).toBeUndefined();
    expect(charsView(w).find((c) => c.id === 'bram')!.away).toBe(true);
    expect(apply(w, { type: 'assign', who: 'bram', uid: bench }).ok).toBe(false);
  });
});

describe('levels and abilities', () => {
  it('assigned work earns 10 XP every 10 s while the building works', () => {
    const w = testWorld();
    withChar(w, 'teo');
    const bench = build(w, 'research_bench', 4, 4);
    must(apply(w, { type: 'assign', who: 'teo', uid: bench }));
    step(w, 10 * w.db.hz);
    expect(w.state.chars['teo']!.xp).toBe(0); // idle: nothing to research
    debug.addToStore(w, 'primitive_notes', 50);
    must(apply(w, { type: 'startResearch', tech: 'stone_tools' }));
    step(w, 20 * w.db.hz);
    expect(w.state.chars['teo']!.xp).toBeGreaterThanOrEqual(10);
  });

  it('levels come from LEVEL_XP and a level-up is announced', async () => {
    const { addXp } = await import('../src/sim/people');
    const w = testWorld();
    withChar(w, 'teo');
    drainEvents(w);
    addXp(w, 'teo', 299);
    expect(drainEvents(w).some((e) => e.type === 'level')).toBe(false);
    addXp(w, 'teo', 1);
    expect(drainEvents(w).find((e) => e.type === 'level')).toMatchObject({ id: 'teo', lvl: 2 });
    expect(charsView(w).find((c) => c.id === 'teo')).toMatchObject({ lvl: 2, lvlXp: 300, nextXp: 900 });
  });

  it("a timed ability boosts its modifier until it runs out, then waits for its cooldown", () => {
    const w = testWorld();
    withChar(w, 'haskel'); // Master Craftsman: machine +2 for 30 s, cooldown 240 s
    const before = mods(w)['machine'] ?? 0;
    must(apply(w, { type: 'ability', id: 'haskel' }));
    expect((mods(w)['machine'] ?? 0) - before).toBeCloseTo(2);
    expect(apply(w, { type: 'ability', id: 'haskel' }).ok).toBe(false);
    step(w, 31 * w.db.hz);
    expect(mods(w)['machine'] ?? 0).toBeCloseTo(before);
    expect(charsView(w).find((c) => c.id === 'haskel')!.readyIn).toBeGreaterThan(200);
    step(w, 210 * w.db.hz);
    expect(apply(w, { type: 'ability', id: 'haskel' }).ok).toBe(true);
  });

  it('Perfect Stitch makes the next hand crafts instant; fighting abilities need survival on', () => {
    const w = testWorld();
    withChar(w, 'nadia');
    must(apply(w, { type: 'ability', id: 'nadia' }));
    expect(w.state.instantCrafts).toBe(10);
    debug.give(w, 'fiber', 3);
    must(apply(w, { type: 'craft', recipe: w.db.data.recipes.find((r) => r.out['rope'] && r.cats.includes('hand'))!.id, n: 1 }));
    step(w);
    expect(w.state.player.bag['rope'] ?? 0).toBeGreaterThan(0);
    withChar(w, 'saffi');
    expect(apply(w, { type: 'ability', id: 'saffi' }).ok).toBe(true); // Cliff Dash (combat.ts): nobody in range
    const off = testWorld({ settings: { combat: false } });
    withChar(off, 'saffi');
    expect(apply(off, { type: 'ability', id: 'saffi' }).ok).toBe(false); // no fights in a survival-off world
  });

  it('a chapter plays its outro cutscene and remembers it', () => {
    const w = testWorld({ settings: { story: true } });
    const ch = w.db.chapters.get('1.1')!;
    expect(ch.outro).toBe('c1_teo');
    const prog = w.state.story.tracks['main']!.prog;
    ch.objectives.forEach((o, i) => (prog[i] = o.n ?? 1));
    debug.give(w, 'rope', 2);
    step(w, w.db.hz);
    const cines = drainEvents(w).filter((e) => e.type === 'cine').map((e) => (e as { id: string }).id);
    expect(cines).toContain('c1_teo');
    expect(w.state.story.seen?.['c1_teo']).toBe(true);
  });
});
