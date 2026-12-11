// The store's HTTP surface (Node's http types only, like server/zenith-versus/http.ts; the Zenith.net deploy wraps the
// same handler in its API routes: docs/STORE.md "API"):
//   GET  /v1/store/health
//   GET  /v1/store/catalogue                      products on sale, prices, whether purchases are available
//   POST /v1/store/checkout      { key }          (Bearer) -> { session, url, expires, provider }
//   POST /v1/store/entitlements  {}               (Bearer) -> EntView
//   POST /v1/store/restore       {}               (Bearer) -> EntView (re-checked with the provider first)
//   POST /v1/store/webhook/<provider>             the provider's signed webhook (raw body; no Bearer)
// Answers { ok: true, value } or { ok: false, error }; the webhook answers 200 / 401 / 404 / 500 (500 = retry later).
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { StoreAccount, StoreService } from './service';

export interface StoreHandlerOpts {
  service: StoreService;
  /** resolves a bearer token to an account (production: the Zenith.net account token, as Versus) */
  auth: (token: string) => StoreAccount | undefined | Promise<StoreAccount | undefined>;
  /** origins the game is served from (CORS); the desktop app sends Origin 'null' or app://rc */
  origins?: string[];
  /** a local dev node: CORS for any loopback origin */
  dev?: boolean;
}

/** Webhook bodies are small; anything bigger is refused before it is read in full. */
const WEBHOOK_MAX = 256 * 1024;

async function readRaw(req: IncomingMessage, limit: number): Promise<string> {
  const chunks: Buffer[] = [];
  let n = 0;
  for await (const c of req) {
    const b = c as Buffer;
    n += b.length;
    if (n > limit) throw new Error('too large');
    chunks.push(b);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function send(res: ServerResponse, status: number, body: unknown, origin?: string): void {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...(origin ? { 'access-control-allow-origin': origin, vary: 'origin' } : {}),
  });
  res.end(JSON.stringify(body));
}

function headersOf(req: IncomingMessage): Record<string, string | undefined> {
  const h: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(req.headers)) h[k.toLowerCase()] = Array.isArray(v) ? v.join(',') : v;
  return h;
}

/** Handles one request; returns false when the path is not ours. */
export function createStoreHandler(o: StoreHandlerOpts): (req: IncomingMessage, res: ServerResponse) => Promise<boolean> {
  return async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://local');
    if (!url.pathname.startsWith('/v1/store')) return false;
    const route = url.pathname.replace(/^\/v1\/store\/?/, '');
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
    const devOk = o.dev && origin && /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin);
    const allow = origin && !route.startsWith('webhook/') && (devOk || o.origins?.includes(origin)) ? origin : undefined;
    if (req.method === 'OPTIONS') {
      res.writeHead(204, allow ? { 'access-control-allow-origin': allow, 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'POST, GET' } : {});
      res.end();
      return true;
    }
    const svc = o.service;
    if (req.method === 'GET' && route === 'health') {
      send(res, 200, { ok: true, value: { now: Math.floor(svc.io.now()), provider: svc.provider?.name ?? null } }, allow);
      return true;
    }
    if (req.method === 'GET' && route === 'catalogue') {
      send(res, 200, { ok: true, value: svc.catalogue() }, allow);
      return true;
    }
    if (req.method !== 'POST') {
      send(res, 405, { ok: false, error: 'POST only' }, allow);
      return true;
    }
    if (route.startsWith('webhook/')) {
      let raw: string;
      try {
        raw = await readRaw(req, WEBHOOK_MAX);
      } catch {
        send(res, 413, { ok: false, error: 'Too large' });
        return true;
      }
      const r = await svc.webhook(route.slice('webhook/'.length), raw, headersOf(req));
      send(res, r.status, r.status === 200 ? { ok: true, value: { applied: r.applied } } : { ok: false, error: r.notes[0] ?? 'error' });
      return true;
    }
    if (route !== 'checkout' && route !== 'entitlements' && route !== 'restore') {
      send(res, 404, { ok: false, error: 'Not found' }, allow);
      return true;
    }
    let body: Record<string, unknown> = {};
    try {
      const s = await readRaw(req, 16 * 1024);
      const b = s ? (JSON.parse(s) as unknown) : {};
      if (typeof b === 'object' && b !== null && !Array.isArray(b)) body = b as Record<string, unknown>;
    } catch {
      send(res, 400, { ok: false, error: 'Bad JSON' }, allow);
      return true;
    }
    const auth = String(req.headers.authorization ?? '');
    const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    const acct = token ? await o.auth(token) : undefined;
    if (!acct) {
      send(res, 401, { ok: false, error: 'Sign in to Zenith.net to use the store' }, allow);
      return true;
    }
    const r = route === 'checkout' ? await svc.checkout(acct, body.key) : route === 'restore' ? await svc.restore(acct) : await svc.entitlements(acct);
    if (r.ok) send(res, 200, r, allow);
    else send(res, r.status, { ok: false, error: r.error }, allow);
    return true;
  };
}
