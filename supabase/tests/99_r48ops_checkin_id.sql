-- 99: release 48, operations screens (3292, 3293): the pickup identity check. The photos taken at the pickup are kept with
-- the booking's licence documents and never touch the identity check on file; the check compares the licence and the
-- card shown with what is on file, flags Fleet and Admin on a mismatch, marks the booking and goes into the dispute pack.
-- docs/changes/2026-11-20-r48-ops-screens.md. Fixtures start with "ci" and use example.test only.
select test.suite('99 r48 ops: the pickup identity check');

select test.mk_user('ci_admin', 'admin');
select test.mk_user('ci_field', 'field');
select test.mk_user('ci_cs', 'va', 'cs');
select test.mk_user('ci_fin', 'va', 'finance');
select test.mk_owner('ci_olga');
select test.mk_vehicle('ci_car', 'ci_olga');
select test.mk_renter('ci_rita');
select test.mk_renter('ci_other');
select test.mk_booking('CI-1', 'ci_car', 'ci_rita', to_char(now() at time zone 'America/Toronto' + interval '2 hours', 'YYYY-MM-DD HH24:MI'), to_char(now() at time zone 'America/Toronto' + interval '3 days', 'YYYY-MM-DD HH24:MI'), 'confirmed');
select test.mk_booking('CI-2', 'ci_car', 'ci_other', to_char(now() at time zone 'America/Toronto' + interval '20 days', 'YYYY-MM-DD HH24:MI'), to_char(now() at time zone 'America/Toronto' + interval '22 days', 'YYYY-MM-DD HH24:MI'), 'requested');
insert into booking_drivers (booking_id, driver_id, role, full_name, date_of_birth, licence_number, licence_class, licence_issuer, licence_expiry)
select b.id, test.id('driver:ci_rita'), 'renter', 'Ci Rita', date '1990-05-05', 'L1234', 'G', 'ON', date '2030-01-01' from bookings b where b.booking_number = 'CI-1'
on conflict do nothing;
-- the renter's identity is verified, with an approved licence front on file
insert into documents (id, kind, title, storage_bucket, storage_path, mime_type, retention, renter_id, booking_id)
values (test.id('ci_doc'), 'id_front', 'Licence, front: Ci Rita', 'identity', 'ci/front.jpg', 'image/jpeg', 'id_face_90d', test.id('renter:ci_rita'), test.id('booking:CI-1'));
insert into verification_uploads (id, booking_id, driver_id, kind, document_id, status, reviewed_by, reviewed_at)
values (test.id('ci_up'), test.id('booking:CI-1'), test.id('driver:ci_rita'), 'licence_front', test.id('ci_doc'), 'approved', test.id('ci_admin'), now());
update booking_drivers set identity_verified_on = current_date, identity_method = 'staff_review' where booking_id = test.id('booking:CI-1') and driver_id = test.id('driver:ci_rita'); -- date-safe: identity verified on the day of the run, never a due date

create temp table ci as select null::text as k, null::uuid as id limit 0;
create or replace function pg_temp.photo(p_by text, p_booking text, p_side text, p_path text) returns uuid language sql as $$
  select public.server_checkin_id_photo(test.id(p_by), jsonb_build_object('booking', test.id('booking:' || p_booking), 'side', p_side, 'path', p_path, 'mime', 'image/jpeg', 'sha256', repeat('a', 64)))
$$;

-- who may add it, and when
select test.throws('ID photo: not someone else''s renter', $$select pg_temp.photo('ci_other', 'CI-1', 'front', 'ci/x.jpg')$$, 'Only the staff handing the car over');
select test.throws('ID photo: not office staff who do not hand cars over', $$select pg_temp.photo('ci_fin', 'CI-1', 'front', 'ci/x.jpg')$$, 'Only the staff handing the car over');
select test.throws('ID photo: front, back or selfie only', $$select pg_temp.photo('ci_field', 'CI-1', 'card', 'ci/x.jpg')$$, 'front or the back');
select test.throws('ID photo: at the pickup, not on a request', $$select pg_temp.photo('ci_other', 'CI-2', 'front', 'ci/x.jpg')$$, 'taken at the pickup');
select test.throws('ID photo: needs its file', $$select pg_temp.photo('ci_field', 'CI-1', 'front', '')$$, 'key of its file');

-- field staff take the front; the renter adds the back from the self check-in
insert into ci select 'front', pg_temp.photo('ci_field', 'CI-1', 'front', 'checkin/ci/front-1.jpg');
insert into ci select 'back', pg_temp.photo('ci_rita', 'CI-1', 'back', 'checkin/ci/back-1.jpg');
select test.eq('ID photo: kept as a record of its own kind, for the renter of the booking',
  (select string_agg(u.kind || '/' || u.status || '/' || (u.driver_id = test.id('driver:ci_rita')), ', ' order by u.kind) from verification_uploads u where u.id in (select id from ci)),
  'licence_back_pickup/at_pickup/true, licence_front_pickup/at_pickup/true');
select test.eq('ID photo: stored with the ID images (private bucket, purged with them)',
  (select d.kind || '/' || d.storage_bucket || '/' || d.retention || '/' || (d.purge_after > now() + interval '80 days') || '/' || d.title
     from documents d join verification_uploads u on u.document_id = d.id where u.id = (select id from ci where k = 'front')),
  'id_front/identity/id_face_90d/true/Licence at pickup, front: Ci Rita');

-- it never touches the identity check: the approved licence stays approved, the driver stays verified, nothing waits
select test.eq('ID photo: the approved licence on file stays approved', (select status from verification_uploads where id = test.id('ci_up')), 'approved');
select test.ok('ID photo: the driver stays verified', (select identity_verified_on is not null from booking_drivers where booking_id = test.id('booking:CI-1') and driver_id = test.id('driver:ci_rita')));
select test.eq('ID photo: nothing waits for review', (select count(*) from app.doc_review_pending(test.id('booking:CI-1'))), 0::bigint);
select test.eq('ID photo: no identity check was opened or reset',
  (select count(*) from identity_verifications where booking_id = test.id('booking:CI-1') and status = 'pending'), 0::bigint);

-- a retake replaces the earlier pickup photo of that side, nothing else
insert into ci select 'front2', pg_temp.photo('ci_field', 'CI-1', 'front', 'checkin/ci/front-2.jpg');
select test.eq('ID photo: a retake replaces the earlier pickup photo',
  (select string_agg(u.status, ',' order by u.uploaded_at, u.id) from verification_uploads u where u.booking_id = test.id('booking:CI-1') and u.kind = 'licence_front_pickup'), 'replaced,at_pickup');
select test.eq('ID photo: the approved licence is still there after a retake', (select status from verification_uploads where id = test.id('ci_up')), 'approved');
select test.throws('ID photo: a record is never a review status', $$update verification_uploads set status = 'submitted' where kind = 'licence_front_pickup' and status = 'at_pickup'$$, 'verification_uploads_pickup_status');
select test.throws('ID photo: a licence upload is never "at pickup"', format($$update verification_uploads set status = 'at_pickup' where id = %L$$, test.id('ci_up')), 'verification_uploads');

-- where staff review IDs: listed with the booking's uploads, and opened with View (logged)
select test.eq('review: an Admin sees the pickup photos with the licence',
  (select string_agg(u ->> 'kind', ',' order by u ->> 'kind') from jsonb_array_elements(app.door(test.id('ci_admin'), 'aal2', 'ops_read', 'doc_review', jsonb_build_object('booking', test.id('booking:CI-1'))) -> 'uploads') u),
  'licence_back_pickup,licence_front,licence_front_pickup');
select test.eq('review: customer service too', (select count(*) from jsonb_array_elements(app.door(test.id('ci_cs'), 'aal2', 'ops_read', 'doc_review', jsonb_build_object('booking', test.id('booking:CI-1'))) -> 'uploads') u where u ->> 'status' = 'at_pickup'), 2::bigint);
select test.eq('review: View opens the file for the reviewer',
  (select v ->> 'path' from app.door(test.id('ci_admin'), 'aal2', 'ops_read', 'doc_view', jsonb_build_object('upload', (select id from ci where k = 'front2'))) v), 'checkin/ci/front-2.jpg');
select test.ok('review: the view is logged', exists (select 1 from audit_log where action = 'document_view' and actor_user_id = test.id('ci_admin') and after ->> 'kind' = 'licence_front_pickup'));
select test.throws('review: Finance may not view it', format($$select app.door(%L, 'aal2', 'ops_read', 'doc_view', jsonb_build_object('upload', %L::uuid))$$, test.id('ci_fin'), (select id from ci where k = 'front2')), 'review');

-- the dispute pack carries them with the licence images
insert into dispute_packs (booking_id, status) values (test.id('booking:CI-1'), 'queued');
select test.eq('dispute pack: the pickup photos are with the licence images',
  (select string_agg((l ->> 'kind') || ':' || (l ->> 'status'), ', ' order by l ->> 'kind')
     from jsonb_array_elements(public.server_dispute_evidence((select id from dispute_packs where booking_id = test.id('booking:CI-1'))) -> 'licence') l),
  'licence_back_pickup:taken at pickup, licence_front:approved, licence_front_pickup:taken at pickup');
select test.ok('server only', not has_function_privilege('anon', 'public.server_checkin_id_photo(uuid, jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'public.server_checkin_id_photo(uuid, jsonb)', 'execute')
  and has_function_privilege('service_role', 'public.server_checkin_id_photo(uuid, jsonb)', 'execute'));

-- ================================================================ the check (3293)
insert into payment_methods (id, renter_id, card_brand, card_last4, cardholder_name) values (test.id('ci_card'), test.id('renter:ci_rita'), 'visa', '4242', 'Ci Rita');
update bookings set card_on_file_id = test.id('ci_card') where id = test.id('booking:CI-1');
create or replace function pg_temp.chk(p_by text, p jsonb) returns jsonb language sql as $$
  select public.server_pickup_identity_record(test.id(p_by), jsonb_build_object('booking', test.id('booking:CI-1')) || p)
$$;
select test.throws('check: not someone else''s renter', $$select pg_temp.chk('ci_other', '{}')$$, 'Only the staff handing the car over');
select test.throws('check: not Finance', $$select pg_temp.chk('ci_fin', '{}')$$, 'Only the staff handing the car over');

-- everything agrees: a match, no flag
create temp table ck as select 'ok'::text as k, pg_temp.chk('ci_field', jsonb_build_object('id_upload', (select id from ci where k = 'front2'),
  'read', jsonb_build_object('name', 'RITA, CI', 'number', 'l-1234', 'expiry', '2030-01-01'), 'face', 'same', 'card', jsonb_build_object('last4', 'yes', 'name', 'yes'))) as v;
select test.eq('check: everything agrees', (select (v ->> 'outcome') || ' ' || (v -> 'results')::text from ck where k = 'ok'),
  'match {"face": "match", "name": "match", "expiry": "match", "number": "match", "card_name": "match", "card_last4": "match"}');
select test.eq('check: a match raises nothing', (select count(*) from tasks where booking_id = test.id('booking:CI-1') and task_type like 'pickup%'), 0::bigint);
select test.ok('check: a match leaves the booking unmarked', not app.pickup_identity_marked(test.id('booking:CI-1')));
select test.eq('check: only the last four digits are kept', (select card_last4 from pickup_identity_checks where id = (select (v ->> 'id')::uuid from ck where k = 'ok')), '4242');
select test.throws('check: never a card number', $$update pickup_identity_checks set card_last4 = '4242424242424242'$$, 'pickup_identity_checks_last4');

-- nothing could be read and the face is unsure: unclear, no flag, nothing stopped
insert into ck select 'unsure', pg_temp.chk('ci_rita', jsonb_build_object('face', 'unsure', 'card', jsonb_build_object('last4', 'no')));
select test.eq('check: unsure is not a mismatch (and a renter cannot answer for the card)', (select (v ->> 'outcome') || ' ' || (v #>> '{results,card_last4}') from ck where k = 'unsure'), 'unclear not_checked');
select test.eq('check: unsure raises nothing', (select count(*) from tasks where booking_id = test.id('booking:CI-1') and task_type like 'pickup%'), 0::bigint);

-- a different person: the name, the number and the face differ, the licence expired
insert into ck select 'bad', pg_temp.chk('ci_field', jsonb_build_object('read', jsonb_build_object('name', 'Sam Other', 'number', 'Z9999', 'expiry', '2020-02-02'), 'face', 'different'));
select test.eq('check: a mismatch on each thing compared', (select (v ->> 'outcome') || ' ' || jsonb_array_length(v -> 'mismatches') || ' ' || (v #>> '{results,card_name}') from ck where k = 'bad'), 'mismatch 5 mismatch');
select test.eq('check: Fleet and Admin are told at once, urgently',
  (select string_agg(queue || ':' || priority || ':' || title, ', ' order by queue) from tasks where booking_id = test.id('booking:CI-1') and task_type = 'pickup_identity'),
  'admin:urgent:Possible wrong person at pickup: CI-1, fleet:urgent:Possible wrong person at pickup: CI-1');
select test.ok('check: the booking is marked', app.pickup_identity_marked(test.id('booking:CI-1')));
select test.ok('check: the staff alert went out', exists (select 1 from app_events e where e.payload ->> 'rule' = 'pickup_wrong_person'));
select test.eq('check: it never stops the pickup (the booking and the driver are as they were)',
  (select b.status::text || '/' || (d.identity_verified_on is not null) from bookings b join booking_drivers d on d.booking_id = b.id where b.id = test.id('booking:CI-1')), 'confirmed/true');
select test.eq('check: a second mismatch does not pile up To do''s',
  (select count(*) from (select pg_temp.chk('ci_field', '{"face": "different"}')) x, tasks t where t.booking_id = test.id('booking:CI-1') and t.task_type = 'pickup_identity'), 2::bigint);

-- the card: not the last four on file; and on a card-coverage rental a card in another name is a coverage problem
update bookings set coverage_option = 2 where id = test.id('booking:CI-1');
insert into ck select 'card', pg_temp.chk('ci_field', jsonb_build_object('card', jsonb_build_object('last4', 'no', 'name', 'no')));
select test.eq('check: the card shown is not the card on file', (select (v #>> '{results,card_last4}') || ' ' || (v #>> '{results,card_name}') || ' ' || (v ->> 'coverage_problem') from ck where k = 'card'), 'mismatch mismatch true');
select test.eq('check: raised as a coverage problem', (select count(*) from tasks where booking_id = test.id('booking:CI-1') and task_type = 'pickup_card_coverage' and queue = 'admin' and priority = 'urgent'), 1::bigint);

-- what the screens show
select test.eq('view: staff see the card on file and the mark',
  (select (v #>> '{card,brand}') || ' ' || (v #>> '{card,last4}') || ' ' || (v #>> '{card,name}') || ' ' || (v ->> 'marked') || ' ' || (v #>> '{last,outcome}') || ' ' || (v ->> 'booking_name' is not null)
     from public.server_pickup_identity_view(test.id('ci_field'), test.id('booking:CI-1')) v), 'visa 4242 Ci Rita true mismatch true');
select test.eq('view: the pickup photo beside the licence on file',
  (select (d #>> '{on_file,0,kind}') || ' ' || jsonb_array_length(d -> 'at_pickup') from jsonb_array_elements(public.server_pickup_identity_view(test.id('ci_admin'), test.id('booking:CI-1')) -> 'drivers') d limit 1), 'licence_front 2');
select test.eq('view: the renter sees no card, no reasons and no mark',
  (select (v -> 'card')::text || ' ' || (v #>> '{last,mismatches}') || ' ' || (v ->> 'marked') from public.server_pickup_identity_view(test.id('ci_rita'), test.id('booking:CI-1')) v), 'null [] false');
select test.ok('view: nobody else', public.server_pickup_identity_view(test.id('ci_other'), test.id('booking:CI-1')) is null and public.server_pickup_identity_view(test.id('ci_fin'), test.id('booking:CI-1')) is null);
select test.eq('source: the face on file, for the server', (select v ->> 'path' from public.server_pickup_identity_source(test.id('ci_field'), test.id('booking:CI-1'), test.id('driver:ci_rita')) v), 'ci/front.jpg');
select test.ok('source: not for someone else', public.server_pickup_identity_source(test.id('ci_other'), test.id('booking:CI-1'), test.id('driver:ci_rita')) is null);

-- the mark goes when Fleet and Admin have dealt with it
update tasks set status = 'done', completed_at = now() where booking_id = test.id('booking:CI-1') and task_type like 'pickup%';
select test.ok('mark: gone once the To do''s are done', not app.pickup_identity_marked(test.id('booking:CI-1')));

-- evidence
select test.eq('dispute pack: every check, with its outcome',
  (select string_agg(c ->> 'outcome', ',' order by c ->> 'at') from jsonb_array_elements(public.server_dispute_evidence((select id from dispute_packs where booking_id = test.id('booking:CI-1'))) -> 'pickup_identity') c),
  'match,unclear,mismatch,mismatch,mismatch');
select test.ok('checks: RLS on, and the functions are for the server only', (select relrowsecurity from pg_class where relname = 'pickup_identity_checks')
  and not has_function_privilege('authenticated', 'public.server_pickup_identity_record(uuid, jsonb)', 'execute')
  and not has_function_privilege('anon', 'public.server_pickup_identity_view(uuid, uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.server_pickup_identity_source(uuid, uuid, uuid)', 'execute'));

-- ================================================================
-- 99: REQ-1367 (7627): the ID belongs to the field person on the handover. No routine ID To do for the office, "match" and
-- "not a match" are kept with who and when, and "not a match" stops the handover. Fixtures start with "dr".
grant usage on schema test to service_role;
grant execute on all functions in schema test to authenticated, anon, service_role;

select test.mk_user('iad_cs', 'va', 'cs');
select test.mk_user('iad_field', 'field', null, 'driver');
select test.mk_owner('iad_o');
select test.mk_vehicle('IADA', 'iad_o');
select test.mk_vehicle('IADB', 'iad_o');
select test.mk_renter('iad_r');
create function test.iadd(p_hours integer) returns text language sql stable as $$
  select to_char((now() at time zone 'America/Toronto') + make_interval(hours => p_hours), 'YYYY-MM-DD HH24:MI') $$;
select test.mk_booking('IAD-1', 'IADA', 'iad_r', test.iadd(5), test.iadd(60), 'confirmed');
select test.mk_booking('IAD-2', 'IADB', 'iad_r', test.iadd(5), test.iadd(60), 'confirmed');
insert into booking_drivers (booking_id, driver_id, role, full_name, date_of_birth, licence_number, licence_class, licence_expiry, age_at_pickup, age_band)
select test.id('booking:' || n), test.id('driver:iad_r'), 'renter', 'Iad R', date '1990-05-05', 'L1', 'G', date '2031-01-01', 36, '26_plus' from unnest(array['IAD-1', 'IAD-2']) n;

-- IAD-1 has a field person on the handover; IAD-2 has none. The same To do is made for both.
create table test.iadj (n text, id uuid);
insert into field_jobs (kind, booking_id, vehicle_id, assigned_to, scheduled_at, status)
select 'handover', b.id, b.vehicle_id, test.id('iad_field'), b.pickup_at, 'scheduled' from bookings b where b.id = test.id('booking:IAD-1')
   and not exists (select 1 from field_jobs j where j.booking_id = b.id and j.kind in ('handover', 'delivery'));
update field_jobs set assigned_to = test.id('iad_field'), status = 'scheduled' where booking_id = test.id('booking:IAD-1') and kind in ('handover', 'delivery');
update field_jobs set assigned_to = null, status = 'scheduled' where booking_id = test.id('booking:IAD-2') and kind in ('handover', 'delivery');
insert into test.iadj select 'IAD-1', id from field_jobs where booking_id = test.id('booking:IAD-1') and kind in ('handover', 'delivery') limit 1;
select app.raise_task(p_type => 'verify_renter', p_title => 'ID ' || n, p_booking => test.id('booking:' || n), p_queue => 'cs', p_dedupe => 'iad:' || n) from unnest(array['IAD-1', 'IAD-2']) n;
select test.eq('the office gets no ID To do when a field person has the handover, and gets it when nobody does',
  (select string_agg(dedupe_key || '=' || status, ',' order by dedupe_key) from tasks where dedupe_key like 'iad:%'), 'iad:IAD-1=done,iad:IAD-2=open');
update field_jobs set assigned_to = test.id('iad_field') where booking_id = test.id('booking:IAD-2') and kind in ('handover', 'delivery');
select test.eq('a job given to a field person takes the open ID To do with it',
  (select status::text from tasks where dedupe_key = 'iad:IAD-2'), case when exists (select 1 from field_jobs where booking_id = test.id('booking:IAD-2') and kind in ('handover', 'delivery')) then 'done' else 'open' end);

create function test.iad_up(p_kind text) returns uuid language sql as $$
  select app.register_verification_upload(test.id('booking:IAD-1'), test.id('iad_cs'), p_kind, test.id('driver:iad_r'),
    'renters/dr/' || p_kind || '-' || gen_random_uuid() || '.jpg', repeat('e', 64), 'image/jpeg', null, 'identity') $$;
select test.iad_up(k) from unnest(array['licence_front', 'licence_back', 'selfie']) k;
create function test.iad_door(p_call text, p_name text, p jsonb default '{}') returns jsonb language sql volatile as $$
  select app.door(test.id('iad_field'), 'aal2', p_call, p_name, jsonb_build_object('job', (select id from test.iadj where n = 'IAD-1'), 'id', (select id from test.iadj where n = 'IAD-1')) || p) $$;

select test.throws('no match before Start: the person is not in front of them yet',
  format($$select test.iad_door('field_do', 'licence_approve_all', '{"face": "match"}')$$), 'Press Start first');
update field_jobs set status = 'in_progress', started_at = now() where booking_id = test.id('booking:IAD-1') and kind in ('handover', 'delivery');
select test.throws('a licence uploaded a moment ago is not matched before it is read',
  format($$select test.iad_door('field_do', 'licence_approve_all', '{"face": "match"}')$$), 'still being read');
update verification_uploads set uploaded_at = now() - interval '10 minutes' where booking_id = test.id('booking:IAD-1');
select test.eq('not a match: nothing is approved and the job shows it stopped',
  (test.iad_door('field_do', 'licence_approve_all', '{"face": "unsure"}') ->> 'told') || ' ' || (select (x ->> 'id_stopped') || ' ' || (x #>> '{id_check,match}') from test.iad_door('field_read', 'job') x), 'true true false');
select test.throws('not a match: the car cannot be handed over', format($$update bookings set handed_over_at = now() where id = %L$$, test.id('booking:IAD-1')), 'not a match');
select app.licence_ask_sweep(now());
select test.eq('not a match: the sweep leaves it for an Admin', (select status::text from tasks where dedupe_key = 'licence_exception:' || test.id('booking:IAD-1') || ':face'), 'open');
update tasks set status = 'done', completed_at = now() where dedupe_key = 'licence_exception:' || test.id('booking:IAD-1') || ':face';
select test.ok('what the reader could not settle is shown before a match counts', (test.iad_door('field_do', 'licence_approve_all', '{"face": "match"}') ->> 'confirm') is not null);
select test.eq('match: the photos are approved', (test.iad_door('field_do', 'licence_approve_all', '{"face": "match", "checked": true}') ->> 'approved'), '3');
select test.eq('match: who and when are kept',
  (select (x #>> '{id_check,match}') || ' ' || (x #>> '{id_check,by}' is not null) || ' ' || (x #>> '{id_check,at}' is not null) || ' ' || (x ->> 'id_stopped') from test.iad_door('field_read', 'job') x), 'true true true false');
select test.eq('the job says where the money stands',
  (select (x -> 'money') ?& array['open_cents', 'deposit_cents', 'pay_later', 'insurer', 'reported'] from test.iad_door('field_read', 'job') x)::text, 'true');
select test.ok('the new functions are the server''s only', not has_function_privilege('authenticated', 'app.id_at_door(uuid)', 'execute') and not has_function_privilege('anon', 'app.log_door_id(uuid,uuid,text)', 'execute'));
update field_jobs set assigned_to = null where booking_id = test.id('booking:IAD-2') and kind in ('handover', 'delivery');
select test.eq('a job that loses its field person gives the ID To do back',
  (select status::text from tasks where dedupe_key = 'iad:IAD-2'), 'open');
select test.eq('REQ-1390: the Check-in list holds the person''s own check-in still to do',
  (select string_agg(x ->> 'booking_number', ',') || ' ' || bool_and((x ->> 'kind') = 'pickup') from jsonb_array_elements(test.iad_door('field_read', 'check_list')) x), 'IAD-1 true');
-- REQ-1405, BR-506: the car came back and nobody had recorded the pickup. The check-out is listed, and one tap records the pickup first.
select test.mk_vehicle('IADC', 'iad_o');
select test.mk_booking('IAD-3', 'IADC', 'iad_r', test.iadd(-26), test.iadd(-1), 'confirmed');
delete from field_jobs where booking_id = test.id('booking:IAD-3');
insert into field_jobs (kind, booking_id, vehicle_id, assigned_to, scheduled_at, status)
select 'return_check_in', b.id, b.vehicle_id, test.id('iad_field'), b.return_at, 'scheduled' from bookings b where b.id = test.id('booking:IAD-3');
create function test.iad_back() returns text language sql volatile as $$
  select string_agg((x ->> 'kind') || ' ' || (x ->> 'unrecorded'), ',') from jsonb_array_elements(test.iad_door('field_read', 'check_list')) x where x ->> 'booking_number' = 'IAD-3' $$;
select test.eq('BR-506: a return due with no pickup recorded is listed', test.iad_back(), 'return true');
select test.iad_door('ops_do', 'pickup_record_booked_time', '{"booking": "IAD-3"}');
select test.eq('BR-506: the field person''s tap puts it on rent', (select status::text from bookings where id = test.id('booking:IAD-3')), 'on_rent');
select test.eq('BR-506: its check-out is then an ordinary one', test.iad_back(), 'return false');
-- BR-507 (7873): a check-in just recorded left the page. It is in the done list, which the to-do list never repeats.
create function test.iad_done() returns text language sql volatile as $$
  select coalesce(string_agg(x ->> 'kind', ',' order by x ->> 'kind'), 'none') from jsonb_array_elements(test.iad_door('field_read', 'check_list', '{"done": true}')) x where x ->> 'booking_number' = 'IAD-3' $$;
insert into field_jobs (kind, booking_id, vehicle_id, assigned_to, scheduled_at, status)
select 'handover', b.id, b.vehicle_id, test.id('iad_field'), b.pickup_at, 'scheduled' from bookings b where b.id = test.id('booking:IAD-3');
update bookings set handed_over_at = now() - interval '1 hour' where id = test.id('booking:IAD-3');   -- date-safe: an hour ago is inside the 7 days
select test.eq('BR-507: a check-in just recorded is in the done list, its check-out is not', test.iad_done(), 'pickup');
select test.eq('BR-507: the to-do list holds only its check-out', test.iad_back(), 'return false');
update bookings set handed_over_at = now() - interval '8 days' where id = test.id('booking:IAD-3');   -- date-safe: 8 days ago is outside the 7 days
select test.eq('BR-507: it leaves the done list after 7 days', test.iad_done(), 'none');
-- the job keeps its first date when a rental is extended: the list goes by the booking's own return
create function test.iad_late(p_no text) returns text language sql volatile as $$
  select string_agg(concat_ws(' ', x ->> 'late', x ->> 'due'), ',') from jsonb_array_elements(test.iad_door('field_read', 'check_list')) x where x ->> 'booking_number' = p_no and x ->> 'kind' = 'return' $$;
select test.mk_booking('IAD-4', 'IADC', 'iad_r', test.iadd(0), test.iadd(72), 'on_rent');
select test.mk_booking('IAD-5', 'IADC', 'iad_r', test.iadd(-172), test.iadd(-72), 'on_rent');
delete from field_jobs where booking_id in (test.id('booking:IAD-4'), test.id('booking:IAD-5'));
insert into field_jobs (kind, booking_id, vehicle_id, assigned_to, scheduled_at, status)
select 'return_check_in', b.id, b.vehicle_id, test.id('iad_field'), now() - interval '400 hours', 'scheduled' from bookings b where b.id in (test.id('booking:IAD-4'), test.id('booking:IAD-5'));   -- date-safe: whole days away from today
select test.eq('BR-507: an extended rental is not late under its first date', test.iad_late('IAD-4'), 'false false');
select test.eq('BR-507: one past its own return still is', test.iad_late('IAD-5'), 'true true');
update field_jobs set status = 'done', completed_at = now() - interval '30 hours' where booking_id = test.id('booking:IAD-3') and kind = 'handover';   -- date-safe: hours ago
update bookings set handed_over_at = now() - interval '30 hours' where id = test.id('booking:IAD-3');   -- date-safe: hours ago, inside the 7 days
select test.eq('BR-507: a job page closed a day after it was done is listed as not opening',
  (select x ->> 'opens' from jsonb_array_elements(test.iad_door('field_read', 'check_list', '{"done": true}')) x where x ->> 'booking_number' = 'IAD-3'), 'false');
select test.eq('BR-507: a job due now opens', (select x ->> 'opens' from jsonb_array_elements(test.iad_door('field_read', 'check_list')) x where x ->> 'booking_number' = 'IAD-5'), 'true');
select test.ok('BR-507: the done list is the server''s only', not has_function_privilege('authenticated', 'app.field_check_done(uuid)', 'execute'));
select test.ok('REQ-1390: the list is the server''s only', not has_function_privilege('authenticated', 'app.field_check_list(uuid)', 'execute'));

-- a match recorded days before the handover does not count at the door
insert into booking_events (booking_id, kind, from_status, to_status, actor_type, details, created_at)
values (test.id('booking:IAD-2'), 'verification', 'confirmed', 'confirmed', 'staff', '{"face": "match"}', now() - interval '3 days');
select test.ok('an old match does not count', app.id_at_door_last(test.id('booking:IAD-2')) is null);
-- the G1 case below stands alone: close any licence To do the earlier steps left
update tasks set status = 'done', completed_at = now() where task_type = 'licence_exception' and booking_id = test.id('booking:IAD-2') and status in ('open', 'in_progress', 'waiting');
-- a G1 at the door: nothing is approved, and an office To do is made
insert into field_jobs (kind, booking_id, vehicle_id, assigned_to, scheduled_at, status)   -- date-safe: the handover is today
select 'handover', b.id, b.vehicle_id, test.id('iad_field'), now(), 'scheduled' from bookings b where b.id = test.id('booking:IAD-2')
   and not exists (select 1 from field_jobs j where j.booking_id = b.id and j.kind in ('handover', 'delivery'));
update field_jobs set assigned_to = test.id('iad_field'), scheduled_at = now(), status = 'in_progress', started_at = now() where booking_id = test.id('booking:IAD-2') and kind in ('handover', 'delivery');   -- date-safe: the handover is today
create temp table iad_g1 as select app.register_verification_upload(test.id('booking:IAD-2'), test.id('iad_cs'), 'licence_front', test.id('driver:iad_r'),
  'renters/iad/g1-' || gen_random_uuid() || '.jpg', repeat('f', 64), 'image/jpeg', null, 'identity') as id;
insert into licence_reads (booking_id, driver_id, upload_id, side, source, quality, first_name, last_name, date_of_birth, licence_number, licence_class, expires_on, issuer)
select test.id('booking:IAD-2'), test.id('driver:iad_r'), id, 'licence_front', 'vision', 'ok', 'Iad', 'R', date '1990-05-05', 'L1', 'G1', date '2031-01-01', 'ON' from iad_g1;
select test.iad_door('field_do', 'licence_approve_all', jsonb_build_object('face', 'match', 'job', (select id from field_jobs where booking_id = test.id('booking:IAD-2') and kind in ('handover', 'delivery') limit 1)));
select test.eq('a refused licence reaches the office',
  (select status::text from tasks where dedupe_key = 'licence_exception:' || test.id('booking:IAD-2') || ':refused'), 'open');

-- REQ-1370, REQ-1371 (the owner Dec 25): the doors behind photos in one go. A queued save sent twice answers once, the sorting
-- calls stop at their daily limit, and only someone who may hand over moves a photo. Fixtures start with "ph".
grant usage on schema test to service_role;
grant execute on all functions in schema test to authenticated, anon, service_role;
select test.mk_renter('ph_r');

select public.server_save_record(test.id('ph_r'), 'ph-key-0001', '{"status":"applied"}');
select public.server_save_record(test.id('ph_r'), 'ph-key-0001', '{"status":"again"}');
select test.eq('the second try of a save answers as the first did', public.server_save_seen(test.id('ph_r'), 'ph-key-0001') -> 'result' ->> 'status', 'applied');
select test.eq('another person does not see it', public.server_save_seen(gen_random_uuid(), 'ph-key-0001') is null, true);

select test.throws('a renter may not move a report photo',
  format($$select public.server_handover_angle_move(%L, 'x', 'front')$$, test.id('ph_r')), 'Only staff');
insert into handover_ai_use (day, n) values ((now() at time zone 'America/Toronto')::date, 599)
  on conflict (day) do update set n = 599;
select test.eq('the last sorting call of the day passes', public.server_handover_ai_take(), true);
select test.eq('the next is refused', public.server_handover_ai_take(), false);
delete from handover_ai_use;

-- REQ-1371 (8039): what the run behind an upload left is sorted later: a few at a time, again after a wait, and never without end
select test.mk_owner('ph_o'); select test.mk_vehicle('PHCAR', 'ph_o');
select test.mk_booking('PH-1', 'PHCAR', 'ph_r', '2024-05-02 10:00', '2024-05-05 10:00', 'closed');
insert into condition_reports (id, vehicle_id, booking_id, kind, performed_by, performed_at) values (test.id('ph_rep'), test.id('vehicle:PHCAR'), test.id('booking:PH-1'), 'return', test.id('ci_admin'), now() - interval '3 hours');
insert into condition_report_photos (condition_report_id, seq, shot, storage_path, taken_at)
select test.id('ph_rep'), g, 'other', 'ph/add-' || g, now() - case when g = 4 then interval '1 minute' else interval '3 hours' end from generate_series(1, 4) g;
create function pg_temp.ph_left(p_limit integer default 20) returns text language sql as $$
  select string_agg(x ->> 'path', ' ') from jsonb_array_elements(public.server_handover_sort_left(p_limit) -> 'photos') x where x ->> 'path' like 'ph/%' $$;
select test.eq('REQ-1371: photos nobody sorted are found; one just added is left to its own run', pg_temp.ph_left(), 'ph/add-1 ph/add-2 ph/add-3');
select test.eq('REQ-1371: in small batches', pg_temp.ph_left(2), 'ph/add-1 ph/add-2');
select public.server_handover_try('ph/add-1'), public.server_handover_angle('ph/add-2', 'front');
select test.eq('REQ-1371: a sorted one is out, a failed one waits while the rest goes on', pg_temp.ph_left(), 'ph/add-3');
update condition_report_photos set sort_tried_at = now() - interval '61 minutes' where storage_path = 'ph/add-1';
select test.eq('REQ-1371: then it is asked again, after those never asked', pg_temp.ph_left(), 'ph/add-3 ph/add-1');
update condition_report_photos set sort_tries = 5, sort_tried_at = now() - interval '9 days' where storage_path = 'ph/add-1';
select test.eq('REQ-1371: after 5 tries it stays for a person', pg_temp.ph_left(), 'ph/add-3');
select test.eq('REQ-1371: nor does opening the report ask for it again', (select count(*) from jsonb_array_elements(public.server_handover_unsorted(test.id('booking:PH-1')) -> 'photos') x where x ->> 'path' = 'ph/add-1'), 0::bigint);
update program_settings set ai_vision_enabled = true where id is not null;
create temp table ph_fn as select pg_get_functiondef('app.id_face_trial_due(integer)'::regprocedure) as d;
create or replace function app.id_face_trial_due(p_limit integer default 8) returns jsonb language sql stable as $$ select '[]'::jsonb $$;   -- the fixtures above have a pair of faces waiting
select test.ok('REQ-1371: the five-minute tick is told that photos wait', (public.server_jobs_due() ->> 'id_review')::boolean);
update condition_report_photos set angle = 'other' where storage_path like 'ph/%';
select test.ok('REQ-1371: and not when none does', not public.server_jobs_due() ? 'id_review');
do $$ begin execute (select d from ph_fn); end $$;

select test.eq('the new doors are for the server only', (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname in ('server_save_seen', 'server_save_record', 'server_review_photos_add', 'server_handover_unsorted',
     'server_handover_angle', 'server_handover_angle_move', 'server_handover_ai_take', 'server_handover_sort_left', 'server_handover_try')
     and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')))::int, 0);
select test.eq('nor may anyone signed in call the field door itself', has_function_privilege('authenticated', 'app.field_do(uuid, text, jsonb)', 'execute'), false);

-- REQ-1433 (kept here for the test budget): a check-in starts from the car's last check-out: the renter sees it, it charges nothing by itself. Fixtures
-- start with "q1433". Fake people, example.test only.
select test.mk_user('q1433_admin', 'admin');
select test.mk_owner('q1433_o');
select test.mk_vehicle('Q1433A', 'q1433_o');
select test.mk_renter('q1433_old'); select test.mk_renter('q1433_new'); select test.mk_renter('q1433_other');
select test.mk_booking('Q1433-1', 'Q1433A', 'q1433_old', '2024-04-02 10:00', '2024-04-05 10:00', 'closed');
select test.mk_booking('Q1433-2', 'Q1433A', 'q1433_new', '2024-04-08 10:00', '2024-04-12 10:00', 'confirmed');
insert into condition_reports (vehicle_id, booking_id, kind, performed_by, odometer_km, fuel_pct, completed_at)
values (test.id('vehicle:Q1433A'), test.id('booking:Q1433-1'), 'return', test.id('q1433_admin'), 41000, 75, '2024-04-05 10:00-04');

select test.eq('the renter is shown the last check-out, without the earlier booking number',
  (select concat_ws('/', r ->> 'found', r ->> 'odometer_km', r ->> 'fuel_pct', coalesce(r ->> 'booking_number', 'none'))
     from public.server_renter_carry_source(test.id('q1433_new'), test.id('booking:Q1433-2')) r), 'true/41000/75/none');
select test.throws('another renter is not shown it',
  format($$select public.server_renter_carry_source(%L, %L)$$, test.id('q1433_other'), test.id('booking:Q1433-2')), 'renter of the booking');

insert into condition_reports (vehicle_id, booking_id, kind, performed_by, completed_at)
values (test.id('vehicle:Q1433A'), test.id('booking:Q1433-2'), 'pickup', test.id('q1433_admin'), '2024-04-08 10:00-04');
select test.eq('a check-in with no reading says what it starts from',
  (select (notes like '%Starts from the check-out of%41000 km, fuel 75%. The renter has not confirmed it.%')::text
     from condition_reports where booking_id = test.id('booking:Q1433-2') and kind = 'pickup'), 'true');
select test.eq('and writes no reading to the booking, so no km is charged against it',
  (select coalesce(odometer_out_km::text, 'none') from bookings where id = test.id('booking:Q1433-2')), 'none');

-- a check-in of a trip that is not over is never offered: the car is still with that renter
select test.mk_vehicle('Q1433B', 'q1433_o');
select test.mk_booking('Q1433-3', 'Q1433B', 'q1433_old', '2024-05-02 10:00', '2024-05-20 10:00', 'on_rent');
select test.mk_booking('Q1433-4', 'Q1433B', 'q1433_new', '2024-05-21 10:00', '2024-05-23 10:00', 'confirmed');
insert into condition_reports (vehicle_id, booking_id, kind, performed_by, odometer_km, fuel_pct, completed_at)
values (test.id('vehicle:Q1433B'), test.id('booking:Q1433-3'), 'pickup', test.id('q1433_admin'), 52000, 50, '2024-05-02 10:00-04');
select test.eq('a trip still out gives nothing', public.server_renter_carry_source(test.id('q1433_new'), test.id('booking:Q1433-4')) ->> 'found', 'false');

-- held for the team: the renter's confirmation still lands on the report they finish
select test.mk_vehicle('Q1433C', 'q1433_o');
select test.mk_booking('Q1433-5', 'Q1433C', 'q1433_new', '2024-06-02 10:00', '2024-06-04 10:00', 'confirmed');
insert into self_handovers (booking_id, kind, submitted_by, at, note, photos)
values (test.id('booking:Q1433-5'), 'pickup', test.id('q1433_new'), '2024-06-02 10:00-04', 'The renter confirmed the photos and readings of the last check-out of Sat, Jun 1 are accurate.', '[]');
select test.eq('a held check-in is not asked for again', (select (r ->> 'found') || '/' || (r ->> 'held') from public.server_renter_carry_source(test.id('q1433_new'), test.id('booking:Q1433-5')) r), 'false/review');
insert into condition_reports (vehicle_id, booking_id, kind, performed_by, completed_at)
values (test.id('vehicle:Q1433C'), test.id('booking:Q1433-5'), 'pickup', test.id('q1433_admin'), '2024-06-02 11:00-04');
select test.ok('the confirmation is on the report', (select notes like '%renter confirmed the photos%' from condition_reports where booking_id = test.id('booking:Q1433-5')));
