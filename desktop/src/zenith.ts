// Zenith.net launcher arguments (see ~/Projects/zenith-net README, "Play together"):
//   --zenith-user=Name#1234  --zenith-party=<party uuid>:<launch seq>  --zenith-role=host|member  --zenith-launcher=1
// Values are validated against the platform's formats (usernames are letters, digits and _; tags are digits; party
// ids are uuids); anything else is dropped, so the game never sees raw command-line text.
import type { ZenithLaunch } from '../../src/platform/types';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function emptyZenith(): ZenithLaunch {
  return { launcher: false, user: null, party: null, role: null };
}

export function parseZenith(argv: readonly string[]): ZenithLaunch {
  const z = emptyZenith();
  for (const a of argv) {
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

export function hasZenith(z: ZenithLaunch): boolean {
  return z.launcher || z.user !== null || z.party !== null || z.role !== null;
}
