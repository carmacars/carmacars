# Vehicle pages read "Free tomorrow" from the shared copy (REQ-1059)

The owner (Dec 12): "It should be at 0". The 24 h check on Dec 14 found 608 server errors, all in two one-minute bursts
(12:19Z and 14:35Z): one scraper opened about 400 vehicle and term pages a minute. Each page view asked the database
from the browser which cars are free tomorrow (search_available prices every car, 0.7 to 5 s), and those calls took the
database from the pages' own reads ("gave up: the database is busy").

- The "Free tomorrow" line under each car now reads the website's shared copy (/api/availability, kept 60 s): one
  database call a minute for every visitor, however many pages are opened.

## Guides
No guide change: no guide names the availability line and no button or path changed.

## For renters
- Car pages stay fast when many people open them at once.
