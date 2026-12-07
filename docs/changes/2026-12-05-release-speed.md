# REQ-783: releases stay fast (small trains, a gate for each branch, a nightly full run)

Owner, Dec 5: "Fix how long this is taking permanently".

## What changed

- ci.yml: the browser jobs wait for the fast gates, stop a shard after 40 failures, and the base database is cached.
- New branch-check.yml (the gate a branch passes before its head is accepted), nightly.yml (full suite every night),
  scripts/affected-tests.mjs, check-date-safe.mjs, check-train-size.mjs, head-accepted.sh.
- docs/release-process.md and CLAUDE.md: the rules.

## Guides

No guide change: the change is to how the code is tested and released, and no screen changes.
