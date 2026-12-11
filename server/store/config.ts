// The store's configuration, from the server's environment ONLY (a git-ignored .env locally; the host's secret store in
// production: docs/STORE.md "Go live"). Names are listed with empty values in .env.example. A provider is built only
// when every value it needs is present; otherwise the service runs with no provider ("Purchases are not available yet").
import variantsJson from './lemonsqueezy.variants.json';
import { LemonSqueezyProvider } from './lemonsqueezy';
import type { PaymentProvider } from '../../src/store/provider';

export const ENV_NAMES = [
  'STORE_SECRET',
  'STORE_PROVIDER',
  'STORE_ALLOW_TEST',
  'STORE_ORIGINS',
  'STORE_REDIRECT_URL',
  'LEMONSQUEEZY_API_KEY',
  'LEMONSQUEEZY_STORE_ID',
  'LEMONSQUEEZY_WEBHOOK_SECRET',
  'LEMONSQUEEZY_TEST_MODE',
] as const;

export type StoreEnv = Partial<Record<(typeof ENV_NAMES)[number], string>>;

export interface StoreConfig {
  /** set (16+ chars) or the service refuses to start */
  secret: string | undefined;
  provider: PaymentProvider | undefined;
  /** why there is no provider (names of missing env values; never their values) */
  missing: string[];
  allowTest: boolean;
  origins: string[];
}

/** The committed variant map (catalogue key -> Lemon Squeezy variant id; empty = not mapped). */
export const LS_VARIANTS: Record<string, string> = Object.fromEntries(
  Object.entries((variantsJson as { variants: Record<string, string> }).variants).filter(([, v]) => typeof v === 'string' && v.trim() !== ''),
);

const on = (v: string | undefined) => v === '1' || v === 'true';

export function storeConfig(env: StoreEnv, o: { fetch?: typeof fetch; variants?: Record<string, string> } = {}): StoreConfig {
  const missing: string[] = [];
  let provider: PaymentProvider | undefined;
  const which = (env.STORE_PROVIDER ?? '').trim();
  if (which === 'lemonsqueezy') {
    for (const k of ['LEMONSQUEEZY_API_KEY', 'LEMONSQUEEZY_STORE_ID', 'LEMONSQUEEZY_WEBHOOK_SECRET'] as const) if (!env[k]?.trim()) missing.push(k);
    const variants = o.variants ?? LS_VARIANTS;
    if (Object.keys(variants).length === 0) missing.push('server/store/lemonsqueezy.variants.json (no variant ids)');
    if (missing.length === 0) {
      provider = new LemonSqueezyProvider({
        apiKey: env.LEMONSQUEEZY_API_KEY!.trim(),
        storeId: env.LEMONSQUEEZY_STORE_ID!.trim(),
        webhookSecret: env.LEMONSQUEEZY_WEBHOOK_SECRET!.trim(),
        variants,
        testMode: on(env.LEMONSQUEEZY_TEST_MODE),
        ...(env.STORE_REDIRECT_URL?.trim() ? { redirectUrl: env.STORE_REDIRECT_URL.trim() } : {}),
        ...(o.fetch ? { fetch: o.fetch } : {}),
      });
    }
  } else if (which) {
    missing.push(`STORE_PROVIDER (unknown: use lemonsqueezy)`);
  } else {
    missing.push('STORE_PROVIDER');
  }
  const secret = env.STORE_SECRET?.trim();
  return {
    secret: secret && secret.length >= 16 ? secret : undefined,
    provider,
    missing,
    allowTest: on(env.STORE_ALLOW_TEST),
    origins: (env.STORE_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
  };
}
