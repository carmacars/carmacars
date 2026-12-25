# REQ-1153, REQ-1182: a page people found in search is never kept out of search

- Bing showed carmacars.ca zero times from Nov 17 to Dec 18, 2026, for every search, the brand name included. It starts the same
  days as Google's drop (Nov 14 to 16) and ends five days after "index only strong pages" went live (Dec 14). Bing gives no
  reason, so the link is likely, not proven. Its copy of the sitemap is good: read Dec 24, 80,000 addresses, no errors.
- 959 live addresses from the sitemaps were read: none is noindex, moved or broken.
- The fault: the ring picks places by population only. 14 of 40 pages that Google showed people said noindex, some with clicks,
  for example the Golden Mile page at average place 2.3.
- 7702: a page (one term in one place) with a click, or 5 or more showings at average place 20 or better, is in search and in
  the sitemaps for good, even outside the ring. About 150 addresses meet the rule today. The place's other pages stay out, and
  the detailing and body shop families stay out as decided on Dec 14.
- 7712: 9 of 141 earned addresses are old synonyms that forward to a page still kept out (moving day car rental forwards to truck
  rental). The page they forward to now counts as earned.
- Test: supabase/tests/99_req785_crawler_errors.sql, part 12.

## Guides
No guide change: no button, menu or screen changed.

## For admins
- Neighbourhood pages that people already found on Google stay in Google and Bing, even when the neighbourhood is small.
