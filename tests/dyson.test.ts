// Space part 2, the endgame (Services/Dyson, Factory.stepLab allWorlds, Services/Observatory): the swarm's split, its
// collectors counted from every store, Power Receivers on the energy beam, defence strikes, the logistics beam, Swarm
// Builder and Sentinel Bots, completion; the Convergence Lab drawing kits from another world's store; the
// Observatory's rival systems; save / load.
import { describe, expect, it } from 'vitest';
import {
  apply, createWorld, debug, dysonView, enterArea, galaxy, loadFromJson, mapOf, ops, receiverGen, saveToJson, scope, stepSeconds, storeCount,
  SIM_NAMES, type World,
} from '../src/sim/index';
import { must } from './helpers';

function world(combat = false): World {
  return createWorld({ seed: 5, settings: { story: false, storms: false, combat } });
}

function spot(w: World, id: string, from: [number, number]): [number, number] {
  const d = w.db.buildings.get(id)!;
  const M = mapOf(w)!;
  for (let r = 0; r < 70; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const cx = Math.floor(from[0] + dx);
        const cz = Math.floor(from[1] + dz);
        let free = true;
        for (let z = cz; z < cz + d.size[1] && free; z++) {
          for (let x = cx; x < cx + d.size[0] && free; x++) {
            if (x < 0 || z < 0 || x >= M.width || z >= M.height) free = false;
            else if ((M.tileTypes[M.tiles[z * M.width + x]!] ?? '').startsWith('water')) free = false;
            else if (w.rt.grid.has(z * M.width + x)) free = false;
          }
        }
        if (free) return [cx, cz];
      }
    }
  }
  throw new Error(`no spot for ${id}`);
}

function put(w: World, id: string, at?: [number, number]): string {
  const [cx, cz] = at ?? spot(w, id, [w.state.player.x, w.state.player.z]);
  debug.give(w, id, 1);
  return must(apply(w, { type: 'place', id, cx, cz, rot: 0 })) as string;
}

describe('the swarm', () => {
  it('counts swarm units in every store, and splits them by the allocation (steps of 5, summing to 100)', () => {
    const w = world();
    debug.addToStore(w, 'swarm_unit', 100, 'earth');
    debug.addToStore(w, 'swarm_unit', 50, 'mercury');
    debug.addToStore(w, 'swarm_unit', 10, 'moon');
    let v = dysonView(w);
    expect(v.units).toBe(160);
    expect(v.max).toBe(4000);
    expect(v.alloc).toEqual({ energy: 60, defense: 20, logistics: 20 });
    expect([v.energy, v.defense, v.logistics]).toEqual([96, 32, 32]);
    expect(v.complete).toBe(false);
    expect(apply(w, { type: 'dysonAlloc', energy: 52, defense: 28, logistics: 20 })).toEqual({ ok: false, error: 'Steps of 5, from 0 to 100' });
    expect(apply(w, { type: 'dysonAlloc', energy: -5, defense: 55, logistics: 50 })).toEqual({ ok: false, error: 'Steps of 5, from 0 to 100' });
    expect(apply(w, { type: 'dysonAlloc', energy: 50, defense: 30, logistics: 30 })).toEqual({ ok: false, error: 'The three must add up to 100' });
    expect(apply(w, { type: 'dysonAlloc', energy: Number.NaN, defense: 0, logistics: 0 })).toEqual({ ok: false, error: 'Three percentages' });
    must(apply(w, { type: 'dysonAlloc', energy: 10, defense: 45, logistics: 45 }));
    v = dysonView(w);
    expect(v.alloc).toEqual({ energy: 10, defense: 45, logistics: 45 });
    expect([v.energy, v.defense, v.logistics]).toEqual([16, 72, 72]);
    // Sentinel Bots: 10 defence sails each, up to 100 bots
    debug.addToStore(w, 'dyson_defence_bot', 150, 'mars');
    expect(dysonView(w).defense).toBe(72 + 1000);
    expect(dysonView(w).sentinels).toBe(100);
  });

  it('Power Receivers give 25% of their rating plus a share of 40 kW per energy sail, up to the rating', () => {
    const w = world();
    const a = put(w, 'power_receiver');
    const ra = w.state.buildings.find((b) => b.uid === a)!;
    expect(receiverGen(w, ra)).toBe(5000);
    stepSeconds(w, 1);
    const net = w.rt.nets.find((n) => n.gens.includes(ra))!;
    expect(net.gen).toBe(5000);
    debug.addToStore(w, 'swarm_unit', 500, 'earth'); // 300 energy sails = 12,000 kW
    stepSeconds(w, 1);
    expect(net.gen).toBe(17000);
    debug.addToStore(w, 'swarm_unit', 500, 'earth'); // 600 sails = 24,000 kW: capped at the rating
    stepSeconds(w, 1);
    expect(w.rt.nets.find((n) => n.gens.includes(ra))!.gen).toBe(20000);
    put(w, 'power_receiver'); // two receivers share the beam
    stepSeconds(w, 1);
    expect(receiverGen(w, ra)).toBe(17000);
    const v = dysonView(w);
    expect([v.receivers, v.beamKW, v.perReceiver, v.receiverKW]).toEqual([2, 24000, 12000, 17000]);
  });

  it('defence sails strike up to 3 raiders or Grey Tide units every 5 s for 12 + 0.03 x sails', () => {
    const w = world(true);
    debug.addToStore(w, 'swarm_unit', 1000, 'earth'); // 200 defence sails: 18 damage
    const p = w.state.player;
    const ids = [0, 1, 2, 3].map((k) => must(debug.spawn(w, 'raider', p.x + 30 + k * 2, p.z + 30)));
    const hp0 = new Map(w.state.combat!.creatures.filter((c) => ids.includes(c.id)).map((c) => [c.id, c.hp]));
    const lost = () => w.state.combat!.creatures.filter((c) => ids.includes(c.id)).reduce((s, c) => s + (hp0.get(c.id)! - c.hp), 0);
    stepSeconds(w, 1);
    expect(lost()).toBeCloseTo(3 * 18, 5);
    expect(dysonView(w).strike).toBe(18);
    stepSeconds(w, 4);
    expect(lost()).toBeCloseTo(3 * 18, 5);
    stepSeconds(w, 1);
    expect(lost()).toBeCloseTo(6 * 18, 5);
    // wildlife is never struck
    const deer = must(debug.spawn(w, 'deer', p.x - 20, p.z - 20));
    const dhp = w.state.combat!.creatures.find((c) => c.id === deer)!.hp;
    stepSeconds(w, 10);
    expect(w.state.combat!.creatures.find((c) => c.id === deer)?.hp ?? dhp).toBe(dhp);
  });

  it('the logistics sails beam up to sails / 5 items every 5 s for the requests', () => {
    const w = world();
    enterArea(w, 'mars');
    enterArea(w, 'earth');
    debug.addToStore(w, 'swarm_unit', 1000, 'earth'); // 200 logistics sails: 40 items a round
    debug.addToStore(w, 'wood', 1000, 'earth');
    ops(w).requests = { mars: { wood: 100 } }; // no Orbital Dispatch: only the swarm serves it
    stepSeconds(w, 4);
    expect(storeCount(w, 'mars', 'wood')).toBe(0);
    stepSeconds(w, 1);
    expect(storeCount(w, 'mars', 'wood')).toBe(40);
    stepSeconds(w, 10);
    expect(storeCount(w, 'mars', 'wood')).toBe(100);
    stepSeconds(w, 10);
    expect(storeCount(w, 'mars', 'wood')).toBe(100);
    expect(storeCount(w, 'earth', 'wood')).toBe(900);
    expect(dysonView(w).moved).toBe(100);
  });

  it('Swarm Builder Bots set one collector each every 10 s from any store (up to 50 bots, a full swarm at most)', () => {
    const w = world();
    debug.addToStore(w, 'dyson_builder_bot', 3, 'earth');
    debug.addToStore(w, 'dyson_collector', 2, 'mars');
    debug.addToStore(w, 'dyson_collector', 10, 'moon');
    stepSeconds(w, 9);
    expect(dysonView(w).units).toBe(0);
    stepSeconds(w, 1);
    expect(dysonView(w).units).toBe(3);
    expect(storeCount(w, 'earth', 'swarm_unit')).toBe(3);
    expect(storeCount(w, 'mars', 'dyson_collector')).toBe(0);
    expect(storeCount(w, 'moon', 'dyson_collector')).toBe(9);
    expect(dysonView(w).built).toBe(3);
    debug.addToStore(w, 'dyson_builder_bot', 100, 'earth');
    expect(dysonView(w).builders).toBe(50);
    debug.addToStore(w, 'swarm_unit', 3996, 'earth'); // one place left
    stepSeconds(w, 10);
    expect(dysonView(w).units).toBe(4000);
    expect(storeCount(w, 'moon', 'dyson_collector')).toBe(8);
  });

  it('is complete with The Dyson Swarm (flag dyson_complete)', () => {
    const w = world();
    debug.addToStore(w, 'swarm_unit', 4000, 'earth');
    expect(dysonView(w).pct).toBe(1);
    expect(dysonView(w).complete).toBe(false);
    debug.research(w, 'dyson_completion');
    expect(dysonView(w).complete).toBe(true);
  });

  it('save / load continues identically (alloc, accumulators, the strike clock)', () => {
    const w = world(true);
    debug.addToStore(w, 'swarm_unit', 800, 'earth');
    debug.addToStore(w, 'dyson_builder_bot', 2, 'earth');
    debug.addToStore(w, 'dyson_collector', 30, 'earth');
    must(apply(w, { type: 'dysonAlloc', energy: 40, defense: 40, logistics: 20 }));
    const p = w.state.player;
    must(debug.spawn(w, 'raider', p.x + 30, p.z + 30));
    stepSeconds(w, 7);
    const b = loadFromJson(saveToJson(w));
    stepSeconds(w, 33);
    stepSeconds(b, 33);
    expect(JSON.stringify(b.state)).toBe(JSON.stringify(w.state));
    expect(b.state.space!.dyson!.alloc).toEqual({ energy: 40, defense: 40, logistics: 20 });
  });
});

describe('the Convergence Lab (allWorlds)', () => {
  it('draws science kits from another world\'s store', () => {
    const w = world();
    enterArea(w, 'pluto');
    const [cx, cz] = spot(w, 'convergence_lab', [w.state.player.x, w.state.player.z]);
    const uid = put(w, 'convergence_lab', [cx, cz]);
    w.state.research.current = 'stone_tools'; // one primitive_notes a unit
    debug.addToStore(w, 'primitive_notes', 5, 'earth');
    stepSeconds(w, 1);
    const lab = w.state.buildings.find((b) => b.uid === uid)!;
    expect(lab.loaded).toBe(true);
    expect(storeCount(w, 'earth', 'primitive_notes')).toBe(4);
    // a lab that isn't allWorlds stays on its own world's store
    const bench = put(w, 'research_bench');
    stepSeconds(w, 1);
    expect(w.state.buildings.find((b) => b.uid === bench)!.status).toBe('no_input');
  });
});

describe('the Observatory', () => {
  it('lists twelve rival systems and mine, most powerful first, the same every time; a scope shows a base outline', () => {
    const w = world();
    put(w, 'workbench');
    debug.research(w, 'stone_tools');
    const g = galaxy(w);
    expect(g.rows).toHaveLength(SIM_NAMES.length + 1);
    expect(g.rows.filter((r) => r.mine)).toHaveLength(1);
    for (let i = 1; i < g.rows.length; i++) expect(g.rows[i - 1]!.power).toBeGreaterThanOrEqual(g.rows[i]!.power);
    expect(g.rows.filter((r) => r.online && !r.mine).map((r) => r.kname)).toEqual(['Cinder Reach']);
    expect(JSON.stringify(galaxy(loadFromJson(saveToJson(w))))).toBe(JSON.stringify(g));
    const mine = must(scope(w, 'me'));
    expect(mine.world).toBe('earth');
    expect(mine.buildings.length).toBe(w.state.buildings.length);
    expect(mine.players).toHaveLength(1);
    const r1 = must(scope(w, 'sys1'));
    expect(r1.kname).toBe('Cinder Reach');
    expect(r1.name).toBe('Commander Cinder');
    expect(r1.buildings.length).toBeLessThanOrEqual(w.state.buildings.length);
    expect(scope(w, 'sys99')).toEqual({ ok: false, error: 'Pick a system from the galaxy map again' });
    must(apply(w, { type: 'obsPrivacy', on: true }));
    expect(galaxy(w).private).toBe(true);
  });
});
