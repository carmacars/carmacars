# Vehicle page counts (REQ-828)

The vehicle pages are the matrix of REQ-678: service x model year (2005 and newer) x make x model x Ontario place, in the renting tree, the /buy tree and every /t term tree. There are no trim pages and no colour pages.

`app.vpage_tier_counts` (migration 6200) counts them as model years x Ontario places (`app.vpage_matrix_places`) x trees, so Admin, Vehicle pages shows the real number. Owner cap (Dec 6 08:14): 5 billion pages per business. If the number passes it, lower the places (the delivery reach) or the terms; the data on the pages stays (year page and year-in-place page carry the specs, costs, photos, places and events).
