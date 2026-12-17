-- 99: migration 6090 (REQ-804): a Fleet VA or an Admin enters a check-out (return) for a field person from the photos they sent.
-- Fixtures start with "fb" and "FB". Uses the helpers of 06 and 09 (test.rq_new, test.b, test.op_confirm, test.op_handover).
select test.suite('99 fleet on behalf handover');
select set_config('app.paper_fixture', 'on', false);
select test.mk_user('fb_admin', 'admin');
select test.mk_user('fb_fleet', 'va', 'fleet');
select test.mk_user('fb_cs', 'va', 'cs');
select test.mk_user('fb_field', 'field');
select test.mk_user('fb_field2', 'field');
select test.mk_owner('fb_o');
select test.mk_vehicle('FBA', 'fb_o');
select test.mk_vehicle('FBB', 'fb_o');
select test.mk_renter('fb_r');
select test.mk_renter('fb_q');
create function test.fb_do(p_user text, p jsonb) returns jsonb language sql as $$
  select public.door(test.id(p_user), 'aal2', 'ops_do', 'handover_one_screen', p) $$;
create function test.fb_local(p interval) returns text language sql stable as $$
  select to_char((now() + p) at time zone 'America/Toronto', 'YYYY-MM-DD HH24:00') $$;
create function test.fb_payload(p_booking text, p_for text) returns jsonb language sql as $$
  select jsonb_build_object('booking', test.b(p_booking), 'kind', 'return', 'odometer_km', 20700, 'fuel_pct', 75,
    'on_behalf_of', case when p_for is null then null else test.id(p_for)::text end,
    'photos', jsonb_build_array(
      jsonb_build_object('bucket', 'condition-photos', 'path', 'bookings/' || test.b(p_booking) || '/one-screen/' || gen_random_uuid() || '.jpg', 'angle', 'dashboard'),
      jsonb_build_object('bucket', 'condition-photos', 'path', 'bookings/' || test.b(p_booking) || '/one-screen/' || gen_random_uuid() || '.jpg', 'angle', 'selfie')),
    'reading', jsonb_build_object('source', 'typed', 'selfie', jsonb_build_object('taken_at', now() - interval '2 days', 'live', false))) $$;

-- two trips on rent
select test.rq_new('fbA', 'fb_r', 'FBA', test.fb_local(interval '50 days'), test.fb_local(interval '52 days'));
select test.op_confirm('fbA', 'fb_r');
select test.op_handover('fbA', 'fb_admin', test.fb_local(interval '50 days'), 20000);
select test.rq_new('fbB', 'fb_q', 'FBB', test.fb_local(interval '60 days'), test.fb_local(interval '62 days'));
select test.op_confirm('fbB', 'fb_q');
select test.op_handover('fbB', 'fb_admin', test.fb_local(interval '60 days'), 20000);
set session_replication_role = replica;
update bookings set pickup_at = date_trunc('minute', now()) - interval '47 hours', handed_over_at = date_trunc('minute', now()) - interval '47 hours',
       return_at = date_trunc('minute', now()) + interval '1 hour', original_return_at = date_trunc('minute', now()) + interval '1 hour', booked_at = now() - interval '9 days'
 where id in (test.b('fbA'), test.b('fbB'));
update condition_reports set performed_at = date_trunc('minute', now()) - interval '47 hours', completed_at = date_trunc('minute', now()) - interval '47 hours'
 where booking_id in (test.b('fbA'), test.b('fbB')) and kind = 'pickup';
set session_replication_role = origin;

select test.eq('the list: Fleet sees the field people, not herself', (select (v @> jsonb_build_array(jsonb_build_object('id', test.id('fb_field'), 'name', 'Fb Field'))) and not (v::text like '%' || test.id('fb_fleet')::text || '%') from (select public.server_handover_field_people(test.id('fb_fleet')) v) x), true);
select test.eq('the list: customer service sees none', public.server_handover_field_people(test.id('fb_cs')), '[]'::jsonb);
select test.throws('customer service cannot enter it for a field person', $$select test.fb_do('fb_cs', test.fb_payload('fbA', 'fb_field'))$$, 'Only an Admin or Fleet');
select test.throws('the person must be field staff', $$select test.fb_do('fb_fleet', test.fb_payload('fbA', 'fb_cs'))$$, 'not active field staff');
select test.throws('not for yourself', $$select test.fb_do('fb_admin', test.fb_payload('fbA', 'fb_admin'))$$, 'not yourself');
-- a job of another field person keeps its owner
insert into field_jobs (booking_id, vehicle_id, kind, status, scheduled_at, assigned_to)
select test.b('fbA'), b.vehicle_id, 'return_check_in', 'scheduled', now() + interval '1 hour', test.id('fb_field2') from bookings b where b.id = test.b('fbA');
select test.throws('a job assigned to another field person is refused', $$select test.fb_do('fb_fleet', test.fb_payload('fbA', 'fb_field'))$$, 'assigned to');
delete from field_jobs where booking_id = test.b('fbA');
insert into field_jobs (booking_id, vehicle_id, kind, status, scheduled_at)
select test.b('fbA'), b.vehicle_id, 'return_check_in', 'scheduled', now() + interval '1 hour' from bookings b where b.id = test.b('fbA');

create temp table fb_r as select test.fb_do('fb_fleet', test.fb_payload('fbA', 'fb_field')) r;
select test.eq('Fleet checks the car out for the field person: returned', (select status::text from bookings where id = test.b('fbA')), 'returned');
select test.eq('the credit is the field person, the audit names Fleet',
  (select (performed_by = test.id('fb_field')) || ':' || (entered_by = test.id('fb_fleet')) from condition_reports where booking_id = test.b('fbA') and kind = 'return'), 'true:true');
select test.eq('the photos are the field person''s',
  (select count(*) from condition_report_photos p join condition_reports c on c.id = p.condition_report_id
    where c.booking_id = test.b('fbA') and c.kind = 'return' and p.uploaded_by = test.id('fb_field')), 2::bigint);
select test.eq('the reading is marked: for the field person, selfie sent not live',
  (select (on_behalf_of = test.id('fb_field')) || ':' || (recorded_by = test.id('fb_fleet')) || ':' || selfie_live || ':' || (staff_note like 'Selfie sent by%') from handover_readings where booking_id = test.b('fbA') and kind = 'return'),
  'true:true:false:true');
select test.ok('no "no fresh capture" note is left on the report', (select coalesce(notes, '') not like '%no fresh capture%' and notes like '%Entered by%' from condition_reports where booking_id = test.b('fbA') and kind = 'return'));
select test.eq('the booking history names both', (select count(*) from booking_events where booking_id = test.b('fbA') and kind = 'handover_taken' and note like '%Fb Field%'), 1::bigint);
select test.eq('the field person is told', (select count(*) from app_events e where e.payload ->> 'rule' = 'handover_on_behalf' and e.payload ->> 'assigned_to' = test.id('fb_field')::text), 1::bigint);
-- without on_behalf_of nothing changes: the caller keeps the credit
create temp table fb_s as select test.fb_do('fb_fleet', test.fb_payload('fbB', null)) r;
select test.eq('without on_behalf_of the caller is credited and nobody entered it for another',
  (select (performed_by = test.id('fb_fleet')) || ':' || (entered_by is null) from condition_reports where booking_id = test.b('fbB') and kind = 'return'), 'true:true');
select test.eq('an unassigned job closed for the field person is theirs', (select (assigned_to = test.id('fb_field'))::text from field_jobs where booking_id = test.b('fbA')), 'true');
