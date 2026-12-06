-- 6080_req803_checkin_wording.sql
-- REQ-803 (the owner, Dec 6 2026): handing the car TO the customer at pickup is the CHECK-IN; the customer returning it, or us
-- collecting it from them, is the CHECK-OUT. Release 33's migration 0740 flipped the database's words once; this sweep catches the
-- phrases that stayed or came back (the owner's "Trip complete" email said the car "was checked in" for a return).
-- Wording only: no column, status, kind or key changes (checked_in_at stays the return time in the database). Every replacement
-- below is an exact phrase and does nothing when it is not found, so a function that was already right is left as it is.

create function pg_temp.fix_check(t text) returns text language sql immutable as $$
  select replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(
    replace(replace(replace(replace(
    -- the pairs that swap with each other go through a marker
    replace(replace(replace(replace(t,
      'The car was checked out on %s at %s km', E'\x01A'),
      'The car was checked in at %s km', 'The car was checked out at %s km'),
      E'\x01A', 'The car was checked in on %s at %s km'),
      'a car is checked out on a confirmed booking', E'\x01B'),
    'a car is checked in while it is on rent', 'a car is checked out while it is on rent'),
    E'\x01B', 'a car is checked in on a confirmed booking'),
    'Check out (pickup) or check in (return)', 'Check in (pickup) or check out (return)'),
    'Check-in statement', 'Check-out statement'),
    'check-in statement', 'check-out statement'),
    'return check-in', 'return check-out'),
    'Return check-in', 'Return check-out'),
    'The Check-in time cannot be before the handover', 'The check-out time cannot be before the check-in'),
    'A return is checked in by CarmaCars staff', 'A return is checked out by CarmaCars staff'),
    'only a car that is on rent is checked in', 'only a car that is on rent is checked out'),
    'Check-in needs the return Condition Report', 'Check-out needs the return Condition Report'),
    'is assessed at Check-in', 'is assessed at Check-out'),
    'hours after Check-in', 'hours after Check-out'),
    'days after Check-in', 'days after Check-out'),
    'days of Check-in', 'days of Check-out'),
    'Checked in on another job', 'Checked out on another job'),
    'This is done at a check-out (handover)', 'This is done at a check-in (handover)'),
    'then ''Check-out'' else ''Check-in'' end', 'then ''Check-in'' else ''Check-out'' end'),
    'The Check-in assessment', 'The Check-out assessment'),
    'at check-in the late', 'at check-out the late'),
    'Fuel shortfall charged automatically at check-in', 'Fuel shortfall charged automatically at check-out'),
    'Within 7 business days of Check-in', 'Within 7 business days of Check-out')
$$;

do $$
declare
  f record;
  v_def text;
  v_new text;
begin
  for f in
    select p.oid
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname in ('app', 'public') and p.prokind = 'f' and p.prosrc ~* 'check(ed)?[- ](in|out)'
  loop
    v_def := pg_get_functiondef(f.oid);
    v_new := pg_temp.fix_check(v_def);
    if v_new <> v_def then execute v_new; end if;
  end loop;
end $$;

-- rows that carry words
update fee_evidence_rules set sources = replace(sources, 'The return time (check-in)', 'The return time (check-out)') where sources like '%The return time (check-in)%';
update notification_catalogue set trigger_text = replace(trigger_text, 'the car came back and was checked in)', 'the car came back and was checked out)')
 where code = 'owner_trip_completed' and trigger_text like '%the car came back and was checked in)%';
update task_rules set description = pg_temp.fix_check(description) where description ~* 'check(ed)?[- ](in|out)';

-- ================================================================ the owner "Trip complete" email only for a trip that just ended
-- A trip recorded after the fact (a past trip, an Admin override, the close of an ended trip) moved the booking to returned and told
-- the owner "your car is back" for a return from weeks ago (a Nov 15 to 17 trip, Dec 5 at 11:44 pm). The owner hears about a return
-- that happened within owner_trip_email_max_age_hours (48; 0 turns the limit off). The statement still shows every trip.
alter table program_settings
  add column if not exists owner_trip_email_max_age_hours integer not null default 48 check (owner_trip_email_max_age_hours between 0 and 8760);
comment on column program_settings.owner_trip_email_max_age_hours is 'Owner "Trip complete" email (6080): sent only when the return time is at most this many hours in the past (a past trip recorded later sends none); 0 is no limit';
select set_config('app.settings_gen', gen_random_uuid()::text, true);

create or replace function app.ntf_owner_trip_completed() returns trigger
language plpgsql security definer set search_path = public, app as $$
declare v_max integer := coalesce((app.settings()).owner_trip_email_max_age_hours, 48);
begin
  if new.status::text in ('returned', 'closed') and old.status::text not in ('returned', 'closed') and app.owner_mail_booking(new)
     and (v_max = 0 or coalesce(new.checked_in_at, new.return_at) >= now() - make_interval(hours => v_max)) then
    perform app.ntf_emit('owner_trip_completed', 'booking', new.id, 'done', jsonb_build_object('booking_id', new.id, 'owner_id', new.owner_id));
  end if;
  return null;
end $$;
