# REQ-1445: calls and texts follow a corrected phone number

- Migration 7818. A renter's driver record held another renter's phone number, so that renter's calls and texts were filed under the wrong person and an agent used the wrong name. Correcting a number now matches the old number again and moves its calls and texts to the renter who has it and was renting at the time. Runs once for conversations already filed wrong.
- Test: supabase/tests/99_req814_automated_senders.sql.

## Guides
No guide change: no button or step changed.

## For staff
- When you correct a renter's phone number, their calls and texts move to the right renter by themselves.
