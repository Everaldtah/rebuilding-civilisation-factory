// The Versus HTTP surface: POST /v1/versus/<route> with a JSON body and `Authorization: Bearer <token>`, answering
// { ok: true, value } or { ok: false, error }. Used by the local node (tools/versus-local.mjs) and the tests; the
// Zenith.net deploy wraps the same handler in its API routes (docs/ZENITH_VERSUS.md "Deploy"). Node's http types
// only: no framework.
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { GameDb } from '../../src/sim/db';
import { safeEqual } from './hmac';
import type { Io } from './io';
import { keyed, ROUTES, upkeep, vidOf, VersusService, type Account, type AllianceHooks, type Reply } from './versus';

/** live/recv's long-poll reads the raid record again this often (ms) */
const STATUS_MS = 1000;

export interface HandlerOpts {
  io: Io;
  db: GameDb;
  secret: string;
  /** resolves a bearer token to an account (production: the launcher token, docs/ZENITH_VERSUS.md "Auth") */
  auth: (token: string) => Account | undefined | Promise<Account | undefined>;
  alliance?: AllianceHooks;
  filter?: (text: string) => string;
  /** the local node: dev tokens, practice rivals, CORS for any localhost origin */
  dev?: boolean;
  /** live/recv long-poll ceiling (seconds) */
  maxWait?: number;
  /** origins the game is served from in production (CORS): the web build's site, 'null' for the desktop app's file page */
  origins?: string[];
  /** live/recv long-poll re-check interval (ms; default 40 on the local node; production: 250, each check reads Redis) */
  pollMs?: number;
  /** the upkeep route's key (header x-upkeep-key; production: the cron's secret). Unset = no upkeep route. */
  upkeepKey?: string;
}

/** A dev token (the local node only): the user name and account age, signed with the node's secret. */
export function devToken(secret: string, user: string, days = 365): string {
  const u = user.replace(/[^A-Za-z0-9_ -]/g, '').slice(0, 24) || 'Player';
  return `dev.${encodeURIComponent(u)}.${days}.${keyed(secret, `dev:${u}:${days}`)}`;
}

export function devAuth(secret: string): (token: string) => Account | undefined {
  return (token) => {
    const [kind, u, d, sig] = token.split('.');
    if (kind !== 'dev' || !u || !d || !sig) return undefined;
    const user = decodeURIComponent(u);
    if (!safeEqual(keyed(secret, `dev:${user}:${d}`), sig)) return undefined;
    return { uid: `dev:${user.toLowerCase()}`, name: user, ageDays: Number(d) || 0 };
  };
}

async function readBody(req: IncomingMessage, limit = 2_000_000): Promise<unknown> {
  const chunks: Buffer[] = [];
  let n = 0;
  for await (const c of req) {
    const b = c as Buffer;
    n += b.length;
    if (n > limit) throw new Error('too large');
    chunks.push(b);
  }
  const s = Buffer.concat(chunks).toString('utf8');
  return s ? (JSON.parse(s) as unknown) : {};
}

function send(res: ServerResponse, status: number, body: unknown, origin?: string): void {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...(origin ? { 'access-control-allow-origin': origin, vary: 'origin' } : {}),
  });
  res.end(data);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Handles one request; returns false when the path is not ours. */
export function createVersusHandler(o: HandlerOpts): (req: IncomingMessage, res: ServerResponse) => Promise<boolean> {
  return async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://local');
    if (!url.pathname.startsWith('/v1/versus')) return false;
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
    // the game runs from a local file (Electron) or a localhost dev server; production allows the Zenith.net origins
    const devOk = o.dev && origin && (/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin) || origin === 'null');
    const allow = origin && (devOk || o.origins?.includes(origin)) ? origin : undefined;
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        ...(allow ? { 'access-control-allow-origin': allow, 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'POST, GET' } : {}),
      });
      res.end();
      return true;
    }
    const route = url.pathname.replace(/^\/v1\/versus\/?/, '');
    if (req.method === 'GET' && route === 'health') {
      send(res, 200, { ok: true, value: { now: Math.floor(o.io.now()), dev: o.dev === true } }, allow);
      return true;
    }
    if (req.method !== 'POST') {
      send(res, 405, { ok: false, error: 'POST only' }, allow);
      return true;
    }
    let body: Record<string, unknown>;
    try {
      const b = await readBody(req);
      body = (typeof b === 'object' && b !== null && !Array.isArray(b) ? b : {}) as Record<string, unknown>;
    } catch {
      send(res, 400, { ok: false, error: 'Bad JSON' }, allow);
      return true;
    }
    if (route === 'dev/token') {
      if (!o.dev) {
        send(res, 404, { ok: false, error: 'Not found' }, allow);
        return true;
      }
      const user = typeof body.user === 'string' ? body.user : 'Player';
      const days = typeof body.days === 'number' ? body.days : 365;
      send(res, 200, { ok: true, value: { token: devToken(o.secret, user, days) } }, allow);
      return true;
    }
    if (route === 'upkeep') {
      if (!o.upkeepKey || req.headers['x-upkeep-key'] !== o.upkeepKey) {
        send(res, 404, { ok: false, error: 'Not found' }, allow);
        return true;
      }
      const r = await upkeep({ io: o.io, db: o.db, secret: o.secret, owner: 'upkeep', ...(o.alliance ? { alliance: o.alliance } : {}) });
      send(res, 200, { ok: true, value: r }, allow);
      return true;
    }
    const h = ROUTES[route];
    if (!h && !(o.dev && route === 'dev/unshield')) {
      send(res, 404, { ok: false, error: 'Not found' }, allow);
      return true;
    }
    const auth = String(req.headers.authorization ?? '');
    const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    const account = token ? await o.auth(token) : undefined;
    if (!account) {
      send(res, 401, { ok: false, error: 'Sign in to Zenith.net to play Versus' }, allow);
      return true;
    }
    if (route === 'dev/unshield') {
      // the local node only: drop my shields (two-player tests can't wait out the 72-hour new-player shield)
      if (!o.dev) {
        send(res, 404, { ok: false, error: 'Not found' }, allow);
        return true;
      }
      const vid = vidOf(o.secret, account.uid);
      await o.io.update(`l_${vid}`, (d) => (d && typeof d === 'object' ? { ...(d as object), shieldUntil: 0, newUntil: 0 } : undefined));
      send(res, 200, { ok: true, value: { vid } }, allow);
      return true;
    }
    const svc = new VersusService({ io: o.io, db: o.db, secret: o.secret, account, ...(o.alliance ? { alliance: o.alliance } : {}),
      ...(o.filter ? { filter: o.filter } : {}), ...(o.dev ? { dev: true } : {}) });
    let r: Reply;
    try {
      r = await h!(svc, body);
      // live/recv: a long-poll (wait seconds) while nothing is there
      const wait = Math.min(Number(body.wait) || 0, o.maxWait ?? 20);
      if (route === 'live/recv' && wait > 0 && r.ok && (r.value as { msgs: unknown[] }).msgs.length === 0) {
        const end = Date.now() + wait * 1000;
        const every = o.pollMs ?? 40;
        let checked = Date.now();
        while (Date.now() < end) {
          await sleep(every);
          // the messages every time; the raid's status (a database read) once a second
          const full = Date.now() - checked >= STATUS_MS;
          if (full) checked = Date.now();
          r = full ? await h!(svc, body) : await svc.liveRecvMore();
          if (!r.ok || (r.value as { msgs: unknown[]; status: string }).msgs.length > 0 || (r.value as { status: string }).status === 'done') break;
        }
      }
    } catch (e) {
      send(res, 500, { ok: false, error: `Server error: ${String((e as Error)?.message ?? e).slice(0, 200)}` }, allow);
      return true;
    }
    if (r.ok) send(res, 200, r, allow);
    else send(res, r.status ?? 400, { ok: false, error: r.error }, allow);
    return true;
  };
}
