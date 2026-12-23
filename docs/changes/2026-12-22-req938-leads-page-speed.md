# The staff Leads page opens faster (REQ-938)

For one salesperson the Leads list took 5.8 seconds on the live site and the numbers above it 2.4 seconds, so with many people on it at once the page could answer "The system was busy". The page asked the same questions about the person again for every lead. On a local copy with 700 leads the list is 5 times faster and the numbers 10 times, with the same leads for every person and filter (migration 7405). The errors a load test causes now have their own kind, so the daily busy checks count only real ones.

## Guides
No guide change: no button, page or path changes.

## For staff
- The Leads page opens faster and no longer says the system is busy when many people are on it.
