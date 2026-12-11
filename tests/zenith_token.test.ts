// The shared Zenith.net game token (src/net/zenithtoken.ts): refresh before exp, refusals, launcher hand-overs, and
// that Versus only turns on with both a URL and a token.
import { afterEach, describe, expect, it } from 'vitest';
import { expOf, resetZenithToken, tokenShaped, zenithToken, ZenithToken } from '../src/net/zenithtoken';
import { versusEnv } from '../src/game/versusconfig';

const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (exp: number, n = 0) => `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: 'u', exp, n })}.c2lnbmF0dXJlLXNpZw`;

function rig(first: string, t0 = 1_000_000) {
  const clock = { t: t0 };
  const timers: { fn: () => void; at: number }[] = [];
  const calls: { url: string; auth: string }[] = [];
  let reply: () => Response = () => new Response(JSON.stringify({ token: jwt(clock.t + 900, calls.length) }), { status: 200 });
  const tok = new ZenithToken(first, {
    site: 'https://site.example/',
    now: () => clock.t,
    fetchFn: (async (url: string, init: RequestInit) => {
      calls.push({ url, auth: (init.headers as Record<string, string>).authorization ?? '' });
      return reply();
    }) as unknown as typeof fetch,
    setTimer: (fn, ms) => {
      const t = { fn, at: clock.t + ms / 1000 };
      timers.push(t);
      return t;
    },
    clearTimer: (t) => {
      const i = timers.indexOf(t as (typeof timers)[number]);
      if (i >= 0) timers.splice(i, 1);
    },
  });
  /** move the clock to the next timer and fire it */
  const tick = async () => {
    const t = timers.sort((a, b) => a.at - b.at).shift();
    if (!t) return false;
    clock.t = Math.max(clock.t, t.at);
    t.fn();
    await new Promise((r) => setTimeout(r, 0));
    return true;
  };
  return { tok, clock, timers, calls, tick, setReply: (f: () => Response) => (reply = f) };
}

describe('ZenithToken', () => {
  it('reads exp and shape without trusting the token', () => {
    expect(expOf(jwt(1234))).toBe(1234);
    expect(expOf('nope')).toBeUndefined();
    expect(tokenShaped(jwt(1))).toBe(true);
    expect(tokenShaped('a.b.c')).toBe(false);
  });

  it('refreshes 5 minutes before exp, with the current token as the Bearer, and chains', async () => {
    const first = jwt(1_000_900);
    const r = rig(first);
    expect(r.timers[0]!.at).toBe(1_000_600);
    await r.tick();
    expect(r.calls).toEqual([{ url: 'https://site.example/api/versus/token/refresh', auth: `Bearer ${first}` }]);
    const second = r.tok.get();
    expect(second).not.toBe(first);
    expect(r.timers[0]!.at).toBe(1_000_600 + 600);
    await r.tick();
    expect(r.calls[1]!.auth).toBe(`Bearer ${second}`);
  });

  it('a failed refresh retries until exp; a refusal stops until the launcher hands a new token', async () => {
    const r = rig(jwt(1_000_900));
    r.setReply(() => new Response('{}', { status: 503 }));
    await r.tick();
    expect(r.timers[0]!.at).toBe(1_000_600 + 30);
    r.setReply(() => new Response('{"ok":false}', { status: 401 }));
    await r.tick();
    expect(r.timers).toEqual([]);
    expect(await r.tok.refresh()).toBe(false);
    expect(r.calls.length).toBe(2);
    // the launcher's next hand-over restarts it
    r.tok.set(jwt(r.clock.t + 900, 9));
    expect(r.timers.length).toBe(1);
    r.setReply(() => new Response(JSON.stringify({ token: jwt(r.clock.t + 900, 10) }), { status: 200 }));
    await r.tick();
    expect(expOf(r.tok.get())).toBe(r.clock.t + 900);
  });

  it('ignores junk answers and junk hand-overs; an expired token waits for the launcher', async () => {
    const first = jwt(1_000_900);
    const r = rig(first);
    r.setReply(() => new Response(JSON.stringify({ token: 'not a token' }), { status: 200 }));
    await r.tick();
    expect(r.tok.get()).toBe(first);
    r.tok.set('x');
    expect(r.tok.get()).toBe(first);
    const old = rig(jwt(999_000));
    expect(old.timers).toEqual([]);
  });

  it('one refresh at a time', async () => {
    const r = rig(jwt(1_000_900));
    await Promise.all([r.tok.refresh(), r.tok.refresh(), r.tok.refresh()]);
    expect(r.calls.length).toBe(1);
  });
});

describe('the game turns Versus on only with a URL and a token', () => {
  afterEach(() => {
    delete (globalThis as { rcDesktop?: unknown }).rcDesktop;
    resetZenithToken();
  });
  const desktop = (token?: string) => {
    (globalThis as { rcDesktop?: unknown }).rcDesktop = {
      zenith: { launcher: true, user: { tag: 'Ayla#1234', name: 'Ayla', discriminator: '1234' }, party: null, role: null, ...(token ? { token } : {}) },
      onZenithLaunch: () => () => undefined,
    };
  };
  it('no token or no URL: off', () => {
    desktop();
    expect(versusEnv()).toBeUndefined();
    desktop(jwt(Math.floor(Date.now() / 1000) + 900));
    // ZENITH_VERSUS_URL is empty in the source tree: still off
    expect(versusEnv()).toBeUndefined();
    expect(zenithToken('')).toBeUndefined();
    expect(zenithToken('http://insecure.example')).toBeUndefined();
  });
  it('the holder picks up the launcher token and later hand-overs', () => {
    const first = jwt(Math.floor(Date.now() / 1000) + 900, 1);
    let push: ((z: { token?: string }) => void) | undefined;
    desktop(first);
    (globalThis as unknown as { rcDesktop: { onZenithLaunch: unknown } }).rcDesktop.onZenithLaunch = (cb: typeof push) => ((push = cb), () => undefined);
    const z = zenithToken('https://site.example')!;
    expect(z.get()).toBe(first);
    const next = jwt(Math.floor(Date.now() / 1000) + 900, 2);
    push!({ token: next });
    expect(z.get()).toBe(next);
    expect(zenithToken('https://site.example')).toBe(z);
  });
});
