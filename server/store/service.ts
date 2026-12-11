// The store service (draft for Zenith.net; also run in the page by the loopback-only ?store=mock dev flag). It is the
// ONLY place entitlements change: a purchase is granted after the provider's webhook is verified (signature over the
// raw body), applied once per receipt id, and a refund takes back exactly what that receipt gave
// (src/store/entitlements.ts). The game asks for checkouts and reads entitlements; it never grants anything.
//
// Identity: the caller resolves the bearer token to an account (Zenith.net, as Versus: docs/ZENITH_VERSUS.md "Auth");
// the store keys everything by aid = HMAC(STORE_SECRET, uid). The provider never sees an account id or a name: a
// checkout carries only a random session id, and the session doc (c_<session>) maps it back to the aid.
//
// Nothing here touches Versus: the store has its own docs (io.ts STORE_KEYS) and never imports the Versus service.
// Routes and bodies: docs/STORE.md "API".
import { fmtPrice, PRODUCTS, productByKey, SLOT_NAMES, type Product } from '../../src/store/catalogue';
import { hmacHex, randomHex } from '../../src/store/crypto';
import {
  applyPaid, applySub, applySubPaid, canBuy, entView, normEnt, revoke, type EntDoc, type EntView, type SubStatus,
} from '../../src/store/entitlements';
import type { PaymentProvider, ProviderEvent } from '../../src/store/provider';
import type { Json, StoreIo } from './io';

export interface StoreAccount {
  /** the Zenith.net user id (never leaves the service) */
  uid: string;
}

export type StoreReply<T> = { ok: true; value: T } | { ok: false; error: string; status: number };
const ok = <T>(value: T): StoreReply<T> => ({ ok: true, value });
const fail = <T>(error: string, status = 400): StoreReply<T> => ({ ok: false, error, status });

export const NOT_AVAILABLE = 'Purchases are not available yet';
const DOWN = "The store isn't reachable right now; try again";

export interface StoreServiceOpts {
  io: StoreIo;
  /** STORE_SECRET: account ids are HMAC(secret, uid) */
  secret: string;
  /** undefined = no provider configured: the catalogue shows, nothing can be bought */
  provider?: PaymentProvider;
  /** accept provider test-mode events (staging and the mock only; production: false) */
  allowTest?: boolean;
  /** seconds a checkout link works (default 1 hour) */
  checkoutTtl?: number;
  /** open checkouts per account within PENDING_WINDOW (default 5) */
  maxPending?: number;
}

/** A product as the catalogue route shows it. */
export interface CatalogueItem {
  key: string;
  kind: Product['kind'];
  name: string;
  desc: string;
  contents: string[];
  tab: Product['tab'];
  order: number;
  price: Product['price'];
  priceText: string;
  campaignOnly: boolean;
  looks: string[];
  icon: string;
  /** can be bought right now (a provider is configured and the product is mapped to one of its products) */
  sellable: boolean;
}

export interface CatalogueView {
  /** a payment provider is configured */
  available: boolean;
  provider?: string;
  products: CatalogueItem[];
  slots: Record<string, string>;
}

export interface CheckoutView {
  session: string;
  url: string;
  expires: number;
  /** the provider ('mock' checkouts are completed in the game's mock panel, never a browser) */
  provider: string;
}

/** What a webhook did (the HTTP layer answers `status`). */
export interface WebhookResult {
  /** 200 handled (also ignored events), 401 bad signature, 404 wrong provider, 500 retry later (storage) */
  status: number;
  applied: number;
  notes: string[];
}

interface SessionDoc {
  aid: string;
  key: string;
  t: number;
  exp: number;
  done?: string;
}

interface LedgerDoc {
  aid: string;
  key: string;
  t: number;
  s: string;
  partial?: boolean;
  test?: boolean;
}

interface PendingDoc {
  list: { session: string; key: string; t: number; exp: number }[];
}

/** Pending checkouts older than this are dropped from the list (the link has expired). */
export const PENDING_WINDOW = 3600;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, max = 200): string | undefined => (typeof v === 'string' && v.length > 0 && v.length <= max ? v : undefined);
const SUB_STATUS: SubStatus[] = ['active', 'on_trial', 'past_due', 'cancelled', 'paused', 'unpaid', 'expired'];

/** Validates an event from any provider (a provider maps its payload; this checks the shape again before use). */
export function cleanEvent(v: unknown): ProviderEvent | undefined {
  if (!isObj(v)) return undefined;
  const at = typeof v.at === 'number' && Number.isFinite(v.at) ? Math.floor(v.at) : 0;
  const test = v.test === true;
  const session = str(v.session, 64);
  const key = str(v.key, 64);
  switch (v.kind) {
    case 'paid': {
      const receipt = str(v.receipt);
      return receipt ? { kind: 'paid', receipt, ...(key ? { key } : {}), ...(session ? { session } : {}), at, test } : undefined;
    }
    case 'refunded': {
      const receipt = str(v.receipt);
      return receipt ? { kind: 'refunded', receipt, partial: v.partial === true, at, test } : undefined;
    }
    case 'sub': {
      const sub = str(v.sub);
      const status = SUB_STATUS.includes(v.status as SubStatus) ? (v.status as SubStatus) : undefined;
      if (!sub || !status) return undefined;
      const until = typeof v.until === 'number' && Number.isFinite(v.until) ? Math.floor(v.until) : 0;
      return { kind: 'sub', sub, ...(key ? { key } : {}), ...(session ? { session } : {}), status, until, renews: v.renews === true, at, test };
    }
    case 'sub_paid': {
      const receipt = str(v.receipt);
      const sub = str(v.sub);
      return receipt && sub ? { kind: 'sub_paid', receipt, sub, ...(session ? { session } : {}), at, test } : undefined;
    }
    case 'ignored':
      return { kind: 'ignored', name: String(v.name ?? '').slice(0, 60) };
    default:
      return undefined;
  }
}

type Applied = 'ok' | 'skip' | 'retry';

export class StoreService {
  readonly io: StoreIo;
  readonly provider: PaymentProvider | undefined;
  private readonly secret: string;
  private readonly allowTest: boolean;
  private readonly ttl: number;
  private readonly maxPending: number;

  constructor(o: StoreServiceOpts) {
    if (!o.secret || o.secret.length < 16) throw new Error('store: STORE_SECRET must be set (16+ characters)');
    this.io = o.io;
    this.secret = o.secret;
    this.provider = o.provider;
    this.allowTest = o.allowTest === true;
    this.ttl = o.checkoutTtl ?? 3600;
    this.maxPending = o.maxPending ?? 5;
  }

  /** The account's store id (opaque; the provider never sees it). */
  async aidOf(uid: string): Promise<string> {
    return `a${(await hmacHex(this.secret, `store-aid:${uid}`)).slice(0, 40)}`;
  }

  private now(): number {
    return Math.floor(this.io.now());
  }

  private audit(kind: string, row: Record<string, unknown>): void {
    this.io.audit?.(`store_${kind}`.slice(0, 20), { ...row, t: this.now() });
  }

  // ------------------------------------------------------------------------------------------------ routes
  catalogue(): CatalogueView {
    const p = this.provider;
    const products = PRODUCTS.filter((x) => x.sale).map((x): CatalogueItem => ({
      key: x.key, kind: x.kind, name: x.name, desc: x.desc, contents: [...x.contents], tab: x.tab, order: x.order, price: { ...x.price },
      priceText: fmtPrice(x.price), campaignOnly: x.campaignOnly, looks: [...(x.grant.own ?? [])], icon: x.icon,
      sellable: !!p && p.sellable(x.key),
    }));
    return { available: !!p, ...(p ? { provider: p.name } : {}), products, slots: { ...SLOT_NAMES } };
  }

  async checkout(acct: StoreAccount, key: unknown): Promise<StoreReply<CheckoutView>> {
    const prov = this.provider;
    if (!prov) return fail(NOT_AVAILABLE, 503);
    const p = typeof key === 'string' ? productByKey.get(key) : undefined;
    if (!p) return fail('No such product', 404);
    if (!p.sale || !prov.sellable(p.key)) return fail('This is not on sale yet', 409);
    const now = this.now();
    const aid = await this.aidOf(acct.uid);
    const [okE, raw] = await this.io.get(`e_${aid}`);
    if (!okE) return fail(DOWN, 503);
    const why = canBuy(normEnt(raw), p, now);
    if (why) return fail(why, 409);
    const [okP, pend] = await this.io.get(`p_${aid}`);
    if (!okP) return fail(DOWN, 503);
    const open = this.pendingOf(pend, now);
    if (open.length >= this.maxPending) return fail('Too many checkouts are open: finish one or wait a little', 429);
    const session = randomHex(16);
    const exp = now + this.ttl;
    const doc: SessionDoc = { aid, key: p.key, t: now, exp };
    if (!(await this.io.update(`c_${session}`, (old) => (old === undefined ? (doc as unknown as Json) : undefined)))) return fail(DOWN, 503);
    let url: string;
    try {
      const r = await prov.createCheckout({ session, product: p, expires: exp });
      url = r.url;
    } catch (e) {
      this.audit('checkout_err', { aid, key: p.key, err: String((e as Error)?.message ?? e).slice(0, 200) });
      return fail("The checkout couldn't start; try again", 502);
    }
    await this.io.update(`p_${aid}`, (old) => {
      const list = this.pendingOf(old, now).filter((x) => x.session !== session);
      list.push({ session, key: p.key, t: now, exp });
      return { list } satisfies PendingDoc as unknown as Json;
    });
    this.audit('checkout', { aid, key: p.key, session });
    return ok({ session, url, expires: exp, provider: prov.name });
  }

  async entitlements(acct: StoreAccount): Promise<StoreReply<EntView>> {
    const aid = await this.aidOf(acct.uid);
    const [okE, raw] = await this.io.get(`e_${aid}`);
    const [okP, pend] = await this.io.get(`p_${aid}`);
    if (!okE || !okP) return fail(DOWN, 503);
    const now = this.now();
    return ok(entView(normEnt(raw), now, this.pendingOf(pend, now).map(({ session, key, t }) => ({ session, key, t }))));
  }

  /**
   * Restore purchases: re-reads the account's entitlements from the store (the game replaces its local copy: a new
   * device, a reinstall, a cleared cache) and, when the provider can, re-checks known receipts and subscriptions with
   * it first (a refund or a renewal whose webhook was missed).
   */
  async restore(acct: StoreAccount): Promise<StoreReply<EntView>> {
    const aid = await this.aidOf(acct.uid);
    const prov = this.provider;
    if (prov?.reconcile) {
      const [okE, raw] = await this.io.get(`e_${aid}`);
      if (!okE) return fail(DOWN, 503);
      const e = normEnt(raw);
      const mine = (id: string) => id.startsWith(`${prov.prefix}:`);
      const receipts = Object.keys(e.rx).filter(mine);
      const subs = Object.values(e.sub).map((s) => s.id).filter(mine);
      if (receipts.length > 0 || subs.length > 0) {
        try {
          const events = await prov.reconcile({ receipts, subs });
          for (const ev of events) {
            const c = cleanEvent(ev);
            if (c) await this.apply(c, aid);
          }
        } catch (err) {
          this.audit('restore_err', { aid, err: String((err as Error)?.message ?? err).slice(0, 200) });
        }
      }
    }
    this.audit('restore', { aid });
    return this.entitlements(acct);
  }

  /** A webhook from `providerName` with its raw body and headers. */
  async webhook(providerName: string, raw: string, headers: Record<string, string | undefined>): Promise<WebhookResult> {
    const prov = this.provider;
    if (!prov || prov.name !== providerName) return { status: 404, applied: 0, notes: ['no such provider'] };
    const events = await prov.verifyWebhook(raw, headers);
    if (!events) {
      this.audit('bad_sig', { provider: providerName, bytes: raw.length });
      return { status: 401, applied: 0, notes: ['bad signature'] };
    }
    let applied = 0;
    const notes: string[] = [];
    for (const ev of events) {
      const c = cleanEvent(ev);
      if (!c) {
        notes.push('malformed event');
        continue;
      }
      const r = await this.apply(c);
      if (r === 'retry') return { status: 500, applied, notes: [...notes, 'storage: retry'] };
      if (r === 'ok') applied++;
      else notes.push(`skipped ${c.kind}`);
    }
    return { status: 200, applied, notes };
  }

  // ------------------------------------------------------------------------------------------------ applying events
  private pendingOf(raw: unknown, now: number): PendingDoc['list'] {
    const list = isObj(raw) && Array.isArray(raw.list) ? (raw.list as PendingDoc['list']) : [];
    return list.filter((x) => isObj(x) && typeof x.session === 'string' && typeof x.exp === 'number' && x.exp > now && now - x.t < PENDING_WINDOW);
  }

  private async session(id: string | undefined): Promise<[boolean, SessionDoc | undefined]> {
    if (!id || !/^[0-9a-f]{8,64}$/.test(id)) return [true, undefined];
    const [okS, s] = await this.io.get(`c_${id}`);
    if (!okS) return [false, undefined];
    return [true, isObj(s) && typeof s.aid === 'string' && typeof s.key === 'string' ? (s as unknown as SessionDoc) : undefined];
  }

  private async ledger(receipt: string, fn: (old: LedgerDoc | undefined) => LedgerDoc | undefined): Promise<boolean> {
    return this.io.update(`x_${receipt}`, (old) => {
      const v = fn(isObj(old) ? (old as unknown as LedgerDoc) : undefined);
      return v === undefined ? undefined : (v as unknown as Json);
    });
  }

  private async ent(aid: string, fn: (e: EntDoc) => boolean): Promise<boolean> {
    return this.io.update(`e_${aid}`, (old) => {
      const e = normEnt(old);
      return fn(e) ? (e as unknown as Json) : undefined;
    });
  }

  private async closeSession(id: string | undefined, aid: string, receipt: string): Promise<void> {
    if (!id) return;
    await this.io.update(`c_${id}`, (old) => (isObj(old) && !old.done ? { ...old, done: receipt } : undefined));
    const now = this.now();
    await this.io.update(`p_${aid}`, (old) => {
      const list = this.pendingOf(old, now);
      const next = list.filter((x) => x.session !== id);
      return { list: next } as unknown as Json;
    });
  }

  /** The account a subscription belongs to (index u_<sub>, else its checkout session, which also writes the index). */
  private async subAccount(sub: string, session: string | undefined): Promise<[boolean, string | undefined]> {
    const [okU, u] = await this.io.get(`u_${sub}`);
    if (!okU) return [false, undefined];
    if (isObj(u) && typeof u.aid === 'string') return [true, u.aid];
    const [okS, s] = await this.session(session);
    if (!okS) return [false, undefined];
    if (!s) return [true, undefined];
    const okW = await this.io.update(`u_${sub}`, (old) => (old === undefined ? { aid: s.aid } : undefined));
    return okW ? [true, s.aid] : [false, undefined];
  }

  /** Applies one verified event; `hint` = the account when restoring (events are still checked against the ledger). */
  private async apply(ev: ProviderEvent, hint?: string): Promise<Applied> {
    if (ev.kind === 'ignored') return 'skip';
    if (ev.test && !this.allowTest) {
      this.audit('test_ignored', { kind: ev.kind });
      return 'skip';
    }
    const at = ev.at > 0 ? ev.at : this.now();
    switch (ev.kind) {
      case 'paid': {
        const p = ev.key ? productByKey.get(ev.key) : undefined;
        if (!p) {
          this.audit('unmapped', { receipt: ev.receipt, key: ev.key ?? null });
          return 'skip';
        }
        if (p.kind === 'subscription') return 'skip'; // a subscription's order: its invoices and state carry it
        const [okL, led] = await this.io.get(`x_${ev.receipt}`);
        if (!okL) return 'retry';
        let aid = isObj(led) && typeof led.aid === 'string' ? led.aid : undefined;
        let sess: SessionDoc | undefined;
        if (!aid) {
          const [okS, s] = await this.session(ev.session);
          if (!okS) return 'retry';
          sess = s;
          aid = s?.aid;
        }
        if (!aid || (hint && aid !== hint)) {
          this.audit('orphan', { receipt: ev.receipt, key: p.key });
          return 'skip';
        }
        if (sess && sess.key !== p.key) this.audit('mismatch', { aid, receipt: ev.receipt, session: sess.key, paid: p.key });
        let res = 'granted';
        if (!(await this.ent(aid, (e) => {
          res = applyPaid(e, p, ev.receipt, at, ev.test);
          return res !== 'already';
        }))) return 'retry';
        const a = aid;
        if (!(await this.ledger(ev.receipt, (old) => old ?? { aid: a, key: p.key, t: at, s: res, ...(ev.test ? { test: true } : {}) }))) return 'retry';
        await this.closeSession(ev.session, aid, ev.receipt);
        if (res === 'duplicate') this.audit('duplicate', { aid, receipt: ev.receipt, key: p.key });
        return res === 'already' ? 'skip' : 'ok';
      }
      case 'refunded': {
        const [okL, led] = await this.io.get(`x_${ev.receipt}`);
        if (!okL) return 'retry';
        if (!isObj(led) || typeof led.aid !== 'string') {
          this.audit('refund_unknown', { receipt: ev.receipt });
          return 'skip';
        }
        const aid = led.aid;
        if (ev.partial) {
          // a partial refund keeps the purchase (support decides: docs/STORE.md "Refunds")
          this.audit('partial_refund', { aid, receipt: ev.receipt });
          await this.ledger(ev.receipt, (old) => (old && !old.partial ? { ...old, partial: true } : undefined));
          return 'ok';
        }
        let res = 'revoked';
        if (!(await this.ent(aid, (e) => {
          res = revoke(e, ev.receipt, at);
          return res === 'revoked';
        }))) return 'retry';
        await this.ledger(ev.receipt, (old) => (old && old.s !== 'revoked' ? { ...old, s: 'revoked' } : undefined));
        this.audit('refund', { aid, receipt: ev.receipt, res });
        return res === 'revoked' ? 'ok' : 'skip';
      }
      case 'sub': {
        const p = ev.key ? productByKey.get(ev.key) : undefined;
        if (ev.key && p?.kind !== 'subscription') {
          this.audit('unmapped', { sub: ev.sub, key: ev.key });
          return 'skip';
        }
        const [okA, aid] = await this.subAccount(ev.sub, ev.session);
        if (!okA) return 'retry';
        if (!aid || (hint && aid !== hint)) {
          this.audit('orphan', { sub: ev.sub });
          return 'skip';
        }
        let changed = false;
        if (!(await this.ent(aid, (e) => {
          changed = applySub(e, p?.key ?? 'guild', { id: ev.sub, status: ev.status, until: ev.until, renews: ev.renews, t: at, ...(ev.test ? { test: true } : {}) });
          return changed;
        }))) return 'retry';
        if (changed) {
          await this.closeSession(ev.session, aid, ev.sub);
          this.audit('sub', { aid, sub: ev.sub, status: ev.status });
        }
        return changed ? 'ok' : 'skip';
      }
      case 'sub_paid': {
        const [okA, aid] = await this.subAccount(ev.sub, ev.session);
        if (!okA) return 'retry';
        if (!aid) return 'retry'; // the subscription's first event may still be on its way: the provider retries
        if (hint && aid !== hint) return 'skip';
        let res = 'granted';
        if (!(await this.ent(aid, (e) => {
          res = applySubPaid(e, ev.receipt, at, ev.test);
          return res !== 'already';
        }))) return 'retry';
        if (!(await this.ledger(ev.receipt, (old) => old ?? { aid, key: 'guild', t: at, s: 'granted', ...(ev.test ? { test: true } : {}) }))) return 'retry';
        return res === 'already' ? 'skip' : 'ok';
      }
    }
  }
}
