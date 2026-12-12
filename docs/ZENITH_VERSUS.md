# Versus on Zenith.net

Versus is the endgame PvP mode, ported from the Roblox edition: kingdoms (systems) raid each other's home base.
It covers loot and tribute, conquest and liberation, shields, Stellar Upgrades, seasons, Alliance Wars, live PvP
raids and the raid fleet flying in raids. In the Roblox edition one game server held every player's save. Here
each save is the player's own file, so a small **Versus service** does every write that touches another player and
re-checks every raid by replaying it.

This document is for the lead, who deploys the service on Zenith.net. Nothing here has been deployed. The game ships
with `ZENITH_VERSUS_URL = ''` (src/game/versusconfig.ts), so Versus is off in release builds until the steps under
"Deploy" are done. Developers and testers use the local node (tools/versus-local.mjs).

**Rules (binding):** nothing in Versus is sold or paid. Stellar Upgrades cost in-game items only. Power, season
score, alliance score and matchmaking never count paid items, passes or cosmetics. Rewards are cosmetic and earned.

## Contents

- [Files](#files)
- [Trust model](#trust-model)
- [Running it locally](#running-it-locally)
- [HTTP API](#http-api)
- [The flows](#the-flows)
- [Storage](#storage)
- [Anti-cheat](#anti-cheat)
- [Auth: the launcher token (proposal)](#auth-the-launcher-token-proposal)
- [Rate limits and sizes](#rate-limits-and-sizes)
- [Deploy (the lead)](#deploy-the-lead)
- [Known gaps](#known-gaps)

## Files

| Where | What |
|---|---|
| src/sim/versusdefs.ts | Tunables (Defs/Versus): raid, live, loot, shields, limits, bands, tribute, CP, XP, upgrades, cosmetics |
| src/sim/versuslogic.ts | Pure logic (VersusLogic): seasons, power, bands, CP, loot plans, ledger-doc transforms. Shared by the game and the service |
| src/sim/versus.ts | The game's side: opt in/out, card + snapshot, upgrades, kit, launch, applying ledger entries once, tribute, the outbox |
| src/sim/raid.ts | `RaidSim`: the deterministic raid (arena from the snapshot, defences, guards, fleet, swarms, PvP). `RaidSim.replay` is the server check |
| src/sim/alliancedefs.ts, alliancelogic.ts | Alliance Wars tunables and pure logic |
| src/net/versus.ts | The typed client (`VersusClient`, `httpTransport`) |
| src/game/versus.ts | `VersusLink`: the ledger round, the outbox, raids (solo / live host / live follower), the arena for the renderer |
| src/game/versusconfig.ts | Where the service is: `ZENITH_VERSUS_URL`, the local dev node, the desktop token |
| src/ui/windows/versus.ts, src/ui/raidhud.ts | The Versus window (K) and the raid HUD |
| src/render/versus.ts | Draws the raid arena |
| server/zenith-versus/versus.ts | `VersusService` (every route), `ROUTES`, `upkeep()`, `checkSnapshot`, ids and tokens |
| server/zenith-versus/http.ts | `createVersusHandler`: POST /v1/versus/&lt;route&gt;, bearer auth, long-poll, CORS, dev routes |
| server/zenith-versus/alliance.ts, allianceops.ts, hooks.ts | Alliance Wars flows and the hooks the service calls |
| server/zenith-versus/io.ts | The storage interface every flow runs on |
| server/zenith-versus/memio.ts | In-memory `Io` (tests and the local node; optional JSON file) |
| server/zenith-versus/pgio.ts | **Draft** production `Io`: Supabase Postgres (PostgREST rpcs) + Upstash Redis (REST) |
| server/zenith-versus/migration.sql | **Draft** SQL: tables, SECURITY DEFINER rpcs, RLS, audit, RTBF, retention |
| server/zenith-versus/local.ts, tools/versus-local.mjs | The local node (127.0.0.1 only) |
| tools/versus-e2e.mjs, tests/e2e/versus_e2e.ts | Headless two-client end-to-end test against a local node |
| tests/versus*.test.ts, raid.test.ts, alliance.test.ts | Unit and flow tests |

## Trust model

The game is not trusted. The service:

- **Builds every raid plan itself** from the defender's stored snapshot, which was validated when it was uploaded
  (see "Anti-cheat"). The raider sends a galaxy token, not an id, and never sees another player's id.
- **Clamps the raider's kit** to what the game data allows (`clampKit`). It checks the fleet against the fleet stock
  in the attacker's own snapshot (`checkFleet`) and clamps the sails.
- **Replays the input log** of every finished raid (`RaidSim.replay`). Only the replay decides the result and the
  loot. A client claim (`claim.hash`) that differs is flagged as a mismatch, and the replay is used anyway.
- **Takes loot from the stored store** (the snapshot), capped by the loot rules. For a defender who is offline, the
  loss is debited when their game next syncs.
- **Writes every cross-player effect** as an entry in that player's ledger doc. These include results, losses,
  gains, raid_done, tribute and liberation. Each game applies each entry exactly once (by id) and saves before telling
  the service it may drop the entry.

Ids are opaque. A player's Versus id (`vid`) is a keyed hash of the service secret and the Zenith.net user id. Galaxy
tokens are signed `[target, viewer, issued]` and expire after 900 s. Raid seeds come from the secret and the raid id.

## Running it locally

```sh
node tools/versus-local.mjs --port 8790            # in memory; add --file vs.json to keep state
# then open the game with ?versus=http://127.0.0.1:8790&vsuser=Ayla (loopback URLs only)
# or Versus window (K) -> "Local node" form (kept in localStorage)
node tools/versus-e2e.mjs --out report.json        # two headless clients: an async raid and a live raid
```

The local node binds 127.0.0.1 only. It mints dev tokens (`POST dev/token {user}`) and has `dev/unshield`, which
clears the caller's own shields so two-player tests don't wait 72 h. It also runs `upkeep()` once a minute. Unlocking
Versus in a dev game needs the campaign's `sun.5` chapter, or `rc.world.state.story.done['sun.5'] = true` in the
console.

## HTTP API

Every call is `POST <base>/v1/versus/<route>` with a JSON body and `Authorization: Bearer <token>`. The reply is
`{ ok: true, value }` or `{ ok: false, error }`. `error` is a sentence the game shows as it is.

HTTP statuses:

- 401: no token or a bad token.
- 404: unknown route.
- 429: rate limited.
- 503: storage failed ("try again"; nothing was changed).
- 200: everything else, including refusals with `ok: false`.

`GET /v1/versus/health` answers `{ now, dev }`. The client is `VersusClient` in src/net/versus.ts.

| Route | Body | Value |
|---|---|---|
| `session` | `{}` | `{ vid, name, now, season: { id, starts, ends }, ageOk }`: the game's clock offset and the 30-day account-age gate |
| `sync` | `{ job, on, card?, snapshot?, removed?: entryId[], liveOk? }` | `{ now, entries, doc: { shieldUntil, newUntil, lord?, vassals, raidsIn }, season: { id, cp, score, base, rank }, power, incoming, snapshot?: refusal, revenge, owned }` |
| `browse` | `{}` | `{ targets: [{ tok, card, raidable, why, repeat, revenge, vassal, shieldUntil, live, friend, upset }], wide, power }`: the lord and revenge targets (any power), then a random pick of the rivals in the power band (wider when few); raidable first |
| `scout` | `{ tok }` | `{ card, defences, mechs, sails, upgrades, lootCap, lootEstimate, vaults, live }` (never the store itself) |
| `launch` | `{ tok, raid, kit, fleet?, sails, live?, conquer? }` | `{ plan, live, status, lock }`. `raid` is the client's id, so a retry gets the same answer |
| `finish` | `{ raid, log, claim: { hash } }` | The finish view `{ status, outcome, loot, lootPct, settled, mismatch? }` after the replay |
| `settle` | `{ raid, items }` | `{ raid, items }`: the defender's game debited a `loss_settle`, and the attacker gets the `gain` |
| `tribute` | `{ seq, items }` | `{ items }` or `{ dropped: true }`: a vassal's paced payout to the lord, clamped |
| `board` | `{ season? }` | `{ season, rows, me }`: the season ranking |
| `claim` | `{ season }` | `{ season, rank, score, tiers, grants, already }`: cosmetic season rewards, once, for a finished season |
| `live/accept` | `{ raid, kit }` | `{ plan, host: true }`: the defender takes a live raid; their game hosts it |
| `live/poll` | `{ raid }` | `{ status, plan?, t0, outcome }`: the raider waits for the defender |
| `live/send` | `{ raid, msgs }` | `{ n }` or `{ n: 0, over: true }`. Host: frames `{ f: [[tick, inputs]], ack }`. Raider: `{ ins }` |
| `live/recv` | `{ raid, from, wait? }` | `{ msgs, next, status }`: the other side's messages from index `from`. Long-polls up to `wait` s |
| `close` | `{ raid }` | The finish view: closes a raid nobody finished, once its lock is over |
| `alliance` | `{ action, args }` | Alliance Wars: `status, create, browse, join, invite_ok, invite_no, accept, decline, invite (galaxy token), leave, kick, role, open, targets, declare, war, board, sectors` |
| `upkeep` | `{}`, header `x-upkeep-key` | `{ closed, alliance }`. The cron only. Exists only when `upkeepKey` is set |
| `dev/token`, `dev/unshield` | `{ user }`, `{}` | Local node only (`dev: true`) |

### Ledger entries

A ledger doc (`l_<vid>`) holds at most 200 entries. Every entry has an id, and a game applies each id once.

| Kind | Effect |
|---|---|
| `result` | Posted on the defender. It becomes one of the next three kinds when posted |
| `loss` | The defender was offline: the game takes the items |
| `loss_settle` | The defender was online: the game debits and then calls `settle` |
| `defended` | The raid failed: the defender books CP |
| `gain` | The attacker's settled loot |
| `raid_done` | Tells the attacker the raid is over. Carries the items for an offline loss, the CP, the fleet report, and a cancelled raid's refund |
| `tribute_in` | The lord's tribute from a vassal |

## The flows

**Ledger round (`sync`).** The game syncs every 20 s, or every 4 s while the window is open or a raid is near or
running. It sends the snapshot every 90 s. In one transaction on its doc the service:

1. Claims `live`, meaning this game is running (the defender is "at the controls": +25% defence damage, and loot is
   debited by the game).
2. Returns the entries.
3. Drops the ids the game has saved as applied.

Anything the game sends to the service (finishes, settles, tribute) is first saved in the save's **outbox**. It is
re-sent until acknowledged, and posts are idempotent by id.

**Async raid.**

1. `launch`: the game spends one Transfer Rocket (from Earth's store or the backpack) and records the raid in the
   save. The service checks bands, shields, limits (6 launches a day, at most 2 per target in 24 h) and the
   defender's lock, then builds the plan.
2. The raider's game runs `RaidSim`: a 14 s approach, then up to 480 s.
3. `finish` sends the input log. The service replays it, posts the `result` on the defender and `raid_done` on the
   attacker, and books CP in the season ranking.

A conquering full win reserves a vassal slot (at most 3). The vassal then pays 10% tribute for 72 h: paced at one
payout per 600 s of the vassal's game, at most 2% of each stored item per payout. A vassal's win on its lord
liberates it and gives a 24 h shield.

**Live raid.** Both players are online and the defender's game has live defence on.

1. `launch {live}` puts the raid in the defender's `incoming` list (returned by sync).
2. The defender's game accepts automatically (`live/accept`) and becomes the lockstep **host**. The raider's game
   polls `live/poll`, then follows.
3. The raider sends its inputs (`{ ins }`). The host merges raider inputs (side 0 only), steps the sim, and sends
   frames in chunks of 16 with `ack` (the raider messages it has applied).
4. Both games run the same sim, and each one's hash is checked.
5. The host calls `finish` with its log.

The service keeps every relayed raider message as `{i, t, ins}` with the host's last `ack` and frame time. A raid is
**disputed** when either is true:

- A message the host acknowledged is missing from the host log.
- A message was relayed more than 15 s before the host's last frame and never acknowledged.

A disputed raid is called off and the launch is refunded. If no raider ever joins, the raid is called off after 90 s.

**Abandoned raids.** Each launch adds a row to an open-raid index (`vsraids`). `upkeep()` (a cron, or the local node's
timer) closes every raid older than its lock (approach or lobby, plus 480 s, plus 90 s). It replays an empty log:

- Async raid: a failed raid.
- Live raid with no raider: called off and refunded.

`upkeep()` also runs the Alliance Wars round (flush tallies, finalise wars, sectors). A game that lost a raid (closed
mid-raid) calls `close` itself after the lock.

**Seasons.** The season is the calendar month (UTC). Score is power growth plus CP. `claim` grants cosmetic tiers
for a finished season, once per season.

**Alliance Wars.** All of it goes through the `alliance` route, using the hooks in server/zenith-versus/hooks.ts. A
raid between two alliances at war adds war points when it settles (`award`). Doc shapes are in the header of
src/sim/alliancelogic.ts.

## Storage

The flows only use `Io` (server/zenith-versus/io.ts). Every implementation keeps these rules:

- `update(key, fn)` runs `fn` on the current value inside one transaction, and `fn` may run more than once.
- Values are plain JSON.
- Failures come back as `ok = false` and never throw.

### Supabase Postgres (server/zenith-versus/migration.sql, draft)

| Object | Use |
|---|---|
| `versus_docs(key, doc jsonb, ver, updated_at)` | Long-lived docs. Keys: `l_/s_/p_/m_<vid>` (ledger, snapshot, profile, alliance member pointer), `r_<raid>`, `a_<alliance>`, `w_<war>`, `t_<tag>`, `s_/b_<season>`. Size check < 1 MiB |
| `versus_cas(key, ver, doc)` | Optimistic compare-and-set (`ver` 0 = create). `pgio.update` retries up to 6 times |
| `versus_rank(store, key, value)` + `versus_rank_set`, `versus_rank_of` | Season and alliance rankings |
| `versus_audit(at, kind, row)` + `versus_audit_add`, view `versus_suspects` | The anti-cheat trail |
| `versus_forget(vid)` | Right to be forgotten: removes one player's docs, ranks and audit rows |
| `versus_retention()` | Raid records after 30 days, audit after 90 (pg_cron, daily) |

All three tables have RLS on with **no policies**. `anon` and `authenticated` have every grant revoked. The functions
are `SECURITY DEFINER` with `search_path = public`, and execute is granted to `service_role` only. Only the Zenith.net
API routes (server side, service-role key) touch Versus data. The game never gets a database key.

### Upstash Redis (pgio.ts, prefix `rcvs:`)

| Keys | Use |
|---|---|
| `m:rl:<route>:<vid>` | Rate limits (TTL = the cooldown) |
| `m:inc:<vid>` | Live raids waiting for a defender (TTL 150 s) |
| `m:w<war>:r<raid>`, `m:w<war>#A/B`, `mk:w<war>` | Alliance war items and tallies, plus the per-war lexical index `mrange` reads |
| `lk:<name>` | Locks (SET NX EX via Lua): war declare, flush, finalise |
| `d:<ns>`, `dv:<ns>`, `de:<ns>` | Directories (sort ZSET, value hash, expiry ZSET): `vs` (the galaxy by power), `vsraids` (open raids), `awars`, the alliance list |
| `q:lv:<raid>:h`, `q:lv:<raid>:r` | The live relay (lists, TTL) |

Redis holds only short-lived data: losing it drops rate limits, waiting live raids and in-flight relays (the
raids are then closed by upkeep), and the galaxy rebuilds itself from the next syncs. War tallies are repaired from
the war doc on the next flush.

## Anti-cheat

- **Replay.** The result, loot, breaches, structures and fleet come from the service's replay of the log against
  the plan it built. A `claim.hash` that differs is stored as `mismatch` (a `versus_audit` row) and changes nothing.
- **Inputs are sanitised** (`sanitizeInput`): slots, codes and ranges. A raider's relayed inputs can only move
  raider slots.
- **Snapshots are checked** (`checkSnapshot`) when uploaded. The Sun track must be done, techs must be known and
  in prerequisite order, and buildings must be known ids with valid positions and levels 1-10, within the size
  limits. Upgrade levels are clamped to their max and store counts are clamped. Power is recomputed on the service,
  never trusted. A refused snapshot keeps the previous one and is audited.
- **The kit is clamped** to the game data (weapon damage, armour, heals, throws, shield). The fleet must exist in the
  attacker's own snapshot stock.
- **Loot is clamped**: at most 20% of each stored stack (10% with Vault Seals, 5% between friends), stacks under 10
  are never touched, story items never move, and a `settle` can never exceed the plan.
- **Live disputes** (see "Live raid"): a host that drops the raider's inputs has its raid called off, not won.
- **Idempotence**: launch ids, entry ids, tribute sequence numbers and per-raid CP bookings (`Profile.booked`), so
  retries never double anything.
- `versus_suspects` lists players with replay mismatches or disputes in the last 7 days, for moderators.

## Auth: the launcher token (proposal)

Today the Zenith.net launcher starts the desktop game with `--zenith-user=Name#1234 --zenith-party=...
--zenith-role=... --zenith-launcher=1`, but with no credential. The proposal:

1. **The launcher mints a short-lived Versus token** when it starts the game. It calls a new Zenith.net route
   (`POST /api/versus/token`) with the user's session. The route answers a token signed with an HS256 secret only the
   API knows: `{ sub: <user id>, name, age_days, aud: 'rc-versus', exp: now + 15 min }`.
2. **The launcher passes it** as `--zenith-token=<jwt>` (an argument or an environment variable, never written to
   disk), and desktop/ exposes it to the page as `rcDesktop.zenith.token` (not added yet: see "Deploy" step 5).
   src/game/versusconfig.ts already reads that field and only turns Versus on when both `ZENITH_VERSUS_URL` and a
   token are present.
3. **Refresh.** The game asks the launcher's local IPC for a new token before `exp` (the launcher stays running while
   the game runs). Alternatively, `/api/versus/token/refresh` accepts a token that is still valid and returns a new
   one. A refresh is refused once the Zenith.net session is revoked.
4. **The API's `auth(token)`** verifies the signature, `aud` and `exp`, then returns
   `{ uid: sub, name, ageDays, friends }`. The friends come from Zenith.net's friend list and give the friendly-raid
   rules.
5. **The browser build** (no launcher) gets the same token from the Zenith.net site through a sign-in redirect. Until
   that exists, Versus runs only in the desktop build.

The service never stores the token. It stores the `vid` (a keyed hash of the uid), so Versus data cannot be joined
to accounts without the service secret. (The profile doc used to keep the uid as well; it no longer does, and a test
pins that: tests/versus_pgio.test.ts "what the service stores".)

**Built (on a Zenith.net branch, tested on staging; not live).** Zenith.net mints the token (15 minutes, HS256, `aud`
`rc-versus`) and answers refreshes until 12 hours after the launcher's sign-in, refusing banned or deleted accounts
(and, once its session-check migration is on the live database, signed-out sessions). The launcher passes it in the
`ZENITH_TOKEN` environment variable (never on disk or in the process list) and hands a running game a fresh one as
`--zenith-token` every 6 hours. In this repo desktop/src/zenith.ts reads both, the preload exposes
`rcDesktop.zenith.token`, and src/net/zenithtoken.ts keeps it fresh in memory (refresh 5 minutes before `exp`, the
launcher's hand-overs win) for both Versus and the store. The browser build (item 5) is still to do.

## Rate limits and sizes

| Route | Limit |
|---|---|
| `sync` | 1 per second per player |
| `browse` | Every 6 s |
| `scout` | Every 10 s |
| `board` | Every 5 s |
| `launch` | 6 a day, at most 2 on one target in 24 h. A defender takes at most 3 raids a day, then is shielded to the end of the UTC day |
| Request body | Up to 2 MB (a full raid log is about 30-200 KB) |
| Relay message | Up to 16 000 bytes. Larger messages are refused ("split it"), and the game sends frames in chunks of 16 |
| `live/recv` long-poll | Capped by `maxWait` (default 20 s; production: 5). Re-checked every `pollMs` (production: 250 ms) |

Recommended at the edge (Vercel firewall or middleware): 120 requests a minute per IP on `/v1/versus/*`.

## Deploy (the lead)

Steps 1-5 and 7 are built on a Zenith.net branch and run on a staging Supabase project and Redis database (the lead's
notes have the resources and the go-live commands); nothing is live. The Zenith.net side names its settings
`VERSUS_*` (its own Supabase and Redis next to the site's), copies this code with its sync script (recording the
commit), and runs step 7 with `tools/versus-e2e.mjs --url` against a staging-only dev sign-in. Never point a test at
the live database.

1. **Secrets** (Zenith.net project environment, server only):
   - `VERSUS_SECRET`: 32 random bytes. It keys vids, tokens and seeds; rotating it orphans every player's Versus data.
   - `VERSUS_TOKEN_SECRET`: signs the launcher tokens.
   - `VERSUS_UPKEEP_KEY`: protects the upkeep route.
   - `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`.
2. **Database:** run server/zenith-versus/migration.sql in the staging project (SQL editor or `supabase db push`
   from a migration file). Check in the dashboard that RLS is on for `versus_docs`, `versus_rank` and `versus_audit`,
   and that `anon` gets nothing (`select * from versus_docs` with the anon key must fail). If pg_cron is enabled,
   schedule `versus_retention()` daily.
3. **Code:** copy `server/zenith-versus/` and the sim modules it imports (`src/sim/` and `data/`; they are pure
   TypeScript, no DOM) into the Zenith.net repo, or publish them as a private package from this repo. Keep them in
   step with the game version: a replay must run the same sim as the clients. The service should refuse clients
   whose `v` differs (bump `RaidPlan.v` when raid rules change).
4. **API route:** one Node-runtime catch-all route for `/v1/versus/*`:

   ```ts
   import { createVersusHandler } from './zenith-versus/http';
   import { pgIo } from './zenith-versus/pgio';
   import { allianceHooks } from './zenith-versus/hooks';
   import { buildDb } from './sim/db';
   import { defaultData } from './sim/world';
   const handler = createVersusHandler({
     io: pgIo({ supabaseUrl, serviceKey, redisUrl, redisToken }), db: buildDb(defaultData), secret: VERSUS_SECRET,
     auth: verifyLauncherToken, alliance: allianceHooks, filter: zenithTextFilter, maxWait: 5, pollMs: 250,
     upkeepKey: VERSUS_UPKEEP_KEY, origins: ['null', '<the web build origin>'],
   });
   export default async function route(req, res) { if (!(await handler(req, res))) res.status(404).end(); }
   ```

   The handler takes Node's `IncomingMessage` / `ServerResponse` and reads the body itself, so turn off any body
   parser on that route. Construct the db and `Io` once per instance, not per request. Set `maxDuration` of at least
   10 s for `live/recv`. `filter` should be Zenith.net's text filter (names, alliance names, tags).
5. **Auth:** add `/api/versus/token` and `verifyLauncherToken` (see "Auth"). Then add `--zenith-token` to the
   launcher, and `zenith.token` to desktop/src/zenith.ts and the preload (a few lines, in this repo).
6. **Cron:** every 2 minutes, `POST /v1/versus/upkeep` with `x-upkeep-key: $VERSUS_UPKEEP_KEY` (Vercel cron or
   Supabase pg_net).
7. **Check on staging:**
   - Point a local build at staging by setting `ZENITH_VERSUS_URL` in src/game/versusconfig.ts in a local build only.
   - Run `tools/versus-e2e.mjs` against staging (add a `--url` flag, and dev tokens through a staging-only `auth`) or
     two desktop builds.
   - Then confirm: the async raid settles, the live raid runs with equal hashes, `versus_audit` has the rows, and
     `upkeep` closes an abandoned raid.
8. **Ship:** set `ZENITH_VERSUS_URL` to the production API base in src/game/versusconfig.ts, then build and release.
   Versus turns on only for desktop games started by a launcher that passes a token.

## Known gaps

- `pgio.ts` and `migration.sql` have run on a staging stack: a free Supabase project, Redis Cloud over TCP (the
  `sendCommand` transport), and a Vercel preview. The staging e2e (`tools/versus-e2e.mjs --url`) passed there: an
  async raid settled, a live raid kept lockstep over the relay with the service's replay matching, and upkeep closed an
  abandoned raid. The Upstash REST transport (`upstashRest`) is pinned by unit tests only (tests/versus_pgio.test.ts):
  run the staging e2e once against an Upstash database before production uses it.
- Two live-raid bugs only showed over a real network, and both are fixed. First, every host frame send rewrote the
  raid record, so the record writes starved settle's final write; the host's stamp is now throttled to every 2 s or
  when the ack moves, and settle answers 503 if the final write fails. Second, overlapping relay sends could land
  out of order. Now sends go one at a time, the mirror steps frames by their tick, and host frames that arrive after
  the finish still reach the mirror. The local e2e reproduces this network with `--jitter 400`.
- The settle flow is a chain of per-doc transactions, not one transaction across docs. Every step is idempotent (ids,
  `Profile.booked`), and the raid record changes to `done` last, so a crash mid-settle is repaired by the next
  `finish`, `close` or upkeep.
- Live raids poll (`live/recv` long-poll). Supabase Realtime broadcast (`Io.publish`) is wired as best effort, but
  the game does not listen to it yet.
- `browse` picks from the first 1,000 systems of a power band (`dirPairs` in pgio.ts). A band with more than that needs
  a random offset into the ZSET.
- Raids happen on the home area (Earth) only. Loot, tribute and upgrades use Earth's store, as in the Roblox edition.
- Crews (raid parties of up to 4) are in the sim (`RAID.party`), but the game only launches solo or 1-v-1 live raids.
  There is no party invite flow yet.
