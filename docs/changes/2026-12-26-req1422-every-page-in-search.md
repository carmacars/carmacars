# Every page is offered to Google (REQ-1422)

- Every page that exists says index and is in a sitemap: the search term, for-sale, detailing and body shop pages, every town and neighbourhood, every tracker install page and every renting and owning page. Migration 7792.
- Not offered, on purpose: pages that were removed (they forward), private and signed-in pages, example cars, a language that is not fully translated, and tools such as Compare.
- The car-in-a-place sitemap files are worked out from one stored list. Before, a crawler reading one made about 80 database reads, which overloaded the site in December.
- The risk: Google dropped about 2.7 million of these pages in its November update for being too alike. Offering them again does not make Google keep them.

## Guides
- `admin/search-car-pages-landing-pages-and-guides`: the vehicle page tiers and the place ring paragraph

## For Admin
- Every page is in search and in the sitemaps again. Settings > Vehicle pages shows the counts, and one switch per kind takes it out.
