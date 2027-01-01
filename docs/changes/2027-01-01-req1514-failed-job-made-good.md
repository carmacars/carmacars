# REQ-1514: a failed job is made good, and the site errors since December 29

The monthly fleet report failed every hour on December 31: one insured car has no VIN on file, and the list refused it. The report now lists the car without its VIN, names it in the Finance To do, and a report that failed on its day is made at the next run. A job whose last run failed keeps the site check "Scheduled jobs" red until it has run well: before, the check was green again an hour after the last try.

Also fixed: Apple Pay on Chrome and Edge (its window was blocked), a page that broke in an older browser, and the agents' round that was cut off when the server was busy. A phone that cannot read a file, a scanner's broken form and "someone else paid first" no longer count as crashes.

On the first of a month, the booking page, the home page and the car list could draw last month's calendar for a moment and then draw the page again. They now show the right month from the start.

## Guides
No guide change: no button, page or menu path changes.
- A report of a page that does not match, sent from a page of an earlier release (a tab the browser brought back), is kept as a stale build: no To do, no count as a crash.

## For Admin
- The site check "Scheduled jobs" stays red until a failed job has run well again.
- The fleet report To do names each insured car with no VIN on file.
- The fleet report and the fleet count hold only cars on our own policy, not partners' cars. January's report was made again.

## For Finance
- The fleet report To do names each insured car with no VIN on file. Add the VIN before the report goes out.
