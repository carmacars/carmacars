# REQ-1451: no policy is bought once the car is handed over

- Migration 7888. RentalCover sells Canadians renting in Canada no cover after pick-up. A car that is handed over, returned or closed is never bought for, and its To do says so with the choices.
- Test: supabase/tests/99_r35h_rentalcover.sql.

## Guides
No guide change.

## For Admins
- Once a car is out with no RentalCover policy, the To do says it can no longer be bought and what you can do instead.
