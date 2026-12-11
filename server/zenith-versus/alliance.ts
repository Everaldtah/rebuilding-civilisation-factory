// Alliance Wars request layer + Versus hooks (the Roblox edition's Services/Alliance), server side: alliances of up to
// 30 Versus systems; 48 h wars declared on an alliance of similar strength; war points from ordinary Versus raids on
// enemy members; an Elo rating; a seasonal galaxy-sector map; cosmetic season rewards. Every fight is still the small
// Versus raid; this layer only keeps shared books through the flows in allianceops.ts (transforms:
// src/sim/alliancelogic.ts). No paid power: nothing from the store reaches alliances or wars.
//
// Port notes:
// - The source ran on each game server for its owner, with cached docs, per-player cooldowns, toasts, workspace
//   attributes and MessagingService subscriptions. Here every request runs for `ctx.me` (the Versus player making it)
//   and reads fresh state; rate limits belong to the Zenith.net gateway. A request's success message comes back as
//   `note` on the status view instead of a toast.
// - The work the source did on a per-server timer (flush live wars, score ended wars, refresh the directory, claim
//   last season's rewards) is allianceTick(). Wars are found through a war index (directory ns "awars": warId ->
//   { a, b }, sort = endsAt), written at declaration, plus the alliances of any `vids` passed in.
// - Player ids never reach a client: members, requests and war targets carry ctx.tok(vid) tokens.
//
// Hooks for the Versus server: allianceTagOf (the public card's tag) · allianceWarFor (launch: the war a raid counts
// for, stored on the raid plan) · allianceBanner (raid HUD text) · allianceEntry / alliancePostAward / allianceAward
// (finish: the war points, idempotent by raid id) · allianceTick (timer) · allianceRewards (earned cosmetics).
import * as A from '../../src/sim/alliancedefs';
import * as AL from '../../src/sim/alliancelogic';
import type {
  AllianceDoc, AwardEntry, MemberPtr, Outcome, RaidWar, Role, SeasonStats, Side, SidePts, TopRow, WarDoc, WinLoss,
} from '../../src/sim/alliancelogic';
import { SIM_NAMES } from '../../src/sim/versusdefs';
import { seasonBounds, seasonId } from '../../src/sim/versuslogic';
import * as Ops from './allianceops';
import type { Io } from './io';

/** war index namespace (port addition: the source's servers found their war through their own alliance doc) */
export const WAR_NS = 'awars';

export interface AllianceCtx {
  io: Io;
  /** the Versus player making the request */
  me: { vid: string; name: string; power: number };
  /** an opaque member token for a vid (stable for this viewer) */
  tok(vid: string): string;
  untok(t: string): string | undefined;
  /** text moderation (Zenith.net); the text passes only when it comes back unchanged. Missing = no filter (dev). */
  filter?(text: string): string | Promise<string>;
  /** practice tools (`sim`) */
  dev?: boolean;
}

export interface AllianceReply {
  ok: boolean;
  error?: string;
  value?: unknown;
}

// ------------------------------------------------------------------------------------------------ view shapes
export interface MemberRow {
  mtok: string;
  name: string;
  role: Role;
  power: number;
  joined: number;
  me: boolean;
}

export interface RequestRow {
  mtok: string;
  name: string;
  power: number;
  t: number;
}

export interface HistoryView {
  enemy: string;
  etag: string;
  ecolor: string;
  result: Outcome;
  us: number;
  them: number;
  d: number;
  t: number;
  top: TopRow[];
  etop: TopRow[];
}

export interface WarView {
  side: Side;
  enemy: { name: string; tag: string; color: string };
  endsIn: number;
  scoring: boolean;
  us: number;
  them: number;
  final?: { result: Outcome; us: number; them: number };
  top?: { us: TopRow[]; them: TopRow[] };
}

export interface MineView {
  name: string;
  tag: string;
  color: string;
  open: boolean;
  rating: number;
  record: WinLoss;
  members: MemberRow[];
  count: number;
  role?: Role;
  officer: boolean;
  leader: boolean;
  requests: RequestRow[];
  invitesOut: number;
  power: number;
  protectLeft: number;
  season: Partial<SeasonStats> & { score: number; w: number; l: number; d: number };
  history: HistoryView[];
  war?: WarView;
}

export interface StatusView {
  ready: true;
  dev: boolean;
  season: string;
  rules: {
    max: number; warHours: number; protectHours: number; coolHours: number; base: number; win: number; minMembers: number;
    sectors: number; nameMax: number; tagMin: number; tagMax: number; colors: readonly string[];
  };
  /** invites I hold */
  invites: { aid: string; name: string; tag: string }[];
  mine?: MineView;
  /** the success message of the request that returned this view */
  note?: string;
}

export interface BrowseRow {
  aid: string;
  name: string;
  tag: string;
  color: string;
  members: number;
  open: boolean;
  power: number;
  rating: number;
  atWar: boolean;
  full: boolean;
}

export interface TargetRow {
  aid: string;
  name: string;
  tag: string;
  color: string;
  members: number;
  power: number;
  rating: number;
  /** why we can't declare on it now ("at war" | "protected" | "fought recently" | "too few members") */
  why?: string;
}

export interface EnemyRow {
  name: string;
  power: number;
  /** left the enemy alliance since the declaration */
  left: boolean;
  inBand: boolean;
  /** the member token (ctx.tok) while the war is live: the Versus scout resolves it with ctx.untok */
  token?: string;
}

export interface WarDetailView extends WarView {
  enemies: EnemyRow[];
  allies: string[];
  canRaid: boolean;
  power: number;
  etag: string;
  tag: string;
}

export interface BoardViewRow extends WinLoss {
  rank: number;
  name: string;
  tag: string;
  color: string;
  score: number;
  rating: number;
  me: boolean;
}

export interface SectorView {
  tag: string;
  name: string;
  color: string;
  mine: boolean;
  enemy: boolean;
  t: number;
}

// ------------------------------------------------------------------------------------------------ helpers
const isObj = AL.isObj;
const num = AL.num;
const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const has = (v: unknown): boolean => v !== undefined && v !== null && v !== false;

function hex(i: unknown): string {
  return A.COLORS[(num(i) ?? 1) - 1] ?? A.COLORS[0]!;
}

function newId(): string {
  return globalThis.crypto.randomUUID().replace(/-/g, '').toLowerCase().slice(0, 12);
}

const fail = (error: string | undefined): AllianceReply => ({ ok: false, error: error ?? "That didn't work" });

// per-process timers (the source's per-server `st.last*`): io -> key -> last time
const marks = new WeakMap<Io, Map<string, number>>();
function markMap(io: Io): Map<string, number> {
  let m = marks.get(io);
  if (!m) {
    m = new Map();
    marks.set(io, m);
  }
  return m;
}
function since(io: Io, key: string, now: number): number {
  const t = markMap(io).get(key);
  return t === undefined ? Infinity : now - t;
}
function mark(io: Io, key: string, now: number): void {
  markMap(io).set(key, now);
}
/** true (and marked) when `every` seconds have passed since the last mark */
function due(io: Io, key: string, now: number, every: number): boolean {
  if (since(io, key, now) < every) return false;
  mark(io, key, now);
  return true;
}

async function filterText(ctx: AllianceCtx, text: string): Promise<[boolean, string?]> {
  if (!ctx.filter) return [true];
  let out: unknown;
  try {
    out = await ctx.filter(text);
  } catch {
    return [false, "The name checker isn't reachable right now; try again"];
  }
  return AL.filterOk(text, out) ? [true] : [false, "That isn't allowed: try different words"];
}

async function refreshDir(io: Io, aid: string): Promise<void> {
  const [ok, doc] = await Ops.getDoc(io, aid);
  if (ok && doc) await Ops.pushDir(io, doc);
}

/** last season's rewards for a member, a day after it ended (once: m_<vid>.claimed). -> ids granted now */
async function claimSeason(io: Io, vid: string, ptr: MemberPtr, doc: AllianceDoc | undefined, now: number): Promise<string[]> {
  const [starts] = seasonBounds(seasonId(now));
  if (now < starts + 86400) return []; // a day's grace: last month's final wars are scored first
  const prev = seasonId(starts - 1);
  if (ptr.claimed[prev]) return [];
  const [ok, ids] = await Ops.claimRewards(io, vid, doc, prev, starts);
  if (ok) ptr.claimed[prev] = true;
  return ok ? ids : [];
}

// ------------------------------------------------------------------------------------------------ views
function memberRows(ctx: AllianceCtx, doc: AllianceDoc, viewer: string): MemberRow[] {
  const rows: MemberRow[] = [];
  for (const [k, m] of Object.entries(doc.members)) {
    rows.push({ mtok: ctx.tok(k), name: String(m.name), role: m.role, power: num(m.power) ?? 0, joined: m.joined, me: k === viewer });
  }
  rows.sort((a, b) => {
    const ra = AL.RANK[a.role] ?? 0;
    const rb = AL.RANK[b.role] ?? 0;
    if (ra !== rb) return rb - ra;
    if (a.power !== b.power) return b.power - a.power;
    return cmp(a.name, b.name);
  });
  return rows;
}

async function readWar(io: Io, warId: string): Promise<WarDoc | undefined> {
  const [ok, raw] = await io.get(`w_${warId}`);
  return ok && isObj(raw) ? (raw as unknown as WarDoc) : undefined;
}

/** display score = max(live tally, last flush) */
async function liveScore(io: Io, war: WarDoc): Promise<SidePts> {
  if (war.state !== 'live') return war.pts ?? { A: 0, B: 0 };
  const [ok, t] = await Ops.live(io, war.id);
  const tt = ok && t ? t : { A: 0, B: 0 };
  const f: Partial<SidePts> = war.pts ?? {};
  return { A: Math.max(tt.A, num(f.A) ?? 0), B: Math.max(tt.B, num(f.B) ?? 0) };
}

async function warView(io: Io, doc: AllianceDoc, now: number, war?: WarDoc): Promise<WarView | undefined> {
  const w = doc.war;
  if (!isObj(w)) return undefined;
  const wd = war ?? (await readWar(io, w.id));
  const score = wd ? await liveScore(io, wd) : { A: 0, B: 0 };
  const other: Side = w.side === 'A' ? 'B' : 'A';
  const out: WarView = {
    side: w.side, enemy: { name: w.ename, tag: w.etag, color: hex(w.ecolor) },
    endsIn: Math.max(0, (num(w.endsAt) ?? 0) - now), scoring: now >= (num(w.endsAt) ?? 0),
    us: score[w.side] ?? 0, them: score[other] ?? 0,
  };
  if (w.final) out.final = w.final;
  if (wd && wd.top) out.top = { us: wd.top[w.side] ?? [], them: wd.top[other] ?? [] };
  return out;
}

async function statusView(ctx: AllianceCtx, ptr: MemberPtr, doc: AllianceDoc | undefined, now: number, note?: string): Promise<StatusView> {
  const viewer = ctx.me.vid;
  const season = seasonId(now);
  const out: StatusView = {
    ready: true, dev: ctx.dev === true, season,
    rules: { max: A.MAX_MEMBERS, warHours: A.WAR_HOURS, protectHours: A.PROTECT_HOURS, coolHours: A.PAIR_COOLDOWN_HOURS,
      base: A.POINTS.base, win: A.POINTS.winBonus, minMembers: A.MIN_MEMBERS, sectors: A.SECTORS,
      nameMax: A.NAME.max, tagMin: A.TAG.min, tagMax: A.TAG.max, colors: A.COLORS },
    invites: [],
  };
  const inv = Object.entries(ptr.invites).filter(([, r]) => isObj(r)).sort((a, b) => (num(a[1].t) ?? 0) - (num(b[1].t) ?? 0) || cmp(a[0], b[0]));
  for (const [aid, r] of inv) out.invites.push({ aid, name: String(r.name), tag: String(r.tag) });
  if (doc) {
    const role = AL.role(doc, viewer);
    const reqs: RequestRow[] = [];
    for (const [k, r] of Object.entries(doc.requests)) {
      if (isObj(r)) reqs.push({ mtok: ctx.tok(k), name: String(r.name), power: num(r.power) ?? 0, t: r.t });
    }
    reqs.sort((a, b) => (a.t ?? 0) - (b.t ?? 0));
    const hist: HistoryView[] = doc.history.map((h) => ({ enemy: h.enemy, etag: h.etag, ecolor: hex(h.ecolor), result: h.result,
      us: h.us, them: h.them, d: h.d, t: h.t, top: h.top, etop: h.etop }));
    const mine: MineView = {
      name: doc.name, tag: doc.tag, color: hex(doc.color), open: doc.open === true, rating: Math.floor(doc.rating),
      record: doc.record, members: memberRows(ctx, doc, viewer), count: AL.count(doc.members),
      officer: (AL.RANK[role ?? ''] ?? 0) >= AL.RANK.officer!, leader: role === 'leader',
      requests: reqs, invitesOut: AL.count(doc.invites), power: AL.power(doc),
      protectLeft: Math.max(0, (num(doc.protectUntil) ?? 0) - now),
      season: AL.copy(AL.seasonOf(doc, season) ?? { score: 0, w: 0, l: 0, d: 0 }),
      history: hist,
    };
    if (role) mine.role = role;
    const wv = await warView(ctx.io, doc, now);
    if (wv) mine.war = wv;
    out.mine = mine;
  }
  if (note !== undefined) out.note = note;
  return out;
}

/** a fresh status (the source's refreshMine(true) + statusFor) */
async function status(ctx: AllianceCtx, note?: string): Promise<AllianceReply> {
  const now = ctx.io.now();
  const [ok, ptr, doc] = await Ops.pointer(ctx.io, ctx.me.vid);
  if (!ok || !ptr) return fail(Ops.DOWN);
  return { ok: true, value: await statusView(ctx, ptr, doc, now, note) };
}

/** the end of a write: the fresh status, or the reason it failed */
async function after(ctx: AllianceCtx, ok: boolean, why: string | undefined, note?: string): Promise<AllianceReply> {
  if (!ok) return fail(why);
  return status(ctx, note);
}

/** The viewer's own upkeep on status (the source's refreshMine): post my power when it moved (10%, at most every
 *  30 min, or a new name), refresh my alliance's directory row (10 min), claim last season's rewards. */
async function upkeep(ctx: AllianceCtx, ptr: MemberPtr, doc: AllianceDoc | undefined, now: number): Promise<void> {
  const { io, me } = ctx;
  if (doc) {
    const m = doc.members[me.vid];
    let changed = false;
    if (m) {
      const cur = num(m.power) ?? 0;
      const renamed = m.name !== me.name;
      if ((since(io, `p|${me.vid}`, now) >= A.EVERY.power || renamed)
        && (Math.abs(me.power - cur) >= Math.max(1, cur * A.POWER_DELTA) || renamed)) {
        mark(io, `p|${me.vid}`, now);
        const [okE] = await Ops.editAlliance(io, doc.id, (d) => [AL.setPower(d, me.vid, me.power, me.name)]);
        if (okE) changed = AL.setPower(doc, me.vid, me.power, me.name);
      }
    }
    if (changed) mark(io, `d|${doc.id}`, now);
    if (changed || due(io, `d|${doc.id}`, now, A.EVERY.dir)) await Ops.pushDir(io, doc);
  }
  await claimSeason(io, me.vid, ptr, doc, now);
}

// ------------------------------------------------------------------------------------------------ requests
type Handler = (ctx: AllianceCtx, args: unknown[]) => Promise<AllianceReply>;
const H: Record<string, Handler> = {};

H.status = async (ctx) => {
  const now = ctx.io.now();
  const [ok, ptr, doc] = await Ops.pointer(ctx.io, ctx.me.vid);
  if (!ok || !ptr) return fail(Ops.DOWN);
  await upkeep(ctx, ptr, doc, now);
  return { ok: true, value: await statusView(ctx, ptr, doc, now) };
};

H.create = async (ctx, [name, tag, color]) => {
  const [okN, n] = AL.checkName(name);
  if (!okN) return fail(n);
  const [okT, t] = AL.checkTag(tag);
  if (!okT) return fail(t);
  const ci = Math.min(Math.max(Math.floor(num(color) ?? 1), 1), A.COLORS.length);
  const [okF1, why1] = await filterText(ctx, n);
  if (!okF1) return fail(why1);
  const [okF2, why2] = await filterText(ctx, t);
  if (!okF2) return fail(why2);
  const { io, me } = ctx;
  const [ok, res] = await Ops.create(io, me, newId(), n, t, ci, io.now());
  if (ok) await refreshDir(io, res);
  return after(ctx, ok, res, ok ? `Alliance [${t}] ${n} founded` : undefined);
};

H.browse = async (ctx) => {
  const { io, me } = ctx;
  const [ok, rows] = await Ops.dirList(io, 60);
  if (!ok) return fail(Ops.DOWN);
  const [, ptr] = await Ops.pointer(io, me.vid);
  const mine = ptr?.aid;
  const pw = me.power;
  const out: BrowseRow[] = [];
  for (const r of rows) {
    const v = r.v;
    if (r.aid !== mine && isObj(v)) {
      out.push({ aid: r.aid, name: String(v.n), tag: String(v.t), color: hex(v.col), members: num(v.c) ?? 0, open: v.o === true,
        power: num(v.p) ?? 0, rating: Math.floor(num(v.r) ?? A.ELO.start), atWar: v.w === true, full: (num(v.c) ?? 0) >= A.MAX_MEMBERS });
    }
  }
  out.sort((a, b) => {
    if (a.full !== b.full) return a.full ? 1 : -1;
    if (a.open !== b.open) return a.open ? -1 : 1;
    const da = Math.abs(a.power / Math.max(1, a.members) - pw);
    const db = Math.abs(b.power / Math.max(1, b.members) - pw);
    return da - db;
  });
  return { ok: true, value: { rows: out.slice(0, 30) } };
};

async function joinish(ctx: AllianceCtx, aid: unknown, invited: boolean): Promise<AllianceReply> {
  if (typeof aid !== 'string' || aid.length > 40) return fail('Pick an alliance');
  const { io, me } = ctx;
  const now = io.now();
  const [ok, res] = invited ? await Ops.join(io, me, aid, now) : await Ops.request(io, me, aid, now);
  if (ok) {
    const [, , doc] = await Ops.pointer(io, me.vid);
    if (doc) await Ops.pushDir(io, doc);
  }
  const note = !ok ? undefined : res === 'requested' ? 'Request sent: an officer will let you in' : 'You joined the alliance';
  return after(ctx, ok, res, note);
}

H.join = (ctx, [aid]) => joinish(ctx, aid, false);
H.invite_ok = (ctx, [aid]) => joinish(ctx, aid, true);

H.invite_no = async (ctx, [aid]) => {
  if (typeof aid !== 'string') return fail('Bad invite');
  return after(ctx, await Ops.dropInvite(ctx.io, ctx.me.vid, aid), Ops.DOWN);
};

/** my alliance (the source's officerOp: the rank checks are in the transforms) */
async function myAlliance(ctx: AllianceCtx): Promise<[true, AllianceDoc] | [false, string]> {
  const [ok, , doc] = await Ops.pointer(ctx.io, ctx.me.vid);
  if (!ok) return [false, Ops.DOWN];
  if (!doc) return [false, "You're not in an alliance"];
  return [true, doc];
}

H.accept = async (ctx, [t]) => {
  const [ok, doc] = await myAlliance(ctx);
  if (!ok) return fail(doc);
  const vid = typeof t === 'string' ? ctx.untok(t) : undefined;
  if (vid === undefined) return fail('Refresh and try again');
  const { io, me } = ctx;
  const [okA, why] = await Ops.accept(io, me.vid, doc.id, vid, io.now());
  if (okA) await refreshDir(io, doc.id);
  return after(ctx, okA, why, okA ? 'New member let in' : undefined);
};

H.decline = async (ctx, [t]) => {
  const [ok, doc] = await myAlliance(ctx);
  if (!ok) return fail(doc);
  const vid = typeof t === 'string' ? ctx.untok(t) : undefined;
  if (vid === undefined) return fail('Refresh and try again');
  const [okD, why] = await Ops.decline(ctx.io, ctx.me.vid, doc.id, vid);
  return after(ctx, okD, why);
};

/** target: { vid, name } (the caller resolved the Versus galaxy token and checked they're in Versus) */
H.invite = async (ctx, [target]) => {
  const [ok, doc] = await myAlliance(ctx);
  if (!ok) return fail(doc);
  if (!isObj(target) || typeof target.vid !== 'string' || target.vid === '') return fail('Refresh the galaxy map first');
  const name = typeof target.name === 'string' && target.name !== '' ? target.name : 'A rival';
  const [okI, why] = await Ops.invite(ctx.io, ctx.me.vid, doc.id, { vid: target.vid, name }, ctx.io.now());
  return after(ctx, okI, why, okI ? 'Invite sent' : undefined);
};

H.leave = async (ctx) => {
  const { io, me } = ctx;
  const [, , doc] = await Ops.pointer(io, me.vid);
  const [ok, why, gone] = await Ops.leave(io, me, io.now());
  if (ok && doc) {
    if (gone) await Ops.dirSet(io, doc.id, undefined, 0);
    else await refreshDir(io, doc.id);
  }
  return after(ctx, ok, why, ok ? (gone ? 'Your alliance has disbanded' : 'You left the alliance') : undefined);
};

H.kick = async (ctx, [t]) => {
  const [ok, doc] = await myAlliance(ctx);
  if (!ok) return fail(doc);
  const vid = typeof t === 'string' ? ctx.untok(t) : undefined;
  if (vid === undefined) return fail('Refresh and try again');
  const [okK, why] = await Ops.kick(ctx.io, ctx.me.vid, doc.id, vid);
  if (okK) await refreshDir(ctx.io, doc.id);
  return after(ctx, okK, why, okK ? 'Member removed' : undefined);
};

H.role = async (ctx, [t, r]) => {
  const [ok, doc] = await myAlliance(ctx);
  if (!ok) return fail(doc);
  const vid = typeof t === 'string' ? ctx.untok(t) : undefined;
  if (vid === undefined || typeof r !== 'string') return fail('Refresh and try again');
  const [okR, why] = await Ops.editAlliance(ctx.io, doc.id, (d) => AL.setRole(d, ctx.me.vid, vid, r));
  return after(ctx, okR, why, okR ? (r === 'leader' ? 'Leadership handed over' : 'Role changed') : undefined);
};

H.open = async (ctx, [open]) => {
  const [ok, doc] = await myAlliance(ctx);
  if (!ok) return fail(doc);
  const [okO, why] = await Ops.editAlliance(ctx.io, doc.id, (d) => AL.setOpen(d, ctx.me.vid, open === true));
  if (okO) await refreshDir(ctx.io, doc.id);
  return after(ctx, okO, why);
};

/** alliances we could declare war on (power band), each with why not when it can't be */
H.targets = async (ctx) => {
  const [ok, doc] = await myAlliance(ctx);
  if (!ok) return fail(doc);
  const pw = AL.power(doc);
  const lo = Math.floor(pw * A.BAND.lo);
  const hi = Math.ceil(pw * A.BAND.hi + 1);
  const [okL, rows] = await Ops.dirList(ctx.io, 50, lo, hi, pw);
  if (!okL) return fail(Ops.DOWN);
  const t = ctx.io.now();
  const out: TargetRow[] = [];
  for (const r of rows) {
    const v = r.v;
    if (r.aid !== doc.id && isObj(v)) {
      let why: string | undefined;
      if (v.w) why = 'at war';
      else if ((num(v.pu) ?? 0) > t) why = 'protected';
      else if ((num(doc.cool[r.aid]) ?? 0) > t) why = 'fought recently';
      else if ((num(v.c) ?? 0) < A.MIN_MEMBERS) why = 'too few members';
      const row: TargetRow = { aid: r.aid, name: String(v.n), tag: String(v.t), color: hex(v.col), members: num(v.c) ?? 0,
        power: num(v.p) ?? 0, rating: Math.floor(num(v.r) ?? A.ELO.start) };
      if (why !== undefined) row.why = why;
      out.push(row);
    }
  }
  out.sort((a, b) => {
    if ((a.why === undefined) !== (b.why === undefined)) return a.why === undefined ? -1 : 1;
    return Math.abs(a.power - pw) - Math.abs(b.power - pw);
  });
  return { ok: true, value: { rows: out, power: pw, lo, hi } };
};

H.declare = async (ctx, [target]) => {
  const [ok, doc] = await myAlliance(ctx);
  if (!ok) return fail(doc);
  if (typeof target !== 'string' || target.length > 40) return fail('Pick an alliance');
  const { io, me } = ctx;
  const now = io.now();
  const warId = `${now.toString(16)}${newId().slice(0, 6)}`;
  const [okD, res] = await Ops.declare(io, { vid: me.vid }, doc.id, target, warId, now);
  if (!okD) return fail(res);
  await io.dirPut(WAR_NS, warId, res.endsAt, { a: doc.id, b: target }, A.WAR_HOURS * 3600 + A.TTL.itemsPad);
  await refreshDir(io, doc.id);
  await refreshDir(io, target);
  return after(ctx, true, undefined, `War declared on [${res.b.tag}] ${res.b.name}: ${A.WAR_HOURS} hours, every raid counts`);
};

/** the current war: score, time, top raiders, and the enemy's members with tokens for the ordinary Versus scout */
H.war = async (ctx) => {
  const { io, me } = ctx;
  const now = io.now();
  const [ok, , doc] = await Ops.pointer(io, me.vid);
  if (!ok) return fail(Ops.DOWN);
  if (!doc || !isObj(doc.war)) return { ok: true, value: { none: true } };
  const w = doc.war;
  const war = await readWar(io, w.id);
  if (!war) return fail(Ops.DOWN);
  const view = (await warView(io, doc, now, war))!;
  const mineSide = w.side === 'A' ? war.a : war.b;
  const them = w.side === 'A' ? war.b : war.a;
  const [, edoc] = await Ops.getDoc(io, them.aid);
  const pw = me.power;
  const canRaid = war.state === 'live' && now < war.endsAt;
  const rows: EnemyRow[] = [];
  for (const [k, name] of Object.entries(them.roster)) {
    const m = edoc ? edoc.members[k] : undefined;
    const p = m ? num(m.power) ?? 0 : 0;
    const inBand = p >= Math.floor(pw * A.TARGET_BAND.lo) && p <= Math.ceil(pw * A.TARGET_BAND.hi + 1);
    const row: EnemyRow = { name: String(name), power: p, left: m === undefined, inBand };
    if (canRaid) row.token = ctx.tok(k);
    rows.push(row);
  }
  rows.sort((a, b) => {
    if (a.inBand !== b.inBand) return a.inBand ? -1 : 1;
    return Math.abs(a.power - pw) - Math.abs(b.power - pw);
  });
  const allies = Object.values(mineSide.roster).map((n) => String(n)).sort(cmp);
  const out: WarDetailView = { ...view, enemies: rows, allies, canRaid, power: pw, etag: them.tag, tag: mineSide.tag };
  return { ok: true, value: out };
};

H.board = async (ctx) => {
  const { io, me } = ctx;
  const now = io.now();
  const sid = seasonId(now);
  const [okT, top] = await io.topOrdered(Ops.seasonStore(sid), 50);
  const [okN, names] = await io.get(`b_${sid}`);
  if (!okT || !okN) return fail(Ops.DOWN);
  const [, ptr] = await Ops.pointer(io, me.vid);
  const mine = ptr?.aid;
  const nm = isObj(names) && isObj(names.rows) ? names.rows : {};
  const rows: BoardViewRow[] = [];
  top.forEach((r, i) => {
    const n = nm[r.key];
    if (isObj(n)) {
      rows.push({ rank: i + 1, name: String(n.name), tag: String(n.tag), color: hex(n.color), score: r.value,
        rating: Math.floor(num(n.rating) ?? A.ELO.start), w: num(n.w) ?? 0, l: num(n.l) ?? 0, d: num(n.d) ?? 0, me: r.key === mine });
    }
  });
  const [, ends] = seasonBounds(sid);
  return { ok: true, value: { season: sid, endsIn: Math.max(0, ends - now), rows, rewards: A.REWARDS } };
};

H.sectors = async (ctx) => {
  const { io, me } = ctx;
  const now = io.now();
  const sid = seasonId(now);
  const [ok, raw] = await io.get(`s_${sid}`);
  if (!ok) return fail(Ops.DOWN);
  const sd = AL.sectorsNorm(raw);
  const [, , doc] = await Ops.pointer(io, me.vid);
  const mine = doc?.id;
  const enemy = doc?.war?.enemy;
  const cells: (SectorView | false)[] = [];
  for (let i = 1; i <= A.SECTORS; i++) {
    const s = sd.sectors[String(i)];
    cells.push(isObj(s)
      ? { tag: String(s.tag), name: String(s.name), color: hex(s.color), mine: s.aid === mine, enemy: s.aid === enemy, t: s.t }
      : false);
  }
  const [, ends] = seasonBounds(sid);
  return { ok: true, value: { season: sid, n: A.SECTORS, cells, endsIn: Math.max(0, ends - now), held: mine ? AL.sectorsHeld(sd, mine) : 0 } };
};

// ------------------------------------------------------------------------------------------------ practice (dev)
// The source's Studio sims: practice rival alliances, a sim ally, a short or finished war, sample war points. The
// practice rivals are made here (the source took the Versus sim's seeded rivals); their vids start with "sim:".
type SimFn = (ctx: AllianceCtx) => Promise<string | undefined>;
const Sim: Record<string, SimFn> = {};

function practiceRivals(me: AllianceCtx['me']): { vid: string; name: string; power: number }[] {
  const base = Math.max(100, Math.floor(me.power));
  const out: { vid: string; name: string; power: number }[] = [];
  for (let i = 0; i < 9; i++) {
    // the weakest eight at 35%..70% of our power fill the two rival alliances; the strongest (100%) is our practice ally
    out.push({ vid: `sim:${i + 1}`, name: SIM_NAMES[i] ?? `Rival ${i + 1}`, power: Math.floor((base * (i < 8 ? 35 + 5 * i : 100)) / 100) });
  }
  return out;
}

/** two rival alliances from the practice rivals, and a practice ally in ours (so we can declare) */
Sim.seed = async (ctx) => {
  const { io, me } = ctx;
  const now = io.now();
  const rivals = practiceRivals(me).sort((a, b) => a.power - b.power);
  const ally = rivals.pop()!;
  const [ok, , doc] = await Ops.pointer(io, me.vid);
  if (!ok) return Ops.DOWN;
  let target = Math.max(1, doc ? AL.power(doc) : me.power);
  const needAlly = doc !== undefined && AL.count(doc.members) < A.MIN_MEMBERS;
  if (needAlly) target += ally.power;
  const defs: [string, string, number][] = [['Iron Comet Pact', 'ICP', 3], ['Glasswater League', 'GWL', 7]];
  let next = 0;
  for (let i = 0; i < defs.length; i++) {
    const [name, tag, color] = defs[i]!;
    const aid = `sim${i + 1}`;
    const picks: typeof rivals = [];
    let sum = 0;
    while (rivals[next] && (picks.length < A.MIN_MEMBERS || sum + rivals[next]!.power <= target * 1.2)) {
      picks.push(rivals[next]!);
      sum += rivals[next]!.power;
      next++;
    }
    if (picks.length < A.MIN_MEMBERS) break;
    const lead = picks[0]!;
    const adoc = AL.newAlliance(aid, name, tag, color, lead.vid, lead.name, lead.power, now);
    adoc.protectUntil = 0;
    for (const r of picks.slice(1)) adoc.members[r.vid] = { name: r.name, role: 'member', power: r.power, joined: now };
    await io.update(`a_${aid}`, () => adoc);
    await io.update(`t_${tag}`, () => ({ aid, t: now }));
    for (const k of Object.keys(adoc.members)) {
      await io.update(`m_${k}`, (old) => {
        const p = AL.ptrNorm(old);
        p.aid = aid;
        return p;
      });
    }
    await Ops.pushDir(io, adoc);
  }
  if (doc && needAlly) {
    await Ops.editAlliance(io, doc.id, (d) => {
      d.members[ally.vid] = { name: ally.name, role: 'officer', power: ally.power, joined: now };
      return [true];
    });
    await io.update(`m_${ally.vid}`, (old) => {
      const p = AL.ptrNorm(old);
      p.aid = doc.id;
      return p;
    });
    await refreshDir(io, doc.id);
  }
  return undefined;
};

/** moves our war's end to `ends` (the war doc, both alliances, the war index) */
async function setEnds(ctx: AllianceCtx, ends: number): Promise<string | undefined> {
  const { io, me } = ctx;
  const [, , doc] = await Ops.pointer(io, me.vid);
  const w = doc?.war;
  if (!doc || !w) return 'Not at war';
  await io.update(`w_${w.id}`, (old) => {
    if (!isObj(old)) return undefined;
    old.endsAt = ends;
    return old;
  });
  for (const aid of [doc.id, w.enemy]) {
    await Ops.editAlliance(io, aid, (d) => {
      if (d.war && d.war.id === w.id) d.war.endsAt = ends;
      return [true];
    });
  }
  await io.dirPut(WAR_NS, w.id, ends, { a: doc.id, b: w.enemy }, A.WAR_HOURS * 3600 + A.TTL.itemsPad);
  return undefined;
}

Sim.short = (ctx) => setEnds(ctx, ctx.io.now() + 300);

/** the war ends now and is scored straight away (no grace in practice) */
Sim.finish = async (ctx) => {
  const { io, me } = ctx;
  const [, , doc] = await Ops.pointer(io, me.vid);
  const w = doc?.war;
  if (!w) return 'Not at war';
  const now = io.now();
  const why = await setEnds(ctx, now - A.GRACE - 1);
  if (why) return why;
  const [ok, res] = await Ops.finalise(io, w.id, 'dev', now);
  if (!ok) return res;
  await io.dirDel(WAR_NS, w.id);
  await refreshDir(io, doc!.id);
  await refreshDir(io, w.enemy);
  return undefined;
};

/** war points as if raids had landed: one enemy raid on us, one of ours on them */
Sim.points = async (ctx) => {
  const { io, me } = ctx;
  const [, , doc] = await Ops.pointer(io, me.vid);
  const w = doc?.war;
  if (!w) return 'Not at war';
  const war = await readWar(io, w.id);
  if (!war) return 'no war doc';
  const them = w.side === 'A' ? war.b : war.a;
  const other: Side = w.side === 'A' ? 'B' : 'A';
  const ek = Object.keys(them.roster).sort(cmp)[0];
  const now = io.now();
  const base = { starts: war.startsAt, ends: war.endsAt, t: now };
  const e1: AwardEntry = { war: w.id, raid: `sim${newId().slice(0, 6)}`, side: other, uid: ek ?? 'sim:0',
    name: ek !== undefined ? them.roster[ek] ?? 'A rival' : 'A rival', pts: 120, ...base };
  const e2: AwardEntry = { war: w.id, raid: `sim${newId().slice(0, 6)}`, side: w.side, uid: me.vid, name: me.name, pts: 75, ...base };
  for (const e of [e1, e2]) await Ops.award(io, e, now);
  return undefined;
};

Sim.status = async () => undefined;

H.sim = async (ctx, [what]) => {
  if (!ctx.dev) return fail('Practice tools are for dev servers only');
  const fn = typeof what === 'string' && Object.prototype.hasOwnProperty.call(Sim, what) ? Sim[what] : undefined;
  if (!fn) return fail('Unknown sim action');
  const err = await fn(ctx);
  if (err !== undefined) return fail(err);
  return status(ctx);
};

/**
 * One alliance request from `ctx.me`. Actions: status | create name tag colour | browse | join aid | invite_ok aid |
 * invite_no aid | accept mtok | decline mtok | invite {vid, name} | leave | kick mtok | role mtok officer|member|leader |
 * open bool | targets | declare aid | war | board | sectors | sim seed|short|finish|points|status (ctx.dev only).
 * Writes answer with the fresh status view (and `note`); `value` is plain JSON.
 */
export async function allianceRequest(ctx: AllianceCtx, action: string, args: unknown[] = []): Promise<AllianceReply> {
  const h = Object.prototype.hasOwnProperty.call(H, action) ? H[action] : undefined;
  if (!h) return fail('Unknown alliance request');
  try {
    return await h(ctx, Array.isArray(args) ? args : []);
  } catch (err) {
    console.warn(`[alliance] ${action}:`, err);
    return fail('Something went wrong; try again');
  }
}

// ------------------------------------------------------------------------------------------------ Versus hooks
/** The alliance tag on a system's public Versus card (undefined = none). */
export async function allianceTagOf(io: Io, vid: string): Promise<string | undefined> {
  const [ok, , doc] = await Ops.pointer(io, vid);
  return ok && doc && typeof doc.tag === 'string' ? doc.tag : undefined;
}

/**
 * Launch: the war a raid by atkVid on defVid scores for (store it on the raid plan), or undefined. Liberation raids
 * and friend raids never score. The war doc's rosters (fixed at declaration) decide who is on which side.
 */
export async function allianceWarFor(io: Io, atkVid: string, defVid: string, now: number, liberation = false,
  friend = false): Promise<RaidWar | undefined> {
  if (friend || liberation) return undefined;
  const [ok, , doc] = await Ops.pointer(io, atkVid);
  if (!ok || !doc || !isObj(doc.war) || has(doc.war.final)) return undefined;
  const war = await readWar(io, doc.war.id);
  if (!war) return undefined;
  return AL.raidWar(war, atkVid, defVid, now, liberation);
}

/** The war banner over the raid HUD. */
export function allianceBanner(w: RaidWar): string {
  return `ALLIANCE WAR · [${w.tag}] raiding [${w.etag}] · up to ${A.POINTS.base + A.POINTS.winBonus} war points`;
}

/** A finished raid, as the Versus server knows it. `t` = when it finished (default now). */
export interface WarRaid {
  raidId: string;
  atkVid: string;
  atkName: string;
  /** informational: points are by vaults breached / total only (the source derives the result from them) */
  result?: string;
  breached: number;
  total: number;
  repeated?: boolean;
  t?: number;
}

/**
 * The raid ended: its war-points entry (undefined = not a war raid, or no points). Keyed on the result only, so
 * however the raid was fought (on foot, suits, fleets) it scores the same. Keep it in an outbox and post it with
 * alliancePostAward until that answers done.
 */
export function allianceEntry(war: RaidWar | undefined, raid: WarRaid, now: number): AwardEntry | undefined {
  if (!isObj(war)) return undefined;
  const total = num(raid.total) ?? 0;
  const breached = num(raid.breached) ?? 0;
  let result = 'fail';
  if (total > 0 && breached >= total) result = 'win';
  else if (breached > 0) result = 'partial';
  return AL.awardEntry(war, raid.raidId, raid.atkVid, String(raid.atkName || 'A rival'), result, breached, total,
    raid.repeated === true, raid.t ?? now);
}

/** Outbox flush: done = posted, or dropped for good (late / bad / older than 7 days); false = keep it and retry. */
export async function alliancePostAward(io: Io, entry: AwardEntry, now: number): Promise<{ done: boolean; how: string }> {
  if (now - (num(entry.t) ?? now) > 7 * 86400) return { done: true, how: 'old' };
  try {
    const [done, how] = await Ops.award(io, entry, now);
    return { done, how };
  } catch (err) {
    console.warn('[alliance] award:', err);
    return { done: false, how: 'retry' };
  }
}

/** allianceEntry + alliancePostAward in one call (idempotent by raid id): done false = call again later. */
export async function allianceAward(io: Io, war: RaidWar | undefined, raid: WarRaid, now: number): Promise<{ done: boolean; how: string; entry?: AwardEntry }> {
  const entry = allianceEntry(war, raid, now);
  if (!entry) return { done: true, how: 'none' };
  return { ...(await alliancePostAward(io, entry, now)), entry };
}

export interface TickReport {
  flushed: string[];
  finalised: string[];
  /** vid -> reward cosmetics granted by this tick */
  granted: Record<string, string[]>;
}

async function warRound(io: Io, warId: string, endsAt: number, now: number, owner: string, rep: TickReport): Promise<void> {
  if (now >= endsAt + A.GRACE) {
    if (!due(io, `F|${owner}|${warId}`, now, A.EVERY.finalise)) return;
    const [ok, res] = await Ops.finalise(io, warId, owner, now);
    if (ok) {
      await io.dirDel(WAR_NS, warId);
      rep.finalised.push(warId);
      const war = await readWar(io, warId);
      if (war) for (const s of [war.a, war.b]) await refreshDir(io, s.aid);
    } else if (res === 'no such war') {
      await io.dirDel(WAR_NS, warId);
    }
  } else if (due(io, `f|${owner}|${warId}`, now, A.EVERY.flush)) {
    const [ok] = await Ops.flush(io, warId, owner, now);
    if (ok) rep.flushed.push(warId);
  }
}

/**
 * The timer work (the source's per-server war round): flush every live war's tallies into its war doc (at most every
 * 5 minutes, one server per war: lock l:<warId>), score every war past its grace period (lock f:<warId>, retried at
 * most once a minute), drop scored wars from the war index. For each vid in `vids` (e.g. the players online on this
 * server) it also covers their alliance's war, refreshes its directory row (10 min) and claims last season's rewards.
 * Safe to call often and from many servers. `owner` = this server's lock owner id.
 */
export async function allianceTick(io: Io, now: number, owner: string, vids: readonly string[] = []): Promise<TickReport> {
  const rep: TickReport = { flushed: [], finalised: [], granted: {} };
  const wars = new Map<string, number>();
  const [okI, rows] = await io.dirRange(WAR_NS, 0, Number.MAX_SAFE_INTEGER, 0, 500);
  if (okI) for (const r of rows) wars.set(r.key, r.sort);
  for (const vid of vids) {
    const [ok, ptr, doc] = await Ops.pointer(io, vid);
    if (!ok || !ptr) continue;
    if (doc) {
      if (isObj(doc.war) && !wars.has(doc.war.id)) wars.set(doc.war.id, num(doc.war.endsAt) ?? 0);
      if (due(io, `d|${doc.id}`, now, A.EVERY.dir)) await Ops.pushDir(io, doc);
    }
    const ids = await claimSeason(io, vid, ptr, doc, now);
    if (ids.length > 0) rep.granted[vid] = ids;
  }
  const order = [...wars.entries()].sort((a, b) => a[1] - b[1] || cmp(a[0], b[0]));
  for (const [warId, endsAt] of order) {
    try {
      await warRound(io, warId, endsAt, now, owner, rep);
    } catch (err) {
      console.warn(`[alliance] war round ${warId}:`, err);
    }
  }
  return rep;
}

/**
 * Alliance Wars cosmetics a player has earned (never sold). Claims season `sid` first when it ended over a day ago and
 * isn't claimed yet (default: last season). -> { ok, own: every earned id (sorted), granted: ids new from this call }
 */
export async function allianceRewards(io: Io, vid: string, sid?: string): Promise<{ ok: boolean; own: string[]; granted: string[] }> {
  const now = io.now();
  const [ok, ptr, doc] = await Ops.pointer(io, vid);
  if (!ok || !ptr) return { ok: false, own: [], granted: [] };
  const owned = (extra: readonly string[]): string[] => [...new Set([...Object.keys(ptr.own), ...extra])].sort(cmp);
  const season = sid ?? seasonId(seasonBounds(seasonId(now))[0] - 1);
  let granted: string[] = [];
  if (!ptr.claimed[season]) {
    const [, ends] = seasonBounds(season);
    if (now >= ends + 86400) {
      const [okC, ids] = await Ops.claimRewards(io, vid, doc, season, ends);
      if (!okC) return { ok: false, own: owned([]), granted: [] };
      granted = ids;
    }
  }
  return { ok: true, own: owned(granted), granted };
}
