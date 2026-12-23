# The Field jobs page no longer draws twice, and each car has its own search title (REQ-913)

The nightly crawl of every page found two real faults. On Field jobs, the staff cards panel held a pop-up inside a paragraph, so the browser drew the page a second time each time it opened. The same mistake sat in four more panels: meeting calls, Search Console, invoices and the Sales path. All five are fixed, and a check stops it from coming back. Cars that differ only by trim (a C300 and a C43 AMG, for example) now each say so in their Google title.

## Guides
No guide change: no button, page or path changes.

## For Admin
- The Field jobs page opens without drawing itself a second time.
