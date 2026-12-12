-- 99: REQ-1076 the partner photos stored before copies were shrunk (migration 6650). The job lists the ones over the size, shrinks the
-- file and records the new size; a recorded width of at most 1600 px (or a file under 350 KB) is done. service_role only.
select test.suite('99 req1076 partner photo shrink');

create temp table r1076 as select v.id as vid from vehicles v order by v.id limit 1;
insert into vehicle_photos (vehicle_id, angle, shot_type, original_path, processed_path, status, sort_order, is_cover, alt_text, byte_size, mime_type, variants, background_status, is_public, approved_at)
select vid, 'other', 'other', 'partners/r1076/' || n || '.jpg', 'partners/r1076/' || n || '.jpg', 'approved', 900 + n, false, 'r1076', b, 'image/jpeg', '[]'::jsonb, 'done', true, now()
  from r1076, (values (1, 4887000), (2, 1000000), (3, 200000)) as t(n, b);

select test.eq('lists the big photo with its width unknown and not the 200 KB one, biggest first',
  (select string_agg(x ->> 'path', ',' order by (x ->> 'bytes')::bigint desc) from jsonb_array_elements(public.server_partner_photos_oversized(10)) x where x ->> 'path' like 'partners/r1076/%'),
  'partners/r1076/1.jpg,partners/r1076/2.jpg');

select public.server_partner_photo_resized(jsonb_build_object('photo', (select id from vehicle_photos where original_path = 'partners/r1076/1.jpg'), 'bytes', 240000, 'width', 1600, 'height', 1067, 'mime', 'image/jpeg'));
select public.server_partner_photo_resized(jsonb_build_object('photo', (select id from vehicle_photos where original_path = 'partners/r1076/2.jpg'), 'bytes', 1000000, 'width', 1600, 'height', 1067, 'mime', 'image/jpeg'));
select test.eq('a recorded size at most 1600 px and 1.5 MB is done: nothing is listed again',
  (select count(*) from jsonb_array_elements(public.server_partner_photos_oversized(10)) x where x ->> 'path' like 'partners/r1076/%'), 0::bigint);
select test.eq('the new size is on the photo', (select format('%s %s %s', byte_size, width, height) from vehicle_photos where original_path = 'partners/r1076/1.jpg'), '240000 1600 1067');
select test.ok('a photo outside partners/ is never touched by the recorder', (
  with p as (select id, byte_size from vehicle_photos where original_path not like 'partners/%' limit 1)
  select not exists (select 1 from p) or (select public.server_partner_photo_resized(jsonb_build_object('photo', p.id, 'bytes', 1, 'width', 1, 'height', 1)) is null from p)
    and (select vp.byte_size is not distinct from p.byte_size from vehicle_photos vp join p on p.id = vp.id)));
select test.ok('only the server may call them', not has_function_privilege('anon', 'public.server_partner_photos_oversized(integer)', 'execute')
  and not has_function_privilege('authenticated', 'public.server_partner_photo_resized(jsonb)', 'execute')
  and has_function_privilege('service_role', 'public.server_partner_photos_oversized(integer)', 'execute'));
