# REQ-1451: the Protection Plan's RentalCover policy is bought automatically

- Migration 7838. It ships switched off (Admin, Settings, RentalCoverage affiliate), with a daily limit of $500. The job `/api/jobs/cover` buys the policy of a paid Protection Plan booking once RentalCover partner access is set (`RENTALCOVER_API_KEY` and their production address in `RENTALCOVER_API_BASE`). Until then, and for anything their rules exclude, an Admin To do carries the details, and the Admin booking page records the policy number.
- Bookings confirmed before 7838 are left alone.
- Test: supabase/tests/99_r35h_rentalcover.sql; web/src/integrations/rentalcover/client.test.ts.

## Guides
No guide change: the To do says what to do and where.

## For Admins
- A paid Protection Plan with no policy now gives you a To do with the renter, dates and car. After buying, record the number on the booking.
