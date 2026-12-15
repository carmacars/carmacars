# REQ-851: indexed share by family, the place ring, links to the ring first (migration 6580)

Why: Google crawls 4,000 to 10,000 of our pages a day. The place sitemap files listed about 6,900 places for every term (about 250 files), so the sitemap asked Google to read millions of addresses it will not reach. The plan in REQ-851 says to ask for the best pages first and grow by what Google indexes.

- **Share by family.** `app.gsc_family_shares(days)` adds the gsc workflow's sample by kind of page (car, place, vehicle, guide, other). Read it in Admin > Settings > Search ("Indexed share by page family", by week), and through the connector (`search_console_issues`: `families`, `sitemap_place_ring`).
- **The ring.** `program_settings.sitemap_place_ring` (Program settings, Sitemaps) is how many places a term the place sitemap files list: the biggest by population first. Countries and provinces are always listed. Empty lists every place. The places are kept in `app.sitemap_ring_place`, refreshed by a trigger when the setting changes. Every page stays live, linked and open to crawlers.
- **The job.** `app.sitemap_ring_tick()` runs daily (08:20 UTC). With at least 100 known place addresses inspected in 7 days and at least half indexed, the ring grows by `sitemap_place_ring_step` (500), once a week, up to `sitemap_place_ring_max` (20,000). Each growth is in the audit log (`sitemap_ring_grown`). Below half, nothing changes.
- **Links.** `nearby` and `children` on a place page list the places inside the ring first (distance order within each group), so Google finds the sitemap's pages within a click of the hub.
- **Demand.** The growth agent's weekly search job (`office-agent/briefs/growth.md`) reports the shares and lists the listing and backlink work for a person to submit.

Not done on purpose: no ring on car, vehicle or guide files (they list every file already). Resubmit sitemaps after the deploy (REQ-930): gsc workflow, submit=true.

## Guides
Chapter `admin/search-car-pages-landing-pages-and-guides` (section "Index coverage"): docs/guides/content/admin.json now describes the family card, the ring settings, the daily job and the noindex rule outside the ring. The in-app guide is published by the guides thread's generator.

## Towns outside the ring (6581)
A city or neighbourhood page, and the year-in-a-place pages (and their /t/, /rent-vs-own and /buy twins) of a town outside the ring, answer noindex, follow with the canonical on the year or term page. They stay live and linked. They rejoin by themselves when the ring reaches the town (Search Console showed 3.5M such pages crawled and not indexed).

## For staff
- No change for staff.
