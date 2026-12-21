# Release runbook

The steps of a release, from the merged branch to the owner's last click. Release 35 (part M) added steps 5 and 6.

1. Merge the release branch and let `ci` run once (the whole suite in one run; `docs/ci-minutes.md`).
2. Run `ci` with `deploy`: the database migrations, then the Worker (`web/README.md`, Deploy).
3. The deploy job starts `guides` (`auto`) and `gsc` with `submit=true`, `warm=3000` and `indexnow_rounds=10`.
4. Check Admin > Settings > Search: IndexNow's last answers and back-off, and the index coverage sample (indexed of the
   addresses Google knows, the priority pages, and the long tail's unknown ones apart).
5. The `gsc` run resubmits every planned sitemap (`submit=true`: `web/scripts/gsc.mjs` submits the whole plan again).
   Each page's `lastmod` moves when its content does: its own date, or the content epoch when the facts every page
   shows or the templates change (migration 1100, `public.seo_content_epoch`).
6. **Owner, by hand: Validate fix.** In Search Console, Indexing > Pages, open "Crawled - currently not indexed" and
   press **Validate fix**. Google has no API for this button, so no workflow can press it; the `gsc` run's summary
   reminds you with this step. Press it once per release that changes the programmatic pages, after step 5 has run.
   Validation takes Google up to a few weeks; its progress shows on the same page.
7. When the sourced page data should be refreshed outside its weekly run (a new car model in the fleet, a corrected
   spec table), run `seo-data` by hand (`gtfs osm specs`, or `csv` with a curated table's https address).

## Urgent hotfix rule (REQ-522)

An urgent hotfix deploys **at once, as soon as its tests pass**. It does not wait for a scheduled hour, a morning, a
batch or a second release (the owner, Nov 10: "No, don't wait until 8 AM. This shit is urgent."). The normal release
follows REQ-424: it deploys when the full suite passes.

What counts as urgent: a live outage, a payment or money error, a security hole, data shown to the wrong person, a
sign-in or booking path that is broken for everyone. Anything else is a normal release.

Steps:

1. Branch from the live commit, fix only the fault, add the test that would have caught it.
2. Run the targeted tests and the type check. When they pass, run `ci` with `deploy` at once (step 2 above). Do not wait
   for the rest of the queue.
3. Tell the owner what changed in one message, with the commit and what to look at.
4. Write a note `docs/releases/hotfix-<date>.md` (the older ones in that folder are the pattern) and fold the fix into the
   next release branch so it is not lost.
5. Run the release checklist below for the parts a hotfix touches.

The owner's hold on the combined release (everything built, bugs fixed, audits done) does not stop a hotfix for a live
fault; it stops the normal release only.

## Release checklist (every release, including a hotfix where it applies)

- [ ] The full suite passed (or, for a hotfix, the targeted tests and the type check).
- [ ] Guide chapters changed where a screen or step changed (`docs/guides`, or "no guide change" in the change note).
- [ ] `docs/changes/<date>-<name>.md` written, with REQs, migrations and tests.
- [ ] **Partner knowledge base refreshed** (`docs/ops/partner-knowledge-base.md`): read it against the release, fix any
      line the release made wrong, set its "Last refreshed" line to the release name and date. The Claude Doc copy
      "CarmaCars knowledge base" is updated from it in the same step. The knowledge base never holds passwords, keys,
      renter personal data, VINs or plates.
- [ ] **Partner handoff doc refreshed** (`docs/ops/partner-handoff.md`): the "Work in hand" section matches the open
      items; the teamwork line is still there.
- [ ] Owner setup guide (`docs/runbooks/owner-setup-guide.md`) lists any new owner step as one paste and one click.
- [ ] The owner is told what changed.
