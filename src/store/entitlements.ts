// Entitlements: what one account owns, and the pure rules that change it (the Roblox edition's Services/Store record
// ent_<userId> and applyGrant). The store service (server/store/service.ts) runs every transform inside one storage
// update per account, so a transform must only edit the doc it is given (it may run twice). The game only ever reads
// an EntView it got from the service; it never grants anything itself.
//
//   own    cosmetic id -> the receipt that gave it (looks are permanent; a refund takes back what its receipt gave)
//   pass   pass key -> receipt (Founder's Pack, Blueprint Logbook+, Explorer's Haversack)
//   bank   Workshop Boost seconds bought (net of refunds); the game counts the seconds used
//   sub    subscriptions by key ('guild'): the provider's id, status and paid-up-to time, newest event wins
//   guild  'YYYY-MM' -> the invoice that paid that month (its Guild paint is kept after cancelling)
//   rx     receipt id -> what it granted (idempotency: a receipt is applied once; a refund revokes exactly that)
import {
  cosmeticById, GUILD, guildPaint, HAVERSACK_SLOTS, LOGBOOK, looksOf, monthOf, productByKey, WORKSHOP, type Product,
} from './catalogue';

export type RxState = 'granted' | 'revoked' | 'duplicate';

/** What one receipt gave (so a refund takes back exactly that). */
export interface GrantApplied {
  own?: string[];
  pass?: string;
  workshop?: number;
  /** a Starward Guild month paid by this invoice */
  month?: string;
}

export interface RxRow {
  key: string;
  /** unix seconds */
  t: number;
  s: RxState;
  g: GrantApplied;
  /** a provider test-mode purchase (staging only) */
  test?: boolean;
  /** unix seconds of the refund */
  rt?: number;
}

export type SubStatus = 'active' | 'on_trial' | 'past_due' | 'cancelled' | 'paused' | 'unpaid' | 'expired';

export interface SubState {
  /** the provider's subscription id */
  id: string;
  status: SubStatus;
  /** paid up to (unix seconds): renews_at while it renews, ends_at once cancelled */
  until: number;
  renews: boolean;
  /** the provider's updated_at (unix seconds): older events are ignored */
  t: number;
  test?: boolean;
}

export interface EntDoc {
  v: 1;
  own: Record<string, string>;
  pass: Record<string, string>;
  bank: { workshop: number };
  sub: Record<string, SubState>;
  guild: Record<string, string>;
  rx: Record<string, RxRow>;
}

/** Receipts kept per account (the global ledger rx_<receipt> keeps them all). */
export const RX_KEEP = 500;
/** A renewal webhook may land a little after renews_at: benefits hold this long past it. */
export const SUB_GRACE = 2 * 86400;

const obj = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

export function normEnt(raw: unknown): EntDoc {
  const e = obj(raw);
  const str = (m: unknown): Record<string, string> => {
    const o: Record<string, string> = {};
    for (const [k, v] of Object.entries(obj(m))) if (typeof v === 'string') o[k] = v;
    return o;
  };
  const bank = obj(e.bank);
  const sub: Record<string, SubState> = {};
  for (const [k, v] of Object.entries(obj(e.sub))) {
    const s = obj(v);
    if (typeof s.id === 'string' && typeof s.status === 'string') {
      sub[k] = { id: s.id, status: s.status as SubStatus, until: Number(s.until) || 0, renews: s.renews === true, t: Number(s.t) || 0,
        ...(s.test === true ? { test: true } : {}) };
    }
  }
  const rx: Record<string, RxRow> = {};
  for (const [k, v] of Object.entries(obj(e.rx))) {
    const r = obj(v);
    if (typeof r.key === 'string' && (r.s === 'granted' || r.s === 'revoked' || r.s === 'duplicate')) {
      rx[k] = { key: r.key, t: Number(r.t) || 0, s: r.s, g: obj(r.g) as GrantApplied, ...(r.test === true ? { test: true } : {}),
        ...(typeof r.rt === 'number' ? { rt: r.rt } : {}) };
    }
  }
  return { v: 1, own: str(e.own), pass: str(e.pass), bank: { workshop: Math.max(0, Number(bank.workshop) || 0) }, sub, guild: str(e.guild), rx };
}

function trimRx(e: EntDoc): void {
  const ids = Object.keys(e.rx);
  if (ids.length <= RX_KEEP) return;
  ids.sort((a, b) => e.rx[a]!.t - e.rx[b]!.t || (a < b ? -1 : 1));
  for (const id of ids.slice(0, ids.length - RX_KEEP)) delete e.rx[id];
}

/** Is a subscription paying for its benefits at `now`? */
export function subActive(e: EntDoc, key: string, now: number): boolean {
  const s = e.sub[key];
  if (!s) return false;
  if (s.status === 'cancelled') return now < s.until;
  if (s.status === 'active' || s.status === 'on_trial' || s.status === 'past_due') return now < s.until + SUB_GRACE;
  return false;
}

/** Every look the account has now, with where it came from (Store.owned). */
export function owned(e: EntDoc, now: number): Record<string, string> {
  const o: Record<string, string> = {};
  for (const id of Object.keys(e.own)) {
    const d = cosmeticById.get(id);
    if (d) o[id] = d.source;
  }
  if (subActive(e, 'guild', now)) o['title_guild'] = 'guild';
  return o;
}

/** Why `p` can't be bought now (undefined = it can). The game adds the Versus check for campaign-only perks. */
export function canBuy(e: EntDoc, p: Product, now: number): string | undefined {
  if (!p.sale) return p.grant.season ? 'Nothing in Versus is sold' : 'Not on sale';
  if (p.kind === 'subscription') return subActive(e, p.key, now) ? "You're already in the Starward Guild" : undefined;
  if (p.kind === 'pass') return e.pass[p.key] ? 'You own this already' : undefined;
  const looks = looksOf(p);
  if (looks.length > 0 && looks.every((id) => e.own[id])) return 'You own this already';
  return undefined;
}

export type PaidResult = 'granted' | 'already' | 'duplicate';

/**
 * A paid one-time purchase (pass or product) with receipt id `rx`: applies the product's grant once. A receipt seen
 * before changes nothing ('already'); a purchase of something already owned is kept as 'duplicate' with no grant
 * (support refunds it: docs/STORE.md "Support").
 */
export function applyPaid(e: EntDoc, p: Product, rx: string, now: number, test = false): PaidResult {
  if (e.rx[rx]) return 'already';
  const g: GrantApplied = {};
  let dup = false;
  if (p.kind === 'pass') {
    if (e.pass[p.key]) dup = true;
    else {
      e.pass[p.key] = rx;
      g.pass = p.key;
    }
  }
  const looks = looksOf(p).filter((id) => cosmeticById.has(id));
  const fresh = looks.filter((id) => !e.own[id]);
  if (p.kind === 'product' && looks.length > 0 && fresh.length === 0) dup = true;
  if (!dup) {
    for (const id of fresh) e.own[id] = rx;
    if (fresh.length > 0) g.own = fresh;
  }
  if (p.grant.workshop && (p.consumable || !dup)) {
    // a consumable adds its time on every purchase; a pack that bundles boost time gives it once, with the pack
    e.bank.workshop += p.grant.workshop;
    g.workshop = p.grant.workshop;
    if (p.consumable) dup = false;
  }
  const s: RxState = dup ? 'duplicate' : 'granted';
  e.rx[rx] = { key: p.key, t: now, s, g, ...(test ? { test: true } : {}) };
  trimRx(e);
  return s;
}

/** Another granted receipt that also gives look `id` (a refund then leaves the look with it). */
function otherGiver(e: EntDoc, rx: string, id: string): string | undefined {
  for (const [k, r] of Object.entries(e.rx)) if (k !== rx && r.s === 'granted' && r.g.own?.includes(id)) return k;
  return undefined;
}

export type RevokeResult = 'revoked' | 'already' | 'unknown';

/** A refund (or chargeback) of receipt `rx`: takes back exactly what that receipt gave. */
export function revoke(e: EntDoc, rx: string, now: number): RevokeResult {
  const r = e.rx[rx];
  if (!r) return 'unknown';
  if (r.s === 'revoked') return 'already';
  const was = r.s;
  r.s = 'revoked';
  r.rt = now;
  if (was !== 'granted') return 'revoked';
  for (const id of r.g.own ?? []) {
    if (e.own[id] !== rx) continue;
    const other = otherGiver(e, rx, id);
    if (other) e.own[id] = other;
    else delete e.own[id];
  }
  if (r.g.pass && e.pass[r.g.pass] === rx) {
    const other = Object.entries(e.rx).find(([k, x]) => k !== rx && x.s === 'granted' && x.g.pass === r.g.pass)?.[0];
    if (other) e.pass[r.g.pass] = other;
    else delete e.pass[r.g.pass];
  }
  if (r.g.workshop) e.bank.workshop = Math.max(0, e.bank.workshop - r.g.workshop);
  if (r.g.month && e.guild[r.g.month] === rx) delete e.guild[r.g.month];
  return 'revoked';
}

/** A subscription event (created / updated / cancelled / expired ...): the newest state wins. True when it changed. */
export function applySub(e: EntDoc, key: string, s: SubState): boolean {
  const cur = e.sub[key];
  if (cur && cur.id === s.id && s.t < cur.t) return false; // an older event arriving late
  // a different subscription id replaces an inactive one only (one Guild membership per account)
  if (cur && cur.id !== s.id && (cur.status === 'active' || cur.status === 'on_trial' || cur.status === 'past_due') && cur.until > s.until) return false;
  if (cur && cur.id === s.id && cur.status === s.status && cur.until === s.until && cur.renews === s.renews) {
    cur.t = Math.max(cur.t, s.t);
    return false;
  }
  e.sub[key] = { ...s };
  return true;
}

/**
 * A paid subscription invoice `rx` (Guild): the month it pays gets its Guild paint, kept for good (Store.guildMonthly).
 * Once per month: a second invoice in the same month (a plan change) grants nothing new.
 */
export function applySubPaid(e: EntDoc, rx: string, at: number, test = false): PaidResult {
  if (e.rx[rx]) return 'already';
  const month = monthOf(at);
  const g: GrantApplied = {};
  if (!e.guild[month]) {
    e.guild[month] = rx;
    g.month = month;
    const paint = guildPaint(month);
    if (!e.own[paint]) {
      e.own[paint] = rx;
      g.own = [paint];
    }
  }
  e.rx[rx] = { key: GUILD.key, t: at, s: 'granted', g, ...(test ? { test: true } : {}) };
  trimRx(e);
  return 'granted';
}

/** The sim-facing perks one account's purchases give (the game turns these into state.perks; src/sim/perks.ts). */
export interface PerkGrant {
  /** extra backpack slots (Explorer's Haversack) */
  bag: number;
  /** personal logbook pages (60 base, 250 with Blueprint Logbook+, +100 while in the Starward Guild) */
  pages: number;
  /** research speed bonus (Starward Guild) */
  research: number;
  /** hand-crafting speed while the Workshop Boost runs */
  craft: number;
  /** Workshop Boost seconds bought in total (the game subtracts the seconds used) */
  workshop: number;
}

export function perksOf(e: EntDoc, now: number): PerkGrant {
  const guild = subActive(e, 'guild', now);
  return {
    bag: e.pass['haversack'] ? HAVERSACK_SLOTS : 0,
    pages: (e.pass['logbook_plus'] ? LOGBOOK.plus : LOGBOOK.base) + (guild ? LOGBOOK.guild : 0),
    research: guild ? GUILD.research : 0,
    craft: WORKSHOP.craftMult,
    workshop: e.bank.workshop,
  };
}

/** What the service sends the game (entitlements route). */
export interface EntView {
  /** cosmetic id -> source */
  own: Record<string, string>;
  passes: string[];
  guild: { active: boolean; status?: SubStatus; until?: number; renews?: boolean; month: string; paint: string; kept: string[] };
  perks: PerkGrant;
  /** newest first, at most 20 */
  receipts: { id: string; key: string; t: number; s: RxState }[];
  /** open checkouts (session id, product key, unix seconds) */
  pending: { session: string; key: string; t: number }[];
  /** the service's clock (unix seconds) */
  now: number;
}

export function entView(e: EntDoc, now: number, pending: EntView['pending'] = []): EntView {
  const s = e.sub['guild'];
  const month = monthOf(now);
  const receipts = Object.entries(e.rx).sort((a, b) => b[1].t - a[1].t).slice(0, 20).map(([id, r]) => ({ id, key: r.key, t: r.t, s: r.s }));
  return {
    own: owned(e, now),
    passes: Object.keys(e.pass).filter((k) => productByKey.has(k)).sort(),
    guild: { active: subActive(e, 'guild', now), ...(s ? { status: s.status, until: s.until, renews: s.renews } : {}), month, paint: guildPaint(month),
      kept: Object.keys(e.guild).sort() },
    perks: perksOf(e, now),
    receipts,
    pending,
    now,
  };
}
