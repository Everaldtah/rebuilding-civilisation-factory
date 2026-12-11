import { describe, expect, it } from 'vitest';
import {
  createWorld, debug, insert, loadFromJson, renderSnapshot, saveToJson, setFilter, setRecipe, startResearch, step,
  techView, type World,
} from '../src/sim/index';
import { build, must, testWorld } from './helpers';

/** A small running factory: storehouse -> unloader -> belt -> inserter -> workbench -> inserter -> belt -> store,
 *  a lab researching, a fuelled engine powering a workshop through a pole, and the hand-craft queue busy. */
function factory(): World {
  const w = testWorld({ map: Array.from({ length: 20 }, () => '.'.repeat(30)), settings: { story: true, storms: true }, seed: 3 });
  debug.addToStore(w, 'wood', 200);
  debug.addToStore(w, 'stone', 200);
  debug.addToStore(w, 'primitive_notes', 40);
  const un = build(w, 'unloader', 3, 1, 1);
  must(setFilter(w, un, 'wood'));
  for (let x = 4; x <= 9; x++) build(w, 'log_belt', x, 1, 1);
  build(w, 'wooden_chest', 10, 1);
  build(w, 'wooden_inserter', 3, 2, 1); // storehouse -> workbench
  const bench = build(w, 'workbench', 4, 2);
  must(setRecipe(w, bench, 'primitive_notes'));
  build(w, 'wooden_inserter', 6, 3, 1);
  build(w, 'log_belt', 7, 3, 2);
  build(w, 'log_belt', 7, 2, 1);
  build(w, 'research_bench', 12, 6);
  must(startResearch(w, 'woodworking'));
  const engine = build(w, 'steam_engine', 2, 12);
  debug.give(w, 'wood', 5);
  must(insert(w, engine, 'wood', 5));
  build(w, 'wooden_pole', 8, 13);
  const ws = build(w, 'workshop', 12, 12);
  must(setRecipe(w, ws, 'primitive_notes'));
  debug.give(w, 'wood', 4);
  debug.give(w, 'stone', 4);
  must(insert(w, ws, null));
  debug.give(w, 'fiber', 30);
  return w;
}

describe('save / load', () => {
  it('a save round-trips through JSON and the loaded world runs on identically', () => {
    const a = factory();
    step(a, 137);
    const json = saveToJson(a);
    const b = loadFromJson(json);
    expect(JSON.stringify(b.state)).toBe(JSON.stringify(a.state));
    expect(saveToJson(b)).toBe(json);
    expect(renderSnapshot(b)).toEqual(renderSnapshot(a));

    // the same commands on both from here on
    for (const w of [a, b]) {
      debug.give(w, 'fiber', 9);
      step(w, 50);
    }
    step(a, 600);
    step(b, 600);
    expect(JSON.stringify(b.state)).toBe(JSON.stringify(a.state));
    expect(techView(b)).toEqual(techView(a));
    expect(a.state.research.done['stone_tools']).toBe(true);
  });

  it('saves are plain JSON objects with a version; unknown building ids are dropped on load', () => {
    const w = factory();
    step(w, 20);
    const save = JSON.parse(saveToJson(w)) as { format: string; version: number; state: { buildings: { id: string }[] } };
    expect(save.format).toBe('rc-factory-save');
    expect(save.version).toBe(5);
    save.state.buildings[1]!.id = 'no_such_building';
    const n = save.state.buildings.length;
    const back = loadFromJson(JSON.stringify(save));
    expect(back.state.buildings.length).toBe(n - 1);
    step(back, 20);
  });

  it('a version 1 save (wave 1: the home area only) still loads and migrates to version 5', () => {
    const w = factory();
    step(w, 20);
    const save = JSON.parse(saveToJson(w)) as { version: number; state: { version: number } };
    save.version = 1;
    save.state.version = 1;
    const back = loadFromJson(JSON.stringify(save));
    expect(back.state.version).toBe(5);
    expect(back.state.player.world).toBe('earth');
    step(back, 20);
    step(w, 20);
    expect(back.state.buildings.length).toBe(w.state.buildings.length);
  });

  it('a version 2 save (sailing and space part 1) migrates to version 5 with no space record', () => {
    const w = factory();
    step(w, 20);
    const save = JSON.parse(saveToJson(w)) as { version: number; state: { version: number; space?: unknown } };
    save.version = 2;
    save.state.version = 2;
    delete save.state.space;
    const back = loadFromJson(JSON.stringify(save));
    expect(back.state.version).toBe(5);
    expect(back.state.space).toBeUndefined();
    expect(back.state.versus).toBeUndefined();
    step(back, 20);
  });

  it('a version 3 save (space part 2) migrates to version 5 with no Versus record', () => {
    const w = factory();
    step(w, 20);
    const save = JSON.parse(saveToJson(w)) as { version: number; state: { version: number; versus?: unknown } };
    save.version = 3;
    save.state.version = 3;
    delete save.state.versus;
    const back = loadFromJson(JSON.stringify(save));
    expect(back.state.version).toBe(5);
    expect(back.state.versus).toBeUndefined();
    step(back, 20);
  });

  it('a generated world saves and loads too', () => {
    const w = createWorld({ seed: 99 });
    step(w, 10);
    const back = loadFromJson(saveToJson(w));
    step(w, 300);
    step(back, 300);
    expect(JSON.stringify(back.state)).toBe(JSON.stringify(w.state));
  });
});
