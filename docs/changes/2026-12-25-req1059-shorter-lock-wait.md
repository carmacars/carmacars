# A deploy waits less for a busy table (REQ-1059)

On Dec 25 at 09:48 UTC one public page failed while 4z99 was going live. A migration waited 5 s for a busy table, every page that reads
the table waited behind it, and 5 s is as long as a visitor's page may take. A migration now waits at most 2 s, rolls back, and
tries again after 4 to 10 s, up to 12 times.

## Guides
No guide change: no screen changed.

## For admins
- Pages no longer fail for a moment while an update goes live.
