// Alliance Wars pure logic (the Roblox edition's Shared/AllianceLogic): name and tag rules, the alliance-doc membership
// transforms, war declaration checks, war points, Elo, tallies, results, galaxy sectors and season rewards. No I/O, no
// clock, no randomness: a storage transaction may run a transform more than once, so a transform only edits the doc it
// is given and returns what the caller acts on AFTER the write commits. Used by the Zenith.net server flows
// (server/zenith-versus/allianceops.ts, alliance.ts) and the tests (tests/alliance.test.ts).
//
// Port: player ids are opaque Versus ids (strings, `vid`), never account ids; alliance ids are strings; times are unix
// seconds. Doc shapes are kept from the source (plain JSON, so they round-trip through any store):
//   Alliance doc (a_<aid>): { v, id, name, tag, color, created, open, leader, members = { [vid]: { name, role, power,
//     joined } }, requests = { [vid]: { name, power, t } }, invites = { [vid]: { name, t } }, war?: { id, side "A"|"B",
//     enemy, ename, etag, ecolor, startsAt, endsAt, final? }, rating, record = { w, l, d }, cool = { [aid]: untilT },
//     protectUntil, done = [warId ring], history = [...], season = { id, score, pts, w, l, d }, hist = { [sid]: season },
//     gone?: t }
//   War doc (w_<warId>): { v, id, a: side, b: side, startsAt, endsAt, state "live"|"final"|"void", pts = { A, B },
//     top = { A: [...], B: [...] }, n, flushedAt?, result?, closed? }; side = { aid, name, tag, color, rating, power,
//     roster = { [vid]: name } } (the roster is fixed when the war is declared).
//   Member pointer (m_<vid>): { aid?, invites = { [aid]: { name, tag, t } }, own = { [cosmeticId]: true },
//     claimed = { [seasonId]: true } }
//   Sector doc (s_<seasonId>): { sectors = { ["1".."N"]: { aid, tag, name, color, t, war } }, applied = { [warId]: true },
//     order = [warId] }
//   Board names (b_<seasonId>): { rows = { [aid]: { name, tag, color, score, rating, w, l, d } } }
//
// The source's Lua truthiness is kept where it matters: a number (also 0) counts as "set"; only nil/false are unset.
import {
  BAND, ELO, GRACE, HISTORY, MAX_INVITES, MAX_MEMBERS, MAX_MY_INVITES, MAX_OFFICERS, MAX_REQUESTS, MIN_MEMBERS, NAME,
  PAIR_COOLDOWN_HOURS, POINTS, PROTECT_HOURS, REQUEST_DAYS, REWARDS, SEASON, TAG, TOP, WAR_HOURS,
} from './alliancedefs';
import { copy } from './versuslogic';

export { copy };

export type Role = 'leader' | 'officer' | 'member';
export type Side = 'A' | 'B';
export type Outcome = 'win' | 'draw' | 'loss';
export type RaidResult = 'win' | 'partial' | 'fail';

export interface Member {
  name: string;
  role: Role;
  power: number;
  joined: number;
}

export interface JoinRequest {
  name: string;
  power: number;
  t: number;
}

export interface AllianceInvite {
  name: string;
  t: number;
}

/** an alliance's pointer at its current war */
export interface WarRef {
  id: string;
  side: Side;
  enemy: string;
  ename: string;
  etag: string;
  ecolor: number;
  startsAt: number;
  endsAt: number;
  final?: { result: Outcome; us: number; them: number };
}

export interface WinLoss {
  w: number;
  l: number;
  d: number;
}

export interface SeasonStats extends WinLoss {
  id: string;
  score: number;
  pts: number;
}

export interface TopRow {
  name: string;
  pts: number;
  raids: number;
}

export interface HistoryRow {
  war: string;
  enemy: string;
  etag: string;
  ecolor: number;
  result: Outcome;
  us: number;
  them: number;
  d: number;
  t: number;
  top: TopRow[];
  etop: TopRow[];
}

export interface AllianceDoc {
  v: 1;
  id: string;
  name: string;
  tag: string;
  /** index into COLORS (1-based, as stored by the source) */
  color: number;
  created: number;
  open: boolean;
  /** the leader's vid */
  leader: string;
  members: Record<string, Member>;
  requests: Record<string, JoinRequest>;
  invites: Record<string, AllianceInvite>;
  war?: WarRef;
  rating: number;
  record: WinLoss;
  cool: Record<string, number>;
  protectUntil: number;
  done: string[];
  history: HistoryRow[];
  season: SeasonStats;
  hist: Record<string, SeasonStats>;
  gone?: number;
}

export interface WarSide {
  aid: string;
  name: string;
  tag: string;
  color: number;
  rating: number;
  power: number;
  /** vid -> display name, fixed at declaration */
  roster: Record<string, string>;
}

export interface SidePts {
  A: number;
  B: number;
}

export interface SideTop {
  A: TopRow[];
  B: TopRow[];
}

export interface WarResult {
  winner: Side | 'draw';
  pts: SidePts;
  top: SideTop;
  n: number;
  dA: number;
  dB: number;
  season: string;
  at: number;
}

export interface WarDoc {
  v: 1;
  id: string;
  a: WarSide;
  b: WarSide;
  startsAt: number;
  endsAt: number;
  state: 'live' | 'final' | 'void';
  pts: SidePts;
  top: SideTop;
  n: number;
  flushedAt?: number;
  result?: WarResult;
  closed?: number;
}

export interface MemberPtr {
  aid?: string;
  invites: Record<string, { name: string; tag: string; t: number }>;
  own: Record<string, true>;
  claimed: Record<string, true>;
}

export interface SectorCell {
  aid: string;
  tag: string;
  name: string;
  color: number;
  t: number;
  war: string;
}

export interface SectorDoc {
  sectors: Record<string, SectorCell>;
  applied: Record<string, true>;
  order: string[];
}

/** The war a raid counts for (stored on the raid plan at launch). */
export interface RaidWar {
  id: string;
  side: Side;
  starts: number;
  ends: number;
  tag: string;
  etag: string;
}

/** One war raid's points (the outbox entry). `uid` is the raider's vid (the source's field name is kept). */
export interface AwardEntry {
  war: string;
  raid: string;
  side: Side;
  uid: string;
  name: string;
  pts: number;
  t: number;
  starts: number;
  ends: number;
}

/** A raid's item in the war map (written once): side, points, raider vid, name, time. */
export interface AwardItem {
  s: Side;
  p: number;
  u: string;
  n: string;
  t: number;
}

export interface TallyValue {
  p: number;
  n: number;
}

export interface TallySum {
  pts: SidePts;
  n: number;
  top: SideTop;
}

export interface BoardRow extends WinLoss {
  name: string;
  tag: string;
  color: number;
  score: number;
  rating: number;
}

export interface BoardDoc {
  rows: Record<string, BoardRow>;
}

export const RANK: Readonly<Record<string, number>> = { leader: 3, officer: 2, member: 1 };

// ------------------------------------------------------------------------------------------------ small helpers
type Obj = Record<string, unknown>;

export function isObj(v: unknown): v is Obj {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Lua tonumber: a number, or a numeric string; else undefined. */
export function num(v: unknown): number | undefined {
  if (typeof v === 'number') return v;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    return Number.isNaN(n) ? undefined : n;
  }
  return undefined;
}

/** Lua tostring (nil -> "nil"). */
function str(v: unknown): string {
  return v === undefined || v === null ? 'nil' : String(v);
}

/** Lua truthiness: only nil and false are unset (0 and "" are set). */
function set(v: unknown): boolean {
  return v !== undefined && v !== null && v !== false;
}

export function count(t: unknown): number {
  return isObj(t) ? Object.keys(t).length : 0;
}

function hours(s: number): string {
  const h = Math.max(1, Math.ceil(s / 3600));
  return h === 1 ? '1 hour' : `${h} hours`;
}

/** UTF-8 bytes of a string (the source works on bytes). */
function bytes(s: string): number[] {
  const out: number[] = [];
  for (const ch of s) {
    const c = ch.codePointAt(0) ?? 0;
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return out;
}

/** A small stable string hash (sector placement): djb2 over the UTF-8 bytes, mod 2^31 - 1. */
export function hash(s: string): number {
  let h = 5381;
  for (const b of bytes(s)) h = (h * 33 + b) % 2147483647;
  return h;
}

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

// ------------------------------------------------------------------------------------------------ names and tags
/** Lua %s: space, \t, \n, \v, \f, \r */
function squash(s: string): string {
  return s.replace(/[ \t\n\v\f\r]+/g, ' ').replace(/^ /, '').replace(/ $/, '');
}

/** -> [ok, cleaned name | reason] */
export function checkName(name: unknown): [boolean, string] {
  if (typeof name !== 'string') return [false, 'Give your alliance a name'];
  const s = squash(name);
  const n = bytes(s).length;
  if (n < NAME.min || n > NAME.max) return [false, `Names are ${NAME.min} to ${NAME.max} characters`];
  if (/[^A-Za-z0-9 \-'.&]/.test(s)) return [false, "Names use letters, numbers, spaces and - ' . & only"];
  if (!/[A-Za-z]/.test(s)) return [false, 'Names need at least one letter'];
  return [true, s];
}

/** -> [ok, cleaned TAG (upper case) | reason] */
export function checkTag(tag: unknown): [boolean, string] {
  if (typeof tag !== 'string') return [false, 'Give your alliance a tag'];
  const s = squash(tag).replace(/[a-z]/g, (c) => c.toUpperCase());
  const n = bytes(s).length;
  if (n < TAG.min || n > TAG.max) return [false, `Tags are ${TAG.min} or ${TAG.max} letters or numbers`];
  if (/[^A-Z0-9]/.test(s)) return [false, 'Tags use the letters A-Z and numbers only'];
  if (!/[A-Z]/.test(s)) return [false, 'Tags need at least one letter'];
  return [true, s];
}

/** Text filter verdict: the filtered text must come back unchanged (nothing replaced or hashed). */
export function filterOk(original: string, filtered: unknown): boolean {
  return typeof filtered === 'string' && filtered === original && !filtered.includes('#');
}

// ------------------------------------------------------------------------------------------------ alliance docs
function newSeason(id: string): SeasonStats {
  return { id, score: 0, pts: 0, w: 0, l: 0, d: 0 };
}

export function newAlliance(aid: string, name: string, tag: string, color: number, vid: string, vname: string, power: number,
  now: number): AllianceDoc {
  return {
    v: 1, id: aid, name, tag, color, created: now, open: true, leader: vid,
    members: { [vid]: { name: vname, role: 'leader', power: Math.max(0, Math.floor(power)), joined: now } },
    requests: {}, invites: {}, rating: ELO.start, record: { w: 0, l: 0, d: 0 }, cool: {},
    protectUntil: now + PROTECT_HOURS * 3600, done: [], history: [],
    season: newSeason(''), hist: {},
  };
}

/** Fills missing parts of a stored alliance doc (undefined when it isn't one). Edits and returns the same object. */
export function normalize(doc: unknown): AllianceDoc | undefined {
  if (!isObj(doc)) return undefined;
  for (const k of ['members', 'requests', 'invites', 'cool', 'hist']) if (!isObj(doc[k])) doc[k] = {};
  for (const k of ['done', 'history']) if (!Array.isArray(doc[k])) doc[k] = [];
  if (!isObj(doc.record)) doc.record = { w: 0, l: 0, d: 0 };
  if (!isObj(doc.season)) doc.season = newSeason('');
  doc.rating = num(doc.rating) ?? ELO.start;
  return doc as unknown as AllianceDoc;
}

export function alive(doc: AllianceDoc | undefined): doc is AllianceDoc {
  return isObj(doc) && !set(doc.gone) && count(doc.members) > 0;
}

export function isMember(doc: AllianceDoc | undefined, vid: string): boolean {
  return alive(doc) && doc.members[vid] !== undefined;
}

export function role(doc: AllianceDoc | undefined, vid: string): Role | undefined {
  const m = isObj(doc) && isObj(doc.members) ? doc.members[vid] : undefined;
  return isObj(m) ? m.role : undefined;
}

function rank(doc: AllianceDoc | undefined, vid: string): number {
  return RANK[role(doc, vid) ?? ''] ?? 0;
}

export function power(doc: AllianceDoc): number {
  let n = 0;
  for (const m of Object.values(doc.members ?? {})) n += num(m.power) ?? 0;
  return n;
}

export function officers(doc: AllianceDoc): number {
  let n = 0;
  for (const m of Object.values(doc.members ?? {})) if (m.role === 'officer') n++;
  return n;
}

/** Drops expired requests, invites and pair cooldowns. */
export function prune(doc: AllianceDoc, now: number): void {
  const life = REQUEST_DAYS * 86400;
  for (const t of [doc.requests, doc.invites] as Record<string, { t: number }>[]) {
    for (const id of Object.keys(t)) {
      const r = t[id];
      if (!isObj(r) || now - (num(r.t) ?? 0) > life) delete t[id];
    }
  }
  for (const id of Object.keys(doc.cool)) if ((num(doc.cool[id]) ?? 0) <= now) delete doc.cool[id];
}

/** Drops the oldest rows (by `t`; ties: the lowest key) while there are more than `cap`. */
function capOldest(t: Record<string, unknown>, cap: number): void {
  while (count(t) > cap) {
    let oldK: string | undefined;
    let oldT = Infinity;
    for (const k of Object.keys(t).sort(cmp)) {
      const r = t[k];
      const rt = isObj(r) ? num(r.t) ?? 0 : 0;
      if (rt < oldT) {
        oldK = k;
        oldT = rt;
      }
    }
    if (oldK === undefined) break;
    delete t[oldK];
  }
}

/** Joins straight in (an open alliance, or with an invite). Idempotent: an existing member is fine. */
export function join(doc: AllianceDoc | undefined, vid: string, name: string, pw: number, now: number): [boolean, string?] {
  if (!alive(doc)) return [false, 'That alliance has disbanded'];
  prune(doc, now);
  if (doc.members[vid]) return [true];
  if (count(doc.members) >= MAX_MEMBERS) return [false, 'That alliance is full'];
  if (!doc.open && !doc.invites[vid]) return [false, 'That alliance is invite-only: send a request'];
  doc.members[vid] = { name, role: 'member', power: Math.max(0, Math.floor(pw)), joined: now };
  delete doc.requests[vid];
  delete doc.invites[vid];
  return [true];
}

export function request(doc: AllianceDoc | undefined, vid: string, name: string, pw: number, now: number): [boolean, string?] {
  if (!alive(doc)) return [false, 'That alliance has disbanded'];
  prune(doc, now);
  if (doc.members[vid]) return [false, "You're already a member"];
  if (count(doc.members) >= MAX_MEMBERS) return [false, 'That alliance is full'];
  doc.requests[vid] = { name, power: Math.max(0, Math.floor(pw)), t: now };
  capOldest(doc.requests, MAX_REQUESTS);
  return [true];
}

/** An officer lets a requester in. */
export function accept(doc: AllianceDoc | undefined, actor: string, vid: string, now: number): [boolean, string?] {
  if (!alive(doc)) return [false, 'Your alliance has disbanded'];
  if (rank(doc, actor) < RANK.officer!) return [false, 'Only the leader or an officer can do that'];
  prune(doc, now);
  if (doc.members[vid]) return [true];
  const r = doc.requests[vid];
  if (!isObj(r)) return [false, 'That request has expired'];
  if (count(doc.members) >= MAX_MEMBERS) return [false, 'Your alliance is full'];
  doc.members[vid] = { name: str(r.name), role: 'member', power: num(r.power) ?? 0, joined: now };
  delete doc.requests[vid];
  delete doc.invites[vid];
  return [true];
}

export function decline(doc: AllianceDoc, actor: string, vid: string): [boolean, string?] {
  if (rank(doc, actor) < RANK.officer!) return [false, 'Only the leader or an officer can do that'];
  delete doc.requests[vid];
  return [true];
}

export function invite(doc: AllianceDoc | undefined, actor: string, vid: string, name: string, now: number): [boolean, string?] {
  if (!alive(doc)) return [false, 'Your alliance has disbanded'];
  if (rank(doc, actor) < RANK.officer!) return [false, 'Only the leader or an officer can invite'];
  prune(doc, now);
  if (doc.members[vid]) return [false, "They're already in your alliance"];
  if (count(doc.members) >= MAX_MEMBERS) return [false, 'Your alliance is full'];
  doc.invites[vid] = { name, t: now };
  capOldest(doc.invites, MAX_INVITES);
  return [true];
}

/**
 * Removes `vid`; the leader's place goes to the longest-serving officer, else the longest-serving member.
 * -> [ok, reason?, disbanded (the last member left: the doc is marked gone)]
 */
export function leave(doc: AllianceDoc | undefined, vid: string, now: number): [boolean, string | undefined, boolean] {
  if (!isObj(doc)) return [true, undefined, false];
  const m = doc.members[vid];
  if (!m) return [true, undefined, false];
  if (count(doc.members) === 1) {
    if (doc.war) return [false, "Your alliance is at war: it can't disband until the war is scored", false];
    delete doc.members[vid];
    doc.gone = now;
    doc.open = false;
    doc.requests = {};
    doc.invites = {};
    return [true, undefined, true];
  }
  delete doc.members[vid];
  if (m.role === 'leader') {
    let best: Member | undefined;
    let bestKey: string | undefined;
    for (const want of ['officer', 'member']) {
      for (const [mk, mm] of Object.entries(doc.members)) {
        const j = mm.joined ?? 0;
        const bj = best?.joined ?? 0;
        if (mm.role === want && (best === undefined || j < bj || (j === bj && bestKey !== undefined && mk < bestKey))) {
          best = mm;
          bestKey = mk;
        }
      }
      if (best) break;
    }
    if (best && bestKey !== undefined) {
      best.role = 'leader';
      doc.leader = bestKey;
    }
  }
  return [true, undefined, false];
}

export function kick(doc: AllianceDoc, actor: string, vid: string): [boolean, string?] {
  if (actor === vid) return [false, 'Use Leave instead'];
  if (!doc.members[vid]) return [true];
  const ra = rank(doc, actor);
  const rt = rank(doc, vid);
  if (ra < RANK.officer!) return [false, 'Only the leader or an officer can remove members'];
  if (ra <= rt) return [false, 'You can only remove members below your rank'];
  delete doc.members[vid];
  return [true];
}

/** The leader sets vid's role: "officer" | "member" | "leader" (hands leadership over; the old leader becomes an officer). */
export function setRole(doc: AllianceDoc, actor: string, vid: string, r: string): [boolean, string?] {
  if (rank(doc, actor) < RANK.leader!) return [false, 'Only the leader can change roles'];
  const m = doc.members[vid];
  if (!m) return [false, "They're not in your alliance"];
  if (actor === vid) return [false, "That's you"];
  if (r === 'leader') {
    m.role = 'leader';
    doc.members[actor]!.role = 'officer';
    doc.leader = vid;
    return [true];
  }
  if (r !== 'officer' && r !== 'member') return [false, 'Bad role'];
  if (r === 'officer' && m.role !== 'officer' && officers(doc) >= MAX_OFFICERS) return [false, `At most ${MAX_OFFICERS} officers`];
  m.role = r;
  return [true];
}

export function setOpen(doc: AllianceDoc, actor: string, open: boolean): [boolean, string?] {
  if (rank(doc, actor) < RANK.officer!) return [false, 'Only the leader or an officer can do that'];
  doc.open = open === true;
  return [true];
}

/** A member's Versus power (matchmaking); false when nothing changed. */
export function setPower(doc: AllianceDoc, vid: string, pw: number, name?: string): boolean {
  const m = doc.members[vid];
  if (!m) return false;
  const p = Math.max(0, Math.floor(pw));
  if (m.power === p && (name === undefined || m.name === name)) return false;
  m.power = p;
  if (name !== undefined) m.name = name;
  return true;
}

// ------------------------------------------------------------------------------------------------ member pointer
export function ptrNorm(p: unknown): MemberPtr {
  const o: Obj = isObj(p) ? p : {};
  for (const k of ['invites', 'own', 'claimed']) if (!isObj(o[k])) o[k] = {};
  return o as unknown as MemberPtr;
}

export function ptrSet(p: MemberPtr, aid: string): boolean {
  if (p.aid !== undefined && p.aid !== null && p.aid !== aid) return false;
  p.aid = aid;
  delete p.invites[aid];
  return true;
}

export function ptrClear(p: MemberPtr, aid?: string): boolean {
  if (p.aid === undefined || p.aid === null || (aid !== undefined && p.aid !== aid)) return false;
  delete p.aid;
  return true;
}

export function ptrInvite(p: MemberPtr, aid: string, name: string, tag: string, now: number): void {
  p.invites[aid] = { name, tag, t: now };
  for (const id of Object.keys(p.invites)) {
    const r = p.invites[id];
    if (!isObj(r) || now - (num(r.t) ?? 0) > REQUEST_DAYS * 86400) delete p.invites[id];
  }
  capOldest(p.invites, MAX_MY_INVITES);
}

/** Season rewards: once per season id. -> true when new ids were granted */
export function ptrClaim(p: MemberPtr, sid: string, ids: readonly string[]): boolean {
  if (p.claimed[sid]) return false;
  p.claimed[sid] = true;
  for (const id of ids) p.own[id] = true;
  // keep the last 24 claimed seasons
  const keys = Object.keys(p.claimed).sort(cmp);
  while (keys.length > 24) delete p.claimed[keys.shift()!];
  return true;
}

// ------------------------------------------------------------------------------------------------ wars
export function inBand(mine: number, theirs: number): boolean {
  return theirs >= Math.floor(mine * BAND.lo) && theirs <= Math.ceil(mine * BAND.hi + 1);
}

/** Can `actor` (a member of a) declare war on b now? (a and b: normalized alliance docs) */
export function canDeclare(a: AllianceDoc | undefined, b: AllianceDoc | undefined, actor: string, now: number): [boolean, string?] {
  if (!alive(a)) return [false, 'Your alliance no longer exists'];
  if (rank(a, actor) < RANK.officer!) return [false, 'Only the leader or an officer can declare war'];
  if (!alive(b)) return [false, 'That alliance no longer exists'];
  if (a.id === b.id) return [false, "That's your own alliance"];
  if (a.war) {
    return [false, set(a.war.final) || now >= (num(a.war.endsAt) ?? 0) ? 'Your last war is still being scored' : 'Your alliance is already at war'];
  }
  if (b.war) return [false, 'That alliance is already at war'];
  const prot = num(b.protectUntil) ?? 0;
  if (prot > now) return [false, `That alliance is new and protected for another ${hours(prot - now)}`];
  const cool = Math.max(num(a.cool[b.id]) ?? 0, num(b.cool[a.id]) ?? 0);
  if (cool > now) return [false, `You fought them recently: you can declare again in ${hours(cool - now)}`];
  if (count(a.members) < MIN_MEMBERS) return [false, `Your alliance needs at least ${MIN_MEMBERS} members`];
  if (count(b.members) < MIN_MEMBERS) return [false, `That alliance needs at least ${MIN_MEMBERS} members`];
  if (!inBand(power(a), power(b))) return [false, "That alliance is outside your alliance's power band"];
  return [true];
}

function warSide(doc: AllianceDoc): WarSide {
  const roster: Record<string, string> = {};
  for (const [k, m] of Object.entries(doc.members)) roster[k] = str(m.name);
  return { aid: doc.id, name: doc.name, tag: doc.tag, color: doc.color, rating: num(doc.rating) ?? ELO.start, power: power(doc), roster };
}

export function newWar(id: string, a: AllianceDoc, b: AllianceDoc, now: number): WarDoc {
  return { v: 1, id, a: warSide(a), b: warSide(b), startsAt: now, endsAt: now + WAR_HOURS * 3600, state: 'live',
    pts: { A: 0, B: 0 }, top: { A: [], B: [] }, n: 0 };
}

/** The alliance-doc side of a declaration (both docs checked again inside their own transforms). */
export function startWar(doc: AllianceDoc, war: WarDoc, side: Side): void {
  const enemy = side === 'A' ? war.b : war.a;
  doc.war = { id: war.id, side, enemy: enemy.aid, ename: enemy.name, etag: enemy.tag, ecolor: enemy.color,
    startsAt: war.startsAt, endsAt: war.endsAt };
  if (side === 'A') doc.protectUntil = 0; // declaring ends your own new-alliance protection
}

export function sideOf(war: WarDoc, vid: string): Side | undefined {
  if (war.a.roster[vid] !== undefined) return 'A';
  if (war.b.roster[vid] !== undefined) return 'B';
  return undefined;
}

/** The war a raid by atk on def counts for (undefined = none). lib: a liberation raid (a vassal on its lord) never counts. */
export function raidWar(war: unknown, atk: string, def: string, now: number, lib?: boolean): RaidWar | undefined {
  if (lib || !isObj(war) || war.state !== 'live') return undefined;
  const w = war as unknown as WarDoc;
  if (now < (num(w.startsAt) ?? 0) || now >= (num(w.endsAt) ?? 0)) return undefined;
  const sa = sideOf(w, atk);
  const sd = sideOf(w, def);
  if (!sa || !sd || sa === sd) return undefined;
  const mine = sa === 'A' ? w.a : w.b;
  const them = sa === 'A' ? w.b : w.a;
  return { id: w.id, side: sa, starts: w.startsAt, ends: w.endsAt, tag: mine.tag, etag: them.tag };
}

/** War points for one raid, by its result only. */
export function points(result: string, breached: number, total: number, repeated?: boolean): number {
  if (result === 'fail' || (num(total) ?? 0) <= 0 || (num(breached) ?? 0) <= 0) return 0;
  const share = Math.min(Math.max(breached / total, 0), 1);
  let p = POINTS.base * share + (breached >= total ? POINTS.winBonus : 0);
  if (repeated) p *= POINTS.repeatMult;
  return Math.max(1, Math.floor(p + 0.5));
}

/** The outbox entry for one war raid (undefined: no points). */
export function awardEntry(w: RaidWar | undefined, raidId: string, vid: string, name: string, result: string, breached: number,
  total: number, repeated: boolean | undefined, now: number): AwardEntry | undefined {
  if (!isObj(w) || typeof w.id !== 'string') return undefined;
  const pts = points(result, breached, total, repeated);
  if (pts <= 0) return undefined;
  return { war: w.id, raid: raidId, side: w.side, uid: vid, name, pts, t: now, starts: w.starts, ends: w.ends };
}

/** "ok" | "late" (the war is over: drop it) | "bad" */
export function awardCheck(e: unknown, now: number): 'ok' | 'late' | 'bad' {
  if (!isObj(e) || typeof e.war !== 'string' || typeof e.raid !== 'string' || (e.side !== 'A' && e.side !== 'B')
    || typeof e.pts !== 'number' || e.pts <= 0 || typeof e.ends !== 'number' || typeof e.t !== 'number') {
    return 'bad';
  }
  if (e.t < (num(e.starts) ?? 0) || e.t > e.ends + GRACE) return 'bad';
  if (now > e.ends + GRACE) return 'late';
  return 'ok';
}

export function itemKey(warId: string, raidId: string): string {
  return `w${warId}:r${raidId}`;
}

/** [lo, hi] for the war map's range read: every item of the war has lo < key < hi */
export function itemRange(warId: string): [string, string] {
  return [`w${warId}:`, `w${warId};`];
}

export function tallyKey(warId: string, side: Side): string {
  return `w${warId}#${side}`;
}

/** Map transform for one raid's item: written once, never changed (the raid id is the idempotency key). */
export function awardItem(old: unknown, e: AwardEntry): AwardItem | undefined {
  if (old !== undefined && old !== null) return undefined;
  return { s: e.side, p: e.pts, u: e.uid, n: e.name, t: e.t };
}

export function tallyAdd(old: unknown, pts: number): TallyValue {
  const o: Obj = isObj(old) ? old : { p: 0, n: 0 };
  return { p: (num(o.p) ?? 0) + pts, n: (num(o.n) ?? 0) + 1 };
}

/** Sum of every raid item. -> { pts: { A, B }, n, top: { A: [{ name, pts, raids }], B } } */
export function tally(values: readonly unknown[]): TallySum {
  const pts: SidePts = { A: 0, B: 0 };
  let n = 0;
  const by = new Map<string, { name: string; side: Side; pts: number; raids: number }>();
  for (const v of values) {
    if (isObj(v) && (v.s === 'A' || v.s === 'B') && typeof v.p === 'number' && v.p > 0) {
      const s: Side = v.s;
      pts[s] += v.p;
      n++;
      const k = `${s}:${str(v.u)}`;
      let r = by.get(k);
      if (!r) {
        r = { name: set(v.n) ? str(v.n) : 'A rival', side: s, pts: 0, raids: 0 };
        by.set(k, r);
      }
      r.pts += v.p;
      r.raids++;
    }
  }
  const top: SideTop = { A: [], B: [] };
  for (const r of by.values()) top[r.side].push({ name: r.name, pts: r.pts, raids: r.raids });
  for (const s of ['A', 'B'] as const) {
    top[s].sort((x, y) => (x.pts !== y.pts ? y.pts - x.pts : cmp(x.name, y.name)));
    top[s].length = Math.min(top[s].length, TOP);
  }
  return { pts, n, top };
}

export function outcome(ptsA: number, ptsB: number): Side | 'draw' {
  if (ptsA > ptsB) return 'A';
  if (ptsB > ptsA) return 'B';
  return 'draw';
}

/** Elo change for side A (sa = 1 win, 0.5 draw, 0 loss); side B gets the opposite. */
export function elo(ra: number, rb: number, sa: number): [number, number] {
  const ea = 1 / (1 + 10 ** ((rb - ra) / 400));
  const da = Math.floor(ELO.k * (sa - ea) + 0.5);
  return [da, 0 - da];
}

/** The war's result from its tally (pre-war ratings from the war doc). */
export function result(war: WarDoc, t: TallySum, season: string, now: number): WarResult {
  const winner = outcome(t.pts.A, t.pts.B);
  const sa = winner === 'A' ? 1 : winner === 'draw' ? 0.5 : 0;
  const [dA, dB] = elo(num(war.a.rating) ?? ELO.start, num(war.b.rating) ?? ELO.start, sa);
  return { winner, pts: { A: t.pts.A, B: t.pts.B }, top: copy(t.top), n: t.n, dA, dB, season, at: now };
}

// ------------------------------------------------------------------------------------------------ seasons
/** Moves the alliance into season sid (archiving the one it was in; the last 3 are kept). */
export function seasonRoll(doc: AllianceDoc, sid: string): void {
  const cur = doc.season;
  if (cur.id === sid) return;
  if (cur.id === '') {
    cur.id = sid;
    return;
  }
  if (cur.id > sid) return; // an older season: seasonAdd writes it into hist
  doc.hist[cur.id] = cur;
  doc.season = newSeason(sid);
  const keys = Object.keys(doc.hist).sort(cmp);
  while (keys.length > 3) delete doc.hist[keys.shift()!];
}

export function seasonOf(doc: AllianceDoc, sid: string): SeasonStats | undefined {
  if (doc.season.id === sid) return doc.season;
  return doc.hist[sid];
}

export function seasonAdd(doc: AllianceDoc, sid: string, pts: number, out: Outcome): number {
  seasonRoll(doc, sid);
  let s = seasonOf(doc, sid);
  if (!s) {
    s = newSeason(sid);
    doc.hist[sid] = s;
  }
  s.pts += pts;
  if (out === 'win') s.w++;
  else if (out === 'draw') s.d++;
  else s.l++;
  s.score += pts + (SEASON[out] ?? 0);
  return s.score;
}

export function seasonScore(doc: AllianceDoc, sid: string): number {
  const s = seasonOf(doc, sid);
  return s ? s.score : 0;
}

/** The war result lands on one alliance (idempotent by war id). -> changed */
export function applyResult(doc: AllianceDoc, war: WarDoc, res: WarResult, side: Side, now: number): boolean {
  if (doc.done.includes(war.id)) return false;
  doc.done.push(war.id);
  while (doc.done.length > 30) doc.done.shift();
  const other: Side = side === 'A' ? 'B' : 'A';
  const them = side === 'A' ? war.b : war.a;
  const out: Outcome = res.winner === side ? 'win' : res.winner === 'draw' ? 'draw' : 'loss';
  const d = side === 'A' ? res.dA : res.dB;
  doc.rating = Math.max(ELO.floor, (num(doc.rating) ?? ELO.start) + d);
  const rec = doc.record;
  if (out === 'win') rec.w = (rec.w ?? 0) + 1;
  else if (out === 'draw') rec.d = (rec.d ?? 0) + 1;
  else rec.l = (rec.l ?? 0) + 1;
  doc.history.unshift({ war: war.id, enemy: them.name, etag: them.tag, ecolor: them.color, result: out,
    us: res.pts[side], them: res.pts[other], d, t: war.endsAt, top: copy(res.top[side] ?? []), etop: copy(res.top[other] ?? []) });
  while (doc.history.length > HISTORY) doc.history.pop();
  doc.cool[them.aid] = now + PAIR_COOLDOWN_HOURS * 3600;
  seasonAdd(doc, res.season, res.pts[side] ?? 0, out);
  if (isObj(doc.war) && doc.war.id === war.id) doc.war.final = { result: out, us: res.pts[side], them: res.pts[other] };
  return true;
}

export function clearWar(doc: AllianceDoc, warId: string): boolean {
  if (isObj(doc.war) && doc.war.id === warId) {
    delete doc.war;
    return true;
  }
  return false;
}

// ------------------------------------------------------------------------------------------------ sectors
export function sectorsNorm(s: unknown): SectorDoc {
  const o: Obj = isObj(s) ? s : {};
  for (const k of ['sectors', 'applied']) if (!isObj(o[k])) o[k] = {};
  if (!Array.isArray(o.order)) o.order = [];
  return o as unknown as SectorDoc;
}

/**
 * A won war claims a sector: the loser's most recently taken one, else a free one (placed by the war id); a full
 * galaxy means the winner just holds what it has. A draw claims nothing. -> [changed, 1-based index?]
 */
export function claimSector(s: SectorDoc, warId: string, win: { aid: string; tag: string; name: string; color: number },
  loseAid: string, n: number, now: number): [boolean, number | undefined] {
  if (s.applied[warId]) return [false, undefined];
  s.applied[warId] = true;
  s.order.push(warId);
  while (s.order.length > 400) {
    const old = s.order.shift();
    if (old !== undefined) delete s.applied[old];
  }
  let best: number | undefined;
  let bestT = -1;
  for (let i = 1; i <= n; i++) {
    const c = s.sectors[String(i)];
    if (isObj(c) && c.aid === loseAid && (num(c.t) ?? 0) > bestT) {
      best = i;
      bestT = num(c.t) ?? 0;
    }
  }
  if (best === undefined) {
    const start = hash(warId) % n;
    for (let j = 0; j < n; j++) {
      const i = ((start + j) % n) + 1;
      if (s.sectors[String(i)] === undefined) {
        best = i;
        break;
      }
    }
  }
  if (best === undefined) return [true, undefined];
  s.sectors[String(best)] = { aid: win.aid, tag: win.tag, name: win.name, color: win.color, t: now, war: warId };
  return [true, best];
}

export function sectorsHeld(s: unknown, aid: string): number {
  let n = 0;
  const cells = isObj(s) && isObj(s.sectors) ? s.sectors : {};
  for (const c of Object.values(cells)) if (isObj(c) && c.aid === aid) n++;
  return n;
}

// ------------------------------------------------------------------------------------------------ board + rewards
/** The season board's display rows (names for the ranking keys), kept to the top 300 by score. */
export function boardNote(b: unknown, side: WarSide, score: number, rating: number, rec?: Partial<WinLoss>): BoardDoc {
  const o: Obj = isObj(b) ? b : {};
  if (!isObj(o.rows)) o.rows = {};
  const doc = o as unknown as BoardDoc;
  doc.rows[side.aid] = { name: side.name, tag: side.tag, color: side.color, score, rating,
    w: rec?.w ?? 0, l: rec?.l ?? 0, d: rec?.d ?? 0 };
  while (count(doc.rows) > 300) {
    let lowK: string | undefined;
    let lowS = Infinity;
    for (const k of Object.keys(doc.rows).sort(cmp)) {
      const sc = num(doc.rows[k]!.score) ?? 0;
      if (sc < lowS) {
        lowK = k;
        lowS = sc;
      }
    }
    if (lowK === undefined) break;
    delete doc.rows[lowK];
  }
  return doc;
}

/** Cosmetic ids for a member of an alliance with these season stats / final rank / sectors held. */
export function seasonRewards(stats: SeasonStats | undefined, rankN: number | undefined, held: number): string[] {
  const out: string[] = [];
  if (isObj(stats) && (num(stats.w) ?? 0) >= 1) out.push(REWARDS.win);
  if (rankN !== undefined && rankN <= REWARDS.topRank && isObj(stats) && (num(stats.score) ?? 0) > 0) out.push(REWARDS.top);
  if (held >= 1) out.push(REWARDS.sector);
  return out;
}
