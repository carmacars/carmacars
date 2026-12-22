# The website's database calls get their own connection pool (REQ-1059, REQ-561)

The owner (Dec 12): "It should be at 0". Dec 22 08:06 UTC: the REQ-561 load test sent 60 readers straight to the public
database API for 90 s, and 15 real page renders (place, /buy and /t pages) gave up "the database is busy" between
08:07:11 and 08:07:53: the website used the same PostgREST (20 connections) as the public API, and the readers held them.

- The deploy now starts carmacars-rest-web (same image and settings, 20 connections of its own) and points the website's
  calls at it (DB_REST_URL). Anyone flooding the public API can no longer hold the connections a page needs. When it is
  not ready, the site uses supabase-rest as before, then the public API.
- The alert part of REQ-561 fired: the heal engine opened "db_pool_timeouts" (24 refused calls in 2 minutes) at 08:08
  and freed the database, one minute after the errors began.

## Guides
No guide change: nothing a person sees changed.

## For admins
- Public pages keep loading when something floods the public database API.
