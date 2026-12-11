// Alliance Wars (the Roblox edition's tools/versus_test.luau "Alliance Wars" block): the pure logic
// (src/sim/alliancelogic.ts) and the flows (server/zenith-versus/allianceops.ts) against the in-memory Io (memio.ts:
// transforms run twice, map TTLs and locks on the injected clock, failure injection), plus the request layer and the
// Versus hooks (server/zenith-versus/alliance.ts) in a create / join / declare / raid / tick / finalise round trip.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as A from '../src/sim/alliancedefs';
import * as AL from '../src/sim/alliancelogic';
import type { AllianceDoc, AwardEntry, MemberPtr, RaidWar, SectorDoc, WarDoc } from '../src/sim/alliancelogic';
import { cosmeticById } from '../src/sim/versusdefs';
import { daysFromCivil, seasonBounds, seasonId } from '../src/sim/versuslogic';
import {
  allianceAward, alliancePostAward, allianceRequest, allianceRewards, allianceTagOf, allianceTick, allianceWarFor, WAR_NS,
  type AllianceCtx, type AllianceReply, type BoardViewRow, type BrowseRow, type SectorView, type StatusView, type TargetRow,
  type WarDetailView,
} from '../server/zenith-versus/alliance';
import * as Ops from '../server/zenith-versus/allianceops';
import type { Json } from '../server/zenith-versus/io';
import { memIo, type MemIo } from '../server/zenith-versus/memio';

// ------------------------------------------------------------------------------------------------ harness
const T0 = daysFromCivil(2026, 12, 10) * 86400;

/** memIo + the source test's extras: a shared clock, key-prefix update failures (failKey) and a doc write counter */
interface TestIo extends MemIo {
  failKey?: string;
  writes: number;
}

function newIo(clock: { t: number }): TestIo {
  const io = memIo(clock.t) as TestIo;
  io.clock = clock;
  io.writes = 0;
  const update = io.update;
  io.update = async (key, fn) => {
    if (io.failKey !== undefined && key.startsWith(io.failKey)) return false;
    let wrote = false;
    const ok = await update(key, (old) => {
      const v = fn(old);
      wrote = v !== undefined;
      return v;
    });
    if (ok && wrote) io.writes++;
    return ok;
  };
  return io;
}

const who = (uid: number, power = 1000): Ops.AllyMe => ({ vid: String(uid), name: `P${uid}`, power });
const docOf = (io: MemIo, key: string): AllianceDoc => io.data.docs[key] as AllianceDoc;
const ptrOf = (io: MemIo, key: string): MemberPtr | undefined => io.data.docs[key] as MemberPtr | undefined;
const warOf = (io: MemIo, key: string): WarDoc => io.data.docs[key] as WarDoc;
const tallyOf = (io: MemIo, key: string): { p: number; n: number } | undefined => io.data.map[key]?.v as { p: number; n: number } | undefined;
const lastPub = (io: MemIo): { kind?: string } => (io.published[io.published.length - 1]?.msg ?? {}) as { kind?: string };

// ------------------------------------------------------------------------------------------------ names
describe('alliance names, tags, filter', () => {
  it('squashes names and checks length, characters and a letter', () => {
    expect(AL.checkName('  Iron   Comet  Pact ')).toEqual([true, 'Iron Comet Pact']);
    expect(AL.checkName('ab')[0]).toBe(false);
    expect(AL.checkName('x'.repeat(25))[0]).toBe(false);
    expect(AL.checkName('Bad<Name>')[0]).toBe(false);
    expect(AL.checkName('123')[0]).toBe(false);
    expect(AL.checkName(42)).toEqual([false, 'Give your alliance a name']);
  });

  it('tags are 3-4 letters/numbers, upper case', () => {
    expect(AL.checkTag('ab1')).toEqual([true, 'AB1']);
    for (const bad of ['AB', 'ABCDE', 'A-B', '123']) expect(AL.checkTag(bad)[0]).toBe(false);
  });

  it('the filter verdict rejects any change', () => {
    expect(AL.filterOk('Iron Comet', 'Iron Comet')).toBe(true);
    expect(AL.filterOk('Iron Comet', 'Iron #####')).toBe(false);
    expect(AL.filterOk('Iron Comet', 'Iron comet')).toBe(false);
    expect(AL.filterOk('Iron Comet', undefined)).toBe(false);
  });

  it('the sector hash is a stable string hash', () => {
    expect(AL.hash('')).toBe(5381);
    expect(AL.hash('a')).toBe((5381 * 33 + 97) % 2147483647);
    expect(AL.hash('W1')).toBe(AL.hash('W1'));
  });
});

// ------------------------------------------------------------------------------------------------ membership
describe('alliance membership flows', () => {
  it('founds with its tag and the leader pointer; tags unique; one alliance per player', async () => {
    const T = { t: T0 };
    const io = newIo(T);
    const [okC, aidA] = await Ops.create(io, who(1), 'aA', 'Iron Comet Pact', 'ICP', 3, T.t);
    expect(okC && aidA === 'aA').toBe(true);
    expect(ptrOf(io, 'm_1')?.aid).toBe('aA');
    expect((io.data.docs.t_ICP as { aid: string }).aid).toBe('aA');
    expect((await Ops.create(io, who(2), 'aX', 'Other', 'ICP', 1, T.t))[0]).toBe(false);
    const [okDup, whyDup] = await Ops.create(io, who(1), 'aY', 'Second', 'SEC', 1, T.t);
    expect(okDup).toBe(false);
    expect(whyDup).toBe("You're already in an alliance");
    expect(io.data.docs.a_aY).toBeUndefined();

    // limits: 30 members, open joins
    for (let uid = 2; uid <= 30; uid++) await Ops.join(io, who(uid, 900 + uid), 'aA', T.t);
    expect(AL.count(docOf(io, 'a_aA').members)).toBe(30);
    const [okFull, whyFull] = await Ops.join(io, who(31), 'aA', T.t);
    expect(okFull).toBe(false);
    expect(whyFull).toBe('That alliance is full');
    expect(io.data.docs.m_31).toBeUndefined();

    // officers: at most MAX_OFFICERS; ranks for kicks; the leader leaving hands over to the senior officer
    const docA = docOf(io, 'a_aA');
    for (let uid = 2; uid <= 1 + A.MAX_OFFICERS; uid++) expect(AL.setRole(docA, '1', String(uid), 'officer')[0]).toBe(true);
    expect(AL.setRole(docA, '1', '20', 'officer')[0]).toBe(false);
    expect(AL.setRole(docA, '2', '20', 'officer')[0]).toBe(false);
    expect(AL.kick(docA, '2', '3')[0]).toBe(false);
    expect(AL.kick(docA, '2', '20')[0]).toBe(true);
    expect(docA.members['20']).toBeUndefined();
    const [okL, , gone] = AL.leave(docA, '1', T.t);
    expect(okL && !gone).toBe(true);
    expect(docA.members['2']!.role).toBe('leader');
    expect(docA.leader).toBe('2');
  });

  it('invite-only takes requests; officers let them in; a stale pointer clears itself', async () => {
    const T = { t: T0 };
    const io2 = newIo(T);
    await Ops.create(io2, who(100), 'aB', 'Glasswater League', 'GWL', 7, T.t);
    await Ops.editAlliance(io2, 'aB', (d) => AL.setOpen(d, '100', false));
    const [okR, how] = await Ops.request(io2, who(101), 'aB', T.t);
    expect(okR && how === 'requested').toBe(true);
    expect(docOf(io2, 'a_aB').requests['101']).toBeDefined();
    expect(io2.data.docs.m_101).toBeUndefined();
    expect((await Ops.accept(io2, '100', 'aB', '101', T.t))[0]).toBe(true);
    expect(ptrOf(io2, 'm_101')?.aid).toBe('aB');
    expect(docOf(io2, 'a_aB').members['101']).toBeDefined();
    expect((await Ops.accept(io2, '101', 'aB', '102', T.t))[0]).toBe(false);
    await Ops.kick(io2, '100', 'aB', '101');
    ptrOf(io2, 'm_101')!.aid = 'aB'; // as if the pointer write had failed
    const [okP, ptr] = await Ops.pointer(io2, '101');
    expect(okP).toBe(true);
    expect(ptr?.aid).toBeUndefined();
    expect(ptrOf(io2, 'm_101')?.aid).toBeUndefined();
  });

  it('disbanding frees the tag', async () => {
    const T = { t: T0 };
    const io3 = newIo(T);
    await Ops.create(io3, who(200), 'aC', 'Lone Star', 'LONE', 1, T.t);
    const [okD, , goneD] = await Ops.leave(io3, who(200), T.t);
    expect(okD && goneD).toBe(true);
    expect(docOf(io3, 'a_aC').gone).toBe(T.t);
    expect((io3.data.docs.t_LONE as { free?: boolean }).free).toBe(true);
    expect((await Ops.create(io3, who(201), 'aD', 'New Star', 'LONE', 2, T.t))[0]).toBe(true);
  });

  it('a war blocks disbanding', () => {
    const d = AL.newAlliance('aZ', 'Solo', 'SOLO', 1, 'v1', 'V', 100, T0);
    d.war = { id: 'W', side: 'A', enemy: 'x', ename: 'X', etag: 'XX', ecolor: 1, startsAt: T0, endsAt: T0 + 10 };
    expect(AL.leave(d, 'v1', T0)).toEqual([false, "Your alliance is at war: it can't disband until the war is scored", false]);
  });
});

// ------------------------------------------------------------------------------------------------ transforms run twice
/** An Io whose FIRST run of a transform on `key` sees `stale` (a retry after a concurrent write), the second the truth. */
function racy(io: TestIo, key: string, stale: Json): void {
  const update = io.update;
  const mupdate = io.mupdate;
  io.update = (k, fn) => update(k, k === key ? firstStale(fn) : fn);
  io.mupdate = (k, fn, ttl) => mupdate(k, k === key ? firstStale(fn) : fn, ttl);
  function firstStale(fn: (old: Json) => Json | undefined): (old: Json) => Json | undefined {
    let runs = 0;
    return (old) => (runs++ === 0 ? fn(AL.copy(stale)) : fn(old));
  }
}

describe('closure captures survive a transform that runs again', () => {
  it('create: a stale "tag taken" first run does not stick', async () => {
    const T = { t: T0 };
    const io = newIo(T);
    await Ops.create(io, who(9), 'aS', 'Someone Else', 'ELSE', 1, T.t); // alive: a stuck holder would read "tag taken"
    racy(io, 't_ICP', { aid: 'aS', t: 1 });
    const [ok, aid] = await Ops.create(io, who(1), 'aA', 'Iron Comet Pact', 'ICP', 3, T.t);
    expect(ok).toBe(true);
    expect(aid).toBe('aA');
  });

  it('award: a first run that saw no item does not move the tally when the item exists', async () => {
    const T = { t: T0 };
    const io = newIo(T);
    const e: AwardEntry = { war: 'W', raid: 'R', side: 'A', uid: 'v', name: 'V', pts: 50, t: T0, starts: T0 - 10, ends: T0 + 3600 };
    expect(await Ops.award(io, e, T0 + 1)).toEqual([true, 'posted']);
    racy(io, AL.itemKey('W', 'R'), undefined);
    expect(await Ops.award(io, e, T0 + 2)).toEqual([true, 'dup']);
    expect(tallyOf(io, AL.tallyKey('W', 'A'))).toEqual({ p: 50, n: 1 });
  });

  it('editAlliance: the reason comes from the run that committed', async () => {
    const T = { t: T0 };
    const io = newIo(T);
    await Ops.create(io, who(1), 'aA', 'Iron Comet Pact', 'ICP', 3, T.t);
    racy(io, 'a_aA', null); // first run: no doc
    const [ok, why] = await Ops.editAlliance(io, 'aA', (d) => AL.setOpen(d, '1', false));
    expect(ok).toBe(true);
    expect(why).toBeUndefined();
    expect(docOf(io, 'a_aA').open).toBe(false);
  });
});

// ------------------------------------------------------------------------------------------------ wars
describe('alliance wars: declare, points, flush, finalise', () => {
  const T = { t: T0 };
  const w = newIo(T);
  let war: WarDoc;
  let doc12: RaidWar | undefined;
  let e2: AwardEntry;
  let ratingA = 0;
  let ratingB = 0;
  let sid = '';

  it('declare checks: protection, rank, band, a busy target, one war at a time', async () => {
    await Ops.create(w, who(1, 1000), 'A1', 'Alpha Union', 'ALP', 1, T.t);
    await Ops.create(w, who(11, 1000), 'B1', 'Beta Accord', 'BET', 2, T.t);
    await Ops.create(w, who(21, 5000), 'C1', 'Colossus', 'COL', 3, T.t);
    await Ops.join(w, who(2, 1000), 'A1', T.t);
    await Ops.join(w, who(12, 1100), 'B1', T.t);
    await Ops.join(w, who(22, 5000), 'C1', T.t);
    const [okW, whyW] = await Ops.declare(w, { vid: '1' }, 'A1', 'B1', 'W1', T.t);
    expect(okW).toBe(false);
    expect(whyW).toContain('protected');
    T.t += 25 * 3600;
    expect((await Ops.declare(w, { vid: '2' }, 'A1', 'B1', 'W1', T.t))[0]).toBe(false);
    const [okBand, whyBand] = await Ops.declare(w, { vid: '1' }, 'A1', 'C1', 'W0', T.t);
    expect(okBand).toBe(false);
    expect(whyBand).toContain('power band');
    expect(w.data.docs.w_W0).toBeUndefined();
    w.data.locks['d:B1'] = { owner: 'someone', exp: T.t + 30 };
    expect((await Ops.declare(w, { vid: '1' }, 'A1', 'B1', 'W1', T.t))[0]).toBe(false);
    expect(w.data.docs.w_W1).toBeUndefined();
    delete w.data.locks['d:B1'];
    const r = await Ops.declare(w, { vid: '1' }, 'A1', 'B1', 'W1', T.t);
    expect(r[0]).toBe(true);
    war = r[1] as WarDoc;
    expect(docOf(w, 'a_A1').war?.id).toBe('W1');
    expect(docOf(w, 'a_B1').war?.side).toBe('B');
    expect(warOf(w, 'w_W1').state).toBe('live');
    expect(docOf(w, 'a_A1').protectUntil).toBe(0);
    expect(w.data.locks['d:A1']).toBeUndefined();
    expect(lastPub(w).kind).toBe('war');
    expect(w.published[w.published.length - 1]!.topic).toBe(Ops.TOPIC);
    expect(AL.count(war.a.roster)).toBe(2);
    expect(AL.count(war.b.roster)).toBe(2);
    await Ops.editAlliance(w, 'C1', (d) => {
      d.protectUntil = 0;
      return [true];
    });
    expect(await Ops.declare(w, { vid: '21' }, 'C1', 'A1', 'W2', T.t)).toEqual([false, 'That alliance is already at war']);
  });

  it('a declaration that fails half-way is rolled back', async () => {
    const wf = newIo(T);
    await Ops.create(wf, who(1), 'X1', 'Quarry Guild', 'QRY', 1, T.t - 30 * 3600);
    await Ops.create(wf, who(11), 'Y1', 'Yarrow', 'YAR', 1, T.t - 30 * 3600);
    await Ops.join(wf, who(2), 'X1', T.t);
    await Ops.join(wf, who(12), 'Y1', T.t);
    wf.failKey = 'a_X1';
    expect((await Ops.declare(wf, { vid: '1' }, 'X1', 'Y1', 'WF', T.t))[0]).toBe(false);
    expect(docOf(wf, 'a_Y1').war).toBeUndefined();
    expect(warOf(wf, 'w_WF').state).toBe('void');
    expect(wf.data.locks['d:X1']).toBeUndefined();
  });

  it('war raids: who scores; points by result only', () => {
    const wd = warOf(w, 'w_W1');
    doc12 = AL.raidWar(wd, '1', '12', T.t + 60, false);
    expect(doc12?.side).toBe('A');
    expect(doc12?.etag).toBe('BET');
    expect(AL.raidWar(wd, '1', '12', T.t + 60, true)).toBeUndefined();
    expect(AL.raidWar(wd, '1', '2', T.t + 60)).toBeUndefined();
    expect(AL.raidWar(wd, '1', '13', T.t + 60)).toBeUndefined();
    expect(AL.raidWar(wd, '1', '12', T.t + A.WAR_HOURS * 3600)).toBeUndefined();
    expect(AL.points('win', 3, 3)).toBe(150);
    expect(AL.points('partial', 1, 3)).toBe(33);
    expect(AL.points('partial', 2, 3, true)).toBe(33);
    expect(AL.points('fail', 0, 3)).toBe(0);
    const plain = AL.awardEntry(doc12, 'R1', '1', 'P1', 'win', 3, 3, false, T.t + 600);
    const fleetPlan = { war: doc12, fleet: { ships: 4 }, suit: true }; // however it was fought: only the result counts
    const viaFleet = AL.awardEntry(fleetPlan.war, 'R1', '1', 'P1', 'win', 3, 3, false, T.t + 600);
    expect(plain?.pts).toBe(150);
    expect(AL.copy(plain)?.pts).toBe(viaFleet?.pts);
    expect(plain?.side).toBe(viaFleet?.side);
  });

  it('award: idempotent by raid id; storage down = retry; late and bad entries are dropped', async () => {
    const plain = AL.awardEntry(doc12, 'R1', '1', 'P1', 'win', 3, 3, false, T.t + 600)!;
    expect(await Ops.award(w, plain, T.t + 601)).toEqual([true, 'posted']);
    expect(await Ops.award(w, plain, T.t + 900)).toEqual([true, 'dup']);
    expect(tallyOf(w, AL.tallyKey('W1', 'A'))).toEqual({ p: 150, n: 1 });
    w.fail.mupdate = 1; // the war map is down
    e2 = AL.awardEntry(AL.raidWar(warOf(w, 'w_W1'), '12', '1', T.t + 700), 'R2', '12', 'P12', 'partial', 2, 3, false, T.t + 700)!;
    expect((await Ops.award(w, e2, T.t + 701))[0]).toBe(false);
    expect((await Ops.award(w, e2, T.t + 760))[0]).toBe(true);
    expect((await Ops.award(w, e2, T.t + 770))[0]).toBe(true);
    expect(tallyOf(w, AL.tallyKey('W1', 'B'))?.p).toBe(67);
    const late = { ...AL.copy(e2), raid: 'R3' };
    expect(await Ops.award(w, late, war.endsAt + A.GRACE + 5)).toEqual([true, 'late']);
    expect(w.data.map[AL.itemKey('W1', 'R3')]).toBeUndefined();
    const bad = { ...AL.copy(e2), raid: 'R4', t: war.startsAt - 10 };
    expect((await Ops.award(w, bad, T.t + 800))[1]).toBe('bad');
  });

  it('flush: the war doc gets the sum, the tally is repaired, one server per war', async () => {
    delete w.data.map[AL.tallyKey('W1', 'A')]; // a lost tally increment
    const [okF, tf] = await Ops.flush(w, 'W1', 'JOB1', T.t + 900);
    expect(okF).toBe(true);
    const t = tf as AL.TallySum;
    expect(t.pts).toEqual({ A: 150, B: 67 });
    expect(warOf(w, 'w_W1').pts.A).toBe(150);
    expect(tallyOf(w, AL.tallyKey('W1', 'A'))?.p).toBe(150);
    expect((await Ops.flush(w, 'W1', 'JOB2', T.t + 950))[0]).toBe(false);
    expect(await Ops.live(w, 'W1')).toEqual([true, { A: 150, B: 67 }]);
  });

  it('finalise: waits for the grace period and the lock; a failure part-way leaves it open', async () => {
    ratingA = docOf(w, 'a_A1').rating;
    ratingB = docOf(w, 'a_B1').rating;
    expect((await Ops.finalise(w, 'W1', 'JOB1', war.endsAt + 60, seasonId))[1]).toBe('not yet');
    T.t = war.endsAt + A.GRACE + 1;
    w.data.locks['f:W1'] = { owner: 'JOB9', exp: T.t + 60 };
    expect((await Ops.finalise(w, 'W1', 'JOB1', T.t, seasonId))[1]).toBe('busy');
    delete w.data.locks['f:W1'];
    w.failKey = 's_'; // the sector write fails part-way
    expect((await Ops.finalise(w, 'W1', 'JOB1', T.t, seasonId))[0]).toBe(false);
    expect(warOf(w, 'w_W1').state).toBe('final');
    expect(warOf(w, 'w_W1').closed).toBeUndefined();
    expect(docOf(w, 'a_A1').war).toBeDefined();
    expect(docOf(w, 'a_A1').rating - ratingA).toBe(16); // Elo: equal ratings, a win = +16 / -16
    expect(docOf(w, 'a_B1').rating - ratingB).toBe(-16);
    w.failKey = undefined;
  });

  it('finalise: the retry finishes it exactly once', async () => {
    const r = await Ops.finalise(w, 'W1', 'JOB2', T.t + 60, seasonId);
    expect(r[0]).toBe(true);
    const res = r[1] as AL.WarResult;
    expect(res.winner).toBe('A');
    expect(res.pts).toEqual({ A: 150, B: 67 });
    const a1 = docOf(w, 'a_A1');
    expect(a1.rating - ratingA).toBe(16);
    expect(a1.history.length).toBe(1);
    expect(a1.record.w).toBe(1);
    expect(docOf(w, 'a_B1').record.l).toBe(1);
    expect(a1.war).toBeUndefined();
    expect(docOf(w, 'a_B1').war).toBeUndefined();
    expect(warOf(w, 'w_W1').closed).toBeDefined();
    sid = seasonId(war.endsAt);
    const sstore = Ops.seasonStore(sid);
    expect(sstore).toBe(`VS_ASeason_${sid.replace('-', '_')}`);
    expect(w.data.ordered[sstore]).toEqual({ A1: 150 + A.SEASON.win, B1: 67 });
    const sd = w.data.docs[`s_${sid}`] as SectorDoc;
    expect(AL.sectorsHeld(sd, 'A1')).toBe(1);
    expect(AL.count(sd.sectors)).toBe(1);
    expect((w.data.docs[`b_${sid}`] as AL.BoardDoc).rows.A1!.name).toBe('Alpha Union');
    const writes = w.writes;
    const again = await Ops.finalise(w, 'W1', 'JOB3', T.t + 120, seasonId);
    expect(again[0]).toBe(true);
    expect(docOf(w, 'a_A1').rating - ratingA).toBe(16);
    expect(docOf(w, 'a_A1').history.length).toBe(1);
    expect(w.writes).toBe(writes);
    expect(lastPub(w).kind).toBe('warover');
  });

  it('the same pair can fight again only after the cooldown', async () => {
    const [okCool, whyCool] = await Ops.declare(w, { vid: '11' }, 'B1', 'A1', 'W3', T.t + 3600);
    expect(okCool).toBe(false);
    expect(whyCool).toContain('recently');
    expect((await Ops.declare(w, { vid: '11' }, 'B1', 'A1', 'W3', T.t + (A.PAIR_COOLDOWN_HOURS + 1) * 3600))[0]).toBe(true);
  });

  it('season rewards: earned once per season; a lost war is not a won war', async () => {
    const [claimAt] = seasonBounds(seasonId(T.t));
    const mdoc = AL.normalize(AL.copy(docOf(w, 'a_A1')));
    const [okRw, ids] = await Ops.claimRewards(w, '1', mdoc, sid, claimAt + 40 * 86400);
    const [okRw2, ids2] = await Ops.claimRewards(w, '1', mdoc, sid, claimAt + 40 * 86400);
    expect(okRw).toBe(true);
    expect([...ids].sort()).toEqual([A.REWARDS.win, A.REWARDS.top, A.REWARDS.sector].sort());
    expect(okRw2).toBe(true);
    expect(ids2).toEqual([]);
    expect(ptrOf(w, 'm_1')?.own[A.REWARDS.win]).toBe(true);
    const [okNo, idsNo] = await Ops.claimRewards(w, '11', AL.normalize(AL.copy(docOf(w, 'a_B1'))), sid, claimAt + 40 * 86400);
    expect(okNo).toBe(true);
    expect(idsNo).not.toContain(A.REWARDS.win);
  });
});

describe('Elo, sectors, rewards data, no paid power', () => {
  it('Elo: an even draw changes nothing; an upset pays more; the sum is zero', () => {
    expect(AL.elo(1000, 1000, 0.5)).toEqual([0, 0]);
    const [up, upB] = AL.elo(1200, 1000, 1);
    const [upset] = AL.elo(1000, 1200, 1);
    expect(up).toBeGreaterThan(0);
    expect(upset).toBeGreaterThan(up);
    expect(up + upB).toBe(0);
  });

  it('sectors: claim once; the winner takes the loser\'s latest; a full galaxy holds', () => {
    const sd = AL.sectorsNorm(undefined);
    const win = { aid: 'A1', tag: 'ALP', name: 'Alpha Union', color: 1 };
    const [, i1] = AL.claimSector(sd, 'S1', win, 'B1', 24, 1);
    const [again] = AL.claimSector(sd, 'S1', win, 'B1', 24, 2);
    expect(i1).toBeDefined();
    expect(again).toBe(false);
    expect(AL.sectorsHeld(sd, 'A1')).toBe(1);
    const [, i2] = AL.claimSector(sd, 'S2', { aid: 'B1', tag: 'BET', name: 'Beta', color: 2 }, 'A1', 24, 3);
    expect(i2).toBe(i1);
    expect(AL.sectorsHeld(sd, 'A1')).toBe(0);
    expect(AL.sectorsHeld(sd, 'B1')).toBe(1);
    for (let k = 1; k <= 24; k++) sd.sectors[String(k)] ??= { aid: 'Z', t: 0, tag: 'Z', name: 'Z', color: 1, war: 'x' };
    expect(AL.claimSector(sd, 'S3', win, 'Q9', 24, 4)).toEqual([true, undefined]);
  });

  it('the reward cosmetics exist (earned, never sold)', () => {
    for (const id of [A.REWARDS.win, A.REWARDS.top, A.REWARDS.sector]) expect(cosmeticById.has(id), id).toBe(true);
  });

  it('no paid power: the alliance code imports nothing but its own modules and Versus logic', () => {
    const allowed = new Set(['./alliancedefs', './versuslogic', './versusdefs', '../../src/sim/alliancedefs',
      '../../src/sim/alliancelogic', '../../src/sim/versusdefs', '../../src/sim/versuslogic', './allianceops', './io']);
    for (const f of ['src/sim/alliancedefs.ts', 'src/sim/alliancelogic.ts', 'server/zenith-versus/allianceops.ts',
      'server/zenith-versus/alliance.ts']) {
      const src = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
      for (const m of src.matchAll(/from '([^']+)'/g)) expect(allowed.has(m[1]!), `${f} imports ${m[1]}`).toBe(true);
      expect(/products|purchase|entitlement/i.test(src), f).toBe(false);
    }
  });
});

// ------------------------------------------------------------------------------------------------ request layer
interface World {
  io: MemIo;
  ctx(vid: string, name: string, power?: number, extra?: Partial<AllianceCtx>): AllianceCtx;
}

function world(start = T0): World {
  const io = memIo(start);
  const toks = new Map<string, string>();
  const back = new Map<string, string>();
  return {
    io,
    ctx: (vid, name, power = 1000, extra = {}) => ({
      io, me: { vid, name, power },
      tok(v) {
        let t = toks.get(v);
        if (!t) {
          t = `t${(toks.size * 7919 + 13).toString(36)}`;
          toks.set(v, t);
          back.set(t, v);
        }
        return t;
      },
      untok: (t) => back.get(t),
      ...extra,
    }),
  };
}

function value<V>(r: AllianceReply): V {
  if (!r.ok) throw new Error(r.error);
  return r.value as V;
}

describe('alliance requests (server side) and Versus hooks', () => {
  it('create, join, declare, raid, tick, finalise, board, sectors, rewards', async () => {
    const W = world();
    const { io } = W;
    const ann = W.ctx('vid-ann', 'Ann');
    const bo = W.ctx('vid-bo', 'Bo', 1100);
    const cy = W.ctx('vid-cy', 'Cy');
    const dee = W.ctx('vid-dee', 'Dee');

    // create (names through the filter), browse, join
    const banned = W.ctx('vid-x', 'X', 1000, { filter: (s) => s.replace(/Bad/g, '###') });
    expect(await allianceRequest(banned, 'create', ['Bad Pact', 'BAD', 1])).toEqual({ ok: false, error: "That isn't allowed: try different words" });
    const down = W.ctx('vid-x', 'X', 1000, { filter: () => { throw new Error('offline'); } });
    expect((await allianceRequest(down, 'create', ['Good Pact', 'GDP', 1])).error).toBe("The name checker isn't reachable right now; try again");
    const st1 = value<StatusView>(await allianceRequest(ann, 'create', ['  Iron  Comet Pact', 'icp', 3]));
    expect(st1.note).toBe('Alliance [ICP] Iron Comet Pact founded');
    expect(st1.mine?.tag).toBe('ICP');
    expect(st1.mine?.leader).toBe(true);
    expect(st1.mine?.color).toBe(A.COLORS[2]);
    expect(st1.mine?.members[0]?.me).toBe(true);
    expect(st1.mine?.members[0]?.mtok).toBe(ann.tok('vid-ann'));
    expect((await allianceRequest(bo, 'create', ['Beta Accord', 'ICP', 2])).error).toBe('That tag is taken');
    value<StatusView>(await allianceRequest(bo, 'create', ['Beta Accord', 'BET', 2]));
    const browse = value<{ rows: BrowseRow[] }>(await allianceRequest(cy, 'browse', []));
    expect(browse.rows.map((r) => r.tag).sort()).toEqual(['BET', 'ICP']);
    const icp = browse.rows.find((r) => r.tag === 'ICP')!;
    const bet = browse.rows.find((r) => r.tag === 'BET')!;
    expect(icp.open && !icp.full && icp.members === 1).toBe(true);
    expect(value<StatusView>(await allianceRequest(cy, 'join', [icp.aid])).note).toBe('You joined the alliance');
    value<StatusView>(await allianceRequest(dee, 'join', [bet.aid]));
    expect(await allianceTagOf(io, 'vid-cy')).toBe('ICP');
    expect(await allianceTagOf(io, 'vid-nobody')).toBeUndefined();

    // protection, targets, declare
    expect((await allianceRequest(ann, 'declare', [bet.aid])).error).toContain('protected');
    io.clock.t += 25 * 3600;
    const tg = value<{ rows: TargetRow[]; power: number; lo: number; hi: number }>(await allianceRequest(ann, 'targets', []));
    expect(tg.power).toBe(2000);
    expect(tg.rows.map((r) => [r.tag, r.why])).toEqual([['BET', undefined]]);
    expect((await allianceRequest(cy, 'declare', [bet.aid])).error).toBe('Only the leader or an officer can declare war');
    const st2 = value<StatusView>(await allianceRequest(ann, 'declare', [bet.aid]));
    expect(st2.note).toBe(`War declared on [BET] Beta Accord: ${A.WAR_HOURS} hours, every raid counts`);
    expect(st2.mine?.war?.side).toBe('A');
    expect(st2.mine?.war?.enemy.tag).toBe('BET');
    const [, idx] = await io.dirRange(WAR_NS, 0, Number.MAX_SAFE_INTEGER, 0, 10);
    expect(idx.length).toBe(1);
    const warId = idx[0]!.key;

    // the war view: enemies with tokens (never vids), allies by name
    const wv = value<WarDetailView>(await allianceRequest(ann, 'war', []));
    expect(wv.enemies.map((e) => e.name).sort()).toEqual(['Bo', 'Dee']);
    expect(wv.enemies.every((e) => typeof e.token === 'string' && !e.token.includes('vid-'))).toBe(true);
    expect(ann.untok(wv.enemies.find((e) => e.name === 'Dee')!.token!)).toBe('vid-dee');
    expect(wv.allies).toEqual(['Ann', 'Cy']);
    expect(wv.canRaid).toBe(true);
    expect(JSON.stringify(wv)).not.toContain('vid-');

    // launch + finish hooks
    const now = io.now();
    expect(await allianceWarFor(io, 'vid-cy', 'vid-dee', now, true)).toBeUndefined();
    expect(await allianceWarFor(io, 'vid-cy', 'vid-ann', now)).toBeUndefined();
    const rw = await allianceWarFor(io, 'vid-cy', 'vid-dee', now);
    expect(rw).toMatchObject({ id: warId, side: 'A', tag: 'ICP', etag: 'BET' });
    const raid = { raidId: 'r1', atkVid: 'vid-cy', atkName: 'Cy', breached: 3, total: 3 };
    expect((await allianceAward(io, rw, raid, now + 300)).how).toBe('posted');
    expect((await allianceAward(io, rw, raid, now + 400)).how).toBe('dup');
    expect(await allianceAward(io, undefined, raid, now + 400)).toEqual({ done: true, how: 'none' });
    const back = await allianceWarFor(io, 'vid-bo', 'vid-ann', now);
    expect(back?.side).toBe('B');
    io.fail.mupdate = 1;
    const retry = await allianceAward(io, back, { raidId: 'r2', atkVid: 'vid-bo', atkName: 'Bo', breached: 1, total: 3 }, now + 500);
    expect(retry.done).toBe(false);
    expect((await alliancePostAward(io, retry.entry!, now + 560)).how).toBe('posted'); // the outbox retry

    // the timer: flush, then (after the grace) finalise
    const tick1 = await allianceTick(io, now + 600, 'srv1');
    expect(tick1.flushed).toEqual([warId]);
    expect((await allianceTick(io, now + 610, 'srv1')).flushed).toEqual([]); // spaced out
    const wv2 = value<WarDetailView>(await allianceRequest(cy, 'war', []));
    expect([wv2.us, wv2.them]).toEqual([150, 33]);
    expect(wv2.top?.us[0]).toEqual({ name: 'Cy', pts: 150, raids: 1 });
    io.clock.t = now + A.WAR_HOURS * 3600 + A.GRACE + 1;
    const tick2 = await allianceTick(io, io.now(), 'srv1');
    expect(tick2.finalised).toEqual([warId]);
    expect((await allianceTick(io, io.now() + 120, 'srv1')).finalised).toEqual([]);
    const st3 = value<StatusView>(await allianceRequest(ann, 'status', []));
    expect(st3.mine?.war).toBeUndefined();
    expect(st3.mine?.history[0]).toMatchObject({ enemy: 'Beta Accord', result: 'win', us: 150, them: 33, d: 16 });
    expect(st3.mine?.record).toEqual({ w: 1, l: 0, d: 0 });
    expect(st3.mine?.rating).toBe(1016);
    expect(st3.mine?.season.score).toBe(150 + A.SEASON.win);
    const board = value<{ season: string; rows: BoardViewRow[] }>(await allianceRequest(ann, 'board', []));
    expect(board.rows.map((r) => [r.rank, r.tag, r.score, r.me])).toEqual([[1, 'ICP', 1150, true], [2, 'BET', 33, false]]);
    const sec = value<{ n: number; cells: (SectorView | false)[]; held: number }>(await allianceRequest(cy, 'sectors', []));
    expect(sec.n).toBe(A.SECTORS);
    expect(sec.cells.length).toBe(A.SECTORS);
    expect(sec.held).toBe(1);
    expect(sec.cells.filter((c) => c && c.mine).length).toBe(1);
    const browse2 = value<{ rows: BrowseRow[] }>(await allianceRequest(dee, 'browse', []));
    expect(browse2.rows.find((r) => r.tag === 'ICP')?.atWar).toBe(false);

    // rewards: a day after the season ends
    const earlier = await allianceRewards(io, 'vid-cy');
    expect(earlier.granted).toEqual([]);
    io.clock.t = daysFromCivil(2027, 1, 3) * 86400;
    const rw1 = await allianceRewards(io, 'vid-cy');
    expect(rw1.ok).toBe(true);
    expect([...rw1.granted].sort()).toEqual([A.REWARDS.win, A.REWARDS.top, A.REWARDS.sector].sort());
    const rw2 = await allianceRewards(io, 'vid-cy');
    expect(rw2.granted).toEqual([]);
    expect(rw2.own).toEqual([...rw1.granted].sort());
    const tick3 = await allianceTick(io, io.now(), 'srv1', ['vid-dee', 'vid-ann']);
    expect(tick3.granted['vid-ann']?.length).toBe(3);
    expect(tick3.granted['vid-dee']).toEqual([A.REWARDS.top]); // lost (no win, no sector), but BET ranked 2nd with points
  });

  it('roles, kicks, invite-only requests and invites by token', async () => {
    const W = world();
    const ann = W.ctx('vid-ann', 'Ann');
    const eve = W.ctx('vid-eve', 'Eve');
    const fay = W.ctx('vid-fay', 'Fay');
    value<StatusView>(await allianceRequest(ann, 'create', ['Iron Comet Pact', 'ICP', 3]));
    const closed = value<StatusView>(await allianceRequest(ann, 'open', [false]));
    expect(closed.mine?.open).toBe(false);
    const [aid] = (await W.io.dirRange(Ops.DIR_NS, 0, Number.MAX_SAFE_INTEGER, 0, 5))[1].map((r) => r.key);
    expect(value<StatusView>(await allianceRequest(eve, 'join', [aid])).note).toBe('Request sent: an officer will let you in');
    const st = value<StatusView>(await allianceRequest(ann, 'status', []));
    expect(st.mine?.requests.map((r) => r.name)).toEqual(['Eve']);
    const mtok = st.mine!.requests[0]!.mtok;
    expect(mtok).not.toContain('vid-');
    expect((await allianceRequest(ann, 'accept', ['nonsense'])).error).toBe('Refresh and try again');
    expect(value<StatusView>(await allianceRequest(ann, 'accept', [mtok])).note).toBe('New member let in');
    expect((await allianceRequest(eve, 'kick', [ann.tok('vid-ann')])).error).toBe('Only the leader or an officer can remove members');
    value<StatusView>(await allianceRequest(ann, 'invite', [{ vid: 'vid-fay', name: 'Fay' }]));
    const fs = value<StatusView>(await allianceRequest(fay, 'status', []));
    expect(fs.invites).toEqual([{ aid, name: 'Iron Comet Pact', tag: 'ICP' }]);
    expect(value<StatusView>(await allianceRequest(fay, 'invite_ok', [aid])).mine?.count).toBe(3);
    const st2 = value<StatusView>(await allianceRequest(ann, 'role', [mtok, 'officer']));
    expect(st2.note).toBe('Role changed');
    expect(st2.mine?.members.find((m) => m.name === 'Eve')?.role).toBe('officer');
    const fayTok = st2.mine!.members.find((m) => m.name === 'Fay')!.mtok;
    expect(value<StatusView>(await allianceRequest(eve, 'kick', [fayTok])).note).toBe('Member removed');
    expect(value<StatusView>(await allianceRequest(fay, 'status', [])).mine).toBeUndefined();
    expect(value<StatusView>(await allianceRequest(ann, 'role', [mtok, 'leader'])).mine?.leader).toBe(false);
    expect(value<StatusView>(await allianceRequest(ann, 'leave', [])).note).toBe('You left the alliance');
    expect(value<StatusView>(await allianceRequest(eve, 'leave', [])).note).toBe('Your alliance has disbanded');
    expect((await W.io.dirRange(Ops.DIR_NS, 0, Number.MAX_SAFE_INTEGER, 0, 5))[1]).toEqual([]);
    expect(await allianceRequest(ann, 'nope', [])).toEqual({ ok: false, error: 'Unknown alliance request' });
    W.io.fail.get = 1;
    expect(await allianceRequest(ann, 'status', [])).toEqual({ ok: false, error: Ops.DOWN });
  });

  it('the tick finds a war through its members when the war index has no row', async () => {
    const T = { t: T0 };
    const io = newIo(T);
    await Ops.create(io, who(1), 'A1', 'Alpha Union', 'ALP', 1, T.t - 30 * 3600);
    await Ops.create(io, who(11), 'B1', 'Beta Accord', 'BET', 2, T.t - 30 * 3600);
    await Ops.join(io, who(2), 'A1', T.t);
    await Ops.join(io, who(12), 'B1', T.t);
    expect((await Ops.declare(io, { vid: '1' }, 'A1', 'B1', 'WX', T.t))[0]).toBe(true); // no index row
    expect((await allianceTick(io, T.t + 10, 'srv')).flushed).toEqual([]);
    expect((await allianceTick(io, T.t + 20, 'srv', ['12'])).flushed).toEqual(['WX']);
    T.t += A.WAR_HOURS * 3600 + A.GRACE + 1;
    expect((await allianceTick(io, T.t, 'srv', ['2'])).finalised).toEqual(['WX']);
    expect(docOf(io, 'a_A1').war).toBeUndefined();
    expect(docOf(io, 'a_A1').record).toEqual({ w: 0, l: 0, d: 1 });
  });

  it('practice tools (dev only): seed rivals, declare, sample points, finish', async () => {
    const W = world();
    const ann = W.ctx('vid-ann', 'Ann');
    const dev = W.ctx('vid-ann', 'Ann', 1000, { dev: true });
    value<StatusView>(await allianceRequest(ann, 'create', ['Alpha Union', 'ALP', 1]));
    expect((await allianceRequest(ann, 'sim', ['seed'])).error).toBe('Practice tools are for dev servers only');
    const seeded = value<StatusView>(await allianceRequest(dev, 'sim', ['seed']));
    expect(seeded.mine?.count).toBe(2);
    expect(seeded.mine?.power).toBe(2000);
    const tg = value<{ rows: TargetRow[] }>(await allianceRequest(dev, 'targets', []));
    expect(tg.rows.map((r) => [r.aid, r.tag, r.power, r.why]).sort()).toEqual([['sim1', 'ICP', 2250, undefined], ['sim2', 'GWL', 1950, undefined]]);
    value<StatusView>(await allianceRequest(dev, 'declare', ['sim1']));
    const pts = value<StatusView>(await allianceRequest(dev, 'sim', ['points']));
    expect([pts.mine?.war?.us, pts.mine?.war?.them]).toEqual([75, 120]);
    const fin = value<StatusView>(await allianceRequest(dev, 'sim', ['finish']));
    expect(fin.mine?.war).toBeUndefined();
    expect(fin.mine?.history[0]?.result).toBe('loss');
    expect((await allianceRequest(dev, 'sim', ['warp'])).error).toBe('Unknown sim action');
  });
});
