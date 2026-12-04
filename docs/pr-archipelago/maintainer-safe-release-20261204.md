# Maintainer Release Policy - 2026-12-04

This policy supersedes the earlier progression and raid balance proposals in
this PR. Historical reports and screenshots describe their recorded candidate,
not a validation of the final maintainer revision.

## Preserved Published Rules

- Captain XP cost remains `20 + level * 10`, including level 75 and above.
  Earned XP and captain levels are not reduced or reset.
- Guild XP thresholds remain `0, 1800, 6000, 14000, 28000, 50000, 82000,
  126000, 184000, 260000`. The proposed 200-day curve is not enabled.
- An existing maximum-level guild remains maximum level regardless of its
  current member count. This release never creates a capacity-based downgrade.
- Growth schema 5 retains version-2/3 XP unchanged, maps original version-0
  progress by level, and accepts version-4 growth records by preserving their
  level and within-level progress. Existing historical repair audits are
  validated and retained, not applied again.
- The five published guild bosses retain their HP, attack, defense, reward
  quantities, mechanics and descriptions. They do not receive the proposed
  20x HP, 2x attack/defense or additional affliction lists.
- Five additional even-level bosses and independent raid selection remain.
  Their stats interpolate the original tiers rather than the rejected
  multiplied tiers. Only these new bosses use the additional affliction lists.
- Migration from the published version-3 raids preserves exact remaining HP,
  contribution records, clear bits and reward entitlements for the old bosses.

## Artwork

172 large character WebP images use high-quality lossy RGB compression while
retaining their original dimensions and exact decoded alpha channels. Their
combined size decreases from 295,912,954 to 40,692,314 bytes. The other 152
runtime WebPs are unchanged. Source hashes, permission declarations and the
six specifically licensed `xs039` files are retained. Current runtime hashes
and compression measurements are recorded in `assets/PROVENANCE.json`.

## Release Checks

Run the complete frontend and release checks again after this revision. Backend
acceptance requires the current candidate's real SQLite, MySQL and PostgreSQL
regressions and same-database upgrades from published main `90466f8`.
Earlier CI results cannot be reused as proof for the modified backend.

Production deployment must additionally preserve private host integrations,
back up changed files and game tables, compare the current host hashes, and
verify wallet and player-state preservation at cutover. Build and heavy test
containers continue to use the shared half-CPU wrapper; production limits
must not change.
