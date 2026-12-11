// Versus logic (src/sim/versuslogic.ts, the Roblox edition's Shared/VersusLogic + its tools/versus_test checks): the
// season calendar, power / score / CP, loot plans and clamped debits, the ledger transforms and the two interleavings
// of "the defender's game loads" vs "the attacker posts a result" (no item is ever created or lost), liberation
// through shields, live raids (PvP damage, liveCheck, the live settle), and the defence tuning against raiders.
import { describe, expect, it } from 'vitest';
import { buildDb } from '../src/sim/db';
import { defaultData } from '../src/sim/world';
import * as VL from '../src/sim/versuslogic';
import {
  BAND, CP, COSMETICS, GUARDS, LIMITS, LIVE, LOOT, POWER, PVP, RAID, RAID_FUEL, REWARD_TIERS, SHIELD, STRUCT, UNLOCK_CHAPTER, UPGRADES,
  cosmeticById, upgradeById,
} from '../src/sim/versusdefs';
import type { Counts, LedgerDoc, LedgerEntry } from '../src/sim/versuslogic';

const db = buildDb(defaultData);
const cats = (id: string) => db.items.get(id)?.cat;
const sum = (t: Counts | undefined) => Object.values(t ?? {}).reduce((a, b) => a + b, 0);
const dec3 = VL.daysFromCivil(2026, 12, 3) * 86400 + 3600;
const NOW = dec3;

describe('Defs/Versus: data', () => {
  it('upgrade costs, reward grants, the fuel, the unlock chapter and the raid structures all exist', () => {
    for (const u of UPGRADES) for (const item of Object.keys(u.cost)) expect(db.items.has(item), `${u.id} costs ${item}`).toBe(true);
    for (const t of REWARD_TIERS) for (const c of t.grants) expect(cosmeticById.has(c), `${t.id} grants ${c}`).toBe(true);
    expect(db.items.has(RAID_FUEL)).toBe(true);
    expect([...db.buildings.values()].some((b) => b.kind === 'storehouse')).toBe(true);
    for (const id of Object.keys(STRUCT)) if (id !== 'vault' && id !== 'core') expect(db.buildings.has(id), id).toBe(true);
    expect(db.chapters.has(UNLOCK_CHAPTER)).toBe(true);
    expect(new Set(COSMETICS.map((c) => c.id)).size).toBe(COSMETICS.length);
  });
});

describe('VersusLogic: calendar', () => {
  it('round trips civil dates, season ids and bounds', () => {
    for (const [y, m, d] of [[1970, 1, 1], [2000, 2, 29], [2026, 12, 3], [2027, 1, 1], [2100, 3, 1], [2024, 12, 31]] as const) {
      expect(VL.civilFromDays(VL.daysFromCivil(y, m, d))).toEqual([y, m, d]);
    }
    expect(VL.daysFromCivil(1970, 1, 1)).toBe(0);
    expect(VL.seasonId(dec3)).toBe('2026-12');
    const [s0, s1] = VL.seasonBounds('2026-12');
    expect(s0).toBe(VL.daysFromCivil(2026, 12, 1) * 86400);
    expect(s1).toBe(VL.daysFromCivil(2027, 1, 1) * 86400);
    expect(VL.seasonId(s1 - 1)).toBe('2026-12');
    expect(VL.seasonId(s1)).toBe('2027-01');
    expect(VL.seasonStore('2026-12')).toBe('VS_Season_2026_12');
    expect(VL.endOfDay(dec3)).toBe(VL.daysFromCivil(2026, 12, 4) * 86400);
  });
});

describe('VersusLogic: power, score, CP, bands, tiers, upgrades', () => {
  it('power formula and caps', () => {
    const techs = db.techList.map((t) => ({ arc: (t as { arc?: number }).arc }));
    let techPts = 0;
    for (const t of techs) techPts += POWER.techBase + Math.min(t.arc ?? 1, POWER.arcCap);
    const p1 = VL.power({ techs, levels: [1, 2, 3], upgrades: { turret_calibration: 2 }, suit: { tier: 3, modules: 10 } });
    expect(p1).toBe(techPts + 3 * POWER.perBuildingLvl + 2 * POWER.perUpgrade + 3 * POWER.suitTier + 10 * POWER.suitModule);
    expect(VL.power({ techs: [], levels: new Array(1000).fill(5) })).toBe(POWER.buildingCap);
    expect(VL.power({ techs: [], levels: [], upgrades: { not_an_upgrade: 50 } })).toBe(0);
  });

  it('season score, CP, bands, reward tiers', () => {
    expect(VL.seasonScore(1500, 1400, 55)).toBe(155);
    expect(VL.seasonScore(1300, 1400, 10)).toBe(10);
    expect(VL.raidCp({ result: 'win', lootPct: 20, upset: true })).toBe(CP.win + CP.upset + 10);
    expect(VL.raidCp({ result: 'partial', lootPct: 6, repeated: true })).toBe(Math.floor((CP.partial + 3) * 0.5));
    expect(VL.raidCp({ result: 'win', friend: true })).toBe(0);
    expect(VL.raidCp({ result: 'fail' })).toBe(0);
    expect(VL.band(1000)).toEqual([700, 1301]);
    const [wlo, whi] = VL.band(1000, true, 2);
    expect(wlo).toBe(Math.floor(1000 * (BAND.wideLo - 0.1)));
    expect(whi).toBe(Math.ceil(1000 * (BAND.wideHi + 0.1) + 1));
    const ids = new Set(VL.rewardTiers(7, 950).map((t) => t.id));
    expect(ids.has('top10') && ids.has('top100') && ids.has('silver') && ids.has('bronze')).toBe(true);
    expect(ids.has('champion') || ids.has('gold')).toBe(false);
  });

  it('upgrade costs, the loot cap and Vault Seals', () => {
    expect(VL.upgradeCost('turret_calibration', 0)!.superconductor_coil).toBe(12);
    expect(VL.upgradeCost('turret_calibration', 2)!.superconductor_coil).toBe(Math.ceil(12 * 1.6 ** 2));
    expect(VL.upgradeCost('turret_calibration', 10)).toBeUndefined();
    expect(Math.abs(VL.lootCap({ vault_seals: 4 }) - 0.16)).toBeLessThan(1e-9);
    expect(VL.lootCap({ vault_seals: 50 })).toBe(LOOT.minCap);
    expect(VL.lootCap({}, true)).toBe(LOOT.friendCap);
  });
});

describe('VersusLogic: loot plan and debit', () => {
  it('20%, pending subtracted, small stacks and story items skipped; debits clamp', () => {
    const story = [...db.items.values()].find((i) => i.cat === 'story')!.id;
    const store: Counts = { stone: 1000, clay_pot: 9, wood: 505, [story]: 400, not_an_item: 900 };
    const [plan, total] = VL.lootPlan(store, { wood: 5 }, 0.2, cats);
    expect(plan.stone).toBe(200);
    expect(plan.wood).toBe(100);
    expect(plan.clay_pot).toBeUndefined();
    expect(plan[story]).toBeUndefined();
    expect(plan.not_an_item).toBeUndefined();
    expect(total).toBe(300);
    const live: Counts = { stone: 150, wood: 500 };
    const [applied, planned, got] = VL.applyDebit(live, plan);
    expect(applied).toEqual({ stone: 150, wood: 100 });
    expect(live.stone).toBeUndefined();
    expect(live.wood).toBe(400);
    expect([planned, got]).toEqual([300, 250]);
  });

  it('at most maxTypes item types, the biggest first', () => {
    const store: Counts = {};
    let i = 0;
    for (const it of db.items.values()) {
      if (it.cat === 'story') continue;
      store[it.id] = 100 + i++;
      if (i > LOOT.maxTypes + 10) break;
    }
    const [plan] = VL.lootPlan(store, undefined, 0.2, cats);
    expect(Object.keys(plan).length).toBe(LOOT.maxTypes);
    const min = Math.min(...Object.values(plan));
    for (const [id, n] of Object.entries(store)) if (!(id in plan)) expect(Math.floor(n * 0.2)).toBeLessThanOrEqual(min);
  });
});

// ------------------------------------------------------------------------------------------------ ledger transforms
/** A fake store: update hands the transform a fresh copy and calls it twice (transforms must be side-effect free). */
function store() {
  const DS: Record<string, unknown> = {};
  const update = (key: string, fn: (doc: LedgerDoc) => LedgerDoc | undefined) => {
    fn(VL.normalize(VL.copy(DS[key])));
    const res = fn(VL.normalize(VL.copy(DS[key])));
    if (res !== undefined) DS[key] = VL.copy(res);
    return DS[key] as LedgerDoc;
  };
  return { DS, update };
}

function newDefenderDoc(): LedgerDoc {
  const d = VL.newDoc();
  d.card = { on: true } as LedgerDoc['card'];
  return d;
}

function run(order: 'attacker_first' | 'defender_first', defenderSpends: number, staleLive = false) {
  const { DS, update } = store();
  DS.vl_D = newDefenderDoc();
  DS.vl_A = VL.newDoc();
  const defender: Counts = { stone: 1000, wood: 500 };
  const attacker: Counts = { stone: 0, wood: 0 };
  const [planItems] = VL.lootPlan(VL.copy(defender), undefined, 0.2, cats);
  const entry: LedgerEntry = { id: 'R1:res', kind: 'result', raid: 'R1', world: 'earth', items: planItems, from: 'A', fromName: 'A', result: 'win' };
  const defenderLoad = (t: number) => {
    let got: LedgerEntry[] = [];
    update('vl_D', (doc) => {
      got = VL.claimLoad(doc, 'JD', t)[0];
      return doc;
    });
    const done = new Set<string>();
    for (const e of got) {
      if (e.kind === 'loss' || e.kind === 'loss_settle') {
        const [app] = VL.applyDebit(defender, e.items ?? {});
        done.add(e.id);
        if (e.kind === 'loss_settle') {
          update('vl_A', (doc) => {
            VL.append(doc, { id: `${e.raid}:gain`, kind: 'gain', items: app, from: 'D', fromName: 'D' });
            return doc;
          });
        }
      }
    }
    update('vl_D', (doc) => {
      VL.removeEntries(doc, done);
      return doc;
    });
  };
  const attackerPost = (t: number) => {
    let stored: LedgerEntry | undefined;
    update('vl_D', (doc) => {
      stored = VL.postResult(doc, entry, t)[0];
      return doc;
    });
    if (stored!.kind === 'loss') for (const [id, n] of Object.entries(stored!.items ?? {})) attacker[id] = (attacker[id] ?? 0) + n;
  };
  const attackerInbox = () => {
    let got: LedgerEntry[] = [];
    update('vl_A', (doc) => {
      got = VL.claimLoad(doc, 'JA', NOW)[0];
      return doc;
    });
    const done = new Set<string>();
    for (const e of got) {
      if (e.kind === 'gain') {
        for (const [id, n] of Object.entries(e.items ?? {})) attacker[id] = (attacker[id] ?? 0) + n;
        done.add(e.id);
      }
    }
    update('vl_A', (doc) => {
      VL.removeEntries(doc, done);
      return doc;
    });
  };
  let before = sum(defender) + sum(attacker);
  if (order === 'defender_first') {
    defenderLoad(staleLive ? NOW - 400 : NOW - 5);
    defender.stone = (defender.stone ?? 0) - defenderSpends;
    before -= defenderSpends;
    attackerPost(NOW);
    defenderLoad(NOW + 1);
    attackerInbox();
  } else {
    attackerPost(NOW);
    defenderLoad(NOW + 30);
    attackerInbox();
  }
  return { before, after: sum(defender) + sum(attacker), defender, attacker, doc: DS.vl_D as LedgerDoc };
}

describe('VersusLogic: the ledger', () => {
  it('B: the attacker posts, the defender loads later: conserved, the offline attacker is credited at once', () => {
    const r = run('attacker_first', 0);
    expect(r.before).toBe(r.after);
    expect([r.attacker.stone, r.attacker.wood]).toEqual([200, 100]);
    expect([r.defender.stone, r.defender.wood]).toEqual([800, 400]);
    expect(Object.keys(r.doc.pending)).toHaveLength(0);
    expect(r.doc.entries).toHaveLength(0);
  });

  it('A: the defender is online and spends during the raid: the attacker gets only what was debited', () => {
    const r = run('defender_first', 900);
    expect(r.before).toBe(r.after);
    expect([r.attacker.stone, r.attacker.wood]).toEqual([100, 100]);
    expect(r.defender.stone ?? 0).toBe(0);
  });

  it('C: a stale live claim counts as offline', () => {
    const r = run('defender_first', 0, true);
    expect(r.before).toBe(r.after);
    expect(r.attacker.stone).toBe(200);
  });

  it('post / remove are idempotent; a re-post after removal returns the first answer', () => {
    const doc = newDefenderDoc();
    const e: LedgerEntry = { id: 'X:res', kind: 'result', raid: 'X', world: 'mars', items: { stone: 10 }, from: 'B', fromName: 'B', result: 'partial' };
    const [s1, dup1] = VL.postResult(doc, e, NOW);
    const [, dup2] = VL.postResult(doc, e, NOW);
    expect([s1.kind, dup1, dup2]).toEqual(['loss', false, true]);
    expect(doc.pending.mars!.stone).toBe(10);
    VL.removeEntries(doc, new Set(['X:res']));
    VL.removeEntries(doc, new Set(['X:res']));
    expect(doc.pending.mars).toBeUndefined();
    expect(doc.shieldUntil).toBe(NOW + SHIELD.afterLoot);
    doc.live = { job: 'J', t: NOW };
    const [s3, dup3] = VL.postResult(doc, e, NOW + 5);
    expect(dup3).toBe(true);
    expect(s3.kind).toBe('loss');
    expect(s3.items!.stone).toBe(10);
    expect(doc.pending.mars).toBeUndefined();
    expect(doc.entries).toHaveLength(0);
    delete doc.live;
    const [f] = VL.postResult(doc, { id: 'Y:res', kind: 'result', raid: 'Y', from: 'C', fromName: 'C', result: 'fail' }, NOW);
    expect(f.kind).toBe('defended');
    expect(f.items).toBeUndefined();
  });

  it('raidable checks: shields, one raid at a time, 2 per target a day, 3 received a day, opt-in', () => {
    const doc = newDefenderDoc();
    expect(VL.checkRaidable(doc, NOW, '7')[0]).toBe(true);
    doc.shieldUntil = NOW + 10;
    expect(VL.checkRaidable(doc, NOW, '7')[0]).toBe(false);
    doc.shieldUntil = 0;
    VL.markLaunch(doc, 'R7', '7', NOW);
    expect(VL.checkRaidable(doc, NOW, '8')[0]).toBe(false);
    const [ok, , rep] = VL.checkRaidable(doc, NOW, '7');
    expect([ok, rep]).toEqual([true, true]);
    VL.markLaunch(doc, 'R8', '7', NOW + 1);
    expect(VL.checkRaidable(doc, NOW + 2, '7')[0]).toBe(false);
    expect(VL.checkRaidable(doc, NOW + 86400 + RAID.limit + RAID.lockPad + 10, '7')[0]).toBe(true);
    const d2 = newDefenderDoc();
    for (let i = 1; i <= LIMITS.receivedPerDay; i++) {
      VL.postResult(d2, { id: `Z${i}`, kind: 'result', raid: `Z${i}`, from: String(100 + i), fromName: 'x', result: 'fail' }, NOW);
    }
    expect(d2.shieldUntil).toBeGreaterThanOrEqual(VL.endOfDay(NOW));
    expect(VL.checkRaidable(VL.newDoc(), NOW, '1')[0]).toBe(false);
    // unmark: a launch that never started does not count
    const d3 = newDefenderDoc();
    VL.markLaunch(d3, 'Q1', '9', NOW);
    VL.unmarkLaunch(d3, 'Q1', '9', NOW);
    expect(d3.raid).toBeUndefined();
    expect(d3.recent['9']).toBeUndefined();
  });

  it('conquest and liberation', () => {
    const lordDoc = VL.newDoc();
    expect(VL.reserveVassal(lordDoc, '50', 'V', NOW)).toBe(true);
    expect(VL.reserveVassal(lordDoc, '50', 'V', NOW + 10)).toBe(false);
    VL.reserveVassal(lordDoc, '51', 'V2', NOW);
    VL.reserveVassal(lordDoc, '52', 'V3', NOW);
    expect(VL.reserveVassal(lordDoc, '53', 'V4', NOW)).toBe(false);
    const vDoc = newDefenderDoc();
    const [e] = VL.postResult(vDoc, { id: 'C1:res', kind: 'result', raid: 'C1', world: 'earth', items: {}, from: '9', fromName: 'L', result: 'win', conquer: true }, NOW);
    expect(e.conquered).toBe(true);
    expect(vDoc.lord!.id).toBe('9');
    const [e2] = VL.postResult(vDoc, { id: 'C2:res', kind: 'result', raid: 'C2', world: 'earth', items: {}, from: '10', fromName: 'M', result: 'win', conquer: true }, NOW + 9 * 3600);
    expect(e2.conquered).toBeFalsy();
    expect(vDoc.lord!.id).toBe('9');
    lordDoc.vassals['77'] = { name: 'Me', untilT: NOW + 3600 };
    const [e3] = VL.postResult(lordDoc, { id: 'L1:res', kind: 'result', raid: 'L1', world: 'earth', items: {}, from: '77', fromName: 'Me', result: 'partial' }, NOW);
    expect(e3.liberated).toBe(true);
    expect(lordDoc.vassals['77']).toBeUndefined();
  });

  it('liberation through shields and the daily cap; the 2-per-24 h limit still applies', () => {
    const lord = VL.newDoc();
    lord.card = { on: true } as LedgerDoc['card'];
    lord.vassals['77'] = { name: 'Vassal', untilT: NOW + 3600 };
    lord.vassals['78'] = { name: 'Freed', untilT: NOW - 1 };
    lord.shieldUntil = NOW + 7200;
    lord.newUntil = NOW + 3600;
    lord.raidsIn = { day: VL.dayKey(NOW), n: LIMITS.receivedPerDay };
    expect([VL.isVassal(lord, '77', NOW), VL.isVassal(lord, '78', NOW), VL.isVassal(lord, '5', NOW)]).toEqual([true, false, false]);
    expect(VL.checkRaidable(lord, NOW, '77')[0]).toBe(true);
    expect(VL.checkRaidable(lord, NOW, '5')[0]).toBe(false);
    expect(VL.checkRaidable(lord, NOW, '78')[0]).toBe(false);
    lord.raid = { id: 'X', by: '5', t: NOW - 10 };
    expect(VL.checkRaidable(lord, NOW, '77')[0]).toBe(false);
    delete lord.raid;
    VL.markLaunch(lord, 'LB1', '77', NOW - 100);
    delete lord.raid;
    VL.markLaunch(lord, 'LB2', '77', NOW - 50);
    delete lord.raid;
    expect(VL.checkRaidable(lord, NOW, '77')[0]).toBe(false);
    const [e] = VL.postResult(lord, { id: 'LB2:res', kind: 'result', raid: 'LB2', world: 'earth', items: { stone: 40 }, from: '77', fromName: 'Vassal', result: 'partial' }, NOW);
    expect(e.liberated).toBe(true);
    expect(lord.vassals['77']).toBeUndefined();
    expect(e.items!.stone).toBe(40);
  });
});

describe('VersusLogic: live raids', () => {
  it('PvP damage', () => {
    expect(VL.upgradeLvl({ strike_doctrine: 99 }, 'strike_doctrine')).toBe(upgradeById.get('strike_doctrine')!.max);
    expect(VL.upgradeLvl(undefined, 'bulwark_plating')).toBe(0);
    const base = 40;
    const plain = VL.pvpDamage(base, 'melee', 'raid', {}, {});
    expect(Math.abs(plain - base * PVP.scale * PVP.melee)).toBeLessThan(1e-6);
    expect(VL.pvpDamage(base, 'melee', 'raid', { strike_doctrine: 5 }, {})).toBeGreaterThan(plain);
    expect(VL.pvpDamage(base, 'melee', 'raid', {}, { bulwark_plating: 5 })).toBeLessThan(plain);
    expect(VL.pvpDamage(base, 'melee', 'def', {}, { turret_calibration: 5 })).toBeGreaterThan(VL.pvpDamage(base, 'melee', 'def', {}, {}));
    expect(VL.pvpDamage(base, 'melee', 'def', { strike_doctrine: 10 }, {})).toBe(VL.pvpDamage(base, 'melee', 'def', {}, {}));
    expect(VL.pvpDamage(base, 'throw', 'raid', {}, {})).toBeLessThan(plain);
    expect(VL.pvpDamage(base, 'area', 'raid', {}, {})).toBeLessThan(plain);
    expect(VL.pvpDamage(base, 'nope' as 'melee', 'raid', {}, {})).toBe(0);
    expect(VL.pvpDamage(base, 'melee', 'nobody' as 'raid', {}, {})).toBe(0);
    expect(VL.pvpDamage(0, 'melee', 'raid', {}, {})).toBe(0);
  });

  it("the defender's check of a raid plan", () => {
    const rp = { raid: 'L1', by: '7', def: '5', t0: NOW };
    const lock = { raid: 'L1', by: '7' };
    expect(VL.liveCheck(rp, lock, '5', NOW + 10)[0]).toBe(true);
    expect(VL.liveCheck(rp, lock, '6', NOW)[0]).toBe(false);
    expect(VL.liveCheck(rp, undefined, '5', NOW)[0]).toBe(false);
    expect(VL.liveCheck(rp, { raid: 'L2', by: '7' }, '5', NOW)[0]).toBe(false);
    expect(VL.liveCheck(rp, { raid: 'L1', by: '8' }, '5', NOW)[0]).toBe(false);
    expect(VL.liveCheck(rp, lock, '5', NOW + LIVE.arriveBy + 1)[0]).toBe(false);
    expect(VL.liveCheck(undefined, lock, '5', NOW)[0]).toBe(false);
    expect(LIVE.arriveBy > LIVE.lobby && LIVE.abortAfter < LIVE.arriveBy).toBe(true);
  });

  it("a live result settles on the defender's own doc: loss_settle, idempotent, conserving", () => {
    const { DS, update } = store();
    const own = newDefenderDoc();
    VL.markLaunch(own, 'L1', '7', NOW);
    VL.claimLoad(own, 'JOB_D', NOW + 590);
    DS.vl_D = own;
    DS.vl_A = VL.newDoc();
    const st: Counts = { stone: 1000, wood: 500 };
    const [planItems] = VL.lootPlan(st, undefined, 0.2, cats);
    let reserved = false;
    update('vl_A', (doc) => {
      reserved = VL.reserveVassal(doc, '5', 'Def', NOW);
      return reserved ? doc : undefined;
    });
    expect(reserved).toBe(true);
    const entry: LedgerEntry = { id: 'L1:res', kind: 'result', raid: 'L1', world: 'earth', items: planItems, from: '7', fromName: 'A', result: 'win', conquer: reserved, live: true };
    let stored: LedgerEntry | undefined;
    update('vl_D', (doc) => {
      stored = VL.postResult(doc, entry, NOW + 600)[0];
      return doc;
    });
    expect(stored!.kind).toBe('loss_settle');
    expect(stored!.conquered).toBe(true);
    expect((DS.vl_D as LedgerDoc).raid).toBeUndefined();
    expect((DS.vl_D as LedgerDoc).lord!.id).toBe('7');
    let again: LedgerEntry | undefined;
    update('vl_D', (doc) => {
      again = VL.postResult(doc, entry, NOW + 601)[0];
      return doc;
    });
    expect(again!.kind).toBe('loss_settle');
    expect((DS.vl_D as LedgerDoc).entries).toHaveLength(1);
    let got: LedgerEntry[] = [];
    update('vl_D', (doc) => {
      got = VL.claimLoad(doc, 'JOB_D', NOW + 620)[0];
      return doc;
    });
    st.stone! -= 900;
    const before = sum(st);
    const [applied, , n] = VL.applyDebit(st, got[0]!.items!);
    update('vl_A', (doc) => {
      VL.append(doc, { id: 'L1:gain', kind: 'gain', raid: 'L1', items: applied, from: '5', fromName: 'D' });
      VL.append(doc, { id: 'L1:done', kind: 'raid_done', raid: 'L1', result: 'win', settle: 'loss_settle', conquered: true, from: '5', fromName: 'D' });
      return doc;
    });
    expect(sum(st) + n).toBe(before);
    expect(n).toBeLessThanOrEqual(sum(planItems));
    expect((DS.vl_A as LedgerDoc).entries).toHaveLength(2);
    expect((DS.vl_A as LedgerDoc).vassals['5']).toBeDefined();
  });
});

describe('Defence tuning against raiders (time to kill a lone unsuited 130 hp raider)', () => {
  // Services/Raid.fire and the drones' AI: every gun fires at once, then on its cooldown; mines once; regen 1%/s
  function ttk(turrets: Record<string, number>, drones: number, mult: number): number {
    let hp = 130;
    const maxHp = 130;
    const kT = RAID.turretVsPlayer * mult;
    const kG = RAID.guardVsPlayer * mult;
    const guns: { dmg: number; cd: number; next: number }[] = [];
    for (const [id, n] of Object.entries(turrets)) {
      const tr = db.buildings.get(id)?.turret as Record<string, number | boolean> | undefined;
      expect(tr, `${id} has turret stats`).toBeDefined();
      for (let i = 0; i < n; i++) {
        guns.push({ dmg: Number(tr!.damage) * kT, cd: tr!.oneShot ? Number(tr!.rearm ?? 30) : Math.max(Number(tr!.cd ?? 1), 0.25), next: 0 });
      }
    }
    for (let i = 0; i < drones; i++) guns.push({ dmg: GUARDS.drone.damage * kG, cd: GUARDS.drone.cd, next: 0 });
    let t = 0;
    const dt = 0.05;
    while (t < 120) {
      for (const g of guns) {
        if (t >= g.next) {
          hp -= g.dmg;
          g.next = t + g.cd;
        }
      }
      if (hp <= 0) return t;
      hp = Math.min(maxHp, hp + maxHp * 0.01 * dt);
      t += dt;
    }
    return t;
  }

  it('a modest core takes 12-15 s; a heavy base still kills fast (< 4 s)', () => {
    const modest = ttk({ tesla_coil_tower: 1, coilgun_turret: 1, emp_mine: 2 }, 2, 1);
    expect(modest).toBeGreaterThanOrEqual(12);
    expect(modest).toBeLessThanOrEqual(15);
    const heavyMult = (1 + 5 * upgradeById.get('turret_calibration')!.per) * (1 + RAID.onlineBonus);
    const heavy = ttk({ tesla_coil_tower: 6, coilgun_turret: 6, sonic_emitter: 4, emp_mine: 4 }, 8, heavyMult);
    expect(heavy).toBeLessThan(4);
  });
});
