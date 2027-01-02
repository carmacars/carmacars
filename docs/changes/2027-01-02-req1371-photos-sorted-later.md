# REQ-1371: photos that were not sorted are sorted later

Check-in and check-out photos stayed under Other when the site could not sort them at the time (the AI was busy, off or over its limit). The five-minute job now takes a few of them each time, from the last 14 days. It tries each photo at most 5 times, with a longer wait after each try, and one failed answer does not stop the others. Migration 8039.

## Guides
No guide change: the same pages, with fewer photos under Other.

## For Fleet
- Check-in and check-out photos left under Other are sorted into angles by themselves, a few every five minutes.
