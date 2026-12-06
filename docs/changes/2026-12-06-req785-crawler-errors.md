# REQ-785: Googlebot never meets a server error (Dec 6 2026)

Owner, Dec 6 01:17 UTC: "Monitoring google bigquery is very important so that u can make sure that the Google bots r never hitting server errors so that their bot traffic for our sites increases"

## Why not BigQuery alone
Search Console's bulk export to BigQuery holds only search performance (clicks, impressions, position by query and URL: tables searchdata_site_impression, searchdata_url_impression, ExportLog). It has no crawl stats and no status codes, and the Crawl stats report has no API (support.google.com/webmasters/answer/12917991). Google lowers its crawl rate when a site answers 5xx or slowly, so the errors must be seen the same minute, from the server. BigQuery is still set up (below) to see the result: more URLs with impressions.

## What was built
1. Server count (web/src/lib/platform/crawl-watch.ts, web/scripts/vps-server.mjs): every answer to a crawler whose address passes reverse and forward DNS (googlebot.com, google.com, search.msn.com) is counted per minute: pages, 5xx by cause (busy: crawler lane full 503; down: app not answering 502; app: the page's own 5xx with no kept copy), hang-ups (the crawler gave up), answers of 5 s or more, kept copies sent, time. One line a minute, "[web] crawl {json}". Logged paths keep URL-safe characters only.
2. In-process self-heal: a page that failed a crawler is rendered again 2 minutes later as a visitor (at most 50 waiting, 3 every 30 s), so the crawler's retry gets its kept copy.
3. Heal agent (infra/vps/bin/heal-agent, every minute): reads the last 3 minutes of those lines and hands them to app.heal_agent_crawl (role heal_agent), which keeps them 35 days in crawler_minutes and answers the problems of the last 10 minutes. They join the agent's report, so the self-healing engine (4800) opens incidents:
   - crawler_busy (1 or more): fix "End idle database connections"
   - crawler_slow (5 or more slow or hang-ups, or average over 3 s on 20 pages): same fix
   - crawler_down (3 or more): fix "Restart the website"
   - crawler_app_error (1 or more): no safe fix; escalated once with the pages (Admin alert, To do, bug report)
4. Admin > Self-healing: card "Search engine crawlers (24 hours)" (each engine's pages, average time and failures, the failing pages, Googlebot by day). The connector's heal_status returns the same under "crawlers".
5. vps-ops action crawl-report: verified Googlebot answers from Caddy's log, aggregates only.

## Baseline (crawl-report, Dec 6 01:30 UTC)
Caddy's log on the server only reaches back to Dec 5 23:37 UTC (about 2 hours), so there is no older history; that is why the count is now stored. In that window: 95 verified Googlebot requests, 0 server errors, 0 over 5 s, mean 51 ms. Requests Cloudflare answered from its cache, and errors Cloudflare made itself (520 to 524), never reach Caddy.

## BigQuery (owner's last clicks)
Per property: a billing-enabled Google Cloud project; BigQuery API and BigQuery Storage API on; dataset "searchconsole"; IAM for search-console-data-export@system.gserviceaccount.com: BigQuery Job User (project) and BigQuery Data Editor; Search Console > Settings > Bulk data export with the project ID. First export within 48 hours, no backfill. Partition expiry keeps storage inside the free 10 GB.

## Guides
- `admin/email-backups-and-site-health`: the Self-healing part names crawler errors as a problem it finds and explains the "Search engine crawlers" card.
