-- 99: REQ-1367 (7627): the ID belongs to the field person on the handover. No routine ID To do for the office, "match" and
-- "not a match" are kept with who and when, and "not a match" stops the handover. Fixtures start with "dr".
select test.suite('99 req1367 id at the door');
grant usage on schema test to service_role;
grant execute on all functions in schema test to authenticated, anon, service_role;

select test.mk_user('dr_cs', 'va', 'cs');
select test.mk_user('dr_field', 'field', null, 'driver');
select test.mk_owner('dr_o');
select test.mk_vehicle('DRA', 'dr_o');
select test.mk_vehicle('DRB', 'dr_o');
select test.mk_renter('dr_r');
create function test.drd(p_hours integer) returns text language sql stable as $$
  select to_char((now() at time zone 'America/Toronto') + make_interval(hours => p_hours), 'YYYY-MM-DD HH24:MI') $$;
select test.mk_booking('DR-1', 'DRA', 'dr_r', test.drd(5), test.drd(60), 'confirmed');
select test.mk_booking('DR-2', 'DRB', 'dr_r', test.drd(5), test.drd(60), 'confirmed');
insert into booking_drivers (booking_id, driver_id, role, full_name, date_of_birth, licence_number, licence_class, licence_expiry, age_at_pickup, age_band)
select test.id('booking:' || n), test.id('driver:dr_r'), 'renter', 'Dr R', date '1990-05-05', 'L1', 'G', date '2031-01-01', 36, '26_plus' from unnest(array['DR-1', 'DR-2']) n;

-- DR-1 has a field person on the handover; DR-2 has none. The same To do is made for both.
create table test.drj (n text, id uuid);
insert into field_jobs (kind, booking_id, vehicle_id, assigned_to, scheduled_at, status)
select 'handover', b.id, b.vehicle_id, test.id('dr_field'), b.pickup_at, 'scheduled' from bookings b where b.id = test.id('booking:DR-1')
   and not exists (select 1 from field_jobs j where j.booking_id = b.id and j.kind in ('handover', 'delivery'));
update field_jobs set assigned_to = test.id('dr_field'), status = 'scheduled' where booking_id = test.id('booking:DR-1') and kind in ('handover', 'delivery');
update field_jobs set assigned_to = null, status = 'scheduled' where booking_id = test.id('booking:DR-2') and kind in ('handover', 'delivery');
insert into test.drj select 'DR-1', id from field_jobs where booking_id = test.id('booking:DR-1') and kind in ('handover', 'delivery') limit 1;
select app.raise_task(p_type => 'verify_renter', p_title => 'ID ' || n, p_booking => test.id('booking:' || n), p_queue => 'cs', p_dedupe => 'dr:' || n) from unnest(array['DR-1', 'DR-2']) n;
select test.eq('the office gets no ID To do when a field person has the handover, and gets it when nobody does',
  (select string_agg(dedupe_key || '=' || status, ',' order by dedupe_key) from tasks where dedupe_key like 'dr:%'), 'dr:DR-1=done,dr:DR-2=open');
update field_jobs set assigned_to = test.id('dr_field') where booking_id = test.id('booking:DR-2') and kind in ('handover', 'delivery');
select test.eq('a job given to a field person takes the open ID To do with it',
  (select status::text from tasks where dedupe_key = 'dr:DR-2'), case when exists (select 1 from field_jobs where booking_id = test.id('booking:DR-2') and kind in ('handover', 'delivery')) then 'done' else 'open' end);

create function test.dr_up(p_kind text) returns uuid language sql as $$
  select app.register_verification_upload(test.id('booking:DR-1'), test.id('dr_cs'), p_kind, test.id('driver:dr_r'),
    'renters/dr/' || p_kind || '-' || gen_random_uuid() || '.jpg', repeat('e', 64), 'image/jpeg', null, 'identity') $$;
select test.dr_up(k) from unnest(array['licence_front', 'licence_back', 'selfie']) k;
create function test.dr_door(p_call text, p_name text, p jsonb default '{}') returns jsonb language sql volatile as $$
  select app.door(test.id('dr_field'), 'aal2', p_call, p_name, jsonb_build_object('job', (select id from test.drj where n = 'DR-1'), 'id', (select id from test.drj where n = 'DR-1')) || p) $$;

select test.throws('a licence uploaded a moment ago is not matched before it is read',
  format($$select test.dr_door('field_do', 'licence_approve_all', '{"face": "match"}')$$), 'still being read');
update verification_uploads set uploaded_at = now() - interval '10 minutes' where booking_id = test.id('booking:DR-1');
select test.eq('not a match: nothing is approved and the job shows it stopped',
  (test.dr_door('field_do', 'licence_approve_all', '{"face": "unsure"}') ->> 'told') || ' ' || (select (x ->> 'id_stopped') || ' ' || (x #>> '{id_check,match}') from test.dr_door('field_read', 'job') x), 'true true false');
select test.throws('not a match: the car cannot be handed over', format($$update bookings set handed_over_at = now() where id = %L$$, test.id('booking:DR-1')), 'not a match');
select app.licence_ask_sweep(now());
select test.eq('not a match: the sweep leaves it for an Admin', (select status::text from tasks where dedupe_key = 'licence_exception:' || test.id('booking:DR-1') || ':face'), 'open');
update tasks set status = 'done', completed_at = now() where dedupe_key = 'licence_exception:' || test.id('booking:DR-1') || ':face';
select test.eq('match: the photos are approved', (test.dr_door('field_do', 'licence_approve_all', '{"face": "match"}') ->> 'approved'), '3');
select test.eq('match: who and when are kept',
  (select (x #>> '{id_check,match}') || ' ' || (x #>> '{id_check,by}' is not null) || ' ' || (x #>> '{id_check,at}' is not null) || ' ' || (x ->> 'id_stopped') from test.dr_door('field_read', 'job') x), 'true true true false');
select test.eq('the job says where the money stands',
  (select (x -> 'money') ?& array['open_cents', 'deposit_cents', 'pay_later', 'insurer', 'reported'] from test.dr_door('field_read', 'job') x)::text, 'true');
select test.ok('the new functions are the server''s only', not has_function_privilege('authenticated', 'app.id_at_door(uuid)', 'execute') and not has_function_privilege('anon', 'app.log_door_id(uuid,uuid,text)', 'execute'));
update field_jobs set assigned_to = null where booking_id = test.id('booking:DR-2') and kind in ('handover', 'delivery');
select test.eq('a job that loses its field person gives the ID To do back',
  (select status::text from tasks where dedupe_key = 'dr:DR-2'), case when exists (select 1 from field_jobs where booking_id = test.id('booking:DR-2') and kind in ('handover', 'delivery')) then 'open' else 'done' end);
