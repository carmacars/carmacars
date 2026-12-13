# REQ-1053 and REQ-1079: faster date search, and the SEO snapshot job stops failing (Dec 12)

Migration 6659. Follows REQ-1053 (6603, 6612, live in train 4w).

## Evidence (vps-ops db-load, Dec 12 12:50 to 13:10 UTC)
- The date search (`search_available`) took 3.3 s on live for 172 cars, all in the per-car quote. Its inner statements: the holiday lookup 344 times (two per car), the availability check 351 times (again inside each quote), the rental cover and settings once per car.
- `server_seo_snapshots` failed 12 times an hour: `app.seo_snapshot_refresh` takes 12.2 s and the API stops a call at 8 s. pg_cron runs the same refresh every 10 minutes and succeeds.
- The Sales Messages list measured 1.6 s, but 0.8 s of it was the measure's own lookup of a Sales user (`inbox_scope` over every user). The list itself took about 0.85 s.

## Fix
- 6659: the quote asks the lead time once; the holiday uplift is kept for the transaction (keyed by day and a fingerprint of the holiday list, like `app.settings`); while the search prices its free cars the quotes skip the second availability check; the search and the quotes run without JIT. Locally 3.0 s to 0.7 s; the same rows and quotes as before on 618 checked rows (search results on 4 date pairs, holiday dates included, and every car's quote, unavailable cars included).
- The website's SEO job no longer asks for the snapshot refresh (`web/src/server/seo-job.ts`); pg_cron keeps doing it.
- db-load looks up the Admin and Sales users before it times their Messages list.

## Guides
No guide change: no screen, button or path changed; the search only answers faster.

## After deploy
Run vps-ops `db-load`: the date search under 1.5 s, the Sales Messages list under 1 s, and site_errors with no `server_seo_snapshots` error.

## For renters
- Choosing dates shows the free cars and their prices faster.
