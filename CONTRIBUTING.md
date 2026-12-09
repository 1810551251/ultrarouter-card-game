# Contributing To The Card Game

Contributions target the game only. Do not add the host dashboard, provider relay, QQ system or production deployment configuration to this repository.

- Describe the player-visible issue, expected behavior and tests in a focused change.
- The character/stage catalog is `backend/model/catalogs/gacha_catalog.json`. Keep card and artifact rules in `backend/model/catalogs/gacha_cultivation.json`, five-slot gear rules in `backend/model/catalogs/gacha_equipment.json`, and item quality/source/use descriptions in `backend/model/catalogs/gacha_items.json`. The browser reads the workshop catalogs from the authenticated game profile; never use display text to determine a reward.
- The browser submits intent, never authoritative saves, victories, rewards, balance changes or ownership claims.
- Keep card breakthrough and effort/skill budgets in `backend/model/catalogs/gacha_training.json`, wearable recipes in `backend/model/catalogs/gacha_carry.json`. A new combat rule must preserve historical matchmaking and defense snapshots, and a new drop must be gated by the issued run version. Put a PR walkthrough in its own reviewed `docs/pr-*/` directory, separate from the game archive.
- The artifact-grade, vigil, cases and dispatch catalogs are separate from the item atlas. Keep puzzles as player decisions, not client-calculated reward claims. Daily actions carry the issued game date or run ID and an expected move number when needed; weekly maps carry the week and expected page. Only the player document codec may serialize the private cipher seed. Never include it in profiles, public receipts, frozen teams or logs.
- `npm test` selects UI checks for staged, unstaged and untracked changes. Use `npm run test:plan` to inspect the selection, or `npm test -- --base <commit>` to compare a branch with its base. It never automatically appends combat suites. Use `npm run test:module-ui` for the bag/cultivation/tower UI and explicitly request `npm run test:all-ui` for all non-combat UI checks. Run `npm run test:release` only for preview/release changes.
- GitHub Actions uses the same selector against the PR base or previous push. Full UI checks are a manual workflow input. `consolidated-database` runs automatically on push and pull requests with real SQLite/MySQL/PostgreSQL authority and transaction checks, fixed reward tests, and baseline-to-candidate upgrades. It uses the shared hard CPU cap and excludes standalone combat/balance suites and the economy follow-up.
- Go tests run in your own compatible host checkout. Database behavior changes require real SQLite, MySQL and PostgreSQL verification, including upgrade and idempotency cases when migrations change. A browser mock or source scan is not a backend test.
- Preserve authenticated-session checks, request IDs, row locking, wallet escrow and committed-only cache updates. Never use real production accounts or data as fixtures.
- Use one shared half-CPU wrapper for builds and CPU-heavy tests; do not run uncapped parallel jobs. `scripts/build-half-cpu.sh --run` also caps foreground test containers.
- Run `python scripts/audit-release.py` before packaging. Never put connection details, credentials, logs or private database files into a PR, issue, screenshot or test output.

Retain the original new-api / QuantumNous identifiers, AGPL terms and notices. Record the source and permitted license for new art separately; AI generation alone does not establish redistribution terms.

发布检查同样按改动选择：`npm run test:release`；只有显式执行 `npm run test:all-release` 才运行完整发布检查。默认检查不附带战斗套件。
