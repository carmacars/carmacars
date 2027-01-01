-- 7968 (REQ-1500; seen live after 7945, Jan 1 2027)
-- app.person_only ("only a person writes to this renter", 7787) compared the email and phone of every customer, and only then looked for the note on
-- their bookings, for every conversation in the follow-up list: with 1,600 customers and 1,800 bookings the list took 39 seconds, 30 of them here.
-- The index holds the few bookings with the note, so the database starts from those. Its condition is the one in app.person_only, word for word: a
-- change there needs a new index here (the test below fails otherwise).
-- create index holds writes to bookings while it reads them once: a few thousand rows, well under a second; the index itself holds only a few.
-- Tests: supabase/tests/99_r50h2_hotfix.sql (REQ-1500, the check for a note)
create index bookings_person_only_idx on bookings (renter_id) where notes ~* '(only a person writes|do not reply) to this renter';
