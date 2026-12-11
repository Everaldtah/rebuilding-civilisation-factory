# The store

The in-game store, ported from the Roblox edition (Defs/Products, Services/Store, the client store UI,
docs/MONETISATION.md and the slot / store tests of the Roblox edition repo). It sells looks and a few campaign
conveniences for real money through a payment provider.

**Nothing is live.** The owner has not connected a payment processor yet. Until the steps under "Go live" are done:
- the game ships with `STORE_URL = ''` (src/game/storeconfig.ts);
- the Store window shows the catalogue with "Purchases are not available yet";
- nothing can be bought.

The Lemon Squeezy adapter is a draft. It was written against their public docs and has never been run against Lemon
Squeezy.

**Rules (binding, from the source and docs/CONTRACT.md):**
- **Provider-agnostic, no live payments** until the owner connects a processor.
- **Nothing paid works in Versus.**
  - The Season Pass is not sold.
  - Campaign perks switch off in Versus.
  - Power, score, cards, snapshots and raid kits never read a purchase.
- **The server grants, never the game.** Entitlements are granted only by the store service, after a verified
  webhook (a signature over the raw body).
- **Every product lists exactly what it gives.** No loot boxes, no paid random items, no countdowns, no fake discounts.
- **Secrets live only in the server's environment:**
  - the API key, the webhook signing secret and `STORE_SECRET`;
  - never in the repo, the game, chat or any file. .env.example lists the names with empty values.

## Contents

- [Files](#files)
- [Catalogue](#catalogue)
- [How a purchase flows](#how-a-purchase-flows)
- [Rules implemented](#rules-implemented)
- [The provider interface](#the-provider-interface)
- [The mock store (?store=mock)](#the-mock-store-storemock)
- [API](#api)
- [Storage](#storage)
- [Desktop](#desktop)
- [Go live (owner and lead)](#go-live-owner-and-lead)
- [Prices](#prices)
- [Taxes](#taxes)
- [Refunds and support](#refunds-and-support)
- [Legal and age checklist](#legal-and-age-checklist)
- [Deviations from the source](#deviations-from-the-source)
- [Gaps](#gaps)

## Files

| file | what |
|---|---|
| tools/export_data.luau | exports Defs/Products and Shared/Cosmetics, 1:1 |
| data/products.json | the catalogue as in the source: Robux prices, grants, tunables (`WORKSHOP`, `LOGBOOK`, `HAVERSACK_SLOTS`, `GUILD`, ...) |
| data/cosmetics.json | 46 looks (suit paints, ship liveries, building themes, titles, trails), `GUILD_MONTHS`, slot names; colours `rrggbb` |
| src/store/catalogue.ts | the source data plus this edition's overlay: USD prices (drafts), what is on sale and why not, card art, the Starward Guild as a subscription |
| src/store/entitlements.ts | the pure rules: `EntDoc` per account, `applyPaid`, `revoke`, `applySub`, `applySubPaid`, `canBuy`, `perksOf`, `entView` |
| src/store/provider.ts | `PaymentProvider` and `ProviderEvent` (the seam) |
| src/store/mock.ts | `MockProvider`: no network and no money; signs its own webhooks |
| src/store/crypto.ts | Web Crypto HMAC-SHA256, constant-time hex compare, random ids |
| src/sim/perks.ts | the sim side: `state.perks`, the `perks` command, Versus-off, the boost clock, `kitCap` |
| src/game/storeconfig.ts | where the store is: `STORE_URL`, `?store=mock` (loopback only), the desktop token |
| src/game/store.ts | `StoreLink`: entitlements cached per account, perks into the sim, checkout, polling, restore, equips |
| src/ui/windows/store.ts | the Store window (pause menu > Store) |
| server/store/service.ts | `StoreService`: catalogue, checkout, webhook, entitlements, restore |
| server/store/http.ts | `createStoreHandler`: the HTTP routes (Node http types, no framework) |
| server/store/io.ts | `StoreIo`: the doc part of the Versus storage interface; doc keys |
| server/store/pgio.ts | DRAFT production storage (Supabase PostgREST) |
| server/store/migration.sql | DRAFT tables and rpcs (`store_docs`, `store_audit`, `store_cas`, `store_forget`, `store_retention`) |
| server/store/config.ts | the configuration from env; a provider is built only when complete |
| server/store/lemonsqueezy.ts | DRAFT Lemon Squeezy adapter |
| server/store/lemonsqueezy.variants.json | catalogue key -> Lemon Squeezy variant id (not secret; empty today) |
| desktop/src/online.ts | `ONLINE_ORIGINS` (empty): the hosts the desktop app may reach |
| desktop/src/zenith.ts | `token` from `ZENITH_TOKEN` / `--zenith-token`, `redactZenith` |
| tests/store_rules.test.ts, store_versus.test.ts, store_server.test.ts, desktop/tests/online.test.ts | the tests |

## Catalogue

Exported unchanged from the source. This edition's choices live in `OVERLAY` and `GUILD_PRODUCT` in
src/store/catalogue.ts. Prices are drafts (see "Prices").

| key | name | kind | Robux | draft price | gives | on sale here |
|---|---|---|---|---|---|---|
| founders_pack | Founder's Pack | pass | 399 | $4.99 | Title: Founder; suit paint Dawnbreaker; livery Founder's Gilt; 45 min of Workshop Boost (bundled, given once) | yes (the source's +2 save slots dropped) |
| guild | Starward Guild | subscription | 449 | $4.99 / month | a Guild paint each paid month (kept); +100 logbook pages; +10% research (campaign); Title: Guild Member | yes |
| logbook_plus | Blueprint Logbook+ | pass | 149 | $1.99 | personal logbook 60 -> 250 pages | yes |
| haversack | Explorer's Haversack | pass | 99 | $1.29 | +8 backpack slots, campaign only | yes |
| paint_ember / glacier / verdant | Suit paints | product | 75 | $0.99 each | one suit paint | yes |
| paint_nightjar / solar | Suit paints | product | 99 | $1.29 each | one suit paint | yes |
| livery_reef / storm | Ship liveries | product | 99 | $1.29 each | one ship livery | yes |
| livery_lacquer | Ship Livery: Red Lacquer | product | 129 | $1.49 | one ship livery | yes |
| theme_marble / frontier | Building themes | product | 149 | $1.99 each | one building theme | yes |
| theme_lunar | Building Theme: Lunar Ceramic | product | 199 | $2.49 | one building theme | yes |
| titles_wayfarer | Wayfarer Titles | product | 49 | $0.99 | Trailblazer, Tinkerer, Stargazer | yes |
| trail_spark / aurora / stardust | Trails | product | 49-79 | $0.99 each | one trail | yes |
| boost_workshop | Workshop Boost | consumable | 19 | ($0.99) | 15 min of +50% hand-crafting, campaign only | **no**: below the processor fee floor; bundled into the Founder's Pack instead (owner, 2026-12-11) |
| season_pass | Versus Season Pass | product | 199 | ($2.49) | Versus premium track | **no, never**: nothing in Versus is sold |

The other source items are Roblox-only and are not ported:
- the Patron perk (Roblox Premium);
- the Private World (private servers);
- rewarded ads.

Looks with the `season` or `alliance` source are earned in Versus. Looks with the `patron` source are Roblox-only. The
store never gives any of them; a test checks this.

## How a purchase flows

1. **The player clicks Buy.** The game (`StoreLink.buy`) calls `POST /v1/store/checkout {key}` with the Zenith.net
   account token as the Bearer.
2. **The service opens a checkout.** It checks that the product can be bought (on sale, mapped to a provider product,
   not owned already) and writes a session doc `c_<session>` = `{ aid, key }`. Then it asks the provider for a
   checkout URL. The only thing the provider gets is the random session id, as custom data. It never gets an
   account id, a name or an email.
3. **The player pays in the system browser.** The game opens the URL:
   - desktop: `window.open` reaches `setWindowOpenHandler`, which calls `shell.openExternal`;
   - browser: a new tab.

   The player pays on the provider's hosted page. The game never sees card data.
4. **The provider sends a webhook.** It calls `POST /v1/store/webhook/<provider>`. The service:
   - verifies the signature over the raw body (else 401, nothing changes);
   - maps the payload to `ProviderEvent`s;
   - finds the account through the session (or the receipt ledger / subscription index);
   - applies the grant once per receipt id.
5. **The game picks it up.** While a checkout is open, the game polls `entitlements` every 4 s, for up to 10 minutes.
   The purchase shows within seconds. After that, Restore purchases fetches it.
6. **Perks reach the sim.** The game turns the entitlements into the sim's store perks with the `perks` command. The
   sim switches them off in Versus.

## Rules implemented

From Services/Store, kept as pure transforms (src/store/entitlements.ts) that the service runs inside one storage
update per account:
- **Per account.** Everything is keyed by `aid = HMAC(STORE_SECRET, uid)`. Purchases belong to the Zenith.net
  account, not to a save or a device.
- **Idempotent by receipt id.**
  - Receipt ids are prefixed by provider: `ls:o:<order>`, `ls:i:<invoice>`, `mock:o:<n>`.
  - A receipt seen before changes nothing, so provider retries and duplicate webhooks are safe.
  - The service also keeps a global ledger `x_<receipt>`.
- **Duplicates.** Paying for something already owned (two checkouts opened before either was paid) is recorded as
  `duplicate` with no grant. It is audited as `store_duplicate` so support can refund it.
- **Refunds take back exactly what that receipt gave:** its looks, its pass, its boost seconds, its Guild month.
  - A refunded look can be bought again.
  - A partial refund keeps the purchase. It is audited (`store_partial_refund`) for support to decide.
- **Consumable.** Each Workshop Boost receipt adds 900 s to `bank.workshop`. The game counts the seconds used. The
  boost is not on sale today (see the catalogue).
- **The Starward Guild:**
  - The newest subscription state wins (events carry the provider's `updated_at`; older ones are ignored).
  - Benefits run to the end of the paid period after a cancel, with 2 days of grace for a late renewal webhook.
  - Each paid invoice gives that month's Guild paint (`GUILD_MONTHS`, else Guild Classic), kept for good, once per
    month.
  - While active: the title `title_guild`, +100 logbook pages and +10% research in the campaign.
- **`canBuy`:**
  - not on sale;
  - already owned (passes, a look product whose looks are all owned, an active Guild);
  - the game also refuses campaign-only perks while the save is in Versus, as the source did.
- **Versus-off** (src/sim/perks.ts; tests/store_versus.test.ts):
  - While `versus.on` or a raid runs, these are off: the Haversack's slots, the Workshop Boost (its clock pauses) and
    the Guild's research bonus.
  - The bag keeps what it holds; an over-full bag just takes no new stacks.
  - `vsKit` cuts throws and heals to what the base bag holds (`kitCap`).
  - `vsPower`, `vsScore`, `vsCard` and `vsSnapshot` read nothing from the store.
  - The test checks all of these are identical with and without purchases.
- **Logbook pages** cap saving only. Pages over a lapsed cap are kept, as the source did. They are not a Versus
  matter.
- **Looks.** Owned looks can be equipped per slot in the Store's Wardrobe tab. What is worn is kept per account on the
  device. The world does not draw them yet (see "Gaps").

## The provider interface

```ts
interface PaymentProvider {
  readonly name: string;    // 'mock' | 'lemonsqueezy'
  readonly prefix: string;  // receipt prefix: 'mock' | 'ls'
  sellable(key: string): boolean;                      // on sale and mapped to a provider product
  createCheckout(req: { session: string; product: Product; expires: number }): Promise<{ url: string; expires: number }>;
  verifyWebhook(raw: string, headers: Record<string, string | undefined>): Promise<ProviderEvent[] | undefined>; // undefined = bad signature
  reconcile?(ids: { receipts: string[]; subs: string[] }): Promise<ProviderEvent[]>; // restore: re-read known orders / subscriptions
}
type ProviderEvent =
  | { kind: 'paid'; receipt; key?; session?; at; test }
  | { kind: 'refunded'; receipt; partial; at; test }
  | { kind: 'sub'; sub; key?; session?; status; until; renews; at; test }
  | { kind: 'sub_paid'; receipt; sub; session?; at; test }
  | { kind: 'ignored'; name };
```

Adding another processor means writing one class that implements this interface. Then:
- add it to server/store/config.ts;
- add a variant map like lemonsqueezy.variants.json.

The service, the rules and the game do not change. The service re-validates every event (`cleanEvent`) whatever the
provider returns.

## The mock store (?store=mock)

`http://127.0.0.1:<port>/?store=mock` (or `localhost`) runs the real `StoreService` inside the page. It uses the
in-memory storage (server/zenith-versus/memio.ts, saved in localStorage) and the `MockProvider`.

How it behaves:
- A checkout shows a "Mock checkout" panel in the Store window instead of a browser. Pay sends a webhook signed by the
  mock through the same verify-and-grant path.
- "Forget this device's copy" clears the local cache, as a fresh install would. Restore purchases then fetches it back.
- It never runs off loopback: `loopbackPage()` checks the page's host. The desktop app is `app://rc`, so it never runs
  there.
- It never touches the network.

The mock's signing secret is random per page load. The mock service's `STORE_SECRET` is a fixed, public dev value.

## API

Base `<STORE_URL>/v1/store/`. JSON answers are `{ ok: true, value }` or `{ ok: false, error }`.

| route | auth | body | answer |
|---|---|---|---|
| `GET health` | none | | `{ now, provider }` |
| `GET catalogue` | none | | `{ available, provider?, products: [{ key, kind, name, desc, contents, tab, order, price, priceText, campaignOnly, looks, icon, sellable }], slots }` (products on sale only) |
| `POST checkout` | Bearer | `{ key }` | `{ session, url, expires, provider }`; 409 owned / not on sale, 429 too many open checkouts (5 within an hour), 503 no provider |
| `POST entitlements` | Bearer | `{}` | `EntView { own, passes, guild, perks, receipts (20 newest), pending, now }` |
| `POST restore` | Bearer | `{}` | `EntView`, after re-checking known receipts and subscriptions with the provider when it can |
| `POST webhook/<provider>` | signature | the provider's raw body (256 KiB max) | 200 handled (also ignored events), 401 bad signature, 404 wrong provider, 500 storage down (the provider retries) |

- **Bearer.** The Zenith.net account token, the same one Versus uses (docs/ZENITH_VERSUS.md "Auth"). The deploy's
  `auth(token)` verifies it and returns `{ uid }`.
- **CORS.** Only the origins in `STORE_ORIGINS`. Webhooks never get CORS headers.
- **Test mode.** Test-mode events are ignored unless `STORE_ALLOW_TEST=1` (staging only).

## Storage

`StoreIo` is `now / get / update / audit` from the Versus `Io`, with the same rules:
- `update` may run its transform twice;
- docs are plain JSON;
- failures are `ok = false`.

The store has its own tables. It never reads or writes `versus_*`.

| key | doc |
|---|---|
| `e_<aid>` | the account's `EntDoc` (own, pass, bank, sub, guild, rx (500 newest)) |
| `p_<aid>` | open checkouts (an hour) |
| `c_<session>` | `{ aid, key, t, exp, done? }` |
| `x_<receipt>` | the receipt ledger `{ aid, key, t, s, partial?, test? }` |
| `u_<subscription>` | `{ aid }` |

The tables (migration.sql):
- `store_docs`, with optimistic versions (`store_cas`);
- `store_audit`, and the view `store_attention` that support reads.

The rpcs:
- `store_forget(aid)` (RTBF);
- `store_retention()`: sessions and pending 30 days, audit 400 days.

RLS is on with no policies. Execute is granted to `service_role` only.

No card data, names or emails are stored. The provider keeps those as merchant of record.

## Desktop

- **Checkout opens in the system browser, never inside the app.** The game calls `window.open(url)`. The main
  process's `setWindowOpenHandler` hands any https URL to `shell.openExternal` and denies the in-app window. This
  works today with no change.
- **Entitlements come from the Zenith.net API with the account token:**
  - The launcher passes the token as the `ZENITH_TOKEN` environment variable (preferred: it does not show in process
    listings) or `--zenith-token=<jwt>`. A later launch into a running game must use the argument, because its
    environment is not forwarded.
  - desktop/src/zenith.ts validates it as a JWT of at most 4 KiB.
  - The preload exposes it as `rcDesktop.zenith.token`.
  - It is never logged: `redactZenith` is used in the start log line and the smoke report.
  - `storeEnv()` turns the store on when `STORE_URL` and the token are both present.
- **Network.** The app blocks every remote request:
  - desktop/src/online.ts `ONLINE_ORIGINS` (empty) feeds both the CSP's `connect-src` and the main process's request
    filter;
  - adding the Zenith.net API origin there (`https://<host>`, exact match) is the only change needed;
  - checkout pages are never on the list: they open outside the app.
- **After paying,** the player comes back to the game. The Store window polls and shows the purchase.
  `STORE_REDIRECT_URL` can point the provider's "return" button to a Zenith.net page that says "you can close this
  tab and return to the game".

## Go live (owner and lead)

Do these in order. Staging first; test mode until the last step. Never paste a key or secret into chat, an issue, a
commit or a file: type it straight into the dashboard or host where it lives.

**The owner (Lemon Squeezy account):**
1. **Create the account and the store** at lemonsqueezy.com. Complete the identity and payout verification they ask
   for: live payments are blocked until the store is activated. Read their acceptable-use policy for digital goods
   and in-game items.
2. **Set the store's details:** currency USD, the support email, the refund policy text (see "Refunds and support"),
   and the privacy policy and terms links (see the checklist).
3. **Create the products in test mode.** One product per catalogue row marked "on sale" (the table above), each with
   one variant:
   - Name and description: copy `name`, `desc` and `contents` from the catalogue.
   - Price: confirm the draft prices first (see "Prices"). Single payment for everything except `guild`, which is a
     subscription billed monthly.
   - No license keys. No "pay what you want".
4. **Give the lead each variant id** (numbers, not secret) for server/store/lemonsqueezy.variants.json. A key left
   empty stays "Coming soon" in the game.
5. **Create an API key** (Settings > API) for the server. Don't paste it anywhere: enter it straight into the host's
   secret store in step 8, or hand it over in person.
6. **Create the webhook** (Settings > Webhooks):
   - URL: `<STORE_URL>/v1/store/webhook/lemonsqueezy`.
   - A signing secret of 32+ random characters. It goes only into the host's env, in step 8.
   - Events: `order_created`, `order_refunded`, `subscription_created`, `subscription_updated`,
     `subscription_cancelled`, `subscription_resumed`, `subscription_expired`, `subscription_paused`,
     `subscription_unpaused`, `subscription_payment_success`, `subscription_payment_refunded`.

**The lead (deploy):**

7. **Re-check the draft against Lemon Squeezy's API docs** on the day, using tests/store_server.test.ts's fixtures:
   - the checkout body (`checkout_data.custom`, `product_options.enabled_variants`, `expires_at`, `test_mode`);
   - the `X-Signature` HMAC;
   - the order / subscription / invoice attribute names and statuses.

   Fix lemonsqueezy.ts and the fixtures together.
8. **Set the env** on the Zenith.net host (names in .env.example):
   - `STORE_SECRET`: 32 random bytes. Rotating it orphans every account's entitlements, so keep it forever.
   - `STORE_PROVIDER=lemonsqueezy`, `LEMONSQUEEZY_API_KEY`, `LEMONSQUEEZY_STORE_ID`, `LEMONSQUEEZY_WEBHOOK_SECRET`.
   - `LEMONSQUEEZY_TEST_MODE=1` and `STORE_ALLOW_TEST=1` on staging.
   - `STORE_ORIGINS`: the web build's origin(s).
   - `STORE_REDIRECT_URL`: a Zenith.net "back to the game" page.
   - Also `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`, as for Versus.
9. **Apply server/store/migration.sql** on the staging Supabase project. Schedule `store_retention()` daily (the
   commented `cron.schedule` line).
10. **Wire the routes.** Use the same pattern as docs/ZENITH_VERSUS.md "Deploy":
    ```ts
    const cfg = storeConfig(process.env);
    const service = new StoreService({ io: storePgIo({ supabaseUrl, serviceKey }), secret: cfg.secret!, provider: cfg.provider, allowTest: cfg.allowTest });
    const handler = createStoreHandler({ service, auth: verifyLauncherToken, origins: cfg.origins });
    ```
    Log `cfg.missing` at start (names only, never values).
11. **Turn it on in the game:**
    - set `STORE_URL` in src/game/storeconfig.ts;
    - add the API origin to desktop/src/online.ts `ONLINE_ORIGINS` (same as Versus);
    - make the launcher pass `ZENITH_TOKEN` (docs/ZENITH_VERSUS.md "Auth").
12. **Test on staging with test cards:**
    - buy every product: the item appears within seconds;
    - replay a webhook from the Lemon Squeezy dashboard: nothing changes;
    - refund an order: the item goes;
    - subscribe, cancel and let it expire;
    - buy the same look from two open checkouts: `store_attention` shows the duplicate;
    - send a webhook with a wrong signature: 401;
    - restore on a second PC.
13. **Go live:**
    - switch the store to live mode and recreate the products, variants, API key and webhook in live mode (test-mode
      ids do not carry over);
    - update the variant map;
    - set `LEMONSQUEEZY_TEST_MODE=0` and `STORE_ALLOW_TEST=0`;
    - deploy.

## Prices

The draft USD prices take the Roblox price at the Robux purchase rate (about $0.0125 a Robux), rounded to a price
point, never below $0.99. Lemon Squeezy's published fee was 5% + 50¢ per transaction when this was written, so a
$0.99 sale nets about $0.44 before tax. Check their pricing page when you set prices.

That floor is why the Workshop Boost (19 Robux, about $0.24, also the source's rewarded-ad reward) is not on sale
alone. **Owner decision 2026-12-11: bundle it.** The Founder's Pack now includes 45 minutes (3 x 15) of Workshop
Boost (`FOUNDER_WORKSHOP_SECS`, the overlay's `add` field). The pack gives that time once: a duplicate pack adds no
time, and a refund of the pack takes the time back.

**The prices are still drafts.** The owner will send their own prices (2026-12-11); until then nothing here is final.

Change the prices only in `OVERLAY` / `GUILD_PRODUCT` (src/store/catalogue.ts) and in the provider's dashboard,
together. The catalogue test checks the floor.

## Taxes

- **Lemon Squeezy is the merchant of record.** It is the seller of record to the buyer. It calculates, collects and
  remits sales tax, VAT and GST, and issues the receipts and invoices. The game and the service hold no tax logic.
- **Payouts reach the owner net of fees and the taxes Lemon Squeezy remitted.** The owner still declares the payouts
  as income where they live. Keep Lemon Squeezy's payout and order exports for the accounts.
- **The game shows USD prices** with the note "tax is added at checkout where it applies". The checkout page shows
  the local price and tax.
- **Check before going live:**
  - whether the owner's country needs them to register for anything themselves when selling through a merchant of
    record;
  - Lemon Squeezy's list of supported and blocked countries.

## Refunds and support

- **Suggested policy** (owner to confirm, and to show on the store page and in the terms):
  - looks and passes: refunded on request within 14 days;
  - the Starward Guild: cancel any time; the month already paid runs out, and partial months are not refunded unless
    the law requires it;
  - accidental duplicates: always refunded.
- **How to refund:** use the Lemon Squeezy dashboard (order > Refund). The `order_refunded` /
  `subscription_payment_refunded` webhook makes the service take back exactly what that receipt gave. It also shows
  in the game on the next refresh or restore.
- **Partial refunds** keep the item (a goodwill partial refund). They are flagged in `store_attention`.
- **Duplicates** (`store_duplicate` in `store_attention`): refund the duplicate receipt. Revoking a duplicate changes
  nothing in the game.
- **Chargebacks and disputes** are handled by Lemon Squeezy. If a lost dispute does not send a refund webhook (check
  this on staging), there is no admin tool yet to revoke by hand (see "Gaps").
- **A purchase that did not appear:** check `store_attention` for:
  - `store_orphan`: no session, e.g. a checkout older than 30 days;
  - `store_unmapped`: a variant id missing from the map;
  - `store_bad_sig`: a webhook secret mismatch.

  Fix the cause, then resend the webhook from the Lemon Squeezy dashboard. Grants are idempotent.

## Legal and age checklist

A checklist of facts to settle before going live. It is not legal advice; the owner confirms each item.

- [ ] **Age.**
  - The Roblox edition carries a 16+ maturity label. Use the same minimum age for this edition's store and say so in
    the terms.
  - Zenith.net's account terms must not let younger players hold accounts that can buy.
  - In many places a purchase by a minor can be undone by a parent or guardian: treat such refund requests as valid.
- [ ] **Merchant-of-record terms.** Accept Lemon Squeezy's seller terms and acceptable-use policy. Confirm that
  digital in-game items and a game subscription are allowed.
- [ ] **Terms of sale / EULA:**
  - items are a licence to use content in the game, with no cash value and no transfer;
  - what happens to purchases if the game or an account closes;
  - the refund policy above.
- [ ] **Privacy policy.** Name the payment processor and what it collects (name, email, payment and billing details).
  State what the store keeps:
  - a pseudonymous account id;
  - product keys;
  - order and subscription ids;
  - audit rows for 400 days.

  Explain how to ask for erasure (`store_forget`, plus a separate request to Lemon Squeezy).
- [ ] **EU and UK right of withdrawal (14 days) for digital content.** It is only lost if the buyer expressly
  consents to immediate delivery and acknowledges losing the right. Check whether Lemon Squeezy's checkout collects
  that consent. If not, honour refunds within 14 days (the suggested policy does).
- [ ] **Subscription disclosures.** The Guild card must say: the price per month, that it renews automatically, and
  how to cancel (Lemon Squeezy's customer portal / the receipt email). Some places (e.g. some US states, the EU, the
  UK) require clear renewal terms and easy cancellation.
- [ ] **Paid random items.** There are none. Every product lists exactly what it gives. Keep it that way: Belgium
  and the Netherlands restrict paid loot boxes, and rating labels flag them.
- [ ] **Age ratings.** If the game gets a PEGI / ESRB / IARC rating for its PC or web release, declare "In-Game
  Purchases" (without "random items").
- [ ] **Prices.** The game shows USD and says tax is added at checkout. Make sure the price shown before the checkout
  matches the checkout's.
- [ ] **Advertising and wording.**
  - no countdowns, no fake discounts, no "limited" pressure;
  - Guild paints are monthly but are not sold as scarce;
  - original names only (docs/CONTRACT.md).

## Deviations from the source

- **Prices in USD through a payment provider** (Robux kept for reference only).
- **The Founder's Pack's "+2 save slots" is dropped.** Saves are local files here and are never sold or limited.
- **The Starward Guild is a real subscription** (the source used a Roblox subscription).
  - "Priority hosting" is dropped: there is no hosted Dawnhold here.
  - The research bonus is the account's own in the campaign. The source's "while a Guild member is in the Dawnhold"
    applied to shared servers.
- **Not ported:**
  - the Season Pass: nothing in Versus is sold;
  - the Patron perk, private servers and rewarded ads: Roblox-only;
  - the Workshop Boost on its own: it comes bundled with the Founder's Pack instead; see "Prices".
- **Duplicates:**
  - Source: Roblox refused a second purchase of an owned pass, and the source's ProcessReceipt granted a duplicate
    product as a no-op.
  - Here: two open checkouts can both be paid, so the second is recorded as `duplicate` for a refund.
- **Refunds:**
  - Source: Roblox has no refund webhook.
  - Here: `revoke` takes back exactly what a receipt gave.
- **The Versus check on buying campaign-only perks is done by the game, not the service.** The service cannot see
  the save. The perk is off in Versus anyway.
- **Equipped looks are per device**: the source saved them in the player's DataStore record.

## Gaps

- **Looks are owned and equipped but not drawn yet.** Suit paints, ship liveries, building themes, trails and titles
  need renderer hooks. The renderer files belong to other agents today; art/REQUESTS.md "Store" lists what is
  wanted. `StoreLink.equipped` is the read point.
- **Workshop Boost seconds used are counted by the game** (per account, in localStorage), not the service: a player
  could reset them. The boost is not on sale.
- **No admin tool** for a manual grant or revoke (support today: refund in the dashboard, or resend a webhook). An
  admin route behind a separate key is the next step if support needs it.
- **The Lemon Squeezy adapter is unverified** against the live API (see "Go live" step 7).
- **The launcher does not pass `ZENITH_TOKEN` yet**, and the API's `auth` (`verifyLauncherToken`) does not exist yet.
  Both are shared with Versus.
- **The browser build has no Zenith.net sign-in.** Until it gets one (docs/ZENITH_VERSUS.md "Auth" 5), the web
  build's store stays "not available yet".
- **Offline play uses the last signed-in account's cached entitlements** for the campaign perks. A player who edits
  that cache only changes their own single-player campaign: nothing in Versus reads it.
