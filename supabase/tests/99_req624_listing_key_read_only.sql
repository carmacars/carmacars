-- 99: REQ-624: a listing partner's key reads prices and availability only; every write call with it is refused.
-- Fixtures "r624"; addresses are example.test.
select test.suite('99 req624 listing partner key is read only');
select test.mk_user('r624_admin', 'admin');
select test.mk_owner('r624_olive');
select test.mk_vehicle('r624_car', 'r624_olive');
insert into vehicle_listings (vehicle_id) values (test.id('vehicle:r624_car')) on conflict (vehicle_id) do nothing;
update vehicle_listings set status = 'published', slug = 'r624-car-' || left(vehicle_id::text, 6), seats = 5 where vehicle_id = test.id('vehicle:r624_car');
update vehicles set vin = '3R624CHANNEL00001' where id = test.id('vehicle:r624_car');
create function pg_temp.adm(p_name text, p jsonb) returns jsonb language sql as $$ select public.door(test.id('r624_admin'), 'aal2', 'admin_do', p_name, p) $$;
select pg_temp.adm('channel_partner_save', jsonb_build_object('id', test.id('partner:L'), 'name', 'Listing site'));
create temp table r624k as select pg_temp.adm('channel_key_create', jsonb_build_object('partner', test.id('partner:L'))) ->> 'new_key' k;

select test.eq('the key made with no choice has the two read scopes only', (select scopes from channel_keys where partner_id = test.id('partner:L')), array['availability:read', 'rates:read']);
select test.ok('it reads the cars', (select (public.channel_api(k, 'vehicles', '{}') ->> 'ok')::boolean from r624k));
select test.ok('it reads prices and availability', (select (public.channel_api(k, 'availability', jsonb_build_object('pickup_at', now() + interval '10 days', 'return_at', now() + interval '12 days', 'ref', 'r624-car-' || left(test.id('vehicle:r624_car')::text, 6))) ->> 'ok')::boolean from r624k));
select test.eq('it cannot send a booking request', (select public.channel_api(k, 'booking_create', '{}') ->> 'code' from r624k), 'scope');
select test.eq('it cannot cancel a booking', (select public.channel_api(k, 'booking_cancel', '{"booking_number": "CC-1"}') ->> 'code' from r624k), 'scope');
select test.eq('a refused write is HTTP 403', (select (public.channel_api(k, 'booking_create', '{}') ->> 'status')::int from r624k), 403);

-- 99: migration 6142: two reads that every Admin page pays for, with less work and the same answers. app.required_settings
-- (the Admin To do and Overview) reads each of its 14 settings straight from the row; app.listing_basics_missing (once a car
-- on the To do) reads the settings row only for a car with a confirmed blocking duplicate flag. Fixtures start with "dhr_".

select test.mk_user('dhr_admin', 'admin');
select test.mk_owner('dhr_owner');
select test.mk_vehicle('dhr_a', 'dhr_owner');
select test.mk_vehicle('dhr_b', 'dhr_owner');
create temp table dhr_prev as select id, company_legal_name n, company_address a, company_email e, company_phone p, company_latitude lat,
  company_longitude lon, listing_similarity_enabled sim from program_settings where id = (select id from app.settings());

-- ================================================================ 1. required_settings: set, blank, spaces, null, numbers
update program_settings set company_legal_name = ' Acme ', company_address = '   ', company_email = '', company_phone = null,
  company_latitude = 43.65, company_longitude = 0 where id = (select id from dhr_prev);
select test.eq('14 rows, in key order', (select count(*) from app.required_settings()), 14::bigint);
select test.eq('a name with spaces around it is set', (select is_set from app.required_settings() where setting_key = 'company_legal_name'), true);
select test.eq('only spaces is not set', (select is_set from app.required_settings() where setting_key = 'company_address'), false);
select test.eq('empty is not set', (select is_set from app.required_settings() where setting_key = 'company_email'), false);
select test.eq('null is not set', (select is_set from app.required_settings() where setting_key = 'company_phone'), false);
select test.eq('a latitude is set', (select is_set from app.required_settings() where setting_key = 'company_latitude'), true);
select test.eq('a longitude of 0 is set', (select is_set from app.required_settings() where setting_key = 'company_longitude'), true);
select test.eq('label and link kept', (select label || '|' || href from app.required_settings() where setting_key = 'delivery_origin_address'),
  'The delivery origin and pickup address|/admin/settings/airports');

-- ================================================================ 2. listing_basics_missing: the duplicate line follows the flag and the switch
insert into listing_similarity_flags (vehicle_id, other_vehicle_id, kind, blocking, detail, status, decided_by, decided_at)
values (test.id('vehicle:dhr_a'), test.id('vehicle:dhr_b'), 'photo', true, 'dhr', 'confirmed', test.id('dhr_admin'), now());
update program_settings set listing_similarity_enabled = true where id = (select id from dhr_prev);
select test.ok('a confirmed blocking flag with the check on lists the duplicate',
  app.listing_basics_missing(test.id('vehicle:dhr_a')) @> '[{"code": "duplicate"}]'::jsonb);
select test.ok('the other car has no such line', not (app.listing_basics_missing(test.id('vehicle:dhr_b')) @> '[{"code": "duplicate"}]'::jsonb));
update program_settings set listing_similarity_enabled = false where id = (select id from dhr_prev);
select test.ok('the check off: no duplicate line', not (app.listing_basics_missing(test.id('vehicle:dhr_a')) @> '[{"code": "duplicate"}]'::jsonb));
select test.eq('an unknown car: car not found', app.listing_basics_missing(gen_random_uuid()) -> 0 ->> 'code', 'missing');

-- ================================================================ 3. through the door, as the Admin's To do reads them
select test.ok('the Admin To do still answers', app.door(test.id('dhr_admin'), 'aal2', 'ops_read', 'admin_todo', '{}'::jsonb) is not null);

delete from listing_similarity_flags where detail = 'dhr';
update program_settings s set company_legal_name = p.n, company_address = p.a, company_email = p.e, company_phone = p.p,
  company_latitude = p.lat, company_longitude = p.lon, listing_similarity_enabled = p.sim from dhr_prev p where s.id = p.id;

-- 99: migration 6145 (REQ-823): the listing row always carries 'rendered', the number of real photos a car card may show,
-- so a car without a live studio render (5064's fallback) still gets its hover scroll, swipe and dots.
-- Fixtures start with "cpc"; no real names or plates.

select test.mk_owner('cpc_olive');
select test.mk_vehicle('cpc_car', 'cpc_olive');
create or replace function test.cpc_path(p_name text) returns text language sql as $$ select 'vehicles/' || test.id('vehicle:cpc_car') || '/' || p_name $$;

-- three of the car's own outside photos, plates covered (a photo with a plate showing is never public), no studio render
insert into vehicle_photos (vehicle_id, angle, shot_type, original_path, processed_path, status, is_public, ai_generated, r48, is_cover, sort_order, width, height, plate_status)
select test.id('vehicle:cpc_car'), s, s, test.cpc_path('original/' || s || '.jpg'), test.cpc_path(s || '.jpg'), 'approved', true, false, false, s = 'front_left', n, 1800, 1200, 'covered'
  from unnest(array['front_left', 'rear_left', 'front']) with ordinality u(s, n);

select test.eq('the gallery holds the three real photos', (select jsonb_array_length(app.public_listing_photos(test.id('vehicle:cpc_car'))))::text, '3');
select test.eq('a fallback row without a count gets the gallery count',
  app.photo_row_cover(test.id('vehicle:cpc_car'), jsonb_build_object('cover', jsonb_build_object('path', test.cpc_path('front_left.jpg')))) ->> 'rendered', '3');
select test.eq('a row that has its count keeps it',
  app.photo_row_cover(test.id('vehicle:cpc_car'), jsonb_build_object('cover', jsonb_build_object('path', test.cpc_path('front_left.jpg')), 'rendered', 2)) ->> 'rendered', '2');
select test.eq('a sample cover counts 0',
  app.photo_row_cover(test.id('vehicle:cpc_car'), jsonb_build_object('cover', jsonb_build_object('path', 'samples/x.jpg', 'sample', true))) ->> 'rendered', '0');
select test.ok('a null row stays null', app.photo_row_cover(test.id('vehicle:cpc_car'), null) is null);
select test.throws('a client cannot call it', format('set local role anon; select app.photo_row_cover(%L, %L)', test.id('vehicle:cpc_car'), '{}'));


-- 99: REQ-1278 (7394): a partner company's key (01 Motors, Sauga City Rentals) reads free and busy days and the requests on its OWN
-- cars, five facts, and nothing else. Fixtures start "r78".
select test.mk_owner('r78_olive');
select test.mk_vehicle('r78_a', 'r78_olive');
select test.mk_vehicle('r78_b', 'r78_olive');
select test.mk_vehicle('r78_f', 'r78_olive');
insert into vehicle_listings (vehicle_id) values (test.id('vehicle:r78_f')) on conflict (vehicle_id) do nothing;
update vehicle_listings set status = 'published', slug = 'r78-f-' || left(vehicle_id::text, 6), seats = 5 where vehicle_id = test.id('vehicle:r78_f');
select app.partner_save(test.id('r624_admin'), jsonb_build_object('business_name', 'R1278 Sauga', 'status', 'active'));
update vehicles set supply_type = 'partner', partner_id = (select id from partners where business_name = '01 Motors') where id = test.id('vehicle:r78_a');
update vehicles set supply_type = 'partner', partner_id = (select id from partners where business_name = 'R1278 Sauga') where id = test.id('vehicle:r78_b');
insert into channel_partners (name, partner_id, calls_per_minute) select 'R1278 Sauga', id, 30 from partners where business_name = 'R1278 Sauga';
select test.mk_renter('r78_rita', false);
select test.mk_booking('R78A1', 'r78_a', 'r78_rita', '2031-03-10 10:00', '2031-03-12 10:00', 'confirmed');
select test.mk_booking('R78A2', 'r78_a', 'r78_rita', '2031-04-02 10:00', '2031-04-04 10:00', 'requested');
select test.mk_booking('R78B1', 'r78_b', 'r78_rita', '2031-03-20 10:00', '2031-03-22 10:00', 'requested');
update bookings set coverage_option = 1 where booking_number = 'R78A2';
insert into booking_drivers (booking_id, driver_id, role, full_name, date_of_birth, licence_number, licence_class, age_at_pickup, age_band)
select b.id, test.id('driver:r78_rita'), 'renter', 'Rita Secretname', date '1990-05-05', 'X1234-SECRETLIC', 'G2', 40, '26_plus' from bookings b where b.booking_number = 'R78A2';
update vehicles set vin = '3R78ASECRETVIN001', plate = 'R78PLATE' where id = test.id('vehicle:r78_a');

-- this file makes more calls than the seeded 10 a minute; the limit has its own line below
update channel_partners set calls_per_minute = 60 where partner_id is not null;
create temp table r78k as
  select 'a' who, pg_temp.adm('channel_key_create', jsonb_build_object('partner', (select id from channel_partners where partner_id = (select id from partners where business_name = '01 Motors')))) ->> 'new_key' k
  union all select 'b', pg_temp.adm('channel_key_create', jsonb_build_object('partner', (select id from channel_partners where name = 'R1278 Sauga'))) ->> 'new_key';
create function pg_temp.r78(p_who text, p_call text, p jsonb default '{}') returns jsonb language sql as $$ select public.channel_api((select k from r78k where who = p_who), p_call, p) $$;
create temp table r78_win as select jsonb_build_object('from', '2031-03-08', 'to', '2031-03-14') p;

select test.eq('2 a partner company key carries the two partner scopes by default', (select array_agg(x order by x) from channel_keys k, unnest(k.scopes) x where k.partner_id = (select id from channel_partners where name = 'R1278 Sauga')), array['partner:availability', 'partner:leads']);
select test.throws('2 a key cannot mix partner and listing scopes', $$insert into channel_keys (partner_id, prefix, key_hash, scopes) select id, 'cc_chan_x', repeat('a', 64), array['partner:leads', 'rates:read'] from channel_partners where name = 'R1278 Sauga'$$, 'channel_keys_scopes_check');
select test.eq('2 a partner key is refused on a listing call', pg_temp.r78('a', 'vehicles') ->> 'code', 'scope');
select test.eq('2 a listing key is refused on the partner calls', (select public.channel_api(k, 'partner_leads', '{}') ->> 'code' from r624k), 'scope');
create temp table r78_unlinked as select pg_temp.adm('channel_key_create', jsonb_build_object('partner', test.id('partner:L'), 'scopes', jsonb_build_array('partner:leads'))) ->> 'new_key' k;
select test.eq('2 a key of a partner not linked to a company is refused', (select public.channel_api(k, 'partner_leads', '{}') ->> 'message' from r78_unlinked), 'This key is not linked to a partner company');

select test.eq('2 leads: 01 Motors sees its two requests, in order, with the five facts',
  (select string_agg((l ->> 'pickup_at')::timestamptz::date || ' ' || (l ->> 'protection') || ' ' || (l ->> 'licence_type'), ' | ' order by l ->> 'pickup_at')
     from jsonb_array_elements(pg_temp.r78('a', 'partner_leads') -> 'data' -> 'leads') l where l -> 'car' ->> 'model' like '%r78_a'),
  '2031-03-10 not_chosen not_given | 2031-04-02 own_insurance G2');
select test.eq('2 a lead has these fields and no others',
  (select string_agg(distinct k, ',' order by k) from jsonb_array_elements(pg_temp.r78('a', 'partner_leads') -> 'data' -> 'leads') l, jsonb_object_keys(l) k),
  'car,lead,licence_type,pickup_at,protection,received_at,return_at');
select test.eq('2 a lead car has these fields and no others',
  (select string_agg(distinct k, ',' order by k) from jsonb_array_elements(pg_temp.r78('a', 'partner_leads') -> 'data' -> 'leads') l, jsonb_object_keys(l -> 'car') k),
  'make,model,ref,trim,year,yours');
select test.eq('2 nothing private in any answer: no name, licence number, booking number, VIN, plate, address, price or email',
  (select count(*) from (select pg_temp.r78(w, c, case when c = 'partner_availability' then (select p from r78_win) else '{}' end)::text t from (values ('a'), ('b')) x(w), (values ('partner_leads'), ('partner_availability')) y(c)) z
    where t ~* 'secretname|secretlic|R78A|R78B|3R78|plate|@|cents|price|rate|\$'), 0::bigint);
select test.eq('2 Sauga City Rentals sees only its own request, never 01 Motors'' cars or requests',
  (select format('%s %s', jsonb_array_length(pg_temp.r78('b', 'partner_leads') -> 'data' -> 'leads'), (pg_temp.r78('b', 'partner_leads') -> 'data' -> 'leads' -> 0 -> 'car' ->> 'model') ~ 'r78_b')), '1 t');
select test.eq('2 availability: the own car is busy on its booking days, the other partner car is not listed, our fleet car is listed as not yours',
  (select format('%s | %s | %s', (select c -> 'busy' from jsonb_array_elements(pg_temp.r78('a', 'partner_availability', (select p from r78_win)) -> 'data' -> 'cars') c where c ->> 'model' like '%r78_a'),
                 (pg_temp.r78('a', 'partner_availability', (select p from r78_win)) -> 'data' -> 'cars')::text like '%r78_b%',
                 (select c ->> 'yours' from jsonb_array_elements(pg_temp.r78('a', 'partner_availability', (select p from r78_win)) -> 'data' -> 'cars') c where c ->> 'model' like '%r78_f'))),
  '[{"to": "2031-03-12", "from": "2031-03-10"}] | f | false');
select test.eq('2 the other partner reads its own car free in the same days',
  (select c -> 'busy' from jsonb_array_elements(pg_temp.r78('b', 'partner_availability', (select p from r78_win)) -> 'data' -> 'cars') c where c ->> 'model' like '%r78_b'), '[]'::jsonb);
select test.eq('2 a window over 62 days is refused in plain words', pg_temp.r78('a', 'partner_availability', '{"from": "2031-01-01", "to": "2031-06-01"}') ->> 'message',
  'from is today or later, to is on or after from, at most 62 days in all');
select test.eq('2 every call is in the call log', (select count(*) > 3 from channel_calls where call in ('partner_leads', 'partner_availability')), true);
select test.mk_booking('R78A3', 'r78_a', 'r78_rita', '2031-05-02 10:00', '2031-05-04 10:00', 'declined');
select test.mk_booking('R78A4', 'r78_a', 'r78_rita', '2031-05-06 10:00', '2031-05-08 10:00', 'requested');
update bookings set is_placeholder = true, placeholder_reason = 'Insurer hold', blocks_calendar = false,
  blocks_calendar_changed_by = test.id('r624_admin'), blocks_calendar_reason = 'r78 insurer hold', placeholder_by = test.id('r624_admin'), placeholder_at = now()
 where booking_number = 'R78A4';
select test.eq('2 a declined request and an internal hold are not in the list', (select count(*) from jsonb_array_elements(pg_temp.r78('a', 'partner_leads') -> 'data' -> 'leads') l where l -> 'car' ->> 'model' like '%r78_a'), 2::bigint);
select test.eq('2 past days are refused', pg_temp.r78('a', 'partner_availability', '{"from": "2026-01-01"}') ->> 'code', 'refused');
update channel_partners set calls_per_minute = 1 where name = 'R1278 Sauga';
-- two more calls: the first can open a new minute (Dec 23: CI crossed one here), the second is over the limit of 1
select count(pg_temp.r78('b', 'partner_leads'));
select test.eq('2 a partner over its calls a minute is refused', pg_temp.r78('b', 'partner_leads') ->> 'code', 'rate');
select pg_temp.adm('channel_key_revoke', jsonb_build_object('id', (select id from channel_keys where key_hash = encode(sha256(convert_to((select k from r78k where who = 'a'), 'UTF8')), 'hex'))));
select test.eq('2 a revoked key is refused at once', pg_temp.r78('a', 'partner_leads') ->> 'code', 'key');

-- 99: REQ-1366 (7623): a car posted on a partner site arrives as an owner's car waiting for the normal steps. Fixtures "R1366".
insert into channel_partners (name, calls_per_minute) values ('R1366 Site', 60), ('R1366 Other', 60);
create temp table r66k as select n, pg_temp.adm('channel_key_create', jsonb_build_object('partner', (select id from channel_partners where name = n), 'scopes', jsonb_build_array('cars:post'))) ->> 'new_key' k
  from (values ('R1366 Site'), ('R1366 Other')) x(n);
create function pg_temp.r66(p_call text, p jsonb, p_who text default 'R1366 Site') returns jsonb language sql as $$ select public.channel_api((select k from r66k where n = p_who), p_call, p) $$;
create temp table r66p as select jsonb_build_object('ref', 'car-0001', 'title', '2022 Honda Civic', 'town', 'Barrie', 'url', 'https://site.example.test/l/1',
  'owner', jsonb_build_object('name', 'Omar Poster', 'email', 'r1366@example.test'), 'agreed_text', 'I agree that my car and my contact details go to CarmaCars for approval.', 'agreed_at', now() - interval '1 minute') p;
select test.eq('3 a key without cars:post cannot send a car', (select public.channel_api(k, 'car_post', (select p from r66p)) ->> 'code' from r624k), 'scope');
select test.eq('3 no agreement, no car', pg_temp.r66('car_post', (select p - 'agreed_text' from r66p)) ->> 'code', 'refused');
select test.eq('3 a car with no title is refused', pg_temp.r66('car_post', (select p - 'title' from r66p)) ->> 'code', 'refused');
select test.eq('3 the car is received', pg_temp.r66('car_post', (select p from r66p)) -> 'data' ->> 'status', 'received');
select test.eq('3 it is an owner lead at the first stage that names the car and the site, and no car is made',
  (select format('%s %s %s %s', l.kind, l.pipeline_stage, l.payload ->> 'vehicle', l.payload ->> 'channel') || ' ' || (select count(*) from vehicles v where v.created_at >= l.created_at)
     from leads l join channel_posted_cars c on c.lead_id = l.id where c.ref = 'car-0001'), 'owner_program new 2022 Honda Civic R1366 Site 0');
select test.eq('3 the owner lead has its To do', (select count(*) from tasks t join channel_posted_cars c on c.lead_id = t.related_id where c.ref = 'car-0001'), 1::bigint);
select test.eq('3 our receipt does not go to an address a site gives us; our staff are told', (select string_agg(e.code, ',' order by e.code) from app_events e join channel_posted_cars c on c.lead_id = e.entity_id where c.ref = 'car-0001'), 'staff_owner_application_received');
select test.eq('3 over-long contact details and old or cut agreements are refused', (select string_agg(pg_temp.r66('car_post', p || x) ->> 'code', ',') from r66p, (values ('{"ref": "car-0009", "owner": {"name": "A", "phone": "4165550100416555010041655501004165550100"}}'::jsonb),
  ('{"ref": "car-0009", "agreed_at": "-infinity"}'), (jsonb_build_object('ref', 'car-0009', 'agreed_text', repeat('a', 1001)))) v(x)), 'refused,refused,refused');
select count(pg_temp.r66('car_post', (select p from r66p)));
select test.eq('3 sending it again makes no second lead', (select count(*) from leads where email = 'r1366@example.test'), 1::bigint);
select test.eq('3 another site cannot read it', pg_temp.r66('car_status', '{"ref": "car-0001"}', 'R1366 Other') ->> 'message', 'We have no car with this ref from you');
update leads set pipeline_stage = 'agreement_sent' where email = 'r1366@example.test';
select test.eq('3 the site learns the stage and nothing about the owner', (select string_agg(k || case when k = 'status' then '=' || (d ->> k) else '' end, ',' order by k) from (select pg_temp.r66('car_status', '{"ref": "car-0001"}') -> 'data' d) x, jsonb_object_keys(d) k), 'received_at,ref,status=in_review');
update leads set pipeline_stage = 'car_onboarded' where email = 'r1366@example.test';
select test.eq('3 a car on the site is live', pg_temp.r66('car_status', '{"ref": "car-0001"}') -> 'data' ->> 'status', 'live');
select test.eq('3 no owner program emails follow: they agreed to be contacted about the car', (select followup_stopped_at is not null from leads where email = 'r1366@example.test'), true);
select count(pg_temp.r66('car_post', (select p || '{"ref": "car-0002", "title": "2021 Honda Accord"}' from r66p)));
select test.eq('3 a second car of the same owner is kept with its own reference', (select format('%s %s', x.car ->> 'title', pg_temp.r66('car_status', '{"ref": "car-0002"}') -> 'data' ->> 'status' = 'received') from channel_posted_cars x where x.ref = 'car-0002'), '2021 Honda Accord t');
select test.eq('3 an automated address makes no lead and gets a plain answer', pg_temp.r66('car_post', (select p || '{"ref": "car-0003", "owner": {"name": "Robot", "email": "no-reply@example.test"}}' from r66p)) ->> 'message', 'We cannot take this car with these contact details');
