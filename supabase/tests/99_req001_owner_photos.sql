-- 99: migration 5812 (REQ-001): the Admin list of the owner's Drive photos on no car; every photo still carrying an old
-- Cloudflare edit flagged and queued to be made again from its original, inside the studio's limits. Fixtures start with
-- "w2o"; no real names or plates.
select test.suite('99 req001 owner photos (5812)');

create temp table w2o_prev as select listing_showroom_ai as ai, listing_photo_cf_redo as redo, listing_photo_r45_batch as batch, listing_photo_r45_reserve as reserve,
  listing_photo_r48_paused_at as paused, photo_daily_budget_microusd as budget, listing_showroom_ai_daily as daily from app.settings();
update listing_jobs set status = 'succeeded', finished_at = now() where kind = 'photo_r45' and status in ('queued', 'running');
update program_settings set listing_showroom_ai = true, listing_photo_cf_redo = true, listing_photo_r45_batch = 200, listing_photo_r45_reserve = 0,
       listing_photo_r48_paused_at = null, photo_daily_budget_microusd = 1000000000, listing_showroom_ai_daily = 20000 where id = (select id from app.settings());

select test.mk_user('w2o_admin', 'admin');
select test.mk_user('w2o_fleet', 'va', 'fleet');
select test.mk_user('w2o_sales', 'va', 'sales');
select test.mk_owner('w2o_olive');
select test.mk_vehicle('w2o_car', 'w2o_olive');

-- ---------------------------------------------------------------- 1. the owner's photos on no car
insert into drive_imports (id, created_by, kind, root_id, root_url, status) values
  (test.id('w2o_imp'), test.id('w2o_admin'), 'bulk', 'w2oRootFolder01', 'https://drive.google.com/drive/folders/w2oRootFolder01', 'done');
insert into drive_import_folders (id, import_id, drive_id, name, path, image_count, vehicle_id, include, state) values
  (test.id('w2o_f_none'), test.id('w2o_imp'), 'w2oF1', 'Blue van', 'Cars/Blue van', 12, null, false, 'done'),
  (test.id('w2o_f_left'), test.id('w2o_imp'), 'w2oF2', 'Car left out', 'Cars/Car left out', 8, test.id('vehicle:w2o_car'), false, 'done'),
  (test.id('w2o_f_used'), test.id('w2o_imp'), 'w2oF3', 'Imported', 'Cars/Imported', 5, test.id('vehicle:w2o_car'), true, 'done'),
  (test.id('w2o_f_empty'), test.id('w2o_imp'), 'w2oF4', 'Papers', 'Cars/Papers', 0, null, false, 'done');
insert into drive_import_files (import_id, folder_id, drive_id, name, state, reason, vehicle_id, photo_id) values
  (test.id('w2o_imp'), test.id('w2o_f_used'), 'w2oD1', 'IMG_1.jpg', 'done', null, test.id('vehicle:w2o_car'), null),
  (test.id('w2o_imp'), test.id('w2o_f_used'), 'w2oD2', 'IMG_2.jpg', 'failed', 'This car has 30 photos, the most a car takes. Remove a photo before you add another.', test.id('vehicle:w2o_car'), null),
  (test.id('w2o_imp'), test.id('w2o_f_used'), 'w2oD3', 'IMG_3.jpg', 'skipped', 'The same photo is already on this car', test.id('vehicle:w2o_car'), null);
create temp table w2ou as select app.drive_import_unmatched(test.id('w2o_fleet'), '{}'::jsonb) u;
select test.eq('the folders not matched or left out are listed; an imported or empty folder is not',
  (select string_agg(f ->> 'path', ',' order by f ->> 'path') from w2ou, jsonb_array_elements(u -> 'folders') f where f ->> 'path' like 'Cars/%'), 'Cars/Blue van,Cars/Car left out');
select test.eq('each says why', (select f ->> 'why' from w2ou, jsonb_array_elements(u -> 'folders') f where f ->> 'path' = 'Cars/Blue van'), 'Not matched to a car');
select test.eq('the photos skipped or refused are listed with the reason',
  (select string_agg((f ->> 'name') || ':' || (f ->> 'state'), ',' order by f ->> 'name') from w2ou, jsonb_array_elements(u -> 'files') f where f ->> 'path' = 'Cars/Imported'), 'IMG_2.jpg:failed,IMG_3.jpg:skipped');
-- the same Drive folder imported to the car later counts as used
insert into drive_imports (id, created_by, kind, root_id, status, vehicle_id, created_at) values (test.id('w2o_imp2'), test.id('w2o_admin'), 'car', 'w2oRootFolder02', 'done', test.id('vehicle:w2o_car'), now() + interval '1 minute');
insert into drive_import_folders (id, import_id, drive_id, name, path, image_count, vehicle_id, include, state) values
  (test.id('w2o_f_again'), test.id('w2o_imp2'), 'w2oF1', 'Blue van', 'Blue van', 12, test.id('vehicle:w2o_car'), true, 'done');
insert into drive_import_files (import_id, folder_id, drive_id, name, state, vehicle_id) values (test.id('w2o_imp2'), test.id('w2o_f_again'), 'w2oD9', 'IMG_9.jpg', 'done', test.id('vehicle:w2o_car'));
select test.ok('a folder imported to a car later leaves the list',
  not exists (select 1 from jsonb_array_elements(app.drive_import_unmatched(test.id('w2o_admin'), '{}'::jsonb) -> 'folders') f where f ->> 'path' = 'Cars/Blue van'));
select test.throws('a sales assistant does not see it', format('select app.drive_import_unmatched(%L, %L)', test.id('w2o_sales'), '{}'), 'An Admin, Fleet or customer service imports photos');
select test.ok('the door answers Fleet', public.door(test.id('w2o_fleet'), null, 'ops_read', 'drive_import_unmatched', '{}'::jsonb) ? 'files');

-- ---------------------------------------------------------------- 2. the old Cloudflare edits
select app.start_listing_intake(test.id('w2o_admin'), jsonb_build_object('vehicle_id', test.id('vehicle:w2o_car')));
create or replace function test.w2o_photo(p_shot text, p_provider text, p_preset text, p_processed boolean default true) returns uuid language sql as $$
  insert into vehicle_photos (vehicle_id, angle, shot_type, original_path, processed_path, status, is_public, background_status, width, height, plate_status, provider, preset_version)
  values (test.id('vehicle:w2o_car'), case when p_shot in ('front_seats', 'other') then 'other' else p_shot end, p_shot, 'vehicles/original/w2o/' || p_shot || md5(random()::text) || '.jpg',
          case when p_processed then 'vehicles/w2o/' || p_shot || md5(random()::text) || '.jpg' end, 'approved', true, 'done', 1800, 1200, 'not_visible', p_provider, p_preset)
  returning id $$;
create temp table w2oc as select test.w2o_photo('front_left', 'cloudflare-images', 'studio_showroom_v2') as cf, test.w2o_photo('front_seats', 'local', 'windows_replace_v1') as win,
  test.w2o_photo('rear', 'ai', 'gemini_r45') as gem, test.w2o_photo('left', 'local', null, false) as orig;
update vehicle_photos set processed_path = original_path where id = (select orig from w2oc);
select test.eq('flagged: the Cloudflare cut-out and the local steps around it; not a Gemini photo or one used as it is',
  (select string_agg(case when app.photo_cf_edited(ph) then 'y' else 'n' end, '' order by array_position(array[(select cf from w2oc), (select win from w2oc), (select gem from w2oc), (select orig from w2oc)], ph.id))
     from vehicle_photos ph where ph.id in ((select cf from w2oc), (select win from w2oc), (select gem from w2oc), (select orig from w2oc))), 'yynn');
select test.ok('the state counts them', (app.photo_cf_redo_state() ->> 'left')::integer >= 2 and (app.photo_cf_redo_state() ->> 'on')::boolean);

update program_settings set listing_photo_cf_redo = false where id = (select id from app.settings());
select test.eq('switched off in Program settings: the job waits', app.job_photo_cf_redo(), 'off');
update program_settings set listing_photo_cf_redo = true, listing_photo_r48_paused_at = now() where id = (select id from app.settings());
select test.eq('paused by the cost guard: the job waits', app.job_photo_cf_redo(), 'paused by the cost guard');
update program_settings set listing_photo_r48_paused_at = null where id = (select id from app.settings());
select app.job_photo_cf_redo();
select test.eq('the job queues each old edit of the car to be made again from its original (photo_r45), not the others',
  (select string_agg(case when exists (select 1 from listing_jobs j where j.vehicle_photo_id = x and j.kind = 'photo_r45' and j.status = 'queued') then 'q' else '-' end, '' order by n)
     from unnest(array[(select cf from w2oc), (select win from w2oc), (select gem from w2oc), (select orig from w2oc)]) with ordinality u(x, n)), 'qq--');
select test.ok('the photo standard read says the count left', public.door(test.id('w2o_admin'), null, 'ops_read', 'photo_r45_fleet', '{}'::jsonb) ? 'cf_redo');

select test.ok('the new functions are for the server only', not has_function_privilege('authenticated', 'app.job_photo_cf_redo()', 'execute')
  and not has_function_privilege('anon', 'app.drive_import_unmatched(uuid, jsonb)', 'execute') and has_function_privilege('service_role', 'app.photo_cf_redo_state()', 'execute'));

update listing_jobs set status = 'succeeded', finished_at = now() where vehicle_id = test.id('vehicle:w2o_car') and status in ('queued', 'running');
update program_settings set listing_showroom_ai = (select ai from w2o_prev), listing_photo_cf_redo = (select redo from w2o_prev), listing_photo_r45_batch = (select batch from w2o_prev),
       listing_photo_r45_reserve = (select reserve from w2o_prev), listing_photo_r48_paused_at = (select paused from w2o_prev),
       photo_daily_budget_microusd = (select budget from w2o_prev), listing_showroom_ai_daily = (select daily from w2o_prev) where id = (select id from app.settings());
