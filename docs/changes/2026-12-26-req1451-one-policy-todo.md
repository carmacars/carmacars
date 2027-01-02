# REQ-1451: one To do per booking with no RentalCover policy

- Migration 7883. A pickup within 24 hours no longer adds a second To do: the open one is made urgent and retitled. Pairs open now are merged.
- Test: supabase/tests/99_r35h_rentalcover.sql.

## Guides
No guide change.

## For Admins
- A booking with no RentalCover policy now shows one To do, not two. It turns urgent the day before pickup.
