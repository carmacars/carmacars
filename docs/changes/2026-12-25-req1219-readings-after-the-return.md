# REQ-1219: the odometer and fuel can be entered after the return

The hourly job bills km and fuel only from the booking's readings, but once a car was back nothing could put a reading there: the one screen was refused, or kept it on the report only. Now "Correct the readings" on the photo report (Admin, Fleet, Finance), the one screen and the connector tool correct_readings all write it to the booking (migration 7630). A return lower than the pickup, km that are not possible for the days, and readings already billed are refused. When a person already reviewed or billed the return, or it is old, nothing new is billed: Finance gets a To do with the amount that is not charged yet. Km or fuel already billed by themselves cannot be added again by hand, unless the note starts with "In addition".

## Guides
`admin/requests-offers-and-bookings` (The photo report, late returns and the return charges) and `va/fleet` (Check a car out or in) name the button.

## For admins
- Odometer or fuel missing after a return? Open the photo report and press Correct the readings. The extra km and fuel are billed by themselves.

## For staff
- Fleet and Finance: add a missing odometer or fuel after the return with Correct the readings on the photo report. Adding photos and readings on one screen now works after the return too.
- Finance: km or fuel that is already billed is not added a second time. To charge more on top, start the note with "In addition".
