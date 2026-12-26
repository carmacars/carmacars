-- 99: REQ-1415. Staff add photos to a live car whose listing review is Approved; the new photo is processed and waits for
-- its plate check before it shows; owners, unpublished cars and a live one-photo shot keep the old refusal.
-- Fixtures start with "apu".
select test.suite('99 photos added to an approved live listing');

update program_settings set listing_plate_check_required = true, plate_auto_enabled = true where id = (select id from app.settings());
select test.mk_user('apu_admin', 'admin');
select test.mk_owner('apu_own');
select test.mk_vehicle('apu_car', 'apu_own');
create temp table apui as select (app.start_listing_intake(test.id('apu_admin'), jsonb_build_object('vehicle_id', test.id('vehicle:apu_car'))) ->> 'intake_id')::uuid as i;
create or replace function test.apu_up(p_by text, p_shot text) returns uuid language sql as $$
  select (app.record_listing_upload(test.id(p_by), (select i from apui), jsonb_build_object('shot_type', p_shot,
          'original_path', 'vehicles/original/apu/' || p_shot || '-' || md5(random()::text) || '.jpg', 'width', 3000, 'height', 2000,
          'byte_size', 900000, 'mime_type', 'image/jpeg')) ->> 'photo_id')::uuid $$;
update listing_intakes set state = 'approved', submitted_at = now() where id = (select i from apui);
update vehicle_listings set status = 'draft' where vehicle_id = test.id('vehicle:apu_car');
select test.throws('not live yet: the approved review still refuses', $$select test.apu_up('apu_admin', 'dashboard')$$, '%start a new one%');

update vehicle_listings set status = 'published', published_at = coalesce(published_at, now()) where vehicle_id = test.id('vehicle:apu_car');
select test.throws('the owner keeps the old rule', $$select test.apu_up('apu_own', 'dashboard')$$, '%start a new one%');
select test.ok('staff are told they may upload', (app.listing_capture(test.id('apu_admin'), (select i from apui)) ->> 'may_upload')::boolean);
select test.ok('the owner is told no', not (app.listing_capture(test.id('apu_own'), (select i from apui)) ->> 'may_upload')::boolean);
create temp table apup as select test.apu_up('apu_admin', 'dashboard') as dash;
select test.eq('the review stays Approved and the car stays live',
  (select i.state || '/' || l.status from listing_intakes i join vehicle_listings l using (vehicle_id) where i.id = (select i from apui)), 'approved/published');
select test.eq('the new photo is queued to be processed and is not public yet',
  (select concat_ws('/', p.is_public, j.kind, j.status) from vehicle_photos p join listing_jobs j on j.vehicle_photo_id = p.id where p.id = (select dash from apup)), 'f/process_photo/queued');
-- processed, then the live car's approval runs as the worker runs it: the unchecked plate keeps it private
update vehicle_photos set status = 'processed', processed_path = 'vehicles/' || vehicle_id || '/apu.jpg' where id = (select dash from apup);
select app.listing_photos_approve_live(test.id('vehicle:apu_car'));
select test.eq('approved, but private until its plate is checked',
  (select concat_ws('/', status, is_public, plate_status) from vehicle_photos where id = (select dash from apup)), 'approved/f/unchecked');
update vehicle_photos set plate_status = 'not_visible' where id = (select dash from apup);
select test.ok('the plate checked: it shows', (select is_public from vehicle_photos where id = (select dash from apup)));
select test.throws('a live one-photo shot is not swapped under the site', $$select test.apu_up('apu_admin', 'dashboard')$$, '%Reject it in the listing review first%');
-- the cover stays on the photo the site shows while a new, better ranked angle waits
create temp table apuc as select test.apu_up('apu_admin', 'right') as r;
update vehicle_photos set status = 'approved', processed_path = 'vehicles/' || vehicle_id || '/r.jpg', plate_status = 'not_visible', is_public = true where id = (select r from apuc);
select test.apu_up('apu_admin', 'front_left');
select test.ok('the live cover stays while the new angle is not public', (select is_cover from vehicle_photos where id = (select r from apuc)));
