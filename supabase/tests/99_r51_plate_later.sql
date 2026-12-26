-- 99: the plate is asked after the car is registered, not at the owner application (5212, REQ-141). Fixtures start
-- with "pl". Its own owners, cars and booking only; it changes no setting.
select test.suite('99 r51 plate later');
select test.mk_user('plt_admin', 'admin');
select test.mk_user('plt_fleet', 'va', 'fleet');
select test.mk_user('plt_sales', 'va', 'sales');
select test.mk_owner('plt_olive');
select test.mk_owner('plt_omar');
select test.mk_renter('plt_rita');
create function test.pl_do(p_user text, p jsonb) returns jsonb language sql as $$ select app.door(test.id(p_user), 'aal2', 'ops_do', 'vehicle_plate_set', p) $$;
create function test.pl_open(p_vehicle uuid) returns bigint language sql stable as $$
  select count(*) from tasks where vehicle_id = p_vehicle and task_type = 'plate_needed' and status in ('open', 'in_progress', 'waiting') $$;
create function test.pl_mails(p_vehicle uuid) returns bigint language sql stable as $$
  select count(*) from app_events where code = 'owner_plate_needed' and payload ->> 'vehicle_id' = p_vehicle::text $$;

-- ================================================================ 1. what a missing plate is
select test.eq('empty, blank, X only, zeros and placeholder words are missing',
  (select string_agg(app.plate_missing(x)::text, ',' order by n) from unnest(array[null, '', '  ', 'XXXXXXXX', 'xx-xx', 'TBD', 'n/a', '0000', 'Pending']) with ordinality t(x, n)),
  'true,true,true,true,true,true,true,true,true');
select test.eq('a real plate is not', (select string_agg(app.plate_missing(x)::text, ',' order by n) from unnest(array['ABCD 123', 'X1', 'CXXX123', '1234AB']) with ordinality t(x, n)),
  'false,false,false,false');

-- ================================================================ 2. the application never asks the plate
select test.ok('the fleet supplier route no longer refuses a car without its plate',
  position('Enter each car''s plate' in pg_get_functiondef('app.submit_owner_application_pre3800(jsonb, uuid)'::regprocedure)) = 0);
select test.ok('the VIN list no longer refuses a row without its plate', position('Enter its plate' in pg_get_functiondef('app.owner_add_vins_pre5610(uuid, jsonb)'::regprocedure)) = 0);
create temp table pl_car as select (app.add_owner_vehicle(test.id('owner:plt_olive'),
  '{"vin": "2PLTE5211RA000141", "title_status": "owned_outright", "year": 2021, "make": "Honda", "model": "Accord", "colour": "Grey", "odometer_km": 41000}'::jsonb, null, null) ->> 'vehicle_id')::uuid id;
select test.ok('an owner applies with no plate', exists (select 1 from vehicles v join pl_car c on c.id = v.id where v.plate is null and v.status = 'onboarding'));

-- ================================================================ 3. the step: the email to the owner and the To do for Fleet
select test.eq('Fleet has the To do "Plate needed"', (select test.pl_open(id) from pl_car), 1::bigint);
select test.ok('in the Fleet queue, titled with the car', exists (select 1 from tasks t join pl_car c on c.id = t.vehicle_id
  where t.task_type = 'plate_needed' and t.queue = 'fleet' and t.title like 'Plate needed: %Honda Accord%'));
select test.eq('no email on the insert from the application', (select test.pl_mails(id) from pl_car), 0::bigint);
select test.eq('the email goes by email only (no text template)', (select count(*) from notification_catalogue where code = 'owner_plate_needed' and audience = 'owner'), 1::bigint);
update vehicles set status = 'ready_to_list' where id = (select id from pl_car);
select test.eq('onboarding car, owner with a login: emailed once on the next change', (select test.pl_open(id) || ':' || test.pl_mails(id) from pl_car), '1:1');
select test.ok('the email links to the car''s plate step in the portal', exists (select 1 from app_events e join pl_car c on e.payload ->> 'vehicle_id' = c.id::text
  where e.code = 'owner_plate_needed' and e.entity_id = test.id('owner:plt_olive') and e.payload ->> 'plate_url' like '%/owner/vehicles/' || c.id || '#plate'
    and e.payload ->> 'first_name' is not null and e.payload ->> 'vehicle_name' like '%Honda Accord%'));
update vehicles set plate = 'XXXXXXXX' where id = (select id from pl_car);
select test.eq('another change repeats neither the email nor the To do', (select test.pl_open(id) || ':' || test.pl_mails(id) from pl_car), '1:1');
-- a test owner: the To do, never the email
select test.mk_owner('plt_tess');
update owners set is_test = true where id = test.id('owner:plt_tess');
create temp table pl_test_car as select (app.add_owner_vehicle(test.id('owner:plt_tess'),
  '{"vin": "2PLTE5213RA000142", "title_status": "owned_outright", "year": 2020, "make": "Honda", "model": "Civic", "colour": "Blue", "odometer_km": 52000}'::jsonb, null, null) ->> 'vehicle_id')::uuid id;
update vehicles set status = 'ready_to_list' where id = (select id from pl_test_car);
select test.eq('a test owner gets no email (Fleet still has the To do)', (select test.pl_open(id) || ':' || test.pl_mails(id) from pl_test_car), '1:0');

-- ================================================================ 4. a placeholder plate in real data: XXXXXXXX
select test.mk_vehicle('PL1', 'plt_olive');
select test.eq('a car with its plate has no step', test.pl_open(test.id('vehicle:PL1')), 0::bigint);
update vehicles set plate = 'XXXXXXXX' where id = test.id('vehicle:PL1');
select test.eq('XXXXXXXX counts as missing: the To do', test.pl_open(test.id('vehicle:PL1')), 1::bigint);
select test.eq('a listed car gets no email', test.pl_mails(test.id('vehicle:PL1')), 0::bigint);
select test.eq('not published, and says why', app.listing_auto_publish(test.id('vehicle:PL1')) ->> 'reason', 'Plate needed');
select test.throws('a listing cannot go published', $$insert into vehicle_listings (vehicle_id, status) values (test.id('vehicle:PL1'), 'published')$$, 'Plate needed: add the plate%published%');
select test.mk_booking('CC-PL1', 'PL1', 'plt_rita', '2031-03-02 10:00', '2031-03-05 10:00', 'confirmed');
select test.ok('the pickup checklist names the missing plate',
  app.handover_blockers(test.id('plt_admin'), test.id('booking:CC-PL1'), 'pickup') @> '[{"code": "plate"}]');
select test.throws('staff cannot override it (5621: only an Admin passes a missing plate)', format($$select app.handover_override(%L, '{"booking": "CC-PL1", "kind": "pickup", "reason": "Renter is waiting"}')$$, test.id('plt_fleet')),
  '%Only an Admin records a car without its plate%');
select test.throws('the car is not handed over, and says why', $$update bookings set status = 'on_rent', handed_over_at = now() where id = test.id('booking:CC-PL1')$$, 'Plate needed: add the plate%handed over%');

-- ================================================================ 5. adding the plate clears the step
select test.throws('another owner cannot add it', $$select test.pl_do('plt_omar', jsonb_build_object('vehicle_id', test.id('vehicle:PL1'), 'plate', 'PLAB123'))$$, 'Only the car''s owner%');
select test.throws('Sales cannot add it', $$select test.pl_do('plt_sales', jsonb_build_object('vehicle_id', test.id('vehicle:PL1'), 'plate', 'PLAB123'))$$, 'Only the car''s owner%');
select test.throws('a placeholder is refused', $$select test.pl_do('plt_olive', jsonb_build_object('vehicle_id', test.id('vehicle:PL1'), 'plate', 'xxx xxx'))$$, '%not a placeholder%');
select test.throws('a plate of 9 characters is refused', $$select test.pl_do('plt_olive', jsonb_build_object('vehicle_id', test.id('vehicle:PL1'), 'plate', 'PLAB12345'))$$, '%2 to 8%');
select test.mk_vehicle('PL2', 'plt_omar');
select test.throws('a plate on another car is refused', format($$select test.pl_do('plt_olive', jsonb_build_object('vehicle_id', %L, 'plate', %L))$$,
  test.id('vehicle:PL1'), (select plate from vehicles where id = test.id('vehicle:PL2'))), 'Plate % is on another car%');
select test.eq('the owner adds it in the portal', test.pl_do('plt_olive', jsonb_build_object('vehicle_id', test.id('vehicle:PL1'), 'plate', 'plab 123')) ->> 'plate', 'PLAB123');
select test.eq('the To do closed by itself', test.pl_open(test.id('vehicle:PL1')), 0::bigint);
select test.ok('audited', exists (select 1 from audit_log where action = 'vehicle_plate_set' and entity_id = test.id('vehicle:PL1')::text and after ->> 'plate' = 'PLAB123'));
select test.ok('the pickup checklist no longer names it', not (app.handover_blockers(test.id('plt_admin'), test.id('booking:CC-PL1'), 'pickup') @> '[{"code": "plate"}]'));
select test.ok('nothing blocks publishing or the handover for the plate', app.plate_block(test.id('vehicle:PL1'), 'published') is null);
select test.throws('the owner cannot change a real plate', $$select test.pl_do('plt_olive', jsonb_build_object('vehicle_id', test.id('vehicle:PL1'), 'plate', 'PLAB124'))$$, 'This car has its plate%');
select test.eq('Fleet corrects it on the car page', test.pl_do('plt_fleet', jsonb_build_object('vehicle_id', test.id('vehicle:PL1'), 'plate', 'PLAB124')) ->> 'plate', 'PLAB124');
select test.eq('the applied car: the owner adds it once registered', (select test.pl_do('plt_olive', jsonb_build_object('vehicle_id', id, 'plate', 'PLCD555')) ->> 'plate' from pl_car), 'PLCD555');
select test.eq('and its To do closed by itself', (select test.pl_open(id) from pl_car), 0::bigint);

-- ================================================================ 5. REQ-1186 (7280): the registration on file, the plate from it, sent to the insurer
create function test.pl_reg_events(p_doc uuid) returns bigint language sql stable as $$
  select count(*) from app_events where code = 'insurer_car_registration' and entity_id = p_doc $$;
select test.ok('a car without its registration is on the Fleet To do', app.registration_needed((select v from vehicles v where v.id = test.id('vehicle:PL1')))
  and exists (select 1 from tasks where dedupe_key = 'registration_needed' and queue = 'fleet' and status in ('open', 'in_progress', 'waiting')));
select test.ok('the bulk permit upload lists the car still without a registration (the owner Dec 18: a mass upload tool)',
  (app.permit_uploads_json(test.id('plt_admin')) -> 'missing') @> jsonb_build_array(jsonb_build_object('id', test.id('vehicle:PL1'))));
update fleet_insurance_policies set new_car_email = null;
insert into documents (kind, title, vehicle_id, storage_bucket, storage_path, mime_type)
values ('ownership_permit', 'Ownership permit', test.id('vehicle:PL1'), 'documents', 'permits/2031/pl1.pdf', 'application/pdf');
create temp table pl_doc as select id from documents where storage_path = 'permits/2031/pl1.pdf';
select test.ok('the car with its registration is no longer named', not exists (select 1 from tasks where dedupe_key = 'registration_needed'
  and status in ('open', 'in_progress', 'waiting') and detail like '%PLAB124%'));
select test.eq('no insurer email yet: nothing sent', (select test.pl_reg_events(id) from pl_doc), 0::bigint);
select test.ok('an Admin To do asks for the insurer''s email', exists (select 1 from tasks where dedupe_key = 'registration_insurer_email' and queue = 'admin' and status = 'open'));
select test.throws('a bad email is refused', $$select app.fleet_policy_save(test.id('plt_admin'), '{"insurer_name": "Plt Mutual", "policy_number": "PLT-1186", "effective_on": "2031-01-01", "expires_on": "2032-01-01", "new_car_email": "not an email"}'::jsonb)$$, 'Enter the insurer''s email%');
select test.ok('saving the email sends the registrations not sent yet', (app.fleet_policy_save(test.id('plt_admin'), '{"insurer_name": "Plt Mutual", "policy_number": "PLT-1186", "effective_on": "2031-01-01", "expires_on": "2032-01-01", "new_car_email": "Cars@PltMutual.example"}'::jsonb) ->> 'registrations_sent')::int >= 1);
select test.ok('to the policy''s email, with the plate and the policy', exists (select 1 from app_events e join pl_doc d on d.id = e.entity_id
  where e.code = 'insurer_car_registration' and e.payload ->> 'to_email' = 'cars@pltmutual.example' and e.payload ->> 'plate_text' = 'PLAB124' and e.payload ->> 'policy_number' = 'PLT-1186'));
select test.ok('the Admin To do closed', not exists (select 1 from tasks where dedupe_key = 'registration_insurer_email' and status = 'open'));
select test.ok('sent as Blind Spot Car Rental, to the insurer', exists (select 1 from notification_catalogue where code = 'insurer_car_registration' and audience = 'insurer' and from_address like 'Blind Spot Car Rental <%'));
select test.ok('logged on the car', exists (select 1 from audit_log where action = 'registration_to_insurer' and entity_id = test.id('vehicle:PL1')::text));
insert into documents (kind, title, vehicle_id, storage_bucket, storage_path, mime_type)
values ('ownership_permit', 'Ownership permit, new', test.id('vehicle:PL1'), 'documents', 'permits/2031/pl1b.pdf', 'application/pdf');
select test.eq('a new file on the car goes at once', (select test.pl_reg_events(id) from documents where storage_path = 'permits/2031/pl1b.pdf'), 1::bigint);
-- the permit's plate goes on a car that has none (the test owner's car)
update vehicles set plate = null where id = (select id from pl_test_car);
insert into permit_uploads (storage_path, plate, vin, status) values ('permits/2031/' || gen_random_uuid() || '.jpg', 'PLRG 186', null, 'unmatched');
update permit_uploads set status = 'filed', vehicle_id = (select id from pl_test_car), matched_by = 'hand', filed_at = now() where plate = 'PLRG 186';
select test.eq('the permit''s plate is the car''s plate now', (select plate from vehicles where id = (select id from pl_test_car)), 'PLRG186');
select test.ok('and logged', exists (select 1 from audit_log where action = 'permit_fills_car' and after ->> 'plate' = 'PLRG186'));

-- ================================================================ 5b. REQ-1345 (7561): many registrations dropped at once
select test.mk_vehicle('PL3', 'plt_omar');
create function test.pl_file(p_vin text, p_sha text, p_plate text default null) returns jsonb language sql as $$
  select app.permit_file(test.id('plt_admin'), jsonb_build_object('path', 'permits/2031/' || gen_random_uuid() || '.pdf', 'mime', 'application/pdf', 'sha256', p_sha, 'file_name', p_sha || '.pdf', 'vin', p_vin, 'plate', p_plate)) $$;
create temp table pl_bulk as select n, test.pl_file(vin, sha, plate) r from (values
  (1, (select vin from vehicles where id = test.id('vehicle:PL3')), 'plsha1', null::text), (2, null, 'plsha2', null), (3, null, 'plsha3', (select plate from vehicles where id = test.id('vehicle:PL3')))) v(n, vin, sha, plate);
select test.eq('each file: on its car by the VIN, waiting for a pick, or waiting with the car its plate suggests',
  (select string_agg((r ->> 'status') || ':' || coalesce(r ->> 'matched_by', '-') || ':' || coalesce((r ->> 'suggested_vehicle_id' = test.id('vehicle:PL3')::text)::text, 'false'), ' ' order by n) from pl_bulk where n in (1, 3)) || ' ' || (select r ->> 'status' from pl_bulk where n = 2),
  'filed:vin:false unmatched:-:true unmatched');
create temp table pl_again as select test.pl_file((select vin from vehicles where id = test.id('vehicle:PL3')), 'plsha1') a, test.pl_file(null, 'plsha2') b;
select test.eq('the same files again: already on the car, already waiting, and nothing stored, filed or sent twice',
  (select (a ->> 'status') || ':' || (a ->> 'vehicle_id' = test.id('vehicle:PL3')::text) || ' ' || (b ->> 'status') || ':' || (b ->> 'already') || ':' || (b ->> 'upload' = (select r ->> 'upload' from pl_bulk where n = 2)) from pl_again)
  || ' ' || (select count(*) from permit_uploads where sha256 in ('plsha1', 'plsha2')) || ' ' || (select count(*) from documents where sha256 in ('plsha1', 'plsha2'))
  || ' ' || (select test.pl_reg_events(id) from documents where sha256 = 'plsha1'), 'on_file:true unmatched:true:true 2 2 1');
select test.ok('the unmatched ones are listed, with a To do that names the page', app.permit_uploads_json(test.id('plt_admin')) -> 'waiting' @> (select jsonb_build_array(jsonb_build_object('id', r ->> 'upload')) from pl_bulk where n = 2)
  and exists (select 1 from tasks where dedupe_key = 'permit_unmatched' and status = 'open' and title like '% registrations need a car' and detail like '%Open Registrations%'));
select app.permit_assign(test.id('plt_fleet'), (select jsonb_build_object('upload', r ->> 'upload', 'vehicle_id', test.id('vehicle:PL3')) from pl_bulk where n = 2));
select test.eq('a person picks the car, and it is that car''s document', (select d.vehicle_id from documents d where d.sha256 = 'plsha2'), test.id('vehicle:PL3'));

-- ================================================================ 6. privileges
select test.ok('the plate functions are the server''s only', not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'app' and p.proname in ('plate_block', 'plate_step_sync', 'vehicle_plate_set', 'registration_to_insurer', 'registration_send_pending', 'registration_task_sync') and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))));
