# REQ-1093: real "Updated" dates and no exaggerated claims

Google updated its search rater guidelines on Dec 10 2026. A date that makes old content look new is rated Low, and so is a page with clearly exaggerated claims.

The "Updated" day on the home, About, Car rental and Delivery answer blocks took the newest car edit time, so any photo or status change moved it to today. It now shows the last day the facts on the page really changed: the site facts, fees or template (the content epoch), a car going live, a landing page's content date or a guide's date. The app pages read the same.

A new CI check reads the text of every public page, email and app screen and fails on a claim no fact backs, such as #1, best car rental, lowest prices, guaranteed, award-winning or 100%. No live copy had one. One social post hook now says "Our lowest rate this week".

## Guides
No guide change: no screen, button or step changes.

## For renters
- The "Updated" date on our pages now shows when the facts last changed.
