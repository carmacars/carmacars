# The agents' check and the error list no longer reach the time limit (REQ-1059)

The owner (Dec 12): "It should be at 0". Four server errors on Dec 25, 00:50 to 01:55 UTC, came from two reads (migration 7667).

- The agents' 5-minute check read every conversation three times and compared every pair of people. Since migration 7563 it took
  about 7.3 s of the 8 s allowed, so it failed when anything else was busy. It now uses the Messages list's own read and compares
  only people who share an email or a phone. It picks the same conversations.
- The error list read all errors again three times for every line, so a long list never finished. It now reads them once.

## Guides
No guide change: no screen changed.

## For admins
- The list of site errors opens fast for any number of days.
