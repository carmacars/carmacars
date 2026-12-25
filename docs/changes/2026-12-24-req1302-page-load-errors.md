# REQ-1302: pages that broke and reloaded themselves on opening

Leads broke on opening when the computer's clock differed from the site's, and Calendar broke in a browser outside Toronto. Both now draw the same first picture on the site and in the browser. Calendar days are Toronto days everywhere. The bookings pages were not made to fail in a test: the helpers that write to a page now wait until it is ready, and the error report names the time zone and the age of the page. A check stops new parts that read the clock while drawing.

## Guides
No guide change.

## For staff
- Leads and Calendar no longer break when they open, wherever you work
- Calendar days are Toronto days in every time zone
