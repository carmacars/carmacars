# REQ-1379: missing pickup and return records chase themselves

A pickup or return with no record, photos, odometer or fuel is now followed up by the system (migration 7676). The person who did the handover gets one alert and one text a day for two days, with all of theirs in it. Then Fleet gets one alert a day for all that are left. No Admin is told. After 7 days with a reading still missing the To do closes and nothing is charged for that reading. It stays open while only photos are missing, while the deposit is held, or when the pickup or return was never recorded.

## Guides
No guide change: no screen changed. The alerts open the missing check-in and check-out list that field staff and Fleet already have.

## For Admin
- Missing photos, odometer or fuel are chased for you: first the person who did the handover, then Fleet. A reading that never comes is not charged to the customer.

## For staff
- A pickup or return missing its photos or readings: you get one reminder a day until it is done. Open it and add them.
- Fleet: after two days, what is left comes to you in one alert a day.
