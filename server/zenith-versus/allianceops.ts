// Alliance Wars flows (the Roblox edition's Services/AllianceOps): create / join / leave / roles / declare / award /
// flush / finalise / rewards, over the storage interface in io.ts, so the same code runs on the in-memory store (tests,
// the local Versus node: memio.ts) and on Zenith.net. Only `io` awaits; the transforms are src/sim/alliancelogic.ts.
//
// Keys (the source's names): docs a_<aid> alliance · m_<vid> member pointer · t_<TAG> tag claim · w_<warId> war ·
// s_<seasonId> galaxy sectors · b_<seasonId> board names. War map (short-lived, TTL = war end + 3 days):
// w<warId>:r<raidId> one raid's points (written once) · w<warId>#A|B live tally. Locks: d:<aid> declare (30 s) ·
// f:<warId> finalise (120 s) · l:<warId> flush (240 s). Ranking store VS_ASeason_<YYYY_MM> (aid -> season score).
// Directory ns "adir": aid -> { n, t, c, o, p, r, w, pu, col }, sort = alliance power, TTL 3 days. Pings go to
// io.publish("awar", { kind: "war" | "warover" | "member", aids?, to?, war?, aid? }) (best effort).
//
// io.update may run a transform more than once: every value a flow needs from inside a transform is captured in a
// closure variable that every run reassigns, exactly as the source does.
import { TTL as ATTL, ELO, GRACE, REWARDS, SECTORS } from '../../src/sim/alliancedefs';
import * as AL from '../../src/sim/alliancelogic';
import type {
  AllianceDoc, AwardEntry, MemberPtr, SidePts, Side, TallySum, WarDoc, WarResult, WinLoss,
} from '../../src/sim/alliancelogic';
import { seasonId } from '../../src/sim/versuslogic';
import type { Io, Json } from './io';

export const DOWN = "Alliances aren't reachable right now; try again";
/** directory namespace (the source's MemoryStore VS_ADir_v1) */
export const DIR_NS = 'adir';
/** publish topic (the source's MessagingService VS_AWarEvent_v1) */
export const TOPIC = 'awar';

/** the acting player: vid, display name, current Versus power */
export interface AllyMe {
  vid: string;
  name: string;
  power: number;
}

export function seasonStore(sid: string): string {
  return `VS_ASeason_${sid.replace(/-/g, '_')}`;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(Math.max(v, lo), hi);
const isObj = AL.isObj;

// ------------------------------------------------------------------------------------------------ helpers
export async function getDoc(io: Io, aid: string): Promise<[boolean, AllianceDoc | undefined]> {
  const [ok, doc] = await io.get(`a_${aid}`);
  if (!ok) return [false, undefined];
  return [true, AL.normalize(doc)];
}

/** Edits an alliance doc with fn(doc) -> [ok, reason?] (doc already normalized). -> [ok (storage and fn), reason?] */
export async function editAlliance(io: Io, aid: string, fn: (doc: AllianceDoc) => [boolean, string?]): Promise<[boolean, string | undefined]> {
  let why = undefined as string | undefined;
  const ok = await io.update(`a_${aid}`, (old) => {
    const doc = AL.normalize(old);
    if (!doc) {
      why = 'That alliance no longer exists';
      return undefined;
    }
    const [okF, reason] = fn(doc);
    why = okF ? undefined : reason ?? "That didn't work";
    if (!okF) return undefined;
    return doc;
  });
  if (!ok) return [false, DOWN];
  return [why === undefined, why];
}

async function setPtr(io: Io, vid: string, aid: string): Promise<[boolean, boolean]> {
  let done = false as boolean;
  const ok = await io.update(`m_${vid}`, (old) => {
    const p = AL.ptrNorm(old);
    done = AL.ptrSet(p, aid);
    if (!done) return undefined;
    return p;
  });
  return [ok, done];
}

function clearPtr(io: Io, vid: string, aid?: string): Promise<boolean> {
  return io.update(`m_${vid}`, (old) => {
    if (!isObj(old)) return undefined;
    const p = AL.ptrNorm(old);
    if (!AL.ptrClear(p, aid)) return undefined;
    return p;
  });
}

/**
 * The member pointer, with a stale alliance id (kicked while away, a disbanded alliance) cleared first.
 * -> [ok, ptr, alliance doc (when a member)]
 */
export async function pointer(io: Io, vid: string): Promise<[boolean, MemberPtr | undefined, AllianceDoc | undefined]> {
  const [ok, raw] = await io.get(`m_${vid}`);
  if (!ok) return [false, undefined, undefined];
  const p = AL.ptrNorm(raw);
  if (p.aid !== undefined && p.aid !== null) {
    const [okA, doc] = await getDoc(io, p.aid);
    if (!okA) return [false, undefined, undefined];
    if (AL.isMember(doc, vid)) return [true, p, doc];
    const stale = p.aid;
    if (!(await clearPtr(io, vid, stale))) return [false, undefined, undefined];
    delete p.aid;
  }
  return [true, p, undefined];
}

async function freeTag(io: Io, tag: string, aid: string): Promise<void> {
  await io.update(`t_${tag}`, (old) => {
    if (!isObj(old) || old.aid !== aid) return undefined;
    old.free = true;
    return old;
  });
}

// ------------------------------------------------------------------------------------------------ membership
/** -> [ok, aid | reason] */
export async function create(io: Io, me: AllyMe, aid: string, name: string, tag: string, color: number, now: number): Promise<[boolean, string]> {
  const [okP, ptr] = await pointer(io, me.vid);
  if (!okP || !ptr) return [false, DOWN];
  if (ptr.aid !== undefined && ptr.aid !== null) return [false, "You're already in an alliance"];
  // the tag is unique; a claim left behind by a disbanded alliance can be taken over
  let holder = undefined as string | undefined;
  let okT = await io.update(`t_${tag}`, (old) => {
    if (isObj(old) && old.aid !== aid && !old.free) {
      holder = old.aid as string | undefined;
      return undefined;
    }
    holder = undefined;
    return { aid, t: now };
  });
  if (!okT) return [false, DOWN];
  if (holder !== undefined && holder !== null) {
    const h: string = holder;
    const [okH, hdoc] = await getDoc(io, h);
    if (!okH) return [false, DOWN];
    if (AL.alive(hdoc)) return [false, 'That tag is taken'];
    let stolen = false as boolean;
    okT = await io.update(`t_${tag}`, (old) => {
      stolen = false;
      if (isObj(old) && old.aid !== h && old.aid !== aid && !old.free) return undefined;
      stolen = true;
      return { aid, t: now };
    });
    if (!okT) return [false, DOWN];
    if (!stolen) return [false, 'That tag is taken'];
  }
  let made = false as boolean;
  const okA = await io.update(`a_${aid}`, (old) => {
    made = old === undefined || old === null;
    if (!made) return undefined;
    return AL.newAlliance(aid, name, tag, color, me.vid, me.name, me.power, now) as unknown as Json;
  });
  if (!okA || !made) {
    await freeTag(io, tag, aid);
    return [false, okA ? 'Try again' : DOWN];
  }
  const [okM, done] = await setPtr(io, me.vid, aid);
  if (!okM || !done) {
    await io.update(`a_${aid}`, (old) => {
      if (!isObj(old)) return undefined;
      old.gone = now;
      old.members = {};
      return old;
    });
    await freeTag(io, tag, aid);
    return [false, okM ? "You're already in an alliance" : DOWN];
  }
  return [true, aid];
}

/** Straight in (open alliance, or invited). -> [ok, reason?] */
export async function join(io: Io, me: AllyMe, aid: string, now: number): Promise<[boolean, string | undefined]> {
  const [okP, ptr] = await pointer(io, me.vid);
  if (!okP || !ptr) return [false, DOWN];
  if (ptr.aid !== undefined && ptr.aid !== null) return [false, ptr.aid === aid ? "You're already a member" : 'Leave your alliance first'];
  const [okA, why] = await editAlliance(io, aid, (doc) => AL.join(doc, me.vid, me.name, me.power, now));
  if (!okA) return [false, why];
  const [okM, done] = await setPtr(io, me.vid, aid);
  if (!okM || !done) {
    await editAlliance(io, aid, (doc) => {
      delete doc.members[me.vid];
      return [true];
    });
    return [false, okM ? 'Leave your alliance first' : DOWN];
  }
  await io.update(`m_${me.vid}`, (old) => {
    const p = AL.ptrNorm(old);
    if (!p.invites[aid]) return undefined;
    delete p.invites[aid];
    return p as unknown as Json;
  });
  return [true, undefined];
}

/** Open alliances let you straight in; others get a request. -> [ok, "joined" | "requested" | reason] */
export async function request(io: Io, me: AllyMe, aid: string, now: number): Promise<[boolean, string | undefined]> {
  const [okP, ptr] = await pointer(io, me.vid);
  if (!okP || !ptr) return [false, DOWN];
  if (ptr.aid !== undefined && ptr.aid !== null) return [false, 'Leave your alliance first'];
  const [okG, doc] = await getDoc(io, aid);
  if (!okG) return [false, DOWN];
  if (!AL.alive(doc)) return [false, 'That alliance has disbanded'];
  if (doc.open || doc.invites[me.vid]) {
    const [okJ, why] = await join(io, me, aid, now);
    return [okJ, okJ ? 'joined' : why];
  }
  const [okA, why] = await editAlliance(io, aid, (d) => AL.request(d, me.vid, me.name, me.power, now));
  return [okA, okA ? 'requested' : why];
}

export async function accept(io: Io, actor: string, aid: string, vid: string, now: number): Promise<[boolean, string | undefined]> {
  const [okP, ptr] = await pointer(io, vid);
  if (!okP || !ptr) return [false, DOWN];
  if (ptr.aid !== undefined && ptr.aid !== null && ptr.aid !== aid) {
    await editAlliance(io, aid, (doc) => AL.decline(doc, actor, vid));
    return [false, "They've joined another alliance"];
  }
  const [okA, why] = await editAlliance(io, aid, (doc) => AL.accept(doc, actor, vid, now));
  if (!okA) return [false, why];
  const [okM, done] = await setPtr(io, vid, aid);
  if (!okM || !done) {
    await editAlliance(io, aid, (doc) => {
      delete doc.members[vid];
      return [true];
    });
    return [false, okM ? "They've joined another alliance" : DOWN];
  }
  io.publish(TOPIC, { kind: 'member', to: vid, aid });
  return [true, undefined];
}

export function decline(io: Io, actor: string, aid: string, vid: string): Promise<[boolean, string | undefined]> {
  return editAlliance(io, aid, (doc) => AL.decline(doc, actor, vid));
}

/** target = { vid, name } */
export async function invite(io: Io, actor: string, aid: string, target: { vid: string; name: string }, now: number): Promise<[boolean, string | undefined]> {
  let info = undefined as { name: string; tag: string } | undefined;
  const [okA, why] = await editAlliance(io, aid, (doc) => {
    const [ok, reason] = AL.invite(doc, actor, target.vid, target.name, now);
    info = ok ? { name: doc.name, tag: doc.tag } : undefined;
    return [ok, reason];
  });
  if (!okA || !info) return [false, why];
  const inf: { name: string; tag: string } = info;
  const ok = await io.update(`m_${target.vid}`, (old) => {
    const p = AL.ptrNorm(old);
    AL.ptrInvite(p, aid, inf.name, inf.tag, now);
    return p as unknown as Json;
  });
  if (!ok) return [false, DOWN];
  io.publish(TOPIC, { kind: 'member', to: target.vid, aid });
  return [true, undefined];
}

export function dropInvite(io: Io, vid: string, aid: string): Promise<boolean> {
  return io.update(`m_${vid}`, (old) => {
    const p = AL.ptrNorm(old);
    if (!p.invites[aid]) return undefined;
    delete p.invites[aid];
    return p as unknown as Json;
  });
}

/** -> [ok, reason?, disbanded] */
export async function leave(io: Io, me: AllyMe, now: number): Promise<[boolean, string | undefined, boolean]> {
  const [okP, ptr, doc] = await pointer(io, me.vid);
  if (!okP || !ptr) return [false, DOWN, false];
  if (ptr.aid === undefined || ptr.aid === null || !doc) return [true, undefined, false];
  const aid = ptr.aid;
  const tag = doc.tag;
  let gone = false as boolean;
  const [okA, why] = await editAlliance(io, aid, (d) => {
    const [ok, reason, dis] = AL.leave(d, me.vid, now);
    gone = dis;
    return [ok, reason];
  });
  if (!okA) return [false, why, false];
  if (!(await clearPtr(io, me.vid, aid))) return [false, DOWN, gone];
  if (gone && typeof tag === 'string') await freeTag(io, tag, aid);
  return [true, undefined, gone];
}

export async function kick(io: Io, actor: string, aid: string, vid: string): Promise<[boolean, string | undefined]> {
  const [okA, why] = await editAlliance(io, aid, (doc) => AL.kick(doc, actor, vid));
  if (!okA) return [false, why];
  await clearPtr(io, vid, aid); // best effort: a stale pointer clears itself on that player's next load
  io.publish(TOPIC, { kind: 'member', to: vid, aid });
  return [true, undefined];
}

// ------------------------------------------------------------------------------------------------ war: declare
/** actor = { vid }. -> [true, war] | [false, reason] */
export async function declare(io: Io, actor: { vid: string }, aid: string, targetAid: string, warId: string, now: number): Promise<[true, WarDoc] | [false, string]> {
  if (aid === targetAid) return [false, "That's your own alliance"];
  const la = `d:${aid}`;
  const lb = `d:${targetAid}`;
  if (!(await io.lock(la, warId, ATTL.lockDeclare))) return [false, 'A war is being declared right now; try again'];
  if (!(await io.lock(lb, warId, ATTL.lockDeclare))) {
    await io.unlock(la, warId);
    return [false, 'That alliance is busy right now; try again'];
  }
  const done = async <R extends [true, WarDoc] | [false, string]>(r: R): Promise<R> => {
    await io.unlock(la, warId);
    await io.unlock(lb, warId);
    return r;
  };
  const [okA, a] = await getDoc(io, aid);
  const [okB, b] = await getDoc(io, targetAid);
  if (!okA || !okB) return done([false, DOWN]);
  const [okD, whyD] = AL.canDeclare(a, b, actor.vid, now);
  if (!okD || !a || !b) return done([false, whyD ?? DOWN]);
  const war = AL.newWar(warId, a, b, now);
  let made = false as boolean;
  const okW = await io.update(`w_${warId}`, (old) => {
    made = old === undefined || old === null;
    if (!made) return undefined;
    return AL.copy(war) as unknown as Json;
  });
  if (!okW || !made) return done([false, DOWN]);
  const voidWar = async (): Promise<void> => {
    await io.update(`w_${warId}`, (old) => {
      if (!isObj(old) || old.state !== 'live') return undefined;
      old.state = 'void';
      return old;
    });
  };
  // the target first (it can't refuse, but its state may have moved on), then us
  const [okT, whyT] = await editAlliance(io, targetAid, (d) => {
    const [ok, reason] = AL.canDeclare(a, d, actor.vid, now);
    if (!ok) return [false, reason];
    AL.startWar(d, war, 'B');
    return [true];
  });
  if (!okT) {
    await voidWar();
    return done([false, whyT ?? DOWN]);
  }
  const [okS, whyS] = await editAlliance(io, aid, (d) => {
    const [ok, reason] = AL.canDeclare(d, b, actor.vid, now);
    if (!ok) return [false, reason];
    AL.startWar(d, war, 'A');
    return [true];
  });
  if (!okS) {
    await editAlliance(io, targetAid, (d) => {
      AL.clearWar(d, warId);
      return [true];
    });
    await voidWar();
    return done([false, whyS ?? DOWN]);
  }
  io.publish(TOPIC, { kind: 'war', aids: [aid, targetAid], war: warId });
  return done([true, war]);
}

// ------------------------------------------------------------------------------------------------ war: points
/**
 * One raid's points (an outbox entry). -> [true, "posted" | "dup" | "late" | "bad"] when posted, or dropped for good;
 * [false, "retry"] = try again later (the war map unreachable). Idempotent by raid id.
 */
export async function award(io: Io, e: AwardEntry, now: number): Promise<[boolean, string]> {
  const verdict = AL.awardCheck(e, now);
  if (verdict !== 'ok') return [true, verdict];
  const ttl = clamp(e.ends + ATTL.itemsPad - now, 60, 45 * 86400 - 60);
  let fresh = false as boolean;
  const ok = await io.mupdate(AL.itemKey(e.war, e.raid), (old) => {
    const v = AL.awardItem(old, e);
    fresh = v !== undefined;
    return v as Json | undefined;
  }, ttl);
  if (!ok) return [false, 'retry'];
  if (fresh) {
    // the live tally is for display only (flush and finalise sum the items), so a failure here is fine
    await io.mupdate(AL.tallyKey(e.war, e.side), (old) => AL.tallyAdd(old, e.pts) as unknown as Json, ttl);
    return [true, 'posted'];
  }
  return [true, 'dup'];
}

/** Live score from the tally keys. */
export async function live(io: Io, warId: string): Promise<[boolean, SidePts | undefined]> {
  const [okA, a] = await io.mget(AL.tallyKey(warId, 'A'));
  const [okB, b] = await io.mget(AL.tallyKey(warId, 'B'));
  if (!okA || !okB) return [false, undefined];
  return [true, { A: isObj(a) ? AL.num(a.p) ?? 0 : 0, B: isObj(b) ? AL.num(b.p) ?? 0 : 0 }];
}

/**
 * Every ~5 minutes, one server per war: sum the items into the war doc (score, top raiders) and repair the tally keys.
 * The lock is never released: it expires (240 s), so it also spaces flushes out. -> [ok, tally] | [false, "busy" | "range"]
 */
export async function flush(io: Io, warId: string, owner: string, now: number): Promise<[boolean, TallySum | string]> {
  if (!(await io.lock(`l:${warId}`, owner, ATTL.lockFlush))) return [false, 'busy'];
  const [lo, hi] = AL.itemRange(warId);
  const [okR, values] = await io.mrange(lo, hi);
  if (!okR) return [false, 'range'];
  const t = AL.tally(values);
  let ends = undefined as number | undefined;
  const ok = await io.update(`w_${warId}`, (old) => {
    if (!isObj(old) || old.state !== 'live') return undefined;
    ends = AL.num(old.endsAt);
    old.pts = { A: t.pts.A, B: t.pts.B };
    old.top = t.top;
    old.n = t.n;
    old.flushedAt = now;
    return old;
  });
  if (ok && ends !== undefined) {
    const ttl = clamp(ends + ATTL.itemsPad - now, 60, 45 * 86400 - 60);
    for (const s of ['A', 'B'] as const) {
      await io.mupdate(AL.tallyKey(warId, s), (old) => {
        const cur = isObj(old) ? AL.num(old.p) ?? 0 : 0;
        if (cur >= t.pts[s]) return undefined;
        return { p: t.pts[s], n: t.n };
      }, ttl);
    }
  }
  return [ok, t];
}

// ------------------------------------------------------------------------------------------------ war: finalise
/**
 * Scores a war that has ended (after the grace period). Exactly once in effect: a lock keeps it to one server at a
 * time, and every step is idempotent (the war doc's result is written once; each alliance doc keeps a ring of applied
 * war ids; the sector doc keeps applied war ids; the ranking gets an absolute value), so a crash part-way just means
 * the next attempt finishes the job. seasonOf(t) -> season id.
 * -> [true, result (undefined for a void war)] | [false, reason ("no such war" | "not yet" | "busy" | DOWN)]
 */
export async function finalise(io: Io, warId: string, owner: string, now: number,
  seasonOf: (t: number) => string = seasonId): Promise<[true, WarResult | undefined] | [false, string]> {
  const [okW, raw] = await io.get(`w_${warId}`);
  if (!okW) return [false, DOWN];
  if (!isObj(raw)) return [false, 'no such war'];
  const war = raw as unknown as WarDoc;
  const clearBoth = async (): Promise<void> => {
    for (const s of [war.a, war.b]) {
      await io.update(`a_${s.aid}`, (old) => {
        const doc = AL.normalize(old);
        if (!doc || !AL.clearWar(doc, warId)) return undefined;
        return doc as unknown as Json;
      });
    }
  };
  if (war.state === 'void') { // a declaration that didn't complete: nobody should still point at it
    await clearBoth();
    return [true, undefined];
  }
  if (war.state === 'live' && now < (AL.num(war.endsAt) ?? 0) + GRACE) return [false, 'not yet'];
  if (!(await io.lock(`f:${warId}`, owner, ATTL.lockFinalise))) return [false, 'busy'];
  const finish = async <R extends [true, WarResult | undefined] | [false, string]>(r: R): Promise<R> => {
    await io.unlock(`f:${warId}`, owner);
    return r;
  };
  let res = war.result;
  if (war.closed === undefined || war.closed === null) {
    if (war.state !== 'final') {
      const [lo, hi] = AL.itemRange(warId);
      const [okR, values] = await io.mrange(lo, hi);
      if (!okR) return finish([false, DOWN]);
      let t = AL.tally(values);
      // the items outlived the war by days; if they are gone anyway, the last flush stands
      if (t.n < (AL.num(war.n) ?? 0)) {
        t = { pts: { A: AL.num(war.pts?.A) ?? 0, B: AL.num(war.pts?.B) ?? 0 }, n: war.n, top: war.top ?? { A: [], B: [] } };
      }
      const mine = AL.result(war, t, seasonOf(war.endsAt), now);
      let stored = undefined as WarResult | undefined;
      const okF = await io.update(`w_${warId}`, (old) => {
        if (!isObj(old)) return undefined;
        if (old.state === 'final') {
          stored = old.result as WarResult | undefined;
          return undefined;
        }
        old.state = 'final';
        old.result = AL.copy(mine);
        old.pts = { A: mine.pts.A, B: mine.pts.B };
        old.top = AL.copy(mine.top);
        old.n = mine.n;
        stored = old.result as WarResult;
        return old;
      });
      if (!okF || !stored) return finish([false, DOWN]);
      res = stored;
    }
    if (!res) return finish([false, DOWN]);
    const r: WarResult = res;
    let allOk = true;
    const scores: Partial<Record<Side, number>> = {};
    const recs: Partial<Record<Side, { rating: number; rec: Partial<WinLoss> }>> = {};
    for (const side of ['A', 'B'] as const) {
      const s = side === 'A' ? war.a : war.b;
      const okS = await io.update(`a_${s.aid}`, (old) => {
        const doc = AL.normalize(old);
        if (!doc) { // (never deleted, but never stuck on it either)
          scores[side] = 0;
          recs[side] = { rating: ELO.start, rec: {} };
          return undefined;
        }
        const changed = AL.applyResult(doc, war, r, side, now);
        scores[side] = AL.seasonScore(doc, r.season);
        recs[side] = { rating: doc.rating, rec: AL.copy(doc.record) };
        if (!changed) return undefined;
        return doc as unknown as Json;
      });
      if (!okS) allOk = false;
    }
    const store = seasonStore(r.season);
    for (const side of ['A', 'B'] as const) {
      const s = side === 'A' ? war.a : war.b;
      const sc = scores[side];
      if (sc !== undefined) {
        if (!(await io.setOrdered(store, s.aid, sc))) allOk = false;
      } else {
        allOk = false;
      }
    }
    if (r.winner !== 'draw') {
      const win = r.winner === 'A' ? war.a : war.b;
      const lose = r.winner === 'A' ? war.b : war.a;
      const okSec = await io.update(`s_${r.season}`, (old) => {
        const sd = AL.sectorsNorm(old);
        const [changed] = AL.claimSector(sd, warId, win, lose.aid, SECTORS, now);
        if (!changed) return undefined;
        return sd as unknown as Json;
      });
      if (!okSec) allOk = false;
    }
    if (scores.A !== undefined && scores.B !== undefined) {
      const sA = scores.A;
      const sB = scores.B;
      const rA = recs.A ?? { rating: ELO.start, rec: {} };
      const rB = recs.B ?? { rating: ELO.start, rec: {} };
      const okB = await io.update(`b_${r.season}`, (old) => {
        let b = AL.boardNote(old, war.a, sA, rA.rating, rA.rec);
        b = AL.boardNote(b, war.b, sB, rB.rating, rB.rec);
        return b as unknown as Json;
      });
      if (!okB) allOk = false;
    }
    if (!allOk) return finish([false, DOWN]);
    await io.update(`w_${warId}`, (old) => {
      if (!isObj(old) || (old.closed !== undefined && old.closed !== null)) return undefined;
      old.closed = now;
      return old;
    });
  }
  // last: both alliances are free to fight again (a failure here is retried by the next round)
  await clearBoth();
  io.publish(TOPIC, { kind: 'warover', aids: [war.a.aid, war.b.aid], war: warId });
  return finish([true, res]);
}

// ------------------------------------------------------------------------------------------------ season rewards
/**
 * Once per season per member: cosmetics for the alliance's season (won a war / top ranks / held a sector).
 * doc: the member's alliance (normalized). seasonEnd: when season `sid` ended. -> [ok, ids granted (maybe none)]
 */
export async function claimRewards(io: Io, vid: string, doc: AllianceDoc | undefined, sid: string, seasonEnd: number): Promise<[boolean, string[]]> {
  const [okP, raw] = await io.get(`m_${vid}`);
  if (!okP) return [false, []];
  const ptr = AL.ptrNorm(raw);
  if (ptr.claimed[sid]) return [true, []];
  let ids: string[] = [];
  const m = doc ? doc.members[vid] : undefined;
  if (doc && m && (AL.num(m.joined) ?? 0) < seasonEnd) {
    const stats = AL.seasonOf(doc, sid);
    let rankN: number | undefined;
    const [okT, top] = await io.topOrdered(seasonStore(sid), REWARDS.topRank);
    if (!okT) return [false, []];
    for (let i = 0; i < top.length; i++) if (top[i]!.key === doc.id) rankN = i + 1;
    const [okS, sd] = await io.get(`s_${sid}`);
    if (!okS) return [false, []];
    ids = AL.seasonRewards(stats, rankN, AL.sectorsHeld(sd, doc.id));
  }
  let granted = false as boolean;
  const ok = await io.update(`m_${vid}`, (old) => {
    const p = AL.ptrNorm(old);
    granted = AL.ptrClaim(p, sid, ids);
    if (!granted) return undefined;
    return p as unknown as Json;
  });
  if (!ok) return [false, []];
  return [true, granted ? ids : []];
}

// ------------------------------------------------------------------------------------------------ directory
/** The directory row for an alliance: { n name, t tag, c members, o open, p power, r rating, w at war, pu protected until, col colour } */
export interface DirValue {
  n: string;
  t: string;
  c: number;
  o: boolean;
  p: number;
  r: number;
  w: boolean;
  pu: number;
  col: number;
}

export function dirValue(doc: AllianceDoc): DirValue {
  return { n: doc.name, t: doc.tag, c: AL.count(doc.members), o: doc.open === true, p: AL.power(doc), r: doc.rating,
    w: doc.war !== undefined && doc.war !== null, pu: doc.protectUntil ?? 0, col: doc.color };
}

/** Writes (value) or removes (undefined) an alliance's directory row; sort = power. Best effort. */
export async function dirSet(io: Io, aid: string, value: DirValue | undefined, pw: number): Promise<boolean> {
  if (value) return io.dirPut(DIR_NS, aid, Math.max(0, Math.floor(pw)), value, ATTL.dir);
  return io.dirDel(DIR_NS, aid);
}

/** The directory row for this doc (removed when the alliance is gone). */
export function pushDir(io: Io, doc: AllianceDoc): Promise<boolean> {
  const aid = doc.id;
  return AL.alive(doc) ? dirSet(io, aid, dirValue(doc), AL.power(doc)) : dirSet(io, aid, undefined, 0);
}

export interface DirRowA {
  aid: string;
  v: DirValue;
  sk: number;
}

/**
 * Up to n alliances, power descending, within [lo, hi] power when given. `mid` (optional) picks the n nearest to
 * that power instead of the n strongest; the rows still come back power descending. -> [ok, rows]
 */
export async function dirList(io: Io, n: number, lo?: number, hi?: number, mid?: number): Promise<[boolean, DirRowA[]]> {
  const top = Number.MAX_SAFE_INTEGER;
  const [ok, rows] = await io.dirRange(DIR_NS, lo ?? 0, hi ?? top, mid ?? top, clamp(n, 1, 200));
  if (!ok) return [false, []];
  const out: DirRowA[] = [];
  for (const r of rows) {
    if (isObj(r.value) && (lo === undefined || r.sort >= lo) && (hi === undefined || r.sort <= hi)) {
      out.push({ aid: r.key, v: r.value as unknown as DirValue, sk: r.sort });
    }
  }
  out.sort((a, b) => (a.sk !== b.sk ? b.sk - a.sk : a.aid < b.aid ? -1 : a.aid > b.aid ? 1 : 0));
  return [true, out.slice(0, n)];
}
