// Versus, the game's side (src/sim/versus.ts): unlock and opt-in, Stellar Upgrades from Earth's storehouse, the card
// and the defender snapshot, the raider's kit, launching (fuel + the Hangar fleet) and a refused launch, applying
// ledger entries exactly once (losses, settles, loot, results, tribute), tribute while conquered, the outbox, body
// commands while away in a raid arena, and the save (version 4).
import { describe, expect, it } from 'vitest';
import {
  apply, createWorld, debug, drainEvents, fleetState, loadFromJson, RaidSim, saveToJson, step, stepSeconds, vs, vsCard, vsKit, vsLaunchFailed, vsNow,
  vsPrepareLaunch, vsRaidEnded, vsRaidStarted, vsSnapshot, vsSync, vsView, type World,
} from '../src/sim/index';
import { vsAway } from '../src/sim/versus';
import { RAID_FUEL, SHIELD, TRIBUTE } from '../src/sim/versusdefs';
import type { LedgerEntry } from '../src/sim/versuslogic';
import { build, flat, must } from './helpers';

const NOW = 1_800_000_000;

function world(): World {
  const w = createWorld({ map: flat(60, 60), storehouse: [20, 20], settings: { story: false, storms: false } });
  w.state.combat!.creatures = [];
  w.state.story.done['sun.5'] = true;
  return w;
}

function inVersus(): World {
  const w = world();
  must(apply(w, { type: 'versus', op: 'optin', now: NOW, name: 'Ayla' }));
  return w;
}

const notes = (w: World): string[] => drainEvents(w).flatMap((e) => (e.type === 'notify' ? [e.text] : []));

describe('opting in and out', () => {
  it('needs the Sun track and an account 30 days old; the season starts with power as its base', () => {
    const w = world();
    delete w.state.story.done['sun.5'];
    expect(apply(w, { type: 'versus', op: 'optin', now: NOW, name: 'A' }).ok).toBe(false);
    w.state.story.done['sun.5'] = true;
    expect(apply(w, { type: 'versus', op: 'optin', now: NOW, name: 'A', days: 3 }).ok).toBe(false);
    must(apply(w, { type: 'versus', op: 'optin', now: NOW, name: 'Ayla' }));
    const v = vs(w);
    expect([v.on, v.entered, v.dname, v.joinedAt]).toEqual([true, true, 'Ayla', NOW]);
    expect(v.season.id).toBe('2027-01');
    expect(v.season.xp).toBe(50);
    expect(notes(w)[0]).toContain(`${SHIELD.newPlayer / 3600}-hour`);
    expect(apply(w, { type: 'versus', op: 'optin', now: NOW, name: 'Ayla' }).ok).toBe(false);
  });

  it('opting out takes 24 h, can be cancelled, and is refused while tribute flows', () => {
    const w = inVersus();
    must(apply(w, { type: 'versus', op: 'optout', now: NOW }));
    expect(vs(w).optOutAt).toBe(NOW + 24 * 3600);
    must(apply(w, { type: 'versus', op: 'optout', now: NOW, cancel: true }));
    expect(vs(w).optOutAt).toBeUndefined();
    vs(w).doc = { shieldUntil: 0, newUntil: 0, lord: { id: 'L', name: 'Lord', untilT: NOW + 3600 }, vassals: {}, raidsIn: { day: 0, n: 0 } };
    expect(apply(w, { type: 'versus', op: 'optout', now: NOW }).ok).toBe(false);
  });
});

describe('Stellar Upgrades and cosmetics', () => {
  it("are bought with items from Earth's storehouse only; the cost grows; levels count in power", () => {
    const w = inVersus();
    const p0 = vsView(w, NOW).power;
    expect(apply(w, { type: 'versus', op: 'upgrade', now: NOW, id: 'turret_calibration' }).ok).toBe(false);
    debug.addToStore(w, 'superconductor_coil', 100);
    debug.addToStore(w, 'rad_hard_chip', 100);
    must(apply(w, { type: 'versus', op: 'upgrade', now: NOW, id: 'turret_calibration' }));
    must(apply(w, { type: 'versus', op: 'upgrade', now: NOW, id: 'turret_calibration' }));
    expect(vs(w).upgrades['turret_calibration']).toBe(2);
    expect(w.state.stores['earth']!['superconductor_coil']).toBe(100 - 12 - Math.ceil(12 * 1.6));
    expect(vsView(w, NOW).power).toBe(p0 + 50);
    const row = vsView(w, NOW).upgrades.find((u) => u.id === 'turret_calibration')!;
    expect(row.lvl).toBe(2);
    expect(row.cost.find((c) => c.item === 'superconductor_coil')!.n).toBe(Math.ceil(12 * 1.6 ** 2));
  });

  it('only earned cosmetics can be equipped', () => {
    const w = inVersus();
    expect(apply(w, { type: 'versus', op: 'equip', kind: 'title', id: 'title_bronze_raider' }).ok).toBe(false);
    vs(w).cosmetics.owned['title_bronze_raider'] = true;
    must(apply(w, { type: 'versus', op: 'equip', kind: 'title', id: 'title_bronze_raider' }));
    expect(vsCard(w, NOW).title).toBe('title_bronze_raider');
    expect(apply(w, { type: 'versus', op: 'equip', kind: 'banner', id: 'title_bronze_raider' }).ok).toBe(false);
  });
});

describe('the card, the snapshot and the kit', () => {
  it('the snapshot carries the arena round the core, the home store and the power inputs', () => {
    const w = inVersus();
    build(w, 'tesla_coil_tower', 26, 20);
    build(w, 'emp_mine', 20, 26);
    debug.addToStore(w, 'stone', 500);
    const snap = vsSnapshot(w, NOW, 'Dawn');
    expect(snap.arena.buildings.some((b) => b.id === 'storehouse')).toBe(true);
    expect(snap.arena.buildings.some((b) => b.id === 'tesla_coil_tower')).toBe(true);
    expect(snap.store['stone']).toBe(500);
    expect(snap.card.def.turrets).toBe(1);
    expect(snap.card.def.mines).toBe(1);
    expect(snap.card.kname).toBe('Dawn');
    expect(snap.power).toBe(vsView(w, NOW).power);
    // the arena builds from it
    const sim = new RaidSim(w.db, {
      v: 1, id: 'X', seed: 1, live: false, attacker: { name: 'R', power: 1 }, defender: { name: 'D', kname: 'Dawn', power: 1 }, world: 'earth',
      arena: snap.arena, atkUpgrades: {}, defUpgrades: {}, online: false, atkSails: 0, raiders: [vsKit(w, 'R')], defenders: [],
    });
    expect(sim.structs.some((s) => s.id === 'tesla_coil_tower')).toBe(true);
    expect(sim.total).toBe(1);
  });

  it("the kit: health, the best weapon, the best throwable and heal in the backpack", () => {
    const w = inVersus();
    w.state.player.bag['rifle'] = 1;
    w.state.player.bag['dynamite'] = 3;
    w.state.player.bag['bomb'] = 5;
    w.state.player.bag['herbal_salve'] = 2;
    const k = vsKit(w, 'Ayla');
    expect(k.weapon.item).toBe('rifle');
    expect(k.throwable).toEqual({ item: 'dynamite', n: 3, dmg: 90, dtype: 'kinetic' });
    expect(k.heal).toEqual({ item: 'herbal_salve', n: 2, heal: 40 });
    expect(k.hpMax).toBe(100);
  });
});

describe('launching a raid', () => {
  it('fuel and the Hangar fleet leave at the launch; a refused launch puts them back untouched', () => {
    const w = inVersus();
    w.state.research.done['fleet_drop_pods'] = true;
    debug.addToStore(w, 'strike_squad', 2);
    must(apply(w, { type: 'fleetLoad', manifest: { strike_squad: 2 } }));
    expect(vsPrepareLaunch(w, 'r1', NOW, 'Rival', false).ok).toBe(false); // no fuel
    debug.addToStore(w, RAID_FUEL, 1);
    const prep = must(vsPrepareLaunch(w, 'r1', NOW, 'Rival', false));
    expect(prep.fleet!.units).toHaveLength(2);
    expect(w.state.stores['earth']![RAID_FUEL] ?? 0).toBe(0);
    expect(w.state.stores['earth']!['strike_squad'] ?? 0).toBe(0);
    expect(fleetState(w).out['r1']).toBeDefined();
    vsLaunchFailed(w, 'r1');
    expect(w.state.stores['earth']![RAID_FUEL]).toBe(1);
    expect(w.state.stores['earth']!['strike_squad']).toBe(2);
    expect(vs(w).raid).toBeUndefined();
  });

  it('a started raid counts, the body is away (no body commands), the end debits used items, books the fleet and queues the finish', () => {
    const w = inVersus();
    w.state.research.done['fleet_drop_pods'] = true;
    debug.addToStore(w, 'strike_squad', 1);
    debug.addToStore(w, RAID_FUEL, 2);
    w.state.player.bag['dynamite'] = 3;
    must(apply(w, { type: 'fleetLoad', manifest: { strike_squad: 1 } }));
    const prep = must(vsPrepareLaunch(w, 'r2', NOW, 'Rival', false));
    vsRaidStarted(w, { id: 'r2' } as never, NOW);
    expect(vs(w).launches.n).toBe(1);
    expect(vsAway(w)).toBe(true);
    expect(apply(w, { type: 'movePlayer', x: 3, z: 3 }).ok).toBe(false);
    const outcome = {
      result: 'partial' as const, reason: 'time' as const, cancelled: false, breached: 1, total: 2, structures: 3, ticks: 100, hash: 77,
      fleet: { v: 1 as const, lost: [0], hp: [] }, used: [{ side: 'raid' as const, slot: 0, items: { dynamite: 2 } }], downs: { raid: 1, def: 0 },
    };
    vsRaidEnded(w, outcome, [[0, 0, 0, 1, 1]], NOW + 300);
    expect(w.state.player.bag['dynamite']).toBe(1);
    expect(fleetState(w).out['r2']).toBeUndefined();
    expect(fleetState(w).damaged['strike_squad']).toBe(1);
    const ob = vs(w).outbox['finish:r2'];
    expect(ob && ob.kind === 'finish' && ob.claim.hash).toBe(77);
    expect(vs(w).raid).toBeUndefined();
    expect(apply(w, { type: 'movePlayer', x: 3, z: 3 }).ok).toBe(true);
    expect(prep.kit.throwable!.n).toBe(3);
  });
});

describe('the ledger: entries are applied exactly once', () => {
  const E = (e: Partial<LedgerEntry> & { id: string; kind: LedgerEntry['kind'] }): LedgerEntry => ({ from: 'X', fromName: 'Rival', ...e });

  it('a loss debits (clamped); a loss_settle also queues the settle; loot and tribute are credited; re-sent entries are not', () => {
    const w = inVersus();
    debug.addToStore(w, 'stone', 100);
    debug.addToStore(w, 'wood', 10);
    const entries = [
      E({ id: 'a:res', kind: 'loss', raid: 'a', world: 'earth', items: { stone: 30, wood: 50 }, result: 'win' }),
      E({ id: 'b:res', kind: 'loss_settle', raid: 'b', world: 'earth', items: { stone: 20 }, result: 'partial' }),
      E({ id: 'c:gain', kind: 'gain', raid: 'c', items: { clay: 7 } }),
      E({ id: 'd:t1', kind: 'tribute_in', items: { sand: 4 } }),
    ];
    const r1 = vsSync(w, NOW, entries, undefined);
    expect(r1.fresh).toHaveLength(4);
    expect(w.state.stores['earth']!['stone']).toBe(50);
    expect(w.state.stores['earth']!['wood'] ?? 0).toBe(0);
    expect(w.state.stores['earth']!['clay']).toBe(7);
    expect(w.state.stores['earth']!['sand']).toBe(4);
    const ob = vs(w).outbox['settle:b'];
    expect(ob && ob.kind === 'settle' ? [ob.items, ob.planned] : undefined).toEqual([{ stone: 20 }, 20]);
    expect(vs(w).season.cp).toBe(1);
    const r2 = vsSync(w, NOW + 60, entries, undefined);
    expect(r2.fresh).toHaveLength(0);
    expect(r2.removable).toHaveLength(4);
    expect(w.state.stores['earth']!['stone']).toBe(50);
  });

  it("raid_done: an offline loss's loot credited once, CP, wins, the live fleet home; defended adds CP", () => {
    const w = inVersus();
    w.state.research.done['fleet_drop_pods'] = true;
    debug.addToStore(w, 'strike_squad', 1);
    debug.addToStore(w, RAID_FUEL, 1);
    must(apply(w, { type: 'fleetLoad', manifest: { strike_squad: 1 } }));
    must(vsPrepareLaunch(w, 'L1', NOW, 'Rival', true));
    const done = E({ id: 'L1:done', kind: 'raid_done', raid: 'L1', result: 'win', settle: 'loss', items: { stone: 40 }, lootPct: 20, live: true,
      fleet: { v: 1, lost: [], hp: [[0, 0.5]] } });
    vsSync(w, NOW, [done, E({ id: 'Z:res', kind: 'defended', raid: 'Z' })], undefined);
    expect(w.state.stores['earth']!['stone']).toBe(40);
    expect(vs(w).season.wins).toBe(1);
    expect(vs(w).season.cp).toBe(40 + 10 + 15);
    expect(fleetState(w).out['L1']).toBeUndefined();
    expect(w.state.stores['earth']!['strike_squad']).toBe(1);
    vsSync(w, NOW, [{ ...done, id: 'L1:done2' }], undefined);
    expect(w.state.stores['earth']!['stone']).toBe(40);
  });
});

describe('tribute while conquered', () => {
  it('every 600 s of play: 10% of production, at most 2% of each stack, into the outbox', () => {
    const w = inVersus();
    vsSync(w, NOW, [], { shieldUntil: 0, newUntil: 0, lord: { id: 'L', name: 'Lord', untilT: NOW + 72 * 3600 }, vassals: {}, raidsIn: { day: 0, n: 0 } });
    debug.addToStore(w, 'stone', 10000);
    debug.addToStore(w, 'wood', 100);
    // 599 s of play, then the 600th with a known production rate (no stats publish on that tick)
    stepSeconds(w, TRIBUTE.every - 1);
    expect(vs(w).tribute.acc).toBe(TRIBUTE.every - 1);
    w.rt.stats.t = 0;
    for (let i = 0; i < w.db.hz; i++) {
      w.rt.stats.view = { prod: { stone: 120, wood: 60 }, cons: {}, power: [], machines: {} };
      step(w, 1);
    }
    const ob = Object.values(vs(w).outbox).find((o) => o.kind === 'tribute');
    expect(ob && ob.kind === 'tribute' ? ob.items : undefined).toEqual({ stone: 120, wood: 2 });
    expect(vsNow(w)).toBeGreaterThanOrEqual(NOW + TRIBUTE.every);
  });
});

describe('the save', () => {
  it('Versus state round-trips (version 4 and later)', () => {
    const w = inVersus();
    debug.addToStore(w, 'stone', 10);
    vsSync(w, NOW, [{ id: 'g', kind: 'gain', items: { stone: 1 }, from: 'x', fromName: 'X' }], undefined);
    const back = loadFromJson(saveToJson(w));
    expect(back.state.version).toBe(5);
    expect(back.state.versus).toEqual(w.state.versus);
  });
});
