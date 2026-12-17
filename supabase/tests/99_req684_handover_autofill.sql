-- 99: REQ-684 (5523): a check-in or check-out left with no photos fills itself from the other side after the set hours, with an audit mark.
-- Uses only helpers.sql. Fixtures start with "af".
select test.suite('99 REQ-684 handover autofill (5523)');

select test.mk_owner('afl_o');
select test.mk_renter('afl_r');
select test.mk_vehicle('AFLV1', 'afl_o');
select test.mk_vehicle('AFLV2', 'afl_o');
select test.mk_vehicle('AFLV3', 'afl_o');
select test.mk_vehicle('AFLV4', 'afl_o');
select test.mk_vehicle('AFLV5', 'afl_o');
create function test.af_at(p_days numeric) returns text language sql as $$
  select to_char((now() + make_interval(secs => p_days * 86400)) at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI') $$;
-- AFL-1 a return blank for 30 hours, its check-in has photos; AFL-2 blank for 2 hours; AFL-3 blank 30 hours but no check-in; AFL-4 has its own photo
select test.mk_booking('AFL-1', 'AFLV1', 'afl_r', test.af_at(-4), test.af_at(-1), 'returned');
select test.mk_booking('AFL-2', 'AFLV2', 'afl_r', test.af_at(-4), test.af_at(-1), 'returned');
select test.mk_booking('AFL-3', 'AFLV3', 'afl_r', test.af_at(-4), test.af_at(-1), 'returned');
select test.mk_booking('AFL-4', 'AFLV4', 'afl_r', test.af_at(-4), test.af_at(-1), 'returned');

select test.mk_booking('AFL-5', 'AFLV5', 'afl_r', test.af_at(-4), test.af_at(-1), 'returned');
select test.mk_booking('AFL-6', 'AFLV5', 'afl_r', test.af_at(-30), test.af_at(-20), 'returned');

create function test.af_report(p_booking text, p_kind text, p_pending boolean, p_hours numeric, p_km integer) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into condition_reports (vehicle_id, booking_id, kind, performed_by_role, performed_at, completed_at, odometer_km, fuel_pct, details_pending, recorded_now)
  select b.vehicle_id, b.id, p_kind, 'staff', now() - make_interval(hours => p_hours::int), case when p_pending then null else now() - make_interval(hours => p_hours::int) end,
         p_km, case when p_km is null then null else 75 end, p_pending, case when p_pending then jsonb_build_object('at', now() - make_interval(hours => p_hours::int)) end
    from bookings b where b.booking_number = p_booking returning id into v;
  return v;
end $$;
create function test.af_photo(p_report uuid, p_seq integer, p_shot text, p_angle text, p_path text) returns void language sql as $$
  insert into condition_report_photos (condition_report_id, seq, shot, angle, storage_path) values (p_report, p_seq, p_shot, p_angle, p_path) $$;

-- AFL-1: finished check-in with 2 photos and a selfie; blank return 30 hours old, with an open Fleet task
select test.af_photo(test.af_report('AFL-1', 'pickup', false, 100, 45100), 1, 'front', 'front', 'bookings/af1/one-screen/a.png');
select test.af_photo((select id from condition_reports where booking_id = test.id('booking:AFL-1') and kind = 'pickup'), 2, 'instrument_cluster', 'dashboard', 'bookings/af1/one-screen/b.png');
select test.af_photo((select id from condition_reports where booking_id = test.id('booking:AFL-1') and kind = 'pickup'), 3, 'other', 'selfie', 'bookings/af1/one-screen/s.png');
select test.af_report('AFL-1', 'return', true, 30, null);
insert into tasks (task_type, queue, title, status, dedupe_key, booking_id)
  select 'handover_details', 'fleet', 'Add the photos and readings', 'open', 'handover_details:' || c.id, c.booking_id from condition_reports c where c.booking_id = test.id('booking:AFL-1') and c.kind = 'return';
-- AFL-2: blank for 2 hours only
select test.af_photo(test.af_report('AFL-2', 'pickup', false, 100, 100), 1, 'front', 'front', 'bookings/af2/a.png');
select test.af_report('AFL-2', 'return', true, 2, null);
-- AFL-3: blank for 30 hours, nothing to reuse
select test.af_report('AFL-3', 'return', true, 30, null);
-- AFL-4: blank for 30 hours but it already has a photo
select test.af_photo(test.af_report('AFL-4', 'pickup', false, 100, 200), 1, 'front', 'front', 'bookings/af4/a.png');
select test.af_photo(test.af_report('AFL-4', 'return', true, 30, 250), 1, 'rear', 'rear', 'bookings/af4/own.png');

-- AFL-6 (earlier, on car 5) has a finished check-out with a photo; AFL-5 (later) has a blank check-in 30 hours old: it takes AFL-6's check-out.
select test.af_photo(test.af_report('AFL-6', 'return', false, 100, 300), 1, 'front', 'front', 'bookings/afl6/out.png');
select test.af_report('AFL-5', 'pickup', true, 30, null);

create temp table af_n as select app.handover_autofill(now()) n;
select test.eq('after 24 hours only the blank return with a source fills in', (select n from af_n), 2);
select test.eq('AFL-1: the check-in photos are copied, not the selfie',
  (select string_agg(ph.angle, ',' order by ph.seq) from condition_report_photos ph join condition_reports c on c.id = ph.condition_report_id where c.booking_id = test.id('booking:AFL-1') and c.kind = 'return'), 'front,dashboard');
select test.eq('AFL-1: odometer and fuel come from the check-in',
  (select odometer_km::text || '/' || fuel_pct::text from condition_reports where booking_id = test.id('booking:AFL-1') and kind = 'return'), '45100/75');
select test.eq('AFL-1: the audit mark is in the notes, the report still waits for staff',
  (select notes like 'Filled in by itself after 24 hours%' and details_pending and completed_at is null from condition_reports where booking_id = test.id('booking:AFL-1') and kind = 'return'), true);
select test.eq('AFL-1: a booking event and the task carry the mark',
  (select count(*) from booking_events where booking_id = test.id('booking:AFL-1') and kind = 'handover_autofill')::int
  + (select count(*) from tasks where task_type = 'handover_details' and detail like 'Filled in by itself%' and booking_id = test.id('booking:AFL-1'))::int, 2);
select test.eq('AFL-2 (2 hours), AFL-3 (no source), AFL-4 (has a photo) are left alone',
  (select count(*) from condition_report_photos ph join condition_reports c on c.id = ph.condition_report_id
    where c.kind = 'return' and c.booking_id in (test.id('booking:AFL-2'), test.id('booking:AFL-3'), test.id('booking:AFL-4'))), 1::bigint);
select test.eq('a blank check-in fills from the car''s earlier check-out',
  (select string_agg(ph.storage_path, ',') from condition_report_photos ph join condition_reports c on c.id = ph.condition_report_id where c.booking_id = test.id('booking:AFL-5') and c.kind = 'pickup'), 'bookings/afl6/out.png');
select test.eq('a second run changes nothing', app.handover_autofill(now()), 0);
update program_settings set handover_autofill_hours = 0 where id = (app.settings()).id;
select test.eq('0 hours turns it off', app.handover_autofill(now() + interval '90 days'), 0);
select test.eq('privileges: not callable from a browser', (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'app' and p.proname in ('handover_autofill', 'job_handover_autofill') and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))), 0::bigint);
