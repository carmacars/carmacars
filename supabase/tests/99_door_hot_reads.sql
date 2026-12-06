-- 99: migration 6142: two reads that every Admin page pays for, with less work and the same answers. app.required_settings
-- (the Admin To do and Overview) reads each of its 14 settings straight from the row; app.listing_basics_missing (once a car
-- on the To do) reads the settings row only for a car with a confirmed blocking duplicate flag. Fixtures start with "dhr_".
select test.suite('99 door hot reads (6142)');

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
