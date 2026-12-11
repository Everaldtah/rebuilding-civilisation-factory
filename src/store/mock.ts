// MockProvider: a payment provider with no network and no money, for the tests and the loopback-only ?store=mock dev
// flag (src/game/storeconfig.ts). It plays both sides: createCheckout returns a `mock:` URL (the game shows its own
// "mock checkout" panel instead of a browser), and the processor-side helpers (pay, refund, subscribe, renew, cancel,
// expire) build webhook bodies SIGNED with the mock's secret, which the store service verifies exactly like a real
// provider's. Every event it makes is a test-mode event.
import { productByKey } from './catalogue';
import { hexEqual, hmacHex, randomHex } from './crypto';
import type { SubStatus } from './entitlements';
import { header, type CheckoutRequest, type CheckoutResult, type PaymentProvider, type ProviderEvent } from './provider';

export const MOCK_SIG = 'x-mock-signature';

export interface MockWebhook {
  raw: string;
  headers: Record<string, string>;
}

interface MockSub {
  id: string;
  session: string;
  key: string;
  status: SubStatus;
  until: number;
  renews: boolean;
}

const MONTH = 30 * 86400;

export class MockProvider implements PaymentProvider {
  readonly name = 'mock';
  readonly prefix = 'mock';
  /** open checkouts: session -> product key */
  readonly checkouts = new Map<string, { key: string; expires: number }>();
  readonly subs = new Map<string, MockSub>();
  private readonly secret: string;
  private seq = 0;
  private readonly now: () => number;

  constructor(o: { secret?: string; now?: () => number } = {}) {
    this.secret = o.secret ?? randomHex(24);
    this.now = o.now ?? (() => Math.floor(Date.now() / 1000));
  }

  sellable(key: string): boolean {
    return productByKey.get(key)?.sale === true;
  }

  async createCheckout(req: CheckoutRequest): Promise<CheckoutResult> {
    this.checkouts.set(req.session, { key: req.product.key, expires: req.expires });
    return { url: `mock:checkout/${req.session}`, expires: req.expires };
  }

  async verifyWebhook(raw: string, headers: Record<string, string | undefined>): Promise<ProviderEvent[] | undefined> {
    const sig = header(headers, MOCK_SIG);
    if (!sig || !hexEqual(sig, await hmacHex(this.secret, raw))) return undefined;
    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      return undefined;
    }
    const events = (body as { events?: unknown }).events;
    return Array.isArray(events) ? (events as ProviderEvent[]) : undefined;
  }

  // ------------------------------------------------------------------------------------------------ the processor side
  private async sign(events: ProviderEvent[]): Promise<MockWebhook> {
    const raw = JSON.stringify({ id: `evt_${++this.seq}`, events });
    return { raw, headers: { 'content-type': 'application/json', [MOCK_SIG]: await hmacHex(this.secret, raw) } };
  }

  /** The buyer pays a checkout: an order webhook (or, for the Guild, a subscription + its first invoice). */
  async pay(session: string): Promise<MockWebhook & { receipt: string; sub?: string }> {
    const c = this.checkouts.get(session);
    if (!c) throw new Error(`mock: no checkout ${session}`);
    const at = this.now();
    const p = productByKey.get(c.key);
    if (p?.kind === 'subscription') {
      const id = `mock:s:${++this.seq}`;
      const s: MockSub = { id, session, key: c.key, status: 'active', until: at + MONTH, renews: true };
      this.subs.set(id, s);
      const receipt = `mock:i:${++this.seq}`;
      const w = await this.sign([this.subEvent(s, at), { kind: 'sub_paid', receipt, sub: id, session, at, test: true }]);
      return { ...w, receipt, sub: id };
    }
    const receipt = `mock:o:${++this.seq}`;
    return { ...(await this.sign([{ kind: 'paid', receipt, key: c.key, session, at, test: true }])), receipt };
  }

  /** A refund (or chargeback) of an order or an invoice. */
  async refund(receipt: string, partial = false): Promise<MockWebhook> {
    return this.sign([{ kind: 'refunded', receipt, partial, at: this.now(), test: true }]);
  }

  private subEvent(s: MockSub, at: number): ProviderEvent {
    return { kind: 'sub', sub: s.id, key: s.key, session: s.session, status: s.status, until: s.until, renews: s.renews, at, test: true };
  }

  /** A renewal: the subscription moves a month on and a new invoice is paid. */
  async renew(sub: string): Promise<MockWebhook & { receipt: string }> {
    const s = this.subs.get(sub);
    if (!s) throw new Error(`mock: no subscription ${sub}`);
    const at = this.now();
    s.status = 'active';
    s.renews = true;
    s.until = Math.max(s.until, at) + MONTH;
    const receipt = `mock:i:${++this.seq}`;
    return { ...(await this.sign([this.subEvent(s, at), { kind: 'sub_paid', receipt, sub, session: s.session, at, test: true }])), receipt };
  }

  /** The buyer cancels: benefits run to the end of the paid month. */
  async cancel(sub: string): Promise<MockWebhook> {
    const s = this.subs.get(sub);
    if (!s) throw new Error(`mock: no subscription ${sub}`);
    s.status = 'cancelled';
    s.renews = false;
    return this.sign([this.subEvent(s, this.now())]);
  }

  /** The paid month ran out after a cancel (or payment failed for good). */
  async expire(sub: string): Promise<MockWebhook> {
    const s = this.subs.get(sub);
    if (!s) throw new Error(`mock: no subscription ${sub}`);
    s.status = 'expired';
    s.renews = false;
    s.until = Math.min(s.until, this.now());
    return this.sign([this.subEvent(s, this.now())]);
  }

  /** A webhook signed with the wrong secret (tests: it must change nothing). */
  async forged(events: ProviderEvent[]): Promise<MockWebhook> {
    const raw = JSON.stringify({ id: 'evt_forged', events });
    return { raw, headers: { [MOCK_SIG]: await hmacHex('not-the-secret', raw) } };
  }
}
