# Place and landing pages always read the kept car list (REQ-1059)

The owner (Dec 12): "It should be at 0". On Dec 25 at 14:49 UTC two place pages reached the 5 second limit. After any photo, price
or car edit, every place and landing page built the row of every car itself until the 10 minute job renewed the kept list, 2 to 5
seconds a page on the live server. Migration 7743 makes the pages read the kept list as it is, without the cars that are no longer
listed. The job still renews it every 10 minutes, so a new car or price shows on these pages within 10 minutes.

## Guides
No guide change: no screen changed.

## For admins
- Place and landing pages stay fast while car photos are being added. A new car or price shows on them within 10 minutes.
