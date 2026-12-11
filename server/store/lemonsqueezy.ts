// DRAFT: the Lemon Squeezy adapter (not run against Lemon Squeezy: the owner has no store yet). Written against their
// public API docs (JSON:API at https://api.lemonsqueezy.com/v1; checkouts; webhooks signed with HMAC-SHA256 in the
// X-Signature header). Re-check every field against the docs on the day the store is created (docs/STORE.md "Go live").
//
// Safety: the constructor throws unless the configuration is complete (server/store/config.ts builds it from env only),
// so it can never run unconfigured; every network call goes through the injected `fetch`, and the tests pass a fake
// one (tests/store_server.test.ts): no test reaches the network. The API key and the webhook secret come from the
// server's environment, never from a file in the repo or the game.
import { productByKey } from '../../src/store/catalogue';
import { hexEqual, hmacHex } from '../../src/store/crypto';
import type { SubStatus } from '../../src/store/entitlements';
import { header, unixOf, type CheckoutRequest, type CheckoutResult, type PaymentProvider, type ProviderEvent } from '../../src/store/provider';

export const LS_API = 'https://api.lemonsqueezy.com/v1';

export interface LemonSqueezyConfig {
  /** LEMONSQUEEZY_API_KEY (server env only) */
  apiKey: string;
  /** LEMONSQUEEZY_STORE_ID */
  storeId: string;
  /** LEMONSQUEEZY_WEBHOOK_SECRET: the signing secret set on the webhook in the Lemon Squeezy dashboard (server env only) */
  webhookSecret: string;
  /** catalogue key -> Lemon Squeezy variant id (server/store/lemonsqueezy.variants.json; not secret) */
  variants: Record<string, string>;
  /** checkouts in test mode (staging) */
  testMode: boolean;
  /** where the buyer lands after paying (a Zenith.net page that says "back to the game") */
  redirectUrl?: string;
  fetch?: typeof fetch;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const obj = (v: unknown): Record<string, unknown> => (isObj(v) ? v : {});
const idStr = (v: unknown): string | undefined => (typeof v === 'number' || (typeof v === 'string' && v !== '') ? String(v) : undefined);

const SUB: Record<string, SubStatus> = {
  on_trial: 'on_trial', active: 'active', paused: 'paused', past_due: 'past_due', unpaid: 'unpaid', cancelled: 'cancelled', expired: 'expired',
};

export class LemonSqueezyProvider implements PaymentProvider {
  readonly name = 'lemonsqueezy';
  readonly prefix = 'ls';
  private readonly c: LemonSqueezyConfig;
  private readonly f: typeof fetch;
  /** variant id -> catalogue key */
  private readonly byVariant = new Map<string, string>();

  constructor(c: LemonSqueezyConfig) {
    const missing = [!c.apiKey && 'apiKey', !c.storeId && 'storeId', !c.webhookSecret && 'webhookSecret'].filter(Boolean);
    if (missing.length > 0) throw new Error(`lemonsqueezy: not configured (${missing.join(', ')})`);
    if (c.webhookSecret.length < 16) throw new Error('lemonsqueezy: the webhook secret is too short (16+ characters)');
    this.c = c;
    this.f = c.fetch ?? fetch;
    for (const [k, v] of Object.entries(c.variants)) if (v && productByKey.has(k)) this.byVariant.set(String(v), k);
  }

  sellable(key: string): boolean {
    return productByKey.get(key)?.sale === true && !!this.c.variants[key];
  }

  private headers(): Record<string, string> {
    return { accept: 'application/vnd.api+json', 'content-type': 'application/vnd.api+json', authorization: `Bearer ${this.c.apiKey}` };
  }

  /** The request body for POST /v1/checkouts (exported for the tests). */
  checkoutBody(req: CheckoutRequest): unknown {
    const variant = this.c.variants[req.product.key];
    if (!variant) throw new Error(`lemonsqueezy: no variant for ${req.product.key}`);
    return {
      data: {
        type: 'checkouts',
        attributes: {
          product_options: {
            enabled_variants: [Number(variant) || variant],
            ...(this.c.redirectUrl ? { redirect_url: this.c.redirectUrl } : {}),
            receipt_thank_you_note: 'Thank you for supporting Rebuilding Civilisation. Your purchase appears in the game in a few seconds (Store > Restore purchases if it does not).',
          },
          checkout_options: { embed: false, media: false, logo: true },
          // the ONLY custom data: our random session id (no account id, no name, no email)
          checkout_data: { custom: { session: req.session } },
          expires_at: new Date(req.expires * 1000).toISOString(),
          ...(this.c.testMode ? { test_mode: true } : {}),
        },
        relationships: {
          store: { data: { type: 'stores', id: String(this.c.storeId) } },
          variant: { data: { type: 'variants', id: String(variant) } },
        },
      },
    };
  }

  async createCheckout(req: CheckoutRequest): Promise<CheckoutResult> {
    const r = await this.f(`${LS_API}/checkouts`, { method: 'POST', headers: this.headers(), body: JSON.stringify(this.checkoutBody(req)) });
    if (!r.ok) throw new Error(`lemonsqueezy: checkout ${r.status}`);
    const j = (await r.json()) as unknown;
    const url = obj(obj(obj(j).data).attributes).url;
    if (typeof url !== 'string' || !/^https:\/\//.test(url)) throw new Error('lemonsqueezy: checkout without a url');
    return { url, expires: req.expires };
  }

  async verifyWebhook(raw: string, headers: Record<string, string | undefined>): Promise<ProviderEvent[] | undefined> {
    const sig = header(headers, 'x-signature');
    if (!sig || !hexEqual(sig, await hmacHex(this.c.webhookSecret, raw))) return undefined;
    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      return undefined;
    }
    const meta = obj(obj(body).meta);
    const name = typeof meta.event_name === 'string' ? meta.event_name : String(header(headers, 'x-event-name') ?? '');
    return this.mapEvent(name, obj(body).data, meta);
  }

  /** Maps one webhook payload (or one API object, for reconcile) to events. */
  mapEvent(name: string, data: unknown, meta: Record<string, unknown> = {}): ProviderEvent[] {
    const d = obj(data);
    const a = obj(d.attributes);
    const id = idStr(d.id);
    const custom = obj(meta.custom_data);
    const session = typeof custom.session === 'string' ? custom.session : undefined;
    const test = a.test_mode === true || meta.test_mode === true;
    const ses = session ? { session } : {};
    if (!id) return [{ kind: 'ignored', name }];
    switch (name) {
      case 'order_created':
      case 'order_refunded': {
        const item = obj(a.first_order_item);
        const key = this.byVariant.get(idStr(item.variant_id) ?? '');
        const receipt = `ls:o:${id}`;
        const at = unixOf(a.updated_at) || unixOf(a.created_at);
        if (a.status === 'refunded' || a.refunded === true) return [{ kind: 'refunded', receipt, partial: false, at, test }];
        if (a.status === 'partial_refund') return [{ kind: 'refunded', receipt, partial: true, at, test }];
        if (a.status === 'paid') return [{ kind: 'paid', receipt, ...(key ? { key } : {}), ...ses, at, test }];
        return [{ kind: 'ignored', name: `${name}:${String(a.status)}` }];
      }
      case 'subscription_created':
      case 'subscription_updated':
      case 'subscription_cancelled':
      case 'subscription_resumed':
      case 'subscription_expired':
      case 'subscription_paused':
      case 'subscription_unpaused': {
        const status = SUB[String(a.status)];
        if (!status) return [{ kind: 'ignored', name: `${name}:${String(a.status)}` }];
        const key = this.byVariant.get(idStr(a.variant_id) ?? '');
        const renewsAt = unixOf(a.renews_at);
        const endsAt = unixOf(a.ends_at);
        const until = status === 'cancelled' || status === 'expired' ? endsAt || renewsAt : renewsAt || endsAt;
        const renews = (status === 'active' || status === 'on_trial' || status === 'past_due') && a.cancelled !== true;
        return [{ kind: 'sub', sub: `ls:s:${id}`, ...(key ? { key } : {}), ...ses, status, until, renews, at: unixOf(a.updated_at), test }];
      }
      case 'subscription_payment_success': {
        const sub = idStr(a.subscription_id);
        if (!sub || a.status !== 'paid') return [{ kind: 'ignored', name }];
        return [{ kind: 'sub_paid', receipt: `ls:i:${id}`, sub: `ls:s:${sub}`, ...ses, at: unixOf(a.created_at), test }];
      }
      case 'subscription_payment_refunded':
        return [{ kind: 'refunded', receipt: `ls:i:${id}`, partial: a.status === 'partial_refund', at: unixOf(a.updated_at), test }];
      default:
        // subscription_payment_failed / _recovered, license keys, affiliates ...: the subscription_updated event carries the state
        return [{ kind: 'ignored', name }];
    }
  }

  /** Restore: re-reads known orders / invoices / subscriptions (GET by id), mapped like their webhooks. */
  async reconcile(ids: { receipts: string[]; subs: string[] }): Promise<ProviderEvent[]> {
    const out: ProviderEvent[] = [];
    const get = async (path: string): Promise<unknown> => {
      const r = await this.f(`${LS_API}/${path}`, { method: 'GET', headers: this.headers() });
      if (!r.ok) throw new Error(`lemonsqueezy: GET ${path.split('/')[0]} ${r.status}`);
      return obj(await r.json()).data;
    };
    for (const rx of ids.receipts.slice(0, 50)) {
      const m = /^ls:(o|i):(\d+)$/.exec(rx);
      if (!m) continue;
      if (m[1] === 'o') out.push(...this.mapEvent('order_refunded', await get(`orders/${m[2]}`)).filter((e) => e.kind === 'refunded'));
      else {
        const inv = obj(await get(`subscription-invoices/${m[2]}`));
        const st = obj(inv.attributes).status;
        if (st === 'refunded' || st === 'partial_refund') out.push(...this.mapEvent('subscription_payment_refunded', inv));
      }
    }
    for (const s of ids.subs.slice(0, 10)) {
      const m = /^ls:s:(\d+)$/.exec(s);
      if (m) out.push(...this.mapEvent('subscription_updated', await get(`subscriptions/${m[1]}`)));
    }
    return out;
  }
}
