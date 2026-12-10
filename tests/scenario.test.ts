// Arc 1 start: a fresh generated island, story on, nothing but the storehouse. The player gathers by hand, crafts
// rope and a Research Bench, places it, hand-crafts Primitive Notes (they go straight to the store) and researches
// Stone Tools, the first technology. The story follows along: chapter 1.1 completes and 1.2 is worked through.
import { describe, expect, it } from 'vitest';
import {
  craft, createWorld, drainEvents, experiment, gather, place, previewPlace, startResearch, step, stepSeconds,
  storeCount, storyView, techState, type World,
} from '../src/sim/index';
import { must } from './helpers';

function gatherUntil(w: World, kind: string, item: string, want: number): void {
  for (let guard = 0; guard < 500 && (w.state.player.bag[item] ?? 0) < want; guard++) {
    const node = w.state.nodes.find((n) => n.kind === kind && n.left > 0);
    if (!node) {
      step(w, 5); // wait for regrowth
      continue;
    }
    must(gather(w, node.id));
    step(w); // the sim keeps running while the player works
  }
  expect(w.state.player.bag[item] ?? 0).toBeGreaterThanOrEqual(want);
}

/** First free spot (scanning outwards from the storehouse) where the building can go. */
function freeSpot(w: World, id: string): [number, number] {
  const home = w.state.buildings.find((b) => b.id === 'storehouse')!;
  for (let r = 3; r < 30; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        const cx = home.cx + dx;
        const cz = home.cz + dz;
        if (previewPlace(w, id, cx, cz, 0).ok) return [cx, cz];
      }
    }
  }
  throw new Error(`no room for ${id}`);
}

describe('arc 1 start scenario', () => {
  it('from an empty generated map to the first researched technology', () => {
    const w = createWorld({ seed: 41, settings: { storms: false } });
    expect(w.state.arc).toBe(1);
    expect(w.state.buildings.map((b) => b.id)).toEqual(['storehouse']);
    expect(Object.keys(w.state.player.bag)).toEqual([]);
    expect(storyView(w).active.map((c) => c.id)).toEqual(['1.1']);
    // nothing to research with yet: the kits come from a Research Bench's recipe chain
    expect(craft(w, 'research_bench').ok).toBe(false);

    // 1.1: gather by hand (no tools: one item per gather)
    gatherUntil(w, 'tree', 'wood', 16);
    gatherUntil(w, 'rock', 'stone', 16);
    gatherUntil(w, 'fiber', 'fiber', 6);
    expect(must(craft(w, 'rope', 2))).toBe(2);
    stepSeconds(w, 4.2); // two ropes at 2 s each
    expect(w.state.player.bag['rope']).toBe(2);
    step(w, 5); // the story checks once a second
    expect(w.state.story.done['1.1']).toBe(true); // "reach the Great Ginkgo" is a later-wave objective: auto
    expect(w.state.chars['teo']?.recruited).toBe(true);
    expect(storyView(w).active.map((c) => c.id)).toEqual(['1.2']);

    // 1.2: craft and place the Research Bench
    must(craft(w, 'research_bench'));
    stepSeconds(w, 5.2);
    expect(w.state.player.bag['research_bench']).toBe(1);
    const [bx, bz] = freeSpot(w, 'research_bench');
    const bench = must(place(w, 'research_bench', bx, bz, 0));
    expect(w.state.player.bag['research_bench'] ?? 0).toBe(0);

    // six Primitive Notes by hand: straight into the store
    expect(must(craft(w, 'primitive_notes', 6))).toBe(6);
    stepSeconds(w, 6 * 4 + 0.2);
    expect(storeCount(w, 'earth', 'primitive_notes')).toBe(6);

    // research Stone Tools: 6 x 0.75 -> 5 units of 4 s at the bench; Teo's passive adds +10% research speed:
    // 0.2 s x 1.1 / 4 s = 0.055 per tick -> 19 ticks per unit -> 95 ticks
    expect(w.state.player.bag['research_bench'] ?? 0).toBe(0);
    drainEvents(w);
    expect(must(startResearch(w, 'stone_tools'))).toBe('researching');
    step(w, 94);
    expect(techState(w, 'stone_tools')).toBe('researching');
    expect(w.state.research.progress['stone_tools']).toBe(4);
    step(w);
    expect(techState(w, 'stone_tools')).toBe('complete');
    expect(storeCount(w, 'earth', 'primitive_notes')).toBe(1);
    const events = drainEvents(w);
    expect(events.some((e) => e.type === 'tech' && e.id === 'stone_tools')).toBe(true);
    step(w); // with nothing left to research the bench goes idle
    expect(w.state.buildings.find((b) => b.uid === bench)!.status).toBe('idle');

    // the new recipes work by hand: a Stone Axe (rope + 3 stone + 3 wood), and with it a gather gives 2 wood
    gatherUntil(w, 'fiber', 'fiber', 3);
    gatherUntil(w, 'tree', 'wood', 3);
    gatherUntil(w, 'rock', 'stone', 3);
    must(craft(w, 'rope'));
    stepSeconds(w, 2.2);
    must(craft(w, 'stone_axe'));
    stepSeconds(w, 3.2);
    expect(w.state.player.bag['stone_axe']).toBe(1);
    const tree = w.state.nodes.find((n) => n.kind === 'tree' && n.left > 0)!;
    // 1 + axe tier 1, plus Stone Tools' +25% gather as a chance of one more
    expect(must(gather(w, tree.id))).toBeGreaterThanOrEqual(2);

    // the rest of 1.2: the fire experiment and Fire research complete the chapter
    w.state.player.bag['wood'] = (w.state.player.bag['wood'] ?? 0) + 2;
    w.state.player.bag['stone'] = (w.state.player.bag['stone'] ?? 0) + 2;
    must(experiment(w, 'wood', 'stone'));
    w.state.stores['earth']!['primitive_notes'] = 10;
    must(startResearch(w, 'fire_making'));
    stepSeconds(w, 5 * 4 + 1);
    expect(techState(w, 'fire_making')).toBe('complete');
    step(w, 5);
    expect(w.state.story.done['1.2']).toBe(true);
    expect(storyView(w).active.map((c) => c.id)).toEqual(['1.3']);
    expect(w.state.player.sols).toBe(50 + 80);
  });

  it('is deterministic: the same seed and the same commands give the same world', () => {
    const run = () => {
      const w = createWorld({ seed: 7 });
      for (let i = 0; i < 20; i++) {
        const node = w.state.nodes.find((n) => n.left > 0 && (n.kind === 'tree' || n.kind === 'rock'));
        if (node) gather(w, node.id);
        step(w, 3);
      }
      step(w, 5 * 400); // long enough for a storm
      return JSON.stringify(w.state);
    };
    expect(run()).toBe(run());
  });
});
