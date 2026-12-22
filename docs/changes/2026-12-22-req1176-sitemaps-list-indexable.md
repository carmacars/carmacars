# REQ-1176: sitemaps list only pages in search, and fixed 404s close by themselves (Dec 22 2026)

Reported from the live site: four addresses in the sitemaps say noindex, and the footer links to `/buy/cars-for-sale/toronto`, a 404.

- **Noindex pages in the sitemaps.** 6581 made town and neighbourhood pages outside the ring (the 500 biggest places) noindex, and
  6580 took them out of the place files. The priority sitemap and the tracker install pages were left out of that change and still
  listed them. Google was asked first for pages we tell it to skip, and a third of the daily coverage sample comes from the priority
  file, so those pages counted as "not indexed" and held the ring at 500. Both lists follow the ring now (migration 7404).
- **The footer link.** Toronto's place page is `toronto-on`. The link is corrected, and any term page of a city named without its
  province (`/buy/cars-for-sale/toronto`, `/detailing/car-detailing/barrie`) answers with a permanent redirect to the full address.
- **Incident 697.** A `/rent-vs-own` address for a town that has no such page answers with a permanent redirect to the same car's
  page without the town, else the car's own page. It was a 404.
- **Incidents 695 and 696.** A stored 404 was never cleared when the page worked again. The gsc workflow now asks the live site for
  every stored 404: those that answer close, and those still missing are named in the run. An old trim address under another
  spelling (`/cars/ford/f-150/2020/limited/...`) now reaches its page in one redirect, not two.
- The self-healing fix `gsc.car-redirect` is on again.

## Guides
No guide change: no screen or button changed.

## For staff
- No change for staff.
