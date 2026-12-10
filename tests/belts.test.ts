import { describe, expect, it } from 'vitest';
import {
  beltItems, debug, getBuilding, machineInfo, setFilter, step, storeCount, type World,
} from '../src/sim/index';
import { build, must, testWorld } from './helpers';

function chestCount(w: World, uid: string, item: string): number {
  return getBuilding(w, uid)!.inp[item] ?? 0;
}

/** A straight line of `n` belts from (x0, z) facing +X into a wooden chest. */
function line(w: World, id: string, x0: number, z: number, n: number): { belts: string[]; chest: string } {
  const belts: string[] = [];
  for (let i = 0; i < n; i++) belts.push(build(w, id, x0 + i, z, 1));
  return { belts, chest: build(w, 'wooden_chest', x0 + n, z) };
}

describe('belts', () => {
  for (const [id, ticks] of [['log_belt', 3], ['iron_belt', 2], ['fast_belt', 1]] as const) {
    it(`${id}: a full line delivers one item every ${ticks} ticks (${5 / ticks} items/s)`, () => {
      const w = testWorld();
      expect(w.db.buildings.get(id)!.ticks).toBe(ticks);
      const { belts, chest } = line(w, id, 4, 8, 8);
      for (const b of belts) must(debug.putOnBelt(w, b, 'stone'));
      const arrivals: number[] = [];
      for (let t = 1; t <= 8 * ticks + 5; t++) {
        const before = chestCount(w, chest, 'stone');
        step(w);
        if (chestCount(w, chest, 'stone') > before) arrivals.push(t);
      }
      expect(arrivals).toEqual(Array.from({ length: 8 }, (_, i) => (i + 1) * ticks));
    });

    it(`${id}: one item crosses n cells in n x ${ticks} ticks`, () => {
      const w = testWorld();
      const { belts, chest } = line(w, id, 4, 8, 6);
      must(debug.putOnBelt(w, belts[0]!, 'wood'));
      step(w, 6 * ticks - 1);
      expect(chestCount(w, chest, 'wood')).toBe(0);
      step(w);
      expect(chestCount(w, chest, 'wood')).toBe(1);
    });
  }

  it('belt items expose a stable token and a position moving along the belt', () => {
    const w = testWorld();
    const { belts } = line(w, 'log_belt', 4, 8, 4);
    must(debug.putOnBelt(w, belts[0]!, 'wood'));
    const tok = beltItems(w)[0]!.tok;
    const xs: number[] = [];
    for (let i = 0; i < 9; i++) {
      step(w);
      const it = beltItems(w).find((b) => b.tok === tok)!;
      expect(it).toBeDefined();
      xs.push(it.x);
    }
    for (let i = 1; i < xs.length; i++) expect(xs[i]!).toBeGreaterThan(xs[i - 1]!);
    expect(beltItems(w)[0]!.z).toBeCloseTo(8.5);
  });

  it('an unloader feeds a belt from the storehouse at its rate (2/s -> one item per 3 ticks)', () => {
    const w = testWorld();
    debug.addToStore(w, 'stone', 500);
    const un = build(w, 'unloader', 3, 1, 1); // storehouse (0..2, 0..2) behind it
    must(setFilter(w, un, 'stone'));
    const { chest } = line(w, 'fast_belt', 4, 1, 5);
    step(w, 5 * 60); // one minute
    const got = chestCount(w, chest, 'stone');
    expect(got).toBeGreaterThanOrEqual(97);
    expect(got).toBeLessThanOrEqual(100);
    expect(storeCount(w, 'earth', 'stone')).toBe(500 - got - beltItems(w).length);
  });

  it('a splitter shares items between its three outputs; with a filter the item goes straight on', () => {
    const w = testWorld();
    const feed = build(w, 'fast_belt', 4, 8, 1);
    const sp = build(w, 'splitter', 5, 8, 1);
    const fwd = build(w, 'wooden_chest', 6, 8);
    const left = build(w, 'wooden_chest', 5, 9); // rot 1 faces +X: its left is +Z
    const right = build(w, 'wooden_chest', 5, 7);
    for (let i = 0; i < 300; i++) {
      if (!getBuilding(w, feed)!.item) debug.putOnBelt(w, feed, i % 2 ? 'stone' : 'wood');
      step(w);
    }
    const total = (u: string) => chestCount(w, u, 'stone') + chestCount(w, u, 'wood');
    const [a, b, c] = [total(fwd), total(left), total(right)];
    expect(a + b + c).toBeGreaterThan(100);
    expect(Math.max(a, b, c) - Math.min(a, b, c)).toBeLessThanOrEqual(1);
    must(setFilter(w, sp, 'stone'));
    const before = [chestCount(w, fwd, 'stone'), chestCount(w, fwd, 'wood')];
    for (let i = 0; i < 200; i++) {
      if (!getBuilding(w, feed)!.item) debug.putOnBelt(w, feed, i % 2 ? 'stone' : 'wood');
      step(w);
    }
    expect(chestCount(w, fwd, 'stone')).toBeGreaterThan(before[0]!);
    expect(chestCount(w, fwd, 'wood')).toBe(before[1]); // wood only goes left / right
  });

  it('an underground belt carries items under obstacles to the matching exit', () => {
    const w = testWorld();
    const entry = build(w, 'underground_belt', 4, 8, 1);
    for (let x = 5; x <= 7; x++) build(w, 'stone_block', x, 8);
    build(w, 'underground_belt', 8, 8, 1);
    const chest = build(w, 'wooden_chest', 9, 8);
    must(debug.putOnBelt(w, entry, 'wood'));
    step(w, 10);
    expect(chestCount(w, chest, 'wood')).toBe(1);
  });

  it('a belt never pushes into a belt facing back at it', () => {
    const w = testWorld();
    const a = build(w, 'log_belt', 4, 8, 1); // +X
    build(w, 'log_belt', 5, 8, 3); // -X, facing a
    must(debug.putOnBelt(w, a, 'wood'));
    step(w, 20);
    expect(getBuilding(w, a)!.item).toBe('wood');
  });

  it('extractors push their output onto adjacent belts', () => {
    const w = testWorld({ map: ['....SS......', '....SS......', '............', '............'] });
    const q = build(w, 'stone_quarry', 4, 0);
    expect(machineInfo(w, q)!.status).toBe('idle');
    build(w, 'log_belt', 6, 0, 1);
    build(w, 'log_belt', 7, 0, 1);
    const chest = build(w, 'wooden_chest', 8, 0);
    step(w, 5 * 30);
    // 0.34 items/s for 30 s = 10.2, minus what is still on the belts
    expect(chestCount(w, chest, 'stone')).toBeGreaterThanOrEqual(8);
    expect(chestCount(w, chest, 'stone')).toBeLessThanOrEqual(10);
    expect(w.state.disc['stone']).toBe(true);
  });
});
