import { describe, expect, it } from 'vitest';
import {
  debug, drainEvents, experiment, getBuilding, mods, recipeUnlocked, setDifficulty, startResearch, step, stepSeconds,
  storeCount, techState, techUnits, techView,
} from '../src/sim/index';
import { build, must, testWorld } from './helpers';

describe('research', () => {
  it('a lab draws kits from the store and completes a tech, which unlocks its recipes and mods', () => {
    const w = testWorld();
    expect(w.state.difficulty).toBe('medium');
    expect(techUnits(w, 'stone_tools')).toBe(5); // 6 x 0.75, rounded up
    debug.addToStore(w, 'primitive_notes', 10);
    expect(must(startResearch(w, 'stone_tools'))).toBe('researching');
    stepSeconds(w, 10);
    expect(w.state.research.progress['stone_tools'] ?? 0).toBe(0); // no lab yet

    const lab = build(w, 'research_bench', 6, 6);
    expect(recipeUnlocked(w, w.db.recipes.get('stone_axe')!)).toBe(false);
    drainEvents(w);
    // speed 1, 4 s per unit: 20 ticks per unit, 5 units
    step(w, 99);
    expect(techState(w, 'stone_tools')).toBe('researching');
    expect(w.state.research.progress['stone_tools']).toBe(4);
    step(w);
    expect(techState(w, 'stone_tools')).toBe('complete');
    expect(w.state.research.current).toBeUndefined();
    expect(storeCount(w, 'earth', 'primitive_notes')).toBe(5);
    expect(recipeUnlocked(w, w.db.recipes.get('stone_axe')!)).toBe(true);
    expect(mods(w)['gather']).toBeCloseTo(0.25);
    expect(drainEvents(w).some((e) => e.type === 'tech' && e.id === 'stone_tools')).toBe(true);
    step(w);
    expect(getBuilding(w, lab)!.status).toBe('idle');
  });

  it('choosing a tech queues its missing prerequisites first and researches them in order', () => {
    const w = testWorld();
    debug.addToStore(w, 'primitive_notes', 50);
    expect(must(startResearch(w, 'woodworking'))).toBe('queued with 1 prerequisites');
    expect(w.state.research.current).toBe('stone_tools');
    expect(w.state.research.queue).toEqual(['woodworking']);
    build(w, 'research_bench', 6, 6);
    stepSeconds(w, 20);
    expect(techState(w, 'stone_tools')).toBe('complete');
    expect(w.state.research.current).toBe('woodworking');
    // woodworking: 10 x 0.75 -> 8 units x 5 s
    stepSeconds(w, 40);
    expect(techState(w, 'woodworking')).toBe('complete');
    expect(recipeUnlocked(w, w.db.recipes.get('log_belt')!)).toBe(true);
    expect(storeCount(w, 'earth', 'primitive_notes')).toBe(50 - 5 - 8);
  });

  it('labs research twice as fast with two of them', () => {
    const w = testWorld();
    debug.addToStore(w, 'primitive_notes', 50);
    must(startResearch(w, 'stone_tools'));
    build(w, 'research_bench', 6, 6);
    build(w, 'research_bench', 9, 6);
    step(w, 60); // 3 units from each lab -> done in 60 ticks instead of 100
    expect(techState(w, 'stone_tools')).toBe('complete');
  });

  it('later arcs are hidden; discoveries gate techs; experiments make discoveries', () => {
    const w = testWorld();
    expect(techState(w, 'pulleys')).toBe('hidden'); // arc 2
    expect(startResearch(w, 'pulleys')).toEqual({ ok: false, error: 'Not discovered yet' });
    expect(techState(w, 'fire_making')).toBe('locked'); // needs the Friction Fire discovery
    const r = startResearch(w, 'fire_making');
    expect(r.ok).toBe(false);

    build(w, 'research_bench', 6, 6);
    debug.give(w, 'wood', 1);
    debug.give(w, 'stone', 1);
    expect(experiment(w, 'wood', 'clay').ok).toBe(false);
    const ex = must(experiment(w, 'stone', 'wood'));
    expect(ex.id).toBe('fire');
    expect(w.state.disc['fire']).toBe(true);
    expect(w.state.player.bag['stone'] ?? 0).toBe(0); // only the first item is used (as in the source)
    expect(w.state.player.bag['wood'] ?? 0).toBe(1);
    expect(techState(w, 'fire_making')).toBe('available');
    debug.setArc(w, 2);
    expect(techState(w, 'pulleys')).toBe('locked');
  });

  it('a lab below the kit tier waits; Easy needs fewer kits; a lower cost completes paid research', () => {
    const w = testWorld();
    // the first tech whose kits are above a Research Bench (tier 2)
    const high = w.db.techList.find((t) => t.cost.p.some((p) => (w.db.tierOf.get(p) ?? 0) > 2))!;
    debug.addToStore(w, high.cost.p[0]!, 5);
    const lab = build(w, 'research_bench', 6, 6);
    w.state.research.current = high.id;
    step(w);
    expect(getBuilding(w, lab)!.note).toBe('tier_too_low');

    const e = testWorld({ difficulty: 'easy' });
    expect(techUnits(e, 'stone_tools')).toBe(3);
    const m = testWorld();
    debug.addToStore(m, 'primitive_notes', 10);
    must(startResearch(m, 'stone_tools'));
    build(m, 'research_bench', 6, 6);
    step(m, 61); // 3 units paid
    expect(m.state.research.progress['stone_tools']).toBe(3);
    must(setDifficulty(m, 'easy'));
    expect(techState(m, 'stone_tools')).toBe('complete');
    expect(techView(m).costMult).toBe(0.5);
  });
});
