# Integrating The Game Into Your Own Host

The exported Go files are game-specific packages from the existing new-api integration. The complete host is **not included**. The public upstream attribution/reference is recorded in `SOURCE.lock.json`; the reference is not a promise that every custom host helper exists in an arbitrary upstream release.

## Files And Initialization

Copy the allowlisted game `model/gacha*.go`, `controller/gacha*.go` and their companion embedded `model/gacha_*.json` catalogs into your compatible host packages, preserving the new-api import identifiers. Equipment, item design, training, carry, artifact grades, investigations, vigil rites and dispatch desks each have their own catalog. Use the examples in `integration/` to add only game routes and tables. The examples are not an automatic installer and never contact a maintainer server.

Run the complete 16-table migration in `integration/gacha-database.go.example`: the five game/account-state tables, five E-arena tables, four ranked-ladder tables, and `GachaWorldSeason` plus `GachaWorldEntry`. The same example initializes power, arena and ranked seats only after migration succeeds. The host must supply its own user, option/configuration and log stores.

Auto-migrate `GachaPlayer.State` as `GachaDocument` before enabling the mailbox. MySQL must widen `gacha_players.state` from `TEXT` to `LONGTEXT` because a valid mailbox can exceed 65,535 bytes; SQLite and PostgreSQL keep `TEXT`. The column migration preserves the existing document and revision. No separate mail table or conversion of saved JSON is required. In a disposable host, run the fresh/upgrade/repeated-migration matrix and verify a mailbox larger than 64 KiB round-trips unchanged.

Serve the game files at `/gacha/` and the host APIs at the same origin. A navigation link may use `target="_blank"` and `rel="noopener noreferrer"`; no deployment domain or IP is supplied here.

Ship the styles and scripts referenced by `index.html`, including `harbor-mail.css` and `js/mail.js`. The authenticated profile supplies `captain_rules`, `voyage`, `festival` and the current player's `save.mailbox`. Embedded game catalogs such as `gacha_festival.json` are not account stores. Static-only delivery cannot enable the new game actions.

The journal accepts `captain_supply` with the issued Beijing `date:id`; the festival accepts `festival_play` with `date:event`, the expected attempt and the player's choice, or `festival_album` with the issued ISO week and threshold. Voyage chests take a catalog `item_id`. A sweep takes a stage, issued day and count; it never grants a first clear, star, E balance or ordinary battle loot. For an eligible signed mainline dispatch, the server simulates the current squad per needed attempt and verifies that report. The same transaction commits inventory, stamina, task counters and the idempotency receipt.

Expose only the game HTML, CSS, `js/` and artwork as static assets. Do not expose the host's environment/data directories, backend source, development scripts or test files through the game mount.

## External Host Contracts

These dependencies are intentionally referenced rather than bundled as a complete account platform:

| Host Responsibility | Existing Integration Points |
| --- | --- |
| Validated browser identity | `middleware.GetSessionAuthIdentity(c)` must return a server-authenticated session identity, including `UserID`; game controllers reject non-session API credentials |
| Browser login/refresh | `/api/user/auth/refresh`, `/sign-in`; refresh returns the authenticated user and a short-lived access token kept only in browser memory |
| Database and account rows | `model.DB`, host `User`/configuration/log models, `common.UserStatusEnabled`, `common.RoleAdminUser` |
| JSON and API responses | `common.RawMessage`, `common.Marshal`, `common.Unmarshal`, `common.UnmarshalJsonStr`, `common.ApiSuccess` |
| Wallet unit and bounds | 1 E equals 500,000 integer quota; provide compatible `common.MaxWalletQuota`, `common.QuotaRound` and `common.WalletQuotaFromDecimalStrict` behavior |
| Wallet/cache consistency | host-local `cacheIncrUserQuota`, `syncCreditUserQuotaCache`; update caches only after a committed wallet mutation |
| Dialect-safe transactions | host-local `lockForUpdate(tx)`; use row locks on MySQL/PostgreSQL and compatible SQLite serialization |
| Accounting logs | host `RecordLog` and `LogTypeSystem`; do not log credentials |
| Rate limits | authenticated-user-scoped `UserBurstRateLimit`, a game action budget of 60 per 60 seconds, run-start budget of 30 per 60 seconds, and no cached private responses |
| Multiplier-card effects | `model.ActiveCardDiscount(userID, now)` returns the active server-owned discount; integrate it into your own host's multiplier policy if that feature is used |

The model also consumes non-secret host runtime flags such as Redis availability. E-to-token conversion is retired: `token_exchange` is not a valid intent and cannot debit a wallet, including for old clients. Keep PvP escrow and earned site quota separate from game currencies.

This list describes the integration boundary; it is not an implementation of the host's authentication, billing, cache or account management. If you change hosts, implement and test those adapters first. Do not bypass them with test logins, fixed IDs, static tokens or browser wallets.

## Game Requests

The route example lists the game GET/POST endpoints. The browser submits only action intent and server-issued run/card identifiers. Controllers reject unexpected fields, uploaded battle results and local saves. PvP is entered voluntarily through the queue or custom-room lobby; escrow and settlement are server-side.

The refresh interface is a host authentication endpoint, not one of the exported game handlers. Match its response contract in `js/store.js` when adapting your own host. Keep HttpOnly session cookies, trusted-origin/CSRF controls, memory-only access tokens and logout invalidation.

### Mailbox And Gift Codes

Use the existing session-only `POST /api/user/gacha/action`. Every request includes `action` and a UUID `request_id`; reuse that UUID when retrying the same intent. The client selects a message using its exact `save.mailbox.messages[].id`, not its list position. It never supplies an account, attachment contents, XP or resource amounts.

| Action | Additional JSON fields | Result |
| --- | --- | --- |
| `mail_read` | `item_id`: message ID, 1–100 bytes | Marks this player's message read without claiming the attachment. |
| `mail_claim` | `item_id`: message ID, 1–100 bytes | Credits its unclaimed resources and/or captain XP once and marks it read and claimed. |
| `mail_all` | None | Claims all pending attachments in one transaction. An inventory capacity error leaves the entire batch unclaimed. |
| `mail_delete_read` | None | Deletes read messages only when they are already claimed or have no attachment. |
| `redeem_code` | `item_id`: public gift code, 1–40 bytes before trimming | Trims and uppercases the input. On success, sends a gift attachment and records the gift ID as redeemed for this account. |

Configure public promotional gifts in `model/gacha_mail.json`, embedded into the game backend at build time. Each entry supplies a stable unique `id`, uppercase `code`, display `name`, inclusive Beijing dates `starts` and `ends` (`YYYY-MM-DD`), and positive server-defined `resources` quantities. Keep a gift's ID stable when editing its copy or code: the once-per-account marker is keyed by that ID and survives deletion of the letter. Treat codes as publishable game content, not login credentials. Rebuild the game backend to change the embedded catalog.

Mail-enabled reward actions and version-9-and-later battle settlements save the letter in the same transaction. Attachment capacity is checked when collecting; sweep stamina and captain XP are immediate. Battle shards are issued only from eligible sources; claiming a valid letter credits shards but does not recruit the card. `shard_unlock` is a separate transaction for an unowned R/SR/SSR with 20/50/80 same-card shards. Do not repurpose generic gifts to mint restricted shards or rewrite existing attachments.

Daily captain tasks automatically send gold and captain XP attachments when a qualifying save commits. `captain_task` remains a compatibility request with `item_id=date:task` for a completed task not yet mailed; no separate claim is needed to send a completed task's letter, and reading it does not credit its attachments. Scheduled `captain_supply` claims send stamina to the mailbox during the server's 09:00–12:00, 12:00–21:00 and 21:00–24:00 windows (Beijing time, end exclusive). For banked daily progression marks, `contract_claim` and its compatibility alias `daily_contract_claim` share the same daily entitlement. Send the issued day in `item_id`. The dispatch desk uses `dispatch_contract_claim` for its separate signed clause.

### Captain XP And Replay

In current rules the captain earns one XP per point of stamina the server actually spends, up to the captain level cap. This includes starting paid runs, sweeps and paid guild actions. The only other source is claiming daily task XP attachments. Recovering or claiming stamina is not spending it; free runs, replaying a receipt and reading task mail add no XP. Card leveling is capped at the current captain level; card experience is separate from captain XP.

New runs store `rules_version=10` and an issued `difficulty` snapshot (edition, stage key, tier, multipliers and encounter). Enemy stats are fixed at issue; resuming or settling does not reroll a saved report. `profile.difficulty` is for planning, not client input. Training tiers follow completed `s3` and `s6`, not the player's current power. New regular and expedition currency has no daily cap; old issued runs retain their original reward version. Version 9+ records stamina XP at start; version 8 credits that spend once at first settlement; older versions receive no retroactive XP. Historical stars and PvP replays are not recalculated.

### Timed Shops And Summons

- Ship `gacha_market.json`, `gacha_captain.json`, `gacha_world.json` and `gacha_difficulty.json` with the other embedded catalogs. Run both world-table migrations in `integration/gacha-database.go.example` and the updated game settlement worker before enabling the UI. Do not provision a fake host wallet or session.
- `shop` takes an offer ID and the server-issued stock window (`choice`, decimal milliseconds); `shop_refresh` takes the shop and window, `use_stamina_pack` the pack ID. The server calculates price, currency and remaining stock. A paid refresh affects only one player's chosen shop; midnight alone does not restock. The current 30-point direct purchase respects natural capacity; bagged 30/60/120 packs can exceed it.
- Each account independently has one free single draw per Beijing day **per** gem/chip pool. Then submit the explicit method (`choice`), never an amount to debit or an automatic alternate currency. A dedicated ticket or 8 tokens buys one draw. Nine daily tasks count committed work (batch equipment/skills count actual steps); `captain_chest` takes the issued `date:threshold` and sends the earned attachment once.
- `GET /api/user/gacha/world` shows the featured SSR, open interval, my points, live top twenty, and any earned prior-season claim. `world_pull`, `world_chest` and `world_rank` use a server season key and the authenticated action transaction. Draws spend only limited tickets; Friday night closes draws, not earned claims. Tie order, chest eligibility and final standings are computed by the server. Card sources in `gacha_catalog.json` are allowlists; an omitted list means ordinary summon only.

### Fleet Directory And Rankings

Register the session-only, uncached `GET /api/user/gacha/fleet`. Use `board=directory` for open guilds (12 per page, pass `next` as `after`). The five ranking boards are `power` (active squad), `collection` (distinct owned cards), `guild` (weekly contribution), `arena` (settled arena wins) and `stars` (dungeon stars). They return the top 50 and `my_rank`, `my_value`, `my_name` and, when available, `my_level`, including positions beyond 50. Ties use registration order. Public rows contain display aliases or guild names, the metric, optional captain level and up to four public cards (`team`: catalog ID, level and star only). Listed guilds also expose member count and the public recruitment code; private guilds remain unlisted. Players without a squad can still rank for collections and dungeon stars.

Dungeon stars sum the server's single best rating for each distinct story, hard and nightmare stage across all four chapters (up to `star_limit`, currently 156). Resource dungeons, rifts, repeated clears and sweeps add no extra stars. `InitializeGachaPower` also backfills the versioned fleet projections, including rows already indexed by a previous edition. It does not rewrite save documents or revisions. The independent `#rank-demo-stars` preview works without a session, and the same hash suffix supports each of the other four ranking keys. All demo identities and scores are fictional; the preview does not read or write rankings or rewards.

Auto-migrate `GachaPlayer` **before** running `InitializeGachaPower`: it also backfills the new derived recruitment and collection columns in batches using revision checks. No changes to stored game JSON, combat snapshot versions, or site balances are needed. Existing guilds stay unlisted until the founder opts in. The current client offers that choice on creation via `guild_create` with `enabled`; `guild_listing` changes it later. Reuse the existing guild member/leader transaction for `guild_supply` (`item_id=charts|timber|lamps`) and `guild_supply_claim` (`count=1|2|3`). Every intent uses the regular UUID receipt. Daily participation and weekly claims survive membership changes. Test fresh and upgrade schemas and repeat the backfill on SQLite, MySQL and PostgreSQL as part of the host matrix.

## Card Cultivation And Item Draws

`GET /api/user/gacha/profile` publishes `cultivation` (crews, weapons, milestones, shards, sockets), `equipment` (gear quality and star gates), `artifact_grades` (graded item progression), `training` (colours, effort, XP books and skill costs), `carry` (wearer sets) and `items` (item guide). Catalog entries are not inventory grants. Actions use the existing authenticated game route, normal UUID receipts and one transaction. A request may select what to spend; it never establishes ownership, inventory, experience, draw results or stats. These extensions add fields to game JSON, not SQL tables or a new wallet service.

- `star`, `potential_unlock`, `weapon_upgrade`, `weapon_awaken`, `use_manual`: `girl_id`. `weapon_engrave`: `girl_id` and `choice`. All members of a collection crew must be owned, even if none are deployed. R/SR/SSR cards have 2/4/6 bonds; bonuses to a given stat add up to the configured cap. Role-specific star passives apply in combat at 3/6/9/12 stars.
- `gear_upgrade`, `gear_auto`, `gear_star`: `girl_id` and `item_id` (`weapon`, `head`, `hands`, `body`, `feet`), not a target level or spend. The server computes payable steps for the selected slot from committed inventory. `weapon_level` is still the single source for weapon reinforcement; other levels and all gear stars live in the card’s `equipment` map. An absent entry means built-in, untrained gear, not a missing item.
- `shard_decompose`: `girl_id` and `count` in whole groups, after reserving unlock/next-star shards. Check `decomposition.item_id` and `decomposition.quantity` in the receipt for forge ore; historical receipts can still report `dust`. `salvage_dust` takes only `item_id` and converts one group of old dust per transaction. No dust substitutes for missing card-specific shards.
- `iv_roll` takes only `girl_id`. Each roll costs 160 gold and one solvent; zero through five locked stats cost an additional 0/12/64/195/335/560 tokens. Values may decrease. `iv_lock` takes `girl_id`, stat `choice` and `enabled`; it is free. An unrolled card cannot be locked; a fully locked card cannot be rerolled.
- `draw_gems` and `draw_chips`: use `count` of 1 or 10 with the intended method (`free`, `ticket`, `token`); free draws are single only. Settlement returns `artifact_payment` and `artifact_loot`. Template odds and the seven weighted qualities do not depend on payment. `convert_tickets` takes only `item_id` (`gem_ticket` or `chip_ticket`).
- `gem_socket`, `gem_remove`, `chip_remove`: `girl_id` and 1-based `count` (position). `gem_equip` and `chip_equip` also take `item_id`; `chip_lock` adds `enabled`. A stackable chip ID encodes its family and position, e.g. `aegis_3`. A lock protects the installed chip from both removal and replacement.
- `gem_level`, `chip_level`, `gem_rank`, `chip_rank`: `girl_id`, 1-based `count`, and exact equipped `item_id`. Level 1–120 increases base stats; rank 1–12 advances effects, subject to level gates. Old bare and `@N` stack keys remain valid and distinct; operations return canonical new keys where needed. Do not parse the labels, merge qualities or strip a suffix on removal. Legacy refine intents retain their compatibility path; new clients use the two explicit axes.
- `card_breakthrough`, `effort_promote`: only `girl_id`. Each breakthrough checks current level (not stars or peak level) against `grades[].plus_levels` or the next grade's entry `level`. With `n` previously completed steps including colour changes, charge `ink_base + ink_step*n + n*(n+1)/2` ink and `floor((n+1)/seal_interval)` seals together. Same-colour steps increment `training.plus`; crossing increments `training.grade` and resets only `training.plus` to zero. Neither step changes the card's level, XP or peak level. `effort_train` / `effort_train_max`: `girl_id` and `choice` of stat. Twelve stages have five bars (160 through 33,000 each), ten trainings per card per Beijing day. Migrate old stage progress once, proportionally, without granting materials.
- `card_feed`: `girl_id` and `materials`, a map of selected experience-book IDs and positive integer quantities. No XP or target level input. Validate the full offer, consume small books first, stop at the current captain level (at most Lv.150), and return `feed.{spent,experience,level_before,level_after}`. All card XP sources share the same nonzero Lv.0 threshold and veteran/master curve.
- `skill_point`, `skill_auto`: `girl_id` and `choice` of `normal`, `rage` or `passive`. `skill_buy`: `count` only. One point regenerates per 20 seconds up to 20; buying a point costs 120 gold and is never implicit. With `n` already learned on this line a step costs one point and `30+8n+4n²` gold. Breakthroughs also charge `180+90n+110n²` gold (count completed steps across colours); effort charges `90+40n+25n²` per training (zero-based stage), using effort stones before ink. All materials, gold and progress commit together.
- `carry_craft`: `item_id`; `carry_equip`: `girl_id`, `item_id`; `carry_remove`: `girl_id`. `carry_inventory` counts unequipped copies, `own.carry` is the one worn item. Replacement returns exactly one old copy. Only distinct items from the same set worn by deployed cards unlock its wearer passives.
- On upgrade, absent cultivation fields mean untrained/empty, with no compensation grants. Standard victorious runs issued under loot v5+ give armor materials, v6+ also gives route badges/training drops, v7+ also supplies new experience books and eligible vigil/contract progress. Retreats, special modes and old settlements do not retroactively mint them. Unversioned PvP retains pre-workshop combat; power v5 retains the original pairs; v6 retains its larger pair catalog and original gear; v7 freezes crews, held items and the original effort/skill/refinement scaling. Power v8 adds advanced training, graded artifacts, vigil formations and the active leader relic. Existing battle reports are not recalculated.

Run the existing power-index initialization on upgrade and ship all embedded catalogs with the Go game extension. Update the game backend and static files together; static-only changes do not require an image rebuild but cannot enable new authoritative actions.

### Vigil, Cases And Dispatch

`profile.vigil`, `profile.cases` and `profile.dispatch` publish rules, not entitlements. All writes use the existing authenticated action transaction, shared player lock and idempotency record. No new wallet, workers or tables. For every action below, `request_id` is still mandatory; the client must not submit a win, score, budget or reward.

| Intent | Parameters beyond action / request ID | Server check |
| --- | --- | --- |
| `vigil_bind`, `vigil_ascend`, `vigil_refocus`, `vigil_ground`, `vigil_stance` | `girl_id`; path `choice` for binding, aspect `choice` only at the second rite or refocus, `enabled` only for stance | Once bound, the path persists. Freeze witness and stance at run issue; verify the saved win, daily limit, currency, clues and strain when applicable. |
| `case_open`, `case_step`, `case_close` | Open: `item_id` (case template), optional owned `girl_id`. Step/close: issued run `item_id`, expected `count` (next act / completed acts), `choice` | The server freezes leader specialty, advances clues/pressure, records one outcome per run, limits two different cases and ten evidence units per day. `casebook.endings` survives the daily reset. |
| `relic_bind`, `relic_wear`, `relic_store` | First two: `item_id`; store: no extra fields | Require the exact archived ending and pay its evidence once. Only the first deployed unit gets both benefit and cost. |
| `clock_align` | `item_id` = issued Beijing date, next guess `count`, three-symbol `choice` | Match server-generated positional clues; reject duplicates, stale attempts and already-settled awards. |
| `contract_sign`, `dispatch_contract_claim` | Issued date in `item_id`; sign additionally takes owned leader `girl_id` and clause `choice` | Mutually exclusive signature; no implicit squad change. Matching runs issued after signing and settled the same day use the issued squad. Eligible mainline sweeps must pass a fresh server report for the current squad; an old three-star rating alone never advances the clause. Manual claim once. |
| `route_step`, `route_bank` | Issued date, next row / current depth as `count`; only step takes lane `choice` | Check adjacency and fuel before the move, bank only carried cargo, or bank automatically on arrival. No parcel on loss. |
| `mosaic_place` | Issued ISO `week` as `item_id`, expected page `count`, and `choice` e.g. `aab-acb-ccb` | Validate 3 connected triominoes, 1 core each, exactly 1 straight; three one-time pages per Beijing week. Invalid layouts do not spend anything. |
| `mirror_trial` | Issued date, expected try `count`, two distinct loaner IDs in `squad`, and tactic `choice` | Build a temporary standard roster, run the authoritative battle simulator with the date's conditions, verify the objective. Up to three tries; no character, stamina, E or standard dungeon rewards. |
| `cipher_guess`, `cipher_practice` | `item_id` = `day:round` (`round=0` for the daily); guess adds next attempt `count` and four-digit `choice` from `0`–`5`, not feedback | Server scores exact and misplaced symbols without counting a symbol twice. Five guesses on the rewarded daily board; four on each optional unranked practice board. |

Keep the cipher generation seed in the private player-document envelope only. Do not return it, answers or solver state in profiles, action receipts or ranked snapshots. Optional desks hide on older hosts without their corresponding profile rules. Do not enable new clients against an unpatched action handler.

## Ranked Arena

Install the four `GachaLadder*` tables and the session-scoped read routes from `integration/`. After the host account tables exist, `InitializeGachaLadder` seeds 100 NPCs on an empty ladder and retains existing seats on subsequent runs. Run the host worker in `integration/gacha-ladder-worker.go.example` after migration. It settles at Beijing 21:00; a missed tick is caught up before the next successful rank mutation. Neither ranked challenges nor their claims touch E balances or the E matchmaking allowance.

`ladder_join` opts in to asynchronous defense and saves the current squad. `ladder_defense` refreshes the snapshot. `ladder_leave` removes the active seat, but preserves earned claims, battle history, daily usage and cooldown. Rejoining appends to the tail. `ladder_challenge` verifies `opponent_id` and `count` (expected position); a stale quote changes no balance, rank or attempt. `ladder_claim` uses the entitlement date as `item_id` and commits the inventory delta, claimed marker and request receipt together.

Under the SQL gate, settlement removes disabled and missing accounts and compacts positive ranks **before** pricing any new entitlement. The worker and request-time catch-up use the same order, so a leaderboard read is not required for promotion to count. During downtime, overdue unissued entitlements use the eligible ranking observed when settlement resumes; the host does not supply historical account status. Existing mail is not rewritten. A valid last-minute challenge can change the cutoff rank; a challenge processed after the cutoff settles the due reward before swapping ranks. Free ranked play has a rank neighborhood, not a power-difference restriction; per-match consent and symmetric power checks for E play still apply.

## Validation In A Host

Run these commands from your **own compatible host checkout**, inside the shared capped test container:

```sh
GOMAXPROCS=1 go test -p 1 -parallel 1 ./model ./controller -run TestGacha -count=1
```

`model/gacha_game_test.go` accepts `TEST_MYSQL_DSN` and `TEST_POSTGRES_DSN` for your own disposable databases. Set `GACHA_REQUIRE_DB_MATRIX=1` when validating all three engines so missing configured database targets fail instead of silently skipping. Never point these variables at production data.

The root game package has no host `go.mod`, complete database bootstrap or host image. Running `go test ./...` directly in this directory is therefore not a supported standalone-server test. Browser mocks and source audits do not substitute for host integration and database tests.
