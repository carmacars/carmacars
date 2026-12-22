# The database's scheduled jobs no longer all start on the same minute (REQ-1059; migration 7345)

The owner (Dec 12): "It should be at 0". Dec 21 check: one server error, a place page at 00:00:05 UTC, "canceling
statement due to statement timeout".

- 36 scheduled jobs ran every 5, 10, 15 or 30 minutes, so about 37 started together at :00, :15, :30 and :45 on 8 cores
  (the townhall job took 13.4 s, staff alerts 6.1 s). A public page read waiting behind them ran past its 5 s limit.
- 7345: each of those jobs now starts 1 to 4 minutes into its period, always the same minute, still once per period. The
  deploy spreads any job a later migration schedules the same way (scripts/deploy/supabase.sh migrate).
- 7346: the site check sends a page request once more when the connection itself stalled. From 20:23 UTC Dec 21 the
  home page check said "No answer within 15 seconds" while the page answered in under a second: the server's own IPv4
  path to Cloudflare sometimes took 7 to 20 s to connect. A second stalled connect, or any other failure, still alerts.

## Guides
No guide change: nothing a person sees changed.

## For admins
- Fewer "Website error" To dos from public pages that failed on the quarter hour.
- No more false "Home page down" alerts when only the server's own connection to Cloudflare was slow.
