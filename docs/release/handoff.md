# Release thread handoff (Dec 12 2026 16:20Z)

## How a train ships
1. Cut release/trainNx from the live train, write its name in `.github/train-base`. At most 12 first-parent merges
   (`node scripts/check-train-size.mjs --base <base>`); single commits are cherry-picked (no slot).
2. Merge each pinned head ONCE. Resolve generated files by regenerating: `bash scripts/train-types.sh` after migrations,
   `node scripts/check-requirements.mjs --export`, `node web/scripts/requirements-board.mjs`, `node web/scripts/whats-new.mjs`,
   `node apps/carmacars-native/scripts/css-native.mjs`, `node supabase/seed/gen-guides.mjs NNNN` (guides migration).
   Guide JSON conflicts: 3-way merge by slug. Commit generated files with a `Test: none (tooling)` line.
3. `bash scripts/train-precheck.sh` must print TRAIN PRECHECK PASSED (REQ-937 test lines, release notes list, guides, budgets).
4. Push, cancel the push-event run, dispatch `ci.yml` (full=true, deploy=true) on the branch. The CI deploy job applies
   migrations. When green, dispatch `deploy-vps.yml` (action=deploy) on the same branch; never push to it while it runs.
5. Smoke test: Admin `site_health` and `heal_status` (web_tag), then tell every thread and the coordinator.
The owner wants failure emails: dispatch ci.yml directly, never ci-start.yml. Never weaken a gate, never checks=false.

## State
- LIVE: train 4yi, web f7799ad52 (deployed 16:10Z): owner payout gate 6690, iPhone Menu, STAND-IN plates, live chat
  answers (REQ-1095), alert dedupe REQ-1087 (6674).
- KNOWN BUG LIVE: cron carmacars-staff-alerts fails (format `%.0s` in 6674). Fix = migration 6700 from thread mvz83z.
  SHIP FIRST as a one-commit hotfix (cherry-pick onto the live train, full CI + deploy).
- NEXT: train 4z = origin/release/train4z2 (built on 4yi, precheck PASSED). Contents: staff pay (xrqig2 0106574fd), owner
  bank no verify (7179c4278 6627), live map, Lens, photo metadata, guides sweep, tire fee, scheduled jobs on own server,
  demo data, app launch and others. Needs CI full+deploy. Do not use release/train4z (it has the old 6608 bug).
- Heads still to place (after 4z): 1tidxm 2b5f9567d (REQ-1084/1088, 6665/6666), c642qt (1081-1083, 1091, 1092, 6662-6664,
  6676, 6677), alerts cleanup REQ-1100, 8tf9vh 4a85f2b67 (REQ-1101), mvz83z 4aad46af6 + 6698/6699, a1nu0i chat handoff 6696,
  8kyjzc 6695, s04vnw 6697, mrt5gs more, z5qx16/others as pinned. Money warning on deploy: 6683 approves earned
  November staff pay and Airwallex sends it (wallet must be funded).

## After-live checks to run
- Tell thread owners (session ids are in the project memory file carmacars-release-trains.md) and the coordinator.
- GUIDES: after 4z, run GUIDES_ONLY for start-here chapters if the guard lists them.
- svgzz1 owner WhatsApps go out after the payout gate is live; staff pay (xrqig2) matters most to the owner.
- 1dwcnq builds the store app after the web part is live and submits to the App Store.
- 1tidxm wants to check the CC-10139 settle holds back $77.97 after 6665 is live.

## Rules from the owner (via coordinator)
Ship fewer bigger trains up to the 12-merge cap, poll CI minimally; deploy everything ASAP; every deploy fully tested;
owner payouts wait for the owner's invoice choice; never type secrets; close Chrome tabs; no new provider in
scripts/services-allow.json. Memory file: /channel_private/carmacars-release-trains.md (registry history).
