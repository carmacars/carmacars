# REQ-1529: one To do for one problem, until it is solved

"Pickup not recorded", "Car presumed out" and "not back" To dos were made again every hour for the same bookings. The hourly clean-up merged them into the booking's first To do, and the next run of the job made them again. Now a To do that would be merged is not made.

- Data health, "Jobs and their alerts", now names any To do the site closes and makes again three times in six hours, so this cannot come back unseen.

## Guides
No guide change.

## For Admin
- A booking whose pickup or return nobody recorded has one To do until it is recorded, not a new one every hour.

## For fleet
- A booking whose pickup or return nobody recorded has one To do until it is recorded, not a new one every hour.
