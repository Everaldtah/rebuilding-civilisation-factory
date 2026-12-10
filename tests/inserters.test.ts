import { describe, expect, it } from 'vitest';
import {
  debug, getBuilding, inserterArms, insert, machineInfo, setFilter, setRecipe, step, stepSeconds, storeCount,
} from '../src/sim/index';
import { build, must, testWorld } from './helpers';

describe('inserters', () => {
  it('inserter chain feeds a machine: chest -> wooden inserter -> workbench (Primitive Notes) -> wooden inserter -> chest', () => {
    const w = testWorld();
    const src = build(w, 'wooden_chest', 3, 5);
    debug.give(w, 'wood', 20);
    debug.give(w, 'stone', 20);
    debug.give(w, 'clay', 5);
    must(insert(w, src, null)); // materials go in, nothing else
    expect(getBuilding(w, src)!.inp).toEqual({ clay: 5, stone: 20, wood: 20 });
    build(w, 'wooden_inserter', 4, 5, 1); // +X: picks from (3,5), drops into (5,5)
    const bench = build(w, 'workbench', 5, 5); // 2x2: (5..6, 5..6)
    must(setRecipe(w, bench, 'primitive_notes'));
    build(w, 'wooden_inserter', 7, 5, 1); // picks from the bench at (6,5), drops into (8,5)
    const dst = build(w, 'wooden_chest', 8, 5);

    stepSeconds(w, 60);
    const notes = getBuilding(w, dst)!.inp['primitive_notes'] ?? 0;
    // workbench speed 0.5: 8 s per note; the first one starts once a wood and a stone are in (~3 s)
    expect(notes).toBeGreaterThanOrEqual(6);
    expect(notes).toBeLessThanOrEqual(7);
    // the inserter only lifts what the machine takes: the clay stays in the chest
    expect(getBuilding(w, src)!.inp['clay']).toBe(5);
    expect(getBuilding(w, bench)!.inp['clay']).toBeUndefined();
    // machine buffers stop at max(2 x need, 4) per input
    const info = machineInfo(w, bench)!;
    expect(info.inv.input['wood'] ?? 0).toBeLessThanOrEqual(4);
    expect(info.status).toBe('working');
  });

  it('swings take ticks + 1 sim ticks per item and expose the arm for rendering', () => {
    const w = testWorld();
    const src = build(w, 'wooden_chest', 3, 5);
    debug.give(w, 'wood', 50);
    must(insert(w, src, 'wood', 50));
    const ins = build(w, 'wooden_inserter', 4, 5, 1);
    const dst = build(w, 'wooden_chest', 5, 5);
    step(w); // picks
    const arm = inserterArms(w).find((a) => a.uid === ins)!;
    expect(arm.holding).toBe('wood');
    expect(arm.angle).toBe(0);
    step(w, 3);
    const mid = inserterArms(w).find((a) => a.uid === ins)!;
    expect(mid.progress).toBeCloseTo(0.5);
    expect(mid.angle).toBeCloseTo(Math.PI / 2);
    step(w, 3); // drops on tick 7
    expect(getBuilding(w, dst)!.inp['wood']).toBe(1);
    step(w, 70);
    // wooden inserter: ticks 6 -> 7 sim ticks per item -> 11 items in 77 ticks
    expect(getBuilding(w, dst)!.inp['wood']).toBe(11);
  });

  it('lifts items off a belt running past a machine, and only what the machine takes', () => {
    const w = testWorld();
    const belts: string[] = [];
    for (let x = 2; x <= 10; x++) belts.push(build(w, 'log_belt', x, 4, 1));
    build(w, 'wooden_chest', 11, 4);
    const kiln = build(w, 'kiln', 5, 6); // below the belt; inserter at (5,5) facing +Z
    debug.research(w, 'pottery');
    must(setRecipe(w, kiln, 'clay_pot'));
    build(w, 'wooden_inserter', 5, 5, 0);
    for (let i = 0; i < 400; i++) {
      const first = getBuilding(w, belts[0]!)!;
      if (!first.item) debug.putOnBelt(w, belts[0]!, i % 2 ? 'clay' : 'stone');
      step(w);
    }
    const k = getBuilding(w, kiln)!;
    expect(k.inp['stone']).toBeUndefined();
    expect((k.inp['clay'] ?? 0) + (k.out['clay_pot'] ?? 0)).toBeGreaterThan(0);
  });

  it('a filter limits what it moves; from the storehouse it takes a machine\'s recipe inputs', () => {
    const w = testWorld();
    debug.addToStore(w, 'wood', 30);
    debug.addToStore(w, 'stone', 30);
    debug.addToStore(w, 'fiber', 30);
    // storehouse (0..2, 0..2); inserter at (3,1) facing +X into a workbench at (4,1)
    const ins = build(w, 'wooden_inserter', 3, 1, 1);
    const bench = build(w, 'workbench', 4, 1);
    must(setRecipe(w, bench, 'primitive_notes'));
    stepSeconds(w, 10);
    const b = getBuilding(w, bench)!;
    expect((b.inp['wood'] ?? 0) + (b.inp['stone'] ?? 0)).toBeGreaterThan(0);
    expect(b.inp['fiber']).toBeUndefined();
    expect(storeCount(w, 'earth', 'fiber')).toBe(30);
    must(setFilter(w, ins, 'wood'));
    const stoneBefore = storeCount(w, 'earth', 'stone');
    stepSeconds(w, 10);
    expect(storeCount(w, 'earth', 'stone')).toBe(stoneBefore);
  });

  it('a storehouse source with a chest in front waits for a filter', () => {
    const w = testWorld();
    debug.addToStore(w, 'wood', 10);
    const ins = build(w, 'wooden_inserter', 3, 1, 1);
    const chest = build(w, 'wooden_chest', 4, 1);
    stepSeconds(w, 5);
    expect(getBuilding(w, ins)!.status).toBe('no_input');
    must(setFilter(w, ins, 'wood'));
    stepSeconds(w, 5);
    expect(getBuilding(w, chest)!.inp['wood']).toBeGreaterThan(0);
  });

  it('feeds labs with kits and fuelled generators with fuel', () => {
    const w = testWorld();
    const src = build(w, 'wooden_chest', 3, 8);
    debug.give(w, 'primitive_notes', 30);
    must(insert(w, src, 'primitive_notes', 30));
    build(w, 'wooden_inserter', 4, 8, 1);
    const lab = build(w, 'research_bench', 5, 8);
    stepSeconds(w, 30);
    // a lab holds at most 10 of each kit
    expect(getBuilding(w, lab)!.inp['primitive_notes']).toBe(10);

    const fsrc = build(w, 'wooden_chest', 3, 12);
    debug.give(w, 'wood', 30);
    must(insert(w, fsrc, 'wood', 30));
    build(w, 'wooden_inserter', 4, 12, 1);
    const engine = build(w, 'steam_engine', 5, 11); // 3x3: (5..7, 11..13)
    stepSeconds(w, 30);
    // fuelled generators hold at most 10 fuel items (one may already burn)
    const fuel = getBuilding(w, engine)!.fuel['wood'] ?? 0;
    expect(fuel).toBeGreaterThanOrEqual(9);
    expect(fuel).toBeLessThanOrEqual(10);
  });
});
