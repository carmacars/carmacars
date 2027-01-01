-- 7968 (REQ-1500; seen live after 7945, Jan 1 2027)
-- app.person_only ("only a person writes to this renter", 7787) compared the email and phone of every customer, and only then looked for the note on
-- their bookings, for every conversation in the follow-up list: with 1,600 customers and 1,800 bookings the list took 39 seconds, 30 of them here.
-- Now it reads the few bookings with the note first, by an index, and compares only those, however many there are. The condition of the index is the
-- one in app.person_only, word for word.
-- create index holds writes to bookings while it reads them once: a few thousand rows, well under a second; the index itself holds only a few.
-- Tests: supabase/tests/99_r50h2_hotfix.sql (REQ-1500, the check for a note)
create index bookings_person_only_idx on bookings (renter_id) where notes ~* '(only a person writes|do not reply) to this renter';

create or replace function app.person_only(p_email text, p_phone text) returns boolean
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  with n as materialized (   -- 7968: the noted ones first, then the comparison
    select r.email, r.mobile, u.email as user_email, u.phone as user_phone
      from bookings b join renters r on r.id = b.renter_id left join users u on u.id = r.user_id
     where b.notes ~* '(only a person writes|do not reply) to this renter')
  select exists (
    select 1 from n
     where lower(btrim(p_email)) in (lower(btrim(n.email)), lower(btrim(n.user_email)))
        or app.phone_e164(p_phone) in (app.phone_e164(n.mobile), app.phone_e164(n.user_phone)))
$$;
