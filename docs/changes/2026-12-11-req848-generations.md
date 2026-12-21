# REQ-848: car SEO pages grouped by generation (migration 6300)

Owner, Dec 10 2026: "For karma cards with the SEO pages, if there's a card that has like 3 or 4 model years that are the same in a generation, then the SEO page should be for that generation, and then within that it should list each of the model years. So for example, like a 2021 Mercedes-Benz C300 is the exact same as a 2020 Mercedes-Benz C300. So both of those years should be listed, and it should be grouped up for a generation, so that that generation hits the SEO and people that search for the year show up to the same page, because the 2020 and the 2021 page will probably be the exact same. That's a great way to combine pages."

Done when: a run of consecutive model years with the same EPA powertrains and the same Canadian trims has one page, the newest year's; that page is titled "2019-2021 Make Model", lists every year of the run with its fuel use; an older year's URL (and its trim, place and colour pages, in /cars, /buy and /t/<term>) answers 301 with the same page of the newest year; older years and their trims leave the sitemaps.

## How
- `app.vpage_gen_all(make, model)` (6300) groups years by a signature: each powertrain's model, engine, drive, transmission, fuel and ratings, plus the trim slugs. EPA ids and fuel prices are left out because they change every year. A year with no data is its own run. `public.vehicle_generations(make, model)` is the page read.
- `app.vpage_all` and `app.vpage_trim_indexed` (wrapped, the old bodies kept as `_pre6300`) drop the older years of a run and their trims, so the stored sitemaps and IndexNow stop listing them at the next job run.
- `web/src/features/vehicles/data.ts` `toGeneration` answers the 301 before the page loads (cars route and twin trees). `YearView` shows the generation section; `YearsTable` links each year to the run's page.
- `app.vpage_inventory` counts the cars of every year of the run (year and trim pages), so "Our cars" covers the whole generation. `app.vehicle_language_paths` names the run's newest year, and `/<lang>/cars/...` of an older year answers 301 (`generationPath`).

## Limits
- "What changed" on a multi-year page is left out (the page has only the newest year's previous year, which is in the same run).
- With the rules index mode, the sitemap gate (vpage_all) still counts only the newest year's cars; the default mode (all) is unaffected.
- Test: supabase/tests/99_r35c_change_vehicles.sql (the REQ-848 block).

## Guides

No guide change: a public page grouping, with no portal screen, button or step.

## Hotfix 6301

6300 made public.vehicle_generations security invoker; the website calls as anon, app.vpage_gen_all is service role only, the page code swallowed the refusal, and nothing was grouped on production. 6301 makes it security definer like the other public vehicle reads. The test checks the flag and anon execute.
