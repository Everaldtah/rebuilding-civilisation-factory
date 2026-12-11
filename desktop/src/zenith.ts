// Zenith.net launcher arguments (see the Zenith.net repo README, "Play together"):
//   --zenith-user=Name#1234  --zenith-party=<party uuid>:<launch seq>  --zenith-role=host|member  --zenith-launcher=1
// Values are validated against the platform's formats (usernames are letters, digits and _; tags are digits; party
// ids are uuids); anything else is dropped, so the game never sees raw command-line text.
// The account token (docs/ZENITH_VERSUS.md "Auth") comes from the ZENITH_TOKEN environment variable (preferred: not
// visible in process listings) or --zenith-token=<jwt>; it must look like a JWT and is never logged (redactZenith).
import type { ZenithLaunch } from '../../src/platform/types';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function emptyZenith(): ZenithLaunch {
  return { launcher: false, user: null, party: null, role: null };
}

const JWT = /^[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}$/;
const TOKEN_MAX = 4096;

function tokenOk(v: string | undefined): v is string {
  return typeof v === 'string' && v.length <= TOKEN_MAX && JWT.test(v);
}

export function parseZenith(argv: readonly string[], env: Record<string, string | undefined> = {}): ZenithLaunch {
  const z = emptyZenith();
  const fromEnv = env['ZENITH_TOKEN']?.trim();
  if (tokenOk(fromEnv)) z.token = fromEnv;
  for (const a of argv) {
    if (a.startsWith('--zenith-token=')) {
      const v = a.slice('--zenith-token='.length);
      if (!z.token && tokenOk(v)) z.token = v;
      continue;
    }
    const m = /^--zenith-(user|party|role|launcher)=(.{0,200})$/.exec(a);
    if (!m) continue;
    const v = m[2]!;
    switch (m[1]) {
      case 'user': {
        const u = /^([A-Za-z0-9_]{1,32})#(\d{1,6})$/.exec(v);
        if (u) z.user = { tag: `${u[1]}#${u[2]}`, name: u[1]!, discriminator: u[2]! };
        break;
      }
      case 'party': {
        const i = v.lastIndexOf(':');
        const id = i > 0 ? v.slice(0, i) : '';
        const seq = i > 0 ? v.slice(i + 1) : '';
        if (UUID.test(id) && /^\d{1,9}$/.test(seq)) z.party = { id: id.toLowerCase(), seq: Number(seq) };
        break;
      }
      case 'role':
        if (v === 'host' || v === 'member') z.role = v;
        break;
      case 'launcher':
        z.launcher = v === '1' || v === 'true';
        break;
    }
  }
  return z;
}

/**
 * A later launch (second instance) seen by the running game. The launcher hands a running game a fresh token with
 * --zenith-token alone: that only replaces the token and keeps who is playing. Anything else is a new launch (a party
 * "Play together") and replaces it all.
 */
export function nextZenith(prev: ZenithLaunch, next: ZenithLaunch): ZenithLaunch {
  const tokenOnly = next.token !== undefined && !next.launcher && next.user === null && next.party === null && next.role === null;
  return tokenOnly ? { ...prev, token: next.token } : next;
}

export function hasZenith(z: ZenithLaunch): boolean {
  return z.launcher || z.user !== null || z.party !== null || z.role !== null || z.token !== undefined;
}

/** The launch info without the token (for logs). */
export function redactZenith(z: ZenithLaunch): ZenithLaunch & { token?: string } {
  const { token, ...rest } = z;
  return token ? { ...rest, token: '(set)' } : rest;
}
