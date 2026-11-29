-- 99: migration 5400 (REQ-144, REQ-005). The live state of Nov 29 (photo_standard render_queue, build a2ee8438): not_claimed,
-- 24 studio steps due since Nov 25 21:47, the photo budget unspent, the worker claiming 4 jobs a run and never a studio
-- step. Reproduced with production-shaped fixtures (the production settings, the worker's claim of 4, due steps of a kind
-- the claim ranks ahead), then the fixed claim hands out the studio steps, a passed side render is live first in the sample
-- order, faces the sample's way and is the home cutout; the stand-ins of a car with no photos open on the side profile.
-- Fixtures start with "rq5400_"; no real names or plates.
select test.suite('99 studio steps claimed (5400)');

update program_settings set listing_showroom_ai = true, listing_photo_r48_auto = true, listing_photo_r45_auto = false, listing_photo_r45_batch = 24,
       listing_photo_r45_reserve = 50, listing_showroom_ai_daily = 2000, listing_photo_r48_paused_at = null, listing_photo_r48_pause_why = null,
       photo_daily_budget_microusd = 10000000
 where id = (select id from app.settings());
-- the steps and the calls of other files are not this file's
update listing_jobs set status = 'succeeded', finished_at = now() where status in ('queued', 'running');
update listing_jobs set finished_at = finished_at - interval '3 days' where kind = 'photo_r45' and finished_at > now() - interval '3 days';
update provider_calls set created_at = created_at - interval '3 days' where created_at > now() - interval '3 days';
update vehicle_photos set r45 = r45 || jsonb_build_object('state', case when r45 ->> 'state' in ('queued', 'redo') then 'done' else r45 ->> 'state' end, 'at', now() - interval '3 days')
 where r48 and r45 is not null;
delete from app.listing_worker_seen;

select test.mk_user('rq5400_admin', 'admin');
select test.mk_owner('rq5400_olive');
do $$
declare c text;
begin
  foreach c in array array['rq5400_a', 'rq5400_b', 'rq5400_c', 'rq5400_z', 'rq5400_none'] loop
    perform test.mk_vehicle(c, 'rq5400_olive');
    insert into vehicle_listings (vehicle_id, slug, headline, status, published_at) values (test.id('vehicle:' || c), replace(c, '_', '-'), 'Test car ' || c, 'published', now());
  end loop;
  -- three cars with a real photo to render from (their 24 views fill the batch of 24)
  foreach c in array array['rq5400_a', 'rq5400_b', 'rq5400_c'] loop
    insert into vehicle_photos (vehicle_id, angle, shot_type, original_path, processed_path, status, is_public, background_status, ai_generated, r48, sort_order, width, height, plate_status)
    values (test.id('vehicle:' || c), 'front_left', 'front_left', 'vehicles/original/rq5400/' || c || '-fl.jpg', 'vehicles/rq5400/' || c || '-fl.jpg', 'approved', true, 'done', false, false, 1, 1800, 1200, 'not_visible');
  end loop;
end $$;
create or replace function test.rq5400_row(p_car text, p_shot text) returns vehicle_photos language sql as $$
  select * from vehicle_photos where vehicle_id = test.id('vehicle:' || p_car) and r48 and shot_type = p_shot and replaced_at is null order by created_at desc limit 1 $$;

-- ---------------------------------------------------------------- 1. the live state: steps due for days, the claim full of other work
-- the views of other files' cars are not this file's: their steps are set aside, then the job fills the batch with the fixtures.
-- Each run of the job queues one view a car, the cars in the fleet's order, so a database with other cars in it (the 35 of
-- the base tests; CI run 46261817651 got 6 of 24, a local run 12) needs one run for every view of every other car first:
-- the loop goes on until the fixtures hold the batch.
create or replace function test.rq5400_mine(p_vehicle uuid) returns boolean language sql as $$
  select p_vehicle in (test.id('vehicle:rq5400_a'), test.id('vehicle:rq5400_b'), test.id('vehicle:rq5400_c')) $$;
do $$
declare i integer;
begin
  for i in 1..150 loop
    perform app.job_photo_r48();
    update vehicle_photos ph set r45 = ph.r45 || jsonb_build_object('state', 'done') from listing_jobs j
     where j.vehicle_photo_id = ph.id and j.kind = 'photo_r45' and j.status = 'queued' and not test.rq5400_mine(j.vehicle_id);
    update listing_jobs set status = 'cancelled', finished_at = now() - interval '3 days'
     where kind = 'photo_r45' and status = 'queued' and not test.rq5400_mine(vehicle_id);
    exit when (select count(*) from listing_jobs where kind = 'photo_r45' and status = 'queued' and test.rq5400_mine(vehicle_id)) >= 24;
  end loop;
end $$;
select test.eq('the job queues 24 studio steps (the batch), all of the three fixture cars',
  (select count(*) filter (where test.rq5400_mine(vehicle_id))::integer || '/' || count(*) from listing_jobs where kind = 'photo_r45' and status = 'queued'), '24/24');
-- due since Nov 25 21:47 (three and a half days): the side profiles the oldest
update listing_jobs j set next_attempt_at = now() - interval '84 hours' + make_interval(mins => array_position(app.photo_render_order(), ph.shot_type))
  from vehicle_photos ph where ph.id = j.vehicle_photo_id and j.kind = 'photo_r45' and j.status = 'queued';
-- 16 due photo steps of another car: the claim ranks process_photo (2) before every studio step (3)
do $$
declare i integer; v_photo uuid; v_intake uuid := app.photo_r48_intake(test.id('vehicle:rq5400_z'));
begin
  for i in 1..16 loop
    insert into vehicle_photos (vehicle_id, angle, shot_type, original_path, status, is_public, background_status, ai_generated, r48, sort_order, width, height)
    values (test.id('vehicle:rq5400_z'), 'other', 'exterior_more', 'vehicles/original/rq5400/z-' || i || '.jpg', 'uploaded', false, 'pending', false, false, 10 + i, 1800, 1200)
    returning id into v_photo;
    insert into listing_jobs (intake_id, vehicle_id, kind, vehicle_photo_id, max_attempts, input, next_attempt_at)
    values (v_intake, test.id('vehicle:rq5400_z'), 'process_photo', v_photo, 4, jsonb_build_object('local_only', true, 'source', 'vehicles/original/rq5400/z-' || i || '.jpg'), now() - interval '1 minute');
  end loop;
end $$;
-- the claim's order before 5400 (2530, live in worker_claim_listing_jobs_pre5370 until 5400): the worker's run takes 4 claims of 4
select test.eq('REQ-144: the cause: under the old order the 16 jobs of a run hold no studio step, the photo budget unspent',
  (select count(*) filter (where x.kind = 'photo_r45')::integer from (
     select x.kind from listing_jobs x
      where x.status = 'queued' and x.next_attempt_at <= now()
      order by case x.kind when 'decode_vin' then 0 when 'draft_copy' then 1 when 'process_photo' then 2 when 'plate_auto' then 4 else 3 end, x.next_attempt_at, x.created_at
      limit 16) x), 0);
select test.ok('the budget does not hold the photos (the WHERE admits the studio steps)',
  (app.listing_budget(now()) ->> 'photo_spent_microusd')::bigint < (select photo_daily_budget_microusd from program_settings where id = (select id from app.settings())));
-- the worker asked a minute ago and took 4 jobs, never a studio step (the live stamp)
insert into app.listing_worker_seen (id, claimed_at, worker, jobs, r45_jobs, held_photos, r45_claimed_at) values (true, now() - interval '1 minute', 'web-live', 4, 0, false, null);
select test.eq('REQ-005: the state reads not_claimed, as live', app.photo_render_queue_state() ->> 'state', 'not_claimed');
select test.eq('it names what fills the claim, by kind', app.photo_render_queue_state() #>> '{ahead,process_photo}', '16');
select test.ok('the reason says so in words', app.photo_render_queue_state() ->> 'why' like '%other due steps fill every claim (process_photo 16)%');
select test.eq('the batch is full: no room for the other views', (app.photo_render_queue_state() ->> 'room')::integer, 0);

-- ---------------------------------------------------------------- 2. the fixed claim: half of each claim for the oldest studio steps
create temp table rq5400_c1 as select app.worker_claim_listing_jobs('rq5400-w1', 4) as c;
select test.eq('REQ-144: a claim of 4 holds 2 studio steps and 2 other steps',
  (select string_agg(k || ':' || n, ',' order by k) from (select e ->> 'kind' k, count(*) n from rq5400_c1, jsonb_array_elements(c -> 'jobs') e group by 1) a),
  'photo_r45:2,process_photo:2');
select test.eq('the studio steps handed out are the oldest due: side profiles first',
  (select string_agg(e #>> '{input,r45,shot}', ',') from rq5400_c1, jsonb_array_elements(c -> 'jobs') e where e ->> 'kind' = 'photo_r45'), 'left,left');
select test.ok('the claim is stamped with its studio steps', (select r45_jobs = 2 and r45_claimed_at is not null from app.listing_worker_seen));
select test.ok('the state is no longer not_claimed', app.photo_render_queue_state() ->> 'state' <> 'not_claimed');
-- a whole run of the worker (4 claims of 4): 8 studio steps move
create temp table rq5400_run as select app.worker_claim_listing_jobs('rq5400-w2', 4) as c union all select app.worker_claim_listing_jobs('rq5400-w2', 4)
  union all select app.worker_claim_listing_jobs('rq5400-w2', 4);
select test.eq('the rest of the run: 6 more studio steps, the other work still moves too',
  (select count(*) filter (where e ->> 'kind' = 'photo_r45') || '/' || count(*) filter (where e ->> 'kind' = 'process_photo') from rq5400_run, jsonb_array_elements(c -> 'jobs') e), '6/6');
select test.eq('a claim of 1 keeps the old order (no share to give)',
  (select e ->> 'kind' from jsonb_array_elements(app.worker_claim_listing_jobs('rq5400-w3', 1) -> 'jobs') e), 'process_photo');

-- ---------------------------------------------------------------- 3. the render passes: live, first, facing the sample's way, the home cutout
create temp table rq5400_job as select e as j from (select c from rq5400_c1 union all select c from rq5400_run) x, jsonb_array_elements(x.c -> 'jobs') e
  where (e #>> '{photo,id}')::uuid = (test.rq5400_row('rq5400_a', 'left')).id;
select test.ok('car A''s side profile is among the claimed steps, with its own photo as the reference',
  (select j #>> '{input,r45,refs,0,path}' = 'vehicles/original/rq5400/rq5400_a-fl.jpg' from rq5400_job));
select app.worker_listing_result((select (j ->> 'id')::uuid from rq5400_job), jsonb_build_object('ok', true, 'provider', 'ai', 'output', jsonb_build_object(
  'processed_path', 'vehicles/rq5400/a-left-r48.jpg', 'width', 1800, 'height', 1200, 'variants', '[]'::jsonb, 'preset_version', 'gemini_r48', 'flags', '[]'::jsonb,
  'showroom', jsonb_build_object('provider', 'ai', 'mode', 'r48', 'spec', app.photo_r48_spec(), 'scene', 'showroom_dark', 'background', 'site/cutouts/room-r48.4.jpg',
    'crop', jsonb_build_object('path', 'site/cutouts/' || test.id('vehicle:rq5400_a') || '/left-cut-ab12.png', 'width', 1400, 'height', 520)),
  'r45', jsonb_build_object('pass', true, 'spec', app.photo_r48_spec(), 'generated', true, 'plates', '[]'::jsonb, 'view', 'left', 'nose', 'left', 'reasons', '[]'::jsonb, 'model', 'stub',
    'gate', jsonb_build_object('pass', true, 'spec', app.photo_r48_spec(), 'reasons', '[]'::jsonb, 'at', now())))));
select test.eq('REQ-144: the view is done', (test.rq5400_row('rq5400_a', 'left')).r45 ->> 'state', 'done');
select test.ok('REQ-144: the car page opens on it: the side profile, made as this car',
  app.public_listing_photos(test.id('vehicle:rq5400_a')) #>> '{0,path}' = 'vehicles/rq5400/a-left-r48.jpg'
  and app.public_listing_photos(test.id('vehicle:rq5400_a')) #>> '{0,shot}' = 'left');
select test.ok('REQ-144: it faces the sample''s way (nose left): recorded and not mirrored',
  (test.rq5400_row('rq5400_a', 'left')).r45 ->> 'facing' = 'left' and not app.photo_render_mirror(test.rq5400_row('rq5400_a', 'left')));
select test.ok('REQ-144: its cutout is a home cutout of the sample''s angle, facing left',
  exists (select 1 from jsonb_array_elements(app.site_cutouts('left', 50)) e
           where (e ->> 'vehicle_id')::uuid = test.id('vehicle:rq5400_a') and e ->> 'shot' = 'left' and e ->> 'facing' = 'left'));

-- ---------------------------------------------------------------- 4. a car with no photos: the stand-ins in the sample order
select test.eq('REQ-144: the stand-ins open on the side profile, in the sample order',
  (select string_agg(e ->> 'shot', ',' order by n) from jsonb_array_elements(app.vehicle_studio_photos(test.id('vehicle:rq5400_none'))) with ordinality t(e, n)),
  array_to_string(app.photo_render_order(), ','));
select test.eq('the stand-in cover is the side profile', app.vehicle_studio_cover(test.id('vehicle:rq5400_none')) ->> 'shot', 'left');
select test.eq('its car page opens on the side profile', app.public_listing_photos(test.id('vehicle:rq5400_none')) #>> '{0,shot}', 'left');
