# REQ-1512: one page for one search, and the search week

- 7916: a place with a landing page, and a way of renting with one in Toronto, has that one page. The second address (/car-rental/toronto-on, /car-rental/suv-rental/toronto-on, /car-rental/yyz-airport and so on) moves to it, leaves the sitemaps and is linked from nowhere. `places.landing_slug` follows the landing pages by a trigger; `app.place_hub_link` is the one rule for an address.
- Why it broke: the rule of 0095 looked for the place slug `toronto`; the live slug is `toronto-on`.
- Another search keeps its own page: only the first term of a landing page moves ("car subscription" stays beside "monthly").
- 7917: `app.job_seo_week`, Mondays 14:40 UTC, stores the week in `seo_weeks` and makes one Admin To do when a figure falls or does not arrive. Shown on Settings > Search > Status and in the connector's search_console_issues (`weeks`).
- The Search Console sample asks the main pages (landing pages, cars, guides, site pages) in turn, 4 in 10 of each run, so each is asked about once a day.
- The Growth agent asks the 20 renter searches before the accident questions every week.
- 7933 (hotfix, the same day): 7916 compared `landing_slug = 'toronto'`, which is null for a place with no landing page, so the sitemaps lost nearly every rental page of smaller places for two hours (the pages stayed open). The compare is never null now, a test has a place with no landing page, and `app.job_sitemap_counts` counts the offered addresses by kind four times a day, from the same stored lists the sitemap index reads: more than a tenth under the best of 7 days makes one Admin To do.

## Guides
- `admin/search-car-pages-landing-pages-and-guides`

## For Admin
- Settings > Search now shows one line a week: clicks from searches, searches on page one, main pages in Google and AI answers that name us. If one falls, you get a To do on Monday.
- If the number of pages we offer to Google falls by more than a tenth, you get a To do the same day.
