# REQ-1343: the page not found shows at once

An address that does not exist (a wrong first word, a car, guide or note that is gone) answered 404 with an empty page that the browser had to fill in, so a visitor with slow or blocked scripts saw white. The website's server now sends the finished page: the header, the words and the links are there before any script runs. The answer stays 404 and noindex, and other pages are not touched.

## Guides
No guide change: the page looks the same.

## For renters
- A wrong or old link shows the page not found at once, with links to the cars, never a white page.
