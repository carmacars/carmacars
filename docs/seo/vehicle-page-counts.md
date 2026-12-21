# Vehicle page counts (REQ-828)

The vehicle pages are the matrix of REQ-678: service x model year (2005 and newer) x make x model x Ontario place, in the renting tree, the /buy tree and every /t term tree. There are no trim pages and no colour pages.

`app.vpage_tier_counts` (migration 6200) counts them as model years x Ontario places (`app.vpage_matrix_places`) x trees, so Admin, Vehicle pages shows the real number. Owner cap (Dec 6 08:14): 5 billion pages per business. If the number passes it, lower the places (the delivery reach) or the terms; the data on the pages stays (year page and year-in-place page carry the specs, costs, photos, places and events).

## Terms (migration 6250, Dec 6)

Train 4b measured 6,044,071,999 pages: 50.79M model year x place pages x (2 trees + 117 terms). Under 5 billion the site has at most 96 live terms; 6250 leaves 88 (about 4.6 billion). Terms with one intent are synonyms (`place_terms.canonical_slug`): the old address answers 301, the surviving page lists them as "Also searched as", and their note and FAQ were folded into it. To get a term back, empty its Synonym of field in Admin, Settings, Search, and check the count first.
