// The Versus service (server/zenith-versus/versus.ts over the in-memory Io): sessions and vids, sync (the snapshot
// check, the card, the ledger round), the galaxy (bands, signed tokens), scouting, launching (limits, the plan from
// the stored snapshot, the kit and fleet clamped), finishing (the replay is the result; loot from the stored store;
// both ledgers settle once), loss_settle -> gain, conquest -> tribute, live raids over the relay (accept, inputs,
// disputes, no-shows), abandoned raids, the season board and rewards, and the HTTP surface on 127.0.0.1.
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, describe, expect, it } from 'vitest';
import { apply, botInputs, createWorld, RaidSim, vsKit, vsSnapshot, vsSync, type World } from '../src/sim/index';
import { buildDb } from '../src/sim/db';
import { defaultData } from '../src/sim/world';
import { IN, type RaidInput, type RaidPlan } from '../src/sim/raid';
import { BAND, LIMITS, LIVE, RAID, SHIELD, upgradeById } from '../src/sim/versusdefs';
import type { LedgerDoc } from '../src/sim/versuslogic';
import * as VL from '../src/sim/versuslogic';
import { memIo, type MemIo } from '../server/zenith-versus/memio';
import { checkSnapshot, tokenFor, untoken, upkeep, VersusService, vidOf, type RaidRecord, type Reply } from '../server/zenith-versus/versus';
import { createVersusHandler, devAuth, devToken } from '../server/zenith-versus/http';
import { allianceHooks } from '../server/zenith-versus/hooks';
import { httpTransport, VersusClient } from '../src/net/versus';
import { build, flat, must } from './helpers';

const db = buildDb(defaultData);
const SECRET = 'test-secret';
const T0 = 1_800_000_000;

function world(defences = true): World {
  const w = createWorld({ map: flat(60, 60), storehouse: [20, 20], settings: { story: false, storms: false } });
  w.state.combat!.creatures = [];
  w.state.story.done['sun.5'] = true;
  if (defences) {
    build(w, 'tesla_coil_tower', 26, 20);
    build(w, 'emp_mine', 20, 26);
  }
  const st = w.state.stores['earth']!;
  st['stone'] = 500;
  st['wood'] = 300;
  st['clay'] = 200;
  st['transfer_rocket'] = 5;
  must(apply(w, { type: 'versus', op: 'optin', now: T0, name: 'X' }));
  return w;
}

function svc(io: MemIo, name: string, ageDays = 365, friends: string[] = []): VersusService {
  return new VersusService({ io, db, secret: SECRET, account: { uid: `u:${name}`, name, ageDays, friends }, alliance: allianceHooks });
}

function val<T>(r: Reply): T {
  if (!r.ok) throw new Error(`expected ok, got: ${r.error}`);
  return r.value as T;
}

async function syncIn(s: VersusService, w: World, extra: Record<string, unknown> = {}) {
  const now = Math.floor(s.io.now());
  const snap = vsSnapshot(w, now);
  return val<{ entries: VL.LedgerEntry[]; doc: VL.LedgerDoc; power: number; incoming: { raid: string }[]; snapshot?: string }>(
    await s.sync({ job: `g:${s.ctx.account.name}`, on: true, card: snap.card, snapshot: snap, ...extra }));
}

async function doc(io: MemIo, s: VersusService): Promise<LedgerDoc> {
  return VL.normalize(VL.copy((await io.get(`l_${s.vid}`))[1]));
}

/** Two players in Versus, past the new-player shield, synced; A's token for B. */
async function pair() {
  const io = memIo(T0);
  const A = svc(io, 'Ayla');
  const B = svc(io, 'Bren');
  const wa = world();
  const wb = world();
  await syncIn(A, wa);
  await syncIn(B, wb);
  io.clock.t += SHIELD.newPlayer + 60;
  await syncIn(A, wa);
  await syncIn(B, wb);
  const found = val<{ targets: { tok: string; card: { name: string }; raidable: boolean }[] }>(await A.browse({}));
  const tok = found.targets.find((t) => t.card.name === 'Bren')!.tok;
  return { io, A, B, wa, wb, tok };
}

/** Plays a raid with the raider bot (the attacker's machine); returns the log and the outcome. */
function playAsync(plan: RaidPlan, retreatAt?: number): { log: RaidInput[]; sim: RaidSim } {
  const sim = new RaidSim(db, plan);
  let guard = 0;
  while (!sim.outcome && guard++ < 8000) {
    const ins = retreatAt !== undefined && sim.tick >= retreatAt ? [[sim.tick, 0, 0, IN.RETREAT] as RaidInput] : botInputs(sim, 'raid', 0);
    sim.step(ins);
  }
  return { log: sim.log as RaidInput[], sim };
}

describe('ids, tokens and the snapshot check', () => {
  it('vids are stable and opaque; galaxy tokens are signed, per viewer and expire', () => {
    expect(vidOf(SECRET, 'u:1')).toBe(vidOf(SECRET, 'u:1'));
    expect(vidOf(SECRET, 'u:1')).not.toContain('u:1');
    expect(vidOf('other', 'u:1')).not.toBe(vidOf(SECRET, 'u:1'));
    const tok = tokenFor(SECRET, 'va', 'vb', T0);
    expect(untoken(SECRET, 'va', tok, T0 + 10)).toBe('vb');
    expect(untoken(SECRET, 'vc', tok, T0 + 10)).toBeUndefined();
    expect(untoken(SECRET, 'va', tok, T0 + 901)).toBeUndefined();
    expect(untoken('wrong', 'va', tok, T0)).toBeUndefined();
    const [body, sig] = tok.split('.');
    expect(untoken(SECRET, 'va', `${body}x.${sig}`, T0)).toBeUndefined();
  });

  it('accepts a real snapshot (power computed here) and refuses forged ones', () => {
    const w = world();
    const snap = vsSnapshot(w, T0);
    const [okSnap, why] = checkSnapshot(db, snap, T0);
    expect(why).toBeUndefined();
    expect(okSnap!.power).toBe(snap.power);
    expect(okSnap!.snap.store['stone']).toBe(500);
    expect(checkSnapshot(db, { ...snap, chapters: [] }, T0)[1]).toContain('Sun');
    expect(checkSnapshot(db, { ...snap, techs: ['no_such_tech'] }, T0)[1]).toContain('unknown tech');
    expect(checkSnapshot(db, { ...snap, levels: [99] }, T0)[1]).toBe('bad building level');
    const bad = JSON.parse(JSON.stringify(snap)) as typeof snap;
    bad.arena.buildings.push({ id: 'death_star', x: 1, z: 1, r: 0, l: 1 });
    expect(checkSnapshot(db, bad, T0)[1]).toBe('unknown building');
    // a lying power is ignored; levels over a building's max are clamped; unknown upgrades dropped
    const [p2] = checkSnapshot(db, { ...snap, power: 1e9, upgrades: { turret_calibration: 99, x: 3 } }, T0);
    expect(p2!.power).toBeLessThan(1e9);
    expect(p2!.snap.upgrades).toEqual({ turret_calibration: upgradeById.get('turret_calibration')!.max });
    // research out of order
    const tech = [...db.techs.values()].find((t) => (t.pre ?? []).length > 0)!;
    expect(checkSnapshot(db, { ...snap, techs: [tech.id] }, T0)[1]).toContain('before');
  });
});

describe('session, sync and the galaxy', () => {
  it('the first sync puts the card in the galaxy with the new-player shield; entries come back with the doc', async () => {
    const io = memIo(T0);
    const A = svc(io, 'Ayla');
    const s = val<{ vid: string; ageOk: boolean; season: { id: string } }>(await A.session());
    expect(s.vid).toBe(A.vid);
    expect(s.ageOk).toBe(true);
    const w = world();
    const r = await syncIn(A, w);
    expect(r.power).toBe(vsSnapshot(w, T0).power);
    expect(r.doc.newUntil).toBe(T0 + SHIELD.newPlayer);
    expect(io.data.dirs['vs']![A.vid]).toBeTruthy();
    // a second sync within the second is rate limited
    expect((await A.sync({ job: 'g', on: true })).ok).toBe(false);
  });

  it('a young account never shows as raidable; browse finds rivals in band with tokens, never vids', async () => {
    const { io, A, tok } = await pair();
    expect(tok).toBeTruthy();
    const young = svc(io, 'Newbie', 3);
    await syncIn(young, world());
    io.clock.t += 10;
    const list = val<{ targets: { card: { name: string; on: boolean } }[] }>(await A.browse({}));
    expect(JSON.stringify(list)).not.toContain(young.vid);
    expect(list.targets.some((t) => t.card.name === 'Newbie' && t.card.on)).toBe(false);
  });

  it('every system in the power band can be found: with more rivals than one search shows, searches differ', async () => {
    const { io, A } = await pair();
    const names = Array.from({ length: 40 }, (_, i) => `Rival${i}`);
    for (const n of names) await syncIn(svc(io, n), world());
    const seen = new Set<string>();
    for (let i = 0; i < 30; i++) {
      io.clock.t += LIMITS.browseCd;
      const { targets } = val<{ targets: { card: { name: string } }[] }>(await A.browse({}));
      expect(targets.length).toBe(BAND.candidates + 4);
      for (const t of targets) seen.add(t.card.name);
    }
    expect(seen.has('Ayla')).toBe(false);
    for (const n of ['Bren', ...names]) expect(seen.has(n), n).toBe(true);
  });

  it('a search lists raidable systems first, and always the lord, however far its power is', async () => {
    const { io, A, B } = await pair();
    for (let i = 0; i < 20; i++) await syncIn(svc(io, `Rival${i}`), world()); // shielded newcomers: not raidable
    const t = io.now();
    await io.update(`l_${A.vid}`, (d) => ({ ...(d as object), lord: { id: B.vid, name: 'Bren', t, untilT: t + 70 * 3600 } }));
    await io.update(`l_${B.vid}`, (d) => ({ ...(d as object), vassals: { [A.vid]: { name: 'Ayla', untilT: t + 70 * 3600 } } }));
    await io.dirPut('vs', B.vid, 1e6, io.data.dirs['vs']![B.vid]!.v, 3600);
    for (let i = 0; i < 5; i++) {
      io.clock.t += LIMITS.browseCd;
      const { targets } = val<{ targets: { card: { name: string }; raidable: boolean; vassal: boolean; revenge: boolean }[] }>(await A.browse({}));
      expect(targets[0]).toMatchObject({ card: { name: 'Bren' }, raidable: true, vassal: true, revenge: false });
      expect(targets.slice(1).some((x) => x.raidable)).toBe(false);
    }
  });

  it('scouting shows defences and a loot estimate (never the store itself)', async () => {
    const { A, tok } = await pair();
    const sc = val<{ defences: Record<string, number>; lootEstimate: number; vaults: number }>(await A.scout({ tok }));
    expect(sc.defences['tesla_coil_tower']).toBe(1);
    expect(sc.lootEstimate).toBeGreaterThan(0);
    expect(sc.vaults).toBe(1);
    expect(JSON.stringify(sc)).not.toContain('"stone"');
    expect((await A.scout({ tok: 'nope' })).ok).toBe(false);
  });
});

describe('launch', () => {
  it('builds the plan from the stored snapshot; clamps the kit; refuses self, unknown and over-limit launches', async () => {
    const { io, A, B, tok } = await pair();
    const kit = { ...vsKit(world(), 'Ayla'), hpMax: 1e9, weapon: { dmg: 1e9, dtype: 'kinetic' } };
    const r = val<{ plan: RaidPlan; live: boolean }>(await A.launch({ tok, raid: 'raidAAAA01', kit, sails: 99999 }));
    expect(r.plan.raiders[0]!.hpMax).toBeLessThan(1e6);
    expect(r.plan.raiders[0]!.weapon.dmg).toBeLessThan(1e6);
    expect(r.plan.atkSails).toBe(0);
    expect(r.plan.arena.buildings.some((b) => b.id === 'tesla_coil_tower')).toBe(true);
    expect(r.plan.attacker.name).toBe('Ayla');
    // the same id answers with the same plan (a retry); another player's id is refused
    const again = val<{ plan: RaidPlan }>(await A.launch({ tok, raid: 'raidAAAA01', kit, sails: 0 }));
    expect(again.plan.seed).toBe(r.plan.seed);
    expect((await svc(io, 'Cato').launch({ tok, raid: 'raidAAAA01', kit, sails: 0 })).ok).toBe(false);
    // the target is locked for someone else
    const C = svc(io, 'Cato');
    const wc = world();
    await syncIn(C, wc);
    void B;
    const ctoks = val<{ targets: { tok: string; card: { name: string }; raidable: boolean; why: string | null }[] }>(await C.browse({}));
    const cb = ctoks.targets.find((t) => t.card.name === 'Bren')!;
    expect(cb.raidable).toBe(false);
    expect(cb.why).toContain('Someone else');
    // self
    const selfTok = tokenFor(SECRET, A.vid, A.vid, io.now());
    expect((await A.launch({ tok: selfTok, raid: 'raidSELF0001', kit, sails: 0 })).ok).toBe(false);
  });

  it('counts launches a day on the service', async () => {
    const io = memIo(T0);
    const A = svc(io, 'Ayla');
    const wa = world();
    await syncIn(A, wa);
    const rivals: { s: VersusService; w: World }[] = [];
    for (let i = 0; i < LIMITS.launchesPerDay + 1; i++) {
      const s = svc(io, `R${i}`);
      const w = world();
      await syncIn(s, w);
      rivals.push({ s, w });
    }
    io.clock.t += SHIELD.newPlayer + 60;
    for (const r of rivals) await syncIn(r.s, r.w);
    let launched = 0;
    let last: Reply | undefined;
    for (const r of rivals) {
      const tok = tokenFor(SECRET, A.vid, r.s.vid, io.now());
      last = await A.launch({ tok, raid: `raidLIM${launched}x${r.s.ctx.account.name}`, kit: vsKit(wa, 'Ayla'), sails: 0 });
      if (last.ok) launched++;
    }
    expect(launched).toBe(LIMITS.launchesPerDay);
    expect(last!.ok).toBe(false);
  });
});

describe('finish: the replay is the result', () => {
  it('a win: loot from the stored store to the defender (offline: loss) and the raid_done (with items) to the attacker; once', async () => {
    const { io, A, B, wa, tok } = await pair();
    const kit = { ...vsKit(wa, 'Ayla'), hpMax: 400, weapon: { dmg: 60, dtype: 'kinetic' } };
    const { plan } = val<{ plan: RaidPlan }>(await A.launch({ tok, raid: 'raidWIN00001', kit: clampOk(kit), sails: 0 }));
    // Bren goes offline (live claim expires)
    io.clock.t += LIMITS.liveFresh + 5;
    const { log, sim } = playAsync(plan);
    expect(sim.outcome!.result).not.toBe('fail');
    const fin = val<{ status: string; outcome: { result: string; hash: number }; loot: Record<string, number>; settled: { kind: string } }>(
      await A.finish({ raid: plan.id, log, claim: { hash: sim.outcome!.hash } }));
    expect(fin.status).toBe('done');
    expect(fin.outcome.hash).toBe(sim.outcome!.hash);
    expect(fin.settled.kind).toBe('loss');
    expect(Object.values(fin.loot).reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
    const db_ = await doc(io, B);
    const res = db_.entries.find((e) => e.id === `${plan.id}:res`)!;
    expect(res.kind).toBe('loss');
    expect(db_.shieldUntil).toBeGreaterThan(io.now());
    const da = await doc(io, A);
    const done = da.entries.find((e) => e.id === `${plan.id}:done`)!;
    expect(done.kind).toBe('raid_done');
    expect(done.items).toEqual(fin.loot);
    // again: the same answer, nothing posted twice
    const again = val<{ loot: Record<string, number> }>(await A.finish({ raid: plan.id, log: [], claim: {} }));
    expect(again.loot).toEqual(fin.loot);
    expect((await doc(io, A)).entries.filter((e) => e.kind === 'raid_done')).toHaveLength(1);
    // only the raider reports an async raid
    expect((await B.finish({ raid: plan.id, log: [], claim: {} })).ok).toBe(false);
    // the season: CP on the service's ranking
    const board = val<{ rows: { name: string; score: number }[] }>(await A.board({}));
    expect(board.rows.find((r) => r.name === 'Ayla')!.score).toBeGreaterThan(0);
    // a settle re-run on the record as it was before the crash (status still running) books nothing twice
    const cp0 = ((await io.get(`p_${A.vid}`))[1] as { season: { cp: number; raids: number } }).season;
    const rec = (await io.get(`r_${plan.id}`))[1] as RaidRecord;
    await A.settle({ ...rec, status: 'running' }, log, { hash: sim.outcome!.hash }, Math.floor(io.now()));
    const cp1 = ((await io.get(`p_${A.vid}`))[1] as { season: { cp: number; raids: number } }).season;
    expect([cp1.cp, cp1.raids]).toEqual([cp0.cp, cp0.raids]);
    expect((await doc(io, A)).entries.filter((e) => e.kind === 'raid_done')).toHaveLength(1);
  });

  it("a forged claim changes nothing: the service's replay decides (mismatch flagged)", async () => {
    const { A, tok, wa } = await pair();
    const { plan } = val<{ plan: RaidPlan }>(await A.launch({ tok, raid: 'raidLIE00001', kit: vsKit(wa, 'Ayla'), sails: 0 }));
    // the raider retreats at once but claims a win
    const { log } = playAsync(plan, 80);
    const fin = val<{ outcome: { result: string }; mismatch: boolean; loot: Record<string, number> }>(
      await A.finish({ raid: plan.id, log, claim: { hash: 12345, result: 'win', breached: 3, total: 3 } }));
    expect(fin.outcome.result).toBe('fail');
    expect(fin.mismatch).toBe(true);
    expect(fin.loot).toEqual({});
  });

  it('the defender online (live claim): loss_settle -> the game debits -> settle -> the attacker gains (clamped to the plan)', async () => {
    const { io, A, B, wa, wb, tok } = await pair();
    const kit = { ...vsKit(wa, 'Ayla'), hpMax: 400, weapon: { dmg: 60, dtype: 'kinetic' } };
    const { plan } = val<{ plan: RaidPlan }>(await A.launch({ tok, raid: 'raidSET00001', kit: clampOk(kit), sails: 0 }));
    const { log } = playAsync(plan);
    // Bren synced moments ago: their claim is live
    const fin = val<{ settled: { kind: string }; loot: Record<string, number> }>(await A.finish({ raid: plan.id, log, claim: {} }));
    expect(fin.settled.kind).toBe('loss_settle');
    io.clock.t += 2;
    const r = await syncIn(B, wb);
    const { fresh } = vsSync(wb, io.now(), r.entries, r.doc as never);
    expect(fresh).toContain(`${plan.id}:res`);
    const out = Object.values(wb.state.versus!.outbox).find((o) => o.kind === 'settle')!;
    expect(out).toBeTruthy();
    const items = { ...(out as { items: Record<string, number> }).items, stone: 1e6 };
    const g = val<{ items: Record<string, number> }>(await B.settleLoot({ raid: plan.id, items }));
    expect(g.items['stone']).toBeLessThanOrEqual(fin.loot['stone'] ?? 0);
    const da = await doc(io, A);
    expect(da.entries.some((e) => e.kind === 'gain' && e.raid === plan.id)).toBe(true);
    // only the defender settles, only finished raids
    expect((await A.settleLoot({ raid: plan.id, items })).ok).toBe(false);
  });
});

describe('conquest and tribute', () => {
  it('a conquering win makes the defender a vassal; their tribute reaches the lord, paced and clamped', async () => {
    const { io, A, B, wa, wb, tok } = await pair();
    const kit = { ...vsKit(wa, 'Ayla'), hpMax: 400, weapon: { dmg: 60, dtype: 'kinetic' } };
    const { plan } = val<{ plan: RaidPlan }>(await A.launch({ tok, raid: 'raidCON00001', kit: clampOk(kit), sails: 0, conquer: true }));
    io.clock.t += LIMITS.liveFresh + 5;
    const { log, sim } = playAsync(plan);
    expect(sim.outcome!.result).toBe('win');
    const fin = val<{ settled: { conquered?: boolean } }>(await A.finish({ raid: plan.id, log, claim: {} }));
    expect(fin.settled.conquered).toBe(true);
    const db_ = await doc(io, B);
    expect(db_.lord?.id).toBe(A.vid);
    expect((await doc(io, A)).vassals[B.vid]).toBeTruthy();
    await syncIn(B, wb);
    const t1 = val<{ items?: Record<string, number> }>(await B.tribute({ seq: 1, items: { stone: 9, wood: 1e6, no_item: 5 } }));
    expect(t1.items!['stone']).toBe(9);
    expect(t1.items!['wood']).toBeLessThan(1e6);
    expect(t1.items!['no_item']).toBeUndefined();
    // too soon / replayed seq: dropped
    expect(val<{ dropped?: boolean }>(await B.tribute({ seq: 2, items: { stone: 1 } })).dropped).toBe(true);
    expect(val<{ dropped?: boolean }>(await B.tribute({ seq: 1, items: { stone: 1 } })).dropped).toBe(true);
    expect((await doc(io, A)).entries.filter((e) => e.kind === 'tribute_in')).toHaveLength(1);
  });

  it("the vassal's winning raid on the lord liberates them (through the lord's shield)", async () => {
    const { io, A, B, wa, wb, tok } = await pair();
    const kit = { ...vsKit(wa, 'Ayla'), hpMax: 400, weapon: { dmg: 60, dtype: 'kinetic' } };
    const { plan } = val<{ plan: RaidPlan }>(await A.launch({ tok, raid: 'raidCON00002', kit: clampOk(kit), sails: 0, conquer: true }));
    io.clock.t += LIMITS.liveFresh + 5;
    val(await A.finish({ raid: plan.id, log: playAsync(plan).log, claim: {} }));
    // Ayla shields herself? the lord's doc: give it a shield; the vassal goes through it
    await io.update(`l_${A.vid}`, (d) => ({ ...(d as object), shieldUntil: io.now() + 9999 }));
    io.clock.t += 10;
    await syncIn(A, wa);
    await syncIn(B, wb);
    const toks = val<{ targets: { tok: string; card: { name: string }; raidable: boolean; vassal: boolean }[] }>(await B.browse({}));
    // the vassal sees the lord by revenge (48 h) and can raid through the shield
    const t = toks.targets.find((x) => x.card.name === 'Ayla')!;
    expect(t.raidable).toBe(true);
    io.clock.t += LIMITS.liveFresh + 5;
    const kb = { ...vsKit(wb, 'Bren'), hpMax: 400, weapon: { dmg: 60, dtype: 'kinetic' } };
    const lib = val<{ plan: RaidPlan }>(await B.launch({ tok: t.tok, raid: 'raidLIB00001', kit: clampOk(kb), sails: 0 }));
    const { log, sim } = playAsync(lib.plan);
    expect(sim.outcome!.result).toBe('win');
    const fin = val<{ settled: { liberated?: boolean } }>(await B.finish({ raid: lib.plan.id, log, claim: {} }));
    expect(fin.settled.liberated).toBe(true);
    const db_ = await doc(io, B);
    expect(db_.lord).toBeUndefined();
    expect(db_.shieldUntil).toBeGreaterThanOrEqual(io.now() + SHIELD.liberated - 5);
  });
});

describe('finish: the record turns done last', () => {
  it('if that write fails the finish answers 503 (the game retries it) and the retry completes it, once', async () => {
    const { io, A, wa, tok } = await pair();
    const kit = { ...vsKit(wa, 'Ayla'), hpMax: 400, weapon: { dmg: 60, dtype: 'kinetic' } };
    const { plan } = val<{ plan: RaidPlan }>(await A.launch({ tok, raid: 'raidLAST0001', kit: clampOk(kit), sails: 0 }));
    io.clock.t += LIMITS.liveFresh + 5;
    const { log, sim } = playAsync(plan);
    const update = io.update.bind(io);
    let block = true;
    io.update = (key, fn) => (block && key === `r_${plan.id}` ? Promise.resolve(false) : update(key, fn));
    const r1 = await A.finish({ raid: plan.id, log, claim: { hash: sim.outcome!.hash } });
    expect(r1).toMatchObject({ ok: false, status: 503 });
    expect(((await io.get(`r_${plan.id}`))[1] as RaidRecord).status).toBe('running');
    block = false;
    const fin = val<{ status: string }>(await A.finish({ raid: plan.id, log, claim: { hash: sim.outcome!.hash } }));
    expect(fin.status).toBe('done');
    expect((await doc(io, A)).entries.filter((e) => e.kind === 'raid_done')).toHaveLength(1);
  });
});

describe('live raids over the relay', () => {
  async function livePair() {
    const p = await pair();
    // Bren is online and takes live raids
    p.io.clock.t += 2;
    await syncIn(p.B, p.wb, { liveOk: true });
    p.io.clock.t += LIMITS.browseCd;
    const list = val<{ targets: { tok: string; card: { name: string }; live: boolean }[] }>(await p.A.browse({}));
    const t = list.targets.find((x) => x.card.name === 'Bren')!;
    expect(t.live).toBe(true);
    return { ...p, tok: t.tok };
  }

  it('host frame batches stamp the raid record at most every 2 s (or when the ack moves), not on every send', async () => {
    const { io, A, B, wa, wb, tok } = await livePair();
    const { plan } = val<{ plan: RaidPlan }>(await A.launch({ tok, raid: 'raidLIVET001', kit: vsKit(wa, 'Ayla'), sails: 0, live: true }));
    io.clock.t += 2;
    await syncIn(B, wb, { liveOk: true });
    val(await B.liveAccept({ raid: plan.id, kit: vsKit(wb, 'Bren') }));
    const update = io.update.bind(io);
    let writes = 0;
    io.update = (key, fn) => {
      if (key === `r_${plan.id}`) writes++;
      return update(key, fn);
    };
    const frame = (t: number, ack?: number) => B.liveSend({ raid: plan.id, msgs: [{ f: [[t, []]], ...(ack !== undefined ? { ack } : {}) }] });
    for (let t = 0; t < 10; t++) val(await frame(t));
    expect(writes).toBe(1);
    io.clock.t += 2;
    val(await frame(10));
    expect(writes).toBe(2);
    val(await frame(11, 3));
    expect(writes).toBe(3);
    val(await frame(12, 3));
    expect(writes).toBe(3);
    const rec = (await io.get(`r_${plan.id}`))[1] as RaidRecord;
    expect(rec.hostAck).toBe(3);
    expect(rec.hostT).toBe(Math.floor(io.now()));
  });

  it('the defender takes it, inputs relay, the host reports; the service replays and settles', async () => {
    const { io, A, B, wa, wb, tok } = await livePair();
    const { plan } = val<{ plan: RaidPlan; live: boolean }>(await A.launch({ tok, raid: 'raidLIVE0001', kit: vsKit(wa, 'Ayla'), sails: 0, live: true }));
    expect(plan.live).toBe(true);
    // the defender hears it on its next sync
    io.clock.t += 2;
    const s = await syncIn(B, wb, { liveOk: true });
    expect(s.incoming.map((x) => x.raid)).toContain(plan.id);
    const acc = val<{ plan: RaidPlan; host: boolean }>(await B.liveAccept({ raid: plan.id, kit: vsKit(wb, 'Bren') }));
    expect(acc.plan.defenders).toHaveLength(1);
    const pa = val<{ status: string; plan?: RaidPlan }>(await A.livePoll({ raid: plan.id }));
    expect(pa.status).toBe('running');
    expect(pa.plan!.defenders).toHaveLength(1);
    // the host runs the sim: its own bot + the raider's relayed inputs (the raider joins, then the bot plays)
    const host = new RaidSim(db, acc.plan);
    let from = 0;
    let guard = 0;
    const raiderMirror = new RaidSim(db, acc.plan);
    while (!host.outcome && guard++ < 8000) {
      // the raider's machine: its bot's inputs for the next tick, sent over the relay
      const mine = host.tick === 5 ? [[host.tick, 0, 0, IN.JOIN] as RaidInput] : host.tick > 5 ? botInputs(raiderMirror, 'raid', 0) : [];
      if (mine.length) val(await A.liveSend({ raid: plan.id, msgs: [{ ins: mine.map((i) => [host.tick, ...i.slice(1)]) }] }));
      const got = val<{ msgs: { ins: RaidInput[] }[]; next: number }>(await B.liveRecv({ raid: plan.id, from }));
      from = got.next;
      const ins: RaidInput[] = [...got.msgs.flatMap((m) => m.ins), ...botInputs(host, 'def', 0)];
      const t = host.tick;
      const n0 = host.log.length;
      host.step(ins);
      raiderMirror.step(ins);
      if (got.msgs.length > 0 || t % 25 === 0) val(await B.liveSend({ raid: plan.id, msgs: [{ f: [[t, host.log.slice(n0)]], ack: from }] }));
    }
    expect(host.outcome).toBeTruthy();
    const fin = val<{ status: string; outcome: { hash: number } }>(await B.finish({ raid: plan.id, log: host.log, claim: { hash: host.outcome!.hash } }));
    expect(fin.status).toBe('done');
    expect(fin.outcome.hash).toBe(host.outcome!.hash);
    // the host's last frames can land after its finish: they still reach the raider's mirror; nothing more reaches the host
    const before = val<{ next: number }>(await A.liveRecv({ raid: plan.id, from: 0 })).next;
    const late = val<{ n: number; over?: boolean }>(await B.liveSend({ raid: plan.id, msgs: [{ f: [[host.tick, []]], ack: from }] }));
    expect(late.over).toBe(true);
    expect(late.n).toBe(before + 1);
    expect(val<{ msgs: unknown[]; status: string }>(await A.liveRecv({ raid: plan.id, from: before }))).toMatchObject({ msgs: [{ f: [[host.tick, []]] }], status: 'done' });
    expect(val<{ n: number; over?: boolean }>(await A.liveSend({ raid: plan.id, msgs: [{ ins: [] }] }))).toEqual({ n: 0, over: true });
    // only the host reports a live raid
    expect((await A.finish({ raid: plan.id, log: [], claim: {} })).ok).toBe(false);
    expect((await doc(io, A)).entries.some((e) => e.id === `${plan.id}:done` && e.live)).toBe(true);
  });

  it('a relay write that fails answers 503 and keeps nothing; the retry lands once, every message at its own index', async () => {
    const { io, A, B, wa, wb, tok } = await livePair();
    const { plan } = val<{ plan: RaidPlan }>(await A.launch({ tok, raid: 'raidLIVERE01', kit: vsKit(wa, 'Ayla'), sails: 0, live: true }));
    val(await B.liveAccept({ raid: plan.id, kit: vsKit(wb, 'Bren') }));
    const relayed = async () => ((await io.get(`r_${plan.id}`))[1] as RaidRecord).relayed ?? [];
    val(await A.liveSend({ raid: plan.id, msgs: [{ ins: [[3, 0, 0, IN.JOIN]] }] }));
    const msgs = [{ ins: [[4, 0, 0, IN.MOVE, 0, -8]] }, { ins: [[5, 0, 0, IN.MOVE, 8, 0]] }];
    io.fail.qpush = 1;
    expect(await A.liveSend({ raid: plan.id, msgs })).toMatchObject({ ok: false, status: 503 });
    expect(await relayed()).toHaveLength(1);
    expect(val<{ n: number }>(await A.liveSend({ raid: plan.id, msgs })).n).toBe(3);
    expect((await relayed()).map((r) => r.i)).toEqual([0, 1, 2]);
    expect(val<{ msgs: unknown[]; next: number }>(await B.liveRecv({ raid: plan.id, from: 1 }))).toMatchObject({ msgs, next: 3 });
  });

  it('the long-poll reads the relay list while it waits, and the raid record only once a second', async () => {
    const { io, A, B, wa, wb, tok } = await livePair();
    const { plan } = val<{ plan: RaidPlan }>(await A.launch({ tok, raid: 'raidLIVEPOLL', kit: vsKit(wa, 'Ayla'), sails: 0, live: true }));
    val(await B.liveAccept({ raid: plan.id, kit: vsKit(wb, 'Bren') }));
    const account = B.ctx.account;
    const handler = createVersusHandler({ io, db, secret: SECRET, auth: () => account, maxWait: 5, pollMs: 25 });
    const server = createServer((req, res) => void handler(req, res));
    const port = await new Promise<number>((r) => server.listen(0, '127.0.0.1', () => r((server.address() as AddressInfo).port)));
    const c = new VersusClient(httpTransport(`http://127.0.0.1:${port}`, () => 'x'));
    const reads = { record: 0, list: 0 };
    const get = io.get.bind(io);
    const qread = io.qread.bind(io);
    io.get = (k) => (reads.record++, get(k));
    io.qread = (k, f) => (reads.list++, qread(k, f));
    try {
      // a message that arrives during the wait is answered at once
      const got = c.liveRecv(plan.id, 0, 5);
      await new Promise((r) => setTimeout(r, 400));
      expect(reads.record).toBe(1);
      expect(reads.list).toBeGreaterThan(4);
      await io.qpush(`lv:${plan.id}:h`, [{ ins: [[3, 0, 0, IN.JOIN]] }], 60);
      const r = await got;
      expect(r.ok && r.value).toMatchObject({ msgs: [{ ins: [[3, 0, 0, IN.JOIN]] }], next: 1 });
      // a raid that ends during the wait is noticed at the next status check
      reads.record = 0;
      const t0 = Date.now();
      const over = c.liveRecv(plan.id, 1, 5);
      await new Promise((done) => setTimeout(done, 100));
      await io.update(`r_${plan.id}`, (d) => ({ ...(d as object), status: 'done' }));
      const e = await over;
      expect(e.ok && e.value).toMatchObject({ msgs: [], status: 'done' });
      expect(Date.now() - t0).toBeLessThan(3000);
      expect(reads.record).toBeLessThanOrEqual(3);
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
    }
  });

  it("a host log missing the raider's relayed inputs is disputed: called off, the launch refunded", async () => {
    const { io, A, B, wa, wb, tok } = await livePair();
    const { plan } = val<{ plan: RaidPlan }>(await A.launch({ tok, raid: 'raidLIVE0002', kit: vsKit(wa, 'Ayla'), sails: 0, live: true }));
    val(await B.liveAccept({ raid: plan.id, kit: vsKit(wb, 'Bren') }));
    val(await A.liveSend({ raid: plan.id, msgs: [{ ins: [[3, 0, 0, IN.JOIN], [4, 0, 0, IN.MOVE, 0, -8]] }] }));
    // the host pretends the raider never came (and sits on the message)
    io.clock.t += 20;
    const rec = (await io.get(`r_${plan.id}`))[1] as unknown as RaidRecord;
    const host = RaidSim.replay(db, rec.plan, []);
    const fin = val<{ status: string; mismatch: boolean }>(await B.finish({ raid: plan.id, log: host.log, claim: {} }));
    expect(fin.status).toBe('cancelled');
    expect(fin.mismatch).toBe(true);
    const da = await doc(io, A);
    expect(da.entries.find((e) => e.id === `${plan.id}:done`)!.settle).toBe('cancelled');
    expect((await doc(io, B)).raid).toBeUndefined();
  });

  it('nobody takes it: after the window the raid is called off', async () => {
    const { io, A, wa, tok } = await livePair();
    const { plan } = val<{ plan: RaidPlan }>(await A.launch({ tok, raid: 'raidLIVE0003', kit: vsKit(wa, 'Ayla'), sails: 0, live: true }));
    expect(val<{ status: string }>(await A.livePoll({ raid: plan.id })).status).toBe('lobby');
    io.clock.t += LIVE.abortAfter + 1;
    expect(val<{ status: string }>(await A.livePoll({ raid: plan.id })).status).toBe('cancelled');
    expect((await doc(io, A)).entries.find((e) => e.id === `${plan.id}:done`)!.settle).toBe('cancelled');
  });
});

describe('upkeep and seasons', () => {
  it('an abandoned async raid is closed after the lock with an empty log (a failed raid)', async () => {
    const { io, A, tok, wa } = await pair();
    const { plan } = val<{ plan: RaidPlan }>(await A.launch({ tok, raid: 'raidABN00001', kit: vsKit(wa, 'Ayla'), sails: 0 }));
    expect((await A.closeAbandoned(plan.id)).ok).toBe(false);
    io.clock.t += RAID.approach + RAID.limit + RAID.lockPad + 1;
    const r = val<{ status: string; outcome: { result: string } }>(await A.closeAbandoned(plan.id));
    expect(r.status).toBe('done');
    expect(r.outcome.result).toBe('fail');
  });

  it('upkeep closes raids nobody finished, from the open-raid index', async () => {
    const { io, A, tok, wa } = await pair();
    const { plan } = val<{ plan: RaidPlan }>(await A.launch({ tok, raid: 'raidUPK00001', kit: vsKit(wa, 'Ayla'), sails: 0 }));
    expect((await upkeep({ io, db, secret: SECRET, owner: 't' })).closed).toEqual([]);
    io.clock.t += RAID.approach + RAID.limit + RAID.lockPad + 5;
    const r = await upkeep({ io, db, secret: SECRET, owner: 't', alliance: allianceHooks });
    expect(r.closed).toEqual([plan.id]);
    expect((await doc(io, A)).entries.some((e) => e.id === `${plan.id}:done`)).toBe(true);
    expect((await upkeep({ io, db, secret: SECRET, owner: 't' })).closed).toEqual([]);
  });

  it('season rewards: only for a finished season, once', async () => {
    const { io, A, wa, tok } = await pair();
    const kit = { ...vsKit(wa, 'Ayla'), hpMax: 400, weapon: { dmg: 60, dtype: 'kinetic' } };
    const { plan } = val<{ plan: RaidPlan }>(await A.launch({ tok, raid: 'raidSEA00001', kit: clampOk(kit), sails: 0 }));
    io.clock.t += LIMITS.liveFresh + 5;
    val(await A.finish({ raid: plan.id, log: playAsync(plan).log, claim: {} }));
    const sid = VL.seasonId(io.now());
    expect((await A.claim({ season: sid })).ok).toBe(false);
    io.clock.t = VL.seasonBounds(sid)[1] + 10;
    const c = val<{ grants: string[]; already: boolean; rank: number }>(await A.claim({ season: sid }));
    expect(c.rank).toBe(1);
    expect(c.grants.length).toBeGreaterThan(0);
    expect(val<{ already: boolean; grants: string[] }>(await A.claim({ season: sid })).already).toBe(true);
  });
});

describe('the HTTP surface (127.0.0.1)', () => {
  const io = memIo(T0);
  const server = createServer();
  const handler = createVersusHandler({ io, db, secret: SECRET, auth: devAuth(SECRET), dev: true, alliance: allianceHooks, maxWait: 1 });
  server.on('request', (req, res) => {
    void handler(req, res).then((mine) => {
      if (!mine) {
        res.writeHead(404);
        res.end();
      }
    });
  });
  const ready = new Promise<number>((r) => server.listen(0, '127.0.0.1', () => r((server.address() as AddressInfo).port)));
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  it('routes JSON with a bearer token; 401 without one; dev tokens are signed', async () => {
    const port = await ready;
    const base = `http://127.0.0.1:${port}`;
    const anon = new VersusClient(httpTransport(base, () => ''));
    const r0 = await anon.session();
    expect(r0.ok).toBe(false);
    if (!r0.ok) expect(r0.status).toBe(401);
    const forged = new VersusClient(httpTransport(base, () => 'dev.Ayla.365.wrong'));
    expect((await forged.session()).ok).toBe(false);
    const tokRes = await fetch(`${base}/v1/versus/dev/token`, { method: 'POST', body: JSON.stringify({ user: 'Ayla' }) });
    const token = ((await tokRes.json()) as { value: { token: string } }).value.token;
    expect(token).toBe(devToken(SECRET, 'Ayla'));
    const c = new VersusClient(httpTransport(base, () => token));
    const s = await c.session();
    expect(s.ok && s.value.name).toBe('Ayla');
    const w = world();
    const snap = vsSnapshot(w, io.now());
    const sy = await c.sync({ job: 'g', on: true, card: snap.card, snapshot: snap });
    expect(sy.ok && sy.value.power).toBe(snap.power);
    const al = await c.alliance('status');
    expect(al.ok).toBe(true);
    const health = await fetch(`${base}/v1/versus/health`);
    expect(health.status).toBe(200);
  });
});

/** The kit as clampKit leaves it (tests pass stronger kits; the service clamps them anyway). */
function clampOk<T>(k: T): T {
  return k;
}
