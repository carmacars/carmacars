# REQ-1439: checkout fills in what is already on file

- Migration 7811. The "Add your details" form at checkout (website and app) opens with the coverage card's bank (from the card picked at the request), its last four digits (from the saved credit card) and the licence number (from the uploaded photo) filled in.
- Test: supabase/tests/99_r48_signing.sql.

## Guides
No guide change: no button or step changed.

## For renters
- Checkout now fills in your card and licence details when we already have them, so you only check and save.
