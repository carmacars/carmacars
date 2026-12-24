# The five-minute jobs start one at a time, so they stop stalling public pages (REQ-1059)

The owner (Dec 12): "It should be at 0". Dec 20 live audit: one "database is busy" error, a place page at 23:40:12 UTC
Dec 19, with the database idle (that read takes 0.2 s on live, no slow statement at the time).

- Over 30 days, "the database is busy" errors were about twice as frequent in the 20 s after each five-minute job tick
  (:00, :05, ...) as in any other 20 s, and the Dec 12, 13 and 19 ones all fell in it. At the tick the web server started
  about 15 job routes in its own process at the same moment, and a public page waiting on the same process ran out its
  6 s deadline.
- The jobs of a tick now start 4 s apart (all within about a minute), so a page load never waits behind all of them.

## Guides
No guide change: nothing a person sees changed.

## For admins
- Fewer "Website error" To dos from public pages that failed just after the background jobs started.
