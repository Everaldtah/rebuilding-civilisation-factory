// The payment provider seam. The store service (server/store/service.ts) only ever talks to a PaymentProvider:
// it asks for a checkout URL, and it hands every incoming webhook to verifyWebhook, which checks the signature over
// the RAW body and maps the provider's payload to ProviderEvents. Grants come only from verified events, applied on
// the server; the game never grants anything (docs/STORE.md "How a purchase flows").
//
// Implementations: MockProvider (./mock.ts: tests and the loopback-only ?store=mock dev flag) and the Lemon Squeezy
// DRAFT (server/store/lemonsqueezy.ts: constructed only with complete configuration; never runs in tests).
import type { Product } from './catalogue';
import type { SubStatus } from './entitlements';

export interface CheckoutRequest {
  /** our checkout session id: the only thing the provider carries back (custom data); never an account id */
  session: string;
  product: Product;
  /** unix seconds the checkout link stops working */
  expires: number;
}

export interface CheckoutResult {
  /** the provider's hosted checkout page (opened in the system browser) */
  url: string;
  /** unix seconds */
  expires: number;
}

/**
 * A provider event, normalised. Receipt ids are prefixed with the provider name (`ls:o:123`, `mock:o:1`) so two
 * providers never collide; `key` is the catalogue product the provider says was paid for (from its variant / price
 * id), never something the buyer chose.
 */
export type ProviderEvent =
  | { kind: 'paid'; receipt: string; key?: string; session?: string; at: number; test: boolean }
  /** a refund (full or partial) or a chargeback of an order or a subscription invoice */
  | { kind: 'refunded'; receipt: string; partial: boolean; at: number; test: boolean }
  /** a subscription's state: created, renewed, cancelled, resumed, expired, paused */
  | { kind: 'sub'; sub: string; key?: string; session?: string; status: SubStatus; until: number; renews: boolean; at: number; test: boolean }
  /** a paid subscription invoice (the first and every renewal) */
  | { kind: 'sub_paid'; receipt: string; sub: string; session?: string; at: number; test: boolean }
  /** a well-signed event the store does not act on (logged by name) */
  | { kind: 'ignored'; name: string };

export interface PaymentProvider {
  /** 'mock' | 'lemonsqueezy' (receipt prefixes: 'mock', 'ls') */
  readonly name: string;
  readonly prefix: string;
  /** can this product be bought through this provider (it is on sale and mapped to a provider product) */
  sellable(key: string): boolean;
  createCheckout(req: CheckoutRequest): Promise<CheckoutResult>;
  /**
   * Checks the signature over the raw body (exactly the bytes received) and maps the payload. undefined = bad or
   * missing signature: the caller answers 401 and changes nothing.
   */
  verifyWebhook(raw: string, headers: Record<string, string | undefined>): Promise<ProviderEvent[] | undefined>;
  /**
   * Optional (restore): re-reads the current state of known receipts and subscriptions from the provider, as events
   * the service applies through the same idempotent path (catches a refund or a renewal whose webhook was missed).
   */
  reconcile?(ids: { receipts: string[]; subs: string[] }): Promise<ProviderEvent[]>;
}

/** Lower-cased header lookup. */
export function header(h: Record<string, string | undefined>, name: string): string | undefined {
  const n = name.toLowerCase();
  for (const [k, v] of Object.entries(h)) if (k.toLowerCase() === n) return v;
  return undefined;
}

/** ISO time -> unix seconds (0 when missing or bad). */
export function unixOf(iso: unknown): number {
  if (typeof iso !== 'string' || !iso) return 0;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? Math.floor(t / 1000) : 0;
}
