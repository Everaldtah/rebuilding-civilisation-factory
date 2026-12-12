// pgio.ts (the production Io): the Redis command layer and its two transports. Production talks to Upstash over its
// REST API; the staging copy talks to a plain Redis server over TCP. Only the TCP path ran end to end on staging, so
// these tests pin the REST transport's request shape to Upstash's documented API
// (https://upstash.com/docs/redis/features/restapi: POST <url> with the command as a JSON array, POST <url>/pipeline
// with an array of commands, Authorization: Bearer <token>, answers { result } | { error }) and check that both
// transports receive exactly the same commands from the one command layer.
import { describe, expect, it } from 'vitest';
import { pgIo, sendCommandTransport, upstashRest, type RedisCmd, type RedisTransport } from '../server/zenith-versus/pgio';

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

/** A fetch that records each call and answers with `reply(call)` (a JSON body, or a status + body). */
function fakeFetch(reply: (c: Call) => unknown | { status: number; json: unknown }): { fetch: typeof fetch; calls: Call[] } {
  const calls: Call[] = [];
  const f = (async (input: string | URL | Request, init?: RequestInit) => {
    const c: Call = {
      url: String(input),
      method: init?.method ?? 'GET',
      headers: Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v])),
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    };
    calls.push(c);
    const r = reply(c);
    const withStatus = r && typeof r === 'object' && 'status' in (r as object) && 'json' in (r as object) ? (r as { status: number; json: unknown }) : { status: 200, json: r };
    return new Response(JSON.stringify(withStatus.json), { status: withStatus.status, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return { fetch: f, calls };
}

const URL0 = 'https://example-123.upstash.io';
const TOKEN = 'tok_test';

describe('upstashRest: the request shape (Upstash REST API)', () => {
  it('a command is POST <url> with the command as a JSON array and the bearer token', async () => {
    const { fetch, calls } = fakeFetch(() => ({ result: 'OK' }));
    const t = upstashRest(`${URL0}/`, TOKEN, fetch);
    expect(await t.cmd(['SET', 'k', 'v', 'EX', 30])).toEqual([true, 'OK']);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toEqual({
      url: URL0, // trailing slash dropped, no path
      method: 'POST',
      headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
      body: ['SET', 'k', 'v', 'EX', 30],
    });
  });

  it('a pipeline is POST <url>/pipeline with an array of commands; results come back in order', async () => {
    const { fetch, calls } = fakeFetch(() => [{ result: 1 }, { result: 1 }]);
    const t = upstashRest(URL0, TOKEN, fetch);
    expect(await t.pipe([['RPUSH', 'q', 'a'], ['EXPIRE', 'q', 60]])).toEqual([true, [1, 1]]);
    expect(calls[0]!.url).toBe(`${URL0}/pipeline`);
    expect(calls[0]!.method).toBe('POST');
    expect(calls[0]!.headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect(calls[0]!.body).toEqual([['RPUSH', 'q', 'a'], ['EXPIRE', 'q', 60]]);
  });

  it('errors are ok = false, never thrown: { error }, an error inside a pipeline, HTTP errors, network errors', async () => {
    expect(await upstashRest(URL0, TOKEN, fakeFetch(() => ({ error: 'ERR wrong type' })).fetch).cmd(['GET', 'k'])).toEqual([false, undefined]);
    expect(await upstashRest(URL0, TOKEN, fakeFetch(() => ({ status: 401, json: { error: 'Unauthorized' } })).fetch).cmd(['GET', 'k'])).toEqual([false, undefined]);
    expect(await upstashRest(URL0, TOKEN, fakeFetch(() => [{ result: 1 }, { error: 'ERR' }]).fetch).pipe([['INCR', 'a'], ['INCR', 'b']])).toEqual([false, []]);
    expect(await upstashRest(URL0, TOKEN, fakeFetch(() => [{ result: 1 }]).fetch).pipe([['INCR', 'a'], ['INCR', 'b']])).toEqual([false, []]);
    const boom = (async () => {
      throw new Error('offline');
    }) as unknown as typeof fetch;
    expect(await upstashRest(URL0, TOKEN, boom).cmd(['GET', 'k'])).toEqual([false, undefined]);
    expect(await upstashRest(URL0, TOKEN, boom).pipe([['GET', 'k']])).toEqual([false, []]);
  });

  it('a null result (missing key) is ok with undefined/null, not a failure', async () => {
    expect(await upstashRest(URL0, TOKEN, fakeFetch(() => ({ result: null })).fetch).cmd(['GET', 'nope'])).toEqual([true, null]);
  });
});

describe('sendCommandTransport (TCP clients such as node-redis)', () => {
  it('sends every argument as a string and pipelines by issuing the commands together', async () => {
    const sent: string[][] = [];
    const t = sendCommandTransport(async (args) => {
      sent.push(args);
      return args[0] === 'GET' ? null : 1;
    });
    expect(await t.cmd(['EXPIRE', 'k', 30])).toEqual([true, 1]);
    expect(await t.pipe([['GET', 'a'], ['ZADD', 'z', 0, 'm']])).toEqual([true, [null, 1]]);
    expect(sent).toEqual([['EXPIRE', 'k', '30'], ['GET', 'a'], ['ZADD', 'z', '0', 'm']]);
  });

  it('a rejected command is ok = false (cmd) and fails the whole pipeline', async () => {
    const t = sendCommandTransport(async (args) => {
      if (args[1] === 'bad') throw new Error('WRONGTYPE');
      return 'OK';
    });
    expect(await t.cmd(['GET', 'bad'])).toEqual([false, undefined]);
    expect(await t.pipe([['GET', 'ok'], ['GET', 'bad']])).toEqual([false, []]);
  });
});

/** A tiny in-memory Redis that understands what pgIo sends (enough to compare the two transports). */
function miniRedis(): (c: RedisCmd) => unknown {
  const kv = new Map<string, string>();
  const z = new Map<string, Map<string, number>>();
  const h = new Map<string, Map<string, string>>();
  const l = new Map<string, string[]>();
  return (c) => {
    const [op, ...a] = c.map(String);
    switch (op) {
      case 'GET':
        return kv.get(a[0]!) ?? null;
      case 'EVAL': {
        // the three scripts pgio uses: CAS (5 args), LOCK / UNLOCK (by their bodies)
        const [script, , key, x, y] = a;
        const cur = kv.get(key!);
        if (script!.includes("ARGV[3]")) {
          if ((cur ?? '') !== x) return 0;
          if (y === '') kv.delete(key!);
          else kv.set(key!, y!);
          return 1;
        }
        if (script!.startsWith('if redis.call')) {
          if (cur === x) kv.delete(key!);
          return cur === x ? 1 : 0;
        }
        if (cur === x || cur === undefined) {
          kv.set(key!, x!);
          return 1;
        }
        return 0;
      }
      case 'ZADD':
        (z.get(a[0]!) ?? z.set(a[0]!, new Map()).get(a[0]!)!).set(a[2]!, Number(a[1]));
        return 1;
      case 'HSET':
        (h.get(a[0]!) ?? h.set(a[0]!, new Map()).get(a[0]!)!).set(a[1]!, a[2]!);
        return 1;
      case 'RPUSH': {
        const q = l.get(a[0]!) ?? l.set(a[0]!, []).get(a[0]!)!;
        q.push(...a.slice(1));
        return q.length;
      }
      case 'LRANGE':
        return (l.get(a[0]!) ?? []).slice(Number(a[1]));
      case 'EXPIRE':
        return 1;
      default:
        return null;
    }
  };
}

/** Runs the same pgIo operations over a transport and returns the commands it saw. */
async function drive(t: RedisTransport): Promise<void> {
  const sb = fakeFetch(() => []);
  const io = pgIo({ supabaseUrl: 'https://db.example', serviceKey: 'k', redis: t, fetch: sb.fetch, now: () => 1000 });
  expect(await io.mupdate('w1:r1', () => ({ n: 1 }), 60)).toBe(true);
  expect(await io.mget('w1:r1')).toEqual([true, { n: 1 }]);
  expect(await io.lock('war', 'me', 30)).toBe(true);
  expect(await io.lock('war', 'you', 30)).toBe(false);
  await io.unlock('war', 'me');
  expect(await io.qpush('lv:r1:h', [{ i: 0 }, { i: 1 }], 120)).toBe(2);
  expect(await io.qpush('lv:r1:h', [{ i: 2 }], 120)).toBe(3);
  expect(await io.qread('lv:r1:h', 1)).toEqual([true, [{ i: 1 }, { i: 2 }]]);
  expect(await io.dirPut('vs', 'v1', 50, { name: 'A' }, 600)).toBe(true);
}

describe('one command layer, two transports', () => {
  it('pgIo sends the same commands through Upstash REST and through a TCP client', async () => {
    const r1 = miniRedis();
    const rest = fakeFetch((c) => (c.url.endsWith('/pipeline') ? (c.body as RedisCmd[]).map((x) => ({ result: r1(x) })) : { result: r1(c.body as RedisCmd) }));
    await drive(upstashRest(URL0, TOKEN, rest.fetch));
    const restCmds = rest.calls.flatMap((c) => (c.url.endsWith('/pipeline') ? (c.body as RedisCmd[]) : [c.body as RedisCmd]));

    const r2 = miniRedis();
    const tcpCmds: string[][] = [];
    await drive(sendCommandTransport(async (args) => {
      tcpCmds.push(args);
      return r2(args);
    }));

    expect(restCmds.length).toBeGreaterThan(8);
    expect(tcpCmds).toEqual(restCmds.map((c) => c.map(String)));
    // the key prefix and the shapes the service relies on
    expect(restCmds[0]).toEqual(['GET', 'rcvs:m:w1:r1']);
    expect(restCmds[1]![0]).toBe('EVAL');
    expect(restCmds.some((c) => c[0] === 'ZADD' && c[1] === 'rcvs:mk:w1')).toBe(true);
    expect(restCmds.some((c) => c[0] === 'RPUSH' && c[1] === 'rcvs:q:lv:r1:h')).toBe(true);
  });

  it('PostgREST calls carry the service key as apikey and bearer', async () => {
    const sb = fakeFetch((c) => (c.url.includes('/rpc/versus_cas') ? true : [{ doc: { a: 1 }, ver: 3 }]));
    const io = pgIo({ supabaseUrl: 'https://db.example/', serviceKey: 'svc', redis: sendCommandTransport(async () => null), fetch: sb.fetch });
    expect(await io.update('l_v1', (d) => ({ ...(d as object), b: 2 }))).toBe(true);
    expect(sb.calls[0]!.url).toBe('https://db.example/rest/v1/versus_docs?key=eq.l_v1&select=doc,ver');
    expect(sb.calls[0]!.headers.apikey).toBe('svc');
    expect(sb.calls[0]!.headers.authorization).toBe('Bearer svc');
    expect(sb.calls[1]!.url).toBe('https://db.example/rest/v1/rpc/versus_cas');
    expect(sb.calls[1]!.body).toEqual({ p_key: 'l_v1', p_ver: 3, p_doc: { a: 1, b: 2 } });
  });

  it('the live relay costs one command a request: the TTL is set on a new list and then every 64 messages', async () => {
    const cmds: string[][] = [];
    const mini = miniRedis();
    const io = pgIo({ supabaseUrl: 'https://db.example', serviceKey: 'k', fetch: fakeFetch(() => []).fetch, redis: sendCommandTransport(async (args) => {
      cmds.push(args);
      return mini(args);
    }) });
    for (let i = 0; i < 62; i++) await io.qpush('lv:r2:r', [{ i }], 720);
    expect(cmds.filter((c) => c[0] === 'RPUSH')).toHaveLength(62);
    expect(cmds.filter((c) => c[0] === 'EXPIRE')).toEqual([['EXPIRE', 'rcvs:q:lv:r2:r', '720']]);
    // three messages in one request: one push, and 62 -> 65 passes 64
    expect(await io.qpush('lv:r2:r', [{ i: 62 }, { i: 63 }, { i: 64 }], 720)).toBe(65);
    expect(cmds.slice(-2).map((c) => c[0])).toEqual(['RPUSH', 'EXPIRE']);
    expect(cmds).toHaveLength(62 + 1 + 2);
    expect(((await io.qread('lv:r2:r', 0))[1] as { i: number }[]).map((m) => m.i)).toEqual(Array.from({ length: 65 }, (_, i) => i));
    // nothing to push costs nothing
    expect(await io.qpush('lv:r2:r', [], 720)).toBe(0);
    expect(cmds).toHaveLength(62 + 1 + 2 + 1);
  });

  it('refuses to start with no Redis', () => {
    expect(() => pgIo({ supabaseUrl: 'https://db.example', serviceKey: 'k' })).toThrow(/no Redis/);
  });
});

describe('what the service stores', () => {
  it('never the Zenith.net user id: profiles, ledgers and audit rows are keyed by the vid only', async () => {
    const { memIo } = await import('../server/zenith-versus/memio');
    const { VersusService } = await import('../server/zenith-versus/versus');
    const { buildDb } = await import('../src/sim/db');
    const { defaultData } = await import('../src/sim/world');
    const io = memIo();
    const audits: unknown[] = [];
    io.audit = (kind, row) => void audits.push({ kind, row });
    const uid = '5b6f2c1e-8a4d-4c3b-9e2f-0a1b2c3d4e5f';
    const s = new VersusService({ io, db: buildDb(defaultData), secret: 'test-secret', account: { uid, name: 'Ayla', ageDays: 90 } });
    expect((await s.session()).ok).toBe(true);
    io.clock.t += 2;
    expect((await s.sync({ job: 't', on: true, snapshot: { junk: true } })).ok).toBe(true);
    const all = JSON.stringify([io.data, audits]);
    expect(all).toContain('Ayla');
    expect(all).not.toContain(uid);
  });
});
