// Where the game finds the Versus service (browser and desktop): the local node for development and two-player tests
// (?versus=http://127.0.0.1:8790&vsuser=Name, or the Versus window's "Local node" form, kept in localStorage), or
// Zenith.net once the service is deployed (ZENITH_VERSUS_URL) AND the launcher passed a short-lived token
// (docs/ZENITH_VERSUS.md "Auth"): both are needed, either one alone keeps Versus off. The token is kept fresh by
// src/net/zenithtoken.ts (shared with the store).
import { httpTransport, VersusClient } from '../net/versus';
import { zenithToken } from '../net/zenithtoken';
import type { DesktopApi } from '../platform/types';
import { VersusLink, type LinkHost } from './versus';

/** The Zenith.net Versus API base, set by the lead at deploy time (docs/ZENITH_VERSUS.md "Deploy"). Empty = off. */
export const ZENITH_VERSUS_URL = '';

const DEV_KEY = 'rc-factory:versus:dev';

export interface VersusEnv {
  url: string;
  user: string;
  /** a bearer token (production: from the launcher); dev nodes mint one from the name */
  token?: string;
  dev: boolean;
}

function devSaved(): VersusEnv | undefined {
  try {
    const raw = localStorage.getItem(DEV_KEY);
    if (!raw) return undefined;
    const o = JSON.parse(raw) as { url?: string; user?: string };
    if (typeof o.url === 'string' && typeof o.user === 'string' && isLocal(o.url)) return { url: o.url, user: o.user, dev: true };
  } catch {
    /* ignore */
  }
  return undefined;
}

/** Only loopback URLs for a dev node (never send a dev name to some other host). */
export function isLocal(url: string): boolean {
  return /^http:\/\/(127\.0\.0\.1|localhost)(:\d{2,5})?\/?$/.test(url.trim());
}

export function versusEnv(): VersusEnv | undefined {
  if (typeof location !== 'undefined') {
    const q = new URLSearchParams(location.search);
    const url = q.get('versus');
    const user = q.get('vsuser');
    if (url && user && isLocal(url)) return { url, user, dev: true };
  }
  const saved = devSaved();
  if (saved) return saved;
  const z = (globalThis as { rcDesktop?: DesktopApi }).rcDesktop?.zenith;
  const tok = (z as { token?: string } | undefined)?.token;
  if (ZENITH_VERSUS_URL && z?.user && tok) return { url: ZENITH_VERSUS_URL, user: z.user.name, token: tok, dev: false };
  return undefined;
}

export function saveDevNode(url: string, user: string): boolean {
  if (!isLocal(url) || !user.trim()) return false;
  try {
    localStorage.setItem(DEV_KEY, JSON.stringify({ url: url.trim(), user: user.trim().slice(0, 24) }));
  } catch {
    return false;
  }
  return true;
}

export function forgetDevNode(): void {
  try {
    localStorage.removeItem(DEV_KEY);
  } catch {
    /* ignore */
  }
}

/** Makes the link (a dev node mints its token from the name) and signs in. */
export async function createLink(host: LinkHost, env: VersusEnv): Promise<VersusLink> {
  let token = env.token ?? '';
  if (!token && env.dev) {
    try {
      const r = await fetch(`${env.url.replace(/\/+$/, '')}/v1/versus/dev/token`, { method: 'POST', body: JSON.stringify({ user: env.user }) });
      const j = (await r.json()) as { ok: boolean; value?: { token: string } };
      if (j.ok && j.value) token = j.value.token;
    } catch {
      /* the link shows the error */
    }
  }
  // production: read the shared holder on every request, so a refreshed (or launcher-pushed) token is used at once
  const zt = env.dev ? undefined : zenithToken(env.url);
  const client = new VersusClient(httpTransport(env.url, () => zt?.get() ?? token));
  const link = new VersusLink(host, { client, name: env.user, where: env.dev ? `Local node ${env.url}` : 'Zenith.net' });
  await link.connect();
  return link;
}
