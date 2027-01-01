# REQ-1522: Google is offered only the strong pages for 8 weeks

- 7936: `program_settings.search_scope` has a third value, `strong`. It is the one switch, on and back: a trigger sets the switches of the page trees and the count of cities (100), and clears them when it goes back to `full`. 7938 turns it on, in its own file so that no page waits for the settings while the lists are worked out.
- In search: the fixed pages, our cars, landing pages, guides, airports, events, every make, model and model year, the places `app.sitemap_ring_refresh` names (Canada, Ontario and its areas, the regions, airports and 100 biggest cities inside the delivery distance, every place with a landing page), and every page people found in Google (a click, or 5 showings at place 20 or better).
- Out: cars in a place, for sale, search term, detailing and body shop trees of the catalog, renting and owning pages of a model year, partner pages of a place, install pages and place pages of other towns, the numbered pages of the place directory. They answer 200, say noindex and are in no sitemap. robots.txt is unchanged: Google must read a page to see its noindex.
- Language versions of thin pages open and say noindex too. After a switch from the Admin page, copies kept near visitors can show the old answer for about a day.
- `app.search_earned_path` keeps the pages outside the list that people found (`app.sitemap_earned_page` already did for place pages). Once in, a page stays in.
- The watch of 7933 compares the lists from the day after a switch, so the chosen fall makes no To do. 56 days after the switch `app.job_sitemap_counts` makes one Admin To do that asks for the decision.
- Website: `web/src/features/seo/scope.ts` (`inSearch`) is the one rule for a page's noindex beside the switches.

## Guides
- `admin/search-car-pages-landing-pages-and-guides`

## For Admin
- Google is now offered only our strong pages: cars, main cities, airports, guides and model pages. Every other page still opens for visitors.
- One switch changes it: Settings > Vehicle pages > Search scope. Around February 26 a To do asks you to keep it or go back to every page.
