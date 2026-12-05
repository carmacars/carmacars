-- 99: migration 5741 (REQ-743, owner Dec 4 15:38). Marketplace and social copies that need Gemini wait for the studio: the
-- studio lists the copies of the car's newest set, a paste queues the copy's step at once, the worker's answer makes it, a
-- made copy is never replaced and staff are refused. Fixtures start with "rq5741_"; no real names or plates.
select test.suite('99 Gemini studio, Marketplace copies (5741)');

-- the marketing steps of other files are not this file's
update listing_jobs set status = 'succeeded', finished_at = now() where status in ('queued', 'running') and kind = 'marketing_photo';

select test.mk_user('rq5741_admin', 'admin');
select test.mk_user('rq5741_cs', 'va', 'cs');
select test.mk_owner('rq5741_olive');
select test.mk_vehicle('rq5741_a', 'rq5741_olive');
insert into listing_intakes (id, vehicle_id, started_by, started_role, review_required, state)
values (test.id('intake:rq5741_a'), test.id('vehicle:rq5741_a'), test.id('rq5741_admin'), 'admin', false, 'published');
insert into vehicle_photos (id, vehicle_id, angle, shot_type, original_path, processed_path, status, is_public, background_status, ai_generated, r48, sort_order, width, height, plate_status)
values (test.id('photo:rq5741_a'), test.id('vehicle:rq5741_a'), 'front_left', 'front_left', 'vehicles/original/rq5741/a-fl.jpg', 'vehicles/rq5741/a-fl.jpg', 'approved', true, 'done', true, true, 1, 1800, 1200, 'not_visible');

-- an older set (not shown any more) and the newest set: one copy made, one lifestyle copy and one scene copy waiting for Gemini
do $$
declare v_old uuid := gen_random_uuid(); v_new uuid := gen_random_uuid(); k integer; v_id uuid;
begin
  insert into vehicle_marketing_photos (set_id, vehicle_id, photo_id, scene, sort, status, ai_generated, created_at, job_input)
  values (v_old, test.id('vehicle:rq5741_a'), test.id('photo:rq5741_a'), 'highway', 0, 'needs_gemini', true, now() - interval '2 days',
          jsonb_build_object('intake', test.id('intake:rq5741_a'), 'marketing', jsonb_build_object('id', gen_random_uuid(), 'studio', jsonb_build_object('path', 'vehicles/rq5741/a-fl.jpg'))));
  for k in 0..2 loop
    insert into vehicle_marketing_photos (set_id, vehicle_id, photo_id, scene, sort, status, path, ai_generated, lifestyle)
    values (v_new, test.id('vehicle:rq5741_a'), test.id('photo:rq5741_a'), 'highway', case k when 2 then 101 else k end,
            case k when 0 then 'made' else 'needs_gemini' end, case k when 0 then 'vehicles/rq5741/marketing/made.jpg' end, true,
            case k when 2 then 'beside' end)
    returning id into v_id;
    update vehicle_marketing_photos set job_input = jsonb_build_object('intake', test.id('intake:rq5741_a'), 'marketing', jsonb_build_object(
      'id', v_id, 'vehicle_id', test.id('vehicle:rq5741_a'), 'photo_id', test.id('photo:rq5741_a'), 'scene', 'highway', 'label', 'Highway', 'made', 'photo',
      'place', 'an open highway', 'mask', null, 'adjust', null, 'reference', null,
      'studio', jsonb_build_object('path', 'vehicles/rq5741/a-fl.jpg', 'shot', 'front_left', 'cover', false, 'model', 'Test', 'same', false,
        'plate', null, 'pose', case k when 2 then 'beside' end, 'outfit', null)))
     where id = v_id;
  end loop;
end $$;

select test.throws('staff may not read the Marketplace studio', $$ select public.server_studio_marketing_list(test.id('rq5741_cs'), 10) $$, 'Only an Admin');
select test.eq('the studio lists only the newest set''s copies waiting for Gemini, the car alone before the lifestyle shot',
  (select string_agg(coalesce(e ->> 'lifestyle', 'car'), ',' order by o) from jsonb_array_elements(public.server_studio_marketing_list(test.id('rq5741_admin'), 60) -> 'items') with ordinality t(e, o)
    where (e ->> 'vehicle_id')::uuid = test.id('vehicle:rq5741_a')),
  'car,beside');
select test.eq('each copy carries its step''s input (the website view)',
  (select e #>> '{input,studio,path}' from jsonb_array_elements(public.server_studio_marketing_list(test.id('rq5741_admin'), 60) -> 'items') e
    where (e ->> 'vehicle_id')::uuid = test.id('vehicle:rq5741_a') limit 1), 'vehicles/rq5741/a-fl.jpg');

select test.throws('staff may not paste a copy',
  $$ select public.server_studio_marketing_ready(test.id('rq5741_cs'), (select id from vehicle_marketing_photos where vehicle_id = test.id('vehicle:rq5741_a') and sort = 1)) $$, 'Only an Admin');
select test.eq('a made copy is never replaced by a paste',
  public.server_studio_marketing_ready(test.id('rq5741_admin'), (select id from vehicle_marketing_photos where vehicle_id = test.id('vehicle:rq5741_a') and status = 'made')) ->> 'ok', 'false');
select test.eq('the dry ask names the car and queues nothing',
  (public.server_studio_marketing_ready(test.id('rq5741_admin'), (select id from vehicle_marketing_photos where vehicle_id = test.id('vehicle:rq5741_a') and sort = 1), true) ->> 'vehicle_id')::uuid,
  test.id('vehicle:rq5741_a'));
select test.eq('nothing was queued by the dry ask',
  (select status from vehicle_marketing_photos where vehicle_id = test.id('vehicle:rq5741_a') and sort = 1), 'needs_gemini');
select test.ok('a paste queues the copy''s step at once',
  (public.server_studio_marketing_ready(test.id('rq5741_admin'), (select id from vehicle_marketing_photos where vehicle_id = test.id('vehicle:rq5741_a') and sort = 1)) ->> 'job_id') is not null);
select test.eq('the copy leaves the studio list while its step runs',
  (select count(*)::integer from jsonb_array_elements(public.server_studio_marketing_list(test.id('rq5741_admin'), 60) -> 'items') e
    where (e ->> 'vehicle_id')::uuid = test.id('vehicle:rq5741_a')), 1);
select test.eq('a second paste of the same copy is refused while its step runs',
  public.server_studio_marketing_ready(test.id('rq5741_admin'), (select id from vehicle_marketing_photos where vehicle_id = test.id('vehicle:rq5741_a') and sort = 1)) ->> 'ok', 'false');
select test.eq('the lifestyle paste is taken while another step runs',
  public.server_studio_marketing_ready(test.id('rq5741_admin'), (select id from vehicle_marketing_photos where vehicle_id = test.id('vehicle:rq5741_a') and sort = 101)) ->> 'ok', 'true');
select test.eq('it waits behind it (one marketing step per listing at a time)',
  (select count(*)::integer from listing_jobs where intake_id = test.id('intake:rq5741_a') and kind = 'marketing_photo' and status = 'queued'), 1);

-- the worker's answer for the paste (worker.ts marketingFromStudio): the copy is made and the next paste's step is queued
do $$
declare j listing_jobs;
begin
  select * into j from listing_jobs where intake_id = test.id('intake:rq5741_a') and kind = 'marketing_photo' and status = 'queued' limit 1;
  update listing_jobs set status = 'running', attempts = attempts + 1, locked_at = now(), locked_by = 'rq5741' where id = j.id;
  perform app.worker_listing_result(j.id, jsonb_build_object('ok', true, 'provider', 'ai', 'units', 1, 'unit', 'requests', 'cost_microusd', 0,
    'output', jsonb_build_object('marketing', jsonb_build_object('id', j.input #>> '{marketing,id}', 'status', 'made',
      'path', 'vehicles/rq5741/marketing/pasted.jpg', 'provider', 'gemini-app', 'note', 'Made in the Gemini app'))));
end $$;
select test.eq('the pasted copy is made from the Gemini app',
  (select status || ':' || provider from vehicle_marketing_photos where vehicle_id = test.id('vehicle:rq5741_a') and sort = 1), 'made:gemini-app');
select test.eq('the lifestyle paste''s step runs next',
  (select count(*)::integer from listing_jobs where intake_id = test.id('intake:rq5741_a') and kind = 'marketing_photo' and status = 'queued'
     and input #>> '{marketing,studio,pose}' = 'beside'), 1);
