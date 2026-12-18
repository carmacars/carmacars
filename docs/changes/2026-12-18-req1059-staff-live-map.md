# Staff Visitors map reads once per person (REQ-1059)

The owner (Dec 12): "It should be at 0". Dec 18 check: 0 errors in the 24 hours before, and 4 in the 37 hours since
train 4z13, all the staff Visitors map ("canceling statement due to statement timeout", 18:11 and 18:29 UTC Dec 16).
The page read the whole map in one call (the pins layer alone is 1.1 s and 2.9 MB) while the map's own refresh read
it again, and three reads at once ran past the 8 s limit.

- The staff Visitors page reads the map like Admin's: each layer apart, one read per person at a time, kept 20 s, and
  the last good map when the database is busy.

## Guides
No guide change: no button or path changed.

## For staff
- The Visitors map loads more reliably when the site is busy.
