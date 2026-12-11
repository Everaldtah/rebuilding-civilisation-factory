// The Zenith.net game token, shared by Versus and the store (docs/ZENITH_VERSUS.md "Auth: the launcher token").
// The launcher passes a short-lived token (15 minutes) when it starts the game; this keeps it fresh in memory:
//  - before it expires it asks the site for a new one (POST <site>/api/versus/token/refresh, Bearer = the current
//    token). The site refuses once the chain is 12 hours old or the account is banned or gone;
//  - a token the launcher hands over later (a second launch forwards --zenith-token, desktop main sends rc:zenith)
//    replaces it, which also restarts the 12-hour chain.
// Never logged, never written to disk. Callers read it with get() on every request, so a refresh needs no rewiring.
import type { DesktopApi } from '../platform/types';

/** refresh this long before the token's exp (the site answers refreshAfter = exp - 300) */
const LEAD_S = 300;
/** after a failed refresh, try again this often until the token expires */
const RETRY_S = 30;
const JWT = /^[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}$/;

export const tokenShaped = (t: unknown): t is string => typeof t === 'string' && t.length <= 4096 && JWT.test(t);

/** The token's exp (unix seconds), read without checking the signature (only the site can, and does). */
export function expOf(token: string): number | undefined {
  try {
    const part = token.split('.')[1] ?? '';
    const json = atob(part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '='));
    const exp = (JSON.parse(json) as { exp?: unknown }).exp;
    return typeof exp === 'number' && Number.isFinite(exp) ? exp : undefined;
  } catch {
    return undefined;
  }
}

export interface TokenOpts {
  /** the site's base (https), where /api/versus/token/refresh lives */
  site: string;
  fetchFn?: typeof fetch;
  /** unix seconds */
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (t: unknown) => void;
}

export class ZenithToken {
  private token: string;
  private timer: unknown;
  private inflight: Promise<boolean> | undefined;
  /** the site refused for good (signed out, banned, chain too old): stop asking until the launcher hands a new one */
  private refused = false;
  private readonly f: typeof fetch;
  private readonly now: () => number;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;
  private readonly clearTimer: (t: unknown) => void;

  constructor(token: string, private readonly o: TokenOpts) {
    this.token = token;
    this.f = o.fetchFn ?? ((...a) => fetch(...a));
    this.now = o.now ?? (() => Math.floor(Date.now() / 1000));
    this.setTimer = o.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearTimer = o.clearTimer ?? ((t) => clearTimeout(t as ReturnType<typeof setTimeout>));
    this.schedule();
  }

  get(): string {
    return this.token;
  }

  /** seconds until the token expires (negative once it has) */
  left(): number {
    return (expOf(this.token) ?? 0) - this.now();
  }

  /** a token from the launcher (always wins: it comes from a live launcher session) */
  set(token: string): void {
    if (!tokenShaped(token) || token === this.token) return;
    this.token = token;
    this.refused = false;
    this.schedule();
  }

  /** Ask the site for a new token now. True if the token changed. */
  refresh(): Promise<boolean> {
    if (this.refused) return Promise.resolve(false);
    this.inflight ??= this.doRefresh().finally(() => {
      this.inflight = undefined;
      this.schedule();
    });
    return this.inflight;
  }

  stop(): void {
    if (this.timer !== undefined) this.clearTimer(this.timer);
    this.timer = undefined;
  }

  private async doRefresh(): Promise<boolean> {
    const was = this.token;
    try {
      const r = await this.f(`${this.o.site.replace(/\/+$/, '')}/api/versus/token/refresh`, {
        method: 'POST',
        headers: { authorization: `Bearer ${was}` },
      });
      if (r.status === 401 || r.status === 403) {
        this.refused = this.token === was; // a launcher token that arrived meanwhile is not refused
        return false;
      }
      if (!r.ok) return false;
      const j = (await r.json()) as { token?: unknown };
      if (!tokenShaped(j.token) || this.token !== was) return false;
      this.token = j.token;
      return true;
    } catch {
      return false;
    }
  }

  private schedule(): void {
    this.stop();
    if (this.refused) return;
    const left = this.left();
    if (left <= 0) return; // expired: only a launcher token helps now
    const due = left - LEAD_S;
    const wait = due > 0 ? due : Math.min(RETRY_S, Math.max(1, left - 5));
    this.timer = this.setTimer(() => void this.refresh(), wait * 1000);
  }
}

let shared: ZenithToken | undefined;

/**
 * The game's token holder, or undefined when there is no token (not started by the launcher, or no site configured).
 * `site` = the Zenith.net base the game talks to (ZENITH_VERSUS_URL / STORE_URL, same host).
 */
export function zenithToken(site: string): ZenithToken | undefined {
  if (shared) return shared;
  const d = (globalThis as { rcDesktop?: DesktopApi }).rcDesktop;
  const first = d?.zenith?.token;
  if (!site || !/^https:\/\//.test(site) || !tokenShaped(first)) return undefined;
  shared = new ZenithToken(first, { site });
  d?.onZenithLaunch?.((z) => {
    if (z.token) shared?.set(z.token);
  });
  return shared;
}

/** tests only */
export function resetZenithToken(): void {
  shared?.stop();
  shared = undefined;
}
