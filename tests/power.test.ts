import { describe, expect, it } from 'vitest';
import {
  assign, debug, getBuilding, insert, machineInfo, powerView, recruit, remove, setRecipe, step, stepSeconds, take,
  type World,
} from '../src/sim/index';
import { build, must, testWorld } from './helpers';

/** A Workshop (power 30, speed 0.75) making Primitive Notes (4 s) with plenty of input. */
function workshop(w: World, cx: number, cz: number): string {
  const ws = build(w, 'workshop', cx, cz);
  must(setRecipe(w, ws, 'primitive_notes'));
  debug.give(w, 'wood', 4);
  debug.give(w, 'stone', 4);
  must(insert(w, ws, null));
  return ws;
}

describe('power', () => {
  it('a machine with no network stays no_power and makes nothing', () => {
    const w = testWorld();
    const ws = workshop(w, 10, 6);
    stepSeconds(w, 20);
    const b = getBuilding(w, ws)!;
    expect(b.status).toBe('no_power');
    expect(b.prog).toBe(0);
    expect(b.out['primitive_notes']).toBeUndefined();
  });

  it('a fuelled generator linked through poles powers it at full speed; out of fuel it stops', () => {
    const w = testWorld();
    const ws = workshop(w, 16, 6); // (16..18, 6..8)
    const engine = build(w, 'steam_engine', 2, 6); // (2..4, 6..8), node reach 4 / supply 3
    build(w, 'wooden_pole', 7, 7); // reach 7, supply 2
    build(w, 'wooden_pole', 13, 7);
    stepSeconds(w, 2);
    expect(getBuilding(w, ws)!.status).toBe('no_power'); // no fuel yet
    expect(getBuilding(w, engine)!.status).toBe('no_input');

    debug.give(w, 'wood', 1);
    must(insert(w, engine, 'wood', 1));
    step(w);
    const net = powerView(w).find((n) => n.consumers.includes(ws))!;
    expect(net.generators).toEqual([engine]);
    expect(net.sat).toBe(1);
    // full speed: 4 s / 0.75 = 5.33 s per note -> 27 ticks
    const b = getBuilding(w, ws)!;
    expect(b.status).toBe('working');
    step(w, 26);
    expect(b.out['primitive_notes']).toBe(1);

    // one wood = 2000 kJ at 150 kW = 13.3 s at full load; a busy workshop is a 20% load -> about 66.7 s (333 ticks)
    let ticks = 28;
    while (getBuilding(w, engine)!.status === 'working' && ticks < 1000) {
      if ((b.inp['wood'] ?? 0) < 2) {
        debug.give(w, 'wood', 2);
        debug.give(w, 'stone', 2);
        must(insert(w, ws, null));
      }
      if ((b.out['primitive_notes'] ?? 0) >= 5) must(take(w, ws)); // never let it block
      step(w);
      ticks++;
    }
    expect(getBuilding(w, engine)!.status).toBe('no_input');
    expect(ticks).toBeGreaterThanOrEqual(330);
    expect(ticks).toBeLessThanOrEqual(340);
    step(w);
    expect(getBuilding(w, ws)!.status).toBe('no_power');
  });

  it('brown-out: generation below demand scales every consumer by gen / use', () => {
    const w = testWorld({ settings: { workers: 'optional' } });
    const crank = build(w, 'crank_generator', 2, 10); // gen 20, next to the workshop
    const ws = workshop(w, 5, 10);
    step(w, 2);
    const net = powerView(w).find((n) => n.generators.includes(crank))!;
    expect(net.use).toBe(30);
    expect(net.sat).toBeCloseTo(20 / 30);
    const before = getBuilding(w, ws)!.prog;
    step(w, 5);
    const rate = (getBuilding(w, ws)!.prog - before) / 5;
    // per tick at full power: 0.2 s x 0.75 / 4 s
    expect(rate).toBeCloseTo(((0.2 * 0.75) / 4) * (20 / 30), 6);
    expect(machineInfo(w, ws)!.power).toEqual({ need: 30, sat: 20 / 30 });
  });

  it('removing the generator cuts the network', () => {
    const w = testWorld();
    const crank = build(w, 'crank_generator', 2, 10);
    const ws = workshop(w, 5, 10);
    step(w, 3);
    expect(getBuilding(w, ws)!.status).toBe('working');
    must(remove(w, crank));
    step(w, 2);
    expect(getBuilding(w, ws)!.status).toBe('no_power');
  });

  it('workers = required: the crank needs someone assigned, and staff add their bonus', () => {
    const w = testWorld({ settings: { workers: 'required' } });
    const crank = build(w, 'crank_generator', 2, 10);
    const ws = workshop(w, 5, 10);
    step(w, 3);
    expect(getBuilding(w, crank)!.status).toBe('no_worker');
    expect(getBuilding(w, ws)!.status).toBe('no_power');
    w.state.villagers = 1;
    must(assign(w, 'villager', crank));
    step(w, 2);
    expect(getBuilding(w, crank)!.status).toBe('working');
    // a villager adds 10% output: 22 kW
    expect(powerView(w)[0]!.gen).toBeCloseTo(22);
    // a character with the power facility bonus
    const ch = w.db.data.characters.list.find((c) => c.facilities?.['power'])!;
    must(recruit(w, ch.id));
    must(assign(w, ch.id, crank));
    step(w);
    expect(powerView(w)[0]!.gen).toBeGreaterThan(22);
  });
});
