// The game's side of the store (the Roblox edition's client store + Store.owned / equips). It never grants anything:
// it reads the account's entitlements from the store service (server/store/service.ts: remote on Zenith.net, or in the
// page for the loopback-only ?store=mock flag), keeps the last copy per account in localStorage for offline play,
// turns them into the sim's store perks (the `perks` command; the sim switches them off in Versus: src/sim/perks.ts),
// starts checkouts (opened in the system browser on the desktop app) and restores purchases.
import type { StorePerks } from '../sim/perks';
import { cosmeticById, looksOf, productByKey, SLOTS, type CosmeticSlot, type Product } from '../store/catalogue';
import type { EntView } from '../store/entitlements';
import type { CatalogueView, CheckoutView, StoreReply } from '../../server/store/service';
import type { GameApi } from './api';
import { storeEnv, type StoreEnv } from './storeconfig';
import { zenithToken } from '../net/zenithtoken';

export const NOT_AVAILABLE = 'Purchases are not available yet';
const CACHE_KEY = 'rc-factory:store:cache';
const EQUIP_KEY = 'rc-factory:store:equip';
const MOCK_KEY = 'rc-factory:store:mock';
/** How long the link keeps checking for a payment after a checkout opens (seconds), and how often (ms). */
const WAIT_S = 600;
const POLL_MS = 4000;

export interface StoreBackend {
  where: string;
  catalogue(): Promise<StoreReply<CatalogueView>>;
  checkout(key: string): Promise<StoreReply<CheckoutView>>;
  entitlements(): Promise<StoreReply<EntView>>;
  restore(): Promise<StoreReply<EntView>>;
  /** the mock only: what the payment processor would do */
  mock?: {
    pay(session: string): Promise<boolean>;
    refund(receipt: string): Promise<boolean>;
    /** forget the mock store's records (a clean slate) */
    reset(): void;
  };
}

interface Cache {
  who: string;
  view: EntView;
  /** unix seconds it was read from the service */
  t: number;
  /** Workshop Boost seconds used (counted here: docs/STORE.md "Gaps") */
  used: number;
}

export type StoreStatus = 'off' | 'connecting' | 'ready' | 'error';

export interface StoreMsg {
  text: string;
  kind: 'ok' | 'bad' | 'info';
}

const nowS = () => Math.floor(Date.now() / 1000);

function lsGet<T>(key: string): T | undefined {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : undefined;
  } catch {
    return undefined;
  }
}

function lsSet(key: string, v: unknown): void {
  try {
    if (v === undefined) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* storage full or blocked: the link still works for this session */
  }
}

/** The in-page store service over the in-memory storage with the MockProvider (loopback pages only). */
export async function mockBackend(): Promise<StoreBackend> {
  const [{ StoreService }, { memIo, newMemData }, { MockProvider }] = await Promise.all([
    import('../../server/store/service'), import('../../server/zenith-versus/memio'), import('../store/mock'),
  ]);
  const saved = lsGet<{ docs?: Record<string, unknown> }>(MOCK_KEY);
  const io = memIo(nowS(), { ...newMemData(), docs: saved?.docs ?? {} });
  io.now = nowS;
  io.onWrite = () => lsSet(MOCK_KEY, { docs: io.data.docs });
  const provider = new MockProvider();
  // a fixed, public dev value: the mock signs and verifies its own webhooks inside this page
  const service = new StoreService({ io, secret: 'mock-store-dev-only-secret', provider, allowTest: true });
  const acct = { uid: 'mock:player' };
  return {
    where: 'Mock store (this PC only, no money)',
    catalogue: async () => ({ ok: true, value: service.catalogue() }),
    checkout: (key) => service.checkout(acct, key),
    entitlements: () => service.entitlements(acct),
    restore: () => service.restore(acct),
    mock: {
      async pay(session) {
        const w = await provider.pay(session);
        return (await service.webhook('mock', w.raw, w.headers)).status === 200;
      },
      async refund(receipt) {
        const w = await provider.refund(receipt);
        return (await service.webhook('mock', w.raw, w.headers)).status === 200;
      },
      reset: () => {
        io.data.docs = {};
        lsSet(MOCK_KEY, undefined);
      },
    },
  };
}

/** The Zenith.net store API (bearer = the account token the launcher passes). */
/** `token`: the Bearer, or a getter read on every call (the shared, refreshed game token: src/net/zenithtoken.ts). */
export function remoteBackend(url: string, token: string | (() => string), f: typeof fetch = (...a) => fetch(...a)): StoreBackend {
  const base = `${url.replace(/\/+$/, '')}/v1/store/`;
  const bearer = typeof token === 'function' ? token : () => token;
  async function call<T>(route: string, body?: unknown): Promise<StoreReply<T>> {
    try {
      const r = await f(base + route, body === undefined
        ? { method: 'GET' }
        : { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${bearer()}` }, body: JSON.stringify(body) });
      const j = (await r.json()) as { ok?: boolean; value?: T; error?: string };
      return j.ok ? { ok: true, value: j.value as T } : { ok: false, error: j.error ?? `The store answered ${r.status}`, status: r.status };
    } catch {
      return { ok: false, error: "The store isn't reachable right now; try again", status: 0 };
    }
  }
  return {
    where: 'Zenith.net',
    catalogue: () => call<CatalogueView>('catalogue'),
    checkout: (key) => call<CheckoutView>('checkout', { key }),
    entitlements: () => call<EntView>('entitlements', {}),
    restore: () => call<EntView>('restore', {}),
  };
}

export class StoreLink {
  status: StoreStatus = 'off';
  where = '';
  /** a payment provider is configured on the service */
  available = false;
  provider: string | undefined;
  /** products that can be bought right now */
  readonly sellable = new Set<string>();
  /** the account's entitlements (the service's answer, or the cached copy offline) */
  view: EntView | undefined;
  /** unix seconds the view was read from the service (0 = never this session) */
  fresh = 0;
  msg: StoreMsg | undefined;
  /** a product key or 'restore' while a request runs */
  busy: string | undefined;
  /** a checkout opened and not yet paid */
  pending: { session: string; key: string; url: string; t: number; mock: boolean } | undefined;
  equipped: Partial<Record<CosmeticSlot, string>> = {};
  /** bumps on every change (the Store window's memo) */
  version = 0;
  private backend: StoreBackend | undefined;
  private who: string | undefined;
  private used = 0;
  /** the current world has had a Workshop Boost running */
  private boostSeen = false;
  private subs = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private started: Promise<void> | undefined;

  constructor(private readonly api: GameApi, private readonly play: boolean, readonly env: StoreEnv = storeEnv()) {
    api.on('world', () => {
      this.boostSeen = false;
      this.applyPerks();
    });
    api.on('tick', (t) => {
      if (t % 25 === 0) this.countBoost();
    });
  }

  onChange(fn: () => void): () => void {
    this.subs.add(fn);
    return () => this.subs.delete(fn);
  }

  private changed(): void {
    this.version++;
    for (const fn of this.subs) fn();
  }

  get mock(): boolean {
    return this.env.mode === 'mock';
  }

  /** Connects (once): loads the cached copy, then the service's catalogue and entitlements. */
  start(): Promise<void> {
    this.started ??= this.connect();
    return this.started;
  }

  private async connect(): Promise<void> {
    const env = this.env;
    this.who = env.mode === 'mock' ? 'mock' : env.mode === 'remote' ? `zenith:${env.user}` : undefined;
    const cache = lsGet<Cache>(CACHE_KEY);
    // offline (no service today): the last signed-in Zenith.net account's copy keeps its campaign perks; mock never leaks out
    const usable = cache && (this.who ? cache.who === this.who : cache.who.startsWith('zenith:'));
    if (usable && cache.view) {
      this.view = cache.view;
      this.used = Math.max(0, Number(cache.used) || 0);
    }
    this.equipped = this.loadEquips();
    this.applyPerks();
    if (env.mode === 'off') {
      this.status = 'off';
      this.where = '';
      this.changed();
      return;
    }
    this.status = 'connecting';
    this.changed();
    try {
      if (env.mode === 'mock') this.backend = await mockBackend();
      else {
        const zt = zenithToken(env.url), first = env.token;
        this.backend = remoteBackend(env.url, () => zt?.get() ?? first);
      }
    } catch (e) {
      this.status = 'error';
      this.msg = { text: `The store couldn't start: ${e instanceof Error ? e.message : String(e)}`, kind: 'bad' };
      this.changed();
      return;
    }
    this.where = this.backend.where;
    const c = await this.backend.catalogue();
    if (c.ok) {
      this.available = c.value.available;
      this.provider = c.value.provider;
      this.sellable.clear();
      for (const p of c.value.products) if (p.sellable) this.sellable.add(p.key);
    }
    const e = await this.backend.entitlements();
    if (e.ok) this.take(e.value);
    this.status = c.ok && e.ok ? 'ready' : 'error';
    if (!c.ok || !e.ok) this.msg = { text: (!c.ok ? c.error : !e.ok ? e.error : '') || "The store isn't reachable", kind: 'bad' };
    this.changed();
  }

  /** The service's view replaces the local copy (and the perks follow). */
  private take(v: EntView): void {
    const bankWas = this.view?.perks.workshop ?? 0;
    this.view = v;
    this.fresh = nowS();
    // a refunded boost can leave `used` above the bank
    if (v.perks.workshop < bankWas) this.used = Math.min(this.used, v.perks.workshop);
    if (this.who) lsSet(CACHE_KEY, { who: this.who, view: v, t: this.fresh, used: this.used } satisfies Cache);
    for (const [slot, id] of Object.entries(this.equipped)) if (id && !v.own[id]) delete this.equipped[slot as CosmeticSlot];
    this.saveEquips();
    this.applyPerks();
  }

  // ------------------------------------------------------------------------------------------------ ownership
  owns(look: string): boolean {
    return !!this.view?.own[look];
  }

  /** Every look of a product (or the pass) is owned. */
  ownsProduct(p: Product): boolean {
    const v = this.view;
    if (!v) return false;
    if (p.kind === 'subscription') return v.guild.active;
    if (p.kind === 'pass') return v.passes.includes(p.key);
    const looks = looksOf(p);
    return looks.length > 0 && looks.every((id) => !!v.own[id]);
  }

  /** Why a product can't be bought here and now (undefined = it can). */
  why(p: Product): string | undefined {
    if (!p.sale) return 'Not sold in this edition';
    if (this.status === 'off' || !this.available) return NOT_AVAILABLE;
    if (this.status !== 'ready') return "The store isn't connected";
    if (!this.sellable.has(p.key)) return 'Coming soon';
    if (this.ownsProduct(p)) return p.kind === 'subscription' ? "You're in the Starward Guild" : 'Owned';
    // the source refuses campaign-only perks while in Versus (they would do nothing there)
    const vs = this.api.world.state.versus;
    if (p.campaignOnly && (vs?.on || vs?.raid)) return 'Campaign only: not while you are in Versus';
    return undefined;
  }

  // ------------------------------------------------------------------------------------------------ actions
  async buy(key: string): Promise<void> {
    const p = productByKey.get(key);
    const b = this.backend;
    if (!p || !b || this.busy) return;
    const why = this.why(p);
    if (why) {
      this.say(why, 'bad');
      return;
    }
    this.busy = key;
    this.changed();
    const r = await b.checkout(key);
    this.busy = undefined;
    if (!r.ok) {
      this.say(r.error, 'bad');
      return;
    }
    const mock = r.value.provider === 'mock';
    this.pending = { session: r.value.session, key, url: r.value.url, t: nowS(), mock };
    if (!mock) {
      // the desktop app hands https links to the system browser (desktop/src/main.ts setWindowOpenHandler)
      window.open(r.value.url, '_blank', 'noopener');
      this.say('Checkout opened in your browser. Your purchase appears here a few seconds after you pay.', 'info');
      this.poll();
    } else this.changed();
  }

  /** The mock checkout's buttons (?store=mock only). */
  async mockPay(): Promise<void> {
    const pend = this.pending;
    const m = this.backend?.mock;
    if (!pend?.mock || !m) return;
    this.busy = pend.key;
    this.changed();
    const ok = await m.pay(pend.session);
    this.busy = undefined;
    this.pending = undefined;
    await this.refresh();
    const name = productByKey.get(pend.key)?.name ?? pend.key;
    this.say(ok ? `Thank you! ${name} is yours (mock purchase, no money moved).` : 'The mock payment was refused', ok ? 'ok' : 'bad');
  }

  mockCancel(): void {
    if (!this.pending) return;
    this.pending = undefined;
    this.say('Checkout cancelled: nothing was charged.', 'info');
  }

  /** The mock only: forget this device's copy (as a fresh install would), so Restore has something to do. */
  forgetLocal(): void {
    this.view = undefined;
    this.fresh = 0;
    this.used = 0;
    lsSet(CACHE_KEY, undefined);
    this.applyPerks();
    this.say("This device's copy is gone (as on a fresh install). Restore purchases brings it back from the store.", 'info');
  }

  async refresh(): Promise<void> {
    const b = this.backend;
    if (!b) return;
    const r = await b.entitlements();
    if (r.ok) this.take(r.value);
    this.changed();
  }

  async restore(): Promise<void> {
    const b = this.backend;
    if (this.busy) return;
    if (!b) {
      this.say(this.status === 'off' ? `${NOT_AVAILABLE}: there is nothing to restore.` : "The store isn't connected", 'info');
      return;
    }
    this.busy = 'restore';
    this.changed();
    const r = await b.restore();
    this.busy = undefined;
    if (!r.ok) {
      this.say(r.error, 'bad');
      return;
    }
    this.take(r.value);
    const n = Object.keys(r.value.own).length + r.value.passes.length;
    this.say(n > 0 ? `Purchases restored: ${n} item${n === 1 ? '' : 's'} on this account.` : 'Nothing to restore on this account.', n > 0 ? 'ok' : 'info');
  }

  /** Checks for the payment every few seconds while a checkout is open. */
  private poll(): void {
    clearTimeout(this.timer);
    const pend = this.pending;
    if (!pend || pend.mock) return;
    if (nowS() - pend.t > WAIT_S) {
      this.pending = undefined;
      this.say('Still waiting for the payment? Use Restore purchases once it has gone through.', 'info');
      return;
    }
    this.timer = setTimeout(() => {
      void this.refresh().then(() => {
        const p = this.pending && productByKey.get(this.pending.key);
        const paid = this.view?.receipts.some((x) => x.key === this.pending?.key && x.t >= (this.pending?.t ?? 0) - 60 && x.s === 'granted');
        if (p && (paid || (this.ownsProduct(p) && !p.consumable))) {
          this.pending = undefined;
          this.say(`Thank you! ${p.name} is yours.`, 'ok');
        } else this.poll();
      });
    }, POLL_MS);
  }

  private say(text: string, kind: StoreMsg['kind']): void {
    this.msg = { text, kind };
    this.changed();
  }

  // ------------------------------------------------------------------------------------------------ looks
  equip(slot: CosmeticSlot, id: string | undefined): void {
    if (id && (!this.owns(id) || cosmeticById.get(id)?.slot !== slot)) return;
    if (id) this.equipped[slot] = id;
    else delete this.equipped[slot];
    this.saveEquips();
    this.changed();
  }

  private loadEquips(): Partial<Record<CosmeticSlot, string>> {
    const all = lsGet<Record<string, Partial<Record<CosmeticSlot, string>>>>(EQUIP_KEY) ?? {};
    const mine = (this.who && all[this.who]) || {};
    const out: Partial<Record<CosmeticSlot, string>> = {};
    for (const s of SLOTS) {
      const id = mine[s];
      if (id && cosmeticById.get(id)?.slot === s) out[s] = id;
    }
    return out;
  }

  private saveEquips(): void {
    if (!this.who) return;
    const all = lsGet<Record<string, Partial<Record<CosmeticSlot, string>>>>(EQUIP_KEY) ?? {};
    all[this.who] = { ...this.equipped };
    lsSet(EQUIP_KEY, all);
  }

  // ------------------------------------------------------------------------------------------------ perks
  /** The sim perks the account's purchases give (null = none). */
  perks(): StorePerks | null {
    const g = this.view?.perks;
    if (!g) return null;
    const p: StorePerks = {};
    if (g.bag > 0) p.bag = g.bag;
    if (g.research > 0) p.research = g.research;
    if (g.pages > 60) p.pages = g.pages;
    const left = Math.max(0, g.workshop - this.used);
    if (left > 0) {
      p.boost = Math.round(left * this.api.world.db.hz);
      p.craft = g.craft;
    }
    return Object.keys(p).length > 0 ? p : null;
  }

  /** Sets the world's perks from the account (play mode only; the running boost clock belongs to the sim). */
  applyPerks(): void {
    if (!this.play) return;
    const want = this.perks();
    const cur = this.api.world.state.perks;
    const strip = (p: StorePerks | null | undefined) => JSON.stringify(p ? { ...p, boost: p.boost ? 1 : 0, craft: p.boost ? p.craft : 0 } : null);
    if (strip(want) === strip(cur ?? null)) return;
    this.api.dispatch({ type: 'perks', perks: want });
  }

  /** The Workshop Boost seconds used so far (read off the sim's clock). */
  private countBoost(): void {
    const bank = this.view?.perks.workshop ?? 0;
    if (bank <= 0 || !this.who) return;
    const ticks = this.api.world.state.perks?.boost ?? 0;
    let used: number;
    if (ticks > 0) {
      this.boostSeen = true;
      used = Math.max(this.used, Math.min(bank, bank - ticks / this.api.world.db.hz));
    } else if (this.boostSeen) {
      this.boostSeen = false;
      used = bank; // it ran out in this world
    } else return;
    if (used !== this.used) {
      this.used = used;
      const c = lsGet<Cache>(CACHE_KEY);
      if (c && c.who === this.who) lsSet(CACHE_KEY, { ...c, used });
      if (used >= bank) this.applyPerks();
    }
  }
}
