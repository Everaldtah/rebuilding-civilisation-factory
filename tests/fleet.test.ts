// The raid fleet (src/sim/fleet.ts: Defs/Fleet, FleetLogic, Services/Fleet, Services/FleetSim) and the Dawnhold
// Colossus piloted (mechs.ts: the solo stand-in, the Solar Lance, the Weak-Point Scan).
import { describe, expect, it } from 'vitest';
import {
  apply, createWorld, debug, deserialize, disembark, drainEvents, embark, fleetRepairCost, fleetReport, fleetState, fleetStock, fleetTier,
  fleetUnit, fleetView, FleetRun, hangarOf, serialize, settleHome, step, stepSeconds, type FleetEnv, type FleetFrame, type FleetTarget,
  type World,
} from '../src/sim/index';
import {
  alive, canDeploy, deployCap, hitUnit, matchOut, readReport, restore, sanitize, simAdd, simNew, take, validate, wire,
} from '../src/sim/fleet';
import { build, flat, must } from './helpers';

function world(...techs: string[]): World {
  const w = createWorld({ map: flat(60, 60), storehouse: [2, 2], settings: { story: false, storms: false } });
  w.state.combat!.creatures = [];
  for (const t of techs) w.state.research.done[t] = true;
  w.rt.modsDirty = true;
  return w;
}

const T1 = 'fleet_drop_pods';
const T2 = 'fleet_heavy_lift';
const T3 = 'fleet_titan_lift';
const notes = (w: World): string[] => drainEvents(w).flatMap((e) => (e.type === 'notify' ? [e.text] : []));

describe('Defs/Fleet: units and tiers', () => {
  it('a Strike Squad is five bots sharing 1400 hp; mechs and the Colossus take 80% of their machine', () => {
    const w = world();
    const sq = fleetUnit(w, 'strike_squad')!;
    expect([sq.cls, sq.cp, sq.hp, sq.armor, sq.bots, sq.speed, sq.range, sq.dmg]).toEqual(['squad', 2, 1400, 0.15, 5, 16, 45, 24]);
    const atlas = fleetUnit(w, 'atlas_frame')!;
    expect([atlas.name, atlas.cls, atlas.cp, atlas.hp, atlas.armor]).toEqual(['Atlas Frame', 'mech', 4, 2400, 0.35]);
    expect(fleetUnit(w, 'tidebreaker')!.hp).toBe(4800);
    const col = fleetUnit(w, 'kingdom_colossus')!;
    expect([col.name, col.cls, col.cp, col.minTier, col.hp, col.armor, col.h]).toEqual(['Dawnhold Colossus', 'colossus', 12, 3, 16000, 0.5, 22]);
  });

  it('the rocket tier is the best fleet tech done: 4, 8, 12 Command Points; no tech, no fleet', () => {
    const w = world();
    expect(fleetTier(w)).toEqual({ tier: 0, cp: 0 });
    expect(apply(w, { type: 'fleetLoad', manifest: { strike_squad: 1 } })).toEqual({ ok: false, error: 'Research Orbital Drop Pods to fly a fleet' });
    w.state.research.done[T1] = true;
    expect([fleetTier(w).tier, fleetTier(w).cp]).toEqual([1, 4]);
    w.state.research.done[T2] = true;
    expect([fleetTier(w).tier, fleetTier(w).cp]).toEqual([2, 8]);
    w.state.research.done[T3] = true;
    const v = fleetView(w);
    expect([v.tier, v.cp, v.tierName, v.next]).toEqual([3, 12, 'Titan Lifter', undefined]);
  });
});

describe('FleetLogic: loadouts, stock and the way home', () => {
  it('validate: CP, the mech and Colossus caps, the Colossus tier, unknown units, per-kind cap, stock', () => {
    const w = world();
    expect(validate(w, { strike_squad: 3 }, undefined, 1)).toEqual({ clean: { strike_squad: 2 }, cp: 4, n: 2, notes: ['over the 4 CP of your rocket'] });
    expect(validate(w, { atlas_frame: 1, titan_ward: 1, tidebreaker: 1 }, undefined, 3)).toEqual({
      clean: { titan_ward: 1, tidebreaker: 1 }, cp: 8, n: 2, notes: ['at most 2 mechs per raid'],
    });
    expect(validate(w, { kingdom_colossus: 1 }, undefined, 2).notes).toEqual(['Dawnhold Colossus needs fleet tier 3']);
    expect(validate(w, { kingdom_colossus: 2 }, undefined, 3)).toEqual({ clean: { kingdom_colossus: 1 }, cp: 12, n: 1, notes: ['one Colossus per raid'] });
    const r = validate(w, { strike_squad: 50, foo: 1 }, undefined, 3);
    expect(r.notes).toEqual(['unknown unit foo', 'over the 12 CP of your rocket']);
    expect(r.clean).toEqual({ strike_squad: 6 });
    const stock = { strike_squad: { store: 1, hangar: 0, total: 1 } };
    expect(validate(w, { strike_squad: 2 }, stock as never, 2)).toEqual({ clean: { strike_squad: 1 }, cp: 2, n: 1, notes: ['only 1 Strike Squad ready'] });
  });

  it("load saves the plan clamped to the tier (notes say why); the Hangar's ready count follows stock", () => {
    const w = world(T1, T2);
    const v = must(apply(w, { type: 'fleetLoad', manifest: { strike_squad: 2, atlas_frame: 1, kingdom_colossus: 1 } })) as ReturnType<typeof fleetView>;
    expect(v.loadout).toEqual({ atlas_frame: 1, strike_squad: 2 });
    expect(v.notes).toEqual(['Dawnhold Colossus needs fleet tier 3']);
    expect([v.used, v.count]).toEqual([0, 0]); // nothing built yet
    debug.addToStore(w, 'strike_squad', 1);
    const v2 = fleetView(w);
    expect([v2.ready, v2.used, v2.count]).toEqual([{ strike_squad: 1 }, 2, 1]);
    expect(v2.units.find((u) => u.id === 'strike_squad')!.store).toBe(1);
    expect(v2.liveCap).toEqual({ cp: 5, entities: 14, mechs: 1, colossus: 1, share: 1 });
    expect(apply(w, { type: 'fleetLoad', manifest: 'all' as never })).toEqual({ ok: false, error: 'Bad loadout' });
    must(apply(w, { type: 'fleetSeen' }));
    expect(fleetState(w).seen).toBe(true);
  });

  it('stock counts the store and ready docked mechs; take empties the store first, then the fullest hangar entries', () => {
    const w = world(T1, T2);
    const bay = build(w, 'mech_bay', 10, 10);
    debug.addToStore(w, 'strike_squad', 2);
    hangarOf(w, bay).push({ id: 'atlas_frame', hp: 0.7, world: 'earth' }, { id: 'atlas_frame', hp: 0.9, world: 'earth', damaged: true },
      { id: 'atlas_frame', hp: 1, world: 'earth', out: 'v9' }, { id: 'atlas_frame', hp: 0.4, world: 'earth' });
    const st = fleetStock(w);
    expect(st['strike_squad']).toEqual({ store: 2, hangar: 0, total: 2 });
    expect(st['atlas_frame']).toEqual({ store: 0, hangar: 2, total: 2 });
    const units = take(w, { atlas_frame: 1, strike_squad: 2 });
    expect(units).toEqual([
      { id: 'atlas_frame', src: 'hangar', bay, world: 'earth', hp: 0.7 },
      { id: 'strike_squad', src: 'store', hp: 1 },
      { id: 'strike_squad', src: 'store', hp: 1 },
    ]);
    expect(w.state.stores['earth']!['strike_squad'] ?? 0).toBe(0);
    expect(hangarOf(w, bay).map((e) => e.hp)).toEqual([0.9, 1, 0.4]);
    // home: the second unit (a squad) was destroyed, the Atlas came back at half integrity
    const back = restore(w, units, new Set([1]), new Map([[0, 0.5]]));
    expect(back).toEqual({ back: 2, gone: 1 });
    expect(fleetState(w).damaged).toEqual({ strike_squad: 1 });
    expect(hangarOf(w, bay).at(-1)).toEqual({ id: 'atlas_frame', hp: 0.5, world: 'earth' });
    expect(w.state.stores['earth']!['strike_squad']).toBe(1);
  });

  it('a destroyed unit is repaired for a quarter of its recipe (no kits) from Earth\'s store, back in the store', () => {
    const w = world(T1);
    const cost = fleetRepairCost(w, 'strike_squad');
    expect(cost).toEqual({ battery: 4, carbon_fiber: 2, coil_slug: 10, integrated_circuit: 3, magnet: 3, nickel_steel: 8 });
    expect(apply(w, { type: 'fleetRepair', unit: 'strike_squad' })).toEqual({ ok: false, error: 'Nothing to repair' });
    expect(apply(w, { type: 'fleetRepair', unit: 'nope' })).toEqual({ ok: false, error: 'Unknown unit' });
    fleetState(w).damaged['strike_squad'] = 1;
    expect(apply(w, { type: 'fleetRepair', unit: 'strike_squad' })).toEqual({ ok: false, error: "Needs 4 Battery in Earth's storehouse" });
    for (const [item, n] of Object.entries(cost)) debug.addToStore(w, item, n);
    drainEvents(w);
    must(apply(w, { type: 'fleetRepair', unit: 'strike_squad' }));
    expect(fleetState(w).damaged).toEqual({});
    expect(w.state.stores['earth']!['strike_squad']).toBe(1);
    expect(w.state.stores['earth']!['battery'] ?? 0).toBe(0);
    expect(notes(w)).toContain("Strike Squad repaired: back in Earth's storehouse.");
  });

  it('embark takes the loadout out with a ticket; settleHome brings it back once; an unreported raid is recalled', () => {
    const w = world(T1, T2);
    debug.addToStore(w, 'strike_squad', 3);
    must(apply(w, { type: 'fleetLoad', manifest: { strike_squad: 3 } }));
    const ticket = embark(w, 'r1')!;
    expect(ticket.units).toEqual([{ id: 'strike_squad', hp: 1 }, { id: 'strike_squad', hp: 1 }, { id: 'strike_squad', hp: 1 }]);
    expect(sanitize(w, ticket).units?.length).toBe(3);
    expect(sanitize(w, { ...ticket, tier: 1 }).why).toBe("over the tier's CP");
    expect(sanitize(w, wire([{ id: 'kingdom_colossus' }], 2, 0)).why).toBe('tier too low');
    expect(matchOut(ticket.units, fleetState(w).out['r1'])).toBe(true);
    expect(w.state.stores['earth']!['strike_squad'] ?? 0).toBe(0);
    expect(fleetView(w).out).toBe(1);
    drainEvents(w);
    expect(settleHome(w, 'r1', fleetReport(new Set([2]), new Map([[0, 0.4]])))).toBe(true);
    expect(notes(w)).toEqual(['Your raid fleet is home: 2 back, 1 destroyed. Repair them in the Hangar (Versus).']);
    expect(settleHome(w, 'r1', undefined)).toBe(false);
    expect([w.state.stores['earth']!['strike_squad'], fleetState(w).damaged['strike_squad']]).toEqual([2, 1]);
    // the launch failed: everything back, untouched, without a word
    embark(w, 'r2');
    disembark(w, 'r2');
    expect(w.state.stores['earth']!['strike_squad']).toBe(2);
    expect(notes(w)).toEqual([]);
    // a raid that never reports: home intact after RECALL_AFTER (upkeep once a minute)
    embark(w, 'r3');
    expect(fleetState(w).out['r3']).toBeDefined();
    fleetState(w).out['r3']!.t = w.state.tick / w.db.hz - 7200;
    stepSeconds(w, 60);
    expect(fleetState(w).out['r3']).toBeUndefined();
    expect(w.state.stores['earth']!['strike_squad']).toBe(2);
    // nothing loaded that is ready: the raid flies without a fleet
    w.state.stores['earth']!['strike_squad'] = 0;
    expect(embark(w, 'r4')).toBeUndefined();
    expect(notes(w)).toContain('Your Hangar loadout has nothing ready to fly: the raid launches without a fleet.');
  });

  it('reports are small and safe: bad indexes are dropped, hp is clamped', () => {
    const rep = fleetReport(new Set([3, 1]), new Map([[0, 0.5], [1, 0.2], [2, 1], [4, 0.01]]));
    expect(rep).toEqual({ v: 1, lost: [1, 3], hp: [[0, 0.5], [4, 0.05]] });
    const r = readReport({ v: 1, lost: [1, 9, -1, 1.5], hp: [[0, 3], [7, 0.5]] }, 5);
    expect([...r.lost]).toEqual([1]);
    expect([...r.hp]).toEqual([[0, 1]]);
    expect(readReport({ v: 2, lost: [1] }, 5).lost.size).toBe(0);
  });

  it('the fleet saves and loads with the world', () => {
    const w = world(T1, T2);
    debug.addToStore(w, 'strike_squad', 2);
    must(apply(w, { type: 'fleetLoad', manifest: { strike_squad: 2 } }));
    embark(w, 'r1');
    fleetState(w).damaged['atlas_frame'] = 2;
    const b = deserialize(serialize(w));
    expect(b.state.space!.fleet).toEqual(w.state.space!.fleet);
    expect(settleHome(b, 'r1')).toBe(true);
    expect(b.state.stores['earth']!['strike_squad']).toBe(2);
  });
});

describe('FleetSim: a raid arena', () => {
  it('counters, armour and EMP stuns by class; a squad fires with the bots it has left', () => {
    const w = world();
    const sim = simNew();
    const sq = simAdd(w, sim, 'strike_squad', 0, 0);
    const col = simAdd(w, sim, 'kingdom_colossus', 100, 0);
    expect(hitUnit(sim, sq, 100, 'energy').dealt).toBeCloseTo(100 * 1.8 * 0.85, 9);
    expect(hitUnit(sim, col, 100, 'kinetic').dealt).toBeCloseTo(100 * 2.0 * 0.5, 9);
    hitUnit(sim, sq, 1, 'emp');
    hitUnit(sim, col, 1, 'emp');
    expect([sq.stunUntil, col.stunUntil]).toEqual([4, 1]);
    sq.hp = sq.hpMax * 0.5;
    expect(alive(sq)).toBe(0.6);
    expect(alive(col)).toBe(1);
  });

  it('deploy caps: an empty deck takes anything; a live raid gets 60%; a governor at its limit takes nothing', () => {
    const w = world();
    const col = fleetUnit(w, 'kingdom_colossus')!;
    const sq = fleetUnit(w, 'strike_squad')!;
    const none = { n: 0, cp: 0, mechs: 0, colossus: 0 };
    expect(deployCap(0, true, 12)).toEqual({ cp: 8, entities: 14, mechs: 1, colossus: 1, share: 1 });
    expect(canDeploy(deployCap(0, true, 12), none, col)).toBe(true);
    expect(canDeploy(deployCap(0, false, 12), { n: 1, cp: 12, mechs: 0, colossus: 1 }, sq)).toBe(false);
    expect(deployCap(3, false, 12)).toEqual({ cp: 0, entities: 0, mechs: 0, colossus: 0, share: 0 });
    expect(canDeploy(deployCap(3, false, 12), none, sq)).toBe(false);
  });

  /** A synthetic arena: the vault at the origin, a turret on the way, one guard; the pod 560 studs north. */
  function arena(w: World, units: { id: string; hp: number }[], tier: number) {
    let t = 0;
    const vault: FleetTarget = { key: 'vault', kind: 'vault', x: 0, z: 0, r: 20, alive: true };
    const turret: FleetTarget = { key: 't1', kind: 'turret', x: 60, z: 260, r: 6, alive: true };
    const frame: FleetFrame = {
      ready: true, targets: [vault, turret], vaults: [vault],
      guards: [{ key: 'g1', kind: 'guard', x: 0, z: 200, r: 3, alive: true, range: 60, cd: 1, dmg: 50, dtype: 'energy' }],
    };
    const hits: Record<string, number> = {};
    const env: FleetEnv = {
      now: () => t, level: () => 0, world: () => frame,
      shoot: (tg, n) => {
        hits[tg.key] = (hits[tg.key] ?? 0) + n;
      },
    };
    const run = new FleetRun(w, env, 'raid', units, { tier, startAt: 0 });
    const tick = (secs: number) => {
      for (let i = 0; i < Math.round(secs / 0.2); i++) {
        t += 0.2;
        run.step(0.2);
      }
    };
    return { run, hits, tick, turret, vault };
  }

  it('drops one unit every 3 s, the first queued that fits; units march on the vault, the guard shoots back', () => {
    const w = world();
    const units = [{ id: 'atlas_frame', hp: 1 }, { id: 'titan_ward', hp: 0.5 }, { id: 'strike_squad', hp: 1 }, { id: 'strike_squad', hp: 1 }];
    const { run, hits, tick, turret } = arena(w, units, 2);
    tick(0.2);
    expect(run.counts()).toMatchObject({ n: 1, queued: 3 });
    tick(3);
    expect(run.counts()).toMatchObject({ n: 2, cp: 8, mechs: 2, queued: 2 });
    expect(run.deployed.get(1)!.hp).toBe(fleetUnit(w, 'titan_ward')!.hp * 0.5);
    tick(6);
    expect(run.counts().queued).toBe(2); // 8 CP down: the squads wait
    // the Atlas falls: its CP frees up and a squad drops
    run.hurt(run.deployed.get(0)!, 1e6, 'kinetic');
    tick(3.2);
    expect(run.lost.has(0)).toBe(true);
    expect(run.counts()).toMatchObject({ n: 2, cp: 6, queued: 1 });
    tick(60);
    expect(hits['t1'] ?? 0).toBeGreaterThan(0); // the turret on the way is a target
    turret.alive = false;
    tick(90);
    expect(hits['vault'] ?? 0).toBeGreaterThan(0);
    const hurt = [...run.deployed.values()].some((u) => u.hp < u.hpMax);
    expect(hurt).toBe(true); // the guard shot units walking past
  });

  it('a raider pilots a mech (the AI lets go of it); released wrecked it is lost; the report books survivors\' hp', () => {
    const w = world();
    const { run, tick } = arena(w, [{ id: 'atlas_frame', hp: 1 }, { id: 'strike_squad', hp: 1 }, { id: 'tidebreaker', hp: 1 }], 2);
    tick(6.2);
    const atlas = run.deployed.get(0)!;
    const sq = run.deployed.get(1)!;
    expect(run.pilot(sq)).toBe(false); // squads are not piloted
    expect(run.pilot(atlas)).toBe(true);
    const at = [atlas.x, atlas.z];
    tick(5);
    expect([atlas.x, atlas.z]).toEqual(at);
    run.release(atlas, 0);
    tick(0.2);
    expect(run.lost.has(0)).toBe(true);
    run.hurt(sq, 300, 'kinetic');
    const rep = run.finish();
    expect(rep.lost).toEqual([0]);
    expect(rep.hp.map((e) => e[0])).toContain(1);
    expect(run.finish()).toBe(rep);
    expect(run.sim.units.length).toBe(0);
  });

  it('the same fleet fights the same way every time', () => {
    const go = () => {
      const w = world();
      const { run, hits, tick } = arena(w, [{ id: 'strike_squad', hp: 1 }, { id: 'strike_squad', hp: 1 }, { id: 'atlas_frame', hp: 1 }], 2);
      tick(80);
      return JSON.stringify([run.sim.units.map((u) => [u.x, u.z, u.hp]), hits, run.finish()]);
    };
    expect(go()).toBe(go());
  });
});

describe('the Dawnhold Colossus, piloted alone', () => {
  function colossus(): { w: World; v: NonNullable<World['state']['combat']>['vehicles'][number] } {
    const w = world();
    const bay = build(w, 'mech_bay', 10, 10);
    debug.addToStore(w, 'kingdom_colossus', 1);
    debug.addToStore(w, 'coil_slug', 1000);
    w.state.player.x = 14;
    w.state.player.z = 20;
    const vid = must(apply(w, { type: 'deploy', bay, vehicle: 'kingdom_colossus' }) as never) as string;
    const v = w.state.combat!.vehicles.find((x) => x.vid === vid)!;
    w.state.player.x = v.x + 1;
    w.state.player.z = v.z;
    must(apply(w, { type: 'board', vid }));
    stepSeconds(w, 5);
    return { w, v };
  }

  function target(w: World, x: number, z: number) {
    const id = must(debug.spawn(w, 'raider', x, z));
    const c = w.state.combat!.creatures.find((k) => k.id === id)!;
    c.hp = 100000;
    return c;
  }

  it('its own seat at full damage; the gunner\'s, engineer\'s and scientist\'s stations at half (the solo stand-in)', () => {
    const { w, v } = colossus();
    const r = target(w, v.x + 12, v.z);
    must(apply(w, { type: 'fire', weapon: 'main_cannon', x: r.x, z: r.z }));
    expect(100000 - r.hp).toBe(260 * 0.5);
    // the Titan Step lands 13 studs ahead and hits everything within 24 of it
    r.x = v.x + 4;
    const hp = r.hp;
    must(apply(w, { type: 'fire', weapon: 'colossus_stomp', x: r.x, z: r.z }));
    expect(hp - r.hp).toBe(200);
  });

  it('the Solar Lance needs the Sun or the Dyson swarm online; the Weak-Point Scan adds 50% for 15 s', () => {
    const { w, v } = colossus();
    const r = target(w, v.x + 12, v.z);
    expect(apply(w, { type: 'fire', weapon: 'solar_lance', x: r.x, z: r.z })).toEqual({ ok: false, error: 'The Solar Lance needs the Sun or the Dyson swarm online' });
    w.state.story.flags['dyson_online'] = true;
    must(apply(w, { type: 'fire', weapon: 'solar_lance', x: r.x, z: r.z }));
    expect(100000 - r.hp).toBe(900 * 0.5);
    must(apply(w, { type: 'mechAbility', id: 'scan' }));
    expect(apply(w, { type: 'mechAbility', id: 'scan' })).toEqual({ ok: false, error: 'Cooling down' });
    const hp = r.hp;
    must(apply(w, { type: 'fire', weapon: 'main_cannon', x: r.x, z: r.z }));
    expect(hp - r.hp).toBeCloseTo(260 * 0.5 * 1.5, 9);
    stepSeconds(w, 16);
    const hp2 = r.hp;
    must(apply(w, { type: 'fire', weapon: 'main_cannon', x: r.x, z: r.z }));
    expect(hp2 - r.hp).toBe(130);
    step(w);
  });
});
