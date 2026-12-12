-- 99: migration 6120 (REQ-446): the model's name behind the first photo. An Admin's own word (vehicles.lettering_name), the recompose
-- door giving the cover's source and keeping its named room, and the cover redraw job's database side (due, save, mark).
-- Fixtures start with "cvn"; no real names or plates.
select test.suite('99 req808 cover name (6120)');

select test.mk_user('cvn_admin', 'admin');
select test.mk_user('cvn_cs', 'va', 'cs');
select test.mk_user('cvn_sales', 'va', 'sales');
select test.mk_owner('cvn_olive');
select test.mk_vehicle('cvn_car', 'cvn_olive');

create or replace function test.cvn_path(p_name text) returns text language sql as $$ select 'vehicles/' || test.id('vehicle:cvn_car') || '/' || p_name $$;
create temp table cvn as
with s as (insert into vehicle_photos (vehicle_id, angle, shot_type, original_path, processed_path, status, is_public, ai_generated, r48, is_cover, width, height, plate_status, showroom, r45)
  values (test.id('vehicle:cvn_car'), 'left', 'left', test.cvn_path('original/l.jpg'), test.cvn_path('l-r48a.jpg'), 'approved', true, true, true, true, 1800, 1200, 'covered',
          jsonb_build_object('key', test.cvn_path('work/l-key.png'), 'named', 'OLD', 'crop', jsonb_build_object('path', 'site/cutouts/x/left-cut-a.png')),
          jsonb_build_object('state', 'done', 'gate', jsonb_build_object('pass', true, 'measures', jsonb_build_object('car', '{"x":0.1,"y":0.3,"w":0.8,"h":0.5}'::jsonb))))
  returning id)
select id from s;

-- ---------------------------------------------------------------- 1. the car's own word
select test.throws('a sales assistant does not set the name', format('select app.vehicle_lettering_set(%L, %L)', test.id('cvn_sales'),
  jsonb_build_object('vehicle_id', test.id('vehicle:cvn_car'), 'name', 'GTC')), 'Fleet, customer service or an Admin edits listing photos');
select test.throws('a word with odd characters is refused', format('select app.vehicle_lettering_set(%L, %L)', test.id('cvn_admin'),
  jsonb_build_object('vehicle_id', test.id('vehicle:cvn_car'), 'name', 'GT<C>')), 'Use up to 18 letters');
select test.throws('a word over 18 characters is refused', format('select app.vehicle_lettering_set(%L, %L)', test.id('cvn_admin'),
  jsonb_build_object('vehicle_id', test.id('vehicle:cvn_car'), 'name', 'ABCDEFGHIJKLMNOPQRS')), 'Use up to 18 letters');

-- a covered check, then the word set through the door: the check is cleared by the trigger
update vehicle_photos set showroom = showroom || jsonb_build_object('named_checked', now()) where id = (select id from cvn);
select test.ok('a checked cover is not due', not exists (select 1 from jsonb_array_elements(public.cover_name_due(10)) e where e ->> 'photo' = (select id::text from cvn)));
select public.door(test.id('cvn_cs'), null, 'ops_do', 'vehicle_lettering_set', jsonb_build_object('vehicle_id', test.id('vehicle:cvn_car'), 'name', ' gtc '));
select test.eq('the word is kept upper case', (select lettering_name from vehicles where id = test.id('vehicle:cvn_car')), 'GTC');
select test.eq('the door reads it back', public.door(test.id('cvn_admin'), null, 'ops_read', 'vehicle_lettering_get', jsonb_build_object('vehicle_id', test.id('vehicle:cvn_car'))) ->> 'override', 'GTC');
select test.ok('the change clears the check: the cover is due with its sources',
  exists (select 1 from jsonb_array_elements(public.cover_name_due(10)) e where e ->> 'photo' = (select id::text from cvn) and e #>> '{lettering,override}' = 'GTC'
          and e ->> 'key' = test.cvn_path('work/l-key.png') and e ->> 'named' = 'OLD'));
select public.door(test.id('cvn_admin'), null, 'ops_do', 'vehicle_lettering_set', jsonb_build_object('vehicle_id', test.id('vehicle:cvn_car'), 'name', ''));
select test.ok('an empty word goes back to the model and trim', (select lettering_name is null from vehicles where id = test.id('vehicle:cvn_car')));

-- ---------------------------------------------------------------- 2. the recompose door
select test.ok('the recompose read tells the cover and its sources',
  (select (g ->> 'is_cover')::boolean and g #>> '{lettering,model}' is not null from (select app.photo_recompose_get(test.id('cvn_admin'), jsonb_build_object('photo', (select id from cvn))) g) x));
select test.throws('a room file outside the cutouts folder is refused', format('select app.photo_recompose_save(%L, %L)', test.id('cvn_admin'),
  jsonb_build_object('photo', (select id from cvn), 'processed_path', test.cvn_path('l-rc0a1b2c.jpg'), 'named', 'GTC', 'background', 'vehicles/x.jpg')), 'Unknown file');
select app.photo_recompose_save(test.id('cvn_admin'), jsonb_build_object('photo', (select id from cvn), 'processed_path', test.cvn_path('l-rc0a1b2c.jpg'),
  'named', 'GTC', 'background', 'site/cutouts/room-r48.4-abc.jpg', 'car', '{"x":0.2,"y":0.32,"w":0.7,"h":0.45}'::jsonb));
select test.eq('a moved cover keeps its word and its own room', (select (showroom ->> 'named') || '/' || (showroom ->> 'background') from vehicle_photos where id = (select id from cvn)),
  'GTC/site/cutouts/room-r48.4-abc.jpg');

-- ---------------------------------------------------------------- 3. the redraw job's save and mark
select test.throws('the job refuses a file that is not the car''s', format('select public.cover_name_save(%L)',
  jsonb_build_object('photo', (select id from cvn), 'processed_path', 'vehicles/other/x-rcabcdef.jpg', 'background', 'site/cutouts/room-r48.4-abc.jpg')), 'Unknown file');
select test.throws('the job refuses a room outside the cutouts folder', format('select public.cover_name_save(%L)',
  jsonb_build_object('photo', (select id from cvn), 'processed_path', test.cvn_path('l-rc1a1b2c.jpg'), 'background', 'x.jpg')), 'Unknown room');
select public.cover_name_save(jsonb_build_object('photo', (select id from cvn), 'processed_path', test.cvn_path('l-rc1a1b2c.jpg'), 'variants', '[]'::jsonb,
  'width', 1800, 'height', 1200, 'named', 'GT S', 'background', 'site/cutouts/room-r48.4-' || test.id('vehicle:cvn_car') || '.jpg', 'car', '{"x":0.2,"y":0.3,"w":0.6,"h":0.4}'::jsonb));
select test.eq('the cover has the new file, its word and its own room',
  (select processed_path || '/' || (showroom ->> 'named') from vehicle_photos where id = (select id from cvn)), test.cvn_path('l-rc1a1b2c.jpg') || '/GT S');
select test.eq('the version before is kept', (select count(*)::text from vehicle_photo_versions where photo_id = (select id from cvn) and reason = 'recompose'), '2');
select test.ok('a checked cover is not due again', not exists (select 1 from jsonb_array_elements(public.cover_name_due(10)) e where e ->> 'photo' = (select id::text from cvn)));
select public.cover_name_mark((select id from cvn), 'GTC');
select test.eq('a mark keeps the word', (select showroom ->> 'named' from vehicle_photos where id = (select id from cvn)), 'GTC');
update vehicles set trim = 'C' where id = test.id('vehicle:cvn_car');
select test.ok('a trim change makes the cover due again', exists (select 1 from jsonb_array_elements(public.cover_name_due(10)) e where e ->> 'photo' = (select id::text from cvn)));
select test.throws('a client cannot call the job''s functions', $$set local role authenticated; select public.cover_name_due(1)$$);

-- ---------------------------------------------------------------- 4. REQ-1052 (6600, 6601): real public photos beat a sample cover; sort again
select test.mk_owner('rcp_olive');
select test.mk_vehicle('rcp_car', 'rcp_olive');
insert into vehicle_listings (vehicle_id) values (test.id('vehicle:rcp_car')) on conflict (vehicle_id) do nothing;
update vehicle_listings set status = 'published', slug = 'rcp-car-' || left(vehicle_id::text, 6), seats = 5 where vehicle_id = test.id('vehicle:rcp_car');
select test.ok('a car with no photo at all has no real gallery', jsonb_array_length(app.photo_real_public_gallery(test.id('vehicle:rcp_car'))) = 0);
-- only detail photos are public (an outside photo waits for its plate check): the gallery used to come back empty, so the card showed a sample
insert into vehicle_photos (vehicle_id, angle, shot_type, original_path, processed_path, status, is_public, plate_status, width, height, sort_order, resort)
  select test.id('vehicle:rcp_car'), 'other', 'other', 'vehicles/rcp/original/' || n || '.jpg', 'vehicles/rcp/' || n || '.jpg', 'approved', true, 'not_visible', 1800, 1200, n,
         case when n = 2 then jsonb_build_object('decision', 'queued', 'spec', 'old', 'at', now()) end
    from generate_series(1, 2) n;
insert into vehicle_photos (vehicle_id, angle, shot_type, original_path, processed_path, status, is_public, plate_status, width, height, sort_order)
  values (test.id('vehicle:rcp_car'), 'front', 'front', 'vehicles/rcp/original/f.jpg', 'vehicles/rcp/f.jpg', 'approved', false, 'unchecked', 1800, 1200, 0);
select test.eq('the gallery is the two public photos, the unchecked one is left out', jsonb_array_length(app.photo_real_public_gallery(test.id('vehicle:rcp_car'))), 2);
select test.eq('the first public photo is the cover of the gallery', app.public_listing_photos(test.id('vehicle:rcp_car')) -> 0 ->> 'path', 'vehicles/rcp/1.jpg');
select test.ok('the gallery is not a sample', not coalesce((app.public_listing_photos(test.id('vehicle:rcp_car')) -> 0 ->> 'sample')::boolean, false));
select test.ok('the listing row has a real cover, not a sample', not coalesce((app.public_listing_row_live(test.id('vehicle:rcp_car')) ->> 'sample_photos')::boolean, false)
  and app.public_listing_row_live(test.id('vehicle:rcp_car')) #>> '{cover,path}' = 'vehicles/rcp/1.jpg');
select test.throws('a sales assistant cannot sort photos again', format('select public.door(%L, null, %L, %L, %L)', test.id('cvn_sales'), 'ops_do', 'photo_resort',
  jsonb_build_object('vehicle', test.id('vehicle:rcp_car'))::text), 'Admin');
select test.eq('a queued photo with no job is cleared', public.door(test.id('cvn_admin'), null, 'admin_do', 'photo_resort', jsonb_build_object('vehicle', test.id('vehicle:rcp_car'))) ->> 'stuck_cleared', '1');
select test.ok('it is no longer marked queued', (select resort is null or resort ->> 'decision' is distinct from 'queued' from vehicle_photos where vehicle_id = test.id('vehicle:rcp_car') and sort_order = 2));
-- the self-check counts a real upload only: a car with only a Gemini view is not "a stand-in with a real photo"
select test.mk_vehicle('rcp_ai', 'rcp_olive');
insert into vehicle_listings (vehicle_id) values (test.id('vehicle:rcp_ai')) on conflict (vehicle_id) do nothing;
update vehicle_listings set status = 'published', slug = 'rcp-ai-' || left(vehicle_id::text, 6), seats = 5 where vehicle_id = test.id('vehicle:rcp_ai');
insert into vehicle_photos (vehicle_id, angle, shot_type, original_path, processed_path, status, is_public, plate_status, ai_generated, r48)
  values (test.id('vehicle:rcp_ai'), 'front_left', 'front_left', 'vehicles/rcp2/o.jpg', 'vehicles/rcp2/o-r48.jpg', 'approved', false, 'covered', true, true);
insert into vehicle_photos (vehicle_id, angle, shot_type, original_path, processed_path, status, is_public, plate_status)
  values (test.id('vehicle:rcp_car'), 'front_left', 'front_left', 'vehicles/rcp/original/x.jpg', 'vehicles/rcp/x.jpg', 'approved', false, 'covered');
select test.ok('a car with real photos on the stand-in is flagged', app.selfqa_db_findings(array[(select slug from vehicle_listings where vehicle_id = test.id('vehicle:rcp_car'))])::text like '%rcp-car-%');
select test.ok('a car with only a Gemini view is not flagged', app.selfqa_db_findings(array[(select slug from vehicle_listings where vehicle_id = test.id('vehicle:rcp_ai'))])::text not like '%rcp-ai-%');
