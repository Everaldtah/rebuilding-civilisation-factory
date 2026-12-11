// The store service's storage: the document part of the Versus storage interface (server/zenith-versus/io.ts), so the
// same rules hold (update may run its transform twice; docs are plain JSON copied in and out; failures are ok = false,
// never thrown; one clock). Tests and the ?store=mock dev flag use the Versus in-memory twin (memio.ts); production uses
// pgio.ts here (its own tables, store_docs / store_audit: the store never reads or writes a Versus table).
//
// Doc keys (one letter, then the id; the migration's check constraint):
//   e_<aid>      the account's entitlements (src/store/entitlements.ts EntDoc)
//   p_<aid>      the account's open checkouts (pending)
//   c_<session>  a checkout session: { aid, key, t, exp, done? } (the provider only ever carries the session id back)
//   x_<receipt>  the receipt ledger: { aid, key, t, s, partial? } (refunds find their account here)
//   u_<sub>      a provider subscription -> { aid }
import type { Io } from '../zenith-versus/io';

export type { Json } from '../zenith-versus/io';
export type StoreIo = Pick<Io, 'now' | 'get' | 'update' | 'audit'>;

/** Doc key prefixes the store may write (tests check nothing else is ever written). */
export const STORE_KEYS = ['e_', 'p_', 'c_', 'x_', 'u_'] as const;
