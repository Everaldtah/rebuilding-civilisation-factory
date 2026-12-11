// The Versus raid (src/sim/raid.ts: the Roblox edition's Services/Raid + the Raid Fleet's raid side + the Dyson
// strikes): the arena from a snapshot, defences vs raiders, vault breaches and results, the fleet flying in the raid,
// shield domes, the swarms, live PvP and no-shows, and replay determinism (the server's verification).
import { describe, expect, it } from 'vitest';
import { buildDb } from '../src/sim/db';
import { defaultData } from '../src/sim/world';
import {
  arenaFromBuildings, botInputs, clampKit, DT, IN, RaidSim, sanitizeInput, type ArenaSnap, type RaidInput, type RaidKit, type RaidPlan,
} from '../src/sim/raid';
import { GUARDS, LIVE, RAID, STRUCT } from '../src/sim/versusdefs';

const db = buildDb(defaultData);

function kit(over: Partial<RaidKit> = {}): RaidKit {
  return clampKit(db, {
    name: 'Raider', hpMax: 130, armor: 0, resist: {}, weapon: { dmg: 55, dtype: 'kinetic', item: 'rifle' }, shield: 0, shieldRegen: 0,
    heal: { item: 'herbal_salve', n: 3, heal: 40 }, throwable: { item: 'dynamite', n: 4, dmg: 90, dtype: 'kinetic' }, ...over,
  });
}

/** A base round a core storehouse at cell (50, 50). */
function base(defs: [string, number, number][] = [], vaults = 1, extra: ArenaSnap['buildings'] = []): ArenaSnap {
  const buildings: ArenaSnap['buildings'] = [{ id: 'storehouse', x: 50, z: 50, r: 0, l: 1 }];
  for (let i = 1; i < vaults; i++) buildings.push({ id: 'storehouse', x: 50 + i * 8, z: 50, r: 0, l: 1 });
  for (const [id, x, z] of defs) buildings.push({ id, x, z, r: 0, l: 1 });
  return { v: 1, world: 'earth', buildings: [...buildings, ...extra], mechs: [], sails: 0 };
}

function plan(over: Partial<RaidPlan> = {}): RaidPlan {
  return {
    v: 1, id: 'R1', seed: 42, live: false, attacker: { name: 'A', power: 1000 }, defender: { name: 'D', kname: 'Dawn', power: 1000 },
    world: 'earth', arena: base(), atkUpgrades: {}, defUpgrades: {}, online: false, atkSails: 0, raiders: [kit()], defenders: [], ...over,
  };
}

/** Runs a raid with bots on the listed fighters (side, slot) until it ends; returns the sim. */
function runBots(p: RaidPlan, bots: [('raid' | 'def'), number][], extra?: (sim: RaidSim) => RaidInput[]): RaidSim {
  const sim = new RaidSim(db, p);
  let guard = 0;
  while (!sim.outcome && guard++ < 6000) {
    const ins: RaidInput[] = [];
    for (const [side, slot] of bots) ins.push(...botInputs(sim, side, slot));
    if (extra) ins.push(...extra(sim));
    sim.step(ins);
  }
  return sim;
}

describe('the arena from a snapshot', () => {
  it('centres on the core storehouse; vaults, defences, props, drones and mechs; Bulwark Plating', () => {
    const arena = base([['tesla_coil_tower', 44, 50], ['shield_dome_generator', 50, 44], ['watchtower', 56, 56]], 3,
      [{ id: 'watchtower', x: 44, z: 44, r: 0, l: 1, m: 1 }, { id: 'workbench', x: 40, z: 40, r: 0, l: 1 }, { id: 'storehouse', x: 200, z: 200, r: 0, l: 1 }]);
    arena.mechs = ['atlas_frame', 'pathfinder_exo', 'titan_ward', 'tidebreaker'];
    const sim = new RaidSim(db, plan({ arena, defUpgrades: { sentinel_bay: 3, bulwark_plating: 5 } }));
    const core = sim.structs.find((s) => s.kind === 'core')!;
    expect([core.x, core.z]).toEqual([0, 0]);
    expect(sim.total).toBe(3); // the far storehouse is outside the radius (and over the 3-vault cap anyway)
    expect(sim.structs.filter((s) => s.vault)).toHaveLength(3);
    expect(core.hpMax).toBe(Math.floor(STRUCT.core!.hp * 1.4));
    const towers = sim.structs.filter((s) => s.id === 'watchtower');
    expect(towers).toHaveLength(2);
    expect(towers.filter((s) => s.turret)).toHaveLength(1); // only the manned one shoots
    expect(sim.structs.find((s) => s.id === 'shield_dome_generator')!.dome!.pool).toBe(800);
    expect(sim.props.map((p) => p.id)).toEqual(['workbench']);
    expect(sim.guards.filter((g) => g.kind === 'drone')).toHaveLength(Math.min(GUARDS.drone.max, GUARDS.drone.base + 3));
    expect(sim.guards.filter((g) => g.kind === 'mech').map((g) => g.id)).toEqual(['atlas_frame', 'titan_ward']); // exos never guard; max 2
  });

  it('an empty snapshot still has a core to breach', () => {
    const sim = new RaidSim(db, plan({ arena: { v: 1, world: 'earth', buildings: [], mechs: [], sails: 0 } }));
    expect(sim.total).toBe(1);
    expect(sim.structs[0]!.kind).toBe('core');
  });

  it('arenaFromBuildings: footprint centres in cells, belts dropped, other areas dropped, manned towers flagged', () => {
    const a = arenaFromBuildings(db, 'earth', [
      { id: 'storehouse', world: 'earth', cx: 10, cz: 10, rot: 0 },
      { id: 'watchtower', world: 'earth', cx: 20, cz: 10, rot: 0, worker: 'w1' },
      { id: 'belt', world: 'earth', cx: 1, cz: 1, rot: 0 },
      { id: 'storehouse', world: 'moon', cx: 5, cz: 5, rot: 0 },
    ], ['atlas_frame'], 123.7);
    expect(a.buildings).toEqual([{ id: 'storehouse', x: 11.5, z: 11.5, r: 0, l: 1 }, { id: 'watchtower', x: 21, z: 11, r: 0, l: 1, m: 1 }]);
    expect([a.mechs, a.sails]).toEqual([['atlas_frame'], 123]);
  });
});

describe('the fight', () => {
  it('raiders hold at the pod during the approach; nothing fires before the start', () => {
    const sim = new RaidSim(db, plan({ arena: base([['tesla_coil_tower', 50, 54]]) }));
    sim.step([[0, 0, 0, IN.MOVE, 0, -8], [0, 0, 0, IN.FIRE, 1]]);
    for (let i = 0; i < (RAID.approach - 1) / DT; i++) sim.step();
    const f = sim.fighterOf('raid', 0)!;
    expect(f.z).toBeCloseTo(sim.pod[1] - 6, 5);
    expect(f.hp).toBe(f.hpMax);
    for (let i = 0; i < 20; i++) sim.step();
    expect(f.z).toBeLessThan(sim.pod[1] - 6);
  });

  it('an undefended base: the raider walks in and breaches every vault (a win)', () => {
    const sim = runBots(plan({ arena: base([], 2) }), [['raid', 0]]);
    expect(sim.outcome!.result).toBe('win');
    expect(sim.outcome!.reason).toBe('win');
    expect([sim.outcome!.breached, sim.outcome!.total]).toEqual([2, 2]);
    expect(sim.t).toBeLessThan(RAID.approach + RAID.limit);
  });

  it('a heavy base takes down a lone unsuited raider: both lives, a fail ("wiped")', () => {
    const defs: [string, number, number][] = [];
    for (let i = 0; i < 6; i++) defs.push(['tesla_coil_tower', 44 + i * 2, 44], ['coilgun_turret', 44 + i * 2, 56]);
    const sim = runBots(plan({ arena: base(defs), defUpgrades: { turret_calibration: 5, sentinel_bay: 6 }, online: true,
      raiders: [kit({ heal: undefined, throwable: undefined })] }), [['raid', 0]]);
    expect(sim.outcome!.result).toBe('fail');
    expect(sim.outcome!.reason).toBe('wiped');
    expect(sim.outcome!.downs.raid).toBe(RAID.lives);
  });

  it('the leader may retreat: the result counts the vaults breached so far', () => {
    let retreated = false;
    const sim = runBots(plan({ arena: base([], 3) }), [['raid', 0]], (s) => {
      if (!retreated && s.breached === 1) {
        retreated = true;
        return [[s.tick, 0, 0, IN.RETREAT]];
      }
      return [];
    });
    expect([sim.outcome!.result, sim.outcome!.reason, sim.outcome!.breached]).toEqual(['partial', 'retreat', 1]);
  });

  it('a shield dome soaks part of every hit on what it covers, draining its pool', () => {
    const sim = new RaidSim(db, plan({ arena: base([['shield_dome_generator', 50, 46]]) }));
    for (let i = 0; i < 3; i++) sim.step();
    const core = sim.structs.find((s) => s.kind === 'core')!;
    const dome = sim.structs.find((s) => s.dome)!;
    expect(core.domedBy).toBe(dome);
    const before = core.hp;
    sim.hitStruct(core, 100, 'kinetic');
    expect(before - core.hp).toBeCloseTo(100 * dome.shield!.mult, 6);
    expect(dome.dome!.pool).toBeCloseTo(800 - 100 * (1 - dome.shield!.mult), 6);
  });

  it("Strike Doctrine raises the raider's damage to structures", () => {
    const a = new RaidSim(db, plan());
    const b = new RaidSim(db, plan({ atkUpgrades: { strike_doctrine: 10 } }));
    const ca = a.structs[0]!;
    const cb = b.structs[0]!;
    a.hitStruct(ca, 100, 'kinetic');
    b.hitStruct(cb, 100, 'kinetic');
    expect(cb.hpMax - cb.hp).toBeCloseTo((ca.hpMax - ca.hp) * 1.6, 6);
  });

  it("the defender's Dyson sails strike raiders; the raider's attack swarm strikes defences, never vaults", () => {
    const arena = base([['tesla_coil_tower', 40, 40]]);
    arena.sails = 1000;
    const sim = new RaidSim(db, plan({ arena, atkSails: 1000 }));
    for (let i = 0; i < (RAID.approach + 1) / DT; i++) sim.step();
    const f = sim.fighterOf('raid', 0)!;
    const tesla = sim.structs.find((s) => s.id === 'tesla_coil_tower')!;
    const core = sim.structs.find((s) => s.vault)!;
    expect(f.hp).toBeLessThan(f.hpMax);
    expect(tesla.hp).toBeLessThan(tesla.hpMax);
    expect(core.hp).toBe(core.hpMax);
  });
});

describe('the raid fleet flies in the raid', () => {
  it('squads and a mech drop from the pod after the crossing and breach the vaults on their own', () => {
    const p = plan({ arena: base([['tesla_coil_tower', 46, 46]], 2), fleet: { tier: 3, units: [
      { id: 'strike_squad', hp: 1 }, { id: 'strike_squad', hp: 1 }, { id: 'strike_squad', hp: 1 }, { id: 'atlas_frame', hp: 1 },
    ] } });
    const sim = new RaidSim(db, p);
    for (let i = 0; i < (RAID.approach - 1) / DT; i++) sim.step();
    expect(sim.fleet!.sim.units).toHaveLength(0);
    let guard = 0;
    while (!sim.outcome && guard++ < 3000) sim.step();
    expect(sim.fleet!.stats.deployed).toBe(4);
    expect(sim.outcome!.result).toBe('win');
    expect(sim.outcome!.fleet).toBeDefined();
    expect(sim.outcome!.fleet!.v).toBe(1);
  });

  it('turrets and guards shoot fleet units; losses come back in the report', () => {
    const defs: [string, number, number][] = [];
    for (let i = 0; i < 6; i++) defs.push(['tesla_coil_tower', 42 + i * 3, 42], ['sonic_emitter', 42 + i * 3, 58]);
    const sim = new RaidSim(db, plan({ arena: base(defs, 1), defUpgrades: { sentinel_bay: 6, turret_calibration: 10 }, online: true,
      fleet: { tier: 1, units: [{ id: 'strike_squad', hp: 0.3 }] } }));
    let guard = 0;
    while (!sim.outcome && guard++ < 3000) sim.step();
    expect(sim.outcome!.fleet!.lost).toEqual([0]);
  });

  it('a raider takes the controls of a fleet mech and drives it', () => {
    const sim = new RaidSim(db, plan({ fleet: { tier: 2, units: [{ id: 'atlas_frame', hp: 1 }] } }));
    let guard = 0;
    while (sim.fleet!.sim.units.length === 0 && guard++ < 500) sim.step();
    const u = sim.fleet!.sim.units[0]!;
    const f = sim.fighterOf('raid', 0)!;
    // walk to the mech
    while (Math.hypot(u.x - f.x, u.z - f.z) - u.def.radius > 15 && guard++ < 1500) {
      const d = Math.hypot(u.x - f.x, u.z - f.z);
      sim.step([[sim.tick, 0, 0, IN.MOVE, Math.round(((u.x - f.x) / d) * 8), Math.round(((u.z - f.z) / d) * 8)]]);
    }
    sim.step([[sim.tick, 0, 0, IN.MOVE, 0, 0], [sim.tick, 0, 0, IN.PILOT]]);
    expect(f.pilot).toBe(u);
    expect(u.piloted).toBe(true);
    const z0 = u.z;
    sim.step([[sim.tick, 0, 0, IN.MOVE, 0, 8]]);
    sim.step();
    expect(u.z).toBeGreaterThan(z0);
    sim.step([[sim.tick, 0, 0, IN.PILOT]]);
    expect(f.pilot).toBeUndefined();
    expect(u.piloted).toBe(false);
  });
});

describe('live raids', () => {
  it('nobody arrives by arriveBy: called off (cancelled, no result)', () => {
    const sim = new RaidSim(db, plan({ live: true, defenders: [kit({ name: 'Owner' })] }));
    let guard = 0;
    while (!sim.outcome && guard++ < 2000) sim.step();
    expect(sim.outcome!.reason).toBe('noshow');
    expect(sim.outcome!.cancelled).toBe(true);
    expect(sim.t).toBeCloseTo(LIVE.arriveBy, 5);
  });

  it('the raider arrives during the window; defender and raider fight (PvP scaled); deterministic replay', () => {
    const p = plan({ live: true, seed: 7, defenders: [kit({ name: 'Owner', weapon: { dmg: 38, dtype: 'kinetic', item: 'steel_sword' } })] });
    let joined = false;
    const sim = runBots(p, [['raid', 0], ['def', 0]], (s) => {
      if (!joined && s.t >= 20) {
        joined = true;
        return [[s.tick, 0, 0, IN.JOIN]];
      }
      return [];
    });
    expect(sim.arrived).toBe(true);
    expect(sim.outcome!.cancelled).toBe(false);
    const own = sim.fighterOf('def', 0)!;
    const raider = sim.fighterOf('raid', 0)!;
    expect(own.dealt + raider.dealt).toBeGreaterThan(0);
    const again = RaidSim.replay(db, p, sim.log);
    expect(again.outcome!.hash).toBe(sim.outcome!.hash);
    expect(again.outcome!.result).toBe(sim.outcome!.result);
  });
});

describe('determinism and inputs', () => {
  it('the same plan + log replays to the same outcome and hash; a different seed or log differs', () => {
    const arena = base([['tesla_coil_tower', 44, 50], ['coilgun_turret', 56, 50], ['emp_mine', 50, 58]], 2);
    arena.sails = 400;
    const p = plan({ arena, atkSails: 300, fleet: { tier: 2, units: [{ id: 'strike_squad', hp: 1 }, { id: 'atlas_frame', hp: 0.8 }] } });
    const sim = runBots(p, [['raid', 0]]);
    const again = RaidSim.replay(db, p, JSON.parse(JSON.stringify(sim.log)) as unknown[]);
    expect(again.outcome).toEqual(sim.outcome);
    const other = RaidSim.replay(db, { ...p, seed: 43 }, sim.log);
    expect(other.outcome!.hash).not.toBe(sim.outcome!.hash);
    const idle = RaidSim.replay(db, p, []);
    expect(idle.outcome!.hash).not.toBe(sim.outcome!.hash);
  });

  it('sanitizeInput drops junk and clamps moves; clampKit caps kits', () => {
    expect(sanitizeInput([1, 0, 0, IN.MOVE, 99, -99])).toEqual([1, 0, 0, IN.MOVE, 8, -8]);
    expect(sanitizeInput([1, 2, 0, IN.MOVE])).toBeUndefined();
    expect(sanitizeInput([1, 0, 9, IN.FIRE, 1])).toBeUndefined();
    expect(sanitizeInput(['x', 0, 0, 0])).toBeUndefined();
    expect(sanitizeInput([1, 0, 0, 42])).toBeUndefined();
    const k = clampKit(db, { hpMax: 1e9, armor: 5, weapon: { dmg: 1e9 }, throwable: { item: 'stone', n: 5 }, heal: { item: 'rifle', n: 2, heal: 50 } });
    expect(k.hpMax).toBeLessThanOrEqual(db.data.config.START_HP * 8);
    expect(k.armor).toBe(0.9);
    expect(k.weapon.dmg).toBeLessThanOrEqual(150 * 3);
    expect(k.throwable).toBeUndefined();
    expect(k.heal).toBeUndefined();
  });
});
