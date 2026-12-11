// Where the game finds the store (browser and desktop):
//   off     no store service configured (today): the Store window shows the catalogue and "Purchases are not
//           available yet"; nothing can be bought
//   mock    ?store=mock on a loopback page only (http://127.0.0.1 or localhost: the dev server, the e2e harness): the
//           real store service runs IN THE PAGE over the in-memory storage with the MockProvider. No money, no network;
//           mock purchases complete in the Store window's mock checkout and go through the same signed-webhook path
//   remote  the Zenith.net store API (STORE_URL, set by the lead at deploy time) with the Zenith.net game token the
//           launcher passes (docs/ZENITH_VERSUS.md "Auth"; kept fresh by src/net/zenithtoken.ts). Both are needed.
// The desktop app never runs the mock: its page is app://rc, not loopback.
import type { DesktopApi } from '../platform/types';

/** The Zenith.net store API base (https), set by the lead at deploy time (docs/STORE.md "Go live"). Empty = off. */
export const STORE_URL = '';

export type StoreEnv =
  | { mode: 'off' }
  | { mode: 'mock' }
  | { mode: 'remote'; url: string; token: string; user: string };

/** True on a page served from this machine's loopback address. */
export function loopbackPage(loc: { protocol: string; hostname: string } | undefined = typeof location !== 'undefined' ? location : undefined): boolean {
  if (!loc || (loc.protocol !== 'http:' && loc.protocol !== 'https:')) return false;
  return loc.hostname === '127.0.0.1' || loc.hostname === 'localhost' || loc.hostname === '[::1]';
}

export function storeEnv(): StoreEnv {
  if (typeof location !== 'undefined' && new URLSearchParams(location.search).get('store') === 'mock' && loopbackPage()) return { mode: 'mock' };
  const z = (globalThis as { rcDesktop?: DesktopApi }).rcDesktop?.zenith;
  const token = (z as { token?: string } | undefined)?.token;
  if (STORE_URL && /^https:\/\//.test(STORE_URL) && z?.user && token) return { mode: 'remote', url: STORE_URL, token, user: z.user.tag };
  return { mode: 'off' };
}
