// The store service (server/store) with the in-memory storage and the MockProvider: catalogue, checkout, verified
// webhooks only, idempotent grants, refunds, duplicates, the Guild's months, restore, the HTTP surface on 127.0.0.1;
// and the Lemon Squeezy DRAFT against a fake fetch: refuses to exist without configuration, signature check, event
// mapping, the checkout request it would send. No test reaches the network (fetch is stubbed to throw).
import { createHmac } from 'node:crypto';
import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { memIo, type MemIo } from '../server/zenith-versus/memio';
import { NOT_AVAILABLE, StoreService } from '../server/store/service';
import { createStoreHandler } from '../server/store/http';
import { ENV_NAMES, LS_VARIANTS, storeConfig } from '../server/store/config';
import { LS_API, LemonSqueezyProvider } from '../server/store/lemonsqueezy';
import { MockProvider } from '../src/store/mock';
import { hexEqual, hmacHex } from '../src/store/crypto';
import { guildPaint, productByKey } from '../src/store/catalogue';
import { remoteBackend } from '../src/game/store';

const T = 1_800_000_000;
const SECRET = 'store-secret-for-tests';
const A = { uid: 'zenith:ayla' };
const B = { uid: 'zenith:bram' };

beforeEach(() => {
  vi.stubGlobal('fetch', () => {
    throw new Error('network call in a test');
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

function setup(o: { provider?: boolean; allowTest?: boolean } = {}): { io: MemIo; mock: MockProvider; svc: StoreService } {
  const io = memIo(T);
  const mock = new MockProvider({ secret: 'mock-secret-for-tests-only', now: () => io.clock.t });
  const svc = new StoreService({ io, secret: SECRET, ...(o.provider === false ? {} : { provider: mock }), allowTest: o.allowTest ?? true });
  return { io, mock, svc };
}

async function buy(s: ReturnType<typeof setup>, acct: { uid: string }, key: string): Promise<{ receipt: string; sub?: string; session: string }> {
  const c = await s.svc.checkout(acct, key);
  if (!c.ok) throw new Error(c.error);
  const pay = await s.mock.pay(c.value.session);
  const r = await s.svc.webhook('mock', pay.raw, pay.headers);
  expect(r.status).toBe(200);
  return { receipt: pay.receipt, ...(pay.sub ? { sub: pay.sub } : {}), session: c.value.session };
}

async function ent(s: ReturnType<typeof setup>, acct: { uid: string }) {
  const r = await s.svc.entitlements(acct);
  if (!r.ok) throw new Error(r.error);
  return r.value;
}

describe('the store service', () => {
  it('with no provider: the catalogue shows, nothing can be bought', async () => {
    const s = setup({ provider: false });
    const c = s.svc.catalogue();
    expect(c.available).toBe(false);
    expect(c.products.every((p) => !p.sellable)).toBe(true);
    expect(c.products.some((p) => p.key === 'season_pass')).toBe(false);
    expect(await s.svc.checkout(A, 'haversack')).toEqual({ ok: false, error: NOT_AVAILABLE, status: 503 });
    expect((await s.svc.webhook('mock', '{}', {})).status).toBe(404);
    expect(() => new StoreService({ io: s.io, secret: 'short' })).toThrow(/STORE_SECRET/);
  });

  it('checkout -> verified webhook -> entitlements; the provider only ever sees a random session id', async () => {
    const s = setup();
    const c = await s.svc.checkout(A, 'founders_pack');
    if (!c.ok) throw new Error(c.error);
    expect(c.value).toMatchObject({ provider: 'mock', url: `mock:checkout/${c.value.session}`, expires: T + 3600 });
    expect(c.value.session).toMatch(/^[0-9a-f]{32}$/);
    expect((await ent(s, A)).pending).toEqual([{ session: c.value.session, key: 'founders_pack', t: T }]);
    // nothing is granted before the provider says it was paid
    expect((await ent(s, A)).own).toEqual({});
    const pay = await s.mock.pay(c.value.session);
    expect(pay.raw).not.toContain('zenith:ayla');
    expect((await s.svc.webhook('mock', pay.raw, pay.headers)).applied).toBe(1);
    const v = await ent(s, A);
    expect(Object.keys(v.own).sort()).toEqual(['livery_founder', 'paint_dawnbreaker', 'title_founder']);
    expect(v.passes).toEqual(['founders_pack']);
    expect(v.pending).toEqual([]);
    expect((await ent(s, B)).own).toEqual({}); // per account
    // the same webhook again (a provider retry) changes nothing
    expect((await s.svc.webhook('mock', pay.raw, pay.headers)).applied).toBe(0);
    expect(await ent(s, A)).toEqual(v);
    // and owning it, the checkout is refused
    expect(await s.svc.checkout(A, 'founders_pack')).toMatchObject({ ok: false, status: 409 });
  });

  it('a forged or tampered webhook is refused and changes nothing', async () => {
    const s = setup();
    const c = await s.svc.checkout(A, 'haversack');
    if (!c.ok) throw new Error(c.error);
    const forged = await s.mock.forged([{ kind: 'paid', receipt: 'mock:o:999', key: 'haversack', session: c.value.session, at: T, test: true }]);
    expect((await s.svc.webhook('mock', forged.raw, forged.headers)).status).toBe(401);
    const pay = await s.mock.pay(c.value.session);
    const tampered = pay.raw.replace('haversack', 'founders_pack');
    expect((await s.svc.webhook('mock', tampered, pay.headers)).status).toBe(401);
    expect((await s.svc.webhook('mock', pay.raw, {})).status).toBe(401);
    expect((await ent(s, A)).own).toEqual({});
    expect((await ent(s, A)).passes).toEqual([]);
    expect(s.io.audited.filter((a) => a.kind === 'store_bad_sig')).toHaveLength(3);
  });

  it('a refund takes the purchase back; a partial refund keeps it and is flagged; a duplicate is flagged for support', async () => {
    const s = setup();
    const h = await buy(s, A, 'haversack');
    await buy(s, A, 'paint_ember');
    expect((await ent(s, A)).perks.bag).toBe(8);
    const ref = await s.mock.refund(h.receipt);
    expect((await s.svc.webhook('mock', ref.raw, ref.headers)).applied).toBe(1);
    expect((await ent(s, A)).perks.bag).toBe(0);
    expect((await ent(s, A)).own['paint_ember']).toBe('store');
    expect((await s.svc.webhook('mock', ref.raw, ref.headers)).applied).toBe(0);
    // partial
    const e2 = await buy(s, A, 'paint_glacier');
    const part = await s.mock.refund(e2.receipt, true);
    await s.svc.webhook('mock', part.raw, part.headers);
    expect((await ent(s, A)).own['paint_glacier']).toBe('store');
    expect(s.io.audited.some((a) => a.kind === 'store_partial_refund')).toBe(true);
    // a duplicate: a second checkout opened before the first was paid
    const c1 = await s.svc.checkout(A, 'paint_verdant');
    const c2 = await s.svc.checkout(A, 'paint_verdant');
    if (!c1.ok || !c2.ok) throw new Error('checkout');
    for (const c of [c1, c2]) {
      const p = await s.mock.pay(c.value.session);
      await s.svc.webhook('mock', p.raw, p.headers);
    }
    expect(s.io.audited.filter((a) => a.kind === 'store_duplicate')).toHaveLength(1);
    expect((await ent(s, A)).receipts.filter((r) => r.key === 'paint_verdant').map((r) => r.s).sort()).toEqual(['duplicate', 'granted']);
  });

  it('the Starward Guild: membership, the monthly paint, renewal, cancel, expiry', async () => {
    const s = setup();
    const g = await buy(s, A, 'guild');
    let v = await ent(s, A);
    expect(v.guild).toMatchObject({ active: true, status: 'active', renews: true, kept: ['2027-01'] });
    expect(v.own['title_guild']).toBe('guild');
    expect(v.own[guildPaint('2027-01')]).toBe('guild');
    expect(v.perks).toMatchObject({ research: 0.1, pages: 160 });
    expect(await s.svc.checkout(A, 'guild')).toMatchObject({ ok: false, status: 409 });
    // a month later it renews: February's paint
    s.io.clock.t = T + 30 * 86400;
    const rn = await s.mock.renew(g.sub!);
    await s.svc.webhook('mock', rn.raw, rn.headers);
    v = await ent(s, A);
    expect(v.guild.kept).toEqual(['2027-01', '2027-02']);
    expect(v.own[guildPaint('2027-02')]).toBe('guild');
    // cancelled: runs to the end of the paid month; expired: the title and perks go, the paints stay
    const cn = await s.mock.cancel(g.sub!);
    await s.svc.webhook('mock', cn.raw, cn.headers);
    expect((await ent(s, A)).guild).toMatchObject({ active: true, status: 'cancelled', renews: false });
    s.io.clock.t = T + 61 * 86400;
    const ex = await s.mock.expire(g.sub!);
    await s.svc.webhook('mock', ex.raw, ex.headers);
    v = await ent(s, A);
    expect(v.guild.active).toBe(false);
    expect(v.own['title_guild']).toBeUndefined();
    expect(v.own[guildPaint('2027-02')]).toBe('guild');
    expect(v.perks).toMatchObject({ research: 0, pages: 60 });
  });

  it('test-mode events are ignored unless the service allows them (production)', async () => {
    const s = setup({ allowTest: false });
    const c = await s.svc.checkout(A, 'haversack');
    if (!c.ok) throw new Error(c.error);
    const pay = await s.mock.pay(c.value.session);
    expect((await s.svc.webhook('mock', pay.raw, pay.headers)).applied).toBe(0);
    expect((await ent(s, A)).passes).toEqual([]);
  });

  it('storage down: a webhook answers 500 (the provider retries) and applies once when it comes back', async () => {
    const s = setup();
    const c = await s.svc.checkout(A, 'haversack');
    if (!c.ok) throw new Error(c.error);
    const pay = await s.mock.pay(c.value.session);
    s.io.fail['update'] = 1;
    expect((await s.svc.webhook('mock', pay.raw, pay.headers)).status).toBe(500);
    expect((await s.svc.webhook('mock', pay.raw, pay.headers)).status).toBe(200);
    expect((await s.svc.webhook('mock', pay.raw, pay.headers)).applied).toBe(0);
    expect((await ent(s, A)).passes).toEqual(['haversack']);
  });

  it('restore answers the account\'s purchases from the store (a new device gets them back)', async () => {
    const s = setup();
    await buy(s, A, 'logbook_plus');
    const r = await s.svc.restore(A);
    if (!r.ok) throw new Error(r.error);
    expect(r.value.passes).toEqual(['logbook_plus']);
    expect(r.value.perks.pages).toBe(250);
  });

  it('caps open checkouts per account', async () => {
    const s = setup();
    for (let i = 0; i < 5; i++) expect((await s.svc.checkout(A, 'paint_solar')).ok).toBe(true);
    expect(await s.svc.checkout(A, 'paint_solar')).toMatchObject({ ok: false, status: 429 });
    s.io.clock.t = T + 3601;
    expect((await s.svc.checkout(A, 'paint_solar')).ok).toBe(true);
  });
});

describe('the HTTP surface (127.0.0.1)', () => {
  let server: Server;
  let port = 0;
  const s = setup();
  beforeAll(async () => {
    const handle = createStoreHandler({ service: s.svc, auth: (t) => (t === 'tok-a' ? A : undefined) });
    server = createServer((req, res) => {
      void handle(req, res).then((mine) => {
        if (!mine) {
          res.writeHead(404);
          res.end();
        }
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(async () => {
    await new Promise<void>((r) => server.close(() => r()));
  });

  const call = (method: string, path: string, body?: string, headers: Record<string, string> = {}) =>
    new Promise<{ status: number; json: { ok: boolean; value?: unknown; error?: string } }>((resolve, reject) => {
      const req = request({ host: '127.0.0.1', port, method, path, headers: { 'content-type': 'application/json', ...headers } }, (res) => {
        let d = '';
        res.on('data', (c: Buffer) => (d += c.toString('utf8')));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, json: JSON.parse(d || '{}') as { ok: boolean } }));
      });
      req.on('error', reject);
      if (body !== undefined) req.write(body);
      req.end();
    });

  it('catalogue, auth, checkout, the raw-body webhook, entitlements, restore', async () => {
    expect((await call('GET', '/v1/store/catalogue')).json.ok).toBe(true);
    expect((await call('POST', '/v1/store/entitlements', '{}')).status).toBe(401);
    const c = await call('POST', '/v1/store/checkout', JSON.stringify({ key: 'trail_aurora' }), { authorization: 'Bearer tok-a' });
    expect(c.status).toBe(200);
    const session = (c.json.value as { session: string }).session;
    const pay = await s.mock.pay(session);
    expect((await call('POST', '/v1/store/webhook/mock', pay.raw, { 'x-mock-signature': '00' })).status).toBe(401);
    expect((await call('POST', '/v1/store/webhook/mock', pay.raw, pay.headers)).status).toBe(200);
    const e = await call('POST', '/v1/store/entitlements', '{}', { authorization: 'Bearer tok-a' });
    expect((e.json.value as { own: Record<string, string> }).own['trail_aurora']).toBe('store');
    expect((await call('POST', '/v1/store/restore', '{}', { authorization: 'Bearer tok-a' })).status).toBe(200);
    expect((await call('POST', '/v1/store/nope', '{}', { authorization: 'Bearer tok-a' })).status).toBe(404);
  });

  it("the game's remote backend speaks this API", async () => {
    const f = (async (url: string | URL | Request, init?: RequestInit) => {
      const u = new URL(String(url));
      const r = await call(init?.method ?? 'GET', u.pathname, init?.body as string | undefined, init?.headers as Record<string, string>);
      return { status: r.status, json: async () => r.json } as Response;
    }) as typeof fetch;
    const b = remoteBackend(`http://127.0.0.1:${port}`, 'tok-a', f);
    const cat = await b.catalogue();
    expect(cat.ok && cat.value.provider).toBe('mock');
    const e = await b.entitlements();
    expect(e.ok && e.value.own['trail_aurora']).toBe('store');
    const bad = remoteBackend(`http://127.0.0.1:${port}`, 'wrong', f);
    expect(await bad.entitlements()).toMatchObject({ ok: false, status: 401 });
  });
});

describe('Lemon Squeezy (DRAFT) against a fake fetch', () => {
  const WH = 'whsec-test-0123456789abcdef';
  const variants = { haversack: '111', founders_pack: '222', guild: '333' };
  const fake = () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const f = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {} });
      if (String(url).endsWith('/checkouts')) {
        return { ok: true, status: 201, json: async () => ({ data: { id: 'c1', attributes: { url: 'https://example.lemonsqueezy.com/checkout/custom/abc' } } }) } as Response;
      }
      if (String(url).includes('/orders/')) {
        return { ok: true, status: 200, json: async () => ({ data: { id: '9001', attributes: { status: 'refunded', refunded: true, first_order_item: { variant_id: 111 } } } }) } as Response;
      }
      if (String(url).includes('/subscriptions/')) {
        return { ok: true, status: 200, json: async () => ({ data: { id: '77', attributes: { status: 'expired', variant_id: 333, ends_at: '2027-02-01T00:00:00Z', updated_at: '2027-02-01T00:00:05Z' } } }) } as Response;
      }
      return { ok: false, status: 404, json: async () => ({}) } as Response;
    }) as typeof fetch;
    return { calls, f };
  };
  const ls = (f: typeof fetch) => new LemonSqueezyProvider({ apiKey: 'test-key', storeId: '42', webhookSecret: WH, variants, testMode: true, redirectUrl: 'https://example.invalid/thanks', fetch: f });
  const sign = (raw: string) => createHmac('sha256', WH).update(raw).digest('hex');

  it('never exists without configuration; the env names are listed, never their values', () => {
    expect(() => new LemonSqueezyProvider({ apiKey: '', storeId: '', webhookSecret: '', variants: {}, testMode: false })).toThrow(/not configured/);
    expect(storeConfig({}).provider).toBeUndefined();
    expect(storeConfig({}).missing).toEqual(['STORE_PROVIDER']);
    const partial = storeConfig({ STORE_PROVIDER: 'lemonsqueezy', LEMONSQUEEZY_API_KEY: 'k' });
    expect(partial.provider).toBeUndefined();
    expect(partial.missing).toContain('LEMONSQUEEZY_WEBHOOK_SECRET');
    expect(JSON.stringify(partial)).not.toContain('"k"');
    // the committed variant map is empty until the owner creates the products
    expect(LS_VARIANTS).toEqual({});
    expect(storeConfig({ STORE_PROVIDER: 'lemonsqueezy', LEMONSQUEEZY_API_KEY: 'k', LEMONSQUEEZY_STORE_ID: '1', LEMONSQUEEZY_WEBHOOK_SECRET: WH }).provider).toBeUndefined();
    expect(ENV_NAMES).toContain('LEMONSQUEEZY_WEBHOOK_SECRET');
  });

  it('Web Crypto HMAC matches Node\'s, and the compare is strict', async () => {
    const raw = '{"meta":{"event_name":"order_created"}}';
    expect(await hmacHex(WH, raw)).toBe(sign(raw));
    expect(hexEqual(sign(raw), sign(raw).toUpperCase())).toBe(true);
    expect(hexEqual(sign(raw), sign(raw).slice(1))).toBe(false);
    expect(hexEqual('', '')).toBe(false);
  });

  it('builds the checkout it would send: one variant, our session id as the only custom data, test mode', async () => {
    const { calls, f } = fake();
    const p = ls(f);
    expect(p.sellable('haversack')).toBe(true);
    expect(p.sellable('paint_ember')).toBe(false); // not mapped
    expect(p.sellable('season_pass')).toBe(false);
    const r = await p.createCheckout({ session: 'abc123', product: productByKey.get('haversack')!, expires: T + 3600 });
    expect(r.url).toMatch(/^https:\/\//);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(`${LS_API}/checkouts`);
    expect((calls[0]!.init.headers as Record<string, string>).authorization).toBe('Bearer test-key');
    const body = JSON.parse(String(calls[0]!.init.body)) as { data: { attributes: Record<string, unknown>; relationships: Record<string, { data: { id: string } }> } };
    expect(body.data.attributes.checkout_data).toEqual({ custom: { session: 'abc123' } });
    expect(body.data.attributes.test_mode).toBe(true);
    expect(body.data.relationships.variant!.data.id).toBe('111');
    expect(body.data.relationships.store!.data.id).toBe('42');
  });

  it('verifies X-Signature over the raw body and maps orders, refunds and subscriptions', async () => {
    const p = ls(fake().f);
    const order = JSON.stringify({
      meta: { event_name: 'order_created', custom_data: { session: 'abc123' }, test_mode: true },
      data: { type: 'orders', id: '9001', attributes: { status: 'paid', created_at: '2027-01-15T08:00:00Z', first_order_item: { variant_id: 111 } } },
    });
    expect(await p.verifyWebhook(order, { 'x-signature': 'deadbeef' })).toBeUndefined();
    expect(await p.verifyWebhook(order, {})).toBeUndefined();
    expect(await p.verifyWebhook(order, { 'X-Signature': sign(order) })).toEqual([
      { kind: 'paid', receipt: 'ls:o:9001', key: 'haversack', session: 'abc123', at: T, test: true },
    ]);
    expect(p.mapEvent('order_refunded', { id: '9001', attributes: { status: 'partial_refund' } })).toMatchObject([{ kind: 'refunded', partial: true }]);
    expect(p.mapEvent('order_created', { id: '1', attributes: { status: 'pending' } })).toEqual([{ kind: 'ignored', name: 'order_created:pending' }]);
    expect(p.mapEvent('subscription_cancelled', { id: '77', attributes: { status: 'cancelled', variant_id: 333, renews_at: '2027-02-15T08:00:00Z', ends_at: '2027-02-15T08:00:00Z', updated_at: '2027-01-20T00:00:00Z' } }, { custom_data: { session: 's1' } }))
      .toEqual([{ kind: 'sub', sub: 'ls:s:77', key: 'guild', session: 's1', status: 'cancelled', until: T + 31 * 86400, renews: false, at: Date.parse('2027-01-20T00:00:00Z') / 1000, test: false }]);
    expect(p.mapEvent('subscription_payment_success', { id: '5', attributes: { status: 'paid', subscription_id: 77, created_at: '2027-01-15T08:00:00Z' } }))
      .toEqual([{ kind: 'sub_paid', receipt: 'ls:i:5', sub: 'ls:s:77', at: T, test: false }]);
    expect(p.mapEvent('license_key_created', { id: '1', attributes: {} })).toEqual([{ kind: 'ignored', name: 'license_key_created' }]);
  });

  it('the service runs end to end on it (webhooks signed like Lemon Squeezy\'s) and restore re-checks with it', async () => {
    const { calls, f } = fake();
    const io = memIo(T);
    const svc = new StoreService({ io, secret: SECRET, provider: ls(f), allowTest: true });
    const c = await svc.checkout(A, 'haversack');
    if (!c.ok) throw new Error(c.error);
    const raw = JSON.stringify({
      meta: { event_name: 'order_created', custom_data: { session: c.value.session }, test_mode: true },
      data: { type: 'orders', id: '9001', attributes: { status: 'paid', created_at: '2027-01-15T08:00:00Z', first_order_item: { variant_id: 111 } } },
    });
    expect((await svc.webhook('lemonsqueezy', raw, { 'x-signature': sign(raw) })).applied).toBe(1);
    expect((await svc.webhook('mock', raw, { 'x-signature': sign(raw) })).status).toBe(404);
    const e = await svc.entitlements(A);
    expect(e.ok && e.value.passes).toEqual(['haversack']);
    // the refund webhook was missed: restore asks Lemon Squeezy for the order and takes the Haversack back
    const r = await svc.restore(A);
    expect(calls.some((x) => x.url === `${LS_API}/orders/9001` && x.init.method === 'GET')).toBe(true);
    expect(r.ok && r.value.passes).toEqual([]);
  });
});
