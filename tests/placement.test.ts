import { describe, expect, it } from 'vitest';
import {
  canPlace, cancelCraft, cellInfo, completeObjective, craft, createWorld, debug, footprint, getBuilding, mapFromAscii,
  insert, place, remove, rotate, setRecipe, step, stepSeconds, storyView, upgrade, upgradeCost,
} from '../src/sim/index';
import { build, flat, must, testWorld } from './helpers';

describe('placement and terrain', () => {
  it('ASCII maps carry terrain tags', () => {
    const spec = mapFromAscii(['.TT~', ',SS~', '.SS.']);
    expect(spec.width).toBe(4);
    const w = createWorld({ map: spec, storehouse: false, settings: { story: false } });
    expect(cellInfo(w, 1, 0).tags).toContain('forest');
    expect(cellInfo(w, 3, 0).tags).toContain('water');
    expect(cellInfo(w, 1, 1).tags).toContain('deposit:stone');
    expect(cellInfo(w, 0, 1).tags).toContain('brush');
  });

  it('checks bounds, overlap, water and the item in hand', () => {
    const w = testWorld({ map: ['..........', '......~~..', '..........', '..........'] });
    expect(place(w, 'wooden_chest', 5, 3, 0)).toEqual({ ok: false, error: 'You need a Wooden Chest (craft it first)' });
    debug.give(w, 'workbench', 3);
    expect(canPlace(w, 'earth', 'workbench', 9, 2, 0, true)).toEqual({ ok: false, error: 'Outside the map' });
    expect(canPlace(w, 'earth', 'workbench', 6, 0, 0, true).ok).toBe(false); // over water
    expect(canPlace(w, 'earth', 'workbench', 1, 0, 0, true).ok).toBe(false); // over the storehouse (3x3)
    const uid = must(place(w, 'workbench', 3, 2, 0));
    expect(w.state.player.bag['workbench']).toBe(2);
    expect(canPlace(w, 'earth', 'workbench', 4, 2, 0, true).ok).toBe(false);
    expect(getBuilding(w, uid)!.cx).toBe(3);
  });

  it('`needs`: forest, brush, water and deposits come from cell tags', () => {
    const w = testWorld({
      map: [
        '....TTTT..............~~',
        '....TTTT..............~~',
        '........................',
        ',,..SS..................',
        ',,..SS..................',
      ],
    });
    expect(canPlace(w, 'earth', 'lumber_camp', 9, 0, 0, true).ok).toBe(true);
    expect(canPlace(w, 'earth', 'lumber_camp', 16, 3, 0, false)).toEqual({ ok: false, error: 'Needs at least 3 trees nearby' });
    expect(canPlace(w, 'earth', 'stone_quarry', 4, 3, 0, true).ok).toBe(true);
    expect(canPlace(w, 'earth', 'stone_quarry', 6, 3, 0, true).ok).toBe(false);
    expect(canPlace(w, 'earth', 'forager_hut', 2, 3, 0, true).ok).toBe(true);
    expect(canPlace(w, 'earth', 'water_pump', 21, 0, 0, true).ok).toBe(true);
    expect(canPlace(w, 'earth', 'water_pump', 12, 4, 0, true)).toEqual({ ok: false, error: 'Must be next to water' });
  });

  it('rotation turns the footprint of non-square buildings; square ones rotate in place', () => {
    const d = { size: [4, 16] } as never;
    expect(footprint(d, 0)).toEqual([4, 16]);
    expect(footprint(d, 1)).toEqual([16, 4]);
    const w = testWorld();
    const ins = build(w, 'wooden_inserter', 6, 6, 0);
    expect(must(rotate(w, ins))).toBe(1);
    expect(getBuilding(w, ins)!.rot).toBe(1);
  });

  it('removing refunds the building and its contents to the backpack', () => {
    const w = testWorld();
    const chest = build(w, 'wooden_chest', 6, 6);
    debug.give(w, 'stone', 7);
    must(debug.putOnBelt(w, build(w, 'log_belt', 8, 8, 1), 'wood'));
    getBuilding(w, chest)!.inp['stone'] = 7;
    delete w.state.player.bag['stone'];
    must(remove(w, chest));
    expect(w.state.player.bag['wooden_chest']).toBe(1);
    expect(w.state.player.bag['stone']).toBe(7);
    expect(remove(w, w.state.buildings[0]!.uid).ok).toBe(false); // the storehouse stays
  });
});

describe('hand crafting', () => {
  it('takes ingredients when queued, refunds on cancel, and a research recipe goes to the store', () => {
    const w = testWorld({ map: flat(10, 10) });
    debug.give(w, 'fiber', 7);
    expect(must(craft(w, 'rope', 5))).toBe(2); // only two ropes' worth
    expect(w.state.player.bag['fiber']).toBe(1);
    must(cancelCraft(w, 0));
    expect(w.state.player.bag['fiber']).toBe(7);
    must(craft(w, 'rope', 1));
    stepSeconds(w, 2);
    expect(w.state.player.bag['rope']).toBe(1);
    debug.give(w, 'wood', 1);
    debug.give(w, 'stone', 1);
    must(craft(w, 'primitive_notes'));
    stepSeconds(w, 4);
    expect(w.state.stores['earth']!['primitive_notes']).toBe(1);
    expect(craft(w, 'workshop').ok).toBe(false); // not researched
  });
});

describe('story objectives the sim cannot see', () => {
  it('auto mode completes them at chapter start; manual mode waits for completeObjective', () => {
    const w = createWorld({ map: flat(16, 16), settings: { externalObjectives: 'manual', storms: false } });
    const ch = storyView(w).active[0]!;
    expect(ch.id).toBe('1.1');
    const reach = ch.objectives.findIndex((o) => o.kind === 'reach');
    expect(ch.objectives[reach]!.prog).toBe(0);
    debug.give(w, 'wood', 8);
    expect(completeObjective(w, '1.1', 0).ok).toBe(false); // gather is tracked by the sim
    must(completeObjective(w, '1.1', reach));
    expect(storyView(w).active[0]!.objectives[reach]!.prog).toBe(1);
    step(w, 5);
    expect(w.state.story.done['1.1']).toBeUndefined(); // the gathering is still to do
  });
});

describe('machine levels', () => {
  it('an upgrade costs the building recipe x level and adds 25% speed per level', () => {
    const w = testWorld();
    const bench = build(w, 'workbench', 6, 6);
    must(setRecipe(w, bench, 'primitive_notes'));
    expect(upgradeCost(w, getBuilding(w, bench)!)).toEqual({ rope: 4, wood: 15 });
    debug.give(w, 'rope', 4);
    debug.give(w, 'wood', 15);
    expect(must(upgrade(w, bench))).toBe(2);
    expect(upgradeCost(w, getBuilding(w, bench)!)).toEqual({ rope: 8, wood: 30 });
    debug.give(w, 'wood', 4);
    debug.give(w, 'stone', 4);
    must(insert(w, bench, null));
    step(w);
    // workbench speed 0.5 x 1.25 at level 2: 0.2 s x 0.625 / 4 s per tick
    expect(getBuilding(w, bench)!.prog).toBeCloseTo((0.2 * 0.5 * 1.25) / 4, 9);
  });
});
