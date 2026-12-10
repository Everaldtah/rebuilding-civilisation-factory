// People on the map (src/game/crowd.ts): deterministic A*, workers walking to their buildings, idlers around the
// Storehouse, identical crowds from identical histories.
import { describe, expect, it } from 'vitest';
import { Crowd, dirOf, findPath } from '../src/game/crowd';
import { apply, debug, step, type World } from '../src/sim/index';
import { build, must, testWorld } from './helpers';

function run(w: World, crowd: Crowd, ticks: number): void {
  for (let i = 0; i < ticks; i++) {
    step(w);
    crowd.tick();
  }
}

describe('grid pathing', () => {
  const wall = (cx: number, cz: number) => cx === 5 && cz >= 0 && cz <= 8; // a wall with a gap at z = 9
  it('goes around walls, never through them or across their corners', () => {
    const p = findPath(wall, 12, 12, [1.5, 4.5], [9.5, 4.5])!;
    expect(p.length).toBeGreaterThan(8);
    expect(p[p.length - 1]).toEqual([9.5, 4.5]);
    for (const [x, z] of p) expect(wall(Math.floor(x), Math.floor(z))).toBe(false);
    expect(p.some(([x, z]) => Math.floor(x) === 5 && Math.floor(z) >= 9)).toBe(true);
  });
  it('is deterministic and refuses unreachable goals', () => {
    const a = findPath(wall, 12, 12, [0.5, 0.5], [11.5, 0.5]);
    const b = findPath(wall, 12, 12, [0.5, 0.5], [11.5, 0.5]);
    expect(a).toEqual(b);
    const sealed = (cx: number, cz: number) => cx === 5;
    expect(findPath(sealed, 12, 12, [0.5, 0.5], [11.5, 0.5])).toBeUndefined();
    expect(findPath(sealed, 12, 12, [0.5, 0.5], [5.5, 0.5])).toBeUndefined(); // goal itself solid
    expect(findPath(() => false, 4, 4, [1.2, 1.7], [1.9, 1.1])).toEqual([]);
  });
  it('directions: rows N, NE, E, SE, S, SW, W, NW', () => {
    expect([dirOf(0, -1), dirOf(1, -1), dirOf(1, 0), dirOf(1, 1), dirOf(0, 1), dirOf(-1, 1), dirOf(-1, 0), dirOf(-1, -1)]).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });
});

describe('the crowd', () => {
  function scene(): { w: World; crowd: Crowd; bench: string } {
    const w = testWorld({ map: Array.from({ length: 24 }, () => '.'.repeat(32)), storehouse: [2, 2] });
    must(debug.recruit(w, 'teo'));
    must(debug.recruit(w, 'bram'));
    w.state.villagers = 2;
    const bench = build(w, 'research_bench', 20, 14);
    return { w, crowd: new Crowd(w), bench };
  }

  it('characters and villagers appear; idlers stay near the Storehouse', () => {
    const { w, crowd } = scene();
    run(w, crowd, 1);
    expect(crowd.agents.map((a) => a.key)).toEqual(['bram', 'teo', 'villager:0', 'villager:1']);
    expect(crowd.agents.find((a) => a.key === 'villager:0')!.sprite).toBe('villager');
    run(w, crowd, 60 * w.db.hz);
    for (const a of crowd.agents) {
      expect(Math.hypot(a.x - 3.5, a.z - 3.5)).toBeLessThan(8);
      expect(crowd.blocked(Math.floor(a.x), Math.floor(a.z))).toBe(false);
    }
  });

  it('an assigned character walks to its building and works while it works', () => {
    const { w, crowd, bench } = scene();
    run(w, crowd, 5);
    must(apply(w, { type: 'assign', who: 'teo', uid: bench }));
    run(w, crowd, 30 * w.db.hz);
    const teo = crowd.agents.find((a) => a.key === 'teo')!;
    const spot = crowd.workSpot(bench)!;
    expect(Math.hypot(teo.x - spot[0], teo.z - spot[1])).toBeLessThan(0.01);
    expect(teo.anim).toBe('idle'); // nothing to research
    debug.addToStore(w, 'primitive_notes', 50);
    must(apply(w, { type: 'startResearch', tech: 'stone_tools' }));
    run(w, crowd, 3 * w.db.hz);
    expect(teo.anim).toBe('work');
    expect(teo.dir).toBe(0); // the spot is in front (south) of the bench: facing north
    // unassigned: back to the Storehouse
    must(apply(w, { type: 'assign', who: 'teo', uid: null }));
    run(w, crowd, 30 * w.db.hz);
    expect(Math.hypot(teo.x - 3.5, teo.z - 3.5)).toBeLessThan(8);
  });

  it('walks around a building placed in its way', () => {
    const { w, crowd, bench } = scene();
    run(w, crowd, 2);
    must(apply(w, { type: 'assign', who: 'bram', uid: bench }));
    run(w, crowd, 2);
    // a wall of kilns across the way
    for (let z = 0; z < 20; z += 2) build(w, 'kiln', 12, z);
    run(w, crowd, 60 * w.db.hz);
    const bram = crowd.agents.find((a) => a.key === 'bram')!;
    const spot = crowd.workSpot(bench)!;
    expect(Math.hypot(bram.x - spot[0], bram.z - spot[1])).toBeLessThan(0.01);
  });

  it('the same history gives the same crowd', () => {
    const go = () => {
      const { w, crowd, bench } = scene();
      run(w, crowd, 20);
      must(apply(w, { type: 'assign', who: 'teo', uid: bench }));
      run(w, crowd, 50 * w.db.hz);
      return crowd.signature();
    };
    expect(go()).toBe(go());
  });
});
